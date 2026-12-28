import path from 'node:path'
import { brotliCompressSync } from 'node:zlib'
import { rolldown } from 'rolldown'
import type { Version } from './versions.ts'

/** What an app imports, by major version. `*` is every export. */
const entries = {
  'Core table only': {
    8: ['createTable', 'getCoreRowModel'],
    9: ['constructTable', 'tableFeatures', 'createCoreRowModel'],
  },
  'Sort, filter and paginate': {
    8: [
      'createTable',
      'getCoreRowModel',
      'getFilteredRowModel',
      'getSortedRowModel',
      'getPaginationRowModel',
    ],
    9: [
      'constructTable',
      'tableFeatures',
      'createCoreRowModel',
      'columnFilteringFeature',
      'rowSortingFeature',
      'rowPaginationFeature',
      'createFilteredRowModel',
      'createSortedRowModel',
      'createPaginatedRowModel',
      'filterFns',
      'sortFns',
    ],
  },
  Everything: { 8: '*', 9: '*' },
} as const

const ENTRY = '\0entry'

/** Minified and Brotli-compressed bytes, with dependencies included. */
export async function measureBundleSizes({ major, dir }: Version) {
  const sizes: Record<string, number> = {}
  const main = JSON.stringify(
    path.join(dir, major === 8 ? 'build/lib/index.mjs' : 'dist/index.js'),
  )
  for (const [name, imports] of Object.entries(entries)) {
    const names = imports[major]
    const lines = [
      names === '*'
        ? `export * from ${main}`
        : `export { ${names.join(', ')} } from ${main}`,
    ]
    if (major === 9) {
      const store = path.join(dir, 'dist/store-reactivity-bindings.js')
      lines.push(
        `export { storeReactivityBindings } from ${JSON.stringify(store)}`,
      )
    }
    const bundle = await rolldown({
      input: ENTRY,
      logLevel: 'silent',
      transform: { define: { 'process.env.NODE_ENV': '"production"' } },
      plugins: [
        {
          name: 'entry',
          resolveId: (id) => (id === ENTRY ? id : null),
          load: (id) => (id === ENTRY ? lines.join('\n') : null),
        },
      ],
    })
    const { output } = await bundle.generate({ format: 'esm', minify: true })
    await bundle.close()
    sizes[name] = brotliCompressSync(output[0].code).length
  }
  return sizes
}
