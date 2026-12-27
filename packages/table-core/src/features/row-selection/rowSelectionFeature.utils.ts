import { cloneRowWithSubRows } from '../../core/rows/cloneRow'
import { callMemoOrStaticFn, hasOwn, makeObjectMap } from '../../utils'
import {
  canSelect,
  hasSelectedIds,
  scanSubRows,
  selectedInMap,
} from './rowSelectionChecks'
import type { RowModel } from '../../core/row-models/coreRowModelsFeature.types'
import type { Row } from '../../types/Row'
import type { Table_Internal } from '../../types/Table'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData, Updater } from '../../types/type-utils'
import type {
  RowSelectionState,
  ToggleSelectedOptions,
} from './rowSelectionFeature.types'

// State APIs

/**
 * Creates the default row selection state.
 *
 * The feature default is an empty map, meaning no rows are selected. Reset APIs
 * use this value when `defaultState` is `true`.
 *
 * @example
 * ```ts
 * const selection = getDefaultRowSelectionState()
 * ```
 */
export function getDefaultRowSelectionState(): RowSelectionState {
  return makeObjectMap()
}

/**
 * Routes a row selection updater through the table's selection change handler.
 *
 * The updater may be a next selection map or a function of the previous map,
 * matching the instance `table.setRowSelection` behavior.
 *
 * @example
 * ```ts
 * table_setRowSelection(table, (old) => ({ ...old, [rowId]: true }))
 * ```
 */
export function table_setRowSelection<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  table: Table_Internal<TFeatures, TData>,
  updater: Updater<RowSelectionState>,
) {
  // Unguarded: there is no auto reset and selection maps can scale to the
  // full row count, where an O(n) comparison on every gesture would be pure
  // overhead for real changes.
  table.options.onRowSelectionChange?.(updater)
}

/**
 * Resets `rowSelection` to the configured initial state or feature default.
 *
 * With no argument, the reset clones `table.initialState.rowSelection` when it
 * exists. Passing `true` ignores initial state and resets to `{}`.
 *
 * @example
 * ```ts
 * table_resetRowSelection(table)
 * table_resetRowSelection(table, true)
 * ```
 */
export function table_resetRowSelection<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>, defaultState?: boolean) {
  // @ts-ignore - _lastSelectedRowId is part of the RowSelection feature
  table._lastSelectedRowId = null
  table_setRowSelection(
    table,
    defaultState
      ? makeObjectMap()
      : new SelectionUpdate(table.initialState.rowSelection).get(),
  )
}

// Table APIs

/**
 * Selects or deselects every selectable row before grouping.
 *
 * Omitting `value` toggles based on `table_getIsAllRowsSelected(table)`.
 * Selecting skips sub-rows whose ancestors block descent via
 * `enableSubRowSelection`. Deselecting removes matching selectable ids from the
 * existing selection map; rows that cannot be selected keep their selection
 * unless `opts.deselectAll` is `true`.
 *
 * @example
 * ```ts
 * table_toggleAllRowsSelected(table)
 * ```
 */
export function table_toggleAllRowsSelected<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  table: Table_Internal<TFeatures, TData>,
  value?: boolean,
  opts?: { deselectAll?: boolean },
) {
  // @ts-ignore - _lastSelectedRowId is part of the RowSelection feature
  table._lastSelectedRowId = null
  table_setRowSelection(table, (old) => {
    value =
      typeof value !== 'undefined'
        ? value
        : !callMemoOrStaticFn(
            table,
            'getIsAllRowsSelected',
            table_getIsAllRowsSelected,
          )

    if (opts?.deselectAll && !value) {
      // deselectAll opt: clear the whole selection map instead of deleting ids one-by-one
      return makeObjectMap<true>()
    }

    const update = new SelectionUpdate(old)
    const model = table.getPreGroupedRowModel()
    const { flatRows, rowsById } = model
    // Building the model can replace the options, so read them after it.
    const { options } = table
    // Only the core index describes exactly the rows to remove. A worker
    // filter can share that index, including ids that the filter hid.
    // Read the option from a row, since `table` can be an older `useTable` copy.
    if (
      !value &&
      flatRows[0]?.table.options.enableRowSelection === true &&
      model === table.getCoreRowModel()
    ) {
      const remaining: RowSelectionState = makeObjectMap()
      for (const id of Object.keys(update.old)) {
        if (!hasOwn(rowsById, id)) remaining[id] = old[id]!
      }
      return remaining
    }
    if (value) {
      const isSelectable = createSelectAllPredicate(table)
      for (let i = 0; i < flatRows.length; i++) {
        const row = flatRows[i]!
        if (!isSelectable(row)) continue
        if (!row_getCanMultiSelect(row)) {
          update.selection = makeObjectMap()
        }
        update.get()[row.id] = true
      }
    } else {
      for (let i = 0; i < flatRows.length; i++) {
        const row = flatRows[i]!
        if (canSelect(row, row.table === table ? options : row.table.options)) {
          update.remove(row.id)
        }
      }
    }

    return update.get()
  })
}

