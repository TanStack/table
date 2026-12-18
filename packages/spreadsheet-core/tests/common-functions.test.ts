import { describe, expect, it } from 'vitest'
import { Workbook } from '../src/workbook'
import type { CellValue, Ref } from '../src/types'

function wb() {
  const w = new Workbook()
  w.addSheet('s1')
  return w
}
const ref = (row: number, col: number): Ref => ({ sheet: 's1', row, col })
function set(w: Workbook, ...e: Array<[number, number, string]>) {
  return w.applyPatches(e.flatMap(([r, c, i]) => w.setInput(ref(r, c), i)))
}
const val = (w: Workbook, r: number, c: number): CellValue =>
  w.getCell(ref(r, c))?.value ?? null

describe('conditional aggregation', () => {
  it('SUMIF / COUNTIF with operators and a separate sum range', () => {
    const w = wb()
    // A: category, B: amount
    set(
      w,
      [0, 0, 'x'],
      [0, 1, '10'],
      [1, 0, 'y'],
      [1, 1, '20'],
      [2, 0, 'x'],
      [2, 1, '30'],
      [3, 0, 'x'],
      [3, 1, '40'],
    )
    set(
      w,
      [0, 3, '=SUMIF(A1:A4, "x", B1:B4)'],
      [1, 3, '=COUNTIF(A1:A4, "x")'],
      [2, 3, '=SUMIF(B1:B4, ">15")'],
      [3, 3, '=COUNTIF(B1:B4, ">=20")'],
    )
    expect(val(w, 0, 3)).toBe(80) // 10 + 30 + 40
    expect(val(w, 1, 3)).toBe(3)
    expect(val(w, 2, 3)).toBe(90) // 20 + 30 + 40
    expect(val(w, 3, 3)).toBe(3)
  })

  it('SUMIFS with multiple criteria', () => {
    const w = wb()
    set(
      w,
      [0, 0, 'x'],
      [0, 1, 'A'],
      [0, 2, '10'],
      [1, 0, 'x'],
      [1, 1, 'B'],
      [1, 2, '20'],
      [2, 0, 'x'],
      [2, 1, 'A'],
      [2, 2, '30'],
    )
    set(w, [0, 4, '=SUMIFS(C1:C3, A1:A3, "x", B1:B3, "A")'])
    expect(val(w, 0, 4)).toBe(40) // rows 1 and 3
  })
})

describe('rounding and error handling', () => {
  it('ROUNDUP / ROUNDDOWN away from / toward zero', () => {
    const w = wb()
    set(
      w,
      [0, 0, '=ROUNDUP(2.001, 0)'],
      [1, 0, '=ROUNDDOWN(2.999, 0)'],
      [2, 0, '=ROUNDUP(-2.1, 0)'],
      [3, 0, '=ROUNDDOWN(3.14159, 2)'],
    )
    expect(val(w, 0, 0)).toBe(3)
    expect(val(w, 1, 0)).toBe(2)
    expect(val(w, 2, 0)).toBe(-3)
    expect(val(w, 3, 0)).toBe(3.14)
  })

  it('IFERROR catches error values', () => {
    const w = wb()
    set(w, [0, 0, '=IFERROR(1/0, "n/a")'], [1, 0, '=IFERROR(10/2, "n/a")'])
    expect(val(w, 0, 0)).toBe('n/a')
    expect(val(w, 1, 0)).toBe(5)
  })
})

describe('text', () => {
  it('CONCATENATE aliases CONCAT', () => {
    const w = wb()
    set(w, [0, 0, '=CONCATENATE("a", "b", "c")'])
    expect(val(w, 0, 0)).toBe('abc')
  })

  it('TEXT formats numbers and dates', () => {
    const w = wb()
    set(w, [0, 0, '=TEXT(0.1, "0%")'], [1, 0, '=TEXT(45536, "yyyy-mm-dd")'])
    expect(val(w, 0, 0)).toBe('10%')
    expect(val(w, 1, 0)).toBe('2024-09-01')
  })
})

describe('workbook format side-table', () => {
  it('stores and reads format codes independent of the value', () => {
    const w = wb()
    set(w, [0, 0, '0.1'])
    w.setFormat(ref(0, 0), '0%')
    expect(w.getFormat(ref(0, 0))).toBe('0%')
    // survives an input edit
    set(w, [0, 0, '0.25'])
    expect(w.getFormat(ref(0, 0))).toBe('0%')
    w.setFormat(ref(0, 0), undefined)
    expect(w.getFormat(ref(0, 0))).toBeUndefined()
  })
})
