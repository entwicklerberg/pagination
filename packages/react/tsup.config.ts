import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  sourcemap: true,
  external: ['react', 'react/jsx-runtime', '@entwicklerberg/core'],
  // Next.js App Router: файл должен начинаться с директивы клиентского компонента.
  banner: { js: '"use client";' },
  onSuccess: 'cp src/styles.css dist/styles.css',
});
