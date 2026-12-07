/**
 * The clipboard capability: serialize a rectangle to TSV, copy a rectangle, and
 * build paste patches. Opt-in; `new Workbook()` includes it by default.
 * Delegates to the `./clipboard` implementations, keeping the `requireSheet`
 * guards that reject operations on missing/virtual sheets.
 */

import {
  buildPastePatches as buildPastePatchesImpl,
  copyRange as copyRangeImpl,
  rangeToTSV as rangeToTSVImpl,
} from '../clipboard'
import type { WorkbookCapability, WorkbookInternal } from '../capability'
import type { WorkbookKernelBase } from '../kernel'
import type { Clipboard } from '../clipboard'
import type { Patch, Rect, Ref, SheetId } from '../types'

declare module '../capability' {
  interface WorkbookPlugins {
    clipboardCapability: WorkbookCapability
  }
  interface Workbook_FeatureMap {
    clipboardCapability: Workbook_Clipboard
  }
}

/** The method surface the clipboard capability contributes to a `Workbook`. */
export interface Workbook_Clipboard {
  /**
   * Serialize a rectangle to TSV (the clipboard interchange form) — named
   * `rangeToTSV` to disambiguate from `serialize` (AST → formula text). Throws
   * if the sheet does not exist (an invalid operation, per the error
   * convention) rather than silently returning blanks.
   */
  rangeToTSV: (sheet: SheetId, rect: Rect) => string
  /** Copy a rectangle, capturing its origin so pasted formulas re-anchor. */
  copyRange: (sheet: SheetId, rect: Rect) => Clipboard
  /** Build patches to paste a clipboard/TSV at `target` (optionally into a rect). */
  buildPastePatches: (
    target: Ref,
    clip: Clipboard | string,
    into?: Rect,
  ) => Array<Patch>
}

export const clipboardCapability: WorkbookCapability = {
  construct(internal: WorkbookInternal): void {
    const api = internal as unknown as WorkbookInternal & Workbook_Clipboard
    const workbook = internal as unknown as WorkbookKernelBase

    api.rangeToTSV = function rangeToTSV(sheet: SheetId, rect: Rect): string {
      internal.requireSheet(sheet)
      return rangeToTSVImpl(workbook, sheet, rect)
    }

    api.copyRange = function copyRange(sheet: SheetId, rect: Rect): Clipboard {
      internal.requireSheet(sheet)
      return copyRangeImpl(workbook, sheet, rect)
    }

    api.buildPastePatches = function buildPastePatches(
      target: Ref,
      clip: Clipboard | string,
      into?: Rect,
    ): Array<Patch> {
      return buildPastePatchesImpl(workbook, target, clip, into)
    }
  },
}
