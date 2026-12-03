/**
 * Injection ports: the small, deterministic surface the engine depends on.
 * Injecting Clock/Rng is what makes volatile functions testable.
 */

import type { CellValue, Node, Ref, SheetId } from './types'

// ---------------------------------------------------------------------------
// Clock / Rng / Locale
// ---------------------------------------------------------------------------

/** Source of "now" for NOW()/TODAY(). Milliseconds since the Unix epoch. */
export interface Clock {
  now: () => number
}

/** Source of randomness for RAND(). Seed it in tests for determinism. */
export interface Rng {
  random: () => number
}

/** Locale hooks (parsing/formatting). Reserved — not yet consulted by eval. */
export interface Locale {
  decimalSeparator: string
  argSeparator: string
}

/**
 * Optional visibility oracle. Core knows nothing about Table; an adapter
 * implements this from `table.getRowModel()`. SUM ignores it; SUBTOTAL/AGGREGATE
 * (M5) consult it. Defined now so eval's signature is stable.
 */
export interface VisibilityPort {
  isRowVisible: (sheet: SheetId, row: number) => boolean
}

/**
 * A read-only external sheet (§6.2 — virtual sheets). The host maps store or
 * other external state into a cell grid; the workbook reads through `getCell`
 * and treats those cells as ordinary precedents, so cross-sheet formulas
 * (`ExtSheet!A1`) work. When the backing state changes, the host signals it via
 * `workbook.recalcVirtual(...)`, which invalidates dependents and recalcs.
 */
export interface SheetProvider {
  getCell: (row: number, col: number) => CellValue
}

export const systemClock: Clock = {
  now: () => Date.now(),
}

export const mathRng: Rng = {
  random: () => Math.random(),
}

// ---------------------------------------------------------------------------
// Function registry
// ---------------------------------------------------------------------------

/** A materialized rectangular argument (a reference or range). */
export interface RangeArg {
  /** Sheet the range lives on. */
  sheet: SheetId
  /** Absolute top-left of the range (for functions that need real row indices). */
  r0: number
  c0: number
  /** Row/column span of the range (may be very large for `A:A`). */
  rows: number
  cols: number
  /** Populated cells only, as offsets within the range. Cheap even for `A:A`. */
  cells: () => Iterable<{ r: number; c: number; value: CellValue }>
  /** Value at a 0-based offset within the range (`null` if blank). */
  at: (r: number, c: number) => CellValue
}

/** The argument accessor handed to each function. Args evaluate lazily + memoized. */
export interface FnArgs {
  readonly length: number
  /** Evaluate arg `i` to a scalar (errors propagate). */
  scalar: (i: number) => CellValue
  /** Arg `i` as a rectangle, or `null` if it is not a reference/range. */
  range: (i: number) => RangeArg | null
  /** Raw AST node of arg `i` (for laziness / structural inspection). */
  node: (i: number) => Node
}

/**
 * Host-provided capabilities injected at the workbook level and surfaced to
 * every function through {@link FnContext.ports}. This is the generalised
 * `VisibilityPort` pattern (§2.2): the *only* way external state is allowed to
 * reach a function body. A function that reads ambient state outside its args
 * and declared ports creates precedents the dependency graph cannot see, which
 * silently breaks recalc — so the context is deliberately fenced.
 */
export interface FunctionPorts {
  [key: string]: unknown
}

/**
 * Minimal structural view of a cancellation signal (the core targets `ES2022`
 * without DOM libs, so the global `AbortSignal` type is unavailable). Handed to
 * `AsyncPort.execute`, but **cancellation is not supported today** — the signal
 * never aborts; superseded work is discarded by call-key, not by cancellation.
 * It stays in the contract so host-driven cancellation can wire in later.
 */
export interface AbortSignalLike {
  readonly aborted: boolean
}

