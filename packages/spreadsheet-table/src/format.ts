import { formatValue } from '@tanstack/spreadsheet-core'
import type { CellValue } from '@tanstack/spreadsheet-core'

/**
 * Default display formatter — delegates to core's {@link formatValue}, so it
 * gets every value kind right: blanks render empty, errors as their code, a
 * **pending** async value as `…` (never `[object Object]`), booleans as Excel's
 * `TRUE`/`FALSE`, and — when the caller passes the cell's number-format `code`
 * (`wb.getFormat(ref)`) — numbers/dates per that format. Sorting/filtering still
 * operate on the raw accessor value; this is display only.
 */
export function formatCellValue(v: CellValue, code?: string): string {
  return formatValue(v, code)
}
