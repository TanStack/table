import { describe, expect, it } from 'vitest'
import {
  columnFilteringFeature,
  columnGroupingFeature,
  columnOrderingFeature,
  columnSizingFeature,
  columnVisibilityFeature,
  constructTable,
  createFilteredRowModel,
  createGroupedRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  rowPaginationFeature,
  rowSortingFeature,
} from '../../../../src'
import {
  column_getFlatColumns,
  column_getLeafColumns,
  table_getAllColumns,
  table_getAllFlatColumns,
  table_getAllFlatColumnsById,
  table_getAllLeafColumns,
  table_getAllLeafColumnsById,
  table_getColumn,
  table_getDefaultColumnDef,
} from '../../../../src/static-functions'
import { testFeatures } from '../../../fixtures/features'
import type { ColumnDef } from '../../../../src'

type Item = {
  a: string
  b: string
  c: string
}

const features = testFeatures({})

const columns: Array<ColumnDef<typeof features, Item, any>> = [
  {
    id: 'group',
    header: 'Group',
    columns: [
      { accessorKey: 'a', id: 'a' },
      { accessorKey: 'b', id: 'b' },
    ],
  },
  { accessorKey: 'c', id: 'c' },
]

const data: Array<Item> = [{ a: 'a1', b: 'b1', c: 'c1' }]

function makeTable() {
  return constructTable<typeof features, Item>({
    features,
    columns,
    data,
  })
}

describe('table_getAllColumns', () => {
  it('should build the nested column tree from column defs', () => {
    const table = makeTable()
    const allColumns = table_getAllColumns(table)

    expect(allColumns.map((column) => column.id)).toEqual(['group', 'c'])
    expect(allColumns[0]!.columns.map((column) => column.id)).toEqual([
      'a',
      'b',
    ])
    expect(allColumns[0]!.columns[0]!.parent?.id).toBe('group')
    expect(allColumns[0]!.columns[0]!.depth).toBe(1)
  })

  it('should preserve ordering, parents, depths, and leaf children across three levels', () => {
    const deepColumns: Array<ColumnDef<typeof features, Item, any>> = [
      {
        id: 'outer',
        columns: [
          {
            id: 'inner',
            columns: [
              { accessorKey: 'a', id: 'a' },
              { accessorKey: 'b', id: 'b' },
            ],
          },
          { accessorKey: 'c', id: 'c' },
        ],
      },
    ]
    const table = constructTable<typeof features, Item>({
      features,
      columns: deepColumns,
      data,
    })

    const [outer] = table_getAllColumns(table)
    const [inner, c] = outer!.columns
    const [a, b] = inner!.columns

    expect(outer!.columns.map((column) => column.id)).toEqual(['inner', 'c'])
    expect(inner!.columns.map((column) => column.id)).toEqual(['a', 'b'])
    expect([outer!.depth, inner!.depth, a!.depth, b!.depth, c!.depth]).toEqual([
      0, 1, 2, 2, 1,
    ])
    expect(inner!.parent).toBe(outer)
    expect(c!.parent).toBe(outer)
    expect(a!.parent).toBe(inner)
    expect(b!.parent).toBe(inner)
    expect(a!.columns).toEqual([])
    expect(b!.columns).toEqual([])
    expect(c!.columns).toEqual([])
  })
})

describe('column_getFlatColumns', () => {
  it('should flatten a group column with itself first', () => {
    const table = makeTable()
    const groupColumn = table.getColumn('group')!

    expect(
      column_getFlatColumns(groupColumn).map((column) => column.id),
    ).toEqual(['group', 'a', 'b'])
  })

  it('should return only itself for a leaf column', () => {
    const table = makeTable()
    const leafColumn = table.getColumn('c')!

    expect(
      column_getFlatColumns(leafColumn).map((column) => column.id),
    ).toEqual(['c'])
  })
})

describe('column_getLeafColumns', () => {
  it('should return the descendants of a group column', () => {
    const table = makeTable()
    const groupColumn = table.getColumn('group')!

    expect(
      column_getLeafColumns(groupColumn).map((column) => column.id),
    ).toEqual(['a', 'b'])
  })

  it('should return only itself for a leaf column', () => {
    const table = makeTable()
    const leafColumn = table.getColumn('c')!

    expect(
      column_getLeafColumns(leafColumn).map((column) => column.id),
    ).toEqual(['c'])
  })
})

