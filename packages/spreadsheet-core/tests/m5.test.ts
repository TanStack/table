import { describe, expect, it } from 'vitest'
import { parse } from '../src/parser'
import { serialize } from '../src/serialize'
import { buildFillPatches, translateFormula } from '../src/fill'
import {
  buildPastePatches,
  copyRange,
  parseTsv,
  rangeToTSV,
} from '../src/clipboard'
import { makeRect } from '../src/addr'
import { err } from '../src/eval'
import { Workbook } from '../src/workbook'
import type { CellValue, Ref } from '../src/types'
import type { VisibilityPort } from '../src/ports'

function wb(opts?: ConstructorParameters<typeof Workbook>[0]) {
  const w = new Workbook(opts)
  w.addSheet('s1')
  return w
}
const ref = (row: number, col: number, sheet = 's1'): Ref => ({
  sheet,
  row,
  col,
})
function set(w: Workbook, ...e: Array<[number, number, string]>) {
  return w.applyPatches(e.flatMap(([r, c, i]) => w.setInput(ref(r, c), i)))
}
const input = (w: Workbook, r: number, c: number) => w.getCell(ref(r, c))?.input
const val = (w: Workbook, r: number, c: number): CellValue =>
  w.getCell(ref(r, c))?.value ?? null

describe('serialize round-trips the AST', () => {
  const forms = [
    '=(1+2)*3',
    '=-2^2',
    '=2^3^2',
    '=1&2=3',
    '=A1+B$2*$C$3',
    '=SUM(A1:A10)',
    '=A:A',
    "=Sheet2!A1+'My Sheet'!B2",
  ]
  it.each(forms)('%s', (f) => {
    const once = serialize(parse(f), { leadingEquals: true })
    // structurally stable: serialize(parse(x)) is a fixed point
    expect(serialize(parse(once), { leadingEquals: true })).toBe(once)
    expect(parse(once)).toEqual(parse(f))
  })

  it('inserts only the parentheses needed', () => {
    expect(serialize(parse('=1+2*3'))).toBe('1+2*3')
    expect(serialize(parse('=(1+2)*3'))).toBe('(1+2)*3')
  })
})

describe('translateFormula', () => {
  it('moves relative refs, anchors absolute refs', () => {
    expect(translateFormula('=A1*2', 1, 0)).toBe('=A2*2')
    expect(translateFormula('=$A$1*2', 5, 5)).toBe('=$A$1*2')
    expect(translateFormula('=$A1+B$2', 1, 1)).toBe('=$A2+C$2')
  })
  it('turns off-sheet refs into #REF!', () => {
    expect(translateFormula('=A1', -1, 0)).toBe('=#REF!')
  })
})

describe('buildFillPatches', () => {
  it('fills a formula down, translating relative refs', () => {
    const w = wb()
    set(w, [0, 0, '10'], [1, 0, '20'], [2, 0, '30'], [0, 1, '=A1*2'])
    w.applyPatches(
      buildFillPatches(w, 's1', makeRect(0, 1, 0, 1), makeRect(0, 1, 2, 1)),
    )
    expect(input(w, 1, 1)).toBe('=A2*2')
    expect(input(w, 2, 1)).toBe('=A3*2')
    expect(val(w, 2, 1)).toBe(60)
  })

  it('extends a numeric arithmetic series', () => {
    const w = wb()
    set(w, [0, 0, '1'], [1, 0, '2'])
    w.applyPatches(
      buildFillPatches(w, 's1', makeRect(0, 0, 1, 0), makeRect(0, 0, 4, 0)),
    )
    expect([val(w, 2, 0), val(w, 3, 0), val(w, 4, 0)]).toEqual([3, 4, 5])
  })

  it('extends an ISO date series', () => {
    const w = wb()
    set(w, [0, 0, '2026-01-30'], [1, 0, '2026-01-31'])
    w.applyPatches(
      buildFillPatches(w, 's1', makeRect(0, 0, 1, 0), makeRect(0, 0, 3, 0)),
    )
    expect(input(w, 2, 0)).toBe('2026-02-01')
    expect(input(w, 3, 0)).toBe('2026-02-02')
  })

  it('cycles a non-series seed and fills to the right', () => {
    const w = wb()
    set(w, [0, 0, 'x'], [0, 1, 'y'])
    w.applyPatches(
      buildFillPatches(w, 's1', makeRect(0, 0, 0, 1), makeRect(0, 0, 0, 4)),
    )
    expect([input(w, 0, 2), input(w, 0, 3), input(w, 0, 4)]).toEqual([
      'x',
      'y',
      'x',
    ])
  })
})

