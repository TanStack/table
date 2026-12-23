import { describe, expect, it } from 'vitest'
import {
  columnFacetingFeature,
  columnFilteringFeature,
  constructSortFn,
  constructTable,
  createFacetedRowModel,
  createFacetedUniqueValues,
  createPaginatedRowModel,
  createSortedRowModel,
  expandRows,
  globalFilteringFeature,
  rowExpandingFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFn_basic,
  sortFns,
} from '../../../../src'
import { testFeatures } from '../../../fixtures/features'
import type {
  ColumnDef,
  Row,
  RowSelectionState,
  TableOptions,
} from '../../../../src'

// Extension points and callbacks that optimized row model code can bypass.

interface Item {
  id: string
  a: number | undefined
  b?: { value: number }
  subRows?: Array<Item>
}

const features = testFeatures({
  columnFacetingFeature,
  columnFilteringFeature,
  globalFilteringFeature,
  rowExpandingFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  facetedRowModel: createFacetedRowModel(),
  facetedUniqueValues: createFacetedUniqueValues(),
  paginatedRowModel: createPaginatedRowModel(),
  sortedRowModel: createSortedRowModel(),
  sortFns,
})

type TestRow = Row<typeof features, Item>

const makeTable = (
  data: Array<Item>,
  columns: Array<ColumnDef<typeof features, Item, any>>,
  options: Partial<TableOptions<typeof features, Item>> = {},
) =>
  constructTable<typeof features, Item>({
    features,
    columns,
    data,
    getRowId: (row) => row.id,
    getSubRows: (row) => row.subRows,
    ...options,
  })

const numbers = (count: number): Array<Item> =>
  Array.from({ length: count }, (_, i) => ({ id: `${i}`, a: i }))

const ids = (rows: Array<{ id: string }>) => rows.map((row) => row.id)

// Optimized sorts can depend on the number of rows
describe.each([3, 40])('sorting %i rows', (count) => {
  it('calls a sort function that carries the properties of a built-in', () => {
    const newestFirst = Object.assign(
      (rowA: TestRow, rowB: TestRow) => rowB.original.a! - rowA.original.a!,
      sortFn_basic,
    )
    const table = makeTable(
      numbers(count),
      [{ accessorKey: 'a', id: 'a', sortFn: newestFirst }],
      { initialState: { sorting: [{ id: 'a', desc: false }] } },
    )

    expect(ids(table.getSortedRowModel().rows)).toEqual(
      ids(numbers(count)).reverse(),
    )
  })

  it('reads a later sort column only for rows that tie', () => {
    const data = numbers(count).map((row, i) =>
      i < 2 ? { ...row, a: 0, b: { value: -i } } : row,
    )
    const table = makeTable(
      data,
      [
        { accessorKey: 'a', id: 'a', sortFn: 'basic' },
        // Throws for every row without `b`
        { accessorFn: (row) => row.b!.value, id: 'b', sortFn: 'basic' },
      ],
      {
        initialState: {
          sorting: [
            { id: 'a', desc: false },
            { id: 'b', desc: false },
          ],
        },
      },
    )

    expect(ids(table.getSortedRowModel().rows).slice(0, 3)).toEqual([
      '1',
      '0',
      '2',
    ])
  })

  it('never resolves an undefined value that sortUndefined already placed', () => {
    const sortFn = constructSortFn({
      resolveDataValue: (value: any) => value.valueOf(),
      sort: (a: number, b: number) => a - b,
    })
    const data = numbers(count)
    data[0]!.a = undefined
    const table = makeTable(
      data,
      [{ accessorKey: 'a', id: 'a', sortFn, sortUndefined: 'last' }],
      { initialState: { sorting: [{ id: 'a', desc: false }] } },
    )

    expect(ids(table.getSortedRowModel().rows).at(-1)).toBe('0')
  })

  it('resolves functions again for every comparison', () => {
    const sortFn = constructSortFn({
      resolveDataValue: (value: number) => {
        let isRead = false
        return () => {
          if (isRead) throw new Error('read twice')
          isRead = true
          return value
        }
      },
      sort: (a: () => number, b: () => number) => b() - a(),
    })
    const table = makeTable(
      numbers(count),
      [{ accessorKey: 'a', id: 'a', sortFn }],
      { initialState: { sorting: [{ id: 'a', desc: false }] } },
    )

    expect(ids(table.getSortedRowModel().rows)).toEqual(
      ids(numbers(count)).reverse(),
    )
  })

  it('calls a custom sort function as a method of its sort entry', () => {
    const entries: Array<any> = []
    const table = makeTable(
      numbers(count),
      [
        {
          accessorKey: 'a',
          id: 'a',
          invertSorting: true,
          sortUndefined: 'last',
          sortFn(this: any, rowA: TestRow, rowB: TestRow) {
            entries.push(this)
            return rowA.original.a! - rowB.original.a!
          },
        },
      ],
      { initialState: { sorting: [{ id: 'a', desc: true }] } },
    )
    table.getSortedRowModel()

    expect(entries[0]).toMatchObject({
      id: 'a',
      desc: true,
      invertSorting: true,
      sortUndefined: 'last',
    })
  })
})