describe('table_getAllFlatColumns / table_getAllFlatColumnsById', () => {
  it('should include group and leaf columns', () => {
    const table = makeTable()

    expect(table_getAllFlatColumns(table).map((column) => column.id)).toEqual([
      'group',
      'a',
      'b',
      'c',
    ])

    const byId = table_getAllFlatColumnsById(table)
    expect(Object.keys(byId)).toEqual(['group', 'a', 'b', 'c'])
    expect(byId['a']!.id).toBe('a')
  })
})

describe('table_getAllLeafColumns / table_getAllLeafColumnsById', () => {
  it('should exclude group columns', () => {
    const table = makeTable()

    expect(table_getAllLeafColumns(table).map((column) => column.id)).toEqual([
      'a',
      'b',
      'c',
    ])

    const byId = table_getAllLeafColumnsById(table)
    expect(Object.keys(byId)).toEqual(['a', 'b', 'c'])
    expect(byId['group']).toBeUndefined()
  })
})

describe('leaf column order across optional features', () => {
  function leafIds(table: { getAllLeafColumns: () => Array<{ id: string }> }) {
    return table.getAllLeafColumns().map((column) => column.id)
  }

  it('should keep definition order without the ordering or grouping features', () => {
    expect(leafIds(makeTable())).toEqual(['a', 'b', 'c'])
    expect(
      makeTable()
        .getColumn('group')!
        .getLeafColumns()
        .map((column) => column.id),
    ).toEqual(['a', 'b'])
  })

  it('should move grouped columns with only the grouping feature', () => {
    const groupingFeatures = testFeatures({ columnGroupingFeature })
    const table = constructTable<typeof groupingFeatures, Item>({
      features: groupingFeatures,
      columns: [
        {
          id: 'group',
          header: 'Group',
          columns: [
            { accessorKey: 'a', id: 'a' },
            { accessorKey: 'b', id: 'b' },
          ],
        },
        { accessorKey: 'c', id: 'c' },
      ],
      data,
      initialState: { grouping: ['b'] },
    })

    expect(leafIds(table)).toEqual(['b', 'a', 'c'])
    expect(
      table
        .getColumn('group')!
        .getLeafColumns()
        .map((column) => column.id),
    ).toEqual(['b', 'a'])

    table.setOptions((old) => ({ ...old, groupedColumnMode: 'remove' }))
    expect(leafIds(table)).toEqual(['a', 'c'])
  })

  it('should apply column order before moving grouped columns', () => {
    const orderingFeatures = testFeatures({
      columnGroupingFeature,
      columnOrderingFeature,
    })
    const table = constructTable<typeof orderingFeatures, Item>({
      features: orderingFeatures,
      columns: [
        {
          id: 'group',
          header: 'Group',
          columns: [
            { accessorKey: 'a', id: 'a' },
            { accessorKey: 'b', id: 'b' },
          ],
        },
        { accessorKey: 'c', id: 'c' },
      ],
      data,
      initialState: { columnOrder: ['c', 'b', 'a'], grouping: ['a'] },
    })

    expect(leafIds(table)).toEqual(['a', 'c', 'b'])
  })
})

describe('table_getColumn', () => {
  it('should find group and leaf columns by id', () => {
    const table = makeTable()

    expect(table_getColumn(table, 'group')?.id).toBe('group')
    expect(table_getColumn(table, 'b')?.id).toBe('b')
  })

  it('should return undefined for unknown column ids', () => {
    const table = makeTable()

    expect(table_getColumn(table, 'missing')).toBeUndefined()
  })
})

