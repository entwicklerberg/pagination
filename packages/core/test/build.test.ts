import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

describe('сборка core', () => {
  beforeAll(() => {
    execFileSync('pnpm', ['build'], { cwd: root, stdio: 'pipe' });
  }, 120_000);

  it('собраны ESM, CJS и типы для каждого subpath', () => {
    for (const name of ['index', 'errors', 'escape', 'settings', 'window', 'chunks', 'total']) {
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
      expect(code, f).not.toMatch(/\b(?:window|document|ResizeObserver)\b/);
    }
  });

  it('у пакета нет runtime-зависимостей', () => {
    const pkg: unknown = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    expect(pkg).not.toHaveProperty('dependencies');
    expect(pkg).toHaveProperty('sideEffects', false);
  });
});
