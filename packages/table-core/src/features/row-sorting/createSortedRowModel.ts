import { autoResetPageIndex } from '../../core/featureStubs'
import { cloneRowWithSubRows } from '../../core/rows/cloneRow'
import { skipFirstRun, tableMemo } from '../../utils'
import { isConstructedSortFn } from './constructedSortFns'
import {
  column_getAutoSortFn,
  column_getCanSort,
  column_getSortFn,
} from './rowSortingFeature.utils'
import type { RowModel } from '../../core/row-models/coreRowModelsFeature.types'
import type { Column_Internal } from '../../types/Column'
import type { Row } from '../../types/Row'
import type { Table, Table_Internal } from '../../types/Table'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'
import type { Row_ColumnGrouping } from '../column-grouping/columnGroupingFeature.types'
import type { SortFn, SortFnDef } from './rowSortingFeature.types'

/**
 * Creates a memoized sorted row model factory.
 *
 * The factory reads the relevant table state atoms and options, then returns a row model function used by the table row-model pipeline.
 *
 * Register the sorting functions you use with the `sortFns` slot on the
 * `features` option:
 * `tableFeatures({ rowSortingFeature, sortedRowModel: createSortedRowModel(), sortFns: { alphanumeric: sortFn_alphanumeric } })`.
 * Importing individual `sortFn_*` functions keeps unused built-ins out of
 * your bundle; sorting functions passed directly to the `sortFn` column
 * option need no registration at all.
 */
export function createSortedRowModel<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(): (table: Table<TFeatures, TData>) => () => RowModel<TFeatures, TData> {
  return (_table) => {
    const table = _table as unknown as Table_Internal<TFeatures, TData>
    return tableMemo({
      feature: 'rowSortingFeature',
      table,
      fnName: 'table.getSortedRowModel',
      memoDeps: () => [
        table.atoms.sorting?.get(),
        table.getPreSortedRowModel(),
      ],
      fn: () => _createSortedRowModel(table),
      onAfterUpdate: skipFirstRun(() => autoResetPageIndex(table)),
    })
  }
}

interface ResolvedSort<TFeatures extends TableFeatures, TData extends RowData> {
  id: string
  /** The column, when its `sortFn` is chosen from the values */
  autoColumn?: Column_Internal<TFeatures, TData>
  desc?: boolean
  sortUndefined?: false | -1 | 1 | 'first' | 'last'
  invertSorting?: boolean
  sortFn: SortFn<TFeatures, TData> & Partial<SortFnDef<TFeatures, TData>>
  /** Whether `sortFn` does nothing but compare with its own definition */
  isConstructed: boolean
  /** The values read during this sort, by row position */
  values: Array<unknown>
  /** What `sortFn.resolveDataValue` returned for them, except for objects and functions */
  resolvedValues: Array<unknown>
}

/** Whether `sort` cannot change what a resolved value holds. */
const isReusable = (value: unknown) =>
  typeof value !== 'object' && typeof value !== 'function'

function _createSortedRowModel<
  TFeatures extends TableFeatures,
  TData extends RowData = any,
