import { PaginationConfigError } from './errors';

/** Рекурсивный `Partial`: любое вложенное поле можно не указывать. */
export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

/** Тема: значения становятся CSS-переменными на корневом элементе адаптера. */
export interface PaginationTheme {
  color: string;
  borderColor: string;
  activeColor: string;
  activeBackground: string;
  radius: string;
}

/** Полные (проверенные) настройки пагинации. */
export interface PaginationSettings {
  /** Записей на странице. */
  pageSize: number;
  /** Записей в блоке (одна загрузка). Кратен `pageSize`. */
  chunkSize: number;
  /** Сколько блоков держать в кэше (LRU). */
  maxChunks: number;
  /** За сколько последних страниц блока начинать префетч следующего. */
  prefetchPages: number;
  /** Число элементов панели страниц (нечётное). */
  slots: number;
  minSlots: number;
  maxSlots: number;
  /** Период пересчёта общего числа, мс. `0` выключает, иначе не меньше 15000. */
  refreshIntervalMs: number;
  /** При смене `total` помечать остальные блоки устаревшими. */
  staleOnTotalChange: boolean;
  theme: PaginationTheme;
}

/** Ввод пользователя: любые поля можно опустить. */
export type PaginationSettingsInput = DeepPartial<PaginationSettings>;

/** Значения по умолчанию. Цвета из старого класса SuperPagination. */
export const defaultSettings: PaginationSettings = Object.freeze({
  pageSize: 10,
  chunkSize: 1000,
  maxChunks: 5,
  prefetchPages: 2,
  slots: 7,
  minSlots: 5,
  maxSlots: 11,
  refreshIntervalMs: 300000,
  staleOnTotalChange: true,
  theme: Object.freeze({
    color: '#b40e0e',
    borderColor: '#000000',
    activeColor: '#41ff35',
    activeBackground: '#ffffff',
    radius: '0',
  }),
});

const MIN_REFRESH_MS = 15000;
const MAX_REFRESH_MS = 86_400_000;

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const FUNC_COLOR = /^(?:rgb|hsl)a?\(\s*[0-9.]+(?:deg|%)?(?:\s*,\s*|\s+)[0-9.]+%?(?:\s*,\s*|\s+)[0-9.]+%?(?:\s*[,/]\s*[0-9.]+%?)?\s*\)$/;
const MAX_COLOR_LENGTH = 64;
const MAX_RADIUS_LENGTH = 32;
const CSS_VAR = /^var\(--[a-zA-Z0-9_-]+\)$/;
const RADIUS = /^(?:0|(?:[0-9]+|[0-9]*\.[0-9]+)(?:px|rem|em|%))$/;

/** Только простые объекты (прототип `Object.prototype` или `null`): `Date`, `Map` и т. п. отклоняются. */
function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Читает только собственные свойства: унаследованные через прототип игнорируются. */
function own(obj: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(obj, key) ? obj[key] : undefined;
}

function rejectUnknownKeys(obj: Record<string, unknown>, allowed: readonly string[], where: string): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) {
      throw new PaginationConfigError(`Неизвестная настройка "${where}${key.slice(0, 40)}"`);
    }
  }
}

function readInt(obj: Record<string, unknown>, key: string, fallback: number, min: number, max: number): number {
  const raw = own(obj, key);
  if (raw === undefined) return fallback;
  if (typeof raw !== 'number') throw new PaginationConfigError(`${key}: нужно число`);
  const value = Number(raw);
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    throw new PaginationConfigError(`${key}: нужно конечное целое число`);
  }
  if (value < min || value > max) {
    throw new PaginationConfigError(`${key}: значение должно быть в диапазоне [${min}, ${max}]`);
  }
  return value;
}

function readOddInt(obj: Record<string, unknown>, key: string, fallback: number): number {
  const value = readInt(obj, key, fallback, 5, 101);
  if (value % 2 === 0) throw new PaginationConfigError(`${key}: число должно быть нечётным`);
  return value;
}

