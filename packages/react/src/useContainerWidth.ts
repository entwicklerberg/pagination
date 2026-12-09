import { useEffect, useState } from 'react';

/**
 * Ширина содержимого элемента (px) по `ResizeObserver`.
 * Элемент передаётся значением (обычно из state через callback-ref), поэтому наблюдатель
 * подключается к элементу, появившемуся позже хука, и переподключается при его замене.
 * До первого измерения, на сервере, без элемента и без `ResizeObserver` возвращает `undefined`.
 */
export function useContainerWidth(element: HTMLElement | null): number | undefined {
  const [width, setWidth] = useState<number | undefined>(undefined);

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined' || element === null) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry !== undefined) setWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);

  return width;
}
