import { describe, expect, it } from 'vitest';
import { PaginationConfigError } from './errors';
import { defaultSettings, resolveSettings, type PaginationSettings } from './settings';

/** Вызов с заведомо неверным типом без приведения типов. */
const loose = (input: unknown): PaginationSettings => Reflect.apply(resolveSettings, undefined, [input]);
const bad = (input: unknown) => () => loose(input);

describe('resolveSettings: значения по умолчанию', () => {
  it('без аргумента возвращает defaultSettings', () => {
    expect(resolveSettings()).toEqual(defaultSettings);
    expect(resolveSettings({})).toEqual(defaultSettings);
  });

  it('значения по умолчанию из плана', () => {
    expect(defaultSettings).toMatchObject({
      pageSize: 10,
      chunkSize: 1000,
      maxChunks: 5,
      prefetchPages: 2,
      refreshIntervalMs: 300000,
      slots: 7,
      minSlots: 5,
      maxSlots: 11,
      staleOnTotalChange: true,
    });
    expect(defaultSettings.theme).toEqual({
      color: '#b40e0e',
      borderColor: '#000000',
      activeColor: '#41ff35',
      activeBackground: '#ffffff',
      radius: '0',
    });
  });

  it('результат не делит ссылки с defaultSettings и заморожен', () => {
    const a = resolveSettings();
    expect(a).not.toBe(defaultSettings);
    expect(a.theme).not.toBe(defaultSettings.theme);
    expect(Object.isFrozen(a)).toBe(true);
    expect(Object.isFrozen(a.theme)).toBe(true);
  });

  it('глубокое слияние theme', () => {
    const s = resolveSettings({ theme: { color: '#fff' } });
    expect(s.theme.color).toBe('#fff');
    expect(s.theme.borderColor).toBe('#000000');
  });

  it('undefined у известного ключа означает «не задано»', () => {
    expect(loose({ pageSize: undefined }).pageSize).toBe(10);
  });

  it('принимает корректные пользовательские значения', () => {
    const s = resolveSettings({ pageSize: 25, chunkSize: 500, slots: 9, refreshIntervalMs: 60000 });
    expect(s.pageSize).toBe(25);
    expect(s.chunkSize).toBe(500);
    expect(s.slots).toBe(9);
    expect(s.refreshIntervalMs).toBe(60000);
  });

  it('chunkSize = pageSize допустим (режим «страница с сервера»)', () => {
    expect(resolveSettings({ pageSize: 20, chunkSize: 20 }).chunkSize).toBe(20);
  });
});

describe('resolveSettings: плохие входы дают PaginationConfigError', () => {
  it.each([
    ['null', null],
    ['строка', 'abc'],
    ['массив', []],
    ['число', 5],
  ])('корень: %s', (_n, v) => {
    expect(bad(v)).toThrow(PaginationConfigError);
  });

  it('неизвестный ключ', () => {
    expect(bad({ pageSise: 10 })).toThrow(PaginationConfigError);
    expect(bad({ theme: { colour: '#fff' } })).toThrow(PaginationConfigError);
  });

  it('ключ __proto__ из JSON отклоняется как неизвестный', () => {
    expect(bad(JSON.parse('{"__proto__":{"pageSize":1}}'))).toThrow(PaginationConfigError);
  });

  it('theme не объект', () => {
    expect(bad({ theme: 'red' })).toThrow(PaginationConfigError);
    expect(bad({ theme: null })).toThrow(PaginationConfigError);
  });

  it('chunkSize не кратен pageSize', () => {
    expect(bad({ pageSize: 30, chunkSize: 1000 })).toThrow(PaginationConfigError);
  });

  it('chunkSize меньше pageSize', () => {
    expect(bad({ pageSize: 20, chunkSize: 10 })).toThrow(PaginationConfigError);
  });

  it('refreshIntervalMs: 1000 ошибка, 0 нормально, 15000 нормально, 14999 ошибка', () => {
    expect(bad({ refreshIntervalMs: 1000 })).toThrow(PaginationConfigError);
    expect(bad({ refreshIntervalMs: 14999 })).toThrow(PaginationConfigError);
    expect(resolveSettings({ refreshIntervalMs: 0 }).refreshIntervalMs).toBe(0);
    expect(resolveSettings({ refreshIntervalMs: 15000 }).refreshIntervalMs).toBe(15000);
    expect(bad({ refreshIntervalMs: 86_400_001 })).toThrow(PaginationConfigError);
  });

  it('чётный slots отклоняется ошибкой (решение: не угадываем, а требуем нечётное)', () => {
    expect(bad({ slots: 8 })).toThrow(PaginationConfigError);
    expect(bad({ minSlots: 6 })).toThrow(PaginationConfigError);
    expect(bad({ maxSlots: 12 })).toThrow(PaginationConfigError);
  });

  it('slots вне [minSlots, maxSlots] и minSlots > maxSlots', () => {
    expect(bad({ slots: 13 })).toThrow(PaginationConfigError);
    expect(bad({ slots: 3 })).toThrow(PaginationConfigError);
    expect(bad({ minSlots: 9, maxSlots: 7, slots: 7 })).toThrow(PaginationConfigError);
    expect(resolveSettings({ slots: 13, maxSlots: 15 }).slots).toBe(13);
  });

  it.each([
    ['строка', '10'],
    ['NaN', NaN],
    ['Infinity', Infinity],
    ['дробь', 10.5],
    ['ноль', 0],
    ['отрицательное', -5],
    ['null', null],
    ['объект', {}],
    ['bigint', 10n],
  ])('pageSize: %s', (_n, v) => {
    expect(bad({ pageSize: v })).toThrow(PaginationConfigError);
  });

  it('границы maxChunks, prefetchPages, chunkSize', () => {
    expect(bad({ maxChunks: 0 })).toThrow(PaginationConfigError);
    expect(bad({ maxChunks: 101 })).toThrow(PaginationConfigError);
    expect(bad({ prefetchPages: -1 })).toThrow(PaginationConfigError);
    expect(resolveSettings({ prefetchPages: 0 }).prefetchPages).toBe(0);
    expect(bad({ chunkSize: 100_001, pageSize: 1 })).toThrow(PaginationConfigError);
    expect(bad({ pageSize: 1001, chunkSize: 2002 })).toThrow(PaginationConfigError);
  });

  it('staleOnTotalChange только boolean', () => {
    expect(bad({ staleOnTotalChange: 'true' })).toThrow(PaginationConfigError);
    expect(bad({ staleOnTotalChange: 1 })).toThrow(PaginationConfigError);
    expect(resolveSettings({ staleOnTotalChange: false }).staleOnTotalChange).toBe(false);
  });
});

