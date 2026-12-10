import { createChunkStore, type ChunkLoader, type ChunkStatus } from './chunks';
import { resolveSettings, type PaginationSettingsInput } from './settings';
import { clampPage, createIdleTotalWatcher, createTotalWatcher, pageCountFor } from './total';
import { buildPageWindow, type PageItem } from './window';

/** Снимок состояния пагинатора. Неизменяемый: при отсутствии изменений `getSnapshot()` возвращает тот же объект. */
export interface PaginatorSnapshot<T> {
  /** Текущая страница, от 1. */
  page: number;
  /** Число страниц (минимум 1). */
  pageCount: number;
  /** Общее число записей; `undefined`, пока неизвестно. */
  total: number | undefined;
  /** Записи текущей страницы. Пусто, пока блок не загружен. */
  items: readonly T[];
  /** Окно панели страниц. */
  window: readonly PageItem[];
  /** Состояние загрузки текущего блока. */
  status: ChunkStatus;
  /** Ошибка загрузки текущего блока. */
  error: Error | undefined;
}

/** Контроллер пагинации: хранилище блоков, наблюдатель `total` и снимок состояния. Без DOM. */
export interface Paginator<T> {
  /** Текущий снимок (подходит как `getSnapshot` для `useSyncExternalStore`). Ссылка стабильна, пока состояние не изменилось. */
  getSnapshot(): PaginatorSnapshot<T>;
  /** Подписка на изменения снимка. Исключения подписчиков игнорируются. Возвращает функцию отписки. */
  subscribe(fn: () => void): () => void;
  /** Переход на страницу. Номер зажимается в `[1, pageCount]` (не число и NaN дают 1, +Infinity даёт последнюю страницу). Не бросает; ошибки видны в снимке. */
  goTo(page: number): Promise<void>;
  /** `goTo(page + 1)`. */
  next(): Promise<void>;
  /** `goTo(page - 1)`. */
  prev(): Promise<void>;
  /**
   * Число слотов панели страниц. Не число и не конечное игнорируется;
   * дробное округляется вниз, чётное уменьшается на 1, результат зажимается в `[minSlots, maxSlots]`.
   */
  setSlots(slots: number): void;
  /** Видимость вкладки (сообщает адаптер): скрытая вкладка не опрашивает `fetchTotal`. */
  setVisible(visible: boolean): void;
  /** Ручной пересчёт `total`. Не бросает. */
  refreshTotal(): Promise<void>;
  /** Сброс: страница 1, кэш очищен, `total` пересчитывается (например, после смены фильтра). */
  reset(): void;
  /** Останавливает таймеры и запросы. Дальше все методы ничего не делают, `getSnapshot` отдаёт последний снимок. Повторный вызов безопасен. */
  destroy(): void;
}

/** Аргументы `createPaginator`. */
export interface CreatePaginatorArgs<T> {
  /** Загрузчик блока (может вернуть `total`). */
  load: ChunkLoader<T>;
  /**
   * Дешёвый запрос общего числа записей. Необязательный: если не передан, `total` берётся
   * из ответов `load` (поле `total`), и отдельных запросов количества нет.
   */
  fetchTotal?: () => Promise<number>;
  /** Настройки (проверяются `resolveSettings`). */
  settings?: PaginationSettingsInput;
  /**
   * Ключ данных (например, сериализованный фильтр). Ядро его только принимает и не отслеживает:
   * при смене ключа сброс вызывает адаптер через `reset()` (или пересоздаёт пагинатор).
   */
  resetKey?: string;
}

const EMPTY_ITEMS: readonly never[] = Object.freeze([]);

