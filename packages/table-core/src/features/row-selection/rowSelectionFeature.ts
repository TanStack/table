import {
  assignPrototypeAPIs,
  assignTableAPIs,
  callMemoOrStaticFn,
  makeStateUpdater,
} from '../../utils'
import { hasSelectedIds, isKnownEmpty, scanSubRows } from './rowSelectionChecks'
import {
  getDefaultRowSelectionState,
  row_getCanMultiSelect,
  row_getCanSelect,
  row_getCanSelectSubRows,
  row_getIsSelected,
  row_getToggleSelectedHandler,
  row_toggleSelected,
  table_getFilteredSelectedRowModel,
  table_getGroupedSelectedRowModel,
  table_getIsAllPageRowsSelected,
  table_getIsAllRowsSelected,
  table_getIsSomePageRowsSelected,
  table_getPreSelectedRowModel,
  table_getSelectedRowIds,
  table_getSelectedRowModel,
  table_getToggleAllPageRowsSelectedHandler,
  table_getToggleAllRowsSelectedHandler,
  table_resetRowSelection,
  table_setRowSelection,
  table_toggleAllPageRowsSelected,
  table_toggleAllRowsSelected,
} from './rowSelectionFeature.utils'
import type { Row } from '../../types/Row'
import type { TableFeature } from '../../types/TableFeatures'
import type { SubRowSelection } from './rowSelectionChecks'
import type { RowSelectionState } from './rowSelectionFeature.types'

// The _memo_ prefix keeps these fields off filtered, sorted and selected clones.
type ParentRow = Row<any, any> & {
  _memo_selection?: RowSelectionState
  _memo_subRows?: Array<Row<any, any>>
  _memo_enabled?: unknown
  _memo_some?: SubRowSelection
  _memo_all?: SubRowSelection
}

function subRowState(row: ParentRow, all = false): SubRowSelection {
  const { subRows, table } = row
  if (!subRows.length) return false

  const selection = table.atoms.rowSelection.get()
  const enabled = table.options.enableRowSelection
  if (
    row._memo_subRows !== subRows ||
    row._memo_selection !== selection ||
    row._memo_enabled !== enabled
  ) {
    row._memo_subRows = subRows
    row._memo_selection = selection
    row._memo_enabled = enabled
    row._memo_some = row._memo_all = undefined
  }

  const cached = all ? row._memo_all : row._memo_some
  if (cached !== undefined) return cached

  // A predicate can read other state, such as expansion, between getters.
  const independent = typeof enabled === 'function'
  const result = independent
    ? scanSubRows(row)
    : !isKnownEmpty(table, selection) && scanSubRows(row, subRowState)
  if (all || !independent) row._memo_all = result
  if (!all || !independent) row._memo_some = result
  return result
}

/**
 * Feature that adds row selection state and APIs for row and page selection.
 */
