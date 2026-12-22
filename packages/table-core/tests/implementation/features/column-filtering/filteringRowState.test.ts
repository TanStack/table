import { describe, expect, it } from 'vitest'
import {
  columnFacetingFeature,
  columnFilteringFeature,
  constructFilterFn,
  constructTable,
  createFacetedRowModel,
  createFacetedUniqueValues,
  createFilteredRowModel,
  createSortedRowModel,
  filterFn_equals,
  filterFns,
  globalFilteringFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFns,
} from '../../../../src'
import { testFeatures } from '../../../fixtures/features'

// Rows, flags, meta and filter functions stay live while a filter pass runs
// and after it ends. User code can read, replace or copy any of them.

interface Item {
  id?: string
  a?: any
  b?: any
  children?: Array<Item>
}

function makeTable(
  data: Array<Item>,
  { features, columns, ...options }: Record<string, any> = {},
): any {
  return constructTable<any, any>({
    features: testFeatures({
      columnFacetingFeature,
      columnFilteringFeature,
      globalFilteringFeature,
      rowSelectionFeature,
      rowSortingFeature,
      facetedRowModel: createFacetedRowModel(),
      facetedUniqueValues: createFacetedUniqueValues(),
      filteredRowModel: createFilteredRowModel(),
      sortedRowModel: createSortedRowModel(),
      filterFns,
      sortFns,
      ...features,
    }),
    data,
    columns: columns ?? [
      { id: 'a', accessorKey: 'a', filterFn: 'equals' },
      { id: 'b', accessorKey: 'b', filterFn: 'equals' },
    ],
    getSubRows: (item: Item) => item.children,
    ...options,
  } as any)
}

const column = (id: string, filterFn: any = 'equals', extra = {}) => ({
  id,
  accessorKey: id,
  filterFn,
  ...extra,
})
const ids = (rows: Array<any>) => rows.map((row) => row.id)
const flags = (row: any) => ({ ...row.columnFilters })
const meta = (row: any) => ({ ...row.columnFiltersMeta })
const coreRows = (table: any): Array<any> => table.getCoreRowModel().flatRows
const filteredIds = (table: any) => ids(table.getFilteredRowModel().rows)
const copyRow = (row: any) =>
  Object.assign(Object.create(Object.getPrototypeOf(row)), row)

describe('constructed filter fn parts', () => {
  it('calls filter and resolveDataValue as methods of the filter fn', () => {
    const fn: any = constructFilterFn<any, any>({
      resolveDataValue(this: any, value: number) {
        return value + this.offset
      },
      filter(this: any, value: number, min: number) {
        return value >= min + this.bias
      },
    } as any)
    fn.offset = 10
    fn.bias = 5
    const table = makeTable([{ a: 1 }, { a: 10 }], {
      columns: [column('a', fn)],
    })
    table.setColumnFilters([{ id: 'a', value: 10 }])
    expect(filteredIds(table)).toEqual(['1'])
  })

  it('uses a part that is replaced while rows are being filtered', () => {
    const fn: any = constructFilterFn<any, any>({
      filter: () => {
        fn.filter = () => false
        return true
      },
    })
    const table = makeTable([{ a: 1 }, { a: 1 }, { a: 1 }], {
      columns: [column('a', fn)],
    })
    table.setColumnFilters([{ id: 'a', value: 1 }])
    expect(filteredIds(table)).toEqual(['0'])
  })
})

describe('row values during a filter pass', () => {
  const run = (first: (row: any) => void) => {
    const table = makeTable([{ a: 1, b: 1 }], {
      columns: [
        column('a', (row: any) => {
          first(row)
          return true
        }),
        column('b', filterFn_equals),
      ],
    })
    table.setColumnFilters([
      { id: 'a', value: 1 },
      { id: 'b', value: 9 },
    ])
    return filteredIds(table)
  }

  it('uses a part that an accessor replaces when values are cached', () => {
    const original = filterFn_equals.filter
    const table = makeTable([{ a: 1, b: 1 }], {
      columns: [
        {
          id: 'a',
          accessorFn: (item: Item) => {
            ;(filterFn_equals as any).filter = () => false
            return item.a
          },
          filterFn: 'includesString',
        },
        column('b'),
      ],
    })
    coreRows(table)[0].getValue('b')
    table.setColumnFilters([
      { id: 'a', value: '1' },
      { id: 'b', value: 1 },
    ])
    try {
      expect(filteredIds(table)).toEqual([])
    } finally {
      ;(filterFn_equals as any).filter = original
    }
  })

  it('honors getValue replaced by an earlier filter', () => {
    expect(run((row) => (row.getValue = () => 9))).toEqual(['0'])
  })

  it('honors a value cache replaced by an earlier filter', () => {
    expect(run((row) => (row._valuesCache = { b: 9 }))).toEqual(['0'])
  })
})

