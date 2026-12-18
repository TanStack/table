import { describe, expect, it } from 'vitest'
import { err } from '@tanstack/spreadsheet-core'
import {
  buildSheetRows,
  formatCellValue,
  normalizeRange,
  sheetColumnId,
  sheetRowId,
} from '../src/index'

describe('normalizeRange', () => {
  it('expands a count to an inclusive 0-based range', () => {
    expect(normalizeRange(3)).toEqual({ from: 0, to: 2 })
  })

  it('passes an explicit { from, to } through unchanged', () => {
    expect(normalizeRange({ from: 2, to: 5 })).toEqual({ from: 2, to: 5 })
  })
})

describe('buildSheetRows', () => {
  it('builds one projection per row, anchored to the sheet row', () => {
    expect(buildSheetRows(3)).toEqual([
      { sheetRow: 0 },
      { sheetRow: 1 },
      { sheetRow: 2 },
    ])
  })

  it('honours an explicit range (inclusive)', () => {
    expect(buildSheetRows({ from: 4, to: 6 })).toEqual([
      { sheetRow: 4 },
      { sheetRow: 5 },
      { sheetRow: 6 },
    ])
  })

  it('returns an empty array for a zero count', () => {
    expect(buildSheetRows(0)).toEqual([])
  })
})

describe('stable ids', () => {
  it('derives a collision-free column id from the column index', () => {
    expect(sheetColumnId(0)).toBe('col:0')
    expect(sheetColumnId(27)).toBe('col:27')
  })

  it('anchors the row id to the sheet row so it survives reordering', () => {
    expect(sheetRowId({ sheetRow: 0 })).toBe('r0')
    expect(sheetRowId({ sheetRow: 42 })).toBe('r42')
  })
})

describe('formatCellValue', () => {
  it('renders blanks as the empty string', () => {
    expect(formatCellValue(null)).toBe('')
  })

  it('renders errors as their code', () => {
    expect(formatCellValue(err('#DIV/0!'))).toBe('#DIV/0!')
  })

  it("renders booleans as Excel's TRUE / FALSE", () => {
    expect(formatCellValue(true)).toBe('TRUE')
    expect(formatCellValue(false)).toBe('FALSE')
  })

  it('stringifies numbers and passes strings through', () => {
    expect(formatCellValue(42)).toBe('42')
    expect(formatCellValue(0)).toBe('0')
    expect(formatCellValue('hello')).toBe('hello')
  })

  it('renders a pending value as the pending marker, not [object Object]', () => {
    expect(formatCellValue({ kind: 'pending' })).toBe('…')
  })

  it('honours a per-cell number-format code', () => {
    expect(formatCellValue(0.5, '0.00%')).toBe('50.00%')
    expect(formatCellValue(1234.5, '#,##0.00')).toBe('1,234.50')
  })
})
