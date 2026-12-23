import { placeholderRowIdPrefix } from '../../core/featureStubs'
import { constructRow } from '../../core/rows/constructRow'
import { createRowValueCache } from '../../core/rows/rowValue'
import { makeObjectMap, tableMemo } from '../../utils'
import type { RowModel } from '../../core/row-models/coreRowModelsFeature.types'
import type { Row } from '../../types/Row'
import type { Table_Internal } from '../../types/Table'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'
import type {
  MissingRowRangesOptions,
  SparseRowRange,
} from './sparseRowsFeature.types'

const emptySubRows: ReadonlyArray<never> = /* @__PURE__ */ Object.freeze([])

function getSparseRowCount<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>): number {
  const { data, rowCount } = table.options

  return rowCount !== undefined && rowCount >= 0 && rowCount < Infinity
    ? Math.floor(rowCount)
    : data.length
}

function accessSubRows<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  flatRows: Array<Row<TFeatures, TData>>,
  parentRow: Row<TFeatures, TData>,
): void {
  const originalSubRows = table.options.getSubRows!(
    parentRow.original,
    parentRow.index,
  )
  parentRow.originalSubRows = originalSubRows

  if (!originalSubRows) return

  for (let i = 0; i < originalSubRows.length; i++) {
    const originalRow = originalSubRows[i]!
    const row = constructRow(
      table,
      table.getRowId(originalRow, i, parentRow),
      originalRow,
      i,
      parentRow.depth + 1,
      undefined,
      parentRow.id,
    )

    flatRows.push(row)
    parentRow.subRows.push(row)
    accessSubRows(table, flatRows, row)
  }
}

/**
 * Creates a row model that builds `rowsById` when it is first read. Building it
 * is most of the work when `data` changes, and a table without client-side row
 * models does not need it to render.
 */
function createLazyRowModel<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  rows: Array<Row<TFeatures, TData>>,
  flatRows: Array<Row<TFeatures, TData>>,
): RowModel<TFeatures, TData> {
  let rowsById: Record<string, Row<TFeatures, TData>> | undefined

  return {
    rows,
    flatRows,
    get rowsById() {
      if (!rowsById) {
        rowsById = makeObjectMap<Row<TFeatures, TData>>()
        for (let i = 0; i < flatRows.length; i++) {
          rowsById[flatRows[i]!.id] = flatRows[i]!
        }
      }
      return rowsById
    },
  }
}

/**
 * Creates the memoized core row model for a table with sparse rows.
 *
 * It does not run the `autoReset*` behaviors when `data` changes, because a
 * change usually means that more rows are loaded, not that the rows are new.
 */