>(table: Table_Internal<TFeatures, TData>): RowModel<TFeatures, TData> {
  const preSortedRowModel = table.getPreSortedRowModel()
  const sorting = table.atoms.sorting?.get()

  if (!preSortedRowModel.rows.length || !sorting?.length) {
    return preSortedRowModel
  }

  const resolvedSorting: Array<ResolvedSort<TFeatures, TData>> = []

  for (const { id, desc } of sorting) {
    // Skip sortings that correspond to non existing columns
    const column: Column_Internal<TFeatures, TData> | undefined =
      table.getColumn(id)
    if (column && column_getCanSort(column)) {
      const { sortUndefined, invertSorting } = column.columnDef
      const sortFn = column_getSortFn(column)
      resolvedSorting.push({
        id,
        autoColumn: column.columnDef.sortFn === 'auto' ? column : undefined,
        desc,
        sortUndefined,
        invertSorting,
        sortFn,
        isConstructed: isConstructedSortFn(sortFn),
        values: [],
        resolvedValues: [],
      })
    }
  }

  if (!resolvedSorting.length) {
    return preSortedRowModel
  }

  const sortedFlatRows: Array<Row<TFeatures, TData>> = []

  const sortRows = (
    rows: Array<Row<TFeatures, TData>>,
  ): Array<Row<TFeatures, TData>> => {
    if (rows.length < 2) return rows.slice()

    const sorts: Array<ResolvedSort<TFeatures, TData>> = []
    const isGrouped = !!(rows[0] as Partial<Row_ColumnGrouping>)
      .groupingColumnId

    // A sort compares each row many times. Remember what it reads, by position.
    for (let i = 0; i < resolvedSorting.length; i++) {
      let sort = resolvedSorting[i]!
      if (isGrouped && sort.autoColumn) {
        // An aggregated value can have another type than the values it is made
        // of, such as a count of strings, so choose from the grouped rows.
        // Skip empty values, which say nothing about the type.
        const sample: Array<Row<TFeatures, TData>> = []
        for (let j = 0; j < rows.length && sample.length < 10; j++) {
          if (rows[j]!.getValue(sort.id) != null) sample.push(rows[j]!)
        }
        const sortFn = column_getAutoSortFn(sort.autoColumn, sample)
        sort = { ...sort, sortFn, isConstructed: isConstructedSortFn(sortFn) }
      }
      sorts.push(sort)
      sort.values = new Array(rows.length)
      sort.resolvedValues = new Array(rows.length)
    }

    const compare = (a: number, b: number): number => {
      const rowA = rows[a]!
      const rowB = rows[b]!

      for (let i = 0; i < sorts.length; i++) {
        const sort = sorts[i]!
        const {
          id,
          isConstructed,
          resolvedValues,
          sortFn,
          sortUndefined,
          values,
        } = sort
        let sortInt = 0
        let valueA: unknown
        let valueB: unknown

        if (sortUndefined || isConstructed) {
          // A nullish value is read again, which only costs a cache lookup
          valueA = values[a] ??= rowA.getValue(id)
          valueB = values[b] ??= rowB.getValue(id)
        }

        if (sortUndefined && (valueA === undefined || valueB === undefined)) {
          if (valueA === valueB) continue

          sortInt = valueA === undefined ? 1 : -1
          // Unlike a number, a named position ignores the sort direction
          if (sortUndefined === 'last') return sortInt
          if (sortUndefined === 'first') return -sortInt
          sortInt *= sortUndefined
        }

        if (sortInt === 0) {
          if (isConstructed) {
            const { resolveDataValue } = sortFn
            if (resolveDataValue) {
              valueA = resolvedValues[a] ?? resolveDataValue(valueA)
              valueB = resolvedValues[b] ?? resolveDataValue(valueB)
              // `sort` may consume an object, such as an array it shifts, so
              // objects and functions are resolved for every comparison
              if (isReusable(valueA)) resolvedValues[a] = valueA
              if (isReusable(valueB)) resolvedValues[b] = valueB
            }
            sortInt = sortFn.sort!(valueA, valueB, rowA, rowB, id)
          } else {
            // Called on `sort`, which custom sort functions can read as `this`
            sortInt = sort.sortFn(rowA, rowB, id)
          }
        }

        // All sort functions return ascending order
        if (sortInt !== 0) {
          return !sort.desc === !sort.invertSorting ? sortInt : -sortInt
        }
      }

      return rowA.index - rowB.index
    }

    return rows
      .map((_, position) => position)
      .sort(compare)
      .map((position) => rows[position]!)
  }

  // Returns the same array when no row in it or below it moved.
  const sortData = (
    rows: Array<Row<TFeatures, TData>>,
  ): Array<Row<TFeatures, TData>> => {
    const sortedData = sortRows(rows)
    let changed = false

    // If there are sub-rows, sort them. Clone only rows that need mutation
    // (i.e. have subRows) so we don't corrupt the source row model.
    for (let i = 0; i < sortedData.length; i++) {
      const row = sortedData[i]!
      if (row !== rows[i]) {
        changed = true
      }

      // Take this row's slot before descending, so a parent stays ahead of
      // its own sub-rows in flatRows.
      const flatIndex = sortedFlatRows.length
      sortedFlatRows.push(row)

      if (row.subRows.length) {
        const sortedSubRows = sortData(row.subRows)

        if (sortedSubRows !== row.subRows) {
          sortedData[i] = sortedFlatRows[flatIndex] = cloneRowWithSubRows(
            row,
            sortedSubRows,
          )
          changed = true
        }
      }
    }

    return changed ? sortedData : rows
  }

  return {
    // A copy, so that this model never shares its rows with the previous one
    rows: sortData(preSortedRowModel.rows.slice()),
    flatRows: sortedFlatRows,
    rowsById: preSortedRowModel.rowsById,
  }
}
