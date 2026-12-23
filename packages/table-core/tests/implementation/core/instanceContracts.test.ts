import { describe, expect, it } from 'vitest'
import {
  aggregationFns,
  assignPrototypeAPIs,
  columnFilteringFeature,
  columnGroupingFeature,
  columnPinningFeature,
  columnVisibilityFeature,
  constructTable,
  createExpandedRowModel,
  createFilteredRowModel,
  createGroupedRowModel,
  createSortedRowModel,
  filterFns,
  rowAggregationFeature,
  rowExpandingFeature,
  rowPinningFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFns,
} from '../../../src'
import { testFeatures } from '../../fixtures/features'
import type { TableFeature } from '../../../src'

// What apps, custom features and adapters can rely on for the row, cell, column
// and header objects, however those objects store their data.

interface Node {
  id: string
  name: string
  team: string
  amount: number
  children?: Array<Node>
}

const makeData = (): Array<Node> => [
  {
    id: 'a',
    name: 'Ada',
    team: 'x',
    amount: 3,
    children: [
      { id: 'a1', name: 'Zed', team: 'x', amount: 2 },
      { id: 'a2', name: 'Amy', team: 'x', amount: 1 },
    ],
  },
  { id: 'b', name: 'Bob', team: 'y', amount: 5 },
  { id: 'c', name: 'Cy', team: 'x', amount: 4 },
]

const columns = [
  { id: 'name', accessorKey: 'name' },
  { id: 'team', accessorKey: 'team' },
  { id: 'amount', accessorKey: 'amount', aggregationFn: 'sum' },
]

const stockFeatures = {
  columnFilteringFeature,
  columnGroupingFeature,
  columnPinningFeature,
  columnVisibilityFeature,
  rowAggregationFeature,
  rowExpandingFeature,
  rowPinningFeature,
  rowSelectionFeature,
  rowSortingFeature,
  filteredRowModel: createFilteredRowModel(),
  groupedRowModel: createGroupedRowModel(),
  sortedRowModel: createSortedRowModel(),
  expandedRowModel: createExpandedRowModel(),
  aggregationFns,
  filterFns,
  sortFns,
}

function makeTable(options: Record<string, any> = {}, features: any = {}): any {
  return constructTable({
    features: testFeatures({ ...stockFeatures, ...features }),
    data: makeData(),
    columns: columns as any,
    getRowId: (node: any) => node.id,
    getSubRows: (node: any) => node.children,
    ...options,
  } as any)
}

const ids = (items: Array<any>) => items.map((item) => item.id)

