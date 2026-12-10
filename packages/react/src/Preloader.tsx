import type { CSSProperties, ReactNode } from 'react';

/** Движение иконки: вращение, пульс или без движения. */
export type PreloaderAnimation = 'spin' | 'pulse' | 'none';

/** Цвета и прозрачность для одной схемы (день или ночь). */
export interface PreloaderPalette {
  /** Цвет фона: #hex, rgb(), hsl() или var(--имя). */
  background?: string;
  /** Цвет иконки: #hex, rgb(), hsl() или var(--имя). */
  color?: string;
  /** Непрозрачность фона, 0..1. */
  opacity?: number;
}

/** Свойства `<Preloader />`. */
export interface PreloaderProps {
  /** Показывать ли прелоадер. `false`: дети выводятся без оверлея. */
  active: boolean;
  /** Контент, который затеняется (обычно список записей). */
  children?: ReactNode;
  /** Размер иконки: число (px) или CSS-длина (`2.5rem`, `48px`). Некорректное значение даёт 40px. */
  size?: number | string;
  /** Цвета и прозрачность для дневной схемы. */
  light?: PreloaderPalette;
  /** Цвета и прозрачность для ночной схемы. */
  dark?: PreloaderPalette;
  /** Схема: `auto` следует `prefers-color-scheme` и классу `.dark` / `data-theme="dark"` у предка; `light` и `dark` фиксируют. */
  scheme?: 'auto' | 'light' | 'dark';
  /** Движение иконки. По умолчанию вращение. */
  animation?: PreloaderAnimation;
  /** Период одного цикла движения, мс (50..10000). */
  speedMs?: number;
  /** Своя иконка вместо кольца. */
  icon?: ReactNode;
  /** Подпись для вспомогательных технологий. Экранирует React. */
  label?: string;
  className?: string;
}

const DEFAULT_LIGHT: Required<PreloaderPalette> = { background: '#808080', color: '#b40e0e', opacity: 0.5 };
const DEFAULT_DARK: Required<PreloaderPalette> = { background: '#000000', color: '#41ff35', opacity: 0.6 };
const DEFAULT_SIZE = '40px';
const DEFAULT_SPEED = 800;

const COLOR = /^(?:#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|(?:rgb|hsl)a?\([0-9.,%\s/]{1,60}\)|var\(--[a-zA-Z0-9_-]{1,64}\))$/;
const LENGTH = /^(?:[0-9]+|[0-9]*\.[0-9]+)(?:px|rem|em)$/;
const MAX_SIZE_PX = 400;

/** Цвет проверяется по допустимому формату; мусор даёт значение по умолчанию. */
function readColor(value: string | undefined, fallback: string): string {
  return typeof value === 'string' && value.length <= 80 && COLOR.test(value) ? value : fallback;
}

/** Прозрачность: число 0..1, остальное зажимается или даёт значение по умолчанию. */
function readOpacity(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value));
}

/** Размер: число в px (1..400) или CSS-длина; иначе 40px. */
function readSize(value: number | string | undefined): string {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 1 && value <= MAX_SIZE_PX ? `${value}px` : DEFAULT_SIZE;
  }
  if (typeof value === 'string' && value.length <= 16 && LENGTH.test(value)) return value;
  return DEFAULT_SIZE;
}

function readSpeed(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_SPEED;
  return Math.min(10000, Math.max(50, Math.round(value)));
}

type PreloaderStyle = CSSProperties & Record<`--sp-pre-${string}`, string>;

/** Прелоадер: затеняет дети и показывает движущуюся иконку, пока `active` истинно. Цвета и размер настраиваются, день/ночь переключаются сами. */
export function Preloader({
  active,
  children,
  size,
  light,
  dark,
  scheme = 'auto',
  animation = 'spin',
  speedMs,
  icon,
  label = 'Loading',
  className,
}: PreloaderProps) {
  const lightPalette = {
    background: readColor(light?.background, DEFAULT_LIGHT.background),
    color: readColor(light?.color, DEFAULT_LIGHT.color),
    opacity: readOpacity(light?.opacity, DEFAULT_LIGHT.opacity),
  };
  const darkPalette = {
    background: readColor(dark?.background, DEFAULT_DARK.background),
    color: readColor(dark?.color, DEFAULT_DARK.color),
    opacity: readOpacity(dark?.opacity, DEFAULT_DARK.opacity),
  };

  const style: PreloaderStyle = {
    '--sp-pre-size': readSize(size),
    '--sp-pre-speed': `${readSpeed(speedMs)}ms`,
    '--sp-pre-bg-light': lightPalette.background,
    '--sp-pre-color-light': lightPalette.color,
    '--sp-pre-opacity-light': String(lightPalette.opacity),
    '--sp-pre-bg-dark': darkPalette.background,
    '--sp-pre-color-dark': darkPalette.color,
    '--sp-pre-opacity-dark': String(darkPalette.opacity),
  };

  const iconNode = icon ?? <span className="sp-preload-ring" aria-hidden="true" />;

  return (
    <div
      className={['sp-preload-host', className].filter(Boolean).join(' ')}
      aria-busy={active}
    >
      {children}
      {active && (
        <div
          className="sp-preload"
          role="status"
          aria-label={label}
          data-scheme={scheme}
          data-animation={animation}
          style={style}
        >
          <span className="sp-preload-icon">{iconNode}</span>
        </div>
      )}
    </div>
  );
}
