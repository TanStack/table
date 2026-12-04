/**
 * The async scheduler (Extension Spec §3) — the state machine *around* the
 * synchronous evaluator. The evaluator never awaits: on reaching an async call
 * it looks up a cached result or hands a request to this scheduler and returns
 * `pending`. The scheduler dedupes by call key, batches by function, dispatches
 * through a host {@link AsyncPort}, and on resolution writes a result cache and
 * asks the workbook to re-invalidate + recalc (a normal synchronous pass, which
 * now finds the cached value).
 *
 * Invariants it preserves (§1, §3):
 *   - Results are cached by call key (function identity + version + args), so a
 *     precedent change mid-flight produces a *different* key — a late result for
 *     the superseded key lands in an unread cache slot and never clobbers the
 *     cell. (race → stale discard)
 *   - A rejected request is negative-cached as an error value, so unrelated
 *     recalcs do not re-fire it.
 *   - Reopening a workbook with a seeded cache resolves from cache without
 *     firing (no paid request before the user has seen a number).
 */

import { CALL_KEY_SEP } from './eval'
import type { NodeId } from './deps'
import type {
  AbortSignalLike,
  AsyncPort,
  AsyncRequest,
  AsyncResult,
} from './ports'
import type { CellValue, ErrorValue } from './types'

/** A cached async result plus the timestamp it was stored (persistence/staleness). */
export interface AsyncCacheEntry {
  value: CellValue
  /** ms since epoch when stored. */
  at: number
}

/** A persisted cache row: `exportCache()` emits these; seed them on reopen. */
export interface AsyncCacheSeed {
  key: string
  value: CellValue
  at?: number
}

export interface SchedulerOptions {
  port?: AsyncPort
  /** Re-invalidate + recalc the given nodes after a batch resolves (coalesced). */
  onResolved: (nodes: Array<NodeId>) => void
  /** Max total requests dispatched before pausing; `Infinity` = unlimited (opt-in cap). */
  budget?: number
  /** Clock for result timestamps. */
  now?: () => number
  /** Seed values (persistence) that resolve without firing. */
  seed?: Array<AsyncCacheSeed>
  /**
   * How long (ms) a negative (error) cache entry is trusted before it expires
   * and the next recalc refires the request. `Infinity` keeps errors cached for
   * the session. Success results are cached permanently (endorsed semantics).
   */
  negativeTtl?: number
}

export interface SchedulerStats {
  /** Results currently cached (resolved or negative-cached). */
  cached: number
  /** Distinct keys dispatched and awaiting a result. */
  inFlight: number
  /** Total requests sent to the port (round-trip proxy — dedupe/batch metric). */
  dispatched: number
  /** Total `port.execute` calls (batching proof: ≪ dispatched when batched). */
  batches: number
  /**
   * Requests withheld because the opt-in budget is exhausted — **budget-paused
   * only** (unroutable async is rejected at registration, never counted here).
   * `resume()` raises the cap and re-flushes these.
   */
  paused: number
  /** Whether a budget resume would have paused requests to dispatch. */
  budget: number
}

const BATCH_FAILURE: ErrorValue = { kind: 'error', code: '#VALUE!' }

export class Scheduler {
  private readonly cache = new Map<string, AsyncCacheEntry>()
  /** Requests collected during the current recalc pass, not yet dispatched. */
  private readonly pendingReqs = new Map<
    string,
    { req: AsyncRequest; nodes: Set<NodeId> }
  >()
  /** Keys dispatched and awaiting resolution → the nodes depending on each. */
  private readonly inFlight = new Map<
    string,
    { nodes: Set<NodeId>; promise: Promise<void> }
  >()
  /** Requests withheld by the budget, kept whole so `resume()` can re-dispatch them. */
  private readonly budgetPaused = new Map<
    string,
    { req: AsyncRequest; nodes: Set<NodeId> }
  >()

  private readonly port?: AsyncPort
  private readonly onResolved: (nodes: Array<NodeId>) => void
  private budget: number
  private readonly now: () => number
  private readonly negativeTtl: number

  private dispatched = 0
  private batches = 0

  constructor(opts: SchedulerOptions) {
    this.port = opts.port
    this.onResolved = opts.onResolved
    this.budget = opts.budget ?? Infinity
    this.now = opts.now ?? (() => Date.now())
    this.negativeTtl = opts.negativeTtl ?? 30_000
    for (const s of opts.seed ?? []) {
      this.cache.set(s.key, { value: s.value, at: s.at ?? 0 })
    }
  }

  /**
   * Resolved/cached value for a call key, or `undefined` if not yet available.
   * A negative (error) entry past its cooldown is treated as a miss and evicted,
   * so the next recalc refires it; success entries never expire.
   */
  lookup(key: string): CellValue | undefined {
    const e = this.cache.get(key)
    if (!e) return undefined
    const isError =
      e.value !== null &&
      typeof e.value === 'object' &&
      e.value.kind === 'error'
    if (
      isError &&
      this.negativeTtl !== Infinity &&
      this.now() - e.at > this.negativeTtl
    ) {
      this.cache.delete(key)
      return undefined
    }
    return e.value
  }

