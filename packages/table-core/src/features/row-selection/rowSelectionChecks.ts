import { getIsPlaceholderRow } from '../../core/featureStubs'
import { hasOwn } from '../../utils'
import type { Row } from '../../types/Row'
import type { Table_Internal } from '../../types/Table'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'
import type { RowSelectionState } from './rowSelectionFeature.types'

// Remembers one id of each table's selection, or the selection itself if it was
// empty. Every change creates a new map, and apps can pass their own, so a
// stored boolean could be wrong for the next map. An id can be checked against
// that map. If it is still there, the map is not empty, even when the value is
// false or the row is on another server page. If it is gone, list the ids again.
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
  if (getIsPlaceholderRow(row)) return false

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

// The _memo_ prefix keeps these fields off filtered, sorted and selected clones.
type ParentRow = Row<any, any> & {
  _memo_scan?: number
  _memo_subRows?: Array<Row<any, any>>
  _memo_some?: SubRowSelection
  _memo_all?: SubRowSelection
}

interface Scan {
  id: number
  selection: RowSelectionState
  enabled: unknown
}

// Each new selection or `enableRowSelection` starts a new scan of a table. Rows
// keep the scan id, because a scan can stop before it reaches every parent. A
// parent that kept the selection itself would hold on to an old map.
const scans = new WeakMap<object, Scan>()

/**
 * Scans the sub-rows of a parent once for each selection. The two getters share
 * the result, and so do the parents above.
 */
export function subRowState(row: ParentRow, all = false): SubRowSelection {
  const { subRows, table } = row
  if (!subRows.length) return false

  const selection = table.atoms.rowSelection.get()
  const enabled = table.options.enableRowSelection
  let scan = scans.get(table)
  // An app can start with an undefined selection, so check the scan itself too.
  if (!scan || scan.selection !== selection || scan.enabled !== enabled) {
    scan = { id: (scan?.id ?? 0) + 1, selection, enabled }
    scans.set(table, scan)
  }
  if (row._memo_scan !== scan.id || row._memo_subRows !== subRows) {
    row._memo_scan = scan.id
    row._memo_subRows = subRows
    row._memo_some = row._memo_all = undefined
  }

  const cached = all ? row._memo_all : row._memo_some
  if (cached !== undefined) return cached

  // A predicate can read other state, such as expansion, between getters.
  const independent = typeof enabled === 'function'
  const result =
    !isKnownEmpty(table, selection) &&
    scanSubRows(row, independent ? undefined : subRowState)
  if (all || !independent) row._memo_all = result
  if (!all || !independent) row._memo_some = result
  return result
}
