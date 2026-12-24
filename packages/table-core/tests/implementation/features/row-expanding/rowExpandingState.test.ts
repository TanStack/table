import { describe, expect, it, vi } from 'vitest'
import { constructTable, rowExpandingFeature } from '../../../../src'
import { testFeatures } from '../../../fixtures/features'
import type { ExpandedState, TableOptions } from '../../../../src'

interface Item {
  id: string
  subRows?: Array<Item>
}

const features = testFeatures({ rowExpandingFeature })

const parents = (count: number): Array<Item> =>
  Array.from({ length: count }, (_, i) => ({
    id: `p${i}`,
    subRows: [{ id: `p${i}.c` }],
  }))

const makeTable = (
  data: Array<Item>,
  expanded: ExpandedState,
  options: Partial<TableOptions<typeof features, Item>> = {},
) =>
  constructTable<typeof features, Item>({
    features,
    columns: [{ id: 'id', accessorKey: 'id' }],
    data,
    getRowId: (item) => item.id,
    getSubRows: (item) => item.subRows,
    initialState: { expanded },
    ...options,
  })

// Counts how often a map's keys are listed, which takes time for every key.
const countListings = (ids: Array<string>) => {
  const ownKeys = vi.fn(Reflect.ownKeys)
  const map = Object.fromEntries(ids.map((id) => [id, true]))
  return { map: new Proxy<Record<string, boolean>>(map, { ownKeys }), ownKeys }
}

describe('getIsSomeRowsExpanded', () => {
  it('follows each new expanded map', () => {
    const table = makeTable(parents(3), { p0: true, p1: true, p2: true })
    expect(table.getIsSomeRowsExpanded()).toBe(true)

    for (const id of ['p1', 'p0']) {
      table.getRow(id).toggleExpanded(false)
      expect(table.getIsSomeRowsExpanded()).toBe(true)
    }
    table.getRow('p2').toggleExpanded(false)
    expect(table.getIsSomeRowsExpanded()).toBe(false)

    table.getRow('p0').toggleExpanded(true)
    expect(table.getIsSomeRowsExpanded()).toBe(true)
    table.setExpanded(true)
    expect(table.getIsSomeRowsExpanded()).toBe(true)
    table.setExpanded({})
    expect(table.getIsSomeRowsExpanded()).toBe(false)
  })

  it('ignores ids that are set to false, inherited or not enumerable', () => {
    const table = makeTable(parents(3), { p0: true })
    expect(table.getIsSomeRowsExpanded()).toBe(true)

    table.setExpanded({ p0: false, p1: false } as ExpandedState)
    expect(table.getIsSomeRowsExpanded()).toBe(false)
    table.setExpanded({ p0: false, p1: false, p2: true } as ExpandedState)
    expect(table.getIsSomeRowsExpanded()).toBe(true)
    table.setExpanded(Object.create({ p2: true }) as ExpandedState)
    expect(table.getIsSomeRowsExpanded()).toBe(false)
    table.setExpanded(
      Object.defineProperty({}, 'p2', { value: true }) as ExpandedState,
    )
    expect(table.getIsSomeRowsExpanded()).toBe(false)
  })

  it('sees a map that changed in place', () => {
    const map: Record<string, boolean> = { p0: true }
    const table = makeTable(parents(2), {})
    table.setExpanded(map)
    expect(table.getIsSomeRowsExpanded()).toBe(true)
    delete map.p0
    expect(table.getIsSomeRowsExpanded()).toBe(false)
    map.p1 = true
    expect(table.getIsSomeRowsExpanded()).toBe(true)
  })

  it('does not list the ids again while a known row stays expanded', () => {
    const ids = parents(100).map((item) => item.id)
    const table = makeTable(parents(100), {})
    table.setExpanded(countListings(ids).map)
    table.getIsSomeRowsExpanded()

    const { map, ownKeys } = countListings(ids.slice(1))
    table.setExpanded(map)
    ownKeys.mockClear()
    expect(table.getIsSomeRowsExpanded()).toBe(true)
    expect(table.getIsSomeRowsExpanded()).toBe(true)
    expect(ownKeys).not.toHaveBeenCalled()
  })
})

describe('getIsAllRowsExpanded', () => {
  it('ignores rows that cannot expand', () => {
    const table = makeTable([...parents(2), { id: 'leaf' }], { p0: true })
    expect(table.getIsAllRowsExpanded()).toBe(false)
    table.getRow('p1').toggleExpanded(true)
    expect(table.getIsAllRowsExpanded()).toBe(true)
  })

  it('is false when no row can expand', () => {
    const table = makeTable([{ id: 'leaf' }], { leaf: true })
    expect(table.getIsAllRowsExpanded()).toBe(false)
  })

  it('stops at the first collapsed row', () => {
    const getRowCanExpand = vi.fn(() => true)
    const table = makeTable(parents(100), { p5: true }, { getRowCanExpand })
    table.getRowModel()
    getRowCanExpand.mockClear()
    expect(table.getIsAllRowsExpanded()).toBe(false)
    expect(getRowCanExpand).toHaveBeenCalledTimes(1)
  })

  it('asks getIsRowExpanded when the map has any id', () => {
    const options = { getIsRowExpanded: () => true }
    const state = { p0: false } as ExpandedState
    expect(makeTable(parents(2), state, options).getIsAllRowsExpanded()).toBe(
      true,
    )
    expect(makeTable(parents(2), {}, options).getIsAllRowsExpanded()).toBe(
      false,
    )
  })
})
