import { describe, expect, it, vi } from 'vitest'
import { Workbook } from '@tanstack/spreadsheet-core'
import { createSpreadsheetTable } from '../src/index'
import type { Ref } from '@tanstack/spreadsheet-core'

function setup(entries: Array<[number, number, string]> = [], rows = 10) {
  const wb = new Workbook()
  wb.addSheet('s1')
  const ref = (row: number, col: number): Ref => ({ sheet: 's1', row, col })
  wb.applyPatches(entries.flatMap(([r, c, i]) => wb.setInput(ref(r, c), i)))
  const table = createSpreadsheetTable(wb, { sheet: 's1', rows, cols: 6 })
  return { wb, table, ref }
}

// Select a rectangle by A1-style row/col indices (0-based, sheet space).
function select(table: any, r0: number, c0: number, r1: number, c1: number) {
  table.selectCellRange({
    anchorRowId: `r${r0}`,
    anchorColumnId: `col:${c0}`,
    focusRowId: `r${r1}`,
    focusColumnId: `col:${c1}`,
  })
}
const cellVal = (wb: Workbook, r: number, c: number) =>
  wb.getCell({ sheet: 's1', row: r, col: c })?.value ?? null
const cellInput = (wb: Workbook, r: number, c: number) =>
  wb.getCell({ sheet: 's1', row: r, col: c })?.input

describe('v9 table construction & projection', () => {
  it('builds a headless table whose accessors read computed values', () => {
    const { table } = setup([
      [0, 0, '10'],
      [0, 1, '=A1*2'],
    ])
    const rows = table.getRowModel().rows
    expect(rows).toHaveLength(10)
    expect(rows[0]!.getValue('col:0')).toBe(10)
    expect(rows[0]!.getValue('col:1')).toBe(20) // computed
  })
})

describe('selection -> sheet rectangle', () => {
  it('maps the cell selection to sheet coordinates', () => {
    const { table } = setup()
    select(table, 1, 2, 3, 4) // C2:E4 in sheet space
    expect(table.getSelectionRect()).toEqual({ r0: 1, c0: 2, r1: 3, c1: 4 })
  })
})

describe('selection -> sheet rectangle under an active sort', () => {
  it('uses the true sheet extent of the selection, not the display endpoints', () => {
    // Computed values 20,10,30 at sheet rows 0,1,2. Sorting col A ascending
    // reorders the display to r1(10), r0(20), r2(30).
    const { table } = setup(
      [
        [0, 0, '20'],
        [1, 0, '10'],
        [2, 0, '30'],
      ],
      3,
    )
    table.setSorting([{ id: 'col:0', desc: false }])
    expect(table.getRowModel().rows.map((r) => r.original.sheetRow)).toEqual([
      1, 0, 2,
    ])
    // Select the whole display range. Its endpoints are sheet rows 1 and 2, but
    // the selection actually covers sheet rows {1,0,2}; the rect must be the
    // true extent 0..2 (the endpoint-only mapping would wrongly give 1..2).
    select(table, 1, 0, 2, 0) // anchor r1 (top of display), focus r2 (bottom)
    expect(table.getSelectionRect()).toEqual({ r0: 0, c0: 0, r1: 2, c1: 0 })
  })

  it('refuses a selection that is non-contiguous in sheet space', () => {
    // asc by value → display r3(5), r1(10), r0(20), r2(30) = sheet rows 3,1,0,2.
    const { table } = setup(
      [
        [0, 0, '20'],
        [1, 0, '10'],
        [2, 0, '30'],
        [3, 0, '5'],
      ],
      4,
    )
    table.setSorting([{ id: 'col:0', desc: false }])
    expect(table.getRowModel().rows.map((r) => r.original.sheetRow)).toEqual([
      3, 1, 0, 2,
    ])
    // Display rows 0..2 → sheet rows {3,1,0}: a bounding box 0..3 with a gap at
    // row 2, so it is not a solid rectangle — a range verb must not act on it.
    select(table, 3, 0, 0, 0) // anchor r3 (display 0), focus r0 (display 2)
    expect(table.getSelectionRect()).toBeNull()
  })
})

describe('formula bar + commit act on the focused cell', () => {
  it('reads focused input and commits new input', () => {
    const { wb, table } = setup([
      [0, 0, '10'],
      [0, 1, '=A1*2'],
    ])
    table.setFocusedCell('r0', 'col:1')
    expect(table.getFormulaBarValue()).toBe('=A1*2')

    table.commitFocusedCell('=A1*3')
    expect(cellInput(wb, 0, 1)).toBe('=A1*3')
    expect(cellVal(wb, 0, 1)).toBe(30)
    // the table is a live view: the rebuilt row model reflects the new value
    expect(table.getRowModel().rows[0]!.getValue('col:1')).toBe(30)
  })
})

describe('fill handle over the selection', () => {
  it('fills a formula to the right, translating relative refs', () => {
    const { wb, table } = setup([
      [0, 0, '10'],
      [0, 1, '=A1*2'], // B1
    ])
    select(table, 0, 1, 0, 3) // B1:D1
    table.fillRight()
    expect(cellInput(wb, 0, 2)).toBe('=B1*2') // C1
    expect(cellInput(wb, 0, 3)).toBe('=C1*2') // D1
  })

  it('fills up and left from the far edge of the selection', () => {
    const { wb, table } = setup([
      [3, 0, '5'], // A4 (last row of the selection)
      [0, 3, '7'], // D1 (last col of the selection)
    ])
    select(table, 0, 0, 3, 0) // A1:A4 — fillUp seeds from the last row (A4)
    table.fillUp()
    expect(cellVal(wb, 0, 0)).toBe(5) // A1 filled up from A4

    select(table, 0, 0, 0, 3) // A1:D1 — fillLeft seeds from the last col (D1)
    table.fillLeft()
    expect(cellVal(wb, 0, 0)).toBe(7) // A1 filled left from D1
  })
})

