---
name: core
description:
  Use the TanStack Spreadsheet workbook kernel and capability model. Route cell
  input, patches, computed reads, errors and pending as values, region
  subscriptions, and opt-in capabilities. Load before the react, table-v9, or
  xlsx spreadsheet skills.
metadata:
  type: core
  library: '@tanstack/spreadsheet-core'
  library_version: '9.3.1'
sources:
  - TanStack/table:packages/spreadsheet-core/src/index.ts
  - TanStack/table:packages/spreadsheet-core/src/types.ts
  - TanStack/table:packages/spreadsheet-core/src/workbook.ts
  - TanStack/table:packages/spreadsheet-core/src/kernel.ts
  - TanStack/table:packages/spreadsheet-core/src/construct.ts
  - TanStack/table:packages/spreadsheet-core/src/capability.ts
  - TanStack/table:packages/spreadsheet-core/src/eval.ts
  - TanStack/table:packages/spreadsheet-core/src/capabilities/index.ts
---

# TanStack Spreadsheet core

The workbook is a headless calculation kernel: it owns sheets, cell inputs, the
dependency graph, and recalculation. It has no UI. A renderer, a framework
adapter (`@tanstack/react-spreadsheet`), or a table projection
(`@tanstack/spreadsheet-table-v9`) reads computed values out of it and writes
input strings back in.

## Minimal workbook

`createWorkbook()` (or `new Workbook()`) carries the full builtin function
catalog and every built-in capability. Edits are two steps: `setInput` computes
the input-level `Patch[]` without mutating anything; `applyPatches` runs the
pipeline (update inputs, rebuild dependencies, recalc, notify regions) and
returns a `CommitResult`.

<!-- skill-snippet:check -->

```ts
import { createWorkbook, isErr, isPending } from '@tanstack/spreadsheet-core'
import type { Ref } from '@tanstack/spreadsheet-core'

const workbook = createWorkbook()
workbook.addSheet('Sheet1')

const a1: Ref = { sheet: 'Sheet1', row: 0, col: 0 }
const a2: Ref = { sheet: 'Sheet1', row: 1, col: 0 }
const b1: Ref = { sheet: 'Sheet1', row: 0, col: 1 }

workbook.applyPatches(workbook.setInput(a1, '10'))
workbook.applyPatches(workbook.setInput(a2, '20'))
const result = workbook.applyPatches(workbook.setInput(b1, '=A1+A2'))
console.log(result.recalculated.length)

const cell = workbook.getCell(b1)
if (cell) {
  const value = cell.value
  if (isErr(value)) {
    console.log(`error ${value.code}: ${value.detail ?? ''}`)
  } else if (isPending(value)) {
    console.log('awaiting an async result')
  } else {
    console.log(cell.input, '=>', value) // "=A1+A2" => 30
  }
}
```

## Essential constraints

- A `Ref` is `{ sheet, row, col }` with 0-based `row`/`col`. Address helpers
  (`parseA1`, `formatA1`, `colToLetter`) convert to and from A1 notation; do not
  hand-roll the `row * 16384 + col` packing that `addr` owns.
- Errors and pending are **values, not exceptions**. `CellValue` is
  `number | string | boolean | ErrorValue | PendingValue | null`, where `null`
  is a blank cell. An `ErrorValue` is `{ kind: 'error', code, detail? }`; a
  `PendingValue` is `{ kind: 'pending' }`. Narrow with `isErr`, `isPending`, or
  `isBlocking` before treating a value as a number or string — never
  `try`/`catch` around a read.
- A `Cell.value` is derived and never stored in a `Patch`. Patches carry input
  strings only (`before`/`after`), so undo via `invertPatches` replays inputs
  and recomputes, never stale results.
- `applyPatches` returns `recalculated: Ref[]` across every affected sheet and
  `cycles: Ref[][]` for detected dependency cycles. Read those instead of
  diffing the whole grid.

## Reacting to changes

`subscribeRegion(sheet, rect, cb)` fires when any cell in a rectangle changes
and returns an unsubscribe function. A `Rect` is inclusive 0-based
`{ r0, c0, r1, c1 }`. Use it to invalidate a viewport; a framework adapter wraps
this for you.

<!-- skill-snippet:check -->

```ts
import { createWorkbook } from '@tanstack/spreadsheet-core'
import type { Rect } from '@tanstack/spreadsheet-core'

const workbook = createWorkbook()
workbook.addSheet('Sheet1')
const viewport: Rect = { r0: 0, c0: 0, r1: 99, c1: 25 }

const unsubscribe = workbook.subscribeRegion('Sheet1', viewport, () => {
  console.log('viewport changed; re-read cells')
})
workbook.applyPatches(
  workbook.setInput({ sheet: 'Sheet1', row: 0, col: 0 }, '42'),
)
unsubscribe()
```

## Capabilities

Capability methods (`setFormat`/`getFormat`, `mergeCells`/`getMerges`,
`defineName`/`listNames`, `settle`/`asyncStats`, clipboard, fill, provenance)
are opt-in plugins declared on the workbook. `createWorkbook` / `new Workbook`
include all of them. For a tree-shaken build, use `constructWorkbook` and pass
only the capabilities you need; the return type exposes exactly those methods.

<!-- skill-snippet:check -->

```ts
import { constructWorkbook } from '@tanstack/spreadsheet-core'
import {
  formatsCapability,
  mergesCapability,
} from '@tanstack/spreadsheet-core/capabilities'

const workbook = constructWorkbook({
  capabilities: { formatsCapability, mergesCapability },
})
workbook.addSheet('Sheet1')
workbook.setFormat({ sheet: 'Sheet1', row: 0, col: 0 }, '0.00')
console.log(workbook.getMerges('Sheet1').length)
```

Importing `@tanstack/spreadsheet-core/capabilities/<name>` augments the workbook
type via declaration merging, so omitted capabilities are a type error at the
call site, not a silent `undefined`.

## Load by task

- To drive a workbook from React hooks or render a live grid, load
  `@tanstack/react-spreadsheet#core`.
- To project a sheet onto a TanStack Table v9 instance with selection, fill,
  and merge verbs, load `@tanstack/spreadsheet-table-v9#core`.
- To round-trip `.xlsx` bytes with explicit degradation reporting, load
  `@tanstack/spreadsheet-xlsx#core`.

## Installed API discovery

Start at `node_modules/@tanstack/spreadsheet-core/dist/index.d.ts` and follow
the exported declarations. Capability method types live in
`dist/capabilities/*.d.ts`; value and error shapes live in `dist/types.d.ts`.
