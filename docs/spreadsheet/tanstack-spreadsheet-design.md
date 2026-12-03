# TanStack Spreadsheet — design spec

Headless spreadsheet model layer, framework-agnostic, connected to TanStack Table
for display via an adapter. Working notes for implementation.

> **Status (as of 2026-11-06).** This is the **original design rationale**
> (written Aug 2026) and is kept as the "why." The **current API** lives in
> [`workbook-api.md`](./workbook-api.md), and the as-built milestone record is
> [`STATUS.md`](../STATUS.md). Where this document and those disagree,
> `workbook-api.md` and the code win. Section 7 (open decisions) is annotated
> below with how each was actually resolved.

---

## 0. Prior art: the existing example

`examples/react/spreadsheet` exists **only on the `beta` branch** of `TanStack/table`
(v9). Not on `main`/v8, not in the docs example nav on tanstack.com.

Deps: `@tanstack/react-table@9.0.0-beta.74`, `@tanstack/react-hotkeys`,
`@tanstack/react-store`, `react-virtual`, React 19, Vite 8, TS 6.

| File                            | Size  | Role                                                              |
| ------------------------------- | ----- | ----------------------------------------------------------------- |
| `SpreadsheetGrid.tsx`           | 47KB  | virtualized grid, freeze panes, hotkeys, drag-select, fill handle |
| `Spreadsheet.tsx`               | 26KB  | ribbon chrome, sheet tabs, fx bar, merges, zoom                   |
| `useGridInteractions.ts`        | 16KB  | interaction API (~30 exports)                                     |
| `spreadsheetModel.ts`           | 14KB  | data gen, TSV parse/serialize, fill-series inference              |
| `useSpreadsheetHistory.ts`      | 3.6KB | patch-based undo/redo                                             |
| `spreadsheetTable.ts`           | 3KB   | v9 feature composition                                            |
| `tests/e2e/spreadsheet.spec.ts` | 29KB  | 22 Playwright tests                                               |

### Already done

- v9 features composed: `cellSelectionFeature`, `cellSpanningFeature`, column
  filtering/pinning/resizing/sizing, row pinning, row sorting. Custom sorted row
  model keeps the field-header row pinned at index 0 through sorts.
- Range selection: drag, shift-extend, ctrl-subtract, column/row header drag,
  `selectAllCells()`.
- Excel keybindings via `@tanstack/react-hotkeys`, scoped so they don't fire
  inside editors: arrows, shift+arrows, Tab/Shift+Tab, Enter/Shift+Enter, F2,
  Del/Backspace, Mod+A/M/Z/Y/Shift+Z.
- Clipboard: TSV serialize/parse with quote escaping and formula-injection guard
  (`'` prefix on `=+@-`). Cut/copy/paste including single-value-fills-range.
- Fill handle with sequence inference (arithmetic numeric steps, ISO date steps,
  cycling fallback).
- Merged cells on `cellSpanningFeature`, incl. merges inside frozen columns and
  clipping at the frozen edge.
- Patch-based undo/redo: `{ rowId, columnId, before, after }`, atomic per command.
- Two-axis virtualization, freeze rows/cols 0–3, column resize with double-click
  auto-fit, 10k x 250 stress dataset, zoom 25–200%, multi-sheet tabs, status-bar
  Count/Sum/Average.

### Not done

- **No formula engine.** The fx bar is a styled value editor; commits go through
  `parseInputValue` (string/number/boolean coercion). No parser, no dep graph,
  no recalc.
- No cell formatting (bold/fill/number formats).
- No insert/delete row or column.
- Data-tab sort buttons are hardcoded `disabled` placeholders.
- Filtering is a single `includesString` text input per column.
- `SpreadsheetColumnMeta.initialType` is seeded but never read.
- No persistence, no file I/O. Clipboard TSV is the only data path in or out.
- Dense `cells: CellValue[]` arrays per row — fine for a demo, wrong for a library.

---

## 1. Existing headless engines (evaluated, not chosen)

|                          | License                   | Shape                                                                                              | Verdict                                                                                                       |
| ------------------------ | ------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| **HyperFormula**         | GPLv3/AGPLv3 + commercial | Full engine: parser, dep graph, recalc, ~400 fns, cross-sheet, named expressions, own CRUD + undo  | Technically the strongest. License disqualifies it — TanStack is MIT                                          |
| **IronCalc**             | MIT/Apache-2.0            | Rust core, `@ironcalc/wasm`. `model.setUserInput(...)` / `evaluate()` / `getCellValueByIndex(...)` | Right license, real dep graph, xlsx in/out. WIP; async init + WASM payload                                    |
| **Formualizer**          | MIT/Apache-2.0            | Rust/WASM, ~320 fns, dep graph                                                                     | Newer, unverified firsthand                                                                                   |
| **fast-formula-parser**  | MIT                       | LL(1) Chevrotain parser + evaluator + standalone `DepParser` for ref extraction                    | Last publish 1.0.19, ~6 years ago. Unmaintained, but small and the `DepParser` is exactly the right primitive |
| **@formulajs/formulajs** | MIT                       | Function library only                                                                              | No parser, no refs, no graph. Pairs with an own parser                                                        |

