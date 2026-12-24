import { expect, it } from 'vitest'
import { constructTable } from '../../../src'
import { testFeatures } from '../../fixtures/features'

it('shares the first cell context through proxies and reads method overrides live', () => {
  const table = constructTable({
    features: testFeatures({}),
    data: [{ name: 'Ada' }],
    columns: [{ accessorKey: 'name' }],
  })
  const cell = table.getRowModel().rows[0]!.getAllCells()[0]!
  const keys = Object.keys(cell)
  const proxy = new Proxy(cell, {})
  const context = proxy.getContext()
  expect(Object.keys(cell)).toEqual(keys)
  expect(context.cell).toBe(proxy)
  expect(cell.getContext()).toBe(context)
  const { renderValue } = context
  expect(renderValue()).toBe('Ada')
  cell.getValue = () => 'Grace' as any
  expect(renderValue()).toBe('Grace')
})
