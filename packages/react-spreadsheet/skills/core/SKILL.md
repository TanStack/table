---
name: core
description:
  Drive a TanStack Spreadsheet workbook from React. Route owned vs. provided
  workbooks, revision-tracked cell and region reads, and the /table grid entry.
  Use spreadsheet-core for the kernel and value model.
metadata:
  type: framework
  library: '@tanstack/react-spreadsheet'
  library_version: '9.3.1'
  framework: react
requires:
  - '@tanstack/spreadsheet-core#core'
sources:
  - TanStack/table:packages/react-spreadsheet/src/index.ts
  - TanStack/table:packages/react-spreadsheet/src/hooks.ts
  - TanStack/table:packages/react-spreadsheet/src/table.ts
  - TanStack/table:packages/react-spreadsheet/src/useSpreadsheetTable.ts
---

# React Spreadsheet hooks

Before starting, load `@tanstack/spreadsheet-core#core` for the workbook kernel,
`Ref`/`Rect` addressing, and the error/pending value model. These hooks only
read and subscribe; every edit still goes through the workbook's `setInput` /
`applyPatches`.

## Own or provide the workbook

`useSpreadsheet` is the entry point. Pass a `Workbook` instance to drive one you
already own, or pass `WorkbookOptions` to have the hook construct and own a
workbook for the component's lifetime. Construction is frozen on first render,
so later option changes are ignored. It returns `{ workbook, revision,
getCellValue }`; `revision` re-renders the component on every commit.

<!-- skill-snippet:check -->

```tsx
import { useSpreadsheet, useCellValue } from '@tanstack/react-spreadsheet'
import { isErr } from '@tanstack/spreadsheet-core'
import type { Ref } from '@tanstack/spreadsheet-core'

const a1: Ref = { sheet: 'Sheet1', row: 0, col: 0 }

export function RevenueCell() {
  const { workbook, revision } = useSpreadsheet({})
  const value = useCellValue(workbook, a1)
  const display = isErr(value) ? value.code : String(value ?? '')
  return <output data-revision={revision}>{display}</output>
}
```

`useCellValue(workbook, ref)` returns a `CellValue` that may be an `ErrorValue`
or `PendingValue` object. Narrow it (with `isErr` / `isPending`) before putting
it in JSX; rendering the raw object is a type error and a runtime foot-gun.

## Read a cell view or a region

`useCell(workbook, ref)` returns a `CellView`
(`{ input, kind, value, display, pending }`) with a format-aware `display`
string for a formula bar or editor. `useSheetValues(workbook, { sheet, rect })`
returns a dense `CellValue[][]` snapshot for a viewport, and `useRevision`
subscribes to commits without reading a specific cell.

<!-- skill-snippet:check -->

```tsx
import { useCell, useSheetValues } from '@tanstack/react-spreadsheet'
import type { Workbook, Ref, Rect } from '@tanstack/spreadsheet-core'

const focused: Ref = { sheet: 'Sheet1', row: 0, col: 0 }
const viewport: Rect = { r0: 0, c0: 0, r1: 9, c1: 9 }

export function FormulaBar(props: { workbook: Workbook }) {
  const cell = useCell(props.workbook, focused)
  const rows = useSheetValues(props.workbook, {
    sheet: 'Sheet1',
    rect: viewport,
  })
  return (
    <div>
      <input
        readOnly
        value={cell.input}
        data-pending={cell.pending}
        data-display={cell.display}
      />
      <span>{rows.length} rows loaded</span>
    </div>
  )
}
```

## The /table grid entry

`useSpreadsheetTable` lives behind `@tanstack/react-spreadsheet/table` so cell
readers never pull in `@tanstack/spreadsheet-table-v9`. It takes the same
`(workbook, config)` as `createSpreadsheetTable`, manages the instance across
renders, subscribes to both the table store and the workbook revision, and
tears the subscription down on unmount.

<!-- skill-snippet:check -->

```tsx
import { useSpreadsheetTable } from '@tanstack/react-spreadsheet/table'
import type { Workbook } from '@tanstack/spreadsheet-core'

export function SheetGrid(props: { workbook: Workbook }) {
  const table = useSpreadsheetTable(props.workbook, {
    sheet: 'Sheet1',
    rows: { from: 0, to: 99 },
    cols: { from: 0, to: 25 },
    gutter: true,
  })
  return (
    <table>
      <tbody>
        {table.getRowModel().rows.map((row) => (
          <tr key={row.id}>
            {row.getAllCells().map((cell) => (
              <td key={cell.id}>{String(cell.getValue() ?? '')}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
```

The returned object is a TanStack Table v9 instance with the spreadsheet verbs
(`getFormulaBarValue`, `commitFocusedCell`, `fillDown`, `copySelection`,
`mergeSelection`, …). Load `@tanstack/spreadsheet-table-v9#core` for the verb
semantics, the projection, and the registered features.

## API discovery

Inspect `node_modules/@tanstack/react-spreadsheet/dist/index.d.ts` for the root
hooks and `dist/table.d.ts` for `useSpreadsheetTable`.
