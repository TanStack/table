import { makePeople } from '../data.ts'
import { firstPage, getSubRows, makeColumns, rowSizes } from './shared.ts'
import type { Scenario, ScenarioContext, Table, TableConfig } from '../types.ts'

interface RowModelScenario {
  id: string
  title: string
  children?: Array<number>
  config: (size: number) => Omit<TableConfig, 'data' | 'columns'>
  columns?: Parameters<typeof makeColumns>[0]
  /** Row model to build before the clock starts */
  before?: string
  run: (table: Table) => unknown
}

const define = (scenario: RowModelScenario): Scenario => ({
  id: scenario.id,
  title: scenario.title,
  group: 'row-models',
  unit: 'rows',
  sizes: rowSizes,
  setup: ({ size, create }: ScenarioContext) => {
    const data = makePeople(size, scenario.children)
    const columns = makeColumns(scenario.columns)
    const { options, ...config } = scenario.config(size)
    return {
      prepare: () => {
        const table = create({
          data,
          columns,
          ...config,
          options: scenario.children ? { getSubRows, ...options } : options,
        })
        if (scenario.before) table[scenario.before]()
        return table
      },
      run: scenario.run,
    }
  },
})

/** 13 rows in each root: itself, 4 children and 8 grandchildren. */
const tree = [4, 2]
const ROWS_PER_ROOT = 13
const rows = (method: string) => (table: Table) => table[method]().rows
const everyTenth = (size: number) =>
  Object.fromEntries(
    Array.from({ length: Math.ceil(size / 10) }, (_, i) => [i * 10, true]),
  )

const readGroups = (table: Table) => {
  const totals: Array<unknown> = []
  const visit = (row: any) => {
    if (!row.getIsGrouped()) return
    totals.push(row.id, row.getValue('score'))
    row.subRows.forEach(visit)
  }
  table.getGroupedRowModel().rows.forEach(visit)
  return totals
}

