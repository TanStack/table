import { describe, expect, it } from 'vitest'
import {
  columnFilteringFeature,
  constructTable,
  createFilteredRowModel,
  filterFn_greaterThan,
  filterFn_greaterThanOrEqualTo,
  filterFn_lessThan,
  filterFn_lessThanOrEqualTo,
  filterFns,
} from '../../../src'
import { testFeatures } from '../../fixtures/features'
import type { FilterFn } from '../../../src'

// Plain reference implementations of the built-in semantics. The built-ins are
// free to be implemented differently, but must agree with these on every pair
// of cell value and filter value below, including when one of them throws.

const lower = (value: any) =>
  value == null ? undefined : String(value).toLowerCase()
const text = (value: any) => (value == null ? undefined : String(value))
const isBlank = (value: any) => value === undefined || value === ''

function greaterThan(data: any, filter: any) {
  const left = data == null ? 0 : +data
  const right = Number(filter)
  if (!Number.isNaN(left) && !Number.isNaN(right)) return left > right
  return (
    String(data ?? '')
      .toLowerCase()
      .trim() > String(filter).toLowerCase().trim()
  )
}

// Equal when neither side is greater, except that a blank cell is not 0
const greaterThanOrEqual = (data: any, filter: any) =>
  data === filter ||
  greaterThan(data, filter) ||
  (!isBlankCell(data) && isEqual(data, filter))

const isBlankCell = (data: any) =>
  data == null || (typeof data === 'string' && data.trim() === '')

function isEqual(data: any, filter: any) {
  if (!Number.isNaN(+data) && !Number.isNaN(Number(filter))) {
    return +data === Number(filter)
  }
  return (
    String(data).toLowerCase().trim() === String(filter).toLowerCase().trim()
  )
}

function between(data: any, [min, max]: [any, any], inclusive: boolean) {
  const aboveMin = inclusive ? greaterThanOrEqual : greaterThan
  const aboveMax = inclusive ? greaterThan : greaterThanOrEqual
  if (!isBlank(min) && !aboveMin(data, min)) return false
  if (isBlank(max)) return true
  // NaN compares false, so non-numeric bounds are never "reversed"
  if (!isBlank(min) && Number(min) > Number(max)) return true
  return !aboveMax(data, max)
}

function timestamp(value: any) {
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'number') return value
  if (value == null || value === '') return NaN
  return new Date(value).getTime()
}

const blank = (data: any) => data == null || String(data).trim() === ''

type Reference = (data: any, filter: any) => boolean

const reference: Record<string, Reference> = {
  equals: (data, filter) => data === filter,
  weakEquals: (data, filter) => data == filter,
  includesStringSensitive: (data, filter) => !!text(data)?.includes(filter),
  includesString: (data, filter) => !!lower(data)?.includes(filter),
  equalsString: (data, filter) => lower(data) === filter,
  equalsStringSensitive: (data, filter) => text(data) === filter,
  startsWith: (data, filter) => !!lower(data)?.startsWith(filter),
  endsWith: (data, filter) => !!lower(data)?.endsWith(filter),
  empty: (data) => blank(data),
  notEmpty: (data) => !blank(data),
  greaterThan,
  greaterThanOrEqualTo: greaterThanOrEqual,
  lessThan: (data, filter) => !greaterThanOrEqual(data, filter),
  lessThanOrEqualTo: (data, filter) => !greaterThan(data, filter),
  between: (data, filter) => between(data, filter, false),
  betweenInclusive: (data, filter) => between(data, filter, true),
  inNumberRange: (data, [min, max]) =>
    typeof data === 'number' && data >= min && data <= max,
  inDateRange: (data, [min, max]) =>
    timestamp(data) >= min && timestamp(data) <= max,
  arrHas: (data, filter) =>
    Array.from(filter).some((value: any) => value === data),
  arrIncludes: (data, filter) =>
    (typeof data === 'string' || Array.isArray(data)) &&
    Array.from(filter).some((value: any) => data.includes(value)),
  arrIncludesAll: (data, filter) =>
    Array.isArray(data) &&
    Array.from(filter).every((value: any) => data.includes(value)),
  arrIncludesSome: (data, filter) =>
    Array.isArray(data) &&
    Array.from(filter).some((value: any) => data.includes(value)),
}

