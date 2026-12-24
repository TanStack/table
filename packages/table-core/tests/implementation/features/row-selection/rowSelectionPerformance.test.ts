import { expect, it } from 'vitest'
import { constructTable, rowSelectionFeature } from '../../../../src'
import { isSubRowSelected } from '../../../../src/static-functions'
import { testFeatures } from '../../../fixtures/features'
import type { RowSelectionState } from '../../../../src'

const features = testFeatures({ rowSelectionFeature })

it('checks for a surviving selection key without enumerating the whole map', () => {
  const table = constructTable({ features, data: [{}], columns: [] })
  let scans = 0
  const track = (selection: RowSelectionState) =>
    new Proxy(selection, {
      ownKeys(target) {
        scans++
        return Reflect.ownKeys(target)
      },
    })

  table.setRowSelection(track({ absent: true }))
  expect(table.getIsSomeRowsSelected()).toBe(true)
  scans = 0
  table.setRowSelection(track({ absent: true, another: true }))
  expect(table.getIsSomeRowsSelected()).toBe(true)
  expect(scans).toBe(0)

  table.setRowSelection({ another: false } as any)
  expect(table.getIsSomeRowsSelected()).toBe(true)
  table.setRowSelection(Object.create({ another: true }))
  expect(table.getIsSomeRowsSelected()).toBe(false)
  table.setRowSelection(Object.defineProperty({}, 'another', { value: true }))
  expect(table.getIsSomeRowsSelected()).toBe(false)
})

it('does not allocate selection caches for leaves', () => {
  const table = constructTable({ features, data: [{}], columns: [] })
  const leaf = table.getRow('0')
  const before = Object.keys(leaf)
  expect(leaf.getIsAllSubRowsSelected()).toBe(false)
  expect(leaf.getIsSomeSelected()).toBe(false)
  expect(Object.keys(leaf)).toEqual(before)
})

it('can clear single selection without reading the previous entries', () => {
  const table = constructTable({
    features,
    data: [{}, {}],
    columns: [],
    enableMultiRowSelection: false,
  })
  let scans = 0
  table.setRowSelection(
    new Proxy(
      { '0': true },
      {
        ownKeys(target) {
          scans++
          return Reflect.ownKeys(target)
        },
      },
    ),
  )
  table.getRow('1').toggleSelected(true)
  expect(table.atoms.rowSelection.get()).toEqual({ '1': true })
  expect(scans).toBe(0)
})

it('keeps unvisited keys in order after a partially matching deselection', () => {
  const table = constructTable({
    features,
    data: ['a', 'b', 'c', 'd'].map((id) => ({ id })),
    columns: [],
    getRowId: (row) => row.id,
    enableRowSelection: (row) => row.id !== 'b',
  })
  const old = Object.freeze({
    a: true,
    missing: true,
    c: true,
    b: false,
    d: true,
    other: true,
  })
  table.setRowSelection(old as any)
  table.toggleAllRowsSelected(false)
  expect(table.getSelectedRowIds()).toEqual(['missing', 'b', 'other'])
  expect(table.atoms.rowSelection.get()['b']).toBe(false)
})

it('uses the row index for repeated sparse selections while preserving row order', () => {
  const table = constructTable({
    features,
    data: Array.from({ length: 1000 }, (_, i) => ({ id: 'row' + i })),
    columns: [],
    getRowId: (row) => row.id,
  })
  table.setRowSelection({ row9: true })
  expect(table.getSelectedRowModel().rows.map((row) => row.id)).toEqual([
    'row9',
  ])
  let probes = 0
  table.setRowSelection(
    new Proxy(
      { row99: true, absent: true, row8: true },
      {
        getOwnPropertyDescriptor(target, key) {
          probes++
          return Reflect.getOwnPropertyDescriptor(target, key)
        },
      },
    ),
  )
  const model = table.getSelectedRowModel()
  expect(model.rows.map((row) => row.id)).toEqual(['row8', 'row99'])
  expect(model.flatRows).toEqual(model.rows)
  expect(model.flatRows).not.toBe(model.rows)
  expect(Object.keys(model.rowsById)).toEqual(['row8', 'row99'])
  expect(probes).toBeLessThan(100)
})

it('keeps duplicate ids and uses the last matching row in rowsById', () => {
  const table = constructTable({
    features,
    data: Array.from({ length: 1000 }, (_, i) => ({ id: 'row' + (i % 500) })),
    columns: [],
    getRowId: (row) => row.id,
  })
  table.setRowSelection({ row9: true })
  table.getSelectedRowModel()
  table.setRowSelection({ row8: true })
  const model = table.getSelectedRowModel()
  expect(model.rows.map((row) => row.index)).toEqual([8, 508])
  expect(model.rowsById['row8']).toBe(model.rows[1])
})

it('does not probe each child after the header has found an empty selection', () => {
  const table = constructTable({
    features,
    data: [{ id: 'root' }],
    columns: [],
    getSubRows: (row) =>
      row.id === 'root'
        ? Array.from({ length: 100 }, (_, i) => ({ id: String(i) }))
        : undefined,
  })
  let probes = 0
  table.setRowSelection(
    new Proxy(
      {},
      {
        getOwnPropertyDescriptor(target, key) {
          probes++
          return Reflect.getOwnPropertyDescriptor(target, key)
        },
      },
    ),
  )
  expect(table.getIsSomeRowsSelected()).toBe(false)
  expect(table.getIsSomePageRowsSelected()).toBe(false)
  expect(table.getRow('0').getIsSomeSelected()).toBe(false)
  expect(probes).toBeLessThan(10)
  table.setRowSelection(Object.defineProperty({}, '0.0', { value: true }))
  expect(table.getIsSomeRowsSelected()).toBe(false)
  expect(table.getIsSomePageRowsSelected()).toBe(true)
  expect(table.getRow('0').getIsSomeSelected()).toBe(true)
})

