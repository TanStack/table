# TanStack Spreadsheet — Extension Spec v0.3

_Status: Draft for implementation (Claude Code). Authored 2026-11-04 from design
discussion with Jack. Baseline: `STATUS-8.md` (2026-11-04) — 5 packages, 154 tests
passing, typecheck clean, core ~3.6k LOC, deps refreshed after a 93-day drift.
Amended 2026-11-04 (v0.2, after M8 landed per STATUS-9): the demo application is
now a TanStack Start app with multiple routes (§8.0, new milestone M13); the
Fluid Budget capstone moves to M14.
Amended 2026-11-05 (v0.3, after M8–M14 completed per STATUS-10): the Code Mode
demo is redesigned (§12, new milestone M15) — an agent builds a sheet's cells
and formulae live, then creates a Code Mode function for that sheet. The
standalone `/code-functions` editor page is replaced by `/agent`._

> **Implemented — M8–M15 complete** per [`STATUS.md`](../STATUS.md), which is now
> the source of truth. This document is the historical instruction set; where the
> as-built system deviates from it, the deviations are recorded in **Appendix A**
> at the end.

## 0. What this spec is

The spreadsheet engine (M1–M7) is built: headless compute core (parser, dependency
graph, evaluator, 37 builtins), TanStack Table adapters (v8 and v9-beta), React
bindings, and an XLSX import/export layer. This spec covers the next layer — the
features that turn the engine into a platform:

1. **A function registry** — custom functions as plugins, not core code.
2. **Asynchronous cell equations** — functions whose results arrive later
   (decision models, REST), without making the evaluator async.
3. **Code Mode cell functions created on the fly** — TypeScript functions authored
   at runtime (by a user or an AI), stored as Snippets in the workbook, registered
   as cell functions.
4. **Store interop** — cells/ranges as atoms and Derived values; external stores
   visible to the core as sheets.
5. **External data integration** — REST data feeding the workbook under the
   "inputs only" law.
6. **AI integration** — reading/explaining, patch-based modification with staged
   approval, Code Mode construction, and generative-UI binding.
7. **The proving demo** — a fluid-budgeting tool for a fictional small startup
   (anonymized descendant of the Panthalassa scenario) exercising all of the above.

## 1. Guiding principles (do not violate)

- **The evaluator stays synchronous.** Async is a state machine around the
  evaluator, never `Promise<CellValue>` inside it. The Table adapters depend on
  synchronous reads of computed values (sort-by-computed is free); that property
  is non-negotiable.
- **Patches carry input strings only** (existing `tx.ts` law). Every external
  writer — REST feeds, AI agents, approval flows — writes inputs or formulas.
  Nothing outside the evaluator writes a computed result. (Cached values for
  persistence/fallback are display data, never a second source of truth.)
- **Dependency edges come from parsing, not from evaluation.** Any new feature
  must declare its dependencies statically (formula refs, registered function
  identity + version) so invalidation, tainting, and cycle detection keep working.
- **Errors are first-class `CellValue`s.** New states (pending, pack-missing)
  join that family rather than becoming exceptions or `null`s.
- **The core never fetches, never trusts, never executes ambient code.** Network,
  keys, and capabilities live in host-provided ports. Workbook-carried code runs
  only in a capability-free sandbox (see §5).
- **Everything the AI produces is stored, inspectable, and versioned** —
  functions, patches, generated UI bindings. No disposable answers.
- **Existing behaviour is a contract:** all 154 current tests keep passing;
  new work lands as new milestones (M8+) without rewriting M1–M7 semantics.

## 2. Function registry (M8 — build first; everything else hangs off it)

### 2.1 Motivation

Today `functions.ts` holds the builtins. JEV-style decision functions, REST
functions, domain packs, and on-the-fly Code Mode functions all need to arrive
_without_ core changes. The registry is that seam.

### 2.2 Descriptor

A function is a descriptor object, not a bare callback:

```ts
interface FunctionDescriptor {
  /** Namespaced, case-insensitive: 'SUM', 'JEV.IF', 'REST.GET', 'ACME.TAX' */
  name: string
  kind: 'sync' | 'async'
  /** Default 'non-volatile': result cached until a precedent changes. */
  volatility?: 'volatile' | 'non-volatile'
  description: string
  args: ArgDescriptor[] // name, type, optional, acceptsRange, lazy
  returns: CellValueType
  /** Sync kind only. Async kind implements `request` instead (see §3). */
  evaluate?: (args: EvaluatedArgs, ctx: FunctionContext) => CellValue
  /** Async kind only: build the host-executable request for these arguments.
      The result returns through the §3 scheduler; the evaluator never awaits. */
  request?: (args: EvaluatedArgs, ctx: FunctionContext) => AsyncRequest
}
```