const comparisons = {
  greaterThan: filterFn_greaterThan,
  greaterThanOrEqualTo: filterFn_greaterThanOrEqualTo,
  lessThan: filterFn_lessThan,
  lessThanOrEqualTo: filterFn_lessThanOrEqualTo,
}
const allFilterFns: Record<string, FilterFn<any, any>> = {
  ...filterFns,
  ...comparisons,
}

const shared = { toString: () => 'Shared 7' }
const date = new Date('2024-03-10T00:00:00.000Z')

const scalars: Array<unknown> = [
  undefined,
  null,
  '',
  '  ',
  '\t\n',
  'a',
  'A',
  'Alpha',
  ' alpha ',
  'ALPHA beta',
  'beta',
  'z',
  // toLowerCase changes the length or depends on context for these
  '\u0130stanbul',
  'i\u0307stanbul',
  'STRASSE \u1e9e',
  '\u039f\u03a3',
  '\ud83d\ude00 smile',
  'undefined',
  'null',
  'true',
  'NaN',
  '0',
  '-0',
  '7',
  ' 7 ',
  '7.0',
  '07',
  '0x10',
  '1e3',
  '10',
  '9',
  '-5',
  'Infinity',
  0,
  -0,
  7,
  7.5,
  10,
  -5,
  1000,
  NaN,
  Infinity,
  -Infinity,
  true,
  false,
  date,
  new Date(date.getTime()),
  new Date(NaN),
  new Date(0),
  '2024-03-10',
  '2024-03-10T00:00:00.000Z',
  date.getTime(),
  shared,
  { toString: () => 'other', valueOf: () => 7 },
]

const arrays: Array<unknown> = [
  [],
  ['a'],
  ['a', 'b'],
  ['a', 'b', 'c'],
  [7],
  [NaN, undefined, null],
  [0, -0],
  [shared, date],
  [['a']],
  // eslint-disable-next-line no-sparse-arrays
  [, 'a'],
]

const dataValues = [...scalars, ...arrays]

const ranges: Array<unknown> = [
  [0, 10],
  [10, 0],
  [7, 7],
  [-5, 7.5],
  ['', 10],
  [0, ''],
  [undefined, 7],
  [7, undefined],
  [null, 7],
  [7, null],
  ['', ''],
  ['0', '10'],
  ['7px', 'x'],
  ['alpha', 'beta'],
  ['beta', 'alpha'],
  [NaN, NaN],
  ['2024-01-01', '2024-12-31'],
  ['2024-12-31', '2024-01-01'],
  [date, new Date('2024-06-01T00:00:00.000Z')],
  [date, undefined],
  ['not a date', date],
  [0],
  [],
]

const manyValues = Array.from({ length: 60 }, (_, i) => i * 7 - 7)
const lists: Array<unknown> = [
  ...arrays,
  ['Alpha', 'z', 7, null],
  ['7', ''],
  ['a', 'a'],
  ['a', 'z'],
  manyValues,
  [...manyValues, NaN, undefined, 'a', shared, date],
]

const filterValuesFor = (name: string): Array<unknown> => {
  if (/between|range/i.test(name)) return ranges
  if (name.startsWith('arr')) return lists
  return dataValues
}

const outcome = (run: () => unknown) => {
  try {
    return run()
  } catch (error) {
    return `throws ${(error as Error).name}`
  }
}

const describeValue = (value: unknown) =>
  Array.isArray(value) ? `[${value.map(String).join()}]` : String(value)

const features = testFeatures({
  columnFilteringFeature,
  filteredRowModel: createFilteredRowModel(),
  filterFns: allFilterFns,
})

function makeTable(filterFn: any, data = dataValues) {
  return constructTable<typeof features, { value: unknown }>({
    features,
    data: data.map((value) => ({ value })),
    columns: [{ id: 'value', accessorFn: (row) => row.value, filterFn }],
  })
}