/**
 * Selects or deselects every selectable row on the current page.
 *
 * Omitting `value` toggles based on `table_getIsAllPageRowsSelected(table)`.
 * Child rows are included when sub-row selection allows it.
 *
 * @example
 * ```ts
 * table_toggleAllPageRowsSelected(table)
 * ```
 */
export function table_toggleAllPageRowsSelected<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  table: Table_Internal<TFeatures, TData>,
  value?: boolean,
  opts?: { deselectAll?: boolean },
) {
  // @ts-ignore - _lastSelectedRowId is part of the RowSelection feature
  table._lastSelectedRowId = null
  table_setRowSelection(table, (old) => {
    const resolvedValue =
      typeof value !== 'undefined'
        ? value
        : !callMemoOrStaticFn(
            table,
            'getIsAllPageRowsSelected',
            table_getIsAllPageRowsSelected,
          )

    if (opts?.deselectAll && !resolvedValue) {
      // deselectAll opt: clear the whole selection map instead of deleting ids one-by-one
      return makeObjectMap<true>()
    }

    return getPageSelection(table, table.getRowModel().rows, resolvedValue, old)
  })
}

function getPageSelection<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  table: Table_Internal<TFeatures, TData>,
  rows: Array<Row<TFeatures, TData>>,
  value: boolean,
  old?: RowSelectionState,
  pending?: Set<string>,
) {
  const update = new SelectionUpdate(old)
  const selectRow = createRowSelector(table, update, value, true, true, pending)
  for (let i = 0; i < rows.length; i++) {
    const id = rows[i]!.id
    pending?.delete(id)
    selectRow(id)
  }
  return update.get()
}

/**
 * Reads the row model before row selection is projected into selected rows.
 *
 * Selection does not alter the base row pipeline, so this returns the core row
 * model.
 *
 * @example
 * ```ts
 * const rowsBeforeSelection = table_getPreSelectedRowModel(table)
 * ```
 */
export function table_getPreSelectedRowModel<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>): RowModel<TFeatures, TData> {
  return table.getCoreRowModel()
}

// Store the verified length for flat rows in original index order, or zero
// if the model cannot be projected by id. Weak keys let old models go.
const indexedLengths = new WeakMap<object, number>()