it('retains off-table ids in key order when the selection is out of row order', () => {
  const table = constructTable({
    features,
    columns: [],
    data: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    getRowId: (row) => row.id,
  })
  const old = Object.freeze({
    c: true,
    missing: false,
    b: true,
    ['__proto__']: true,
    a: false,
    other: true,
  })
  table.setRowSelection(old as any)
  table.toggleAllRowsSelected(false)
  expect(table.getSelectedRowIds()).toEqual(['missing', '__proto__', 'other'])
  expect(table.atoms.rowSelection.get()['missing']).toBe(false)
  expect(table.atoms.rowSelection.get()['__proto__']).toBe(true)
})

it('rechecks sparse selection eligibility when the data or selection changes', () => {
  const data = Array.from({ length: 1000 }, (_, i) => ({ id: 'r' + i }))
  const table = constructTable({
    features,
    columns: [],
    data,
    getRowId: (row) => row.id,
  })
  const select = (...ids: Array<string>) => {
    table.setRowSelection(Object.fromEntries(ids.map((id) => [id, true])))
    return table.getSelectedRowModel().rows.map((row) => row.id)
  }
  // The first read checks the rows, and the second one looks them up by id
  expect(select('r7')).toEqual(['r7'])
  expect(select('r7', 'r1')).toEqual(['r1', 'r7'])
  table.toggleAllRowsSelected(true)
  expect(table.getSelectedRowModel().rows).toHaveLength(1000)
  expect(select('r8', 'r2')).toEqual(['r2', 'r8'])
  expect(select('r7', 'r1')).toEqual(['r1', 'r7'])
  table.setOptions((old) => ({ ...old, data: [...data].reverse() }))
  expect(select('r1', 'r7')).toEqual(['r7', 'r1'])
  expect(select('r2', 'r8')).toEqual(['r8', 'r2'])
})

it('stops listing a selection that is much larger than the loaded rows', () => {
  const table = constructTable({
    features,
    data: Array.from({ length: 500 }, () => ({})),
    columns: [],
  })
  const offPage = Object.fromEntries(
    Array.from({ length: 2000 }, (_, i) => [String(i + 500), true as const]),
  )
  let scans = 0
  for (let i = 0; i < 6; i++) {
    table.setRowSelection(
      new Proxy(
        { ...offPage, [i]: true as const },
        {
          ownKeys(target) {
            scans++
            return Reflect.ownKeys(target)
          },
        },
      ),
    )
    expect(table.getSelectedRowModel().rows.map((row) => row.id)).toEqual([
      String(i),
    ])
  }
  // One initial header read and one attempt at a sparse lookup.
  expect(scans).toBeLessThanOrEqual(2)
})

it('discards selected keys from both ends before copying the remaining entries', () => {
  const table = constructTable({
    features,
    columns: [],
    data: [{ id: 'p' }],
    getRowId: (row) => row.id,
    getSubRows: (row) =>
      row.id === 'p' ? [{ id: 'b' }, { id: 'a' }] : undefined,
  })
  const reads: Array<string> = []
  table.setRowSelection(
    new Proxy({ p: true, kept: true, a: true, b: true } as const, {
      get(target, key, receiver) {
        if (typeof key === 'string') reads.push(key)
        return Reflect.get(target, key, receiver)
      },
    }),
  )
  table.getRow('p').toggleSelected(false)
  expect(table.getSelectedRowIds()).toEqual(['kept'])
  expect(reads).toEqual(['kept'])
})

it('reuses a nested selection scan while keeping the static read independent', () => {
  const table = constructTable({
    features,
    data: [{ id: 'root' }],
    columns: [],
    getRowId: (row) => row.id,
    getSubRows: (row) =>
      row.id === 'root'
        ? [{ id: 'parent' }]
        : row.id === 'parent'
          ? [{ id: 'leaf' }]
          : undefined,
  })
  let reads = 0
  table.setRowSelection({
    parent: true,
    get leaf(): true {
      reads++
      return true
    },
  })
  expect(table.getRow('root').getIsAllSubRowsSelected()).toBe(true)
  const parent = table.getRow('parent')
  expect(parent.getIsSomeSelected()).toBe(false)
  expect(parent.getIsAllSubRowsSelected()).toBe(true)
  expect(reads).toBe(1)
  expect(isSubRowSelected(parent)).toBe('all')
  expect(reads).toBe(2)
})

it('does not keep old selections on parents that a scan did not reach', () => {
  const table = constructTable({
    features,
    data: [{ id: 'root' }],
    columns: [],
    getRowId: (row) => row.id,
    getSubRows: (row): Array<{ id: string }> | undefined =>
      row.id === 'root'
        ? [{ id: 'p0' }, { id: 'p1' }, { id: 'p2' }]
        : row.id.startsWith('p')
          ? [{ id: 'leaf-' + row.id }]
          : undefined,
  })
  const root = table.getRow('root')
  const oldSelections: Array<unknown> = []
  table.toggleAllRowsSelected(true)
  expect(root.getIsAllSubRowsSelected()).toBe(true)
  // The scan stops at the first deselected parent, so it reaches one less each
  // time. `p0` stays selected, because a scan without any match reaches them all.
  for (const id of ['p2', 'p1']) {
    oldSelections.push(table.atoms.rowSelection.get())
    table.getRow(id).toggleSelected(false)
    expect(root.getIsSomeSelected()).toBe(true)
  }
  for (const parent of root.subRows) {
    const values: Array<unknown> = Object.values(parent)
    for (const selection of oldSelections) {
      expect(values.includes(selection)).toBe(false)
    }
  }
})
