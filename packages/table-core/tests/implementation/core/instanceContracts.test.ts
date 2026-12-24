import { describe, expect, it } from 'vitest'
import {
  aggregationFns,
  columnFilteringFeature,
  columnGroupingFeature,
  columnPinningFeature,
  columnVisibilityFeature,
  constructTable,
  copyInstancePropertiesWithoutMemos,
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
const firstRow = (table: any) => table.getRowModel().rows[0]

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

  it('can replace stock methods without changing other tables', () => {
    const feature: TableFeature = {
      assignRowPrototype: (prototype) => {
        const { getAllCells, getIsSelected } = prototype
        prototype.getAllCells = function (this: any) {
          return getAllCells.call(this).slice(0, 1)
        }
        prototype.getIsSelected = function (this: any) {
          return !getIsSelected.call(this)
        }
      },
      assignCellPrototype: (prototype) => {
        const { getContext, getValue } = prototype
        prototype.getContext = function (this: any) {
          return { ...getContext.call(this), extra: this.id }
        }
        prototype.getValue = function (this: any) {
          return `<${getValue.call(this)}>`
        }
      },
    }
    const plain = [makeTable(), makeTable({}, { feature }), makeTable()]
    const read = (table: any) => {
      const row = firstRow(table)
      const [cell] = row.getAllCells()
      return [
        ids(row.getAllCells()),
        ids(row.getVisibleCells()),
        row.getIsSelected(),
        cell.getContext().extra,
        cell.getValue(),
        cell.renderValue(),
        cell.getContext().getValue(),
      ]
    }
    const stock = [
      ['a_name', 'a_team', 'a_amount'],
      ['a_name', 'a_team', 'a_amount'],
      false,
      undefined,
      'Ada',
      'Ada',
      'Ada',
    ]
    expect(plain.map(read)).toEqual([
      stock,
      [['a_name'], ['a_name'], true, 'a_name', '<Ada>', '<Ada>', '<Ada>'],
      stock,
    ])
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

  it('change what a cell returns when they replace row.getValue', () => {
    const row = firstRow(makeTable())
    row.getValue = () => 'draft'
    expect(row.getAllCells()[0].getValue()).toBe('draft')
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

describe('a cell that was rendered', () => {
  const renderedCell = () => {
    const [cell] = firstRow(makeTable()).getAllCells()
    cell.getContext()
    return cell
  }

  it('has the properties that it had before', () => {
    const [cell] = firstRow(makeTable()).getAllCells()
    const keys = Object.keys(cell)
    cell.getContext()
    expect(Object.keys(cell)).toEqual(keys)
  })

  it('works with JSON.stringify', () => {
    expect(JSON.parse(JSON.stringify(renderedCell()))).toMatchObject({
      id: 'a_name',
    })
  })

  it('gives a copy a context of its own', () => {
    const cell = renderedCell()
    const copy: any = copyInstancePropertiesWithoutMemos(
      Object.create(Object.getPrototypeOf(cell)),
      cell,
    )
    expect(copy.getContext().cell).toBe(copy)
    expect(copy.getValue()).toBe('Ada')
  })
})

it('groups cells only while their column is grouped', () => {
  const table = makeTable({ initialState: { grouping: ['team'] } })
  const read = (row: any) =>
    row
      .getAllCells()
      .filter((cell: any) => cell.getIsGrouped())
      .map((cell: any) => cell.column.id)
  const group = firstRow(table)
  expect(read(group)).toEqual(['team'])
  expect(read(table.getCoreRowModel().rows[0])).toEqual([])

  // An event handler can hold the row of an earlier render
  table.setGrouping([])
  expect(read(group)).toEqual([])
})