function selectRowsIfAny<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  rowModel: RowModel<TFeatures, TData>,
  table: Table_Internal<TFeatures, TData>,
) {
  if (
    !callMemoOrStaticFn(
      table,
      'getIsSomeRowsSelected',
      table_getIsSomeRowsSelected,
    )
  ) {
    return {
      rows: [],
      flatRows: [],
      rowsById: makeObjectMap(),
    }
  }

  const { rows, flatRows, rowsById } = rowModel
  // Sorting k matches costs O(k log k). Switch back to a scan for dense maps.
  const limit = rows.length / Math.log2(rows.length + 2)
  const indexed = indexedLengths.get(rowModel)
  if (indexed && indexed === rows.length && rows.length === flatRows.length) {
    const selection = table.atoms.rowSelection?.get() ?? {}
    const ids = Object.getOwnPropertyNames(selection)
    if (ids.length < limit) {
      const selected: Array<Row<TFeatures, TData>> = []
      for (const id of ids) {
        const row = rowsById[id]
        if (!row) continue
        if (rows[row.index] !== row || row.subRows.length) {
          indexedLengths.set(rowModel, 0)
          return selectRowsFn(rowModel, table)
        }
        selected.push(row)
      }
      selected.sort((a, b) => a.index - b.index)
      return selectRowsFn({ rows: selected, flatRows, rowsById }, table)
    }
    // A server page may have far fewer rows than there are selected
    // ids. Keep scanning that model instead of listing every id again.
    if (ids.length > rows.length) indexedLengths.set(rowModel, 0)
    else indexedLengths.delete(rowModel)
  }
  const result = selectRowsFn(rowModel, table)
  if (
    indexed === undefined &&
    rows.length === flatRows.length &&
    // On short pages a row scan is cheaper than building a sparse index.
    rows.length >= 256 &&
    result.rows.length < limit
  ) {
    indexedLengths.set(
      rowModel,
      rows.every(
        (row, i) =>
          !row.subRows.length && row.index === i && rowsById[row.id] === row,
      )
        ? rows.length
        : 0,
    )
  }
  return result
}

/**
 * Builds a row model containing selected rows from the core row model.
 *
 * If no row ids are selected, an empty row model is returned without walking
 * the rows.
 *
 * @example
 * ```ts
 * const selectedRows = table_getSelectedRowModel(table)
 * ```
 */
export function table_getSelectedRowModel<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>) {
  return selectRowsIfAny(table.getCoreRowModel(), table)
}

/**
 * Builds a row model containing selected rows from the filtered row model.
 *
 * If no row ids are selected, an empty row model is returned without walking
 * the rows.
 *
 * @example
 * ```ts
 * const selectedRows = table_getFilteredSelectedRowModel(table)
 * ```
 */
export function table_getFilteredSelectedRowModel<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>) {
  return selectRowsIfAny(table.getFilteredRowModel(), table)
}

/**
 * Builds a row model containing selected rows from the grouped row model.
 *
 * If no row ids are selected, an empty row model is returned without walking
 * the rows.
 *
 * @example
 * ```ts
 * const selectedRows = table_getGroupedSelectedRowModel(table)
 * ```
 */
export function table_getGroupedSelectedRowModel<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>) {
  // The sorted model falls back grouped -> filtered -> core when those
  // features are not registered, so selected group rows are always visible.
  return selectRowsIfAny(table.getSortedRowModel(), table)
}

/**
 * Returns the ids of all selected rows.
 *
 * @example
 * ```ts
 * const selectedRowIds = table_getSelectedRowIds(table)
 * ```
 */
export function table_getSelectedRowIds<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>): Array<string> {
  return Object.keys(table.atoms.rowSelection?.get() ?? {})
}

/**
 * Checks whether every filtered row retained by select-all is selected.
 *
 * The result is false when there are no filtered rows or when selection state is
 * empty. Sub-rows whose ancestors block descent via `enableSubRowSelection` are
 * ignored, as are rows cleared by a later single-select row.
 *
 * @example
 * ```ts
 * const allSelected = table_getIsAllRowsSelected(table)
 * ```
 */
export function table_getIsAllRowsSelected<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>) {
  const { flatRows } = table.getFilteredRowModel()
  const rowSelection = table.atoms.rowSelection?.get() ?? {}
  if (!flatRows.length || !hasSelectedIds(table, rowSelection)) {
    return false
  }

  // Read the option from a row because an older useTable copy can be stale.
  if (flatRows[0]!.table.options.enableMultiRowSelection !== true) {
    // Selecting a single-select row clears earlier ids. Walk backwards so
    // we only require the rows that survive the last such reset.
    const isSelectable = createSelectAllPredicate(table)
    const direct = Object.getPrototypeOf(rowSelection) === null
    for (let i = flatRows.length - 1; i >= 0; i--) {
      const row = flatRows[i]!
      if (!isSelectable(row)) continue
      if (!selectedInMap(row, rowSelection, direct)) return false
      if (!row_getCanMultiSelect(row)) break
    }
    return true
  }

  return allRowsSelected(table, flatRows, rowSelection, false)
}

