import { describe, expect, it, vi } from 'vitest'
import { constructTable, rowSelectionFeature } from '../../../../src'
import {
  table_getIsAllPageRowsSelected,
  table_getIsAllRowsSelected,
  table_getIsSomePageRowsSelected,
  table_toggleAllRowsSelected,
} from '../../../../src/static-functions'
import { testFeatures } from '../../../fixtures/features'
import type { RowSelectionState, TableOptions, Updater } from '../../../../src'

// Option predicates and selection values that apps pass to row selection.

interface Item {
  id: string
  subRows?: Array<Item>
}

const features = testFeatures({ rowSelectionFeature })

type Options = TableOptions<typeof features, Item>

const makeTable = (data: Array<Item>, options: Partial<Options> = {}) =>
  constructTable<typeof features, Item>({
    features,
    columns: [{ id: 'id', accessorKey: 'id' }],
    data,
    getRowId: (item) => item.id,
    getSubRows: (item) => item.subRows,
    ...options,
  })

describe('option predicates written as methods', () => {
  it.each(['all', 'page'])(
    'rechecks the %s header when a stable multi-selection predicate reads new options',
    (scope) => {
      const table = makeTable([{ id: 'a' }, { id: 'b' }, { id: 'c' }], {
        meta: { single: 'b' },
        enableMultiRowSelection(this: Options, row) {
          return row.id !== (this.meta as { single: string }).single
        },
        initialState: { rowSelection: { b: true, c: true } },
      })
      const checked =
        scope === 'all'
          ? table.getIsAllRowsSelected
          : table.getIsAllPageRowsSelected
      expect(checked()).toBe(true)
      table.setOptions((old) => ({ ...old, meta: { single: 'none' } }))
      expect(checked()).toBe(false)
      if (scope === 'all') table.toggleAllRowsSelected()
      else table.toggleAllPageRowsSelected()
      expect(table.getSelectedRowIds().sort()).toEqual(['a', 'b', 'c'])
    },
  )

  it.each(['all', 'page'])(
    'rechecks the %s header when a row becomes selectable',
    (scope) => {
      const table = makeTable([{ id: 'a' }, { id: 'b' }], {
        meta: { locked: 'a' },
        enableRowSelection(this: Options, row) {
          return row.id !== (this.meta as { locked: string }).locked
        },
        initialState: { rowSelection: { b: true } },
      })
      const checked =
        scope === 'all'
          ? table.getIsAllRowsSelected
          : table.getIsAllPageRowsSelected
      expect(checked()).toBe(true)
      table.setOptions((old) => ({ ...old, meta: { locked: 'none' } }))
      expect(checked()).toBe(false)
      if (scope === 'all') table.toggleAllRowsSelected()
      else table.toggleAllPageRowsSelected()
      expect(table.getSelectedRowIds().sort()).toEqual(['a', 'b'])
    },
  )

  it.each(['all', 'page'])(
    'selects the parent when the %s header can no longer reach its child',
    (scope) => {
      const table = makeTable([{ id: 'p', subRows: [{ id: 'c' }] }], {
        meta: { descend: true },
        enableMultiRowSelection: false,
        enableSubRowSelection(this: Options) {
          return (this.meta as { descend: boolean }).descend
        },
        initialState: { rowSelection: { c: true } },
      })
      const checked =
        scope === 'all'
          ? table.getIsAllRowsSelected
          : table.getIsAllPageRowsSelected
      expect(checked()).toBe(true)
      table.setOptions((old) => ({ ...old, meta: { descend: false } }))
      expect(checked()).toBe(false)
      if (scope === 'all') table.toggleAllRowsSelected()
      else table.toggleAllPageRowsSelected()
      expect(table.getSelectedRowIds()).toEqual(['p'])
    },
  )

  it('refreshes a partial page when the selected child becomes disabled', () => {
    let visits = 0
    const table = makeTable(
      [{ id: 'p', subRows: [{ id: 'c' }, { id: 'd' }] }],
      {
        meta: { locked: 'none' },
        enableRowSelection(this: Options, row) {
          visits++
          return row.id !== (this.meta as { locked: string }).locked
        },
        initialState: { rowSelection: { c: true } },
      },
    )
    const parent = table.getRow('p')
    expect(table.getIsSomePageRowsSelected()).toBe(true)
    expect(parent.getIsSomeSelected()).toBe(true)
    table.setOptions((old) => ({ ...old, meta: { locked: 'c' } }))
    visits = 0
    expect(table.getIsSomePageRowsSelected()).toBe(false)
    expect(visits).toBeLessThanOrEqual(3)
    expect(table_getIsSomePageRowsSelected(table)).toBe(false)
    expect(table.getIsSomeRowsSelected()).toBe(true)
  })

  it('can read the table options from enableRowSelection', () => {
    const table = makeTable([{ id: 'a' }, { id: 'b' }], {
      meta: { locked: 'b' },
      enableRowSelection(this: Options, row) {
        return row.id !== (this.meta as { locked: string }).locked
      },
    } as Partial<Options>)

    expect(table.getRow('a').getCanSelect()).toBe(true)
    expect(table.getRow('b').getCanSelect()).toBe(false)

    table.toggleAllRowsSelected(true)
    expect(table.getSelectedRowIds()).toEqual(['a'])
    expect(table.getIsAllRowsSelected()).toBe(true)
    expect(table.getIsSomePageRowsSelected()).toBe(true)

    table.toggleAllPageRowsSelected(false)
    expect(table.getSelectedRowIds()).toEqual([])

    table.getRow('b').toggleSelected(true)
    expect(table.getSelectedRowIds()).toEqual([])
  })

  it('can read the table options from enableSubRowSelection and enableMultiRowSelection', () => {
    const table = makeTable(
      [
        { id: 'p', subRows: [{ id: 'p1' }] },
        { id: 'q', subRows: [{ id: 'q1' }] },
      ],
      {
        meta: { closed: 'q', single: 'q' },
        enableSubRowSelection(this: Options, row) {
          return row.id !== (this.meta as { closed: string }).closed
        },
        enableMultiRowSelection(this: Options, row) {
          return row.id !== (this.meta as { single: string }).single
        },
      } as Partial<Options>,
    )

    expect(table.getRow('p').getCanSelectSubRows()).toBe(true)
    expect(table.getRow('q').getCanSelectSubRows()).toBe(false)
    expect(table.getRow('q').getCanMultiSelect()).toBe(false)

    table.toggleAllRowsSelected(true)
    expect(table.getSelectedRowIds()).toEqual(['q'])
    expect(table.getIsAllRowsSelected()).toBe(true)

    table.setRowSelection({ p: true })
    table.getRow('q').toggleSelected(true)
    expect(table.getSelectedRowIds()).toEqual(['q'])
  })
})

