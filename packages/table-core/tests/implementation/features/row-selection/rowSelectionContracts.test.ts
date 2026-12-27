import { createAtom } from '@tanstack/store'
import { describe, expect, it } from 'vitest'
import {
  aggregationFns,
  columnFilteringFeature,
  columnGroupingFeature,
  constructTable,
  createExpandedRowModel,
  createFilteredRowModel,
  createGroupedRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  filterFns,
  rowAggregationFeature,
  rowExpandingFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFns,
} from '../../../../src'
import {
  isSubRowSelected,
  row_getIsAllSubRowsSelected,
  row_getIsSelected,
  row_getIsSomeSelected,
  selectRowsFn,
  table_getIsAllPageRowsSelected,
  table_getIsAllRowsSelected,
  table_getIsSomePageRowsSelected,
  table_getIsSomeRowsSelected,
  table_getSelectedRowIds,
  table_getSelectedRowModel,
} from '../../../../src/static-functions'
import { testFeatures } from '../../../fixtures/features'
import type { RowSelectionState, TableOptions, Updater } from '../../../../src'

// What selection reports and writes for sub-rows, groups, and expanded rows.

interface Item {
  id: string
  region?: string
  city?: string
  score?: number
  subRows?: Array<Item>
}

const features = testFeatures({
  aggregationFns,
  columnFilteringFeature,
  columnGroupingFeature,
  filterFns,
  rowAggregationFeature,
  rowExpandingFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFns,
  expandedRowModel: createExpandedRowModel(),
  filteredRowModel: createFilteredRowModel(),
  groupedRowModel: createGroupedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  sortedRowModel: createSortedRowModel(),
})

type Options = TableOptions<typeof features, Item>

function makeTable(data: Array<Item>, options: Partial<Options> = {}) {
  return constructTable<typeof features, Item>({
    features,
    autoResetAll: false,
    columns: [
      { accessorKey: 'id', id: 'id', filterFn: 'includesString' },
      { accessorKey: 'region', id: 'region' },
      { accessorKey: 'city', id: 'city' },
      { accessorKey: 'score', id: 'score' },
    ],
    data,
    getRowId: (row) => row.id,
    getSubRows: (row) => row.subRows,
    ...options,
  })
}

type TestTable = ReturnType<typeof makeTable>

const select = (...ids: Array<string>): RowSelectionState =>
  Object.fromEntries(ids.map((id) => [id, true as const]))

const selected = (table: TestTable) =>
  Object.keys(table.atoms.rowSelection.get())

const ids = (rows: Array<{ id: string }>) => rows.map((row) => row.id)

/** `a` has a leaf and a branch, `b` is a leaf, and `c` has two leaves. */
const tree = (): Array<Item> => [
  {
    id: 'a',
    subRows: [
      { id: 'a1' },
      { id: 'a2', subRows: [{ id: 'a2x' }, { id: 'a2y' }] },
    ],
  },
  { id: 'b' },
  { id: 'c', subRows: [{ id: 'c1' }, { id: 'c2' }] },
]

const places = (): Array<Item> => [
  { id: '1', region: 'east', city: 'oslo', score: 1 },
  { id: '2', region: 'west', city: 'rome', score: 2 },
  { id: '3', region: 'east', city: 'oslo', score: 3 },
  { id: '4', region: 'east', city: 'bern', score: 4 },
  { id: '5', region: 'west', city: 'rome', score: 5 },
]

const grouped = (grouping: Array<string>) => ({ initialState: { grouping } })

/** The partial and full sub-row state of every row that has sub-rows. */
const subRowStates = (table: TestTable) =>
  Object.fromEntries(
    table
      .getPrePaginatedRowModel()
      .flatRows.filter((row) => row.subRows.length)
      .map((row) => [
        row.id,
        row.getIsAllSubRowsSelected()
          ? 'all'
          : row.getIsSomeSelected()
            ? 'some'
            : 'none',
      ]),
  )

