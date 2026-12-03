---
title: Functions, Packs & the Registry
---

Every function — builtin, pack, async, Code Mode — lives in **one** workbook
registry. A pack is a registration convenience; there is no second manifest, no
sidecar, and no separate lifecycle. This page is how you register a function,
bundle a pack, wire an async route, and read the manifest view.

![The function registry catalog in the demo, with a namespaced ACME pack registered alongside the builtins.](./media/functions.png)

The demo's `/functions` route renders the catalog straight off the workbook: one
descriptor per function drives validation, help text, the `origin` chip, and the
row you see. Bare names are reserved for builtins; packs are namespaced (e.g.
`ACME.TAX`) and cannot shadow them.

## One registry, one manifest

Each registered function carries an **origin** tag:

| Origin      | How it got there                                            |
| ----------- | ----------------------------------------------------------- |
| `builtin`   | A core built-in (bare names, reserved).                     |
| `pack`      | Registered as part of a `FunctionPack` (see `pack`).        |
| `code-mode` | Authored on the fly (Code Mode); carries a source record.   |
| `host`      | Registered directly by the host — the trusted escape hatch. |

```ts
wb.functionCatalog() // every function: origin, signature, version, callSites
wb.functionManifest() // registered packs: { name, version }
wb.missingFunctions() // names a formula references but nothing registered
```

`functionCatalog()` entries carry a **live `callSites` count** — how many
formulas reference each function right now — so unused functions are surfaceable
for cleanup. Mutating a function with zero live call sites skips the recalc
fan-out.

## Registering functions

```ts
// A pack — the painless way to register related functions under one namespace.
wb.registerPack({
  name: 'ACME',
  version: '1.2.3',
  functions: [{ name: 'ACME.TAX', minArgs: 1, evaluate: (ctx) => /* … */ }],
})

// The host-trusted direct path (origin `host`). Bypasses the Code Mode example
// gate — call it for functions you already trust.
wb.upsertFunction(def)

// Remove a function everywhere — registry and export. Call sites re-evaluate.
wb.removeFunction('ACME.TAX')
```

Custom names must be namespaced (`PACK.NAME`); bare names are reserved for
builtins. A collision throws `FunctionCollisionError`.

### Pack-missing degrade

A formula that references an **unregistered** function (e.g. a pack that was not
loaded) evaluates to `#NAME?`, and the function name appears in
`wb.missingFunctions()` — the degrade is visible, not silent. An XLSX import
seeds the last cached value for such a cell where one exists, so the number
survives even when the pack is absent.

## Async functions

An async function (`kind: 'async'`) is resolved by a host **execution port**;
the evaluator never awaits. Registering one with **no port wired throws at
registration** — there is no silent, never-resolving `pending`.

```ts
const wb = createWorkbook({
  asyncPort,
  packs: [decisionPack(model)],
})
await wb.settle() // resolve once nothing is in flight
```

**Port contract:** `execute(name, requests)` returns one result per request,
each carrying a per-request value — an error _value_ for a failed request, never
a thrown exception. A rejected/thrown batch fails _every_ request in it to
`#VALUE!`, so a port wanting per-request fidelity must resolve, not throw.

**Range arguments** reach non-builtins too: a range argument is materialized to
a 2D grid and folded into the call key by content, so an async function recalcs
when a cell in its range argument changes. `JEV.CHOICE(value, A1:A5)` (a range
of labels) and `JEV.CHOICE(value, "a,b,c")` (the CSV form) both work.

### Budget, resume, and refresh

The async budget is an **opt-in spend cap** (`asyncBudget`), unlimited by
default — the engine never silently seizes. When the cap is hit, requests are
_budget-paused_ (visible as `asyncStats().paused`), and `resumeAsync()` raises
the cap and re-flushes them.

```ts
wb.asyncStats() // { cached, inFlight, dispatched, batches, paused, budget }
wb.resumeAsync() // lift the cap, re-dispatch paused requests
wb.refreshAsync() // invalidate all cached results → refire on next recalc
wb.refreshAsync({ functionName: 'REST.GET' }) // or one function
wb.refreshAsync({ key }) // or one call key
```

Success results are cached permanently (a precedent change produces a _new_ key,
so stale results are never read). **Error** results are negative-cached with a
cooldown (`asyncNegativeTtl`, default 30 s): past the cooldown the entry expires
and the next recalc refires it — errors are not cached forever, and are never
left to a silent third option.

## Code Mode functions

A Code Mode function is authored, tested against supplied examples, and
registered only after a human approves — the function body never registers
anything itself.

```ts
import {
  stageFunction,
  approveAndRegister,
} from '@tanstack/spreadsheet-codemode'

const staged = stageFunction(spec, [{ args: [100, 1120, 0], expected: 11.2 }])
staged.passed // false unless ≥1 supplied example passes (empty examples cannot pass)
approveAndRegister(wb, staged) // throws unless staged.passed
```

- **Execution is a host-injected port** (`CodeExecutor`) — plug in a real
  isolate (QuickJS, a worker). The default `unsafeInProcessExecutor` runs the
  body in-process via `new Function` with I/O globals shadowed; it is a dev/test
  fallback and **not a sandbox** — a production host injects a real isolate.
- A runtime **throw keeps its message** on the resulting error value's `detail`
  (not a bare `#VALUE!`). The version identity is a collision-resistant 64-bit
  hash, load-bearing for cache invalidation.
- A Code Mode function can declare a **range argument** (`acceptsRange`) and
  receives it as a 2D grid, like a builtin.

Code Mode functions persist as part of the one registry — `removeFunction`
drops them from the export, so a removed function stays removed through
export/rehydrate.
