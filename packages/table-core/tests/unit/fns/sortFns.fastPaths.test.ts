import { describe, expect, it } from 'vitest'
import {
  constructSortFn,
  sortFn_alphanumeric,
  sortFn_alphanumericCaseSensitive,
} from '../../../src'

const makeRow = (value: any): any => ({
  getValue: () => value,
})

const run = (
  fn: (a: any, b: any, c: string) => number,
  a: any,
  b: any,
): number => fn(makeRow(a), makeRow(b), 'col')

// The split-based comparison the built-ins replaced. It is the contract for
// exact return values, including the chunk-count difference.
const reference = (aStr: string, bStr: string): number => {
  const a = aStr.split(/([0-9]+)/gm).filter(Boolean)
  const b = bStr.split(/([0-9]+)/gm).filter(Boolean)
  let ai = 0
  let bi = 0
  while (ai < a.length && bi < b.length) {
    const aa = a[ai++]!
    const bb = b[bi++]!
    const an = parseInt(aa, 10)
    const bn = parseInt(bb, 10)
    if (isNaN(an) && isNaN(bn)) {
      if (aa > bb) return 1
      if (bb > aa) return -1
      continue
    }
    if (isNaN(an) || isNaN(bn)) {
      return isNaN(an) ? -1 : 1
    }
    if (an > bn) return 1
    if (bn > an) return -1
  }
  return a.length - ai - (b.length - bi)
}

const toResolved = (value: any): string =>
  typeof value === 'string'
    ? value
    : typeof value === 'number' && isFinite(value)
      ? String(value)
      : ''

// Asserts only on a mismatch, so the generated cases stay cheap
const expectMatchesReference = (a: any, b: any) => {
  const resolvedA = toResolved(a)
  const resolvedB = toResolved(b)
  const caseSensitive = run(sortFn_alphanumericCaseSensitive, a, b)
  const ignoringCase = run(sortFn_alphanumeric, a, b)
  const expected = reference(resolvedA, resolvedB)
  const expectedIgnoringCase = reference(
    resolvedA.toLowerCase(),
    resolvedB.toLowerCase(),
  )
  if (caseSensitive !== expected || ignoringCase !== expectedIgnoringCase) {
    const label = `compare(${JSON.stringify(a)}, ${JSON.stringify(b)})`
    expect(caseSensitive, label).toBe(expected)
    expect(ignoringCase, `${label} ignoring case`).toBe(expectedIgnoringCase)
  }
}

describe('alphanumeric sort fns against the split-based reference', () => {
  it('matches for hand-picked edge cases', () => {
    const cases: Array<[any, any]> = [
      // Chunk-count magnitude when one side runs out
      ['abc', 'abc1x2'],
      ['abc', 'abcd1x'],
      ['a1', 'a1b2c3'],
      ['', '1a2b'],
      // A shared prefix that ends inside a number
      ['a12', 'a123'],
      ['a12b', 'a123'],
      ['a12x', 'a12y'],
      ['item-1299', 'item-1300'],
      // Leading zeros
      ['a007', 'a7'],
      ['a00', 'a0'],
      ['x0', 'x00y'],
      ['00x', '005'],
      ['a05', 'a5'],
      ['a0012b', 'a012c'],
      ['a-00123', 'a-00456'],
      ['000', '0'],
      // Numbers too large to be exact collapse like parseInt does
      ['9999999999999999', '10000000000000000'],
      ['1999999999999999999', '2000000000000000000'],
      ['id99999999999999123456', 'id99999999999999123457'],
      ['id99999999999999123456', 'id99999999999999923456'],
      ['123456789012345', '1234567890123456'],
      ['0000000000000000123', '12345678901234567'],
      ['9'.repeat(400), '8'.repeat(400)],
      // Case differences next to chunk boundaries
      ['Item2', 'item10'],
      ['ITEM', 'item1'],
      ['aB1', 'Ab1c'],
      ['Z', 'a'],
      ['[', 'a'],
      ['@', 'A'],
    ]
    for (const [a, b] of cases) {
      expectMatchesReference(a, b)
      expectMatchesReference(b, a)
    }
  })

  it('matches for characters that lowercase in unusual ways', () => {
    const cases: Array<[string, string]> = [
      // Capital sigma lowercases differently at the end of a word
      ['aΣ.b', 'aΣ.~'],
      ['aΣ', 'aΣb'],
      ['aΣ1', 'aΣb'],
      ['AΣ', 'aΣ'],
      // Capital I with dot above lowercases to two code units
      ['İ1', 'İ2'],
      ['İa', 'i\u0307b'],
      // The Kelvin sign lowercases to an ASCII k
      ['\u212A1', 'k1'],
      ['\u212A', 'K'],
      ['Éric 2', 'éric 10'],
      ['Éric 2', 'Éric 10'],
      ['Ünal', 'Éric'],
      ['ß', 'SS'],
      ['１', '1'],
      ['😀a', '😀B'],
      ['\uD83Da', '\uDE00a'],
    ]
    for (const [a, b] of cases) {
      expectMatchesReference(a, b)
      expectMatchesReference(b, a)
    }
  })

  it('matches for non-string values', () => {
    const values = [
      undefined,
      null,
      true,
      NaN,
      Infinity,
      -Infinity,
      0,
      -0,
      2,
      10,
      -1,
      -10,
      1.5,
      2 ** 53,
      1e21,
      2e21,
      1e22,
      '5',
      '',
      {},
    ]
    for (const a of values) {
      for (const b of values) {
        expectMatchesReference(a, b)
      }
    }
  })

  it('matches for generated strings with shared prefixes', () => {
    let seed = 20261220
    const next = (n: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return Math.floor((seed / 4294967296) * n)
    }
    const alphabet = [
      ...'aAbBzZ',
      ...'0001295',
      ...'-. /',
      'É',
      'é',
      'İ',
      'Σ',
      '\u212A',
      'ß',
    ]
    const word = (max: number) => {
      let out = ''
      for (let i = next(max + 1); i > 0; i--) {
        out += alphabet[next(alphabet.length)]
      }
      return out
    }
    const digits = () => {
      let out = ''
      for (let i = next(20); i > 0; i--) {
        out += next(10)
      }
      return out
    }
    for (let i = 0; i < 20_000; i++) {
      const prefix = word(6)
      const a = `${prefix}${digits()}${word(4)}`
      const b = next(2) ? `${prefix}${digits()}${word(4)}` : prefix + word(4)
      expectMatchesReference(a, b)
      expectMatchesReference(b, a)
    }
  })
})

