// @vitest-environment jsdom

import {
  columnVisibilityFeature,
  createSortedRowModel,
  rowSortingFeature,
  sortFns,
  tableFeatures,
} from '@tanstack/table-core'
import { act, cleanup, render } from '@testing-library/react'
import * as React from 'react'
import { afterEach, expect, test } from 'vitest'
import { createTableHook, createTableHookContexts } from '../src'

type Person = { id: string; name: string; age: number }

const features = tableFeatures({
  columnVisibilityFeature,
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns,
})

function makeHook(label: string) {
  const contexts = createTableHookContexts<typeof features, Person>()
  return createTableHook({
    features,
    ...contexts,
    cellComponents: {
      Label: () => <i>{`${label}:${contexts.useCellContext().id}`}</i>,
    },
    headerComponents: {
      Label: () => <b>{`${label}:${contexts.useHeaderContext().id}`}</b>,
    },
  })
}

const data: Array<Person> = [
  { id: '1', name: 'Bob', age: 1 },
  { id: '2', name: 'Ada', age: 2 },
]

function makeColumns(hook: ReturnType<typeof makeHook>) {
  const helper = hook.createAppColumnHelper<Person>()
  return helper.columns([
    helper.accessor('name', {
      header: ({ header }) => <header.Label />,
      footer: 'Name footer',
      cell: ({ cell }) => <cell.Label />,
    }),
    helper.accessor('age', {
      header: 'Age',
      footer: 'Age footer',
      cell: (info) => `${info.getValue()} years`,
    }),
  ])
}

afterEach(cleanup)

test('App wrappers pass on the same cell and header objects', () => {
  const hook = makeHook('app')
  const columns = makeColumns(hook)
  const pairs: Array<[unknown, unknown]> = []

  function App() {
    const table = hook.useAppTable({ data, columns })
    const header = table.getHeaderGroups()[0]!.headers[0]!
    const cell = table.getRowModel().rows[0]!.getAllCells()[0]!
    return (
      <table.AppTable>
        <table.AppHeader header={header}>
          {(item) => (pairs.push([item, header]), null)}
        </table.AppHeader>
        <table.AppFooter header={header}>
          {(item) => (pairs.push([item, header]), null)}
        </table.AppFooter>
        <table.AppCell cell={cell}>
          {(item) => (pairs.push([item, cell]), null)}
        </table.AppCell>
      </table.AppTable>
    )
  }
  render(<App />)

  expect(pairs).toHaveLength(3)
  for (const [received, given] of pairs) expect(received).toBe(given)
})

test('one header renders as a header and as a footer, also after an update', () => {
  const hook = makeHook('app')
  const columns = makeColumns(hook)
  let table!: ReturnType<typeof hook.useAppTable<Person>>

  function App() {
    table = hook.useAppTable({ data, columns })
    const { headers } = table.getHeaderGroups()[0]!
    return (
      <table.AppTable>
        <header>
          {headers.map((header) => (
            <table.AppHeader key={header.id} header={header}>
              {(item) => <item.FlexRender />}
            </table.AppHeader>
          ))}
        </header>
        <main>
          {table.getRowModel().rows.map((row) =>
            row.getVisibleCells().map((cell) => (
              <table.AppCell key={cell.id} cell={cell}>
                {(item) => <item.FlexRender />}
              </table.AppCell>
            )),
          )}
        </main>
        <footer>
          {headers.map((header) => (
            <table.AppFooter key={header.id} header={header}>
              {(item) => <item.FlexRender />}
            </table.AppFooter>
          ))}
        </footer>
      </table.AppTable>
    )
  }

  const { container } = render(<App />)
  const read = () =>
    ['header', 'main', 'footer'].map(
      (tag) => container.querySelector(tag)!.textContent,
    )

  expect(read()).toEqual([
    'app:nameAge',
    'app:0_name1 yearsapp:1_name2 years',
    'Name footerAge footer',
  ])

  act(() => table.setSorting([{ id: 'name', desc: false }]))
  expect(read()).toEqual([
    'app:nameAge',
    'app:1_name2 yearsapp:0_name1 years',
    'Name footerAge footer',
  ])

  act(() => table.setColumnVisibility({ age: false }))
  expect(read()).toEqual(['app:name', 'app:1_nameapp:0_name', 'Name footer'])
})

test('hooks that share a features object keep their own components', () => {
  const hooks = [makeHook('first'), makeHook('second')]
  const allColumns = hooks.map(makeColumns)

  function One({ index }: { index: number }) {
    const table = hooks[index]!.useAppTable({
      data,
      columns: allColumns[index]!,
    })
    const header = table.getHeaderGroups()[0]!.headers[0]!
    const cell = table.getRowModel().rows[0]!.getAllCells()[0]!
    return (
      <table.AppTable>
        <table.AppHeader header={header}>
          {(item) => <item.Label />}
        </table.AppHeader>
        <table.AppCell cell={cell}>{(item) => <item.Label />}</table.AppCell>
      </table.AppTable>
    )
  }

  const { container } = render(
    <>
      <One index={0} />
      <One index={1} />
      <One index={0} />
    </>,
  )
  expect(container.textContent).toBe(
    'first:namefirst:0_namesecond:namesecond:0_namefirst:namefirst:0_name',
  )
})
