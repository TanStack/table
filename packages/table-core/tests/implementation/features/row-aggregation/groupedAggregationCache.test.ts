import { expect, it } from 'vitest'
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

it('indexes repeated data ids in grouped traversal order and aggregates both rows', () => {
  const table = constructTable({
    features,
    columns: [
      { accessorKey: 'group' },
      { accessorKey: 'value', aggregationFn: 'sum' },
    ],
    data: [
      { group: 'a', id: '0', value: 1 },
      { group: 'b', id: '1', value: 2 },
      { group: 'a', id: '1', value: 3 },
    ],
    initialState: { grouping: ['group'] },
    getRowId: (row) => row.id,
  })
  const model = table.getGroupedRowModel()
  expect(model.rows.map((row) => row.getValue('value'))).toEqual([4, 2])
  expect(model.rowsById['1']).toBe(model.rows[1]!.subRows[0])
})

it('shares accessor results between grouping and totals and keeps the column receiver', () => {
  const data = [{ amount: 2 }, { amount: 4 }]
  const receivers: Array<unknown> = []
  const table = constructTable({
    features,
    data,
    columns: [
      {
        id: 'amount',
        accessorFn(this: unknown, original, index) {
          receivers.push(this)
          return original.amount + index
        },
        aggregationFn: 'sum',
      },
    ],
    initialState: { grouping: ['amount'] },
  })
  const column = table.getColumn('amount')!
  expect(
    table.getGroupedRowModel().rows.map((row) => row.getValue('amount')),
  ).toEqual([2, 5])
  expect(column.getAggregationValue()).toBe(7)
  expect(receivers).toHaveLength(2)
  expect(receivers[0]).toBe(column)
  expect(receivers[1]).toBe(column)
})

it('initializes rows through setters installed by features', () => {
  const assigned: Array<unknown> = []
  const table = constructTable({
    features: {
      ...features,
      customFeature: {
        assignRowPrototype(prototype: object) {
          Object.defineProperty(prototype, 'original', {
            set(value) {
              assigned.push(value)
              Object.defineProperty(this, 'original', { value })
            },
          })
        },
      },
    },
    columns: [{ accessorKey: 'value' }],
    data: [{ value: 3 }],
  })
  const row = table.getCoreRowModel().rows[0]!
  expect(assigned).toEqual([row.original])
})

it('calls an accessor even if it has its own call property', () => {
  const table = constructTable({
    features,
    columns: [
      {
        id: 'value',
        accessorFn: Object.assign((row: { value: number }) => row.value, {
          call: null,
        }),
        aggregationFn: 'sum',
      },
    ],
    data: [{ value: 3 }],
  })
  expect(table.getColumn('value')!.getAggregationValue()).toBe(3)
})

it('reads replacement columns through retained groups and custom readers', () => {
  let read: (() => unknown) | undefined
  const table = constructTable({
    features,
    data: [{ group: 'a', value: 3 }],
    columns: [
      { accessorKey: 'group' },
      {
        accessorKey: 'value',
        aggregationFn: {
          aggregate: ({ getValue, rows }) => {
            read = () => getValue(rows[0]!)
            return 0
          },
        },
      },
    ],
    initialState: { grouping: ['group'] },
  })
  const group = table.getGroupedRowModel().rows[0]!
  const column = table.getColumn('value')!
  column.getAggregationValue()
  table.setOptions((previous) => ({
    ...previous,
    columns: [
      {
        id: 'value',
        accessorFn: (row) => row.value * 10,
        aggregationFn: 'sum',
      },
    ],
  }))
  expect(read!()).toBe(30)
  expect(group.getValue('value')).toBe(30)
})

it('reads rebuilt columns when the original column array returns', () => {
  const columns = [{ accessorKey: 'group' }, { accessorKey: 'value' }]
  const table = constructTable({
    features,
    data: [
      { group: 'a', value: 5 },
      { group: 'a', value: 5 },
    ],
    columns,
    defaultColumn: { aggregationFn: 'sum' },
    initialState: { grouping: ['group'] },
  })
  const group = table.getGroupedRowModel().rows[0]!
  table.setOptions((previous) => ({
    ...previous,
    columns: [...columns],
    defaultColumn: { aggregationFn: 'count' },
  }))
  table.getColumn('value')
  table.setOptions((previous) => ({ ...previous, columns }))
  expect(group.getValue('value')).toBe(2)
})

it('moves rows under a group only when that group is built', () => {
  const parents: Array<Array<string | undefined>> = []
  const table = constructTable({
    features: {
      ...features,
      customFeature: {
        initRowInstanceData(row: { id: string }) {
          if (row.id.startsWith('group:')) {
            parents.push(table.getCoreRowModel().rows.map((r) => r.parentId))
          }
        },
      },
    },
    data: [{ group: 'a' }, { group: 'b' }],
    columns: [{ accessorKey: 'group' }],
    initialState: { grouping: ['group'] },
  })
  table.getGroupedRowModel()
  expect(parents).toEqual([
    ['group:a', undefined],
    ['group:a', 'group:b'],
  ])
})

it('indexes only the rows supplied by the pre-grouped model', () => {
  const table = constructTable({
    features,
    data: [{ group: 'a' }, { group: 'b' }],
    columns: [{ accessorKey: 'group' }],
    initialState: { grouping: ['group'] },
  })
  const model = table.getCoreRowModel()
  const rows = model.rows.slice(1)
  table.getPreGroupedRowModel = () => ({ ...model, rows, flatRows: rows })
  expect(Object.keys(table.getGroupedRowModel().rowsById)).toEqual([
    '1',
    'group:b',
  ])
})

it('finishes grouping callbacks before moving rows under their groups', () => {
  const calls: Array<string> = []
  const table = constructTable({
    features,
    data: [{ group: 'a' }, { group: 'b' }, { group: 'a' }],
    columns: [
      {
        accessorKey: 'group',
        getGroupingValue: (item, i) => {
          calls.push('group' + i)
          return item.group
        },
      },
      {
        id: 'inner',
        getGroupingValue: (_, i) => {
          calls.push('inner' + i)
          return i
        },
      },
    ],
    initialState: { grouping: ['group', 'inner'] },
  })
  table.getGroupedRowModel()
  expect(calls).toEqual([
    'group0',
    'group1',
    'group2',
    'inner0',
    'inner2',
    'inner1',
  ])
})
