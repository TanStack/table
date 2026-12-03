/**
 * The async capability (M9, §3): the async-facing surface over the kernel's
 * `Scheduler`. Opt-in; `new Workbook()` includes it by default.
 *
 * The `Scheduler` itself is created in the kernel constructor (it is wired into
 * the evaluator environment's async hook). This capability wires the
 * async-facing methods — `settle`/`asyncStats`/`exportAsyncCache`/`resumeAsync`/
 * `refreshAsync` — plus the private `onAsyncResolved` resolution callback the
 * kernel's scheduler invokes, and the `asyncCallSites` scan. The kernel's
 * `assertAsyncRoutable` gating (which rejects registering an async function with
 * no execution route) stays in the kernel's function-registry plumbing.
 */

import { nodeId } from '../deps'
import type { WorkbookCapability, WorkbookInternal } from '../capability'
import type { AsyncCacheSeed, SchedulerStats } from '../async'
import type { NodeId } from '../deps'
import type { CommitResult, Node } from '../types'

declare module '../capability' {
  interface WorkbookPlugins {
    asyncCapability: WorkbookCapability
  }
  interface Workbook_FeatureMap {
    asyncCapability: Workbook_Async
  }
}

/**
 * The method surface the async capability contributes to a `Workbook`, plus the
 * private `onAsyncResolved` callback the kernel's scheduler invokes on batch
 * resolution.
 */
export interface Workbook_Async {
  /**
   * Resolve once no async requests remain in flight (all resolved, errored, or
   * budget-paused-and-reported). Required by headless consumers and tests before
   * reading async-dependent values.
   */
  settle: () => Promise<void>
  /** Scheduler counters (cache size, in-flight, dispatched, batches, paused). */
  asyncStats: () => SchedulerStats
  /** Persist the async result cache (last value + timestamp per call key). */
  exportAsyncCache: () => Array<AsyncCacheSeed>
  /**
   * Raise the async budget cap and re-dispatch every budget-paused request
   * (default: lift to unlimited). The released requests flush on the next pass;
   * their cells resolve through the normal async recalc.
   */
  resumeAsync: (additional?: number) => void
  /**
   * Invalidate cached async results so they refire on the next recalc. With no
   * argument, clears the whole cache; `key` targets one call key; `functionName`
   * targets every result for that function name. The affected async call sites
   * are recomputed (and refire).
   */
  refreshAsync: (opts?: { key?: string; functionName?: string }) => CommitResult
  /**
   * A batch resolved: re-evaluate the owning nodes and ripple to dependents
   * through the normal synchronous recalc. Invoked by the kernel scheduler's
   * `onResolved` hook. Not part of the public surface.
   * @internal
   */
  onAsyncResolved: (nodes: Array<NodeId>) => void
}

export const asyncCapability: WorkbookCapability = {
  construct(internal: WorkbookInternal): void {
    const api = internal as unknown as WorkbookInternal & Workbook_Async

    /** Nodes of every formula whose AST calls an async function. */
    const asyncCallSites = (): Array<NodeId> => {
      const out: Array<NodeId> = []
      const callsAsync = (node: Node): boolean => {
        switch (node.type) {
          case 'call':
            return (
              internal.functions.get(node.name)?.kind === 'async' ||
              node.args.some(callsAsync)
            )
          case 'unary':
            return callsAsync(node.operand)
          case 'binary':
            return callsAsync(node.left) || callsAsync(node.right)
          default:
            return false
        }
      }
      for (const [sheetId, sheet] of internal.sheetMap) {
        for (const key of sheet.keys()) {
          const cell = sheet.get(key)
          if (cell?.ast && callsAsync(cell.ast)) out.push(nodeId(sheetId, key))
        }
      }
      return out
    }

    api.onAsyncResolved = function onAsyncResolved(nodes: Array<NodeId>): void {
      // Coalesced per batch to avoid recalc storms when many results land
      // together. A superseded node recomputes to its *current* call key — the
      // stale cached value is never read.
      if (nodes.length === 0) {
        internal.scheduler.flush()
        return
      }
      internal.commit(nodes, [])
    }

    api.settle = function settle(): Promise<void> {
      return internal.scheduler.settle()
    }

    api.asyncStats = function asyncStats(): SchedulerStats {
      return internal.scheduler.stats()
    }

    api.exportAsyncCache = function exportAsyncCache(): Array<AsyncCacheSeed> {
      return internal.scheduler.exportCache()
    }

    api.resumeAsync = function resumeAsync(additional?: number): void {
      if (internal.scheduler.resume(additional)) internal.scheduler.flush()
    }

    api.refreshAsync = function refreshAsync(
      opts: { key?: string; functionName?: string } = {},
    ): CommitResult {
      const whole = opts.key === undefined && opts.functionName === undefined
      internal.scheduler.invalidate(
        whole ? undefined : { key: opts.key, functionName: opts.functionName },
      )
      const sites = opts.functionName
        ? internal.callSitesOf(opts.functionName)
        : asyncCallSites()
      return sites.length
        ? internal.commit(sites, [])
        : { applied: [], recalculated: [], cycles: [] }
    }
  },
}