describe('sub-row selection', () => {
  it('writes a parent and all its descendants in tree order', () => {
    const table = makeTable(tree())
    table.getRow('b').toggleSelected(true)
    table.getRow('a').toggleSelected(true)

    expect(selected(table)).toEqual(['b', 'a', 'a1', 'a2', 'a2x', 'a2y'])
  })

  it('reports partial and full selection at every level', () => {
    const table = makeTable(tree())
    expect(subRowStates(table)).toEqual({ a: 'none', a2: 'none', c: 'none' })

    table.getRow('a2x').toggleSelected(true)
    expect(subRowStates(table)).toEqual({ a: 'some', a2: 'some', c: 'none' })

    // Every leaf of `a2` is selected, but `a2` itself is not
    table.getRow('a2y').toggleSelected(true)
    table.getRow('a1').toggleSelected(true)
    expect(subRowStates(table)).toEqual({ a: 'some', a2: 'all', c: 'none' })

    table.getRow('a2').toggleSelected(true)
    expect(subRowStates(table)).toEqual({ a: 'all', a2: 'all', c: 'none' })

    table.getRow('a2x').toggleSelected(false)
    expect(subRowStates(table)).toEqual({ a: 'some', a2: 'some', c: 'none' })
  })

  it('ignores the selection of the row itself', () => {
    const table = makeTable(tree(), {
      initialState: { rowSelection: select('a', 'c') },
    })

    expect(subRowStates(table)).toEqual({ a: 'none', a2: 'none', c: 'none' })
  })

  it('counts a selected branch whose own sub-rows are not selected as partial', () => {
    const table = makeTable(tree(), {
      initialState: { rowSelection: select('a1', 'a2') },
    })

    expect(subRowStates(table)).toMatchObject({ a: 'some', a2: 'none' })
  })

  it('leaves unselectable sub-rows out, but looks below them', () => {
    const table = makeTable(tree(), {
      enableRowSelection: (row) => row.id !== 'a2' && row.id !== 'c1',
      initialState: { rowSelection: select('a1', 'a2x', 'a2y', 'c2') },
    })
    expect(subRowStates(table)).toEqual({ a: 'all', a2: 'all', c: 'all' })

    table.getRow('a2x').toggleSelected(false)
    expect(subRowStates(table)).toEqual({ a: 'some', a2: 'some', c: 'all' })
  })

  it('never reports a full selection above a branch without selectable rows', () => {
    const table = makeTable(tree(), {
      enableRowSelection: (row) => !row.id.startsWith('a2'),
      initialState: { rowSelection: select('a1') },
    })

    expect(subRowStates(table)).toMatchObject({ a: 'some', a2: 'none' })
  })

  it('ignores a selected row that cannot be selected', () => {
    const table = makeTable(tree(), {
      enableRowSelection: (row) => row.id !== 'c1',
      initialState: { rowSelection: select('c1') },
    })

    expect(subRowStates(table)).toMatchObject({ c: 'none' })
    expect(table.getRow('c1').getIsSelected()).toBe(true)
    expect(table.getIsSomeRowsSelected()).toBe(true)
    expect(table.getIsSomePageRowsSelected()).toBe(false)
  })

  it('updates when `enableRowSelection` changes', () => {
    const table = makeTable(tree(), {
      initialState: { rowSelection: select('c1') },
    })
    expect(subRowStates(table)).toMatchObject({ c: 'some' })

    table.setOptions((old) => ({
      ...old,
      enableRowSelection: (row) => row.id !== 'c2',
    }))
    expect(subRowStates(table)).toMatchObject({ c: 'all' })
    expect(table.getIsAllRowsSelected()).toBe(false)

    table.setOptions((old) => ({
      ...old,
      enableRowSelection: (row) => row.id === 'c1',
    }))
    expect(table.getIsAllRowsSelected()).toBe(true)
    expect(table.getIsAllPageRowsSelected()).toBe(true)
  })

  it('updates when a row gets other sub-rows', () => {
    const table = makeTable(tree(), {
      initialState: { rowSelection: select('c1') },
    })
    const row = table.getRow('c')
    expect(row.getIsSomeSelected()).toBe(true)

    row.subRows = [table.getRow('c1')]
    expect(row.getIsSomeSelected()).toBe(false)
    expect(row.getIsAllSubRowsSelected()).toBe(true)

    row.subRows = []
    expect(row.getIsAllSubRowsSelected()).toBe(false)
  })

  it('stops a cascade at a row that blocks sub-row selection', () => {
    const table = makeTable(tree(), {
      enableSubRowSelection: (row) => row.id !== 'a2',
    })
    table.getRow('a').toggleSelected(true)
    expect(selected(table)).toEqual(['a', 'a1', 'a2'])

    // The blocked rows stay as they were when the parent is deselected
    table.setRowSelection(select('a', 'a1', 'a2', 'a2x'))
    table.getRow('a').toggleSelected(false)
    expect(selected(table)).toEqual(['a2x'])
  })

  it('cascades through a parent that cannot be selected', () => {
    const table = makeTable(tree(), {
      enableRowSelection: (row) => row.id !== 'a2',
    })
    table.getRow('a').toggleSelected(true)

    expect(selected(table)).toEqual(['a', 'a1', 'a2x', 'a2y'])
  })

  it('deselects sub-rows that cannot be selected, except for a whole page', () => {
    const table = makeTable(tree(), {
      enableRowSelection: (row) => row.id !== 'c1',
      initialState: { rowSelection: select('c', 'c1', 'c2') },
    })
    table.toggleAllPageRowsSelected(false)
    expect(selected(table)).toEqual(['c1'])

    table.setRowSelection(select('c', 'c1', 'c2'))
    table.getRow('c').toggleSelected(false)
    expect(selected(table)).toEqual([])
  })

  it('keeps only the last selectable row when selecting all in single-select mode', () => {
    const table = makeTable([{ id: 'a' }, { id: 'b' }, { id: 'c' }], {
      enableMultiRowSelection: false,
      enableRowSelection: (row) => row.id !== 'c',
      initialState: { rowSelection: select('a') },
    })
    table.toggleAllRowsSelected(true)
    expect(selected(table)).toEqual(['b'])

    table.toggleAllRowsSelected(false)
    expect(selected(table)).toEqual([])
  })

  it('applies per-row multi-selection rules in visit order when selecting all', () => {
    const table = makeTable([{ id: 'a' }, { id: 'b' }, { id: 'c' }], {
      enableMultiRowSelection: (row) => row.id !== 'b',
    })
    table.toggleAllRowsSelected()
    expect(selected(table)).toEqual(['b', 'c'])
    expect(table.getIsAllRowsSelected()).toBe(true)

    table.toggleAllRowsSelected()
    expect(selected(table)).toEqual([])
    expect(table.getIsAllRowsSelected()).toBe(false)
  })

  it('toggles the last eligible single-select row on and off', () => {
    const table = makeTable([{ id: 'a' }, { id: 'b' }, { id: 'c' }], {
      enableMultiRowSelection: false,
      enableRowSelection: (row) => row.id !== 'c',
    })
    table.toggleAllRowsSelected()
    expect(selected(table)).toEqual(['b'])
    expect(table.getIsAllRowsSelected()).toBe(true)
    expect(table.getIsSomeRowsSelected()).toBe(true)

    table.toggleAllRowsSelected()
    expect(selected(table)).toEqual([])
    expect(table.getIsAllRowsSelected()).toBe(false)
    expect(table.getIsSomeRowsSelected()).toBe(false)
  })

  it('keeps the header in sync when multi-selection rules change', () => {
    const table = makeTable([{ id: 'a' }, { id: 'b' }, { id: 'c' }], {
      initialState: { rowSelection: select('b', 'c') },
    })
    expect(table.getIsAllRowsSelected()).toBe(false)
    table.setOptions((old) => ({
      ...old,
      enableMultiRowSelection: (row) => row.id !== 'b',
    }))
    expect(table.getIsAllRowsSelected()).toBe(true)
    const toggle = table.getToggleAllRowsSelectedHandler()
    toggle({ target: { checked: !table.getIsAllRowsSelected() } })
    expect(selected(table)).toEqual([])

    table.setRowSelection(select('b'))
    expect(table.getIsAllRowsSelected()).toBe(false)
    toggle({ target: { checked: !table.getIsAllRowsSelected() } })
    expect(selected(table)).toEqual(['b', 'c'])
  })

  it('toggles the last single-select row on the current page', () => {
    const table = makeTable([{ id: 'a' }, { id: 'b' }, { id: 'c' }], {
      enableMultiRowSelection: false,
      initialState: { pagination: { pageIndex: 0, pageSize: 2 } },
    })
    table.toggleAllPageRowsSelected()
    expect(selected(table)).toEqual(['b'])
    expect(table.getIsAllPageRowsSelected()).toBe(true)
    expect(table.getIsAllRowsSelected()).toBe(false)
    table.toggleAllPageRowsSelected()
    expect(selected(table)).toEqual([])
    expect(table.getIsAllPageRowsSelected()).toBe(false)
  })

  it('respects page resets even when the resetting row is not selectable', () => {
    const table = makeTable([{ id: 'a' }, { id: 'b' }, { id: 'c' }], {
      enableMultiRowSelection: (row) => row.id !== 'b',
      enableRowSelection: (row) => row.id !== 'b',
    })
    const toggle = table.getToggleAllPageRowsSelectedHandler()
    toggle({ target: { checked: true } })
    expect(selected(table)).toEqual(['c'])
    expect(table.getIsAllPageRowsSelected()).toBe(true)
    expect(table.getIsAllRowsSelected()).toBe(false)
    toggle({ target: { checked: !table.getIsAllPageRowsSelected() } })
    expect(selected(table)).toEqual([])

    table.setPageSize(2)
    table.setRowSelection(select('a', 'c'))
    expect(table.getIsAllPageRowsSelected()).toBe(false)
    expect(selected(table)).toEqual(['a', 'c'])
  })

  it('uses the page traversal when a child resets selection', () => {
    const table = makeTable(tree(), {
      enableMultiRowSelection: (row) => row.id !== 'a2x',
      enableSubRowSelection: (row) => row.id !== 'c',
    })
    table.toggleAllPageRowsSelected()
    expect(selected(table)).toEqual(['a2x', 'a2y', 'b', 'c'])
    expect(table.getIsAllPageRowsSelected()).toBe(true)
    table.toggleAllPageRowsSelected()
    expect(selected(table)).toEqual([])
  })

  it('does not cascade from a row that only allows single selection', () => {
    const table = makeTable(tree(), {
      enableMultiRowSelection: (row) => row.id !== 'a',
      initialState: { rowSelection: select('b', 'c1') },
    })
    table.getRow('a').toggleSelected(true)
    expect(selected(table)).toEqual(['a'])

    table.setRowSelection(select('a', 'a1'))
    table.getRow('a').toggleSelected(false)
    expect(selected(table)).toEqual(['a1'])
  })

  it('clears earlier rows when a cascade reaches a single-selection row', () => {
    const table = makeTable(tree(), {
      enableMultiRowSelection: (row) => row.id !== 'a2x',
      initialState: { rowSelection: select('b') },
    })
    table.getRow('a').toggleSelected(true)

    expect(selected(table)).toEqual(['a2x', 'a2y'])
  })

  it('clears the selection for a single-selection row that cannot be selected', () => {
    const table = makeTable(tree(), {
      enableMultiRowSelection: false,
      enableRowSelection: (row) => row.id !== 'b',
      initialState: { rowSelection: select('c1') },
    })
    table.getRow('b').toggleSelected(true)

    expect(selected(table)).toEqual([])
  })

  it('selects the filtered sub-rows of a parent, and reports on those', () => {
    const table = makeTable(tree(), {
      initialState: { columnFilters: [{ id: 'id', value: 'a' }] },
      filterFromLeafRows: true,
    })
    table.setColumnFilters([{ id: 'id', value: 'x' }])
    table.getRow('a').toggleSelected(true)

    expect(selected(table)).toEqual(['a', 'a2', 'a2x'])
    expect(table.getRow('a').getIsAllSubRowsSelected()).toBe(true)
    expect(table.getIsAllRowsSelected()).toBe(true)

    table.setColumnFilters([])
    expect(subRowStates(table)).toEqual({ a: 'some', a2: 'some', c: 'none' })
    expect(table.getIsAllRowsSelected()).toBe(false)
  })
})

