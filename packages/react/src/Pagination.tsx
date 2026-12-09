import type { CSSProperties, ReactNode } from 'react';
import { defaultIcons, type IconKey } from './icons';
import type { UsePaginationResult } from './usePagination';

/** Иконка: готовый узел или функция, возвращающая узел. */
export type IconValue = ReactNode | (() => ReactNode);

/** Свои CSS-классы для частей компонента. */
export interface PaginationClassNames {
  root?: string;
  button?: string;
  active?: string;
  dots?: string;
  icon?: string;
}

/** Ключи переопределяемых подписей. */
export type LabelKey = 'nav' | 'first' | 'prev' | 'next' | 'last' | 'prevStep' | 'nextStep';

/** Подпись: строка или функция от числа слотов (шаг назад/вперёд). */
export type LabelValue = string | ((n: number) => string);

/** Свойства `<Pagination />`. */
export interface PaginationProps<T> {
  /** Результат `usePagination`. */
  paginator: UsePaginationResult<T>;
  /** Замена встроенных иконок. */
  icons?: Partial<Record<IconKey, IconValue>>;
  classNames?: PaginationClassNames;
  /** `aria-label` у `<nav>`; по умолчанию `labels.nav` или "Pagination". Экранирует React. */
  ariaLabel?: string;
  /** Подписи кнопок для a11y (по умолчанию английские). */
  labels?: Partial<Record<LabelKey, LabelValue>>;
}

type ThemeStyle = CSSProperties & Record<`--sp-${string}`, string>;

const join = (...parts: (string | undefined)[]): string => parts.filter((p) => p !== undefined && p !== '').join(' ');

/** Панель страниц: first, prev, шаги, окно страниц, next, last. Все тексты выводит React (экранирование). */
export function Pagination<T>({ paginator, icons, classNames, ariaLabel, labels }: PaginationProps<T>) {
  const { snapshot, theme } = paginator;
  const { page, pageCount, window: items } = snapshot;
  const slots = items.length;

  const style: ThemeStyle = {
    '--sp-color': theme.color,
    '--sp-border': theme.borderColor,
    '--sp-active-bg': theme.activeBackground,
    '--sp-active-color': theme.activeColor,
    '--sp-radius': theme.radius,
  };

  const icon = (key: IconKey): ReactNode => {
    const custom = icons?.[key];
    const value = custom === undefined ? defaultIcons[key] : custom;
    return <span className={join('sp-icon', classNames?.icon)}>{typeof value === 'function' ? value() : value}</span>;
  };

  const label = (key: LabelKey, fallback: string): string => {
    const custom = labels?.[key];
    if (custom === undefined) return fallback;
    return typeof custom === 'function' ? custom(slots) : custom;
  };

  // aria-disabled вместо disabled: фокус не теряется, когда кнопка становится недоступной на краю.
  const nav = (key: Exclude<LabelKey, 'nav'>, fallback: string, disabled: boolean, onClick: () => void) => (
    <li>
      <button
        type="button"
        className={join('sp-button', classNames?.button)}
        aria-label={label(key, fallback)}
        {...(disabled ? { 'aria-disabled': 'true' as const } : {})}
        onClick={() => {
          if (!disabled) onClick();
        }}
      >
        {icon(key)}
      </button>
    </li>
  );

  const atStart = page <= 1;
  const atEnd = page >= pageCount;
  const hasSteps = pageCount > slots;

  return (
    <nav ref={paginator.containerRef} aria-label={ariaLabel ?? label('nav', 'Pagination')} className={join('sp-root', classNames?.root)} style={style}>
      <ul className="sp-list">
        {nav('first', 'First page', atStart, () => paginator.goTo(1))}
        {nav('prev', 'Previous page', atStart, () => paginator.prev())}
        {hasSteps && nav('prevStep', `Back ${slots} pages`, atStart, () => paginator.goTo(page - slots))}
        {items.map((item) =>
          item.type === 'dots' ? (
            <li key={`dots-${item.side}`}>
              <span aria-hidden="true" className={join('sp-dots', classNames?.dots)}>
                {icon('dots')}
              </span>
            </li>
          ) : (
            <li key={`page-${item.page}`}>
              <button
                type="button"
                className={join('sp-button', classNames?.button, item.current ? join('sp-active', classNames?.active) : undefined)}
                {...(item.current ? { 'aria-current': 'page' as const } : {})}
                onClick={() => paginator.goTo(item.page)}
              >
                {item.page}
              </button>
            </li>
          ),
        )}
        {hasSteps && nav('nextStep', `Forward ${slots} pages`, atEnd, () => paginator.goTo(page + slots))}
        {nav('next', 'Next page', atEnd, () => paginator.next())}
        {nav('last', 'Last page', atEnd, () => paginator.goTo(pageCount))}
      </ul>
    </nav>
  );
}
