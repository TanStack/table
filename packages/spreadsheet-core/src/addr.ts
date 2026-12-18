/**
 * Addressing: the ONLY module that packs/unpacks cell keys or converts to/from
 * A1 notation. Keeping this math in one place is what prevents the classic
 * int32-overflow bug from leaking back in.
 */

import type { CellKey, Rect, RefNode } from './types'

/** Excel's column cap. Also the packing radix. */
export const MAX_COLS = 16384
/** Excel's row cap. */
export const MAX_ROWS = 1048576

// ---------------------------------------------------------------------------
// Packing — arithmetic only, never bitwise (bitwise coerces to int32 and
// overflows to negative keys once row ≥ 131072).
// ---------------------------------------------------------------------------

/** Pack a 0-based (row, col) into a sheet-local {@link CellKey}. */
export function pack(row: number, col: number): CellKey {
  if (row < 0 || row >= MAX_ROWS) {
    throw new RangeError(`row out of range: ${row}`)
  }
  if (col < 0 || col >= MAX_COLS) {
    throw new RangeError(`col out of range: ${col}`)
  }
  return row * MAX_COLS + col
}

/** Extract the 0-based row from a packed key. */
export function rowOf(key: CellKey): number {
  return Math.floor(key / MAX_COLS)
}

/** Extract the 0-based column from a packed key. */
export function colOf(key: CellKey): number {
  return key % MAX_COLS
}

// ---------------------------------------------------------------------------
// A1 <-> indices
// ---------------------------------------------------------------------------

/** 0-based column index -> letters. `0 -> "A"`, `26 -> "AA"`. */
export function colToLetter(col: number): string {
  if (col < 0 || col >= MAX_COLS) {
    throw new RangeError(`col out of range: ${col}`)
  }
  let n = col
  let s = ''
  do {
    s = String.fromCharCode(65 + (n % 26)) + s
    n = Math.floor(n / 26) - 1
  } while (n >= 0)
  return s
}

/** Letters -> 0-based column index. `"A" -> 0`, `"AA" -> 26`. Case-insensitive. */
export function letterToCol(letters: string): number {
  let n = 0
  for (let i = 0; i < letters.length; i++) {
    const c = letters.charCodeAt(i)
    const d = c >= 65 && c <= 90 ? c - 64 : c >= 97 && c <= 122 ? c - 96 : NaN
    if (Number.isNaN(d))
      throw new SyntaxError(`invalid column letters: ${letters}`)
    n = n * 26 + d
  }
  return n - 1
}

/** A single-cell A1 reference parsed from a string (no sheet qualifier). */
export interface ParsedA1 {
  col: number
  row: number
  colAbs: boolean
  rowAbs: boolean
}

const A1_RE = /^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/

/** Parse `"A1"`, `"$A$1"`, `"B$2"` -> indices + abs flags. Returns null if malformed. */
export function parseA1(s: string): ParsedA1 | null {
  const m = A1_RE.exec(s)
  if (!m) return null
  const col = letterToCol(m[2]!)
  const row = parseInt(m[4]!, 10) - 1
  if (col >= MAX_COLS || row < 0 || row >= MAX_ROWS) return null
  return { col, row, colAbs: m[1] === '$', rowAbs: m[3] === '$' }
}

/** Format indices + abs flags back to A1, e.g. `{col:0,row:0,colAbs:true} -> "$A1"`. */
export function formatA1(ref: ParsedA1): string {
  const c = (ref.colAbs ? '$' : '') + colToLetter(ref.col)
  const r = (ref.rowAbs ? '$' : '') + (ref.row + 1)
  return c + r
}

// ---------------------------------------------------------------------------
// Rectangles
// ---------------------------------------------------------------------------

/** Number of cells a rectangle spans (address area, not populated count). */
export function rectArea(rect: Rect): number {
  return (rect.r1 - rect.r0 + 1) * (rect.c1 - rect.c0 + 1)
}

export function rectContains(rect: Rect, row: number, col: number): boolean {
  return row >= rect.r0 && row <= rect.r1 && col >= rect.c0 && col <= rect.c1
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.r0 <= b.r1 && a.r1 >= b.r0 && a.c0 <= b.c1 && a.c1 >= b.c0
}

/** Normalize any two corners into a well-ordered {@link Rect}. */
export function makeRect(
  rowA: number,
  colA: number,
  rowB: number,
  colB: number,
): Rect {
  return {
    r0: Math.min(rowA, rowB),
    c0: Math.min(colA, colB),
    r1: Math.max(rowA, rowB),
    c1: Math.max(colA, colB),
  }
}

// ---------------------------------------------------------------------------
// Ref translation (the primitive M5 fill/paste is built on)
// ---------------------------------------------------------------------------

/**
 * Translate a reference (a `RefNode`) by (dRow, dCol), honoring absolute
 * anchors: an axis marked absolute does not move. Returns `null` when the result
 * would fall outside the sheet — the caller turns that into `#REF!`. Named at
 * the ref level to sit distinctly beside the string-level `translateFormula`.
 */
export function translateRef(
  ref: RefNode,
  dRow: number,
  dCol: number,
): RefNode | null {
  const row = ref.rowAbs ? ref.row : ref.row + dRow
  const col = ref.colAbs ? ref.col : ref.col + dCol
  if (row < 0 || row >= MAX_ROWS || col < 0 || col >= MAX_COLS) return null
  return { ...ref, row, col }
}
