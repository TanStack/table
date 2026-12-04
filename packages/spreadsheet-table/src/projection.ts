/**
 * v9 projection: build column defs + row data from a workbook. Accessors read
 * computed values (sort-by-computed for free); the column `spanColumns` fn is
 * wired to the shared merge store so `cellSpanningFeature` renders horizontal
 * merges.
 */

import { colToLetter, rectContains } from '@tanstack/spreadsheet-core'
import type { CellValue } from '@tanstack/spreadsheet-core'
import type { ColSpanContext, ColumnDef } from '@tanstack/table-core'
import type { SpreadsheetFeatures } from './features'
import type { IndexRange, SharedState, SheetRowProjection } from './types'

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

/**
 * A column def specialized to the spreadsheet projection. `TValue` is left at
 * table-core's default (`unknown`) to match the invariant `columns` option;
 * accessors still return {@link CellValue}. `column.columnDef.meta` is typed as
 * {@link SheetColumnMeta} via the per-table `columnMeta` slot declared in
 * {@link makeSpreadsheetFeatures} — no global `ColumnMeta` augmentation.
 */
export type SheetColumnDef = ColumnDef<SpreadsheetFeatures, SheetRowProjection>

/** The merge whose top-left anchor is exactly (row, col), or null. */
export function mergeAnchorAt(
  merges: ReadonlyArray<{ r0: number; c0: number; r1: number; c1: number }>,
  row: number,
  col: number,
) {
  for (const m of merges) if (m.r0 === row && m.c0 === col) return m
  return null
}

/** Any merge covering (row, col), or null. */
export function mergeCovering(
  merges: ReadonlyArray<{ r0: number; c0: number; r1: number; c1: number }>,
  row: number,
  col: number,
) {
  for (const m of merges) if (rectContains(m, row, col)) return m
  return null
}

/**
 * Build v9 column defs. `shared` is captured so the span fns see live merges.
 * Returns plain ColumnDef objects (typed loosely to stay decoupled from v9's
 * feature-map generics).
 */
export function buildSheetColumns(
  shared: SharedState,
  cols: IndexRange,
  gutter: boolean,
): Array<SheetColumnDef> {
  const { workbook, sheet } = shared
  const { from, to } = normalizeRange(cols)
  const columns: Array<SheetColumnDef> = []

  if (gutter) {
    columns.push({
      id: 'gutter',
      accessorFn: (row) => row.sheetRow,
      header: '',
      enableSorting: false,
      enableCellSelection: false,
      meta: { col: -1, letter: '', isGutter: true },
    })
  }

  for (let col = from; col <= to; col++) {
    columns.push({
      id: sheetColumnId(col),
      accessorFn: (row): CellValue =>
        workbook.getCell({ sheet, row: row.sheetRow, col })?.value ?? null,
      header: colToLetter(col),
      meta: { col, letter: colToLetter(col) },
      // Horizontal merges: the anchor cell spans the merge width; others span 1
      // and are covered by the anchor.
      spanColumns: (
        ctx: ColSpanContext<SpreadsheetFeatures, SheetRowProjection>,
      ) => {
        const m = mergeAnchorAt(
          workbook.getMerges(sheet),
          ctx.row.original.sheetRow,
          col,
        )
        return m ? m.c1 - m.c0 + 1 : 1
      },
    })
  }

  return columns
}
