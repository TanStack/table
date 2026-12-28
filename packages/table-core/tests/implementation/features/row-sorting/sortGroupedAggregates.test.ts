import { describe, expect, it } from 'vitest'
import {
  aggregationFn_count,
  columnGroupingFeature,
  constructAggregationFn,
  constructTable,
  createGroupedRowModel,
  createSortedRowModel,
  rowAggregationFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_text,
} from '../../../../src'
import { testFeatures } from '../../../fixtures/features'
import type { ColumnDef } from '../../../../src'

type Member = { team: string; member: string }

const features = testFeatures({
  aggregationFns: { count: aggregationFn_count },
  columnGroupingFeature,
  groupedRowModel: createGroupedRowModel(),
  rowAggregationFeature,
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, text: sortFn_text },
})

const letters = 'jihgfedcba'

const makeTeam = (team: string, size: number): Array<Member> =>
  Array.from({ length: size }, (_, i) => ({ team, member: letters[i]! }))

const data = [
  ...makeTeam('red', 2),
  ...makeTeam('blue', 10),
  ...makeTeam('green', 3),
]

function makeTable(
  member: Partial<ColumnDef<typeof features, Member, any>>,
  desc = false,
  members = data,
) {
  return constructTable<typeof features, Member>({
    data: members,
    columns: [
      { accessorKey: 'team', id: 'team' },
      { accessorKey: 'member', id: 'member', ...member } as any,
    ],
    features,
    initialState: {
      grouping: ['team'],
      sorting: [{ id: 'member', desc }],
    },
  })
}

const byTeam = (values: Record<string, unknown>) =>
  constructAggregationFn<any, Member>({
    aggregate: ({ rows }) => values[rows[0]!.original.team] ?? null,
  })

const groups = (table: ReturnType<typeof makeTable>) =>
  table
    .getSortedRowModel()
    .rows.map((row) => [row.getValue('team'), row.getValue('member')])

describe('sorting grouped rows by an aggregated value', () => {
  it('sorts a count of strings as numbers', () => {
    expect(groups(makeTable({ aggregationFn: 'count' }))).toEqual([
      ['red', 2],
      ['green', 3],
      ['blue', 10],
    ])
    expect(groups(makeTable({ aggregationFn: 'count' }, true))).toEqual([
      ['blue', 10],
      ['green', 3],
      ['red', 2],
    ])
  })

  it('still sorts the rows inside each group as text', () => {
    const table = makeTable({ aggregationFn: 'count' })
    const blue = table
      .getSortedRowModel()
      .rows.find((row) => row.getValue('team') === 'blue')!

    expect(blue.subRows.map((row) => row.getValue('member'))).toEqual(
      [...letters].reverse(),
    )
  })

  it('sorts fractional aggregates of alphanumeric strings by value', () => {
    const table = makeTable({
      accessorFn: (row) => `item 1${row.member}`,
      aggregationFn: byTeam({ red: 1.5, blue: 1.25, green: -2 }),
    })

    expect(groups(table)).toEqual([
      ['green', -2],
      ['blue', 1.25],
      ['red', 1.5],
    ])
  })

  it('still sorts string aggregates as text', () => {
    const table = makeTable({
      aggregationFn: byTeam({ red: 'b', blue: 'A', green: 'C' }),
    })

    expect(groups(table).map(([, value]) => value)).toEqual(['A', 'b', 'C'])
  })

  it('chooses text when the first ten groups have no value', () => {
    const empty = Array.from({ length: 10 }, (_, i) => `empty ${i}`)
    const table = makeTable(
      { aggregationFn: byTeam({ red: 'b', blue: 'A', green: 'C' }) },
      false,
      [...empty.flatMap((team) => makeTeam(team, 1)), ...data],
    )

    expect(
      groups(table)
        .map(([, value]) => value)
        .filter(Boolean),
    ).toEqual(['A', 'b', 'C'])
  })

  it('keeps an explicit sortFn', () => {
    const table = makeTable({ aggregationFn: 'count', sortFn: 'text' })

    expect(groups(table).map(([, value]) => value)).toEqual([10, 2, 3])
  })
})
