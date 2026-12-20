import { table_getColumn } from '../../core/columns/coreColumnsFeature.utils'
import {
  autoResetPageIndex,
  getCanGlobalFilter,
  getGlobalFilterFn,
} from '../../core/featureStubs'
import {
  getDefaultColumnOnlyRowModelBuildId,
  isNewDefaultColumnOnlyRowModel,
  markDefaultColumnOnlyRowModel,
} from '../../core/row-models/coreRowModelsFeature.utils'
import { makeObjectMap, tableMemo } from '../../utils'
import { column_getFilterFn } from './columnFilteringFeature.utils'
import { filterRows } from './filterRowsUtils'
import type { RowModel } from '../../core/row-models/coreRowModelsFeature.types'
import type { Row } from '../../types/Row'
import type { Table, Table_Internal } from '../../types/Table'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'
import type {
  ResolvedColumnFilter,
  Row_ColumnFiltering,
} from './columnFilteringFeature.types'

/**
 * Creates a memoized filtered row model factory.
 *
 * The factory reads the relevant table state atoms and options, then returns a row model function used by the table row-model pipeline.
 *
 * Register the filter functions you use with the `filterFns` slot on the
 * `features` option:
 * `tableFeatures({ columnFilteringFeature, filteredRowModel: createFilteredRowModel(), filterFns: { includesString: filterFn_includesString } })`.
 * Importing individual `filterFn_*` functions keeps unused built-ins out of
 * your bundle; filter functions passed directly to the `filterFn` column
 * option need no registration at all.
 */
export function createFilteredRowModel<
  TFeatures extends TableFeatures,
  TData extends RowData = any,
>(): (table: Table<TFeatures, TData>) => () => RowModel<TFeatures, TData> {
  return (_table) => {
    const table = _table as unknown as Table_Internal<TFeatures, TData>
    let hasRun = false
    let previousPreFilteredRowModel: RowModel<TFeatures, TData> | undefined
    let previousColumnFilters: unknown
    let previousGlobalFilter: unknown
    let previousColumns: unknown
    let lastConsumedDefaultOnlyBuildId = 0
    let pendingAutoReset = false

    return tableMemo({
      feature: 'columnFilteringFeature',
      table,
      fnName: 'table.getFilteredRowModel',
      memoDeps: () => [
        table.getPreFilteredRowModel(),
        table.atoms.columnFilters?.get(),
        table.atoms.globalFilter?.get(),
        table.options.columns,
        table.options.defaultColumn,
      ],
      fn: () => {
        const preFilteredRowModel = table.getPreFilteredRowModel()
        const columnFilters = table.atoms.columnFilters?.get()
        const globalFilter = table.atoms.globalFilter?.get()
        const columns = table.options.columns
        const preFilteredDefaultBuildId =
          getDefaultColumnOnlyRowModelBuildId(preFilteredRowModel)
        const hasGlobalFilter =
          globalFilter !== undefined &&
          globalFilter !== null &&
          globalFilter !== ''
        const isFilterActive = Boolean(columnFilters?.length || hasGlobalFilter)
        const nonDefaultChanged =
          !hasRun ||
          (preFilteredRowModel !== previousPreFilteredRowModel &&
            !isNewDefaultColumnOnlyRowModel(
              preFilteredRowModel,
              lastConsumedDefaultOnlyBuildId,
            )) ||
          columnFilters !== previousColumnFilters ||
          globalFilter !== previousGlobalFilter ||
          (isFilterActive && columns !== previousColumns)

        const nextRowModel = _createFilteredRowModel(table)

        previousPreFilteredRowModel = preFilteredRowModel
        previousColumnFilters = columnFilters
        previousGlobalFilter = globalFilter
        previousColumns = columns
        if (
          preFilteredDefaultBuildId !== undefined &&
          preFilteredDefaultBuildId > lastConsumedDefaultOnlyBuildId
        ) {
          lastConsumedDefaultOnlyBuildId = preFilteredDefaultBuildId
        }

        if (hasRun && nonDefaultChanged) {
          pendingAutoReset = true
        } else if (hasRun && nextRowModel !== preFilteredRowModel) {
          markDefaultColumnOnlyRowModel(nextRowModel)
        }
        hasRun = true
        return nextRowModel
      },
      onAfterUpdate: () => {
        if (pendingAutoReset) {
          pendingAutoReset = false
          autoResetPageIndex(table)
        }
      },
    })
  }
}

function _createFilteredRowModel<
  TFeatures extends TableFeatures,
  TData extends RowData = any,
