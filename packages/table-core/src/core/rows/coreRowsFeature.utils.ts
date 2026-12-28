import { flattenBy, hasOwn, makeObjectMap } from '../../utils'
import { constructCell } from '../cells/constructCell'
import { expandRowModel } from '../featureStubs'
import { getAccessorIdentities, getAccessorIdentity } from './rowValue'
import type { Cell } from '../../types/Cell'
import type { Row } from '../../types/Row'
import type { Table_Internal } from '../../types/Table'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'

/**
 * Returns this row's zero-based position in the current pre-pagination row
 * model. Rows outside that model return `-1`.
 */
export function row_getDisplayIndex<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>) {
  const rows = row.table.getRowsInDisplayOrder()
  const displayIndex = row._displayIndexCache

  return rows[displayIndex] === row ? displayIndex : -1
}

/**
 * Returns the rows in the current display order after assigning their
 * zero-based display indexes.
 *
 * When expanded rows bypass pagination, expanded descendants are inserted into
 * the returned order even though they are absent from the pre-pagination row
 * model.
 */
export function table_getRowsInDisplayOrder<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>) {
  const rowModel = table.getPrePaginatedRowModel()

  // With `paginateExpandedRows: false`, expanded sub-rows are not in the
  // pre-paginated rows; they display inline below their parents.
  const rows =
    table.options.paginateExpandedRows === false
      ? expandRowModel(table, rowModel).rows
      : rowModel.rows

  for (let i = 0; i < rows.length; i++) {
    rows[i]!._displayIndexCache = i
  }

  return rows
}

/**
 * Reads and caches this row's value for a column.
 *
 * The value is produced by the column accessor. Missing columns or display
 * columns without an accessor return `undefined`. The cached value is only
 * reused while the column's accessor function is unchanged; replacing the
 * column definitions with a new accessor invalidates the cache.
 *
 * @example
 * ```ts
 * const firstName = row_getValue(row, 'firstName')
 * ```
 */
export function row_getValue<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>, columnId: string) {
  const cache = row._valuesCache

  // Rows are rebuilt when `data` changes, but column definitions can be
  // replaced independently. Compare the accessor identity so a value cached
  // under a previous accessor is recomputed instead of served stale. An
  // entry with no recorded accessor was written directly to the cache
  // (editing UIs do this), so it is honored as-is.
  if (hasOwn(cache, columnId)) {
    const recorded = row._accessorFnsCache[columnId]
    if (
      recorded === undefined
        ? !hasOwn(row._accessorFnsCache, columnId)
        : recorded === getAccessorIdentities(row.table)[columnId]
    ) {
      return cache[columnId]
    }
  }

  const column = row.table.getColumn(columnId)

  if (!column?.accessorFn) {
    return undefined
  }

  const accessorIdentity = getAccessorIdentity(column)

  // Evaluate the accessor before touching either cache entry: if it throws,
  // both entries keep their previous state so a later call retries the
  // accessor instead of serving a stale value.
  const value = column.accessorFn(row.original, row.index)
  row._accessorFnsCache[columnId] = accessorIdentity
  cache[columnId] = value

  // Read it back, because a reactive row returns its own version of an object
  return cache[columnId]
}

/**
 * Reads and caches the values used by faceting/grouping for a column.
 *
 * If the column defines `getUniqueValues`, that result is used. Otherwise the
 * row's accessor value is wrapped in a single-item array.
 *
 * @example
 * ```ts
 * const values = row_getUniqueValues(row, 'tags')
 * ```
 */
export function row_getUniqueValues<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>, columnId: string) {
  const column = row.table.getColumn(columnId)

  if (!column?.accessorFn) {
    return undefined
  }

  const cache = row._uniqueValuesCache
  const accessorCache = row._uniqueValuesAccessorCache
  const { getUniqueValues } = column.columnDef
  const accessorIdentity = getAccessorIdentity(column)
  const recorded = accessorCache[columnId] as
    | readonly [unknown, unknown]
    | undefined

  // The cached entry is only reused while the accessor and the
  // `getUniqueValues` function that produced it are unchanged, matching
  // the invalidation in `row_getValue`. Otherwise faceting would keep
  // reading values from a replaced accessor. An entry with no recorded
  // identities was written directly to the cache, so it is honored as-is.
  if (
    hasOwn(cache, columnId) &&
    (recorded === undefined ||
      (recorded[0] === accessorIdentity && recorded[1] === getUniqueValues))
  ) {
    return cache[columnId]
  }

  // Evaluate before touching either cache entry, so a throw leaves the
  // previous state in place and a later call retries.
  // Called as a method so a `getUniqueValues` using `this` sees the def.
  const values = getUniqueValues
    ? column.columnDef.getUniqueValues!(row.original, row.index)
    : [row.getValue(columnId)]
  accessorCache[columnId] = [accessorIdentity, getUniqueValues]
  cache[columnId] = values

  return cache[columnId]
}

/**
 * Returns a renderable row value for a column.
 *
 * If the accessor value is nullish, the table's `renderFallbackValue` is used
 * instead.
 *
 * @example
 * ```ts
 * const value = row_renderValue(row, 'firstName')
 * ```
 */
