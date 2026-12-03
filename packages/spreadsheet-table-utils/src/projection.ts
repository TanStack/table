/**
 * Framework-version-agnostic projection helpers shared by the v8 and v9 table
 * adapters: stable ids, range normalization, and the (near-empty) row builder.
 */

import type { IndexRange, SheetRowProjection } from './types'

/** Stable, collision-free column id for a sheet column. */
export function sheetColumnId(col: number): string {
  return `col:${col}`
}

/** Stable row id anchored to the sheet row — survives sort/filter reordering. */
export function sheetRowId(row: SheetRowProjection): string {
  return `r${row.sheetRow}`
}

/** Normalize an {@link IndexRange} to an inclusive `{ from, to }` pair. */
export function normalizeRange(range: IndexRange): {
  from: number
  to: number
} {
  return typeof range === 'number' ? { from: 0, to: range - 1 } : range
}

/** Build the (near-empty) row objects for a sheet row range. */
export function buildSheetRows(rows: IndexRange): Array<SheetRowProjection> {
  const { from, to } = normalizeRange(rows)
  const out: Array<SheetRowProjection> = []
  for (let r = from; r <= to; r++) out.push({ sheetRow: r })
  return out
}
