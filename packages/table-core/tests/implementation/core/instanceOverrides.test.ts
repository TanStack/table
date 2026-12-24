import { describe, expect, it } from 'vitest'
import {
  columnPinningFeature,
  columnVisibilityFeature,
  constructTable,
} from '../../../src'
import { testFeatures } from '../../fixtures/features'

type Person = { name: string; team: string }

const data: Array<Person> = [
  { name: 'Ada', team: 'x' },
  { name: 'Grace', team: 'x' },
]

const columns = [{ accessorKey: 'name' }, { accessorKey: 'team' }]

function makeTable(feature: any, options: any = {}): any {
  return constructTable({
    features: testFeatures({
      columnPinningFeature,
      columnVisibilityFeature,
      feature,
    }),
    data,
    columns,
    ...options,
  })
}

// A custom feature can replace a built-in API, because it runs after the
// built-in features. Other built-in APIs then use the replacement.
describe('a feature that replaces a built-in API', () => {
  it('changes the value of a cell when it replaces row.getValue', () => {
    const table = makeTable({
      assignRowPrototype(prototype: any) {
        const getValue = prototype.getValue
        prototype.getValue = function (columnId: string) {
          return `edited ${getValue.call(this, columnId)}`
        }
      },
    })
    const cell = table.getRowModel().rows[0].getAllCells()[0]
    expect(cell.getValue()).toBe('edited Ada')
    expect(cell.renderValue()).toBe('edited Ada')
    expect(cell.getContext().getValue()).toBe('edited Ada')
  })

  it('changes the context of a cell when it replaces cell.getValue', () => {
    const table = makeTable({
      assignCellPrototype(prototype: any) {
        const getValue = prototype.getValue
        prototype.getValue = function () {
          return `edited ${getValue.call(this)}`
        }
      },
    })
    const cell = table.getRowModel().rows[0].getAllCells()[0]
    expect(cell.getContext().getValue()).toBe('edited Ada')
    expect(cell.renderValue()).toBe('edited Ada')
  })

  it('changes the visible cells of a row when it replaces column.getIsVisible', () => {
    const table = makeTable({
      assignColumnPrototype(prototype: any) {
        prototype.getIsVisible = function () {
          return this.id !== 'team'
        }
      },
    })
    const row = table.getRowModel().rows[0]
    expect(row.getVisibleCells().map((cell: any) => cell.column.id)).toEqual([
      'name',
    ])
  })
})

describe('an instance whose own API was replaced', () => {
  it('uses row.getValue of the row for the value of a cell', () => {
    const table = makeTable({})
    const row = table.getRowModel().rows[0]
    row.getValue = () => 'draft'
    expect(row.getAllCells()[0].getValue()).toBe('draft')
  })
})

describe('custom features of two tables', () => {
  it('keep state of their own table in their hooks', () => {
    const makeFeature = (label: string) => ({
      assignRowPrototype(prototype: any, table: any) {
        prototype.getLabel = function () {
          return `${label} ${table.options.meta.name} ${this.id}`
        }
      },
      initRowInstanceData(row: any) {
        row.label = label
      },
    })
    const feature = makeFeature('shared')
    const first = makeTable(feature, { meta: { name: 'first' } })
    const firstRow = first.getRowModel().rows[0]
    expect(firstRow.getLabel()).toBe('shared first 0')
    const second = makeTable(feature, { meta: { name: 'second' } })
    const secondRow = second.getRowModel().rows[0]
    expect(secondRow.getLabel()).toBe('shared second 0')
    expect(firstRow.getLabel()).toBe('shared first 0')
    expect([firstRow.label, secondRow.label]).toEqual(['shared', 'shared'])
    expect(firstRow.table).toBe(first)
    expect(secondRow.table).toBe(second)
  })
})
