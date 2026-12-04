---
name: core
description:
  Project a TanStack Spreadsheet workbook onto a TanStack Table v9 instance with
  createSpreadsheetTable. Route the registered features, the sheet-to-rows/columns
  projection, and the spreadsheet verbs. Use spreadsheet-core for the kernel.
metadata:
  type: framework
  library: '@tanstack/spreadsheet-table-v9'
  library_version: '9.3.1'
requires:
  - '@tanstack/spreadsheet-core#core'
sources:
  - TanStack/table:packages/spreadsheet-table-v9/src/index.ts
  - TanStack/table:packages/spreadsheet-table-v9/src/controller.ts
  - TanStack/table:packages/spreadsheet-table-v9/src/features.ts
  - TanStack/table:packages/spreadsheet-table-v9/src/projection.ts
  - TanStack/table:packages/spreadsheet-table-v9/src/types.ts
---

# Spreadsheet Table v9 projection

`createSpreadsheetTable` turns a window of a workbook sheet into a live
TanStack Table v9 instance. The table is a projection: rows and columns are
derived from the sheet, cell values are read from the workbook, and the
instance subscribes to the workbook's revision so external edits rebuild the
row model automatically. Load `@tanstack/spreadsheet-core#core` first for the
workbook kernel and value model.

## Create a table over a sheet window

Pass the `Workbook` and a `SheetTableConfig`. `rows` and `cols` are each an
`IndexRange` — either a count (`50`, meaning `0..49`) or an inclusive
`{ from, to }`. `gutter` adds a row-number column and defaults to `true`.

<!-- skill-snippet:check -->

```ts
import { createWorkbook } from '@tanstack/spreadsheet-core'
import { createSpreadsheetTable } from '@tanstack/spreadsheet-table-v9'
import type { SpreadsheetTable } from '@tanstack/spreadsheet-table-v9'

const workbook = createWorkbook()
workbook.addSheet('Sheet1')
workbook.applyPatches(
  workbook.setInput({ sheet: 'Sheet1', row: 0, col: 0 }, '=1+1'),
)

const table: SpreadsheetTable = createSpreadsheetTable(workbook, {
  sheet: 'Sheet1',
  rows: { from: 0, to: 99 },
  cols: { from: 0, to: 25 },
  gutter: true,
})

for (const row of table.getRowModel().rows) {
  console.log(row.getAllCells().map((cell) => cell.getValue()))
}

table.destroy()
```

## Essential constraints

- The returned `SpreadsheetTable` is `Table<SpreadsheetFeatures,
SheetRowProjection> & SpreadsheetTableApi`. Standard v9 APIs
  (`getRowModel`, `getAllCells`, `getHeaderGroups`) coexist with the
  spreadsheet verbs; read the base table skills via
  `intent load @tanstack/table-core#core` for the headless model.
- The workbook is the single source of truth. Column accessors read
  `workbook.getCell(...)?.value`, and merges are read from the workbook, not
  copied. Edit through the verbs or the workbook — never mutate the projected
  rows.
- Call `table.destroy()` when the table is discarded to release the workbook
  revision subscription. `table.refresh()` forces a rebuild, but is rarely
  needed because commits rebuild automatically.

## Registered features and verbs

`makeSpreadsheetFeatures()` registers the feature set the projection needs:
the store reactivity bindings, `cellSelectionFeature`, `cellSpanningFeature`
(driven by merge spans), `rowSortingFeature`, the core and sorted row models,
and a `SheetColumnMeta` column-meta helper. `createSpreadsheetTable` builds on
that set and attaches a custom `spreadsheetFeature` carrying the verbs, which
act on the current selection / focused cell:

- `getFormulaBarValue()` / `commitFocusedCell(input)` — read and write the
  focused cell's raw input; `commitFocusedCell` returns the `CommitResult` or
  `null` when nothing is focused.
- `fillDown()` / `fillUp()` / `fillRight()` / `fillLeft()` — series fill across
  the selection.
- `copySelection()` / `pasteToSelection(clip)` — clipboard round-trip with
  relative-reference translation.
- `mergeSelection()` / `unmergeSelection()` / `getMerges()` / `getMergeAt(row,
col)` — merge rectangles, read from the workbook.
- `getSpreadsheetSheet()` / `getSelectionRect()` — the projected sheet and the
  current selection as a sheet-coordinate `Rect`.

<!-- skill-snippet:check -->

```ts
import { createWorkbook } from '@tanstack/spreadsheet-core'
import { createSpreadsheetTable } from '@tanstack/spreadsheet-table-v9'

const workbook = createWorkbook()
workbook.addSheet('Sheet1')
const table = createSpreadsheetTable(workbook, {
  sheet: 'Sheet1',
  rows: 50,
  cols: 10,
})

const committed = table.commitFocusedCell('=SUM(A1:A10)')
if (committed) console.log(committed.recalculated.length)
console.log(table.getFormulaBarValue())
console.log(table.getSelectionRect(), table.getMerges().length)
table.destroy()
```

## API discovery

Inspect `node_modules/@tanstack/spreadsheet-table-v9/dist/index.d.ts`;
`controller.d.ts` carries `SpreadsheetTableApi` and `features.d.ts` carries the
registered `SpreadsheetFeatures`.