Requirements:

- **Builtins are registered through the same mechanism.** Refactor the existing
  37 builtins in `functions.ts` onto the registry before adding any external
  function. No second-class citizens: custom functions get the same lazy range
  handles builtins use (whole-column refs must iterate sparsely, never
  materialise).
- **Lazy arguments must be expressible** (`IF` semantics): an arg marked `lazy`
  is passed as a thunk/AST + evaluator handle, evaluated only on demand. An
  untaken branch must not evaluate — and must not fire async requests.
- **Per-workbook registry.** `createWorkbook({ packs: [...] })`. No global
  singleton: different workbooks, tests, and tenants may hold different packs.
- **Namespacing & collisions.** Dotted pack namespaces (`PACK.NAME`); bare names
  reserved for builtins. A pack may not shadow a builtin. Lookup is
  case-insensitive (Excel semantics). Parser must accept dotted identifiers in
  function position. (Fallback if the tokenizer resists dots: underscore form
  `PACK_NAME` — decide in M8 and record it; dotted is preferred, matching the
  Office add-in precedent e.g. `JEV.ASK`.)
- **Fenced context.** `FunctionContext` exposes: the calling cell's ref, the
  abort signal, and ports injected at registration. It must NOT expose free read
  access to arbitrary cells — a function that secretly reads cells creates
  precedents the graph cannot see, which silently breaks recalc correctness.
  External state enters only through declared ports (the `VisibilityPort`
  pattern, generalised).
- **Portability manifest.** The workbook records every function pack it uses:
  `{ name, version }` for packs, and source for workbook-carried functions (§5).
  Opening a workbook whose pack is missing yields a first-class
  pack-missing error value at call sites **plus the last cached value** for
  display — the same degrade strategy `spreadsheet-xlsx` already uses for
  unsupported formulas on import.
- **The descriptor is documentation.** The same metadata drives (a) parse-time
  validation, (b) formula-bar autocomplete/help data for UI layers, and
  (c) the machine-readable function catalog exposed to AI (§7). Author it once.

### 2.3 Workbook-defined functions (LAMBDA-style) — explicitly later

`TAX(x) = x * 0.09` defined inside a sheet is a different trust model
(no code, formula AST only) and a v2 concern. The registry must not preclude it:
a workbook-defined function is a descriptor whose implementation is an AST.
Do not build it in M8; do not design it away either.

## 3. Asynchronous cell equations (M9)

### 3.1 Model: pending is a value, resolution is an input arrival

- Add a `pending` variant to `CellValue`. It propagates like errors do: any
  dependent of a pending cell is pending. Aggregates over ranges containing
  pending cells are pending — never a partial result dressed as final.
- Escape hatches as builtins: `IFPENDING(x, fallback)`, `ISRESOLVED(x)`.
- When the evaluator reaches an async call with no cached result, it:
  1. builds a **call key** = hash(function identity + function/pack version +
     evaluated argument values),
  2. registers a request under that key,
  3. returns `pending` for that cell.
- An **AsyncFunction port** (host-provided) executes requests. The core emits;
  the host performs I/O. Keys and secrets never enter the core or the browser
  bundle by default — the reference deployment executes via a server/proxy.
- On resolution, the result is written to a result cache keyed by call key,
  the owning node and its dependents are invalidated, and a normal synchronous
  recalc runs; the evaluator now finds the cached value. **Async functions and
  REST data are the same mechanism** (see §6, tier 3).

### 3.2 Scheduler requirements

- **Dedupe** by call key across the whole workbook.
- **Batching:** collect all requests produced by one recalc pass; group by
  function; providers that accept arrays (decision-model packs especially)
  receive batched argument sets. Filling a formula down 500 rows must not
  produce 500 naive round trips.
- **Concurrency cap** and a **spend/pause budget**: when the budget is exhausted,
  requests stay pending (not errors) and the UI can surface why.
- **Races:** a precedent change mid-flight changes the call key; late results
  for superseded keys are discarded. Support `AbortSignal` pass-through.
- **Negative caching:** a rejected request becomes an error value with a retry
  cooldown timestamp; unrelated recalcs must not re-fire it.
- **Refresh semantics:** async functions are non-volatile by default — they
  refire only when a precedent changes. Explicit refresh via a `REFRESH()`
  builtin, a TTL argument where the pack supports it, or manual recalc.
- **`workbook.settle(): Promise<void>`** — resolves when no pending requests
  remain (all resolved, errored, or budget-paused-and-reported). Required by
  headless/data-store consumers, by Code Mode verification (§5), and by tests.
