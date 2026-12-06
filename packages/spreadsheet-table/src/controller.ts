/**
 * The v9 adapter: `createSpreadsheetTable` composes cellSelectionFeature +
 * cellSpanningFeature + a `spreadsheetFeature` over a workbook projection and
 * returns a fully typed Table whose instance carries the spreadsheet verbs —
 * the formula bar, cell commit, fill handle, clipboard, and merges. There is a
 * single front door: every operation is `table.*`, like any TanStack feature.
 */

import { constructTable } from '@tanstack/table-core'

import { makeRect } from '@tanstack/spreadsheet-core'

import { makeSpreadsheetFeatures } from './features'
import { buildSheetColumns, buildSheetRows, sheetRowId } from './projection'
import type { SpreadsheetFeatures } from './features'
import type {
  Clipboard,
  CommitResult,
  Rect,
  SheetId,
  Workbook,
} from '@tanstack/spreadsheet-core'
import type { Table, TableFeature } from '@tanstack/table-core'
import type { SharedState, SheetRowProjection, SheetTableConfig } from './types'

/** The plain v9 table type, before the spreadsheet verbs are attached. */
type BaseTable = Table<SpreadsheetFeatures, SheetRowProjection>

/**
 * The spreadsheet verbs attached to the table instance by `spreadsheetFeature`.
 * They act on the *current cell selection* / focused cell.
 */
export interface SpreadsheetTableApi {
  /** The sheet this table projects. */
  getSpreadsheetSheet: () => SheetId
  /** The current selection as a sheet-coordinate rectangle (union of regions). */
  getSelectionRect: () => Rect | null
  /** The raw input (formula text or literal) of the focused cell. */
  getFormulaBarValue: () => string
  /** Commit an input to the focused cell. Returns the commit, or null if no focus. */
  commitFocusedCell: (input: string) => CommitResult | null
  /** Fill down across the selection, seeding from its first row. */
  fillDown: () => CommitResult | null
  /** Fill up across the selection, seeding from its last row. */
  fillUp: () => CommitResult | null
  /** Fill right across the selection, seeding from its first column. */
  fillRight: () => CommitResult | null
  /** Fill left across the selection, seeding from its last column. */
  fillLeft: () => CommitResult | null
  /** Copy the current selection to a Clipboard object. */
  copySelection: () => Clipboard | null
  /** Paste at the selection's top-left, translating formulas from the copy origin. */
  pasteToSelection: (clip: Clipboard | string) => CommitResult | null
  /** Merge the selected cells, replacing any overlapping merges. */
  mergeSelection: () => Rect | null
  /** Clear merges overlapping the selection. */
  unmergeSelection: () => void
  /** A copy of all merge rectangles (read from core, the single source of truth). */
  getMerges: () => Array<Rect>
  /** The merge covering (row, col), or null. */
  getMergeAt: (row: number, col: number) => Rect | null
  /**
   * Explicitly rebuild the row model. Rarely needed — the adapter subscribes to
   * the workbook and rebuilds automatically on every commit (including external
   * edits) — but available when a host mutates outside the workbook.
   */
  refresh: () => void
  /**
   * Start the workbook subscription if it is not already running. Idempotent.
   * The factory calls this automatically unless constructed with
   * `{ autoConnect: false }` — the opt-out React bindings use so the
   * subscription is acquired in an effect rather than during render.
   */
  connect: () => void
  /** Tear down the workbook subscription. Call when the table is discarded. */
  destroy: () => void
}

/** A v9 Table with the spreadsheet verbs attached. */
export type SpreadsheetTable = BaseTable & SpreadsheetTableApi

// -- Geometry / lookup helpers ----------------------------------------------

function unionRect(a: Rect, b: Rect): Rect {
  return makeRect(
    Math.min(a.r0, b.r0),
    Math.min(a.c0, b.c0),
    Math.max(a.r1, b.r1),
    Math.max(a.c1, b.c1),
  )
}

/**
 * Rebuild the row model so accessors re-read the workbook and the memoized
 * cell-span index recomputes against the current merges. Driven by the adapter's
 * workbook subscription (see `createSpreadsheetTable`), so it fires on every
 * commit — verb-driven or external — not from inside each verb.
 */
function invalidate(table: BaseTable): void {
  table.setOptions((prev) => ({ ...prev, data: prev.data.slice() }))
}

function colOfIndex(table: BaseTable, i: number): number | undefined {
  const meta = table.getAllLeafColumns()[i]?.columnDef.meta
  return meta && !meta.isGutter ? meta.col : undefined
}
function rowOfIndex(table: BaseTable, i: number): number | undefined {
  return table.getRowModel().rows[i]?.original.sheetRow
}

