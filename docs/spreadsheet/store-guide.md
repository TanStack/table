---
title: TanStack Store Interop
---

`@tanstack/spreadsheet-store` bridges a workbook and `@tanstack/store` in both
directions. Nothing here is a lookalike: facades are real store atoms, and
virtual sheets are first-class.

## Spreadsheet → Store: facades

A cell or region is exposed as a **real** `@tanstack/store` computed atom
(`ReadonlyAtom`), so it composes with other atoms and the framework store hooks.
Read views are genuinely read-only — the type tells the truth.

```ts
import {
  cellValueFacade,
  rangeFacade,
  writeCells,
} from '@tanstack/spreadsheet-store'

const a1 = cellValueFacade(wb, { sheet: 's1', row: 0, col: 0 })
a1.get() // the current value
const sub = a1.subscribe(() => render()) // recomputes on commit
sub.unsubscribe()

rangeFacade(wb, 's1', { r0: 0, c0: 0, r1: 9, c1: 3 }).get() // dense 2D grid

writeCells(wb, [{ ref, value: 42 }]) // the write path — one applyPatches
```

The facades track the workbook's `revision` atom, so they recompute on every
commit (coarser than `subscribeRegion`, which stays the per-region perf
primitive — these are the interop layer). Writes go through `writeCells`.

## Store → Spreadsheet: virtual sheets

Map a `Store` into a read-only virtual sheet a formula can reference by name.

```ts
import { storeSheet } from '@tanstack/spreadsheet-store'

const detach = storeSheet(wb, 'FX', fxStore, (s, row, col) =>
  row === 0 ? (col === 0 ? s.usd : s.eur) : null,
)
// =FX!A1 + FX!B1 recomputes when fxStore changes
detach() // unsubscribe + remove the virtual sheet
```

A store update that re-enters recalc (a cross-boundary cycle) is rejected by the
core; virtual sheets list alongside real sheets (`workbook.listSheets()`) and
read through `getCell` (see the [Workbook API](./workbook-api.md)).

## Tier-1 staging

Write endpoint data into a dedicated **source sheet** as inputs (never a
formula — an injection guard escapes incoming `=`), with provenance and the
staged extent recorded on the workbook. Re-staging a smaller block blanks the
previous extent's tail, so no ghost rows linger.

```ts
import { stageData, provenanceOf } from '@tanstack/spreadsheet-store'

stageData(wb, 'src', rows, {
  provenance: { endpoint: '/api/x', fetchedAt: now },
})
provenanceOf(wb, 'src') // { endpoint, fetchedAt }
```
