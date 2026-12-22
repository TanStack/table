import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  constructSortFn,
  reSplitAlphaNumeric,
  sortFn_alphanumeric,
  sortFn_alphanumericCaseSensitive,
  sortFn_basic,
  sortFn_datetime,
  sortFn_text,
  sortFn_textCaseSensitive,
} from '../../../src'

const makeRow = (value: any): any => ({
  getValue: () => value,
})

const cmp = (
  fn: (a: any, b: any, c: string) => number,
  a: any,
  b: any,
): number => {
  const result = fn(makeRow(a), makeRow(b), 'col')
  // Normalize to -1 / 0 / 1 for stable assertions across sign-only comparators
  return result < 0 ? -1 : result > 0 ? 1 : 0
}

// The implementation before the scanner-based rewrite, kept as an oracle. It
// reads numbers as BigInt, so digit runs of any length compare by value.
const referenceAlphanumeric = (aStr: string, bStr: string): number => {
  const a = aStr.split(/([0-9]+)/gm).filter(Boolean)
  const b = bStr.split(/([0-9]+)/gm).filter(Boolean)
  let i = 0
  for (; i < a.length && i < b.length; i++) {
    const aa = a[i]!
    const bb = b[i]!
    const an = /^[0-9]/.test(aa) ? BigInt(aa) : undefined
    const bn = /^[0-9]/.test(bb) ? BigInt(bb) : undefined
    if ((an === undefined) !== (bn === undefined)) {
      return an === undefined ? -1 : 1
    }
    if (an === undefined || bn === undefined) {
      if (aa !== bb) return aa > bb ? 1 : -1
    } else if (an !== bn) {
      return an > bn ? 1 : -1
    }
  }
  return a.length - i - (b.length - i)
}

const referenceToString = (value: unknown) =>
  typeof value === 'string'
    ? value
    : typeof value === 'number' && Number.isFinite(value)
      ? String(value)
      : ''

const referenceBasic = (a: any, b: any) => (a === b ? 0 : a > b ? 1 : -1)

const compareRaw = (
  fn: (a: any, b: any, c: string) => number,
  a: unknown,
  b: unknown,
) => fn(makeRow(a), makeRow(b), 'col')

