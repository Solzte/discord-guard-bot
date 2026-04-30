// Flat ESLint configuration (ESLint 9+).
import js from '@eslint/js';
import globals from 'globals';

export default [
  js.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: {
        ...globals.node,
        ...globals.es2024,
      },
    },
    linterOptions: {
      reportUnusedDisableDirectives: true,
    },
    rules: {
      'no-unused-vars': ['warn', {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^(_|err\\d?$)',
      }],
      'no-console': 'off',
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-shadow': 'warn',
      'no-return-await': 'warn',
      'prefer-const': 'error',
      'no-var': 'error',
      'eqeqeq': ['error', 'smart'],
      'curly': ['error', 'multi-line'],
      'no-implicit-coercion': ['warn', { boolean: false }],
      'no-throw-literal': 'error',
      'no-prototype-builtins': 'off',
    },
  },
  {
    ignores: ['node_modules/**', '.git/**', '*.min.js'],
  },
];