describe('row values', () => {
  it('returns the same object from the first and later reads of a reactive row', () => {
    // Wraps nested objects on read, like Vue's `reactive`
    const proxies = new WeakMap<object, object>()
    const reactive = <T extends object>(target: T): T => {
      if (!proxies.has(target)) {
        proxies.set(
          target,
          new Proxy(target, {
            get: (obj, key, receiver) => {
              const value = Reflect.get(obj, key, receiver)
              return value && typeof value === 'object'
                ? reactive(value)
                : value
            },
          }),
        )
      }
      return proxies.get(target) as T
    }
    const table = makeTable(numbers(1), [
      { accessorFn: (row) => ({ value: row.a }), id: 'a' },
    ])
    const row = reactive(table.getCoreRowModel().rows[0]!)

    const value = row.getValue('a')
    expect(row.getValue('a')).toBe(value)
    const unique = row.getUniqueValues('a')
    expect(row.getUniqueValues('a')).toBe(unique)
  })

  it('calls option and column callbacks as methods', () => {
    const table = makeTable(
      [{ id: 'p', a: 1, subRows: [{ id: 'c', a: 2 }] }],
      [
        {
          accessorKey: 'a',
          id: 'a',
          getUniqueValues() {
            return [(this as { id: string }).id]
          },
        },
      ],
      {
        getSubRows(row) {
          return (this as { data: Array<Item> }).data.includes(row)
            ? row.subRows
            : undefined
        },
      },
    )

    expect(ids(table.getCoreRowModel().flatRows)).toEqual(['p', 'c'])
    expect([...table.getColumn('a')!.getFacetedUniqueValues().keys()]).toEqual([
      'a',
    ])
  })

  it('keeps unique values separate when a feature inspects the row prototype', () => {
    const table = constructTable<any, Item>({
      features: {
        ...features,
        inspectFeature: {
          assignRowPrototype: (prototype: any) => {
            void prototype._uniqueValuesCache
          },
        },
      },
      columns: [{ accessorKey: 'a', id: 'a' }],
      data: numbers(2),
    })

    expect(
      table.getCoreRowModel().rows.map((row) => row.getUniqueValues('a')),
    ).toEqual([[0], [1]])
  })
})

describe('row selection', () => {
  const columns: Array<ColumnDef<typeof features, Item, any>> = [
    { accessorKey: 'a', id: 'a' },
  ]

  it('looks rows up through a replaced table.getRow', () => {
    const table = makeTable(
      [{ id: 'p', a: 1, subRows: [{ id: 'c', a: 2 }] }],
      columns,
    )
    const { getRow } = table
    const seen: Array<string> = []
    table.getRow = (id, searchAll) => {
      seen.push(id)
      return getRow(id, searchAll)
    }
    table.getCoreRowModel().rows[0]!.toggleSelected(true)

    expect(seen).toContain('c')
    expect(table.getSelectedRowIds().sort()).toEqual(['c', 'p'])
  })

  it('selects a row when the controlled selection starts undefined', () => {
    let selection: RowSelectionState | undefined
    const table = makeTable(numbers(2), columns, {
      onRowSelectionChange: (updater) => {
        selection =
          typeof updater === 'function' ? updater(selection!) : updater
      },
    })
    table.getRow('1').toggleSelected(true)

    expect(selection).toEqual({ 1: true })
    table.toggleAllRowsSelected(true)
    expect(selection).toEqual({ 0: true, 1: true })
  })

  it('does not check which rows can be selected while nothing is selected', () => {
    let calls = 0
    const table = makeTable(numbers(3), columns, {
      enableRowSelection: () => {
        calls++
        return true
      },
    })

    expect(table.getIsAllRowsSelected()).toBe(false)
    expect(calls).toBe(0)
  })
})

