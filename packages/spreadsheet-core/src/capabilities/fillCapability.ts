/**
 * The fill capability: build patches to fill a target rectangle from a source
 * rectangle (series inference + relative-reference translation). Opt-in;
 * `new Workbook()` includes it by default. Delegates to `./fill`, keeping the
 * `requireSheet` guard.
 */

import { buildFillPatches as buildFillPatchesImpl } from '../fill'
import type { WorkbookCapability, WorkbookInternal } from '../capability'
import type { WorkbookKernelBase } from '../kernel'
import type { Patch, Rect, SheetId } from '../types'

declare module '../capability' {
  interface WorkbookPlugins {
    fillCapability: WorkbookCapability
  }
  interface Workbook_FeatureMap {
    fillCapability: Workbook_Fill
  }
}

/** The method surface the fill capability contributes to a `Workbook`. */
export interface Workbook_Fill {
  /** Build patches to fill `target` from `source` (series inference + ref translation). */
  buildFillPatches: (sheet: SheetId, source: Rect, target: Rect) => Array<Patch>
}

export const fillCapability: WorkbookCapability = {
  construct(internal: WorkbookInternal): void {
    const api = internal as unknown as WorkbookInternal & Workbook_Fill
    const workbook = internal as unknown as WorkbookKernelBase

    api.buildFillPatches = function buildFillPatches(
      sheet: SheetId,
      source: Rect,
      target: Rect,
    ): Array<Patch> {
      internal.requireSheet(sheet)
      return buildFillPatchesImpl(workbook, sheet, source, target)
    }
  },
}
