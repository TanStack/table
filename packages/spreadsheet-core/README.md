# @tanstack/spreadsheet-core

The headless, framework-agnostic spreadsheet engine behind TanStack Spreadsheet:
A1 addressing, a formula parser, a dependency graph, and a synchronous evaluator —
with errors and pending values as first-class, typed cell values. No UI, no
framework, no DOM; its only dependency is `@tanstack/store`.

```bash
npm install @tanstack/spreadsheet-core
```

```ts
import { createWorkbook } from '@tanstack/spreadsheet-core'

const wb = createWorkbook()
wb.addSheet('s1')
wb.applyPatches(wb.setInput({ sheet: 's1', row: 0, col: 0 }, '=SUM(A2:A5)'))
wb.getCell({ sheet: 's1', row: 0, col: 0 })?.value // the computed value
wb.runFormula('AVERAGE(A2:A5)') // ad-hoc, no cell written
```

The workbook splits into an always-present **kernel** (sheets, mutation/commit,
recalc, dep graph, reactive atoms) and opt-in **capabilities** (formats, merges,
clipboard, fill, provenance, names, async). `new Workbook()` / `createWorkbook()`
enable them all; `constructWorkbook` (from `@tanstack/spreadsheet-core/construct`)
lets you register only what you need and tree-shake the rest.

**Experimental** — ships with TanStack Table and shares its version line; the API
is still settling. See the
[Spreadsheet docs](https://tanstack.com/table/latest/docs/spreadsheet/overview).
