import { describe, expect, it } from 'vitest'
import { Workbook, formatValue } from '@tanstack/spreadsheet-core'
import { exportXlsx, importXlsx } from '../src/index'
import type { Ref } from '@tanstack/spreadsheet-core'

function build(): Workbook {
  const wb = new Workbook()
  wb.addSheet('Budget')
  wb.addSheet('Notes')
  const ref = (sheet: string, row: number, col: number): Ref => ({
    sheet,
    row,
    col,
  })
  const patches = [
    // Budget
    ...wb.setInput(ref('Budget', 0, 0), 'Item'),
    ...wb.setInput(ref('Budget', 0, 1), 'Amount'),
    ...wb.setInput(ref('Budget', 1, 0), 'Widgets'),
    ...wb.setInput(ref('Budget', 1, 1), '1200'),
    ...wb.setInput(ref('Budget', 2, 0), 'Gadgets'),
    ...wb.setInput(ref('Budget', 2, 1), '800'),
    ...wb.setInput(ref('Budget', 3, 0), 'Total'),
    ...wb.setInput(ref('Budget', 3, 1), '=SUM(B2:B3)'),
    ...wb.setInput(ref('Budget', 4, 0), 'Share'),
    ...wb.setInput(ref('Budget', 4, 1), '=B2/B4'),
    ...wb.setInput(ref('Budget', 5, 0), '=B2>B3'), // boolean formula
    ...wb.setInput(ref('Budget', 6, 0), '=1/0'), // error
    // cross-sheet
    ...wb.setInput(ref('Notes', 0, 0), '=Budget!B4*2'),
  ]
  wb.applyPatches(patches)
  // number formats
  wb.setFormat(ref('Budget', 1, 1), '#,##0')
  wb.setFormat(ref('Budget', 2, 1), '#,##0')
  wb.setFormat(ref('Budget', 3, 1), '#,##0')
  wb.setFormat(ref('Budget', 4, 1), '0.0%')
  return wb
}

const B = (row: number, col: number): Ref => ({ sheet: 'Budget', row, col })

describe('exportXlsx → importXlsx round-trip', () => {
  it('produces valid zip bytes', () => {
    const bytes = exportXlsx(build())
    expect(bytes).toBeInstanceOf(Uint8Array)
    expect(bytes.length).toBeGreaterThan(0)
    // ZIP local file header magic "PK\x03\x04"
    expect([bytes[0], bytes[1], bytes[2], bytes[3]]).toEqual([
      0x50, 0x4b, 0x03, 0x04,
    ])
  })

  it('preserves sheets, literals, formulas, and computed values', () => {
    const { workbook: wb, sheetNames } = importXlsx(exportXlsx(build()))
    expect(sheetNames).toEqual(['Budget', 'Notes'])

    expect(wb.getCell(B(1, 0))?.value).toBe('Widgets')
    expect(wb.getCell(B(1, 1))?.value).toBe(1200)

    // formula text survived, and the engine recomputes it
    expect(wb.getCell(B(3, 1))?.input).toBe('=SUM(B2:B3)')
    expect(wb.getCell(B(3, 1))?.value).toBe(2000)

    // boolean + error formulas
    expect(wb.getCell(B(5, 0))?.value).toBe(true) // 1200 > 800
    expect(wb.getCell(B(6, 0))?.value).toEqual({
      kind: 'error',
      code: '#DIV/0!',
    })

    // cross-sheet formula
    expect(wb.getCell({ sheet: 'Notes', row: 0, col: 0 })?.value).toBe(4000) // B4*2 = 2000*2
  })

  it('preserves number formats (and they render)', () => {
    const { workbook: wb } = importXlsx(exportXlsx(build()))
    expect(wb.getFormat(B(1, 1))).toBe('#,##0')
    expect(wb.getFormat(B(4, 1))).toBe('0.0%')
    expect(formatValue(wb.getCell(B(1, 1))!.value, wb.getFormat(B(1, 1)))).toBe(
      '1,200',
    )
    expect(formatValue(wb.getCell(B(4, 1))!.value, wb.getFormat(B(4, 1)))).toBe(
      '60.0%',
    )
  })

  it('stays live after a round-trip', () => {
    const { workbook: wb } = importXlsx(exportXlsx(build()))
    wb.applyPatches(wb.setInput(B(1, 1), '3000')) // Widgets 1200 -> 3000
    expect(wb.getCell(B(3, 1))?.value).toBe(3800) // Total = SUM(B2:B3)
    expect(wb.getCell({ sheet: 'Notes', row: 0, col: 0 })?.value).toBe(7600) // Budget!B4*2
  })
})
