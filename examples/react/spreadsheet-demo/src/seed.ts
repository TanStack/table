import { createWorkbook } from '@tanstack/spreadsheet-core'
import type { Workbook } from '@tanstack/spreadsheet-core'
import type { CellValue, WorkbookOptions } from '@tanstack/spreadsheet-core'

export const SEED_SHEET = 's1'

// [row, col, input] — rows/cols are 0-based (A1 => row 0, col 0)
const SEED: Array<[number, number, string]> = [
  [0, 0, 'Item'],
  [0, 1, 'Q1'],
  [0, 2, 'Q2'],
  [0, 3, 'Q3'],
  [0, 4, 'Total'],
  [0, 5, 'Average'],
  [1, 0, 'Widgets'],
  [1, 1, '120'],
  [1, 2, '135'],
  [1, 3, '150'],
  [1, 4, '=SUM(B2:D2)'],
  [1, 5, '=ROUND(AVERAGE(B2:D2),1)'],
  [2, 0, 'Gadgets'],
  [2, 1, '90'],
  [2, 2, '110'],
  [2, 3, '95'],
  [2, 4, '=SUM(B3:D3)'],
  [2, 5, '=ROUND(AVERAGE(B3:D3),1)'],
  [3, 0, 'Gizmos'],
  [3, 1, '60'],
  [3, 2, '65'],
  [3, 3, '80'],
  [3, 4, '=SUM(B4:D4)'],
  [3, 5, '=ROUND(AVERAGE(B4:D4),1)'],
  [5, 0, 'Total'],
  [5, 4, '=SUM(E2:E4)'],
  [7, 0, 'Leader'],
  [7, 1, '=IF(E2>=MAX($E$2:$E$4),A2,IF(E3>=MAX($E$2:$E$4),A3,A4))'],
  [9, 0, 'Q1→Q3 %'],
  [9, 1, '=ROUND((D2-B2)/B2*100,1)'],
]

/** A fresh seeded workbook. Pure — safe to run on server (SSR) and client. */
export function seedWorkbook(opts?: WorkbookOptions): Workbook {
  const wb = createWorkbook(opts)
  wb.addSheet(SEED_SHEET)
  wb.applyPatches(
    SEED.flatMap(([r, c, input]) =>
      wb.setInput({ sheet: SEED_SHEET, row: r, col: c }, input),
    ),
  )
  return wb
}

export function isError(v: CellValue): v is { kind: 'error'; code: string } {
  return v !== null && typeof v === 'object' && v.kind === 'error'
}
export function isPendingValue(v: CellValue): boolean {
  return v !== null && typeof v === 'object' && v.kind === 'pending'
}
