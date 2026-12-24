import { hasOwn } from '../../utils'
import type { Row } from '../../types/Row'
import type { Table_Internal } from '../../types/Table'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'
import type { RowSelectionState } from './rowSelectionFeature.types'

// A single enumerable id proves that a selection is nonempty, even when
// its value is false or the id belongs to a different server page. Otherwise
// remember the empty map so parent rows can skip their sub-trees.
const hints = new WeakMap<object, string | RowSelectionState>()

export function hasSelectedIds(
  table: object,
  selection: RowSelectionState,
  getIds?: () => Array<string>,
) {
  const id = hints.get(table)
  if (
    typeof id === 'string' &&
    Object.prototype.propertyIsEnumerable.call(selection, id)
  ) {
    return true
  }
  // Adding or removing the first or last id is common when paging or
  // toggling a range. An id in the middle usually survives those changes.
  const ids = getIds ? getIds() : Object.keys(selection)
  hints.set(table, ids[Math.floor(ids.length / 2)] ?? selection)
  return ids.length > 0
}

export function isKnownEmpty(table: object, selection?: RowSelectionState) {
  // Controlled maps can change in place or have non-enumerable entries.
  return (
    !selection ||
    (hints.get(table) === selection &&
      !Object.getOwnPropertyNames(selection).length)
  )
}

export function canSelect<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  row: Row<TFeatures, TData>,
  options: Table_Internal<TFeatures, TData>['options'],
) {
  return typeof options.enableRowSelection === 'function'
    ? options.enableRowSelection(row)
    : (options.enableRowSelection ?? true)
}

// Null-prototype maps only have own keys. Plain and controlled objects
// need the ownership check before we read a potentially inherited value.
export function selectedInMap<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>, selection: RowSelectionState, direct: boolean) {
  return (direct || hasOwn(selection, row.id)) && !!selection[row.id]
}

export type SubRowSelection = false | 'some' | 'all'

// Only row methods can supply a memoized reader. Static calls and predicates
// walk the current descendants independently.
export function scanSubRows<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  row: Row<TFeatures, TData>,
  readNested?: (row: Row<TFeatures, TData>) => SubRowSelection,
): SubRowSelection {
  const { subRows, table } = row
  const { options } = table
  const rowSelection = table.atoms.rowSelection?.get() ?? {}
  const direct = Object.getPrototypeOf(rowSelection) === null
  let someSelected = false
  let allSelected = true

  for (let i = 0; i < subRows.length; i++) {
    const subRow = subRows[i]!

    const rowOptions = subRow.table === table ? options : subRow.table.options
    if (canSelect(subRow, rowOptions)) {
      if (selectedInMap(subRow, rowSelection, direct)) {
        someSelected = true
      } else {
        allSelected = false
      }
    }

    // Check row selection of nested subrows
    if (subRow.subRows.length) {
      const nested =
        readNested && subRow.table === table
          ? readNested(subRow)
          : scanSubRows(subRow)
      if (nested) someSelected = true
      if (nested !== 'all') allSelected = false
    }

    // The remaining rows cannot change the result
    if (someSelected && !allSelected) return 'some'
  }

  // A row with no selectable descendants can never be in a selected state
  return someSelected && allSelected ? 'all' : false
}
