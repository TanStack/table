/**
 * Phase 3: the one-registry era. Code-mode functions live in the workbook
 * registry (origin `code-mode`) — no sidecar — so removal is honoured by the
 * export; the example gate rejects empty examples; runtime throws keep their
 * message; and a Code Mode function can receive a range argument.
 */

import { describe, expect, it } from 'vitest'
import { Workbook } from '@tanstack/spreadsheet-core'
import { compileCodeFunction } from '../src/compile'
import { stageFunction } from '../src/authoring'
import {
  exportCodeFunctions,
  registerCompiled,
  rehydrateCodeFunctions,
} from '../src/persist'
import type { ErrorValue, Ref } from '@tanstack/spreadsheet-core'

const A = (row: number, col: number): Ref => ({ sheet: 's1', row, col })
function wb() {
  const w = new Workbook()
  w.addSheet('s1')
  return w
}

const DOUBLE = {
  name: 'FN.DOUBLE',
  args: [{ name: 'x' }],
  source: 'return x * 2',
}

describe('registry reunification', () => {
  it('a removed code function stays removed through export/rehydrate', () => {
    const w = wb()
    registerCompiled(w, compileCodeFunction(DOUBLE))
    expect(exportCodeFunctions(w)).toHaveLength(1)

    w.removeFunction('FN.DOUBLE')
    // the resurrection bug: export must no longer include it
    expect(exportCodeFunctions(w)).toHaveLength(0)

    // rehydrating the (now empty) export leaves it gone
    rehydrateCodeFunctions(w, exportCodeFunctions(w))
    expect(w.functionCatalog().some((e) => e.name === 'FN.DOUBLE')).toBe(false)
  })

  it('tags code-mode origin in the one catalog', () => {
    const w = wb()
    registerCompiled(w, compileCodeFunction(DOUBLE))
    const entry = w.functionCatalog().find((e) => e.name === 'FN.DOUBLE')
    expect(entry?.origin).toBe('code-mode')
    expect(entry?.version).toBeTruthy()
  })
})

describe('example gate', () => {
  it('an empty example list cannot pass', () => {
    expect(stageFunction(DOUBLE, []).passed).toBe(false)
    expect(stageFunction(DOUBLE, [{ args: [5], expected: 10 }]).passed).toBe(
      true,
    )
  })
})

describe('error fidelity', () => {
  it('a runtime throw keeps its message on the error value detail', () => {
    const w = wb()
    registerCompiled(
      w,
      compileCodeFunction({
        name: 'FN.BOOM',
        args: [{ name: 'x' }],
        source: 'throw new Error("kaboom:" + x)',
      }),
    )
    w.set('A1', '=FN.BOOM(7)')
    const v = w.getCell(A(0, 0))?.value as ErrorValue
    expect(v.code).toBe('#VALUE!')
    expect(v.detail).toContain('kaboom:7')
  })

  it('the version hash is 64-bit (16 hex chars), collision-resistant', () => {
    expect(compileCodeFunction(DOUBLE).version).toMatch(/^[0-9a-f]{16}$/)
  })
})

describe('range arguments for code-mode functions', () => {
  it('receives a declared range argument as a 2D grid', () => {
    const w = wb()
    registerCompiled(
      w,
      compileCodeFunction({
        name: 'FN.GRIDSUM',
        args: [{ name: 'block', acceptsRange: true }],
        source:
          'return block.flat().reduce((a, b) => a + (typeof b === "number" ? b : 0), 0)',
      }),
    )
    w.setMany([
      { ref: 'A1', input: '1' },
      { ref: 'A2', input: '2' },
      { ref: 'A3', input: '3' },
      { ref: 'B1', input: '=FN.GRIDSUM(A1:A3)' },
    ])
    expect(w.getCell(A(0, 1))?.value).toBe(6)
  })
})
