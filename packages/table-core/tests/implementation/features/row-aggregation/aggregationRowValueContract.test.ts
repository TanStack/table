import { describe, expect, it } from 'vitest'
import {
  aggregationFns,
  columnGroupingFeature,
  constructTable,
  createGroupedRowModel,
  createSortedRowModel,
  rowAggregationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFns,
} from '../../../../src'
import { testFeatures } from '../../../fixtures/features'
import type { TableFeature } from '../../../../src'

// Aggregation reads leaf values through the same per-row cache as
// `row.getValue`: an accessor runs at most once per row and column, and every
// reader sees the same value instance.

type Item = { group: string; team: string; time: number }

const data: Array<Item> = [
  { group: 'a', team: 'z', time: 3 },
  { group: 'a', team: 'x', time: 1 },
  { group: 'b', team: 'x', time: 2 },
  { group: 'a', team: 'x', time: 4 },
]

function buildTable(
  valueColumn: { accessorFn: (row: Item) => unknown; aggregationFn: any },
  options: {
    grouping?: Array<string>
    groupAccessor?: (row: Item) => string
    extra?: Record<string, TableFeature>
  } = {},
) {
  const features = testFeatures({
    rowAggregationFeature,
    aggregationFns,
    columnGroupingFeature,
    groupedRowModel: createGroupedRowModel(),
    rowSortingFeature,
    sortFns,
    sortedRowModel: createSortedRowModel(),
    ...options.extra,
  })
  return constructTable<any, Item>({
    features,
    data,
    columns: [
      {
        id: 'group',
        accessorFn: options.groupAccessor ?? ((row) => row.group),
      },
      { accessorKey: 'team' },
      { id: 'value', ...valueColumn },
    ] as any,
    initialState: { grouping: options.grouping ?? ['group'] },
  }) as any
}

describe('aggregation shares the row value cache', () => {
  it('runs each accessor once per row across grouping, aggregation and cell reads', () => {
    let valueCalls = 0
    let groupCalls = 0
    const table = buildTable(
      {
        accessorFn: (row) => {
          valueCalls++
          return row.time
        },
        aggregationFn: ['sum', 'mean', 'extent', 'median'],
      },
      {
        grouping: ['group', 'team'],
        groupAccessor: (row) => {
          groupCalls++
          return row.group
        },
      },
    )
    const model = table.getGroupedRowModel()
    for (const row of model.flatRows) row.getValue('value')
    table.getColumn('value').getAggregationValue()
    for (const row of table.getCoreRowModel().rows) {
      row.getValue('value')
      row.getValue('group')
    }
    expect(valueCalls).toBe(data.length)
    expect(groupCalls).toBe(data.length)
  })

  it('returns the same Date instance the leaf row exposes, in either read order', () => {
    const makeTable = () =>
      buildTable({
        accessorFn: (row) => new Date(row.time),
        aggregationFn: 'min',
      })

    const aggregateFirst = makeTable()
    const min = aggregateFirst.getGroupedRowModel().rows[0].getValue('value')
    const rootMin = aggregateFirst.getColumn('value').getAggregationValue()
    const leaf = aggregateFirst.getCoreRowModel().rows[1]
    expect(min).toBe(leaf.getValue('value'))
    expect(rootMin).toBe(min)

    const leafFirst = makeTable()
    const seen = leafFirst
      .getCoreRowModel()
      .rows.map((row: any) => row.getValue('value'))
    expect(leafFirst.getGroupedRowModel().rows[0].getValue('value')).toBe(
      seen[1],
    )
    expect(leafFirst.getColumn('value').getAggregationValue()).toBe(seen[1])
  })

  it('caches undefined accessor results', () => {
    let calls = 0
    const table = buildTable({
      accessorFn: () => {
        calls++
        return undefined
      },
      aggregationFn: ['sum', 'uniqueCount'],
    })
    for (const row of table.getGroupedRowModel().flatRows) row.getValue('value')
    expect(calls).toBe(data.length)
  })
})

describe('values written to row._valuesCache', () => {
  // Editing UIs overwrite cached values in place (see the Material and Mantine
  // example tables), so grouping and aggregation must read them.
  it('are used by grouping and aggregation, with or without a prior read', () => {
    for (const readFirst of [true, false]) {
      const table = buildTable({
        accessorFn: (row) => row.time,
        aggregationFn: 'sum',
      })
      const rows = table.getCoreRowModel().rows
      if (readFirst) {
        for (const row of rows) {
          row.getValue('group')
          row.getValue('value')
        }
      }
      rows[0]._valuesCache.value = 100
      rows[2]._valuesCache.group = 'a'
      const groups = table.getGroupedRowModel().rows
      expect(groups.map((row: any) => row.id)).toEqual(['group:a'])
      expect(groups[0].getValue('value')).toBe(107)
      expect(table.getColumn('value').getAggregationValue()).toBe(107)
    }
  })
})

