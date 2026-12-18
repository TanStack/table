/**
 * The built-in function library. Each is registered into a fresh
 * {@link FunctionRegistry} by {@link builtins}. Semantics aim for Excel
 * compatibility; the golden-file suite is the source of truth.
 */

import {
  err,
  isBlocking,
  isErr,
  isPending,
  looseCompare,
  pending,
  toBool,
  toNum,
  toStr,
} from './eval'
import { formatValue } from './format'
import { FunctionRegistry } from './ports'
import type { ArgDescriptor, CellValueType, FnContext, RangeArg } from './ports'
import type { BlockingValue, CellValue } from './types'

/** A value as the text a criteria wildcard matches against (Excel: text only). */
function asMatchText(v: CellValue): string {
  if (v === null) return ''
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  if (typeof v === 'number') return String(v)
  if (typeof v === 'string') return v
  return ''
}

/**
 * True if `s` needs wildcard processing — it contains a `*`, `?`, or a `~`
 * escape. (A pattern of only escaped wildcards like `"a~*b"` still has to run
 * through the wildcard compiler so the `~` is stripped.)
 */
function hasWildcard(s: string): boolean {
  return /[*?~]/.test(s)
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Compile an Excel criteria wildcard pattern to a case-insensitive RegExp:
 * `*` matches any run of characters, `?` any single character, and `~` escapes
 * a literal `*`, `?`, or `~`.
 */
function wildcardToRegExp(pattern: string): RegExp {
  let re = '^'
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]!
    if (ch === '~') {
      const next = pattern[i + 1]
      if (next === '*' || next === '?' || next === '~') {
        re += escapeRegExp(next)
        i++
        continue
      }
      re += escapeRegExp('~')
      continue
    }
    if (ch === '*') {
      re += '[\\s\\S]*'
      continue
    }
    if (ch === '?') {
      re += '[\\s\\S]'
      continue
    }
    re += escapeRegExp(ch)
  }
  return new RegExp(re + '$', 'i')
}

/**
 * Build a predicate from a criteria value like `">10"`, `"Gadgets"`, `"<>0"`,
 * or `"Gadget*"`. Supports the comparison operators, plain (case-insensitive)
 * equality, and Excel wildcards (`*`, `?`, `~` escapes) on `=`/`<>` text match.
 */
function makeMatcher(criterion: CellValue): (v: CellValue) => boolean {
  if (typeof criterion !== 'string') {
    return (v) => looseCompare(v, criterion) === 0
  }
  const m = /^(<=|>=|<>|=|<|>)?([\s\S]*)$/.exec(criterion)!
  const op = m[1] ?? '='
  const rest = m[2] ?? ''

  // Wildcard equality/inequality on text (`"Gadget*"`, `"<>*temp*"`).
  if ((op === '=' || op === '<>') && hasWildcard(rest)) {
    const re = wildcardToRegExp(rest)
    return (v) => {
      const hit = re.test(asMatchText(v))
      return op === '<>' ? !hit : hit
    }
  }

  const asNum =
    rest.trim() !== '' && !Number.isNaN(Number(rest)) ? Number(rest) : null
  const target: CellValue = asNum !== null ? asNum : rest
  return (v) => {
    const c = looseCompare(v, target)
    switch (op) {
      case '<>':
        return c !== 0
      case '<':
        return c < 0
      case '<=':
        return c <= 0
      case '>':
        return c > 0
      case '>=':
        return c >= 0
      default:
        return c === 0
    }
  }
}

const MS_PER_DAY = 86_400_000
/** Days between the Excel epoch (1899-12-30) and the Unix epoch. */
const EXCEL_EPOCH_OFFSET = 25_569

function serialFromMs(ms: number): number {
  return ms / MS_PER_DAY + EXCEL_EPOCH_OFFSET
}

/**
 * Compose a date serial from year/month/day the way Excel's `DATE` does:
 * month/day overflow rolls into neighbouring units, and a 0–1899 year is taken
 * as 1900-based. Pure (no `Date.now`) and UTC so it stays deterministic.
 */
function dateToSerial(year: number, month: number, day: number): number {
  const fy = year >= 0 && year <= 1899 ? year + 1900 : year
  const ms = Date.UTC(fy, month - 1, day)
  return Math.round(ms / MS_PER_DAY) + EXCEL_EPOCH_OFFSET
}

/** The UTC calendar date a serial denotes (for YEAR/MONTH/DAY decomposition). */
function serialToDate(serial: number): Date {
  return new Date(Math.round((serial - EXCEL_EPOCH_OFFSET) * MS_PER_DAY))
}

// ---------------------------------------------------------------------------
// Aggregation helpers
// ---------------------------------------------------------------------------

/**
 * Gather numbers across all args. Range/reference args contribute only their
 * numeric cells (text/blank/bool ignored, matching Excel); scalar args are
 * coerced (so `SUM("abc")` errors but `SUM(A1)` with text in A1 ignores it).
 */
function collectNumbers(ctx: FnContext): Array<number> | BlockingValue {
  const out: Array<number> = []
  for (let i = 0; i < ctx.args.length; i++) {
    const rng = ctx.args.range(i)
    if (rng) {
      for (const { value } of rng.cells()) {
        if (isBlocking(value)) return value
        if (typeof value === 'number') out.push(value)
      }
    } else {
      const n = toNum(ctx.args.scalar(i))
      if (isBlocking(n)) return n
      out.push(n)
    }
  }
  return out
}

