/** Элемент панели страниц. */
export type PageItem =
  | { type: 'page'; page: number; current: boolean }
  | { type: 'dots'; side: 'start' | 'end' };

const MIN_SLOTS = 5;
const MAX_SLOTS = 101;

/** NaN даёт `fallback`, ±Infinity зажимается в безопасные целые границы. */
function toInt(value: number, fallback: number): number {
  if (Number.isNaN(value)) return fallback;
  return Math.floor(Math.max(Number.MIN_SAFE_INTEGER, Math.min(Number.MAX_SAFE_INTEGER, value)));
}

/**
 * Строит окно панели страниц постоянной длины `min(pageCount, slots)`.
 *
 * Правила: первая и последняя страница есть всегда; текущая помечена;
 * пропуск из одной страницы не заменяется точками (показывается сама страница),
 * поэтому точки всегда скрывают минимум две страницы.
 * `pageCount < 1` или не число считается одной страницей; `current` зажимается в `[1, pageCount]`;
 * `slots` меньше 5 или не число приводится к 5, больше 101 к 101; ±Infinity зажимается.
 */
export function buildPageWindow(args: { current: number; pageCount: number; slots: number }): PageItem[] {
  const pageCount = Math.max(1, toInt(args.pageCount, 1));
  const slots = Math.min(MAX_SLOTS, Math.max(MIN_SLOTS, toInt(args.slots, MIN_SLOTS)));
  const current = Math.min(pageCount, Math.max(1, toInt(args.current, 1)));

  const page = (n: number): PageItem => ({ type: 'page', page: n, current: n === current });
  const range = (from: number, to: number): PageItem[] => {
    const out: PageItem[] = [];
    for (let n = from; n <= to; n++) out.push(page(n));
    return out;
  };

  if (pageCount <= slots) return range(1, pageCount);

  const middle = slots - 4;
  const start = current - Math.floor(middle / 2);
  const end = start + middle - 1;

  if (start < 4) {
    return [...range(1, slots - 2), { type: 'dots', side: 'end' }, page(pageCount)];
  }
  if (end > pageCount - 3) {
    return [page(1), { type: 'dots', side: 'start' }, ...range(pageCount - (slots - 3), pageCount)];
  }
  return [
    page(1),
    { type: 'dots', side: 'start' },
    ...range(start, end),
    { type: 'dots', side: 'end' },
    page(pageCount),
  ];
}
