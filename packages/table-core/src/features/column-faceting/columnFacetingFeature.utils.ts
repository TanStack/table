import { makeObjectMap } from '../../utils'
import type { RowModel } from '../../core/row-models/coreRowModelsFeature.types'
import type { Column_Internal } from '../../types/Column'
import type { Table_Internal } from '../../types/Table'
import type { TableFeatures } from '../../types/TableFeatures'
import type { CellData, RowData } from '../../types/type-utils'

/**
 * Computes min and max numeric facet values for one column.
 *
 * The configured `facetedMinMaxValues` row-model factory owns the calculation.
 * If no factory is registered, the result is `undefined`.
 *
 * @example
 * ```ts
 * const range = column_getFacetedMinMaxValues(column, table)
 * ```
 */
export function column_getFacetedMinMaxValues<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(
  column: Column_Internal<TFeatures, TData, TValue>,
  table: Table_Internal<TFeatures, TData>,
): [number, number] | undefined {
  const models = (table._rowModels.facetedMinMaxValues ??= makeObjectMap())

  return (models[column.id] ??=
    table.options.features.facetedMinMaxValues?.(table, column.id) ??
    (() => undefined))()
}

/**
 * Computes the row model used to derive one column's facet values.
 *
 * The faceted row model normally applies every other active filter while
 * excluding this column's own filter. If no factory is registered, the
 * pre-filtered row model is returned.
 *
 * @example
 * ```ts
 * const rows = column_getFacetedRowModel(column, table)
 * ```
 */
export function column_getFacetedRowModel<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(
  column: Column_Internal<TFeatures, TData, TValue> | undefined,
  table: Table_Internal<TFeatures, TData>,
): RowModel<TFeatures, TData> {
  const columnId = column?.id ?? ''
  const models = (table._rowModels.facetedRowModels ??= makeObjectMap())

  return (models[columnId] ??=
    table.options.features.facetedRowModel?.(table, columnId) ??
    (() => table.getPreFilteredRowModel()))()
}

/**
 * Computes unique facet values and their occurrence counts for one column.
 *
 * The configured `facetedUniqueValues` row-model factory owns the calculation.
 * If no factory is registered, an empty `Map` is returned.
 *
 * @example
 * ```ts
 * const values = column_getFacetedUniqueValues(column, table)
 * ```
 */
export function column_getFacetedUniqueValues<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(
  column: Column_Internal<TFeatures, TData, TValue>,
  table: Table_Internal<TFeatures, TData>,
): Map<any, number> {
  const models = (table._rowModels.facetedUniqueValues ??= makeObjectMap())

  return (models[column.id] ??=
    table.options.features.facetedUniqueValues?.(table, column.id) ??
    createStableEmptyMapFn())()
}

// The no-factory fallback must return the same Map instance on every read so
// consumers can rely on referential stability, matching the stock factories'
// internally memoized results
function createStableEmptyMapFn(): () => Map<any, number> {
  const emptyMap = new Map<any, number>()
  return () => emptyMap
}

/**
 * Computes min and max numeric facet values for the global filter context.
 *
 * The global context is requested with the internal `__global__` column id. If
 * no factory is registered, the result is `undefined`.
 *
 * @example
 * ```ts
 * const range = table_getGlobalFacetedMinMaxValues(table)
 * ```
 */
export function table_getGlobalFacetedMinMaxValues<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>): undefined | [number, number] {
  return (table._rowModels.globalFacetedMinMaxValues ??=
    table.options.features.facetedMinMaxValues?.(table, '__global__') ??
    (() => undefined))()
}

/**
 * Computes the row model used to derive global facet values.
 *
 * The global context is requested with the internal `__global__` column id. If
 * no faceted row-model factory is registered, the pre-filtered row model is
 * returned.
 *
 * @example
 * ```ts
 * const rows = table_getGlobalFacetedRowModel(table)
 * ```
 */
export function table_getGlobalFacetedRowModel<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>): RowModel<TFeatures, TData> {
  return (table._rowModels.globalFacetedRowModel ??=
    table.options.features.facetedRowModel?.(table, '__global__') ??
    (() => table.getPreFilteredRowModel()))()
}

/**
 * Computes unique values and occurrence counts for the global filter context.
 *
 * The global context is requested with the internal `__global__` column id. If
 * no factory is registered, an empty `Map` is returned.
 *
 * @example
 * ```ts
 * const values = table_getGlobalFacetedUniqueValues(table)
 * ```
 */
export function table_getGlobalFacetedUniqueValues<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>): Map<any, number> {
  return (table._rowModels.globalFacetedUniqueValues ??=
    table.options.features.facetedUniqueValues?.(table, '__global__') ??
    createStableEmptyMapFn())()
}
