import { expect, it, vi } from 'vitest'
import {
  aggregationFns,
  columnGroupingFeature,
  constructTable,
  createGroupedRowModel,
  rowAggregationFeature,
} from '../../../../src'
import { testFeatures } from '../../../fixtures/features'

const features = testFeatures({
  aggregationFns,
  columnGroupingFeature,
  groupedRowModel: createGroupedRowModel(),
  rowAggregationFeature,
})

it('resolves columns per group and shares cached values with regular row reads', () => {
  const data = Array.from({ length: 100 }, (_, index) => ({
    group: index % 2,
    value: index % 2 ? 1 : undefined,
  }))
  let reads = 0
  const table = constructTable({
    features,
    data,
    columns: [
      { accessorKey: 'group' },
      {
        id: 'value',
        accessorFn: (row, index) => {
          reads++
          expect(row).toBe(data[index])
          return row.value
        },
        aggregationFn: ['sum', 'mean'],
      },
    ],
    initialState: { grouping: ['group'] },
  })
  const rows = table.getCoreRowModel().rows
  const lookups = vi.spyOn(table, 'getColumn')
  const groups = table.getGroupedRowModel().rows
  expect(groups.map((group) => group.getValue('value'))).toEqual([
    { sum: 0, mean: undefined },
    { sum: 50, mean: 1 },
  ])
  expect(lookups.mock.calls.length).toBeLessThan(data.length)
  expect(rows.map((row) => row.getValue('value'))).toEqual(
    data.map((row) => row.value),
  )
  expect(reads).toBe(data.length)
})

it('honors overridden row methods even when an accessor value is cached', () => {
  const table = constructTable({
    features,
    data: [{ value: 1 }, { value: 2 }],
    columns: [{ accessorKey: 'value', aggregationFn: 'sum' }],
  })
  const first = table.getCoreRowModel().rows[0]!
  expect(first.getValue('value')).toBe(1)
  vi.spyOn(first, 'getValue').mockReturnValue(40)
  expect(table.getColumn('value')!.getAggregationValue()).toBe(42)
})

it('keeps special column ids as own cache keys on groups and original rows', () => {
  const table = constructTable({
    features,
    data: [
      { group: 'a', value: 2 },
      { group: 'a', value: 3 },
    ],
    columns: [
      { accessorKey: 'group' },
      { id: '__proto__', accessorKey: 'value', aggregationFn: 'sum' },
      { id: 'hasOwnProperty', accessorKey: 'value', aggregationFn: 'max' },
    ],
    initialState: { grouping: ['group'] },
  })
  const group = table.getGroupedRowModel().rows[0]!
  expect(group.getValue('__proto__')).toBe(5)
  expect(group.getValue('hasOwnProperty')).toBe(3)
  expect(group.subRows[0]!.getValue('__proto__')).toBe(2)
  expect(Object.getPrototypeOf(group.subRows[0]!._valuesCache)).toBeNull()
  expect(Object.getPrototypeOf(group._aggregationValuesCache!)).toBeNull()
})

it('uses the originating table for explicit rows from another instance', () => {
  const build = (factor: number) =>
    constructTable({
      features,
      data: [{ value: 4 }],
      columns: [
        {
          id: 'value',
          accessorFn: (row) => row.value * factor,
          aggregationFn: 'sum',
        },
      ],
    })
  const column = build(2).getColumn('value')!
  const rows = build(3).getCoreRowModel().rows
  expect(column.getAggregationValue({ rows })).toBe(12)
})

it('selects medians for sorted, reversed, skewed and duplicate-heavy groups', () => {
  const ascending = Array.from({ length: 4096 }, (_, index) => index)
  for (const values of [
    ascending,
    [...ascending].reverse(),
    ascending.map((i) => Math.abs(2048 - i)),
    ascending.map((i) => i % 3),
    [...ascending, Infinity],
    [Infinity, -Infinity, 1, 2],
  ]) {
    const sorted = [...values].sort((a, b) => a - b)
    const mid = Math.floor(values.length / 2)
    const table = constructTable({
      features,
      data: values.map((value) => ({ value })),
      columns: [{ accessorKey: 'value', aggregationFn: 'median' }],
    })
    expect(table.getColumn('value')!.getAggregationValue()).toBe(
      values.length % 2 ? sorted[mid] : (sorted[mid - 1]! + sorted[mid]!) / 2,
    )
  }
})