describe('grouped row selection', () => {
  it('selects a group with every row and group below it', () => {
    const table = makeTable(places(), grouped(['region', 'city']))
    const east = table.getRow('region:east')
    east.toggleSelected(true)

    expect(selected(table).sort()).toEqual([
      '1',
      '3',
      '4',
      'region:east',
      'region:east>city:bern',
      'region:east>city:oslo',
    ])
    expect(subRowStates(table)).toEqual({
      'region:east': 'all',
      'region:east>city:bern': 'all',
      'region:east>city:oslo': 'all',
      'region:west': 'none',
      'region:west>city:rome': 'none',
    })

    east.toggleSelected(false)
    expect(selected(table)).toEqual([])
  })

  it('reports a partial group from one selected leaf', () => {
    const table = makeTable(places(), grouped(['region', 'city']))
    table.getRow('1').toggleSelected(true)

    expect(subRowStates(table)).toEqual({
      'region:east': 'some',
      'region:east>city:bern': 'none',
      'region:east>city:oslo': 'some',
      'region:west': 'none',
      'region:west>city:rome': 'none',
    })
    // The groups themselves are on the page and partially selected
    expect(table.getIsSomePageRowsSelected()).toBe(true)
  })

  it('leaves group ids out of select-all and includes them for a page', () => {
    const table = makeTable(places(), grouped(['region']))
    table.toggleAllRowsSelected(true)

    expect(selected(table)).toEqual(['1', '2', '3', '4', '5'])
    expect(table.getIsAllRowsSelected()).toBe(true)
    expect(table.getIsAllPageRowsSelected()).toBe(false)
    expect(subRowStates(table)).toEqual({
      'region:east': 'all',
      'region:west': 'all',
    })

    table.toggleAllPageRowsSelected(true)
    expect(selected(table).sort()).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      'region:east',
      'region:west',
    ])
    expect(table.getIsAllPageRowsSelected()).toBe(true)

    table.toggleAllRowsSelected(false)
    expect(selected(table)).toEqual(['region:east', 'region:west'])
    expect(table.getIsAllRowsSelected()).toBe(false)
  })

  it('selects only the groups and leaves of the current page', () => {
    const table = makeTable(places(), {
      initialState: {
        grouping: ['region'],
        pagination: { pageIndex: 1, pageSize: 1 },
      },
    })
    table.toggleAllPageRowsSelected(true)

    expect(selected(table).sort()).toEqual(['2', '5', 'region:west'])
    expect(table.getIsAllPageRowsSelected()).toBe(true)
    table.setPageIndex(0)
    expect(table.getIsAllPageRowsSelected()).toBe(false)
    expect(table.getIsSomePageRowsSelected()).toBe(false)
  })

  it('skips the leaves of groups that block sub-row selection', () => {
    const table = makeTable(places(), {
      ...grouped(['region']),
      enableSubRowSelection: (row) => row.id !== 'region:east',
    })
    // Rows are linked to their groups once the grouped model exists
    table.getRowModel()
    table.toggleAllRowsSelected(true)
    expect(selected(table)).toEqual(['2', '5'])
    expect(table.getIsAllRowsSelected()).toBe(true)

    table.resetRowSelection(true)
    table.toggleAllPageRowsSelected(true)
    expect(selected(table).sort()).toEqual([
      '2',
      '5',
      'region:east',
      'region:west',
    ])
    expect(table.getIsAllPageRowsSelected()).toBe(true)
  })

  it('ignores group ids that no longer exist after grouping changes', () => {
    const table = makeTable(places(), grouped(['region']))
    table.getRow('region:west').toggleSelected(true)
    expect(subRowStates(table)).toMatchObject({ 'region:west': 'all' })

    table.setGrouping(['city'])
    expect(subRowStates(table)).toEqual({
      'city:bern': 'none',
      'city:oslo': 'none',
      'city:rome': 'all',
    })
    expect(ids(table.getGroupedSelectedRowModel().flatRows)).toEqual(['2', '5'])

    table.setGrouping([])
    expect(ids(table.getSelectedRowModel().rows)).toEqual(['2', '5'])
    expect(table.getSelectedRowIds()).toContain('region:west')
  })

  it('prunes every group above a deselected leaf with deselectParents', () => {
    const table = makeTable(places(), grouped(['region', 'city']))
    table.getRow('region:east').toggleSelected(true)
    table.getRow('1').toggleSelected(false, { deselectParents: true })

    expect(selected(table).sort()).toEqual(['3', '4', 'region:east>city:bern'])
  })

  it('selects and reports only the filtered leaves of a group', () => {
    const table = makeTable(places(), {
      initialState: {
        columnFilters: [{ id: 'score', value: 3 }],
        grouping: ['region'],
      },
      columns: [
        { accessorKey: 'region', id: 'region' },
        {
          accessorKey: 'score',
          id: 'score',
          filterFn: (row, id, value: number) =>
            row.getValue<number>(id) >= value,
        },
      ],
    })
    table.getRow('region:east').toggleSelected(true)
    expect(selected(table).sort()).toEqual(['3', '4', 'region:east'])
    expect(subRowStates(table)).toEqual({
      'region:east': 'all',
      'region:west': 'none',
    })

    table.setColumnFilters([])
    expect(subRowStates(table)).toEqual({
      'region:east': 'some',
      'region:west': 'none',
    })
  })

  it('selects the sub-rows of grouped rows', () => {
    const table = makeTable(
      [
        { id: 'p', region: 'east', subRows: [{ id: 'p1' }, { id: 'p2' }] },
        { id: 'q', region: 'east' },
      ],
      grouped(['region']),
    )
    table.getRow('p1').toggleSelected(true)
    expect(subRowStates(table)).toEqual({ p: 'some', 'region:east': 'some' })

    table.getRow('region:east').toggleSelected(true)
    expect(selected(table).sort()).toEqual([
      'p',
      'p1',
      'p2',
      'q',
      'region:east',
    ])
    expect(subRowStates(table)).toEqual({ p: 'all', 'region:east': 'all' })
  })

  it('keeps group structure in the grouped selected row model', () => {
    const table = makeTable(places(), {
      initialState: {
        grouping: ['region'],
        rowSelection: select('region:east', '3', '2'),
        sorting: [{ id: 'score', desc: true }],
      },
    })
    const model = table.getGroupedSelectedRowModel()

    expect(ids(model.rows)).toEqual(['region:east'])
    expect(ids(model.rows[0]!.subRows)).toEqual(['3'])
    expect(ids(model.flatRows).sort()).toEqual(['2', '3', 'region:east'])
    expect(Object.keys(model.rowsById).sort()).toEqual([
      '2',
      '3',
      'region:east',
    ])
    expect(model.rows[0]!.getValue('region')).toBe('east')
  })
})