describe('table_getDefaultColumnDef', () => {
  it('should render accessor keys as the default header', () => {
    const table = makeTable()
    const defaultColumnDef = table_getDefaultColumnDef(table)

    const header = defaultColumnDef.header as (props: any) => unknown
    expect(
      header({ header: { column: { columnDef: { accessorKey: 'a' } } } }),
    ).toBe('a')
    expect(
      header({
        header: {
          column: { columnDef: { accessorFn: () => 1, id: 'fn-col' } },
        },
      }),
    ).toBe('fn-col')
    expect(header({ header: { column: { columnDef: {} } } })).toBeNull()
  })

  it('should stringify values in the default cell renderer', () => {
    const table = makeTable()
    const defaultColumnDef = table_getDefaultColumnDef(table)

    const cell = defaultColumnDef.cell as (props: any) => unknown
    expect(cell({ renderValue: () => 42 })).toBe('42')
    expect(cell({ renderValue: () => null })).toBeNull()
  })

  it('should let options.defaultColumn win', () => {
    const table = constructTable<typeof features, Item>({
      features,
      columns,
      data,
      defaultColumn: { header: 'custom header' },
    })

    expect(table_getDefaultColumnDef(table).header).toBe('custom header')
  })

  it('recomputes columns, headers, sizes, and cells when options.defaultColumn changes', () => {
    const sizedFeatures = testFeatures({
      columnSizingFeature,
      columnVisibilityFeature,
    })
    const stableColumns: Array<ColumnDef<typeof sizedFeatures, Item, any>> = [
      { accessorKey: 'a', id: 'a' },
      { accessorKey: 'b', id: 'b', size: 220 },
    ]
    const table = constructTable<typeof sizedFeatures, Item>({
      features: sizedFeatures,
      columns: stableColumns,
      data,
      defaultColumn: { size: 100 },
    })

    expect(table.getColumn('a')?.getSize()).toBe(100)
    expect(table.getColumn('b')?.getSize()).toBe(220)
    expect(table.getTotalSize()).toBe(320)
    expect(table.getHeaderGroups()[0]?.headers[0]?.getSize()).toBe(100)
    expect(
      table.getCoreRowModel().rows[0]?.getAllCells()[0]?.column.columnDef.size,
    ).toBe(100)

    table.setOptions((prev) => ({
      ...prev,
      defaultColumn: { size: 50 },
    }))

    expect(table.getColumn('a')?.columnDef.size).toBe(50)
    expect(table.getColumn('a')?.getSize()).toBe(50)
    expect(table.getColumn('b')?.getSize()).toBe(220)
    expect(table.getAllLeafColumns().map((col) => col.getSize())).toEqual([
      50, 220,
    ])
    expect(table.getVisibleLeafColumns().map((col) => col.getSize())).toEqual([
      50, 220,
    ])
    expect(table.getHeaderGroups()[0]?.headers[0]?.getSize()).toBe(50)
    expect(table.getTotalSize()).toBe(270)
    expect(
      table.getCoreRowModel().rows[0]?.getAllCells()[0]?.column.columnDef.size,
    ).toBe(50)
  })

  it('invalidates cached row values, unique values, and grouping values when defaultColumn accessors change', () => {
    const rowFeatures = testFeatures({
      columnGroupingFeature,
      groupedRowModel: createGroupedRowModel(),
    })
    const twoRows: Array<Item> = [
      { a: 'alpha', b: 'b1', c: 'c1' },
      { a: 'beta', b: 'b2', c: 'c2' },
    ]
    const dynamicColumns: Array<ColumnDef<typeof rowFeatures, Item, any>> = [
      { id: 'dyn' },
      { accessorKey: 'b', id: 'b' },
    ]
    const table = constructTable<typeof rowFeatures, Item>({
      features: rowFeatures,
      columns: dynamicColumns,
      data: twoRows,
      initialState: { grouping: ['dyn'] },
      defaultColumn: {
        accessorFn: (row) => row.a.toUpperCase(),
        getUniqueValues: (row) => [row.a.toUpperCase()],
        getGroupingValue: (row) => `g1:${row.a}`,
      },
    })

    const rows = table.getCoreRowModel().rows
    // Read row 0 before changing defaultColumn, leaving row 1 unread.
    expect(rows[0]?.getValue('dyn')).toBe('ALPHA')
    expect(rows[0]?.getUniqueValues('dyn')).toEqual(['ALPHA'])
    expect(rows[0]?.getGroupingValue('dyn')).toBe('g1:alpha')
    expect(table.getGroupedRowModel().rows.map((r) => r.groupingValue)).toEqual(
      ['g1:alpha', 'g1:beta'],
    )

    table.setOptions((prev) => ({
      ...prev,
      defaultColumn: {
        accessorFn: (row) => row.c,
        getUniqueValues: (row) => [row.c, row.b],
        getGroupingValue: (row) => `g2:${row.c}`,
      },
    }))

    expect(rows[0]?.getValue('dyn')).toBe('c1')
    expect(rows[1]?.getValue('dyn')).toBe('c2')
    expect(rows[0]?.getUniqueValues('dyn')).toEqual(['c1', 'b1'])
    expect(rows[1]?.getUniqueValues('dyn')).toEqual(['c2', 'b2'])
    expect(rows[0]?.getGroupingValue('dyn')).toBe('g2:c1')
    expect(rows[1]?.getGroupingValue('dyn')).toBe('g2:c2')
    expect(table.getGroupedRowModel().rows.map((r) => r.groupingValue)).toEqual(
      ['g2:c1', 'g2:c2'],
    )
  })

  it('recomputes filtered and sorted row models when defaultColumn filterFn or sortFn changes', () => {
    const rowModelFeatures = testFeatures({
      columnFilteringFeature,
      rowSortingFeature,
      filteredRowModel: createFilteredRowModel(),
      sortedRowModel: createSortedRowModel(),
    })
    const rowsData: Array<Item> = [
      { a: 'z', b: 'keep', c: '1' },
      { a: 'a', b: 'drop', c: '2' },
    ]
    const cols: Array<ColumnDef<typeof rowModelFeatures, Item, any>> = [
      { accessorKey: 'a', id: 'a' },
      { accessorKey: 'b', id: 'b' },
    ]
    const table = constructTable<typeof rowModelFeatures, Item>({
      features: rowModelFeatures,
      columns: cols,
      data: rowsData,
      initialState: {
        columnFilters: [{ id: 'b', value: 'keep' }],
        sorting: [{ id: 'a', desc: false }],
      },
      defaultColumn: {
        filterFn: (row, columnId, filterValue) =>
          row.getValue(columnId) === filterValue,
        sortFn: (rowA, rowB, columnId) =>
          String(rowA.getValue(columnId)).localeCompare(
            String(rowB.getValue(columnId)),
          ),
      },
    })

    expect(table.getFilteredRowModel().rows.map((r) => r.original.a)).toEqual([
      'z',
    ])
    expect(table.getSortedRowModel().rows.map((r) => r.original.a)).toEqual([
      'z',
    ])

    // Flip defaultColumn filterFn and sortFn.
    table.setOptions((prev) => ({
      ...prev,
      defaultColumn: {
        filterFn: () => true,
        sortFn: (rowA, rowB, columnId) =>
          String(rowB.getValue(columnId)).localeCompare(
            String(rowA.getValue(columnId)),
          ),
      },
    }))

    expect(table.getFilteredRowModel().rows.map((r) => r.original.a)).toEqual([
      'z',
      'a',
    ])
    // Reverse comparator with desc: false puts 'z' before 'a'.
    expect(table.getSortedRowModel().rows.map((r) => r.original.a)).toEqual([
      'z',
      'a',
    ])

    // Now sort with normal comparator on defaultColumn so 'a' comes first.
    table.setOptions((prev) => ({
      ...prev,
      defaultColumn: {
        filterFn: () => true,
        sortFn: (rowA, rowB, columnId) =>
          String(rowA.getValue(columnId)).localeCompare(
            String(rowB.getValue(columnId)),
          ),
      },
    }))

    expect(table.getSortedRowModel().rows.map((r) => r.original.a)).toEqual([
      'a',
      'z',
    ])
  })

  it('invalidates grouping caches when accessor source changes even if getGroupingValue stays the same', () => {
    const rowFeatures = testFeatures({
      columnGroupingFeature,
      groupedRowModel: createGroupedRowModel(),
    })
    const rowsData: Array<Item> = [
      { a: 'A1', b: 'B1', c: 'C1' },
      { a: 'A2', b: 'B2', c: 'C2' },
    ]
    const stableGetGroupingValue = (
      _row: Item,
      _index: number,
      tableRow: { getValue: (id: string) => unknown },
    ) => `grp:${String(tableRow.getValue('dyn'))}`
    const cols: Array<ColumnDef<typeof rowFeatures, Item, any>> = [
      { id: 'dyn' },
      { id: 'grp', getGroupingValue: stableGetGroupingValue },
    ]
    const table = constructTable<typeof rowFeatures, Item>({
      features: rowFeatures,
      columns: cols,
      data: rowsData,
      initialState: { grouping: ['dyn'] },
      defaultColumn: {
        accessorFn: (row) => row.a,
        getGroupingValue: stableGetGroupingValue,
      },
    })

    const rows = table.getCoreRowModel().rows
    expect(rows[0]?.getGroupingValue('dyn')).toBe('grp:A1')
    expect(rows[0]?.getGroupingValue('grp')).toBe('grp:A1')
    expect(table.getGroupedRowModel().rows.map((r) => r.groupingValue)).toEqual(
      ['grp:A1', 'grp:A2'],
    )

    table.setOptions((prev) => ({
      ...prev,
      defaultColumn: {
        accessorFn: (row) => row.b,
        getGroupingValue: stableGetGroupingValue,
      },
    }))

    expect(rows[0]?.getGroupingValue('dyn')).toBe('grp:B1')
    expect(rows[0]?.getGroupingValue('grp')).toBe('grp:B1')
    expect(table.getGroupedRowModel().rows.map((r) => r.groupingValue)).toEqual(
      ['grp:B1', 'grp:B2'],
    )
  })

  it('preserves pageIndex on defaultColumn changes with grouping and sorting, and still resets when manualFiltering re-enables', async () => {
    const flushAutoResets = () =>
      new Promise((resolve) => setTimeout(resolve, 0))
    const rowFeatures = testFeatures({
      columnFilteringFeature,
      columnGroupingFeature,
      columnSizingFeature,
      rowSortingFeature,
      rowPaginationFeature,
      filteredRowModel: createFilteredRowModel(),
      groupedRowModel: createGroupedRowModel(),
      sortedRowModel: createSortedRowModel(),
      paginatedRowModel: createPaginatedRowModel(),
    })
    const rowsData: Array<Item> = [
      { a: 'g1', b: 'keep', c: '1' },
      { a: 'g2', b: 'drop', c: '2' },
      { a: 'g3', b: 'drop', c: '3' },
    ]
    const cols: Array<ColumnDef<typeof rowFeatures, Item, any>> = [
      { accessorKey: 'a', id: 'a' },
      { accessorKey: 'b', id: 'b' },
    ]
    const table = constructTable<typeof rowFeatures, Item>({
      features: rowFeatures,
      columns: cols,
      data: rowsData,
      initialState: {
        grouping: ['a'],
        sorting: [{ id: 'a', desc: false }],
        columnFilters: [{ id: 'b', value: 'keep' }],
        pagination: { pageIndex: 1, pageSize: 1 },
      },
      defaultColumn: { size: 100, filterFn: () => true },
    })

    expect(
      table.getRowModel().rows.map((r) => r.original?.a ?? r.groupingValue),
    ).toEqual(['g2'])

    // Definition-only defaultColumn change rebuilds grouped/sorted models without resetting pageIndex.
    table.setOptions((prev) => ({
      ...prev,
      defaultColumn: { size: 150, filterFn: () => true },
    }))
    expect(table.getGroupedRowModel().rows).toHaveLength(3)
    expect(table.getSortedRowModel().rows).toHaveLength(3)
    await flushAutoResets()
    expect(table.store.state.pagination.pageIndex).toBe(1)

    // Filter down to 1 row via defaultColumn.filterFn (marks filtered model as default-only),
    // then toggle manualFiltering on -> off and verify pageIndex still resets when client filtering resumes.
    table.setOptions((prev) => ({
      ...prev,
      defaultColumn: {
        size: 200,
        filterFn: (row, columnId, value) => row.getValue(columnId) === value,
      },
    }))
    expect(table.getSortedRowModel().rows).toHaveLength(1)
    await flushAutoResets()
    expect(table.store.state.pagination.pageIndex).toBe(1)

    table.setOptions((prev) => ({
      ...prev,
      manualFiltering: true,
    }))
    expect(table.getSortedRowModel().rows).toHaveLength(3)
    await flushAutoResets()
    table.setPageIndex(1)
    expect(table.store.state.pagination.pageIndex).toBe(1)

    table.setOptions((prev) => ({
      ...prev,
      manualFiltering: false,
    }))
    expect(table.getSortedRowModel().rows).toHaveLength(1)
    await flushAutoResets()
    expect(table.store.state.pagination.pageIndex).toBe(0)
    expect(table.getRowModel().rows).toHaveLength(1)
  })

  it('retains pending filter and sort state for page reset when computation throws and recovers', async () => {
    const flushAutoResets = () =>
      new Promise((resolve) => setTimeout(resolve, 0))
    const rowFeatures = testFeatures({
      columnFilteringFeature,
      rowSortingFeature,
      rowPaginationFeature,
      filteredRowModel: createFilteredRowModel(),
      sortedRowModel: createSortedRowModel(),
      paginatedRowModel: createPaginatedRowModel(),
    })
    const rowsData: Array<Item> = [
      { a: 'z', b: 'b1', c: '1' },
      { a: 'a', b: 'b2', c: '2' },
    ]
    const cols: Array<ColumnDef<typeof rowFeatures, Item, any>> = [
      { accessorKey: 'a', id: 'a' },
    ]
    let shouldThrowFilter = false
    const table = constructTable<typeof rowFeatures, Item>({
      features: rowFeatures,
      columns: cols,
      data: rowsData,
      initialState: { pagination: { pageIndex: 1, pageSize: 1 } },
      defaultColumn: {
        filterFn: () => {
          if (shouldThrowFilter) {
            throw new Error('boom')
          }
          return true
        },
      },
    })

    expect(table.getRowModel().rows).toHaveLength(1)
    await flushAutoResets()

    shouldThrowFilter = true
    table.setColumnFilters([{ id: 'a', value: 'a' }])
    expect(() => table.getFilteredRowModel()).toThrow('boom')
    await flushAutoResets()
    expect(table.store.state.pagination.pageIndex).toBe(1)

    // Recover by updating defaultColumn.filterFn; the pending filter change must still reset pageIndex.
    shouldThrowFilter = false
    table.setOptions((prev) => ({
      ...prev,
      defaultColumn: {
        filterFn: (row, columnId, value) => row.getValue(columnId) === value,
      },
    }))
    expect(table.getFilteredRowModel().rows).toHaveLength(1)
    await flushAutoResets()
    expect(table.store.state.pagination.pageIndex).toBe(0)
    expect(table.getRowModel().rows).toHaveLength(1)
  })

  it('preserves pagination when reusing an earlier defaultColumn ref and resets on unmarked undefined transitions', async () => {
    const flushAutoResets = () =>
      new Promise((resolve) => setTimeout(resolve, 0))
    const rowFeatures = testFeatures({
      columnFilteringFeature,
      columnGroupingFeature,
      rowSortingFeature,
      rowPaginationFeature,
      filteredRowModel: createFilteredRowModel(),
      groupedRowModel: createGroupedRowModel(),
      sortedRowModel: createSortedRowModel(),
      paginatedRowModel: createPaginatedRowModel(),
    })
    const rowsData: Array<Item> = [
      { a: 'g1', b: 'keep', c: '1' },
      { a: 'g1', b: 'keep', c: '2' },
      { a: 'g1', b: 'drop', c: '3' },
    ]
    const defaultA = {
      filterFn: () => true,
    }
    const defaultB = {
      filterFn: (row: any, columnId: string, value: unknown) =>
        row.getValue(columnId) === value,
    }
    const cols: Array<ColumnDef<typeof rowFeatures, Item, any>> = [
      { accessorKey: 'a', id: 'a' },
      { accessorKey: 'b', id: 'b' },
    ]
    const table = constructTable<typeof rowFeatures, Item>({
      features: rowFeatures,
      columns: cols,
      data: rowsData,
      initialState: {
        columnFilters: [{ id: 'b', value: 'keep' }],
        pagination: { pageIndex: 1, pageSize: 1 },
      },
      defaultColumn: defaultA,
    })

    expect(table.getRowModel().rows).toHaveLength(1)
    await flushAutoResets()

    // Change defaultColumn to B and read only filtered model, then restore ref A and read getRowModel.
    table.setOptions((prev) => ({
      ...prev,
      defaultColumn: defaultB,
    }))
    expect(table.getFilteredRowModel().rows).toHaveLength(2)

    table.setOptions((prev) => ({
      ...prev,
      defaultColumn: defaultA,
    }))
    expect(table.getSortedRowModel().rows).toHaveLength(3)
    await flushAutoResets()
    expect(table.store.state.pagination.pageIndex).toBe(1)

    // Removing defaultColumn + turning manualGrouping off marks nothing and must reset pageIndex.
    table.setOptions((prev) => ({
      ...prev,
      manualGrouping: true,
      defaultColumn: defaultA,
    }))
    table.setGrouping(['a'])
    table.getRowModel()
    await flushAutoResets()
    table.setPageIndex(1)
    expect(table.store.state.pagination.pageIndex).toBe(1)

    table.setOptions((prev) => ({
      ...prev,
      manualGrouping: false,
      defaultColumn: undefined,
    }))
    expect(table.getSortedRowModel().rows).toHaveLength(1)
    await flushAutoResets()
    expect(table.store.state.pagination.pageIndex).toBe(0)
  })
})
