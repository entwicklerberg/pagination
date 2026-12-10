// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Preloader } from './Preloader';

afterEach(() => cleanup());

const box = () => screen.getByRole('status', { name: 'Loading' });
const cssVar = (name: string) => box().style.getPropertyValue(name);

describe('Preloader', () => {
  it('не выводит оверлей, когда active = false, и выводит дети', () => {
    render(<Preloader active={false}><p>записи</p></Preloader>);
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByText('записи')).toBeTruthy();
  });

  it('показывает оверлей со статусом, когда active = true', () => {
    render(<Preloader active><p>записи</p></Preloader>);
    expect(box()).toBeTruthy();
    expect(screen.getByText('записи')).toBeTruthy();
  });

  it('размер: число в px, CSS-длина; мусор и выход за границы дают 40px', () => {
    const { rerender } = render(<Preloader active size={48} />);
    expect(cssVar('--sp-pre-size')).toBe('48px');
    rerender(<Preloader active size="2.5rem" />);
    expect(cssVar('--sp-pre-size')).toBe('2.5rem');
    rerender(<Preloader active size="expression(alert(1))" />);
    expect(cssVar('--sp-pre-size')).toBe('40px');
    rerender(<Preloader active size={9999} />);
    expect(cssVar('--sp-pre-size')).toBe('40px');
    rerender(<Preloader active size={Number.NaN} />);
    expect(cssVar('--sp-pre-size')).toBe('40px');
  });

  it('прозрачность зажимается в [0, 1]; не число даёт значение по умолчанию', () => {
    const { rerender } = render(<Preloader active light={{ opacity: 5 }} dark={{ opacity: -1 }} />);
    expect(cssVar('--sp-pre-opacity-light')).toBe('1');
    expect(cssVar('--sp-pre-opacity-dark')).toBe('0');
    rerender(<Preloader active light={{ opacity: Number.NaN }} />);
    expect(cssVar('--sp-pre-opacity-light')).toBe('0.5');
  });

  it('цвета: допустимые формы проходят, инъекция отклоняется', () => {
    render(
      <Preloader
        active
        light={{ background: '#fff', color: 'rgb(10, 20, 30)' }}
        dark={{ background: 'url(x)', color: 'var(--brand)' }}
      />,
    );
    expect(cssVar('--sp-pre-bg-light')).toBe('#fff');
    expect(cssVar('--sp-pre-color-light')).toBe('rgb(10, 20, 30)');
    expect(cssVar('--sp-pre-bg-dark')).toBe('#000000');
    expect(cssVar('--sp-pre-color-dark')).toBe('var(--brand)');
  });

  it('схема и движение передаются атрибутами; по умолчанию auto и spin', () => {
    const { rerender } = render(<Preloader active />);
    expect(box().getAttribute('data-scheme')).toBe('auto');
    expect(box().getAttribute('data-animation')).toBe('spin');
    rerender(<Preloader active scheme="dark" animation="pulse" />);
    expect(box().getAttribute('data-scheme')).toBe('dark');
    expect(box().getAttribute('data-animation')).toBe('pulse');
  });

  it('своя иконка заменяет кольцо', () => {
    render(<Preloader active icon={<span>ICON</span>} />);
    expect(screen.getByText('ICON')).toBeTruthy();
  });
});