describe('expanded row selection', () => {
  it.each(['all', 'page'])(
    'refreshes the %s header when a predicate reads expansion without a model change',
    (scope) => {
      const table = makeTable(
        [{ id: 'a' }, { id: 'p', subRows: [{ id: 'c' }] }],
        {
          manualExpanding: true,
          enableMultiRowSelection: (row) =>
            row.id !== 'p' || row.getIsExpanded(),
          initialState: { rowSelection: select('p', 'c') },
        },
      )
      const checked =
        scope === 'all'
          ? table.getIsAllRowsSelected
          : table.getIsAllPageRowsSelected
      expect(checked()).toBe(true)
      table.setExpanded(true)
      expect(table_getIsAllRowsSelected(table)).toBe(false)
      expect(table_getIsAllPageRowsSelected(table)).toBe(false)
      expect(checked()).toBe(false)
      if (scope === 'all') table.toggleAllRowsSelected()
      else table.toggleAllPageRowsSelected()
      expect(selected(table).sort()).toEqual(['a', 'c', 'p'])
    },
  )

  it('checks partial page selection independently of a cached parent', () => {
    const table = makeTable(
      [{ id: 'p', subRows: [{ id: 'c' }, { id: 'd' }] }],
      {
        manualExpanding: true,
        enableRowSelection: (row) =>
          row.id !== 'c' || !row.table.getRow('p').getIsExpanded(),
        initialState: { rowSelection: select('c') },
      },
    )
    expect(table.getRow('p').getIsSomeSelected()).toBe(true)
    expect(table.getIsSomePageRowsSelected()).toBe(true)
    table.setExpanded(true)
    expect(table_getIsSomePageRowsSelected(table)).toBe(false)
    expect(table.getIsSomePageRowsSelected()).toBe(false)
  })

  it('skips the constrained page cascade for an empty selection', () => {
    let visits = 0
    const table = makeTable(tree(), {
      initialState: { expanded: true },
      enableMultiRowSelection: () => {
        visits++
        return false
      },
    })
    expect(table.getIsAllPageRowsSelected()).toBe(false)
    expect(visits).toBe(0)

    table.setRowSelection(Object.defineProperty({}, 'c2', { value: true }))
    expect(table.getIsAllPageRowsSelected()).toBe(true)
    // The shared hint must not change the global check's Object.keys semantics.
    expect(table.getIsSomeRowsSelected()).toBe(false)
  })

  it('checks each expanded page row at its last visit', () => {
    let visits = 0
    const table = makeTable(tree(), {
      initialState: {
        expanded: true,
        pagination: { pageIndex: 0, pageSize: 2 },
        rowSelection: select('a2', 'a2x', 'a2y'),
      },
      enableMultiRowSelection: (row) => {
        visits++
        return row.id !== 'a2'
      },
    })
    // The page lists a and a1. The cascade from a reaches a2 and resets
    // the selection before the page visits a1 again.
    expect(table.getIsAllPageRowsSelected()).toBe(false)
    expect(visits).toBeLessThanOrEqual(5)
    table.toggleAllPageRowsSelected(true)
    expect(selected(table)).toEqual(['a2', 'a2x', 'a2y', 'a1'])
    expect(table.getIsAllPageRowsSelected()).toBe(true)
  })

  it('reports the same page whether its sub-rows are expanded or not', () => {
    for (const paginateExpandedRows of [true, false]) {
      const table = makeTable(tree(), {
        paginateExpandedRows,
        initialState: {
          pagination: { pageIndex: 0, pageSize: 10 },
          rowSelection: select('a2x'),
        },
      })
      const read = () => [
        table.getIsSomePageRowsSelected(),
        table.getIsAllPageRowsSelected(),
        subRowStates(table),
      ]
      const collapsed = read()
      table.toggleAllRowsExpanded(true)
      expect(read()).toEqual(collapsed)

      table.toggleAllPageRowsSelected(true)
      const all = selected(table).sort()
      expect(all).toEqual(['a', 'a1', 'a2', 'a2x', 'a2y', 'b', 'c', 'c1', 'c2'])
      expect(table.getIsAllPageRowsSelected()).toBe(true)
      table.toggleAllRowsExpanded(false)
      expect(table.getIsAllPageRowsSelected()).toBe(true)
    }
  })

  it('selects collapsed descendants that continue on the next page', () => {
    const table = makeTable(tree(), {
      initialState: {
        expanded: true,
        pagination: { pageIndex: 0, pageSize: 2 },
      },
    })
    // The page shows `a` and `a1`, and `a2` starts the next one
    expect(ids(table.getRowModel().rows)).toEqual(['a', 'a1'])
    table.toggleAllPageRowsSelected(true)

    expect(selected(table)).toEqual(['a', 'a1', 'a2', 'a2x', 'a2y'])
  })

  it('selects a range over expanded and collapsed parents', () => {
    const table = makeTable(tree(), {
      initialState: { expanded: { a: true } },
    })
    const click = (id: string, shiftKey: boolean, checked = true) =>
      table.getRow(id).getToggleSelectedHandler({ deselectParents: true })({
        shiftKey,
        target: { checked },
      })
    click('a1', false)
    click('c', true)
    expect(selected(table)).toEqual([
      'a1',
      'a2',
      'a2x',
      'a2y',
      'b',
      'c',
      'c1',
      'c2',
    ])

    click('a2', true, false)
    expect(selected(table)).toEqual(['a1'])
  })
})