>(table: Table_Internal<TFeatures, TData>): RowModel<TFeatures, TData> {
  const rowModel = table.getPreFilteredRowModel()
  const columnFilters = table.atoms.columnFilters?.get()
  const globalFilter = table.atoms.globalFilter?.get()
  const hasGlobalFilter =
    globalFilter !== undefined && globalFilter !== null && globalFilter !== ''

  if (!rowModel.rows.length || (!columnFilters?.length && !hasGlobalFilter)) {
    const flatRows = rowModel.flatRows as Array<
      Row<TFeatures, TData> & Partial<Row_ColumnFiltering<TFeatures, TData>>
    >
    for (let i = 0; i < flatRows.length; i++) {
      const row = flatRows[i]!
      row.columnFilters = makeObjectMap()
      row.columnFiltersMeta = makeObjectMap()
    }
    return rowModel
  }

  const resolvedColumnFilters: Array<ResolvedColumnFilter<TFeatures, TData>> =
    []
  const resolvedGlobalFilters: Array<ResolvedColumnFilter<TFeatures, TData>> =
    []

  columnFilters?.forEach((columnFilter) => {
    const column = table_getColumn(table, columnFilter.id)

    if (!column) {
      return
    }

    const filterFn = column_getFilterFn(column)

    // A dev warning has already fired in column_getFilterFn; ignore the
    // filter instead of crashing when its filter fn is not registered.
    if (!filterFn) {
      return
    }

    resolvedColumnFilters.push({
      id: columnFilter.id,
      filterFn,
      resolvedValue:
        filterFn.resolveFilterValue?.(columnFilter.value) ?? columnFilter.value,
    })
  })

  const filterableIds = columnFilters?.map((d) => d.id) ?? []

  // A global filter value only exists when globalFilteringFeature is
  // registered, so its global filter fn is resolved only when one is set
  if (hasGlobalFilter) {
    const globalFilterFn = getGlobalFilterFn(table)

    const globallyFilterableColumns = globalFilterFn
      ? table.getAllLeafColumns().filter(getCanGlobalFilter)
      : []

    if (globalFilterFn && globallyFilterableColumns.length) {
      filterableIds.push('__global__')

      globallyFilterableColumns.forEach((column) => {
        resolvedGlobalFilters.push({
          id: column.id,
          filterFn: globalFilterFn,
          resolvedValue:
            globalFilterFn.resolveFilterValue?.(globalFilter) ?? globalFilter,
        })
      })
    }
  }

  // Flag the pre-filtered row model with each filter state
  const flatRows = rowModel.flatRows as Array<
    Row<TFeatures, TData> & Partial<Row_ColumnFiltering<TFeatures, TData>>
  >
  for (let i = 0; i < flatRows.length; i++) {
    const row = flatRows[i]!
    row.columnFilters = makeObjectMap()
    row.columnFiltersMeta = makeObjectMap()

    if (resolvedColumnFilters.length) {
      for (let j = 0; j < resolvedColumnFilters.length; j++) {
        const currentColumnFilter = resolvedColumnFilters[j]!
        const id = currentColumnFilter.id

        // Tag the row with the column filter state
        row.columnFilters[id] = currentColumnFilter.filterFn(
          row,
          id,
          currentColumnFilter.resolvedValue,
          (filterMeta) => {
            if (!row.columnFiltersMeta) {
              row.columnFiltersMeta = makeObjectMap()
            }
            row.columnFiltersMeta[id] = filterMeta
          },
        )
      }
    }

    if (resolvedGlobalFilters.length) {
      for (let j = 0; j < resolvedGlobalFilters.length; j++) {
        const currentGlobalFilter = resolvedGlobalFilters[j]!
        const id = currentGlobalFilter.id
        // Tag the row with the first truthy global filter state
        if (
          currentGlobalFilter.filterFn(
            row,
            id,
            currentGlobalFilter.resolvedValue,
            (filterMeta) => {
              if (!row.columnFiltersMeta) {
                row.columnFiltersMeta = makeObjectMap()
              }
              row.columnFiltersMeta[id] = filterMeta
            },
          )
        ) {
          row.columnFilters.__global__ = true
          break
        }
      }

      if (row.columnFilters.__global__ !== true) {
        row.columnFilters.__global__ = false
      }
    }
  }

  const filterRowsImpl = (
    row: Row<TFeatures, TData> & Row_ColumnFiltering<TFeatures, TData>,
  ) => {
    // Horizontally filter rows through each column
    for (let i = 0; i < filterableIds.length; i++) {
      if (row.columnFilters[filterableIds[i]!] === false) {
        return false
      }
    }
    return true
  }

  // Filter final rows using all of the active filters
  return filterRows(rowModel.rows, filterRowsImpl as any, table)
}