export function row_renderValue<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>, columnId: string) {
  return row.getValue(columnId) ?? row.table.options.renderFallbackValue
}

/**
 * Flattens this row's descendant tree into leaf rows.
 *
 * The row itself is not included; only nested `subRows` are walked.
 *
 * @example
 * ```ts
 * const descendants = row_getLeafRows(row)
 * ```
 */
export function row_getLeafRows<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>): Array<Row<TFeatures, TData>> {
  return flattenBy(row.subRows, (d) => d.subRows)
}

/**
 * Returns the deepest structural row depth in the core row model.
 * Root rows are depth `0`, their direct sub-rows are depth `1`, and so on.
 */
export function table_getMaxSubRowDepth<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>): number {
  const rows = table.getCoreRowModel().flatRows
  let maxDepth = 0

  for (let i = 0; i < rows.length; i++) {
    maxDepth = Math.max(maxDepth, rows[i]!.depth)
  }

  return maxDepth
}

/**
 * Looks up this row's direct parent, if it has one.
 *
 * Parent lookup prefers the core row model for structural parents, then falls
 * back to the pre-pagination row model for generated parent rows.
 *
 * @example
 * ```ts
 * const parent = row_getParentRow(row)
 * ```
 */
export function row_getParentRow<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>) {
  if (!row.parentId) {
    return undefined
  }

  return (
    row.table.getCoreRowModel().rowsById[row.parentId] ??
    row.table.getRow(row.parentId, true)
  )
}

/**
 * Collects this row's ancestor chain from root to direct parent.
 *
 * The current row is not included. Rows without a parent return an empty array.
 *
 * @example
 * ```ts
 * const ancestors = row_getParentRows(row)
 * ```
 */
export function row_getParentRows<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>) {
  const parentRows: Array<Row<TFeatures, TData>> = []
  let currentRow = row
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  while (true) {
    const parentRow = currentRow.getParentRow()
    if (!parentRow) break
    parentRows.push(parentRow)
    currentRow = parentRow
  }
  return parentRows.reverse()
}

/**
 * Constructs one cell for each leaf column in this row.
 *
 * The result follows `table.getAllLeafColumns()` order and includes hidden
 * columns; visibility-specific APIs filter this list later.
 *
 * @example
 * ```ts
 * const cells = row_getAllCells(row)
 * ```
 */
export function row_getAllCells<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>): Array<Cell<TFeatures, TData, unknown>> {
  const columns = row.table.getAllLeafColumns()
  // WeakMap so cells keyed by replaced column instances can be collected;
  // rows are memoized on data only and outlive column generations
  let cache = row._cellsCache
  if (!cache) {
    cache = row._cellsCache = new WeakMap()
  }
  const cells: Array<Cell<TFeatures, TData, unknown>> = new Array(
    columns.length,
  )
  for (let i = 0; i < columns.length; i++) {
    const column = columns[i]!
    let cell = cache.get(column)
    if (!cell) {
      cell = constructCell(column, row, row.table)
      cache.set(column, cell)
    }
    cells[i] = cell
  }
  return cells
}

/**
 * Builds a lookup map of this row's cells keyed by column id.
 *
 * This is the static implementation behind `row.getAllCellsByColumnId()`.
 *
 * @example
 * ```ts
 * const cellsById = row_getAllCellsByColumnId(row)
 * ```
 */
export function row_getAllCellsByColumnId<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>) {
  const result = makeObjectMap<Cell<TFeatures, TData, unknown>>()
  const cells = row.getAllCells()
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i]!
    result[cell.column.id] = cell
  }
  return result
}

/**
 * Resolves the stable id for a row.
 *
 * `options.getRowId` wins when provided. Otherwise root rows use their index
 * and child rows append their index to the parent id, such as `0.2`.
 *
 * @example
 * ```ts
 * const id = table_getRowId(originalRow, table, index, parentRow)
 * ```
 */
export function table_getRowId<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  originalRow: TData,
  table: Table_Internal<TFeatures, TData>,
  index: number,
  parent?: Row<TFeatures, TData>,
) {
  return (
    table.options.getRowId?.(originalRow, index, parent) ??
    (parent ? `${parent.id}.${index}` : String(index))
  )
}

/**
 * Looks up a row by id from the current or full row model.
 *
 * By default this searches `table.getRowModel()`. Passing `searchAll` searches
 * the pre-pagination model first, then falls back to the core model.
 *
 * @example
 * ```ts
 * const row = table_getRow(table, rowId, true)
 * ```
 */
export function table_getRow<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  table: Table_Internal<TFeatures, TData>,
  rowId: string,
  searchAll?: boolean,
): Row<TFeatures, TData> {
  // TODO - simplify this across different row models
  let row = (searchAll ? table.getPrePaginatedRowModel() : table.getRowModel())
    .rowsById[rowId]

  if (!row) {
    row = table.getCoreRowModel().rowsById[rowId]
    if (!row) {
      if (process.env.NODE_ENV === 'development') {
        throw new Error(`getRow could not find row with ID: ${rowId}`)
      }
      throw new Error()
    }
  }

  return row
}