describe('selected row models', () => {
  it('lists selected rows in tree order, with only their selected sub-rows', () => {
    const table = makeTable(tree(), {
      initialState: { rowSelection: select('c2', 'a2y', 'a', 'a1', 'c') },
    })
    const { rows, flatRows, rowsById } = table.getSelectedRowModel()

    expect(ids(rows)).toEqual(['a', 'c'])
    expect(ids(rows[0]!.subRows)).toEqual(['a1'])
    expect(ids(rows[1]!.subRows)).toEqual(['c2'])
    expect(ids(flatRows)).toEqual(['a', 'a1', 'a2y', 'c', 'c2'])
    // The flat rows are the originals, with all their sub-rows
    expect(flatRows[0]).toBe(table.getRow('a'))
    expect(rowsById['a']).toBe(table.getRow('a'))
    expect(rows[0]).not.toBe(table.getRow('a'))
    expect(ids(table.getRow('a').subRows)).toEqual(['a1', 'a2'])
  })

  it('omits rows whose entry is false and ids that have no row', () => {
    const table = makeTable(tree(), {
      initialState: {
        rowSelection: { a: false, b: true, gone: true } as any,
      },
    })

    expect(ids(table.getSelectedRowModel().rows)).toEqual(['b'])
    expect(table.getRow('a').getIsSelected()).toBe(false)
  })

  it('lists a sub-row at each place it has in a displayed row model', () => {
    const table = makeTable(tree(), {
      initialState: { expanded: true, rowSelection: select('a1') },
    })
    for (const rowModel of [
      table.getExpandedRowModel(),
      table.getPaginatedRowModel(),
    ]) {
      const { rows, flatRows, rowsById } = selectRowsFn(rowModel, table)
      expect(ids(rows)).toEqual(['a1'])
      // `a1` is displayed as a row, and is a sub-row of `a`
      expect(ids(flatRows)).toEqual(['a1', 'a1'])
      expect(Object.keys(rowsById)).toEqual(['a1'])
    }
  })

  it('returns the same results until something changes', () => {
    const table = makeTable(tree(), {
      initialState: { rowSelection: select('c1') },
    })
    const read = () => [
      table.getSelectedRowModel().flatRows,
      table.getFilteredSelectedRowModel().flatRows,
      table.getGroupedSelectedRowModel().flatRows,
      table.getSelectedRowIds(),
    ]
    const before = read()
    table.setExpanded(true)
    read().forEach((result, i) => expect(result).toBe(before[i]))

    table.getRow('c2').toggleSelected(true)
    read().forEach((result, i) => expect(result).not.toBe(before[i]))
    expect(before[3]).toEqual(['c1'])
  })
})

