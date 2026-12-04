// @ts-check

import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * List your npm packages here. The first package will be used as the versioner.
 * @type {import('./types').Package[]}
 */
export const packages = [
  {
    name: '@tanstack/table-core',
    packageDir: 'packages/table-core',
  },
  {
    name: '@tanstack/table-devtools',
    packageDir: 'packages/table-devtools',
  },
  {
    name: '@tanstack/alpine-table',
    packageDir: 'packages/alpine-table',
  },
  {
    name: '@tanstack/angular-table',
    packageDir: 'packages/angular-table',
  },
  {
    name: '@tanstack/angular-table-devtools',
    packageDir: 'packages/angular-table-devtools',
  },
  {
    name: '@tanstack/ember-table',
    packageDir: 'packages/ember-table',
  },
  {
    name: '@tanstack/lit-table',
    packageDir: 'packages/lit-table',
  },
  {
    name: '@tanstack/octane-table',
    packageDir: 'packages/octane-table',
  },
  {
    name: '@tanstack/preact-table',
    packageDir: 'packages/preact-table',
  },
  {
    name: '@tanstack/preact-table-devtools',
    packageDir: 'packages/preact-table-devtools',
  },
  {
    name: '@tanstack/react-table',
    packageDir: 'packages/react-table',
  },
  {
    name: '@tanstack/react-table-devtools',
    packageDir: 'packages/react-table-devtools',
  },
  {
    name: '@tanstack/solid-table',
    packageDir: 'packages/solid-table',
  },
  {
    name: '@tanstack/solid-table-devtools',
    packageDir: 'packages/solid-table-devtools',
  },
  {
    name: '@tanstack/svelte-table',
    packageDir: 'packages/svelte-table',
  },
  {
    name: '@tanstack/vue-table',
    packageDir: 'packages/vue-table',
  },
  {
    name: '@tanstack/vue-table-devtools',
    packageDir: 'packages/vue-table-devtools',
  },
  {
    name: '@tanstack/match-sorter-utils',
    packageDir: 'packages/match-sorter-utils',
  },
  {
    name: '@tanstack/spreadsheet-core',
    packageDir: 'packages/spreadsheet-core',
  },
  {
    name: '@tanstack/react-spreadsheet',
    packageDir: 'packages/react-spreadsheet',
  },
  {
    name: '@tanstack/spreadsheet-table-v9',
    packageDir: 'packages/spreadsheet-table-v9',
  },
  {
    name: '@tanstack/spreadsheet-xlsx',
    packageDir: 'packages/spreadsheet-xlsx',
  },
  {
    name: '@tanstack/spreadsheet-table-utils',
    packageDir: 'packages/spreadsheet-table-utils',
  },
]

const __dirname = fileURLToPath(new URL('.', import.meta.url))
export const rootDir = resolve(__dirname, '..')