describe('built-in filter functions match the reference semantics', () => {
  it('covers every registered built-in', () => {
    expect(Object.keys(reference).sort()).toEqual(
      Object.keys(allFilterFns).sort(),
    )
  })

  for (const name of Object.keys(reference)) {
    const filterFn = allFilterFns[name]!
    const ref = reference[name]!

    it(`${name}: called directly with an unresolved filter value`, () => {
      const rows = makeTable(name).getCoreRowModel().rows
      const mismatches: Array<string> = []
      for (const filterValue of filterValuesFor(name)) {
        for (let i = 0; i < rows.length; i++) {
          const actual = outcome(() =>
            filterFn(rows[i] as any, 'value', filterValue),
          )
          const expected = outcome(() => ref(dataValues[i], filterValue))
          if (actual !== expected) {
            mismatches.push(
              `#${i} ${describeValue(dataValues[i])} vs ${describeValue(filterValue)}: ${actual} instead of ${expected}`,
            )
          }
        }
      }
      expect(mismatches).toEqual([])
    })

    it(`${name}: through the filtered row model`, () => {
      const table = makeTable(name)
      const coreRows = table.getCoreRowModel().rows
      for (const filterValue of filterValuesFor(name)) {
        const resolved = filterFn.resolveFilterValue
          ? filterFn.resolveFilterValue(filterValue)
          : filterValue
        const expected = outcome(() =>
          dataValues.map((value) => ref(value, resolved ?? filterValue)),
        )
        // initialState-style write: skips the autoRemove checks in the setters
        table.baseAtoms.columnFilters.set([{ id: 'value', value: filterValue }])
        const actual = outcome(() => table.getFilteredRowModel().rows)
        if (typeof expected === 'string') {
          expect(actual).toBe(expected)
          continue
        }
        expect(
          coreRows.map((row) => row.columnFilters.value),
          describeValue(filterValue),
        ).toEqual(expected)
        expect((actual as Array<any>).map((row) => row.index)).toEqual(
          (expected as Array<boolean>).flatMap((pass, i) => (pass ? [i] : [])),
        )
      }
    })
  }
})

describe('filter function parts stay replaceable', () => {
  it('reads filter, resolveDataValue and resolveFilterValue from the function at call time', () => {
    const own = Object.assign(
      (row: any, columnId: string, filterValue: any): boolean =>
        own.custom(row, columnId, filterValue),
      {
        custom: (row: any, columnId: string, filterValue: any): boolean =>
          row.getValue(columnId) === filterValue,
        resolveFilterValue: (value: any) => value,
      },
    )
    const table = makeTable(own, ['a', 'b', 'c'])
    const names = () =>
      table.getFilteredRowModel().rows.map((row) => row.original.value)

    table.setColumnFilters([{ id: 'value', value: 'a' }])
    expect(names()).toEqual(['a'])

    own.resolveFilterValue = () => 'c'
    table.setColumnFilters([])
    table.setColumnFilters([{ id: 'value', value: 'a' }])
    expect(names()).toEqual(['c'])

    own.custom = () => true
    table.setColumnFilters([])
    table.setColumnFilters([{ id: 'value', value: 'a' }])
    expect(names()).toEqual(['a', 'b', 'c'])
  })

  it('uses only the callable when the parts are copied onto another function', () => {
    // A wrapper that keeps the built-in metadata but adds its own rule
    const wrapper: FilterFn<any, any> = Object.assign(
      (row: any, columnId: string, filterValue: any) =>
        row.getValue(columnId) === 'Beta' ||
        filterFns.includesString(row, columnId, filterValue),
      filterFns.includesString,
    )
    const table = makeTable(wrapper, ['Alpha', 'Beta', 'Gamma'])
    table.setColumnFilters([{ id: 'value', value: 'ALPH' }])
    expect(
      table.getFilteredRowModel().rows.map((row) => row.original.value),
    ).toEqual(['Alpha', 'Beta'])
  })
})
