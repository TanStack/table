/**
 * React bindings built on `@tanstack/react-store`'s `useSelector` — the same
 * read primitive `@tanstack/react-table` uses. Each hook selects from a source
 * that exposes `get`/`subscribe`: either the workbook's `revision` atom (coarse,
 * every commit) or a `subscribeRegion`-backed source (fine, only the observed
 * region). `useSelector`'s `compare` keeps a component from re-rendering unless
 * its selected value actually changed.
 */

import { useMemo, useState } from 'react'
import { useSelector } from '@tanstack/react-store'
import {
  Workbook,
  createWorkbook,
  formatValue,
  isPending,
} from '@tanstack/spreadsheet-core'
import type { UseSelectorOptions } from '@tanstack/react-store'
import type {
  CellValue,
  Rect,
  Ref,
  SheetId,
  WorkbookOptions,
} from '@tanstack/spreadsheet-core'

/**
 * A `useSelector` source: `get()` plus a `subscribe()` whose listener matches
 * react-store's `SelectionSource` shape (it receives the value, which our
 * region subscription supplies by re-reading).
 */
interface Source<T> {
  get: () => T
  subscribe: (listener: (value: T) => void) => { unsubscribe: () => void }
}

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
 * A `useSelector` source over a single sheet region: it reads via `read` and
 * wakes only when `subscribeRegion` fires for that rect — the per-region perf
 * primitive, so an unrelated commit never re-runs the selector.
 */
function useRegionSource<T>(
  workbook: Workbook,
  sheet: SheetId,
  rect: Rect,
  read: () => T,
): Source<T> {
  const { r0, c0, r1, c1 } = rect
  return useMemo<Source<T>>(
    () => ({
      get: read,
      subscribe: (listener) => ({
        unsubscribe: workbook.subscribeRegion(sheet, { r0, c0, r1, c1 }, () =>
          listener(read()),
        ),
      }),
    }),
    // `read` closes over the same (workbook, sheet, coords); rebuild with them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [workbook, sheet, r0, c0, r1, c1],
  )
}

/** The workbook's monotonically-increasing revision. Re-renders on any commit. */
export function useRevision(workbook: Workbook): number {
  return useSelector(workbook.atoms.revision)
}

/** The computed value of one cell. Re-renders only when that value changes. */
export function useCellValue(workbook: Workbook, ref: Ref): CellValue {
  const { sheet, row, col } = ref
  const source = useRegionSource<CellValue>(
    workbook,
    sheet,
    { r0: row, c0: col, r1: row, c1: col },
    () => workbook.getCell({ sheet, row, col })?.value ?? null,
  )
  return useSelector(source, (v) => v, { compare: cellEqual })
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

function cellViewEqual(a: CellView, b: CellView): boolean {
  return (
    a.input === b.input &&
    a.kind === b.kind &&
    a.display === b.display &&
    a.pending === b.pending &&
    cellEqual(a.value, b.value)
  )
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
  const source = useRegionSource<CellView>(
    workbook,
    sheet,
    { r0: row, c0: col, r1: row, c1: col },
    () => {
      const cell = workbook.getCell({ sheet, row, col })
      const value = cell?.value ?? null
      return {
        input: cell?.input ?? '',
        kind: cell?.kind,
        value,
        display: formatValue(value, workbook.getFormat({ sheet, row, col })),
        pending: isPending(value),
      }
    },
  )
  return useSelector(source, (v) => v, { compare: cellViewEqual })
}

function gridEqual(
  a: Array<Array<CellValue>>,
  b: Array<Array<CellValue>>,
): boolean {
  if (a.length !== b.length) return false
  for (let r = 0; r < a.length; r++) {
    const ra = a[r]!
    const rb = b[r]!
    if (ra.length !== rb.length) return false
    for (let c = 0; c < ra.length; c++) {
      if (!cellEqual(ra[c]!, rb[c]!)) return false
    }
  }
  return true
}

/**
 * A dense 2D snapshot of computed values across `rect`, rebuilt when any cell in
 * the region changes. Handy for rendering a virtualized window. `gridEqual`
 * keeps the returned grid referentially stable between commits that don't change
 * the region's values.
 */
export function useSheetValues(
  workbook: Workbook,
  options: { sheet: SheetId; rect: Rect },
): Array<Array<CellValue>> {
  const { sheet, rect } = options
  const { r0, c0, r1, c1 } = rect
  const source = useRegionSource<Array<Array<CellValue>>>(
    workbook,
    sheet,
    rect,
    () => {
      const grid: Array<Array<CellValue>> = []
      for (let r = r0; r <= r1; r++) {
        const row: Array<CellValue> = []
        for (let c = c0; c <= c1; c++) {
          row.push(workbook.getCell({ sheet, row: r, col: c })?.value ?? null)
        }
        grid.push(row)
      }
      return grid
    },
  )
  const options2: UseSelectorOptions<Array<Array<CellValue>>> = {
    compare: gridEqual,
  }
  return useSelector(source, (g) => g, options2)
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
 *
 * Pass a prebuilt `Workbook` to drive one the caller owns, or pass
 * `WorkbookOptions` to have the hook construct and own one (like
 * `useReactTable`); construction happens once and ignores later option changes.
 */
export function useSpreadsheet(workbook: Workbook): SpreadsheetApi
export function useSpreadsheet(options: WorkbookOptions): SpreadsheetApi
export function useSpreadsheet(
  workbookOrOptions: Workbook | WorkbookOptions,
): SpreadsheetApi {
  // Construct-and-own when given options; use the instance directly otherwise.
  // A fresh options object per render must not rebuild the workbook, so the
  // construction decision is frozen on first render (useState initializer).
  const [owned] = useState(() =>
    workbookOrOptions instanceof Workbook
      ? null
      : createWorkbook(workbookOrOptions),
  )
  const workbook = owned ?? (workbookOrOptions as Workbook)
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
