import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['./src/index.ts', './src/table.ts'],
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
