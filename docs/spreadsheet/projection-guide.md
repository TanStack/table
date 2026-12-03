---
title: Projecting a Sheet into TanStack Table
---

`@tanstack/spreadsheet-table-v9` projects a workbook sheet into a **TanStack
Table v9** grid. v9 is the only adapter — there is no v8. The projection is thin
on purpose: the workbook stays the source of truth, and the table is a view.

![The demo grid: a formula bar, computed totals, and a runFormula panel evaluating against the model with no cell involved.](./media/grid.png)

The demo's `/grid` route is this projection in action — selection, the formula
bar, fill, and clipboard all flow through the table instance while React only
renders. The `runFormula(…)` panel at the bottom evaluates against the same model
with no cell written, showing the workbook as a headless data engine.

## Rows are pointers into sheet address space

A projected row is not a copy of cell data — it is a pointer to a sheet row.
Column accessors read the **computed** value live from the workbook:

```ts
accessorFn: (row) => workbook.getCell({ sheet, row: row.sheetRow, col })?.value
```

Two consequences fall out for free:

- **Sort-by-computed** — sorting uses the accessor's computed value, so a column
  of formulas sorts by result, not by formula text.
- **Anchored A1 addressing** — a row carries its `sheetRow` (its address), stable
  across sorts and windowing, so selection and fill map back to sheet
  coordinates regardless of display order.

## Building a table

```ts
import { createSpreadsheetTable } from '@tanstack/spreadsheet-table-v9'

const table = createSpreadsheetTable(workbook, {
  sheet: 's1',
  rows: { from: 0, to: 200 }, // the visible window
  cols: { from: 0, to: 26 },
})
```

The returned value is a standard v9 `Table` with the spreadsheet verbs attached,
acting on the current selection / focused cell:

```ts
table.getFormulaBarValue()
table.commitFocusedCell('=A1+B1')
table.fillDown() // fillUp / fillRight / fillLeft
table.copySelection() // → Clipboard
table.pasteToSelection(clip)
table.mergeSelection() // unmergeSelection, getMerges, getMergeAt
table.getSelectionRect()
```

Merges are **read from the workbook** (`getMerges`), the single source of truth —
no adapter-local copy. (`SharedState` is internal plumbing, not exported.)

## Reactivity — the adapter subscribes to the workbook

The adapter subscribes to the workbook itself and rebuilds its row model on every
commit, so an **external edit** — another view, an agent tool, an async settle —
appears in an open grid without calling one of the table's own verbs. The old
manual `invalidate()` per verb is gone; `table.refresh()` is the same rebuild,
exposed for the rare host-driven mutation, and `table.destroy()` detaches the
subscription when the table is discarded.

In React this is wired for you by `useInteriorTableComponent` (see the
[React guide](./react-guide.md)).

## Documented deviation: multi-region selection

A disjoint multi-region selection collapses to its **bounding-box union** before
a verb acts on it (fill/copy/merge operate on one rectangle). This is a
deliberate simplification, not disjoint-region semantics — recorded here and in
the code rather than left silent.
