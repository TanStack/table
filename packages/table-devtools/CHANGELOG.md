# @tanstack/table-devtools

## 9.3.3

### Patch Changes

- [#6703](https://github.com/TanStack/table/pull/6703) [`58b1e09`](https://github.com/TanStack/table/commit/58b1e09dfb5c28f8a0b207fa39942fb37459b683) - Raise minimum versions of runtime dependencies: `@tanstack/store` ^0.11.3 and each adapter's TanStack Store package to its latest patch, plus `goober` ^2.2.0 and `solid-js` ^1.9.21 in the devtools panel

## 9.3.2

### Patch Changes

- [#6662](https://github.com/TanStack/table/pull/6662) [`38ade3a`](https://github.com/TanStack/table/commit/38ade3a375c782ff3bd264b77b718a31ea9859e9) - Raise minimum versions of runtime dependencies: `@tanstack/devtools-utils` ^0.7.2, `@tanstack/devtools-ui` ^0.7.2, `@tanstack/svelte-store` ^0.12.3, `@embroider/addon-shim` ^1.11.0, `solid-js` ^1.9.19, and `tslib` ^2.9.1

## 9.3.1

### Patch Changes

- [#6626](https://github.com/TanStack/table/pull/6626) [`87c6bcc`](https://github.com/TanStack/table/commit/87c6bcc52a5cd614d83d698c76048b4c1c2bb8f7) - Improve tree-shaking further. The core no longer bundles the column ordering, column pinning, or row expanding code it used for leaf column order, pinned header order, and row display order, so a minimal table is about 0.27 kB (brotli) smaller. Features no longer bundle code from other features a table doesn't register: column sizing, column ordering, and cell selection without column pinning or column visibility, column pinning without column visibility, row pinning without row expanding, the paginated row model without row expanding, and the faceted unique and min/max values without global filtering. Without `globalFilteringFeature`, global facets now include no columns, the same as the filtered row model. Memoized row, column, header, and cell APIs also allocate less: each memo no longer creates an `onAfterUpdate` wrapper it doesn't need. `table.getOrderColumnsFn()`, which column ordering already assigned, is now declared on its table type.

  The devtools Features panel sizes are regenerated for these changes.

## 9.2.8

### Patch Changes

- [#6623](https://github.com/TanStack/table/pull/6623) [`f1c3409`](https://github.com/TanStack/table/commit/f1c3409bb4aae6c07ebb1cb0a0723372ed64223e) - Improve tree-shaking. Importing one built-in `filterFn_*`, `sortFn_*`, or `aggregationFn_*` now bundles only that function instead of its whole module. The core row model, header building, and the filtered, sorted, and grouped row models no longer import code from features a table doesn't register, so a minimal table is about 0.6 kB (brotli) smaller and grouping without `rowAggregationFeature` no longer bundles the aggregation executor. Add `table.autoResetSorting()`, and fix the `Table_RowPagination` type to declare the `autoResetPageIndex` method the table actually has (it was typed as `_autoResetPageIndex`).

  The devtools Features panel now shows measured minified + brotli sizes for every feature, row model, and built-in function, and its total accounts for code that features share.

## 9.2.5

### Patch Changes

- [#6609](https://github.com/TanStack/table/pull/6609) [`e9158e7`](https://github.com/TanStack/table/commit/e9158e7be837525ab99abd78550266d7cdcc58b2) - Update TanStack Store dependencies to the latest compatible patch releases.

## 9.2.0

### Minor Changes

- [#6553](https://github.com/TanStack/table/pull/6553) [`faa261b`](https://github.com/TanStack/table/commit/faa261b54c00ab4758861c1903bfce70a158f1c6) - Support the latest `@tanstack/devtools` by flattening nested plugin theme props and skipping broken Devtools UI font URLs under Angular Vite.

## 9.1.2

## 9.1.1

## 9.1.0

## 9.0.1

### Patch Changes

- [#6516](https://github.com/TanStack/table/pull/6516) [`2d5d6c5`](https://github.com/TanStack/table/commit/2d5d6c580c799d54ac9789c757c49bebd23f99cc) - Hotfix: Fixes TableDevtoolsPanel rendering while using as a standalone component in TanStack Devtools

## 9.0.0

### Major Changes

- [#6512](https://github.com/TanStack/table/pull/6512) [`2327f80`](https://github.com/TanStack/table/commit/2327f80906bebbfef5766cebf556d195952f459e) - TanStack Table v9 stable release. See the "Migrating to V9" guide for your framework (e.g. [React](https://tanstack.com/table/latest/docs/framework/react/guide/migrating)) for upgrade instructions.