/**
 * Checks whether page select-all retains at least one row and every retained
 * row is selected, including reachable sub-rows.
 *
 * @example
 * ```ts
 * const allPageRowsSelected = table_getIsAllPageRowsSelected(table)
 * ```
 */
export function table_getIsAllPageRowsSelected<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>) {
  const { rows, flatRows } = table.getPaginatedRowModel()
  const selection = table.atoms.rowSelection?.get() ?? {}
  if (rows.length && rows[0]!.table.options.enableMultiRowSelection !== true) {
    // Page checks also recognize non-enumerable own ids in controlled maps.
    if (
      !hasSelectedIds(table, selection, () =>
        Object.getOwnPropertyNames(selection),
      )
    ) {
      return false
    }
    // Expanded children can appear both in a cascade and later on the page.
    // Defer their subtrees to that later visit, which repeats any resets
    // (even on disabled rows) and restores all ids that survive them.
    const pending =
      rows.some((row) => row.parentId !== undefined) &&
      rows.some((row) => row.subRows.length)
        ? new Set(rows.map((row) => row.id))
        : undefined
    const ids = Object.keys(
      getPageSelection(table, rows, true, undefined, pending),
    )
    return (
      ids.length > 0 &&
      ids.every((id) => hasOwn(selection, id) && !!selection[id])
    )
  }
  return allRowsSelected(table, flatRows, selection, true)
}

function allRowsSelected<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  table: Table_Internal<TFeatures, TData>,
  rows: Array<Row<TFeatures, TData>>,
  rowSelection: RowSelectionState,
  requireSelectable: boolean,
) {
  const direct = Object.getPrototypeOf(rowSelection) === null
  const isSelectable = createSelectAllPredicate(table)

  // Single pass, cheap map lookup first: an unselected row only matters if
  // select-all could have reached it, and once one selected eligible row is
  // seen the remaining selected rows skip the capability checks entirely.
  let sawSelectableRow = !requireSelectable
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!
    if (!selectedInMap(row, rowSelection, direct)) {
      if (isSelectable(row)) return false
    } else {
      sawSelectableRow ||= isSelectable(row)
    }
  }

  return sawSelectableRow
}

/**
 * Checks whether at least one row id is selected.
 *
 * The result stays true when every row is selected.
 *
 * @example
 * ```ts
 * const someRowsSelected = table_getIsSomeRowsSelected(table)
 * ```
 */
export function table_getIsSomeRowsSelected<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>) {
  return hasSelectedIds(table, table.atoms.rowSelection?.get() ?? {}, () =>
    callMemoOrStaticFn(table, 'getSelectedRowIds', table_getSelectedRowIds),
  )
}

/**
 * Checks whether at least one selectable row on the current page is selected.
 *
 * @example
 * ```ts
 * const somePageRowsSelected = table_getIsSomePageRowsSelected(table)
 * ```
 */
export function table_getIsSomePageRowsSelected<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>) {
  const { flatRows } = table.getPaginatedRowModel()
  const { options } = table
  const selection = table.atoms.rowSelection?.get() ?? {}
  const direct = Object.getPrototypeOf(selection) === null
  // The page includes collapsed descendants in flatRows. With every row
  // selectable, a partial parent cannot add another match.
  const allSelectable = options.enableRowSelection === true
  for (let i = 0; i < flatRows.length; i++) {
    const row = flatRows[i]!
    const local = row.table === table
    const selectable = local && allSelectable
    if (!selectable && !canSelect(row, local ? options : row.table.options)) {
      continue
    }
    if (
      (local
        ? selectedInMap(row, selection, direct)
        : row_getIsSelected(row)) ||
      (!selectable &&
        callMemoOrStaticFn(row, 'getIsSomeSelected', row_getIsSomeSelected))
    ) {
      return true
    }
  }
  return false
}

/**
 * Creates a checkbox-style handler that selects or deselects all rows.
 *
 * The handler reads `event.target.checked`, so it is intended for controls whose
 * checked state means "all rows selected".
 *
 * @example
 * ```ts
 * const onChange = table_getToggleAllRowsSelectedHandler(table)
 * ```
 */
