# `Workbook` API — `@tanstack/spreadsheet-core`

The `Workbook` is the whole model. It has **no UI, framework, or Table
dependency** (its only dependency is `@tanstack/store`), so it runs in Node, a
worker, or a serverless function and can be used as a standalone data engine.

```ts
import { createWorkbook } from '@tanstack/spreadsheet-core'

const wb = createWorkbook()
wb.addSheet('s1')
wb.applyPatches(wb.setInput({ sheet: 's1', row: 0, col: 0 }, '=SUM(A2:A5)'))
wb.getCell({ sheet: 's1', row: 0, col: 0 })?.value // computed value
wb.runFormula('AVERAGE(A2:A5)') // ad-hoc, no cell written
```

---

## Construction

```ts
createWorkbook(opts?: WorkbookOptions) // documented entry point (delegates to `new Workbook`)

interface WorkbookOptions {
  functions?: FunctionRegistry   // default: builtins() — the 37 built-in functions
  packs?: FunctionPack[]         // custom function packs registered into the registry
  functionPorts?: FunctionPorts  // host ports surfaced to every function via FnContext.ports
  asyncPort?: AsyncPort          // executes async requests (§3); without it, async cells stay pending
  asyncBudget?: number           // max async requests dispatched before pausing. default: unlimited
  asyncCache?: AsyncCacheSeed[]  // seed the async result cache on load (persistence)
  clock?: Clock                  // default: system clock (NOW/TODAY). Inject for determinism.
  rng?: Rng                      // default: Math.random (RAND). Seed in tests.
  locale?: Locale                // reserved (arg/decimal separators)
  visibility?: VisibilityPort    // optional; consulted by SUBTOTAL/AGGREGATE (101–111)
}
```

## Reactive atoms (from `@tanstack/store`)

```ts
wb.atoms.revision: Atom<number>   // bumps once per settled commit
wb.atoms.sheets:   Atom<SheetId[]>

const sub = wb.atoms.revision.subscribe(() => { /* the graph just settled */ })
sub.unsubscribe()
```

## Sheets

```ts
wb.addSheet(id: SheetId): Sheet
wb.removeSheet(id: SheetId): boolean
wb.getSheet(id: SheetId): Sheet | undefined   // sparse cell store for that sheet
```

## Reading

```ts
wb.getCell(ref: Ref): Cell | undefined
// Cell = { input: string; kind: 'literal' | 'formula'; ast?: Node; value: CellValue }
```

### Ad-hoc evaluation (headless / outside any cell)

```ts
wb.runFormula(input: string, opts?: { sheet?: SheetId }): CellValue
```

Evaluates a formula against the workbook's current **settled** values. It does
**not** write a cell and does **not** create dependency edges. A leading `=` is
optional; unqualified references resolve against `opts.sheet` (default: first
sheet); cross-sheet refs (`Sheet2!A1`) always work.

```ts
wb.runFormula('SUM(E1:E6)')
wb.runFormula('VLOOKUP("Gadgets", A1:F4, 5, FALSE)', { sheet: 's1' })
wb.runFormula('1/0') // → { kind: 'error', code: '#DIV/0!' }  (errors are values)
```

For advanced use, `wb.environment` exposes the evaluator `Environment` so you can
reuse a pre-parsed AST across many evaluations:

```ts
import { parse, evaluate } from '@tanstack/spreadsheet-core'
const ast = parse('SUM(A1:A100)', { defaultSheet: 's1' })
evaluate(ast, wb.environment) // re-run against fresh values, no re-parse
```

## Mutation & commit

Mutation and commit are **separate**. `setInput` returns patches; it does not
apply them. Everything funnels through `applyPatches`, so undo/redo,
collaborative merges, and agent edits all get recalc for free.

```ts
wb.setInput(ref: Ref, input: string): Patch[]   // '' clears the cell; no-ops → []
wb.applyPatches(patches: Patch[]): CommitResult
```

`applyPatches` runs the **full synchronous pipeline** — apply inputs → update the
dependency graph → gather the transitive dirty set → topo-sort (detecting
cycles) → evaluate → notify regions. When it returns, the graph is **settled**:

```ts
interface CommitResult {
  applied: Patch[] // patches actually applied (no-ops dropped)
  recalculated: Ref[] // cells whose computed value may have changed (sheet-qualified)
  cycles: Ref[][] // circular groups detected this commit (→ #CIRCULAR)
}
```

`recalculated` and `cycles` are full workbook-global `Ref`s — a single commit
can recalc cells across several sheets, so a bare `CellKey` (sheet-local) would
flatten them together.

