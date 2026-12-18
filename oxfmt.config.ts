import { tanstackConfig } from '@tanstack/oxfmt-config'
import { defineConfig } from 'oxfmt'

export default defineConfig({
  ...tanstackConfig,
  svelte: true,
  overrides: [
    {
      files: ['examples/angular/**/*.html'],
      options: { printWidth: 100 },
    },
  ],
  ignorePatterns: [
    ...tanstackConfig.ignorePatterns,
    '**/.angular',
    '**/.nx',
    '**/.tanstack',
    '**/old-examples',
    '**/playwright-report',
    '**/reference',
    '**/test-results',
    'docs/config.json',
    // TanStack Router regenerates this on build, in an order `sortImports` rejects
    '**/routeTree.gen.ts',
  ],
})
