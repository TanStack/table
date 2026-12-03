---
title: The Agent Surface
---

`@tanstack/spreadsheet-agent` is the one tool surface an agent calls against a
workbook. It is A1-addressed, reads the real dependency graph (no formula
re-parsing), returns plain data, and composes into any agent framework. There is
no second, library-shaped toolkit — this is the single door.

![A live Claude agent writing a Code Mode program that calls set_cells to build a budget tracker.](./media/agent-codemode.png)

Above: the demo's `/agent` route. Claude writes a **Code Mode** program (TypeScript
run in a QuickJS-WASM sandbox in the browser) that calls this very tool surface —
`set_cells`, `read_sheet`, `verify` — to build and check the sheet. The model
completion runs server-side, so the API key never reaches the browser; the
generated code runs sandboxed in it.

## The tools

```ts
import {
  setCells,
  readSheet,
  explain,
  listErrors,
  listPending,
  listFunctions,
  verify,
} from '@tanstack/spreadsheet-agent'

setCells(wb, [
  { a1: 'A1', input: '10' },
  { a1: 'A2', input: '=A1*2' },
]) // one batched transaction → one recalc

readSheet(wb, 's1') // [{ a1, input, value, kind }, …]
explain(wb, 'A2') // { value, input, precedents, precedentRanges, dependents } — all A1
listErrors(wb) // [{ a1, code }]
listPending(wb) // ['B3', …]
listFunctions(wb) // the function catalog (with origin + callSites)
```

`explain` reads `workbook.precedentsOf` / `dependentsOf` directly — it does not
re-parse formulas, and it follows the graph the engine actually computes on.

## Verify composition

`verify` is a **pure** function: it takes the (already settled) workbook plus
the caller's checks and returns a list of [`Issue`](./xlsx-fidelity.md)s — the
same shared type XLSX import produces. Sequencing is the caller's ordinary async
code, shown explicitly:

```ts
build(wb) // your edits, e.g. setCells(...)
await wb.settle() // let async cells resolve
const issues = verify(wb, {
  sheet: 's1',
  checks: [{ label: 'total is 30', ok: total(wb) === 30 }],
})
if (issues.length) {
  /* failing checks + unexpected error cells, each with a message (and ref) */
}
```

There is no `buildAndVerify` hybrid: `verify` verifies, `settle` settles, and
your code composes them.

## Framework tool definitions

`spreadsheetTools(wb)` returns framework-agnostic specs
(`{ name, description, parameters, execute }`) you map onto your framework's tool
definition — e.g. TanStack AI's `toolDefinition`. The demo's `/agent` route
dogfoods exactly this surface: its `set_cells` / `read_sheet` / `verify` tool
bodies call these functions rather than re-implementing workbook access.

## With Code Mode

Authoring a Code Mode function (`@tanstack/spreadsheet-codemode`:
`stageFunction` → `approveAndRegister`) and calling the agent tools fit together:
the agent builds the sheet with `setCells`, authors a function (staged + example
-gated), a human approves registration, and `verify` confirms the result before
a diff is shown. Code Mode is authoring; the agent surface is read/edit/verify.