describe('sortFn_alphanumeric (compareAlphanumeric)', () => {
  it('returns 0 for equal strings', () => {
    expect(cmp(sortFn_alphanumeric, 'abc', 'abc')).toBe(0)
  })

  it('returns 0 for two empty strings', () => {
    expect(cmp(sortFn_alphanumeric, '', '')).toBe(0)
  })

  it('sorts pure strings lexicographically', () => {
    expect(cmp(sortFn_alphanumeric, 'apple', 'banana')).toBe(-1)
    expect(cmp(sortFn_alphanumeric, 'banana', 'apple')).toBe(1)
  })

  it('sorts pure numbers numerically (natural sort)', () => {
    // The whole point: "item2" should come before "item10"
    expect(cmp(sortFn_alphanumeric, 'item2', 'item10')).toBe(-1)
    expect(cmp(sortFn_alphanumeric, 'item10', 'item2')).toBe(1)
  })

  it('sorts mixed alphanumeric strings naturally', () => {
    expect(cmp(sortFn_alphanumeric, 'a1b2', 'a1b10')).toBe(-1)
    expect(cmp(sortFn_alphanumeric, 'a2b', 'a10b')).toBe(-1)
  })

  it('treats string chunk less than number chunk in mixed-type comparison', () => {
    // When chunk types differ at the same position, string sorts before number
    expect(cmp(sortFn_alphanumeric, 'abc', '123')).toBe(-1)
    expect(cmp(sortFn_alphanumeric, '123', 'abc')).toBe(1)
  })

  it('returns difference in chunk count when one is a prefix of the other', () => {
    // After all common chunks are consumed, the longer one wins (positive)
    expect(cmp(sortFn_alphanumeric, 'abc', 'abc1')).toBe(-1)
    expect(cmp(sortFn_alphanumeric, 'abc1', 'abc')).toBe(1)
  })

  it('returns 0 when both strings normalize to no chunks', () => {
    // Empty strings split+filter to []
    expect(cmp(sortFn_alphanumeric, '', '')).toBe(0)
  })

  it('lowercases input (case-insensitive)', () => {
    expect(cmp(sortFn_alphanumeric, 'ABC', 'abc')).toBe(0)
    expect(cmp(sortFn_alphanumeric, 'Apple', 'banana')).toBe(-1)
  })

  it('coerces numbers to strings via toString', () => {
    expect(cmp(sortFn_alphanumeric, 2, 10)).toBe(-1)
    expect(cmp(sortFn_alphanumeric, 10, 2)).toBe(1)
  })

  it('treats NaN/Infinity numbers as empty', () => {
    expect(cmp(sortFn_alphanumeric, NaN, '')).toBe(0)
    expect(cmp(sortFn_alphanumeric, Infinity, '')).toBe(0)
  })

  it('sorts digit runs beyond number precision numerically', () => {
    expect(
      cmp(sortFn_alphanumeric, '1100000000000000001', '1100000000000000002'),
    ).toBe(-1)
    expect(
      cmp(sortFn_alphanumeric, '1100000000000000002', '1100000000000000001'),
    ).toBe(1)
    expect(
      cmp(sortFn_alphanumeric, '9999999999999999', '10000000000000000'),
    ).toBe(-1)
    expect(
      cmp(sortFn_alphanumeric, '001100000000000000001', '1100000000000000001'),
    ).toBe(0)
  })

  it('handles long mixed strings (stress: many chunks)', () => {
    const a = 'abc1def2ghi3jkl4mno5'
    const b = 'abc1def2ghi3jkl4mno10'
    expect(cmp(sortFn_alphanumeric, a, b)).toBe(-1)
    expect(cmp(sortFn_alphanumeric, b, a)).toBe(1)
  })

  it('sort() integration: produces natural order', () => {
    const items = ['item10', 'item2', 'item1', 'item20', 'item3']
    items.sort((a, b) => sortFn_alphanumeric(makeRow(a), makeRow(b), 'col'))
    expect(items).toEqual(['item1', 'item2', 'item3', 'item10', 'item20'])
  })
})

describe('sortFn_alphanumericCaseSensitive', () => {
  it('preserves case (uppercase < lowercase by ASCII)', () => {
    expect(cmp(sortFn_alphanumericCaseSensitive, 'ABC', 'abc')).toBe(-1)
    expect(cmp(sortFn_alphanumericCaseSensitive, 'abc', 'ABC')).toBe(1)
  })

  it('sorts naturally with case sensitivity', () => {
    expect(cmp(sortFn_alphanumericCaseSensitive, 'Item2', 'Item10')).toBe(-1)
  })
})

describe('sortFn_text', () => {
  it('returns 0 for equal strings', () => {
    expect(cmp(sortFn_text, 'abc', 'abc')).toBe(0)
  })

  it('sorts lexicographically (no natural sort)', () => {
    // text uses compareBasic — "item10" < "item2" lexicographically
    expect(cmp(sortFn_text, 'item10', 'item2')).toBe(-1)
  })

  it('lowercases input', () => {
    expect(cmp(sortFn_text, 'ABC', 'abc')).toBe(0)
  })
})

describe('sortFn_textCaseSensitive', () => {
  it('preserves case', () => {
    expect(cmp(sortFn_textCaseSensitive, 'ABC', 'abc')).toBe(-1)
  })
})

describe('sortFn_basic', () => {
  it('returns 0 for equal values', () => {
    expect(cmp(sortFn_basic, 5, 5)).toBe(0)
  })

  it('compares numbers', () => {
    expect(cmp(sortFn_basic, 1, 2)).toBe(-1)
    expect(cmp(sortFn_basic, 2, 1)).toBe(1)
  })

  it('compares strings', () => {
    expect(cmp(sortFn_basic, 'a', 'b')).toBe(-1)
  })

  it('orders NaN after a non-NaN', () => {
    expect(cmp(sortFn_basic, Number.NaN, 1)).toBe(1)
    expect(cmp(sortFn_basic, 1, Number.NaN)).toBe(-1)
    expect(cmp(sortFn_basic, Number.NaN, Number.NaN)).toBe(0)
  })
})

