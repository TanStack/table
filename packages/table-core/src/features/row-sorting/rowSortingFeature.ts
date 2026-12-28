import {
  assignPrototypeAPIs,
  assignTableAPIs,
  makeStateUpdater,
} from '../../utils'
import {
  column_clearSorting,
  column_getAutoSortDir,
  column_getAutoSortFn,
  column_getCanMultiSort,
  column_getCanSort,
  column_getFirstSortDir,
  column_getIsSorted,
  column_getNextSortingOrder,
  column_getSortFn,
  column_getSortIndex,
  column_getToggleSortingHandler,
  column_toggleSorting,
  getDefaultSortingState,
  table_autoResetSorting,
  table_resetSorting,
  table_setSorting,
} from './rowSortingFeature.utils'
import type { TableFeature } from '../../types/TableFeatures'

/**
 * Feature that adds row sorting state, defaults, and column/table sorting APIs.
 */
export const rowSortingFeature: TableFeature = {
  getInitialState(initialState) {
    return {
      sorting: getDefaultSortingState(),
      ...initialState,
    }
  },

  getDefaultColumnDef() {
    return {
      sortFn: 'auto',
      sortUndefined: 1,
    }
  },

  getDefaultTableOptions(table) {
    return {
      autoResetSorting: false,
      onSortingChange: makeStateUpdater('sorting', table),
      isMultiSortEvent: (e: unknown) => {
        return (e as MouseEvent).shiftKey
      },
    }
  },

  assignColumnPrototype(prototype, table) {
    assignPrototypeAPIs('rowSortingFeature', prototype, table, {
      column_getAutoSortFn: {
        fn: column_getAutoSortFn,
      },
      column_getAutoSortDir: {
        fn: column_getAutoSortDir,
        memoDeps: (column) => [column.table.getFilteredRowModel()],
      },
      column_getSortFn: {
        fn: column_getSortFn,
      },
      column_toggleSorting: {
        fn: column_toggleSorting,
      },
      column_getFirstSortDir: {
        fn: column_getFirstSortDir,
      },
      column_getNextSortingOrder: {
        fn: column_getNextSortingOrder,
      },
      column_getCanSort: {
        fn: column_getCanSort,
      },
      column_getCanMultiSort: {
        fn: column_getCanMultiSort,
      },
      column_getIsSorted: {
        fn: column_getIsSorted,
      },
      column_getSortIndex: {
        fn: column_getSortIndex,
      },
      column_clearSorting: {
        fn: column_clearSorting,
      },
      column_getToggleSortingHandler: {
        fn: column_getToggleSortingHandler,
      },
    })
  },

  constructTableAPIs(table) {
    assignTableAPIs('rowSortingFeature', table, {
      table_autoResetSorting: {
        fn: () => table_autoResetSorting(table),
      },
      table_setSorting: {
        fn: (updater) => table_setSorting(table, updater),
      },
      table_resetSorting: {
        fn: (defaultState) => table_resetSorting(table, defaultState),
      },
    })
  },
}