- **Persistence:** the last resolved value, its call key, and a timestamp are
  stored with the workbook. Reopening renders the cached value marked stale;
  it does not refire paid requests before the user has seen a number.
- **Notifications:** pending → resolved transitions flow through the existing
  subscription machinery (`subscribeRegion`), coalesced per recalc pass to
  avoid recalc storms when many requests resolve together.

## 4. First two packs (M10) — prove the seam

### 4.1 Decision-model pack (Jev-style)

Reference semantics (TypeSafe Jev, a "System One" decision model — it does not
generate text): given text/structured input and a question, it returns a typed,
calibrated decision — a choice from caller-defined options, a score on a
caller-defined scale, or a yes/no probability. ~100 ms per call, natively
batchable, same input → same output.

Pack shape:

```ts
JEV.IF(value, question)            -> boolean
JEV.PROB(value, statement)         -> number in [0,1] (probability)
JEV.CHOICE(value, optionsRange)    -> one of the options (string)
JEV.SCORE(value, question, max)    -> number on the defined scale
JEV.CONFIDENCE(...)                -> confidence of the sibling call (optional)
```

- All `kind: 'async'`, non-volatile, results cached by call key **including the
  model identifier/version** (a model upgrade must not silently rewrite a
  saved workbook's history).
- Confidence is data: downstream formulas threshold on it
  (`=IF(JEV.PROB(A2,"…")>0.8, "escalate", "queue")`,
  `=IF(conf < 0.6, "REVIEW", choice)`).
- For the demo (§8) and for tests, ship a **mock pack** implementing the same
  descriptor/semantics with deterministic canned decisions and simulated
  latency. The real TypeSafe integration is a host-side port swap, not a
  design change. Do not make the core depend on any AI vendor.

Design rule this pack establishes: **System One models belong in cells
(typed, fast, cacheable); System Two (generative LLM) belongs in the harness
(§5, §7).** A generative free-text function (`=AI("summarise…")`) is explicitly
out of scope for the core; if a host insists, it must go through the async
machinery with results materialised as cached values carrying provenance
(model, timestamp, prompt hash).

### 4.2 REST pack

```ts
REST.GET(url, jsonPath)            -> scalar extracted from the response
REST.TABLE(url, jsonPath)          -> range (spills into a staging area — see §6)
```

- `kind: 'async'`; the fetch executes through the host port (auth, TTL,
  dedupe handled there).
- URLs/paths are arguments, hence precedents: changing the URL cell refires
  exactly the dependents of that cell. That is the whole integration story —
  no special "data connection" object in the core.

## 5. Code Mode cell functions, created on the fly (M11)

### 5.1 The idea

A function need not be written by a vendor or a host developer. A user asks
for a computation in plain language; an AI (TanStack AI Code Mode) writes a
TypeScript function, tests it, and — after human approval — it is stored in
the workbook as a **Snippet** and registered as a cell function. From then on
it is indistinguishable from a builtin to every other cell.

Example target from the demo: `=TRUE_RUNWAY(burnRange, cash, contractorRange)`
— a company-specific definition no pack could ship.

### 5.2 Creation flow (normative)

1. **Author** — Code Mode writes the function against a declared signature
   (name, argument names/types, return type) plus a descriptor (the AI drafts
   the §2.2 metadata; the human edits it).
2. **Test** — the authoring session runs the function against supplied
   examples (input → expected output pairs) and against live workbook data
   via `runFormula` / a sandbox workbook. Registration is blocked until the
   supplied examples pass. This is the accuracy mechanism: the expensive
   model writes and verifies _once_; the stored program runs deterministically
   thereafter, with no LLM in the recalc path.
3. **Stage & approve** — the new function is presented as a reviewable unit:
   source, descriptor, test results. A human approves. (Composition rule from
   TanStack AI: Code Mode isolates never call approval-gated tools directly;
   the function's output returns to the chat layer, and a separate ordinary
   approval-gated step registers it.)
4. **Register** — the function enters the workbook's registry under a
   workbook-local namespace (e.g. `FN.TRUE_RUNWAY`, or a user-chosen bare
   name that cannot shadow builtins/packs).
5. **Persist** — source + descriptor + version hash are stored in the
   workbook manifest (§2.2). On load, workbook functions rehydrate into the
   registry from the manifest. Editing a function creates a new version;
   the version hash participates in async/sync result caching keys, so all
   call sites invalidate correctly.

### 5.3 Execution & safety (the anti-macro rules)

- **Sandboxed, capability-free by default.** Workbook-carried functions run
  in an isolate with no ambient I/O: no fetch, no filesystem, no timers with
  side effects. They receive only their arguments. Capabilities (network,
  decision models, storage) can only arrive as ports **granted by the host
  application**, never by the workbook. A workbook can never grant itself a
  capability. This is the explicit inversion of the VBA macro model.
- **No approval-gated operations inside a cell function, ever** — consistent
  with Code Mode's rule that `needsApproval` tools are rejected inside an
  isolate. A cell function computes; humans approve at the chat layer.
- **Purity profile.** The runtime strips ambient nondeterminism
  (`Date.now`, `Math.random`) unless the descriptor declares `volatile`, in
  which case the function is treated as volatile everywhere (RAND semantics).
- **Sync budget.** Pure functions executing in a local isolate run as
  `kind: 'sync'` under a hard per-call CPU budget (default 50 ms; tune in
  implementation); exceeding it yields a timeout error value. Functions that
  declare external capabilities are `kind: 'async'` and use §3 machinery.
- **Batching.** The evaluator groups calls to the same workbook function in
  one recalc pass and invokes the isolate once with the argument sets.
- **Trust levels for foreign workbooks** (host policy, spec'd here so the
  manifest supports it): `trusted` (run), `prompt` (ask once per workbook),
  `disabled` (call sites render the pack-missing-style error + cached value).

### 5.4 What this is not

Not a general "run arbitrary code in a cell" feature. No DOM, no workbook
mutation from inside a function (a function that calls `setInput` on its own
workbook breaks the graph's assumptions — forbid it at the runtime binding
level; functions get read-only argument values, full stop).

## 6. Store interop & external data (M12)

### 6.1 Spreadsheet → Store

The core's only runtime dependency is already `@tanstack/store`. Expose:

- **Input cell → writable atom facade** (`get` / `set` / `subscribe`).
- **Formula cell → read-only Derived facade**, driven by the graph.
- **Range → Derived projection**, aligned with `subscribeRegion`.

Rules: facades are **materialised lazily** (a Store per cell is unaffordable
at 10⁶ cells) and cached by CellKey (workbook-global node identity). The
dependency graph remains the source of truth for computation; Store is the
notification/interop layer. Store `batch()` maps to one `applyPatches`
transaction.

### 6.2 Store → spreadsheet (virtual sheets)

Generalise the sheet concept behind a provider interface
(`getCell`, optional `setCell`, `subscribe`). A normal sheet is the built-in
provider. A `@tanstack/store`-backed provider maps store state (keys →
rows/columns) into a virtual sheet, referenceable via existing cross-sheet
syntax (`ExtSheet!A1`). Store subscriptions mark dependent formulas dirty.

**Cycle rule:** cycles spanning the boundary (store Derived reads a cell that
depends back on that store) must be detected or explicitly rejected — an
undetected cross-boundary cycle invalidates every guarantee in §1.

### 6.3 External data tiers (REST and friends)

- **Tier 1 — staged snapshot (preferred default).** A fetcher (TanStack Query
  in app land) writes endpoint data into a dedicated source sheet via
  `applyPatches` — inputs only. Model formulas reference the source sheet.
  Raw data and model stay separate; what the endpoint sent is always
  inspectable. Provenance metadata (endpoint, fetched-at) is stored alongside
  the source sheet, outside the cell grid.
- **Tier 2 — push refresh.** Webhook/server process applies new patches when
  upstream changes; subscriptions notify; recalc ripples. No core changes.
- **Tier 3 — async functions.** §4.2. For pull-style, formula-addressable data.
- **Writeback is out of scope** except as an explicit, host-built, diffed
  patch export. No silent two-way sync (loop hazard).

## 7. AI integration (M11, alongside §5)

- **Read/explain.** Agent tools: read region values _and formulas_, traverse
  precedents/dependents ("why is this number this?" is a graph walk), list
  error and pending cells, list registered functions (the §2.2 catalog).
- **Modify.** Agents emit patches (inputs/formulas) — validated by the parser
  and coercion like any patch; a bad formula becomes an error cell, not
  corrupted state. Structural changes (new sheets, new functions, large
  patch sets) go through **staged diff → human approval → apply**, the
  review-queue pattern.
- **Build.** Code Mode programs construct workbooks programmatically
  (structure, formulas, fills generated algorithmically rather than enumerated
  by the model), then self-verify: `settle()`, assert totals, scan for error
  cells — before the staged diff is shown.
- **Generative UI binding.** Generated dashboards bind widgets to regions via
  `subscribeRegion` and to cells via §6.1 facades. The spreadsheet view (Table
  adapters) and the generated view are two renderings of one living workbook:
  tweak an equation in the spreadsheet tab and the generated UI moves.
- **Semantics for imported workbooks.** On XLSX import, infer and record:
  input cells (graph leaves) vs formula cells, header/label rows adjacent to
  data, named-range candidates. This metadata is what lets the AI (and the UI
  generator) reason about a workbook it didn't create.

## 8. The demo application & the proving demo — "Fluid Budget" (M13–M14)

### 8.0 Demo application platform (M13) — TanStack Start, multiple routes

The current `examples/demo` is a single browser page exercising import/export,
sheet tabs, and cell display. It has no surface for any feature in this spec:
no way to _see_ a function catalog, pending async cells, a scheduler, a
function-authoring flow, or a generated dashboard. **The demo app is upgraded
to a TanStack Start application with one route per capability.** Each route
is a deep-linkable, self-contained demo of one seam, so a milestone is not
"done" until it is visible somewhere a human can click.

Why Start specifically (not a plain Vite SPA):

- **Server routes are the host ports.** The async execution proxy (§3, keys
  stay server-side), the deterministic mock REST feed (§8.2), and the
  TanStack AI / Code Mode chat endpoints (§5, §7) all need a server. Start
  provides them in the same app, in the same repo, with the same stack the
  fusion vision targets.
- **Routes make the demo a tour.** Reviewers, contributors, and future users
  navigate capability-by-capability instead of facing one mega-screen; each
  milestone lands its route and the tour grows.
- The workbook itself stays client-side (grid latency); only the ports
  execute on the server.

Route map:

| Route            | Shows                                                                                                                                                                                 | Lands with                             |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `/`              | Index/tour: what each route demonstrates, workbook picker                                                                                                                             | M13                                    |
| `/grid`          | The spreadsheet itself — existing demo pipeline (import/export, sheet tabs, formula bar) on the real packages                                                                         | M13 (port of current demo)             |
| `/functions`     | Registry explorer: `functionCatalog()` browser, manifest view, register/unregister a demo pack (e.g. ACME), `runFormula` playground against registered functions                      | M13 (M8 is already landed — build now) |
| `/async`         | Async lab: decision-pack column filling down (pending → resolved), scheduler inspector (call keys, batch/dedupe counts, budget state), a live `REST.GET` cell                         | with M9–M10                            |
| `/agent`         | Agent demo (§12): an agent builds a sheet's cells and formulae live from a prompt, verifies its work, then authors + registers a Code Mode function and uses it in the sheet it built | M15 (replaces `/code-functions`)       |
| `/budget`        | The Fluid Budget capstone (§8.1–8.4): generated dashboard                                                                                                                             | M14                                    |
| `/budget/sheet`  | The same workbook as a spreadsheet — flip it over, tweak equations                                                                                                                    | M14                                    |
| `/budget/review` | Approval queue + audit trail for staged patches and registered functions                                                                                                              | M14 (shell may arrive with M11)        |

Sequencing: M13's shell + `/grid` + `/functions` should be pulled forward to
immediately after M9, so M10–M12 each land with UI instead of retrofitting
screens at the end. Each of M10–M12's acceptance criteria (§9) implicitly
includes "its route demonstrates it."

Scope guard: this is a demo shell, not a product UI. No auth, no persistence
backend beyond workbook files/local state, no design-system polish beyond
legibility. The long-standing backlog item — retrofitting the real v9-beta
example grid UI against a real DOM — remains separate; `/grid` gives it a
home when it happens but does not absorb it.

### 8.1 The proving demo (M14)

An anonymized descendant of the Panthalassa demo: a spreadsheet tool for a
fictional ~30-person startup whose leadership wants **fluid budgeting** —
an anchor budget per category per quarter, guardrail bands (e.g. ±20%)
expressed as formulas, fast reallocation inside the bands, approval required
outside them, full observability throughout. Fictional company, fictional
numbers, no Panthalassa data or branding.

### 8.2 Cast of artefacts

- `budget.xlsx` — the CFO's real-feeling, two-year-old messy budget file:
  mixed input/formula cells, at least two formulas using functions the engine
  doesn't support (to exercise the cached-value fallback), one cross-sheet ref.
- A deterministic mock REST feed (local server): scripted transactions
  (card spend, contractor invoice, cloud bill) emitted on a fixed timeline.
- A mock decision pack (§4.1) with canned classifications + confidences and
  simulated latency; two transactions deliberately land below the confidence
  threshold and must be flagged for review by ordinary formulas.
- The generated dashboard: runway KPI, monthly burn chart, category bars —
  bound by region subscription, not by polling.

### 8.3 Script (five acts, ~6 minutes)

1. **Upload the app.** Import `budget.xlsx` (formulas live, unsupported ones
   readable via cached values). Prompt: "Turn this into our budgeting
   system." A Code Mode program structures the workbook (separates inputs
   from formulas, names key ranges, builds a clean model sheet), then the
   generative UI renders the dashboard on top of it.