Decision: build the core. The two maintained permissive options are Rust/WASM;
the mature pure-TS one is GPL. A TS core is also the point of the exercise.

---

## 2. Architecture

The shape below is the as-built 9-package layout (the original sketch of a
single table adapter and a fan of framework adapters is superseded; only the
React adapter exists today — see §6).

```
@tanstack/store
   |
@tanstack/spreadsheet-core          (addresses, parser, dep graph, evaluator, tx)
   |   \   \   \                     <- NO Table dep, NO framework dep
   |    \   \   \__ @tanstack/spreadsheet-packs     (async JEV.* / REST.* packs)
   |     \   \____ @tanstack/spreadsheet-store      (Store interop, virtual sheets)
   |      \_______ @tanstack/spreadsheet-codemode   (Code Mode functions + AI toolkit)
   |      \_______ @tanstack/spreadsheet-xlsx       (.xlsx import/export)
   |
@tanstack/spreadsheet-table-utils   (shared projection helpers)
   |                 |
   |                 \__ @tanstack/spreadsheet-table      -> @tanstack/table-core v8
   |                 \__ @tanstack/spreadsheet-table-v9   -> @tanstack/table-core v9
   |                              |
@tanstack/react-spreadsheet       (useSyncExternalStore shim; v9 adapter under the hood)
   |
Your grid UI
```

`xlsx`, `packs`, `store`, and `codemode` are side packages on core, kept out of
core so nobody pays for them in a bundle that just needs SUM. The two Table
adapters (v8 and v9) share `spreadsheet-table-utils`.

### Non-negotiable

`spreadsheet-core` has exactly one dependency: `@tanstack/store`. It runs in Node,
in a worker, on a serverless function. Any framework adapter is a shim over atom
subscriptions, not a port.

**A spreadsheet is not a table.** Table is row-oriented with columns as schema. A
sheet is a sparse 2D cell store with its own address space and ordering semantics
independent of display ordering. Core owns addressing; Table is a consumer.
Inverting this (putting the sheet inside the table instance) loses server-side
evaluation and every non-Table consumer.

---

## 3. Core modules

### `addr.ts`

A1 <-> `{ sheet, row, col }`. Packed integer cell keys — `(row << 14) | col`
(benchmark against string keys). Ranges as rectangles. Absolute/relative/mixed
ref flags. Ref **translation** (fill/paste) and ref **rewriting** (insert/delete
row/col, `#REF!` invalidation).

### `sheet.ts`

Sparse `Map<CellKey, Cell>`. 10k x 250 is 2.5M slots but a real sheet has ~40k
populated cells.

### `parser.ts`

Tokenizer + Pratt parser -> AST. Pure, zero engine deps. Exported standalone so
it can be used for linting/codegen independently.

### `deps.ts`

Precedents/dependents maps. Range deps need interval indexing or a dirty-rectangle
index — naive rescan-on-edit is O(n) per keystroke and dies on the stress dataset.
Topo sort, cycle detection.

### `eval.ts`

AST walk against a pluggable function registry.

### `tx.ts`

Commands produce patches. `applyPatches` -> dirty set -> recalc -> emit.
Undo/redo is patch inversion.

---

## 4. Core API

```ts
type CellKey = number // (row << 14) | col, packed
type Ref = { sheet: SheetId; row: number; col: number }

interface Cell {
  input: string // "=SUM(A1:A10)" — what the user typed
  ast?: Node // parsed once, cached
  value: CellValue // computed
  error?: FormulaError
}

interface Workbook {
  atoms: { revision: Atom<number>; sheets: Atom<SheetId[]> }
  getCell(ref: Ref): Cell | undefined
  setInput(ref: Ref, input: string): Patch[] // returns, does not apply
  applyPatches(patches: Patch[]): CommitResult
  subscribeRegion(sheet: SheetId, rect: Rect, cb: () => void): () => void
}

interface CommitResult {
  applied: Patch[]
  recalculated: CellKey[]
  cycles: CellKey[][]
}
```

Three invariants:

1. **Mutation and commit are separate.** `setInput` returns patches; it doesn't
   apply them. Undo/redo, collaborative merge, and agent-generated edits all
   funnel through `applyPatches` and get recalc for free.
2. **Computed values are never patches.** They're derived. Putting them in the
   patch stream makes undo replay stale results.
3. **`subscribeRegion` is the perf primitive.** A virtualized grid observes ~2k
   visible cells, not 2.5M. Without it, every keystroke re-renders everything.

---

## 5. Ports

Small injection surface; keeps core deterministic and testable.

```ts
FunctionRegistry // defineFunction({ name, arity, volatile, evaluate })
Clock // NOW(), TODAY()
Rng // RAND() — seeded in tests
Locale // number/date parsing, localized function names
VisibilityPort // optional: isRowVisible(sheetRow): boolean
```

`VisibilityPort` is how the sort/filter problem gets solved without coupling.
Core knows nothing about Table; the adapter implements it from
`table.getRowModel()`. `SUM` ignores it, `SUBTOTAL`/`AGGREGATE` consult it.
Excel semantics fall out correctly.

