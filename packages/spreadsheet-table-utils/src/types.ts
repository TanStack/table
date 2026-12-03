import type { CellValue, SheetId } from '@tanstack/spreadsheet-core'

/**
 * The entire row object. A spreadsheet row is not a record — it is just a
 * pointer back into the sheet's address space. Column accessors read the
 * workbook at `{ sheet, row: sheetRow, col }`, so sorting/filtering reorder the
 * *display* while A1 addressing stays anchored to `sheetRow`.
 */
export interface SheetRowProjection {
  sheetRow: number
}

/**
 * Column metadata carried on each generated column definition. Both table
 * adapters augment TanStack Table's `ColumnMeta` with exactly this shape so
 * `column.columnDef.meta` is typed end to end.
 */
export interface SheetColumnMeta {
  /** 0-based sheet column this table column projects (−1 for the gutter). */
  col: number
  /** A1 column letters, e.g. `"A"`, `"AB"`. Empty for the gutter. */
  letter: string
  /** True for the row-number gutter column. */
  isGutter?: boolean
}

/** Inclusive 0-based range, or a count meaning `0 .. count-1`. */
export type IndexRange = number | { from: number; to: number }

export interface SheetTableConfig {
  sheet: SheetId
  rows: IndexRange
  cols: IndexRange
  /** Include a leading row-number gutter column. Default `true`. */
  gutter?: boolean
}

export type { CellValue, SheetId }