export function table_createSparseRowModel<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>): () => RowModel<TFeatures, TData> {
  // A placeholder row never stores a value, so all of them share one empty
  // cache to save memory.
  const placeholderValuesCache = createRowValueCache()
  let previousRows: Array<Row<TFeatures, TData>> = []
  let hasWarnedClientRowModels = false
  let hasWarnedReservedId = false
  let lastWarnedDuplicateId: string | undefined

  return tableMemo({
    feature: 'sparseRowsFeature',
    table,
    fnName: 'table.getCoreRowModel',
    memoDeps: () => [table.options.data, getSparseRowCount(table)],
    fn: (data, rowCount) => {
      const { getSubRows } = table.options
      const rows: Array<Row<TFeatures, TData>> = []
      let flatRows: Array<Row<TFeatures, TData>> = []
      let hasPlaceholderRow = false

      for (let i = 0; i < rowCount; i++) {
        const originalRow = data[i]
        let row: Row<TFeatures, TData>

        if (originalRow === undefined) {
          hasPlaceholderRow = true
          const previousRow = previousRows[i]

          if (previousRow?.index === i && row_getIsPlaceholder(previousRow)) {
            row = previousRow
            // Client-side grouping and filtering write to rows, and this row is
            // used again.
            row.depth = 0
            row.parentId = undefined
            if ((row as any)._filterResults) {
              ;(row as any)._filterResults = undefined
            }
          } else {
            row = constructRow(
              table,
              placeholderRowIdPrefix + i,
              undefined as unknown as TData,
              i,
              0,
              emptySubRows as unknown as Array<Row<TFeatures, TData>>,
            )
            row._valuesCache = placeholderValuesCache
          }
        } else {
          row = constructRow(
            table,
            table.getRowId(originalRow, i),
            originalRow,
            i,
            0,
          )
        }

        rows.push(row)

        if (getSubRows) {
          flatRows.push(row)
          if (originalRow !== undefined) accessSubRows(table, flatRows, row)
        }
      }

      if (!getSubRows) flatRows = rows.slice()
      previousRows = rows

      if (process.env.NODE_ENV === 'development') {
        const { features, manualFiltering, manualGrouping, manualSorting } =
          table.options
        const seenIds = new Set<string>()
        let duplicateId: string | undefined
        let reservedId: string | undefined

        for (const row of flatRows) {
          if (row_getIsPlaceholder(row)) continue
          if (row.id.startsWith(placeholderRowIdPrefix)) {
            reservedId ??= row.id
          } else if (row.depth === 0 && seenIds.has(row.id)) {
            duplicateId ??= row.id
          }
          seenIds.add(row.id)
        }

        if (
          hasPlaceholderRow &&
          !hasWarnedClientRowModels &&
          ((features.filteredRowModel && !manualFiltering) ||
            (features.groupedRowModel && !manualGrouping) ||
            (features.sortedRowModel && !manualSorting))
        ) {
          hasWarnedClientRowModels = true
          console.warn(
            'sparseRowsFeature: a client-side filtered, grouped, or sorted row model only sees the rows that are loaded, so its result is wrong. Filter, group, and sort on the server and set manualFiltering, manualGrouping, and manualSorting.',
          )
        }

        if (reservedId !== undefined && !hasWarnedReservedId) {
          hasWarnedReservedId = true
          console.warn(
            `sparseRowsFeature: getRowId returned '${reservedId}' for a loaded row. Row ids that start with '${placeholderRowIdPrefix}' are reserved for placeholder rows, so the table can mistake this row for a placeholder row. Return a different id.`,
          )
        }

        if (
          duplicateId !== undefined &&
          duplicateId !== lastWarnedDuplicateId
        ) {
          console.warn(
            `sparseRowsFeature: getRowId returned '${duplicateId}' for more than one loaded row. The loaded ranges probably overlap because rows were added or removed on the server between two requests.`,
          )
        }
        lastWarnedDuplicateId = duplicateId
      }

      return createLazyRowModel(rows, flatRows)
    },
  })
}

/**
 * Returns the ranges between `startIndex` and `endIndex` (both included) that
 * `data` has no rows for.
 *
 * With `blockSize`, the result has one range for each block that has a missing
 * row in the requested range. A block range can be larger than the requested
 * range, but it never goes past the last row.
 *
 * @example
 * ```ts
 * table_getMissingRowRanges(table, { startIndex: 120, endIndex: 160, blockSize: 50 })
 * // [{ startIndex: 100, endIndex: 149 }, { startIndex: 150, endIndex: 199 }]
 * ```
 */
export function table_getMissingRowRanges<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  table: Table_Internal<TFeatures, TData>,
  { startIndex, endIndex, blockSize }: MissingRowRangesOptions,
): Array<SparseRowRange> {
  const data = table.options.data
  const lastIndex = getSparseRowCount(table) - 1
  const first = Math.max(0, Math.ceil(startIndex))
  const last = Math.min(lastIndex, Math.floor(endIndex))
  const size =
    blockSize !== undefined && blockSize >= 1 && blockSize < Infinity
      ? Math.floor(blockSize)
      : 0
  const ranges: Array<SparseRowRange> = []

  for (let i = first; i <= last; i++) {
    if (data[i] !== undefined) continue

    let rangeStart = i
    let rangeEnd = i

    if (size) {
      rangeStart = i - (i % size)
      rangeEnd = Math.min(rangeStart + size - 1, lastIndex)
    } else {
      while (rangeEnd < last && data[rangeEnd + 1] === undefined) rangeEnd++
    }

    ranges.push({ startIndex: rangeStart, endIndex: rangeEnd })
    i = rangeEnd
  }

  return ranges
}

/**
 * Returns the row at the index that a placeholder row id holds. The id of a
 * placeholder row still finds its row after the row is loaded and has the id
 * from `getRowId`. Returns `undefined` for all other ids.
 */
export function table_getRowByPlaceholderId<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  table: Table_Internal<TFeatures, TData>,
  rowId: string,
): Row<TFeatures, TData> | undefined {
  if (!rowId.startsWith(placeholderRowIdPrefix)) return undefined

  const indexText = rowId.slice(placeholderRowIdPrefix.length)
  const index = Number(indexText)

  return String(index) === indexText
    ? table.getCoreRowModel().rows[index]
    : undefined
}

/**
 * Checks whether a row stands in for a row that is not loaded. `data` has no
 * row for an index when the entry is a hole or `undefined`.
 */
export function row_getIsPlaceholder<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>): boolean {
  return (row.original as TData | undefined) === undefined
}