2. **Money moves.** Start the mock feed. Transactions land on a Transactions
   sheet as inputs only. The classification column (async decision functions)
   fills down: pending → typed category + confidence; low-confidence rows
   flag themselves. Totals recalc; guardrail formulas evaluate; the
   dashboard updates with no refresh.
3. **A function is born.** The CFO rejects the built-in runway definition.
   In chat: "True runway excludes one-off hardware spikes and includes the
   contractor ramp." The AI authors `TRUE_RUNWAY` via Code Mode, tests it
   against two historical months with known-correct answers, shows source +
   tests, she approves, it registers. A dashboard KPI switches to the new
   function. (This is the centrepiece beat: AI creating lasting, inspectable
   machinery, not an answer.)
4. **The fluid moment.** A $40k hardware need arrives mid-quarter. Chat:
   "Can we afford to pull this forward?" The agent walks the dependency
   graph to explain the current runway, runs a stored Snippet scenario
   (reallocate from underspent Marketing): runway 11.2 → 10.7 months, all
   guardrails still green. Flip to the spreadsheet tab — the scenario is
   visible equations; the CFO tweaks the contractor start-date assumption;
   everything recalcs; the generated UI moves. The reallocation lands as a
   staged patch diff; she approves; it applies; the audit trail shows the
   diff, the approver, and the function versions involved.
   Line: _"Flexibility does not mean loosening control. The guardrails are
   formulas, not vibes."_
