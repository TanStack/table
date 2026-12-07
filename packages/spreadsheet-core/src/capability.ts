/**
 * The workbook capability (feature) system — a v9-native, opt-in, fully-typed
 * registry that mirrors `@tanstack/table-core`'s `Plugins` / `*_FeatureMap`
 * design.
 *
 * A {@link Workbook} is split into a *kernel* (always present: sheets, atoms,
 * mutation/commit/recalc, dep graph, the function registry) and a set of
 * *capabilities* (opt-in: formats, merges, clipboard, fill, provenance, names,
 * async). Each capability is a plain object with a `construct(internal)` hook
 * that assigns its methods onto the workbook instance, reading whatever private
 * kernel state it needs through the {@link WorkbookInternal} accessor.
 *
 * The type-level machinery (`Workbook_FeatureMap`, `ExtractFeatureMapTypes`)
 * mirrors table-core exactly, so a consumer who opts into a narrow set of
 * capabilities gets a {@link Workbook} type carrying only those methods, while
 * `new Workbook()` / `createWorkbook()` carry every default capability's method.
 */

import type { Atom } from '@tanstack/store'
import type { Scheduler } from './async'
import type { DepGraph, NodeId } from './deps'
import type { Environment } from './eval'
import type { Sheet } from './sheet'
import type { DefinedName } from './workbook'
import type {
  CellKey,
  CommitResult,
  Patch,
  Rect,
  SheetId,
  SheetProvenance,
} from './types'
import type { FunctionRegistry } from './ports'

/* -------------------------------------------------------------------------- */
/* Type utilities (mirrors table-core's TableFeatures.ts)                     */
/* -------------------------------------------------------------------------- */

/**
 * Detects whether a type is `any`.
 *
 * The feature-map helper needs a separate `any` path so broad generic usage
 * (e.g. the bare {@link WorkbookKernel} typed with `AllCapabilities`) still
 * exposes all known capability APIs instead of narrowing to no keys.
 */
export type IsAny<T> = 0 extends 1 & T ? true : false

/** Converts a union to an intersection. */
type UnionToIntersection<T> = (T extends any ? (x: T) => void : never) extends (
  x: infer I,
) => void
  ? I
  : never

/** Converts a union to an intersection, returning `{}` for `never`. */
type UnionToIntersectionOrEmpty<T> = [T] extends [never]
  ? {}
  : UnionToIntersection<T> & {}

/**
 * Extracts the API contributed by the capabilities present in `TCaps`.
 *
 * When `TCaps` is `any`, all feature-map entries are included; otherwise only
 * entries whose keys are present in `TCaps` are intersected together.
 */
export type ExtractFeatureMapTypes<
  TCaps extends WorkbookCapabilities,
  TFeatureMap extends object,
> =
  IsAny<TCaps> extends true
    ? UnionToIntersection<TFeatureMap[keyof TFeatureMap]>
    : UnionToIntersectionOrEmpty<
        TFeatureMap[Extract<keyof TCaps, keyof TFeatureMap>]
      >

/* -------------------------------------------------------------------------- */
/* Internal accessor                                                          */
/* -------------------------------------------------------------------------- */

/**
 * The internal kernel surface a capability's `construct` hook may read and
 * mutate. This is the narrow, privileged accessor that lets a capability reach
 * exactly the private kernel state it needs — nothing more. Kept deliberately
 * minimal: add a member here only when a capability genuinely requires it.
 */
