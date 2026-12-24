import { describe, expect, it } from 'vitest'
import {
  assignPrototypeAPIs,
  columnFacetingFeature,
  columnGroupingFeature,
  columnOrderingFeature,
  columnVisibilityFeature,
  constructRow,
  constructTable,
  copyInstancePropertiesWithoutMemos,
  createFacetedUniqueValues,
  createGroupedRowModel,
  createSortedRowModel,
  rowPinningFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFns,
} from '../../../src'
import { rebuildRowModel } from '../../../src/worker/rebuildRowModel'
import { testFeatures } from '../../fixtures/features'
import type { Row_CoreProperties, TableFeature } from '../../../src'

interface Person {
  id: string
  name: string
  team: string
  children?: Array<Person>
}

const makeData = (): Array<Person> => [
  {
    id: 'a',
    name: 'Ada',
    team: 'x',
    children: [
      { id: 'a1', name: 'Zed', team: 'x' },
      { id: 'a2', name: 'Amy', team: 'y' },
    ],
  },
  { id: 'b', name: 'Bob', team: 'y' },
]

const columns: Array<any> = [
  { id: 'name', accessorKey: 'name' },
  { id: 'team', accessorKey: 'team' },
]

const stockFeatures = {
  columnGroupingFeature,
  columnOrderingFeature,
  columnVisibilityFeature,
  rowSelectionFeature,
  rowSortingFeature,
  groupedRowModel: createGroupedRowModel(),
  sortedRowModel: createSortedRowModel(),
  sortFns,
}

function makeTable(options: Record<string, any> = {}, features: any = {}): any {
  return constructTable({
    features: testFeatures({ ...stockFeatures, ...features }),
    data: makeData(),
    columns,
    getRowId: (person: any) => person.id,
    getSubRows: (person: any) => person.children,
    ...options,
  } as any)
}

const ids = (items: Array<any>) => items.map((item) => item.id)
const firstRow = (table: any) => table.getRowModel().rows[0]