describe('compareAlphanumeric boundary chunks (filter-removal regression)', () => {
  // The inline empty-chunk skipping must match the old `.filter(Boolean)`
  // behavior; empty chunks occur where a string starts/ends with digits.

  it('handles leading digit groups', () => {
    // Number chunk vs string chunk at position 0 — string sorts first
    expect(cmp(sortFn_alphanumeric, '1abc', 'abc1')).toBe(1)
    expect(cmp(sortFn_alphanumeric, 'abc1', '1abc')).toBe(-1)
    expect(cmp(sortFn_alphanumeric, '2abc', '10abc')).toBe(-1)
  })

  it('handles pure digit strings (leading and trailing empties)', () => {
    expect(cmp(sortFn_alphanumeric, '12', '12')).toBe(0)
    expect(cmp(sortFn_alphanumeric, '2', '10')).toBe(-1)
    expect(cmp(sortFn_alphanumeric, '10', '2')).toBe(1)
  })

  it('treats leading zeros as numerically equal', () => {
    expect(cmp(sortFn_alphanumeric, 'item007', 'item7')).toBe(0)
  })

  it('counts only non-empty chunks in the prefix tail', () => {
    // a exhausts past its trailing empty; b has one real chunk remaining
    expect(cmp(sortFn_alphanumeric, '1', '1abc')).toBe(-1)
    expect(cmp(sortFn_alphanumeric, '1abc', '1')).toBe(1)
    expect(cmp(sortFn_alphanumeric, 'abc', 'abc123')).toBe(-1)
  })

  it('handles empty vs non-empty strings', () => {
    expect(cmp(sortFn_alphanumeric, '', 'a')).toBe(-1)
    expect(cmp(sortFn_alphanumeric, 'a', '')).toBe(1)
  })

  it('matches the previous filter-based implementation across all vocab pairs', () => {
    const vocab = [
      '',
      'a',
      'ab',
      '1',
      '0',
      '12',
      '007',
      '7',
      '1a',
      'a1',
      '1a1',
      'a1a',
      '1a2b',
      'a1b2',
      '12ab34',
      'ab12cd',
      'item2',
      'item10',
      '2item',
      '10item',
      'a007b',
      'a7b',
      'nan',
      'infinity',
      '999999999999999999999999999999',
    ]

    for (const a of vocab) {
      for (const b of vocab) {
        // Case-sensitive variant is a pure passthrough for string inputs
        const actual = sortFn_alphanumericCaseSensitive(
          makeRow(a),
          makeRow(b),
          'col',
        )
        expect(actual, `compare("${a}", "${b}")`).toBe(
          referenceAlphanumeric(a, b),
        )
      }
    }
  })
})

describe('sortFn_datetime', () => {
  it('returns 0 for equal dates', () => {
    const d = new Date(2026, 1, 1)
    expect(cmp(sortFn_datetime, d, d)).toBe(0)
  })

  it('compares dates by chronology', () => {
    const earlier = new Date(2026, 1, 1)
    const later = new Date(2026, 1, 2)
    expect(cmp(sortFn_datetime, earlier, later)).toBe(-1)
    expect(cmp(sortFn_datetime, later, earlier)).toBe(1)
  })

  it('compares numeric timestamps', () => {
    expect(cmp(sortFn_datetime, 1000, 2000)).toBe(-1)
  })

  it('compares dates and numeric timestamps by time', () => {
    const date = new Date(2000)

    expect(cmp(sortFn_datetime, date, 1000)).toBe(1)
    expect(cmp(sortFn_datetime, 1000, date)).toBe(-1)
  })

  it('preserves string fallback comparisons', () => {
    expect(cmp(sortFn_datetime, '2026-01-01', '2026-02-01')).toBe(-1)
  })

  it('orders invalid dates after valid ones, in both directions', () => {
    const invalid = new Date(Number.NaN)

    expect(cmp(sortFn_datetime, invalid, 1000)).toBe(1)
    expect(cmp(sortFn_datetime, 1000, invalid)).toBe(-1)
    expect(cmp(sortFn_datetime, invalid, new Date(Number.NaN))).toBe(0)
  })
})

