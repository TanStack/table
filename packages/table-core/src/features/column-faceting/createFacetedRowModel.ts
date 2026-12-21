import { tableMemo } from '../../utils'
import { filterRowsByFlags } from '../column-filtering/filterRowsUtils'
import type { RowModel } from '../../core/row-models/coreRowModelsFeature.types'
import type { Table, Table_Internal } from '../../types/Table'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'
import type { ColumnFiltersState } from '../column-filtering/columnFilteringFeature.types'

/**
 * Creates a memoized faceted row model factory.
 *
 * The factory reads the relevant table state atoms and options, then returns a row model function used by the table row-model pipeline.
 */
export function createFacetedRowModel<
  TFeatures extends TableFeatures,
  TData extends RowData = any,
>(): (
  table: Table<TFeatures, TData>,
  columnId: string,
) => () => RowModel<TFeatures, TData> {
  return (_table, columnId) => {
    const table = _table as unknown as Table_Internal<TFeatures, TData>
    return tableMemo({
      feature: 'columnFacetingFeature',
      table,
      fnName: 'createFacetedRowModel',
      memoDeps: () => [
        table.getPreFilteredRowModel(),
        table.atoms.columnFilters?.get(),
        table.atoms.globalFilter?.get(),
        table.getFilteredRowModel(),
      ],
      fn: (preRowModel, columnFilters, globalFilter, filteredRowModel) =>
        _createFacetedRowModel(
          table,
          columnId,
          preRowModel,
          filteredRowModel,
          columnFilters,
          globalFilter,
        ),
    })
  }
}

function _createFacetedRowModel<
  TFeatures extends TableFeatures,
  TData extends RowData = any,
>(
  table: Table_Internal<TFeatures, TData>,
  columnId: string,
  preRowModel: RowModel<TFeatures, TData>,
  filteredRowModel: RowModel<TFeatures, TData>,
  columnFilters?: ColumnFiltersState,
  globalFilter?: any,
) {
  const hasGlobalFilter =
    globalFilter !== undefined && globalFilter !== null && globalFilter !== ''

  if (
    !preRowModel.rows.length ||
    (!columnFilters?.length && !hasGlobalFilter)
  ) {
    return preRowModel
  }

  const filterableIds: Array<string> = []
  if (columnFilters) {
    for (let i = 0; i < columnFilters.length; i++) {
      const id = columnFilters[i]!.id
      if (id !== columnId) filterableIds.push(id)
    }
  }
  // The global context excludes the global filter itself, mirroring how a
  // column's faceted model excludes that column's own filter
  if (hasGlobalFilter && columnId !== '__global__') {
    filterableIds.push('__global__')
  }

  if (!filterableIds.length) return preRowModel

  const allFilters =
    filterableIds.length ===
    (columnFilters?.length ?? 0) + Number(hasGlobalFilter)
  const clean = (table as any)._filteredClean as
    | [{ dirty: boolean }, object]
    | undefined
  if (
    allFilters &&
    !table.options.manualFiltering &&
    clean &&
    !clean[0].dirty &&
    clean[1] === filteredRowModel
  ) {
    return filteredRowModel
  }

  return filterRowsByFlags(preRowModel.rows, filterableIds, table)
}
