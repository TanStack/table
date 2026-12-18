import { describe, expect, it } from 'vitest'
import { Workbook } from '../src/workbook'
import { parse } from '../src/parser'
import { serialize } from '../src/serialize'
import type { Ref } from '../src/types'

const A = (row: number, col: number, sheet = 's1'): Ref => ({ sheet, row, col })

function wb() {
  const w = new Workbook()
  w.addSheet('s1')
  return w
}

function set(w: Workbook, ref: Ref, input: string) {
  w.applyPatches(w.setInput(ref, input))
}

describe('named ranges — parser level', () => {
  it('parses a bare name and a sheet-scoped name', () => {
    expect(parse('=Tax')).toEqual({ type: 'name', name: 'Tax' })
    expect(parse('=Budget!Total')).toEqual({
      type: 'name',
      name: 'Total',
      sheet: 'Budget',
    })
  })

  it('round-trips a name through serialize verbatim', () => {
    expect(serialize(parse('=Rate*Price'))).toBe('Rate*Price')
    expect(serialize(parse('=SUM(MyRange)'))).toBe('SUM(MyRange)')
    expect(serialize(parse('=Budget!Total'))).toBe('Budget!Total')
  })
})

describe('named ranges — evaluation', () => {
  it('resolves a name bound to a constant, a cell, and a range', () => {
    const w = wb()
    set(w, A(0, 0), '10') // A1
    set(w, A(1, 0), '20') // A2
    set(w, A(2, 0), '30') // A3

    w.defineName('Rate', '0.2')
    w.defineName('First', 'A1')
    w.defineName('Col', 'A1:A3')

    set(w, A(0, 1), '=First*Rate') // B1 = 10 * 0.2
    set(w, A(1, 1), '=SUM(Col)') // B2 = 60

    expect(w.getCell(A(0, 1))?.value).toBe(2)
    expect(w.getCell(A(1, 1))?.value).toBe(60)
  })

  it('an undefined name evaluates to #NAME?', () => {
    const w = wb()
    set(w, A(0, 0), '=Nope+1')
    expect(w.getCell(A(0, 0))?.value).toEqual({ kind: 'error', code: '#NAME?' })
  })

  it('a workbook-defined formula name composes other refs', () => {
    const w = wb()
    set(w, A(0, 0), '5') // A1
    set(w, A(1, 0), '7') // A2
    w.defineName('Total', '=A1+A2')
    set(w, A(0, 1), '=Total*2')
    expect(w.getCell(A(0, 1))?.value).toBe(24)
  })
})

describe('named ranges — dependency tracking', () => {
  it('recalcs a formula when the named target cell changes', () => {
    const w = wb()
    set(w, A(0, 0), '10') // A1
    w.defineName('Price', 'A1')
    set(w, A(1, 0), '=Price*2') // A2
    expect(w.getCell(A(1, 0))?.value).toBe(20)

    set(w, A(0, 0), '15') // change the named target
    expect(w.getCell(A(1, 0))?.value).toBe(30)
  })

  it('recalcs a formula when the name is redefined', () => {
    const w = wb()
    set(w, A(0, 0), '10') // A1
    set(w, A(1, 0), '99') // A2
    w.defineName('X', 'A1')
    set(w, A(0, 1), '=X+1') // B1
    expect(w.getCell(A(0, 1))?.value).toBe(11)

    w.defineName('X', 'A2') // redefine to point at A2
    expect(w.getCell(A(0, 1))?.value).toBe(100)
  })

  it('a removed name turns its dependents into #NAME?', () => {
    const w = wb()
    set(w, A(0, 0), '10')
    w.defineName('X', 'A1')
    set(w, A(0, 1), '=X')
    expect(w.getCell(A(0, 1))?.value).toBe(10)

    expect(w.removeName('X')).toBe(true)
    expect(w.getCell(A(0, 1))?.value).toEqual({ kind: 'error', code: '#NAME?' })
  })

  it('sheet-scoped names shadow workbook-scoped names on their sheet', () => {
    const w = wb()
    w.addSheet('s2')
    set(w, A(0, 0, 's1'), '100')
    set(w, A(0, 0, 's2'), '200')
    w.defineName('Here', 's1!A1') // workbook-scoped -> s1!A1
    w.defineName('Here', 's2!A1', { scope: 's2' }) // sheet-scoped on s2

    set(w, A(1, 0, 's1'), '=Here') // resolves workbook -> 100
    set(w, A(1, 0, 's2'), '=Here') // resolves s2 scope -> 200
    expect(w.getCell(A(1, 0, 's1'))?.value).toBe(100)
    expect(w.getCell(A(1, 0, 's2'))?.value).toBe(200)
  })
})

describe('named ranges — rules and discovery', () => {
  it('rejects collisions and bad syntax with real messages', () => {
    const w = wb()
    w.addSheet('Data')
    w.defineName('Good', 'A1')
    expect(() => w.defineName('A1', 'B1')).toThrow(/cell reference/)
    expect(() => w.defineName('Data', 'A1')).toThrow(/sheet name/)
    expect(() => w.defineName('SUM', 'A1')).toThrow(/function name/)
    expect(() => w.defineName('1bad', 'A1')).toThrow(/must start/)
    expect(() => w.defineName('TRUE', 'A1')).toThrow(/boolean/)
  })

  it('rejects a cyclic definition', () => {
    const w = wb()
    w.defineName('A', '=B')
    expect(() => w.defineName('B', '=A')).toThrow(/cyclic/)
  })

  it('lists defined names for agent discovery', () => {
    const w = wb()
    w.defineName('Rate', '0.2')
    w.defineName('Local', 'A1', { scope: 's1' })
    const names = w.listNames().sort((a, b) => a.name.localeCompare(b.name))
    expect(names).toEqual([
      { name: 'Local', scope: 's1', definition: 'A1' },
      { name: 'Rate', scope: undefined, definition: '0.2' },
    ])
  })
})