5. **The state-manager proof (~30 s).** One tiny second surface (an approval
   widget) whose enabled/disabled state _is_ a cell, read through the §6.1
   Derived facade. Change the guardrail equation; the widget's behaviour
   changes; no code was edited. The spreadsheet is not the reporting layer —
   it is the state the app runs on.

### 8.4 Demo engineering requirements

- **Numbers tie out.** A verification script settles the workbook
  (`settle()`), then asserts: category totals = transaction sums, runway
  figures match hand-computed expectations for the scripted data, zero
  unexpected error cells. A budgeting demo whose numbers don't reconcile is
  an own goal.
- **Deterministic.** Seeded mock data and mock decisions; the only live
  model calls permitted in the run are the Act 3 function authoring — and
  even that must have a pre-authored fallback Snippet that can be
  registered identically if the live call misbehaves.
- **One user, one approval.** Multiplayer/pods are a closing remark, not a
  demo dependency.

## 9. Milestones & acceptance criteria

| Milestone | Scope                                               | Acceptance (headline)                                                                                                                                                                                                                                                                                                 |
| --------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **M8**    | Function registry (§2)                              | Builtins refactored onto registry; a test-only custom sync pack registers, parses, evaluates, and appears in the function catalog; name collisions with builtins rejected; all 154 prior tests green                                                                                                                  |
| **M9**    | Pending value + async scheduler (§3)                | Async test function: dependents taint pending; resolution re-invalidate + recalc; dedupe/batching verified by call counts; race (precedent change mid-flight) discards stale result; `settle()` resolves; workbook save/reload renders cached value without refiring                                                  |
| **M10**   | Decision + REST packs (§4)                          | Mock decision pack classifies a filled-down column end-to-end with confidence thresholding; REST pack refires on URL-cell change only; model/pack version in cache key proven by test                                                                                                                                 |
| **M11**   | Code Mode functions (§5) + AI read/build tools (§7) | A function authored in a sandbox session passes supplied examples, is staged, approved, registered, persisted, and rehydrated on reload; capability-free enforcement tested (function attempting fetch fails); version bump invalidates call sites; approval never occurs inside the isolate                          |
| **M12**   | Store interop + virtual sheets (§6)                 | Cell/range facades notify correctly with lazy materialisation; external Store sheet referenced by formula recalcs on store update; cross-boundary cycle is detected/rejected; Tier-1 REST staging example works via patches only                                                                                      |
| **M13**   | Demo app (§8.0)                                     | `examples/demo` is a TanStack Start app; `/`, `/grid`, `/functions` routes work end-to-end (catalog browser + pack toggle + runFormula playground); server routes host the async proxy + mock feed endpoints; shell pulled forward to right after M9                                                                  |
| **M14**   | Fluid Budget demo (§8.1)                            | Full five-act script runs end-to-end on scripted data across `/budget`, `/budget/sheet`, `/budget/review`; verification script passes; demo is re-runnable from a clean checkout with one command                                                                                                                     |
| **M15**   | Agent demo (§12)                                    | `/agent` replaces `/code-functions`: a scripted agent builds a budget tracker sheet live in patch groups (inputs, then formulas), self-verifies via `buildAndVerify`, then authors/tests/registers `FN.TRUE_RUNWAY` on approval and patches it into the sheet's runway cell; §12.4 checks pass, all prior tests green |

