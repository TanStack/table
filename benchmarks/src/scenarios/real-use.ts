import { makePeople } from '../data.ts'
import { firstPage, getSubRows, makeColumns, readRows } from './shared.ts'
import type { Person } from '../data.ts'
import type { Scenario, Table } from '../types.ts'

const sizes = [100, 1_000, 10_000, 50_000, 100_000]
const byName = [{ id: 'name', desc: false }]
const setData = (table: Table, data: Array<unknown>) =>
  table.setOptions((previous: object) => ({ ...previous, data }))

export const realUseScenarios: Array<Scenario> = [
  {
    id: 'search-as-you-type',
    title: 'Search as you type, 4 keystrokes',
    group: 'real-use',
    unit: 'rows',
    sizes,
    setup: ({ size, create }) => {
      const data = makePeople(size)
      const columns = makeColumns({ name: { sortFn: 'text' } })
      return {
        prepare: () => {
          const table = create({
            data,
            columns,
            uses: ['filter', 'sort', 'page'],
            state: { sorting: byName, pagination: firstPage },
          })
          readRows(table)
          return table
        },
        run: (table) =>
          ['s', 'sm', 'smi', 'smit'].map((text) => {
            table.setGlobalFilter(text)
            return readRows(table)
          }),
      }
    },
  },
  {
    id: 'server-side-list',
    title: 'Server-side list, 20 page changes',
    group: 'real-use',
    unit: 'rows per page',
    sizes: [10, 50, 100, 250, 500],
    setup: ({ size, create }) => {
      const people = makePeople(size * 20)
      const pages = Array.from({ length: 20 }, (_, page) =>
        people.slice(page * size, (page + 1) * size),
      )
      const columns = makeColumns()
      return {
        prepare: () =>
          create({
            data: [],
            columns,
            uses: ['page', 'sort', 'filter', 'select'],
            state: { pagination: { pageIndex: 0, pageSize: size } },
            options: {
              manualPagination: true,
              manualSorting: true,
              manualFiltering: true,
              rowCount: people.length,
              getRowId: (person: Person) => String(person.id),
            },
          }),
        run: (table) =>
          pages.map((page, pageIndex) => {
            table.setPageIndex(pageIndex)
            setData(table, page)
            return [readRows(table), table.getCanNextPage()]
          }),
      }
    },
  },
  {
    id: 'refresh-data',
    title: 'Refresh data 5 times, filtered and sorted',
    group: 'real-use',
    unit: 'rows',
    sizes,
    setup: ({ size, create }) => {
      const data = makePeople(size)
      const refreshes = Array.from({ length: 5 }, (_, i) =>
        data.map((person) => ({ ...person, score: person.score + i })),
      )
      const columns = makeColumns({
        status: { filterFn: 'equals' },
        score: { sortFn: 'basic' },
      })
      return {
        prepare: () => {
          const table = create({
            data,
            columns,
            uses: ['filter', 'sort', 'page'],
            state: {
              columnFilters: [{ id: 'status', value: 'active' }],
              sorting: [{ id: 'score', desc: true }],
              pagination: firstPage,
            },
          })
          readRows(table)
          return table
        },
        run: (table) =>
          refreshes.map((refresh) => {
            setData(table, refresh)
            return readRows(table)
          }),
      }
    },
  },
  {
    id: 'growing-log',
    title: 'Growing log, 10 batches of 100 rows',
    group: 'real-use',
    unit: 'rows at start',
    sizes,
    setup: ({ size, create }) => {
      const all = makePeople(size + 1_000)
      const batches = Array.from({ length: 11 }, (_, i) =>
        all.slice(0, size + i * 100),
      )
      const columns = makeColumns()
      return {
        prepare: () => {
          const table = create({
            data: batches[0],
            columns,
            uses: ['page'],
            state: { pagination: firstPage },
          })
          readRows(table)
          return table
        },
        run: (table) =>
          batches.slice(1).map((batch) => {
            setData(table, batch)
            table.setPageIndex(Math.floor((batch.length - 1) / 50))
            return readRows(table)
          }),
      }
    },
  },
  {
    id: 'filters-with-counts',
    title: 'Filters with counts, 3 changes',
    group: 'real-use',
    unit: 'rows',
    sizes,
    setup: ({ size, create }) => {
      const data = makePeople(size)
      const facets = ['status', 'region', 'team']
      const columns = makeColumns({
        status: { filterFn: 'equalsString' },
        region: { filterFn: 'equalsString' },
      })
      return {
        prepare: () => {
          const table = create({
            data,
            columns,
            uses: ['filter', 'facet', 'page'],
            state: { pagination: firstPage },
          })
          readRows(table)
          return table
        },
        run: (table) =>
          [
            [{ id: 'status', value: 'active' }],
            [
              { id: 'status', value: 'active' },
              { id: 'region', value: 'region-3' },
            ],
            [{ id: 'region', value: 'region-3' }],
          ].map((filters) => {
            table.setColumnFilters(filters)
            return [
              readRows(table),
              facets.map((id) =>
                [...table.getColumn(id).getFacetedUniqueValues()].sort(),
              ),
            ]
          }),
      }
    },
  },
  {
    id: 'grouped-report',
    title: 'Grouped report with totals',
    group: 'real-use',
    unit: 'rows',
    sizes,
    setup: ({ size, create }) => {
      const data = makePeople(size)
      const columns = makeColumns({
        score: { sortFn: 'basic', aggregationFn: 'sum' },
        code: { aggregationFn: 'uniqueCount' },
        status: { aggregationFn: 'count' },
      })
      return {
        prepare: () =>
          create({
            data,
            columns,
            uses: ['group', 'sort', 'expand'],
            state: {
              grouping: ['region', 'team'],
              sorting: [{ id: 'score', desc: true }],
              expanded: {},
            },
          }),
        run: (table) =>
          table
            .getRowModel()
            .rows.flatMap((region: any) => [region, ...region.subRows])
            .map((row: any) => [
              row.id,
              row.getValue('score'),
              row.getValue('code'),
              row.getValue('status'),
            ]),
      }
    },
  },
  {
    id: 'file-tree',
    title: 'File tree, open 20 folders',
    group: 'real-use',
    unit: 'files and folders',
    sizes,
    setup: ({ size, create }) => {
      const data = makePeople(size, [8, 4])
      const columns = makeColumns({ name: { sortFn: 'text' } })
      return {
        prepare: () => {
          const table = create({
            data,
            columns,
            uses: ['expand', 'sort'],
            state: { sorting: byName, expanded: {} },
            options: { getSubRows },
          })
          table.getRowModel()
          return table
        },
        run: (table) => {
          const visible: Array<number> = []
          for (let i = 0; i < 20; i++) {
            const closed = table
              .getRowModel()
              .rows.find(
                (row: any) => row.getCanExpand() && !row.getIsExpanded(),
              )
            closed?.toggleExpanded(true)
            visible.push(table.getRowModel().rows.length)
          }
          return visible
        },
      }
    },
  },
  {
    id: 'bulk-select',
    title: 'Select all, then untick 20 rows',
    group: 'real-use',
    unit: 'rows',
    sizes,
    setup: ({ size, create }) => {
      const data = makePeople(size)
      const columns = makeColumns()
      return {
        prepare: () => {
          const table = create({
            data,
            columns,
            uses: ['select', 'page'],
            state: { pagination: firstPage },
          })
          table.getRowModel()
          return table
        },
        run: (table) => {
          table.toggleAllRowsSelected(true)
          return table
            .getRowModel()
            .rows.slice(0, 20)
            .map((row: any) => {
              row.toggleSelected(false)
              return [
                table.getSelectedRowModel().rows.length,
                table.getIsAllRowsSelected(),
                table.getIsSomeRowsSelected(),
              ]
            })
        },
      }
    },
  },
  {
    id: 'wide-table',
    title: 'Wide table, 50 rows',
    group: 'real-use',
    unit: 'columns',
    sizes: [10, 50, 100, 250, 500],
    setup: ({ size, create, major }) => {
      const ids = Array.from({ length: size }, (_, i) => `column-${i}`)
      const data = Array.from({ length: 50 }, (_, row) =>
        Object.fromEntries(ids.map((id, column) => [id, row * column])),
      )
      const columns = ids.map((id) => ({ id, accessorKey: id }))
      const [start, end] = [[ids[0]], [ids.at(-1)]]
      const columnPinning =
        major === 8 ? { left: start, right: end } : { start, end }
      return {
        prepare: () => null,
        run: () => {
          const table = create({
            data,
            columns,
            uses: ['columns'],
            state: {
              columnPinning,
              columnVisibility: { [ids[2]]: false },
            },
          })
          const headers = table
            .getHeaderGroups()
            .flatMap((group: any) => group.headers.map((h: any) => h.id))
          const output = [
            headers,
            readRows(table, 'getVisibleCells'),
            table.getTotalSize(),
          ]
          return { table, output }
        },
      }
    },
  },
  {
    id: 'many-tables',
    title: 'Many small tables, 20 rows each',
    group: 'real-use',
    unit: 'tables',
    sizes: [1, 10, 50, 100, 250],
    setup: ({ size, create }) => {
      const data = makePeople(20)
      const columns = makeColumns({ name: { sortFn: 'text' } })
      return {
        prepare: () => null,
        run: () => {
          const tables = Array.from({ length: size }, () =>
            create({
              data,
              columns,
              uses: ['sort'],
              state: { sorting: byName },
            }),
          )
          return { tables, output: tables.map((table) => readRows(table)) }
        },
      }
    },
  },
  {
    id: 'open-and-close',
    title: 'Open and close a 1,000-row table',
    group: 'real-use',
    unit: 'times opened',
    sizes: [1, 10, 50, 100, 250],
    setup: ({ size, create }) => {
      const data = makePeople(1_000)
      const columns = makeColumns({ name: { sortFn: 'text' } })
      return {
        prepare: () => null,
        // Keeps no table, so retained memory should stay flat
        run: async () => {
          let values = 0
          for (let i = 0; i < size; i++) {
            const table = create({
              data,
              columns,
              uses: ['sort', 'page'],
              state: { sorting: byName, pagination: firstPage },
            })
            values += readRows(table).length
            // Lets v8 run the microtask that releases the table
            await null
          }
          return values
        },
      }
    },
  },
]