describe('flags during a filter pass', () => {
  const filterBoth = (
    data: Array<Item>,
    fnA: (row: any) => boolean,
    fnB: (row: any) => boolean,
  ) => {
    const table = makeTable(data, {
      columns: [column('a', fnA), column('b', fnB)],
    })
    table.setColumnFilters([
      { id: 'a', value: 1 },
      { id: 'b', value: 1 },
    ])
    return table
  }

  it('shows only the flags of filters that already ran', () => {
    const seen: Array<Array<string>> = []
    const record = (row: any) => {
      seen.push(Object.keys(row.columnFilters))
      return true
    }
    const table = filterBoth([{ a: 1 }, { a: 2 }], record, record)
    table.getFilteredRowModel()
    expect(seen).toEqual([[], ['a'], [], ['a']])
  })

  it('honors a flag that a later filter changes', () => {
    const table = filterBoth(
      [{ a: 1 }, { a: 2 }],
      () => true,
      (row) => {
        if (row.id === '0') row.columnFilters.a = false
        return true
      },
    )
    expect(filteredIds(table)).toEqual(['1'])
    expect(flags(coreRows(table)[0])).toEqual({ a: false, b: true })
  })

  it('honors a flag changed on a row that was already filtered', () => {
    const table = makeTable([{ a: 1 }, { a: 2 }], {
      columns: [
        column('a', (row: any) => {
          if (row.id === '1') coreRows(table)[0].columnFilters.a = true
          return row.id === '1'
        }),
      ],
    })
    table.setColumnFilters([{ id: 'a', value: 1 }])
    expect(filteredIds(table)).toEqual(['0', '1'])
  })

  it('ignores the result of a filter that replaces the dictionary', () => {
    const replacement: Record<string, boolean> = { a: true }
    const table = filterBoth(
      [{ a: 1 }, { a: 1 }],
      (row) => {
        if (row.id === '0') row.columnFilters = replacement
        return false
      },
      () => true,
    )
    expect(filteredIds(table)).toEqual(['0'])
    expect(coreRows(table)[0].columnFilters).toBe(replacement)
    expect(replacement).toEqual({ a: true, b: true })
    expect(flags(coreRows(table)[1])).toEqual({ a: false, b: true })
  })

  it.each([
    [
      'wraps',
      (row: any) => (row.columnFilters = new Proxy(row.columnFilters, {})),
    ],
    [
      'swaps and restores',
      (row: any) => {
        const original = row.columnFilters
        row.columnFilters = {}
        row.columnFilters = original
      },
    ],
  ])('keeps the result of a filter that %s the dictionary', (_name, change) => {
    const table = filterBoth(
      [{ a: 1 }],
      (row) => {
        change(row)
        return false
      },
      () => true,
    )
    expect(filteredIds(table)).toEqual([])
    expect(flags(coreRows(table)[0])).toEqual({ a: false, b: true })
  })

  it('facets a row that a filter threw on by the flags it already has', () => {
    let fail = true
    const table = filterBoth(
      [{ a: 1, b: 1 }],
      () => {
        if (fail) throw new Error('once')
        return true
      },
      () => true,
    )
    expect(() => table.getFilteredRowModel()).toThrow('once')
    fail = false
    expect(ids(table.getColumn('a').getFacetedRowModel().rows)).toEqual(['0'])
  })

  it('hides the previous flags from an accessor that reads its own row', () => {
    const table = makeTable([{ a: 'keep' }], {
      columns: [
        {
          id: 'a',
          accessorFn: (item: Item, index: number) =>
            coreRows(table)[index].columnFilters.a === undefined
              ? item.a
              : 'stale',
          filterFn: 'includesString',
        },
      ],
    })
    table.setColumnFilters([{ id: 'a', value: 'keep' }])
    expect(filteredIds(table)).toEqual(['0'])
    coreRows(table)[0]._valuesCache = {}
    table.setColumnFilters([{ id: 'a', value: 'kee' }])
    expect(filteredIds(table)).toEqual(['0'])
  })

  it('releases the filtered rows when filters are cleared', () => {
    const table = makeTable([{ a: 1 }, { a: 2 }])
    table.setColumnFilters([{ id: 'a', value: 1 }])
    table.getFilteredRowModel()
    expect(table._filteredClean).toBeDefined()
    table.setColumnFilters([])
    table.getFilteredRowModel()
    expect(table._filteredClean).toBeUndefined()
  })

  it('reads flags and meta through a deep proxy without sharing them', () => {
    // Vue `ref(row)` and the Alpine adapter wrap every nested object
    const deepProxy = (value: any): any =>
      typeof value === 'object' && value !== null
        ? new Proxy(value, {
            get: (target, key, receiver) =>
              deepProxy(Reflect.get(target, key, receiver)),
          })
        : value
    const withMeta = (_row: any, _id: string, _value: any, addMeta: any) => {
      addMeta({ rank: 7 })
      return true
    }
    const [row, other] = [1, 2].map(() => {
      const table = makeTable([{ a: 1 }], { columns: [column('a', withMeta)] })
      table.setColumnFilters([{ id: 'a', value: 1 }])
      table.getFilteredRowModel()
      return coreRows(table)[0]
    })
    const proxied = deepProxy(row)
    expect(proxied.columnFiltersMeta.a.rank).toBe(7)
    expect(proxied.columnFilters.a).toBe(true)
    proxied.columnFilters.b = false
    expect(flags(row)).toEqual({ a: true, b: false })
    expect(flags(other)).toEqual({ a: true })
    expect(meta(other)).toEqual({ a: { rank: 7 } })
  })

  it('shows the previous flags on rows the pass has not reached', () => {
    const seen: Array<unknown> = []
    const table = makeTable([{ a: 1 }, { a: 1 }], {
      columns: [
        column('a', (row: any, _id: string, value: number) => {
          if (row.id === '0') seen.push(flags(coreRows(table)[1]))
          return value === 1
        }),
      ],
    })
    table.setColumnFilters([{ id: 'a', value: 1 }])
    table.getFilteredRowModel()
    table.setColumnFilters([{ id: 'a', value: 2 }])
    table.getFilteredRowModel()
    expect(seen).toEqual([{}, { a: true }])
  })

  it('leaves later rows untouched when a filter throws', () => {
    const table = makeTable([{ a: 1 }, { a: 1 }, { a: 1 }], {
      columns: [
        column('a', (row: any, _id: string, value: number) => {
          if (value === 2 && row.id === '1') throw new Error('filter failed')
          return value === 1
        }),
      ],
    })
    table.setColumnFilters([{ id: 'a', value: 1 }])
    table.getFilteredRowModel()
    table.setColumnFilters([{ id: 'a', value: 2 }])
    expect(() => table.getFilteredRowModel()).toThrow('filter failed')
    expect(coreRows(table).map(flags)).toEqual([{ a: false }, {}, { a: true }])
  })

  it('reads and writes the outer row from a filter pass on another table', () => {
    let outerRow: any
    const seen: Array<unknown> = []
    const inner = makeTable([{ a: 1 }], {
      columns: [
        column('a', () => {
          seen.push(flags(outerRow))
          outerRow.columnFilters.a = false
          return true
        }),
      ],
    })
    inner.setColumnFilters([{ id: 'a', value: 1 }])
    const outer = filterBoth(
      [{ a: 1 }],
      () => true,
      (row) => {
        outerRow = row
        return inner.getFilteredRowModel().rows.length > 0
      },
    )
    expect(filteredIds(outer)).toEqual([])
    expect(seen).toEqual([{ a: true }])
    expect(flags(coreRows(outer)[0])).toEqual({ a: false, b: true })
  })
})

