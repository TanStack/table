import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  columnFilteringFeature,
  constructTable,
  rowSelectionFeature,
} from '../../../../src'
import {
  createTableWorker,
  createWorkerRowModel,
  workerRowModelsFeature,
} from '../../../../src/experimental-worker-plugin'
import { testFeatures } from '../../../fixtures/features'

// A filtered row model from a worker shares the `rowsById` of the core rows, so
// that map also holds the rows that the filter hides.

interface Item {
  id: string
  subRows?: Array<Item>
}

/** A worker that answers each request with the given filtered rows. */
function makeTable(
  data: Array<Item>,
  filtered: unknown,
  enableRowSelection: boolean | (() => boolean) = true,
) {
  let answer = () => {}
  const worker = {
    onmessage: undefined as ((event: { data: unknown }) => void) | undefined,
    postMessage(message: any) {
      if (message.type !== 'process') return
      answer = () =>
        worker.onmessage?.({
          data: {
            type: 'result',
            requestId: message.requestId,
            dataVersion: message.dataVersion,
            stages: { filtered },
            computeMs: 1,
          },
        })
    },
    terminate() {},
  }
  const features = testFeatures({
    columnFilteringFeature,
    rowSelectionFeature,
    workerRowModelsFeature,
    filteredRowModel: createWorkerRowModel(
      createTableWorker({ createWorker: () => worker as unknown as Worker }),
      'filtered',
    ),
  })
  const table = constructTable<typeof features, Item>({
    features,
    autoResetAll: false,
    columns: [{ id: 'id', accessorKey: 'id' }],
    data,
    getRowId: (item) => item.id,
    getSubRows: (item) => item.subRows,
    enableRowSelection,
  })
  table.getFilteredRowModel()
  answer()
  return table
}

const flat = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]
const keepAB = { kind: 'flat', indices: Uint32Array.of(0, 1) }

const tree = [{ id: 'p', subRows: [{ id: 'x' }, { id: 'y' }] }, { id: 'q' }]
const keepPX = { kind: 'tree', children: [{ index: 0, children: [1] }] }

describe('selection with a filtered row model from a worker', () => {
  // The plugin does not start a worker in an environment without this global
  beforeEach(() => {
    vi.stubGlobal('Worker', class {})
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each([
    ['the default option', true],
    ['a predicate', () => true],
  ])('deselects only the visible rows with %s', (_, option) => {
    const table = makeTable(flat, keepAB, option)
    expect(table.getFilteredRowModel().rows.map((row) => row.id)).toEqual([
      'a',
      'b',
    ])
    table.setRowSelection({ a: true, b: true, c: true })
    expect(table.getIsAllRowsSelected()).toBe(true)

    table.toggleAllRowsSelected()
    expect(table.getSelectedRowIds()).toEqual(['c'])
    expect(table.getIsAllRowsSelected()).toBe(false)
    expect(table.getFilteredSelectedRowModel().rows).toEqual([])

    table.toggleAllRowsSelected()
    expect(table.getSelectedRowIds()).toEqual(['c', 'a', 'b'])
  })

  it.each([
    ['the default option', true],
    ['a predicate', () => true],
  ])('deselects only the visible sub-rows with %s', (_, option) => {
    const table = makeTable(tree, keepPX, option)
    expect(table.getFilteredRowModel().flatRows.map((row) => row.id)).toEqual([
      'p',
      'x',
    ])
    table.setRowSelection({ p: true, x: true, y: true, q: true })
    expect(table.getIsAllRowsSelected()).toBe(true)

    table.toggleAllRowsSelected()
    expect(table.getSelectedRowIds()).toEqual(['y', 'q'])

    table.toggleAllRowsSelected()
    expect(table.getSelectedRowIds()).toEqual(['y', 'q', 'p', 'x'])
  })
})
