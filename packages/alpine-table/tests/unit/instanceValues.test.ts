// @vitest-environment jsdom

import { stockFeatures } from '@tanstack/table-core'
import { expect, test } from 'vitest'
import { createTable } from '../../src/createTable'

test('options and cached values return the same reactive objects as row methods', () => {
  const table = createTable({
    data: [{ person: { name: 'Ada' } }],
    columns: [{ accessorKey: 'person' }],
    features: stockFeatures,
  })
  const row = table.getRowModel().rows[0]!
  const person = row.getValue('person')
  expect.soft(table.options.data[0] === row.original).toBe(true)
  expect.soft(row._valuesCache.person === person).toBe(true)
})
