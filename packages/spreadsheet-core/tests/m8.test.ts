/**
 * M8 — function registry (§2 of the Extension Spec v0.1).
 *
 * Covers: per-workbook registration of a namespaced custom sync pack; parse +
 * evaluate of a dotted function call; the function catalog + portability
 * manifest; collision rejection against builtins / duplicates / bare names;
 * parse-time validation; and the fenced FunctionContext (calling cell + ports).
 */

import { describe, expect, it } from 'vitest'
import { Workbook } from '../src/workbook'
import { FunctionCollisionError } from '../src/ports'
import { toNum } from '../src/eval'
import type { FnContext, FunctionPack } from '../src/ports'
import type { CellValue, Ref } from '../src/types'

// ---------------------------------------------------------------------------
// A test-only custom sync pack
// ---------------------------------------------------------------------------

/** ACME domain pack: a company tax rate and a port-backed, cell-aware helper. */
function acmePack(): FunctionPack {
  return {
    name: 'ACME',
    version: '1.2.3',
    functions: [
      {
        name: 'ACME.TAX',
        kind: 'sync',
        minArgs: 1,
        maxArgs: 1,
        description: 'Apply the ACME tax rate to an amount.',
        returns: 'number',
        args: [{ name: 'amount', type: 'number' }],
        evaluate(ctx) {
          const n = toNum(ctx.args.scalar(0))
          return typeof n === 'number' ? n * 0.09 : n
        },
      },
      {
        // Reads a declared port (fenced external state) rather than ambient data,
        // and reports the calling cell it was handed.
        name: 'ACME.RATE',
        kind: 'sync',
        minArgs: 0,
        maxArgs: 0,
        description: 'The host-injected ACME rate.',
        returns: 'number',
        evaluate(ctx: FnContext) {
          const rate = (ctx.ports?.acmeRate as number | undefined) ?? 0
          return rate
        },
      },
      {
        name: 'ACME.WHEREAMI',
        kind: 'sync',
        minArgs: 0,
        maxArgs: 0,
        description: 'The address of the calling cell (for fencing tests).',
        returns: 'string',
        evaluate(ctx: FnContext) {
          return ctx.cell
            ? `${ctx.cell.sheet}:${ctx.cell.row},${ctx.cell.col}`
            : 'none'
        },
      },
    ],
  }
}

function wb(opts?: ConstructorParameters<typeof Workbook>[0]) {
  const w = new Workbook(opts)
  w.addSheet('s1')
  return w
}
const ref = (row: number, col: number): Ref => ({ sheet: 's1', row, col })
function set(w: Workbook, ...e: Array<[number, number, string]>) {
  return w.applyPatches(e.flatMap(([r, c, i]) => w.setInput(ref(r, c), i)))
}
const val = (w: Workbook, r: number, c: number): CellValue =>
  w.getCell(ref(r, c))?.value ?? null

// ---------------------------------------------------------------------------
// Registration + evaluation
// ---------------------------------------------------------------------------

describe('M8 custom pack registration + evaluation', () => {
  it('registers a namespaced pack via WorkbookOptions and evaluates it in a cell', () => {
    const w = wb({ packs: [acmePack()] })
    set(w, [0, 0, '1000'], [0, 1, '=ACME.TAX(A1)'])
    expect(val(w, 0, 1)).toBeCloseTo(90)
  })

  it('registers a pack at runtime via workbook.registerPack', () => {
    const w = wb()
    w.registerPack(acmePack())
    set(w, [0, 0, '200'], [0, 1, '=ACME.TAX(A1)'])
    expect(val(w, 0, 1)).toBeCloseTo(18)
  })

  it('a dotted custom function works through runFormula and recalc cascades', () => {
    const w = wb({ packs: [acmePack()] })
    set(w, [0, 0, '50'], [1, 0, '=ACME.TAX(A1)*2'])
    expect(val(w, 1, 0)).toBeCloseTo(9)
    // precedent change ripples through the custom function
    set(w, [0, 0, '100'])
    expect(val(w, 1, 0)).toBeCloseTo(18)
    expect(w.runFormula('ACME.TAX(100)')).toBeCloseTo(9)
  })
})

// ---------------------------------------------------------------------------
// Catalog + manifest
// ---------------------------------------------------------------------------

describe('M8 function catalog + manifest', () => {
  it('lists builtins (with descriptors) and the custom pack', () => {
    const w = wb({ packs: [acmePack()] })
    const catalog = w.functionCatalog()

    const sum = catalog.find((e) => e.name === 'SUM')
    expect(sum).toBeDefined()
    expect(sum!.origin).toBe('builtin')
    expect(sum!.description).toMatch(/add all numbers/i)
    expect(sum!.returns).toBe('number')

    const tax = catalog.find((e) => e.name === 'ACME.TAX')
    expect(tax).toBeDefined()
    expect(tax!.origin).toBe('pack')
    expect(tax!.pack).toBe('ACME')
    expect(tax!.kind).toBe('sync')
    expect(tax!.minArgs).toBe(1)
    expect(tax!.args?.[0]?.name).toBe('amount')

    // every pack entry is namespaced; no builtin leaks into the pack set
    const packEntries = catalog.filter((e) => e.origin === 'pack')
    expect(packEntries.length).toBe(3)
    expect(packEntries.every((e) => e.name.includes('.'))).toBe(true)
  })

  it('records the pack in the portability manifest', () => {
    const w = wb({ packs: [acmePack()] })
    expect(w.functionManifest()).toEqual([{ name: 'ACME', version: '1.2.3' }])
  })
})

