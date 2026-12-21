import { describe, expect, it } from 'vitest'
import * as tableCore from '../../../../src'
import {
  columnFacetingFeature,
  columnFilteringFeature,
  constructFilterFn,
  constructTable,
  createFacetedMinMaxValues,
  createFacetedRowModel,
  createFacetedUniqueValues,
  createFilteredRowModel,
  filterFn_equals,
  filterFn_greaterThan,
  filterFn_greaterThanOrEqualTo,
  filterFn_inNumberRange,
  filterFn_lessThan,
  filterFn_lessThanOrEqualTo,
  filterFns,
  globalFilteringFeature,
} from '../../../../src'
import { filterRows } from '../../../../src/features/column-filtering/filterRowsUtils'
import { testFeatures } from '../../../fixtures/features'
import type { FilterFn } from '../../../../src'

const allBuiltIns = {
  ...filterFns,
  greaterThan: filterFn_greaterThan,
  greaterThanOrEqualTo: filterFn_greaterThanOrEqualTo,
  lessThan: filterFn_lessThan,
  lessThanOrEqualTo: filterFn_lessThanOrEqualTo,
}

const features = testFeatures({
  columnFacetingFeature,
  columnFilteringFeature,
  globalFilteringFeature,
  facetedMinMaxValues: createFacetedMinMaxValues(),
  facetedRowModel: createFacetedRowModel(),
  facetedUniqueValues: createFacetedUniqueValues(),
  filteredRowModel: createFilteredRowModel(),
  filterFns: allBuiltIns,
})

