---
title: React Bindings
---

`@tanstack/react-spreadsheet` is a thin `useSyncExternalStore` shim over the
workbook's reactive surface. Pick the hook that matches the job.

## Which hook for which job

| Hook                                  | Job                                                                                                                                   | Re-renders on                              |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `useSpreadsheet(wb)`                  | **Workbook level** — the umbrella front door (mirrors `useReactTable`). Returns `{ workbook, revision, getCellValue }`.               | any commit                                 |
| `useSpreadsheetTable(wb, config)`     | **The grid hook** — owns a `createSpreadsheetTable` for a sheet window and drives the grid. From `@tanstack/react-spreadsheet/table`. | table state (selection/focus) + any commit |
| `useCell(wb, ref)`                    | **Granular, whole-cell** — input/formula text, value, format-aware `display`, `pending`. What a custom cell renders from.             | that cell                                  |
| `useCellValue(wb, ref)`               | Granular, raw value only (may be a `PendingValue`). The primitive beneath `useCell`.                                                  | that cell                                  |
| `useSheetValues(wb, { sheet, rect })` | Granular, a dense 2D value grid for a window.                                                                                         | any cell in the region                     |
| `useRevision(wb)`                     | The raw revision counter.                                                                                                             | any commit                                 |

## The grid hook

Lives behind the `@tanstack/react-spreadsheet/table` entry so the root hooks
stay pure workbook bindings — a consumer that only reads cells never pulls in
`@tanstack/spreadsheet-table`.

```tsx
import { useSpreadsheetTable } from '@tanstack/react-spreadsheet/table'

function Grid({ workbook }) {
  const table = useSpreadsheetTable(workbook, {
    sheet: 's1',
    rows: { from: 0, to: 200 },
    cols: { from: 0, to: 26 },
  })
  // call the table verbs directly — commitFocusedCell, fillDown, copySelection, …
  return <table>{/* render table.getRowModel() */}</table>
}
```

The hook owns the table across renders, re-renders on the table's own state and
on workbook commits (so an external edit shows up without a verb), and tears the
table's workbook subscription down (`table.destroy()`) on unmount or rebuild.

## The whole-cell hook

`useCell` is what a custom-UI builder renders from — it hands back the whole cell,
not just the value, with a **format-aware display string** (never a raw
`PendingValue` object or `[object Object]`):

```tsx
function Cell({ workbook, sheet, row, col }) {
  const { input, kind, value, display, pending } = useCell(workbook, {
    sheet,
    row,
    col,
  })
  return <td className={pending ? 'pending' : kind}>{display}</td>
}
```

`display` honours the cell's number format (`workbook.getFormat`) via core's
`formatValue`: a percent cell shows `50.00%`, a pending async cell shows `…`, an
error shows its code.
