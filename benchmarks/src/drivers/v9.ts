import type { Driver } from '../types.ts'

export const createTable: Driver = (
  lib,
  { data, columns, uses = [], state, options },
) => {
  const has = (feature: (typeof uses)[number]) => uses.includes(feature)
  return lib.constructTable({
    data,
    columns,
    initialState: state,
    autoResetAll: false,
    features: lib.tableFeatures({
      coreReactivityFeature: lib.storeReactivityBindings(),
      coreRowModel: lib.createCoreRowModel(),
      ...(has('filter') && {
        columnFilteringFeature: lib.columnFilteringFeature,
        globalFilteringFeature: lib.globalFilteringFeature,
        filteredRowModel: lib.createFilteredRowModel(),
        filterFns: lib.filterFns,
      }),
      ...(has('facet') && {
        columnFacetingFeature: lib.columnFacetingFeature,
        facetedRowModel: lib.createFacetedRowModel(),
        facetedUniqueValues: lib.createFacetedUniqueValues(),
        facetedMinMaxValues: lib.createFacetedMinMaxValues(),
      }),
      ...(has('group') && {
        columnGroupingFeature: lib.columnGroupingFeature,
        rowAggregationFeature: lib.rowAggregationFeature,
        groupedRowModel: lib.createGroupedRowModel(),
        aggregationFns: lib.aggregationFns,
      }),
      ...(has('sort') && {
        rowSortingFeature: lib.rowSortingFeature,
        sortedRowModel: lib.createSortedRowModel(),
        sortFns: lib.sortFns,
      }),
      ...((has('group') || has('expand')) && {
        rowExpandingFeature: lib.rowExpandingFeature,
        expandedRowModel: lib.createExpandedRowModel(),
      }),
      ...(has('page') && {
        rowPaginationFeature: lib.rowPaginationFeature,
        paginatedRowModel: lib.createPaginatedRowModel(),
      }),
      ...(has('select') && { rowSelectionFeature: lib.rowSelectionFeature }),
      ...(has('columns') && {
        columnVisibilityFeature: lib.columnVisibilityFeature,
        columnOrderingFeature: lib.columnOrderingFeature,
        columnPinningFeature: lib.columnPinningFeature,
        columnSizingFeature: lib.columnSizingFeature,
      }),
    }),
    ...options,
  })
}
