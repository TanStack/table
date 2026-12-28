import {
  getCanHavePlaceholderRows,
  getIsPlaceholderRow,
} from '../../core/featureStubs'
import { createValueReader, uniqueValuesKey } from '../../core/rows/rowValue'
import { tableMemo } from '../../utils'
import { getFacetedColumnIds, getFacetedFlatRows } from './facetedValues'
import type { Row } from '../../types/Row'
import type { Table, Table_Internal } from '../../types/Table'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'

/**
 * Creates a memoized faceted unique values helper for faceted filtering.
 *
 * The returned function derives facet data from the table row model and relevant filter state so filter UIs can display available values.
 */
export function createFacetedUniqueValues<
  TFeatures extends TableFeatures,
  TData extends RowData = any,
>(): (
  table: Table<TFeatures, TData>,
  columnId: string,
) => () => Map<any, number> {
  return (_table, columnId) => {
    const table = _table as unknown as Table_Internal<TFeatures, TData>
    return tableMemo({
      feature: 'columnFacetingFeature',
      table,
      fnName: 'table.getFacetedUniqueValues',
      memoDeps: () => [getFacetedFlatRows(table, columnId)],
      fn: (flatRows) => _createFacetedUniqueValues(table, columnId, flatRows),
    })
  }
}

function _createFacetedUniqueValues<
  TFeatures extends TableFeatures,
  TData extends RowData = any,
>(
  table: Table_Internal<TFeatures, TData>,
  columnId: string,
  flatRows: Array<Row<TFeatures, TData>>,
): Map<any, number> {
  const columnIds = getFacetedColumnIds(table, columnId)
  const facetedUniqueValues = new Map<any, number>()
  const countValue = (value: unknown) => {
    facetedUniqueValues.set(value, (facetedUniqueValues.get(value) ?? 0) + 1)
  }

  // Without `getUniqueValues`, a column has one value per row. Reading that
  // directly saves the array that `row.getUniqueValues` would cache.
  const singleValueReaders = columnIds.map((id) => {
    const column = table.getColumn(id)
    return (
      column?.accessorFn &&
      !column.columnDef.getUniqueValues &&
      createValueReader(column)
    )
  })

  const canBePlaceholder = getCanHavePlaceholderRows(table)

  for (let i = 0; i < flatRows.length; i++) {
    const row = flatRows[i]!
    if (canBePlaceholder && getIsPlaceholderRow(row)) continue

    const isCoreRow =
      row.getUniqueValues === (table as any)._coreGetUniqueValues &&
      row.getValue === (table as any)._coreGetValue

    for (let c = 0; c < columnIds.length; c++) {
      const id = columnIds[c]!
      const readValue = isCoreRow && singleValueReaders[c]
      // Another column's `getUniqueValues` can fill this cache during the loop
      if (
        readValue &&
        !(row._valuesCache as Record<symbol, any>)[uniqueValuesKey]?.[id]
      ) {
        countValue(readValue(row))
        continue
      }

      // the declared return type is Array, but rows return undefined for
      // columns without an accessor (e.g. display columns)
      const values = row.getUniqueValues(id) as Array<unknown> | undefined
      if (!values) continue

      for (let j = 0; j < values.length; j++) {
        countValue(values[j])
      }
    }
  }

  return facetedUniqueValues
}
