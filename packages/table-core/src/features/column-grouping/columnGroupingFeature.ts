import { assignLazyRowValueCache } from '../../core/rows/rowValue'
import {
  assignPrototypeAPIs,
  assignTableAPIs,
  makeStateUpdater,
} from '../../utils'
import { orderColumns } from '../column-ordering/columnOrderingFeature.utils'
import {
  cell_getIsGrouped,
  cell_getIsPlaceholder,
  column_getCanGroup,
  column_getGroupedIndex,
  column_getIsGrouped,
  column_getToggleGroupingHandler,
  column_toggleGrouping,
  getDefaultGroupingState,
  row_getGroupingValue,
  row_getIsGrouped,
  table_resetGrouping,
  table_setGrouping,
} from './columnGroupingFeature.utils'
import type { TableFeature } from '../../types/TableFeatures'

/**
 * Feature that adds column grouping state and grouped row APIs.
 */
export const columnGroupingFeature: TableFeature = {
  getInitialState: (initialState) => {
    return {
      grouping: getDefaultGroupingState(),
      ...initialState,
    }
  },

  getDefaultTableOptions: (table) => {
    return {
      onGroupingChange: makeStateUpdater('grouping', table),
      groupedColumnMode: 'reorder',
    }
  },

  assignCellPrototype: (prototype, table) => {
    assignPrototypeAPIs('columnGroupingFeature', prototype, table, {
      cell_getIsGrouped: {
        fn: (cell) => cell_getIsGrouped(cell),
      },
      cell_getIsPlaceholder: {
        fn: (cell) => cell_getIsPlaceholder(cell),
      },
    })
  },

  assignColumnPrototype: (prototype, table) => {
    assignPrototypeAPIs('columnGroupingFeature', prototype, table, {
      column_toggleGrouping: {
        fn: (column) => column_toggleGrouping(column),
      },
      column_getCanGroup: {
        fn: (column) => column_getCanGroup(column),
      },
      column_getIsGrouped: {
        fn: (column) => column_getIsGrouped(column),
      },
      column_getGroupedIndex: {
        fn: (column) => column_getGroupedIndex(column),
      },
      column_getToggleGroupingHandler: {
        fn: (column) => column_getToggleGroupingHandler(column),
      },
    })
  },

  assignRowPrototype: (prototype, table) => {
    assignLazyRowValueCache(prototype, '_groupingValuesCache', Symbol())
    assignPrototypeAPIs('columnGroupingFeature', prototype, table, {
      row_getIsGrouped: {
        fn: (row) => row_getIsGrouped(row),
      },
      row_getGroupingValue: {
        fn: (row, columnId) => row_getGroupingValue(row, columnId),
      },
    })
  },

  initRowInstanceData: (row) => {
    // Declared for every row, so that group rows share the leaf rows' layout.
    // Group rows replace `getValue` with their own. Other rows keep the method
    // they inherit, including one that another feature installed.
    const groupingRow = row as any
    const { getValue } = groupingRow
    groupingRow._aggregationValuesCache = undefined
    groupingRow.getValue = getValue
    groupingRow.groupingColumnId = undefined
    groupingRow.groupingValue = undefined
    groupingRow.leafRows = undefined
  },

  constructTableAPIs: (table) => {
    assignTableAPIs('columnGroupingFeature', table, {
      table_setGrouping: {
        fn: (updater) => table_setGrouping(table, updater),
      },
      table_resetGrouping: {
        fn: (defaultState) => table_resetGrouping(table, defaultState),
      },
      // Internal: leaf column ordering falls back to this when the column
      // ordering feature is not registered
      table__orderGroupedColumns: {
        fn: (columns) => orderColumns(table, columns),
      },
    })
  },
}
