---
title: XLSX Fidelity
---

`@tanstack/spreadsheet-xlsx` imports and exports `.xlsx`. Import stops losing
things silently: what travels travels, what drops is reported, and a degraded
cell is addressable so a UI can highlight it.

```ts
import { importXlsx, exportXlsx } from '@tanstack/spreadsheet-xlsx'

const { workbook, sheetNames, issues, summary } = importXlsx(bytes)
const out = exportXlsx(workbook)
```

## What travels

- **Values and formulas** — supported formulas import live; shared formulas are
  re-anchored per cell.
- **Number formats** — per-cell number-format codes round-trip.
- **Merges** — `<mergeCell>` ranges import into the workbook's merge state and
  export back (they are core state now, not an adapter copy).
- **Defined names** — workbook- and sheet-scoped (`localSheetId`) names import as
  workbook defined names and export back; a formula referencing a name stays
  live after import.

A workbook with merges and defined names round-trips through export → import
intact.

## The `ImportResult`

```ts
interface ImportResult {
  workbook: Workbook
  sheetNames: string[]
  issues: Issue[] // cell-by-cell + workbook-level problems
  summary: { cells: number; issues: number; byKind: Record<string, number> }
}
```

Each `Issue` (the shared core type, also used by the agent `verify` surface)
carries a machine-readable `kind`, a human `message`, the affected cell (`ref`,
A1-addressable) where cell-scoped, and the `original` content where relevant —
enough to paint the degraded cells red and say why.

| Issue kind              | Raised when                                                                                                                            |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `unsupported-formula`   | A formula uses a function the engine doesn't have — its **last cached value** is kept, and the original formula text is on `original`. |
| `unknown-number-format` | A cell references a number-format id we don't recognise.                                                                               |
| `dropped-feature`       | A present-but-unsupported feature (see below), including array formulas (kept as their cached value) and un-importable defined names.  |

## The cached-value fallback

An unsupported formula is not dropped — the cell keeps the **cached value** the
file carried, so the number a customer saw in Excel survives, and the loss is
reported as an `unsupported-formula` issue rather than hidden. Export writes
`<calcPr fullCalcOnLoad="1"/>`, so Excel recalculates on open: a cell exported
without a cached value (e.g. a still-pending async cell) shows a real number,
never a bare formula displayed as `0`.

## What drops

The drop list is a single shared source (`DROPPED_FEATURES`), referenced by both
import and export so they cannot disagree. Import **detects and reports** the
cell-addressable ones it finds; the rest are documented:

- fonts, fills, and borders; column widths and row heights
- data validations; conditional formatting
- array formulas (imported as their cached value)
- charts and drawings; pivot tables; table (list) ranges

## Other fidelity fixes

- **1904 date system** — import honours the `date1904` workbook flag: a
  date-formatted serial is shifted by 1462 days into the engine's 1900 system,
  so a 1904-file's dates land on the right day (no silent ~4-year drift).
- **Atomic import** — sheet names are validated up front; a duplicate or
  colliding name throws **before any sheet is added**, so a bad file never
  leaves a half-imported workbook.