Persistence is deliberately **not** a port — it's patches out, patches in.

---

## 6. Table adapter

Projection, not ownership. The row object is nearly empty:

```ts
interface SheetRowProjection {
  sheetRow: number
} // that's the whole thing

const columns = sheet.colRange.map((col) =>
  columnHelper.accessor(
    (row) => workbook.getCell({ sheet: id, row: row.sheetRow, col })?.value,
    { id: colId(col), meta: { col, letter: colToLetter(col) } },
  ),
)
```

Because the accessor reads **computed** values, Table's sorting and filtering
operate on results rather than formula text — sort-by-computed for free.

Because row identity is `sheetRow`, sorting reorders display while A1 addressing
stays anchored. The gutter renders `row.original.sheetRow`, so row 847 stays row
847 after a sort. This is the Excel-correct behavior and it dissolves the
addressing problem the current example would have.

On top: a thin `spreadsheetFeature` composed into `tableFeatures({...})` — not to
own the model, only to wire fill handle, merge, and formula bar into the existing
`cellSelectionFeature` state and expose `table.atoms.formulas` so
`table.Subscribe` participates.

---

## 7. Open decisions

1. **Cell key packing.** `(row << 14) | col` caps columns at 16384 (Excel's limit)
   and rows at ~2^37 — exceeds JS safe int at high rows. Consider `(row * 16384) + col`
   as a float64-safe alternative, or a two-level Map. Benchmark before committing.
   _Resolved: `row * 16384 + col` float packing (the `<<14` variant overflowed
   int32); pack/unpack live in `addr.ts`, the limits in `types.ts`._
2. **Range dependency index.** Interval tree vs. dirty-rectangle grid buckets.
   Bucket approach is simpler and probably sufficient.
   _Resolved: range buckets in `deps.ts` (plus a whole-row/column registry)._
3. **Volatile function recalc epoch.** Skip for v0.
   _Resolved (without an epoch counter): functions carry a `volatile` flag on
   their descriptor; cells that call one are tracked in the dep graph's volatile
   set and re-evaluated on every commit (`deps.volatile`, `workbook.volatileNames`).
   NOW/TODAY are the volatile builtins._
4. **Formula-injection guard.** `escapeTsvValue` currently prefixes `=+@-` with `'`.
   Once formulas are real, Excel copies formula text — the guard has to become
   conditional on whether the cell is a formula or a literal.
   _Resolved: the guard is conditional in `clipboard.ts` — formulas are copied
   verbatim; only literal **text** matching `/^[=+@-]/` is prefixed with `'`._
5. **Fill/paste ref translation.** `=A1*2` dragged down -> `=A2*2`. `$A$1` absolute
   support is required or fill is simply wrong. `buildFillPatches` needs a formula
   branch alongside its numeric/date sequence inference.
   _Resolved: `fill.ts` / `translateFormula` translate relative refs by offset and
   honour `$` absolute refs; `buildFillPatches` has the formula branch alongside
   numeric/ISO-date/cycle sequence inference._

---

## 8. Build order

- **M1** `addr.ts` + `sheet.ts` + patches + `applyPatches`. No formulas. Prove the
  sparse store and patch round-trip against the existing e2e suite.
- **M2** `parser.ts`. Pratt parser: refs, ranges, operators, function calls,
  string/number/bool literals, error literals. ~400 lines. Golden-file tests.
- **M3** `deps.ts` + `eval.ts` + 25 functions (SUM, AVERAGE, MIN, MAX, COUNT,
  COUNTA, IF, AND, OR, NOT, ABS, ROUND, CONCAT, LEN, LEFT, RIGHT, MID, TRIM,
  UPPER, LOWER, TODAY, NOW, VLOOKUP, INDEX, MATCH). Cycle detection -> `#REF!`.
- **M4** `spreadsheet-table` projection adapter. Retrofit the beta example onto it. _(Removed in refactor Phase 4 — v9 is the only adapter.)_
- **M5** `spreadsheetFeature`, fill/paste ref translation, `VisibilityPort` +
  SUBTOTAL.
- **M6** Framework adapters. Each should be under 100 lines.
- **M7–M15** landed per the Extension Spec v0.3 and `STATUS.md`: the v9-beta
  adapter (M7), the function registry (M8), async cell equations (M9), the
  JEV/REST packs (M10), Code Mode functions + AI toolkit (M11), Store interop
  and virtual sheets (M12), the TanStack Start demo (M13), the Fluid Budget
  capstone (M14), and the live AI agent demo (M15). The builtin library now
  stands at **37 functions** (see `functions.ts`); only the React framework
  adapter was built (the Vue/Solid/Svelte/Angular/Ember fan remains future work).

Scope: core is realistically 6–10k lines to be respectable. 20 functions makes a
demo; 400 makes a product you now maintain.

### Testing

Golden-file: `.xlsx` fixture -> evaluate -> compare values against Excel-produced
results. Inject `Clock` and `Rng` so volatile functions are deterministic. This is
the only way the engine ever becomes trustworthy.