Sequencing note: M8 → M9 is a hard dependency chain. M10–M12 can interleave
once M9 lands, each landing its §8.0 route as it goes. M13's shell comes
right after M9; M14 is last and should be built against mocks throughout.

## 10. Open questions for Jack (defaults chosen; override freely)

1. **Namespace separator:** spec assumes dotted names (`JEV.IF`). If the
   Pratt parser/tokenizer makes dots painful, fall back to `JEV_IF`
   everywhere rather than supporting both spellings.
2. **Sync CPU budget** for workbook functions: default 50 ms/call is a
   guess; the right number depends on isolate choice (QuickJS vs Node
   worker). Measure during M11; keep it a workbook/host config, not a const.
3. **Spill/dynamic arrays** are not in the current engine and not in this
   spec. `REST.TABLE` is specified to write into a staging sheet (Tier-1
   style) rather than spill, until/unless a spill milestone is approved.
4. **Trust default for foreign workbooks:** spec's manifest supports
   `trusted | prompt | disabled`; the demo uses `trusted`. Product default
   should be `prompt`.
5. **Where async execution lives in the demo:** a tiny local proxy server
   (keeps keys out of the browser, matches the reference deployment).
   If the demo must run fully client-side, the mock pack can execute
   in-page — flag it as a demo-only deviation.