describe('reSplitAlphaNumeric', () => {
  it('should keep plain text as a single segment', () => {
    expect('apple'.split(reSplitAlphaNumeric)).toEqual(['apple'])
  })

  it('should capture numeric runs as their own segments', () => {
    expect('item10'.split(reSplitAlphaNumeric)).toEqual(['item', '10', ''])
    expect('a1b22c'.split(reSplitAlphaNumeric)).toEqual([
      'a',
      '1',
      'b',
      '22',
      'c',
    ])
  })

  it('should handle leading digits and empty strings', () => {
    expect('10abc'.split(reSplitAlphaNumeric)).toEqual(['', '10', 'abc'])
    expect(''.split(reSplitAlphaNumeric)).toEqual([''])
  })
})

describe('constructSortFn', () => {
  const stripDiacritics = (value: string) =>
    value.normalize('NFD').replace(/\p{Diacritic}/gu, '')

  // The PR-6241 use case: an ignore-diacritics variant of a built-in sort fn,
  // built by spreading the base fn and wrapping its resolveDataValue.
  const alphanumericIgnoreDiacritics = constructSortFn({
    ...sortFn_alphanumeric,
    resolveDataValue: (value) =>
      stripDiacritics(sortFn_alphanumeric.resolveDataValue!(value)),
  })

  it('sorts names with diacritics next to their plain counterparts', () => {
    const names = [
      "Zak O'Sullivan",
      'Éric Bernard',
      'Enrico Toccacelo',
      'Eric Brandon',
      'Fred Wacker',
    ]

    const sorted = [...names].sort((a, b) =>
      alphanumericIgnoreDiacritics(makeRow(a), makeRow(b), 'col'),
    )

    expect(sorted).toEqual([
      'Enrico Toccacelo',
      'Éric Bernard',
      'Eric Brandon',
      'Fred Wacker',
      "Zak O'Sullivan",
    ])
  })

  it('keeps the base behavior for values without diacritics', () => {
    expect(cmp(alphanumericIgnoreDiacritics, 'item2', 'item10')).toBe(-1)
    expect(cmp(alphanumericIgnoreDiacritics, 'ABC', 'abc')).toBe(0)
  })

  it('sorts diacritics last with the unmodified base sort fn', () => {
    // Documents the behavior the variant exists to fix
    expect(cmp(sortFn_alphanumeric, 'Éric Bernard', 'Zak')).toBe(1)
    expect(cmp(alphanumericIgnoreDiacritics, 'Éric Bernard', 'Zak')).toBe(-1)
  })

  it('honors resolveDataValue assigned after creation', () => {
    const bySecondWord = constructSortFn({ ...sortFn_text })
    bySecondWord.resolveDataValue = (value) => String(value).split(' ')[1] ?? ''

    expect(cmp(bySecondWord, 'Zak Adams', 'Al Zimmer')).toBe(-1)
  })
})

