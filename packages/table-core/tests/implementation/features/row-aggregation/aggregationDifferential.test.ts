import { describe, expect, it } from 'vitest'
import {
  aggregationFns,
  columnGroupingFeature,
  constructTable,
  createExpandedRowModel,
  createGroupedRowModel,
  rowAggregationFeature,
  rowExpandingFeature,
} from '../../../../src'
import { testFeatures } from '../../../fixtures/features'

// Differential test for the grouped aggregation pipeline: every group row's
// aggregated value must match a reference computed independently from the
// pre-grouped rows, following the documented merge / aggregate rules.

// Rows from tables with different feature sets are compared structurally.
type AnyRow = any

type Node = {
  region: string
  team: string
  tier: number
  amount: number | null | string
  mixed: unknown
  soldAt: Date | null
  status: string
  subRows?: Array<Node>
}

const fnNames = Object.keys(aggregationFns) as Array<
  keyof typeof aggregationFns
>

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function makeNode(random: () => number, depth: number): Node {
  const pick = (list: ReadonlyArray<any>) =>
    list[Math.floor(random() * list.length)]
  const node: Node = {
    region: pick(['north', 'south', 'east']),
    team: pick(['a', 'b', 'c', 'd']),
    tier: pick([1, 2, 3]),
    amount: pick([
      null,
      'n/a',
      Math.round(random() * 1000) / 10,
      Math.round(random() * 1000) / 10,
      Math.round(random() * 1000) / 10,
      -Math.round(random() * 100),
    ]),
    mixed: pick([
      null,
      undefined,
      Number.NaN,
      '7',
      '',
      true,
      new Date(Number.NaN),
      new Date(Date.UTC(2024, 0, 1 + Math.floor(random() * 300))),
      Math.round(random() * 50),
    ]),
    soldAt:
      random() < 0.15
        ? null
        : new Date(Date.UTC(2023, 0, 1) + Math.floor(random() * 3e10)),
    status: pick(['open', 'closed', 'pending', 'open']),
  }
  if (depth > 0 && random() < 0.5) {
    node.subRows = Array.from({ length: 1 + Math.floor(random() * 3) }, () =>
      makeNode(random, depth - 1),
    )
  }
  return node
}

function makeData(seed: number, count: number, treeDepth: number) {
  const random = mulberry32(seed)
  return Array.from({ length: count }, () => makeNode(random, treeDepth))
}

function buildTable(
  data: Array<Node>,
  grouping: Array<string>,
  maxAggregationDepth = 0,
) {
  const features = testFeatures({
    rowAggregationFeature,
    aggregationFns,
    columnGroupingFeature,
    groupedRowModel: createGroupedRowModel(),
    expandedRowModel: createExpandedRowModel(),
    rowExpandingFeature,
  })
  const valueColumns = ['amount', 'mixed', 'soldAt', 'status'] as const
  return constructTable({
    features,
    data,
    getSubRows: (row) => row.subRows,
    columns: [
      { accessorKey: 'region' },
      { accessorKey: 'team' },
      { accessorKey: 'tier', aggregationFn: 'sum' },
      ...valueColumns.flatMap((key) => [
        {
          accessorFn: (row: Node) => row[key],
          id: `${key}:all`,
          aggregationFn: fnNames,
          maxAggregationDepth,
        },
        ...fnNames.map((name) => ({
          accessorFn: (row: Node) => row[key],
          id: `${key}:${name}`,
          aggregationFn: name,
          maxAggregationDepth,
        })),
      ]),
    ],
    initialState: { grouping },
  })
}

function frontier(rows: ReadonlyArray<AnyRow>, maxDepth: number) {
  const result: Array<AnyRow> = []
  const visit = (row: AnyRow, depth: number) => {
    if (row.subRows.length && depth < maxDepth) {
      for (const subRow of row.subRows) visit(subRow, depth + 1)
      return
    }
    result.push(row)
  }
  for (const row of rows) visit(row, 0)
  return result
}

function referenceAggregate(
  name: keyof typeof aggregationFns,
  rows: ReadonlyArray<AnyRow>,
  columnId: string,
) {
  return aggregationReference[name](rows.map((row) => row.getValue(columnId)))
}

// Independent per-fn reference (values in, result out)
const aggregationReference: Record<
  keyof typeof aggregationFns,
  (values: Array<unknown>) => unknown