function sameWindow(a: readonly PageItem[], b: readonly PageItem[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((x, i) => {
    const y = b[i];
    if (y === undefined || x.type !== y.type) return false;
    if (x.type === 'page' && y.type === 'page') return x.page === y.page && x.current === y.current;
    return x.type === 'dots' && y.type === 'dots' && x.side === y.side;
  });
}

/** Создаёт пагинатор: сразу запускает наблюдение за `total` и загрузку первой страницы. */
export function createPaginator<T>(args: CreatePaginatorArgs<T>): Paginator<T> {
  const settings = resolveSettings(args.settings);
  const pagesPerChunk = Math.max(1, Math.floor(settings.chunkSize / settings.pageSize));
  const chunkOf = (page: number): number => Math.floor((page - 1) / pagesPerChunk);

  const listeners = new Set<() => void>();
  let page = 1;
  let slots = settings.slots;
  let total: number | undefined;
  let destroyed = false;

  const chunks = createChunkStore<T>({
    load: args.load,
    settings,
    onTotal: (n) => applyTotal(n),
  });
  const fetchTotal = args.fetchTotal;
  const watcher = fetchTotal === undefined ? createIdleTotalWatcher() : createTotalWatcher({ fetchTotal, settings });

  function build(): PaginatorSnapshot<T> {
    const pageCount = pageCountFor(total, settings.pageSize);
    const items = buildPageWindow({ current: page, pageCount, slots }).map((item) => Object.freeze(item));
    return Object.freeze({
      page,
      pageCount,
      total,
      items: chunks.getPageItems(page) ?? EMPTY_ITEMS,
      window: Object.freeze(items),
      status: chunks.status(),
      error: chunks.error(),
    });
  }

  let snapshot = build();

  function update(): void {
    if (destroyed) return;
    const next = build();
    const same =
      next.page === snapshot.page &&
      next.pageCount === snapshot.pageCount &&
      next.total === snapshot.total &&
      next.items === snapshot.items &&
      next.status === snapshot.status &&
      next.error === snapshot.error &&
      sameWindow(next.window, snapshot.window);
    if (same) return;
    snapshot = sameWindow(next.window, snapshot.window) ? Object.freeze({ ...next, window: snapshot.window }) : next;
    for (const fn of [...listeners]) {
      try {
        fn();
      } catch {
        // подписчик не должен ломать контроллер и остальных подписчиков
      }
    }
  }

  function applyTotal(next: number): void {
    if (destroyed || next === total) return;
    const previous = total;
    total = next;
    if (previous !== undefined && settings.staleOnTotalChange) chunks.markStale(chunkOf(page));
    const pageCount = pageCountFor(total, settings.pageSize);
    if (page > pageCount) {
      page = clampPage(page, pageCount);
      void chunks.ensurePage(page);
    }
    update();
  }

  const unsubscribeChunks = chunks.subscribe(update);
  const unsubscribeTotal = watcher.subscribe(() => {
    const value = watcher.value();
    if (value !== undefined) applyTotal(value);
    update();
  });
  watcher.start();
  void chunks.ensurePage(page);
  update();

  function goTo(target: number): Promise<void> {
    if (destroyed) return Promise.resolve();
    const wanted = typeof target === 'number' && !Number.isNaN(target) ? target : 1; // ±Infinity зажимает clampPage
    page = clampPage(wanted, pageCountFor(total, settings.pageSize));
    const loading = chunks.ensurePage(page);
    update();
    return loading;
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(fn: () => void): () => void {
      if (destroyed) return () => undefined;
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    goTo,
    next: () => goTo(page + 1),
    prev: () => goTo(page - 1),
    setSlots(value: number): void {
      if (destroyed || typeof value !== 'number' || !Number.isFinite(value)) return;
      const whole = Math.floor(value);
      const odd = whole % 2 === 0 ? whole - 1 : whole;
      slots = Math.min(settings.maxSlots, Math.max(settings.minSlots, odd));
      update();
    },
    setVisible(visible: boolean): void {
      if (!destroyed) watcher.setVisible(visible);
    },
    refreshTotal: () => (destroyed ? Promise.resolve() : watcher.refresh()),
    reset(): void {
      if (destroyed) return;
      page = 1;
      chunks.reset();
      watcher.restart(); // total не обнуляется: держим старый до ответа по новому фильтру
      void chunks.ensurePage(1);
      update();
    },
    destroy(): void {
      if (destroyed) return;
      unsubscribeChunks();
      unsubscribeTotal();
      watcher.stop();
      chunks.destroy();
      listeners.clear();
      destroyed = true;
    },
  };
}
