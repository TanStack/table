import { describe, expect, it } from 'vitest'
import {
  columnFacetingFeature,
  columnFilteringFeature,
  columnGroupingFeature,
  constructTable,
  createExpandedRowModel,
  createFacetedMinMaxValues,
  createFacetedRowModel,
  createFacetedUniqueValues,
  createFilteredRowModel,
  createGroupedRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  filterFns,
  rowExpandingFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFns,
} from '../../../../src'
import { testFeatures } from '../../../fixtures/features'
import type { ColumnDef, TableOptions } from '../../../../src'

// Behavior every row model has to keep while its internals change.

interface Item {
  id: string
  name: string
  score: number | undefined
  subRows?: Array<Item>
}

const features = testFeatures({
  columnFacetingFeature,
  columnFilteringFeature,
  columnGroupingFeature,
  rowExpandingFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  expandedRowModel: createExpandedRowModel(),
  facetedMinMaxValues: createFacetedMinMaxValues(),
  facetedRowModel: createFacetedRowModel(),
  facetedUniqueValues: createFacetedUniqueValues(),
  filteredRowModel: createFilteredRowModel(),
  groupedRowModel: createGroupedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  sortedRowModel: createSortedRowModel(),
  filterFns,
  sortFns,
})

const columns: Array<ColumnDef<typeof features, Item, any>> = [
  { accessorKey: 'name', id: 'name', filterFn: 'includesString' },
  { accessorKey: 'score', id: 'score', sortFn: 'basic' },
]

const item = (
  id: string,
  name: string,
  score?: number,
  subRows?: Array<Item>,
): Item => ({ id, name, score, subRows })

function makeTable(
  data: Array<Item>,
  options: Partial<TableOptions<typeof features, Item>> = {},
) {
  return constructTable<typeof features, Item>({
    features,
    columns,
    data,
    getRowId: (row) => row.id,
    getSubRows: (row) => row.subRows,
    ...options,
  })
}

const tree = () => [
  item('a', 'a', 3, [item('a1', 'ab', 2), item('a2', 'b', 1)]),
  item('b', 'b', 1),
  item('c', 'ac', 2, [item('c1', 'a', 5), item('c2', 'ab', 4)]),
]

const ids = (rows: Array<{ id: string }>) => rows.map((row) => row.id)

describe('row model shape', () => {
  it('exposes every model as a plain object with eager data properties', () => {
    const table = makeTable(tree(), {
      initialState: {
        columnFilters: [{ id: 'name', value: 'a' }],
        expanded: true,
        grouping: ['name'],
        pagination: { pageIndex: 0, pageSize: 2 },
        rowSelection: { a: true },
        sorting: [{ id: 'score', desc: true }],
      },
    })

    for (const model of [
      table.getCoreRowModel(),
      table.getFilteredRowModel(),
      table.getGroupedRowModel(),
      table.getSortedRowModel(),
      table.getExpandedRowModel(),
      table.getPaginatedRowModel(),
      table.getSelectedRowModel(),
      table.getColumn('score')!.getFacetedRowModel(),
    ]) {
      expect(Object.getPrototypeOf(model)).toBe(Object.prototype)
      for (const key of ['rows', 'flatRows', 'rowsById']) {
        const descriptor = Object.getOwnPropertyDescriptor(model, key)!
        expect(descriptor.enumerable).toBe(true)
        expect('value' in descriptor).toBe(true)
      }
      expect(Object.getPrototypeOf(model.rowsById)).toBe(null)
      expect(model.rows).not.toBe(model.flatRows)
    }
  })

  it('gives every row its own mutable subRows array', () => {
    const { rows } = makeTable([
      item('a', 'a'),
      item('b', 'b'),
    ]).getCoreRowModel()

    expect(rows[0]!.subRows).not.toBe(rows[1]!.subRows)
    expect(Object.isFrozen(rows[0]!.subRows)).toBe(false)
  })

  it('leaves earlier models untouched when later state changes', () => {
    const table = makeTable(tree(), {
      initialState: {
        rowSelection: { a: true },
        sorting: [{ id: 'score', desc: false }],
      },
    })
    const sorted = table.getSortedRowModel()
    const selected = table.getSelectedRowModel()
    const before = [ids(sorted.rows), ids(sorted.flatRows), ids(selected.rows)]

    table.setSorting([{ id: 'score', desc: true }])
    table.toggleAllRowsSelected(true)
    table.getSortedRowModel()
    table.getSelectedRowModel()

    expect([
      ids(sorted.rows),
      ids(sorted.flatRows),
      ids(selected.rows),
    ]).toEqual(before)
    expect(before[0]).toEqual(['b', 'c', 'a'])
  })
})