> = {
  sum: (values) =>
    values.reduce<number>(
      (sum, value) => sum + (typeof value === 'number' ? value : 0),
      0,
    ),
  min: (values) => range(values, -1),
  max: (values) => range(values, 1),
  extent: (values) => {
    const min = range(values, -1)
    return min === undefined ? [undefined, undefined] : [min, range(values, 1)]
  },
  mean: (values) => {
    let count = 0
    let sum = 0
    for (const value of values) {
      if (value == null) continue
      const number = typeof value === 'number' ? value : +(value as any)
      if (Number.isNaN(number)) continue
      count++
      sum += number
    }
    return count ? sum / count : undefined
  },
  median: (values) => {
    const numbers = values.filter(
      (v): v is number => typeof v === 'number' && !Number.isNaN(v),
    )
    if (!numbers.length) return undefined
    numbers.sort((a, b) => a - b)
    const mid = Math.floor(numbers.length / 2)
    return numbers.length % 2
      ? numbers[mid]
      : (numbers[mid - 1]! + numbers[mid]!) / 2
  },
  unique: (values) => Array.from(new Set(values)),
  uniqueCount: (values) => new Set(values).size,
  count: (values) => values.length,
  first: (values) => values[0],
  last: (values) => values[values.length - 1],
}

const mergeReference: Partial<
  Record<keyof typeof aggregationFns, (results: Array<any>) => unknown>
> = {
  sum: (results) =>
    results.reduce<number>(
      (sum, value) => (typeof value === 'number' ? sum + value : sum),
      0,
    ),
  count: (results) =>
    results.reduce<number>(
      (sum, value) => (typeof value === 'number' ? sum + value : sum),
      0,
    ),
  min: (results) => range(results, -1),
  max: (results) => range(results, 1),
  extent: (results) => {
    let kind: string | undefined
    let min: any
    let max: any
    for (const [low, high] of results) {
      const lowKind = rangeKind(low)
      if (!lowKind || low === undefined || high === undefined) continue
      kind ??= lowKind
      if (kind !== lowKind) continue
      if (min === undefined) {
        min = low
        max = high
        continue
      }
      if (num(low) - num(min) < 0) min = low
      if (max === undefined || num(high) - num(max) > 0) max = high
    }
    return [min, max]
  },
  first: (results) => results[0],
  last: (results) => results[results.length - 1],
}

function rangeKind(value: unknown) {
  if (typeof value === 'number' && !Number.isNaN(value)) return 'number'
  if (value instanceof Date && !Number.isNaN(value.getTime())) return 'date'
  return undefined
}

function num(value: any): number {
  return value instanceof Date ? value.getTime() : value
}

function range(values: ReadonlyArray<unknown>, pick: 1 | -1) {
  let kind: string | undefined
  let result: any
  for (const value of values) {
    const valueKind = rangeKind(value)
    if (!valueKind) continue
    if (kind === undefined) {
      kind = valueKind
      result = value
      continue
    }
    if (valueKind !== kind) continue
    const difference = num(value) - num(result)
    if (pick === -1 ? difference < 0 : difference > 0) result = value
  }
  return result
}

type GroupPath = Array<{ columnId: string; value: string }>

/** Expected value for one aggregation fn on a group identified by its path. */
function expectedGroupValue(args: {
  name: keyof typeof aggregationFns
  columnId: string
  path: GroupPath
  grouping: Array<string>
  preGroupedRows: ReadonlyArray<AnyRow>
  maxDepth: number
}): unknown {
  const { name, columnId, path, grouping, preGroupedRows, maxDepth } = args
  const groupedRows = preGroupedRows.filter((row) =>
    path.every((step) => `${row.getValue(step.columnId)}` === step.value),
  )
  const depth = path.length - 1
  if (depth + 1 < grouping.length) {
    const childColumnId = grouping[depth + 1]!
    const merge = mergeReference[name]
    if (merge && childColumnId !== columnId) {
      const childValues = new Map<string, true>()
      for (const row of groupedRows) {
        childValues.set(`${row.getValue(childColumnId)}`, true)
      }
      return merge(
        Array.from(childValues.keys()).map((value) =>
          expectedGroupValue({
            ...args,
            path: [...path, { columnId: childColumnId, value }],
          }),
        ),
      )
    }
  }
  return referenceAggregate(name, frontier(groupedRows, maxDepth), columnId)
}

