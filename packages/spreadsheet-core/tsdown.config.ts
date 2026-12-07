import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: [
    './src/index.ts',
    // Lean, tree-shakeable entries: a consumer importing `constructWorkbook`
    // from `./construct` and only the capabilities they need from
    // `./capabilities` gets a module graph free of the ~1375-line `./functions`
    // builtin catalog (which only `./index` and `./workbook` pull in).
    './src/construct.ts',
    './src/capabilities/index.ts',
  ],
  format: ['esm'],
  unbundle: true,
  dts: true,
  sourcemap: false,
  clean: true,
  minify: false,
  fixedExtension: false,
  exports: true,
  publint: {
    strict: true,
  },
})