describe('lazy columnFilters and columnFiltersMeta contracts', () => {
  it('shares flags and meta between tree clones and source rows regardless of access order, and isolates clones across refilters', () => {
    interface Node {
      id: string
      name: string
      children?: Array<Node>
    }
    const metaFn: FilterFn<any, any> = (row, columnId, value, addMeta) => {
      const text = String(row.getValue(columnId))
      addMeta?.({ len: text.length })
      return text.includes(value)
    }

    for (const filterFromLeafRows of [false, true]) {
      const table = constructTable({
        features: testFeatures({
          columnFilteringFeature,
          filteredRowModel: createFilteredRowModel(),
          filterFns: { meta: metaFn },
        }),
        data: [
          {
            id: 'p1',
            name: 'keep-p1',
            children: [{ id: 'c1', name: 'keep-c1' }],
          },
          {
            id: 'p2',
            name: 'keep-p2',
            children: [{ id: 'c2', name: 'keep-c2' }],
          },
        ] as Array<Node>,
        getRowId: (r) => r.id,
        getSubRows: (r) => r.children,
        filterFromLeafRows,
        columns: [{ id: 'name', accessorFn: (r) => r.name, filterFn: 'meta' }],
        initialState: { columnFilters: [{ id: 'name', value: 'keep' }] },
      })

      const model1 = table.getFilteredRowModel()
      const coreRows = table.getCoreRowModel().rows

      // Access clone FIRST on p1, core FIRST on p2
      const clone1 = model1.rows[0]!
      const clone1Flags = clone1.columnFilters
      const clone1Meta = clone1.columnFiltersMeta
      expect(coreRows[0]!.columnFilters).toBe(clone1Flags)
      expect(coreRows[0]!.columnFiltersMeta).toBe(clone1Meta)

      const core2Flags = coreRows[1]!.columnFilters
      const core2Meta = coreRows[1]!.columnFiltersMeta
      const clone2 = model1.rows[1]!
      expect(clone2.columnFilters).toBe(core2Flags)
      expect(clone2.columnFiltersMeta).toBe(core2Meta)

      // Refilter: core rows update, old clones keep pass 1 state
      table.setColumnFilters([{ id: 'name', value: 'p1' }])
      table.getFilteredRowModel()
      expect(coreRows[1]!.columnFilters.name).toBe(false)
      expect(clone2.columnFilters.name).toBe(true)
      expect(clone2.columnFilters).toBe(core2Flags)

      // Clear filters: core rows reset to empty, old clones still keep pass 1 state
      table.setColumnFilters([])
      table.getFilteredRowModel()
      expect(coreRows[0]!.columnFilters).toEqual({})
      expect(coreRows[0]!.columnFiltersMeta).toEqual({})
      expect(clone1.columnFilters.name).toBe(true)
      expect(clone1.columnFiltersMeta.name).toEqual({ len: 7 })
    }
  })

  it('supports 31, 32, and >32 simultaneous column filters and faceted exclusions', () => {
    for (const colCount of [31, 32, 36]) {
      const lastId = `c${colCount - 1}`
      const cols = Array.from({ length: colCount }, (_, i) => ({
        id: `c${i}`,
        accessorFn: (row: Record<string, number>) => row[`c${i}`],
        filterFn: 'equals' as const,
      }))
      const row0: Record<string, number> = {}
      const row1: Record<string, number> = {}
      for (let i = 0; i < colCount; i++) {
        row0[`c${i}`] = 1
        row1[`c${i}`] = i === colCount - 1 ? 2 : 1
      }

      const table = constructTable({
        features,
        data: [row0, row1],
        columns: cols,
        initialState: {
          columnFilters: Array.from({ length: colCount }, (_, i) => ({
            id: `c${i}`,
            value: 1,
          })),
        },
      })

      const filtered = table.getFilteredRowModel()
      expect(filtered.rows, `colCount=${colCount}`).toHaveLength(1)
      expect(filtered.rows[0]!.index).toBe(0)

      const coreRows = table.getCoreRowModel().rows
      expect(coreRows[1]!.columnFilters.c0).toBe(true)
      expect(coreRows[1]!.columnFilters[lastId]).toBe(false)

      // Faceted model for lastId excludes lastId's filter so both rows survive
      expect(table.getColumn(lastId)!.getFacetedRowModel().rows).toHaveLength(2)
      expect(table.getColumn('c0')!.getFacetedRowModel().rows).toHaveLength(1)
    }
  })

  it('records deferred addMeta even after columnFiltersMeta was already accessed', () => {
    const callbacks: Array<() => void> = []
    const fn: FilterFn<any, any> = (_row, _colId, _val, addMeta) => {
      callbacks.push(() => addMeta?.({ deferred: true }))
      return true
    }
    const table = constructTable({
      features: testFeatures({
        columnFilteringFeature,
        filteredRowModel: createFilteredRowModel(),
      }),
      data: [{ v: 'a' }, { v: 'b' }],
      columns: [{ id: 'v', accessorFn: (r) => r.v, filterFn: fn }],
      initialState: { columnFilters: [{ id: 'v', value: 'x' }] },
    })

    table.getFilteredRowModel()
    const row0 = table.getCoreRowModel().rows[0]!
    const metaBefore = row0.columnFiltersMeta
    expect(metaBefore).toEqual({})

    callbacks.forEach((cb) => cb())
    expect(metaBefore.v).toEqual({ deferred: true })
    expect(row0.columnFiltersMeta).toBe(metaBefore)
  })

  it('handles duplicate column ids in columnFilters in order', () => {
    const table = constructTable({
      features,
      data: [{ v: 'alpha' }, { v: 'beta' }],
      columns: [
        { id: 'v', accessorFn: (r) => r.v, filterFn: 'includesString' },
      ],
    })
    table.baseAtoms.columnFilters.set([
      { id: 'v', value: 'alpha' },
      { id: 'v', value: 'beta' },
    ])
    const model = table.getFilteredRowModel()
    expect(model.rows.map((r) => r.original.v)).toEqual(['beta'])
    expect(table.getCoreRowModel().rows[0]!.columnFilters.v).toBe(false)
    expect(table.getCoreRowModel().rows[1]!.columnFilters.v).toBe(true)
  })
})

