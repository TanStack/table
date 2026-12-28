// @vitest-environment node
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { ModuleKind, transpileModule } from 'typescript'
import { expect, it } from 'vitest'

it.each(['development', 'production'])(
  'can read an inlined %s NODE_ENV without a process global',
  (mode) => {
    const source = readFileSync(
      new URL('../../../src/canReadNodeEnv.ts', import.meta.url),
      'utf8',
    )
    // Match the NODE_ENV substitution used by the row-selection example.
    const { outputText } = transpileModule(
      source.replaceAll('process.env.NODE_ENV', JSON.stringify(mode)),
      { compilerOptions: { module: ModuleKind.CommonJS } },
    )
    expect(
      runInNewContext(`${outputText}\nexports.canReadNodeEnv()`, {
        exports: {},
      }),
    ).toBe(true)
  },
)