export function table_getToggleAllRowsSelectedHandler<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>) {
  return (e: unknown) => {
    table_toggleAllRowsSelected(
      table,
      ((e as MouseEvent).target as HTMLInputElement).checked,
    )
  }
}

/**
 * Creates a checkbox-style handler that selects or deselects current page rows.
 *
 * The handler reads `event.target.checked`, so it is intended for controls whose
 * checked state means "all page rows selected".
 *
 * @example
 * ```ts
 * const onChange = table_getToggleAllPageRowsSelectedHandler(table)
 * ```
 */
export function table_getToggleAllPageRowsSelectedHandler<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>) {
  return (e: unknown) => {
    table_toggleAllPageRowsSelected(
      table,
      ((e as MouseEvent).target as HTMLInputElement).checked,
    )
  }
}

// Row APIs

/**
 * Selects or deselects this row.
 *
 * Omitting `value` toggles the row. Child rows are selected recursively unless
 * `opts.selectChildren` is `false`, sub-row selection is disabled, or the row
 * only supports single selection. Pass `deselectParents: true` to also remove
 * ancestor row ids from the selection when this row is deselected.
 *
 * @example
 * ```ts
 * row_toggleSelected(row)
 * row_toggleSelected(row, true)
 * row_toggleSelected(row, false)
 * row_toggleSelected(row, true, { selectChildren: false })
 * row_toggleSelected(row, false, { deselectParents: true })
 * ```
 */
export function row_toggleSelected<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>, value?: boolean, opts?: ToggleSelectedOptions) {
  const selected = value === undefined ? !row_getIsSelected(row) : value

  table_setRowSelection(row.table, (old) => {
    const update = new SelectionUpdate(old)

    createRowSelector(
      row.table,
      update,
      selected,
      (opts?.selectChildren ?? true) && row_getCanMultiSelect(row),
    )(row.id)

    if (!selected && opts?.deselectParents) {
      pruneAncestorRowIds(update, row)
    }

    return update.get()
  })
}

/**
 * Checks whether this row id is selected in `state.rowSelection`.
 *
 * Missing row ids are treated as not selected.
 *
 * @example
 * ```ts
 * const selected = row_getIsSelected(row)
 * ```
 */
export function row_getIsSelected<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>) {
  const rowSelection = row.table.atoms.rowSelection?.get() ?? {}
  return isRowSelected(row, rowSelection)
}

/**
 * Checks whether some, but not all, selectable descendants are selected.
 *
 * This supports indeterminate selection UI for parent rows.
 *
 * @example
 * ```ts
 * const partial = row_getIsSomeSelected(row)
 * ```
 */
export function row_getIsSomeSelected<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>) {
  return isSubRowSelected(row) === 'some'
}

/**
 * Checks whether all selectable descendants are selected.
 *
 * Rows without selectable descendants return false.
 *
 * @example
 * ```ts
 * const allChildrenSelected = row_getIsAllSubRowsSelected(row)
 * ```
 */
export function row_getIsAllSubRowsSelected<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>) {
  return isSubRowSelected(row) === 'all'
}

/**
 * Checks whether this row can be selected.
 *
 * `options.enableRowSelection` may be a boolean or a row predicate; it defaults
 * to `true`.
 *
 * @example
 * ```ts
 * const canSelect = row_getCanSelect(row)
 * ```
 */
export function row_getCanSelect<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>) {
  return canSelect(row, row.table.options)
}

/**
 * Checks whether selecting this row should also select its subRows.
 *
 * `options.enableSubRowSelection` may be a boolean or a row predicate; it
 * defaults to `true`.
 *
 * @example
 * ```ts
 * const canSelectChildren = row_getCanSelectSubRows(row)
 * ```
 */
export function row_getCanSelectSubRows<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>) {
  return canSelectSubRows(row, row.table.options)
}

function canSelectSubRows<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  row: Row<TFeatures, TData>,
  options: Table_Internal<TFeatures, TData>['options'],
) {
  return typeof options.enableSubRowSelection === 'function'
    ? options.enableSubRowSelection(row)
    : (options.enableSubRowSelection ?? true)
}

