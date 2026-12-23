import { table_getColumn } from '../../core/columns/coreColumnsFeature.utils'
import {
  autoResetExpanded,
  autoResetPageIndex,
  getAggregateColumnValue,
} from '../../core/featureStubs'
import { constructRow } from '../../core/rows/constructRow'
import {
  createRowValueCache,
  createValueReader,
} from '../../core/rows/rowValue'
import { hasOwn, makeObjectMap, tableMemo } from '../../utils'
import { normalizeUniqueAggregationRows } from '../row-aggregation/rowAggregationFeature.utils'
import type { RowModel } from '../../core/row-models/coreRowModelsFeature.types'
import type { Column, Column_Internal } from '../../types/Column'
import type { Row } from '../../types/Row'
import type { Table, Table_Internal } from '../../types/Table'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'
import type { Row_RowAggregation } from '../row-aggregation/rowAggregationFeature.types'
import type { Row_ColumnGrouping } from './columnGroupingFeature.types'

/**
 * Creates a memoized grouped row model factory.
 *
 * The factory reads the relevant table state atoms and options, then returns a row model function used by the table row-model pipeline.
 *
 * When rowAggregationFeature is also registered, grouped rows use its shared
 * executor for non-group values. Grouping remains useful without aggregation.
 */
export function createGroupedRowModel<
  TFeatures extends TableFeatures,
  TData extends RowData = any,
>(): (table: Table<TFeatures, TData>) => () => RowModel<TFeatures, TData> {
  return (_table) => {
    const table = _table as unknown as Table_Internal<TFeatures, TData>
    let hasAutoResetDependencies = false
    let previousGrouping: unknown
    let previousPreGroupedRowModel: RowModel<TFeatures, TData> | undefined

    return tableMemo({
      feature: 'columnGroupingFeature',
      table,
      fnName: 'table.getGroupedRowModel',
      memoDeps: () => [
        table.atoms.grouping?.get(),
        table.getPreGroupedRowModel(),
        table.options.columns,
      ],
      fn: () => _createGroupedRowModel(table),
      onAfterUpdate: () => {
        const grouping = table.atoms.grouping?.get()
        const preGroupedRowModel = table.getPreGroupedRowModel()
        // The first computation is not a change; auto-resets fire only once
        // a previously observed grouping or pre-grouped row model differs.
        const rowInputsChanged =
          hasAutoResetDependencies &&
          (grouping !== previousGrouping ||
            preGroupedRowModel !== previousPreGroupedRowModel)

        previousGrouping = grouping
        previousPreGroupedRowModel = preGroupedRowModel
        hasAutoResetDependencies = true

        // Column definitions participate in grouped-row computation (for
        // grouping and aggregation metadata), but changing only their
        // reference does not change which rows belong on the current page or
        // which group ids are expanded.
        if (rowInputsChanged) {
          autoResetExpanded(table)
          autoResetPageIndex(table)
        }
      },
    })
  }
}

function _createGroupedRowModel<
  TFeatures extends TableFeatures,
  TData extends RowData = any,
