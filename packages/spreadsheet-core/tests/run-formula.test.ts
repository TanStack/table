import { describe, expect, it } from 'vitest'
import { err, evaluate } from '../src/eval'
import { parse } from '../src/parser'
import { Workbook } from '../src/workbook'
import type { Ref } from '../src/types'

function wb() {
  const w = new Workbook()
  w.addSheet('s1')
  return w
}
const ref = (row: number, col: number, sheet = 's1'): Ref => ({
  sheet,
  row,
  col,
})
function set(w: Workbook, ...e: Array<[number, number, string]>) {
  return w.applyPatches(e.flatMap(([r, c, i]) => w.setInput(ref(r, c), i)))
}

describe('runFormula — ad-hoc evaluation', () => {
  it('evaluates against current values, with or without a leading =', () => {
    const w = wb()
    set(w, [0, 0, '1'], [1, 0, '2'], [2, 0, '3'])
    expect(w.runFormula('SUM(A1:A3)')).toBe(6)
    expect(w.runFormula('=SUM(A1:A3)')).toBe(6)
    expect(w.runFormula('AVERAGE(A1:A3)*10')).toBe(20)
  })

  it('reads *computed* values of formula cells', () => {
    const w = wb()
    set(w, [0, 0, '10'], [1, 0, '=A1*2'], [2, 0, '=A2+5']) // A2=20, A3=25
    expect(w.runFormula('SUM(A1:A3)')).toBe(55)
    expect(w.runFormula('MAX(A1:A3)')).toBe(25)
  })

  it('supports the full function set and returns errors as values', () => {
    const w = wb()
    set(w, [0, 0, 'Gadgets'], [0, 1, '42'])
    expect(w.runFormula('IF(A1="Gadgets", B1, 0)')).toBe(42)
    expect(w.runFormula('1/0')).toEqual(err('#DIV/0!'))
    expect(w.runFormula('UPPER("hi")&"!"')).toBe('HI!')
  })

  it('does NOT mutate the sheet or create dependency edges', () => {
    const w = wb()
    set(w, [0, 0, '1'], [1, 0, '2'])
    const before = w.getSheet('s1')!.size
    w.runFormula('SUM(A1:A2) + Z99') // references an empty cell too
    expect(w.getSheet('s1')!.size).toBe(before) // no cell written
    // and the revision did not bump (no commit happened)
    const rev = w.atoms.revision.get()
    w.runFormula('SUM(A1:A2)')
    expect(w.atoms.revision.get()).toBe(rev)
  })

  it('resolves unqualified refs against opts.sheet and honors cross-sheet refs', () => {
    const w = wb()
    w.addSheet('s2')
    set(w, [0, 0, '100']) // s1!A1
    w.applyPatches(w.setInput(ref(0, 0, 's2'), '7')) // s2!A1
    expect(w.runFormula('A1', { sheet: 's1' })).toBe(100)
    expect(w.runFormula('A1', { sheet: 's2' })).toBe(7)
    expect(w.runFormula('s1!A1 + s2!A1', { sheet: 's2' })).toBe(107)
  })

  it('throws when the workbook has no sheets', () => {
    expect(() => new Workbook().runFormula('1+1')).toThrow(/no sheets/)
  })
})

describe('workbook.environment — advanced pre-parsed evaluation', () => {
  it('evaluates a reusable AST against the live environment', () => {
    const w = wb()
    set(w, [0, 0, '5'], [1, 0, '15'])
    const ast = parse('SUM(A1:A2)', { defaultSheet: 's1' })
    expect(evaluate(ast, w.environment)).toBe(20)
    set(w, [1, 0, '25']) // A2 changes
    expect(evaluate(ast, w.environment)).toBe(30) // same AST, fresh values
  })
})
