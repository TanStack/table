import { describe, expect, it, vi } from 'vitest'
import {
  columnFacetingFeature,
  columnFilteringFeature,
  columnGroupingFeature,
  constructSortFn,
  constructTable,
  createCoreRowModel,
  createFacetedRowModel,
  createFacetedUniqueValues,
  createFilteredRowModel,
  createExpandedRowModel,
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

// Cases the shortcuts inside the row models have to get right.

interface Item {
  value: any
  subRows?: Array<Item>
}

const initRowInstanceData = vi.fn()

const features = testFeatures({
  columnFacetingFeature,
  columnFilteringFeature,
  columnGroupingFeature,
  rowSelectionFeature,
  rowSortingFeature,
  ...({ countingFeature: { initRowInstanceData } } as object),
  facetedRowModel: createFacetedRowModel(),
  facetedUniqueValues: createFacetedUniqueValues(),
  filteredRowModel: createFilteredRowModel(),
  groupedRowModel: createGroupedRowModel(),
  sortedRowModel: createSortedRowModel(),
  filterFns,
  sortFns,
})

type Column = ColumnDef<typeof features, Item, any>

function makeTable(
  data: Array<Item>,
  column: Partial<Column> = {},
  options: Partial<TableOptions<typeof features, Item>> = {},
) {
  return constructTable<typeof features, Item>({
    features,
    columns: [
      { id: 'value', accessorFn: (row) => row.value, ...column },
    ] as Array<Column>,
    data,
    getSubRows: (row) => row.subRows,
    ...options,
  })
}

const items = (values: Array<unknown>): Array<Item> =>
  values.map((value) => ({ value }))

function sortedIds(
  data: Array<Item>,
  column: Partial<Column>,
  desc = false,
): Array<string> {
  const table = makeTable(data, column, {
    initialState: { sorting: [{ id: 'value', desc }] },
  })
  return table.getSortedRowModel().rows.map((row) => row.id)
}

function makeRandom(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return seed / 0x7fffffff
  }
}

describe('sorting by resolved values', () => {
  const pools: Record<string, Array<unknown>> = {
    numbers: [3, 1, 2, -1, 10, 0.5],
    text: ['b', 'A', 'item 10', 'item 2', '', 'a'],
    // Not a consistent order, so the result depends on every comparison made
    mixed: [3, 'a', undefined, NaN, null, '2', new Date(0), 1],
  }

  for (const [poolName, pool] of Object.entries(pools)) {
    for (const [name, sortFn] of Object.entries(sortFns)) {
      it(`sorts ${poolName} with ${name} like the plain function does`, () => {
        const random = makeRandom(name.length + poolName.length)
        for (const sortUndefined of [false, 1, -1, 'first', 'last'] as const) {
          for (const desc of [false, true]) {
            const data = items(
              Array.from(
                { length: 80 },
                () => pool[Math.floor(random() * pool.length)],
              ),
            )
            const column = { sortUndefined, invertSorting: random() < 0.3 }
            // Without a definition, only the function itself can be used
            const plain = (a: any, b: any, id: string) => sortFn(a, b, id)

            expect(sortedIds(data, { ...column, sortFn }, desc)).toEqual(
              sortedIds(data, { ...column, sortFn: plain }, desc),
            )
          }
        }
      })
    }
  }

  const numbers = Array.from({ length: 50 }, (_, i) => (i * 7) % 50)

  it('resolves each value of a constructed sort function once', () => {
    const resolveDataValue = vi.fn((value: number) => -value)
    const sortFn = constructSortFn({
      resolveDataValue,
      sort: (a: number, b: number) => a - b,
    })

    expect(sortedIds(items(numbers), { sortFn })[0]).toBe(
      String(numbers.indexOf(49)),
    )
    expect(resolveDataValue).toHaveBeenCalledTimes(numbers.length)
  })

  it('never calls the definition of a function that does not use it', () => {
    const sort = vi.fn((a: number, b: number) => a - b)
    const resolveDataValue = vi.fn((value: number) => value)
    const misleading = Object.assign(
      (a: any, b: any, id: string) => b.getValue(id) - a.getValue(id),
      constructSortFn({ resolveDataValue, sort }),
    )

    expect(sortedIds(items(numbers), { sortFn: misleading })[0]).toBe(
      String(numbers.indexOf(49)),
    )
    expect(sort).not.toHaveBeenCalled()
    expect(resolveDataValue).not.toHaveBeenCalled()
  })

  it('does not resolve undefined values that sortUndefined places', () => {
    const resolveDataValue = vi.fn((value: number) => value.toFixed(2))
    const sortFn = constructSortFn({
      resolveDataValue,
      sort: (a: string, b: string) => Number(a) - Number(b),
    })
    const ids = sortedIds(items([undefined, ...numbers]), {
      sortFn,
      sortUndefined: 'last',
    })

    expect(ids.at(-1)).toBe('0')
    expect(resolveDataValue).not.toHaveBeenCalledWith(undefined)
  })

  it('returns new arrays for rows that are already sorted', () => {
    const table = makeTable(items([1, 2, 3]), { sortFn: sortFns.basic })
    table.setSorting([{ id: 'value', desc: false }])
    const { rows, flatRows } = table.getSortedRowModel()

    expect(rows).toEqual(table.getCoreRowModel().rows)
    expect(rows).not.toBe(table.getCoreRowModel().rows)
    expect(rows).not.toBe(flatRows)
  })
})

