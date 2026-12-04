/**
 * React wrapper for the v9 table adapter — the hook for the grid itself, as
 * opposed to `useSpreadsheet`, the workbook-level hook. It owns a
 * `createSpreadsheetTable` instance across renders and re-renders the component
 * whenever the table's state (selection, focus, spans) changes. The v9 adapter
 * subscribes to the workbook itself and rebuilds its row model on every commit,
 * so external edits (another view, an agent tool, an async settle) flow through
 * `table.store` here without this hook also watching the workbook.
 *
 * Lives behind the `@tanstack/react-spreadsheet/table` entry so the root hooks
 * don't pull in `@tanstack/spreadsheet-table-v9`.
 */

import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { createSpreadsheetTable } from '@tanstack/spreadsheet-table-v9'
import type { Workbook } from '@tanstack/spreadsheet-core'
import type {
  SheetTableConfig,
  SpreadsheetTable,
} from '@tanstack/spreadsheet-table-v9'

/** A stable key for an index range, so the table rebuilds when the window changes. */
function rangeKey(range: SheetTableConfig['rows']): string {
  return typeof range === 'number' ? `n${range}` : `${range.from}:${range.to}`
}

/**
 * Construct (and hold) a spreadsheet table for a workbook sheet window. The
 * table is rebuilt only when the workbook identity or the window changes, and
 * its workbook subscription is acquired in an effect and torn down
 * (`table.destroy()`) when that happens or the component unmounts.
 */
export function useSpreadsheetTable(
  workbook: Workbook,
  config: SheetTableConfig,
): SpreadsheetTable {
  // Construct with no side effect: `useMemo` must be pure, since React may call
  // it twice and discard a result (StrictMode, suspension) without ever running
  // cleanup. The workbook subscription is acquired in the effect below instead.
  const table = useMemo(
    () => createSpreadsheetTable(workbook, config, { autoConnect: false }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      workbook,
      config.sheet,
      rangeKey(config.rows),
      rangeKey(config.cols),
      config.gutter,
    ],
  )

  // Acquire the table's workbook subscription after commit and tear it down on
  // rebuild/unmount — so a discarded (uncommitted) table never leaks a listener.
  useEffect(() => {
    table.connect()
    return () => table.destroy()
  }, [table])

  // Re-render on either signal: the table's own state (selection/focus/spans)
  // and the workbook's revision (so an external edit — another view, an agent
  // tool, an async settle — re-renders the open grid; the adapter has already
  // rebuilt the row model by then).
  const tick = useRef(0)
  const subscribe = useMemo(
    () => (onChange: () => void) => {
      const bump = () => {
        tick.current++
        onChange()
      }
      const state = table.store.subscribe(bump)
      const revision = workbook.atoms.revision.subscribe(bump)
      return () => {
        state.unsubscribe()
        revision.unsubscribe()
      }
    },
    [table, workbook],
  )
  const getSnapshot = useMemo(() => () => tick.current, [])
  useSyncExternalStore(subscribe, getSnapshot, getSnapshot)

  return table
}