/**
 * Checks whether this row can be selected alongside other rows.
 *
 * `options.enableMultiRowSelection` may be a boolean or a row predicate; it
 * defaults to `true`.
 *
 * @example
 * ```ts
 * const canMultiSelect = row_getCanMultiSelect(row)
 * ```
 */
export function row_getCanMultiSelect<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>) {
  return canMultiSelect(row, row.table.options)
}

function canMultiSelect<TFeatures extends TableFeatures, TData extends RowData>(
  row: Row<TFeatures, TData>,
  options: Table_Internal<TFeatures, TData>['options'],
) {
  return typeof options.enableMultiRowSelection === 'function'
    ? options.enableMultiRowSelection(row)
    : (options.enableMultiRowSelection ?? true)
}

/**
 * Creates a checkbox-style handler that selects or deselects this row.
 *
 * The handler is a no-op when the row cannot be selected and reads
 * `event.target.checked`. Shift events select or deselect the inclusive range
 * from the most recent selectable row handled by this table. Pass
 * `selectChildren: false` to limit changes to rows explicitly present in the
 * display-order interval, and `deselectParents: true` to remove ancestor row
 * ids from the selection when rows are deselected.
 *
 * @example
 * ```ts
 * const onChange = row_getToggleSelectedHandler(row)
 * ```
 */
export function row_getToggleSelectedHandler<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>, opts?: ToggleSelectedOptions) {
  const canSelect = row_getCanSelect(row)

  return (e: unknown) => {
    if (!canSelect) return

    const event = e as {
      target: { checked: boolean }
    }

    const table = row.table
    const checked = event.target.checked
    // @ts-ignore - _lastSelectedRowId is part of the RowSelection feature
    const anchorId = table._lastSelectedRowId
    const canSelectRange =
      table.options.enableRowRangeSelection !== false &&
      anchorId !== null &&
      row_getCanMultiSelect(row) &&
      (table.options.isRowRangeSelectionEvent?.(e) ?? false)

    if (!canSelectRange || !selectRowRange(row, anchorId, checked, opts)) {
      row_toggleSelected(row, checked, opts)
    }

    // @ts-ignore - _lastSelectedRowId is part of the RowSelection feature
    table._lastSelectedRowId = row.id
  }
}

/**
 * Resolves and mutates an inclusive interval in the table's latest logical
 * display order.
 *
 * The anchor is resolved without throwing from the pre-pagination row model,
 * then the core row model. Both endpoint display indexes must still identify
 * those rows in the current order and both endpoints must support
 * multi-selection. Eligible interval rows are applied through one row
 * selection updater; non-selectable and non-multi-selectable rows are skipped.
 * Returns `false` when the interaction should fall back to an ordinary toggle.
 */
function selectRowRange<TFeatures extends TableFeatures, TData extends RowData>(
  row: Row<TFeatures, TData>,
  anchorId: string,
  value: boolean,
  opts?: ToggleSelectedOptions,
): boolean {
  const includeChildren = opts?.selectChildren ?? true
  const table = row.table
  const rows = table.getRowsInDisplayOrder()
  const anchorRow =
    table.getPrePaginatedRowModel().rowsById[anchorId] ??
    table.getCoreRowModel().rowsById[anchorId]

  if (!anchorRow) {
    return false
  }

  const anchorIndex = anchorRow.getDisplayIndex()
  const rowIndex = row.getDisplayIndex()

  if (
    rows[anchorIndex]?.id !== anchorRow.id ||
    rows[rowIndex]?.id !== row.id ||
    !row_getCanMultiSelect(anchorRow) ||
    !row_getCanMultiSelect(row)
  ) {
    return false
  }

  const start = Math.min(anchorIndex, rowIndex)
  const end = Math.max(anchorIndex, rowIndex)

  table_setRowSelection(table, (old) => {
    const update = new SelectionUpdate(old)
    const selectRow = createRowSelector(table, update, value, includeChildren)

    const { options } = table
    for (let index = start; index <= end; index++) {
      const rangeRow = rows[index]!
      const rowOptions =
        rangeRow.table === table ? options : rangeRow.table.options
      if (
        !canSelect(rangeRow, rowOptions) ||
        !canMultiSelect(rangeRow, rowOptions)
      ) {
        continue
      }
      selectRow(rangeRow.id)
      if (!value && opts?.deselectParents) {
        pruneAncestorRowIds(update, rangeRow)
      }
    }

    return update.get()
  })

  return true
}

