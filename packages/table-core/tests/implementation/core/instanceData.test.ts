import { describe, expect, it } from 'vitest'
import {
  columnFilteringFeature,
  columnGroupingFeature,
  columnVisibilityFeature,
  constructTable,
  copyInstancePropertiesWithoutMemos,
  createFilteredRowModel,
  createGroupedRowModel,
  createSortedRowModel,
  filterFn_includesString,
  globalFilteringFeature,
  rowSortingFeature,
} from '../../../src'
import { testFeatures } from '../../fixtures/features'

const data = [
  { name: 'Grace', team: 'x' },
  { name: 'Ada', team: 'x' },
  { name: 'Linus', team: 'y' },
]

const columns = [{ accessorKey: 'name' }, { accessorKey: 'team' }]

describe('JSON.stringify', () => {
  it('works on a row and its cells after they were rendered', () => {
    const table: any = constructTable({
      features: testFeatures({ columnVisibilityFeature }),
      data,
      columns,
    })
    const row = table.getRowModel().rows[0]
    for (const cell of row.getVisibleCells()) {
      cell.getContext()
      cell.getValue()
      cell.renderValue()
    }
    row.getLeafRows()
    expect(JSON.parse(JSON.stringify(row))).toMatchObject({
      id: '0',
      original: data[0],
    })
    expect(JSON.parse(JSON.stringify(row.getAllCells()[0]))).toMatchObject({
      id: '0_name',
    })
  })
})

// The first row model is a public option, and nothing asks for `constructRow`
describe('plain rows from a custom core row model', () => {
  class PlainRow {
    subRows: Array<PlainRow> = []
    depth = 0
    constructor(
      readonly id: string,
      readonly index: number,
      readonly original: any,
    ) {}
    getValue(columnId: string) {
      return this.original[columnId]
    }
    getGroupingValue(columnId: string) {
      return this.original[columnId]
    }
    getUniqueValues(columnId: string) {
      return [this.original[columnId]]
    }
    getLeafRows() {
      return []
    }
  }

  function coreRowModel(tree?: boolean) {
    return (table: any) => () => {
      const rows = table.options.data.map(
        (original: any, index: number) =>
          new PlainRow(String(index), index, original),
      )
      const flatRows = [...rows]
      if (tree) {
        rows[0].subRows = rows.splice(1)
        for (const row of rows[0].subRows) row.depth = 1
      }
      return {
        rows,
        flatRows,
        rowsById: Object.fromEntries(flatRows.map((row: any) => [row.id, row])),
      }
    }
  }

  it.each([
    [
      'sorts a tree',
      { sorting: [{ id: 'name', desc: true }], tree: true },
      ['0', ['2', '1']],
    ],
    [
      'sorts and filters a tree',
      {
        columnFilters: [{ id: 'name', value: 'a' }],
        sorting: [{ id: 'name', desc: false }],
        tree: true,
      },
      ['0', ['1']],
    ],
    ['sorts', { sorting: [{ id: 'name', desc: false }] }, ['1', '0', '2']],
    ['filters', { columnFilters: [{ id: 'name', value: 'a' }] }, ['0', '1']],
    [
      'groups and sorts',
      { grouping: ['team'], sorting: [{ id: 'team', desc: true }] },
      ['team:y', ['2'], 'team:x', ['0', '1']],
    ],
    [
      'filters, groups and sorts',
      {
        columnFilters: [{ id: 'name', value: 'a' }],
        grouping: ['team'],
        sorting: [{ id: 'name', desc: false }],
      },
      ['team:x', ['1', '0']],
    ],
  ])('%s', (_, { tree, ...state }: any, expected) => {
    const table: any = constructTable({
      features: testFeatures({
        columnFilteringFeature,
        columnGroupingFeature,
        rowSortingFeature,
        coreRowModel: coreRowModel(tree),
        filteredRowModel: createFilteredRowModel(),
        groupedRowModel: createGroupedRowModel(),
        sortedRowModel: createSortedRowModel(),
        filterFns: { includesString: filterFn_includesString },
      } as any),
      data,
      columns: columns.map((column) => ({
        ...column,
        filterFn: 'includesString',
        sortFn: (a: any, b: any, id: string) =>
          String(a.getValue(id)).localeCompare(String(b.getValue(id))),
      })) as any,
      initialState: state,
    } as any)
    expect(
      table
        .getRowModel()
        .rows.flatMap((row: any) =>
          row.subRows.length
            ? [row.id, row.subRows.map((subRow: any) => subRow.id)]
            : [row.id],
        ),
    ).toEqual(expected)
  })
})

describe('rows that are not read yet', () => {
  it('share the values they compute with a copy', () => {
    let calls = 0
    const table: any = constructTable({
      features: testFeatures({}),
      data,
      columns: [{ id: 'count', accessorFn: () => ++calls }],
    })
    const row = table.getRowModel().rows[0]
    const copy: any = copyInstancePropertiesWithoutMemos(
      Object.create(Object.getPrototypeOf(row)),
      row,
    )
    expect([copy.getValue('count'), row.getValue('count')]).toEqual([1, 1])
  })
})

describe('getRowId', () => {
  it('can read the other table options through this', () => {
    const table: any = constructTable({
      features: testFeatures({}),
      data,
      columns,
      meta: { prefix: 'person' },
      getRowId(this: any, original: any) {
        return `${this.meta.prefix}-${original.name}`
      },
    } as any)
    expect(table.getRowModel().rows[0].id).toBe('person-Grace')
  })
})

describe('two tables with the same features', () => {
  it('keep their rows apart when only one of them filters', () => {
    const makeTable = (features: any) =>
      constructTable({
        features: testFeatures({ globalFilteringFeature, ...features }),
        data,
        columns,
        initialState: { globalFilter: 'a' },
        globalFilterFn: (row: any, id: string, value: string) =>
          String(row.getValue(id)).includes(value),
      } as any) as any
    const plainRow = makeTable({}).getRowModel().rows[0]
    const keys = () => {
      const names: Array<string> = []
      for (const key in plainRow) names.push(key)
      return names
    }
    const before = keys()
    const filtering = makeTable({ filteredRowModel: createFilteredRowModel() })
    expect(filtering.getRowModel().rows.map((row: any) => row.id)).toEqual([
      '0',
      '1',
    ])
    expect(keys()).toEqual(before)
    expect('columnFilters' in plainRow).toBe(false)
  })
})