### Convenience surface (sugar)

One-call writes compose `setInput` + `applyPatches`. They accept an A1 string
(`'B2'`, `'Sheet1!B2'`, `"'My Sheet'!B2"`) or a `Ref`; patches remain the power
surface for batching and undo.

```ts
wb.set(ref: Ref | string, input: string): CommitResult
wb.setMany(edits: { ref: Ref | string; input: string }[]): CommitResult
```

The data-movement helpers are workbook **methods** (not free functions):

```ts
wb.serializeRange(sheet, rect): string      // TSV; throws on an unknown sheet
wb.copyRange(sheet, rect): Clipboard         // captures origin for re-anchoring
wb.buildPastePatches(target, clip, into?): Patch[]
wb.buildFillPatches(sheet, source, target): Patch[]
```

### The error convention

An **invalid operation** throws with a real message, so a caller (or an agent
reading tool-call feedback) gets insight: writing to a read-only virtual sheet,
serializing an unknown sheet, defining a colliding/cyclic name. An **empty or
missing cell is a value state**, not an error — `getCell` returns `undefined`.
Error _values_ in cells keep their messages reachable (`ErrorValue.detail`), and
distinct failure kinds get distinct codes (a parse failure is `#ERR!`, not a
`#N/A` costume).

### Dependency graph queries

The real dependency graph is queryable — nothing outside core needs to re-parse
formulas to walk precedents/dependents:

```ts
wb.precedentsOf(ref): { cells: Ref[]; ranges: { sheet; rect }[] }
wb.dependentsOf(ref): Ref[] // formulas reading ref, via scalar or range edges
```

### Merges

Merge state is **workbook-owned** — one source of truth that every view and the
exporter read:

```ts
wb.mergeCells(sheet, rect): CommitResult     // replaces overlapping merges
wb.unmergeCells(sheet, rect): CommitResult   // clears intersecting merges
wb.getMerges(sheet): Rect[]                  // a copy, never the live array
wb.getMergeAt(sheet, row, col): Rect | undefined
```

### Undo / redo

Patches carry input strings only (never computed values), so inversion is exact:

```ts
import { invertPatches } from '@tanstack/spreadsheet-core'
const cmd = wb.setInput(ref, '=A1+1')
wb.applyPatches(cmd) // do
wb.applyPatches(invertPatches(cmd)) // undo
wb.applyPatches(cmd) // redo
```

## Region subscriptions (the virtualization primitive)

Pull model: the callback fires once per commit when a change lands inside the
rectangle; re-read via `getCell`. A grid observes only its ~2k visible cells.

```ts
const off = wb.subscribeRegion(sheet: SheetId, rect: Rect, cb: () => void): () => void
// rect = { r0, c0, r1, c1 }  (inclusive, 0-based)
off() // unsubscribe
```

---

## Function registry (M8)

The workbook carries a `FunctionRegistry` (the builtins by default). Packs are
namespaced sets of functions; registering a pack whose name collides with an
existing function throws a `FunctionCollisionError`.

```ts
wb.registerPack(pack: FunctionPack): this     // register a pack (chainable)
wb.functionCatalog(): FunctionCatalogEntry[]   // machine-readable catalog (builtins + packs)
wb.functionManifest(): PackManifestEntry[]     // { name, version } per pack (portability)
wb.validateFormula(input: string, opts?: { sheet?: SheetId }): FormulaValidation
```

`validateFormula` parses and checks a formula against the registry **without**
committing it — reporting parse errors, unknown functions, and bad argument
counts. It powers formula-bar linting and agent checks; a leading `=` is
optional.

```ts
interface FormulaValidation {
  ok: boolean
  diagnostics: FunctionDiagnostic[]
  parseError?: string // set when the formula could not be parsed (diagnostics empty)
}
```

## Workbook-defined functions (M11)

Register or replace a single custom function — e.g. a Code Mode function. A
version bump re-evaluates every call site, so replacing a definition
invalidates the cells that use it correctly.

```ts
wb.upsertFunction(def: FunctionDef): CommitResult // register/replace; recalcs call sites
wb.removeFunction(name: string): CommitResult // remove; call sites re-evaluate to #NAME?
```

## Async cell equations (M9)

An async function returns a `pending` value until its result arrives, and
pending propagates through dependents (`isBlocking`). Supply an `asyncPort` at
construction to execute requests.

```ts
wb.settle(): Promise<void>              // resolve once no async requests remain in flight
wb.asyncStats(): SchedulerStats         // cache size, in-flight, dispatched, batches, paused
wb.exportAsyncCache(): AsyncCacheSeed[] // persist the result cache (value + timestamp per call key)
```

