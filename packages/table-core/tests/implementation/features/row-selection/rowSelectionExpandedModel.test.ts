import { describe, expect, it } from 'vitest'
import {
  constructTable,
  createExpandedRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  rowExpandingFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
} from '../../../../src'
import { selectRowsFn } from '../../../../src/static-functions'
import { testFeatures } from '../../../fixtures/features'

const features = testFeatures({
  expandedRowModel: createExpandedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  rowExpandingFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
})

interface Item {
  id: string
  value: number
  subRows?: Array<Item>
}

// The sub-rows of `p` change places when sorted, so `b` is displayed at the
// position that its `index` names.
function makeTable(flatRowCount: number) {
  const flatRows = Array.from({ length: flatRowCount }, (_, value) => ({
    id: `r${value}`,
    value,
  }))
  return constructTable<typeof features, Item>({
    features,
    columns: [
      {
        id: 'value',
        accessorKey: 'value',
        sortFn: (a, b) => a.original.value - b.original.value,
      },
    ],
    data: [
      {
        id: 'p',
        value: -1,
        subRows: [
          { id: 'a', value: 2 },
          { id: 'b', value: 1 },
        ],
      },
      ...flatRows,
    ],
    getRowId: (row) => row.id,
    getSubRows: (row) => row.subRows,
    initialState: {
      expanded: true,
      pagination: { pageIndex: 0, pageSize: 5000 },
      rowSelection: { b: true },
      sorting: [{ id: 'value', desc: false }],
    },
  })
}

describe('selectRowsFn for the displayed rows of an expanded tree', () => {
  it.each([10, 2000])(
    'returns the same rows for a table with %i more rows',
    (flatRowCount) => {
      const table = makeTable(flatRowCount)
      for (const rowModel of [
        table.getExpandedRowModel(),
        table.getPaginatedRowModel(),
      ]) {
        const selected = selectRowsFn(rowModel, table)
        expect(selected.rows.map((row) => row.id)).toEqual(['b'])
        // An expanded row model lists `b` as a row and as a sub-row of `p`
        expect(selected.flatRows.map((row) => row.id)).toEqual(['b', 'b'])
        expect(Object.keys(selected.rowsById)).toEqual(['b'])
      }
    },
  )
})
