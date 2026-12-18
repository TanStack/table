import { describe, expect, it } from 'vitest'
import { formatValue, isDateFormat } from '../src/format'
import { err } from '../src/eval'

describe('formatValue — numbers', () => {
  it('General and plain passthrough', () => {
    expect(formatValue(42, 'General')).toBe('42')
    expect(formatValue(42)).toBe('42')
    expect(formatValue('hi', '0.00')).toBe('hi')
    expect(formatValue(null, '0.00')).toBe('')
    expect(formatValue(true, '0')).toBe('TRUE')
    expect(formatValue(err('#DIV/0!'), '0.00')).toBe('#DIV/0!')
  })

  it('fixed decimals and grouping', () => {
    expect(formatValue(1234.5, '#,##0.00')).toBe('1,234.50')
    expect(formatValue(1234.5, '0')).toBe('1235') // rounds
    expect(formatValue(-1234, '#,##0')).toBe('-1,234')
  })

  it('percent', () => {
    expect(formatValue(0.1, '0%')).toBe('10%')
    expect(formatValue(0.125, '0.0%')).toBe('12.5%')
  })

  it('currency prefix', () => {
    expect(formatValue(1234, '$#,##0.00')).toBe('$1,234.00')
  })
})

describe('formatValue — dates', () => {
  // Excel serial 45536 = 2024-09-01
  it('detects and renders date/time codes', () => {
    expect(isDateFormat('yyyy-mm-dd')).toBe(true)
    expect(isDateFormat('0.00')).toBe(false)
    expect(formatValue(45536, 'yyyy-mm-dd')).toBe('2024-09-01')
    expect(formatValue(45536, 'm/d/yyyy')).toBe('9/1/2024')
  })

  it('distinguishes month from minute', () => {
    // 45536.5 = 2024-09-01 12:00:00
    expect(formatValue(45536.5, 'h:mm')).toBe('12:00')
    expect(formatValue(45536.5, 'yyyy-mm-dd hh:mm')).toBe('2024-09-01 12:00')
  })
})