describe('clipboard TSV', () => {
  it('serializes formulas verbatim but guards dangerous literal text', () => {
    const w = wb()
    set(w, [0, 0, '=A2*2'], [0, 1, '@handle'], [0, 2, '-5'])
    const tsv = rangeToTSV(w, 's1', makeRect(0, 0, 0, 2))
    // formula verbatim | guarded text | numeric literal untouched
    expect(tsv).toBe("=A2*2\t'@handle\t-5")
  })

  it('parses quoted fields, tabs, and CRLF', () => {
    expect(parseTsv('a\tb\r\nc\td')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ])
    expect(parseTsv('"has\ttab"\tplain')).toEqual([['has\ttab', 'plain']])
  })

  it('paste translates formulas relative to the copy origin', () => {
    const w = wb()
    set(w, [0, 0, '100'], [0, 1, '=A1*2']) // B1 = 200
    const clip = copyRange(w, 's1', makeRect(0, 1, 0, 1)) // copy B1
    w.applyPatches(buildPastePatches(w, ref(4, 1), clip)) // paste to B5
    expect(input(w, 4, 1)).toBe('=A5*2')
  })

  it('single-value fills a range', () => {
    const w = wb()
    set(w, [0, 0, '7'])
    const clip = copyRange(w, 's1', makeRect(0, 0, 0, 0))
    w.applyPatches(buildPastePatches(w, ref(2, 2), clip, makeRect(2, 2, 3, 3)))
    expect([val(w, 2, 2), val(w, 3, 3)]).toEqual([7, 7])
  })
})

describe('SUBTOTAL / AGGREGATE consult the VisibilityPort', () => {
  const hiddenRow1: VisibilityPort = {
    isRowVisible: (_sheet, row) => row !== 1, // A2 hidden
  }

  it('SUBTOTAL 109 ignores hidden rows; 9 includes them', () => {
    const w = wb({ visibility: hiddenRow1 })
    set(w, [0, 0, '1'], [1, 0, '2'], [2, 0, '3'], [3, 0, '4'])
    set(w, [0, 1, '=SUBTOTAL(109, A1:A4)'], [1, 1, '=SUBTOTAL(9, A1:A4)'])
    expect(val(w, 0, 1)).toBe(8) // 1 + 3 + 4  (A2 hidden)
    expect(val(w, 1, 1)).toBe(10) // 1 + 2 + 3 + 4
  })

  it('AGGREGATE ignores errors and hidden rows per its option', () => {
    const w = wb({ visibility: hiddenRow1 })
    set(w, [0, 0, '1'], [1, 0, '2'], [2, 0, '=1/0'], [3, 0, '4'])
    // fn 9 = SUM, option 7 = ignore hidden + errors
    set(w, [0, 1, '=AGGREGATE(9, 7, A1:A4)'])
    expect(val(w, 0, 1)).toBe(5) // 1 + 4  (A2 hidden, A3 error skipped)
  })

  it('SUBTOTAL propagates errors when not told to ignore them', () => {
    const w = wb()
    set(w, [0, 0, '1'], [1, 0, '=1/0'])
    set(w, [0, 1, '=SUBTOTAL(9, A1:A2)'])
    expect(val(w, 0, 1)).toEqual(err('#DIV/0!'))
  })
})
