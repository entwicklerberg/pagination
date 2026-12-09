// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings, buildPageWindow, type PaginatorSnapshot } from '@super-pagination/core';
import { Pagination } from './Pagination';
import type { UsePaginationResult } from './usePagination';

function makeResult(page: number, pageCount: number, slots = 7): UsePaginationResult<number> {
  const snapshot: PaginatorSnapshot<number> = {
    page,
    pageCount,
    total: pageCount * 10,
    items: [],
    window: buildPageWindow({ current: page, pageCount, slots }),
    status: 'idle',
    error: undefined,
  };
  return {
    snapshot,
    goTo: vi.fn(),
    next: vi.fn(),
    prev: vi.fn(),
    refreshTotal: vi.fn(),
    containerRef: () => undefined,
    theme: { ...defaultSettings.theme },
  };
}

const pageButtons = () => screen.getAllByRole('button').filter((b) => /^\d+$/.test(b.textContent ?? ''));

const disabled = (name: string): boolean => screen.getByRole('button', { name }).getAttribute('aria-disabled') === 'true';

afterEach(cleanup);

describe('Pagination', () => {
  it('одна страница: aria-current только у текущей, навигация отключена', () => {
    render(<Pagination paginator={makeResult(1, 1)} />);
    expect(pageButtons()).toHaveLength(1);
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    for (const name of ['First page', 'Previous page', 'Next page', 'Last page']) {
      expect(disabled(name)).toBe(true);
    }
    expect(screen.queryByRole('button', { name: /pages$/ })).toBeNull();
  });

  it('первая страница: first/prev отключены, next/last активны', () => {
    render(<Pagination paginator={makeResult(1, 50)} />);
    expect(disabled('First page')).toBe(true);
    expect(disabled('Previous page')).toBe(true);
    expect(disabled('Next page')).toBe(false);
    expect(disabled('Last page')).toBe(false);
  });

  it('последняя страница: next/last отключены', () => {
    render(<Pagination paginator={makeResult(50, 50)} />);
    expect(disabled('Next page')).toBe(true);
    expect(disabled('Last page')).toBe(true);
    expect(disabled('First page')).toBe(false);
  });

  it('клики вызывают goTo/next/prev', () => {
    const r = makeResult(10, 50);
    render(<Pagination paginator={r} />);
    fireEvent.click(screen.getByRole('button', { name: 'First page' }));
    expect(r.goTo).toHaveBeenLastCalledWith(1);
    fireEvent.click(screen.getByRole('button', { name: 'Last page' }));
    expect(r.goTo).toHaveBeenLastCalledWith(50);
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(r.next).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));
    expect(r.prev).toHaveBeenCalledTimes(1);
    const target = pageButtons().find((b) => b.getAttribute('aria-current') !== 'page');
    expect(target).toBeDefined();
    if (target) fireEvent.click(target);
    expect(r.goTo).toHaveBeenLastCalledWith(Number(target?.textContent));
  });

  it('prevStep/nextStep прыгают на число слотов', () => {
    const r = makeResult(20, 50);
    render(<Pagination paginator={r} />);
    fireEvent.click(screen.getByRole('button', { name: 'Back 7 pages' }));
    expect(r.goTo).toHaveBeenLastCalledWith(13);
    fireEvent.click(screen.getByRole('button', { name: 'Forward 7 pages' }));
    expect(r.goTo).toHaveBeenLastCalledWith(27);
  });

  it('точки скрыты от скринридера', () => {
    const { container } = render(<Pagination paginator={makeResult(20, 50)} />);
    const dots = container.querySelectorAll('.sp-dots');
    expect(dots.length).toBe(2);
    for (const d of dots) expect(d.getAttribute('aria-hidden')).toBe('true');
  });

  it('кастомные иконки (узел и функция) и classNames', () => {
    const { container } = render(
      <Pagination
        paginator={makeResult(20, 50)}
        icons={{ first: <b data-testid="f">F</b>, next: () => <i data-testid="n">N</i> }}
        classNames={{ root: 'r', button: 'b', active: 'a', dots: 'd', icon: 'i' }}
      />,
    );
    expect(screen.getByTestId('f')).toBeDefined();
    expect(screen.getByTestId('n')).toBeDefined();
    expect(container.querySelector('nav')?.className).toBe('sp-root r');
    expect(container.querySelector('button.sp-button.b')).not.toBeNull();
    expect(container.querySelector('button.sp-active.a')).not.toBeNull();
    expect(container.querySelector('.sp-dots.d')).not.toBeNull();
    expect(container.querySelector('.sp-icon.i')).not.toBeNull();
  });

  it('theme попадает в style как --sp-*, ariaLabel по умолчанию и свой', () => {
    const { container, rerender } = render(<Pagination paginator={makeResult(1, 5)} />);
    const nav = container.querySelector('nav');
    expect(nav?.getAttribute('aria-label')).toBe('Pagination');
    expect(nav?.style.getPropertyValue('--sp-color')).toBe('#b40e0e');
    expect(nav?.style.getPropertyValue('--sp-border')).toBe('#000000');
    expect(nav?.style.getPropertyValue('--sp-active-bg')).toBe('#ffffff');
    expect(nav?.style.getPropertyValue('--sp-active-color')).toBe('#41ff35');
    expect(nav?.style.getPropertyValue('--sp-radius')).toBe('0');
    rerender(<Pagination paginator={makeResult(1, 5)} ariaLabel="Страницы" />);
    expect(container.querySelector('nav')?.getAttribute('aria-label')).toBe('Страницы');
  });

  it('недоступные кнопки: aria-disabled, нет атрибута disabled, клик ничего не делает', () => {
    const r = makeResult(1, 50);
    render(<Pagination paginator={r} />);
    const first = screen.getByRole('button', { name: 'First page' });
    expect(first.hasAttribute('disabled')).toBe(false);
    first.focus();
    fireEvent.click(first);
    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back 7 pages' }));
    expect(r.goTo).not.toHaveBeenCalled();
    expect(r.prev).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(first);
    expect(screen.getByRole('button', { name: 'Next page' }).hasAttribute('aria-disabled')).toBe(false);
  });

  it('labels: свои подписи (строка и функция), по умолчанию английские', () => {
    const r = makeResult(20, 50);
    const { container } = render(
      <Pagination
        paginator={r}
        labels={{
          nav: 'Seiten',
          first: 'Erste',
          prev: 'Zurück',
          next: 'Weiter',
          last: 'Letzte',
          prevStep: (n) => `${n} zurück`,
          nextStep: (n) => `${n} vor`,
        }}
      />,
    );
    expect(container.querySelector('nav')?.getAttribute('aria-label')).toBe('Seiten');
    for (const name of ['Erste', 'Zurück', 'Weiter', 'Letzte', '7 zurück', '7 vor']) {
      expect(screen.getByRole('button', { name })).toBeDefined();
    }
  });

  it('labels: строка для шага и ariaLabel приоритетнее labels.nav', () => {
    const { container } = render(
      <Pagination paginator={makeResult(20, 50)} ariaLabel="A" labels={{ nav: 'N', prevStep: 'назад' }} />,
    );
    expect(container.querySelector('nav')?.getAttribute('aria-label')).toBe('A');
    expect(screen.getByRole('button', { name: 'назад' })).toBeDefined();
  });
});