## 11. One-paragraph version (for the README)

TanStack Spreadsheet is a headless, framework-agnostic spreadsheet engine —
a dependency-graph compute core with TanStack Table display/editing on top —
that can serve as an application's state manager. This spec extends it with
a plugin function registry; asynchronous cell equations for decision models
and live data, resolved through a cached, graph-aware scheduler; Code Mode
functions authored on the fly and stored in the workbook as Snippets;
bidirectional TanStack Store interop; and AI that reads, explains, builds,
and generates UI over the workbook — all proven by a fluid-budgeting demo in
which every number on screen can be flipped over and read as an equation.

## 12. Amendment (v0.3) — M15: the agent demo (replaces the `/code-functions` page)

### 12.1 Why

M8–M14 are complete (STATUS-10, 200 tests). The Fluid Budget page works. The
`/code-functions` page does not: it presents function creation as a _manual
chore_ — a textarea the visitor edits, a Test button, an Approve button, and
a result in a side KPI card. There is no agent in it, no sheet in it, and the
created function never lands in a cell. It demos the registry plumbing, not
the idea. The idea (§5, §7) is: **an agent constructs a workbook, and when the
workbook needs a computation no pack ships, the agent writes that too.**

### 12.2 The demo: `/agent` — two acts, one sheet, one conversation

Layout mirrors `/budget`'s proven shape: chat + agent activity feed on one
side, the live sheet on the other, both bound to one workbook.

**Act 1 — the agent builds the sheet.**

- Start state: an empty sheet and a chat panel. A prompt chip offers the
  scripted request: _"Build a Q1 budget tracker: five categories with anchor
  budgets, ±20% guardrail bands, actuals, an OK/OVER/UNDER status, totals,
  and a runway line."_
- The agent states a short plan (4–6 steps), the human clicks **Build**
  (the one approval for the act), and the agent constructs the sheet
  _progressively, in patch groups_, so the audience watches it happen:
  headers → category rows + anchor **inputs** (rendered as inputs, blue) →
  band/status/total **formulas** filled down (formula text visible in the
  activity feed as each group lands, e.g. `D2 = B2*0.8`, `F2 = IF(...)`) →
  the runway block.
- The agent then **verifies its own work** via `buildAndVerify`
  (settle → assert totals → scan for error cells) and reports the checks in
  the feed, green. A failed check must be visibly repaired by the agent
  (re-patch) before the act can complete — scripted to succeed, structured
  to be real.
- Proof beat: the human edits one anchor input in the grid; bands, status,
  and totals recalc. The agent wrote equations, not painted values.

**Act 2 — the agent creates a Code Mode function.**

