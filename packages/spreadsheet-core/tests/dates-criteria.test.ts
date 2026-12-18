import { describe, expect, it } from 'vitest'
import { Workbook } from '../src/workbook'
import { coerceLiteral } from '../src/tx'
import type { Ref } from '../src/types'

const A = (row: number, col: number): Ref => ({ sheet: 's1', row, col })

function wb() {
  const w = new Workbook()
  w.addSheet('s1')
  return w
}
function set(w: Workbook, ref: Ref, input: string) {
  w.applyPatches(w.setInput(ref, input))
}

describe('dates', () => {
  it('coerces an ISO date literal to an Excel serial', () => {
    // 2020-01-01 is Excel serial 43831.
    expect(coerceLiteral('2020-01-01')).toBe(43831)
    // an impossible date stays text
    expect(coerceLiteral('2020-13-45')).toBe('2020-13-45')
  })

  it('DATE composes a serial and rolls overflow over', () => {
    const w = wb()
    set(w, A(0, 0), '=DATE(2020,1,1)')
    set(w, A(1, 0), '=DATE(2020,13,1)') // -> 2021-01-01
    expect(w.getCell(A(0, 0))?.value).toBe(43831)
    expect(w.getCell(A(1, 0))?.value).toBe(44197)
  })

  it('YEAR/MONTH/DAY decompose a serial', () => {
    const w = wb()
    set(w, A(0, 0), '2020-07-15') // serial literal
    set(w, A(0, 1), '=YEAR(A1)')
    set(w, A(1, 1), '=MONTH(A1)')
    set(w, A(2, 1), '=DAY(A1)')
    expect(w.getCell(A(0, 1))?.value).toBe(2020)
    expect(w.getCell(A(1, 1))?.value).toBe(7)
    expect(w.getCell(A(2, 1))?.value).toBe(15)
  })
})

describe('criteria wildcards', () => {
  it('SUMIF treats * and ? as wildcards, not literals', () => {
    const w = wb()
    set(w, A(0, 0), 'Gadget') // A1
    set(w, A(1, 0), 'Gadgetry') // A2
    set(w, A(2, 0), 'Widget') // A3
    set(w, A(0, 1), '1') // B1
    set(w, A(1, 1), '10') // B2
    set(w, A(2, 1), '100') // B3
    set(w, A(0, 2), '=SUMIF(A1:A3,"Gadget*",B1:B3)') // 1 + 10
    set(w, A(1, 2), '=SUMIF(A1:A3,"?adget",B1:B3)') // exactly 6 chars -> Gadget
    expect(w.getCell(A(0, 2))?.value).toBe(11)
    expect(w.getCell(A(1, 2))?.value).toBe(1)
  })

  it('~ escapes a literal wildcard char', () => {
    const w = wb()
    set(w, A(0, 0), 'a*b')
    set(w, A(1, 0), 'axb')
    set(w, A(0, 1), '=COUNTIF(A1:A2,"a~*b")') // only the literal "a*b"
    expect(w.getCell(A(0, 1))?.value).toBe(1)
  })
})

describe('criteria family completion', () => {
  it('COUNTIFS counts across multiple criteria', () => {
    const w = wb()
    // region, amount
    set(w, A(0, 0), 'N')
    set(w, A(1, 0), 'N')
    set(w, A(2, 0), 'S')
    set(w, A(0, 1), '5')
    set(w, A(1, 1), '15')
    set(w, A(2, 1), '15')
    set(w, A(0, 2), '=COUNTIFS(A1:A3,"N",B1:B3,">10")') // only row 2
    expect(w.getCell(A(0, 2))?.value).toBe(1)
  })

  it('AVERAGEIF / AVERAGEIFS average matching cells', () => {
    const w = wb()
    set(w, A(0, 0), 'x')
    set(w, A(1, 0), 'x')
    set(w, A(2, 0), 'y')
    set(w, A(0, 1), '10')
    set(w, A(1, 1), '20')
    set(w, A(2, 1), '99')
    set(w, A(0, 2), '=AVERAGEIF(A1:A3,"x",B1:B3)') // (10+20)/2
    set(w, A(1, 2), '=AVERAGEIFS(B1:B3,A1:A3,"x")')
    expect(w.getCell(A(0, 2))?.value).toBe(15)
    expect(w.getCell(A(1, 2))?.value).toBe(15)
  })

  it('MINIFS / MAXIFS select extremes among matching cells', () => {
    const w = wb()
    set(w, A(0, 0), 'x')
    set(w, A(1, 0), 'x')
    set(w, A(2, 0), 'y')
    set(w, A(0, 1), '10')
    set(w, A(1, 1), '20')
    set(w, A(2, 1), '99')
    set(w, A(0, 2), '=MINIFS(B1:B3,A1:A3,"x")')
    set(w, A(1, 2), '=MAXIFS(B1:B3,A1:A3,"x")')
    expect(w.getCell(A(0, 2))?.value).toBe(10)
    expect(w.getCell(A(1, 2))?.value).toBe(20)
  })
})
