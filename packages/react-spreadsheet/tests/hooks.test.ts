// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { createElement as h } from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { Workbook } from '@tanstack/spreadsheet-core'
import {
  useCell,
  useCellValue,
  useRevision,
  useSheetValues,
} from '../src/index'
import { useInteriorTableComponent, useSpreadsheetTable } from '../src/table'
import type { Ref } from '@tanstack/spreadsheet-core'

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

  it('keeps the deprecated useInteriorTableComponent alias', () => {
    expect(useInteriorTableComponent).toBe(useSpreadsheetTable)
  })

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