describe('row model overrides', () => {
  it('builds core rows through a replaced table.getRowId', () => {
    const table = makeTable([item('a', 'a'), item('b', 'b')])
    table.getRowId = (original, index) => `${original.id}-${index}`

    expect(ids(table.getCoreRowModel().rows)).toEqual(['a-0', 'b-1'])
  })

  it('reads sort, facet, and group values through a replaced row.getValue', () => {
    const table = makeTable([
      item('a', 'a', 1),
      item('b', 'b', 2),
      item('c', 'c', 3),
    ])
    const row = table.getCoreRowModel().rowsById.c!
    row.getValue = ((columnId: string) =>
      columnId === 'score' ? 0 : 'a') as typeof row.getValue

    table.setSorting([{ id: 'score', desc: false }])
    expect(ids(table.getSortedRowModel().rows)).toEqual(['c', 'a', 'b'])

    const score = table.getColumn('score')!
    expect([...score.getFacetedUniqueValues().keys()]).toEqual([1, 2, 0])
    expect(score.getFacetedMinMaxValues()).toEqual([0, 2])

    table.setSorting([])
    table.setGrouping(['name'])
    expect(ids(table.getGroupedRowModel().rows)).toEqual(['name:a', 'name:b'])
  })

  it('counts facets through a replaced row.getUniqueValues', () => {
    const table = makeTable([item('a', 'a', 1), item('b', 'b', 2)])
    const row = table.getCoreRowModel().rows[0]!
    row.getUniqueValues = (() => [7, 7]) as typeof row.getUniqueValues

    expect([...table.getColumn('score')!.getFacetedUniqueValues()]).toEqual([
      [7, 2],
      [2, 1],
    ])
  })

  it('keeps row.getUniqueValues stable after faceting', () => {
    const table = makeTable([item('a', 'a', 1)])
    table.getColumn('score')!.getFacetedUniqueValues()
    const row = table.getCoreRowModel().rows[0]!

    expect(row.getUniqueValues('score')).toEqual([1])
    expect(row.getUniqueValues('score')).toBe(row.getUniqueValues('score'))
  })
})

describe('row model edge cases', () => {
  it('lists a repeated row id once in the paginated flatRows', () => {
    const table = makeTable([
      item('a', 'a'),
      item('b', 'b'),
      item('a', 'c'),
      item('d', 'd'),
    ])
    const model = table.getPaginatedRowModel()

    expect(ids(model.rows)).toEqual(['a', 'b', 'a', 'd'])
    expect(ids(model.flatRows)).toEqual(['a', 'b', 'd'])
    expect(model.flatRows[0]).toBe(model.rows[0])
  })

  it('stops at a sort function that returns NaN instead of trying the next column', () => {
    const table = makeTable([item('b', 'b', 2), item('a', 'a', 1)], {
      columns: [
        { accessorKey: 'name', id: 'name', sortFn: () => NaN },
        { accessorKey: 'score', id: 'score', sortFn: 'basic' },
      ],
      initialState: {
        sorting: [
          { id: 'name', desc: false },
          { id: 'score', desc: false },
        ],
      },
    })

    expect(ids(table.getSortedRowModel().rows)).toEqual(['b', 'a'])
  })

  it('counts NaN and undefined facet values like a Map', () => {
    const table = makeTable([
      item('a', 'a', NaN),
      item('b', 'b', undefined),
      item('c', 'c', NaN),
      item('d', 'd', 0),
      item('e', 'e', -0),
    ])

    expect([...table.getColumn('score')!.getFacetedUniqueValues()]).toEqual([
      [NaN, 2],
      [undefined, 1],
      [0, 2],
    ])
  })
})

describe('row selection state', () => {
  it('never mutates the previous selection', () => {
    const initial = Object.freeze({ a: true as const, gone: true as const })
    const table = makeTable(tree(), { initialState: { rowSelection: initial } })

    table.toggleAllRowsSelected(true)
    const all = Object.freeze(table.atoms.rowSelection.get())
    table.getRow('a').toggleSelected(false)
    Object.freeze(table.atoms.rowSelection.get())
    table.toggleAllPageRowsSelected(true)
    table.toggleAllRowsSelected(false)

    expect(initial).toEqual({ a: true, gone: true })
    expect(Object.keys(all)).toEqual([
      'a',
      'gone',
      'a1',
      'a2',
      'b',
      'c',
      'c1',
      'c2',
    ])
    expect(table.getSelectedRowIds()).toEqual(['gone'])
  })

  it('applies a single-select option in visit order for page selection', () => {
    const table = makeTable(tree(), {
      enableMultiRowSelection: (row) => row.id !== 'b',
    })
    table.toggleAllPageRowsSelected(true)

    // Selecting `b` clears what was selected before it
    expect(table.getSelectedRowIds()).toEqual(['b', 'c', 'c1', 'c2'])
  })

  it('selects children from the filtered model, not the core model', () => {
    const table = makeTable(tree(), {
      initialState: { columnFilters: [{ id: 'name', value: 'a' }] },
    })
    table.getCoreRowModel().rowsById.a!.toggleSelected(true)

    // `a2` is filtered out, so it stays unselected
    expect(table.getSelectedRowIds()).toEqual(['a', 'a1'])
  })
})
