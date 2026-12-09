// @vitest-environment node
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Pagination } from './Pagination';
import { usePagination } from './usePagination';

function App({ label, load }: { label?: string; load: () => Promise<{ items: number[] }> }) {
  const p = usePagination<number>({
    load,
    fetchTotal: () => Promise.resolve(100),
    settings: { slots: 9, theme: { color: '#112233' } },
  });
  return label === undefined ? <Pagination paginator={p} /> : <Pagination paginator={p} ariaLabel={label} />;
}

describe('SSR', () => {
  it('рендерит без window: один блок страницы 1, загрузка не стартует', () => {
    expect(typeof window).toBe('undefined');
    const load = vi.fn(() => Promise.resolve({ items: [] }));
    const html = renderToString(<App load={load} />);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toContain('>1</button>');
    expect(load).not.toHaveBeenCalled();
  });

  it('ariaLabel экранируется React, сырого <script> нет', () => {
    const html = renderToString(<App label="<script>alert(1)</script>" load={() => Promise.resolve({ items: [] })} />);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('settings доходят до разметки: тема в style; число слотов на сервере не раздувает окно', () => {
    const html = renderToString(<App load={() => Promise.resolve({ items: [] })} />);
    expect(html).toContain('--sp-color:#112233');
    // total неизвестен: pageCount = 1, окно из одной страницы независимо от slots
    expect(html.match(/<li>/g)).toHaveLength(5);
  });
});
