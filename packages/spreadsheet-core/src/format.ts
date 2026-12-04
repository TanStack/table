/**
 * A minimal Excel number-format renderer. This is display-only support — the
 * engine never consults it; it powers the `TEXT` function and lets adapters
 * render imported cells (dates, percents, currency) the way Excel showed them.
 *
 * It handles the common subset: General, fixed/grouped decimals, percent,
 * a leading currency/literal, and date/time token codes. It is intentionally
 * not a full OOXML format engine (no color/condition sections, fractions,
 * scientific, or locale codes).
 */

import { isErr, isPending } from './eval'
import type { CellValue } from './types'

const MS_PER_DAY = 86_400_000
const EXCEL_EPOCH_UTC = Date.UTC(1899, 11, 30)

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]
const DAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
]

function pad(n: number, w = 2): string {
  return String(Math.floor(n)).padStart(w, '0')
}

function serialToDate(serial: number): Date {
  return new Date(EXCEL_EPOCH_UTC + Math.round(serial * MS_PER_DAY))
}

/** Whether a format code denotes a date/time (has y/d tokens, or h/s time tokens). */
export function isDateFormat(code: string): boolean {
  const c = code.replace(/\[[^\]]*\]/g, '').replace(/"[^"]*"/g, '')
  return /[yd]/i.test(c) || /h.*m|m.*s|\bh\b|\bs\b/i.test(c)
}

function formatDate(serial: number, code: string): string {
  const d = serialToDate(serial)
  const Y = d.getUTCFullYear()
  const Mo = d.getUTCMonth() // 0-based
  const D = d.getUTCDate()
  const H = d.getUTCHours()
  const Mi = d.getUTCMinutes()
  const S = d.getUTCSeconds()
  const has12 = /am\/pm|a\/p/i.test(code)
  const h12 = H % 12 === 0 ? 12 : H % 12

  let out = ''
  let i = 0
  let prevToken = '' // last date letter-token seen (for month vs minute)
  while (i < code.length) {
    const ch = code[i]!
    // literals: quoted, escaped, or bracketed sections
    if (ch === '"') {
      const end = code.indexOf('"', i + 1)
      out += code.slice(i + 1, end < 0 ? code.length : end)
      i = end < 0 ? code.length : end + 1
      continue
    }
    if (ch === '[') {
      i = code.indexOf(']', i) + 1 || code.length
      continue
    }
    if (ch === '\\') {
      out += code[i + 1] ?? ''
      i += 2
      continue
    }
    const c = ch.toLowerCase()
    // a run of the same token letter
    if ('ymdhs'.includes(c) || c === 'a') {
      let j = i
      while (j < code.length && code[j]!.toLowerCase() === c) j++
      const run = j - i
      i = j
      switch (c) {
        case 'y':
          out += run <= 2 ? pad(Y % 100) : String(Y)
          break
        case 'm': {
          // month vs minute: minute if it follows an hour token or precedes seconds
          const nextLetter = code
            .slice(j)
            .match(/[ymdhs]/i)?.[0]
            ?.toLowerCase()
          const isMinute = prevToken === 'h' || nextLetter === 's'
          if (isMinute) out += run >= 2 ? pad(Mi) : String(Mi)
          else if (run === 4) out += MONTHS[Mo]!
          else if (run === 3) out += MONTHS[Mo]!.slice(0, 3)
          else out += run >= 2 ? pad(Mo + 1) : String(Mo + 1)
          break
        }
        case 'd':
          if (run === 4) out += DAYS[d.getUTCDay()]!
          else if (run === 3) out += DAYS[d.getUTCDay()]!.slice(0, 3)
          else out += run >= 2 ? pad(D) : String(D)
          break
        case 'h':
          out += run >= 2 ? pad(has12 ? h12 : H) : String(has12 ? h12 : H)
          break
        case 's':
          out += run >= 2 ? pad(S) : String(S)
          break
        case 'a': {
          const m = code.slice(i - run).match(/^(am\/pm|a\/p)/i)
          if (m) {
            out +=
              H < 12
                ? m[0].length === 3
                  ? 'A'
                  : 'AM'
                : m[0].length === 3
                  ? 'P'
                  : 'PM'
            i = i - run + m[0].length
          } else out += ch
          break
        }
      }
      prevToken = c
      continue
    }
    out += ch
    i++
  }
  return out
}

function formatNumberSection(value: number, section: string): string {
  const isPercent = section.includes('%')
  const n = isPercent ? value * 100 : value

  // decimals from the digits after '.'
  const dot = section.indexOf('.')
  let decimals = 0
  if (dot >= 0) {
    const frac = section.slice(dot + 1).match(/[0#]*/)?.[0] ?? ''
    decimals = frac.length
  }
  const grouped =
    /[#0],[#0]/.test(section) || section.includes(',#') || /,0/.test(section)

  const neg = n < 0
  let body = Math.abs(n).toFixed(decimals)
  if (grouped) {
    const [int, dec] = body.split('.')
    body = int!.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (dec ? '.' + dec : '')
  }

  // leading literal prefix (currency symbol / quoted text) and trailing literal
  const prefix = (section.match(/^(\[[^\]]*\]|"[^"]*"|[$£€¥])+/) || [''])[0]
    .replace(/\[[^\]]*\]/g, '')
    .replace(/"/g, '')
  const suffix = isPercent ? '%' : ''

  return (neg ? '-' : '') + prefix + body + suffix
}

/**
 * Render a {@link CellValue} using an Excel number-format code. Falls back to a
 * plain string for `General`, empty/absent codes, text, blanks, and errors.
 */
export function formatValue(value: CellValue, code?: string): string {
  if (value === null) return ''
  if (isErr(value)) return value.code
  if (isPending(value)) return '…' // not-yet-arrived async value (display marker)
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  if (typeof value === 'string') return value
  // number:
  if (!code || code === 'General' || code === '@') return String(value)
  if (isDateFormat(code)) return formatDate(value, code)
  // pick the positive/negative section
  const sections = code.split(';')
  const section = value < 0 && sections[1] ? sections[1] : sections[0]!
  return formatNumberSection(value, section)
}