// Each invocation of an updater owns a fresh result. Delay copying so that a
// single-select reset can discard the old map and a bulk deselection can skip
// keys it removes from either end of the list.
class SelectionUpdate {
  old: RowSelectionState
  ids?: Array<string>
  start = 0
  selection?: RowSelectionState

  constructor(old?: RowSelectionState) {
    this.old = old ?? {}
  }

  remove(id: string) {
    if (!this.selection) {
      const ids = (this.ids ??= Object.keys(this.old))
      if (this.start === ids.length) return
      if (ids[this.start] === id) {
        this.start++
        return
      }
      // Sorting can put the children in reverse selection order. Only
      // the private key list changes, so the old map can stay frozen.
      if (ids[ids.length - 1] === id) {
        ids.pop()
        return
      }
      if (!hasOwn(this.old, id)) return
    }
    // Out-of-order removals work on a copy of the remaining keys.
    delete this.get()[id]
  }

  get(): RowSelectionState {
    if (this.selection) return this.selection
    const ids = this.ids ?? Object.keys(this.old)
    const copy: RowSelectionState = makeObjectMap()
    for (let i = this.start; i < ids.length; i++) {
      const id = ids[i]!
      copy[id] = this.old[id]!
    }
    this.selection = copy
    return copy
  }
}

/**
 * Returns a function that selects or deselects one row, and its sub-rows if
 * `includeChildren` is set, using the same update.
 */
function createRowSelector<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  table: Table_Internal<TFeatures, TData>,
  update: SelectionUpdate,
  value: boolean,
  includeChildren: boolean,
  respectCanSelectOnDeselect?: boolean,
  pending?: Set<string>,
): (rowId: string) => void {
  // Resolving these once keeps a selection of many rows from checking the
  // whole row model pipeline for every row.
  const rowsById =
    table.getRow === (table as any)._coreGetRow
      ? table.getPrePaginatedRowModel().rowsById
      : undefined

  const { options } = table
  const selectRow = (rowId: string) => {
    const row = rowsById?.[rowId] ?? table.getRow(rowId, true)

    const rowOptions = row.table === table ? options : row.table.options
    if (value) {
      if (!canMultiSelect(row, rowOptions)) {
        update.selection = makeObjectMap()
      }
      if (canSelect(row, rowOptions)) {
        update.get()[rowId] = true
      }
    } else if (!respectCanSelectOnDeselect || canSelect(row, rowOptions)) {
      update.remove(rowId)
    }

    if (
      includeChildren &&
      row.subRows.length &&
      canSelectSubRows(row, rowOptions)
    ) {
      for (let i = 0; i < row.subRows.length; i++) {
        const id = row.subRows[i]!.id
        if (!pending?.has(id)) selectRow(id)
      }
    }
  }
  return selectRow
}

/**
 * Returns a predicate for whether a select-all cascade can reach a row: the row
 * itself is selectable and no ancestor blocks descent via
 * `enableSubRowSelection`.
 *
 * The predicate memoizes the per-ancestor verdict for one select-all pass, so
 * ancestor chains shared by sibling rows are only walked (and the
 * `enableSubRowSelection` predicate only invoked) once per unique ancestor.
 */
