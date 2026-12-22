import { hasOwn } from '../../utils'
import type { Row } from '../../types/Row'
import type { Table_Internal } from '../../types/Table'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'
import type { ExpandedState } from './rowExpandingFeature.types'

/** Whether the expanded state holds a row id. `true` holds every id. */
export function isExpandedRowId(
  expanded: ExpandedState | undefined,
  rowId: string,
): boolean {
  return (
    expanded === true ||
    !!(expanded && hasOwn(expanded, rowId) && expanded[rowId])
  )
}

/** Whether a row is expanded, for callers that already read the table state. */
export function isRowExpanded<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  row: Row<TFeatures, TData>,
  expanded: ExpandedState | undefined,
  options: Table_Internal<TFeatures, TData>['options'],
): boolean {
  return !!(
    options.getIsRowExpanded?.(row) ?? isExpandedRowId(expanded, row.id)
  )
}
