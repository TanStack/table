import { autoResetPageIndex } from '../../core/featureStubs'
import { cloneRowWithSubRows } from '../../core/rows/cloneRow'
import { skipFirstRun, tableMemo } from '../../utils'
import { column_getCanSort, column_getSortFn } from './rowSortingFeature.utils'
import { sortFn_basic } from './sortFns'
import type { RowModel } from '../../core/row-models/coreRowModelsFeature.types'
import type { Column_Internal } from '../../types/Column'
import type { Row } from '../../types/Row'
import type { Table, Table_Internal } from '../../types/Table'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'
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
  sortUndefined?: false | -1 | 1 | 'first' | 'last'
  direction: 1 | -1
  sortFn: SortFn<TFeatures, TData> & Partial<SortFnDef<TFeatures, TData>>
  /** Whether `sortFn` does nothing but compare with its own definition */
  isConstructed: boolean
  /** The values read during this sort, by row position */
  values: Array<unknown>
  /** What `sortFn.resolveDataValue` returned for them, except for objects */
  resolvedValues: Array<unknown>
}

/**
 * Whether `constructSortFn` made a function.
 *
 * Having a definition does not prove that. A function can carry the members of
 * another one, for example after `Object.assign(customSortFn, sortFn_text)`,
 * and ignore them. All functions that `constructSortFn` returns do have the
 * same source text, which `sortFn_basic` stands for here. An engine that hides
 * source text gets `false`.
 */
function isConstructedSortFn(sortFn: Function): boolean {
  const getSource = Function.prototype.toString
  const source = getSource.call(sortFn_basic)
  return source.includes('getValue') && getSource.call(sortFn) === source
}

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
        sortUndefined,
        // All sort functions return ascending order
        direction: !desc === !invertSorting ? 1 : -1,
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

    // A sort compares each row many times. Remember what it reads, by position.
    for (let i = 0; i < resolvedSorting.length; i++) {
      const sort = resolvedSorting[i]!
      sort.values = new Array(rows.length)
      sort.resolvedValues = new Array(rows.length)
    }

    const compare = (a: number, b: number): number => {
      const rowA = rows[a]!
      const rowB = rows[b]!

      for (let i = 0; i < resolvedSorting.length; i++) {
        const sort = resolvedSorting[i]!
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
              // objects are resolved again for every comparison
              if (typeof valueA !== 'object') resolvedValues[a] = valueA
              if (typeof valueB !== 'object') resolvedValues[b] = valueB
            }
            sortInt = sortFn.sort!(valueA, valueB, rowA, rowB, id)
          } else {
            sortInt = sortFn(rowA, rowB, id)
          }
        }

        if (sortInt !== 0) return sortInt * sort.direction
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
