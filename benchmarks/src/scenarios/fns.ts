import { makePeople } from '../data.ts'
import { fnSizes, makeColumns } from './shared.ts'
import type { Person } from '../data.ts'
import type { Lib, Scenario } from '../types.ts'

// Sort functions

const sortScenario = (
  fn: string,
  columnId: keyof Person,
  sortFn: unknown = fn,
): Scenario => ({
  id: `sort-${fn}`,
  title: fn,
  group: 'sort',
  unit: 'rows',
  sizes: fnSizes,
  setup: ({ size, create }) => {
    const data = makePeople(size)
    const columns = makeColumns({ [columnId]: { sortFn } })
    return {
      prepare: () => {
        const table = create({
          data,
          columns,
          uses: ['sort'],
          state: { sorting: [{ id: columnId, desc: false }] },
        })
        table.getCoreRowModel()
        return table
      },
      run: (table) => table.getSortedRowModel().rows,
    }
  },
})

export const sortScenarios = [
  sortScenario('alphanumeric', 'code'),
  sortScenario('alphanumericCaseSensitive', 'code'),
  sortScenario('text', 'name'),
  sortScenario('textCaseSensitive', 'name'),
  sortScenario('datetime', 'createdAt'),
  sortScenario('basic', 'score'),
  sortScenario(
    'custom',
    'score',
    (a: any, b: any, id: string) => a.getValue(id) - b.getValue(id),
  ),
]

// Filter functions

interface FilterOptions {
  v9Only?: boolean
  /** v8 takes a single value where v9 takes a list */
  v8Value?: unknown
  accessorFn?: (person: Person) => unknown
  filterFn?: (lib: Lib) => unknown
}

const filterScenario = (
  fn: string,
  columnId: keyof Person,
  value: unknown,
  { v9Only, v8Value, accessorFn, filterFn = () => fn }: FilterOptions = {},
): Scenario => ({
  id: `filter-${fn}`,
  title: fn,
  group: 'filter',
  unit: 'rows',
  sizes: fnSizes,
  v9Only,
  setup: ({ size, create, lib, major }) => {
    const data = makePeople(size)
    const columns = makeColumns({
      [columnId]: {
        filterFn: filterFn(lib),
        ...(accessorFn && { accessorKey: undefined, accessorFn }),
      },
    })
    const filterValue = major === 8 && v8Value !== undefined ? v8Value : value
    return {
      prepare: () => {
        const table = create({
          data,
          columns,
          uses: ['filter'],
          state: { columnFilters: [{ id: columnId, value: filterValue }] },
        })
        table.getCoreRowModel()
        return table
      },
      run: (table) => table.getFilteredRowModel().rows,
    }
  },
})

const v9Only = true
const sometimesBlank = (person: Person) => (person.id % 3 ? person.name : '')
const exported = (name: string) => (lib: Lib) => lib[`filterFn_${name}`]

export const filterScenarios = [
  filterScenario('includesString', 'name', 'smi'),
  filterScenario('includesStringSensitive', 'name', 'Smi'),
  filterScenario('equalsString', 'status', 'ACTIVE'),
  filterScenario('equals', 'status', 'active'),
  filterScenario('weakEquals', 'status', 'active'),
  filterScenario('inNumberRange', 'score', [2_000, 8_000]),
  filterScenario('arrIncludes', 'tags', ['red'], { v8Value: 'red' }),
  filterScenario('arrIncludesAll', 'tags', ['red', 'blue']),
  filterScenario('arrIncludesSome', 'tags', ['red', 'blue']),
  filterScenario('custom', 'score', 5_000, {
    filterFn: () => (row: any, id: string, min: number) =>
      row.getValue(id) > min,
  }),
  filterScenario('equalsStringSensitive', 'status', 'active', { v9Only }),
  filterScenario('startsWith', 'name', 'oli', { v9Only }),
  filterScenario('endsWith', 'code', '7', { v9Only }),
  filterScenario('empty', 'name', true, { v9Only, accessorFn: sometimesBlank }),
  filterScenario('notEmpty', 'name', true, {
    v9Only,
    accessorFn: sometimesBlank,
  }),
  filterScenario('arrHas', 'status', ['active', 'review'], { v9Only }),
  filterScenario('between', 'score', [2_000, 8_000], { v9Only }),
  filterScenario('betweenInclusive', 'score', [2_000, 8_000], { v9Only }),
  filterScenario('greaterThan', 'score', 5_000, {
    v9Only,
    filterFn: exported('greaterThan'),
  }),
  filterScenario('greaterThanOrEqualTo', 'score', 5_000, {
    v9Only,
    filterFn: exported('greaterThanOrEqualTo'),
  }),
  filterScenario('lessThan', 'score', 5_000, {
    v9Only,
    filterFn: exported('lessThan'),
  }),
  filterScenario('lessThanOrEqualTo', 'score', 5_000, {
    v9Only,
    filterFn: exported('lessThanOrEqualTo'),
  }),
  filterScenario(
    'inDateRange',
    'createdAt',
    [new Date('2021-01-01'), new Date('2022-01-01')],
    { v9Only },
  ),
]

// Aggregation functions

const aggregationScenario = (
  fn: string,
  columnId: keyof Person,
  options: { v9Only?: boolean; aggregationFn?: (major: 8 | 9) => unknown } = {},
): Scenario => ({
  id: `aggregation-${fn}`,
  title: fn,
  group: 'aggregation',
  unit: 'rows',
  sizes: fnSizes,
  v9Only: options.v9Only,
  setup: ({ size, create, major }) => {
    const data = makePeople(size)
    const columns = makeColumns({
      [columnId]: { aggregationFn: options.aggregationFn?.(major) ?? fn },
    })
    return {
      prepare: () => {
        const table = create({
          data,
          columns,
          uses: ['group'],
          state: { grouping: ['team'] },
        })
        // Grouping has its own scenarios. This leaves only the function.
        table.getGroupedRowModel()
        return table
      },
      run: (table) =>
        table
          .getGroupedRowModel()
          .rows.map((row: any) => row.getValue(columnId)),
    }
  },
})

const highestScore = (rows: Array<any>) => {
  let highest = 0
  for (const row of rows) highest = Math.max(highest, row.getValue('score'))
  return highest
}

export const aggregationScenarios = [
  aggregationScenario('sum', 'score'),
  aggregationScenario('min', 'score'),
  aggregationScenario('max', 'score'),
  aggregationScenario('extent', 'score'),
  aggregationScenario('mean', 'score'),
  aggregationScenario('median', 'score'),
  aggregationScenario('unique', 'status'),
  aggregationScenario('uniqueCount', 'code'),
  aggregationScenario('count', 'code'),
  aggregationScenario('custom', 'score', {
    // v8 passes leaf rows second and v9 passes one context object
    aggregationFn: (major) =>
      major === 8
        ? (_id: string, leafRows: Array<any>) => highestScore(leafRows)
        : { aggregate: ({ rows }: any) => highestScore(rows) },
  }),
  aggregationScenario('first', 'score', { v9Only }),
  aggregationScenario('last', 'score', { v9Only }),
]
