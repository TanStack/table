import { cloneState, makeObjectMap, setStateSlice } from '../../utils'
import {
  hasExpandedRowId,
  hasRowIds,
  isExpandedRowId,
  isRowExpanded,
} from './isRowExpanded'
import type { RowModel } from '../../core/row-models/coreRowModelsFeature.types'
import type { Row } from '../../types/Row'
import type { Table_Internal } from '../../types/Table'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData, Updater } from '../../types/type-utils'
import type {
  ExpandedState,
  ExpandedStateList,
} from './rowExpandingFeature.types'

/**
 * Creates the default expanded state.
 *
 * The feature default is an empty map, meaning no rows are expanded. Reset APIs
 * use this value when `defaultState` is `true`.
 *
 * @example
 * ```ts
 * const expanded = getDefaultExpandedState()
 * ```
 */
export function getDefaultExpandedState(): ExpandedState {
  return makeObjectMap()
}

/**
 * Schedules an expanded-state reset after row-structure changes.
 *
 * The reset runs when `autoResetAll`, `autoResetExpanded`, or the default
 * client-side expanding behavior allows it. Manual expanding opts out unless
 * the reset options explicitly opt back in.
 *
 * @example
 * ```ts
 * table_autoResetExpanded(table)
 * ```
 */
export function table_autoResetExpanded<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>) {
  // The core row model is available without the expanding feature. Avoid
  // routing an update when this table has no expanded state to reset.
  if (!table.atoms.expanded) return

  if (
    table.options.autoResetAll ??
    table.options.autoResetExpanded ??
    !table.options.manualExpanding
  ) {
    table._reactivity.schedule(() => table_resetExpanded(table))
  }
}

/**
 * Routes an expanded-state updater through the table's expanded change handler.
 *
 * The updater may be `true`, a row-id map, or a function of the previous
 * expanded state, matching the instance `table.setExpanded` behavior.
 *
 * @example
 * ```ts
 * table_setExpanded(table, (old) => ({ ...old, [rowId]: true }))
 * ```
 */
export function table_setExpanded<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>, updater: Updater<ExpandedState>) {
  // Unguarded: expanded maps scale with row count, the toggle paths already
  // no-op via O(1) membership/sentinel checks, and a structural compare
  // cannot know that the `true` sentinel and a materialized row-id map are
  // semantically interchangeable. The auto-reset path guards in reset below.
  table.options.onExpandedChange?.(updater)
}

/**
 * Expands or collapses every row.
 *
 * Passing `true` stores the special expanded-all state. Passing `false` stores
 * an empty map. Omitting the value toggles based on whether all rows are
 * currently expanded.
 *
 * The call is a no-op (no `onExpandedChange`) when no row can expand or when
 * the requested state matches the current state exactly.
 *
 * @example
 * ```ts
 * table_toggleAllRowsExpanded(table)
 * ```
 */
export function table_toggleAllRowsExpanded<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>, expanded?: boolean) {
  const currentExpanded = table.atoms.expanded?.get() ?? {}

  if (expanded ?? !table_getIsAllRowsExpanded(table)) {
    if (currentExpanded === true) return
    if (!table_getCanSomeRowsExpand(table)) return
    table_setExpanded(table, true)
  } else {
    if (currentExpanded !== true && !hasRowIds(table, currentExpanded)) return
    table_setExpanded(table, makeObjectMap())
  }
}

/**
 * Resets `expanded` to the configured initial state or feature default.
 *
 * With no argument, the reset clones `table.initialState.expanded` when it
 * exists. Passing `true` ignores initial state and resets to `{}`.
 *
 * @example
 * ```ts
 * table_resetExpanded(table)
 * table_resetExpanded(table, true)
 * ```
 */
export function table_resetExpanded<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>, defaultState?: boolean) {
  const initialExpanded = table.initialState.expanded
  setStateSlice(
    table,
    'expanded',
    defaultState
      ? makeObjectMap()
      : initialExpanded === true
        ? true
        : Object.assign(
            makeObjectMap<boolean | undefined>(),
            cloneState(initialExpanded ?? {}),
          ),
  )
}

/**
 * Checks whether at least one pre-paginated row can expand.
 *
 * Pagination is intentionally ignored so controls can reflect expandable rows
 * that may not be on the current page.
 *
 * @example
 * ```ts
 * const canExpand = table_getCanSomeRowsExpand(table)
 * ```
 */
export function table_getCanSomeRowsExpand<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>) {
  return table
    .getPrePaginatedRowModel()
    .flatRows.some((row) => row_getCanExpand(row))
}

/**
 * Creates an event handler that toggles all rows expanded.
 *
 * @example
 * ```ts
 * const onClick = table_getToggleAllRowsExpandedHandler(table)
 * ```
 */
export function table_getToggleAllRowsExpandedHandler<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>) {
  return (_e: unknown) => {
    table_toggleAllRowsExpanded(table)
  }
}

/**
 * Checks whether any row is expanded.
 *
 * The special expanded-all value `true` counts as some rows expanded.
 *
 * @example
 * ```ts
 * const someExpanded = table_getIsSomeRowsExpanded(table)
 * ```
 */
export function table_getIsSomeRowsExpanded<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>) {
  const expanded = table.atoms.expanded?.get() ?? {}
  return expanded === true || hasExpandedRowId(table, expanded)
}