function readColor(obj: Record<string, unknown>, key: string, fallback: string): string {
  const raw = own(obj, key);
  if (raw === undefined) return fallback;
  if (typeof raw !== 'string' || raw.length > MAX_COLOR_LENGTH || !(HEX_COLOR.test(raw) || FUNC_COLOR.test(raw) || CSS_VAR.test(raw))) {
    throw new PaginationConfigError(`theme.${key}: допустимы #hex, rgb(), hsl(), var(--имя)`);
  }
  return raw;
}

function readRadius(obj: Record<string, unknown>, fallback: string): string {
  const raw = own(obj, 'radius');
  if (raw === undefined) return fallback;
  if (typeof raw !== 'string' || raw.length > MAX_RADIUS_LENGTH || !(RADIUS.test(raw) || CSS_VAR.test(raw))) {
    throw new PaginationConfigError('theme.radius: допустимы длина (px, rem, em, %), 0 или var(--имя)');
  }
  return raw;
}

function resolveTheme(input: unknown, base: PaginationTheme): PaginationTheme {
  if (input === undefined) return { ...base };
  if (!isRecord(input)) throw new PaginationConfigError('theme: нужен объект');
  rejectUnknownKeys(input, ['color', 'borderColor', 'activeColor', 'activeBackground', 'radius'], 'theme.');
  return {
    color: readColor(input, 'color', base.color),
    borderColor: readColor(input, 'borderColor', base.borderColor),
    activeColor: readColor(input, 'activeColor', base.activeColor),
    activeBackground: readColor(input, 'activeBackground', base.activeBackground),
    radius: readRadius(input, base.radius),
  };
}

/**
 * Проверяет пользовательские настройки и сливает их с `defaultSettings`.
 * Неизвестные ключи, неверные типы и значения вне границ дают `PaginationConfigError`.
 * Чётные `slots` отклоняются (не угадываем). Результат заморожен.
 */
export function resolveSettings(input?: PaginationSettingsInput): PaginationSettings {
  const d = defaultSettings;
  if (input === undefined) {
    return Object.freeze({ ...d, theme: Object.freeze({ ...d.theme }) });
  }
  if (!isRecord(input)) throw new PaginationConfigError('Настройки: нужен объект');
  rejectUnknownKeys(
    input,
    ['pageSize', 'chunkSize', 'maxChunks', 'prefetchPages', 'slots', 'minSlots', 'maxSlots', 'refreshIntervalMs', 'staleOnTotalChange', 'theme'],
    '',
  );

  const pageSize = readInt(input, 'pageSize', d.pageSize, 1, 1000);
  const chunkSize = readInt(input, 'chunkSize', d.chunkSize, 1, 100_000);
  if (chunkSize < pageSize || chunkSize % pageSize !== 0) {
    throw new PaginationConfigError('chunkSize должен быть кратен pageSize и не меньше него');
  }

  const minSlots = readOddInt(input, 'minSlots', d.minSlots);
  const maxSlots = readOddInt(input, 'maxSlots', d.maxSlots);
  const slots = readOddInt(input, 'slots', d.slots);
  if (minSlots > maxSlots) throw new PaginationConfigError('minSlots не может быть больше maxSlots');
  if (slots < minSlots || slots > maxSlots) {
    throw new PaginationConfigError('slots должен лежать в диапазоне [minSlots, maxSlots]');
  }

  const refreshIntervalMs = readInt(input, 'refreshIntervalMs', d.refreshIntervalMs, 0, MAX_REFRESH_MS);
  if (refreshIntervalMs !== 0 && refreshIntervalMs < MIN_REFRESH_MS) {
    throw new PaginationConfigError(`refreshIntervalMs: 0 (выключено) или не меньше ${MIN_REFRESH_MS}`);
  }

  const stale = own(input, 'staleOnTotalChange');
  if (stale !== undefined && typeof stale !== 'boolean') {
    throw new PaginationConfigError('staleOnTotalChange: нужен boolean');
  }

  return Object.freeze({
    pageSize,
    chunkSize,
    maxChunks: readInt(input, 'maxChunks', d.maxChunks, 1, 100),
    prefetchPages: readInt(input, 'prefetchPages', d.prefetchPages, 0, 1000),
    slots,
    minSlots,
    maxSlots,
    refreshIntervalMs,
    staleOnTotalChange: stale ?? d.staleOnTotalChange,
    theme: Object.freeze(resolveTheme(own(input, 'theme'), d.theme)),
  });
}
