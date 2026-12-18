/**
 * Fill-handle logic: translating formulas and inferring literal series when a
 * selection is dragged to fill a larger region.
 *
 * The value of an arithmetic/date series at any position is
 * `base + step * (pos - origin)`, which extends the sequence in either
 * direction from one formula. Formula cells translate by the block-aligned
 * offset so `=A1*2` filled down becomes `=A2*2`, while `$A$1` stays anchored.
 */

import { translateRef } from './addr'
import { parse } from './parser'
import { serialize } from './serialize'
import { isFormula } from './tx'
import type { Node, Patch, Rect, Ref, SheetId } from './types'
import type { WorkbookKernelBase } from './kernel'

// ---------------------------------------------------------------------------
// Formula translation
// ---------------------------------------------------------------------------

function translateAst(node: Node, dRow: number, dCol: number): Node {
  switch (node.type) {
    case 'ref': {
      const t = translateRef(node, dRow, dCol)
      return t ?? { type: 'error', code: '#REF!' }
    }
    case 'range': {
      const s = translateRef(node.start, dRow, dCol)
      const e = translateRef(node.end, dRow, dCol)
      if (!s || !e) return { type: 'error', code: '#REF!' }
      return { type: 'range', start: s, end: e }
    }
    case 'unary':
      return { ...node, operand: translateAst(node.operand, dRow, dCol) }
    case 'binary':
      return {
        ...node,
        left: translateAst(node.left, dRow, dCol),
        right: translateAst(node.right, dRow, dCol),
      }
    case 'call':
      return {
        ...node,
        args: node.args.map((a) => translateAst(a, dRow, dCol)),
      }
    default:
      return node
  }
}

/**
 * Translate a formula string by (dRow, dCol): relative refs move, absolute refs
 * stay, refs pushed off-sheet become `#REF!`. Returns new formula text (with `=`).
 */
export function translateFormula(
  input: string,
  dRow: number,
  dCol: number,
): string {
  const ast = parse(input)
  return serialize(translateAst(ast, dRow, dCol), { leadingEquals: true })
}

// ---------------------------------------------------------------------------
// Literal series inference
// ---------------------------------------------------------------------------

const ISO = /^\d{4}-\d{2}-\d{2}$/
const MS_PER_DAY = 86_400_000

function isoToDays(s: string): number | null {
  if (!ISO.test(s)) return null
  const ms = Date.parse(s + 'T00:00:00Z')
  return Number.isNaN(ms) ? null : Math.round(ms / MS_PER_DAY)
}
function daysToIso(days: number): string {
  return new Date(days * MS_PER_DAY).toISOString().slice(0, 10)
}
function numOf(s: string): number | null {
  if (s.trim() === '') return null
  const n = Number(s)
  return Number.isNaN(n) || !Number.isFinite(n) ? null : n
}

/** Constant step of a sequence, or null if not constant (needs ≥2 points). */
function constantStep(values: Array<number>): number | null {
  if (values.length < 2) return null
  const step = values[1]! - values[0]!
  for (let i = 2; i < values.length; i++) {
    if (values[i]! - values[i - 1]! !== step) return null
  }
  return step
}

type FillResult =
  | { kind: 'literal'; input: string }
  | { kind: 'formula'; formula: string; srcPos: number }

/**
 * Determine what a filled cell at `pos` (row or col along the fill axis) should
 * contain, given the seed inputs starting at `origin`.
 */
function fillValueAt(
  seed: Array<string>,
  origin: number,
  pos: number,
): FillResult {
  const seedLen = seed.length
  const phase = (((pos - origin) % seedLen) + seedLen) % seedLen
  const cycle: FillResult = { kind: 'literal', input: seed[phase]! }

  // Formulas: block-aligned phase, translated by the offset to the phase cell.
  if (seed.every((s) => isFormula(s))) {
    return { kind: 'formula', formula: seed[phase]!, srcPos: origin + phase }
  }

  // Numeric arithmetic series.
  const nums = seed.map(numOf)
  if (nums.every((n) => n !== null)) {
    const step = constantStep(nums)
    return step === null
      ? cycle
      : {
          kind: 'literal',
          input: String((nums[0] as number) + step * (pos - origin)),
        }
  }

  // ISO date series.
  const days = seed.map(isoToDays)
  if (days.every((d) => d !== null)) {
    const step = constantStep(days)
    return step === null
      ? cycle
      : {
          kind: 'literal',
          input: daysToIso((days[0] as number) + step * (pos - origin)),
        }
  }

  return cycle
}

// ---------------------------------------------------------------------------
// Fill patches
// ---------------------------------------------------------------------------

/**
 * Build patches to fill `target` from `source`. `target` must contain `source`
 * and extend it in exactly one direction (down/up/right/left); only the cells
 * outside `source` are written.
 */
export function buildFillPatches(
  workbook: WorkbookKernelBase,
  sheet: SheetId,
  source: Rect,
  target: Rect,
): Array<Patch> {
  const patches: Array<Patch> = []
  const ref = (row: number, col: number): Ref => ({ sheet, row, col })

  const vertical =
    source.c0 === target.c0 &&
    source.c1 === target.c1 &&
    (target.r1 > source.r1 || target.r0 < source.r0)
  const horizontal =
    source.r0 === target.r0 &&
    source.r1 === target.r1 &&
    (target.c1 > source.c1 || target.c0 < source.c0)

  if (!vertical && !horizontal) {
    throw new Error('fill target must extend the source in one direction')
  }

  if (vertical) {
    for (let col = source.c0; col <= source.c1; col++) {
      const seed: Array<string> = []
      for (let r = source.r0; r <= source.r1; r++) {
        seed.push(workbook.getCell(ref(r, col))?.input ?? '')
      }
      const newRows: Array<number> = []
      for (let r = target.r0; r <= target.r1; r++) {
        if (r < source.r0 || r > source.r1) newRows.push(r)
      }
      for (const r of newRows) {
        patches.push(...emit(workbook, ref(r, col), seed, source.r0, r, 'v'))
      }
    }
  } else {
    for (let row = source.r0; row <= source.r1; row++) {
      const seed: Array<string> = []
      for (let c = source.c0; c <= source.c1; c++) {
        seed.push(workbook.getCell(ref(row, c))?.input ?? '')
      }
      const newCols: Array<number> = []
      for (let c = target.c0; c <= target.c1; c++) {
        if (c < source.c0 || c > source.c1) newCols.push(c)
      }
      for (const c of newCols) {
        patches.push(...emit(workbook, ref(row, c), seed, source.c0, c, 'h'))
      }
    }
  }

  return patches
}

function emit(
  workbook: WorkbookKernelBase,
  target: Ref,
  seed: Array<string>,
  origin: number,
  pos: number,
  axis: 'v' | 'h',
): Array<Patch> {
  const result = fillValueAt(seed, origin, pos)
  let input: string
  if (result.kind === 'formula') {
    const delta = pos - result.srcPos
    input = translateFormula(
      result.formula,
      axis === 'v' ? delta : 0,
      axis === 'h' ? delta : 0,
    )
  } else {
    input = result.input
  }
  return workbook.setInput(target, input)
}