export const rowSelectionFeature: TableFeature = {
  initTableInstanceData: (table) => {
    // @ts-ignore - _lastSelectedRowId is row selection table instance data
    table._lastSelectedRowId = null
  },

  resetTableInstanceData: (table) => {
    // @ts-ignore - _lastSelectedRowId is row selection table instance data
    table._lastSelectedRowId = null
  },

  getInitialState: (initialState) => {
    return {
      rowSelection: getDefaultRowSelectionState(),
      ...initialState,
    }
  },

  getDefaultTableOptions: (table) => {
    return {
      onRowSelectionChange: makeStateUpdater('rowSelection', table),
      enableRowSelection: true,
      enableMultiRowSelection: true,
      enableRowRangeSelection: true,
      enableSubRowSelection: true,
      isRowRangeSelectionEvent: (event) => {
        const rangeEvent = event as {
          shiftKey?: boolean
          nativeEvent?: { shiftKey?: boolean }
        }
        return Boolean(rangeEvent.shiftKey || rangeEvent.nativeEvent?.shiftKey)
      },
    }
  },

  assignRowPrototype: (prototype, table) => {
    // Use the standard development diagnostics for both row methods.
    const memoDeps =
      process.env.NODE_ENV === 'development'
        ? (row: ParentRow) => [
            row.subRows,
            row.table.atoms.rowSelection.get(),
            row.table.options.enableRowSelection,
          ]
        : undefined
    assignPrototypeAPIs('rowSelectionFeature', prototype, table, {
      row_toggleSelected: {
        fn: row_toggleSelected,
      },
      row_getIsSelected: {
        fn: row_getIsSelected,
      },
      row_getIsSomeSelected: {
        memoDeps,
        fn: (row) => subRowState(row) === 'some',
      },
      row_getIsAllSubRowsSelected: {
        memoDeps,
        fn: (row) => subRowState(row, true) === 'all',
      },
      row_getCanSelect: {
        fn: row_getCanSelect,
      },
      row_getCanSelectSubRows: {
        fn: row_getCanSelectSubRows,
      },
      row_getCanMultiSelect: {
        fn: row_getCanMultiSelect,
      },
      row_getToggleSelectedHandler: {
        fn: row_getToggleSelectedHandler,
      },
    })
  },

  constructTableAPIs: (table) => {
    assignTableAPIs('rowSelectionFeature', table, {
      table_setRowSelection: {
        fn: (updater) => table_setRowSelection(table, updater),
      },
      table_resetRowSelection: {
        fn: (defaultState) => table_resetRowSelection(table, defaultState),
      },
      table_toggleAllRowsSelected: {
        fn: (value, opts) => table_toggleAllRowsSelected(table, value, opts),
      },
      table_toggleAllPageRowsSelected: {
        fn: (value, opts) =>
          table_toggleAllPageRowsSelected(table, value, opts),
      },
      table_getPreSelectedRowModel: {
        fn: () => table_getPreSelectedRowModel(table),
      },
      table_getSelectedRowModel: {
        fn: () => table_getSelectedRowModel(table),
        memoDeps: () => [
          table.atoms.rowSelection?.get(),
          table.getCoreRowModel(),
        ],
      },
      table_getFilteredSelectedRowModel: {
        fn: () => table_getFilteredSelectedRowModel(table),
        memoDeps: () => [
          table.atoms.rowSelection?.get(),
          table.getFilteredRowModel(),
        ],
      },
      table_getGroupedSelectedRowModel: {
        fn: () => table_getGroupedSelectedRowModel(table),
        memoDeps: () => [
          table.atoms.rowSelection?.get(),
          table.getSortedRowModel(),
        ],
      },
      table_getSelectedRowIds: {
        fn: () => table_getSelectedRowIds(table),
        memoDeps: () => [table.atoms.rowSelection?.get()],
      },
      table_getIsAllRowsSelected: {
        fn: () => table_getIsAllRowsSelected(table),
        memoDeps: () => [
          table.atoms.rowSelection?.get(),
          table.getFilteredRowModel(),
          table.options.enableRowSelection,
          table.options.enableSubRowSelection,
        ],
      },
      table_getIsAllPageRowsSelected: {
        fn: () => table_getIsAllPageRowsSelected(table),
        memoDeps: () => [
          table.atoms.rowSelection?.get(),
          table.getPaginatedRowModel(),
          table.options.enableRowSelection,
          table.options.enableSubRowSelection,
        ],
      },
      table_getIsSomeRowsSelected: {
        fn: (selection) =>
          hasSelectedIds(table, selection ?? {}, () =>
            callMemoOrStaticFn(
              table,
              'getSelectedRowIds',
              table_getSelectedRowIds,
            ),
          ),
        memoDeps: () => [table.atoms.rowSelection?.get()],
      },
      table_getIsSomePageRowsSelected: {
        fn: (selection) =>
          (typeof table.options.enableRowSelection === 'function' ||
            !isKnownEmpty(table, selection)) &&
          table_getIsSomePageRowsSelected(table),
        memoDeps: () => [
          table.atoms.rowSelection?.get(),
          table.getPaginatedRowModel(),
          table.options.enableRowSelection,
        ],
      },
      table_getToggleAllRowsSelectedHandler: {
        fn: () => table_getToggleAllRowsSelectedHandler(table),
      },
      table_getToggleAllPageRowsSelectedHandler: {
        fn: () => table_getToggleAllPageRowsSelectedHandler(table),
      },
    })
  },
}