describe('row copies and caches', () => {
  it('copies what features and users set on a row, without its memos', () => {
    const table = makeTable(
      [{ value: 1, subRows: items([2, 1]) }],
      { sortFn: sortFns.basic },
      { initialState: { sorting: [{ id: 'value', desc: false }] } },
    )
    const parent = table.getCoreRowModel().rows[0]! as any
    parent.custom = 'kept'
    parent.getLeafRows()
    initRowInstanceData.mockClear()

    const clone = table.getSortedRowModel().rows[0]! as any
    expect(clone).not.toBe(parent)
    expect(clone.custom).toBe('kept')
    expect(clone.id).toBe(parent.id)
    expect(clone.originalSubRows).toBe(parent.originalSubRows)
    expect(clone._valuesCache).toBe(parent._valuesCache)
    expect(clone.getLeafRows().map((row: any) => row.id)).toEqual([
      '0.1',
      '0.0',
    ])
    expect(parent.subRows.map((row: any) => row.id)).toEqual(['0.0', '0.1'])
    // A copy is not a new row
    expect(initRowInstanceData).not.toHaveBeenCalled()
  })

  it('keeps grouping and unique values per row', () => {
    const getGroupingValue = vi.fn((item: Item) => item.value % 2)
    const table = makeTable(items([1, 2, 3]), { getGroupingValue })
    const [a, b] = table.getCoreRowModel().rows

    expect([a, b].map((row) => row!.getGroupingValue('value'))).toEqual([1, 0])
    expect(a!.getGroupingValue('value')).toBe(1)
    expect(getGroupingValue).toHaveBeenCalledTimes(2)
    expect(a!._uniqueValuesCache).toBe(a!._uniqueValuesCache)
    expect(a!._uniqueValuesCache).not.toBe(b!._uniqueValuesCache)
  })

  it('shares the caches of a row with its copies, whichever reads first', () => {
    const getUniqueValues = vi.fn((item: Item) => [item.value])
    const table = makeTable(
      [{ value: 1, subRows: items([2, 1]) }],
      { sortFn: sortFns.basic, getUniqueValues },
      { initialState: { sorting: [{ id: 'value', desc: false }] } },
    )
    const copy = table.getSortedRowModel().rows[0]!
    const row = table.getCoreRowModel().rows[0]!

    expect(copy).not.toBe(row)
    expect(copy.getUniqueValues('value')).toBe(row.getUniqueValues('value'))
    expect(getUniqueValues).toHaveBeenCalledTimes(1)
    expect(copy._groupingValuesCache).toBe(row._groupingValuesCache)
  })

  it('counts unique values that were cached before faceting', () => {
    const table = makeTable(items([1, 2]))
    const [a] = table.getCoreRowModel().rows
    ;(a!.getUniqueValues('value') as Array<unknown>).push(2)

    expect([...table.getColumn('value')!.getFacetedUniqueValues()]).toEqual([
      [1, 1],
      [2, 2],
    ])
  })

  it('gives flat core rows a flatRows array of their own', () => {
    const table = makeTable(items([1, 2]), {}, { getSubRows: undefined })
    const { rows, flatRows } = table.getCoreRowModel()

    expect(flatRows).toEqual(rows)
    expect(flatRows).not.toBe(rows)
  })
})