/**
 * The sheet-coordinate span of a set of distinct indices, plus whether they are
 * contiguous (a gapless run). Distinct inputs are contiguous iff
 * `max - min + 1 === count`. Computed with a loop, not `Math.min(...xs)`, so a
 * whole-window selection can't overflow the argument limit.
 */
function extent(values: Array<number>): {
  min: number
  max: number
  contiguous: boolean
} {
  let min = values[0]!
  let max = values[0]!
  for (const v of values) {
    if (v < min) min = v
    if (v > max) max = v
  }
  return { min, max, contiguous: max - min + 1 === values.length }
}

/**
 * The current cell selection as a sheet-coordinate rectangle, or null.
 *
 * `getCellSelectionBounds()` reports *display*-order index bounds. Mapping only
 * the endpoints to sheet rows is wrong under an active sort, where a
 * display-contiguous selection is not contiguous in sheet space. So every
 * selected display row/column is mapped to its sheet coordinate and the true
 * extent taken. A range verb (fill/copy/paste/merge) only has a well-defined
 * meaning on a solid rectangle, so a selection that maps to a non-contiguous
 * set of sheet rows/columns (a sorted scramble) yields null rather than
 * silently operating on the unselected cells inside its bounding box.
 */
function selectionRect(table: BaseTable): Rect | null {
  let rect: Rect | null = null
  for (const b of table.getCellSelectionBounds()) {
    const rows: Array<number> = []
    for (let i = b.minRowIndex; i <= b.maxRowIndex; i++) {
      const r = rowOfIndex(table, i)
      if (r != null) rows.push(r)
    }
    const cols: Array<number> = []
    for (let i = b.minColumnIndex; i <= b.maxColumnIndex; i++) {
      const c = colOfIndex(table, i)
      if (c != null) cols.push(c)
    }
    if (rows.length === 0 || cols.length === 0) continue
    const rowExtent = extent(rows)
    const colExtent = extent(cols)
    if (!rowExtent.contiguous || !colExtent.contiguous) return null
    const rr = makeRect(
      rowExtent.min,
      colExtent.min,
      rowExtent.max,
      colExtent.max,
    )
    rect = rect ? unionRect(rect, rr) : rr
  }
  return rect
}

function focusedRef(table: BaseTable): { row: number; col: number } | null {
  const cell = table.getFocusedCell()
  if (!cell) return null
  const meta = cell.column.columnDef.meta
  if (!meta || meta.isGutter) return null
  return { row: cell.row.original.sheetRow, col: meta.col }
}

// -- Verbs -------------------------------------------------------------------

function formulaBarValue(table: BaseTable, shared: SharedState): string {
  const ref = focusedRef(table)
  if (!ref) return ''
  return (
    shared.workbook.getCell({ sheet: shared.sheet, row: ref.row, col: ref.col })
      ?.input ?? ''
  )
}

function commitFocusedCell(
  table: BaseTable,
  shared: SharedState,
  input: string,
): CommitResult | null {
  const ref = focusedRef(table)
  if (!ref) return null
  const target = { sheet: shared.sheet, row: ref.row, col: ref.col }
  // The workbook commit bumps `revision`; the adapter's subscription rebuilds
  // the row model (no manual `invalidate` here — that is the retired hack).
  return shared.workbook.applyPatches(shared.workbook.setInput(target, input))
}

function applyFill(
  shared: SharedState,
  source: Rect,
  target: Rect,
): CommitResult {
  return shared.workbook.applyPatches(
    shared.workbook.buildFillPatches(shared.sheet, source, target),
  )
}

function fillDown(table: BaseTable, shared: SharedState): CommitResult | null {
  const rect = selectionRect(table)
  if (!rect) return null
  return applyFill(shared, makeRect(rect.r0, rect.c0, rect.r0, rect.c1), rect)
}
function fillUp(table: BaseTable, shared: SharedState): CommitResult | null {
  const rect = selectionRect(table)
  if (!rect) return null
  return applyFill(shared, makeRect(rect.r1, rect.c0, rect.r1, rect.c1), rect)
}
function fillRight(table: BaseTable, shared: SharedState): CommitResult | null {
  const rect = selectionRect(table)
  if (!rect) return null
  return applyFill(shared, makeRect(rect.r0, rect.c0, rect.r1, rect.c0), rect)
}
function fillLeft(table: BaseTable, shared: SharedState): CommitResult | null {
  const rect = selectionRect(table)
  if (!rect) return null
  return applyFill(shared, makeRect(rect.r0, rect.c1, rect.r1, rect.c1), rect)
}