>(table: Table_Internal<TFeatures, TData>): RowModel<TFeatures, TData> {
  const rowModel = table.getPreGroupedRowModel()
  const grouping = table.atoms.grouping?.get()

  // Filter the grouping list down to columns that exist
  const existingGrouping = rowModel.rows.length
    ? (grouping ?? []).filter((columnId) => table_getColumn(table, columnId))
    : []
  const willGroupRows = existingGrouping.length > 0

  // A previous grouped pass rewrote depth/parentId on these shared row objects,
  // and filtering can copy rows together with their rewritten values. Restore
  // the natural tree when nothing is grouped. Otherwise, grouping sets both
  // values on every pre-grouped row, so restore only the removed core rows. Do
  // it before grouping, because a custom row model can keep a sub row of a
  // removed row, and that sub row must end with its new group parent.
  const coreRowModel = table.getCoreRowModel()
  const isCoreRowModel = rowModel === coreRowModel
  // Flat pairs: a core row, then its copy in the pre-grouped model
  let copiedRows: Array<Row<TFeatures, TData>> | undefined
  if (!willGroupRows) {
    if (!isCoreRowModel) {
      resetRowRelationships(coreRowModel.rows, 0, undefined)
    }
    resetRowRelationships(rowModel.rows, 0, undefined)
  } else if (!isCoreRowModel) {
    const { rows } = rowModel
    const coreRows = coreRowModel.rows
    let next = 0
    for (let i = 0; i < coreRows.length; i++) {
      const coreRow = coreRows[i]!
      const row = rows[next]
      if (row === coreRow) {
        next++
      } else if (row && row.index === i && row.id === coreRow.id) {
        ;(copiedRows ??= []).push(coreRow, row)
        next++
      } else {
        resetRowRelationships([coreRow], 0, undefined)
      }
    }
    // Rows are left over only when a custom row model moved or renumbered them
    for (; next < rows.length; next++) {
      const row = rows[next]!
      const coreRow = coreRowModel.rowsById[row.id]
      if (coreRow && coreRow !== row) {
        ;(copiedRows ??= []).push(coreRow, row)
      }
    }
  }

  if (!rowModel.rows.length || !grouping?.length) {
    return rowModel
  }

  const groupedFlatRows: Array<Row<TFeatures, TData>> = []
  const groupedRowsById = makeObjectMap<Row<TFeatures, TData>>()

  // Numeric keys enumerate in ascending order regardless of insertion order.
  // Add consecutive rows while partitioning. Replay other ids in traversal
  // order to preserve named key order and last-write-wins for duplicate ids.
  let indexed = true

  const aggregate = getAggregateColumnValue(table)

  // Copy the original tree below a group, preserving separate arrays for
  // subRows and the rows exposed to the aggregation context.
  const appendRows = (
    rows: Array<Row<TFeatures, TData>>,
    depth: number,
    parentId?: string,
    leaves?: Array<Row<TFeatures, TData>>,
  ): Array<Row<TFeatures, TData>> => {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!
      row.depth = depth
      if (parentId !== undefined) row.parentId = parentId
      groupedFlatRows.push(row)
      groupedRowsById[row.id] = row
      if (row.subRows.length) {
        row.subRows = appendRows(row.subRows, depth + 1, row.id, leaves)
      } else {
        leaves?.push(row)
      }
    }
    return rows.slice()
  }

  const groupUpRecursively = (
    rows: Array<Row<TFeatures, TData>>,
    depth = 0,
    parentId?: string,
  ): Array<Row<TFeatures, TData>> => {
    const columnId = existingGrouping[depth]
    if (columnId === undefined) return appendRows(rows, depth)

    const last = depth + 1 === existingGrouping.length
    const getKey = createGroupingReader(table_getColumn(table, columnId)!)
    const groups = new Map<
      string,
      { id: string; rows: Array<Row<TFeatures, TData>>; hasSubRows: boolean }
    >()

    const sourceIndex = rowModel.rowsById
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!
      if (!depth && indexed) {
        if (sourceIndex[i] === row) groupedRowsById[i] = row
        else indexed = false
      }
      const key = `${getKey(row)}`
      let group = groups.get(key)
      if (!group) {
        const id = `${columnId}:${key}`
        group = {
          id: parentId ? `${parentId}>${id}` : id,
          rows: [row],
          hasSubRows: false,
        }
        groups.set(key, group)
      } else {
        group.rows.push(row)
      }
      if (row.subRows.length) {
        group.hasSubRows = true
        indexed = false
      }
    }

    // The callbacks at this level are done, so relationships can change.
    const aggregatedGroupedRows: Array<Row<TFeatures, TData>> = []
    for (const [
      groupingValue,
      { id, rows: groupedRows, hasSubRows },
    ] of groups) {
      // Reserve this group's position before its descendants are built.
      const flatIndex = groupedFlatRows.length
      groupedFlatRows.push(undefined as unknown as Row<TFeatures, TData>)

      let leafRows: ReadonlyArray<Row<TFeatures, TData>> = groupedRows
      let subRows: Array<Row<TFeatures, TData>>
      if (!last) {
        subRows = groupUpRecursively(groupedRows, depth + 1, id)
        // Higher groups need leaves in input order, independent of the
        // ordering of the child groups.
        if (hasSubRows) {
          leafRows = normalizeUniqueAggregationRows(groupedRows, Infinity)
        }
      } else if (indexed) {
        subRows = groupedRows.slice()
        for (let i = 0; i < groupedRows.length; i++) {
          const row = groupedRows[i]!
          row.depth = depth + 1
          row.parentId = id
          groupedFlatRows.push(row)
        }
      } else {
        const leaves: Array<Row<TFeatures, TData>> | undefined = hasSubRows
          ? []
          : undefined
        subRows = appendRows(groupedRows, depth + 1, id, leaves)
        if (leaves) leafRows = leaves
      }

      const row = constructRow(
        table,
        id,
        leafRows[0]!.original,
        aggregatedGroupedRows.length,
        depth,
        undefined,
        parentId,
      ) as Row<TFeatures, TData> &
        Partial<Row_ColumnGrouping> &
        Row_RowAggregation & { leafRows: ReadonlyArray<Row<TFeatures, TData>> }

      row.groupingColumnId = columnId
      row.groupingValue = groupingValue
      row.subRows = subRows
      row.leafRows = leafRows
      row.getValue = <TValue>(colId: string): TValue => {
        const groupingIndex = existingGrouping.indexOf(colId)

        // The active grouping column and ancestor grouping columns expose
        // their inherited grouping values. Columns grouped at deeper
        // levels are still eligible for aggregation here.
        if (groupingIndex !== -1 && groupingIndex <= depth) {
          if (hasOwn(row._valuesCache, colId)) {
            return row._valuesCache[colId] as TValue
          }

          if (groupedRows[0]) {
            row._valuesCache[colId] =
              groupedRows[0].getValue(colId) ?? undefined
          }

          return row._valuesCache[colId] as TValue
        }

        const aggregationCache = row._aggregationValuesCache
        if (aggregationCache && hasOwn(aggregationCache, colId)) {
          return aggregationCache[colId] as TValue
        }

        // rowAggregationFeature provides the executor, so grouping
        // without aggregation never bundles it
        const column = table.getColumn(colId) as any
        if (!aggregate || typeof column.getAggregationFns !== 'function') {
          return undefined as TValue
        }

        const cache = (row._aggregationValuesCache ??= createRowValueCache())
        cache[colId] = aggregate({
          subRows,
          column,
          groupingRow: row,
          rows: groupedRows,
          uniqueRows: true,
        })
        return cache[colId] as TValue
      }

      groupedFlatRows[flatIndex] = row
      groupedRowsById[id] = row

      aggregatedGroupedRows.push(row)
    }

    return aggregatedGroupedRows
  }

  const groupedRows = groupUpRecursively(rowModel.rows, 0)

  // Parent lookups resolve through the core rows, so each copied core row takes
  // the group parent of its copy, which is known only after grouping.
  if (copiedRows) {
    for (let i = 0; i < copiedRows.length; i += 2) {
      const row = copiedRows[i + 1]!
      resetRowRelationships([copiedRows[i]!], row.depth, row.parentId)
    }
  }

  return {
    rows: groupedRows,
    flatRows: groupedFlatRows,
    rowsById: groupedRowsById,
  }
}

function resetRowRelationships<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  rows: Array<Row<TFeatures, TData>>,
  depth: number,
  parentId: string | undefined,
) {
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!
    row.depth = depth
    row.parentId = parentId
    if (row.subRows.length) {
      resetRowRelationships(row.subRows, depth + 1, row.id)
    }
  }
}

function createGroupingReader<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(column: Column<TFeatures, TData>) {
  const getGroupingValue = (column as Column_Internal<TFeatures, TData>)
    .columnDef.getGroupingValue
  if (!getGroupingValue) return createValueReader(column)

  const columnId = column.id
  return (row: Row<TFeatures, TData>) => {
    const cache = (row as any)._groupingValuesCache as
      | Record<string, unknown>
      | undefined
    if (!cache) return undefined
    if (hasOwn(cache, columnId)) return cache[columnId]
    return (cache[columnId] = getGroupingValue(row.original, row.index, row))
  }
}
