import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

/**
 * Ищет обращения к браузерным глобалам: голые идентификаторы и `globalThis|self|global.X`, `['X']`.
 * Допустимы только ключ объекта (`window: x`) и свойство (`snapshot.window`).
 */
function findForbiddenGlobals(code: string): string[] {
  const names = '(?:window|document|ResizeObserver)';
  const viaGlobal = new RegExp(`\\b(?:globalThis|self|global)\\s*(?:\\??\\.\\s*${names}\\b|\\[\\s*['"\`]${names}['"\`]\\s*\\])`, 'g');
  const found: string[] = [...(code.match(viaGlobal) ?? [])];
  const bare = new RegExp(`(?<![.\\w$'"\`])${names}\\b(?!['"\`])`, 'g');
  for (const m of code.matchAll(bare)) {
    const before = code.slice(0, m.index).trimEnd().slice(-1);
    const after = code.slice(m.index + m[0].length).trimStart();
    const isKey = (before === '{' || before === ',') && after.startsWith(':') && !after.startsWith('::');
    if (!isKey) found.push(m[0]);
  }
  return found;
}

describe('поиск браузерных глобалов', () => {
  it.each(['globalThis.document.body', 'self.ResizeObserver', "globalThis['window']", 'ok ? window : null', 'typeof window', 'new ResizeObserver(f)'])(
    'ловит %s',
    (code) => {
      expect(findForbiddenGlobals(code)).not.toEqual([]);
    },
  );
  it.each(['{ window: x }', 'snapshot.window', 'const a = next.window;', '{ ...next, window: snapshot.window }'])('пропускает %s', (code) => {
    expect(findForbiddenGlobals(code)).toEqual([]);
  });
});

describe('сборка core', () => {
  beforeAll(() => {
    execFileSync('pnpm', ['build'], { cwd: root, stdio: 'pipe' });
  }, 120_000);

  it('собраны ESM, CJS и типы для каждого subpath', () => {
    for (const name of ['index', 'errors', 'escape', 'settings', 'window', 'chunks', 'total', 'responsive', 'controller']) {
      for (const ext of ['js', 'cjs', 'd.ts', 'd.cts']) {
        expect(existsSync(join(dist, `${name}.${ext}`)), `${name}.${ext}`).toBe(true);
      }
    }
  });

  it('в собранных файлах нет react, vue, window, document, ResizeObserver', () => {
    const files = readdirSync(dist).filter((f) => /\.(js|cjs)$/.test(f));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const code = readFileSync(join(dist, f), 'utf8').replace(/^\s*\/\/.*$/gm, '');
      expect(code, f).not.toMatch(/\b(?:from\s+|require\()['"](?:react|vue|react-dom)/);
      expect(findForbiddenGlobals(code), f).toEqual([]);
    }
  });

  it('у пакета нет runtime-зависимостей', () => {
    const pkg: unknown = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    expect(pkg).not.toHaveProperty('dependencies');
    expect(pkg).toHaveProperty('sideEffects', false);
  });
});