describe('selection entries that are false', () => {
  const rowSelection = { a1: false, c1: true, c2: false } as any

  it('treats them as not selected', () => {
    const table = makeTable(tree(), { initialState: { rowSelection } })

    expect(subRowStates(table)).toEqual({ a: 'none', a2: 'none', c: 'some' })
    expect(table.getIsAllRowsSelected()).toBe(false)
    expect(table.getIsSomePageRowsSelected()).toBe(true)
  })

  it('keeps them when another row changes', () => {
    const table = makeTable(tree(), { initialState: { rowSelection } })
    table.getRow('b').toggleSelected(true)
    table.getRow('c2').toggleSelected()

    expect(table.atoms.rowSelection.get()).toEqual({
      a1: false,
      b: true,
      c1: true,
      c2: true,
    })
  })
})

describe('selection updaters', () => {
  /** Collects updaters in place of applying them, like a React state queue. */
  function makeQueuedTable(options: Partial<Options> = {}) {
    const queue: Array<Updater<RowSelectionState>> = []
    const table = makeTable(tree(), {
      onRowSelectionChange: (updater) => queue.push(updater),
      ...options,
    })
    const flush = (state: RowSelectionState) =>
      queue
        .splice(0)
        .reduce<RowSelectionState>(
          (old, updater) =>
            typeof updater === 'function' ? updater(old) : updater,
          state,
        )
    return { flush, queue, table }
  }

  it('apply to the latest state, not the state at the time of the call', () => {
    const { flush, table } = makeQueuedTable()
    table.getRow('a1').toggleSelected(true)
    table.getRow('c').toggleSelected(true)
    table.getRow('c1').toggleSelected(false, { deselectParents: true })

    expect(Object.keys(flush(select('b', 'gone')))).toEqual([
      'b',
      'gone',
      'a1',
      'c2',
    ])
  })

  it('give the same result when they run twice, and leave the input alone', () => {
    const { queue, table } = makeQueuedTable()
    const old = Object.freeze(select('b', 'c1'))
    table.getRow('a').toggleSelected()
    table.getRow('b').toggleSelected()
    table.toggleAllRowsSelected()
    table.toggleAllPageRowsSelected()
    table.toggleAllRowsSelected(false)
    table.toggleAllPageRowsSelected(false)

    for (const updater of queue as Array<
      (old: RowSelectionState) => RowSelectionState
    >) {
      const first = updater(old)
      expect(updater(old)).toEqual(first)
      expect(first).not.toBe(old)
    }
    expect(old).toEqual({ b: true, c1: true })
  })

  it('return a new map for a change that changes nothing', () => {
    const table = makeTable(tree(), {
      initialState: { rowSelection: select('b') },
    })
    const before = table.atoms.rowSelection.get()
    table.getRow('b').toggleSelected(true)

    expect(table.atoms.rowSelection.get()).toEqual(before)
    expect(table.atoms.rowSelection.get()).not.toBe(before)
  })
})

