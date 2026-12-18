/**
 * Dependency graph: precedents/dependents for scalar refs, plus a
 * dirty-rectangle bucket index (and a separate whole-line registry) for range
 * refs. Node identity is workbook-global — `${sheet}\u0000${cellKey}` — because
 * dependencies cross sheets.
 *
 * The load-bearing correctness rule is *diffing*: when a formula changes we add
 * and remove exactly the edges that changed, on both scalar and range sides.
 * Clearing-and-rebuilding, or forgetting to remove reverse edges on delete,
 * leaves stale dependents and permanent over-invalidation.
 */

import { rectContains } from './addr'
import type { CellKey, Rect, SheetId } from './types'

export type NodeId = string

const SEP = '\u0000'

export function nodeId(sheet: SheetId, key: CellKey): NodeId {
  return sheet + SEP + key
}
export function decodeNode(id: NodeId): { sheet: SheetId; key: CellKey } {
  const i = id.lastIndexOf(SEP)
  return { sheet: id.slice(0, i), key: Number(id.slice(i + 1)) }
}

/** Coarse bucket dimensions. Rows are the huge axis, so the band is coarser. */
const BAND_ROWS = 4096
const BAND_COLS = 64

function bucketKey(sheet: SheetId, row: number, col: number): string {
  return `${sheet}${SEP}${Math.floor(row / BAND_ROWS)}${SEP}${Math.floor(col / BAND_COLS)}`
}

/** A range dependency: one formula reading one rectangle on one sheet. */
export interface RangeDep {
  formula: NodeId
  sheet: SheetId
  rect: Rect
  /** Bucket keys this dep is registered in (empty when `whole`). */
  buckets: Array<string>
  /** Whole-column or whole-row ranges bypass bucketing (they'd explode it). */
  whole: boolean
}

/** A formula's precedents, as computed from its AST. */
export interface Precedents {
  scalar: Set<NodeId>
  ranges: Array<{ sheet: SheetId; rect: Rect }>
  volatile: boolean
}

export class DepGraph {
  private readonly precedents = new Map<NodeId, Set<NodeId>>()
  private readonly dependents = new Map<NodeId, Set<NodeId>>()
  private readonly nodeRanges = new Map<NodeId, Array<RangeDep>>()
  private readonly bucketIndex = new Map<string, Set<RangeDep>>()
  private readonly wholeRanges = new Map<SheetId, Set<RangeDep>>()
  readonly volatile = new Set<NodeId>()

  /** Replace a formula's precedents, diffing scalar edges and re-registering ranges. */
  setPrecedents(node: NodeId, next: Precedents): void {
    // --- scalar edges: add/remove only what changed ---
    const prev = this.precedents.get(node) ?? EMPTY
    for (const p of prev) {
      if (!next.scalar.has(p)) this.removeDependent(p, node)
    }
    for (const p of next.scalar) {
      if (!prev.has(p)) this.addDependent(p, node)
    }
    if (next.scalar.size > 0) this.precedents.set(node, next.scalar)
    else this.precedents.delete(node)

    // --- range edges: unregister old, register new ---
    this.unregisterRanges(node)
    if (next.ranges.length > 0) {
      const deps: Array<RangeDep> = []
      for (const { sheet, rect } of next.ranges) {
        deps.push(this.registerRange(node, sheet, rect))
      }
      this.nodeRanges.set(node, deps)
    }

    // --- volatile ---
    if (next.volatile) this.volatile.add(node)
    else this.volatile.delete(node)
  }

  /** Remove all outgoing edges of a node (it became a literal or was deleted). */
  clearNode(node: NodeId): void {
    this.setPrecedents(node, { scalar: new Set(), ranges: [], volatile: false })
  }

  /** Formulas that directly reference `node` via a scalar ref. */
  dependentsOf(node: NodeId): Iterable<NodeId> {
    return this.dependents.get(node) ?? EMPTY
  }

  /** Scalar precedents of `node` (for topo ordering). */
  scalarPrecedentsOf(node: NodeId): Iterable<NodeId> {
    return this.precedents.get(node) ?? EMPTY
  }

