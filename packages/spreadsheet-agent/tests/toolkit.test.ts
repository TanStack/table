import { describe, expect, it } from 'vitest'
import { Workbook } from '@tanstack/spreadsheet-core'
import {
  explain,
  listErrors,
  readSheet,
  setCells,
  spreadsheetTools,
  verify,
} from '../src/index'

function wb() {
  const w = new Workbook()
  w.addSheet('s1')
  return w
}

describe('agent toolkit — A1-addressed, on the core graph queries', () => {
  it('setCells writes in one batch; readSheet/listErrors report A1', () => {
    const w = wb()
    const out = setCells(w, [
      { a1: 'A1', input: '10' },
      { a1: 'A2', input: '20' },
      { a1: 'A3', input: '=SUM(A1:A2)' },
      { a1: 'A4', input: '=1/0' },
    ])
    expect(out.find((c) => c.a1 === 'A3')?.value).toBe(30)

    const region = readSheet(w, 's1')
    expect(region.find((c) => c.a1 === 'A3')?.input).toBe('=SUM(A1:A2)')

    expect(listErrors(w)).toContainEqual({ a1: 'A4', code: '#DIV/0!' })
  })

  it('explain reads the real dependency graph (no re-parsing), A1-addressed', () => {
    const w = wb()
    setCells(w, [
      { a1: 'A1', input: '10' },
      { a1: 'A2', input: '20' },
      { a1: 'A3', input: '=SUM(A1:A2)' },
      { a1: 'A4', input: '=A3*2' },
    ])
    const why = explain(w, 'A3')
    expect(why.value).toBe(30)
    expect(why.precedentRanges).toContain('s1!A1:A2')
    expect(why.dependents).toContain('A4') // A4 reads A3
  })

  it('verify is pure: caller sequences build + settle, then verify returns Issues', () => {
    const w = wb()
    // build
    setCells(w, [
      { a1: 'A1', input: '10' },
      { a1: 'A2', input: '20' },
      { a1: 'A3', input: '=SUM(A1:A2)' },
    ])
    // then verify with a caller check (already evaluated against the settled wb)
    const total = w.getCell({ sheet: 's1', row: 2, col: 0 })?.value
    const issues = verify(w, {
      checks: [{ label: 'total is 30', ok: total === 30 }],
    })
    expect(issues).toEqual([]) // all good

    // an error cell surfaces as a check-failed issue with its A1 ref
    setCells(w, [{ a1: 'A4', input: '=1/0' }])
    const bad = verify(w, {
      checks: [{ label: 'total is 99', ok: total === 99 }],
    })
    expect(bad.some((i) => i.message.includes('total is 99'))).toBe(true)
    expect(
      bad.some((i) => i.ref?.row === 3 && i.message.includes('#DIV/0!')),
    ).toBe(true)
  })

  it('spreadsheetTools exposes framework-agnostic tool specs', () => {
    const w = wb()
    const tools = spreadsheetTools(w, 's1')
    const names = tools.map((t) => t.name)
    expect(names).toEqual(['set_cells', 'read_sheet', 'explain'])
    // executing the set_cells tool writes through the workbook
    const res = tools[0]!.execute({ cells: [{ a1: 'B1', input: '7' }] }) as {
      cells: Array<{ a1: string; value: unknown }>
    }
    expect(res.cells[0]).toEqual({ a1: 'B1', value: 7 })
  })
})
