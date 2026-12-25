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
import {
  assignLazyRowValueCache,
  uniqueValuesAccessorKey,
  uniqueValuesKey,
} from './rowValue'
import type { TableFeature } from '../../types/TableFeatures'

/**
 * Core feature that creates row APIs for values, cells, and tree traversal.
 */
export const coreRowsFeature: TableFeature = {
  assignRowPrototype: (prototype, table) => {
    assignLazyRowValueCache(prototype, '_uniqueValuesCache', uniqueValuesKey)
    assignLazyRowValueCache(
      prototype,
      '_uniqueValuesAccessorCache',
      uniqueValuesAccessorKey,
    )
    assignPrototypeAPIs('coreRowsFeature', prototype, table, {
      row_getDisplayIndex: {
        fn: row_getDisplayIndex,
      },
      row_getAllCellsByColumnId: {
        fn: row_getAllCellsByColumnId,
        memoDeps: (row) => [row.getAllCells()],
      },
      row_getAllCells: {
        fn: row_getAllCells,
        memoDeps: (row) => [row.table.getAllLeafColumns()],
      },
      row_getLeafRows: {
        fn: row_getLeafRows,
        memoDeps: (row) => [row.subRows],
      },
      row_getParentRow: {
        fn: row_getParentRow,
      },
      row_getParentRows: {
        fn: row_getParentRows,
      },
      row_getUniqueValues: {
        fn: row_getUniqueValues,
      },
      row_getValue: {
        fn: row_getValue,
      },
      row_renderValue: {
        fn: row_renderValue,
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