describe('resolveSettings: цвета и радиус (защита от CSS-инъекции)', () => {
  const colorKeys = ['color', 'borderColor', 'activeColor', 'activeBackground'] as const;

  it.each(['#fff', '#FFFF', '#a1b2c3', '#a1b2c3d4', 'rgb(0, 0, 0)', 'rgba(0,0,0,0.5)', 'rgb(0 0 0 / 50%)', 'hsl(120, 50%, 50%)', 'hsla(120,50%,50%,.3)', 'var(--brand)', 'var(--sp-color_2)'])(
    'принимает %s',
    (c) => {
      for (const key of colorKeys) {
        expect(resolveSettings({ theme: { [key]: c } }).theme[key]).toBe(c);
      }
    },
  );

  it.each([
    'red',
    'red;background:url(x)',
    '#ggg',
    '#12',
    '#12345',
    'rgb(0,0,0);color:red',
    'url(javascript:alert(1))',
    'var(--x);color:red',
    'var(x)',
    'expression(alert(1))',
    '</style><script>',
    '',
    'rgb(0,0,0',
  ])('отклоняет %j', (c) => {
    for (const key of colorKeys) {
      expect(bad({ theme: { [key]: c } })).toThrow(PaginationConfigError);
    }
  });

  it('цвет не строка', () => {
    expect(bad({ theme: { color: 123 } })).toThrow(PaginationConfigError);
    expect(bad({ theme: { color: null } })).toThrow(PaginationConfigError);
  });

  it('радиус: длины и var, всё остальное ошибка', () => {
    for (const r of ['0', '4px', '0.5rem', '50%', '.25em', 'var(--r)']) {
      expect(resolveSettings({ theme: { radius: r } }).theme.radius).toBe(r);
    }
    for (const r of ['4px;x:y', 'big', '', '4 px', 5]) {
      expect(bad({ theme: { radius: r } })).toThrow(PaginationConfigError);
    }
  });
});

describe('resolveSettings: устойчивость', () => {
  it('длинная строка цвета отклоняется быстро (нет ReDoS)', () => {
    const started = performance.now();
    expect(bad({ theme: { color: 'rgb(1' + ' '.repeat(50000) + '!' } })).toThrow(PaginationConfigError);
    expect(bad({ theme: { color: 'rgb(1 1' + ' '.repeat(50000) + '!' } })).toThrow(PaginationConfigError);
    expect(bad({ theme: { radius: '1'.repeat(50000) } })).toThrow(PaginationConfigError);
    expect(performance.now() - started).toBeLessThan(200);
  });

  it('объекты с чужим прототипом отклоняются, значения прототипа не читаются', () => {
    expect(() => loose(Object.create({ pageSize: 20 }))).toThrow(PaginationConfigError);
    expect(() => loose(new Date())).toThrow(PaginationConfigError);
    expect(resolveSettings(Object.assign(Object.create(null), { pageSize: 20 })).pageSize).toBe(20);
  });
});
