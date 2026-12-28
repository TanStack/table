import { describe, expect, it } from 'vitest'
import {
  constructTable,
  createExpandedRowModel,
  rowExpandingFeature,
  rowSelectionFeature,
} from '../../../../src'
import { testFeatures } from '../../../fixtures/features'

// A predicate can read other table state, so what one sub-row getter found
// does not answer for another getter that has not been read yet.

interface Item {
  id: string
  subRows?: Array<Item>
}

const features = testFeatures({
  rowExpandingFeature,
  rowSelectionFeature,
  expandedRowModel: createExpandedRowModel(),
})

/** `b` can be selected only while its parent `p` is expanded. */
const makeTable = () =>
  constructTable<typeof features, Item>({
    features,
    autoResetAll: false,
    columns: [{ id: 'id', accessorKey: 'id' }],
    data: [
      { id: 'g', subRows: [{ id: 'p', subRows: [{ id: 'a' }, { id: 'b' }] }] },
    ],
    getRowId: (item) => item.id,
    getSubRows: (item) => item.subRows,
    enableRowSelection: (row) =>
      row.id !== 'b' || row.table.getRow('p').getIsExpanded(),
    initialState: { rowSelection: { p: true, a: true } },
  })

describe('a predicate that reads the expanded state', () => {
  it('is asked again when the other getter of the row is first read', () => {
    const table = makeTable()
    const parent = table.getRow('p')
    expect(parent.getIsAllSubRowsSelected()).toBe(true)
    parent.toggleExpanded(true)
    expect(parent.getIsSomeSelected()).toBe(true)
    // The getter that was read keeps its answer until the selection changes
    expect(parent.getIsAllSubRowsSelected()).toBe(true)
  })

  it('is asked again when a row above is first read', () => {
    const table = makeTable()
    expect(table.getRow('p').getIsAllSubRowsSelected()).toBe(true)
    expect(table.getRow('p').getIsSomeSelected()).toBe(false)
    table.getRow('p').toggleExpanded(true)
    expect(table.getRow('g').getIsSomeSelected()).toBe(true)
    expect(table.getRow('g').getIsAllSubRowsSelected()).toBe(false)
  })
})
