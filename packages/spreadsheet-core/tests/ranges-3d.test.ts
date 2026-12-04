import { describe, expect, it } from 'vitest'
import { Workbook } from '../src/workbook'
import { parse } from '../src/parser'
import { serialize } from '../src/serialize'
import type { RangeNode, Ref } from '../src/types'

const A = (sheet: string, row: number, col: number): Ref => ({
  sheet,
  row,
  col,
})

function months() {
  const w = new Workbook()
  w.addSheet('Jan')
  w.addSheet('Feb')
  w.addSheet('Mar')
  return w
}

function set(w: Workbook, ref: Ref, input: string) {
  w.applyPatches(w.setInput(ref, input))
}

describe('3D ranges — parser level', () => {
  it('keeps distinct endpoint sheets (no silent collapse)', () => {
    const r = parse('=Jan!A1:Mar!A1') as RangeNode
    expect(r.type).toBe('range')
    expect(r.start.sheet).toBe('Jan')
    expect(r.end.sheet).toBe('Mar')
  })

  it('still distributes a single sheet to both endpoints', () => {
    const r = parse('=Feb!A1:B2') as RangeNode
    expect(r.start.sheet).toBe('Feb')
    expect(r.end.sheet).toBe('Feb')
  })

  it('a qualified range on a non-default sheet is single-sheet, not 3D', () => {
    // Regression: the bare end endpoint must inherit the start sheet, not the
    // formula's default sheet — otherwise `txn!B2:B4` evaluated on `model`
    // becomes a spurious `txn!B2:model!B4` 3D range (and can cover itself).
    const r = parse('=txn!B2:B4', { defaultSheet: 'model' }) as RangeNode
    expect(r.start.sheet).toBe('txn')
    expect(r.end.sheet).toBe('txn')
  })

  it('round-trips both endpoint sheets through serialize', () => {
    expect(serialize(parse('=Jan!A1:Mar!A1'))).toBe('Jan!A1:Mar!A1')
    // a same-sheet range still omits the end qualifier
    expect(serialize(parse('=Feb!A1:B2'))).toBe('Feb!A1:B2')
  })
})

describe('3D ranges — evaluation and dependencies', () => {
  it('aggregates the block across every sheet in the span, in order', () => {
    const w = months()
    set(w, A('Jan', 0, 0), '1')
    set(w, A('Feb', 0, 0), '2')
    set(w, A('Mar', 0, 0), '3')
    set(w, A('Jan', 0, 1), '=SUM(Jan!A1:Mar!A1)') // Jan!B1
    expect(w.getCell(A('Jan', 0, 1))?.value).toBe(6)
  })

  it('recalcs when a cell on a middle sheet of the span changes', () => {
    const w = months()
    set(w, A('Jan', 0, 0), '1')
    set(w, A('Feb', 0, 0), '2')
    set(w, A('Mar', 0, 0), '3')
    set(w, A('Jan', 0, 1), '=SUM(Jan!A1:Mar!A1)')
    expect(w.getCell(A('Jan', 0, 1))?.value).toBe(6)

    set(w, A('Feb', 0, 0), '20')
    expect(w.getCell(A('Jan', 0, 1))?.value).toBe(24)
  })

  it('spans a multi-cell block on each sheet', () => {
    const w = months()
    set(w, A('Jan', 0, 0), '1')
    set(w, A('Jan', 1, 0), '1')
    set(w, A('Mar', 0, 0), '1')
    set(w, A('Mar', 1, 0), '1')
    // Jan..Mar, A1:A2 on each -> Jan(2) + Feb(0) + Mar(2)
    set(w, A('Jan', 0, 1), '=COUNT(Jan!A1:Mar!A2)')
    expect(w.getCell(A('Jan', 0, 1))?.value).toBe(4)
  })
})
