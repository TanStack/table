import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  rowAggregationFeature,
  aggregationFns,
  columnFilteringFeature,
  columnGroupingFeature,
  constructTable,
  createExpandedRowModel,
  createFilteredRowModel,
  createGroupedRowModel,
  createPaginatedRowModel,
  constructAggregationFn,
  filterFn_equalsString,
  rowPaginationFeature,
  rowExpandingFeature,
  rowSelectionFeature,
} from '../../../../src'
import { testFeatures } from '../../../fixtures/features'
import type { ColumnDef } from '../../../../src'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('rowAggregationFeature', () => {
  it('aggregates scalar and keyed root values without grouping', () => {
    const features = testFeatures({ rowAggregationFeature, aggregationFns })
    const data = [{ amount: 10 }, { amount: 20 }, { amount: null }]
    const columns: Array<
      ColumnDef<typeof features, (typeof data)[number], any>
    > = [
      { accessorKey: 'amount', id: 'scalar', aggregationFn: 'sum' },
      {
        accessorFn: (row) => row.amount,
        id: 'multiple',
        aggregationFn: [
          'count',
          'mean',
          { id: 'range', aggregationFn: 'extent' },
        ],
      },
      { accessorFn: (row) => row.amount, id: 'empty', aggregationFn: [] },
    ]
    const table = constructTable({ features, data, columns })

    expect(table.getColumn('scalar')!.getAggregationValue()).toBe(30)
    expect(table.getColumn('scalar')!.getAggregationValue({ rows: [] })).toBe(0)
    expect(table.getColumn('multiple')!.getAggregationValue()).toEqual({
      count: 3,
      mean: 15,
      range: [10, 20],
    })
    expect(table.getColumn('empty')!.getAggregationValue()).toEqual({})
    expect(
      table
        .getColumn('multiple')!
        .getAggregationFns()
        .map((fn) => fn.id),
    ).toEqual(['count', 'mean', 'range'])
    expect(
      table.getCoreRowModel().rows[0]!.getAllCells()[0]!.getIsAggregated(),
    ).toBe(false)
  })

  it('infers auto aggregation from the first core row value', () => {
    const features = testFeatures({ rowAggregationFeature, aggregationFns })
    const table = constructTable({
      features,
      data: [{ amount: 2 }, { amount: 3 }],
      columns: [{ accessorKey: 'amount' }],
    })

    const rows = table.getCoreRowModel().rows
    const firstGetValue = vi.spyOn(rows[0]!, 'getValue')
    const secondGetValue = vi.spyOn(rows[1]!, 'getValue')
    const column = table.getColumn('amount')!

    expect(column.getAutoAggregationFn()).toBe(aggregationFns.sum)
    expect(column.getAutoAggregationFn()).toBe(aggregationFns.sum)
    expect(firstGetValue).toHaveBeenCalledTimes(1)
    expect(secondGetValue).not.toHaveBeenCalled()
    expect(table.getColumn('amount')!.getAggregationValue()).toBe(5)
  })

  it('infers auto aggregation for nullable columns when the first value is nullish', () => {
    type NullableSale = {
      status: string
      amount: number | null
      soldAt?: Date
    }
    const features = testFeatures({
      rowAggregationFeature,
      columnGroupingFeature,
      groupedRowModel: createGroupedRowModel(),
      aggregationFns,
    })
    const first = new Date('2024-01-01')
    const last = new Date('2024-02-01')
    const columns: Array<ColumnDef<typeof features, NullableSale, any>> = [
      { accessorKey: 'status' },
      { accessorKey: 'amount' },
      { accessorKey: 'soldAt' },
    ]
    const table = constructTable({
      features,
      data: [
        { status: 'a', amount: null },
        { status: 'a', amount: 10, soldAt: last },
        { status: 'a', amount: 20, soldAt: first },
      ],
      columns,
      initialState: { grouping: ['status'] },
    })

    const groupRow = table.getGroupedRowModel().rows[0]!
    expect(groupRow.getValue('amount')).toBe(30)
    expect(groupRow.getValue('soldAt')).toEqual([first, last])
    expect(table.getColumn('amount')!.getAggregationValue()).toBe(30)
  })

  it('does not leave stale cached values when an all-nullish column accessor is replaced', () => {
    const data = [
      { a: null as number | null, b: 1 },
      { a: null as number | null, b: 3 },
    ]
    const features = testFeatures({ rowAggregationFeature, aggregationFns })
    const table = constructTable({
      features,
      data,
      columns: [{ id: 'metric', accessorFn: (row) => row.a }],
    })

    expect(table.getColumn('metric')!.getAutoAggregationFn()).toBeUndefined()

    table.setOptions((old) => ({
      ...old,
      columns: [
        {
          id: 'metric',
          accessorFn: (row) => row.b,
          aggregationFn: 'sum',
        },
      ],
    }))

    expect(table.getCoreRowModel().rows[0]!.getValue('metric')).toBe(1)
    expect(table.getCoreRowModel().rows[1]!.getValue('metric')).toBe(3)
    expect(table.getColumn('metric')!.getAggregationValue()).toBe(4)
  })

  it('infers auto aggregation from custom coreRowModel rows without an accessorFn', () => {
    const row = {
      id: '0',
      index: 0,
      depth: 0,
      original: {},
      subRows: [],
      getValue: () => 7,
    } as any
    const features = testFeatures({
      rowAggregationFeature,
      aggregationFns,
      coreRowModel: () => () => ({
        rows: [row],
        flatRows: [row],
        rowsById: { '0': row },
      }),
    })
    const table = constructTable({
      features,
      data: [{}],
      columns: [{ id: 'computed' }],
    })

    expect(table.getColumn('computed')!.getAutoAggregationFn()).toBe(
      aggregationFns.sum,
    )
    expect(table.getColumn('computed')!.getAggregationValue()).toBe(7)
  })

  it('infers auto aggregation from custom row.getValue overrides without an accessorFn', () => {
    const features = testFeatures({
      rowAggregationFeature,
      aggregationFns,
    })
    const table = constructTable({
      features: {
        ...features,
        customReaderFeature: {
          assignRowPrototype: (prototype: Record<string, any>) => {
            prototype.getValue = () => 7
          },
        },
      } as typeof features,
      data: [{}],
      columns: [{ id: 'computed' }],
    })

    expect(table.getColumn('computed')!.getAutoAggregationFn()).toBe(
      aggregationFns.sum,
    )
    expect(table.getColumn('computed')!.getAggregationValue()).toBe(7)
  })

  it('caches the default rows, invalidates with data, and recomputes explicit rows', () => {
    const aggregate = vi.fn(({ rows }) => rows.length)
    const sized = constructAggregationFn<any, any, unknown, number>({
      aggregate,
    })
    const features = testFeatures({
      rowAggregationFeature,
      aggregationFns: { sized },
    })
    const columns: Array<ColumnDef<typeof features, { value: number }, any>> = [
      { accessorKey: 'value', aggregationFn: 'sized' },
    ]
    const table = constructTable({
      features,
      data: [{ value: 1 }, { value: 2 }],
      columns,
    })
    const column = table.getColumn('value')!

    expect(column.getAggregationValue()).toBe(2)
    expect(column.getAggregationValue()).toBe(2)
    expect(aggregate).toHaveBeenCalledTimes(1)

    const rows = table.getCoreRowModel().rows
    expect(column.getAggregationValue({ rows })).toBe(2)
    expect(column.getAggregationValue({ rows })).toBe(2)
    expect(aggregate).toHaveBeenCalledTimes(3)

    table.setOptions((old) => ({ ...old, data: [...old.data, { value: 3 }] }))
    expect(column.getAggregationValue()).toBe(3)
    expect(aggregate).toHaveBeenCalledTimes(4)
  })

  it('includes aggregation depth in the default-row cache key', () => {
    type Node = { value: number; subRows?: Array<Node> }
    const aggregate = vi.fn(({ rows }) => rows.length)
    const sized = constructAggregationFn<any, any, unknown, number>({
      aggregate,
    })
    const features = testFeatures({
      rowAggregationFeature,
      aggregationFns: { sized },
    })
    const table = constructTable({
      features,
      data: [{ value: 10, subRows: [{ value: 1 }, { value: 2 }] }],
      columns: [{ accessorKey: 'value', aggregationFn: 'sized' }],
      getSubRows: (row: Node) => row.subRows,
    })
    const column = table.getColumn('value')!

    expect(column.getAggregationValue()).toBe(1)
    expect(column.getAggregationValue()).toBe(1)
    expect(aggregate).toHaveBeenCalledTimes(1)

    expect(column.getAggregationValue({ maxDepth: 1 })).toBe(2)
    expect(column.getAggregationValue({ maxDepth: 1 })).toBe(2)
    expect(aggregate).toHaveBeenCalledTimes(2)

    expect(column.getAggregationValue()).toBe(1)
    expect(aggregate).toHaveBeenCalledTimes(3)
  })

  it('accepts rows from any row model or custom selection', () => {
    const features = testFeatures({
      rowAggregationFeature,
      aggregationFns,
      columnFilteringFeature,
      filterFns: { equalsString: filterFn_equalsString },
      filteredRowModel: createFilteredRowModel(),
      paginatedRowModel: createPaginatedRowModel(),
      rowPaginationFeature,
      rowSelectionFeature,
    })
    const data = [
      { category: 'a', amount: 1 },
      { category: 'a', amount: 2 },
      { category: 'b', amount: 4 },
      { category: 'a', amount: 8 },
    ]
    const columns: Array<
      ColumnDef<typeof features, (typeof data)[number], any>
    > = [
      { accessorKey: 'category', filterFn: 'equalsString' },
      { accessorKey: 'amount', aggregationFn: 'sum' },
    ]
    const table = constructTable({
      features,
      data,
      columns,
      initialState: {
        columnFilters: [{ id: 'category', value: 'a' }],
        pagination: { pageIndex: 0, pageSize: 2 },
        rowSelection: { '1': true, '2': true },
      },
    })
    const column = table.getColumn('amount')!

    expect(column.getAggregationValue()).toBe(11)
    expect(
      column.getAggregationValue({ rows: table.getCoreRowModel().rows }),
    ).toBe(15)
    expect(column.getAggregationValue({ rows: table.getRowModel().rows })).toBe(
      3,
    )
    expect(
      column.getAggregationValue({
        rows: table.getFilteredSelectedRowModel().rows,
      }),
    ).toBe(2)
    expect(
      column.getAggregationValue({
        rows: [table.getCoreRowModel().rows[2]!],
      }),
    ).toBe(4)
  })

  it('selects a unique depth frontier and keeps shorter ragged branches', () => {
    type Node = { amount: number; subRows?: Array<Node> }
    const features = testFeatures({ rowAggregationFeature, aggregationFns })
    const data: Array<Node> = [
      {
        amount: 100,
        subRows: [{ amount: 2 }, { amount: 3 }],
      },
      { amount: 200 },
    ]
    const table = constructTable({
      features,
      data,
      columns: [{ accessorKey: 'amount', aggregationFn: 'sum' }],
      getSubRows: (row) => row.subRows,
    })
    const rows = table.getCoreRowModel().rows
    const parent = rows[0]!
    const column = table.getColumn('amount')!

    expect(column.getAggregationValue()).toBe(300)
    expect(column.getAggregationValue({ maxDepth: 1 })).toBe(205)
    expect(column.getAggregationValue({ maxDepth: Infinity })).toBe(205)
    expect(
      column.getAggregationValue({
        maxDepth: 1,
        rows: [parent, parent.subRows[0]!],
      }),
    ).toBe(5)
    expect(table.getMaxSubRowDepth()).toBe(1)
  })

  it('preserves ragged frontier order and deduplicates overlapping row inputs', () => {
    type Node = { label: string; subRows?: Array<Node> }
    const collectLabels = constructAggregationFn<
      any,
      Node,
      string,
      Array<string>
    >({
      aggregate: ({ rows }) => rows.map((row) => row.original.label),
    })
    const features = testFeatures({
      rowAggregationFeature,
      aggregationFns: { collectLabels },
    })
    const data: Array<Node> = [
      {
        label: 'a',
        subRows: [
          {
            label: 'a0',
            subRows: [{ label: 'a00' }, { label: 'a01' }],
          },
        ],
      },
      { label: 'b' },
    ]
    const table = constructTable({
      features,
      data,
      columns: [{ accessorKey: 'label', aggregationFn: 'collectLabels' }],
      getSubRows: (row: Node) => row.subRows,
    })
    const column = table.getColumn('label')!
    const rows = table.getCoreRowModel().rows

    expect(column.getAggregationValue({ maxDepth: 0 })).toEqual(['a', 'b'])
    expect(column.getAggregationValue({ maxDepth: 1 })).toEqual(['a0', 'b'])
    expect(column.getAggregationValue({ maxDepth: Infinity })).toEqual([
      'a00',
      'a01',
      'b',
    ])
    expect(
      column.getAggregationValue({
        maxDepth: Infinity,
        rows: [rows[0]!, rows[0]!.subRows[0]!],
      }),
    ).toEqual(['a00', 'a01'])
  })

  it('uses handled column values and configurable local fallback', () => {
    const features = testFeatures({ rowAggregationFeature, aggregationFns })
    const resolver = vi.fn(({ rows }) => (rows ? { value: 99 } : undefined))
    const columns: Array<ColumnDef<typeof features, { amount: number }, any>> =
      [
        {
          accessorKey: 'amount',
          aggregationFn: 'sum',
          getAggregationValue: resolver,
        },
      ]
    const table = constructTable({
      features,
      data: [{ amount: 1 }, { amount: 2 }],
      columns,
    })
    const column = table.getColumn('amount')!

    expect(
      column.getAggregationValue({ rows: table.getCoreRowModel().rows }),
    ).toBe(99)
    expect(column.getAggregationValue()).toBe(3)

    table.setOptions((old) => ({ ...old, manualAggregation: true }))
    expect(column.getAggregationValue()).toBeUndefined()
    const handledUndefined = vi.fn(() => ({ value: undefined }))
    table.setOptions((old) => ({
      ...old,
      columns: [
        {
          accessorKey: 'amount',
          aggregationFn: 'sum',
          getAggregationValue: handledUndefined,
        },
      ],
    }))
    expect(table.getColumn('amount')!.getAggregationValue()).toBeUndefined()
    expect(handledUndefined).toHaveBeenCalledOnce()
  })

  it('supports a shared aggregation value provider through defaultColumn', () => {
    const features = testFeatures({ rowAggregationFeature, aggregationFns })
    const resolver = vi.fn(({ column }) =>
      column.id === 'amount' ? { value: 42 } : undefined,
    )
    const table = constructTable({
      features,
      data: [{ amount: 1 }],
      columns: [{ accessorKey: 'amount', aggregationFn: 'sum' }],
      defaultColumn: { getAggregationValue: resolver },
    })

    expect(table.getColumn('amount')!.getAggregationValue()).toBe(42)
    expect(resolver).toHaveBeenCalledOnce()
  })

  it('warns and preserves undefined keys for invalid multi configurations', () => {
    vi.stubEnv('NODE_ENV', 'development')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const features = testFeatures({ rowAggregationFeature, aggregationFns })
    const table = constructTable({
      features,
      data: [{ amount: 1 }],
      columns: [
        {
          accessorKey: 'amount',
          aggregationFn: ['sum', 'sum', 'missing'] as any,
        },
      ],
    })

    expect(table.getColumn('amount')!.getAggregationValue()).toEqual({
      missing: undefined,
      sum: undefined,
    })
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('duplicated'))
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('not registered'))
  })
})

