import { describe, expect, it } from 'vitest'
import { Workbook } from '../src/workbook'
import type { AsyncPort, FunctionPack } from '../src/ports'
import type { Ref } from '../src/types'

const A = (row: number, col: number): Ref => ({ sheet: 's1', row, col })

function asyncPack(name: string): FunctionPack {
  return {
    name,
    version: '1',
    functions: [
      {
        name: `${name}.F`,
        kind: 'async',
        minArgs: 1,
        maxArgs: 1,
        version: '1',
      },
    ],
  }
}

describe('registration-time async route validation', () => {
  it('throws when an async function has no execution route (no port)', () => {
    const w = new Workbook()
    expect(() => w.registerPack(asyncPack('X'))).toThrow(/no execution route/)
    // also at construction time
    expect(() => new Workbook({ packs: [asyncPack('X')] })).toThrow(
      /no execution route/,
    )
  })

  it('allows async registration once a port is wired', () => {
    const port: AsyncPort = {
      async execute(_n, reqs) {
        return reqs.map((r) => ({ key: r.key, value: Number(r.args[0]) * 2 }))
      },
    }
    expect(
      () => new Workbook({ asyncPort: port, packs: [asyncPack('X')] }),
    ).not.toThrow()
  })
})

describe('async budget: opt-in cap with resume', () => {
  const doubler: AsyncPort = {
    async execute(_n, reqs) {
      return reqs.map((r) => ({ key: r.key, value: Number(r.args[0]) * 2 }))
    },
  }

  it('pauses past the budget, and resume re-flushes paused requests', async () => {
    const w = new Workbook({
      asyncPort: doubler,
      asyncBudget: 1,
      packs: [asyncPack('X')],
    })
    w.addSheet('s1')
    w.setMany([
      { ref: 'A1', input: '=X.F(1)' },
      { ref: 'A2', input: '=X.F(2)' },
    ])
    await w.settle()
    // one dispatched + resolved, one budget-paused
    expect(w.asyncStats().paused).toBe(1)
    const resolvedFirst =
      w.getCell(A(0, 0))?.value === 2 || w.getCell(A(1, 0))?.value === 4
    expect(resolvedFirst).toBe(true)

    w.resumeAsync()
    await w.settle()
    expect(w.asyncStats().paused).toBe(0)
    expect(w.getCell(A(0, 0))?.value).toBe(2)
    expect(w.getCell(A(1, 0))?.value).toBe(4)
  })
})

describe('async refresh verb', () => {
  it('invalidates cached results so they refire', async () => {
    let n = 0
    const counter: AsyncPort = {
      async execute(_name, reqs) {
        n++
        return reqs.map((r) => ({ key: r.key, value: n }))
      },
    }
    const w = new Workbook({ asyncPort: counter, packs: [asyncPack('X')] })
    w.addSheet('s1')
    w.set('A1', '=X.F(1)')
    await w.settle()
    expect(w.getCell(A(0, 0))?.value).toBe(1)

    w.refreshAsync() // whole-workbook refresh
    await w.settle()
    expect(w.getCell(A(0, 0))?.value).toBe(2)

    w.refreshAsync({ functionName: 'X.F' }) // per-function refresh
    await w.settle()
    expect(w.getCell(A(0, 0))?.value).toBe(3)
  })
})

describe('reference counting + missing functions', () => {
  it('exposes live call-site counts in the catalog', () => {
    const w = new Workbook()
    w.addSheet('s1')
    w.setMany([
      { ref: 'A1', input: '=SUM(B1:B2)' },
      { ref: 'A2', input: '=SUM(C1:C2)+SUM(D1:D2)' },
    ])
    const sum = w.functionCatalog().find((e) => e.name === 'SUM')
    expect(sum?.callSites).toBe(3)
    const abs = w.functionCatalog().find((e) => e.name === 'ABS')
    expect(abs?.callSites).toBe(0)
  })

  it('surfaces referenced-but-unregistered functions (pack-missing degrade)', () => {
    const w = new Workbook()
    w.addSheet('s1')
    w.set('A1', '=ACME.TAX(100)')
    expect(w.getCell(A(0, 0))?.value).toEqual({ kind: 'error', code: '#NAME?' })
    expect(w.missingFunctions()).toEqual(['ACME.TAX'])
  })
})
