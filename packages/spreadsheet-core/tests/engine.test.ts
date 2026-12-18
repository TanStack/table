import { describe, expect, it, vi } from 'vitest'
import { err } from '../src/eval'
import { Workbook } from '../src/workbook'
import type { CellValue, Ref } from '../src/types'
import type { Clock } from '../src/ports'

/** A workbook with one sheet and a fixed clock (epoch = Excel serial 25569). */
function makeWb(clock?: Clock) {
  const w = new Workbook(clock ? { clock } : {})
  w.addSheet('s1')
  return w
}
const ref = (row: number, col: number, sheet = 's1'): Ref => ({
  sheet,
  row,
  col,
})

/** Set A1-style inputs (row, col, input) and commit them as one command. */
function set(w: Workbook, ...entries: Array<[number, number, string]>) {
  const patches = entries.flatMap(([r, c, input]) =>
    w.setInput(ref(r, c), input),
  )
  return w.applyPatches(patches)
}
function val(w: Workbook, row: number, col: number): CellValue {
  return w.getCell(ref(row, col))?.value ?? null
}

describe('expression evaluation & precedence', () => {
  const cases: Array<[string, CellValue]> = [
    ['=-2^2', 4], // unary minus binds tighter than ^
    ['=2^3^2', 64], // ^ left-associative
    ['=1+2*3', 7],
    ['=(1+2)*3', 9],
    ['=50%', 0.5],
    ['=10/4', 2.5],
    ['="a"&"b"', 'ab'],
    ['=1&2=3', false], // (1&2)="12"; "12"="3" -> false
    ['=2>1', true],
    ['=3<=2', false],
  ]
  it.each(cases)('evaluates %s -> %s', (input, expected) => {
    const w = makeWb()
    set(w, [0, 0, input])
    expect(val(w, 0, 0)).toEqual(expected)
  })
})

describe('references and transitive recalc', () => {
  it('recomputes a dependency chain when a precedent changes', () => {
    const w = makeWb()
    set(w, [0, 0, '10'], [0, 1, '=A1*2'], [0, 2, '=B1+A1'])
    expect(val(w, 0, 1)).toBe(20)
    expect(val(w, 0, 2)).toBe(30)

    const r = set(w, [0, 0, '5'])
    expect(val(w, 0, 1)).toBe(10)
    expect(val(w, 0, 2)).toBe(15)
    // recalculated includes the edited cell plus both dependents
    expect(r.recalculated.length).toBeGreaterThanOrEqual(3)
  })

  it('reflects a newly-populated precedent (edge exists before the cell does)', () => {
    const w = makeWb()
    set(w, [0, 1, '=A1+1']) // A1 is empty -> 0 -> B1 = 1
    expect(val(w, 0, 1)).toBe(1)
    set(w, [0, 0, '9'])
    expect(val(w, 0, 1)).toBe(10)
  })
})

describe('ranges', () => {
  it('aggregates and recalculates on member edits', () => {
    const w = makeWb()
    set(w, [0, 0, '1'], [1, 0, '2'], [2, 0, '3'])
    set(w, [3, 0, '=SUM(A1:A3)'], [4, 0, '=AVERAGE(A1:A3)'])
    expect(val(w, 3, 0)).toBe(6)
    expect(val(w, 4, 0)).toBe(2)

    set(w, [1, 0, '10']) // A2: 2 -> 10
    expect(val(w, 3, 0)).toBe(14)
  })

  it('tracks whole-column ranges when a new cell appears', () => {
    const w = makeWb()
    set(w, [0, 0, '5'], [1, 0, '5'])
    set(w, [0, 1, '=SUM(A:A)'])
    expect(val(w, 0, 1)).toBe(10)

    set(w, [500, 0, '100']) // far down column A -> whole-range registry must catch it
    expect(val(w, 0, 1)).toBe(110)
  })
})

