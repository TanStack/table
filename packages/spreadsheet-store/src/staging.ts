/**
 * External data, Tier-1 (Extension Spec §6.3) — the preferred default. A fetcher
 * writes endpoint data into a dedicated **source sheet** via `applyPatches`
 * (inputs only); model formulas reference that sheet. Raw data and model stay
 * separate, and what the endpoint sent is always inspectable. Provenance
 * (endpoint, fetched-at) and the staged extent are recorded on the **workbook**
 * (outside the cell grid) — not in a module-level sidecar — so they survive with
 * the workbook and are visible to any view.
 *
 * This is "inputs only" by construction: nothing here writes a computed value,
 * and incoming strings that look like formulas are escaped to literal text so an
 * endpoint can't inject a formula. Re-staging a smaller block blanks the tail of
 * the previous extent, so stale rows never linger for a formula to read.
 */

import { makeRect } from '@tanstack/spreadsheet-core'
import type {
  CellValue,
  Patch,
  SheetId,
  SheetProvenance,
  Workbook,
} from '@tanstack/spreadsheet-core'

/** Where a source sheet's data came from. Provenance is workbook-owned state. */
export type Provenance = SheetProvenance

/** Coerce a fetched value to a *data* input (never a formula — injection guard). */
function stagingInput(value: CellValue): string {
  if (value === null) return ''
  if (typeof value === 'number' || typeof value === 'boolean')
    return String(value)
  if (typeof value === 'object') return '' // errors/pending are not data
  // A leading '=' (or '+'/'-' that Excel treats as formula) is escaped to text.
  return /^[=+\-@]/.test(value) ? "'" + value : value
}

/**
 * Write a 2D block of endpoint data into `sheet` as inputs, in one transaction.
 * Records provenance and the staged extent on the workbook, and blanks any tail
 * left over from a previous, larger staging. Returns the applied patches.
 */
export function stageData(
  wb: Workbook,
  sheet: SheetId,
  rows: Array<Array<CellValue>>,
  opts: { startRow?: number; startCol?: number; provenance?: Provenance } = {},
): Array<Patch> {
  const r0 = opts.startRow ?? 0
  const c0 = opts.startCol ?? 0
  const patches: Array<Patch> = []
  let maxR = r0 - 1
  let maxC = c0 - 1
  // The exact coordinates this block supplies. Ragged rows (rows of differing
  // lengths) leave holes inside the extent rectangle; those holes are *not*
  // written, so they must still be cleared below if they held prior data.
  const written = new Set<string>()
  rows.forEach((row, r) => {
    row.forEach((value, c) => {
      const row0 = r0 + r
      const col0 = c0 + c
      patches.push(
        ...wb.setInput({ sheet, row: row0, col: col0 }, stagingInput(value)),
      )
      written.add(`${row0},${col0}`)
      if (row0 > maxR) maxR = row0
      if (col0 > maxC) maxC = col0
    })
  })
  const extent =
    maxR >= r0 && maxC >= c0 ? makeRect(r0, c0, maxR, maxC) : undefined

  // Blank every previously-staged cell the new block did not supply — both the
  // tail outside the new extent and any hole inside it — so stale data never
  // lingers for a formula to read. A fully populated rectangle writes every
  // cell in its extent, so nothing extra is blanked there.
  const prev = wb.getStagedExtent(sheet)
  if (prev) {
    for (let r = prev.r0; r <= prev.r1; r++) {
      for (let c = prev.c0; c <= prev.c1; c++) {
        if (!written.has(`${r},${c}`)) {
          patches.push(...wb.setInput({ sheet, row: r, col: c }, ''))
        }
      }
    }
  }

  const result = wb.applyPatches(patches)
  wb.setStagedExtent(sheet, extent)
  if (opts.provenance) wb.setSheetProvenance(sheet, opts.provenance)
  return result.applied
}

/** The provenance recorded for a source sheet, if any. */
export function provenanceOf(
  wb: Workbook,
  sheet: SheetId,
): Provenance | undefined {
  return wb.sheetProvenance(sheet)
}