function checkGroupedTable(
  data: Array<Node>,
  grouping: Array<string>,
  maxDepth = 0,
) {
  const table = buildTable(data, grouping, maxDepth)
  const preGroupedRows = table.getPreGroupedRowModel().rows
  const groupRows = table
    .getGroupedRowModel()
    .flatRows.filter((row) => row.getIsGrouped())
  expect(groupRows.length).toBeGreaterThan(0)

  const pathOf = (row: AnyRow): GroupPath => {
    const path: GroupPath = []
    let current: AnyRow | undefined = row
    while (current && current.getIsGrouped()) {
      path.unshift({
        columnId: current.groupingColumnId!,
        value: `${current.groupingValue}`,
      })
      current = current.getParentRow()
    }
    return path
  }

  let checked = 0
  for (const row of groupRows) {
    const path = pathOf(row)
    for (const key of ['amount', 'mixed', 'soldAt', 'status']) {
      const all = row.getValue<Record<string, unknown>>(`${key}:all`)
      expect(Object.keys(all)).toEqual(fnNames)
      // cached: the same object comes back on every read
      expect(row.getValue(`${key}:all`)).toBe(all)
      for (const name of fnNames) {
        const expected = expectedGroupValue({
          name,
          columnId: `${key}:${name}`,
          path,
          grouping,
          preGroupedRows,
          maxDepth,
        })
        expect(row.getValue(`${key}:${name}`)).toEqual(expected)
        expect(all[name]).toEqual(expected)
        checked++
      }
    }
    // a deeper grouping column is aggregated; an own/ancestor one is inherited
    const tierIndex = grouping.indexOf('tier')
    if (tierIndex !== -1 && tierIndex <= path.length - 1) {
      expect(row.getValue('tier')).toBe(
        preGroupedRows.find((candidate) =>
          path.every(
            (step) => `${candidate.getValue(step.columnId)}` === step.value,
          ),
        )!.original.tier,
      )
    } else {
      expect(row.getValue('tier')).toEqual(
        expectedGroupValue({
          name: 'sum',
          columnId: 'tier',
          path,
          grouping,
          preGroupedRows,
          maxDepth: 0,
        }),
      )
    }
  }
  expect(checked).toBeGreaterThan(0)
  return table
}

describe('grouped aggregation matches the reference pipeline', () => {
  it('one grouping level over flat data', () => {
    checkGroupedTable(makeData(11, 300, 0), ['region'])
  })

  it('three grouping levels over flat data (merge path)', () => {
    checkGroupedTable(makeData(12, 600, 0), ['region', 'team', 'tier'])
  })

  it('aggregates a deeper grouping column at ancestor levels', () => {
    checkGroupedTable(makeData(13, 400, 0), ['region', 'tier', 'team'])
  })

  it('tree data with default, nested and unlimited aggregation depth', () => {
    const data = makeData(14, 150, 2)
    checkGroupedTable(data, ['region', 'team'], 0)
    checkGroupedTable(data, ['region', 'team'], 1)
    checkGroupedTable(data, ['region'], Infinity)
  })

  it('root aggregation values match the reference over pre-grouped rows', () => {
    const data = makeData(15, 250, 1)
    for (const maxDepth of [0, 1, Infinity]) {
      const table = buildTable(data, [], maxDepth)
      const rows = table.getPreGroupedRowModel().rows
      for (const key of ['amount', 'mixed', 'soldAt', 'status']) {
        for (const name of fnNames) {
          const columnId = `${key}:${name}`
          const expected = referenceAggregate(
            name,
            frontier(rows, maxDepth),
            columnId,
          )
          const column = table.getColumn(columnId)!
          expect(column.getAggregationValue()).toEqual(expected)
          // explicit rows with duplicates are de-duplicated by id
          expect(
            column.getAggregationValue({ rows: [...rows, ...rows] }),
          ).toEqual(expected)
        }
      }
    }
  })

  it('aggregates supplied group rows through their aggregated values', () => {
    const table = buildTable(makeData(16, 200, 0), ['region', 'team'])
    const groupRows = table.getRowModel().rows
    for (const name of ['sum', 'min', 'max', 'count'] as const) {
      const columnId = `amount:${name}`
      expect(
        table.getColumn(columnId)!.getAggregationValue({ rows: groupRows }),
      ).toEqual(
        aggregationReference[name](
          groupRows.map((row) => row.getValue(columnId)),
        ),
      )
    }
  })

  it('recomputes after data changes', () => {
    const table = buildTable(makeData(17, 120, 0), ['region'])
    const before = table.getGroupedRowModel().rows.map((row) => ({
      id: row.id,
      sum: row.getValue('amount:sum'),
    }))
    const nextData = makeData(18, 120, 0)
    table.setOptions((old) => ({ ...old, data: nextData }))
    const after = table.getGroupedRowModel().rows
    expect(after.map((row) => row.id)).not.toEqual([])
    const preGroupedRows = table.getPreGroupedRowModel().rows
    for (const row of after) {
      expect(row.getValue('amount:sum')).toEqual(
        referenceAggregate(
          'sum',
          preGroupedRows.filter(
            (candidate) =>
              `${candidate.getValue('region')}` === `${row.groupingValue}`,
          ),
          'amount:sum',
        ),
      )
    }
    expect(before.length).toBeGreaterThan(0)
  })
})
