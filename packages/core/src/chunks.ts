import type { PaginationSettings } from './settings';

/** Аргументы загрузчика блока. `signal` срабатывает, когда ответ уже не нужен. */
export interface ChunkLoaderArgs {
  offset: number;
  limit: number;
  signal: AbortSignal;
}

/** Загрузчик блока: приложение ходит в свой API. Может вернуть `total`. */
export type ChunkLoader<T> = (args: ChunkLoaderArgs) => Promise<{ items: readonly T[]; total?: number }>;

/** Состояние загрузки блока, нужного для текущей страницы. Префетч сюда не попадает. */
export type ChunkStatus = 'idle' | 'loading' | 'error';

/** Хранилище блоков: кэш LRU, дедупликация, отмена устаревших, префетч. Без DOM. */
export interface ChunkStore<T> {
  /** Записи страницы из кэша, без запроса. `undefined`, если блока нет или он устарел. Один и тот же массив на одну страницу. */
  getPageItems(page: number): readonly T[] | undefined;
  /**
   * Гарантирует, что блок страницы загружен. Не бросает: ошибка видна в `status()`/`error()`,
   * повтор это новый вызов. Вызов для другой страницы отменяет ещё не нужные запросы.
   * Неверный номер страницы (не целое, меньше 1) игнорируется.
   */
  ensurePage(page: number): Promise<void>;
  /** Помечает блоки устаревшими (кроме блока с индексом `exceptChunk`). Грузятся заново лениво, при заходе. */
  markStale(exceptChunk?: number): void;
  /** Отменяет запросы и очищает кэш и ошибку. */
  reset(): void;
  /** Как `reset`, и дальше хранилище ничего не делает. */
  destroy(): void;
  status(): ChunkStatus;
  error(): Error | undefined;
  subscribe(fn: () => void): () => void;
}

export interface CreateChunkStoreArgs<T> {
  load: ChunkLoader<T>;
  settings: PaginationSettings;
  /** Получает корректный `total` из ответа загрузчика (целое, не меньше 0). */
  onTotal?: (total: number) => void;
}

interface Entry<T> {
  items: readonly T[];
  stale: boolean;
  pages: Map<number, readonly T[]>;
}

interface Flight {
  controller: AbortController;
  promise: Promise<void>;
  stale: boolean;
  /** Префетч: ошибки тихие, статус не меняется. */
  prefetch: boolean;
}

function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

