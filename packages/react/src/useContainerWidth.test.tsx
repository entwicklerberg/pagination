// @vitest-environment jsdom
import { useState } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useContainerWidth } from './useContainerWidth';

type Callback = (entries: { contentRect: { width: number } }[]) => void;

/** Мок ResizeObserver: сохраняет колбэк, чтобы тест мог «изменить размер». */
class MockResizeObserver {
  static instances: MockResizeObserver[] = [];
  disconnected = false;
  constructor(public callback: Callback) {
    MockResizeObserver.instances.push(this);
  }
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {
    this.disconnected = true;
  }
}

function Probe({ attach, elKey, onWidth }: { attach: boolean; elKey?: string; onWidth: (w: number | undefined) => void }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  onWidth(useContainerWidth(el));
  return attach ? <div key={elKey} ref={setEl} /> : <div />;
}

/** Элемент появляется позже хука (условный рендер). */
function Late({ show }: { show: boolean }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useContainerWidth(el);
  return show ? <span ref={setEl} /> : null;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  MockResizeObserver.instances = [];
});

describe('useContainerWidth', () => {
  it('без ResizeObserver возвращает undefined и не падает', () => {
    const seen: (number | undefined)[] = [];
    render(<Probe attach onWidth={(w) => seen.push(w)} />);
    expect(seen.every((w) => w === undefined)).toBe(true);
  });

  it('без элемента ничего не наблюдает', () => {
    vi.stubGlobal('ResizeObserver', MockResizeObserver);
    render(<Probe attach={false} onWidth={() => undefined} />);
    expect(MockResizeObserver.instances).toHaveLength(0);
  });

  it('берёт ширину из contentRect и отписывается при размонтировании', () => {
    vi.stubGlobal('ResizeObserver', MockResizeObserver);
    const seen: (number | undefined)[] = [];
    const { unmount } = render(<Probe attach onWidth={(w) => seen.push(w)} />);
    const observer = MockResizeObserver.instances[0];
    expect(observer).toBeDefined();
    act(() => observer?.callback([{ contentRect: { width: 320 } }]));
    expect(seen.at(-1)).toBe(320);
    act(() => observer?.callback([]));
    expect(seen.at(-1)).toBe(320);
    unmount();
    expect(observer?.disconnected).toBe(true);
  });

  it('подключается к элементу, появившемуся позже хука', () => {
    vi.stubGlobal('ResizeObserver', MockResizeObserver);
    const { rerender } = render(<Late show={false} />);
    expect(MockResizeObserver.instances).toHaveLength(0);
    rerender(<Late show />);
    expect(MockResizeObserver.instances).toHaveLength(1);
  });

  it('переподключается при перемонтировании элемента (смена key)', () => {
    vi.stubGlobal('ResizeObserver', MockResizeObserver);
    const { rerender } = render(<Probe attach elKey="a" onWidth={() => undefined} />);
    rerender(<Probe attach elKey="b" onWidth={() => undefined} />);
    expect(MockResizeObserver.instances).toHaveLength(2);
    expect(MockResizeObserver.instances[0]?.disconnected).toBe(true);
    expect(MockResizeObserver.instances[1]?.disconnected).toBe(false);
  });
});
