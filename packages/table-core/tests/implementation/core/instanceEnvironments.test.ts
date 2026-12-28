import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  assignPrototypeAPIs,
  columnVisibilityFeature,
  constructTable,
} from '../../../src'
import { testFeatures } from '../../fixtures/features'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

function makeTable(feature: any = {}, options: any = {}): any {
  return constructTable({
    features: testFeatures({ columnVisibilityFeature, feature }),
    data: [{ name: 'Ada', team: 'x' }],
    columns: [{ accessorKey: 'name' }, { accessorKey: 'team' }],
    ...options,
  })
}

it('constructs a table and reads cells without a process global', () => {
  vi.stubGlobal('process', undefined)
  try {
    const table = makeTable()
    const row = table.getRowModel().rows[0]
    expect(row.getVisibleCells()[0].getValue()).toBe('Ada')
  } finally {
    vi.unstubAllGlobals()
  }
})

// Development builds log memos, so they can take another path
describe.each(['development', 'production'])('memos in %s', (mode) => {
  it('keep their results until a dependency changes', () => {
    vi.stubEnv('NODE_ENV', mode)
    const table = makeTable()
    const row = table.getRowModel().rows[0]
    const header = table.getHeaderGroups()[0].headers[0]
    const cells = row.getVisibleCells()
    const cell = cells[0]
    const context = cell.getContext()
    const headerContext = header.getContext()

    expect(row.getVisibleCells()).toBe(cells)
    expect(cell.getContext()).toBe(context)
    expect(header.getContext()).toBe(headerContext)
    expect(context.getValue()).toBe('Ada')

    table.setColumnVisibility({ team: false })
    expect(row.getVisibleCells()).not.toBe(cells)
    expect(row.getVisibleCells()).toEqual([cell])
    expect(row.getVisibleCells()[0]).toBe(cell)
    expect(cell.getContext()).toBe(context)
  })

  it('pass arguments and dependencies to the API of a custom feature', () => {
    vi.stubEnv('NODE_ENV', mode)
    const calls: Array<Array<unknown>> = []
    let version = 1
    const table = makeTable({
      assignRowPrototype(prototype: any, t: any) {
        assignPrototypeAPIs('feature' as any, prototype, t, {
          row_getLabel: {
            fn: (...args: Array<any>) => {
              calls.push(args.slice(1))
              return `${args[0].id} ${args.slice(1).join(' ')}`
            },
            memoDeps: (row: any, suffix: any) => [version, suffix, row.id],
          },
        } as any)
      },
    })
    const row = table.getRowModel().rows[0]
    expect(row.getLabel('a')).toBe('0 1 a 0')
    expect(row.getLabel('a')).toBe('0 1 a 0')
    expect(row.getLabel('b')).toBe('0 1 b 0')
    version = 2
    expect(row.getLabel('b')).toBe('0 2 b 0')
    expect(calls).toEqual([
      [1, 'a', '0'],
      [1, 'b', '0'],
      [2, 'b', '0'],
    ])
  })
})

it('logs the memos of rows and cells in development with debugAll', () => {
  vi.stubEnv('NODE_ENV', 'development')
  const log = vi.spyOn(console, 'groupCollapsed').mockImplementation(() => {})
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'trace').mockImplementation(() => {})
  const table = makeTable({}, { debugAll: true })
  const row = table.getRowModel().rows[0]
  log.mockClear()
  row.getVisibleCells()[0].getContext()
  const logs = log.mock.calls.map(([message]) => String(message))
  expect(logs.some((message) => message.includes('row.getVisibleCells'))).toBe(
    true,
  )
  expect(logs.some((message) => message.includes('cell.getContext'))).toBe(true)
})