describe('reactivity bridge', () => {
  it('reflects an external merge made directly on the workbook', () => {
    const { wb, table } = setup()
    expect(table.getMerges()).toHaveLength(0)
    // Merge made directly on the workbook (another view / an agent tool), not
    // through a table verb — the adapter reads merges from core, live.
    wb.mergeCells('s1', { r0: 0, c0: 0, r1: 0, c1: 2 })
    expect(table.getMerges()).toHaveLength(1)
    expect(table.getMergeAt(0, 1)).toEqual({ r0: 0, c0: 0, r1: 0, c1: 2 })
  })

  it('exposes destroy() to detach the workbook subscription', () => {
    const { table } = setup()
    expect(typeof table.destroy).toBe('function')
    table.destroy() // no throw; idempotent teardown
  })

  it('autoConnect:false constructs without subscribing until connect()', () => {
    const wb = new Workbook()
    wb.addSheet('s1')
    const subscribe = vi.spyOn(wb.atoms.revision, 'subscribe')

    // Construction must be side-effect free: React may build and discard this
    // table (StrictMode / suspension) without ever running cleanup.
    const table = createSpreadsheetTable(
      wb,
      { sheet: 's1', rows: 5, cols: 6 },
      { autoConnect: false },
    )
    expect(subscribe).not.toHaveBeenCalled()

    table.connect()
    expect(subscribe).toHaveBeenCalledTimes(1)
    table.connect() // idempotent — no second subscription
    expect(subscribe).toHaveBeenCalledTimes(1)

    // A StrictMode cleanup→setup cycle: destroy then reconnect.
    table.destroy()
    table.connect()
    expect(subscribe).toHaveBeenCalledTimes(2)
    table.destroy()
  })

  it('subscribes immediately by default (headless callers unchanged)', () => {
    const wb = new Workbook()
    wb.addSheet('s1')
    const subscribe = vi.spyOn(wb.atoms.revision, 'subscribe')
    const table = createSpreadsheetTable(wb, { sheet: 's1', rows: 5, cols: 6 })
    expect(subscribe).toHaveBeenCalledTimes(1)
    table.destroy()
  })

  it('reconciles a revision missed between construct and connect()', () => {
    const wb = new Workbook()
    wb.addSheet('s1')
    const ref = (row: number, col: number): Ref => ({ sheet: 's1', row, col })
    wb.applyPatches(wb.setInput(ref(0, 0), '10'))

    const table = createSpreadsheetTable(
      wb,
      { sheet: 's1', rows: 5, cols: 6 },
      { autoConnect: false },
    )
    // Populate the row model before the external edit, so a stale cache would
    // survive if connect() did not rebuild.
    expect(table.getRowModel().rows[0]!.getValue('col:0')).toBe(10)

    // Edit the workbook while disconnected: the subscription is not live, so
    // nothing invalidates — connect() must catch this revision up.
    wb.applyPatches(wb.setInput(ref(0, 0), '42'))
    table.connect()
    expect(table.getRowModel().rows[0]!.getValue('col:0')).toBe(42)
  })
})

describe('clipboard over the selection', () => {
  it('copies then pastes with formula translation from the copy origin', () => {
    const { wb, table } = setup([
      [0, 0, '100'],
      [0, 1, '=A1*2'], // B1
    ])
    select(table, 0, 1, 0, 1) // copy B1
    const clip = table.copySelection()
    expect(clip).not.toBeNull()

    select(table, 4, 1, 4, 1) // paste target B5
    table.pasteToSelection(clip!)
    expect(cellInput(wb, 4, 1)).toBe('=A5*2')
  })
})

describe('merges', () => {
  it('stores, queries, and clears merge rectangles', () => {
    const { table } = setup()
    select(table, 0, 0, 0, 2) // A1:C1
    const rect = table.mergeSelection()
    expect(rect).toEqual({ r0: 0, c0: 0, r1: 0, c1: 2 })
    expect(table.getMerges()).toHaveLength(1)
    expect(table.getMergeAt(0, 1)).toEqual({ r0: 0, c0: 0, r1: 0, c1: 2 })
    expect(table.getMergeAt(5, 5)).toBeNull()

    select(table, 0, 0, 0, 2)
    table.unmergeSelection()
    expect(table.getMerges()).toHaveLength(0)
  })

  it('drives cellSpanningFeature colspan for a horizontal merge', () => {
    const { table } = setup()
    select(table, 0, 0, 0, 2) // A1:C1
    table.mergeSelection()

    const row0 = table.getRowModel().rows[0]!
    const cells: Array<any> = row0.getAllCells()
    const anchor = cells.find((c) => c.column.id === 'col:0')
    const covered = cells.find((c) => c.column.id === 'col:1')
    expect(anchor.getColSpan()).toBe(3)
    expect(covered.getIsCovered()).toBe(true)
  })
})