describe('aggregation honors custom row getValue methods', () => {
  it('uses a getValue assigned to a row before grouping', () => {
    const table = buildTable({
      accessorFn: (row) => row.time,
      aggregationFn: 'sum',
    })
    const row = table.getCoreRowModel().rows[2]
    row.getValue = (columnId: string) => (columnId === 'group' ? 'a' : 50)
    const groups = table.getGroupedRowModel().rows
    expect(groups.map((group: any) => group.id)).toEqual(['group:a'])
    expect(groups[0].getValue('value')).toBe(58)
  })

  it('uses a getValue assigned to a row after grouping', () => {
    const table = buildTable({
      accessorFn: (row) => row.time,
      aggregationFn: 'sum',
    })
    const group = table.getGroupedRowModel().rows[0]
    table.getCoreRowModel().rows[0].getValue = () => 100
    expect(group.getValue('value')).toBe(105)
    expect(table.getColumn('value').getAggregationValue()).toBe(107)
  })

  it('uses a getValue installed on the row prototype by a feature', () => {
    const doubled: TableFeature = {
      assignRowPrototype: (prototype: any) => {
        const original = prototype.getValue
        prototype.getValue = function (columnId: string) {
          const value = original.call(this, columnId)
          return columnId === 'value' ? value * 2 : value
        }
      },
    }
    const table = buildTable(
      { accessorFn: (row) => row.time, aggregationFn: 'sum' },
      { extra: { doubled } },
    )
    expect(table.getGroupedRowModel().rows[0].getValue('value')).toBe(16)
    expect(table.getColumn('value').getAggregationValue()).toBe(20)
  })
})

describe('sorting a grouped model', () => {
  it('does not change order-dependent aggregates, whichever model is read first', () => {
    for (const fn of ['first', 'last', 'unique'] as const) {
      const read = (sortedFirst: boolean) => {
        const table = buildTable(
          { accessorFn: (row) => row.time, aggregationFn: fn },
          { grouping: ['group', 'team'] },
        )
        table.setSorting([{ id: 'team', desc: false }])
        const pick = (rows: Array<any>) =>
          rows.find((row) => row.id === 'group:a').getValue('value')
        const grouped = () => pick(table.getGroupedRowModel().rows)
        const sorted = () => pick(table.getSortedRowModel().rows)
        return sortedFirst ? [sorted(), grouped()] : [grouped(), sorted()]
      }
      const expected = { first: 3, last: 4, unique: [3, 1, 4] }[fn]
      expect(read(true)).toEqual([expected, expected])
      expect(read(false)).toEqual([expected, expected])
    }
  })
})

describe('selecting part of a grouped model', () => {
  it('keeps the full group aggregate on grouped selected rows', () => {
    const table = buildTable(
      { accessorFn: (row) => row.time, aggregationFn: ['sum', 'count'] },
      { grouping: ['group', 'team'], extra: { rowSelectionFeature } },
    )
    table.setRowSelection({ 'group:a': true, 'group:a>team:x': true })
    const selected = table.getGroupedSelectedRowModel().rows[0]
    expect(selected.id).toBe('group:a')
    expect(selected.getValue('value')).toEqual({ sum: 8, count: 3 })
  })
})

describe('grouped rowsById', () => {
  it('keeps row-model insertion order for named ids and lets data rows win id collisions', () => {
    const features = testFeatures({
      rowAggregationFeature,
      aggregationFns,
      columnGroupingFeature,
      groupedRowModel: createGroupedRowModel(),
    })
    const build = (ids: Array<string>) =>
      constructTable({
        features,
        data: ids.map((id, index) => ({ id, group: index === 1 ? 'b' : 'a' })),
        columns: [{ accessorKey: 'group' }],
        getRowId: (row) => row.id,
        initialState: { grouping: ['group'] },
      }).getGroupedRowModel()

    const model = build(['one', 'two', 'three'])
    expect(Object.keys(model.rowsById)).toEqual([
      'one',
      'three',
      'group:a',
      'two',
      'group:b',
    ])

    const colliding = build(['one', 'group:a', 'three'])
    expect(colliding.rowsById['group:a']!.original.group).toBe('b')
  })
})
