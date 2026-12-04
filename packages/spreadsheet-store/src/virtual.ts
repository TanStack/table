/**
 * Store → spreadsheet (Extension Spec §6.2 — virtual sheets). A normal sheet is
 * the built-in provider; here a TanStack Store (or any `{ state, subscribe }`)
 * is mapped into a read-only virtual sheet, referenceable via the existing
 * cross-sheet syntax (`ExtSheet!A1`). Store changes mark dependent formulas
 * dirty via `workbook.recalcVirtual`.
 *
 * Cross-boundary cycles (a store update that re-enters recalc) are rejected by
 * the core: `recalcVirtual` throws when invoked re-entrantly from within a
 * recalc, so an undetected loop can't silently corrupt the graph (§6.2).
 */

import type { CellValue, SheetId, Workbook } from '@tanstack/spreadsheet-core'

/** A read-only external cell source plus a change signal. */
export interface VirtualSheetSource {
  read: (row: number, col: number) => CellValue
  subscribe: (onChange: () => void) => () => void
}

/**
 * Register `source` as a virtual sheet on `wb`. Returns a cleanup function that
 * unsubscribes and removes the sheet.
 */
export function attachVirtualSheet(
  wb: Workbook,
  id: SheetId,
  source: VirtualSheetSource,
): () => void {
  wb.addVirtualSheet(id, { getCell: (row, col) => source.read(row, col) })
  const unsub = source.subscribe(() => {
    wb.recalcVirtual(id)
  })
  return () => {
    unsub()
    wb.removeVirtualSheet(id)
  }
}

/**
 * The subset of a TanStack Store this adapter needs (kept structural). This is
 * the one place the two teardown conventions meet: the project's own helpers
 * return a cleanup function, but a raw `@tanstack/store` `.subscribe` returns a
 * `{ unsubscribe }` object — so this external contract accepts either and
 * `storeSheet` normalizes to the cleanup-function form the rest of the surface
 * uses.
 */
export interface ReadableStore<T> {
  state: T
  subscribe: (cb: () => void) => (() => void) | { unsubscribe: () => void }
}

/**
 * Map a readable store into a virtual sheet via a `read(state, row, col)`
 * projection. Works with `@tanstack/store` `Store`/`Derived` or any object with
 * `state` + `subscribe`.
 */
export function storeSheet<T>(
  wb: Workbook,
  id: SheetId,
  store: ReadableStore<T>,
  read: (state: T, row: number, col: number) => CellValue,
): () => void {
  return attachVirtualSheet(wb, id, {
    read: (row, col) => read(store.state, row, col),
    subscribe: (onChange) => {
      const ret = store.subscribe(onChange)
      return typeof ret === 'function' ? ret : () => ret.unsubscribe()
    },
  })
}
