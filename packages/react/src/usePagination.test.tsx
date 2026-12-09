// @vitest-environment jsdom
import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PaginationSettingsInput } from '@super-pagination/core';
import { Pagination } from './Pagination';
import { usePagination, type UsePaginationResult } from './usePagination';

type Callback = (entries: { contentRect: { width: number } }[]) => void;
class MockResizeObserver {
  static instances: MockResizeObserver[] = [];
  constructor(public callback: Callback) {
    MockResizeObserver.instances.push(this);
  }
  observe(): void {}
  disconnect(): void {}
}

type Load = (args: { offset: number; limit: number }) => Promise<{ items: number[] }>;
const makeLoad = (): ReturnType<typeof vi.fn<Load>> =>
  vi.fn<Load>(({ offset, limit }) => Promise.resolve({ items: Array.from({ length: Math.min(limit, 50) }, (_, i) => offset + i) }));
const makeTotal = (n = 10000) => vi.fn<() => Promise<number>>(() => Promise.resolve(n));

interface HarnessProps {
  load: Load;
  fetchTotal: () => Promise<number>;
  settings?: PaginationSettingsInput;
  resetKey?: string;
  sink?: (r: UsePaginationResult<number>) => void;
}
function Harness({ load, fetchTotal, settings, resetKey, sink }: HarnessProps) {
  const p = usePagination<number>({
    load,
    fetchTotal,
    ...(settings === undefined ? {} : { settings }),
    ...(resetKey === undefined ? {} : { resetKey }),
  });
  sink?.(p);
  return <Pagination paginator={p} />;
}

/** Число слотов окна (страницы и точки): все <li> минус 6 навигационных. */
const slotCount = () => document.querySelectorAll('.sp-list li').length - 6;
const current = () => document.querySelector('[aria-current="page"]')?.textContent;
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });

let visibility: DocumentVisibilityState = 'visible';

beforeEach(() => {
  vi.useFakeTimers();
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  MockResizeObserver.instances = [];
});