export const rowModelScenarios = [
  define({
    id: 'core-flat',
    title: 'Create rows',
    config: () => ({}),
    run: rows('getCoreRowModel'),
  }),
  define({
    id: 'core-tree',
    title: 'Create nested rows',
    children: tree,
    config: () => ({ uses: ['expand'] }),
    run: rows('getCoreRowModel'),
  }),
  define({
    id: 'read-values',
    title: 'Read three values per row',
    config: () => ({}),
    before: 'getCoreRowModel',
    run: (table) => {
      let count = 0
      for (const row of table.getCoreRowModel().rows) {
        if (row.getValue('name')) count++
        if (row.getValue('score')) count++
        if (row.getValue('status')) count++
      }
      return count
    },
  }),
  define({
    id: 'filter-columns',
    title: 'Filter two columns',
    config: () => ({
      uses: ['filter'],
      state: {
        columnFilters: [
          { id: 'name', value: 'li' },
          { id: 'score', value: [2_000, 8_000] },
        ],
      },
    }),
    columns: {
      name: { filterFn: 'includesString' },
      score: { filterFn: 'inNumberRange' },
    },
    before: 'getCoreRowModel',
    run: rows('getFilteredRowModel'),
  }),
  define({
    id: 'filter-global',
    title: 'Search all columns',
    config: () => ({ uses: ['filter'], state: { globalFilter: 'smi' } }),
    before: 'getCoreRowModel',
    run: rows('getFilteredRowModel'),
  }),
  define({
    id: 'filter-tree',
    title: 'Filter nested rows',
    children: tree,
    config: () => ({
      uses: ['filter', 'expand'],
      state: { columnFilters: [{ id: 'name', value: 'li' }] },
      options: { filterFromLeafRows: true },
    }),
    columns: { name: { filterFn: 'includesString' } },
    before: 'getCoreRowModel',
    run: rows('getFilteredRowModel'),
  }),
  define({
    id: 'sort-multi',
    title: 'Sort by three columns',
    config: () => ({
      uses: ['sort'],
      state: {
        sorting: [
          { id: 'status', desc: false },
          { id: 'region', desc: true },
          { id: 'score', desc: false },
        ],
      },
    }),
    columns: {
      status: { sortFn: 'text' },
      region: { sortFn: 'text' },
      score: { sortFn: 'basic' },
    },
    before: 'getCoreRowModel',
    run: rows('getSortedRowModel'),
  }),
  define({
    id: 'sort-tree',
    title: 'Sort nested rows',
    children: tree,
    config: () => ({
      uses: ['sort', 'expand'],
      state: { sorting: [{ id: 'score', desc: true }] },
    }),
    columns: { score: { sortFn: 'basic' } },
    before: 'getCoreRowModel',
    run: rows('getSortedRowModel'),
  }),
  define({
    id: 'group-one',
    title: 'Group by one column',
    config: () => ({ uses: ['group'], state: { grouping: ['team'] } }),
    columns: { score: { aggregationFn: 'sum' } },
    before: 'getCoreRowModel',
    run: readGroups,
  }),
  define({
    id: 'group-three',
    title: 'Group by three columns',
    config: () => ({
      uses: ['group'],
      state: { grouping: ['region', 'team', 'status'] },
    }),
    columns: { score: { aggregationFn: 'sum' } },
    before: 'getCoreRowModel',
    run: readGroups,
  }),
  define({
    id: 'expand-some',
    title: 'Expand 10% of root rows',
    children: tree,
    config: (size) => ({
      uses: ['expand'],
      state: { expanded: everyTenth(Math.ceil(size / ROWS_PER_ROOT)) },
    }),
    before: 'getCoreRowModel',
    run: rows('getExpandedRowModel'),
  }),
  define({
    id: 'expand-all',
    title: 'Expand all rows',
    children: tree,
    config: () => ({ uses: ['expand'], state: { expanded: true } }),
    before: 'getCoreRowModel',
    run: rows('getExpandedRowModel'),
  }),
  define({
    id: 'paginate',
    title: 'Change page 100 times',
    config: () => ({ uses: ['page'], state: { pagination: firstPage } }),
    before: 'getCoreRowModel',
    run: (table) => {
      const first: Array<string | undefined> = []
      const pageCount = table.getPageCount()
      for (let i = 0; i < 100; i++) {
        table.setPageIndex(i % pageCount)
        first.push(table.getRowModel().rows[0]?.id)
      }
      return first
    },
  }),
  define({
    id: 'facet-unique',
    title: 'Count unique values',
    config: () => ({ uses: ['facet'] }),
    before: 'getCoreRowModel',
    run: (table) => [
      ...table.getColumn('status').getFacetedUniqueValues(),
      table.getColumn('code').getFacetedUniqueValues().size,
    ],
  }),
  define({
    id: 'facet-min-max',
    title: 'Find minimum and maximum',
    config: () => ({ uses: ['facet'] }),
    before: 'getCoreRowModel',
    run: (table) => table.getColumn('score').getFacetedMinMaxValues(),
  }),
  define({
    id: 'select-all',
    title: 'Select all rows',
    config: () => ({ uses: ['select'] }),
    before: 'getCoreRowModel',
    run: (table) => {
      table.toggleAllRowsSelected(true)
      return table.getIsAllRowsSelected()
    },
  }),
  define({
    id: 'select-read',
    title: 'Get 10% selected rows',
    config: (size) => ({
      uses: ['select'],
      state: { rowSelection: everyTenth(size) },
    }),
    before: 'getCoreRowModel',
    run: rows('getSelectedRowModel'),
  }),
  define({
    id: 'full-pipeline',
    title: 'All row models together',
    config: () => ({
      uses: ['filter', 'group', 'sort', 'expand', 'page'],
      state: {
        columnFilters: [{ id: 'name', value: 'li' }],
        grouping: ['region'],
        sorting: [{ id: 'score', desc: true }],
        expanded: true,
        pagination: firstPage,
      },
    }),
    columns: {
      name: { filterFn: 'includesString' },
      score: { sortFn: 'basic', aggregationFn: 'sum' },
    },
    run: rows('getRowModel'),
  }),
]
