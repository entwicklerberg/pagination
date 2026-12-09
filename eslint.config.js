import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const forbiddenGlobals = ['window', 'document', 'ResizeObserver', 'navigator', 'localStorage'].map((name) => ({
  name,
  message: 'core не должен знать про DOM: ширину и видимость сообщает адаптер.',
}));

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', '**/coverage/**', '**/.next/**', '**/next-env.d.ts', 'example/**'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
    },
  },
  {
    files: ['packages/core/src/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-globals': ['error', ...forbiddenGlobals],
      'no-restricted-imports': [
        'error',
        { patterns: ['react', 'react/*', 'react-dom', 'react-dom/*', 'vue', 'vue/*', 'nuxt', 'next', 'next/*'] },
      ],
    },
  },
  {
    files: ['**/*.config.{js,ts}'],
    rules: { '@typescript-eslint/consistent-type-assertions': 'off' },
  },
);