describe('usePagination', () => {
  it('грузит первую страницу и total, показывает окно', async () => {
    const load = makeLoad();
    const fetchTotal = makeTotal();
    render(<Harness load={load} fetchTotal={fetchTotal} />);
    await settle();
    expect(load).toHaveBeenCalledTimes(1);
    expect(fetchTotal).toHaveBeenCalledTimes(1);
    expect(slotCount()).toBe(7);
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  it('число кнопок меняется по ширине контейнера', async () => {
    vi.stubGlobal('ResizeObserver', MockResizeObserver);
    render(<Harness load={makeLoad()} fetchTotal={makeTotal()} />);
    await settle();
    const observer = MockResizeObserver.instances[0];
    act(() => observer?.callback([{ contentRect: { width: 320 } }]));
    const narrow = slotCount();
    act(() => observer?.callback([{ contentRect: { width: 1440 } }]));
    const wide = slotCount();
    expect(narrow).toBe(5);
    expect(wide).toBe(11);
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  it('скрытая вкладка не опрашивает total, возврат возобновляет', async () => {
    const fetchTotal = makeTotal();
    render(<Harness load={makeLoad()} fetchTotal={fetchTotal} />);
    await settle();
    expect(fetchTotal).toHaveBeenCalledTimes(1);
    visibility = 'hidden';
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await act(async () => { await vi.advanceTimersByTimeAsync(20 * 60_000); });
    expect(fetchTotal).toHaveBeenCalledTimes(1);
    visibility = 'visible';
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await settle();
    expect(fetchTotal.mock.calls.length).toBeGreaterThan(1);
  });

  it('если вкладка скрыта при монтировании, опроса по таймеру нет', async () => {
    visibility = 'hidden';
    const fetchTotal = makeTotal();
    render(<Harness load={makeLoad()} fetchTotal={fetchTotal} />);
    await settle();
    const after = fetchTotal.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(20 * 60_000); });
    expect(fetchTotal.mock.calls.length).toBe(after);
  });

  it('размонтирование уничтожает пагинатор: ни таймеров, ни вызовов', async () => {
    const load = makeLoad();
    const fetchTotal = makeTotal();
    const { unmount } = render(<Harness load={load} fetchTotal={fetchTotal} />);
    await settle();
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    const l = load.mock.calls.length;
    const f = fetchTotal.mock.calls.length;
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(20 * 60_000); });
    expect(load.mock.calls.length).toBe(l);
    expect(fetchTotal.mock.calls.length).toBe(f);
  });

  it('StrictMode: живой пагинатор один, клик next работает', async () => {
    const load = makeLoad();
    const fetchTotal = makeTotal();
    const { unmount } = render(
      <StrictMode>
        <Harness load={load} fetchTotal={fetchTotal} />
      </StrictMode>,
    );
    await settle();
    expect(load.mock.calls.length).toBeLessThanOrEqual(2);
    expect(vi.getTimerCount()).toBeLessThanOrEqual(1);
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await settle();
    expect(current()).toBe('2');
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('смена resetKey вызывает reset: страница 1 и повторная загрузка', async () => {
    const load = makeLoad();
    const fetchTotal = makeTotal();
    const { rerender } = render(<Harness load={load} fetchTotal={fetchTotal} resetKey="a" />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await settle();
    expect(current()).toBe('2');
    const before = load.mock.calls.length;
    rerender(<Harness load={load} fetchTotal={fetchTotal} resetKey="a" />);
    await settle();
    expect(load.mock.calls.length).toBe(before);
    rerender(<Harness load={load} fetchTotal={fetchTotal} resetKey="b" />);
    await settle();
    expect(load.mock.calls.length).toBeGreaterThan(before);
    expect(load.mock.calls.at(-1)?.[0].offset).toBe(0);
    expect(current()).toBe('1');
  });

  it('смена идентичности load/fetchTotal не пересоздаёт пагинатор, но используется новая', async () => {
    const load1 = makeLoad();
    const total1 = makeTotal();
    const { rerender } = render(<Harness load={load1} fetchTotal={total1} resetKey="a" />);
    await settle();
    const timers = vi.getTimerCount();
    const load2 = makeLoad();
    const total2 = makeTotal();
    rerender(<Harness load={load2} fetchTotal={total2} resetKey="a" />);
    await settle();
    expect(load1).toHaveBeenCalledTimes(1);
    expect(load2).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(timers);
    rerender(<Harness load={load2} fetchTotal={total2} resetKey="b" />);
    await settle();
    expect(load2).toHaveBeenCalled();
    expect(total2).toHaveBeenCalled();
  });

  it('смена содержимого settings пересоздаёт пагинатор, новый объект с тем же содержимым нет', async () => {
    const load = makeLoad();
    const fetchTotal = makeTotal();
    const { rerender } = render(<Harness load={load} fetchTotal={fetchTotal} settings={{ pageSize: 10 }} />);
    await settle();
    expect(load).toHaveBeenCalledTimes(1);
    rerender(<Harness load={load} fetchTotal={fetchTotal} settings={{ pageSize: 10 }} />);
    await settle();
    expect(load).toHaveBeenCalledTimes(1);
    rerender(<Harness load={load} fetchTotal={fetchTotal} settings={{ pageSize: 5 }} />);
    await settle();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('возвращает theme, goTo/refreshTotal/prev', async () => {
    let result: UsePaginationResult<number> | undefined;
    const fetchTotal = makeTotal();
    render(<Harness load={makeLoad()} fetchTotal={fetchTotal} sink={(r) => { result = r; }} />);
    await settle();
    expect(result?.theme.color).toBe('#b40e0e');
    act(() => { result?.goTo(3); });
    await settle();
    expect(current()).toBe('3');
    act(() => { result?.prev(); });
    await settle();
    expect(current()).toBe('2');
    const n = fetchTotal.mock.calls.length;
    act(() => { result?.refreshTotal(); });
    await settle();
    expect(fetchTotal.mock.calls.length).toBe(n + 1);
  });

  it('методы до создания пагинатора и после destroy безопасны и ничего не вызывают', async () => {
    const load = makeLoad();
    const fetchTotal = makeTotal();
    let result: UsePaginationResult<number> | undefined;
    let early = true;
    function Early() {
      const p = usePagination<number>({ load, fetchTotal });
      result = p;
      if (early) {
        // первый рендер: пагинатора ещё нет (создаётся в эффекте)
        early = false;
        p.goTo(2);
        p.next();
        p.prev();
        p.refreshTotal();
      }
      return null;
    }
    const { unmount } = render(<Early />);
    await settle();
    expect(load).toHaveBeenCalledTimes(1);
    expect(fetchTotal).toHaveBeenCalledTimes(1);
    unmount();
    result?.goTo(2);
    result?.next();
    result?.refreshTotal();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(load).toHaveBeenCalledTimes(1);
    expect(fetchTotal).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('смена settings останавливает таймеры старого пагинатора', async () => {
    const load = makeLoad();
    const fetchTotal = makeTotal();
    const { rerender, unmount } = render(<Harness load={load} fetchTotal={fetchTotal} settings={{ pageSize: 10 }} />);
    await settle();
    const timers = vi.getTimerCount();
    expect(timers).toBeGreaterThan(0);
    rerender(<Harness load={load} fetchTotal={fetchTotal} settings={{ pageSize: 5 }} />);
    await settle();
    expect(vi.getTimerCount()).toBe(timers);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('расчётная ширина всех кнопок при ширине 600 и total 10000 не больше 600', async () => {
    vi.stubGlobal('ResizeObserver', MockResizeObserver);
    render(<Harness load={makeLoad()} fetchTotal={makeTotal()} />);
    await settle();
    act(() => MockResizeObserver.instances[0]?.callback([{ contentRect: { width: 600 } }]));
    const slots = slotCount();
    // 6 навигационных кнопок по 40 px, кнопки страниц/точек по 56 px (4 цифры), зазор 4 px
    const total = 6 * 40 + slots * 56 + (6 + slots - 1) * 4;
    expect(slots).toBeGreaterThanOrEqual(5);
    expect(total).toBeLessThanOrEqual(600);
  });

  it('Pagination, появившийся позже хука, тоже получает ширину', async () => {
    vi.stubGlobal('ResizeObserver', MockResizeObserver);
    function Late({ show }: { show: boolean }) {
      const p = usePagination<number>({ load: makeLoad(), fetchTotal: makeTotal() });
      return show ? <Pagination paginator={p} /> : null;
    }
    const { rerender } = render(<Late show={false} />);
    await settle();
    expect(MockResizeObserver.instances).toHaveLength(0);
    rerender(<Late show />);
    await settle();
    expect(MockResizeObserver.instances).toHaveLength(1);
  });
});