/**
 * Checks whether every expandable row in the current row model is expanded.
 *
 * The special expanded-all value `true` returns true immediately. Empty
 * expanded state returns false. Rows that cannot expand are ignored, so a
 * materialized expanded-all map (which only contains expandable row ids)
 * still counts as all rows expanded.
 *
 * @example
 * ```ts
 * const allExpanded = table_getIsAllRowsExpanded(table)
 * ```
 */
export function table_getIsAllRowsExpanded<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>) {
  const expanded = table.atoms.expanded?.get() ?? {}

  // If expanded is true, save some cycles and return true
  if (expanded === true) {
    return true
  }

  if (!hasRowIds(table, expanded)) {
    return false
  }

  let sawExpandableRow = false
  for (const row of table.getRowModel().flatRows) {
    if (!row_getCanExpand(row)) continue
    if (!row_getIsExpanded(row)) return false
    sawExpandableRow = true
  }
  return sawExpandableRow
}

/**
 * Computes the deepest expanded row id depth.
 *
 * Row ids are split on `.`; expanded-all state scans the current row model's
 * expandable rows, while explicit expanded state scans its expanded id keys.
 *
 * @example
 * ```ts
 * const depth = table_getExpandedDepth(table)
 * ```
 */
export function table_getExpandedDepth<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>) {
  let maxDepth = 0

  getExpandedRowIds(table.atoms.expanded?.get(), () => [
    table.getRowModel(),
  ]).forEach((id) => {
    maxDepth = Math.max(maxDepth, id.split('.').length)
  })

  return maxDepth
}

/** The ids in an expanded map, or of every expandable row for `true`. */
function getExpandedRowIds<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  expanded: ExpandedState | undefined,
  getRowModels: () => Array<RowModel<TFeatures, TData>>,
): Array<string> {
  return expanded === true
    ? getRowModels()
        .flatMap((rowModel) => Object.values(rowModel.rowsById))
        .filter((row) => row_getCanExpand(row))
        .map((row) => row.id)
    : Object.keys(expanded ?? {})
}

/**
 * Expands or collapses this row.
 *
 * Omitting `expanded` toggles the row. If the current state is expanded-all,
 * the function first materializes that state into a row-id map (containing
 * only expandable row ids) before applying the row-specific change.
 *
 * The call is a no-op (no `onExpandedChange`) when the requested state matches
 * the current state, or when expanding a row that cannot expand. Collapsing is
 * always allowed so stale expanded ids can be cleaned up.
 *
 * @example
 * ```ts
 * row_toggleExpanded(row)
 * ```
 */
export function row_toggleExpanded<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>, expanded?: boolean) {
  const currentExists = isExpandedRowId(row.table.atoms.expanded?.get(), row.id)
  const targetExpanded = expanded ?? !currentExists

  if (targetExpanded === currentExists) return
  if (targetExpanded && !row_getCanExpand(row)) return

  table_setExpanded(row.table, (old) => {
    if (isExpandedRowId(old, row.id) === targetExpanded) return old

    const next: ExpandedStateList = makeObjectMap()
    if (targetExpanded) {
      return Object.assign(next, old, { [row.id]: true })
    }

    // Filtering removes rows and sub-rows from the row model, while group
    // rows only exist there, so collect expandable rows from both models.
    getExpandedRowIds(old, () => [
      row.table.getCoreRowModel(),
      row.table.getRowModel(),
    ]).forEach((rowId) => {
      if (rowId !== row.id && (old === true || old[rowId])) {
        next[rowId] = true
      }
    })
    return next
  })
}

/**
 * Checks whether this row is expanded.
 *
 * `options.getIsRowExpanded` can override state-derived behavior. Otherwise
 * the row is expanded when expanded state is `true` or contains this row id.
 *
 * @example
 * ```ts
 * const expanded = row_getIsExpanded(row)
 * ```
 */
export function row_getIsExpanded<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>) {
  const { atoms, options } = row.table
  return isRowExpanded(row, atoms.expanded?.get(), options)
}

/**
 * Checks whether this row can be expanded.
 *
 * `options.getRowCanExpand` wins when provided. Otherwise rows can expand when
 * expanding is enabled and the row has subRows.
 *
 * @example
 * ```ts
 * const canExpand = row_getCanExpand(row)
 * ```
 */
export function row_getCanExpand<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>) {
  return (
    row.table.options.getRowCanExpand?.(row) ??
    ((row.table.options.enableExpanding ?? true) && !!row.subRows.length)
  )
}

/**
 * Checks whether every ancestor of this row is expanded.
 *
 * The current row is not considered; only its parent chain is walked.
 *
 * @example
 * ```ts
 * const parentsExpanded = row_getIsAllParentsExpanded(row)
 * ```
 */
export function row_getIsAllParentsExpanded<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>) {
  let isFullyExpanded = true
  let currentRow = row

  while (isFullyExpanded && currentRow.parentId) {
    currentRow = row.table.getRow(currentRow.parentId, true)
    isFullyExpanded = row_getIsExpanded(currentRow)
  }

  return isFullyExpanded
}

/**
 * Creates a row control handler that toggles this row's expanded state.
 *
 * The handler is a no-op when the row cannot expand.
 *
 * @example
 * ```ts
 * const onClick = row_getToggleExpandedHandler(row)
 * ```
 */
export function row_getToggleExpandedHandler<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(row: Row<TFeatures, TData>) {
  const canExpand = row_getCanExpand(row)

  return () => {
    if (!canExpand) return
    row_toggleExpanded(row)
  }
}