describe('built-in sort fns match their reference semantics', () => {
  const longDigits = '9'.repeat(320)
  const values: Array<unknown> = [
    undefined,
    null,
    true,
    false,
    {},
    [],
    10n,
    Symbol.iterator,
    NaN,
    Infinity,
    -Infinity,
    0,
    -0,
    -5,
    2,
    10,
    1.5,
    1.25,
    1e21,
    1e-7,
    '',
    ' ',
    '-5',
    'a b',
    'A',
    'a',
    'Z',
    '_',
    'item-2',
    'ITEM-10',
    'item-010',
    'item-2-a',
    'a0',
    'a00',
    'a0b',
    'a00c',
    'a1b2c3',
    'a1',
    '1a1a',
    '/9',
    ':9',
    '123456789012345',
    '123456789012346',
    '000123456789012345',
    '9007199254740992',
    '9007199254740993',
    'x9007199254740993b',
    'x9007199254740992a',
    // Too long to add up digit by digit without rounding
    '90071992547409930',
    '90071992547409909',
    longDigits,
    `${longDigits}1`,
    'a\nb1',
    // Lowercasing changes the length, or maps into ASCII
    '\u0130',
    'i',
    '\u212A1',
    'k1',
    'K2',
    '\u00C9ric',
    '\u00E9ric',
    'eric',
    '\u03A3',
    '\u03C2',
    '\u03C3',
    // Non-ASCII digits are text, not numbers
    '\u0661',
    '\uFF11',
    '\u{1F600}1',
    '\uFFFD',
    '\uD83D',
    // The same shared sigma lowercases differently in each of these
    'a\u03A3.b',
    'a\u03A3.~',
    // A cased letter outside the Basic Multilingual Plane
    '\u{10400}1',
    '\u{10428}1',
  ]

  const cases: Array<
    [string, (a: any, b: any, c: string) => number, (a: any, b: any) => number]
  > = [
    [
      'alphanumeric',
      sortFn_alphanumeric,
      (a, b) =>
        referenceAlphanumeric(
          referenceToString(a).toLowerCase(),
          referenceToString(b).toLowerCase(),
        ),
    ],
    [
      'alphanumericCaseSensitive',
      sortFn_alphanumericCaseSensitive,
      (a, b) =>
        referenceAlphanumeric(referenceToString(a), referenceToString(b)),
    ],
    [
      'text',
      sortFn_text,
      (a, b) =>
        referenceBasic(
          referenceToString(a).toLowerCase(),
          referenceToString(b).toLowerCase(),
        ),
    ],
    [
      'textCaseSensitive',
      sortFn_textCaseSensitive,
      (a, b) => referenceBasic(referenceToString(a), referenceToString(b)),
    ],
  ]

  it.each(cases)('%s matches for every edge-case pair', (_name, fn, ref) => {
    for (const a of values) {
      for (const b of values) {
        const label = `compare(${String(a)}, ${String(b)})`
        expect(compareRaw(fn, a, b) + 0, label).toBe(ref(a, b) + 0)
      }
    }
  })

  it.each(cases)('%s matches for seeded random strings', (_name, fn, ref) => {
    const alphabet = ['a', 'B', 'b', '0', '0', '1', '9', '-', ' ', '\u00C9']
    let seed = 42
    const next = (max: number) => {
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff
      return (seed >>> 8) % max
    }
    const randomString = () => {
      let result = ''
      for (let i = next(9); i > 0; i--) {
        result += alphabet[next(alphabet.length)]
      }
      return result
    }

    for (let i = 0; i < 5000; i++) {
      const prefix = randomString()
      const a = prefix + randomString()
      const b = prefix + randomString()
      const actual = compareRaw(fn, a, b)
      const expected = ref(a, b)
      if (actual !== expected) {
        // Only assert on a mismatch, to keep the loop cheap
        expect(actual, `compare("${a}", "${b}")`).toBe(expected)
      }
    }
  })
})

