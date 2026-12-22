import { describe, expect, it } from 'vitest'
import {
  columnFacetingFeature,
  columnFilteringFeature,
  constructFilterFn,
  constructTable,
  createFacetedRowModel,
  createFacetedUniqueValues,
  createFilteredRowModel,
  filterFns,
  globalFilteringFeature,
} from '../../../../src'
import { testFeatures } from '../../../fixtures/features'
import type { ColumnFiltersState, FilterFn } from '../../../../src'

// Filters seeded random trees with random filter states and compares the whole
// result with a straightforward reference: visible tree, flat arrays, per-row
// flags on kept and dropped rows, filter meta, and faceted models.

interface Item {
  id: string
  name: string | null
  status: string
  age: number | undefined
  tags: Array<string>
  children?: Array<Item>
}

function makeRandom(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const NAMES = ['Ann', 'Bob', 'cara', 'DAN', 'Anna 7', '', 'bobby']
const STATUSES = ['active', 'pending', 'archived']
const TAGS = ['x', 'y', 'z']

function makeItems(
  random: () => number,
  count: number,
  depth: number,
  prefix = '',
): Array<Item> {
  const pick = <T>(list: Array<T>) => list[Math.floor(random() * list.length)]!
  return Array.from({ length: count }, (_, i) => {
    const id = `${prefix}${i}`
    return {
      id,
      name: random() < 0.1 ? null : pick(NAMES),
      status: pick(STATUSES),
      age: random() < 0.1 ? undefined : Math.floor(random() * 50),
      tags: TAGS.filter(() => random() < 0.4),
      children:
        depth > 0 && random() < 0.6
          ? makeItems(random, Math.floor(random() * 4), depth - 1, `${id}.`)
          : undefined,
    }
  })
}

const metaFilter: FilterFn<any, any> = (row, columnId, value, addMeta) => {
  const cell = String(row.getValue(columnId) ?? '')
  // Odd lengths record no meta, so "no meta" is covered as well
  if (cell.length % 2 === 0) addMeta?.({ checked: cell })
  return cell.toLowerCase().includes(String(value).toLowerCase())
}

const constructedFilter = constructFilterFn<any, any>({
  filter: (value, max) => value <= max,
  resolveDataValue: (value) => value ?? 0,
  resolveFilterValue: (value) => Number(value),
})

const features = testFeatures({
  columnFacetingFeature,
  columnFilteringFeature,
  globalFilteringFeature,
  facetedRowModel: createFacetedRowModel(),
  facetedUniqueValues: createFacetedUniqueValues(),
  filteredRowModel: createFilteredRowModel(),
  filterFns: { ...filterFns, meta: metaFilter, constructed: constructedFilter },
})

type Check = (item: Item, value: any) => boolean
const includes: (key: 'name' | 'status') => Check = (key) => (item, value) =>
  item[key] != null &&
  item[key].toLowerCase().includes(String(value).toLowerCase())

const COLUMNS: Record<
  string,
  { filterFn: string; key: keyof Item; check: Check; values: Array<any> }
> = {
  name: {
    filterFn: 'includesString',
    key: 'name',
    check: includes('name'),
    values: ['an', 'BOB', 'zzz', 7],
  },
  status: {
    filterFn: 'equals',
    key: 'status',
    check: (item, value) => item.status === value,
    values: ['active', 'pending', 'nope'],
  },
  age: {
    filterFn: 'inNumberRange',
    key: 'age',
    check: (item, [min, max]) =>
      item.age !== undefined && item.age >= min && item.age <= max,
    values: [
      [10, 40],
      [0, 5],
    ],
  },
  tags: {
    filterFn: 'arrIncludesSome',
    key: 'tags',
    check: (item, value) => item.tags.some((tag) => value.includes(tag)),
    values: [['x'], ['y', 'z'], ['none']],
  },
  meta: {
    filterFn: 'meta',
    key: 'name',
    check: (item, value) =>
      (item.name ?? '').toLowerCase().includes(String(value).toLowerCase()),
    values: ['a', 'bob'],
  },
  constructed: {
    filterFn: 'constructed',
    key: 'age',
    check: (item, value) => (item.age ?? 0) <= Number(value),
    values: ['20', 45],
  },
}
const COLUMN_IDS = Object.keys(COLUMNS)

interface Node {
  id: string
  children: Array<Node>
}

function expectedTree(
  items: Array<Item>,
  passes: (item: Item) => boolean,
  fromLeafs: boolean,
  maxDepth: number,
  depth = 0,
): Array<Node> {
  const keepAll = (list: Array<Item> = []): Array<Node> =>
    list.map((item) => ({ id: item.id, children: keepAll(item.children) }))
  return items.flatMap((item) => {
    if (!item.children?.length || depth >= maxDepth) {
      return passes(item)
        ? [{ id: item.id, children: keepAll(item.children) }]
        : []
    }
    if (!fromLeafs && !passes(item)) return []
    const children = expectedTree(
      item.children,
      passes,
      fromLeafs,
      maxDepth,
      depth + 1,
    )
    return children.length || passes(item) ? [{ id: item.id, children }] : []
  })
}

const flattenItems = (items: Array<Item> = []): Array<Item> =>
  items.flatMap((item) => [item, ...flattenItems(item.children)])
const flattenNodes = (nodes: Array<Node>): Array<string> =>
  nodes.flatMap((node) => [node.id, ...flattenNodes(node.children)])
const toNodes = (rows: Array<any>): Array<Node> =>
  rows.map((row) => ({ id: row.id, children: toNodes(row.subRows) }))

describe('filtered row model matches the reference on random trees', () => {
  for (let seed = 1; seed <= 24; seed++) {
    it(`seed ${seed}`, () => {
      const random = makeRandom(seed)
      const data = makeItems(random, 12, seed % 4 === 0 ? 0 : 3)
      const flat = flattenItems(data)
      const fromLeafs = seed % 2 === 0
      const maxDepth = [100, 100, 0, 1, 2][seed % 5]!

      const table = constructTable<typeof features, Item>({
        features,
        data,
        getRowId: (item) => item.id,
        getSubRows: (item) => item.children,
        filterFromLeafRows: fromLeafs,
        maxLeafRowFilterDepth: maxDepth,
        globalFilterFn: seed % 3 === 0 ? 'meta' : 'includesString',
        getColumnCanGlobalFilter: (column) =>
          column.id === 'name' || column.id === 'status',
        columns: COLUMN_IDS.map((id) => ({
          id,
          accessorFn: (item) => item[COLUMNS[id]!.key],
          filterFn: COLUMNS[id]!.filterFn as any,
        })),
      })

      // Successive states on one table, so values are cold first, then cached
      for (let step = 0; step < 6; step++) {
        const filters: ColumnFiltersState = COLUMN_IDS.filter(
          () => random() < 0.35,
        ).map((id) => {
          const { values } = COLUMNS[id]!
          return { id, value: values[Math.floor(random() * values.length)] }
        })
        const globalFilter = ['', 'a', 'ACT', 'zzz'][Math.floor(random() * 4)]!
        table.setColumnFilters(filters)
        table.setGlobalFilter(globalFilter)

        // Dropped by the setter or by the model, a filter must not be ignored
        expect(table.atoms.columnFilters.get()).toEqual(filters)

        const flagsFor = (item: Item) => {
          const flags: Record<string, boolean> = {}
          for (const { id, value } of filters) {
            flags[id] = COLUMNS[id]!.check(item, value)
          }
          if (globalFilter) {
            const value = globalFilter.toLowerCase()
            flags.__global__ = [item.name, item.status].some((cell) =>
              (cell ?? '').toLowerCase().includes(value),
            )
          }
          return flags
        }
        const passes = (item: Item, except?: string) =>
          Object.entries(flagsFor(item)).every(
            ([id, pass]) => pass || id === except,
          )

        const model = table.getFilteredRowModel()
        const active = filters.length > 0 || !!globalFilter
        const expected = active
          ? expectedTree(data, (item) => passes(item), fromLeafs, maxDepth)
          : toNodes(table.getCoreRowModel().rows)
        expect(toNodes(model.rows)).toEqual(expected)
        expect(model.flatRows.map((row) => row.id)).toEqual(
          flattenNodes(expected),
        )
        expect(Object.keys(model.rowsById).sort()).toEqual(
          flattenNodes(expected).sort(),
        )
        for (const row of model.flatRows) {
          expect(model.rowsById[row.id]).toBe(row)
        }

        // Every pre-filtered row is flagged by every filter, kept or dropped
        const coreRows = table.getCoreRowModel().flatRows
        coreRows.forEach((row, i) => {
          const item = flat[i]!
          expect({ ...row.columnFilters }).toEqual(flagsFor(item))
          const meta: Record<string, unknown> = {}
          const metaCell = item.name ?? ''
          if (
            filters.some((filter) => filter.id === 'meta') &&
            metaCell.length % 2 === 0
          ) {
            meta.meta = { checked: metaCell }
          }
          if (globalFilter && table.options.globalFilterFn === 'meta') {
            // Global filtering stops at the first column that matches
            for (const id of ['name', 'status'] as const) {
              const cell = item[id] ?? ''
              if (cell.length % 2 === 0) meta[id] = { checked: cell }
              if (cell.toLowerCase().includes(globalFilter.toLowerCase())) break
            }
          }
          expect({ ...row.columnFiltersMeta }).toEqual(meta)
        })
        for (const row of model.flatRows) {
          const core = table.getCoreRowModel().rowsById[row.id]!
          expect(row.columnFilters).toEqual(core.columnFilters)
          expect(row.columnFiltersMeta).toEqual(core.columnFiltersMeta)
          expect(row.original).toBe(core.original)
          expect(row.index).toBe(core.index)
          expect(row.parentId).toBe(core.parentId)
        }

        for (const id of ['status', 'tags']) {
          const column = table.getColumn(id)!
          const others =
            filters.some((filter) => filter.id !== id) || !!globalFilter
          const expectedFacet = others
            ? expectedTree(
                data,
                (item) => passes(item, id),
                fromLeafs,
                maxDepth,
              )
            : toNodes(table.getCoreRowModel().rows)
          const facet = column.getFacetedRowModel()
          expect(toNodes(facet.rows)).toEqual(expectedFacet)
          const counts = new Map<unknown, number>()
          for (const rowId of flattenNodes(expectedFacet)) {
            const item = flat.find((candidate) => candidate.id === rowId)!
            const value = item[id as 'status' | 'tags']
            counts.set(value, (counts.get(value) ?? 0) + 1)
          }
          expect(column.getFacetedUniqueValues()).toEqual(counts)
        }
      }
    })
  }
})

describe('filtering keeps the row value contract', () => {
  interface Entry {
    label: string
  }
  const entries = (): Array<Entry> => [
    { label: 'keep one' },
    { label: 'drop' },
    { label: 'keep two' },
  ]
  const labels = (rows: Array<{ original: Entry }>) =>
    rows.map((row) => row.original.label)

  function makeTable(options?: { features?: any; accessor?: any }) {
    return constructTable<typeof features, Entry>({
      features: options?.features ?? features,
      data: entries(),
      columns: [
        {
          id: 'label',
          accessorFn: options?.accessor ?? ((item: Entry) => item.label),
          filterFn: 'includesString',
        },
        {
          id: 'other',
          accessorFn: (item) => item.label.length,
          filterFn: 'inNumberRange',
        },
      ],
    })
  }

  it('runs an accessor once per row across filtering, refiltering, faceting and rendering', () => {
    let calls = 0
    const table = makeTable({
      accessor: (item: Entry) => {
        calls++
        return item.label
      },
    })
    for (const value of ['k', 'ke', 'keep']) {
      table.getColumn('label')!.setFilterValue(value)
      table.setGlobalFilter(value)
      expect(labels(table.getFilteredRowModel().rows)).toHaveLength(2)
    }
    table.getColumn('label')!.getFacetedUniqueValues()
    table.getCoreRowModel().rows.forEach((row) => row.getValue('label'))
    expect(calls).toBe(3)
  })

  it('passes the original row and its index to the accessor', () => {
    const seen: Array<[Entry, number]> = []
    const table = makeTable({
      accessor: (item: Entry, index: number) => {
        seen.push([item, index])
        return item.label
      },
    })
    table.getColumn('other')!.setFilterValue([0, 100])
    table.getColumn('label')!.setFilterValue('keep')
    table.getFilteredRowModel()
    expect(seen).toEqual(table.options.data.map((item, i) => [item, i]))
  })

  it('filters by values written to the row cache', () => {
    const table = makeTable()
    const rows = table.getCoreRowModel().rows
    table.getColumn('label')!.setFilterValue('keep')
    table.getFilteredRowModel()
    // The Material and Mantine examples save cell edits this way
    rows[1]!._valuesCache.label = 'keep edited'
    table.getColumn('label')!.setFilterValue('kee')
    expect(table.getFilteredRowModel().rows).toHaveLength(3)
  })

  it('honors a getValue override on a single row', () => {
    const table = makeTable()
    const row = table.getCoreRowModel().rows[1]!
    row.getValue = (() => 'keep override') as any
    table.getColumn('label')!.setFilterValue('keep')
    expect(table.getFilteredRowModel().rows).toHaveLength(3)
    row.getValue = (() => 'gone') as any
    table.getColumn('label')!.setFilterValue('kee')
    expect(table.getFilteredRowModel().rows).toHaveLength(2)
  })

  it('honors getValue customized by a table feature', () => {
    const table = makeTable({
      features: {
        ...features,
        shoutFeature: {
          assignRowPrototype: (prototype: any) => {
            const original = prototype.getValue
            prototype.getValue = function (columnId: string) {
              const value = original.call(this, columnId)
              return columnId === 'label' ? `<${value}>` : value
            }
          },
        },
      },
    })
    table.getColumn('label')!.setFilterValue('<keep')
    expect(labels(table.getFilteredRowModel().rows)).toEqual([
      'keep one',
      'keep two',
    ])
  })

  it('reads replaced columns and data', () => {
    const table = makeTable()
    table.getColumn('label')!.setFilterValue('keep')
    expect(table.getFilteredRowModel().rows).toHaveLength(2)
    table.setOptions((old) => ({
      ...old,
      data: entries().slice(0, 2),
      columns: [
        {
          id: 'label',
          accessorFn: (item: Entry) => `${item.label} keep`,
          filterFn: 'includesString',
        },
      ] as any,
    }))
    expect(table.getFilteredRowModel().rows).toHaveLength(2)
  })

  it('treats special property names as plain column ids', () => {
    const ids = ['__proto__', 'constructor', 'hasOwnProperty', 'toString']
    const table = constructTable<typeof features, Entry>({
      features,
      data: entries(),
      columns: ids.map((id) => ({
        id,
        accessorFn: (item) => item.label,
        filterFn: 'includesString',
      })),
    })
    expect(
      table.getCoreRowModel().rows[0]!.columnFilters.constructor,
    ).toBeUndefined()
    table.setColumnFilters(ids.map((id) => ({ id, value: 'keep' })))
    expect(table.getFilteredRowModel().rows).toHaveLength(2)
    const dropped = table.getCoreRowModel().rows[1]!
    expect(Object.keys(dropped.columnFilters).sort()).toEqual([...ids].sort())
    for (const id of ids) expect(dropped.columnFilters[id]).toBe(false)
    expect(dropped.columnFiltersMeta.constructor).toBeUndefined()
  })
})

describe('filter flags and meta belong to one row and one filter pass', () => {
  const build = () =>
    constructTable<typeof features, { name: string }>({
      features,
      data: [{ name: 'a' }, { name: 'b' }, { name: 'ab' }],
      columns: [{ accessorKey: 'name', filterFn: 'includesString' }],
    })

  it('does not share writes to flags or meta between rows', () => {
    const table = build()
    for (const value of [undefined, 'a', undefined]) {
      table.getColumn('name')!.setFilterValue(value)
      table.getFilteredRowModel()
      const [first, second] = table.getCoreRowModel().rows
      first!.columnFiltersMeta.name = { rank: 1 } as any
      first!.columnFilters.extra = false
      expect(first!.columnFiltersMeta.name).toEqual({ rank: 1 })
      expect(first!.columnFilters.extra).toBe(false)
      expect(second!.columnFiltersMeta.name).toBeUndefined()
      expect(second!.columnFilters.extra).toBeUndefined()
    }
  })

  it('replaces flags instead of mutating the ones from the previous pass', () => {
    const table = build()
    const row = table.getCoreRowModel().rows[0]!
    table.getColumn('name')!.setFilterValue('a')
    table.getFilteredRowModel()
    const before = row.columnFilters
    expect(before.name).toBe(true)
    table.getColumn('name')!.setFilterValue('b')
    table.getFilteredRowModel()
    expect(row.columnFilters.name).toBe(false)
    expect(before.name).toBe(true)
  })

  it('records meta added after the filter function returned on the same row', () => {
    const later: Array<() => void> = []
    const deferred: FilterFn<any, any> = (row, columnId, value, addMeta) => {
      later.push(() => addMeta?.({ late: row.getValue(columnId) }))
      return row.getValue<string>(columnId).includes(value)
    }
    const table = constructTable<typeof features, { name: string }>({
      features,
      data: [{ name: 'a' }, { name: 'b' }],
      columns: [{ accessorKey: 'name', filterFn: deferred }],
      initialState: { columnFilters: [{ id: 'name', value: 'a' }] },
    })
    table.getFilteredRowModel()
    later.forEach((run) => run())
    expect(
      table.getCoreRowModel().rows.map((row) => row.columnFiltersMeta.name),
    ).toEqual([{ late: 'a' }, { late: 'b' }])
  })

  it('calls every column filter for every row, in filter order', () => {
    const calls: Array<string> = []
    const spy =
      (pass: boolean): FilterFn<any, any> =>
      (row, columnId) => {
        calls.push(`${row.id}:${columnId}`)
        return pass
      }
    const table = constructTable<typeof features, { name: string }>({
      features,
      data: [{ name: 'a' }, { name: 'b' }],
      columns: [
        { id: 'one', accessorKey: 'name', filterFn: spy(false) },
        { id: 'two', accessorKey: 'name', filterFn: spy(true) },
      ],
      initialState: {
        columnFilters: [
          { id: 'two', value: 1 },
          { id: 'one', value: 1 },
        ],
      },
    })
    expect(table.getFilteredRowModel().rows).toHaveLength(0)
    expect(calls).toEqual(['0:two', '0:one', '1:two', '1:one'])
  })

  it('stores non-boolean results as returned and drops only on false', () => {
    const table = constructTable<typeof features, { name: string }>({
      features,
      data: [{ name: '' }, { name: 'b' }],
      columns: [
        {
          accessorKey: 'name',
          filterFn: ((row: any) => row.getValue('name')) as any,
        },
      ],
      initialState: { columnFilters: [{ id: 'name', value: 1 }] },
    })
    expect(table.getFilteredRowModel().rows).toHaveLength(2)
    expect(
      table.getCoreRowModel().rows.map((row) => row.columnFilters.name),
    ).toEqual(['', 'b'])
  })
})
