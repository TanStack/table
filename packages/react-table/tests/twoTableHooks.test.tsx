// @vitest-environment jsdom

import { render } from '@testing-library/react'
import * as React from 'react'
import { expect, it } from 'vitest'
import { createTableHook, tableFeatures } from '../src'

// An app can have more than one table hook, with the same features and other
// components under the same names.
it('keeps the components of two table hooks apart on one page', () => {
  const features = tableFeatures({})
  const makeView = (label: string) => {
    const { useAppTable } = createTableHook({
      features,
      cellComponents: { Label: () => <b>{label}</b> },
      headerComponents: { Title: () => <i>{label}</i> },
    })
    return function View() {
      const table = useAppTable({
        data: [{ name: 'Ada' }],
        columns: [{ accessorKey: 'name' }] as any,
      })
      return (
        <table.AppTable>
          {table.getHeaderGroups()[0]!.headers.map((header) => (
            <table.AppHeader header={header} key={header.id}>
              {(h) => <h.Title />}
            </table.AppHeader>
          ))}
          {table.getRowModel().rows.map((row) =>
            row.getAllCells().map((cell) => (
              <table.AppCell cell={cell} key={cell.id}>
                {(c) => (
                  <>
                    <c.Label />
                    <c.FlexRender />
                  </>
                )}
              </table.AppCell>
            )),
          )}
        </table.AppTable>
      )
    }
  }
  const One = makeView('one')
  const Two = makeView('two')

  const { container, rerender } = render(
    <>
      <One />
      <Two />
    </>,
  )
  expect(container.innerHTML).toBe(
    '<i>one</i><b>one</b>Ada<i>two</i><b>two</b>Ada',
  )
  rerender(
    <>
      <One key="a" />
      <Two key="b" />
      <One key="c" />
    </>,
  )
  expect(container.innerHTML).toBe(
    '<i>one</i><b>one</b>Ada<i>two</i><b>two</b>Ada<i>one</i><b>one</b>Ada',
  )
})
