import { afterEach, describe, expect, it } from 'vitest'
import {
  constructSortFn,
  sortFn_alphanumeric,
  sortFn_alphanumericCaseSensitive,
} from '../../../src'

const makeRow = (value: any): any => ({ getValue: () => value })

const compare = (
  fn: (a: any, b: any, c: string) => number,
  a: unknown,
  b: unknown,
) => fn(makeRow(a), makeRow(b), 'col')

describe('alphanumeric sort fns with many equal number chunks', () => {
  const repeat = 20_000

  it.each([
    ['leading zeros', '01a', '1a'],
    [
      'numbers past the exact integer range',
      '9007199254740992a',
      '9007199254740993a',
    ],
  ])(
    'compares past thousands of chunks that differ only in %s',
    (_name, a, b) => {
      for (const fn of [
        sortFn_alphanumeric,
        sortFn_alphanumericCaseSensitive,
      ]) {
        expect(
          compare(fn, `${a.repeat(repeat)}x`, `${b.repeat(repeat)}y`),
        ).toBe(-1)
        expect(
          compare(fn, `${a.repeat(repeat)}y`, `${b.repeat(repeat)}x`),
        ).toBe(1)
        expect(compare(fn, a.repeat(repeat), b.repeat(repeat))).toBe(0)
      }
    },
  )
})

describe('alphanumeric sort with values that a custom resolver left unstringified', () => {
  const originalResolver = sortFn_alphanumeric.resolveDataValue

  afterEach(() => {
    sortFn_alphanumeric.resolveDataValue = originalResolver
  })

  // Non-strings have no chunks, so they compare as empty strings
  const expectNoChunks = (fn: typeof sortFn_alphanumeric) => {
    expect(compare(fn, 2, 10)).toBe(0)
    expect(compare(fn, 2, 'a2')).toBe(-2)
    expect(compare(fn, 'a2', 2)).toBe(2)
    expect(compare(fn, true, new Date(0))).toBe(0)
  }

  it('does not throw in variants', () => {
    for (const base of [
      sortFn_alphanumeric,
      sortFn_alphanumericCaseSensitive,
    ]) {
      expectNoChunks(constructSortFn({ ...base, resolveDataValue: undefined }))
      expectNoChunks(
        constructSortFn({ ...base, resolveDataValue: (value) => value }),
      )
    }
  })

  it('does not throw when the resolver of the built-in is removed', () => {
    sortFn_alphanumeric.resolveDataValue = undefined
    expectNoChunks(sortFn_alphanumeric)
  })
})

describe('case-insensitive alphanumeric sort outside ASCII', () => {
  // Lowercasing capital sigma depends on its neighbors, so characters both
  // strings share can still lowercase differently.
  it('compares the same as lowercasing both strings first', () => {
    const parts = [
      '',
      '1',
      '0',
      'A',
      'b',
      ' ',
      '\u03A3',
      '\u03C3',
      '\u03C2',
      '\u00C9',
      '\u00E9',
      '\u0130',
      '\u{10400}',
      '\u{10428}',
    ]
    const words: Array<string> = []
    for (const a of parts) {
      for (const b of parts) {
        for (const c of parts) words.push(a + b + c)
      }
    }

    const mismatches: Array<[string, string]> = []
    // Step through the pairs with a stride that keeps the run short
    for (let i = 0; i < words.length; i++) {
      for (let j = i % 7; j < words.length; j += 7) {
        const a = words[i]!
        const b = words[j]!
        const expected = compare(
          sortFn_alphanumericCaseSensitive,
          a.toLowerCase(),
          b.toLowerCase(),
        )
        if (compare(sortFn_alphanumeric, a, b) !== expected) {
          mismatches.push([a, b])
        }
      }
    }
    expect(mismatches).toEqual([])
  })
})