function roundHalfAway(x: number, digits: number): number {
  const f = Math.pow(10, digits)
  const y = x * f
  return (Math.sign(y) * Math.round(Math.abs(y))) / f
}

/** Populated cells of a range, in row-major order. */
function sortedCells(
  rng: RangeArg,
): Array<{ r: number; c: number; value: CellValue }> {
  const cells = [...rng.cells()]
  cells.sort((a, b) => a.r - b.r || a.c - b.c)
  return cells
}

interface CriteriaPair {
  range: RangeArg
  match: (v: CellValue) => boolean
}

/**
 * Build `(range, matcher)` pairs from the criteria arguments of a `*IFS`
 * function, starting at argument `start` and stepping two at a time. Returns a
 * {@link BlockingValue} (an `#VALUE!` error or a propagated blocking arg) if any
 * criteria range is missing or any criterion is itself blocking.
 */
function criteriaPairs(
  ctx: FnContext,
  start: number,
): Array<CriteriaPair> | BlockingValue {
  const pairs: Array<CriteriaPair> = []
  for (let i = start; i + 1 < ctx.args.length; i += 2) {
    const range = ctx.args.range(i)
    if (!range) return err('#VALUE!')
    const crit = ctx.args.scalar(i + 1)
    if (isBlocking(crit)) return crit
    pairs.push({ range, match: makeMatcher(crit) })
  }
  return pairs
}

/**
 * Whether every criteria pair matches at offset `(r, c)`. Returns `'pending'`
 * if any criteria cell is still pending (the whole conditional is then pending).
 */