describe('filter meta', () => {
  const withMeta = (fn: (row: any, addMeta: any) => void) => {
    const table = makeTable([{ a: 1 }], {
      columns: [
        column('a', (row: any, _id: string, _value: any, addMeta: any) => {
          fn(row, addMeta)
          return true
        }),
      ],
    })
    table.setColumnFilters([{ id: 'a', value: 1 }])
    return table
  }

  it('adds meta to a dictionary assigned during the pass', () => {
    const mine = {}
    const table = withMeta((row, addMeta) => {
      row.columnFiltersMeta = mine
      addMeta({ rank: 5 })
    })
    table.getFilteredRowModel()
    expect(coreRows(table)[0].columnFiltersMeta).toBe(mine)
    expect(mine).toEqual({ a: { rank: 5 } })
  })

  it('creates a dictionary when a filter cleared the meta first', () => {
    const table = withMeta((row, addMeta) => {
      row.columnFiltersMeta = null
      addMeta({ rank: 5 })
    })
    table.getFilteredRowModel()
    expect(meta(coreRows(table)[0])).toEqual({ a: { rank: 5 } })
  })

  it('writes meta added after a refilter to the current pass', () => {
    const saved: Array<any> = []
    const table = withMeta((_row, addMeta) => saved.push(addMeta))
    table.getFilteredRowModel()
    const before = coreRows(table)[0].columnFiltersMeta
    table.setColumnFilters([{ id: 'a', value: 2 }])
    table.getFilteredRowModel()
    saved[0]({ rank: 1 })
    expect(meta(coreRows(table)[0])).toEqual({ a: { rank: 1 } })
    expect({ ...before }).toEqual({})
  })

  it('keeps assigned empty values', () => {
    const table = withMeta(() => {})
    table.getFilteredRowModel()
    const row = coreRows(table)[0]
    row.columnFilters = undefined
    row.columnFiltersMeta = null
    expect(row.columnFilters).toBeUndefined()
    expect(row.columnFiltersMeta).toBeNull()
  })
})