describe('custom features', () => {
  it('gives each table its own prototypes when tables share a features object', () => {
    const labels = new WeakMap<object, string>()
    const labelFeature: TableFeature = {
      assignRowPrototype: (prototype, table) => {
        prototype.getLabel = () => labels.get(table)
      },
      assignCellPrototype: (prototype, table) => {
        prototype.getLabel = () => labels.get(table)
      },
      assignColumnPrototype: (prototype, table) => {
        prototype.getLabel = () => labels.get(table)
      },
      assignHeaderPrototype: (prototype, table) => {
        prototype.getLabel = () => labels.get(table)
      },
    }
    const features = testFeatures({ ...stockFeatures, labelFeature } as any)
    const tables = ['first', 'second'].map((label) => {
      const table: any = constructTable({
        features,
        data: makeData(),
        columns: columns as any,
      })
      labels.set(table, label)
      return table
    })

    const read = (table: any) => {
      const row = table.getRowModel().rows[0]
      const header = table.getHeaderGroups()[0].headers[0]
      const instances = [row, row.getAllCells()[0], header, header.column]
      expect(instances.every((item) => item.table === table)).toBe(true)
      return instances.map((item) => item.getLabel())
    }

    expect(read(tables[0])).toEqual(Array(4).fill('first'))
    expect(read(tables[1])).toEqual(Array(4).fill('second'))
    expect(read(tables[0])).toEqual(Array(4).fill('first'))
  })

  it('runs instance hooks on complete objects and keeps what they add', () => {
    const seen: Array<string> = []
    const noteFeature: TableFeature = {
      initRowInstanceData: (row: any) => {
        seen.push(`row ${row.id} ${row.depth} ${row.original.name}`)
        row.note = { row: row.id }
      },
      initCellInstanceData: (cell: any) => {
        seen.push(`cell ${cell.id} ${cell.row.id} ${cell.column.id}`)
        cell.note = { cell: cell.id }
      },
      initColumnInstanceData: (column: any) => {
        seen.push(`column ${column.id} ${column.depth}`)
        column.note = { column: column.id }
      },
      initHeaderInstanceData: (header: any) => {
        seen.push(`header ${header.id} ${header.column.id} ${header.index}`)
        header.note = { header: header.id }
      },
    }
    const table = makeTable({}, { noteFeature })
    const row = table.getRowModel().rows[0]
    const cell = row.getAllCells()[1]
    const header = table.getHeaderGroups()[0].headers[2]

    expect(seen).toEqual(
      expect.arrayContaining([
        'row a 0 Ada',
        'row a1 1 Zed',
        'cell a_team a team',
        'column team 0',
        'header amount amount 2',
      ]),
    )
    expect(row.note).toEqual({ row: 'a' })
    expect(cell.note).toEqual({ cell: 'a_team' })
    expect(cell.column.note).toEqual({ column: 'team' })
    expect(header.note).toEqual({ header: 'amount' })
    expect(Object.keys(row)).toContain('note')
  })

  it('memoizes a prototype API per instance and passes arguments to its deps', () => {
    let runs = 0
    const memoFeature: TableFeature = {
      assignRowPrototype: (prototype, table) => {
        assignPrototypeAPIs('memoFeature' as never, prototype, table, {
          row_getTagged: {
            fn: (row: any, tag: string) => {
              runs++
              return { id: row.id, tag }
            },
            memoDeps: (_row: any, tag: string) => [tag],
          },
        })
      },
    }
    const [first, second] = makeTable({}, { memoFeature }).getRowModel().rows

    const tagged = first.getTagged('one')
    expect(tagged).toEqual({ id: 'a', tag: 'one' })
    expect(first.getTagged('one')).toBe(tagged)
    expect(second.getTagged('one')).toEqual({ id: 'b', tag: 'one' })
    expect(first.getTagged('one')).toBe(tagged)
    expect(first.getTagged('two')).toEqual({ id: 'a', tag: 'two' })
    expect(runs).toBe(3)
  })

  it('uses a row prototype getValue that a feature replaced', () => {
    const upperFeature: TableFeature = {
      assignRowPrototype: (prototype) => {
        const getValue = prototype.getValue
        prototype.getValue = function (this: any, columnId: string) {
          const value = getValue.call(this, columnId)
          return typeof value === 'string' ? value.toUpperCase() : value
        }
      },
    }
    const table = makeTable(
      { initialState: { grouping: ['team'], expanded: true } },
      { upperFeature },
    )
    const rows = table.getRowModel().flatRows
    const leaf = rows.find((row: any) => row.id === 'b')

    // The grouped column moves to the front
    expect(leaf.getAllCells().map((cell: any) => cell.getValue())).toEqual([
      'Y',
      'BOB',
      5,
    ])
    expect(ids(table.getRowModel().rows)).toContain('team:Y')
  })
})

describe('values that apps set on an instance', () => {
  it('survive the copies of a row that sorting and selection make', () => {
    const table = makeTable()
    // `rowsById` keeps the rows from before the sort, so look in `rows`
    const find = (model: any) => model.rows.find((item: any) => item.id === 'a')
    const row = find(table.getCoreRowModel())
    const cells = row.getAllCells()
    row.appData = { open: true }

    table.setSorting([{ id: 'name', desc: false }])
    const sorted = find(table.getRowModel())
    expect(sorted).not.toBe(row)
    expect(ids(sorted.subRows)).toEqual(['a2', 'a1'])
    expect(sorted.appData).toBe(row.appData)
    expect(ids(row.subRows)).toEqual(['a1', 'a2'])

    // Cells point at the row they were read from
    const sortedCells = sorted.getAllCells()
    expect(sortedCells[0].row).toBe(sorted)
    expect(cells[0].row).toBe(row)
    expect(row.getAllCells()[0]).toBe(cells[0])

    table.setRowSelection({ a: true, a1: true })
    const selected = find(table.getSelectedRowModel())
    expect(ids(selected.subRows)).toEqual(['a1'])
    expect(selected.appData).toBe(row.appData)
  })

  it('can replace a method on one instance only', () => {
    const table = makeTable()
    const [first, second] = table.getRowModel().rows
    first.getValue = () => 'mine'
    first.getAllCells = () => []

    expect(first.getAllCells()).toEqual([])
    expect(second.getAllCells()).toHaveLength(3)
    expect(second.getValue('name')).toBe('Bob')
    expect(first.renderValue('name')).toBe('mine')
  })
})

