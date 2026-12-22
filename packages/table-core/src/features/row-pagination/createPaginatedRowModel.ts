import { expandRowModel } from '../../core/featureStubs'
import { tableMemo } from '../../utils'
import { getDefaultPaginationState } from './rowPaginationFeature.utils'
import type { RowModel } from '../../core/row-models/coreRowModelsFeature.types'
import type { Row } from '../../types/Row'
import type { Table, Table_Internal } from '../../types/Table'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'

/**
 * Creates a memoized paginated row model factory.
 *
 * The factory reads the relevant table state atoms and options, then returns a row model function used by the table row-model pipeline.
 */
export function createPaginatedRowModel<
  TFeatures extends TableFeatures,
  TData extends RowData = any,
>(): (table: Table<TFeatures, TData>) => () => RowModel<TFeatures, TData> {
  return (_table) => {
    const table = _table as unknown as Table_Internal<TFeatures, TData>
    return tableMemo({
      feature: 'rowPaginationFeature',
      table,
      fnName: 'table.getPaginatedRowModel',
      memoDeps: () => [
        table.getPrePaginatedRowModel(),
        table.atoms.pagination?.get(),
        !table.options.paginateExpandedRows
          ? table.atoms.expanded?.get()
          : undefined,
      ],
      fn: () => _createPaginatedRowModel(table),
    })
  }
}

function _createPaginatedRowModel<
  TFeatures extends TableFeatures,
  TData extends RowData = any,
>(table: Table_Internal<TFeatures, TData>): RowModel<TFeatures, TData> {
  const prePaginatedRowModel = table.getPrePaginatedRowModel()
  const pagination = table.atoms.pagination?.get()

  if (!prePaginatedRowModel.rows.length) {
    return prePaginatedRowModel
  }

  const { pageSize, pageIndex } = pagination ?? getDefaultPaginationState()
  const { rows, flatRows, rowsById } = prePaginatedRowModel
  let paginatedRows = rows

  if (pageSize !== Infinity || pageIndex !== 0) {
    const pageStart = pageSize * pageIndex
    const pageEnd = pageStart + pageSize

    paginatedRows = rows.slice(pageStart, pageEnd)
  }

  const paginatedRowModel: RowModel<TFeatures, TData> = {
    rows: paginatedRows,
    flatRows,
    rowsById,
  }
  const pageRowModel = table.options.paginateExpandedRows
    ? paginatedRowModel
    : expandRowModel(table, paginatedRowModel)

  const pageRows = pageRowModel.rows

  // Without sub-rows, the page is already flat unless an id occurs twice. The
  // id lookup finds two rows with the same id. Ascending indexes rule out one
  // row that is listed twice, and only a page in another order needs a Set.
  if (
    pageRows.every((row) => !row.subRows.length && rowsById[row.id] === row) &&
    (pageRows.every((row, i) => !i || row.index > pageRows[i - 1]!.index) ||
      new Set(pageRows).size === pageRows.length)
  ) {
    pageRowModel.flatRows = pageRows.slice()
    return pageRowModel
  }

  pageRowModel.flatRows = []

  // The page rows can contain expanded sub-rows inline alongside their
  // parents, so track seen ids to keep each row unique in flatRows.
  const seenFlatRows = new Set<string>()

  const handleRow = (row: Row<TFeatures, TData>) => {
    if (seenFlatRows.has(row.id)) return
    seenFlatRows.add(row.id)
    pageRowModel.flatRows.push(row)
    if (row.subRows.length) {
      row.subRows.forEach(handleRow)
    }
  }

  pageRows.forEach(handleRow)

  return pageRowModel
}
