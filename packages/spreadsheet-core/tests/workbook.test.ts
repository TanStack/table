import { describe, expect, it, vi } from 'vitest'
import { invertPatches } from '../src/tx'
import { Workbook } from '../src/workbook'
import type { Ref } from '../src/types'

function wb() {
  const w = new Workbook()
  w.addSheet('s1')
  return w
}
const ref = (row: number, col: number, sheet = 's1'): Ref => ({
  sheet,
  row,
  col,
})

describe('literal coercion on commit', () => {
  it('coerces numbers, booleans, and text', () => {
    const w = wb()
    w.applyPatches(w.setInput(ref(0, 0), '42'))
    w.applyPatches(w.setInput(ref(0, 1), 'TRUE'))
    w.applyPatches(w.setInput(ref(0, 2), 'hello'))
    w.applyPatches(w.setInput(ref(0, 3), "'123")) // leading apostrophe forces text

    expect(w.getCell(ref(0, 0))?.value).toBe(42)
    expect(w.getCell(ref(0, 1))?.value).toBe(true)
    expect(w.getCell(ref(0, 2))?.value).toBe('hello')
    expect(w.getCell(ref(0, 3))?.value).toBe('123')
  })

  it('marks formula inputs as formula cells (value filled in M3)', () => {
    const w = wb()
    w.applyPatches(w.setInput(ref(0, 0), '=SUM(A1:A3)'))
    expect(w.getCell(ref(0, 0))?.kind).toBe('formula')
  })
})

describe('patch round-trip and undo/redo', () => {
  it('setInput returns patches without applying them', () => {
    const w = wb()
    const patches = w.setInput(ref(0, 0), '42')
    expect(patches).toHaveLength(1)
    expect(w.getCell(ref(0, 0))).toBeUndefined() // not applied yet
  })

  it('empty input clears the cell; undo restores the prior input', () => {
    const w = wb()
    w.applyPatches(w.setInput(ref(0, 0), 'first'))

    const clear = w.setInput(ref(0, 0), '')
    expect(clear[0]).toMatchObject({ before: 'first', after: undefined })

    w.applyPatches(clear)
    expect(w.getCell(ref(0, 0))).toBeUndefined()

    w.applyPatches(invertPatches(clear))
    expect(w.getCell(ref(0, 0))?.input).toBe('first')
  })

  it('undo/redo is symmetric', () => {
    const w = wb()
    const cmd = w.setInput(ref(2, 2), '=A1+A2')
    w.applyPatches(cmd)
    expect(w.getCell(ref(2, 2))?.input).toBe('=A1+A2')

    w.applyPatches(invertPatches(cmd)) // undo
    expect(w.getCell(ref(2, 2))).toBeUndefined()

    w.applyPatches(cmd) // redo
    expect(w.getCell(ref(2, 2))?.input).toBe('=A1+A2')
  })

  it('drops no-op patches', () => {
    const w = wb()
    expect(w.setInput(ref(0, 0), '')).toEqual([]) // clear an already-empty cell
    w.applyPatches(w.setInput(ref(0, 0), 'x'))
    expect(w.setInput(ref(0, 0), 'x')).toEqual([]) // set to same value
  })

  it('bumps the revision atom once per non-empty commit', () => {
    const w = wb()
    const start = w.atoms.revision.get()
    w.applyPatches(w.setInput(ref(0, 0), 'a'))
    expect(w.atoms.revision.get()).toBe(start + 1)
    w.applyPatches([]) // no-op commit does not bump
    expect(w.atoms.revision.get()).toBe(start + 1)
  })
})

describe('subscribeRegion', () => {
  it('fires only for regions whose rect intersects the change, once per commit', () => {
    const w = wb()
    const inside = vi.fn()
    const outside = vi.fn()
    w.subscribeRegion('s1', { r0: 0, c0: 0, r1: 10, c1: 10 }, inside)
    w.subscribeRegion('s1', { r0: 100, c0: 0, r1: 110, c1: 10 }, outside)

    w.applyPatches([
      w.setInput(ref(1, 1), 'a')[0]!,
      w.setInput(ref(2, 2), 'b')[0]!,
    ])

    expect(inside).toHaveBeenCalledTimes(1) // two changed cells, one callback
    expect(outside).not.toHaveBeenCalled()
  })

  it('does not fire for a different sheet', () => {
    const w = wb()
    w.addSheet('s2')
    const cb = vi.fn()
    w.subscribeRegion('s2', { r0: 0, c0: 0, r1: 10, c1: 10 }, cb)
    w.applyPatches(w.setInput(ref(0, 0, 's1'), 'a'))
    expect(cb).not.toHaveBeenCalled()
  })

  it('setFormat bumps the revision and notifies the cell region', () => {
    const w = wb()
    const cb = vi.fn()
    w.subscribeRegion('s1', { r0: 0, c0: 0, r1: 0, c1: 0 }, cb)
    const start = w.atoms.revision.get()

    w.setFormat(ref(0, 0), '0%')
    expect(w.atoms.revision.get()).toBe(start + 1)
    expect(cb).toHaveBeenCalledTimes(1)

    // No-op writes don't bump or notify.
    w.setFormat(ref(0, 0), '0%')
    expect(w.atoms.revision.get()).toBe(start + 1)
    expect(cb).toHaveBeenCalledTimes(1)

    // Clearing an existing format is a change: it bumps and notifies.
    w.setFormat(ref(0, 0), undefined)
    expect(w.atoms.revision.get()).toBe(start + 2)
    expect(cb).toHaveBeenCalledTimes(2)

    // Clearing an already-absent format is a no-op.
    w.setFormat(ref(0, 0), undefined)
    expect(w.atoms.revision.get()).toBe(start + 2)
    expect(cb).toHaveBeenCalledTimes(2)
  })

  it('stops firing after unsubscribe', () => {
    const w = wb()
    const cb = vi.fn()
    const unsub = w.subscribeRegion('s1', { r0: 0, c0: 0, r1: 10, c1: 10 }, cb)
    unsub()
    w.applyPatches(w.setInput(ref(0, 0), 'a'))
    expect(cb).not.toHaveBeenCalled()
  })
})
