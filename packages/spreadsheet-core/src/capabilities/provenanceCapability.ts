/**
 * The provenance capability: record where a sheet's data came from and the last
 * staged extent per source sheet (Tier-1 staging), outside the grid. Opt-in;
 * `new Workbook()` includes it by default. The kernel owns the backing maps
 * (and clears them on `removeSheet`); this capability contributes the public
 * read/write surface.
 */

import type { WorkbookCapability, WorkbookInternal } from '../capability'
import type { Rect, SheetId, SheetProvenance } from '../types'

declare module '../capability' {
  interface WorkbookPlugins {
    provenanceCapability: WorkbookCapability
  }
  interface Workbook_FeatureMap {
    provenanceCapability: Workbook_Provenance
  }
}

/** The method surface the provenance capability contributes to a `Workbook`. */
export interface Workbook_Provenance {
  /** Record (or clear, with `undefined`) where a sheet's data came from. */
  setSheetProvenance: (
    sheet: SheetId,
    prov: SheetProvenance | undefined,
  ) => void
  /** The provenance recorded for a sheet, if any. */
  sheetProvenance: (sheet: SheetId) => SheetProvenance | undefined
  /** The last staged extent recorded for a source sheet (Tier-1 staging). */
  getStagedExtent: (sheet: SheetId) => Rect | undefined
  /** Record (or clear) the staged extent for a source sheet. */
  setStagedExtent: (sheet: SheetId, rect: Rect | undefined) => void
}

export const provenanceCapability: WorkbookCapability = {
  construct(internal: WorkbookInternal): void {
    const api = internal as unknown as WorkbookInternal & Workbook_Provenance

    api.setSheetProvenance = function setSheetProvenance(
      sheet: SheetId,
      prov: SheetProvenance | undefined,
    ): void {
      if (prov === undefined) internal.provenance.delete(sheet)
      else internal.provenance.set(sheet, prov)
    }

    api.sheetProvenance = function sheetProvenance(
      sheet: SheetId,
    ): SheetProvenance | undefined {
      return internal.provenance.get(sheet)
    }

    api.getStagedExtent = function getStagedExtent(
      sheet: SheetId,
    ): Rect | undefined {
      const r = internal.stagedExtents.get(sheet)
      return r && { ...r }
    }

    api.setStagedExtent = function setStagedExtent(
      sheet: SheetId,
      rect: Rect | undefined,
    ): void {
      if (rect === undefined) internal.stagedExtents.delete(sheet)
      else internal.stagedExtents.set(sheet, { ...rect })
    }
  },
}