describe('a selection of null, such as an empty localStorage entry', () => {
  const empty = null as unknown as RowSelectionState

  it('reads as nothing selected', () => {
    const table = makeTable([{ id: 'p', subRows: [{ id: 'c' }] }], {
      initialState: { rowSelection: empty },
    })

    expect(table.getIsSomeRowsSelected()).toBe(false)
    expect(table.getIsAllRowsSelected()).toBe(false)
    expect(table.getIsSomePageRowsSelected()).toBe(false)
    expect(table.getIsAllPageRowsSelected()).toBe(false)
    expect(table.getSelectedRowIds()).toEqual([])
    expect(table.getSelectedRowModel().rows).toEqual([])
    expect(table.getRow('c').getIsSelected()).toBe(false)
    expect(table.getRow('p').getIsSomeSelected()).toBe(false)
    expect(table.getRow('p').getIsAllSubRowsSelected()).toBe(false)
  })

  it.each([
    ['a row', { a: true }],
    ['all rows', { a: true, b: true }],
    ['the page', { a: true, b: true }],
  ])('can be replaced by selecting %s', (name, expected) => {
    let selection = empty
    const table = makeTable([{ id: 'a' }, { id: 'b' }], {
      state: { rowSelection: selection },
      onRowSelectionChange: (updater: Updater<RowSelectionState>) => {
        selection = typeof updater === 'function' ? updater(selection) : updater
      },
    })

    if (name === 'a row') table.getRow('a').toggleSelected()
    else if (name === 'all rows') table.toggleAllRowsSelected()
    else table.toggleAllPageRowsSelected()

    expect({ ...selection }).toEqual(expected)
  })

  it('can be deselected and reset', () => {
    const table = makeTable([{ id: 'a' }], {
      initialState: { rowSelection: empty },
    })

    table.resetRowSelection()
    expect({ ...table.atoms.rowSelection.get() }).toEqual({})

    table.setRowSelection(empty)
    table.toggleAllRowsSelected(false)
    expect({ ...table.atoms.rowSelection.get() }).toEqual({})

    table.setRowSelection(empty)
    table.getRow('a').toggleSelected(false)
    expect({ ...table.atoms.rowSelection.get() }).toEqual({})
  })
})

