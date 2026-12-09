import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'src/errors.ts', 'src/escape.ts', 'src/settings.ts', 'src/window.ts', 'src/chunks.ts', 'src/total.ts', 'src/responsive.ts', 'src/controller.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  sourcemap: true,
  splitting: true,
  treeshake: true,
});