describe('aggregation and grouping integration', () => {
  it('provides groupingRow only for grouped aggregation contexts', () => {
    const aggregate = vi.fn(({ rows }) => rows.length)
    const sized = constructAggregationFn<any, any, unknown, number>({
      aggregate,
    })
    const features = testFeatures({
      rowAggregationFeature,
      aggregationFns: { sized },
      columnGroupingFeature,
      groupedRowModel: createGroupedRowModel(),
    })
    const table = constructTable({
      features,
      data: [
        { region: 'a', amount: 1 },
        { region: 'a', amount: 2 },
      ],
      columns: [
        { accessorKey: 'region' },
        { accessorKey: 'amount', aggregationFn: 'sized' },
      ],
      initialState: { grouping: ['region'] },
    })
    const column = table.getColumn('amount')!

    expect(column.getAggregationValue()).toBe(2)
    const rootContext = aggregate.mock.calls[0]![0]
    expect(rootContext).not.toHaveProperty('subRows')
    expect(rootContext).not.toHaveProperty('groupingRow')
    expect(rootContext).not.toHaveProperty('source')

    const groupingRow = table.getGroupedRowModel().rows[0]!
    expect(groupingRow.getValue('amount')).toBe(2)
    const groupedContext = aggregate.mock.calls[1]![0]
    expect(groupedContext.subRows).toBe(groupingRow.subRows)
    expect(groupedContext.groupingRow).toBe(groupingRow)
    expect(groupedContext.groupingRow!.depth).toBe(0)
    expect(groupedContext).not.toHaveProperty('source')
  })

  it('lets aggregate choose immediate sub-rows instead of terminal rows', () => {
    const aggregate = vi.fn(({ subRows, rows }) =>
      subRows ? subRows.length : rows.length,
    )
    const childCount = constructAggregationFn<any, any, unknown, number>({
      aggregate,
    })
    const features = testFeatures({
      rowAggregationFeature,
      aggregationFns: { childCount },
      columnGroupingFeature,
      groupedRowModel: createGroupedRowModel(),
    })
    const table = constructTable({
      features,
      data: [
        { region: 'a', team: 'x', amount: 1 },
        { region: 'a', team: 'x', amount: 2 },
        { region: 'a', team: 'y', amount: 3 },
      ],
      columns: [
        { accessorKey: 'region' },
        { accessorKey: 'team' },
        { accessorKey: 'amount', aggregationFn: 'childCount' },
      ],
      initialState: { grouping: ['region', 'team'] },
    })

    const region = table.getGroupedRowModel().rows[0]!
    const team = region.subRows[0]!

    expect(team.getValue('amount')).toBe(2)
    expect(region.getValue('amount')).toBe(2)

    const terminalContext = aggregate.mock.calls[0]![0]
    expect(terminalContext.subRows).toBe(team.subRows)
    expect(terminalContext.rows).toHaveLength(2)

    const nestedContext = aggregate.mock.calls[1]![0]
    expect(nestedContext.subRows).toBe(region.subRows)
    expect(nestedContext.subRows).toHaveLength(2)
    expect(nestedContext.rows).toHaveLength(3)
  })

  it('preserves direct sub-row semantics for reaggregatable built-ins', () => {
    type Node = {
      amount: number
      region?: string
      subRows?: Array<Node>
      team?: string
    }
    const features = testFeatures({
      rowAggregationFeature,
      aggregationFns,
      columnGroupingFeature,
      groupedRowModel: createGroupedRowModel(),
    })
    const data: Array<Node> = [
      {
        amount: 100,
        region: 'a',
        team: 'x',
        subRows: [{ amount: 1 }, { amount: 2 }],
      },
      {
        amount: 200,
        region: 'a',
        team: 'y',
        subRows: [{ amount: 3 }, { amount: 4 }],
      },
    ]
    const table = constructTable({
      features,
      data,
      columns: [
        { accessorKey: 'region' },
        { accessorKey: 'team' },
        { accessorFn: (row) => row.amount, id: 'sum', aggregationFn: 'sum' },
        { accessorFn: (row) => row.amount, id: 'min', aggregationFn: 'min' },
        { accessorFn: (row) => row.amount, id: 'max', aggregationFn: 'max' },
        {
          accessorFn: (row) => row.amount,
          id: 'extent',
          aggregationFn: 'extent',
        },
        {
          accessorFn: (row) => row.amount,
          id: 'stats',
          aggregationFn: ['sum', 'mean', 'count'],
        },
        {
          accessorFn: (row) => row.amount,
          id: 'subRowStats',
          aggregationFn: ['sum', 'mean', 'count'],
          maxAggregationDepth: 1,
        },
      ],
      getSubRows: (row) => row.subRows,
      initialState: { grouping: ['region', 'team'] },
    })

    const region = table.getGroupedRowModel().rows[0]!
    const teams = region.subRows

    expect(teams.map((row) => row.getValue('sum'))).toEqual([100, 200])
    expect(region.getValue('sum')).toBe(300)
    expect(region.getValue('min')).toBe(100)
    expect(region.getValue('max')).toBe(200)
    expect(region.getValue('extent')).toEqual([100, 200])
    expect(region.getValue('stats')).toEqual({
      count: 2,
      mean: 150,
      sum: 300,
    })
    expect(region.getValue('subRowStats')).toEqual({
      count: 4,
      mean: 2.5,
      sum: 10,
    })

    expect(table.getColumn('sum')!.getAggregationValue()).toBe(300)
    expect(table.getColumn('sum')!.getAggregationValue({ maxDepth: 1 })).toBe(
      10,
    )
  })

  it('keeps grouping structural when rowAggregationFeature is absent', () => {
    const features = testFeatures({
      columnGroupingFeature,
      groupedRowModel: createGroupedRowModel(),
    })
    const table = constructTable({
      features,
      data: [
        { group: 'a', amount: 1 },
        { group: 'a', amount: 2 },
      ],
      columns: [{ accessorKey: 'group' }, { accessorKey: 'amount' }],
      initialState: { grouping: ['group'] },
    })

    expect(
      table.getGroupedRowModel().rows[0]!.getValue('amount'),
    ).toBeUndefined()
  })

  it('computes nested scalar/keyed values and aggregates deeper grouping columns', () => {
    const features = testFeatures({
      rowAggregationFeature,
      aggregationFns,
      columnGroupingFeature,
      groupedRowModel: createGroupedRowModel(),
    })
    const data = [
      { region: 'north', level: 1, amount: 10, soldAt: new Date('2024-01-01') },
      { region: 'north', level: 1, amount: 20, soldAt: new Date('2024-02-01') },
      {
        region: 'north',
        level: 2,
        amount: 100,
        soldAt: new Date('2024-03-01'),
      },
    ]
    const columns: Array<
      ColumnDef<typeof features, (typeof data)[number], any>
    > = [
      { accessorKey: 'region' },
      { accessorKey: 'level', aggregationFn: 'sum' },
      {
        accessorKey: 'amount',
        aggregationFn: ['sum', 'mean', 'extent'],
      },
      { accessorKey: 'soldAt', aggregationFn: 'extent' },
    ]
    const table = constructTable({
      features,
      data,
      columns,
      initialState: { grouping: ['region', 'level'] },
    })
    const region = table.getGroupedRowModel().rows[0]!
    const level = region.subRows[0]!

    expect(region.getValue('level')).toBe(4)
    expect(level.getValue('level')).toBe(1)
    expect(region.getValue('amount')).toEqual({
      extent: [10, 100],
      mean: 130 / 3,
      sum: 130,
    })
    expect(region.getValue('soldAt')).toEqual([
      data[0]!.soldAt,
      data[2]!.soldAt,
    ])
    const amountCell = region
      .getAllCells()
      .find((cell) => cell.column.id === 'amount')!
    expect(amountCell.getIsAggregated()).toBe(true)
    const defaultAggregatedCell = amountCell.column.columnDef.aggregatedCell
    expect(
      typeof defaultAggregatedCell === 'function'
        ? defaultAggregatedCell(amountCell.getContext())
        : defaultAggregatedCell,
    ).toContain('sum: 130')
    expect(
      region
        .getAllCells()
        .find((cell) => cell.column.id === 'level')!
        .getIsAggregated(),
    ).toBe(false)
  })

  it('caches grouped values and merges sub-row results without rescanning parent leaves', () => {
    const aggregate = vi.fn(({ rows }) => rows.length)
    const merge = vi.fn(
      ({
        subRowResults,
      }: {
        subRowResults: ReadonlyArray<number>
        subRows: ReadonlyArray<unknown>
      }) => subRowResults.reduce((total, value) => total + value, 0),
    )
    const sized = constructAggregationFn<any, any, unknown, number>({
      aggregate,
      merge,
    })
    const features = testFeatures({
      rowAggregationFeature,
      aggregationFns: { sized },
      columnGroupingFeature,
      groupedRowModel: createGroupedRowModel(),
    })
    const table = constructTable({
      features,
      data: [
        { region: 'a', team: 'x', amount: 1 },
        { region: 'a', team: 'x', amount: 2 },
        { region: 'a', team: 'y', amount: 3 },
      ],
      columns: [
        { accessorKey: 'region' },
        { accessorKey: 'team' },
        { accessorKey: 'amount', aggregationFn: 'sized' },
      ],
      initialState: { grouping: ['region', 'team'] },
    })
    const region = table.getGroupedRowModel().rows[0]!

    expect(region.getValue('amount')).toBe(3)
    expect(region.getValue('amount')).toBe(3)
    expect(aggregate).toHaveBeenCalledTimes(2)
    expect(merge).toHaveBeenCalledTimes(1)
    expect(merge.mock.calls[0]![0].subRows).toBe(region.subRows)
    expect(merge.mock.calls[0]![0].subRowResults).toEqual([2, 1])
  })

  it('rebuilds grouped aggregation values when column definitions change', () => {
    const features = testFeatures({
      rowAggregationFeature,
      aggregationFns,
      columnGroupingFeature,
      groupedRowModel: createGroupedRowModel(),
    })
    const columns = (
      aggregationFn: 'count' | 'sum',
    ): Array<
      ColumnDef<typeof features, { region: string; amount: number }, any>
    > => [{ accessorKey: 'region' }, { accessorKey: 'amount', aggregationFn }]
    const table = constructTable({
      features,
      data: [
        { region: 'a', amount: 1 },
        { region: 'a', amount: 2 },
      ],
      columns: columns('sum'),
      initialState: { grouping: ['region'] },
    })
    const summedGroup = table.getGroupedRowModel().rows[0]!

    expect(summedGroup.getValue('amount')).toBe(3)

    table.setOptions((old) => ({ ...old, columns: columns('count') }))
    const countedGroup = table.getGroupedRowModel().rows[0]!

    expect(countedGroup).not.toBe(summedGroup)
    expect(countedGroup.getValue('amount')).toBe(2)
  })

  it('applies depth selection to supplied grouped and expanded rows', () => {
    const features = testFeatures({
      rowAggregationFeature,
      aggregationFns,
      columnGroupingFeature,
      expandedRowModel: createExpandedRowModel(),
      groupedRowModel: createGroupedRowModel(),
      rowExpandingFeature,
    })
    const table = constructTable({
      features,
      data: [
        { region: 'a', amount: 1 },
        { region: 'a', amount: 2 },
      ],
      columns: [
        { accessorKey: 'region' },
        { accessorKey: 'amount', aggregationFn: 'sum' },
      ],
      initialState: { grouping: ['region'] },
    })
    const column = table.getColumn('amount')!

    expect(column.getAggregationValue({ rows: table.getRowModel().rows })).toBe(
      3,
    )
    table.setExpanded(true)
    expect(column.getAggregationValue({ rows: table.getRowModel().rows })).toBe(
      6,
    )
    expect(
      column.getAggregationValue({
        maxDepth: Infinity,
        rows: table.getRowModel().rows,
      }),
    ).toBe(3)
  })
})