export function createChunkStore<T>(args: CreateChunkStoreArgs<T>): ChunkStore<T> {
  const { load, settings, onTotal } = args;
  const { pageSize, chunkSize, maxChunks, prefetchPages } = settings;
  const pagesPerChunk = Math.max(1, Math.floor(chunkSize / pageSize));

  const cache = new Map<number, Entry<T>>(); // порядок вставки = порядок свежести (LRU)
  const flights = new Map<number, Flight>();
  const listeners = new Set<() => void>();
  let targetPage: number | undefined;
  let lastError: Error | undefined;
  /** Индекс последнего блока, если загрузчик уже вернул неполный блок. */
  let endChunk: number | undefined;
  let destroyed = false;

  const chunkOf = (page: number): number => Math.floor((page - 1) / pagesPerChunk);
  const isValidPage = (page: number): boolean => Number.isSafeInteger(page) && page >= 1;
  const targetChunk = (): number | undefined => (targetPage === undefined ? undefined : chunkOf(targetPage));

  function notify(): void {
    for (const fn of [...listeners]) {
      try {
        fn();
      } catch {
        // подписчик не должен ломать хранилище и остальных подписчиков
      }
    }
  }

  function isFresh(chunk: number): boolean {
    const entry = cache.get(chunk);
    return entry !== undefined && !entry.stale;
  }

  function status(): ChunkStatus {
    if (lastError) return 'error';
    const t = targetChunk();
    const flight = t === undefined ? undefined : flights.get(t);
    return flight && !flight.prefetch ? 'loading' : 'idle';
  }

  function abortFlight(chunk: number, flight: Flight): void {
    flights.delete(chunk);
    flight.controller.abort();
  }

  /** Вытесняет самые давние блоки. Текущий и только что загруженный всегда самые свежие, их это не касается. */
  function evict(): void {
    while (cache.size > maxChunks) {
      for (const key of cache.keys()) {
        cache.delete(key);
        break;
      }
    }
  }

  /** Индекс блока, который нужно префетчить для страницы, или `undefined`. */
  function prefetchTarget(page: number): number | undefined {
    if (prefetchPages <= 0 || maxChunks < 2) return undefined;
    const chunk = chunkOf(page);
    if ((page - 1) % pagesPerChunk < pagesPerChunk - prefetchPages) return undefined;
    if (endChunk !== undefined && chunk >= endChunk) return undefined;
    return chunk + 1;
  }

  function maybePrefetch(page: number): void {
    const next = prefetchTarget(page);
    if (next === undefined || isFresh(next) || flights.has(next)) return;
    startLoad(next, true);
  }

  async function run(chunk: number, flight: Flight): Promise<void> {
    let items: readonly T[] | undefined;
    let total: unknown;
    let failure: Error | undefined;
    try {
      const result = await load({ offset: chunk * chunkSize, limit: chunkSize, signal: flight.controller.signal });
      if (!Array.isArray(result.items)) throw new TypeError('Загрузчик блока вернул items не массивом');
      items = result.items;
      total = result.total;
    } catch (e) {
      failure = toError(e);
    }
    // Отменённый, сброшенный или заменённый запрос не трогает ни кэш, ни статус.
    if (flights.get(chunk) !== flight || flight.controller.signal.aborted || destroyed) return;
    flights.delete(chunk);

    if (items === undefined) {
      if (!flight.prefetch && targetChunk() === chunk) lastError = failure;
      notify();
      return;
    }
    cache.delete(chunk);
    cache.set(chunk, { items, stale: flight.stale, pages: new Map() });
    if (items.length < chunkSize) endChunk = endChunk === undefined ? chunk : Math.min(endChunk, chunk);
    else if (endChunk !== undefined && chunk >= endChunk) endChunk = undefined; // список вырос
    evict();
    if (typeof total === 'number' && Number.isSafeInteger(total) && total >= 0) {
      try {
        onTotal?.(total);
      } catch {
        // колбэк приложения не должен ломать загрузку
      }
    }
    notify();
    if (!flight.stale && targetPage !== undefined && targetChunk() === chunk) maybePrefetch(targetPage);
  }

  function startLoad(chunk: number, prefetch: boolean): Flight {
    const flight: Flight = { controller: new AbortController(), promise: Promise.resolve(), stale: false, prefetch };
    flights.set(chunk, flight);
    const aborted = new Promise<void>((resolve) => {
      flight.controller.signal.addEventListener('abort', () => resolve(), { once: true });
    });
    // Отменённый запрос завершается сразу: вызывающий не ждёт загрузчик, который мог проигнорировать signal.
    flight.promise = Promise.race([run(chunk, flight), aborted]);
    return flight;
  }

  function ensurePage(page: number): Promise<void> {
    if (destroyed || !isValidPage(page)) return Promise.resolve();
    const chunk = chunkOf(page);
    const before = status();
    targetPage = page;
    lastError = undefined;
    const keepPrefetch = prefetchTarget(page);
    for (const [key, flight] of [...flights]) if (key !== chunk && key !== keepPrefetch) abortFlight(key, flight);

    const entry = cache.get(chunk);
    if (entry && !entry.stale) {
      cache.delete(chunk);
      cache.set(chunk, entry);
      maybePrefetch(page);
      if (before !== status()) notify();
      return Promise.resolve();
    }
    let existing = flights.get(chunk);
    if (existing?.stale) {
      // запрос начат до markStale: его ответ был бы устаревшим, грузим заново
      abortFlight(chunk, existing);
      existing = undefined;
    }
    if (existing) existing.prefetch = false; // пользователь пришёл в блок, который префетчился
    const flight = existing ?? startLoad(chunk, false);
    notify();
    return flight.promise;
  }

  function getPageItems(page: number): readonly T[] | undefined {
    if (destroyed || !isValidPage(page)) return undefined;
    const entry = cache.get(chunkOf(page));
    if (!entry || entry.stale) return undefined;
    const cached = entry.pages.get(page);
    if (cached) return cached;
    const start = ((page - 1) % pagesPerChunk) * pageSize;
    const slice = Object.freeze(entry.items.slice(start, start + pageSize));
    entry.pages.set(page, slice);
    return slice;
  }

  function markStale(exceptChunk?: number): void {
    if (destroyed) return;
    for (const [key, entry] of cache) if (key !== exceptChunk) entry.stale = true;
    for (const [key, flight] of flights) if (key !== exceptChunk) flight.stale = true;
    endChunk = undefined;
    notify();
  }

  function clear(): void {
    for (const [key, flight] of [...flights]) abortFlight(key, flight);
    cache.clear();
    targetPage = undefined;
    lastError = undefined;
    endChunk = undefined;
  }

  return {
    getPageItems,
    ensurePage,
    markStale,
    reset(): void {
      if (destroyed) return;
      clear();
      notify();
    },
    destroy(): void {
      if (destroyed) return;
      clear();
      destroyed = true;
      listeners.clear();
    },
    status,
    error: () => lastError,
    subscribe(fn: () => void): () => void {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}