export interface WorkbookInternal {
  /** The writable state atoms (public `atoms` is the read-only facade). */
  readonly baseAtoms: {
    revision: Atom<number>
    sheets: Atom<Array<SheetId>>
  }
  /** Display number-format codes per sheet (formats capability). */
  readonly formats: Map<SheetId, Map<CellKey, string>>
  /** Merge rectangles per sheet (merges capability). */
  readonly merges: Map<SheetId, Array<Rect>>
  /** Defined names, keyed by the names capability's table key. */
  readonly names: Map<string, DefinedName>
  /** Provenance recorded per source sheet (provenance capability). */
  readonly provenance: Map<SheetId, SheetProvenance>
  /** Last staged extent per source sheet (provenance capability). */
  readonly stagedExtents: Map<SheetId, Rect>
  /** The async scheduler (async capability). */
  readonly scheduler: Scheduler
  /** The dependency graph (names capability, for recalc wiring). */
  readonly deps: DepGraph
  /** The evaluator environment. */
  readonly env: Environment
  /** The function registry. */
  readonly functions: FunctionRegistry

  /** Read access to real sheets (names/async scan cell ASTs). */
  readonly sheetMap: ReadonlyMap<SheetId, Sheet>
  /** Read access to virtual sheet ids (names collision checks). */
  hasVirtualSheet: (id: SheetId) => boolean
  /** The workbook's sheet order (names scope fallback). */
  sheetOrder: () => ReadonlyArray<SheetId>

  /** The current volatile-function name set (names capability recomputes). */
  volatileNames: Set<string>

  /** Assert a writable sheet exists, throwing the kernel's standard errors. */
  requireSheet: (id: SheetId) => Sheet
  /** Notify regions intersecting the changed keys. */
  notifyRegions: (changedBySheet: Map<SheetId, Set<CellKey>>) => void
  /** Run a guarded recalc commit (names/async ripple through this). */
  commit: (changed: Array<NodeId>, applied: Array<Patch>) => CommitResult
  /** Reparse a cell's formula and update its dep edges (names capability). */
  updateDeps: (sheet: SheetId, key: CellKey) => void
  /** Nodes of every formula whose AST calls `name` (async/function paths). */
  callSitesOf: (name: string) => Array<NodeId>
  /**
   * Resolve a defined name to its record (scope fallback applied). Stays in the
   * kernel because dependency analysis resolves names too; the names capability
   * reads it for `getName` and its cycle check.
   */
  lookupName: (
    name: string,
    ownerSheet: SheetId | undefined,
    explicitScope?: SheetId,
  ) => DefinedName | undefined
}

/* -------------------------------------------------------------------------- */
/* Capability object + registry                                               */
/* -------------------------------------------------------------------------- */

/**
 * A workbook capability: a plain object whose `construct` hook assigns the
 * capability's methods onto the workbook instance, reading private kernel state
 * through {@link WorkbookInternal}. Mirrors table-core's `TableFeature`.
 */
export interface WorkbookCapability {
  /**
   * Assigns this capability's methods onto the workbook instance. Runs once
   * during construction, after the kernel is fully initialized, in registration
   * order — so a later capability may rely on an earlier one's methods.
   */
  construct?: (internal: WorkbookInternal) => void
}

/**
 * A record of registered capabilities, keyed by capability name. The keys drive
 * {@link Workbook_FeatureMap} extraction. Mirrors table-core's `TableFeatures`.
 */
export type WorkbookCapabilities = Partial<WorkbookPlugins>

/**
 * Declaration-merge target mapping each capability key to its capability object
 * type. Built-in capabilities merge their key here; custom capabilities can do
 * the same to be accepted in the `capabilities` option. Mirrors table-core's
 * `Plugins`.
 */
export interface WorkbookPlugins {}

/**
 * Declaration-merge target mapping each capability key to the method surface it
 * contributes to a {@link Workbook}. Each built-in capability merges its surface
 * here; `ExtractFeatureMapTypes` intersects the entries whose keys are present
 * in a given `TCaps`. Mirrors table-core's `Table_FeatureMap`.
 */
export interface Workbook_FeatureMap {}

/**
 * Identity helper that constructs and validates a capabilities record, the way
 * `tableFeatures()` does for features. Preserves the literal key set so the
 * resulting {@link Workbook} type narrows to exactly the opted-in methods.
 */
export function workbookCapabilities<const TCaps extends WorkbookCapabilities>(
  capabilities: TCaps,
): TCaps {
  return capabilities
}
