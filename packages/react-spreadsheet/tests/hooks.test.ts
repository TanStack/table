// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { act, cleanup, render } from '@testing-library/react'
import { Workbook } from '@tanstack/spreadsheet-core'
import {
  useCell,
  useCellValue,
  useRevision,
  useSheetValues,
  useSpreadsheet,
} from '../src/index'
import { useSpreadsheetTable } from '../src/table'
import type { Ref } from '@tanstack/spreadsheet-core'
import type { SpreadsheetApi } from '../src/index'

afterEach(cleanup)

function makeWb() {
  const w = new Workbook()
  w.addSheet('s1')
  return w
}
const ref = (row: number, col: number): Ref => ({ sheet: 's1', row, col })
const commit = (w: Workbook, r: number, c: number, input: string) =>
  act(() => {
    w.applyPatches(w.setInput(ref(r, c), input))
  })

describe('useCellValue', () => {
  function CellView({ wb, r, c }: { wb: Workbook; r: number; c: number }) {
    const v = useCellValue(wb, ref(r, c))
    return h('span', { 'data-testid': 'cell' }, String(v))
  }

  it('re-renders when a dependency recomputes the cell', () => {
    const wb = makeWb()
    wb.applyPatches([
      ...wb.setInput(ref(0, 0), '10'),
      ...wb.setInput(ref(0, 1), '=A1*2'),
    ])
    const { getByTestId } = render(h(CellView, { wb, r: 0, c: 1 }))
    expect(getByTestId('cell').textContent).toBe('20')

    commit(wb, 0, 0, '30') // edit A1; B1 (=A1*2) recomputes to 60
    expect(getByTestId('cell').textContent).toBe('60')
  })

  it('does not re-render for changes outside the observed cell', () => {
    const wb = makeWb()
    let renders = 0
    function Counter({ wb }: { wb: Workbook }) {
      renders++
      const v = useCellValue(wb, ref(0, 0))
      return h('span', null, String(v))
    }
    render(h(Counter, { wb }))
    const before = renders
    commit(wb, 5, 5, 'far away')
    expect(renders).toBe(before) // no re-render
  })
})

describe('useCell (whole cell)', () => {
  function WholeCell({ wb, r, c }: { wb: Workbook; r: number; c: number }) {
    const cell = useCell(wb, ref(r, c))
    return h(
      'span',
      { 'data-testid': 'cell' },
      `${cell.kind}|${cell.input}|${cell.display}|${cell.pending}`,
    )
  }

  it('exposes input, kind, format-aware display, and pending', () => {
    const wb = makeWb()
    wb.applyPatches(wb.setInput(ref(0, 0), '=1/0')) // an error cell
    wb.setFormat(ref(0, 1), '0.00%')
    wb.applyPatches(wb.setInput(ref(0, 1), '0.5'))

    const err = render(h(WholeCell, { wb, r: 0, c: 0 }))
    // formula cell, display is the error code, not [object Object]
    expect(err.container.textContent).toBe('formula|=1/0|#DIV/0!|false')
    cleanup()

    const pct = render(h(WholeCell, { wb, r: 0, c: 1 }))
    // literal cell honouring the per-cell percent format
    expect(pct.container.textContent).toBe('literal|0.5|50.00%|false')
  })
})

describe('useSpreadsheetTable reactivity bridge', () => {
  function Grid({ wb }: { wb: Workbook }) {
    const table = useSpreadsheetTable(wb, {
      sheet: 's1',
      rows: 3,
      cols: 3,
    })
    const v = table.getRowModel().rows[0]!.getValue('col:0')
    return h('span', { 'data-testid': 'a1' }, String(v))
  }

  it('an external workbook edit appears in an open grid without a table verb', () => {
    const wb = makeWb()
    wb.applyPatches(wb.setInput(ref(0, 0), '1'))
    const { getByTestId } = render(h(Grid, { wb }))
    expect(getByTestId('a1').textContent).toBe('1')

    // edit the workbook directly (an agent tool / another view), not via a verb
    commit(wb, 0, 0, '42')
    expect(getByTestId('a1').textContent).toBe('42')
  })
})