  /** Record a cache-miss request produced while evaluating `node` (if any). */
  record(req: AsyncRequest, node?: NodeId): void {
    if (this.cache.has(req.key)) return // already resolved — nothing to do
    const live = this.inFlight.get(req.key)
    if (live) {
      // Same computation already in flight: just attach this node so it is
      // invalidated when the shared result arrives (cross-cell dedupe).
      if (node) live.nodes.add(node)
      return
    }
    let entry = this.pendingReqs.get(req.key)
    if (!entry)
      this.pendingReqs.set(req.key, (entry = { req, nodes: new Set() }))
    if (node) entry.nodes.add(node)
  }

  /**
   * Dispatch everything collected since the last flush. Dedupe already happened
   * in {@link record} (keyed map); here we batch by function name and respect the
   * budget. Called by the workbook after every recalc pass.
   */
  flush(): void {
    if (this.pendingReqs.size === 0) return

    // Async functions are rejected at registration unless a port is wired, so by
    // the time a request exists a port exists too. Guard defensively anyway.
    if (!this.port) {
      this.pendingReqs.clear()
      return
    }

    const nodesByKey = new Map<string, Set<NodeId>>()
    const toDispatch: Array<AsyncRequest> = []
    for (const [key, entry] of this.pendingReqs) {
      if (this.dispatched >= this.budget) {
        // Budget exhausted: withhold whole, so resume() can re-dispatch.
        this.budgetPaused.set(key, entry)
        continue
      }
      toDispatch.push(entry.req)
      nodesByKey.set(key, entry.nodes)
      this.dispatched++
    }
    this.pendingReqs.clear()
    if (toDispatch.length === 0) return

    // Batch by function name — a provider that accepts arrays sees one call for
    // a filled-down column, not N round trips.
    const byName = new Map<string, Array<AsyncRequest>>()
    for (const req of toDispatch) {
      let group = byName.get(req.name)
      if (!group) byName.set(req.name, (group = []))
      group.push(req)
    }

    for (const [name, reqs] of byName) {
      this.batches++
      const controller = makeAbort()
      const promise = this.port.execute(name, reqs, controller).then(
        (results) => this.applyResults(results),
        () =>
          this.applyResults(
            reqs.map((r) => ({ key: r.key, value: BATCH_FAILURE })),
          ),
      )
      for (const req of reqs) {
        this.inFlight.set(req.key, { nodes: nodesByKey.get(req.key)!, promise })
      }
    }
  }

  /** Write resolved values to the cache and trigger one coalesced recalc. */
  private applyResults(results: Array<AsyncResult>): void {
    const nodes = new Set<NodeId>()
    for (const res of results) {
      this.cache.set(res.key, { value: res.value, at: this.now() })
      const live = this.inFlight.get(res.key)
      if (live) {
        for (const n of live.nodes) nodes.add(n)
        this.inFlight.delete(res.key)
      }
    }
    this.onResolved([...nodes])
  }

  /**
   * Resolve when no requests remain in flight. Resolutions re-enter the workbook
   * (recalc → flush), which may spawn further requests (chained async); the loop
   * drains those too. Budget-paused requests are *not* awaited (they stay
   * pending and are reported), matching the spec's "budget-paused-and-reported".
   */
  async settle(): Promise<void> {
    while (this.inFlight.size > 0) {
      const promises = new Set<Promise<void>>()
      for (const v of this.inFlight.values()) promises.add(v.promise)
      await Promise.allSettled(promises)
    }
  }

  /** Persist the cache (last value + timestamp per key) for reopen. */
  exportCache(): Array<AsyncCacheSeed> {
    const out: Array<AsyncCacheSeed> = []
    for (const [key, e] of this.cache)
      out.push({ key, value: e.value, at: e.at })
    return out
  }

  stats(): SchedulerStats {
    return {
      cached: this.cache.size,
      inFlight: this.inFlight.size,
      dispatched: this.dispatched,
      batches: this.batches,
      paused: this.budgetPaused.size,
      budget: this.budget,
    }
  }

  /**
   * Raise the budget cap (by `additional`, default: lift to unlimited) and
   * re-queue every budget-paused request for the next {@link flush}. Returns
   * `true` if anything was released.
   */
  resume(additional?: number): boolean {
    this.budget = additional === undefined ? Infinity : this.budget + additional
    if (this.budgetPaused.size === 0) return false
    for (const [key, entry] of this.budgetPaused) {
      if (!this.pendingReqs.has(key) && !this.inFlight.has(key)) {
        this.pendingReqs.set(key, entry)
      }
    }
    this.budgetPaused.clear()
    return true
  }

  /**
   * Evict cached results so the next recalc refires them: everything (no args),
   * a single call `key`, or every entry for a `functionName` (per-function).
   */
  invalidate(opts?: { key?: string; functionName?: string }): void {
    if (!opts) {
      this.cache.clear()
      return
    }
    if (opts.key) this.cache.delete(opts.key)
    if (opts.functionName) {
      const prefix = opts.functionName.toUpperCase() + CALL_KEY_SEP
      for (const k of [...this.cache.keys()]) {
        if (k.startsWith(prefix)) this.cache.delete(k)
      }
    }
  }
}

/**
 * The {@link AbortSignalLike} handed to `port.execute`. **Cancellation is not
 * supported**: this signal never flips to `aborted`, so a host must not rely on
 * it to stop in-flight work. It is not decorative, though — correctness does not
 * need it: a superseded computation produces a *different* call key, so its late
 * result lands in an unread cache slot and never clobbers the cell. The signal
 * is kept in the contract so a future host-driven cancellation can wire in
 * without a signature change; today it is honestly a no-op.
 */
function makeAbort(): AbortSignalLike {
  return { aborted: false }
}
