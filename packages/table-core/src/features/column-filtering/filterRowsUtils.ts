import { constructRow } from '../../core/rows/constructRow'
import { makeObjectMap } from '../../utils'
import {
  createFilterFlagsPredicate,
  shareRowFilterResults,
} from './rowFilterResults'
import type { RowModel } from '../../core/row-models/coreRowModelsFeature.types'
import type { Row } from '../../types/Row'
import type { Table_Internal } from '../../types/Table'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'
import type { RowFilterResults } from './rowFilterResults'

/**
 * Filters a row model with the supplied row predicate.
 *
 * The helper supports both filtering from leaf rows upward and filtering parents before descendants, depending on table options.
 * Skips cloning dropped rows when filtering from leaf rows.
 */
export function filterRows<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  rows: Array<Row<TFeatures, TData>>,
  filterRowImpl: (row: Row<TFeatures, TData>) => any,
  table: Table_Internal<TFeatures, TData>,
): RowModel<TFeatures, TData> {
  const flatRows: Array<Row<TFeatures, TData>> = []
  const rowsById = makeObjectMap<Row<TFeatures, TData>>()
  const maxDepth = table.options.maxLeafRowFilterDepth ?? 100
  const fromLeafs = table.options.filterFromLeafRows

  const indexSubtree = (subRows: Array<Row<TFeatures, TData>>): void => {
    for (let i = 0; i < subRows.length; i++) {
      const subRow = subRows[i]!
      flatRows.push(subRow)
      rowsById[subRow.id] = subRow
      if (subRow.subRows.length) indexSubtree(subRow.subRows)
    }
  }

  const visit = (
    list: Array<Row<TFeatures, TData>>,
    depth = 0,
  ): Array<Row<TFeatures, TData>> => {
    const kept: Array<Row<TFeatures, TData>> = []

    for (let i = 0; i < list.length; i++) {
      const row = list[i]!
      const descend = row.subRows.length > 0 && depth < maxDepth
      if (!fromLeafs && !filterRowImpl(row)) continue

      let children: Array<Row<TFeatures, TData>> | undefined
      if (fromLeafs) {
        if (descend) children = visit(row.subRows, depth + 1)
        if (!children?.length && !filterRowImpl(row)) continue
      }

      let result = row
      if (fromLeafs || descend) {
        result = constructRow(
          table,
          row.id,
          row.original,
          row.index,
          row.depth,
          undefined,
          row.parentId,
        )
        shareRowFilterResults(
          result as unknown as RowFilterResults,
          row as unknown as RowFilterResults,
        )
      }

      if (fromLeafs) {
        result.subRows = children ?? row.subRows
      } else {
        flatRows.push(result)
        rowsById[result.id] = result
        if (descend) result.subRows = visit(row.subRows, depth + 1)
        else if (row.subRows.length) indexSubtree(row.subRows)
      }

      kept.push(result)
    }

    return kept
  }

  const filtered = visit(rows)
  if (fromLeafs) indexSubtree(filtered)
  return { rows: filtered, flatRows, rowsById }
}

/**
 * Filters a row model down to the rows that none of the given filters flagged
 * `false`.
 */
export function filterRowsByFlags<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  rows: Array<Row<TFeatures, TData>>,
  filterIds: Array<string>,
  table: Table_Internal<TFeatures, TData>,
): RowModel<TFeatures, TData> {
  return filterRows(
    rows,
    createFilterFlagsPredicate(filterIds) as unknown as (
      row: Row<TFeatures, TData>,
    ) => boolean,
    table,
  )
}
