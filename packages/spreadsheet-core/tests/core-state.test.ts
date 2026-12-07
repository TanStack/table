import { describe, expect, it } from 'vitest'
import { Workbook } from '../src/workbook'
import { makeRect } from '../src/addr'
import type { Ref } from '../src/types'

const A = (row: number, col: number, sheet = 's1'): Ref => ({ sheet, row, col })

function wb() {
  const w = new Workbook()
  w.addSheet('s1')
  return w
}

describe('core sugar', () => {
  it('set / setMany compose setInput + applyPatches, accepting A1 strings', () => {
    const w = wb()
    w.set('A1', '10')
    w.set({ sheet: 's1', row: 1, col: 0 }, '=A1*2')
    expect(w.getCell(A(0, 0))?.value).toBe(10)
    expect(w.getCell(A(1, 0))?.value).toBe(20)

    w.setMany([
      { ref: 'A1', input: '5' },
      { ref: 's1!B1', input: '=A1+1' },
    ])
    expect(w.getCell(A(0, 1))?.value).toBe(6)
  })

  it('a quoted sheet name in an A1 string resolves', () => {
    const w = new Workbook()
    w.addSheet('My Sheet')
    w.set("'My Sheet'!A1", '42')
    expect(w.getCell({ sheet: 'My Sheet', row: 0, col: 0 })?.value).toBe(42)
  })

  it('rangeToTSV throws on an unknown sheet (invalid operation)', () => {
    const w = wb()
    expect(() => w.rangeToTSV('nope', makeRect(0, 0, 1, 1))).toThrow(
      /unknown sheet/,
    )
  })
})

describe('CommitResult carries sheet identity', () => {
  it('recalculated and cycles are workbook-global Refs across sheets', () => {
    const w = wb()
    w.addSheet('s2')
    w.set('s2!A1', '1')
    const res = w.set('A1', '=s2!A1+1') // s1!A1 depends on s2!A1
    // recalculated includes the edited cell with its sheet
    expect(res.recalculated).toContainEqual({ sheet: 's1', row: 0, col: 0 })
    // changing s2!A1 recalcs s1!A1 — both sheets appear, none flattened
    const res2 = w.set('s2!A1', '5')
    const sheets = new Set(res2.recalculated.map((r) => r.sheet))
    expect(sheets.has('s2')).toBe(true)
    expect(sheets.has('s1')).toBe(true)
  })

  it('cycles report Refs', () => {
    const w = wb()
    w.set('A1', '=B1')
    const res = w.set('B1', '=A1')
    expect(res.cycles.length).toBeGreaterThan(0)
    expect(res.cycles[0]![0]).toHaveProperty('sheet', 's1')
  })
})

describe('public graph queries', () => {
  it('precedentsOf and dependentsOf read the real graph', () => {
    const w = wb()
    w.set('A1', '10')
    w.set('A2', '20')
    w.set('B1', '=A1+SUM(A1:A2)')

    const prec = w.precedentsOf(A(0, 1)) // B1
    expect(prec.cells).toContainEqual(A(0, 0)) // A1 scalar
    expect(prec.ranges.length).toBe(1) // A1:A2

    expect(w.dependentsOf(A(0, 0))).toContainEqual(A(0, 1)) // A1 -> B1 (scalar + range)
  })
})

describe('merges are workbook-owned', () => {
  it('two views (two reads) of one workbook see the same merges', () => {
    const w = wb()
    w.mergeCells('s1', makeRect(0, 0, 0, 2))
    // simulate two independent "views" reading core
    const viewA = w.getMerges('s1')
    const viewB = w.getMerges('s1')
    expect(viewA).toEqual([{ r0: 0, c0: 0, r1: 0, c1: 2 }])
    expect(viewB).toEqual(viewA)
    // copy-returning: mutating one does not affect core
    viewA.pop()
    expect(w.getMerges('s1')).toHaveLength(1)
  })

  it('merging replaces overlapping merges; unmerge clears intersecting', () => {
    const w = wb()
    w.mergeCells('s1', makeRect(0, 0, 1, 1))
    w.mergeCells('s1', makeRect(0, 0, 2, 2)) // overlaps -> replaces
    expect(w.getMerges('s1')).toEqual([{ r0: 0, c0: 0, r1: 2, c1: 2 }])
    expect(w.getMergeAt('s1', 1, 1)).toEqual({ r0: 0, c0: 0, r1: 2, c1: 2 })
    w.unmergeCells('s1', makeRect(1, 1, 1, 1))
    expect(w.getMerges('s1')).toEqual([])
  })
})

describe('virtual sheets: unified existence', () => {
  it('lists alongside real sheets (flagged) and getCell reads through', () => {
    const w = wb()
    w.addVirtualSheet('ext', {
      getCell: (r, c) => (r === 0 && c === 0 ? 99 : null),
    })
    expect(w.listSheets()).toEqual([
      { id: 's1', kind: 'real', readOnly: false },
      { id: 'ext', kind: 'virtual', readOnly: true },
    ])
    // getCell returns the value formulas already see
    expect(w.getCell({ sheet: 'ext', row: 0, col: 0 })?.value).toBe(99)
    w.set('A1', '=ext!A1+1')
    expect(w.getCell(A(0, 0))?.value).toBe(100)
  })

  it('writing to a virtual sheet throws a clear error', () => {
    const w = wb()
    w.addVirtualSheet('ext', { getCell: () => null })
    expect(() => w.setInput({ sheet: 'ext', row: 0, col: 0 }, '1')).toThrow(
      /read-only virtual sheet/,
    )
  })
})
