import { describe, expect, it } from 'vitest';
import { toSafeString } from './escape';

describe('toSafeString', () => {
  it('null и undefined дают пустую строку', () => {
    expect(toSafeString(null)).toBe('');
    expect(toSafeString(undefined)).toBe('');
  });

  it('числа, 0, false и NaN приводятся к строке', () => {
    expect(toSafeString(42)).toBe('42');
    expect(toSafeString(0)).toBe('0');
    expect(toSafeString(false)).toBe('false');
    expect(toSafeString(true)).toBe('true');
    expect(toSafeString(NaN)).toBe('NaN');
    expect(toSafeString(-Infinity)).toBe('-Infinity');
    expect(toSafeString(10n)).toBe('10');
  });

  it('экранирует & < > " \' и обратную кавычку', () => {
    expect(toSafeString('<script>alert("x")</script>')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;',
    );
    expect(toSafeString("it's")).toBe('it&#39;s');
    expect(toSafeString('`a`')).toBe('&#96;a&#96;');
  });

  it('не экранирует повторно уже полученное, & заменяется первым', () => {
    expect(toSafeString('&lt;')).toBe('&amp;lt;');
    expect(toSafeString('<&>')).toBe('&lt;&amp;&gt;');
  });

  it('результат не содержит опасных символов для любых входов', () => {
    const inputs: unknown[] = ['<img onerror="x">', "'\"`<>&", { a: '<b>' }, [1, '<'], Symbol('<x>')];
    for (const input of inputs) {
      expect(toSafeString(input)).not.toMatch(/[<>"'`]/);
    }
  });

  it('объекты и массивы через String', () => {
    expect(toSafeString({})).toBe('[object Object]');
    expect(toSafeString([1, 2])).toBe('1,2');
  });

  it('Symbol не бросает', () => {
    expect(toSafeString(Symbol('id'))).toBe('Symbol(id)');
  });

  it('объект с бросающим toString не бросает, даёт пустую строку', () => {
    const bad = {
      toString() {
        throw new Error('boom');
      },
    };
    expect(toSafeString(bad)).toBe('');
    expect(toSafeString(Object.create(null))).toBe('');
  });

  it('функция приводится к строке без ошибки', () => {
    expect(typeof toSafeString(() => 1)).toBe('string');
  });
});