describe('sortFn_basic and sortFn_datetime with mixed values', () => {
  const date = new Date(1000)
  const sameTime = new Date(1000)

  it('keeps the exact basic results, including incomparable values', () => {
    expect(compareRaw(sortFn_basic, undefined, undefined)).toBe(0)
    expect(compareRaw(sortFn_basic, null, null)).toBe(0)
    // Other incomparable and loosely equal values all return -1
    expect(compareRaw(sortFn_basic, undefined, 1)).toBe(-1)
    expect(compareRaw(sortFn_basic, 1, undefined)).toBe(-1)
    expect(compareRaw(sortFn_basic, NaN, NaN)).toBe(0)
    expect(compareRaw(sortFn_basic, '1', 1)).toBe(-1)
    expect(compareRaw(sortFn_basic, date, sameTime)).toBe(-1)
    expect(compareRaw(sortFn_basic, date, date)).toBe(0)
    expect(compareRaw(sortFn_basic, 1, null)).toBe(1)
    expect(compareRaw(sortFn_basic, true, false)).toBe(1)
    expect(compareRaw(sortFn_basic, 2n, 1)).toBe(1)
    expect(compareRaw(sortFn_basic, 'a', 'B')).toBe(1)
    expect(compareRaw(sortFn_basic, 'item2', 'item10')).toBe(1)
    expect(compareRaw(sortFn_basic, 0, -0)).toBe(0)
  })

  it('keeps the exact datetime results, including incomparable values', () => {
    expect(compareRaw(sortFn_datetime, date, sameTime)).toBe(0)
    expect(compareRaw(sortFn_datetime, undefined, date)).toBe(0)
    expect(compareRaw(sortFn_datetime, date, undefined)).toBe(0)
    expect(compareRaw(sortFn_datetime, null, date)).toBe(-1)
    expect(compareRaw(sortFn_datetime, date, null)).toBe(1)
    expect(compareRaw(sortFn_datetime, NaN, 1)).toBe(1)
    expect(compareRaw(sortFn_datetime, '2000', 1000)).toBe(1)
  })
})

describe('sort fn definition contract', () => {
  it('exposes working sort and resolveDataValue members on the built-ins', () => {
    expect(sortFn_alphanumeric.resolveDataValue!('ABC')).toBe('abc')
    expect(sortFn_alphanumericCaseSensitive.resolveDataValue!('ABC')).toBe(
      'ABC',
    )
    expect(sortFn_text.resolveDataValue!(12)).toBe('12')
    expect(sortFn_text.resolveDataValue!('ABC')).toBe('abc')
    expect(sortFn_textCaseSensitive.resolveDataValue!(null)).toBe('')
    expect(sortFn_datetime.resolveDataValue!(new Date(5))).toBe(5)
    expect(sortFn_datetime.resolveDataValue!('x')).toBe('x')
    expect(sortFn_basic.resolveDataValue).toBeUndefined()

    const row = makeRow('')
    // `sort` compares resolved values as they are, without normalizing again
    expect(sortFn_alphanumeric.sort('a10', 'a9', row, row, 'col')).toBe(1)
    expect(sortFn_alphanumeric.sort('B', 'a', row, row, 'col')).toBe(-1)
    expect(sortFn_text.sort('B', 'a', row, row, 'col')).toBe(-1)
    expect(sortFn_datetime.sort(1, 2, row, row, 'col')).toBe(-1)
  })

  it('passes resolved values, rows, and the column id to sort', () => {
    const sort = vi.fn(() => 7)
    const getValueA = vi.fn(() => 1)
    const getValueB = vi.fn(() => 2)
    const rowA: any = { getValue: getValueA }
    const rowB: any = { getValue: getValueB }
    const sortFn = constructSortFn({
      resolveDataValue: (value) => value * 10,
      sort,
    })

    expect(sortFn(rowA, rowB, 'age')).toBe(7)
    expect(sort).toHaveBeenCalledExactlyOnceWith(10, 20, rowA, rowB, 'age')
    expect(getValueA).toHaveBeenCalledWith('age')
    expect(getValueB).toHaveBeenCalledWith('age')
  })

  it('honors sort and resolveDataValue reassigned between comparisons', () => {
    const sortFn = constructSortFn({ ...sortFn_text })
    expect(compareRaw(sortFn, 'ab', 'ba')).toBe(-1)

    sortFn.resolveDataValue = (value) => value[1]
    expect(compareRaw(sortFn, 'ab', 'ba')).toBe(1)

    sortFn.resolveDataValue = undefined
    expect(compareRaw(sortFn, 'ab', 'ba')).toBe(-1)

    sortFn.sort = () => 3
    expect(compareRaw(sortFn, 'ab', 'ba')).toBe(3)
  })

  it('lets a variant override only sort and keep the base resolver', () => {
    const byLength = constructSortFn({
      ...sortFn_text,
      sort: (a, b) => a.length - b.length,
    })
    expect(compareRaw(byLength, 12345, 'abc')).toBe(2)
  })

  it('does not throw when a resolver leaves values that are not strings', () => {
    for (const base of [
      sortFn_alphanumeric,
      sortFn_alphanumericCaseSensitive,
    ]) {
      const variant = constructSortFn({ ...base, resolveDataValue: undefined })
      // Non-strings have no chunks, so they compare as empty strings
      expect(compareRaw(variant, 2, 10)).toBe(0)
      expect(compareRaw(variant, 2, 'a2')).toBe(-2)
      expect(compareRaw(variant, 'a2', 2)).toBe(2)
    }
  })

  it('reads the current row value on every comparison', () => {
    let value: unknown = 'a1'
    const rowA: any = { getValue: () => value }
    const rowB = makeRow('a5')

    for (const fn of [sortFn_alphanumeric, sortFn_text, sortFn_basic]) {
      value = 'a1'
      expect(fn(rowA, rowB, 'col')).toBe(-1)
      value = 'a9'
      expect(fn(rowA, rowB, 'col')).toBe(1)
    }

    const date = new Date(1)
    const dateRow = makeRow(date)
    expect(sortFn_datetime(dateRow, makeRow(5), 'col')).toBe(-1)
    date.setTime(9)
    expect(sortFn_datetime(dateRow, makeRow(5), 'col')).toBe(1)
  })
})