- Follow-up prompt chip: _"Runway is wrong — it should exclude one-off
  spikes."_ The agent drafts `FN.TRUE_RUNWAY` (source appears in the
  activity feed as the agent's output — the visitor never types code),
  runs the supplied examples, shows the pass table + version hash, and
  **pauses for approval** (the human gate from §5.2, exactly where it
  belongs). On approve: the function registers (catalog updates live).
- The agent then **uses its own function**: it patches the sheet's runway
  cell to `=FN.TRUE_RUNWAY(...)`. The cell, its formula, and the value
  (vs the built-in runway alongside it) are all visible in the grid.
- After registration, an inspect/expander affordance (source viewer,
  optional edit + re-test + version bump via `upsertFunction`) preserves
  what the old page could do — demoted to a footnote, not the headline.

### 12.3 Implementation notes

- Build on the shipped M11 machinery in `@tanstack/spreadsheet-codemode`:
  `buildAndVerify`, `applyEdits`, `stageFunction` / `approveAndRegister`,
  `upsertFunction`. This is a demo-surface milestone, not new engine work;
  flag any core gap rather than working around it in the route.
- The agent is a **scripted build program** (deterministic patch groups with
  paced application, ~300–600 ms between groups) labelled honestly as
  scripted, like the current pages. The seam for a live TanStack AI Code
  Mode loop is the same server-function pattern `/async` already uses; the
  script's step structure should mirror the tool calls a live agent would
  emit (plan → patch group → verify → register → patch), so swapping in the
  live loop later is a port swap, not a redesign.
- The build target deliberately echoes `/budget`'s model at smaller scale:
  "/budget is the finished workbook; /agent is watching one get built."
- Controls: Build / Replay / Reset (workbook rebuilt from scratch), prompt
  chips for the two scripted prompts; free-text input may be present but
  routes to the scripted responses (labelled) — do not fake a live LLM.
- `/code-functions` is removed; `/agent` replaces it in the tour index and
  nav. The M11 package and its tests are untouched.

### 12.4 Acceptance

- From an empty sheet, one Build click produces the full tracker; every
  formula cell contains a real formula (asserted in a test at the workbook
  level, reusing `verify`-style checks); editing an anchor recalcs
  dependents.
- Act 2 end state: `FN.TRUE_RUNWAY` appears in `functionCatalog()` with its
  version; the runway cell's input string is the `=FN.TRUE_RUNWAY(...)`
  formula; its computed value matches the hand-checked expectation;
  registration is impossible before examples pass (existing gate).
- 200 existing tests stay green; demo typechecks; route renders with no
  console errors; Reset returns to the empty start state.

---

## Appendix A — As-built deviations

Recorded against the code and `STATUS.md`. The spec body above is the
historical instruction set; these are the points where the shipped system
diverged from it.

- **M15 is a live LLM, not a scripted agent.** §12.3 / §9 required a scripted,
  honestly-labelled build program and forbade faking a live loop. What shipped
  is the opposite: a real TanStack AI Code Mode loop (Claude Sonnet 4.6, a
  QuickJS WASM isolate in the browser, the API key server-side via
  `/api/agent`), with no scripted fallback. The spec's M15 acceptance text is
  superseded by `STATUS.md`'s M15 section.
- **Route map (§8.0).** `/budget/sheet` and `/budget/review` were folded into
  the single `/budget` page and deleted; `/code-functions` was removed by M15
  and replaced by `/agent`.
- **JEV pack (§4.1) as shipped.** `JEV.CHOICE` takes its labels as a CSV
  **string**, not a range; `JEV.SCORE` was not implemented. The shipped set is
  `JEV.CHOICE` / `JEV.CONFIDENCE` / `JEV.PROB` / `JEV.IF`. Range-valued async
  arguments remain unbuilt.
- **Code Mode (§5) as shipped.** Package-level functions are authored as **JS**
  source (not TS) and run in an in-process sandbox approximation — no hard CPU
  timeout, no batching into one isolate call, no trust levels for foreign
  workbooks. The hardened isolate exists only in the demo's agent path (QuickJS
  WASM). Production hardening remains backlog per `STATUS.md`.
- **REST pack (§4.2).** `REST.TABLE` remains unimplemented (deferred to the
  Tier-1 staging story, which did ship in M12).
- **Registry.** A single custom function can be removed (`registry.unregister` /
  `wb.removeFunction`; builtins are exempt), but there is no pack-level
  `unregisterPack` — the `/functions` demo rebuilds the workbook to toggle a
  pack. Lazy-arg thunks are declarable in descriptors but the evaluator still
  evaluates eagerly; the pack-missing first-class error plus cached-value degrade
  on load is not built. (All already noted in `STATUS.md`'s diary; collected here
  so a spec reader sees them in one place.)