describe('instances behind a proxy', () => {
  // Vue and Alpine hand these objects to templates through a proxy, so methods
  // run with the proxy as `this`.
  const wrap = (value: any): any =>
    new Proxy(value, {
      get: (target, key, receiver) => Reflect.get(target, key, receiver),
    })

  it('return the same results as the plain object', () => {
    const table = makeTable({
      initialState: { columnPinning: { start: ['team'], end: [] } },
    })
    const row = table.getRowModel().rows[0]
    const cell = row.getAllCells()[0]
    const proxy = wrap(row)

    expect(proxy.getAllCells()).toBe(proxy.getAllCells())
    expect(ids(proxy.getVisibleCells())).toEqual(ids(row.getVisibleCells()))
    expect(ids(proxy.getStartVisibleCells())).toEqual(['a_team'])
    expect(ids(proxy.getLeafRows())).toEqual(['a1', 'a2'])
    expect(proxy.getUniqueValues('name')).toEqual(['Ada'])
    expect(proxy.getValue('amount')).toBe(3)

    const context = wrap(cell).getContext()
    expect(context.getValue()).toBe('Ada')
    expect(context.table).toBe(table)
    expect(context.row).toBe(row)

    const header = table.getHeaderGroups()[0].headers[0]
    expect(wrap(header).getContext().column).toBe(header.column)
    expect(ids(wrap(header.column).getLeafColumns())).toEqual([
      header.column.id,
    ])
  })
})

describe('row fields that only some rows have', () => {
  it('are undefined on the rows without them', () => {
    const table = makeTable({
      initialState: {
        grouping: ['team'],
        expanded: true,
        rowPinning: { top: ['b'], bottom: [] },
      },
    })
    const { rowsById } = table.getRowModel()
    const group = rowsById['team:x']
    const leaf = rowsById.c

    expect(group.groupingColumnId).toBe('team')
    expect(group.groupingValue).toBe('x')
    expect(ids(group.leafRows)).toEqual(['a1', 'a2', 'c'])
    expect(group.getValue('team')).toBe('x')
    expect(group.getValue('amount')).toBe(7)
    expect(group.getIsGrouped()).toBe(true)

    expect(leaf.groupingColumnId).toBeUndefined()
    expect(leaf.groupingValue).toBeUndefined()
    expect(leaf.leafRows).toBeUndefined()
    expect(leaf.getIsGrouped()).toBe(false)
    expect(leaf.originalSubRows).toBeUndefined()
    expect(rowsById.a.originalSubRows).toHaveLength(2)

    expect(table.getTopRows()[0].position).toBe('top')
    expect(leaf.position).toBeUndefined()
  })

  it('follow a row from grouped to ungrouped and back', () => {
    const table = makeTable()
    const read = () =>
      table
        .getRowModel()
        .rows.map((row: any) => [
          row.id,
          row.depth,
          row.parentId,
          row.getValue('amount'),
          row.getAllCells().map((cell: any) => cell.getIsGrouped()),
        ])
    const flat = read()

    table.setGrouping(['team'])
    const grouped = read()
    expect(grouped.map((row: any) => row[0])).toEqual(['team:x', 'team:y'])
    expect(grouped.map((row: any) => row[3])).toEqual([7, 5])

    table.setGrouping([])
    expect(read()).toEqual(flat)
    table.setGrouping(['team'])
    expect(read()).toEqual(grouped)
  })
})
