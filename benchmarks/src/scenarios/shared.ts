import type { Table } from '../types.ts'

/** Rows for scenarios that read a whole row model. */
export const rowSizes = [100, 1_000, 10_000, 50_000, 100_000, 200_000]

/** Rows for the long lists of similar functions, which run at fewer sizes. */
export const fnSizes = [1_000, 10_000, 50_000, 100_000]

type Column = Record<string, unknown>

/** The columns most scenarios use. `overrides` adds options to a column by id. */
export const makeColumns = (overrides: Record<string, Column> = {}) =>
  [
    'name',
    'code',
    'score',
    'team',
    'region',
    'status',
    'tags',
    'createdAt',
  ].map((id): Column => ({ id, accessorKey: id, ...overrides[id] }))

export const getSubRows = (row: { subRows?: Array<unknown> }) => row.subRows

/**
 * Reads each value of the rows on screen, like a render does. Every version
 * calls the same method, because v8 always has `getVisibleCells` and it costs
 * more than `getAllCells`.
 */
export function readRows(
  table: Table,
  getCells: 'getAllCells' | 'getVisibleCells' = 'getAllCells',
) {
  return table
    .getRowModel()
    .rows.map((row: any) => row[getCells]().map((cell: any) => cell.getValue()))
}

export const firstPage = { pageIndex: 0, pageSize: 50 }
