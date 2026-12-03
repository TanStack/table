import { describe, expect, it } from 'vitest'
import { parseA1 } from '../src/addr'
import { Workbook } from '../src/workbook'
import fixture from './golden/formulas.json'
import type { CellValue } from '../src/types'
import type { Clock } from '../src/ports'

interface GoldenCase {
  name: string
  cells: Record<string, string>
  formula: string
  expect: CellValue
}

// Deterministic clock pinned to the Unix epoch (Excel serial 25569).
const clock: Clock = { now: () => 0 }

describe('golden-file: formula -> value', () => {
  const cases = fixture.cases as Array<GoldenCase>
  it.each(cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const w = new Workbook({ clock })
    w.addSheet('s1')

    const patches = []
    for (const [a1, input] of Object.entries(c.cells)) {
      const p = parseA1(a1)!
      patches.push(
        ...w.setInput({ sheet: 's1', row: p.row, col: p.col }, input),
      )
    }
    // place the formula well clear of the seeded cells
    patches.push(...w.setInput({ sheet: 's1', row: 100, col: 100 }, c.formula))
    w.applyPatches(patches)

    expect(w.getCell({ sheet: 's1', row: 100, col: 100 })?.value).toEqual(
      c.expect,
    )
  })
})
