import js from '@eslint/js';
import { builtinModules } from 'node:module';
import globals from 'globals';
import tseslint from 'typescript-eslint';
// @ts-ignore: 플러그인 타입 선언이 없는 경우를 대비
import reactHooks from 'eslint-plugin-react-hooks';
// @ts-ignore
import reactRefresh from 'eslint-plugin-react-refresh';
import { defineConfig, globalIgnores } from 'eslint/config';
import type { Linter } from 'eslint';

const nodeImports = [...builtinModules, 'electron'].map(name => ({
  name, message: 'Keep Node and Electron modules in their runtime adapters.',
}));

export default defineConfig([
  globalIgnores([
    'dist/**',
    'out/**',
    'frontend/mobile/android/**',
    'frontend/mobile/ios/**',
    'public/external/**',
    'frontend/shared/src/_legacy/**',
  ]),
  {
    // 린트 대상을 TS 파일까지 확장합니다.
    files: ['**/*.{js,jsx,ts,tsx}'],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ] as Linter.Config[],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    rules: {
      'no-unused-vars': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': 'off',
      '@typescript-eslint/ban-ts-comment': 'off',
      '@typescript-eslint/no-empty-object-type': 'off',
      '@typescript-eslint/no-require-imports': 'off',
      'no-empty': 'off',
      'prefer-const': 'off',
      'react-refresh/only-export-components': 'off',
      'react-hooks/rules-of-hooks': 'off',
      'react-hooks/immutability': 'off',
      'react-hooks/preserve-manual-memoization': 'off',
      'react-hooks/purity': 'off',
      'react-hooks/set-state-in-effect': 'off',
    },
  },
  {
    files: ['backend/javascript/{models,packages/cv-val}/**/*.{ts,js}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['@/**', '@apps/**', '@shared/**', '@modules/**', '@cv-val-ui/**', '@packages/**', '**/frontend/**', '**/assets/modules/**'], message: 'Backend code must stay independent of frontend runtimes.' },
        ],
      }],
    },
  },
  {
    files: ['backend/javascript/{models/{pipeline,shared},packages/cv-val/{core,detectors}}/**/*.{ts,js}'],
    rules: {
      'no-restricted-imports': ['error', {
        paths: nodeImports,
        patterns: [
          { group: ['@/**', '@apps/**', '@shared/**', '@modules/**', '@cv-val-ui/**', '@packages/**', '**/frontend/**', '**/assets/modules/**'], message: 'Backend code must stay independent of frontend runtimes.' },
          { group: ['node:*', '@backend/cv-val/cli/**', '**/cli/**', '**/models/node/**', '**/node/**'], message: 'Shared analysis must stay independent of Node adapters.' },
        ],
      }],
    },
  },
  {
    files: ['frontend/shared/apps/browser-analysis/**/*.{ts,js}', 'frontend/shared/packages/cv-val-ui/compat/**/*.{ts,js}'],
    rules: {
      'no-restricted-imports': ['error', {
        paths: nodeImports,
        patterns: [
          { group: ['node:*', '@backend/cv-val/cli/**', '**/cv-val/cli/**', '**/models/node/**', '**/frontend/desktop/**', '**/desktop/electron/**'], message: 'Browser analysis must stay independent of Node and Electron adapters.' },
        ],
      }],
    },
  },
  {
    files: ['frontend/shared/apps/models/legacy/track-ball/detector/yolo-live.js'],
    languageOptions: {
      globals: {
        tf: 'readonly',
      },
    },
  },
  {
    files: ['frontend/desktop/electron/**/*.{js,ts}', '*.config.{js,ts}', 'eslint.config.ts'],
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.browser,
      },
    },
  },
]);