describe('built-in matcher edge cases', () => {
  it('matches Unicode Kelvin sign and dotted capital I consistently across string filters', () => {
    const data = [
      { v: '\u0130stanbul' }, // İ -> i̇
      { v: '\u212aelvin' }, // K -> k
      { v: 'i\u0307stanbul' },
      { v: 'kelvin' },
      { v: 'alpha\u0130' },
      { v: NaN },
      { v: Infinity },
      { v: -Infinity },
      { v: 12345 },
      { v: true },
      { v: false },
    ]
    const make = (filterFn: any) =>
      constructTable({
        features,
        data,
        columns: [{ id: 'v', accessorFn: (r) => r.v, filterFn }],
      })

    const inc = make('includesString')
    for (const q of ['i', 'is', 'k', 'kel', 'an', 'inf', '-inf', 'tru', '23']) {
      inc.baseAtoms.columnFilters.set([{ id: 'v', value: q }])
      const expected = data
        .map((d, i) =>
          String(d.v).toLowerCase().includes(q.toLowerCase()) ? i : -1,
        )
        .filter((i) => i >= 0)
      expect(
        inc.getFilteredRowModel().rows.map((r) => r.index),
        q,
      ).toEqual(expected)
    }

    const sw = make('startsWith')
    for (const q of ['i', 'is', 'k', 'kel']) {
      sw.baseAtoms.columnFilters.set([{ id: 'v', value: q }])
      const expected = data
        .map((d, i) =>
          String(d.v).toLowerCase().startsWith(q.toLowerCase()) ? i : -1,
        )
        .filter((i) => i >= 0)
      expect(
        sw.getFilteredRowModel().rows.map((r) => r.index),
        q,
      ).toEqual(expected)
    }

    const ew = make('endsWith')
    for (const q of ['i', 'n', 'vin']) {
      ew.baseAtoms.columnFilters.set([{ id: 'v', value: q }])
      const expected = data
        .map((d, i) =>
          String(d.v).toLowerCase().endsWith(q.toLowerCase()) ? i : -1,
        )
        .filter((i) => i >= 0)
      expect(
        ew.getFilteredRowModel().rows.map((r) => r.index),
        q,
      ).toEqual(expected)
    }

    const eq = make('equalsString')
    for (const q of ['kelvin', 'istanbul', 'nan', 'infinity']) {
      eq.baseAtoms.columnFilters.set([{ id: 'v', value: q }])
      const expected = data
        .map((d, i) => (String(d.v).toLowerCase() === q ? i : -1))
        .filter((i) => i >= 0)
      expect(
        eq.getFilteredRowModel().rows.map((r) => r.index),
        q,
      ).toEqual(expected)
    }
  })

  it('handles inDateRange ISO edge cases including Feb 29 and invalid rollover dates', () => {
    const data = [
      { v: '2020-02-29T12:00:00.000Z' }, // leap day
      { v: '2021-02-29T12:00:00.000Z' }, // invalid -> rolls to Mar 1 2021
      { v: '2020-02-30T00:00:00.000Z' }, // invalid -> rolls to Mar 1 2020
      { v: '2020-06-15T00:00:00.000Z' },
      { v: '2020-13-01T00:00:00.000Z' }, // invalid month -> NaN
      { v: '' },
      { v: null },
      { v: new Date('2020-06-15T00:00:00.000Z') },
    ]
    const table = constructTable({
      features,
      data,
      columns: [{ id: 'v', accessorFn: (r) => r.v, filterFn: 'inDateRange' }],
    })
    table.setColumnFilters([
      {
        id: 'v',
        value: ['2020-02-28T00:00:00.000Z', '2020-07-01T00:00:00.000Z'],
      },
    ])
    expect(table.getFilteredRowModel().rows.map((r) => r.index)).toEqual([
      0, 2, 3, 7,
    ])
  })

  it('excludes NaN when arrHas uses Set fast path (>= 4 values)', () => {
    const data = [{ v: 1 }, { v: NaN }, { v: 0 }, { v: -0 }, { v: undefined }]
    const table = constructTable({
      features,
      data,
      columns: [{ id: 'v', accessorFn: (r) => r.v, filterFn: 'arrHas' }],
    })
    table.setColumnFilters([{ id: 'v', value: [1, 2, 3, NaN, -0] }])
    expect(table.getFilteredRowModel().rows.map((r) => r.index)).toEqual([
      0, 2, 3,
    ])
  })

  it('honors runtime replacement of parts on a constructFilterFn', () => {
    const custom = constructFilterFn({
      filter: (d, f) => d === f,
      resolveDataValue: (v) => String(v).toLowerCase(),
      resolveFilterValue: (v) => String(v).toLowerCase(),
    })
    const table = constructTable({
      features,
      data: [{ v: 'Alpha' }, { v: 'Beta' }],
      columns: [{ id: 'v', accessorFn: (r) => r.v, filterFn: custom }],
    })
    table.setColumnFilters([{ id: 'v', value: 'ALPHA' }])
    expect(table.getFilteredRowModel().rows.map((r) => r.original.v)).toEqual([
      'Alpha',
    ])

    custom.filter = (d, f) => d !== f
    table.setColumnFilters([])
    table.setColumnFilters([{ id: 'v', value: 'ALPHA' }])
    expect(table.getFilteredRowModel().rows.map((r) => r.original.v)).toEqual([
      'Beta',
    ])
  })

  it('honors row.getUniqueValues override and _uniqueValuesCache in createFacetedUniqueValues', () => {
    const table = constructTable({
      features,
      data: [{ v: 'a' }, { v: 'b' }, { v: 'c' }],
      columns: [{ id: 'v', accessorFn: (r) => r.v }],
    })
    const rows = table.getCoreRowModel().rows
    rows[0]!._uniqueValuesCache.v = ['cached-a', 'cached-a2']
    rows[1]!.getUniqueValues = (() => ['override-b']) as any

    expect(table.getColumn('v')!.getFacetedUniqueValues()).toEqual(
      new Map([
        ['cached-a', 1],
        ['cached-a2', 1],
        ['override-b', 1],
        ['c', 1],
      ]),
    )
  })

  it('does not leak internal filter compiler symbols on the public package barrel', () => {
    const exported = Object.keys(tableCore)
    expect(exported.some((k) => k.startsWith('FILTER_TAG_'))).toBe(false)
    expect(exported).not.toContain('builtInFilterFns')
    expect(exported).not.toContain('createdFilterFns')
  })

  it('handles fractional ISO date range bounds accurately', () => {
    const table = constructTable({
      features,
      data: [
        { v: '1970-01-01T00:00:00.000Z' },
        { v: '1970-01-01T00:00:00.001Z' },
        { v: '1970-01-01T00:00:00.002Z' },
        { v: '1970-01-01T00:00:00.010Z' },
        { v: '1970-01-01T00:00:00.011Z' },
      ],
      columns: [{ id: 'v', accessorFn: (r) => r.v, filterFn: 'inDateRange' }],
    })
    table.setColumnFilters([{ id: 'v', value: [1.5, 10.4] }])
    expect(table.getFilteredRowModel().rows.map((r) => r.index)).toEqual([2, 3])
  })

  it('handles very long ASCII search strings without RegExp SyntaxError', () => {
    const huge = 'a'.repeat(100_000)
    const table = constructTable({
      features,
      data: [{ v: huge }, { v: 'short' }],
      columns: [
        { id: 'v', accessorFn: (r) => r.v, filterFn: 'includesString' },
      ],
    })
    table.setColumnFilters([{ id: 'v', value: huge }])
    expect(table.getFilteredRowModel().rows.map((r) => r.index)).toEqual([0])
  })

  it('supports 20-29 simultaneous column filters using sparse-safe Map storage', () => {
    const colCount = 24
    const cols = Array.from({ length: colCount }, (_, i) => ({
      id: `c${i}`,
      accessorFn: (row: Record<string, number>) => row[`c${i}`],
      filterFn: 'equals' as const,
    }))
    const row0: Record<string, number> = {}
    const row1: Record<string, number> = {}
    for (let i = 0; i < colCount; i++) {
      row0[`c${i}`] = 1
      row1[`c${i}`] = i === 23 ? 2 : 1
    }
    const table = constructTable({
      features,
      data: [row0, row1],
      columns: cols,
      initialState: {
        columnFilters: Array.from({ length: colCount }, (_, i) => ({
          id: `c${i}`,
          value: 1,
        })),
      },
    })
    expect(table.getFilteredRowModel().rows.map((r) => r.index)).toEqual([0])
    expect(table.getCoreRowModel().rows[1]!.columnFilters.c23).toBe(false)
    expect(table.getColumn('c23')!.getFacetedRowModel().rows).toHaveLength(2)
  })

  it('supports iterables and custom array iterators in filterFn_inNumberRange.filter', () => {
    const fn = filterFn_inNumberRange.filter as (
      dataValue: any,
      filterValue: any,
    ) => boolean
    expect(fn(5, new Set([1, 10]))).toBe(true)
    expect(fn(11, new Set([1, 10]))).toBe(false)
    const customArr: any = [5, 10]
    customArr[Symbol.iterator] = function* () {
      yield 0
      yield 2
    }
    expect(fn(1, customArr)).toBe(true)
    expect(fn(7, customArr)).toBe(false)
    expect(() => fn(5, { 0: 1, 1: 10 })).toThrow(TypeError)
  })

  it('handles nested table filtering mutating an outer row mid-pass', () => {
    let outerRowRef: any
    const innerTable = constructTable({
      features: testFeatures({
        columnFilteringFeature,
        filteredRowModel: createFilteredRowModel(),
      }),
      data: [{ x: 1 }],
      columns: [
        {
          id: 'x',
          accessorFn: (r) => r.x,
          filterFn: () => {
            outerRowRef.columnFilters.a = false
            return true
          },
        },
      ],
      initialState: { columnFilters: [{ id: 'x', value: 1 }] },
    })

    const outerTable = constructTable({
      features: testFeatures({
        columnFilteringFeature,
        filteredRowModel: createFilteredRowModel(),
        filterFns: { equals: filterFn_equals },
      }),
      data: [{ a: 1, b: 1 }],
      columns: [
        { id: 'a', accessorFn: (r) => r.a, filterFn: 'equals' },
        {
          id: 'b',
          accessorFn: (r) => r.b,
          filterFn: (row) => {
            outerRowRef = row
            innerTable.getFilteredRowModel()
            return true
          },
        },
      ],
      initialState: {
        columnFilters: [
          { id: 'a', value: 1 },
          { id: 'b', value: 1 },
        ],
      },
    })

    expect(outerTable.getFilteredRowModel().rows).toHaveLength(0)
    expect(outerTable.getCoreRowModel().rows[0]!.columnFilters.a).toBe(false)
  })

  it('handles arrHas filter array mutated by a custom filter in a mixed pass', () => {
    const allowed = ['a', 'b', 'c', 'd']
    const table = constructTable({
      features,
      data: [{ k: 1, v: 'late' }],
      columns: [
        {
          id: 'k',
          accessorFn: (r) => r.k,
          filterFn: () => {
            allowed.push('late')
            return true
          },
        },
        { id: 'v', accessorFn: (r) => r.v, filterFn: 'arrHas' },
      ],
    })
    table.setColumnFilters([
      { id: 'k', value: 1 },
      { id: 'v', value: allowed },
    ])
    expect(table.getFilteredRowModel().rows).toHaveLength(1)
  })

  it('honors runtime replacement of built-in filter part during a single-column pass', () => {
    const origFilter = filterFn_equals.filter
    let calls = 0
    try {
      const table = constructTable({
        features,
        data: [{ v: 1 }, { v: 1 }],
        columns: [
          {
            id: 'v',
            accessorFn: (r) => {
              calls++
              if (calls === 2) {
                filterFn_equals.filter = () => false
              }
              return r.v
            },
            filterFn: 'equals',
          },
        ],
        initialState: { columnFilters: [{ id: 'v', value: 1 }] },
      })
      expect(table.getFilteredRowModel().rows.map((r) => r.index)).toEqual([0])
    } finally {
      filterFn_equals.filter = origFilter
    }
  })

  it('supports direct filterRows without columnFilteringFeature registered', () => {
    interface Item {
      id: string
      children?: Array<Item>
    }
    const table = constructTable({
      features: testFeatures({}),
      data: [{ id: 'p', children: [{ id: 'c' }] }] as Array<Item>,
      getRowId: (r) => r.id,
      getSubRows: (r) => r.children,
      columns: [{ id: 'id', accessorFn: (r) => r.id }],
    })
    ;(table.options as any).filterFromLeafRows = true
    const res = filterRows(
      table.getCoreRowModel().rows,
      (row) => row.id === 'c',
      table as any,
    )
    expect(res.rows).toHaveLength(1)
    expect(res.rows[0]!.subRows).toHaveLength(1)
  })

  it('handles BigInt and undefined consistently in greaterThan', () => {
    const table = constructTable({
      features,
      data: [{ v: 10n }, { v: undefined }, { v: -10 }],
      columns: [{ id: 'v', accessorFn: (r) => r.v, filterFn: 'greaterThan' }],
    })
    table.setColumnFilters([{ id: 'v', value: -5 }])
    expect(table.getFilteredRowModel().rows.map((r) => r.index)).toEqual([0, 1])
  })

  it('ignores inherited properties on a null-prototype-backed _valuesCache', () => {
    const proto = Object.create(null)
    proto.v = 'inherited'
    const table = constructTable({
      features,
      data: [{ v: 'own-match' }, { v: 'other' }],
      columns: [{ id: 'v', accessorFn: (r) => r.v, filterFn: 'equals' }],
      initialState: { columnFilters: [{ id: 'v', value: 'own-match' }] },
    })
    for (const row of table.getCoreRowModel().rows) {
      row._valuesCache = Object.create(proto)
    }
    expect(table.getFilteredRowModel().rows.map((r) => r.index)).toEqual([0])
    expect(table.getCoreRowModel().rows[0]!._valuesCache.v).toBe('own-match')
  })

  it('invokes a getter-backed row.getValue once per row in multi-column passes', () => {
    let getterReads = 0
    const table = constructTable({
      features,
      data: [{ a: 1, b: 2 }],
      columns: [
        { id: 'a', accessorFn: (r) => r.a, filterFn: 'equals' },
        { id: 'b', accessorFn: (r) => r.b, filterFn: 'equals' },
      ],
      initialState: {
        columnFilters: [
          { id: 'a', value: 1 },
          { id: 'b', value: 2 },
        ],
      },
    })
    const row = table.getCoreRowModel().rows[0]!
    const origGetValue = row.getValue
    Object.defineProperty(row, 'getValue', {
      configurable: true,
      get() {
        getterReads++
        return (id: string) => origGetValue.call(row, id)
      },
    })
    expect(table.getFilteredRowModel().rows).toHaveLength(1)
    expect(getterReads).toBe(2)
  })

  it('supports 29 simultaneous column filters at the bitmask boundary', () => {
    const cols = Array.from({ length: 29 }, (_, i) => ({
      id: `c${i}`,
      accessorFn: (r: Record<string, number>) => r[`c${i}`],
      filterFn: 'equals' as const,
    }))
    const passRow = Object.fromEntries(cols.map((c) => [c.id, 1]))
    const failRow = { ...passRow, c28: 0 }
    const table = constructTable({
      features,
      data: [passRow, failRow],
      columns: cols,
      initialState: {
        columnFilters: cols.map((c) => ({ id: c.id, value: 1 })),
      },
    })
    expect(table.getFilteredRowModel().rows.map((r) => r.index)).toEqual([0])
    expect(table.getCoreRowModel().rows[1]!.columnFilters.c28).toBe(false)
    expect(table.getCoreRowModel().rows[0]!.columnFilters.c28).toBe(true)
  })
})
