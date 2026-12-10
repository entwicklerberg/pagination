import type { PaginationSettings } from './settings';

const JITTER = 0.1;
const MAX_BACKOFF_MS = 3_600_000;

/** Наблюдатель общего числа записей: периодический дешёвый пересчёт. Без DOM, видимость вкладки сообщает адаптер. */
export interface TotalWatcher {
  /**
   * Запускает наблюдение: сразу берёт значение (если вкладка видима, иначе при возврате),
   * затем пересчитывает по `refreshIntervalMs`. При `0` периодического пересчёта нет: только это одно значение, и если оно не получилось, повторять нужно вручную через `refresh()`.
   */
  start(): void;
  /** Останавливает наблюдение и гасит таймер. Ответ запроса, летевшего в момент остановки, игнорируется; сам запрос не дублируется, если сразу вызвать `start()`. */
  stop(): void;
  /**
   * Перезапуск после смены источника данных (фильтра): как `stop()` + `start()`, но запрос уходит заново,
   * даже если старый ещё летит. Ответ старого запроса игнорируется, текущее значение держится до нового ответа.
   */
  restart(): void;
  /** Ручной пересчёт. Параллельные вызовы дают один запрос. Не бросает: ошибка в `error()`. */
  refresh(): Promise<void>;
  /** Адаптер сообщает видимость вкладки. Скрыта: таймер снят; видима: пересчёт сразу, если интервал истёк. */
  setVisible(visible: boolean): void;
  value(): number | undefined;
  /** Последняя ошибка пересчёта (сбрасывается после успеха). */
  error(): Error | undefined;
  subscribe(fn: () => void): () => void;
}

export interface CreateTotalWatcherArgs {
  fetchTotal: () => Promise<number>;
  settings: PaginationSettings;
  /** Часы (для тестов). По умолчанию `Date.now`. */
  now?: () => number;
  /** Источник случайности в [0, 1) для джиттера (для тестов). По умолчанию `Math.random`. */
  random?: () => number;
}

/**
 * Пустой наблюдатель: используется, когда `fetchTotal` не передан. Никаких запросов и таймеров,
 * `total` приходит только из ответов загрузчика блока (`load` → `total`).
 */
export function createIdleTotalWatcher(): TotalWatcher {
  return {
    start: () => undefined,
    stop: () => undefined,
    restart: () => undefined,
    refresh: () => Promise.resolve(),
    setVisible: () => undefined,
    value: () => undefined,
    error: () => undefined,
    subscribe: () => () => undefined,
  };
}

/** Число страниц по `total`. Нет данных, 0 и мусор дают одну страницу. */
export function pageCountFor(total: number | undefined, pageSize: number): number {
  if (total === undefined || !Number.isFinite(total) || total <= 0) return 1;
  return Math.max(1, Math.ceil(total / pageSize));
}

/** Зажимает номер страницы в `[1, pageCount]`; не число (NaN, `undefined`, строка, объект) даёт 1. */
export function clampPage(page: number, pageCount: number): number {
  if (typeof page !== 'number') return 1;
  const last = Number.isFinite(pageCount) && pageCount >= 1 ? Math.floor(pageCount) : 1;
  if (Number.isNaN(page)) return 1;
  return Math.min(Math.max(Math.trunc(page), 1), last);
}

function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

export function createTotalWatcher(args: CreateTotalWatcherArgs): TotalWatcher {
  const { fetchTotal, settings, now = Date.now, random = Math.random } = args;
  const interval = settings.refreshIntervalMs;
  const listeners = new Set<() => void>();

  let current: number | undefined;
  let lastError: Error | undefined;
  let running = false;
  let visible = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inflight: Promise<void> | undefined;
  /** Реальный сетевой запрос. Переживает stop(), чтобы stop/start не слали вторую копию параллельно. */
  let fetching: Promise<number> | undefined;
  let failures = 0;
  let nextDueAt = 0;
  /** Растёт при stop(): ответы запросов прошлого запуска игнорируются. */
  let epoch = 0;

  function notify(): void {
    for (const fn of [...listeners]) {
      try {
        fn();
      } catch {
        // подписчик не должен ломать наблюдатель
      }
    }
  }

  function clearTimer(): void {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  }

  function armTimer(delay: number): void {
    clearTimer();
    timer = setTimeout(() => {
      timer = undefined;
      void refresh();
    }, delay);
  }

  function jittered(base: number): number {
    const r = random();
    const unit = Number.isFinite(r) ? Math.min(Math.max(r, 0), 1) : 0.5;
    return Math.round(base * (1 + (unit * 2 - 1) * JITTER));
  }

  /** Планирует следующий пересчёт после запроса. */
  function schedule(): void {
    clearTimer();
    if (!running) return;
    if (interval === 0) {
      nextDueAt = Number.POSITIVE_INFINITY;
      return;
    }
    const base = failures > 0 ? Math.min(interval * 2 ** failures, Math.max(MAX_BACKOFF_MS, interval)) : interval;
    const delay = jittered(base);
    nextDueAt = now() + delay;
    if (visible) armTimer(delay);
  }

  function rawFetch(): Promise<number> {
    if (fetching) return fetching;
    const p = (async (): Promise<number> => fetchTotal())();
    fetching = p;
    const clear = (): void => {
      if (fetching === p) fetching = undefined;
    };
    p.then(clear, clear);
    return p;
  }

  function refresh(): Promise<void> {
    if (inflight) return inflight;
    clearTimer();
    const mine = epoch;
    const request = (async (): Promise<void> => {
      let changed: boolean;
      try {
        const n = await rawFetch();
        if (!Number.isSafeInteger(n) || n < 0) throw new TypeError('fetchTotal вернул не целое неотрицательное число');
        if (mine !== epoch) return;
        changed = n !== current || lastError !== undefined;
        current = n;
        lastError = undefined;
        failures = 0;
      } catch (e) {
        if (mine !== epoch) return;
        lastError = toError(e);
        failures += 1;
        changed = true;
      }
      inflight = undefined;
      schedule();
      if (changed) notify();
    })();
    inflight = request;
    return request;
  }

  function start(): void {
    if (running) return;
    running = true;
    nextDueAt = 0;
    if (visible) void refresh();
  }

  function stop(): void {
    running = false;
    epoch += 1;
    inflight = undefined;
    clearTimer();
  }

  return {
    start,
    stop,
    refresh,
    restart(): void {
      stop();
      fetching = undefined;
      failures = 0; // откат ошибок старого источника к новому не относится
      start();
    },
    setVisible(next: boolean): void {
      if (next === visible) return;
      visible = next;
      if (!running) return;
      if (!visible) {
        clearTimer();
        return;
      }
      if (inflight || interval === 0 && nextDueAt !== 0) return;
      const wait = nextDueAt - now();
      if (wait <= 0) void refresh();
      else armTimer(wait);
    },
    value: () => current,
    error: () => lastError,
    subscribe(fn: () => void): () => void {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}