describe('copied and replaced rows', () => {
  const metaFn = (row: any, id: string, value: any, addMeta: any) => {
    addMeta({ value })
    return row.getValue(id) === value
  }
  const columns = [column('a', metaFn), column('b')]

  it.each([false, true])(
    'keeps flags and meta on a copy of a row (sub rows: %s)',
    (nested) => {
      const data = nested
        ? [{ a: 1, children: [{ a: 1 }] }, { a: 2 }]
        : [{ a: 1 }, { a: 2 }]
      const table = makeTable(data, {
        columns,
        ...(nested ? {} : { getSubRows: undefined }),
      })
      table.setColumnFilters([{ id: 'a', value: 1 }])
      table.getFilteredRowModel()
      const copies = table.getCoreRowModel().rows.map(copyRow)
      expect(copies.map(flags)).toEqual([{ a: true }, { a: false }])
      table.setColumnFilters([{ id: 'a', value: 2 }])
      table.getFilteredRowModel()
      expect(copies.map(flags)).toEqual([{ a: true }, { a: false }])
      expect(copies.map(meta)).toEqual([
        { a: { value: 1 } },
        { a: { value: 1 } },
      ])
    },
  )

  it('keeps flags on rows copied by sorting and selection', () => {
    const table = makeTable(
      [
        {
          a: 1,
          children: [
            { a: 1, b: 1 },
            { a: 1, b: 2 },
          ],
        },
      ],
      { columns, maxLeafRowFilterDepth: 0 },
    )
    table.setColumnFilters([{ id: 'a', value: 1 }])
    table.setSorting([{ id: 'b', desc: true }])
    table.setRowSelection({ 0: true, '0.0': true })
    const sorted = table.getSortedRowModel().rows[0]
    expect(ids(sorted.subRows)).toEqual(['0.1', '0.0'])
    expect(flags(sorted)).toEqual({ a: true })
    expect(meta(sorted)).toEqual({ a: { value: 1 } })
    expect(flags(table.getSelectedRowModel().rows[0])).toEqual({ a: true })
    expect(flags(table.getFilteredSelectedRowModel().rows[0])).toEqual({
      a: true,
    })
  })

  it('keeps flags and meta on rows whose data was replaced', () => {
    const table = makeTable([{ a: 1 }], { columns })
    table.setColumnFilters([{ id: 'a', value: 1 }])
    table.getFilteredRowModel()
    const old = coreRows(table)[0]
    table.setOptions((prev: any) => ({ ...prev, data: [{ a: 2 }] }))
    expect(filteredIds(table)).toEqual([])
    expect(coreRows(table)[0]).not.toBe(old)
    expect(flags(old)).toEqual({ a: true })
    expect(meta(old)).toEqual({ a: { value: 1 } })
  })

  it('serializes a kept row without rows the filter dropped', () => {
    const table = makeTable([
      { a: 1, children: [{ a: 1 }] },
      { a: 2, b: 'dropped-marker', children: [{ a: 2 }] },
    ])
    table.setColumnFilters([{ id: 'a', value: 1 }])
    const [row] = table.getFilteredRowModel().rows
    expect(JSON.stringify(row)).not.toContain('dropped-marker')
  })
})

