---
name: core
description:
  Round-trip .xlsx bytes through a TanStack Spreadsheet workbook with importXlsx
  and exportXlsx. Route the issues/degradation model and the fixed dropped-feature
  list. Use spreadsheet-core for the workbook and value model.
metadata:
  type: integration
  library: '@tanstack/spreadsheet-xlsx'
  library_version: '9.3.1'
requires:
  - '@tanstack/spreadsheet-core#core'
sources:
  - TanStack/table:packages/spreadsheet-xlsx/src/index.ts
  - TanStack/table:packages/spreadsheet-xlsx/src/importer.ts
  - TanStack/table:packages/spreadsheet-xlsx/src/exporter.ts
  - TanStack/table:packages/spreadsheet-xlsx/src/drops.ts
---

# Spreadsheet XLSX import and export

`importXlsx` and `exportXlsx` convert between `.xlsx` bytes and a workbook from
`@tanstack/spreadsheet-core`. Both are synchronous. Import never fails silently:
anything it cannot represent is reported as a structured `Issue`, and the fixed
set of features that never cross over is public data. Load
`@tanstack/spreadsheet-core#core` first for the workbook and value model.

## Import, inspect degradation, export

`importXlsx(data, opts?)` takes `Uint8Array | ArrayBuffer`, optionally reuses
`opts.workbook`, and returns an `ImportResult`:
`{ workbook, sheetNames, issues, summary }`. `exportXlsx(workbook)` returns the
serialized `Uint8Array`.

<!-- skill-snippet:check -->

```ts
import { createWorkbook } from '@tanstack/spreadsheet-core'
import { importXlsx, exportXlsx } from '@tanstack/spreadsheet-xlsx'

const seed = createWorkbook()
seed.addSheet('Sheet1')
seed.applyPatches(seed.setInput({ sheet: 'Sheet1', row: 0, col: 0 }, '=1+1'))

const bytes: Uint8Array = exportXlsx(seed)

const { workbook, sheetNames, issues, summary } = importXlsx(bytes)
console.log(
  `imported ${summary.cells} cells across ${sheetNames.length} sheets`,
)
console.log(`issues: ${summary.issues}`, summary.byKind)

for (const issue of issues) {
  const where = issue.ref
    ? `${issue.ref.sheet}!${issue.ref.row},${issue.ref.col}`
    : 'workbook'
  console.log(`${issue.kind} @ ${where}: ${issue.message}`)
}

// Keep working with the imported workbook, then write it back out.
const roundTripped: Uint8Array = exportXlsx(workbook)
console.log(roundTripped.byteLength)
```

## The non-silent degradation model

- Every per-cell and workbook-level problem is an `Issue`
  (`{ kind, message, ref?, original? }`) collected in `ImportResult.issues`.
  `kind` is one of `unsupported-formula`, `unknown-number-format`,
  `dropped-feature`, `sheet-name-collision`, or `check-failed`. Cell-scoped
  issues carry a `ref` so a UI can highlight the degraded cell; `original`
  keeps the source text (e.g. a formula that could not be imported).
- `summary` aggregates the issues: `{ cells, issues, byKind }`, where `byKind`
  counts issues per `kind`. Surface these totals; do not assume a clean import.
- An unsupported formula keeps its last cached value rather than becoming an
  error, so the grid stays populated while the issue records what was lost.

## What never crosses over

The features that export cannot represent are a fixed, published list, not a
surprise. `DROPPED_FEATURES` is an array of
`DroppedFeature` (`{ label, element?, cellAddressable }`) and
`DROPPED_FEATURES_SENTENCE` is a ready-made prose summary (fonts/fills/borders,
column widths and row heights, data validations, conditional formatting, array
formulas, charts and drawings, pivot tables, and table ranges). Show this to a
user before they export so the loss is explicit.

<!-- skill-snippet:check -->

```ts
import {
  DROPPED_FEATURES,
  DROPPED_FEATURES_SENTENCE,
} from '@tanstack/spreadsheet-xlsx'
import type { DroppedFeature } from '@tanstack/spreadsheet-xlsx'

const addressable: Array<DroppedFeature> = DROPPED_FEATURES.filter(
  (feature) => feature.cellAddressable,
)
console.log(`exporting will drop: ${DROPPED_FEATURES_SENTENCE}`)
console.log(`${addressable.length} of these are addressable to cells`)
```

## API discovery

Inspect `node_modules/@tanstack/spreadsheet-xlsx/dist/index.d.ts`;
`importer.d.ts` carries `ImportResult` and `drops.d.ts` carries
`DroppedFeature` and the fixed drop list.
