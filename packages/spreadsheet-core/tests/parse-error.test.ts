import { describe, expect, it } from 'vitest'
import { Workbook } from '../src/workbook'
import type { ErrorValue, Ref } from '../src/types'

const A = (row: number, col: number): Ref => ({ sheet: 's1', row, col })

function wb() {
  const w = new Workbook()
  w.addSheet('s1')
  return w
}

describe('parse-failure surface', () => {
  it('a formula that fails to parse yields #ERR!, not #N/A', () => {
    const w = wb()
    w.applyPatches(w.setInput(A(0, 0), '=1+'))
    const v = w.getCell(A(0, 0))?.value as ErrorValue
    expect(v.kind).toBe('error')
    expect(v.code).toBe('#ERR!')
  })

  it('keeps the ParseError message reachable from the cell', () => {
    const w = wb()
    w.applyPatches(w.setInput(A(0, 0), '=SUM('))
    const v = w.getCell(A(0, 0))?.value as ErrorValue
    expect(v.code).toBe('#ERR!')
    expect(typeof v.detail).toBe('string')
    expect(v.detail).toMatch(/at \d+/)
  })

  it('recovers to a value once the formula parses', () => {
    const w = wb()
    w.applyPatches(w.setInput(A(0, 0), '=1+'))
    expect((w.getCell(A(0, 0))?.value as ErrorValue).code).toBe('#ERR!')
    w.applyPatches(w.setInput(A(0, 0), '=1+2'))
    expect(w.getCell(A(0, 0))?.value).toBe(3)
  })
})