describe('custom pre-filtered row models', () => {
  it('follows rows order when flatRows is ordered differently', () => {
    const table = makeTable([{ a: 1 }, { a: 0 }, { a: 1 }])
    const { rows, flatRows, rowsById } = table.getCoreRowModel()
    table.getPreFilteredRowModel = () => ({
      rows: [rows[0], rows[2], rows[1]],
      flatRows,
      rowsById,
    })
    table.setColumnFilters([{ id: 'a', value: 1 }])
    const model = table.getFilteredRowModel()
    expect(ids(model.rows)).toEqual(['0', '2'])
    expect(ids(model.flatRows)).toEqual(['0', '2'])

    table.getPreFilteredRowModel = () => ({
      rows: [rows[2], rows[1], rows[0]],
      flatRows,
      rowsById,
    })
    table.setColumnFilters([{ id: 'a', value: 1 }])
    expect(filteredIds(table)).toEqual(['2', '0'])
  })

  it.each([
    ['old row last', 1],
    ['old row first', 0],
  ])('flags old and new rows in one model (%s)', (_name, oldIndex) => {
    const table = makeTable([{ a: 1 }, { a: 2 }], { getSubRows: undefined })
    table.setColumnFilters([{ id: 'a', value: 1 }])
    table.getFilteredRowModel()
    const old = coreRows(table)[0]
    table.setOptions((prev: any) => ({ ...prev, data: [{ a: 10 }, { a: 20 }] }))
    const fresh = coreRows(table)[0]
    const rows = oldIndex ? [fresh, old] : [old, fresh]
    table.getPreFilteredRowModel = () => ({
      rows,
      flatRows: rows,
      rowsById: {},
    })
    table.setColumnFilters([{ id: 'a', value: 10 }])
    expect(table.getFilteredRowModel().rows).toEqual([fresh])
    expect(flags(old)).toEqual({ a: false })
    expect(flags(fresh)).toEqual({ a: true })
  })
})

describe('leaf-first results', () => {
  const data = [
    { a: 0, children: [{ a: 1, children: [{ a: 1 }] }, { a: 2 }] },
    { a: 2 },
    { a: 1 },
  ]

  it('returns clones that keep their flags after a refilter', () => {
    const table = makeTable(data, { filterFromLeafRows: true })
    table.setColumnFilters([{ id: 'a', value: 1 }])
    const { flatRows } = table.getFilteredRowModel()
    expect(ids(flatRows)).toEqual(['0', '0.0', '0.0.0', '2'])
    for (const row of flatRows) {
      expect(coreRows(table)).not.toContain(row)
    }
    table.setColumnFilters([{ id: 'a', value: 5 }])
    table.getFilteredRowModel()
    expect(flatRows.map(flags)).toEqual([
      { a: false },
      { a: true },
      { a: true },
      { a: true },
    ])
  })

  it.each([false, true])(
    'gives clones their own value cache (filterFromLeafRows: %s)',
    (filterFromLeafRows) => {
      const table = makeTable([{ a: 1, children: [{ a: 1 }] }], {
        filterFromLeafRows,
      })
      table.setColumnFilters([{ id: 'a', value: 1 }])
      const clone = table.getFilteredRowModel().rows[0]
      const [source] = table.getCoreRowModel().rows
      expect(clone).not.toBe(source)
      clone._valuesCache.a = 42
      expect(source.getValue('a')).toBe(1)
    },
  )

  it('runs the row init hook of other features on every clone', () => {
    const table = makeTable(data, {
      filterFromLeafRows: true,
      features: {
        markerFeature: {
          initRowInstanceData: (row: any) => {
            row.marker = { id: row.id, children: row.subRows.length }
          },
        },
      },
    })
    table.setColumnFilters([{ id: 'a', value: 1 }])
    const { flatRows } = table.getFilteredRowModel()
    const sources = new Set(coreRows(table).map((row) => row.marker))
    expect(sources.size).toBe(6)
    for (const row of flatRows) {
      expect(row.marker).toEqual({ id: row.id, children: 0 })
      expect(sources.has(row.marker)).toBe(false)
    }
  })
})