// ---------------------------------------------------------------------------
// Collision rejection
// ---------------------------------------------------------------------------

describe('M8 collision rejection', () => {
  it('rejects a custom function that shadows a builtin', () => {
    const w = wb()
    expect(() =>
      w.registerPack({
        name: 'EVIL',
        version: '1',
        functions: [{ name: 'SUM', minArgs: 1, evaluate: () => 0 }],
      }),
    ).toThrow(FunctionCollisionError)
    // registry left intact: SUM is still the builtin
    expect(w.functions.originOf('SUM')).toBe('builtin')
  })

  it('rejects a bare (non-namespaced) custom name', () => {
    const w = wb()
    expect(() =>
      w.functions.register({ name: 'MYFUNC', evaluate: () => 0 }),
    ).toThrow(/namespaced/i)
  })

  it('rejects a duplicate custom registration', () => {
    const w = wb({ packs: [acmePack()] })
    expect(() => w.registerPack(acmePack())).toThrow(FunctionCollisionError)
  })

  it('rejects + rolls back a pack whose function is outside its namespace', () => {
    const w = wb()
    expect(() =>
      w.registerPack({
        name: 'FOO',
        version: '1',
        functions: [
          { name: 'FOO.A', minArgs: 0, evaluate: () => 1 },
          { name: 'BAR.B', minArgs: 0, evaluate: () => 2 }, // wrong namespace
        ],
      }),
    ).toThrow(FunctionCollisionError)
    // all-or-nothing: FOO.A must not survive the failed pack
    expect(w.functions.has('FOO.A')).toBe(false)
    expect(w.functionManifest()).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// Parse-time validation
// ---------------------------------------------------------------------------

describe('M8 parse-time validation', () => {
  it('accepts a valid formula (builtin + custom)', () => {
    const w = wb({ packs: [acmePack()] })
    expect(w.validateFormula('=SUM(A1:A3) + ACME.TAX(B1)')).toEqual({
      ok: true,
      diagnostics: [],
    })
  })

  it('flags an unknown function as #NAME?', () => {
    const w = wb()
    const r = w.validateFormula('=NOTAFUNC(1,2)')
    expect(r.ok).toBe(false)
    expect(r.diagnostics[0]).toMatchObject({
      code: '#NAME?',
      kind: 'unknown-function',
      name: 'NOTAFUNC',
    })
  })

  it('flags a wrong argument count as #VALUE!', () => {
    const w = wb()
    const r = w.validateFormula('=ROUND(1)') // ROUND needs 2 args
    expect(r.ok).toBe(false)
    expect(r.diagnostics[0]).toMatchObject({
      code: '#VALUE!',
      kind: 'arg-count',
      name: 'ROUND',
    })
  })

  it('reports a parse error without diagnostics', () => {
    const w = wb()
    const r = w.validateFormula('=SUM(')
    expect(r.ok).toBe(false)
    expect(r.parseError).toBeDefined()
    expect(r.diagnostics).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// Fenced context: calling cell + ports
// ---------------------------------------------------------------------------

describe('M8 fenced FunctionContext', () => {
  it('exposes host ports and the calling cell, and nothing else', () => {
    const w = wb({ packs: [acmePack()], functionPorts: { acmeRate: 0.21 } })
    set(w, [2, 3, '=ACME.RATE()'], [4, 5, '=ACME.WHEREAMI()'])
    expect(val(w, 2, 3)).toBeCloseTo(0.21)
    expect(val(w, 4, 5)).toBe('s1:4,5')
  })

  it('runFormula has no owning cell', () => {
    const w = wb({ packs: [acmePack()] })
    expect(w.runFormula('ACME.WHEREAMI()')).toBe('none')
  })
})

// ---------------------------------------------------------------------------
// Volatile custom functions
// ---------------------------------------------------------------------------

describe('M8 volatile custom function', () => {
  it('a volatile custom function re-evaluates every commit', () => {
    let calls = 0
    const w = wb()
    w.registerPack({
      name: 'TICK',
      version: '1',
      functions: [
        {
          name: 'TICK.COUNT',
          volatile: true,
          minArgs: 0,
          maxArgs: 0,
          evaluate: () => ++calls,
        },
      ],
    })
    set(w, [0, 0, '=TICK.COUNT()'])
    const first = val(w, 0, 0)
    // an unrelated edit still refires the volatile cell
    set(w, [5, 5, '1'])
    const second = val(w, 0, 0)
    expect(typeof first).toBe('number')
    expect(second as number).toBeGreaterThan(first as number)
  })
})
