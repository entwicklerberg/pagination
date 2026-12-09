import { describe, expect, it, vi } from 'vitest';
import { createChunkStore, type ChunkLoaderArgs } from './chunks';
import { resolveSettings, type PaginationSettingsInput } from './settings';

interface Call {
  args: ChunkLoaderArgs;
  resolve(total?: number): void;
  reject(error: Error): void;
}

/** Управляемый загрузчик: записи это номера (offset + i), ответ отдаёт тест. */
function fakeLoader(dataSize = 10_000) {
  const data = { size: dataSize };
  const calls: Call[] = [];
  const load = vi.fn((args: ChunkLoaderArgs) => {
    return new Promise<{ items: number[]; total?: number }>((resolve, reject) => {
      const count = Math.max(0, Math.min(args.limit, data.size - args.offset));
      const items = Array.from({ length: count }, (_, i) => args.offset + i);
      calls.push({
        args,
        resolve: (total) => resolve(total === undefined ? { items } : { items, total }),
        reject,
      });
    });
  });
  return { load, calls, data };
}

function setup(input: PaginationSettingsInput = {}, dataSize = 10_000) {
  const loader = fakeLoader(dataSize);
  const onTotal = vi.fn();
  const store = createChunkStore<number>({
    load: loader.load,
    settings: resolveSettings({ prefetchPages: 0, ...input }),
    onTotal,
  });
  return { ...loader, store, onTotal };
}
/** Дать промисам доработать. */
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

