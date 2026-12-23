import { getIsPlaceholderRow } from '../../core/featureStubs'
import { hasOwn } from '../../utils'
import type { Row } from '../../types/Row'
import type { Table_Internal } from '../../types/Table'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'
import type {
  ExpandedState,
  ExpandedStateList,
} from './rowExpandingFeature.types'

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
  if (getIsPlaceholderRow(row)) return false

  return !!(
    options.getIsRowExpanded?.(row) ?? isExpandedRowId(expanded, row.id)
  )
}

// Remembers one expanded id of each table. A boolean could be wrong for the
// next map, but an id can be checked against it without listing every id.
const expandedIds = new WeakMap<object, string>()

/** Whether an expanded map holds at least one expanded row id. */
export function hasExpandedRowId(
  table: object,
  expanded: ExpandedStateList,
): boolean {
  const known = expandedIds.get(table)
  if (
    known !== undefined &&
    Object.prototype.propertyIsEnumerable.call(expanded, known) &&
    expanded[known]
  ) {
    return true
  }

  // An id in the middle usually survives when rows expand or collapse
  const ids = Object.keys(expanded)
  const middle = ids[Math.floor(ids.length / 2)]
  const id =
    middle !== undefined && expanded[middle]
      ? middle
      : ids.find((rowId) => expanded[rowId])
  if (id === undefined) return false
  expandedIds.set(table, id)
  return true
}

/** Whether an expanded map has any id, even one that is set to `false`. */
export function hasRowIds(table: object, expanded: ExpandedStateList): boolean {
  return hasExpandedRowId(table, expanded) || Object.keys(expanded).length > 0
}
