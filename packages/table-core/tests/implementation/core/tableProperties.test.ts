import { expect, it } from 'vitest'
import { assignTableAPIs, constructTable } from '../../../src'
import { testFeatures } from '../../fixtures/features'

function makeTable(name: string): any {
  return constructTable({
    features: testFeatures({}),
    data: [{ name }],
    columns: [{ accessorKey: 'name' }],
  })
}

it('shares the options accessor between tables but not their options', () => {
  const ada = makeTable('Ada')
  const grace = makeTable('Grace')
  const accessor = Object.getOwnPropertyDescriptor(ada, 'options')
  expect(accessor?.get).toBeTypeOf('function')
  // V8 turns every table after the first into a slow dictionary otherwise
  expect(Object.getOwnPropertyDescriptor(grace, 'options')).toEqual(accessor)

  ada.options = { ...ada.options, data: [{ name: 'Linus' }] }
  expect(ada.optionsStore.get()).toBe(ada.options)
  expect(ada.getRowModel().rows[0].getValue('name')).toBe('Linus')
  expect(grace.getRowModel().rows[0].getValue('name')).toBe('Grace')
})

it('assigns table APIs as ordinary properties', () => {
  const table = makeTable('Ada')
  const fn = () => 'hello'
  assignTableAPIs('custom' as never, table, { table_hello: { fn } })
  expect(Object.getOwnPropertyDescriptor(table, 'hello')).toEqual({
    configurable: true,
    enumerable: true,
    value: fn,
    writable: true,
  })
})

it('runs a setter for an API name that is already on the table', () => {
  const table = makeTable('Ada')
  let value: unknown
  Object.defineProperty(table, 'hello', {
    set: (api) => {
      value = api
    },
  })
  const fn = () => 'hello'
  assignTableAPIs('custom' as never, table, { table_hello: { fn } })
  expect(value).toBe(fn)
})
