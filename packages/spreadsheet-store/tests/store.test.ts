/**
 * M12 — Store interop + virtual sheets (§6). Cell/range facades notify with lazy
 * materialisation; an external Store sheet referenced by a formula recalcs on
 * store update; a cross-boundary cycle is detected/rejected; Tier-1 staging
 * writes via inputs only.
 */

import { describe, expect, it } from 'vitest'
import { Store } from '@tanstack/store'
import { Workbook } from '@tanstack/spreadsheet-core'
import {
  attachVirtualSheet,
  cellValueFacade,
  provenanceOf,
  rangeFacade,
  stageData,
  storeSheet,
  writeCells,
} from '../src/index'
import type { CellValue, Ref } from '@tanstack/spreadsheet-core'

const ref = (row: number, col: number, sheet = 's1'): Ref => ({
  sheet,
  row,
  col,
})

function wb() {
  const w = new Workbook()
  w.addSheet('s1')
  return w
}

// ---------------------------------------------------------------------------
// §6.1 facades
// ---------------------------------------------------------------------------

describe('M12 cell/range facades', () => {
  it('a cell facade is a real read-only atom that recomputes on commit', () => {
    const w = wb()
    w.applyPatches([
      ...w.setInput(ref(0, 0), '10'),
      ...w.setInput(ref(0, 1), '=A1*2'),
    ])

    const a1 = cellValueFacade(w, ref(0, 0))
    const b1 = cellValueFacade(w, ref(0, 1))
    // lazy materialisation: same atom for the same cell (subscriptions coalesce)
    expect(cellValueFacade(w, ref(0, 0))).toBe(a1)
    // genuinely read-only: a ReadonlyAtom has no `set`
    expect('set' in a1).toBe(false)

    expect(a1.get()).toBe(10)
    expect(b1.get()).toBe(20)

    const seen: Array<CellValue> = []
    const sub = b1.subscribe(() => seen.push(b1.get()))

    writeCells(w, [{ ref: ref(0, 0), value: 21 }]) // write path (the honest one)
    expect(a1.get()).toBe(21)
    expect(b1.get()).toBe(42)
    expect(seen).toEqual([42]) // dependent atom recomputed once

    sub.unsubscribe()
  })

  it('range facade projects a 2D grid and batches writes into one transaction', () => {
    const w = wb()
    w.applyPatches([
      ...w.setInput(ref(0, 0), '1'),
      ...w.setInput(ref(0, 1), '2'),
      ...w.setInput(ref(1, 0), '3'),
      ...w.setInput(ref(1, 1), '=A1+A2'),
    ])
    const region = rangeFacade(w, 's1', { r0: 0, c0: 0, r1: 1, c1: 1 })
    expect(region.get()).toEqual([
      [1, 2],
      [3, 4],
    ])

    let notifies = 0
    const sub = region.subscribe(() => notifies++)
    writeCells(w, [
      { ref: ref(0, 0), value: 10 },
      { ref: ref(1, 0), value: 20 },
    ])
    expect(region.get()).toEqual([
      [10, 2],
      [20, 30],
    ])
    expect(notifies).toBe(1) // one transaction → one notification
    sub.unsubscribe()
  })
})

// ---------------------------------------------------------------------------
// §6.2 virtual sheets
// ---------------------------------------------------------------------------

describe('M12 store-backed virtual sheets', () => {
  it('a formula referencing an external Store sheet recalcs on store update', () => {
    const w = wb()
    const store = new Store({ usd: 100, eur: 90 })
    // map row 0 col 0 -> usd, row 0 col 1 -> eur
    const detach = storeSheet(w, 'FX', store, (s, row, col) =>
      row === 0 ? (col === 0 ? s.usd : col === 1 ? s.eur : null) : null,
    )

    w.applyPatches(w.setInput(ref(0, 0), '=FX!A1 + FX!B1'))
    expect(w.getCell(ref(0, 0))?.value).toBe(190)

    // update the store → dependent formula recalculates
    store.setState((s) => ({ ...s, usd: 150 }))
    expect(w.getCell(ref(0, 0))?.value).toBe(240)

    detach()
    expect(w.hasVirtualSheet('FX')).toBe(false)
  })

  it('rejects a cross-boundary cycle (store update re-enters recalc)', () => {
    const w = wb()
    attachVirtualSheet(w, 'Ext', { read: () => 1, subscribe: () => () => {} })
    w.applyPatches(w.setInput(ref(0, 1), '=Ext!A1 + 1')) // B1 reads the virtual sheet

    // A region subscriber that writes back by re-entering recalc on the boundary.
    const unsub = w.subscribeRegion(
      's1',
      { r0: 0, c0: 1, r1: 0, c1: 1 },
      () => {
        w.recalcVirtual('Ext')
      },
    )

    expect(() => w.recalcVirtual('Ext')).toThrow(/cross-boundary cycle/)
    unsub()
  })
})

// ---------------------------------------------------------------------------
// §6.3 Tier-1 staging
// ---------------------------------------------------------------------------

describe('M12 Tier-1 staging', () => {
  it('writes endpoint data as inputs only, with provenance outside the grid', () => {
    const w = new Workbook()
    w.addSheet('src')
    w.addSheet('model')

    stageData(
      w,
      'src',
      [
        ['Region', 'Spend'],
        ['NA', 1200],
        ['EU', 800],
      ],
      { provenance: { endpoint: 'https://api/spend', fetchedAt: 1 } },
    )

    // model references the source sheet
    w.applyPatches(w.setInput(ref(0, 0, 'model'), '=SUM(src!B2:B3)'))
    expect(w.getCell(ref(0, 0, 'model'))?.value).toBe(2000)

    // staged cells are inputs (literals), never formulas
    expect(w.getCell(ref(1, 0, 'src'))?.kind).toBe('literal')
    expect(provenanceOf(w, 'src')).toEqual({
      endpoint: 'https://api/spend',
      fetchedAt: 1,
    })
  })

  it('escapes a formula-looking string so an endpoint cannot inject a formula', () => {
    const w = new Workbook()
    w.addSheet('src')
    stageData(w, 'src', [['=SUM(A1:A9)']])
    const cell = w.getCell(ref(0, 0, 'src'))
    expect(cell?.kind).toBe('literal')
    expect(cell?.value).toBe('=SUM(A1:A9)') // kept as text, not evaluated
  })
})
