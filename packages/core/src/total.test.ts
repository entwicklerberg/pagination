import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveSettings } from './settings';
import { clampPage, createTotalWatcher, pageCountFor } from './total';

const INTERVAL = 60_000;
const settings = (refreshIntervalMs = INTERVAL) => resolveSettings({ refreshIntervalMs });

function setup(opts: { interval?: number; random?: number; values?: Array<number | Error> } = {}) {
  const values = [...(opts.values ?? [])];
  let last: number = 100;
  const fetchTotal = vi.fn(async (): Promise<number> => {
    const next = values.shift();
    if (next instanceof Error) throw next;
    if (next !== undefined) last = next;
    return last;
  });
  const watcher = createTotalWatcher({
    fetchTotal,
    settings: settings(opts.interval),
    random: () => opts.random ?? 0.5, // 0.5 = джиттер 0
  });
  return { watcher, fetchTotal, values };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('total: пересчёт по интервалу', () => {
  it('start сразу берёт значение, затем пересчитывает по интервалу', async () => {
    const { watcher, fetchTotal } = setup({ values: [100, 150] });
    const fn = vi.fn();
    watcher.subscribe(fn);
    expect(watcher.value()).toBeUndefined();
    watcher.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(watcher.value()).toBe(100);
    expect(fetchTotal).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(INTERVAL - 1);
    expect(fetchTotal).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(watcher.value()).toBe(150);
    expect(fn).toHaveBeenCalledTimes(2);
    watcher.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('подписчики не уведомляются, если число не изменилось', async () => {
    const { watcher } = setup({ values: [100, 100] });
    const fn = vi.fn();
    watcher.start();
    await vi.advanceTimersByTimeAsync(0);
    watcher.subscribe(fn);
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(fn).not.toHaveBeenCalled();
    watcher.stop();
  });

  it('повторный start ничего не дублирует', async () => {
    const { watcher, fetchTotal } = setup();
    watcher.start();
    watcher.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchTotal).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(1);
    watcher.stop();
  });

  it('refreshIntervalMs 0: одно начальное значение и ни одного таймера', async () => {
    const { watcher, fetchTotal } = setup({ interval: 0 });
    watcher.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(watcher.value()).toBe(100);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10 * 3_600_000);
    expect(fetchTotal).toHaveBeenCalledTimes(1);
    watcher.setVisible(false);
    watcher.setVisible(true);
    expect(vi.getTimerCount()).toBe(0);
    await watcher.refresh(); // ручной всё равно работает
    expect(fetchTotal).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
    watcher.stop();
  });

  it('stop гасит таймер; после stop ничего не пересчитывается', async () => {
    const { watcher, fetchTotal } = setup();
    watcher.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(1);
    watcher.stop();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(5 * INTERVAL);
    expect(fetchTotal).toHaveBeenCalledTimes(1);
  });

  it('ответ, пришедший после stop, игнорируется и таймер не создаётся', async () => {
    let resolve: (n: number) => void = () => undefined;
    const watcher = createTotalWatcher({
      fetchTotal: () => new Promise<number>((r) => (resolve = r)),
      settings: settings(),
    });
    watcher.start();
    watcher.stop();
    resolve(42);
    await vi.advanceTimersByTimeAsync(0);
    expect(watcher.value()).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ошибка, пришедшая после stop, игнорируется', async () => {
    let reject: (e: Error) => void = () => undefined;
    const watcher = createTotalWatcher({
      fetchTotal: () => new Promise<number>((_, r) => (reject = r)),
      settings: settings(),
    });
    watcher.start();
    watcher.stop();
    reject(new Error('late'));
    await vi.advanceTimersByTimeAsync(0);
    expect(watcher.error()).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stop/start подряд (StrictMode) не шлёт второй запрос параллельно', async () => {
    let resolve: (n: number) => void = () => undefined;
    const fetchTotal = vi.fn(() => new Promise<number>((r) => (resolve = r)));
    const watcher = createTotalWatcher({ fetchTotal, settings: settings() });
    watcher.start();
    watcher.stop();
    watcher.start();
    expect(fetchTotal).toHaveBeenCalledTimes(1);
    resolve(9);
    await vi.advanceTimersByTimeAsync(0);
    expect(watcher.value()).toBe(9);
    watcher.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stop без start безопасен; после stop можно снова start', async () => {
    const { watcher, fetchTotal } = setup();
    watcher.stop();
    watcher.start();
    await vi.advanceTimersByTimeAsync(0);
    watcher.stop();
    watcher.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchTotal).toHaveBeenCalledTimes(2);
    watcher.stop();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('total: джиттер ±10 %', () => {
  it.each([
    [0, 0.9 * INTERVAL],
    [0.5, INTERVAL],
    [1, 1.1 * INTERVAL],
  ])('random %s даёт задержку %s мс', async (random, expected) => {
    const { watcher, fetchTotal } = setup({ random });
    watcher.start();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(expected - 1);
    expect(fetchTotal).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchTotal).toHaveBeenCalledTimes(2);
    watcher.stop();
  });

  it('некорректный random не ломает расчёт', async () => {
    const watcher = createTotalWatcher({ fetchTotal: async () => 1, settings: settings(), random: () => NaN });
    watcher.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(1);
    watcher.stop();
  });
});

describe('total: видимость вкладки', () => {
  it('скрытая вкладка: таймер снят; возврат после истечения интервала пересчитывает сразу', async () => {
    const { watcher, fetchTotal } = setup({ values: [100, 200] });
    watcher.start();
    await vi.advanceTimersByTimeAsync(0);
    watcher.setVisible(false);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(3 * INTERVAL);
    expect(fetchTotal).toHaveBeenCalledTimes(1);
    watcher.setVisible(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchTotal).toHaveBeenCalledTimes(2);
    expect(watcher.value()).toBe(200);
    watcher.stop();
  });

  it('возврат до истечения интервала: ждёт остаток, а не пересчитывает', async () => {
    const { watcher, fetchTotal } = setup();
    watcher.start();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(20_000);
    watcher.setVisible(false);
    await vi.advanceTimersByTimeAsync(10_000);
    watcher.setVisible(true);
    expect(fetchTotal).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(INTERVAL - 30_000 - 1);
    expect(fetchTotal).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchTotal).toHaveBeenCalledTimes(2);
    watcher.stop();
  });

  it('start при скрытой вкладке ждёт возвращения', async () => {
    const { watcher, fetchTotal } = setup();
    watcher.setVisible(false);
    watcher.start();
    await vi.advanceTimersByTimeAsync(5 * INTERVAL);
    expect(fetchTotal).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    watcher.setVisible(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchTotal).toHaveBeenCalledTimes(1);
    watcher.stop();
  });

  it('вкладка скрыта во время запроса: после ответа таймер не ставится', async () => {
    let resolve: (n: number) => void = () => undefined;
    const watcher = createTotalWatcher({
      fetchTotal: () => new Promise<number>((r) => (resolve = r)),
      settings: settings(),
    });
    watcher.start();
    watcher.setVisible(false);
    resolve(7);
    await vi.advanceTimersByTimeAsync(0);
    expect(watcher.value()).toBe(7);
    expect(vi.getTimerCount()).toBe(0);
    watcher.setVisible(true); // интервал ещё не истёк
    expect(vi.getTimerCount()).toBe(1);
    watcher.stop();
  });

  it('возврат во время запроса не запускает второй', async () => {
    let resolve: (n: number) => void = () => undefined;
    const fetchTotal = vi.fn(() => new Promise<number>((r) => (resolve = r)));
    const watcher = createTotalWatcher({ fetchTotal, settings: settings() });
    watcher.start();
    watcher.setVisible(false);
    watcher.setVisible(true);
    expect(fetchTotal).toHaveBeenCalledTimes(1);
    resolve(1);
    await vi.advanceTimersByTimeAsync(0);
    watcher.stop();
  });

  it('setVisible без start и с тем же значением ничего не делает', () => {
    const { watcher, fetchTotal } = setup();
    watcher.setVisible(true);
    watcher.setVisible(false);
    watcher.setVisible(true);
    expect(fetchTotal).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('total: ошибки и откат', () => {
  it('откат ×2 до потолка 1 час, сброс после успеха', async () => {
    const boom = new Error('db');
    const { watcher, fetchTotal } = setup({ values: [10, boom, boom, boom, boom, boom, boom, 20] });
    watcher.start();
    await vi.advanceTimersByTimeAsync(0); // успех (10)
    // ожидаемые задержки до каждого следующего запроса: 60с (после успеха), затем ×2, ×4, ... до потолка 1 ч
    const expected = [1, 2, 4, 8, 16, 32].map((k) => k * INTERVAL).concat(3_600_000);
    for (const ms of expected) {
      const calls = fetchTotal.mock.calls.length;
      await vi.advanceTimersByTimeAsync(ms - 1);
      expect(fetchTotal).toHaveBeenCalledTimes(calls);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchTotal).toHaveBeenCalledTimes(calls + 1);
    }
    expect(watcher.value()).toBe(20); // последняя из очереди: успех
    expect(watcher.error()).toBeUndefined();
    // после успеха интервал обычный
    const calls = fetchTotal.mock.calls.length;
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(fetchTotal).toHaveBeenCalledTimes(calls + 1);
    watcher.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ошибка сохраняет прежнее значение, error() доступна, подписчики уведомлены', async () => {
    const { watcher } = setup({ values: [10, new Error('down')] });
    const fn = vi.fn();
    watcher.start();
    await vi.advanceTimersByTimeAsync(0);
    watcher.subscribe(fn);
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(watcher.value()).toBe(10);
    expect(watcher.error()?.message).toBe('down');
    expect(fn).toHaveBeenCalledTimes(1);
    watcher.stop();
  });

  it('не-Error в reject превращается в Error; мусорное число считается ошибкой', async () => {
    const fetchTotal = vi.fn<() => Promise<number>>();
    fetchTotal.mockRejectedValueOnce('строка');
    fetchTotal.mockResolvedValueOnce(-3);
    fetchTotal.mockResolvedValueOnce(1.5);
    fetchTotal.mockResolvedValueOnce(NaN);
    const watcher = createTotalWatcher({ fetchTotal, settings: settings() });
    await watcher.refresh();
    expect(watcher.error()?.message).toBe('строка');
    for (let i = 0; i < 3; i++) {
      await watcher.refresh();
      expect(watcher.error()).toBeInstanceOf(TypeError);
      expect(watcher.value()).toBeUndefined();
    }
  });

  it('потолок не меньше самого интервала, если тот больше часа', async () => {
    const { watcher, fetchTotal } = setup({ interval: 7_200_000, values: [1, new Error('x'), new Error('x')] });
    watcher.start();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(7_200_000);
    expect(fetchTotal).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(7_200_000 - 1);
    expect(fetchTotal).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchTotal).toHaveBeenCalledTimes(3);
    watcher.stop();
  });
});

describe('total: ручной refresh и дедупликация', () => {
  it('параллельные refresh() дают один запрос', async () => {
    let resolve: (n: number) => void = () => undefined;
    const fetchTotal = vi.fn(() => new Promise<number>((r) => (resolve = r)));
    const watcher = createTotalWatcher({ fetchTotal, settings: settings() });
    const a = watcher.refresh();
    const b = watcher.refresh();
    expect(fetchTotal).toHaveBeenCalledTimes(1);
    resolve(5);
    await Promise.all([a, b]);
    expect(watcher.value()).toBe(5);
    const c = watcher.refresh(); // после завершения новый запрос разрешён
    expect(fetchTotal).toHaveBeenCalledTimes(2);
    resolve(6);
    await c;
  });

  it('refresh не бросает при ошибке', async () => {
    const { watcher } = setup({ values: [new Error('x')] });
    await expect(watcher.refresh()).resolves.toBeUndefined();
  });

  it('ручной refresh при работающем наблюдателе переносит следующий запуск от текущего момента', async () => {
    const { watcher, fetchTotal } = setup();
    watcher.start();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(40_000);
    await watcher.refresh();
    expect(fetchTotal).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(1); // один таймер, не два
    await vi.advanceTimersByTimeAsync(INTERVAL - 1);
    expect(fetchTotal).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchTotal).toHaveBeenCalledTimes(3);
    watcher.stop();
  });

  it('падение подписчика не ломает наблюдатель', async () => {
    const { watcher } = setup();
    watcher.subscribe(() => {
      throw new Error('listener');
    });
    await watcher.refresh();
    expect(watcher.value()).toBe(100);
  });

  it('отписка работает', async () => {
    const { watcher } = setup({ values: [1, 2] });
    const fn = vi.fn();
    const off = watcher.subscribe(fn);
    off();
    await watcher.refresh();
    expect(fn).not.toHaveBeenCalled();
  });
});

describe('total: страницы и уменьшение total (фокус ревью п. 2)', () => {
  it('pageCountFor: 0, undefined и отрицательный total дают одну страницу', () => {
    expect(pageCountFor(0, 10)).toBe(1);
    expect(pageCountFor(undefined, 10)).toBe(1);
    expect(pageCountFor(-5, 10)).toBe(1);
    expect(pageCountFor(NaN, 10)).toBe(1);
    expect(pageCountFor(1, 10)).toBe(1);
    expect(pageCountFor(10, 10)).toBe(1);
    expect(pageCountFor(11, 10)).toBe(2);
    expect(pageCountFor(10_000, 10)).toBe(1000);
  });

  it('clampPage зажимает номер в [1, pageCount], мусор даёт 1', () => {
    expect(clampPage(5, 3)).toBe(3);
    expect(clampPage(0, 3)).toBe(1);
    expect(clampPage(-7, 3)).toBe(1);
    expect(clampPage(2.9, 3)).toBe(2);
    expect(clampPage(NaN, 3)).toBe(1);
    expect(clampPage(Infinity, 3)).toBe(3);
    expect(clampPage(2, 0)).toBe(1);
  });

  it('clampPage: не число (undefined, объект, строка) даёт 1', () => {
    expect(Reflect.apply(clampPage, undefined, [undefined, 3])).toBe(1);
    expect(Reflect.apply(clampPage, undefined, [{}, 3])).toBe(1);
    expect(Reflect.apply(clampPage, undefined, ['abc', 3])).toBe(1);
    expect(Reflect.apply(clampPage, undefined, ['2', 3])).toBe(1);
  });

  it('restart во время летящего запроса: старый ответ игнорируется, новый запрос уходит заново', async () => {
    const resolvers: Array<(n: number) => void> = [];
    const fetchTotal = vi.fn(() => new Promise<number>((resolve) => resolvers.push(resolve)));
    const watcher = createTotalWatcher({ fetchTotal, settings: settings(0) });
    watcher.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchTotal).toHaveBeenCalledTimes(1);
    watcher.restart();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchTotal).toHaveBeenCalledTimes(2);
    resolvers[1]?.(30);
    await vi.advanceTimersByTimeAsync(0);
    expect(watcher.value()).toBe(30);
    resolvers[0]?.(100); // поздний ответ старого запроса
    await vi.advanceTimersByTimeAsync(0);
    expect(watcher.value()).toBe(30);
    watcher.stop();
  });

  it('total уменьшился ниже текущей страницы: страница зажимается в новую последнюю', async () => {
    const { watcher } = setup({ values: [10_000, 55] });
    watcher.start();
    await vi.advanceTimersByTimeAsync(0);
    const current = 800;
    expect(clampPage(current, pageCountFor(watcher.value(), 10))).toBe(800);
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(watcher.value()).toBe(55);
    expect(clampPage(current, pageCountFor(watcher.value(), 10))).toBe(6);
    watcher.stop();
  });

  it('total стал 0: одна страница без ошибок', async () => {
    const { watcher } = setup({ values: [500, 0] });
    watcher.start();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(watcher.value()).toBe(0);
    expect(clampPage(30, pageCountFor(watcher.value(), 10))).toBe(1);
    watcher.stop();
  });
});

describe('createIdleTotalWatcher', () => {
  it('ничего не делает: нет запросов, нет таймеров, значение пустое', async () => {
    const { createIdleTotalWatcher } = await import('./total');
    const w = createIdleTotalWatcher();
    const seen: number[] = [];
    const unsubscribe = w.subscribe(() => seen.push(1));
    w.start();
    w.setVisible(false);
    w.setVisible(true);
    await w.refresh();
    w.restart();
    w.stop();
    unsubscribe();
    expect(w.value()).toBeUndefined();
    expect(w.error()).toBeUndefined();
    expect(seen).toEqual([]);
  });
});