  /**
   * Precedent nodes living on `sheet` that have at least one dependent — i.e.
   * the cells of a (virtual) sheet that some formula reads. Used to invalidate
   * every reader of a virtual sheet when its backing state changes (§6.2).
   */
  precedentNodesOnSheet(sheet: SheetId): Array<NodeId> {
    const out: Array<NodeId> = []
    for (const node of this.dependents.keys()) {
      if (decodeNode(node).sheet === sheet) out.push(node)
    }
    return out
  }

  /** Range deps owned by `node` (for topo ordering against dirty cells). */
  rangesOf(node: NodeId): ReadonlyArray<RangeDep> {
    return this.nodeRanges.get(node) ?? []
  }

  /** Formulas whose range covers the cell at (sheet, row, col). */
  rangeFormulasCovering(sheet: SheetId, row: number, col: number): Set<NodeId> {
    const out = new Set<NodeId>()
    const bucket = this.bucketIndex.get(bucketKey(sheet, row, col))
    if (bucket) {
      for (const dep of bucket) {
        if (rectContains(dep.rect, row, col)) out.add(dep.formula)
      }
    }
    const whole = this.wholeRanges.get(sheet)
    if (whole) {
      for (const dep of whole) {
        if (rectContains(dep.rect, row, col)) out.add(dep.formula)
      }
    }
    return out
  }

  // -------------------------------------------------------------------------

  private addDependent(precedent: NodeId, dependent: NodeId): void {
    let set = this.dependents.get(precedent)
    if (!set) {
      set = new Set()
      this.dependents.set(precedent, set)
    }
    set.add(dependent)
  }

  private removeDependent(precedent: NodeId, dependent: NodeId): void {
    const set = this.dependents.get(precedent)
    if (!set) return
    set.delete(dependent)
    if (set.size === 0) this.dependents.delete(precedent)
  }

  private registerRange(node: NodeId, sheet: SheetId, rect: Rect): RangeDep {
    const whole = this.isWhole(rect)
    const dep: RangeDep = { formula: node, sheet, rect, buckets: [], whole }
    if (whole) {
      let set = this.wholeRanges.get(sheet)
      if (!set) {
        set = new Set()
        this.wholeRanges.set(sheet, set)
      }
      set.add(dep)
    } else {
      for (
        let rb = Math.floor(rect.r0 / BAND_ROWS);
        rb <= Math.floor(rect.r1 / BAND_ROWS);
        rb++
      ) {
        for (
          let cb = Math.floor(rect.c0 / BAND_COLS);
          cb <= Math.floor(rect.c1 / BAND_COLS);
          cb++
        ) {
          const key = `${sheet}${SEP}${rb}${SEP}${cb}`
          dep.buckets.push(key)
          let set = this.bucketIndex.get(key)
          if (!set) {
            set = new Set()
            this.bucketIndex.set(key, set)
          }
          set.add(dep)
        }
      }
    }
    return dep
  }

  private unregisterRanges(node: NodeId): void {
    const deps = this.nodeRanges.get(node)
    if (!deps) return
    for (const dep of deps) {
      if (dep.whole) {
        this.wholeRanges.get(dep.sheet)?.delete(dep)
      } else {
        for (const key of dep.buckets) {
          const set = this.bucketIndex.get(key)
          if (set) {
            set.delete(dep)
            if (set.size === 0) this.bucketIndex.delete(key)
          }
        }
      }
    }
    this.nodeRanges.delete(node)
  }

  private isWhole(rect: Rect): boolean {
    // A range covers so many bands it should skip bucketing: any range whose row
    // span exceeds a handful of bands (e.g. whole columns `A:A`) or col span
    // exceeds a handful (whole rows `1:1`).
    const rowBands =
      Math.floor(rect.r1 / BAND_ROWS) - Math.floor(rect.r0 / BAND_ROWS)
    const colBands =
      Math.floor(rect.c1 / BAND_COLS) - Math.floor(rect.c0 / BAND_COLS)
    return rowBands > 8 || colBands > 8
  }
}

const EMPTY: Set<NodeId> = new Set()