describe('prototype hooks of custom features', () => {
  const makeTwo = (feature: TableFeature) =>
    ['first', 'second'].map((tag) => makeTable({ meta: { tag } }, { feature }))

  it('receive their own table when they take rest arguments', () => {
    // A wrapper that forwards the arguments has a function length of 0
    const inner = (prototype: any, table: any) => {
      prototype.getTag = () => table.options.meta.tag
    }
    const tables = makeTwo({
      assignRowPrototype: (...args) => inner(...args),
      assignCellPrototype: (...args) => inner(...args),
    })
    for (const read of [
      firstRow,
      (table: any) => firstRow(table).getAllCells()[0],
    ]) {
      expect(tables.map((table) => read(table).getTag())).toEqual([
        'first',
        'second',
      ])
    }
  })

  it('receive their own table when the table parameter has a default', () => {
    const tables = makeTwo({
      assignRowPrototype: (prototype, table = undefined as any) => {
        prototype.getTag = () => (table.options.meta as any).tag
      },
    })
    expect(tables.map((table) => firstRow(table).getTag())).toEqual([
      'first',
      'second',
    ])
  })

  it('keep state of their own for each table', () => {
    const tables = makeTwo({
      assignRowPrototype: (prototype) => {
        const notes = new Map<string, string>()
        prototype.note = function (this: any, note?: string) {
          if (note) notes.set(this.id, note)
          return notes.get(this.id)
        }
      },
    })
    firstRow(tables[0]).note('hi')
    expect(tables.map((table) => firstRow(table).note())).toEqual([
      'hi',
      undefined,
    ])
  })

  it('can read the table from the prototype', () => {
    const tables = makeTwo({
      assignRowPrototype: (prototype) => {
        const { table } = prototype
        prototype.getTag = () => table.options.meta.tag
      },
      assignColumnPrototype: (prototype) => {
        const { table } = prototype
        prototype.getTag = () => table.options.meta.tag
      },
    })
    expect(tables.map((table) => firstRow(table).getTag())).toEqual([
      'first',
      'second',
    ])
    expect(tables.map((table) => table.getColumn('name').getTag())).toEqual([
      'first',
      'second',
    ])
  })

  it('run as methods of their feature', () => {
    class LabelFeature {
      constructor(private label: string) {}
      assignRowPrototype(prototype: Record<string, any>) {
        const { label } = this
        prototype.getLabel = () => label
      }
    }
    const tables = ['one', 'two'].map((label) =>
      makeTable({}, { labelFeature: new LabelFeature(label) }),
    )
    expect(tables.map((table) => firstRow(table).getLabel())).toEqual([
      'one',
      'two',
    ])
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
      ['a_name', 'a_team'],
      ['a_name', 'a_team'],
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

  it('keep memoized APIs apart when tables share a feature', () => {
    const feature: TableFeature = {
      assignRowPrototype: (prototype, table) => {
        assignPrototypeAPIs('feature' as never, prototype, table, {
          row_getTag: {
            fn: (row: any) => [row.table.options.meta.tag, row.id],
            memoDeps: (row: any) => [row.table.options.meta],
          },
        })
      },
    }
    const tables = makeTwo(feature)
    expect(tables.map((table) => firstRow(table).getTag())).toEqual([
      ['first', 'a'],
      ['second', 'a'],
    ])
    const tag = firstRow(tables[0]).getTag()
    expect(firstRow(tables[0]).getTag()).toBe(tag)
  })
})

describe('the value cache of a row', () => {
  it('can be replaced and edited, as editing UIs do', () => {
    const table = makeTable()
    const row = constructRow(
      table,
      'draft',
      { id: 'draft', name: '', team: '' },
      -1,
      0,
    ) as any
    const [name] = row.getAllCells()
    expect(name.getValue()).toBe('')

    row._valuesCache[name.column.id] = 'Edited'
    expect(name.getValue()).toBe('Edited')
    expect(row.getValue('name')).toBe('Edited')
    expect({ ...row._valuesCache }).toEqual({ name: 'Edited' })

    row._valuesCache = {}
    expect(name.getValue()).toBe('')
  })

  it('is shared by a row and the copy that sorting makes of it', () => {
    const table = makeTable()
    const row = table.getCoreRowModel().rowsById.a
    table.setSorting([{ id: 'name', desc: false }])
    const copy = table
      .getRowModel()
      .rows.find((candidate: any) => candidate.id === 'a')
    expect(copy).not.toBe(row)
    copy._valuesCache.name = 'Edited'
    expect(row.getValue('name')).toBe('Edited')
  })
})

describe('cells and columns over time', () => {
  it('reads the current column definition through a cell from before', () => {
    const table = makeTable()
    const [oldCell] = table.getRowModel().rows[1].getAllCells()
    table.setOptions((old: any) => ({
      ...old,
      columns: [
        { id: 'name', accessorFn: (person: Person) => person.name.length },
        columns[1],
      ],
    }))
    // An event handler can hold the cell of an earlier render
    expect(oldCell.getValue()).toBe(3)
    const row = table.getRowModel().rows[1]
    expect(row.getAllCells()[0].getValue()).toBe(3)
  })

  it('returns the same cells when a column comes back after other changes', () => {
    const table = makeTable({ groupedColumnMode: 'remove' })
    const row = table.getCoreRowModel().rowsById.b
    const cells = row.getAllCells()
    cells[1].note = 'kept'

    table.setGrouping(['team'])
    expect(ids(row.getAllCells())).toEqual(['b_name'])
    table.setGrouping(['name'])
    expect(ids(row.getAllCells())).toEqual(['b_team'])
    expect(row.getAllCells()[0]).toBe(cells[1])
    table.setGrouping(['name', 'team'])
    expect(row.getAllCells()).toEqual([])
    table.setGrouping([])
    table.setColumnOrder(['team', 'name'])
    expect(row.getAllCells()[0]).toBe(cells[1])
    expect(row.getAllCells()[1]).toBe(cells[0])
    expect(row.getAllCells()[0].note).toBe('kept')
  })
})

describe('copies that an app makes', () => {
  it('keep working when they copy the own properties and the prototype', () => {
    const table = makeTable()
    const row = firstRow(table)
    const copy = Object.assign(Object.create(Object.getPrototypeOf(row)), row, {
      id: 'copy',
    })
    expect(copy.table).toBe(table)
    expect(copy.getValue('name')).toBe('Ada')
    expect(copy.getIsSelected()).toBe(false)
    table.setRowSelection({ copy: true })
    expect(copy.getIsSelected()).toBe(true)
    expect(row.getIsSelected()).toBe(false)
    expect(ids(copy.getAllCells())).toEqual(['copy_name', 'copy_team'])
  })

  it('keep their table when the exported helper copies them', () => {
    const table = makeTable()
    const row = firstRow(table)
    row.getAllCells()
    const copy: any = copyInstancePropertiesWithoutMemos(
      Object.create(Object.getPrototypeOf(row)),
      row,
    )
    expect(copy.table).toBe(table)
    expect(copy.getValue('team')).toBe('x')
    expect(copy.getAllCells()[0].row).toBe(copy)

    const [cell] = row.getAllCells()
    cell.getContext()
    const cellCopy: any = copyInstancePropertiesWithoutMemos(
      Object.create(Object.getPrototypeOf(cell)),
      cell,
    )
    expect(cellCopy.table).toBe(table)
    expect(cellCopy.getContext().cell).toBe(cellCopy)
    expect(cellCopy.getValue()).toBe('Ada')
  })

  it('read through to the original when they inherit from it', () => {
    const table = makeTable()
    const row = firstRow(table)
    const derived = Object.create(row, { note: { value: 'mine' } })
    expect(derived.table).toBe(table)
    expect(derived.note).toBe('mine')
    expect(derived.getValue('team')).toBe('x')
    expect(ids(derived.getVisibleCells())).toEqual(['a_name', 'a_team'])
    expect(ids(row.getVisibleCells())).toEqual(['a_name', 'a_team'])
  })
})

describe('rows outside the core pipeline', () => {
  it('keeps the table on parents that the worker result rebuilds', () => {
    const table = makeTable()
    const model = rebuildRowModel(
      table,
      { kind: 'tree', children: [{ index: 0, children: [2, 1] }] } as any,
      'sorted',
    )
    const [parent] = model.rows as Array<any>
    expect(ids(parent.subRows)).toEqual(['a2', 'a1'])
    expect(parent.table).toBe(table)
    expect(ids(parent.getAllCells())).toEqual(['a_name', 'a_team'])
    expect(parent.getIsSelected()).toBe(false)
  })

  it('pins and counts plain rows of a custom core row model', () => {
    const plain = { id: '0', subRows: [], getUniqueValues: () => ['x'] }
    const table = makeTable(
      { initialState: { rowPinning: { top: ['0'], bottom: [] } } },
      {
        columnFacetingFeature,
        rowPinningFeature,
        facetedUniqueValues: createFacetedUniqueValues(),
        coreRowModel: () => () => ({
          rows: [plain],
          flatRows: [plain],
          rowsById: { 0: plain },
        }),
      },
    )
    expect(ids(table.getTopRows())).toEqual(['0'])
    expect(table.getTopRows()[0].position).toBe('top')
    expect([...table.getColumn('team').getFacetedUniqueValues()]).toEqual([
      ['x', 1],
    ])
  })

  it('counts unique values of rows from another table with their own rules', () => {
    const facets = { columnFacetingFeature }
    const source = makeTable(
      {
        columns: [
          {
            id: 'team',
            accessorKey: 'team',
            getUniqueValues: () => ['one', 'two'],
          },
        ],
      },
      facets,
    )
    const table = makeTable(
      {},
      {
        ...facets,
        facetedRowModel: () => () => source.getCoreRowModel(),
        facetedUniqueValues: createFacetedUniqueValues(),
      },
    )
    expect([...table.getColumn('team').getFacetedUniqueValues()]).toEqual([
      ['one', 4],
      ['two', 4],
    ])
  })
})

it('keeps the declared fields of a row', () => {
  // Plugins can name these exported fields
  type Declared = Row_CoreProperties<any, any>
  const read = (row: Declared) => [
    row._cellsCache,
    row._displayIndexCache,
    row._uniqueValuesCache,
    row._valuesCache,
  ]
  expect(read(firstRow(makeTable()))).toHaveLength(4)
})