export interface FnContext {
  args: FnArgs
  clock: Clock
  rng: Rng
  /** Optional row-visibility oracle; consulted by SUBTOTAL/AGGREGATE. */
  visibility?: VisibilityPort
  /**
   * The cell currently being evaluated. `undefined` for ad-hoc evaluation
   * (`runFormula`) where there is no owning cell. The context never exposes
   * free read access to arbitrary cells (see {@link FunctionPorts}).
   */
  cell?: Ref
  /** Host-provided ports (fenced external state). */
  ports?: FunctionPorts
  /**
   * Cancellation signal. Reserved for async functions (M9); sync builtins and
   * sync custom packs ignore it.
   */
  signal?: AbortSignalLike
}

/** Value-type tags carried by descriptors for docs / validation / the catalog. */
export type CellValueType =
  'number' | 'string' | 'boolean' | 'date' | 'range' | 'error' | 'any'

/** One argument in a {@link FunctionDef}. Drives help data and the AI catalog. */
export interface ArgDescriptor {
  name: string
  type?: CellValueType
  optional?: boolean
  /** Accepts a range/reference rather than a scalar. */
  acceptsRange?: boolean
  /**
   * Passed unevaluated (as a thunk/AST) and evaluated only on demand — `IF`
   * branch semantics. Wired by the evaluator in M9; descriptors may declare it
   * now so metadata authored once stays correct.
   */
  lazy?: boolean
}

/**
 * A function descriptor — the single source of truth that drives (a) parse-time
 * validation, (b) formula-bar autocomplete/help, and (c) the machine-readable
 * catalog exposed to AI (§2.2). Builtins and custom pack functions share this
 * shape: no second-class citizens.
 */
export interface FunctionDef {
  /** Namespaced + case-insensitive: `SUM`, `JEV.IF`, `ACME.TAX`. */
  name: string
  /** `'sync'` (default) runs inside the evaluator; `'async'` is M9. */
  kind?: 'sync' | 'async'
  minArgs?: number
  /** Defaults to `minArgs`. Use `Infinity` for variadic. */
  maxArgs?: number
  volatile?: boolean
  /** One-line human description (powers help + the AI catalog). */
  description?: string
  args?: Array<ArgDescriptor>
  returns?: CellValueType
  /**
   * Version string folded into the async call key (§3.1). Bumping it on a
   * pack/function upgrade invalidates saved results instead of silently
   * rewriting a workbook's history. Defaults to `'0'`.
   */
  version?: string
  /** Sync kind: compute the value directly. Required unless `kind: 'async'`. */
  evaluate?: (ctx: FnContext) => CellValue
  /**
   * Async kind only (§3): build the request payload for the host port from the
   * evaluated arguments. Optional — if omitted, the scheduler forms the request
   * from the call's scalar arguments. The evaluator never awaits; the result
   * returns through the scheduler and a later sync recalc.
   */
  request?: (ctx: FnContext) => AsyncRequestInput
}

/**
 * One evaluated async argument: a scalar, or — when the argument is a range /
 * reference — its materialized contents as a dense 2D grid. Range arguments are
 * folded into the call key by content, so an async function recalcs when a cell
 * in its range argument changes (a non-builtin receives ranges like a builtin).
 */
export type AsyncArgValue = CellValue | Array<Array<CellValue>>

/** What a function's `request` builder returns — the args that identify the call. */
export interface AsyncRequestInput {
  /** Argument values that (with name + version) form the call key. */
  args: Array<AsyncArgValue>
}

/** A single host-executable async request, keyed for dedupe/caching (§3.1). */
export interface AsyncRequest {
  /** Function name (upper-cased). */
  name: string
  /** Function/pack version — part of the call key. */
  version: string
  /** Evaluated argument values (scalars, or 2D grids for range arguments). */
  args: Array<AsyncArgValue>
  /** The call key: `hash(name + version + args)`. Stable across the workbook. */
  key: string
}

/** The result of one async request, addressed by its call key. */
export interface AsyncResult {
  key: string
  /** Resolved value — or an `ErrorValue` for a failed request (negative cache). */
  value: CellValue
}

/**
 * Host-provided async execution port (§3.1). The core emits batched requests
 * for one function; the host performs all I/O and resolves each by key. Keys and
 * secrets never enter the core — the reference deployment executes via a proxy.
 *
 * **Contract:** `execute` returns one {@link AsyncResult} per request, each
 * carrying a per-request value — an {@link ErrorValue} for a failed request, not
 * a thrown exception. A rejected promise (or a thrown error) is a batch-level
 * failure: the scheduler maps *every* request in that batch to `#VALUE!`, so a
 * port that wants per-request error fidelity must resolve, never throw.
 */