describe('sortFn_alphanumeric definition contract', () => {
  it('honors a reassigned resolveDataValue on the next comparison', () => {
    const sortFn = constructSortFn({ ...sortFn_alphanumeric })
    const original = sortFn_alphanumeric.resolveDataValue
    try {
      expect(run(sortFn_alphanumeric, 'B', 'a')).toBe(1)
      sortFn_alphanumeric.resolveDataValue = (value) => value
      expect(run(sortFn_alphanumeric, 'B', 'a')).toBe(-1)
      sortFn_alphanumeric.resolveDataValue = undefined
      expect(run(sortFn_alphanumeric, 'B', 'a')).toBe(-1)
    } finally {
      sortFn_alphanumeric.resolveDataValue = original
    }
    expect(run(sortFn_alphanumeric, 'B', 'a')).toBe(1)
    // The copy made before the reassignment kept the original resolver
    expect(run(sortFn, 'B', 'a')).toBe(1)
  })

  it('honors a reassigned sort on the next comparison', () => {
    const original = sortFn_alphanumeric.sort
    const seen: Array<[any, any]> = []
    try {
      sortFn_alphanumeric.sort = (a, b) => {
        seen.push([a, b])
        return 42
      }
      expect(run(sortFn_alphanumeric, 'B', 7)).toBe(42)
    } finally {
      sortFn_alphanumeric.sort = original
    }
    // The replacement received resolved values
    expect(seen).toEqual([['b', '7']])
    expect(run(sortFn_alphanumeric, 2, 10)).toBe(-1)
  })

  it('runs the resolver of a variant built by spreading', () => {
    const reversed = constructSortFn({
      ...sortFn_alphanumeric,
      resolveDataValue: (value) =>
        [...sortFn_alphanumeric.resolveDataValue!(value)].reverse().join(''),
    })
    // Compares "1a" with "2B" lowercased and reversed: "a1" against "b2"
    expect(run(reversed, '1A', '2b')).toBe(-1)
    expect(run(reversed, 'A1', 'a1')).toBe(0)
    // Number values go through the resolver too: "21" against "3"
    expect(run(reversed, 12, 3)).toBe(1)
    expect(run(sortFn_alphanumeric, 12, 3)).toBe(1)
    expect(run(reversed, 10, 2)).toBe(-1)
    expect(run(sortFn_alphanumeric, 10, 2)).toBe(1)
  })

  it('exposes sort and resolveDataValue that agree with the call', () => {
    const { sort, resolveDataValue } = sortFn_alphanumeric
    for (const [a, b] of [
      ['Item2', 'item10'],
      [5, '5a'],
      ['Éric', 'éric'],
      [undefined, 'a'],
    ]) {
      expect(run(sortFn_alphanumeric, a, b)).toBe(
        sort(
          resolveDataValue!(a),
          resolveDataValue!(b),
          makeRow(a),
          makeRow(b),
          'col',
        ),
      )
    }
  })
})
