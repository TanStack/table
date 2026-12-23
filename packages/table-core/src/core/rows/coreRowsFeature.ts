import { assignPrototypeAPIs, assignTableAPIs } from '../../utils'
import {
  row_getAllCells,
  row_getAllCellsByColumnId,
  row_getDisplayIndex,
  row_getLeafRows,
  row_getParentRow,
  row_getParentRows,
  row_getUniqueValues,
  row_getValue,
  row_renderValue,
  table_getMaxSubRowDepth,
  table_getRow,
  table_getRowId,
  table_getRowsInDisplayOrder,
} from './coreRowsFeature.utils'
import { assignLazyRowValueCache, uniqueValuesKey } from './rowValue'
import type { TableFeature } from '../../types/TableFeatures'

/**
 * Core feature that creates row APIs for values, cells, and tree traversal.
 */
export const coreRowsFeature: TableFeature = {
  assignRowPrototype: (prototype, table) => {
    assignLazyRowValueCache(prototype, '_uniqueValuesCache', uniqueValuesKey)
    assignPrototypeAPIs('coreRowsFeature', prototype, table, {
      row_getDisplayIndex: {
        fn: (row) => row_getDisplayIndex(row),
      },
      row_getAllCellsByColumnId: {
        fn: (row) => row_getAllCellsByColumnId(row),
        memoDeps: (row) => [row.getAllCells()],
        // Called per row by pinned-region cell reads; dedicated slots keep
        // these render-hot memo loads monomorphic. Declared in constructRow.
        memoSlot: '_memoGetAllCellsByColumnId',
      },
      row_getAllCells: {
        fn: (row) => row_getAllCells(row),
        memoDeps: (row) => [row.table.getAllLeafColumns()],
        memoSlot: '_memoGetAllCells',
      },
      row_getLeafRows: {
        fn: (row) => row_getLeafRows(row),
        memoDeps: (row) => [row.subRows],
      },
      row_getParentRow: {
        fn: (row) => row_getParentRow(row),
      },
      row_getParentRows: {
        fn: (row) => row_getParentRows(row),
      },
      row_getUniqueValues: {
        fn: (row, columnId) => row_getUniqueValues(row, columnId),
      },
      row_getValue: {
        fn: (row, columnId) => row_getValue(row, columnId),
      },
      row_renderValue: {
        fn: (row, columnId) => row_renderValue(row, columnId),
      },
    })
    // Save the table-specific core methods before optional features replace them.
    // Aggregation and faceting can then honor foreign rows and custom overrides.
    ;(table as any)._coreGetValue = prototype.getValue
    ;(table as any)._coreGetUniqueValues = prototype.getUniqueValues
  },
  constructTableAPIs: (table) => {
    assignTableAPIs('coreRowsFeature', table, {
      table_getRowsInDisplayOrder: {
        fn: () => table_getRowsInDisplayOrder(table),
        memoDeps: () => [
          table.getPrePaginatedRowModel().rows,
          table.options.paginateExpandedRows,
          table.options.paginateExpandedRows === false
            ? table.atoms.expanded?.get()
            : undefined,
        ],
      },
      table_getRowId: {
        fn: (originalRow, index, parent) =>
          table_getRowId(originalRow, table, index, parent),
      },
      table_getRow: {
        fn: (id: string, searchAll?: boolean) =>
          table_getRow(table, id, searchAll),
      },
      table_getMaxSubRowDepth: {
        fn: () => table_getMaxSubRowDepth(table),
        memoDeps: () => [table.getCoreRowModel()],
      },
    })
    // Lets row selection notice when `table.getRow` was replaced
    ;(table as any)._coreGetRow = table.getRow
  },
}
