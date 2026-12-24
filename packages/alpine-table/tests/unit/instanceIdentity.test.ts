// @vitest-environment jsdom

import { stockFeatures } from '@tanstack/table-core'
import { expect, test } from 'vitest'
import { createTable } from '../../src/createTable'

test('instances and options return the same reactive objects', () => {
  const table = createTable({
    data: [{ name: 'Ada' }],
    columns: [{ accessorKey: 'name' }],
    features: stockFeatures,
  })
  const row = table.getRowModel().rows[0]!
  const cell = row.getVisibleCells()[0]!
  expect(row.table === table).toBe(true)
  expect(cell.table === table).toBe(true)
  expect(cell.column.table === table).toBe(true)
  expect(cell.getContext().table === table).toBe(true)
  expect(cell.getContext() === cell.getContext()).toBe(true)
  expect(row.getAllCells()[0] === cell).toBe(true)
  expect(table.options.data[0] === row.original).toBe(true)
})
