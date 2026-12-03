import type { Rect, SheetId, Workbook } from '@tanstack/spreadsheet-core'

export type {
  SheetRowProjection,
  SheetColumnMeta,
  SheetTableConfig,
  IndexRange,
  CellValue,
  SheetId,
} from '@tanstack/spreadsheet-table-utils'
export type { Rect, Workbook }

/**
 * Mutable state shared between the feature, column span fns, and controller.
 * Merge state is owned by the workbook (core), not copied here — every view
 * reads one source of truth.
 */
export interface SharedState {
  workbook: Workbook
  sheet: SheetId
}
