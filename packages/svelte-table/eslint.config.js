// @ts-check

// Oxlint lints this package, including `<script>` blocks. ESLint runs only
// the Svelte template rules, which need `svelte-eslint-parser`.
import tsParser from '@typescript-eslint/parser'
import pluginSvelte from 'eslint-plugin-svelte'

/** @type {import('eslint').Linter.Config[]} */
const config = [
  ...pluginSvelte.configs['flat/recommended'],
  {
    files: ['**/*.svelte', '**/*.svelte.ts'],
    languageOptions: {
      parserOptions: {
        parser: tsParser,
        projectService: true,
        extraFileExtensions: ['.svelte'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      'svelte/block-lang': ['error', { script: ['ts'] }],
      'svelte/no-svelte-internal': 'error',
      'svelte/valid-compile': 'off',
    },
  },
  {
    files: ['**/FlexRender.svelte'],
    rules: {
      // The rule does not detect property reads through this component's
      // generic union-based Props type.
      'svelte/no-unused-props': 'off',
    },
  },
]

export default config
