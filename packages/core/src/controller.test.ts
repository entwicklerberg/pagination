import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChunkLoaderArgs } from './chunks';
import { createPaginator } from './controller';
import type { PaginationSettingsInput } from './settings';

interface Call {
  args: ChunkLoaderArgs;
  resolve(total?: number): void;
  reject(error: Error): void;
}

/** Управляемый загрузчик: записи это номера (offset + i), ответ отдаёт тест. */
function setup(input: PaginationSettingsInput = {}, totalValue = 100) {
  const data = { size: totalValue, total: totalValue };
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
  const fetchTotal = vi.fn(async () => data.total);
  const paginator = createPaginator<number>({
    load,
    fetchTotal,
    settings: { pageSize: 10, chunkSize: 20, maxChunks: 5, prefetchPages: 0, refreshIntervalMs: 60_000, ...input },
  });
  return { paginator, load, fetchTotal, calls, data };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('пагинатор: старт и снимок', () => {
  it('сразу грузит первую страницу и берёт total', async () => {
    const { paginator, calls, fetchTotal } = setup();
    expect(paginator.getSnapshot()).toMatchObject({ page: 1, pageCount: 1, total: undefined, items: [], status: 'loading' });
    calls[0]?.resolve();
    await flush();
    const s = paginator.getSnapshot();
    expect(fetchTotal).toHaveBeenCalledTimes(1);
    expect(s).toMatchObject({ page: 1, pageCount: 10, total: 100, status: 'idle', error: undefined });
    expect(s.items).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    paginator.destroy();
  });

  it('getSnapshot возвращает один и тот же объект, пока ничего не изменилось', async () => {
    const { paginator, calls } = setup();
    calls[0]?.resolve();
    await flush();
    const fn = vi.fn();
    paginator.subscribe(fn);
    const before = paginator.getSnapshot();
    const windowBefore = before.window;
    expect(paginator.getSnapshot()).toBe(before);
    // повторные нотификации без изменений: refreshTotal с тем же total, setSlots с тем же значением, goTo на ту же страницу
    await paginator.refreshTotal();
    paginator.setSlots(7);
    await paginator.goTo(1);
    expect(paginator.getSnapshot()).toBe(before);
    expect(fn).not.toHaveBeenCalled();
    // изменение: новый объект, и окно меняется
    paginator.setSlots(9);
    const after = paginator.getSnapshot();
    expect(after).not.toBe(before);
    expect(after.window).not.toBe(windowBefore);
    expect(fn).toHaveBeenCalledTimes(1);
    paginator.destroy();
  });

  it('setSlots с тем же эффективным значением сохраняет окно по ссылке', async () => {
    const { paginator, calls } = setup({}, 1000);
    calls[0]?.resolve();
    await flush();
    const before = paginator.getSnapshot();
    expect(before.pageCount).toBe(100);
    const w = before.window;
    paginator.setSlots(7);
    expect(paginator.getSnapshot().window).toBe(w);
    paginator.destroy();
  });

  it('подписчик получает уведомления, отписка работает, ошибка подписчика не ломает остальных', async () => {
    const { paginator, calls } = setup();
    const bad = vi.fn(() => {
      throw new Error('boom');
    });
    const good = vi.fn();
    const removed = vi.fn();
    paginator.subscribe(bad);
    paginator.subscribe(good);
    paginator.subscribe(removed)();
    calls[0]?.resolve();
    await flush();
    expect(bad).toHaveBeenCalled();
    expect(good).toHaveBeenCalled();
    expect(removed).not.toHaveBeenCalled();
    paginator.destroy();
  });
});

describe('пагинатор: навигация', () => {
  it('goTo зажимает страницу: 0, -3, NaN, 10^9', async () => {
    const { paginator, calls } = setup();
    calls[0]?.resolve();
    await flush();
    void paginator.goTo(0);
    expect(paginator.getSnapshot().page).toBe(1);
    void paginator.goTo(-3);
    expect(paginator.getSnapshot().page).toBe(1);
    void paginator.goTo(Number.NaN);
    expect(paginator.getSnapshot().page).toBe(1);
    void paginator.goTo(1e9);
    expect(paginator.getSnapshot().page).toBe(10);
    paginator.destroy();
  });

  it('next и prev двигают страницу и упираются в границы', async () => {
    const { paginator, calls } = setup();
    calls[0]?.resolve();
    await flush();
    void paginator.prev();
    expect(paginator.getSnapshot().page).toBe(1);
    void paginator.next();
    expect(paginator.getSnapshot().page).toBe(2);
    void paginator.goTo(10);
    void paginator.next();
    expect(paginator.getSnapshot().page).toBe(10);
    void paginator.prev();
    expect(paginator.getSnapshot().page).toBe(9);
    paginator.destroy();
  });

  it('goTo резолвится после загрузки и показывает записи страницы', async () => {
    const { paginator, calls } = setup();
    calls[0]?.resolve();
    await flush();
    const done = paginator.goTo(3); // блок 1 (записи 20..39)
    expect(paginator.getSnapshot()).toMatchObject({ page: 3, status: 'loading', items: [] });
    calls[1]?.resolve();
    await done;
    expect(paginator.getSnapshot().items).toEqual([20, 21, 22, 23, 24, 25, 26, 27, 28, 29]);
    expect(paginator.getSnapshot().status).toBe('idle');
    paginator.destroy();
  });

  it('гонка goTo(2), goTo(3): остаётся страница 3 и её записи', async () => {
    const { paginator, calls } = setup({ chunkSize: 10 });
    calls[0]?.resolve();
    await flush();
    const a = paginator.goTo(2);
    const b = paginator.goTo(3);
    expect(calls).toHaveLength(3);
    calls[1]?.resolve(); // ответ на отменённый запрос страницы 2
    calls[2]?.resolve();
    await Promise.all([a, b]);
    const s = paginator.getSnapshot();
    expect(s.page).toBe(3);
    expect(s.items).toEqual([20, 21, 22, 23, 24, 25, 26, 27, 28, 29]);
    expect(s.status).toBe('idle');
    paginator.destroy();
  });

  it('ошибка загрузки даёт status error, повтор через goTo', async () => {
    const { paginator, calls } = setup();
    calls[0]?.resolve();
    await flush();
    const failed = paginator.goTo(3);
    calls[1]?.reject(new Error('сеть'));
    await expect(failed).resolves.toBeUndefined();
    expect(paginator.getSnapshot()).toMatchObject({ status: 'error', page: 3 });
    expect(paginator.getSnapshot().error?.message).toBe('сеть');
    const retry = paginator.goTo(3);
    expect(paginator.getSnapshot()).toMatchObject({ status: 'loading', error: undefined });
    calls[2]?.resolve();
    await retry;
    expect(paginator.getSnapshot()).toMatchObject({ status: 'idle', error: undefined });
    expect(paginator.getSnapshot().items).toHaveLength(10);
    paginator.destroy();
  });
});

describe('пагинатор: total', () => {
  it('уменьшение total зажимает текущую страницу и перезагружает', async () => {
    const { paginator, calls, data, load } = setup();
    calls[0]?.resolve();
    await flush();
    const go = paginator.goTo(9); // блок 4
    calls[1]?.resolve();
    await go;
    expect(paginator.getSnapshot().page).toBe(9);
    data.total = 25;
    data.size = 25;
    const refreshed = paginator.refreshTotal();
    await refreshed;
    const s = paginator.getSnapshot();
    expect(s).toMatchObject({ total: 25, pageCount: 3, page: 3 });
    expect(load).toHaveBeenCalledTimes(3);
    expect(calls[2]?.args.offset).toBe(20);
    calls[2]?.resolve();
    await flush();
    expect(paginator.getSnapshot().items).toEqual([20, 21, 22, 23, 24]);
    paginator.destroy();
  });

  it('onTotal из ответа загрузчика обновляет total', async () => {
    const { paginator, calls } = setup({ refreshIntervalMs: 0 });
    calls[0]?.resolve(55);
    await flush();
    expect(paginator.getSnapshot().total).toBe(100); // fetchTotal вернул 100
    const go = paginator.goTo(3);
    calls[1]?.resolve(42);
    await go;
    expect(paginator.getSnapshot()).toMatchObject({ total: 42, pageCount: 5 });
    paginator.destroy();
  });

  it('staleOnTotalChange=true: блок 0 перезагружается, текущий блок нет', async () => {
    const { paginator, calls, data, load } = setup();
    calls[0]?.resolve();
    await flush();
    const go = paginator.goTo(3);
    calls[1]?.resolve();
    await go;
    data.total = 150;
    await paginator.refreshTotal();
    expect(paginator.getSnapshot().total).toBe(150);
    expect(paginator.getSnapshot().items).toEqual([20, 21, 22, 23, 24, 25, 26, 27, 28, 29]); // текущий не стал устаревшим
    expect(load).toHaveBeenCalledTimes(2);
    void paginator.goTo(1);
    expect(load).toHaveBeenCalledTimes(3); // блок 0 устарел
    paginator.destroy();
  });

  it('staleOnTotalChange=false: блоки не устаревают', async () => {
    const { paginator, calls, data, load } = setup({ staleOnTotalChange: false });
    calls[0]?.resolve();
    await flush();
    const go = paginator.goTo(3);
    calls[1]?.resolve();
    await go;
    data.total = 150;
    await paginator.refreshTotal();
    expect(paginator.getSnapshot().total).toBe(150);
    void paginator.goTo(1);
    expect(load).toHaveBeenCalledTimes(2);
    expect(paginator.getSnapshot().items).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    paginator.destroy();
  });

  it('первое появление total не помечает блоки устаревшими', async () => {
    const { paginator, calls, load } = setup();
    calls[0]?.resolve(); // total приходит из fetchTotal позже: undefined -> 100
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    expect(paginator.getSnapshot().items).toHaveLength(10);
    paginator.destroy();
  });

  it('setVisible(false) не шлёт fetchTotal', async () => {
    const { paginator, fetchTotal, calls } = setup();
    paginator.setVisible(false);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(fetchTotal).toHaveBeenCalledTimes(1); // первый запрос ушёл при создании
    paginator.setVisible(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchTotal).toHaveBeenCalledTimes(2);
    void calls;
    paginator.destroy();
  });
});

describe('пагинатор: без fetchTotal', () => {
  it('не делает запросов количества, total берётся из ответа load', async () => {
    const calls: ChunkLoaderArgs[] = [];
    const load = vi.fn((args: ChunkLoaderArgs) => {
      calls.push(args);
      return Promise.resolve({ items: Array.from({ length: args.limit }, (_, i) => args.offset + i), total: 100 });
    });
    const paginator = createPaginator<number>({
      load,
      settings: { pageSize: 10, chunkSize: 20, maxChunks: 5, prefetchPages: 0, refreshIntervalMs: 60_000 },
    });
    await flush();
    expect(paginator.getSnapshot()).toMatchObject({ total: 100, pageCount: 10, status: 'idle' });
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(load).toHaveBeenCalledTimes(1);
    paginator.destroy();
  });
});

describe('пагинатор: слоты и окно', () => {
  it('setSlots: нечётное в границах, мусор игнорируется', async () => {
    const { paginator, calls } = setup({}, 10_000);
    calls[0]?.resolve();
    await flush();
    const len = () => paginator.getSnapshot().window.length;
    expect(len()).toBe(7);
    paginator.setSlots(9);
    expect(len()).toBe(9);
    paginator.setSlots(8); // чётное -> 7
    expect(len()).toBe(7);
    paginator.setSlots(99); // выше max 11
    expect(len()).toBe(11);
    paginator.setSlots(1); // ниже min 5
    expect(len()).toBe(5);
    paginator.setSlots(Number.NaN);
    paginator.setSlots(Number.POSITIVE_INFINITY);
    expect(len()).toBe(5);
    // не число
    Reflect.apply(paginator.setSlots, paginator, ['9']);
    expect(len()).toBe(5);
    paginator.destroy();
  });
});

describe('пагинатор: reset', () => {
  it('сбрасывает страницу, кэш и пересчитывает total', async () => {
    const { paginator, calls, data, load, fetchTotal } = setup();
    calls[0]?.resolve();
    await flush();
    const go = paginator.goTo(3);
    calls[1]?.resolve();
    await go;
    data.total = 30;
    data.size = 30;
    paginator.reset();
    expect(paginator.getSnapshot()).toMatchObject({ page: 1, items: [], status: 'loading' });
    expect(fetchTotal).toHaveBeenCalledTimes(2);
    expect(load).toHaveBeenCalledTimes(3);
    calls[2]?.resolve();
    await flush();
    expect(paginator.getSnapshot()).toMatchObject({ page: 1, total: 30, pageCount: 3, status: 'idle' });
    expect(paginator.getSnapshot().items).toHaveLength(10);
    paginator.destroy();
  });
});

describe('пагинатор: reset и летящий fetchTotal', () => {
  function manual() {
    const calls: Call[] = [];
    const load = vi.fn((args: ChunkLoaderArgs) => {
      return new Promise<{ items: number[]; total?: number }>((resolve, reject) => {
        calls.push({ args, resolve: (total) => resolve(total === undefined ? { items: [1] } : { items: [1], total }), reject });
      });
    });
    const totals: Array<(n: number) => void> = [];
    const fetchTotal = vi.fn(() => new Promise<number>((resolve) => totals.push(resolve)));
    const paginator = createPaginator<number>({ load, fetchTotal, settings: { pageSize: 10, chunkSize: 20, prefetchPages: 0, refreshIntervalMs: 0 } });
    return { paginator, calls, totals, fetchTotal };
  }

  it('reset при летящем fetchTotal шлёт новый запрос, total держится старым до ответа', async () => {
    const { paginator, totals, fetchTotal, calls } = manual();
    totals[0]?.(100);
    await flush();
    expect(paginator.getSnapshot().total).toBe(100);
    void paginator.refreshTotal();
    paginator.reset();
    await flush();
    expect(paginator.getSnapshot().total).toBe(100);
    expect(fetchTotal.mock.calls.length).toBeGreaterThanOrEqual(3);
    calls.at(-1)?.resolve();
    paginator.destroy();
  });

  it('поздний ответ старого fetchTotal не перезаписывает total от загрузчика нового фильтра', async () => {
    const { paginator, totals, calls } = manual();
    await flush();
    expect(totals).toHaveLength(1); // запрос старого фильтра летит
    paginator.reset();
    await flush();
    expect(totals).toHaveLength(2); // новый запрос после reset
    calls.at(-1)?.resolve(42); // загрузчик нового фильтра принёс total
    await flush();
    expect(paginator.getSnapshot().total).toBe(42);
    totals[0]?.(100); // поздний ответ старого фильтра
    await flush();
    expect(paginator.getSnapshot().total).toBe(42);
    totals[1]?.(42);
    await flush();
    expect(paginator.getSnapshot().total).toBe(42);
    paginator.destroy();
  });
});

describe('пагинатор: мусорный номер страницы и неизменяемость снимка', () => {
  it('goTo(undefined | объект | строка | -Infinity) даёт страницу 1 без NaN', async () => {
    const { paginator, calls } = setup();
    calls[0]?.resolve();
    await flush();
    for (const bad of [undefined, {}, 'abc', '5', Number.NEGATIVE_INFINITY]) {
      void paginator.goTo(5);
      expect(paginator.getSnapshot().page).toBe(5);
      void Reflect.apply(paginator.goTo, paginator, [bad]);
      const s = paginator.getSnapshot();
      expect(s.page).toBe(1);
      expect(Number.isNaN(s.page)).toBe(false);
    }
    paginator.destroy();
  });

  it('goTo(+Infinity) переходит на последнюю страницу', async () => {
    const { paginator, calls } = setup();
    calls[0]?.resolve();
    await flush();
    void paginator.goTo(Number.POSITIVE_INFINITY);
    expect(paginator.getSnapshot().page).toBe(paginator.getSnapshot().pageCount);
    paginator.destroy();
  });

  it('items снимка заморожены', async () => {
    const { paginator, calls } = setup();
    calls[0]?.resolve();
    await flush();
    const { items } = paginator.getSnapshot();
    expect(items.length).toBeGreaterThan(0);
    expect(Object.isFrozen(items)).toBe(true);
    paginator.destroy();
  });

  it('снимок и его окно заморожены', async () => {
    const { paginator, calls } = setup();
    calls[0]?.resolve();
    await flush();
    const s = paginator.getSnapshot();
    expect(Object.isFrozen(s)).toBe(true);
    expect(Object.isFrozen(s.window)).toBe(true);
    expect(Object.isFrozen(s.window[0])).toBe(true);
    paginator.destroy();
  });
});

describe('пагинатор: destroy', () => {
  it('гасит таймеры, дальше методы no-op, load не вызывается', async () => {
    const { paginator, calls, load, fetchTotal } = setup();
    calls[0]?.resolve();
    await flush();
    const fn = vi.fn();
    paginator.subscribe(fn);
    const last = paginator.getSnapshot();
    paginator.destroy();
    paginator.destroy();
    expect(vi.getTimerCount()).toBe(0);
    await expect(paginator.goTo(3)).resolves.toBeUndefined();
    await expect(paginator.next()).resolves.toBeUndefined();
    await expect(paginator.prev()).resolves.toBeUndefined();
    await expect(paginator.refreshTotal()).resolves.toBeUndefined();
    paginator.setSlots(9);
    paginator.setVisible(true);
    paginator.reset();
    const off = paginator.subscribe(fn);
    off();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(load).toHaveBeenCalledTimes(1);
    expect(fetchTotal).toHaveBeenCalledTimes(1);
    expect(paginator.getSnapshot()).toBe(last);
    expect(fn).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('destroy во время загрузки: поздний ответ ничего не меняет', async () => {
    const { paginator, calls } = setup();
    const last = paginator.getSnapshot();
    paginator.destroy();
    calls[0]?.resolve(10);
    await flush();
    expect(paginator.getSnapshot()).toBe(last);
    expect(vi.getTimerCount()).toBe(0);
  });
});
