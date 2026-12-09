const REPLACEMENTS: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '`': '&#96;',
};

/**
 * Приводит любое значение к строке и экранирует `& < > " ' \``.
 * `null` и `undefined` дают пустую строку. Не бросает ни на каких входах:
 * если приведение к строке падает (объект без прототипа, бросающий `toString`), вернёт `''`.
 */
export function toSafeString(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text: string;
  try {
    text = String(value);
  } catch {
    return '';
  }
  return text.replace(/[&<>"'`]/g, (ch) => REPLACEMENTS[ch] ?? '');
}
