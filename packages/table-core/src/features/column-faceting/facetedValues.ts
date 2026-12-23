import { getCanGlobalFilter } from '../../core/featureStubs'
import { callMemoOrStaticFn } from '../../utils'
import {
  column_getFacetedRowModel,
  table_getGlobalFacetedRowModel,
} from './columnFacetingFeature.utils'
import type { Row } from '../../types/Row'
import type { Table_Internal } from '../../types/Table'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'

/**
 * The rows whose values a column's (or the global) facets are built from.
 *
 * This is a memo dependency, so it must return the row model's own array.
 */
export function getFacetedFlatRows<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  table: Table_Internal<TFeatures, TData>,
  columnId: string,
): Array<Row<TFeatures, TData>> {
  if (columnId === '__global__') {
    return callMemoOrStaticFn(
      table,
      'getGlobalFacetedRowModel',
      table_getGlobalFacetedRowModel,
    ).flatRows
  }
  const column = table.getColumn(columnId)
  if (!column) return table.getPreFilteredRowModel().flatRows
  return callMemoOrStaticFn(
    column,
    'getFacetedRowModel',
    column_getFacetedRowModel,
    table,
  ).flatRows
}

/**
 * The columns that facet values are read from. The global context aggregates
 * values across every column that participates in global filtering.
 */
export function getFacetedColumnIds<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>, columnId: string): Array<string> {
  return columnId === '__global__'
    ? table
        .getAllLeafColumns()
        .filter(getCanGlobalFilter)
        .map((column) => column.id)
    : [columnId]
}