function createSelectAllPredicate<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  table: Table_Internal<TFeatures, TData>,
): (row: Row<TFeatures, TData>) => boolean {
  const { options } = table
  let subtreeCache: Map<string, boolean> | undefined

  const isReachable = (row: Row<TFeatures, TData>): boolean => {
    const { parentId, table: owner } = row
    // Fast path: the default `true` means every selectable row is reachable
    if (
      parentId === undefined ||
      (owner === table ? options : owner.options).enableSubRowSelection === true
    ) {
      return true
    }
    subtreeCache ??= new Map()
    let selectable = subtreeCache.get(parentId)
    if (selectable === undefined) {
      const parent: Row<TFeatures, TData> =
        owner.getCoreRowModel().rowsById[parentId] ??
        owner.getRow(parentId, true)
      selectable = row_getCanSelectSubRows(parent) && isReachable(parent)
      subtreeCache.set(parentId, selectable)
    }
    return selectable
  }

  return (row) =>
    canSelect(row, row.table === table ? options : row.table.options) &&
    isReachable(row)
}

function pruneAncestorRowIds<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(update: SelectionUpdate, row: Row<TFeatures, TData>): void {
  // Deselecting a descendant always invalidates "all children selected", so
  // every ancestor id can be deleted unconditionally. Deliberately not gated
  // by `row_getCanSelect`: like the other targeted deselection paths, pruning
  // may clear ids of rows that cannot be interactively selected — a skipped
  // ancestor would keep reporting `getIsSelected()` over a deselected child,
  // which is the exact stale-parent state this opt-in exists to remove.
  const rowsById = row.table.getCoreRowModel().rowsById
  let parentId = row.parentId
  while (parentId !== undefined) {
    update.remove(parentId)
    parentId = (rowsById[parentId] ?? row.table.getRow(parentId, true)).parentId
  }
}

function selectRowsRecursively<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  rows: Array<Row<TFeatures, TData>>,
  rowSelection: RowSelectionState,
  selectedFlatRows: Array<Row<TFeatures, TData>>,
  selectedRowsById: Record<string, Row<TFeatures, TData>>,
): Array<Row<TFeatures, TData>> {
  const result: Array<Row<TFeatures, TData>> = []
  const direct = Object.getPrototypeOf(rowSelection) === null

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!
    const isSelected = selectedInMap(row, rowSelection, direct)

    if (isSelected) {
      selectedFlatRows.push(row)
      selectedRowsById[row.id] = row
    }

    if (row.subRows.length) {
      // Always recurse — selected descendants of unselected parents must
      // still be collected into flatRows/rowsById.
      const newSubRows = selectRowsRecursively(
        row.subRows,
        rowSelection,
        selectedFlatRows,
        selectedRowsById,
      )

      if (isSelected) {
        result.push(cloneRowWithSubRows(row, newSubRows))
      }
    } else if (isSelected) {
      result.push(row)
    }
  }

  return result
}

/**
 * Builds a row model containing rows selected by the current row selection state.
 *
 * The result is derived from the supplied row model, so selected ids absent from
 * that model are not materialized as rows.
 *
 * @example
 * ```ts
 * const selectedRows = selectRowsFn(rowModel)
 * ```
 */
export function selectRowsFn<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  rowModel: RowModel<TFeatures, TData>,
  table: Table_Internal<TFeatures, TData>,
): RowModel<TFeatures, TData> {
  const newSelectedFlatRows: Array<Row<TFeatures, TData>> = []
  const newSelectedRowsById = makeObjectMap<Row<TFeatures, TData>>()
  const rowSelection = table.atoms.rowSelection?.get() ?? {}

  return {
    rows: selectRowsRecursively(
      rowModel.rows,
      rowSelection,
      newSelectedFlatRows,
      newSelectedRowsById,
    ),
    flatRows: newSelectedFlatRows,
    rowsById: newSelectedRowsById,
  }
}

/**
 * Returns whether a row id is selected in the current row selection state.
 *
 * @example
 * ```ts
 * const selected = isRowSelected(row)
 * ```
 */
export function isRowSelected<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>, rowSelection: RowSelectionState): boolean {
  return selectedInMap(row, rowSelection, false)
}

/**
 * Returns whether all, some, or none of a row's selectable descendants are selected.
 *
 * The result is used to drive indeterminate row selection UI.
 *
 * @example
 * ```ts
 * const selectedState = isSubRowSelected(row)
 * ```
 */
export function isSubRowSelected<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>): boolean | 'some' | 'all' {
  return scanSubRows(row)
}