describe('external selection state', () => {
  it('follows an external atom', () => {
    const rowSelection = createAtom<RowSelectionState>(select('c1'))
    const table = makeTable(tree(), { atoms: { rowSelection } })
    expect(subRowStates(table)).toMatchObject({ c: 'some' })

    rowSelection.set(select('c1', 'c2'))
    expect(subRowStates(table)).toMatchObject({ c: 'all' })

    table.getRow('c2').toggleSelected(false)
    expect(rowSelection.get()).toEqual({ c1: true })
  })

  it('follows controlled state', () => {
    const table = makeTable(tree(), {
      state: { rowSelection: select('a1') },
    })
    expect(subRowStates(table)).toMatchObject({ a: 'some', c: 'none' })
    expect(table.getIsSomeRowsSelected()).toBe(true)

    table.setOptions((old) => ({
      ...old,
      state: { rowSelection: select('c1', 'c2') },
    }))
    expect(subRowStates(table)).toMatchObject({ a: 'none', c: 'all' })
    expect(ids(table.getSelectedRowModel().flatRows)).toEqual(['c1', 'c2'])
  })

  it('applies new data to an existing selection', () => {
    const table = makeTable(tree(), {
      initialState: { rowSelection: select('c1', 'c2') },
    })
    expect(subRowStates(table)).toMatchObject({ c: 'all' })

    table.setOptions((old) => ({
      ...old,
      data: [{ id: 'c', subRows: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }] }],
    }))
    expect(subRowStates(table)).toEqual({ c: 'some' })
    expect(ids(table.getSelectedRowModel().flatRows)).toEqual(['c1', 'c2'])
  })
})

describe('static functions without the row selection feature', () => {
  it('report that nothing is selected', () => {
    const table = constructTable({
      features: testFeatures({}),
      columns: [],
      data: tree(),
      getSubRows: (row) => row.subRows,
    }) as any
    const row = table.getRow('0')

    expect(row_getIsSelected(row)).toBe(false)
    expect(row_getIsSomeSelected(row)).toBe(false)
    expect(row_getIsAllSubRowsSelected(row)).toBe(false)
    expect(isSubRowSelected(row)).toBe(false)
    expect(table_getIsAllRowsSelected(table)).toBe(false)
    expect(table_getIsAllPageRowsSelected(table)).toBe(false)
    expect(table_getIsSomeRowsSelected(table)).toBe(false)
    expect(table_getIsSomePageRowsSelected(table)).toBe(false)
    expect(table_getSelectedRowIds(table)).toEqual([])
    expect(table_getSelectedRowModel(table).rows).toEqual([])
  })
})
