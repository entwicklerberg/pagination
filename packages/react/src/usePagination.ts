import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefCallback } from 'react';
import {
  buildPageWindow,
  createPaginator,
  resolveSettings,
  slotsForWidth,
  type ChunkLoader,
  type Paginator,
  type PaginationSettingsInput,
  type PaginationTheme,
  type PaginatorSnapshot,
} from '@entwicklerberg/core';
import { useContainerWidth } from './useContainerWidth';

/** Ширина одной кнопки страницы, px (совпадает с min-width в styles.css). */
const ITEM = 40;
/** Промежуток между кнопками, px. */
const GAP = 4;
/**
 * Место под шесть навигационных кнопок: first/prev/next/last и prevStep/nextStep
 * (последние две появляются при pageCount > slots; резервируем всегда, чтобы панель не «прыгала»).
 */
const RESERVED = 6 * (ITEM + GAP);

/** Ширина кнопки страницы: широкие номера (тысячи) занимают больше 40 px. */
function itemWidthFor(pageCount: number): number {
  return Math.max(ITEM, 20 + 9 * String(pageCount).length);
}

/** Аргументы `usePagination`. */
export interface UsePaginationArgs<T> {
  /** Загрузчик блока. Смена идентичности не пересоздаёт пагинатор. */
  load: ChunkLoader<T>;
  /**
   * Запрос общего числа записей (необязательный). Не передан: `total` берётся из ответов `load`,
   * отдельного запроса количества нет. Смена идентичности не пересоздаёт пагинатор.
   */
  fetchTotal?: () => Promise<number>;
  /** Настройки. Пагинатор пересоздаётся, только если изменилось их содержимое (JSON). */
  settings?: PaginationSettingsInput;
  /** Ключ данных (например, фильтр): при смене вызывается `reset()`. */
  resetKey?: string;
}

/** Результат `usePagination`. */
export interface UsePaginationResult<T> {
  snapshot: PaginatorSnapshot<T>;
  goTo: (page: number) => void;
  next: () => void;
  prev: () => void;
  refreshTotal: () => void;
  /** Callback-ref для корневого элемента: по нему измеряется ширина и подбирается число слотов. Стабилен между рендерами. */
  containerRef: RefCallback<HTMLElement>;
  theme: PaginationTheme;
}

/**
 * React-обёртка над `createPaginator`. Пагинатор создаётся в эффекте (не при рендере),
 * поэтому безопасен для SSR и React.StrictMode; при размонтировании вызывается `destroy()`.
 */
export function usePagination<T>(args: UsePaginationArgs<T>): UsePaginationResult<T> {
  const { load, fetchTotal, settings, resetKey } = args;
  const hasFetchTotal = fetchTotal !== undefined;

  // Актуальные функции читаются через ref: их смена не пересоздаёт пагинатор.
  // Эффект объявлен первым, чтобы ref обновился до создания пагинатора.
  const loadRef = useRef(load);
  const fetchTotalRef = useRef(fetchTotal);
  useEffect(() => {
    loadRef.current = load;
    fetchTotalRef.current = fetchTotal;
  });

  const settingsKey = JSON.stringify(settings) ?? '';
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const resolved = useMemo(() => resolveSettings(settings), [settingsKey]);

  const initial = useMemo<PaginatorSnapshot<T>>(
    () => ({
      page: 1,
      pageCount: 1,
      total: undefined,
      items: [],
      window: buildPageWindow({ current: 1, pageCount: 1, slots: resolved.slots }),
      status: 'idle',
      error: undefined,
    }),
    [resolved.slots],
  );

  const [instance, setInstance] = useState<Paginator<T> | null>(null);

  useEffect(() => {
    const input = settingsRef.current;
    // Наличие fetchTotal решается при создании: без него пагинатор не делает запросов количества.
    const created = createPaginator<T>({
      load: (a) => loadRef.current(a),
      ...(hasFetchTotal ? { fetchTotal: () => (fetchTotalRef.current ?? (() => Promise.resolve(0)))() } : {}),
      ...(input === undefined ? {} : { settings: input }),
    });
    setInstance(created);
    return () => {
      created.destroy();
      setInstance(null);
    };
  }, [settingsKey]);

  const snapshot = useSyncExternalStore(
    (onChange) => (instance === null ? () => undefined : instance.subscribe(onChange)),
    () => (instance === null ? initial : instance.getSnapshot()),
    () => initial,
  );

  // Смена resetKey относительно предыдущего значения сбрасывает пагинатор.
  const prevKey = useRef(resetKey);
  useEffect(() => {
    if (prevKey.current === resetKey) return;
    prevKey.current = resetKey;
    instance?.reset();
  }, [resetKey, instance]);

  // Адаптивное число слотов.
  const [element, setElement] = useState<HTMLElement | null>(null);
  const width = useContainerWidth(element);
  const pageCount = snapshot.pageCount;
  const { minSlots, maxSlots } = resolved;
  useEffect(() => {
    if (instance === null || width === undefined) return;
    instance.setSlots(slotsForWidth({ width, itemWidth: itemWidthFor(pageCount), gap: GAP, reserved: RESERVED, min: minSlots, max: maxSlots }));
  }, [instance, width, pageCount, minSlots, maxSlots]);

  // Видимость вкладки: скрытая не опрашивает total.
  useEffect(() => {
    if (instance === null) return;
    const sync = (): void => instance.setVisible(document.visibilityState === 'visible');
    if (document.visibilityState !== 'visible') sync();
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, [instance]);

  return {
    snapshot,
    goTo: (page) => void instance?.goTo(page),
    next: () => void instance?.next(),
    prev: () => void instance?.prev(),
    refreshTotal: () => void instance?.refreshTotal(),
    containerRef: setElement,
    theme: resolved.theme,
  };
}
