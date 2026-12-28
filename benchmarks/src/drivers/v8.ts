import type { Driver } from '../types.ts'

export const createTable: Driver = (
  lib,
  { data, columns, uses = [], state, options },
) => {
  const has = (feature: (typeof uses)[number]) => uses.includes(feature)
  let current: any
  const table = lib.createTable({
    data,
    columns: columns.map(({ sortFn, ...column }) =>
      sortFn ? { ...column, sortingFn: sortFn } : column,
    ),
    state: {},
    onStateChange: (updater: any) => {
      current = typeof updater === 'function' ? updater(current) : updater
      applyState()
    },
    renderFallbackValue: null,
    autoResetAll: false,
    getCoreRowModel: lib.getCoreRowModel(),
    ...(has('filter') && { getFilteredRowModel: lib.getFilteredRowModel() }),
    ...(has('facet') && {
      getFacetedRowModel: lib.getFacetedRowModel(),
      getFacetedUniqueValues: lib.getFacetedUniqueValues(),
      getFacetedMinMaxValues: lib.getFacetedMinMaxValues(),
    }),
    ...(has('group') && { getGroupedRowModel: lib.getGroupedRowModel() }),
    ...(has('sort') && { getSortedRowModel: lib.getSortedRowModel() }),
    ...((has('group') || has('expand')) && {
      getExpandedRowModel: lib.getExpandedRowModel(),
    }),
    ...(has('page') && { getPaginationRowModel: lib.getPaginationRowModel() }),
    ...options,
  })
  // v8 leaves state to its framework adapters, which merge it like this
  const applyState = () =>
    table.setOptions((previous: any) => ({ ...previous, state: current }))
  current = { ...table.initialState, ...state }
  applyState()
  return table
}