function copySelection(
  table: BaseTable,
  shared: SharedState,
): Clipboard | null {
  const rect = selectionRect(table)
  if (!rect) return null
  return shared.workbook.copyRange(shared.sheet, rect)
}

function pasteToSelection(
  table: BaseTable,
  shared: SharedState,
  clip: Clipboard | string,
): CommitResult | null {
  const rect = selectionRect(table)
  if (!rect) return null
  const target = { sheet: shared.sheet, row: rect.r0, col: rect.c0 }
  return shared.workbook.applyPatches(
    shared.workbook.buildPastePatches(target, clip, rect),
  )
}

function mergeSelection(table: BaseTable, shared: SharedState): Rect | null {
  const rect = selectionRect(table)
  if (!rect) return null
  shared.workbook.mergeCells(shared.sheet, rect)
  return rect
}

function unmergeSelection(table: BaseTable, shared: SharedState): void {
  const rect = selectionRect(table)
  if (!rect) return
  shared.workbook.unmergeCells(shared.sheet, rect)
}

// -- Feature + factory -------------------------------------------------------

/** A TableFeature that hangs the shared state and the spreadsheet verbs off the table. */
function makeSpreadsheetFeature(shared: SharedState): TableFeature {
  return {
    initTableInstanceData: (table) => {
      ;(table as unknown as { _spreadsheet: SharedState })._spreadsheet = shared
    },
    constructTableAPIs: (table) => {
      const api = table as unknown as SpreadsheetTable
      api.getSpreadsheetSheet = () => shared.sheet
      api.getSelectionRect = () => selectionRect(api)
      api.getFormulaBarValue = () => formulaBarValue(api, shared)
      api.commitFocusedCell = (input) => commitFocusedCell(api, shared, input)
      api.fillDown = () => fillDown(api, shared)
      api.fillUp = () => fillUp(api, shared)
      api.fillRight = () => fillRight(api, shared)
      api.fillLeft = () => fillLeft(api, shared)
      api.copySelection = () => copySelection(api, shared)
      api.pasteToSelection = (clip) => pasteToSelection(api, shared, clip)
      api.mergeSelection = () => mergeSelection(api, shared)
      api.unmergeSelection = () => unmergeSelection(api, shared)
      api.getMerges = () => shared.workbook.getMerges(shared.sheet)
      api.getMergeAt = (row, col) =>
        shared.workbook.getMergeAt(shared.sheet, row, col) ?? null
    },
  }
}

/** Options for {@link createSpreadsheetTable}. */
export interface CreateSpreadsheetTableOptions {
  /**
   * Subscribe to the workbook immediately (default `true`). Pass `false` to
   * construct the table without any side effect and acquire the subscription
   * later via `table.connect()` — the React bindings do this so the
   * subscription lives in an effect, not in render (where React may discard a
   * memoized table without ever running its cleanup).
   */
  autoConnect?: boolean
}

/**
 * Build a headless v9 table over a workbook sheet window. The returned table is
 * a standard TanStack Table instance with the spreadsheet verbs attached.
 */
export function createSpreadsheetTable(
  workbook: Workbook,
  config: SheetTableConfig,
  opts: CreateSpreadsheetTableOptions = {},
): SpreadsheetTable {
  const shared: SharedState = { workbook, sheet: config.sheet }

  const features = makeSpreadsheetFeatures()
  // The custom feature's key is not part of the `TableFeatures` union, so this
  // single assignment is the one place a cast is genuinely unavoidable.
  ;(features as Record<string, unknown>).spreadsheetFeature =
    makeSpreadsheetFeature(shared)

  const table = constructTable<SpreadsheetFeatures, SheetRowProjection>({
    features,
    data: buildSheetRows(config.rows),
    columns: buildSheetColumns(shared, config.cols, config.gutter !== false),
    getRowId: sheetRowId,
  })
  const api = table as SpreadsheetTable

  // The reactivity bridge: the adapter subscribes to the workbook itself and
  // rebuilds the row model on every commit — so an external edit (another view,
  // an agent tool, an async settle) reaches this open table without waiting for
  // one of its own verbs. `refresh` is the same rebuild, exposed for host use.
  let sub: { unsubscribe: () => void } | null = null
  api.refresh = () => invalidate(table)
  api.connect = () => {
    if (sub) return
    sub = workbook.atoms.revision.subscribe(() => invalidate(table))
    // Reconcile any revision that landed between construction and connect():
    // the subscription was not live for it, so rebuild once to catch up. In the
    // React path there is a construct→effect gap; the default path connects
    // synchronously and this is a harmless no-op rebuild.
    invalidate(table)
  }
  api.destroy = () => {
    sub?.unsubscribe()
    sub = null
  }

  if (opts.autoConnect !== false) api.connect()

  return api
}
