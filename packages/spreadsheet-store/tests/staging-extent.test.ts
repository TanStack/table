/**
 * Phase 2: provenance and staged extent live on the workbook (no module
 * sidecar), and re-staging a smaller block blanks the previous extent's tail so
 * no ghost rows linger for a formula to read.
 */

import { describe, expect, it } from 'vitest'
import { Workbook } from '@tanstack/spreadsheet-core'
import { provenanceOf, stageData } from '../src/index'

function wb() {
  const w = new Workbook()
  w.addSheet('src')
  w.addSheet('model')
  return w
}

describe('Tier-1 staging: provenance + extent on the workbook', () => {
  it('records provenance on the workbook (readable via core and the helper)', () => {
    const w = wb()
    stageData(
      w,
      'src',
      [
        [1, 2],
        [3, 4],
      ],
      {
        provenance: { endpoint: '/api/x', fetchedAt: 123 },
      },
    )
    expect(provenanceOf(w, 'src')).toEqual({
      endpoint: '/api/x',
      fetchedAt: 123,
    })
    expect(w.sheetProvenance('src')).toEqual({
      endpoint: '/api/x',
      fetchedAt: 123,
    })
  })

  it('re-staging a shrinking block blanks the previous extent tail', () => {
    const w = wb()
    // A formula over the staged region
    w.set('model!A1', '=SUM(src!A1:A3)')

    stageData(w, 'src', [[10], [20], [30]]) // 3 rows -> sum 60
    expect(w.getCell({ sheet: 'model', row: 0, col: 0 })?.value).toBe(60)
    expect(w.getStagedExtent('src')).toEqual({ r0: 0, c0: 0, r1: 2, c1: 0 })

    stageData(w, 'src', [[5]]) // 1 row -> the tail (rows 2,3) must be blanked
    expect(w.getCell({ sheet: 'src', row: 1, col: 0 })?.value ?? null).toBe(
      null,
    )
    expect(w.getCell({ sheet: 'src', row: 2, col: 0 })?.value ?? null).toBe(
      null,
    )
    expect(w.getCell({ sheet: 'model', row: 0, col: 0 })?.value).toBe(5)
    expect(w.getStagedExtent('src')).toEqual({ r0: 0, c0: 0, r1: 0, c1: 0 })
  })
})