// `sortFn_alphanumeric` has its own copy of the `constructSortFn` dispatch, so
// its members need the same checks on the built-in itself.
describe('sortFn_alphanumeric with reassigned members', () => {
  const { resolveDataValue, sort } = sortFn_alphanumeric

  afterEach(() => {
    Object.assign(sortFn_alphanumeric, { resolveDataValue, sort })
  })

  it('honors a replaced or removed resolveDataValue', () => {
    expect(compareRaw(sortFn_alphanumeric, 'B', 'a')).toBe(1)

    sortFn_alphanumeric.resolveDataValue = (value) => value
    expect(compareRaw(sortFn_alphanumeric, 'B', 'a')).toBe(-1)

    sortFn_alphanumeric.resolveDataValue = undefined
    expect(compareRaw(sortFn_alphanumeric, 'B', 'a')).toBe(-1)
    expect(compareRaw(sortFn_alphanumeric, 2, 10)).toBe(0)
  })

  it('calls a replaced sort as a method, with resolved values', () => {
    const replacement = vi.fn(function (this: unknown) {
      return this === sortFn_alphanumeric ? 42 : 0
    })
    sortFn_alphanumeric.sort = replacement

    expect(compareRaw(sortFn_alphanumeric, 'B', 7)).toBe(42)
    expect(replacement.mock.lastCall?.slice(0, 2)).toEqual(['b', '7'])
  })

  it('honors a sort that the resolver replaces during the comparison', () => {
    sortFn_alphanumeric.resolveDataValue = (value) => {
      sortFn_alphanumeric.sort = () => 42
      return value
    }
    expect(compareRaw(sortFn_alphanumeric, 'a', 'b')).toBe(42)
  })
})

describe('alphanumeric sort fns with many equal number chunks', () => {
  it.each([
    ['leading zeros', '01a', '1a'],
    ['long leading zeros', '09007199254740993a', '9007199254740993a'],
  ])('compares past thousands of chunks equal by %s', (_name, a, b) => {
    const repeat = 20_000
    for (const fn of [sortFn_alphanumeric, sortFn_alphanumericCaseSensitive]) {
      expect(
        compareRaw(fn, `${a.repeat(repeat)}x`, `${b.repeat(repeat)}y`),
      ).toBe(-1)
      expect(compareRaw(fn, a.repeat(repeat), b.repeat(repeat))).toBe(0)
    }
  })
})