export interface AsyncPort {
  execute: (
    name: string,
    requests: Array<AsyncRequest>,
    signal?: AbortSignalLike,
  ) => Promise<Array<AsyncResult>>
}

/**
 * Where a registered function came from — the single origin tag every function
 * carries in the one registry:
 *   - `builtin`   — a core built-in (bare names, reserved).
 *   - `pack`      — registered as part of a {@link FunctionPack} (see `pack`).
 *   - `code-mode` — authored on the fly (Code Mode); carries a serializable
 *     source record so it survives export/rehydrate.
 *   - `host`      — registered directly by the host (the explicitly
 *     host-trusted escape hatch; bypasses the example gate).
 */
export type FunctionOrigin = 'builtin' | 'pack' | 'code-mode' | 'host'

/**
 * A bundle of related custom functions registered together under one namespace,
 * carrying the `{ name, version }` recorded in the workbook portability manifest
 * (§2.2). Every function should be named `${name}.FOO`.
 */
export interface FunctionPack {
  name: string
  version: string
  functions: Array<FunctionDef>
}

/** `{ name, version }` recorded per pack for portability (§2.2). */
export interface PackManifestEntry {
  name: string
  version: string
}

/** A flattened, serializable view of one registered function. */
export interface FunctionCatalogEntry {
  name: string
  kind: 'sync' | 'async'
  volatile: boolean
  minArgs: number
  maxArgs: number
  description?: string
  args?: Array<ArgDescriptor>
  returns?: CellValueType
  origin: FunctionOrigin
  /** Pack namespace this function was registered under, if any. */
  pack?: string
  /** Version string (code-mode hash / pack version), when the def carries one. */
  version?: string
  /**
   * Live call-site count — how many formulas reference this function right now.
   * Present only on the workbook-enriched catalog (`workbook.functionCatalog()`),
   * so unused functions can be surfaced for cleanup. `undefined` on the bare
   * registry catalog.
   */
  callSites?: number
}

/**
 * Thrown by {@link FunctionRegistry.register}/`registerPack` when a custom
 * function would shadow a builtin, duplicate another custom function, or use a
 * bare (non-namespaced) name reserved for builtins.
 */
export class FunctionCollisionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'FunctionCollisionError'
  }
}

export class FunctionRegistry {
  private readonly map = new Map<string, FunctionDef>()
  private readonly origin = new Map<string, FunctionOrigin>()
  private readonly packOf = new Map<string, string>()
  private readonly packList: Array<PackManifestEntry> = []
  /**
   * The serializable source record for a code-mode function — the one place it
   * lives, so `removeFunction` drops it from the export too (no sidecar to
   * resurrect it). Opaque to core (`@tanstack/spreadsheet-codemode` owns the
   * shape); keyed by upper-cased name.
   */
  private readonly sourceOf = new Map<string, unknown>()

  /**
   * Register a builtin. Overwrites silently and performs no collision checks —
   * builtins are trusted and are the names custom functions may not shadow.
   */
  define(def: FunctionDef): this {
    const key = def.name.toUpperCase()
    this.map.set(key, def)
    this.origin.set(key, 'builtin')
    return this
  }

