/**
 * React bindings: a thin shim over the workbook's reactive surface. Every hook
 * is `useSyncExternalStore` wired to either `workbook.atoms` or
 * `subscribeRegion`, with snapshot caching so re-renders happen only when the
 * observed value actually changes.
 */

import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react'
import { formatValue, isPending } from '@tanstack/spreadsheet-core'
import type {
  CellValue,
  Rect,
  Ref,
  SheetId,
  Workbook,
} from '@tanstack/spreadsheet-core'

/** Two computed values are equal if identical, or both errors with same code. */
function cellEqual(a: CellValue, b: CellValue): boolean {
  if (Object.is(a, b)) return true
  if (
    a !== null &&
    b !== null &&
    typeof a === 'object' &&
    typeof b === 'object' &&
    a.kind === 'error' &&
    b.kind === 'error'
  ) {
    return a.code === b.code
  }
  return false
}

/**
 * Generic subscribe+read hook with snapshot caching. `getSnapshot` must be
 * referentially stable when the value is unchanged, or React loops — the cache
 * enforces that.
 */
function useSubscribed<T>(
  subscribe: (onChange: () => void) => () => void,
  read: () => T,
  isEqual: (a: T, b: T) => boolean,
): T {
  const cache = useRef<{ has: boolean; value: T }>({
    has: false,
    value: undefined as T,
  })
  const getSnapshot = useCallback(() => {
    const next = read()
    if (cache.current.has && isEqual(cache.current.value, next)) {
      return cache.current.value
    }
    cache.current = { has: true, value: next }
    return next
  }, [read, isEqual])
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/** The workbook's monotonically-increasing revision. Re-renders on any commit. */
export function useRevision(workbook: Workbook): number {
  const subscribe = useCallback(
    (cb: () => void) => {
      const sub = workbook.atoms.revision.subscribe(cb)
      return () => sub.unsubscribe()
    },
    [workbook],
  )
  const read = useCallback(() => workbook.atoms.revision.get(), [workbook])
  return useSyncExternalStore(subscribe, read, read)
}

/** The computed value of one cell. Re-renders only when that value changes. */
export function useCellValue(workbook: Workbook, ref: Ref): CellValue {
  const { sheet, row, col } = ref
  const subscribe = useCallback(
    (cb: () => void) =>
      workbook.subscribeRegion(
        sheet,
        { r0: row, c0: col, r1: row, c1: col },
        cb,
      ),
    [workbook, sheet, row, col],
  )
  const read = useCallback(
    () => workbook.getCell({ sheet, row, col })?.value ?? null,
    [workbook, sheet, row, col],
  )
  return useSubscribed(subscribe, read, cellEqual)
}

/** The whole-cell view a custom-UI builder renders from (not values-only). */
export interface CellView {
  /** The raw input — formula text (`=A1+1`) or literal (`42`). */
  input: string
  /** `'formula'` | `'literal'` | `undefined` for a blank cell. */
  kind: 'literal' | 'formula' | undefined
  /** The computed value (may be an error or pending marker). */
  value: CellValue
  /** The format-aware display string (errors as codes, pending as `…`). */
  display: string
  /** True while an async value has not yet arrived. */
  pending: boolean
}

/**
 * The whole cell at `ref` — input/formula text, computed value, a format-aware
 * display string (honouring `wb.getFormat`), and a pending flag — re-rendering
 * only when the cell changes. This is what custom-UI builders render from;
 * `useCellValue` (raw value, possibly a `PendingValue` object) is the low-level
 * primitive beneath it.
 */
export function useCell(workbook: Workbook, ref: Ref): CellView {
  const { sheet, row, col } = ref
  const subscribe = useCallback(
    (cb: () => void) =>
      workbook.subscribeRegion(
        sheet,
        { r0: row, c0: col, r1: row, c1: col },
        cb,
      ),
    [workbook, sheet, row, col],
  )
  const read = useCallback((): CellView => {
    const cell = workbook.getCell({ sheet, row, col })
    const value = cell?.value ?? null
    return {
      input: cell?.input ?? '',
      kind: cell?.kind,
      value,
      display: formatValue(value, workbook.getFormat({ sheet, row, col })),
      pending: isPending(value),
    }
  }, [workbook, sheet, row, col])
  const isEqual = useCallback(
    (a: CellView, b: CellView) =>
      a.input === b.input &&
      a.kind === b.kind &&
      a.display === b.display &&
      a.pending === b.pending &&
      cellEqual(a.value, b.value),
    [],
  )
  return useSubscribed(subscribe, read, isEqual)
}

/**
 * A dense 2D snapshot of computed values across `rect`, rebuilt when any cell in
 * the region changes. Handy for rendering a virtualized window. Identity is
 * stable between commits that don't touch the region.
 */
export function useSheetValues(
  workbook: Workbook,
  options: { sheet: SheetId; rect: Rect },
): Array<Array<CellValue>> {
  const { sheet, rect } = options
  const { r0, c0, r1, c1 } = rect
  // The cached grid is only rebuilt when the region subscription fires, so
  // getSnapshot stays referentially stable between relevant commits.
  const cache = useRef<{ dirty: boolean; grid: Array<Array<CellValue>> }>({
    dirty: true,
    grid: [],
  })

  const subscribe = useCallback(
    (onChange: () => void) =>
      workbook.subscribeRegion(sheet, { r0, c0, r1, c1 }, () => {
        cache.current.dirty = true
        onChange()
      }),
    [workbook, sheet, r0, c0, r1, c1],
  )

  const getSnapshot = useCallback((): Array<Array<CellValue>> => {
    if (cache.current.dirty) {
      const grid: Array<Array<CellValue>> = []
      for (let r = r0; r <= r1; r++) {
        const row: Array<CellValue> = []
        for (let c = c0; c <= c1; c++) {
          row.push(workbook.getCell({ sheet, row: r, col: c })?.value ?? null)
        }
        grid.push(row)
      }
      cache.current = { dirty: false, grid }
    }
    return cache.current.grid
  }, [workbook, sheet, r0, c0, r1, c1])

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/** The workbook-centric front door: revision + point readers in one object. */
export interface SpreadsheetApi {
  workbook: Workbook
  /** The current revision; re-renders the component on every commit. */
  revision: number
  /** Read a cell's current computed value (a non-reactive point read). */
  getCellValue: (ref: Ref) => CellValue
}

/**
 * Umbrella hook mirroring `useReactTable` as a discoverable entry point. Returns
 * the workbook plus its live `revision` (so the component re-renders on commits)
 * and a bound point reader. Reach for the granular `useCellValue`/`useSheetValues`
 * when you need per-cell/per-region subscriptions instead.
 */
export function useSpreadsheet(workbook: Workbook): SpreadsheetApi {
  const revision = useRevision(workbook)
  return useMemo(
    () => ({
      workbook,
      revision,
      getCellValue: (ref: Ref) => workbook.getCell(ref)?.value ?? null,
    }),
    [workbook, revision],
  )
}
