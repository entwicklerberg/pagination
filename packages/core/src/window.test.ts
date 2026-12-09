import { describe, expect, it } from 'vitest';
import { buildPageWindow, type PageItem } from './window';

/** Короткая запись: числа это страницы, `*` перед числом текущая, `..<` и `>..` точки. */
function show(items: PageItem[]): string {
  return items
    .map((i) => (i.type === 'dots' ? (i.side === 'start' ? '<..' : '..>') : i.current ? `*${i.page}` : String(i.page)))
    .join(' ');
}
const win = (current: number, pageCount: number, slots: number) => buildPageWindow({ current, pageCount, slots });

describe('buildPageWindow: малое число страниц', () => {
  it('pageCount 0 и отрицательный: одна страница без точек и ошибок', () => {
    expect(show(win(1, 0, 7))).toBe('*1');
    expect(show(win(5, -3, 7))).toBe('*1');
  });
  it('pageCount 1', () => {
    expect(show(win(1, 1, 7))).toBe('*1');
  });
  it('pageCount 2', () => {
    expect(show(win(1, 2, 7))).toBe('*1 2');
    expect(show(win(2, 2, 7))).toBe('1 *2');
  });
  it('pageCount равен slots и меньше slots: все страницы', () => {
    expect(show(win(3, 7, 7))).toBe('1 2 *3 4 5 6 7');
    expect(show(win(2, 4, 7))).toBe('1 *2 3 4');
  });
});

describe('buildPageWindow: slots 7', () => {
  it('начало', () => {
    expect(show(win(1, 20, 7))).toBe('*1 2 3 4 5 ..> 20');
    expect(show(win(4, 20, 7))).toBe('1 2 3 *4 5 ..> 20');
  });
  it('середина', () => {
    expect(show(win(5, 20, 7))).toBe('1 <.. 4 *5 6 ..> 20');
    expect(show(win(10, 20, 7))).toBe('1 <.. 9 *10 11 ..> 20');
    expect(show(win(16, 20, 7))).toBe('1 <.. 15 *16 17 ..> 20');
  });
  it('конец', () => {
    expect(show(win(17, 20, 7))).toBe('1 <.. 16 *17 18 19 20');
    expect(show(win(20, 20, 7))).toBe('1 <.. 16 17 18 19 *20');
  });
  it('pageCount = slots + 1: пропуск из двух страниц, не одиночный', () => {
    expect(show(win(1, 8, 7))).toBe('*1 2 3 4 5 ..> 8');
    expect(show(win(8, 8, 7))).toBe('1 <.. 4 5 6 7 *8');
  });
});

describe('buildPageWindow: slots 5', () => {
  it('начало, середина, конец', () => {
    expect(show(win(1, 20, 5))).toBe('*1 2 3 ..> 20');
    expect(show(win(3, 20, 5))).toBe('1 2 *3 ..> 20');
    expect(show(win(4, 20, 5))).toBe('1 <.. *4 ..> 20');
    expect(show(win(10, 20, 5))).toBe('1 <.. *10 ..> 20');
    expect(show(win(18, 20, 5))).toBe('1 <.. *18 19 20');
    expect(show(win(20, 20, 5))).toBe('1 <.. 18 19 *20');
  });
  it('pageCount 6 при slots 5', () => {
    expect(show(win(1, 6, 5))).toBe('*1 2 3 ..> 6');
    expect(show(win(6, 6, 5))).toBe('1 <.. 4 5 *6');
  });
});

describe('buildPageWindow: инварианты', () => {
  it('огромный pageCount 1 000 000', () => {
    expect(show(win(1, 1_000_000, 7))).toBe('*1 2 3 4 5 ..> 1000000');
    expect(show(win(500_000, 1_000_000, 7))).toBe('1 <.. 499999 *500000 500001 ..> 1000000');
    expect(show(win(1_000_000, 1_000_000, 7))).toBe('1 <.. 999996 999997 999998 999999 *1000000');
  });

  it('current вне диапазона зажимается', () => {
    expect(show(win(0, 20, 7))).toBe('*1 2 3 4 5 ..> 20');
    expect(show(win(-10, 20, 7))).toBe('*1 2 3 4 5 ..> 20');
    expect(show(win(999, 20, 7))).toBe('1 <.. 16 17 18 19 *20');
    expect(show(win(NaN, 20, 7))).toBe('*1 2 3 4 5 ..> 20');
    expect(show(win(2.7, 20, 7))).toBe('1 *2 3 4 5 ..> 20');
  });

  it('±Infinity зажимается в границы', () => {
    expect(show(win(Infinity, 100, 7))).toBe('1 <.. 96 97 98 99 *100');
    expect(show(win(-Infinity, 100, 7))).toBe('*1 2 3 4 5 ..> 100');
    expect(win(1, Infinity, 7)).toHaveLength(7);
  });

  it('огромный slots ограничен сверху', () => {
    expect(win(5, 1e9, 2e7).length).toBeLessThanOrEqual(101);
  });

  it('некорректные slots приводятся к минимуму 5', () => {
    expect(win(1, 20, 3)).toHaveLength(5);
    expect(win(1, 20, NaN)).toHaveLength(5);
  });

  it('pageCount не число: одна страница', () => {
    expect(show(win(1, NaN, 7))).toBe('*1');
  });

  it('для всех (current, pageCount, slots): длина, первая/последняя, одна текущая, нет одиночных пропусков, страницы возрастают', () => {
    for (const slots of [5, 7, 9, 11]) {
      for (let pageCount = 0; pageCount <= 40; pageCount++) {
        for (let current = 0; current <= pageCount + 1; current++) {
          const items = win(current, pageCount, slots);
          const effective = Math.max(pageCount, 1);
          expect(items).toHaveLength(Math.min(effective, slots));
          const first = items[0];
          const last = items[items.length - 1];
          expect(first).toMatchObject({ type: 'page', page: 1 });
          expect(last).toMatchObject({ type: 'page', page: effective });
          expect(items.filter((i) => i.type === 'page' && i.current)).toHaveLength(1);
          const pages = items.flatMap((i) => (i.type === 'page' ? [i.page] : []));
          for (let k = 1; k < pages.length; k++) {
            const prev = pages[k - 1] ?? 0;
            const cur = pages[k] ?? 0;
            expect(cur).toBeGreaterThan(prev);
          }
          // между соседними страницами с точками между ними должно быть пропущено >= 2 страницы
          for (let k = 1; k < items.length - 1; k++) {
            const it = items[k];
            if (it?.type === 'dots') {
              const a = items[k - 1];
              const b = items[k + 1];
              if (a?.type === 'page' && b?.type === 'page') expect(b.page - a.page).toBeGreaterThanOrEqual(3);
            }
          }
        }
      }
    }
  });
});