  /**
   * Register a custom (pack / code-mode / host) function. Enforces the §2.2
   * namespacing law:
   *   - may not shadow a builtin (bare builtin names are reserved),
   *   - may not duplicate an already-registered custom function,
   *   - must be namespaced (`PACK.NAME`) — bare names are builtin-only.
   * Lookup/collision checks are case-insensitive (Excel semantics). The origin
   * tag (`pack` / `code-mode` / `host`) is recorded on the one registry; a
   * `source` record (code-mode) rides along so it survives export.
   */
  register(
    def: FunctionDef,
    opts: {
      pack?: string
      replace?: boolean
      origin?: FunctionOrigin
      source?: unknown
    } = {},
  ): this {
    const key = def.name.toUpperCase()
    const existing = this.origin.get(key)
    if (existing === 'builtin') {
      throw new FunctionCollisionError(
        `'${def.name}' is a built-in function and cannot be redefined`,
      )
    }
    if (existing && !opts.replace) {
      throw new FunctionCollisionError(
        `function '${def.name}' is already registered`,
      )
    }
    if (!key.includes('.')) {
      throw new FunctionCollisionError(
        `custom function '${def.name}' must be namespaced (e.g. PACK.NAME); ` +
          `bare names are reserved for built-ins`,
      )
    }
    this.map.set(key, { kind: 'sync', ...def })
    this.origin.set(key, opts.origin ?? (opts.pack ? 'pack' : 'host'))
    if (opts.pack) this.packOf.set(key, opts.pack)
    else this.packOf.delete(key)
    if (opts.source !== undefined) this.sourceOf.set(key, opts.source)
    else this.sourceOf.delete(key)
    return this
  }

  /** The stored source records for every function with the given origin. */
  sources(origin: FunctionOrigin): Array<unknown> {
    const out: Array<unknown> = []
    for (const [key, o] of this.origin) {
      if (o === origin && this.sourceOf.has(key))
        out.push(this.sourceOf.get(key))
    }
    return out
  }

  /** Remove a custom function. Builtins cannot be unregistered. Returns success. */
  unregister(name: string): boolean {
    const key = name.toUpperCase()
    const o = this.origin.get(key)
    if (o === undefined || o === 'builtin') return false
    this.map.delete(key)
    this.origin.delete(key)
    this.packOf.delete(key)
    this.sourceOf.delete(key)
    return true
  }

  /**
   * Register every function in a pack and record it in the manifest. Each
   * function must be namespaced under the pack (`${pack.name}.FOO`). Registration
   * is all-or-nothing: a collision rolls back any functions already added.
   */
  registerPack(pack: FunctionPack): this {
    const prefix = pack.name.toUpperCase() + '.'
    const added: Array<string> = []
    try {
      for (const fn of pack.functions) {
        const key = fn.name.toUpperCase()
        if (!key.startsWith(prefix)) {
          throw new FunctionCollisionError(
            `function '${fn.name}' is not namespaced under pack '${pack.name}'`,
          )
        }
        this.register(fn, { pack: pack.name, origin: 'pack' })
        added.push(key)
      }
    } catch (e) {
      for (const key of added) {
        this.map.delete(key)
        this.origin.delete(key)
        this.packOf.delete(key)
        this.sourceOf.delete(key)
      }
      throw e
    }
    this.packList.push({ name: pack.name, version: pack.version })
    return this
  }

  get(name: string): FunctionDef | undefined {
    return this.map.get(name.toUpperCase())
  }

  has(name: string): boolean {
    return this.map.has(name.toUpperCase())
  }

  originOf(name: string): FunctionOrigin | undefined {
    return this.origin.get(name.toUpperCase())
  }

  /** Names of all functions flagged volatile (recalc every commit). */
  volatileNames(): Set<string> {
    const out = new Set<string>()
    for (const def of this.map.values()) {
      if (def.volatile) out.add(def.name.toUpperCase())
    }
    return out
  }

  /** Every registered pack's `{ name, version }` (the portability manifest). */
  manifest(): Array<PackManifestEntry> {
    return this.packList.map((p) => ({ ...p }))
  }

  /**
   * A flattened, sorted view of every registered function — the metadata UI
   * layers and AI agents consume. Authored once on each descriptor (§2.2).
   */
  catalog(): Array<FunctionCatalogEntry> {
    const out: Array<FunctionCatalogEntry> = []
    for (const [key, def] of this.map) {
      const minArgs = def.minArgs ?? 0
      out.push({
        name: def.name,
        kind: def.kind ?? 'sync',
        volatile: def.volatile ?? false,
        minArgs,
        maxArgs: def.maxArgs ?? minArgs,
        description: def.description,
        args: def.args,
        returns: def.returns,
        origin: this.origin.get(key) ?? 'host',
        pack: this.packOf.get(key),
        version: def.version,
      })
    }
    out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    return out
  }
}
