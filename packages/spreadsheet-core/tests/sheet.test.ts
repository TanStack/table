import { describe, expect, it } from 'vitest'
import { pack } from '../src/addr'
import { Sheet } from '../src/sheet'
import { makeCell } from '../src/tx'
import type { Rect } from '../src/types'

function populate(sheet: Sheet, coords: Array<[number, number, string]>) {
  for (const [row, col, input] of coords) {
    sheet.set(pack(row, col), makeCell(input))
  }
}

describe('sparse store', () => {
  it('stays proportional to populated cells and prunes on delete', () => {
    const sheet = new Sheet('s1')
    populate(sheet, [
      [0, 0, '1'],
      [5, 3, '2'],
      [999999, 100, '3'],
    ])
    expect(sheet.size).toBe(3)

    sheet.delete(pack(5, 3))
    expect(sheet.size).toBe(2)
    expect(sheet.getAt(5, 3)).toBeUndefined()
  })

  it('delete returns false for an absent cell', () => {
    const sheet = new Sheet('s1')
    expect(sheet.delete(pack(0, 0))).toBe(false)
  })
})

describe('rectangular iteration', () => {
  it('yields only populated cells in a small rectangle (probe branch)', () => {
    const sheet = new Sheet('s1')
    populate(sheet, [
      [0, 0, '1'],
      [1, 1, '2'],
      [2, 2, '3'],
      [50, 50, 'far'],
    ])
    const rect: Rect = { r0: 0, c0: 0, r1: 2, c1: 2 }
    const hits = [...sheet.iterateRect(rect)].map((h) => [h.row, h.col])
    expect(hits).toHaveLength(3)
    expect(hits).toContainEqual([0, 0])
    expect(hits).toContainEqual([2, 2])
    expect(hits).not.toContainEqual([50, 50])
  })

  it('handles whole-column ranges without materializing the address space', () => {
    const sheet = new Sheet('s1')
    populate(sheet, [
      [3, 0, 'a'],
      [7, 0, 'b'],
      [7, 5, 'other-col'],
      [1000000, 0, 'c'],
    ])
    // A:A -> the huge-area branch that walks the populated set.
    const colA: Rect = { r0: 0, c0: 0, r1: 1048575, c1: 0 }
    const hits = [...sheet.iterateRect(colA)].map((h) => h.cell.value)
    expect(hits.sort()).toEqual(['a', 'b', 'c'])
  })
})
