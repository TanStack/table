import {
  assignPrototypeAPIs,
  assignTableAPIs,
  makeStateUpdater,
} from '../../utils'
import {
  column_getAutoFilterFn,
  column_getCanFilter,
  column_getFilterFn,
  column_getFilterIndex,
  column_getFilterValue,
  column_getIsFiltered,
  column_setFilterValue,
  getDefaultColumnFiltersState,
  table_resetColumnFilters,
  table_setColumnFilters,
} from './columnFilteringFeature.utils'
import {
  assignRowFilterResults,
  initRowFilterResults,
} from './rowFilterResults'
import type { TableFeature } from '../../types/TableFeatures'

/**
 * Feature that adds per-column filtering state, options, and column/table filter APIs.
 */
export const columnFilteringFeature: TableFeature = {
  getInitialState: (initialState) => {
    return {
      columnFilters: getDefaultColumnFiltersState(),
      ...initialState,
    }
  },

  getDefaultColumnDef: () => {
    return {
      filterFn: 'auto',
    }
  },

  getDefaultTableOptions: (table) => {
    return {
      onColumnFiltersChange: makeStateUpdater('columnFilters', table),
      filterFromLeafRows: false,
      maxLeafRowFilterDepth: 100,
    }
  },

  assignColumnPrototype: (prototype, table) => {
    assignPrototypeAPIs('columnFilteringFeature', prototype, table, {
      column_getAutoFilterFn: {
        fn: column_getAutoFilterFn,
      },
      column_getFilterFn: {
        fn: column_getFilterFn,
      },
      column_getCanFilter: {
        fn: column_getCanFilter,
      },
      column_getIsFiltered: {
        fn: column_getIsFiltered,
      },
      column_getFilterValue: {
        fn: column_getFilterValue,
      },
      column_getFilterIndex: {
        fn: column_getFilterIndex,
      },
      column_setFilterValue: {
        fn: column_setFilterValue,
      },
    })
  },

  assignRowPrototype: assignRowFilterResults,

  initRowInstanceData:
    initRowFilterResults as TableFeature['initRowInstanceData'],

  constructTableAPIs: (table) => {
    assignTableAPIs('columnFilteringFeature', table, {
      table_setColumnFilters: {
        fn: (updater) => table_setColumnFilters(table, updater),
      },
      table_resetColumnFilters: {
        fn: (defaultState) => table_resetColumnFilters(table, defaultState),
      },
    })
  },
}
