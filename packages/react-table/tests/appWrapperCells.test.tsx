// @vitest-environment jsdom

import { cleanup, render } from '@testing-library/react'
import * as React from 'react'
import { afterEach, expect, test } from 'vitest'
import {
  createTableHook,
  createTableHookContexts,
  tableFeatures,
  useTable,
} from '../src'

type Person = { name: string }

const features = tableFeatures({})
const contexts = createTableHookContexts<typeof features, Person>()
const hook = createTableHook({
  features,
  ...contexts,
  cellComponents: { Label: () => <i>{contexts.useCellContext().id}</i> },
  headerComponents: { Label: () => <b>{contexts.useHeaderContext().id}</b> },
})
const data: Array<Person> = [{ name: 'Ada' }]
const helper = hook.createAppColumnHelper<Person>()
const columns = helper.columns([
  helper.accessor('name', {
    header: () => 'Head',
    footer: () => 'Foot',
    cell: ({ cell }) => <cell.Label />,
  }),
])

afterEach(cleanup)

test('App wrappers accept the cells and headers of another table', () => {
  function App() {
    const table = hook.useAppTable({ data, columns })
    const other = useTable({ features, data, columns })
    const header = other.getHeaderGroups()[0]!.headers[0]!
    const cell = other.getRowModel().rows[0]!.getAllCells()[0]!
    return (
      <>
        <table.AppHeader header={header}>
          {(item) => (
            <>
              <item.Label />
              <item.FlexRender />
            </>
          )}
        </table.AppHeader>
        <table.AppCell cell={cell}>
          {(item) => <item.FlexRender />}
        </table.AppCell>
        <table.AppFooter header={header}>
          {(item) => <item.FlexRender />}
        </table.AppFooter>
      </>
    )
  }
  const { container } = render(<App />)
  expect(container.innerHTML).toBe('<b>name</b>Head<i>0_name</i>Foot')
})