describe('useRevision', () => {
  it('increments on each commit', () => {
    const wb = makeWb()
    function RevView({ wb }: { wb: Workbook }) {
      return h('span', { 'data-testid': 'rev' }, String(useRevision(wb)))
    }
    const { getByTestId } = render(h(RevView, { wb }))
    const start = Number(getByTestId('rev').textContent)
    commit(wb, 0, 0, 'a')
    expect(Number(getByTestId('rev').textContent)).toBe(start + 1)
  })
})

describe('useSpreadsheet', () => {
  it('wraps a prebuilt workbook: revision bumps, getCellValue reads', () => {
    const wb = makeWb()
    wb.applyPatches(wb.setInput(ref(0, 0), '41'))
    let api: SpreadsheetApi | undefined
    function View({ wb }: { wb: Workbook }) {
      api = useSpreadsheet(wb)
      return h('span', { 'data-testid': 'rev' }, String(api.revision))
    }
    const { getByTestId } = render(h(View, { wb }))
    expect(api!.workbook).toBe(wb)
    expect(api!.getCellValue(ref(0, 0))).toBe(41)
    const before = Number(getByTestId('rev').textContent)

    commit(wb, 0, 0, '42')
    expect(Number(getByTestId('rev').textContent)).toBe(before + 1)
    expect(api!.getCellValue(ref(0, 0))).toBe(42)
  })

  it('constructs and owns a workbook from options (useReactTable-style)', () => {
    let api: SpreadsheetApi | undefined
    function View() {
      api = useSpreadsheet({})
      return null
    }
    render(h(View))
    // A full default workbook — every default capability's method is present.
    expect(typeof api!.workbook.addSheet).toBe('function')
    expect(typeof api!.workbook.mergeCells).toBe('function')
    api!.workbook.addSheet('s1')
    api!.workbook.applyPatches(
      api!.workbook.setInput({ sheet: 's1', row: 0, col: 0 }, '=1+1'),
    )
    expect(api!.getCellValue({ sheet: 's1', row: 0, col: 0 })).toBe(2)
  })
})

describe('server rendering', () => {
  it('renders a cell to static markup with no DOM', () => {
    const wb = makeWb()
    wb.applyPatches(wb.setInput(ref(0, 0), '=6*7'))
    function Cell({ wb }: { wb: Workbook }) {
      return h('span', null, String(useCellValue(wb, ref(0, 0))))
    }
    expect(renderToStaticMarkup(h(Cell, { wb }))).toBe('<span>42</span>')
  })
})

describe('useSpreadsheetTable cleanup', () => {
  it('tears down its workbook subscription on unmount', () => {
    const wb = makeWb()
    wb.applyPatches(wb.setInput(ref(0, 0), '1'))
    let renders = 0
    function Grid() {
      renders++
      const table = useSpreadsheetTable(wb, { sheet: 's1', rows: 2, cols: 2 })
      return h(
        'span',
        null,
        String(table.getRowModel().rows[0]!.getValue('col:0')),
      )
    }
    const { unmount } = render(h(Grid))
    const before = renders
    unmount()
    // After unmount the revision subscription is gone: an external commit must
    // not re-render the unmounted component (and must not throw).
    commit(wb, 0, 0, '99')
    expect(renders).toBe(before)
  })
})

describe('useSheetValues', () => {
  it('exposes a dense grid that updates on region changes', () => {
    const wb = makeWb()
    function GridView({ wb }: { wb: Workbook }) {
      const grid = useSheetValues(wb, {
        sheet: 's1',
        rect: { r0: 0, c0: 0, r1: 1, c1: 1 },
      })
      return h('span', { 'data-testid': 'grid' }, JSON.stringify(grid))
    }
    const { getByTestId } = render(h(GridView, { wb }))
    expect(getByTestId('grid').textContent).toBe('[[null,null],[null,null]]')

    commit(wb, 1, 1, '=1+1')
    expect(getByTestId('grid').textContent).toBe('[[null,null],[null,2]]')
  })
})