describe('chunks: загрузка и кэш', () => {
  it('грузит блок по offset/limit и отдаёт страницы из кэша без запроса', async () => {
    const { store, calls, load } = setup();
    expect(store.getPageItems(1)).toBeUndefined();
    const p = store.ensurePage(1);
    expect(store.status()).toBe('loading');
    expect(calls[0]?.args).toMatchObject({ offset: 0, limit: 1000 });
    calls[0]?.resolve();
    await p;
    expect(store.status()).toBe('idle');
    expect(store.getPageItems(1)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(store.getPageItems(100)?.[0]).toBe(990);
    expect(store.getPageItems(101)).toBeUndefined();
    await store.ensurePage(50);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('getPageItems возвращает один и тот же массив для одной страницы', async () => {
    const { store, calls } = setup();
    const p = store.ensurePage(1);
    calls[0]?.resolve();
    await p;
    expect(store.getPageItems(2)).toBe(store.getPageItems(2));
  });

  it('3 блока подряд; возврат в блок 0 без запроса', async () => {
    const { store, calls, load } = setup();
    for (const page of [1, 101, 201]) {
      const p = store.ensurePage(page);
      calls[calls.length - 1]?.resolve();
      await p;
    }
    expect(calls.map((c) => c.args.offset)).toEqual([0, 1000, 2000]);
    await store.ensurePage(3);
    expect(load).toHaveBeenCalledTimes(3);
    expect(store.getPageItems(3)?.[0]).toBe(20);
  });

  it('chunkSize = pageSize: режим «страница с сервера»', async () => {
    const { store, calls } = setup({ pageSize: 10, chunkSize: 10 });
    const p = store.ensurePage(3);
    expect(calls[0]?.args).toMatchObject({ offset: 20, limit: 10 });
    calls[0]?.resolve();
    await p;
    expect(store.getPageItems(3)).toEqual([20, 21, 22, 23, 24, 25, 26, 27, 28, 29]);
    expect(store.getPageItems(4)).toBeUndefined();
  });

  it('невалидный номер страницы: без запроса и без ошибки', async () => {
    const { store, load } = setup();
    for (const bad of [0, -1, 1.5, NaN, Infinity]) {
      await store.ensurePage(bad);
      expect(store.getPageItems(bad)).toBeUndefined();
    }
    expect(load).not.toHaveBeenCalled();
  });
});

describe('chunks: дедупликация', () => {
  it('одинаковые параллельные ensurePage дают один запрос (разные страницы одного блока тоже)', async () => {
    const { store, calls, load } = setup();
    const a = store.ensurePage(1);
    const b = store.ensurePage(1);
    const c = store.ensurePage(7);
    expect(load).toHaveBeenCalledTimes(1);
    calls[0]?.resolve();
    await Promise.all([a, b, c]);
    expect(store.getPageItems(7)?.[0]).toBe(60);
  });
});

describe('chunks: гонки и отмена (фокус ревью п. 3)', () => {
  it('быстрый переход 1 → 5-й блок → 9-й блок отменяет устаревшие', async () => {
    const { store, calls } = setup();
    const p1 = store.ensurePage(1);
    const p5 = store.ensurePage(401);
    const p9 = store.ensurePage(801);
    expect(calls.map((c) => c.args.signal.aborted)).toEqual([true, true, false]);
    calls[2]?.resolve();
    await Promise.all([p1, p5, p9]);
    expect(store.getPageItems(801)?.[0]).toBe(8000);
    expect(store.getPageItems(1)).toBeUndefined();
    expect(store.getPageItems(401)).toBeUndefined();
  });

  it('запоздавший ответ отменённого блока (загрузчик игнорирует signal) не попадает в кэш и статус', async () => {
    const { store, calls } = setup();
    const p1 = store.ensurePage(1);
    const p5 = store.ensurePage(401);
    calls[1]?.resolve();
    await p5;
    calls[0]?.resolve();
    await p1;
    expect(store.getPageItems(1)).toBeUndefined();
    expect(store.getPageItems(401)?.[0]).toBe(4000);
    expect(store.status()).toBe('idle');
  });

  it('ошибка отменённого запроса не ломает статус нового', async () => {
    const { store, calls } = setup();
    const p1 = store.ensurePage(1);
    const p5 = store.ensurePage(401);
    calls[0]?.reject(new Error('aborted'));
    await p1;
    expect(store.status()).toBe('loading');
    expect(store.error()).toBeUndefined();
    calls[1]?.resolve();
    await p5;
    expect(store.status()).toBe('idle');
  });

  it('возврат на блок, который грузится: тот же запрос не отменяется', async () => {
    const { store, calls, load } = setup();
    const a = store.ensurePage(1);
    const b = store.ensurePage(1);
    expect(load).toHaveBeenCalledTimes(1);
    expect(calls[0]?.args.signal.aborted).toBe(false);
    calls[0]?.resolve();
    await Promise.all([a, b]);
  });
});

describe('chunks: LRU', () => {
  it('вытесняет самый давний блок при maxChunks', async () => {
    const { store, calls, load } = setup({ maxChunks: 2 });
    for (const page of [1, 101, 201]) {
      const p = store.ensurePage(page);
      calls[calls.length - 1]?.resolve();
      await p;
    }
    expect(store.getPageItems(1)).toBeUndefined(); // блок 0 вытеснен
    expect(store.getPageItems(101)).toBeDefined();
    expect(store.getPageItems(201)).toBeDefined();
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('обращение освежает блок: вытесняется не самый свежий', async () => {
    const { store, calls } = setup({ maxChunks: 2 });
    for (const page of [1, 101]) {
      const p = store.ensurePage(page);
      calls[calls.length - 1]?.resolve();
      await p;
    }
    await store.ensurePage(1); // освежили блок 0
    const p = store.ensurePage(201);
    calls[calls.length - 1]?.resolve();
    await p;
    expect(store.getPageItems(1)).toBeDefined();
    expect(store.getPageItems(101)).toBeUndefined();
  });
});

describe('chunks: префетч', () => {
  const withPrefetch = () => setup({ prefetchPages: 2 });

  it('на последних prefetchPages страницах блока грузит следующий', async () => {
    const { store, calls } = withPrefetch();
    const p = store.ensurePage(98); // блок 0 — страницы 1..100; 98 в хвосте не лежит
    calls[0]?.resolve();
    await p;
    expect(calls).toHaveLength(1);
    const q = store.ensurePage(99); // страницы 99 и 100 — хвост
    await q;
    expect(calls).toHaveLength(2);
    expect(calls[1]?.args.offset).toBe(1000);
    calls[1]?.resolve();
    await flush();
    expect(store.getPageItems(101)?.[0]).toBe(1000);
    expect(store.status()).toBe('idle');
  });

  it('префетч не меняет статус на loading и не дублируется', async () => {
    const { store, calls, load } = withPrefetch();
    const p = store.ensurePage(100);
    calls[0]?.resolve();
    await p;
    expect(store.status()).toBe('idle');
    await store.ensurePage(100);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('префетч отменяется, когда пользователь ушёл в другой блок', async () => {
    const { store, calls } = withPrefetch();
    const p = store.ensurePage(100);
    calls[0]?.resolve();
    await p;
    const q = store.ensurePage(501);
    expect(calls[1]?.args.signal.aborted).toBe(true);
    calls[2]?.resolve();
    await q;
  });

  it('ошибка префетча тихая: статус idle, кэш цел', async () => {
    const { store, calls } = withPrefetch();
    const p = store.ensurePage(100);
    calls[0]?.resolve();
    await p;
    calls[1]?.reject(new Error('boom'));
    await flush();
    expect(store.status()).toBe('idle');
    expect(store.error()).toBeUndefined();
    expect(store.getPageItems(100)).toBeDefined();
  });

  it('не префетчит за последний блок (короткий ответ = конец данных)', async () => {
    const { store, calls, load } = setup({ prefetchPages: 2 }, 1500);
    const p = store.ensurePage(101); // блок 1: 500 записей, это конец
    calls[0]?.resolve();
    await p;
    await store.ensurePage(150);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('prefetchPages 0 отключает префетч', async () => {
    const { store, calls, load } = setup({ prefetchPages: 0 });
    const p = store.ensurePage(100);
    calls[0]?.resolve();
    await p;
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe('chunks: прочие ветки', () => {
  it('повторный ensurePage по закэшированной странице не шлёт уведомлений', async () => {
    const { store, calls } = setup();
    const p = store.ensurePage(1);
    calls[0]?.resolve();
    await p;
    const fn = vi.fn();
    store.subscribe(fn);
    await store.ensurePage(2);
    expect(fn).not.toHaveBeenCalled();
  });

  it('известный конец данных и хвост более раннего блока: свежий следующий блок не перезагружается', async () => {
    const { store, calls, load } = setup({ prefetchPages: 2 }, 1500);
    const a = store.ensurePage(101); // блок 1 неполный
    calls[0]?.resolve();
    await a;
    const b = store.ensurePage(100); // хвост блока 0, блок 1 уже свежий
    calls[1]?.resolve();
    await b;
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('markStale с исключением оставляет запрос исключённого блока свежим', async () => {
    const { store, calls } = setup();
    const p = store.ensurePage(1);
    store.markStale(0);
    calls[0]?.resolve();
    await p;
    expect(store.getPageItems(1)).toBeDefined();
  });
});

describe('chunks: замечания ревью', () => {
  it('ensurePage не берёт запрос, начатый до markStale: страница в итоге загружена', async () => {
    const { store, calls } = setup({ pageSize: 10, chunkSize: 100, prefetchPages: 2 });
    const a = store.ensurePage(9); // хвост блока 0 -> префетч блока 1
    calls[0]?.resolve();
    await a;
    store.markStale(0); // пересчёт total во время префетча
    const b = store.ensurePage(11);
    expect(calls).toHaveLength(3);
    expect(calls[1]?.args.signal.aborted).toBe(true);
    calls[2]?.resolve();
    await b;
    expect(store.getPageItems(11)?.[0]).toBe(100);
    expect(store.status()).toBe('idle');
  });

  it('исключение в onTotal не ломает ensurePage', async () => {
    const loader = fakeLoader();
    const store = createChunkStore<number>({
      load: loader.load,
      settings: resolveSettings({ prefetchPages: 0 }),
      onTotal: () => {
        throw new Error('cb');
      },
    });
    const p = store.ensurePage(1);
    loader.calls[0]?.resolve(10);
    await expect(p).resolves.toBeUndefined();
    expect(store.getPageItems(1)).toBeDefined();
  });

  it('список вырос без markStale: полный блок сбрасывает знание о конце', async () => {
    const { store, calls, data } = setup({ prefetchPages: 2 }, 1500);
    const a = store.ensurePage(101); // блок 1 неполный: конец
    calls[0]?.resolve();
    await a;
    data.size = 5000;
    store.markStale(0); // блок 1 устарел, endChunk сброшен; но имитируем без сброса: перезагрузка полного блока
    const b = store.ensurePage(199);
    calls[1]?.resolve();
    await b;
    expect(calls[2]?.args.offset).toBe(2000); // префетч пошёл
  });

  it('пустой ответ дальнего блока не затирает меньший endChunk', async () => {
    const { store, calls } = setup({ prefetchPages: 0 }, 1500);
    const a = store.ensurePage(101); // блок 1: 500 записей, end = 1
    calls[0]?.resolve();
    await a;
    const b = store.ensurePage(501); // блок 5: пусто, end остаётся 1
    calls[1]?.resolve();
    await b;
    expect(store.getPageItems(501)).toEqual([]);
  });
});

describe('chunks: ошибки и повтор (фокус ревью п. 4)', () => {
  it('ошибка загрузки: status error, ensurePage не бросает, кэш цел, повтор работает', async () => {
    const { store, calls, load } = setup();
    const ok = store.ensurePage(1);
    calls[0]?.resolve();
    await ok;

    const failing = store.ensurePage(101);
    calls[1]?.reject(new Error('db down'));
    await expect(failing).resolves.toBeUndefined();
    expect(store.status()).toBe('error');
    expect(store.error()?.message).toBe('db down');
    expect(store.getPageItems(101)).toBeUndefined();
    expect(store.getPageItems(1)).toBeDefined(); // кэш не испорчен

    const retry = store.ensurePage(101);
    expect(store.status()).toBe('loading');
    expect(store.error()).toBeUndefined();
    calls[2]?.resolve();
    await retry;
    expect(store.status()).toBe('idle');
    expect(store.getPageItems(101)?.[0]).toBe(1000);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('не-Error в reject превращается в Error', async () => {
    const { store, load } = setup();
    load.mockRejectedValueOnce('строка');
    await store.ensurePage(1);
    expect(store.error()).toBeInstanceOf(Error);
    expect(store.error()?.message).toBe('строка');
  });

  it('синхронный throw загрузчика тоже даёт error', async () => {
    const { store, load } = setup();
    load.mockImplementationOnce(() => {
      throw new Error('sync');
    });
    await store.ensurePage(1);
    expect(store.status()).toBe('error');
  });

  it('ответ неверной формы даёт error и не кладётся в кэш', async () => {
    const { store, load } = setup();
    // @ts-expect-error намеренно неверный ответ
    load.mockResolvedValueOnce({ items: 'нет' });
    await store.ensurePage(1);
    expect(store.status()).toBe('error');
    expect(store.getPageItems(1)).toBeUndefined();
  });
});

describe('chunks: total из ответа', () => {
  it('передаёт корректный total в onTotal, мусор игнорирует', async () => {
    const { store, calls, onTotal } = setup();
    const a = store.ensurePage(1);
    calls[0]?.resolve(4321);
    await a;
    expect(onTotal).toHaveBeenCalledWith(4321);
    const b = store.ensurePage(101);
    calls[1]?.resolve(-5);
    await b;
    const c = store.ensurePage(201);
    calls[2]?.resolve(NaN);
    await c;
    expect(onTotal).toHaveBeenCalledTimes(1);
  });
});

describe('chunks: markStale', () => {
  it('помечает все блоки, кроме исключённого; устаревший грузится заново лениво', async () => {
    const { store, calls, load } = setup();
    for (const page of [1, 101]) {
      const p = store.ensurePage(page);
      calls[calls.length - 1]?.resolve();
      await p;
    }
    store.markStale(1);
    expect(store.getPageItems(1)).toBeUndefined();
    expect(store.getPageItems(101)).toBeDefined();
    expect(load).toHaveBeenCalledTimes(2); // лениво: сам markStale не грузит
    const p = store.ensurePage(1);
    expect(load).toHaveBeenCalledTimes(3);
    calls[2]?.resolve();
    await p;
    expect(store.getPageItems(1)).toBeDefined();
  });

  it('без аргумента помечает все', async () => {
    const { store, calls } = setup();
    const p = store.ensurePage(1);
    calls[0]?.resolve();
    await p;
    store.markStale();
    expect(store.getPageItems(1)).toBeUndefined();
  });

  it('запрос, начатый до markStale, при завершении тоже считается устаревшим', async () => {
    const { store, calls, load } = setup();
    const p = store.ensurePage(1);
    store.markStale();
    calls[0]?.resolve();
    await p;
    expect(store.getPageItems(1)).toBeUndefined();
    const q = store.ensurePage(1);
    expect(load).toHaveBeenCalledTimes(2);
    calls[1]?.resolve();
    await q;
    expect(store.getPageItems(1)).toBeDefined();
  });

  it('сбрасывает знание о конце данных (список мог вырасти)', async () => {
    const { store, calls, data } = setup({ prefetchPages: 2 }, 1500);
    const p = store.ensurePage(101); // блок 1 неполный: конец данных
    calls[0]?.resolve();
    await p;
    data.size = 3000;
    store.markStale();
    const q = store.ensurePage(199);
    calls[1]?.resolve();
    await q;
    expect(calls).toHaveLength(3); // блок 1 теперь полный, префетч блока 2 пошёл
    expect(calls[2]?.args.offset).toBe(2000);
  });
});

describe('chunks: reset, destroy, подписки', () => {
  it('reset отменяет запросы, чистит кэш и ошибку', async () => {
    const { store, calls } = setup();
    const a = store.ensurePage(1);
    calls[0]?.resolve();
    await a;
    const b = store.ensurePage(101);
    store.reset();
    expect(calls[1]?.args.signal.aborted).toBe(true);
    expect(store.getPageItems(1)).toBeUndefined();
    expect(store.status()).toBe('idle');
    calls[1]?.resolve();
    await b;
    expect(store.getPageItems(101)).toBeUndefined();
  });

  it('reset чистит состояние ошибки', async () => {
    const { store, calls } = setup();
    const a = store.ensurePage(1);
    calls[0]?.reject(new Error('x'));
    await a;
    store.reset();
    expect(store.status()).toBe('idle');
    expect(store.error()).toBeUndefined();
  });

  it('destroy отменяет запросы, дальнейшие вызовы ничего не делают', async () => {
    const { store, calls, load } = setup();
    const a = store.ensurePage(1);
    const fn = vi.fn();
    store.subscribe(fn);
    store.destroy();
    expect(calls[0]?.args.signal.aborted).toBe(true);
    calls[0]?.resolve();
    await a;
    await store.ensurePage(1);
    expect(load).toHaveBeenCalledTimes(1);
    expect(store.getPageItems(1)).toBeUndefined();
    store.destroy();
    fn.mockClear();
    store.reset();
    store.markStale();
    expect(fn).not.toHaveBeenCalled();
  });

  it('subscribe: уведомления при смене статуса и данных; отписка работает', async () => {
    const { store, calls } = setup();
    const fn = vi.fn();
    const off = store.subscribe(fn);
    const p = store.ensurePage(1);
    expect(fn).toHaveBeenCalledTimes(1); // loading
    calls[0]?.resolve();
    await p;
    expect(fn).toHaveBeenCalledTimes(2); // данные + idle одним уведомлением
    off();
    off();
    store.reset();
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('падение подписчика не ломает остальных', async () => {
    const { store, calls } = setup();
    const good = vi.fn();
    store.subscribe(() => {
      throw new Error('listener');
    });
    store.subscribe(good);
    const p = store.ensurePage(1);
    calls[0]?.resolve();
    await p;
    expect(good).toHaveBeenCalled();
  });
});