describe('faceting from flags', () => {
  it('uses flags changed after filtering', () => {
    const table = makeTable([
      { a: 1, b: 1 },
      { a: 1, b: 2 },
    ])
    table.setColumnFilters([{ id: 'a', value: 1 }])
    table.getFilteredRowModel()
    coreRows(table)[0].columnFilters.a = false
    const faceted = (id: string) =>
      ids(table.getColumn(id).getFacetedRowModel().rows)
    expect(faceted('b')).toEqual(['1'])
    expect(faceted('a')).toEqual(['0', '1'])
  })

  it.each([false, true])(
    'uses flags assigned with manual filtering (filterFromLeafRows: %s)',
    (filterFromLeafRows) => {
      const table = makeTable(
        [
          { a: 1, children: [{ a: 1 }] },
          { a: 2, children: [{ a: 2 }] },
        ],
        { filterFromLeafRows, manualFiltering: true },
      )
      table.setColumnFilters([
        { id: 'a', value: 1 },
        { id: 'b', value: 1 },
      ])
      for (const row of coreRows(table)) {
        row.columnFilters = { a: row.original.a === 1, b: false }
        row.columnFiltersMeta = { a: { rank: row.original.a } }
      }
      const { flatRows } = table.getColumn('b').getFacetedRowModel()
      expect(ids(flatRows)).toEqual(['0', '0.0'])
      expect(flatRows.map(meta)).toEqual([
        { a: { rank: 1 } },
        { a: { rank: 1 } },
      ])
    },
  )

  it('counts unique values through row.getUniqueValues', () => {
    const table = makeTable([{ a: 1 }, { a: 2 }])
    table.setColumnFilters([{ id: 'b', value: undefined }])
    for (const row of coreRows(table)) row.getUniqueValues = () => ['shared']
    expect([...table.getColumn('a').getFacetedUniqueValues()]).toEqual([
      ['shared', 2],
    ])
  })
})

describe('filter values and ids', () => {
  it('keeps a column named __global__ apart from the global filter', () => {
    const table = makeTable([{ a: 'x' }, { a: 'y' }], {
      columns: [
        {
          id: '__global__',
          accessorKey: 'a',
          filterFn: () => true,
          enableGlobalFilter: false,
        },
        column('b', 'equals', { enableGlobalFilter: true }),
      ],
      getColumnCanGlobalFilter: () => true,
      globalFilterFn: () => false,
    })
    table.setColumnFilters([{ id: '__global__', value: 1 }])
    table.setGlobalFilter('zzz')
    // Both filters share one flag, and a failed global search leaves a flag
    // that is already true in place
    expect(filteredIds(table)).toEqual(['0', '1'])
    expect(coreRows(table).map(flags)).toEqual([
      { __global__: true },
      { __global__: true },
    ])
  })

  it('writes flags for a global filter without column filtering', () => {
    const table: any = constructTable<any, any>({
      features: testFeatures({
        globalFilteringFeature,
        filteredRowModel: createFilteredRowModel(),
        filterFns,
      } as any),
      data: [{ a: 'x' }, { a: 'y' }],
      columns: [column('a')] as any,
      globalFilterFn: 'includesString',
      getColumnCanGlobalFilter: () => true,
    } as any)
    table.setGlobalFilter('x')
    expect(filteredIds(table)).toEqual(['0'])
    expect(coreRows(table).map(flags)).toEqual([
      { __global__: true },
      { __global__: false },
    ])
  })
})