function allMatchAt(
  pairs: Array<CriteriaPair>,
  r: number,
  c: number,
): boolean | 'pending' {
  for (const p of pairs) {
    const v = p.range.at(r, c)
    if (isPending(v)) return 'pending'
    if (!p.match(v)) return false
  }
  return true
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export function builtins(): FunctionRegistry {
  const r = new FunctionRegistry()

  // --- Math / aggregation ---------------------------------------------------

  r.define({
    name: 'SUM',
    minArgs: 1,
    maxArgs: Infinity,
    evaluate(ctx) {
      const nums = collectNumbers(ctx)
      if (!Array.isArray(nums)) return nums
      return nums.reduce((a, b) => a + b, 0)
    },
  })

  r.define({
    name: 'AVERAGE',
    minArgs: 1,
    maxArgs: Infinity,
    evaluate(ctx) {
      const nums = collectNumbers(ctx)
      if (!Array.isArray(nums)) return nums
      if (nums.length === 0) return err('#DIV/0!')
      return nums.reduce((a, b) => a + b, 0) / nums.length
    },
  })

  r.define({
    name: 'MIN',
    minArgs: 1,
    maxArgs: Infinity,
    evaluate(ctx) {
      const nums = collectNumbers(ctx)
      if (!Array.isArray(nums)) return nums
      return nums.length ? Math.min(...nums) : 0
    },
  })

  r.define({
    name: 'MAX',
    minArgs: 1,
    maxArgs: Infinity,
    evaluate(ctx) {
      const nums = collectNumbers(ctx)
      if (!Array.isArray(nums)) return nums
      return nums.length ? Math.max(...nums) : 0
    },
  })

  r.define({
    name: 'COUNT',
    minArgs: 1,
    maxArgs: Infinity,
    evaluate(ctx) {
      let n = 0
      for (let i = 0; i < ctx.args.length; i++) {
        const rng = ctx.args.range(i)
        if (rng) {
          for (const { value } of rng.cells())
            if (typeof value === 'number') n++
        } else if (typeof ctx.args.scalar(i) === 'number') {
          n++
        }
      }
      return n
    },
  })

  r.define({
    name: 'COUNTA',
    minArgs: 1,
    maxArgs: Infinity,
    evaluate(ctx) {
      let n = 0
      for (let i = 0; i < ctx.args.length; i++) {
        const rng = ctx.args.range(i)
        if (rng) {
          for (const _ of rng.cells()) n++
        } else if (ctx.args.scalar(i) !== null) {
          n++
        }
      }
      return n
    },
  })

  r.define({
    name: 'ABS',
    minArgs: 1,
    evaluate(ctx) {
      const n = toNum(ctx.args.scalar(0))
      return isBlocking(n) ? n : Math.abs(n)
    },
  })

  r.define({
    name: 'ROUND',
    minArgs: 2,
    evaluate(ctx) {
      const x = toNum(ctx.args.scalar(0))
      if (isBlocking(x)) return x
      const d = toNum(ctx.args.scalar(1))
      if (isBlocking(d)) return d
      return roundHalfAway(x, Math.trunc(d))
    },
  })

  // --- Logical --------------------------------------------------------------

  r.define({
    name: 'IF',
    minArgs: 2,
    maxArgs: 3,
    evaluate(ctx) {
      const cond = toBool(ctx.args.scalar(0))
      if (isBlocking(cond)) return cond
      if (cond) return ctx.args.scalar(1)
      return ctx.args.length > 2 ? ctx.args.scalar(2) : false
    },
  })

  const logical =
    (fold: (acc: boolean, v: boolean) => boolean, seed: boolean) =>
    (ctx: FnContext): CellValue => {
      let acc = seed
      let seen = 0
      for (let i = 0; i < ctx.args.length; i++) {
        const rng = ctx.args.range(i)
        const consume = (v: CellValue): BlockingValue | undefined => {
          if (isBlocking(v)) return v
          if (typeof v === 'boolean' || typeof v === 'number') {
            acc = fold(acc, typeof v === 'boolean' ? v : v !== 0)
            seen++
          }
          return undefined
        }
        if (rng) {
          for (const { value } of rng.cells()) {
            const e = consume(value)
            if (e) return e
          }
        } else {
          const e = consume(ctx.args.scalar(i))
          if (e) return e
        }
      }
      return seen === 0 ? err('#VALUE!') : acc
    }

  r.define({
    name: 'AND',
    minArgs: 1,
    maxArgs: Infinity,
    evaluate: logical((a, v) => a && v, true),
  })
  r.define({
    name: 'OR',
    minArgs: 1,
    maxArgs: Infinity,
    evaluate: logical((a, v) => a || v, false),
  })

  r.define({
    name: 'NOT',
    minArgs: 1,
    evaluate(ctx) {
      const b = toBool(ctx.args.scalar(0))
      return isBlocking(b) ? b : !b
    },
  })

  // --- Text -----------------------------------------------------------------

  r.define({
    name: 'CONCAT',
    minArgs: 1,
    maxArgs: Infinity,
    evaluate(ctx) {
      let out = ''
      for (let i = 0; i < ctx.args.length; i++) {
        const rng = ctx.args.range(i)
        if (rng) {
          for (const { value } of sortedCells(rng)) {
            const s = toStr(value)
            if (isBlocking(s)) return s
            out += s
          }
        } else {
          const s = toStr(ctx.args.scalar(i))
          if (isBlocking(s)) return s
          out += s
        }
      }
      return out
    },
  })

  r.define({
    name: 'LEN',
    minArgs: 1,
    evaluate(ctx) {
      const s = toStr(ctx.args.scalar(0))
      return isBlocking(s) ? s : s.length
    },
  })

  const substr =
    (which: 'LEFT' | 'RIGHT') =>
    (ctx: FnContext): CellValue => {
      const s = toStr(ctx.args.scalar(0))
      if (isBlocking(s)) return s
      let n = 1
      if (ctx.args.length > 1) {
        const nn = toNum(ctx.args.scalar(1))
        if (isBlocking(nn)) return nn
        n = Math.trunc(nn)
      }
      if (n < 0) return err('#VALUE!')
      return which === 'LEFT' ? s.slice(0, n) : n === 0 ? '' : s.slice(-n)
    }
  r.define({ name: 'LEFT', minArgs: 1, maxArgs: 2, evaluate: substr('LEFT') })
  r.define({ name: 'RIGHT', minArgs: 1, maxArgs: 2, evaluate: substr('RIGHT') })

  r.define({
    name: 'MID',
    minArgs: 3,
    evaluate(ctx) {
      const s = toStr(ctx.args.scalar(0))
      if (isBlocking(s)) return s
      const start = toNum(ctx.args.scalar(1))
      if (isBlocking(start)) return start
      const len = toNum(ctx.args.scalar(2))
      if (isBlocking(len)) return len
      if (start < 1 || len < 0) return err('#VALUE!')
      return s.slice(start - 1, start - 1 + Math.trunc(len))
    },
  })

  r.define({
    name: 'TRIM',
    minArgs: 1,
    evaluate(ctx) {
      const s = toStr(ctx.args.scalar(0))
      return isBlocking(s) ? s : s.replace(/\s+/g, ' ').trim()
    },
  })

  r.define({
    name: 'UPPER',
    minArgs: 1,
    evaluate(ctx) {
      const s = toStr(ctx.args.scalar(0))
      return isBlocking(s) ? s : s.toUpperCase()
    },
  })

  r.define({
    name: 'LOWER',
    minArgs: 1,
    evaluate(ctx) {
      const s = toStr(ctx.args.scalar(0))
      return isBlocking(s) ? s : s.toLowerCase()
    },
  })

  // --- Date/time (volatile) -------------------------------------------------

  r.define({
    name: 'TODAY',
    minArgs: 0,
    volatile: true,
    evaluate(ctx) {
      return Math.floor(serialFromMs(ctx.clock.now()))
    },
  })

  r.define({
    name: 'NOW',
    minArgs: 0,
    volatile: true,
    evaluate(ctx) {
      return serialFromMs(ctx.clock.now())
    },
  })

  r.define({
    name: 'DATE',
    minArgs: 3,
    evaluate(ctx) {
      const y = toNum(ctx.args.scalar(0))
      if (isBlocking(y)) return y
      const m = toNum(ctx.args.scalar(1))
      if (isBlocking(m)) return m
      const d = toNum(ctx.args.scalar(2))
      if (isBlocking(d)) return d
      const serial = dateToSerial(Math.trunc(y), Math.trunc(m), Math.trunc(d))
      return Number.isFinite(serial) ? serial : err('#NUM!')
    },
  })

  const datePart =
    (part: 'year' | 'month' | 'day') =>
    (ctx: FnContext): CellValue => {
      const n = toNum(ctx.args.scalar(0))
      if (isBlocking(n)) return n
      if (n < 0) return err('#NUM!')
      const date = serialToDate(n)
      if (Number.isNaN(date.getTime())) return err('#NUM!')
      return part === 'year'
        ? date.getUTCFullYear()
        : part === 'month'
          ? date.getUTCMonth() + 1
          : date.getUTCDate()
    }
  r.define({ name: 'YEAR', minArgs: 1, evaluate: datePart('year') })
  r.define({ name: 'MONTH', minArgs: 1, evaluate: datePart('month') })
  r.define({ name: 'DAY', minArgs: 1, evaluate: datePart('day') })

  // --- Lookup ---------------------------------------------------------------

  r.define({
    name: 'VLOOKUP',
    minArgs: 3,
    maxArgs: 4,
    evaluate(ctx) {
      const key = ctx.args.scalar(0)
      if (isBlocking(key)) return key
      const rng = ctx.args.range(1)
      if (!rng) return err('#N/A')
      const colIndex = toNum(ctx.args.scalar(2))
      if (isBlocking(colIndex)) return colIndex
      const col = Math.trunc(colIndex)
      if (col < 1) return err('#VALUE!')
      if (col > rng.cols) return err('#REF!')
      let approx = true
      if (ctx.args.length > 3) {
        const a = toBool(ctx.args.scalar(3))
        if (isBlocking(a)) return a
        approx = a
      }

      const col0 = [...rng.cells()]
        .filter((cell) => cell.c === 0)
        .sort((a, b) => a.r - b.r)

      if (!approx) {
        for (const e of col0) {
          if (looseCompare(e.value, key) === 0) return rng.at(e.r, col - 1)
        }
        return err('#N/A')
      }
      // Approximate: largest value <= key (assumes the first column is ascending).
      let best: (typeof col0)[number] | null = null
      for (const e of col0) {
        if (looseCompare(e.value, key) <= 0) best = e
        else break
      }
      return best ? rng.at(best.r, col - 1) : err('#N/A')
    },
  })

  r.define({
    name: 'INDEX',
    minArgs: 2,
    maxArgs: 3,
    evaluate(ctx) {
      const rng = ctx.args.range(0)
      if (!rng) return err('#REF!')
      let rowNum = toNum(ctx.args.scalar(1))
      if (isBlocking(rowNum)) return rowNum
      let colNum = 1
      if (ctx.args.length > 2) {
        const c = toNum(ctx.args.scalar(2))
        if (isBlocking(c)) return c
        colNum = Math.trunc(c)
      } else if (rng.rows === 1 && rng.cols > 1) {
        // single row: the one index selects a column
        colNum = Math.trunc(rowNum)
        rowNum = 1
      }
      rowNum = Math.trunc(rowNum)
      if (rowNum < 1 || rowNum > rng.rows || colNum < 1 || colNum > rng.cols) {
        return err('#REF!')
      }
      return rng.at(rowNum - 1, colNum - 1)
    },
  })

  r.define({
    name: 'MATCH',
    minArgs: 2,
    maxArgs: 3,
    evaluate(ctx) {
      const key = ctx.args.scalar(0)
      if (isBlocking(key)) return key
      const rng = ctx.args.range(1)
      if (!rng) return err('#N/A')
      if (rng.rows !== 1 && rng.cols !== 1) return err('#N/A')
      let type = 1
      if (ctx.args.length > 2) {
        const t = toNum(ctx.args.scalar(2))
        if (isBlocking(t)) return t
        type = Math.sign(Math.trunc(t))
      }

      const entries = [...rng.cells()]
        .map((cell) => ({
          i: rng.rows === 1 ? cell.c : cell.r,
          value: cell.value,
        }))
        .sort((a, b) => a.i - b.i)

      if (type === 0) {
        for (const e of entries)
          if (looseCompare(e.value, key) === 0) return e.i + 1
        return err('#N/A')
      }
      if (type === 1) {
        let best: number | null = null
        for (const e of entries) {
          if (looseCompare(e.value, key) <= 0) best = e.i
          else break
        }
        return best === null ? err('#N/A') : best + 1
      }
      // type === -1 : smallest value >= key, descending
      let best: number | null = null
      for (const e of entries) {
        if (looseCompare(e.value, key) >= 0) best = e.i
        else break
      }
      return best === null ? err('#N/A') : best + 1
    },
  })

  // --- Conditional aggregation & misc (common import functions) -------------

  r.define({
    name: 'SUMIF',
    minArgs: 2,
    maxArgs: 3,
    evaluate(ctx) {
      const range = ctx.args.range(0)
      if (!range) return err('#VALUE!')
      const crit = ctx.args.scalar(1)
      if (isBlocking(crit)) return crit
      const match = makeMatcher(crit)
      const sumRange = ctx.args.length > 2 ? ctx.args.range(2) : range
      let total = 0
      for (const cell of range.cells()) {
        // An unresolved criteria cell makes the whole conditional sum pending.
        if (isPending(cell.value)) return pending()
        if (!match(cell.value)) continue
        const v = sumRange ? sumRange.at(cell.r, cell.c) : cell.value
        if (isPending(v)) return pending()
        if (typeof v === 'number') total += v
      }
      return total
    },
  })

  r.define({
    name: 'COUNTIF',
    minArgs: 2,
    evaluate(ctx) {
      const range = ctx.args.range(0)
      if (!range) return err('#VALUE!')
      const crit = ctx.args.scalar(1)
      if (isBlocking(crit)) return crit
      const match = makeMatcher(crit)
      let n = 0
      for (const cell of range.cells()) {
        if (isPending(cell.value)) return pending()
        if (match(cell.value)) n++
      }
      return n
    },
  })

  r.define({
    name: 'SUMIFS',
    minArgs: 3,
    maxArgs: Infinity,
    evaluate(ctx) {
      const sumRange = ctx.args.range(0)
      if (!sumRange) return err('#VALUE!')
      const pairs: Array<{
        range: RangeArg
        match: (v: CellValue) => boolean
      }> = []
      for (let i = 1; i + 1 < ctx.args.length; i += 2) {
        const cr = ctx.args.range(i)
        const crit = ctx.args.scalar(i + 1)
        if (!cr) return err('#VALUE!')
        if (isBlocking(crit)) return crit
        pairs.push({ range: cr, match: makeMatcher(crit) })
      }
      let total = 0
      for (const cell of sumRange.cells()) {
        if (isPending(cell.value)) return pending()
        if (typeof cell.value !== 'number') continue
        let anyPending = false
        const ok = pairs.every((p) => {
          const pv = p.range.at(cell.r, cell.c)
          if (isPending(pv)) {
            anyPending = true
            return false
          }
          return p.match(pv)
        })
        if (anyPending) return pending()
        if (ok) total += cell.value
      }
      return total
    },
  })

  r.define({
    name: 'COUNTIFS',
    minArgs: 2,
    maxArgs: Infinity,
    evaluate(ctx) {
      const pairs = criteriaPairs(ctx, 0)
      if (!Array.isArray(pairs)) return pairs
      if (pairs.length === 0) return err('#VALUE!')
      let n = 0
      for (const cell of pairs[0]!.range.cells()) {
        const ok = allMatchAt(pairs, cell.r, cell.c)
        if (ok === 'pending') return pending()
        if (ok) n++
      }
      return n
    },
  })

  r.define({
    name: 'AVERAGEIF',
    minArgs: 2,
    maxArgs: 3,
    evaluate(ctx) {
      const range = ctx.args.range(0)
      if (!range) return err('#VALUE!')
      const crit = ctx.args.scalar(1)
      if (isBlocking(crit)) return crit
      const match = makeMatcher(crit)
      const avgRange = ctx.args.length > 2 ? ctx.args.range(2) : range
      let sum = 0
      let count = 0
      for (const cell of range.cells()) {
        if (isPending(cell.value)) return pending()
        if (!match(cell.value)) continue
        const v = avgRange ? avgRange.at(cell.r, cell.c) : cell.value
        if (isPending(v)) return pending()
        if (typeof v === 'number') {
          sum += v
          count++
        }
      }
      return count ? sum / count : err('#DIV/0!')
    },
  })

  r.define({
    name: 'AVERAGEIFS',
    minArgs: 3,
    maxArgs: Infinity,
    evaluate(ctx) {
      const avgRange = ctx.args.range(0)
      if (!avgRange) return err('#VALUE!')
      const pairs = criteriaPairs(ctx, 1)
      if (!Array.isArray(pairs)) return pairs
      let sum = 0
      let count = 0
      for (const cell of avgRange.cells()) {
        if (isPending(cell.value)) return pending()
        if (typeof cell.value !== 'number') continue
        const ok = allMatchAt(pairs, cell.r, cell.c)
        if (ok === 'pending') return pending()
        if (ok) {
          sum += cell.value
          count++
        }
      }
      return count ? sum / count : err('#DIV/0!')
    },
  })

  const minMaxIfs =
    (which: 'min' | 'max') =>
    (ctx: FnContext): CellValue => {
      const valueRange = ctx.args.range(0)
      if (!valueRange) return err('#VALUE!')
      const pairs = criteriaPairs(ctx, 1)
      if (!Array.isArray(pairs)) return pairs
      const nums: Array<number> = []
      for (const cell of valueRange.cells()) {
        if (isPending(cell.value)) return pending()
        if (typeof cell.value !== 'number') continue
        const ok = allMatchAt(pairs, cell.r, cell.c)
        if (ok === 'pending') return pending()
        if (ok) nums.push(cell.value)
      }
      if (nums.length === 0) return 0
      return which === 'min' ? Math.min(...nums) : Math.max(...nums)
    }
  r.define({
    name: 'MINIFS',
    minArgs: 3,
    maxArgs: Infinity,
    evaluate: minMaxIfs('min'),
  })
  r.define({
    name: 'MAXIFS',
    minArgs: 3,
    maxArgs: Infinity,
    evaluate: minMaxIfs('max'),
  })

  const rounder =
    (dir: 'up' | 'down') =>
    (ctx: FnContext): CellValue => {
      const x = toNum(ctx.args.scalar(0))
      if (isBlocking(x)) return x
      const d = toNum(ctx.args.scalar(1))
      if (isBlocking(d)) return d
      const f = Math.pow(10, Math.trunc(d))
      const rounded =
        dir === 'up' ? Math.ceil(Math.abs(x) * f) : Math.floor(Math.abs(x) * f)
      return (Math.sign(x) || 1) * (rounded / f)
    }
  r.define({ name: 'ROUNDUP', minArgs: 2, evaluate: rounder('up') })
  r.define({ name: 'ROUNDDOWN', minArgs: 2, evaluate: rounder('down') })

  r.define({
    name: 'IFERROR',
    minArgs: 2,
    evaluate(ctx) {
      const v = ctx.args.scalar(0)
      // Catch errors only; `pending` passes through (a not-yet-arrived value is
      // not an error, so IFERROR must stay pending until it resolves).
      return isErr(v) ? ctx.args.scalar(1) : v
    },
  })

  // --- Async escape hatches (§3.1) ------------------------------------------

  r.define({
    name: 'IFPENDING',
    minArgs: 2,
    evaluate(ctx) {
      const v = ctx.args.scalar(0)
      return isPending(v) ? ctx.args.scalar(1) : v
    },
  })

  r.define({
    name: 'ISRESOLVED',
    minArgs: 1,
    evaluate(ctx) {
      return !isPending(ctx.args.scalar(0))
    },
  })

  r.define({
    name: 'TEXT',
    minArgs: 2,
    evaluate(ctx) {
      const v = ctx.args.scalar(0)
      if (isBlocking(v)) return v
      const code = toStr(ctx.args.scalar(1))
      if (isBlocking(code)) return code
      return formatValue(v, code)
    },
  })

  // CONCATENATE is the legacy alias of CONCAT.
  const concat = r.get('CONCAT')!
  r.define({ ...concat, name: 'CONCATENATE' })

  // --- SUBTOTAL / AGGREGATE (visibility-aware) ------------------------------

  r.define({
    name: 'SUBTOTAL',
    minArgs: 2,
    maxArgs: Infinity,
    evaluate(ctx) {
      const fnNum = toNum(ctx.args.scalar(0))
      if (isBlocking(fnNum)) return fnNum
      const code = Math.trunc(fnNum)
      const ignoreHidden = code > 100
      return aggregate(ctx, code % 100, { ignoreHidden, ignoreErrors: false })
    },
  })

  r.define({
    name: 'AGGREGATE',
    minArgs: 3,
    maxArgs: Infinity,
    evaluate(ctx) {
      const fnNum = toNum(ctx.args.scalar(0))
      if (isBlocking(fnNum)) return fnNum
      const optNum = toNum(ctx.args.scalar(1))
      if (isBlocking(optNum)) return optNum
      const opt = Math.trunc(optNum)
      // options 1,3,5,7 ignore hidden rows; 2,3,6,7 ignore errors
      const ignoreHidden = opt === 1 || opt === 3 || opt === 5 || opt === 7
      const ignoreErrors = opt === 2 || opt === 3 || opt === 6 || opt === 7
      return aggregate(
        ctx,
        Math.trunc(fnNum),
        { ignoreHidden, ignoreErrors },
        2,
      )
    },
  })

  attachMetadata(r)
  return r
}

// ---------------------------------------------------------------------------
// Descriptor metadata
// ---------------------------------------------------------------------------

/**
 * Human/AI-facing descriptor metadata for the builtins (§2.2: "the descriptor
 * is documentation"). Kept as a table rather than inlined on every `define`
 * call so the evaluate() bodies above stay readable; merged onto each
 * registered def here so the catalog, help data, and validation share one
 * source. `rest` (variadic args) and optional tails are reflected by the
 * existing `minArgs`/`maxArgs` on each def.
 */
type BuiltinMeta = {
  description: string
  returns: CellValueType
  args?: Array<ArgDescriptor>
}

const value: ArgDescriptor = { name: 'value', type: 'any' }
const numbersRange: Array<ArgDescriptor> = [
  { name: 'number1', type: 'number', acceptsRange: true },
  { name: 'number2', type: 'number', acceptsRange: true, optional: true },
]

const BUILTIN_META: Record<string, BuiltinMeta> = {
  SUM: {
    description: 'Add all numbers in the arguments or ranges.',
    returns: 'number',
    args: numbersRange,
  },
  AVERAGE: {
    description: 'Arithmetic mean of the numeric values.',
    returns: 'number',
    args: numbersRange,
  },
  MIN: {
    description: 'Smallest numeric value.',
    returns: 'number',
    args: numbersRange,
  },
  MAX: {
    description: 'Largest numeric value.',
    returns: 'number',
    args: numbersRange,
  },
  COUNT: {
    description: 'Count of numeric values.',
    returns: 'number',
    args: numbersRange,
  },
  COUNTA: {
    description: 'Count of non-blank values.',
    returns: 'number',
    args: numbersRange,
  },
  ABS: {
    description: 'Absolute value of a number.',
    returns: 'number',
    args: [{ name: 'number', type: 'number' }],
  },
  ROUND: {
    description: 'Round a number to a given number of digits.',
    returns: 'number',
    args: [
      { name: 'number', type: 'number' },
      { name: 'digits', type: 'number' },
    ],
  },
  ROUNDUP: {
    description: 'Round a number away from zero to a given number of digits.',
    returns: 'number',
    args: [
      { name: 'number', type: 'number' },
      { name: 'digits', type: 'number' },
    ],
  },
  ROUNDDOWN: {
    description: 'Round a number toward zero to a given number of digits.',
    returns: 'number',
    args: [
      { name: 'number', type: 'number' },
      { name: 'digits', type: 'number' },
    ],
  },
  IF: {
    description: 'Return one value if a condition is true, another if false.',
    returns: 'any',
    args: [
      { name: 'condition', type: 'boolean' },
      { name: 'ifTrue', type: 'any' },
      { name: 'ifFalse', type: 'any', optional: true },
    ],
  },
  AND: {
    description: 'TRUE if every argument is TRUE.',
    returns: 'boolean',
    args: [{ name: 'logical1', type: 'boolean', acceptsRange: true }],
  },
  OR: {
    description: 'TRUE if any argument is TRUE.',
    returns: 'boolean',
    args: [{ name: 'logical1', type: 'boolean', acceptsRange: true }],
  },
  NOT: {
    description: 'Reverse the logical value of its argument.',
    returns: 'boolean',
    args: [{ name: 'logical', type: 'boolean' }],
  },
  CONCAT: {
    description: 'Join text values into one string.',
    returns: 'string',
    args: [{ name: 'text1', type: 'any', acceptsRange: true }],
  },
  CONCATENATE: {
    description: 'Join text values into one string (legacy alias of CONCAT).',
    returns: 'string',
    args: [{ name: 'text1', type: 'any', acceptsRange: true }],
  },
  LEN: {
    description: 'Number of characters in a text string.',
    returns: 'number',
    args: [{ name: 'text', type: 'string' }],
  },
  LEFT: {
    description: 'Leftmost characters of a text string.',
    returns: 'string',
    args: [
      { name: 'text', type: 'string' },
      { name: 'count', type: 'number', optional: true },
    ],
  },
  RIGHT: {
    description: 'Rightmost characters of a text string.',
    returns: 'string',
    args: [
      { name: 'text', type: 'string' },
      { name: 'count', type: 'number', optional: true },
    ],
  },
  MID: {
    description: 'Characters from the middle of a text string.',
    returns: 'string',
    args: [
      { name: 'text', type: 'string' },
      { name: 'start', type: 'number' },
      { name: 'count', type: 'number' },
    ],
  },
  TRIM: {
    description: 'Remove extra whitespace from text.',
    returns: 'string',
    args: [{ name: 'text', type: 'string' }],
  },
  UPPER: {
    description: 'Convert text to upper case.',
    returns: 'string',
    args: [{ name: 'text', type: 'string' }],
  },
  LOWER: {
    description: 'Convert text to lower case.',
    returns: 'string',
    args: [{ name: 'text', type: 'string' }],
  },
  TODAY: {
    description: "Today's date as a serial number (volatile).",
    returns: 'date',
    args: [],
  },
  NOW: {
    description: 'Current date and time as a serial number (volatile).',
    returns: 'date',
    args: [],
  },
  DATE: {
    description: 'Date serial from year, month, and day (overflow rolls over).',
    returns: 'date',
    args: [
      { name: 'year', type: 'number' },
      { name: 'month', type: 'number' },
      { name: 'day', type: 'number' },
    ],
  },
  YEAR: {
    description: 'Year of a date serial.',
    returns: 'number',
    args: [{ name: 'date', type: 'date' }],
  },
  MONTH: {
    description: 'Month (1–12) of a date serial.',
    returns: 'number',
    args: [{ name: 'date', type: 'date' }],
  },
  DAY: {
    description: 'Day of the month (1–31) of a date serial.',
    returns: 'number',
    args: [{ name: 'date', type: 'date' }],
  },
  VLOOKUP: {
    description:
      'Look up a value in the first column of a range and return a value in the same row.',
    returns: 'any',
    args: [
      { name: 'key', type: 'any' },
      { name: 'range', type: 'range', acceptsRange: true },
      { name: 'colIndex', type: 'number' },
      { name: 'approximate', type: 'boolean', optional: true },
    ],
  },
  INDEX: {
    description: 'Value at a given row/column position within a range.',
    returns: 'any',
    args: [
      { name: 'range', type: 'range', acceptsRange: true },
      { name: 'row', type: 'number' },
      { name: 'column', type: 'number', optional: true },
    ],
  },
  MATCH: {
    description: 'Position of a value within a one-row or one-column range.',
    returns: 'number',
    args: [
      { name: 'key', type: 'any' },
      { name: 'range', type: 'range', acceptsRange: true },
      { name: 'matchType', type: 'number', optional: true },
    ],
  },
  SUMIF: {
    description: 'Sum the cells that meet a single criterion.',
    returns: 'number',
    args: [
      { name: 'range', type: 'range', acceptsRange: true },
      { name: 'criterion', type: 'any' },
      { name: 'sumRange', type: 'range', acceptsRange: true, optional: true },
    ],
  },
  COUNTIF: {
    description: 'Count the cells that meet a single criterion.',
    returns: 'number',
    args: [
      { name: 'range', type: 'range', acceptsRange: true },
      { name: 'criterion', type: 'any' },
    ],
  },
  SUMIFS: {
    description: 'Sum the cells that meet multiple criteria.',
    returns: 'number',
    args: [
      { name: 'sumRange', type: 'range', acceptsRange: true },
      { name: 'criteriaRange1', type: 'range', acceptsRange: true },
      { name: 'criterion1', type: 'any' },
    ],
  },
  COUNTIFS: {
    description: 'Count the cells that meet multiple criteria.',
    returns: 'number',
    args: [
      { name: 'criteriaRange1', type: 'range', acceptsRange: true },
      { name: 'criterion1', type: 'any' },
    ],
  },
  AVERAGEIF: {
    description: 'Average the cells that meet a single criterion.',
    returns: 'number',
    args: [
      { name: 'range', type: 'range', acceptsRange: true },
      { name: 'criterion', type: 'any' },
      {
        name: 'averageRange',
        type: 'range',
        acceptsRange: true,
        optional: true,
      },
    ],
  },
  AVERAGEIFS: {
    description: 'Average the cells that meet multiple criteria.',
    returns: 'number',
    args: [
      { name: 'averageRange', type: 'range', acceptsRange: true },
      { name: 'criteriaRange1', type: 'range', acceptsRange: true },
      { name: 'criterion1', type: 'any' },
    ],
  },
  MINIFS: {
    description: 'Smallest value among cells that meet multiple criteria.',
    returns: 'number',
    args: [
      { name: 'minRange', type: 'range', acceptsRange: true },
      { name: 'criteriaRange1', type: 'range', acceptsRange: true },
      { name: 'criterion1', type: 'any' },
    ],
  },
  MAXIFS: {
    description: 'Largest value among cells that meet multiple criteria.',
    returns: 'number',
    args: [
      { name: 'maxRange', type: 'range', acceptsRange: true },
      { name: 'criteriaRange1', type: 'range', acceptsRange: true },
      { name: 'criterion1', type: 'any' },
    ],
  },
  IFERROR: {
    description: 'Return a fallback value when the first argument is an error.',
    returns: 'any',
    args: [value, { name: 'fallback', type: 'any' }],
  },
  IFPENDING: {
    description:
      'Return a fallback while an async value is still pending (§3).',
    returns: 'any',
    args: [value, { name: 'fallback', type: 'any' }],
  },
  ISRESOLVED: {
    description: 'TRUE once an async value has arrived (not pending).',
    returns: 'boolean',
    args: [value],
  },
  TEXT: {
    description: 'Format a value as text using a number-format code.',
    returns: 'string',
    args: [value, { name: 'formatCode', type: 'string' }],
  },
  SUBTOTAL: {
    description: 'Aggregate (SUM/AVERAGE/…) honouring row visibility.',
    returns: 'number',
    args: [
      { name: 'functionCode', type: 'number' },
      { name: 'range1', type: 'range', acceptsRange: true },
    ],
  },
  AGGREGATE: {
    description: 'Aggregate with options to ignore hidden rows and/or errors.',
    returns: 'number',
    args: [
      { name: 'functionCode', type: 'number' },
      { name: 'options', type: 'number' },
      { name: 'range1', type: 'range', acceptsRange: true },
    ],
  },
}

/** Merge {@link BUILTIN_META} onto the registered defs (preserving `evaluate`). */
function attachMetadata(r: FunctionRegistry): void {
  for (const [name, meta] of Object.entries(BUILTIN_META)) {
    const def = r.get(name)
    if (def) r.define({ ...def, ...meta })
  }
}

/** Aggregation codes shared by SUBTOTAL (1-11) and AGGREGATE (1-19). */
type AggOpts = { ignoreHidden: boolean; ignoreErrors: boolean }

/**
 * Shared SUBTOTAL/AGGREGATE core. Gathers cells across the range args (starting
 * at `firstArg`), optionally skipping rows the VisibilityPort reports hidden and
 * error values, then applies the selected aggregation code.
 *
 * Note: nested SUBTOTAL/AGGREGATE results are not excluded (that needs marking
 * in the value model) — a documented M5 limitation.
 */
function aggregate(
  ctx: FnContext,
  code: number,
  opts: AggOpts,
  firstArg = 1,
): CellValue {
  const visible = (sheet: string, row: number): boolean =>
    ctx.visibility ? ctx.visibility.isRowVisible(sheet, row) : true

  const nums: Array<number> = []
  let countA = 0

  for (let i = firstArg; i < ctx.args.length; i++) {
    const rng = ctx.args.range(i)
    if (rng) {
      for (const cell of rng.cells()) {
        if (opts.ignoreHidden && !visible(rng.sheet, rng.r0 + cell.r)) continue
        // `pending` is never ignorable: an aggregate over a not-yet-arrived cell
        // is itself pending. `ignoreErrors` applies to errors only.
        if (isPending(cell.value)) return cell.value
        if (isErr(cell.value)) {
          if (opts.ignoreErrors) continue
          return cell.value
        }
        countA++
        if (typeof cell.value === 'number') nums.push(cell.value)
      }
    } else {
      const v = ctx.args.scalar(i)
      if (isPending(v)) return v
      if (isErr(v)) {
        if (opts.ignoreErrors) continue
        return v
      }
      if (v !== null) countA++
      const n = toNum(v)
      if (!isBlocking(n)) nums.push(n)
    }
  }

  switch (code) {
    case 1: // AVERAGE
      return nums.length
        ? nums.reduce((a, b) => a + b, 0) / nums.length
        : err('#DIV/0!')
    case 2: // COUNT
      return nums.length
    case 3: // COUNTA
      return countA
    case 4: // MAX
      return nums.length ? Math.max(...nums) : 0
    case 5: // MIN
      return nums.length ? Math.min(...nums) : 0
    case 6: // PRODUCT
      return nums.reduce((a, b) => a * b, 1)
    case 9: // SUM
      return nums.reduce((a, b) => a + b, 0)
    default:
      return err('#VALUE!') // STDEV/VAR family not implemented in M5
  }
}
