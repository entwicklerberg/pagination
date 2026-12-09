/** Аргументы `slotsForWidth`. Все размеры в одних единицах (обычно px). */
export interface SlotsForWidthArgs {
  /** Доступная ширина контейнера. */
  width: number;
  /** Ширина одной кнопки страницы. */
  itemWidth: number;
  /** Промежуток между кнопками. */
  gap: number;
  /** Ширина, занятая другими элементами (стрелки и т. п.). */
  reserved: number;
  /** Минимум слотов. */
  min: number;
  /** Максимум слотов. */
  max: number;
}

const FALLBACK_MIN = 5;
const FALLBACK_MAX = 11;

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

/**
 * Число слотов панели страниц, которое помещается в `width`: `floor((width - reserved + gap) / (itemWidth + gap))`.
 *
 * Правила: результат нечётный (чётный уменьшается на 1) и лежит в `[min, max]`.
 * `min > max`: границы меняются местами. Дробные границы округляются вниз,
 * не конечная граница заменяется на 5 (min) или 11 (max).
 * Если в диапазоне нет нечётного числа (например `min == max == 6`), возвращается `min`.
 * Мусор (`width` NaN, не конечная или отрицательная; `itemWidth <= 0` или не конечная) даёт `min`;
 * отрицательные или не конечные `gap` и `reserved` считаются нулём.
 * Чистая функция, без DOM: ширину измеряет адаптер.
 */
export function slotsForWidth(args: SlotsForWidthArgs): number {
  const a = Math.floor(finiteOr(args.min, FALLBACK_MIN));
  const b = Math.floor(finiteOr(args.max, FALLBACK_MAX));
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const oddLo = lo % 2 === 0 ? lo + 1 : lo;
  const oddHi = hi % 2 === 0 ? hi - 1 : hi;
  if (oddLo > oddHi) return lo;

  const { width, itemWidth } = args;
  if (!Number.isFinite(width) || width < 0 || !Number.isFinite(itemWidth) || itemWidth <= 0) return oddLo;
  const gap = Math.max(0, finiteOr(args.gap, 0));
  const reserved = Math.max(0, finiteOr(args.reserved, 0));

  const fit = Math.floor((width - reserved + gap) / (itemWidth + gap));
  if (!Number.isFinite(fit)) return oddLo;
  const odd = fit % 2 === 0 ? fit - 1 : fit;
  return Math.min(oddHi, Math.max(oddLo, odd));
}
