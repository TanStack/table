import { describe, expect, it } from 'vitest'
import {
  MAX_COLS,
  MAX_ROWS,
  colOf,
  colToLetter,
  formatA1,
  letterToCol,
  pack,
  parseA1,
  rowOf,
  translateRef,
} from '../src/addr'
import type { RefNode } from '../src/types'

describe('cell key packing', () => {
  it('round-trips across the full range, including rows past 2^31', () => {
    const cases: Array<[number, number]> = [
      [0, 0],
      [0, 16383],
      [1, 5],
      [131071, 0], // just under the int32 shift-overflow boundary
      [131072, 3], // just over it — the `<<` bug would produce a negative key
      [500000, 16383],
      [MAX_ROWS - 1, MAX_COLS - 1],
    ]
    for (const [row, col] of cases) {
      const key = pack(row, col)
      expect(key).toBeGreaterThanOrEqual(0)
      expect(Number.isSafeInteger(key)).toBe(true)
      expect(rowOf(key)).toBe(row)
      expect(colOf(key)).toBe(col)
    }
  })

  it('produces distinct keys for adjacent cells (no collisions)', () => {
    expect(pack(1, 0)).not.toBe(pack(0, 16383))
    expect(pack(131072, 0)).toBeGreaterThan(pack(131071, 16383))
  })

  it('rejects out-of-range coordinates', () => {
    expect(() => pack(-1, 0)).toThrow(RangeError)
    expect(() => pack(0, MAX_COLS)).toThrow(RangeError)
    expect(() => pack(MAX_ROWS, 0)).toThrow(RangeError)
  })
})

describe('A1 <-> indices', () => {
  it('converts columns to letters and back', () => {
    const pairs: Array<[number, string]> = [
      [0, 'A'],
      [25, 'Z'],
      [26, 'AA'],
      [701, 'ZZ'],
      [702, 'AAA'],
      [MAX_COLS - 1, 'XFD'],
    ]
    for (const [col, letters] of pairs) {
      expect(colToLetter(col)).toBe(letters)
      expect(letterToCol(letters)).toBe(col)
      expect(letterToCol(letters.toLowerCase())).toBe(col)
    }
  })

  it('parses A1 refs with absolute flags', () => {
    expect(parseA1('A1')).toEqual({
      col: 0,
      row: 0,
      colAbs: false,
      rowAbs: false,
    })
    expect(parseA1('$A$1')).toEqual({
      col: 0,
      row: 0,
      colAbs: true,
      rowAbs: true,
    })
    expect(parseA1('B$2')).toEqual({
      col: 1,
      row: 1,
      colAbs: false,
      rowAbs: true,
    })
    expect(parseA1('$C4')).toEqual({
      col: 2,
      row: 3,
      colAbs: true,
      rowAbs: false,
    })
  })

  it('round-trips through formatA1', () => {
    for (const s of ['A1', '$A$1', 'B$2', '$C4', 'XFD1048576']) {
      expect(formatA1(parseA1(s)!)).toBe(s)
    }
  })

  it('returns null for malformed refs', () => {
    expect(parseA1('')).toBeNull()
    expect(parseA1('A')).toBeNull()
    expect(parseA1('1')).toBeNull()
    expect(parseA1('A0')).toBeNull() // rows are 1-based in A1
  })
})

describe('ref translation', () => {
  const ref = (
    col: number,
    row: number,
    colAbs = false,
    rowAbs = false,
  ): RefNode => ({ type: 'ref', col, row, colAbs, rowAbs })

  it('moves relative axes and anchors absolute ones', () => {
    // =A1 dragged down one row -> =A2
    expect(translateRef(ref(0, 0), 1, 0)).toMatchObject({ col: 0, row: 1 })
    // =$A$1 never moves
    expect(translateRef(ref(0, 0, true, true), 5, 5)).toMatchObject({
      col: 0,
      row: 0,
    })
    // =$A1 — column anchored, row moves
    expect(translateRef(ref(0, 0, true, false), 3, 3)).toMatchObject({
      col: 0,
      row: 3,
    })
  })

  it('returns null when translation falls off the sheet (=> #REF!)', () => {
    expect(translateRef(ref(0, 0), -1, 0)).toBeNull()
    expect(translateRef(ref(0, 0), 0, -1)).toBeNull()
  })
})
