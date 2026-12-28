import {
  assignPrototypeAPIs,
  assignTableAPIs,
  makeStateUpdater,
} from '../../utils'
import { isKnownEmpty, subRowState } from './rowSelectionChecks'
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
  table_getIsSomeRowsSelected,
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
        ? (row: Row<any, any>) => [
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
    if (process.env.NODE_ENV === 'development') {
      // A row without sub-rows never has a partial selection, so it needs no
      // memo and no log
      const { getIsSomeSelected } = prototype
      prototype.getIsSomeSelected = function (this: any) {
        return this.subRows.length > 0 && getIsSomeSelected.call(this)
      }
    }
  },

  constructTableAPIs: (table) => {
    const headerDeps = (model: unknown, cascade = false) => {
      const selection = table.atoms.rowSelection?.get()
      const { options } = table
      const {
        enableRowSelection,
        enableMultiRowSelection,
        enableSubRowSelection,
      } = options
      // A stable predicate can read other options through `this` or state
      // through the row, even when the row model itself does not change.
      if (
        typeof enableRowSelection === 'function' ||
        (cascade &&
          (typeof enableMultiRowSelection === 'function' ||
            typeof enableSubRowSelection === 'function'))
      ) {
        return [selection, model, options, table.store.state]
      }
      return cascade
        ? [
            selection,
            model,
            enableRowSelection,
            enableMultiRowSelection,
            enableSubRowSelection,
          ]
        : [selection, model, enableRowSelection]
    }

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
        memoDeps: () => headerDeps(table.getFilteredRowModel(), true),
      },
      table_getIsAllPageRowsSelected: {
        fn: () => table_getIsAllPageRowsSelected(table),
        memoDeps: () => headerDeps(table.getPaginatedRowModel(), true),
      },
      table_getIsSomeRowsSelected: {
        fn: () => table_getIsSomeRowsSelected(table),
        memoDeps: () => [table.atoms.rowSelection?.get()],
      },
      table_getIsSomePageRowsSelected: {
        fn: (selection) =>
          !isKnownEmpty(table, selection) &&
          table_getIsSomePageRowsSelected(table),
        memoDeps: () => headerDeps(table.getPaginatedRowModel()),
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