it.each([
  ['a boolean', true],
  ['a predicate', () => true],
])(
  'reads an undefined initial selection as empty when enableRowSelection is %s',
  (_, enableRowSelection) => {
    const table = makeTable([{ id: 'p', subRows: [{ id: 'c' }] }], {
      enableRowSelection,
      initialState: { rowSelection: undefined },
    })
    const parent = table.getRow('p')
    expect(parent.getIsSomeSelected()).toBe(false)
    expect(parent.getIsAllSubRowsSelected()).toBe(false)

    parent.toggleSelected(true)
    expect(parent.getIsAllSubRowsSelected()).toBe(true)
  },
)

// React useTable returns a copy of the table for each render, so an older copy
// can still have the options from before a change.
describe('static functions called with an older copy of the table', () => {
  const setup = () => {
    const table = makeTable([{ id: 'a' }], {
      enableRowSelection: true,
      initialState: { rowSelection: { a: true } },
    })
    const older = { ...table, options: table.options } as any
    table.setOptions((old) => ({ ...old, enableRowSelection: () => false }))
    return { table, older }
  }

  it('do not count a page row that can no longer be selected', () => {
    const { older } = setup()
    expect(table_getIsSomePageRowsSelected(older)).toBe(false)
  })

  it('do not deselect a row that can no longer be selected', () => {
    const { table, older } = setup()
    table_toggleAllRowsSelected(older, false)
    expect(table.getSelectedRowIds()).toEqual(['a'])
  })

  it('use the current multi-selection rule when checking select-all', () => {
    const table = makeTable([{ id: 'a' }, { id: 'b' }])
    const older = { ...table, options: table.options } as any
    table.setOptions((old) => ({ ...old, enableMultiRowSelection: false }))

    table_toggleAllRowsSelected(older, true)
    expect(table.getSelectedRowIds()).toEqual(['b'])
    expect(table_getIsAllRowsSelected(older)).toBe(true)
    expect(table_getIsAllPageRowsSelected(older)).toBe(true)
  })
})

it('debugRows logs the sub-row state in development', () => {
  const group = vi.spyOn(console, 'groupCollapsed').mockReturnValue()
  vi.spyOn(console, 'info').mockReturnValue()
  vi.spyOn(console, 'trace').mockReturnValue()
  vi.stubEnv('NODE_ENV', 'development')
  try {
    const table = makeTable([{ id: 'p', subRows: [{ id: 'c' }] }], {
      debugRows: true,
    })
    table.getRow('p').getIsSomeSelected()
    table.getRow('p').getIsAllSubRowsSelected()
    const lines = group.mock.calls.map(([line]) => String(line))
    for (const name of ['getIsSomeSelected', 'getIsAllSubRowsSelected']) {
      expect(lines.some((line) => line.includes(name))).toBe(true)
    }

    group.mockClear()
    expect(table.getRow('c').getIsSomeSelected()).toBe(false)
    expect(group).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  }
})
