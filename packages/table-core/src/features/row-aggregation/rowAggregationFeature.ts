import { assignPrototypeAPIs, assignTableAPIs } from '../../utils'
import {
  aggregateColumnValue,
  cell_getIsAggregated,
  column_getAggregationFns,
  column_getAggregationValue,
  column_getAutoAggregationFn,
  formatAggregatedCellValue,
} from './rowAggregationFeature.utils'
import type { TableFeature } from '../../types/TableFeatures'

/**
 * Independent aggregation feature for grouped values and root/custom-row totals.
 */
export const rowAggregationFeature: TableFeature = {
  getDefaultColumnDef: () => ({
    aggregatedCell: ({ column, getValue }: any) =>
      formatAggregatedCellValue(getValue(), column.columnDef.aggregationFn),
    aggregationFn: 'auto',
    maxAggregationDepth: 0,
  }),

  getDefaultTableOptions: () => ({
    manualAggregation: false,
  }),

  assignCellPrototype: (prototype, table) => {
    assignPrototypeAPIs('rowAggregationFeature', prototype, table, {
      cell_getIsAggregated: {
        fn: cell_getIsAggregated,
      },
    })
  },

  assignColumnPrototype: (prototype, table) => {
    assignPrototypeAPIs('rowAggregationFeature', prototype, table, {
      column_getAggregationFns: {
        fn: column_getAggregationFns,
      },
      column_getAggregationValue: {
        fn: column_getAggregationValue,
      },
      column_getAutoAggregationFn: {
        fn: column_getAutoAggregationFn,
        memoDeps: (column) => [
          column.table.getCoreRowModel(),
          column.table._rowModelFns.aggregationFns,
        ],
      },
    })
  },

  initColumnInstanceData: (column) => {
    ;(column as any)._aggregationValueCache = undefined
    ;(column as any)._resolvedAggregationFnsCache = undefined
  },

  constructTableAPIs: (table) => {
    assignTableAPIs('rowAggregationFeature', table, {
      // Internal: the grouped row model aggregates through this, so tables
      // that group without this feature don't bundle the executor
      table__aggregateColumnValue: {
        fn: aggregateColumnValue,
      },
    })
  },
}
