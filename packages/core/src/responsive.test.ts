import { describe, expect, it } from 'vitest';
import { slotsForWidth } from './responsive';

const base = { itemWidth: 40, gap: 4, reserved: 0, min: 5, max: 11 };

describe('slotsForWidth: расчёт числа слотов по ширине', () => {
  it('320 px даёт минимум, 768 px середину, 1440 px максимум', () => {
    // 320: floor(324/44) = 7
    expect(slotsForWidth({ ...base, width: 320 })).toBe(7);
    // 768: floor(772/44) = 17 -> зажато до max 11
    expect(slotsForWidth({ ...base, width: 768 })).toBe(11);
    expect(slotsForWidth({ ...base, width: 1440 })).toBe(11);
    // 400: floor(404/44) = 9
    expect(slotsForWidth({ ...base, width: 400 })).toBe(9);
  });

  it('учитывает reserved (кнопки prev/next)', () => {
    // floor((320-88+4)/44) = 5
    expect(slotsForWidth({ ...base, width: 320, reserved: 88 })).toBe(5);
  });

  it('чётное значение уменьшается до нечётного', () => {
    // floor((356+4)/44) = 8 -> 7
    expect(slotsForWidth({ ...base, width: 356 })).toBe(7);
  });

  it('узкая ширина даёт min', () => {
    expect(slotsForWidth({ ...base, width: 100 })).toBe(5);
    expect(slotsForWidth({ ...base, width: 0 })).toBe(5);
  });

  it('мусорная ширина (NaN, отрицательная, Infinity) даёт min', () => {
    expect(slotsForWidth({ ...base, width: Number.NaN })).toBe(5);
    expect(slotsForWidth({ ...base, width: -5 })).toBe(5);
    expect(slotsForWidth({ ...base, width: Number.POSITIVE_INFINITY })).toBe(5);
  });

  it('itemWidth <= 0 или не конечная даёт min', () => {
    expect(slotsForWidth({ ...base, width: 1000, itemWidth: 0 })).toBe(5);
    expect(slotsForWidth({ ...base, width: 1000, itemWidth: -3 })).toBe(5);
    expect(slotsForWidth({ ...base, width: 1000, itemWidth: Number.NaN })).toBe(5);
    expect(slotsForWidth({ ...base, width: 1000, itemWidth: Number.POSITIVE_INFINITY })).toBe(5);
  });

  it('отрицательные gap и reserved считаются нулём', () => {
    expect(slotsForWidth({ ...base, width: 400, gap: -10 })).toBe(slotsForWidth({ ...base, width: 400, gap: 0 }));
    expect(slotsForWidth({ ...base, width: 400, reserved: -50 })).toBe(slotsForWidth({ ...base, width: 400 }));
    // не конечные gap/reserved тоже нули
    expect(slotsForWidth({ ...base, width: 400, gap: Number.NaN })).toBe(slotsForWidth({ ...base, width: 400, gap: 0 }));
  });

  it('min > max: границы меняются местами', () => {
    expect(slotsForWidth({ ...base, width: 400, min: 11, max: 5 })).toBe(9);
    expect(slotsForWidth({ ...base, width: 100, min: 11, max: 5 })).toBe(5);
  });

  it('чётные границы: результат нечётный, пока в диапазоне есть нечётное', () => {
    expect(slotsForWidth({ ...base, width: 100, min: 4, max: 10 })).toBe(5);
    expect(slotsForWidth({ ...base, width: 5000, min: 4, max: 10 })).toBe(9);
    expect(slotsForWidth({ ...base, width: 100, min: 4, max: 6 })).toBe(5);
  });

  it('в диапазоне нет нечётного: возвращается min', () => {
    expect(slotsForWidth({ ...base, width: 5000, min: 6, max: 6 })).toBe(6);
    expect(slotsForWidth({ ...base, width: 100, min: 6, max: 6 })).toBe(6);
  });

  it('min == max нечётное', () => {
    expect(slotsForWidth({ ...base, width: 5000, min: 7, max: 7 })).toBe(7);
  });

  it('дробные и не конечные границы приводятся к целым', () => {
    expect(slotsForWidth({ ...base, width: 100, min: 5.9, max: 11 })).toBe(5);
    expect(slotsForWidth({ ...base, width: 5000, min: 5, max: Number.NaN })).toBe(11);
    expect(slotsForWidth({ ...base, width: 100, min: Number.NaN, max: 11 })).toBe(5);
  });
});