describe('row selection updates', () => {
  it('starts from an empty selection when the owner has none yet', () => {
    let selection: Record<string, boolean> | undefined
    const table = makeTable(
      items([1, 2]),
      {},
      {
        onRowSelectionChange: (updater: any) => {
          selection = updater(selection)
        },
      },
    )

    table.getRow('1').toggleSelected(true)
    expect(selection).toEqual({ '1': true })
    table.toggleAllRowsSelected(true)
    expect(selection).toEqual({ '0': true, '1': true })
  })

  it('selects children of a sorted row in the order of the row index map', () => {
    const table = makeTable(
      [{ value: 1, subRows: items([2, 1]) }],
      { sortFn: sortFns.basic },
      { initialState: { sorting: [{ id: 'value', desc: false }] } },
    )
    table.toggleAllPageRowsSelected(true)

    expect(Object.keys(table.atoms.rowSelection.get())).toEqual([
      '0',
      '0.0',
      '0.1',
    ])
  })
})

describe('paginated flat rows', () => {
  const pageFeatures = testFeatures({
    rowExpandingFeature,
    rowPaginationFeature,
    expandedRowModel: createExpandedRowModel(),
    paginatedRowModel: createPaginatedRowModel(),
  })

  function getPage(data: Array<Item>, options: object = {}) {
    const model = constructTable<typeof pageFeatures, Item>({
      features: pageFeatures,
      columns: [{ id: 'value', accessorFn: (row) => row.value }],
      data,
      getSubRows: (row) => row.subRows,
      initialState: { pagination: { pageIndex: 0, pageSize: 3 } },
      ...options,
    }).getPaginatedRowModel()
    return {
      model,
      rows: model.rows.map((row) => row.original.value),
      flatRows: model.flatRows.map((row) => row.original.value),
    }
  }

  it('has a flatRows array of its own on a page without sub-rows', () => {
    const { model, flatRows } = getPage(items([1, 2, 3, 4]))

    expect(flatRows).toEqual([1, 2, 3])
    expect(model.flatRows).not.toBe(model.rows)
  })

  it('keeps the first row of each id', () => {
    const { rows, flatRows } = getPage(items(['a', 'b', 'a1']), {
      getRowId: (row: Item) => row.value[0],
    })

    expect(rows).toEqual(['a', 'b', 'a1'])
    expect(flatRows).toEqual(['a', 'b'])
  })

  it('lists a row once when a page in descending order repeats it', () => {
    const table = constructTable<typeof pageFeatures, Item>({
      features: {
        ...pageFeatures,
        coreRowModel: (coreTable: any) => {
          const getRowModel = createCoreRowModel<any, Item>()(coreTable)
          return () => {
            const model = getRowModel()
            const [a, b] = model.rows
            return { ...model, rows: [b!, a!, b!] }
          }
        },
      } as any,
      columns: [],
      data: items([1, 2]),
    })
    const { rows, flatRows } = table.getPaginatedRowModel()

    expect(rows.map((row) => row.id)).toEqual(['1', '0', '1'])
    expect(flatRows.map((row) => row.id)).toEqual(['1', '0'])
  })

  it('lists expanded sub-rows once', () => {
    const { rows, flatRows } = getPage(
      [{ value: 1, subRows: items([2, 3]) }, { value: 4 }],
      {
        initialState: {
          expanded: true,
          pagination: { pageIndex: 0, pageSize: 10 },
        },
      },
    )

    expect(rows).toEqual([1, 2, 3, 4])
    expect(flatRows).toEqual([1, 2, 3, 4])
  })
})