describe('functions', () => {
  it('IF short-circuits and returns the chosen branch', () => {
    const w = makeWb()
    set(w, [0, 0, '=IF(1>0, "yes", 1/0)']) // untaken branch would be #DIV/0!
    expect(val(w, 0, 0)).toBe('yes')
  })

  it('text functions', () => {
    const w = makeWb()
    set(
      w,
      [0, 0, '=UPPER("abc")'],
      [1, 0, '=LEFT("hello", 2)'],
      [2, 0, '=MID("hello", 2, 3)'],
      [3, 0, '=LEN("hello")'],
      [4, 0, '=TRIM("  a   b  ")'],
      [5, 0, '=CONCAT("a", "b", "c")'],
    )
    expect(val(w, 0, 0)).toBe('ABC')
    expect(val(w, 1, 0)).toBe('he')
    expect(val(w, 2, 0)).toBe('ell')
    expect(val(w, 3, 0)).toBe(5)
    expect(val(w, 4, 0)).toBe('a b')
    expect(val(w, 5, 0)).toBe('abc')
  })

  it('ROUND rounds half away from zero', () => {
    const w = makeWb()
    set(
      w,
      [0, 0, '=ROUND(2.5, 0)'],
      [1, 0, '=ROUND(-2.5, 0)'],
      [2, 0, '=ROUND(3.14159, 2)'],
    )
    expect(val(w, 0, 0)).toBe(3)
    expect(val(w, 1, 0)).toBe(-3)
    expect(val(w, 2, 0)).toBe(3.14)
  })

  it('VLOOKUP (exact and approximate)', () => {
    const w = makeWb()
    // table A1:B3 = [[1,'one'],[2,'two'],[3,'three']]
    set(
      w,
      [0, 0, '1'],
      [0, 1, 'one'],
      [1, 0, '2'],
      [1, 1, 'two'],
      [2, 0, '3'],
      [2, 1, 'three'],
    )
    set(
      w,
      [0, 3, '=VLOOKUP(2, A1:B3, 2, FALSE)'],
      [1, 3, '=VLOOKUP(2.5, A1:B3, 2, TRUE)'],
    )
    expect(val(w, 0, 3)).toBe('two')
    expect(val(w, 1, 3)).toBe('two') // largest key <= 2.5
  })

  it('INDEX and MATCH', () => {
    const w = makeWb()
    set(w, [0, 0, '10'], [1, 0, '20'], [2, 0, '30'])
    set(w, [0, 2, '=INDEX(A1:A3, 2)'], [1, 2, '=MATCH(30, A1:A3, 0)'])
    expect(val(w, 0, 2)).toBe(20)
    expect(val(w, 1, 2)).toBe(3)
  })
})

describe('error propagation', () => {
  it('produces and propagates errors through operators and ranges', () => {
    const w = makeWb()
    set(w, [0, 0, '=1/0'], [0, 1, '=A1+1'], [1, 0, '5'], [2, 0, '=SUM(A1:A2)'])
    expect(val(w, 0, 0)).toEqual(err('#DIV/0!'))
    expect(val(w, 0, 1)).toEqual(err('#DIV/0!')) // propagated
    expect(val(w, 2, 0)).toEqual(err('#DIV/0!')) // error inside a summed range
  })

  it('reports #NAME? for unknown functions', () => {
    const w = makeWb()
    set(w, [0, 0, '=BOGUS(1)'])
    expect(val(w, 0, 0)).toEqual(err('#NAME?'))
  })
})

describe('cycles', () => {
  it('flags cyclic cells and recovers when the cycle is broken', () => {
    const w = makeWb()
    const r = set(w, [0, 0, '=B1'], [0, 1, '=A1'])
    expect(val(w, 0, 0)).toEqual(err('#CIRCULAR'))
    expect(val(w, 0, 1)).toEqual(err('#CIRCULAR'))
    expect(r.cycles.length).toBeGreaterThan(0)

    // Break it: B1 becomes a literal; A1 should now read it.
    set(w, [0, 1, '1'])
    expect(val(w, 0, 1)).toBe(1)
    expect(val(w, 0, 0)).toBe(1)
  })
})

describe('volatile functions', () => {
  it('TODAY/NOW use the injected clock and recompute every commit', () => {
    let ms = 0 // Unix epoch -> Excel serial 25569
    const clock: Clock = { now: () => ms }
    const w = makeWb(clock)

    set(w, [0, 0, '=TODAY()'], [0, 1, '=NOW()'])
    expect(val(w, 0, 0)).toBe(25569)
    expect(val(w, 0, 1)).toBe(25569)

    ms = 86_400_000 / 2 // advance half a day
    set(w, [5, 5, 'unrelated']) // a commit that touches nothing TODAY depends on
    expect(val(w, 0, 0)).toBe(25569) // still the same day
    expect(val(w, 0, 1)).toBe(25569.5) // NOW moved
  })
})

describe('region notifications track dependents', () => {
  it('fires a region containing a dependent when its precedent changes elsewhere', () => {
    const w = makeWb()
    set(w, [0, 0, '10'], [5, 5, '=A1*2'])
    const cb = vi.fn()
    // region covers F6 (the dependent) but NOT A1 (the edited cell)
    w.subscribeRegion('s1', { r0: 5, c0: 5, r1: 6, c1: 6 }, cb)
    set(w, [0, 0, '20'])
    expect(cb).toHaveBeenCalledTimes(1)
  })
})
