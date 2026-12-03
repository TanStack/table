/**
 * The convenience workbook factory layer.
 *
 * `class Workbook` extends the capability-free {@link WorkbookKernelBase} and
 * adds the `builtins()` default, so `new Workbook()` / `createWorkbook()` behave
 * exactly as before (full builtin catalog, every default capability's methods)
 * with zero call-site changes. This module statically imports `./functions`
 * (the ~1375-line builtin catalog) and the capability modules; the lean
 * `constructWorkbook` entry (`./construct`) avoids that graph.
 *
 * `instanceof Workbook` keeps working for instances created here. The narrowed,
 * feature-mapped type for opt-in consumers is {@link WorkbookOf} (returned by
 * `constructWorkbook`).
 */

import { builtins } from './functions'
import { WorkbookKernelBase } from './kernel'
import { asyncCapability } from './capabilities/asyncCapability'
import { clipboardCapability } from './capabilities/clipboardCapability'
import { fillCapability } from './capabilities/fillCapability'
import { formatsCapability } from './capabilities/formatsCapability'
import { mergesCapability } from './capabilities/mergesCapability'
import { namesCapability } from './capabilities/namesCapability'
import { provenanceCapability } from './capabilities/provenanceCapability'
import type { WorkbookKernelOptions, WorkbookOptions } from './kernel'
import type {
  ExtractFeatureMapTypes,
  WorkbookCapabilities,
  WorkbookCapability,
  Workbook_FeatureMap,
} from './capability'

// Re-export the kernel's public types/values so `./workbook` stays the stable
// import site these have always lived at.
export { WorkbookKernelBase } from './kernel'
export type {
  WorkbookOptions,
  WorkbookKernelOptions,
  FormulaValidation,
  DefinedName,
  DefinedNameInfo,
} from './kernel'

/**
 * The default capability set registered by `new Workbook()` / `createWorkbook()`
 * and used as the fallback for `constructWorkbook`. Returns a fresh record each
 * call. Lives in this convenience module (not the kernel) so the lean
 * `constructWorkbook` entry can opt into a narrower set without statically
 * importing every capability.
 */
export function defaultCapabilities(): AllCapabilities {
  return {
    asyncCapability,
    clipboardCapability,
    fillCapability,
    formatsCapability,
    mergesCapability,
    namesCapability,
    provenanceCapability,
  }
}

/** The capabilities record type covering every built-in capability. */
export interface AllCapabilities {
  asyncCapability: WorkbookCapability
  clipboardCapability: WorkbookCapability
  fillCapability: WorkbookCapability
  formatsCapability: WorkbookCapability
  mergesCapability: WorkbookCapability
  namesCapability: WorkbookCapability
  provenanceCapability: WorkbookCapability
}

/**
 * The always-present kernel surface, with every capability method removed. The
 * narrowed {@link WorkbookOf} type intersects this with only the opted-in
 * capability surfaces.
 */
export type WorkbookKernel = Omit<
  Workbook,
  keyof ExtractFeatureMapTypes<AllCapabilities, Workbook_FeatureMap>
>

/**
 * A workbook typed to a specific capability set: the kernel surface plus only
 * the methods contributed by `TCaps`. This is the faithful analogue of
 * table-core's `Table<TFeatures, TData>` (a `class Workbook` already occupies
 * the `Workbook` name, so the generic form is exposed as `WorkbookOf`).
 */
export type WorkbookOf<TCaps extends WorkbookCapabilities = AllCapabilities> =
  WorkbookKernel & ExtractFeatureMapTypes<TCaps, Workbook_FeatureMap>

/**
 * The convenience workbook. Defaults to the full builtin function catalog and
 * all built-in capabilities, so `new Workbook()` carries every default
 * capability method and behaves identically to before.
 */
export class Workbook extends WorkbookKernelBase {
  constructor(opts: WorkbookOptions = {}) {
    const kernelOpts: WorkbookKernelOptions = {
      ...opts,
      functions: opts.functions ?? builtins(),
      capabilities: defaultCapabilities(),
    }
    super(kernelOpts)
  }
}

/**
 * Create a {@link Workbook} — the documented entry point, mirroring TanStack's
 * factory-first surface (`createTable`, `queryOptions`, …). Delegates to the
 * `Workbook` class, which stays exported for `instanceof`/typing.
 */
export function createWorkbook(opts: WorkbookOptions = {}): Workbook {
  return new Workbook(opts)
}