```ts
// async formula → cell is pending → await settle() → resolved value
const ref = { sheet: 's1', row: 0, col: 0 }
wb.applyPatches(wb.setInput(ref, '=REST.GET("https://example.com/n")'))
wb.getCell(ref)?.value // → { kind: 'pending' }
await wb.settle()
wb.getCell(ref)?.value // → the resolved value
```

## Display formats (M11-era)

A display number-format code attached to a cell. Purely descriptive — the
engine ignores it; adapters render with it via `formatValue`. It is independent
of the cell value, so it survives input edits.

```ts
wb.setFormat(ref: Ref, code: string | undefined): void // pass undefined to clear
wb.getFormat(ref: Ref): string | undefined
```

## Virtual sheets (M12)

Register a read-only external sheet (e.g. backed by a Store). Formulas
reference it by name (`ExtSheet!A1`) and the workbook treats its cells as
precedents. The id must not collide with a real sheet.

```ts
wb.addVirtualSheet(id: SheetId, provider: SheetProvider): void
wb.removeVirtualSheet(id: SheetId): boolean
wb.hasVirtualSheet(id: SheetId): boolean
wb.recalcVirtual(sheet: SheetId, cells?: { row: number; col: number }[]): CommitResult
```

A virtual sheet is a **first-class citizen**, not evaluator-only: it lists
alongside real sheets (flagged) and reads through `getCell`.

```ts
wb.listSheets(): { id: SheetId; kind: 'real' | 'virtual'; readOnly: boolean }[]
wb.getCell({ sheet: 'ExtSheet', row, col }) // synthesized read-only cell view
```

Writing to a virtual sheet (`setInput`/`set`) **throws** — it is read-only.
`recalcVirtual` signals that virtual cells changed and recalcs their dependents
(omit `cells` to invalidate every formula that reads the sheet); it **throws**
if called re-entrantly from within a recalc — a cross-boundary cycle.

## Sheet provenance & Tier-1 staging

Where a sheet's data came from is workbook state, not a module sidecar:

```ts
wb.setSheetProvenance(sheet, { endpoint, fetchedAt, ... } | undefined): void
wb.sheetProvenance(sheet): SheetProvenance | undefined
wb.getStagedExtent(sheet): Rect | undefined
wb.setStagedExtent(sheet, rect | undefined): void
```

`@tanstack/spreadsheet-store`'s `stageData` uses these: it records provenance
and the staged extent on the workbook, and blanks the previous extent's tail
when a re-stage writes a smaller block (no ghost rows).

---

## Core types

```ts
type SheetId = string
interface Ref {
  sheet: SheetId
  row: number
  col: number
} // 0-based
interface Rect {
  r0: number
  c0: number
  r1: number
  c1: number
} // inclusive
type CellKey = number // packed row*16384+col (sheet-local); see addr.ts
type CellValue = number | string | boolean | ErrorValue | PendingValue | null
interface ErrorValue {
  kind: 'error'
  code: ErrorCode
}
interface PendingValue {
  kind: 'pending'
} // a not-yet-arrived async value (M9); propagates through dependents
// ErrorCode: '#DIV/0!' | '#VALUE!' | '#REF!' | '#NAME?' | '#N/A' | '#NUM!' | '#NULL!' | '#CIRCULAR'
```

> **Exhaustiveness:** `PendingValue` has been a first-class `CellValue` since
> M9. A `switch` over `CellValue` must handle the `{ kind: 'pending' }` case
> (use `isPending` / `isBlocking`).

## Related exports (all framework-free)

- **Parser:** `parse`, `tokenize`, `refsOf`, `serialize`, `ParseError`
- **Evaluator:** `evaluate`, `err`, `isErr`, `pending`, `isPending`,
  `isBlocking`, `toNum`, `toStr`, `toBool`, `looseCompare`
- **Addressing:** `pack`, `rowOf`, `colOf`, `colToLetter`, `letterToCol`,
  `parseA1`, `formatA1`, `translate`, `makeRect`, `rectContains`, …
- **Fill / clipboard:** `translateFormula`, `buildFillPatches`, `copyRange`,
  `serializeRange`, `parseTsv`, `buildPastePatches`
- **Ports / functions:** `FunctionRegistry`, `FunctionCollisionError`,
  `builtins`, `validateCalls`, `systemClock`, `mathRng`
- **Async:** `Scheduler`
- **Formats:** `formatValue`, `isDateFormat`
- **Graph:** `DepGraph`, `nodeId`, `decodeNode`
