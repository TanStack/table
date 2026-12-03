---
title: Quick Start
---

The `Workbook` is the whole model — no UI, framework, or Table dependency (its
only dependency is `@tanstack/store`). This walkthrough builds one and reads it
back, all headless.

## 1. Create a workbook

```ts
import { createWorkbook } from '@tanstack/spreadsheet-core'

const wb = createWorkbook()
```

## 2. Add a sheet

```ts
wb.addSheet('s1')
```

## 3. Set input and commit

Mutation and commit are **separate**. `setInput` returns patches; it does not
apply them. Everything funnels through `applyPatches`, which runs the full
synchronous recalc pipeline and returns once the graph is settled.

```ts
wb.applyPatches(wb.setInput({ sheet: 's1', row: 1, col: 0 }, '10'))
wb.applyPatches(wb.setInput({ sheet: 's1', row: 2, col: 0 }, '20'))
wb.applyPatches(wb.setInput({ sheet: 's1', row: 0, col: 0 }, '=SUM(A2:A5)'))
```

## 4. Read a computed cell

```ts
wb.getCell({ sheet: 's1', row: 0, col: 0 })?.value // 30
```

## 5. Evaluate a formula ad-hoc

`runFormula` evaluates against the workbook's current settled values without
writing a cell or creating dependency edges. A leading `=` is optional; errors
are returned as values.

```ts
wb.runFormula('AVERAGE(A2:A5)') // 15
wb.runFormula('1/0') // { kind: 'error', code: '#DIV/0!' }
```

## Next steps

See the [Workbook API](./workbook-api.md) for the full surface: the function
registry, asynchronous cell equations, display formats, workbook-defined
functions, virtual sheets, undo/redo, and region subscriptions.