it('lists a row once in flatRows when a page repeats it', () => {
  const table = makeTable(numbers(3), [{ accessorKey: 'a', id: 'a' }])
  const { rows } = table.getCoreRowModel()
  rows[2] = rows[1]!
  rows[1] = rows[0]!
  rows[0] = rows[2]
  const page = table.getPaginatedRowModel()

  expect(ids(page.rows)).toEqual(['1', '0', '1'])
  expect(ids(page.flatRows)).toEqual(['1', '0'])
})

it('applies the options and state of the table that a row belongs to', () => {
  const columns = [{ accessorKey: 'a' as const, id: 'a' }]
  const parent = (id: string) => [
    { id, a: 1, subRows: [{ id: `${id}.0`, a: 2 }] },
  ]
  const table = makeTable(parent('x'), columns, {
    getIsRowExpanded: () => true,
  })
  const other = makeTable(parent('y'), columns, {
    enableRowSelection: false,
    getIsRowExpanded: () => false,
  })
  const otherRow = other.getRow('y')
  const { rows, ...model } = table.getCoreRowModel()

  expect(ids(expandRows({ ...model, rows: [...rows, otherRow] }).rows)).toEqual(
    ['x', 'x.0', 'y'],
  )

  table.getRow = () => otherRow
  rows[0]!.toggleSelected(true, { selectChildren: false })
  expect(table.atoms.rowSelection.get()).toEqual({})
})

it('checks nested sub-rows against the selection of the table their parent belongs to', () => {
  const columns = [{ accessorKey: 'a' as const, id: 'a' }]
  const table = makeTable([{ id: 'x', a: 1 }], columns)
  const other = makeTable(
    [{ id: 'y', a: 1, subRows: [{ id: 'y.0', a: 2 }] }],
    columns,
  )
  const row = table.getRow('x')
  row.subRows = [other.getRow('y')]
  table.setRowSelection({ y: true })
  other.setRowSelection({ 'y.0': true })

  expect(row.getIsAllSubRowsSelected()).toBe(true)
})

it('counts unique values that an earlier column cached during global faceting', () => {
  const table = makeTable(
    [{ id: '0', a: 1, b: { value: 2 } }],
    [
      {
        accessorKey: 'a',
        id: 'a',
        getUniqueValues: () => {
          const row = table.getCoreRowModel().rows[0]!
          row.getUniqueValues<number>('b').push(3)
          return [1]
        },
      },
      { accessorFn: (row) => row.b!.value, id: 'b' },
    ],
    { getColumnCanGlobalFilter: () => true },
  )

  expect([...table.getGlobalFacetedUniqueValues()]).toEqual([
    [1, 1],
    [2, 1],
    [3, 1],
  ])
})

it('uses the previous stage when a row model factory turns on its manual option', () => {
  const calls: Array<string> = []
  const table = constructTable<any, Item>({
    features: {
      ...features,
      sortedRowModel: (_table: any) => {
        _table.setOptions((old: any) => ({ ...old, manualSorting: true }))
        return () => {
          calls.push('sorted')
          return _table.getPreSortedRowModel()
        }
      },
    },
    columns: [{ accessorKey: 'a', id: 'a' }],
    data: numbers(3),
  })

  expect(table.getSortedRowModel()).toBe(table.getPreSortedRowModel())
  expect(calls).toEqual([])
})
