/**
 * Serialize an AST back to formula text. Precedence-aware: it inserts the
 * minimum parentheses needed so that `parse(serialize(ast))` is structurally
 * equal to `ast`. This is what makes fill/paste ref translation safe — we parse,
 * rewrite references, then serialize without changing the operator tree.
 */

import { MAX_COLS, MAX_ROWS, colToLetter, formatA1 } from './addr'
import type { Node, RefNode, SheetId } from './types'

export interface SerializeOptions {
  /** Omit the sheet qualifier for refs on this sheet (same-sheet formulas). */
  currentSheet?: SheetId
  /** Prefix the result with `=`. Default false. */
  leadingEquals?: boolean
}

// Binding powers mirror the parser exactly.
const BP: Record<string, number> = {
  '=': 10,
  '<>': 10,
  '<': 10,
  '<=': 10,
  '>': 10,
  '>=': 10,
  '&': 20,
  '+': 30,
  '-': 30,
  '*': 40,
  '/': 40,
  '^': 50,
}
const BP_PERCENT = 60
const BP_UNARY = 65
const BP_ATOM = 100

function needsSheetQuote(sheet: string): boolean {
  return !/^[A-Za-z_][A-Za-z0-9_.]*$/.test(sheet)
}

function sheetPrefix(
  sheet: SheetId | undefined,
  opts: SerializeOptions,
  force = false,
): string {
  if (sheet === undefined) return ''
  if (!force && sheet === opts.currentSheet) return ''
  return (
    (needsSheetQuote(sheet) ? `'${sheet.replace(/'/g, "''")}'` : sheet) + '!'
  )
}

function refText(ref: RefNode, opts: SerializeOptions): string {
  return sheetPrefix(ref.sheet, opts) + formatA1(ref)
}

/** Serialize a node, returning its text and its binding power (for wrapping). */
function ser(node: Node, opts: SerializeOptions): [string, number] {
  switch (node.type) {
    case 'number':
      return [String(node.value), BP_ATOM]
    case 'string':
      return [`"${node.value.replace(/"/g, '""')}"`, BP_ATOM]
    case 'bool':
      return [node.value ? 'TRUE' : 'FALSE', BP_ATOM]
    case 'error':
      return [node.code, BP_ATOM]
    case 'ref':
      return [refText(node, opts), BP_ATOM]
    case 'range':
      return [serRange(node.start, node.end, opts), BP_ATOM]
    case 'name':
      return [sheetPrefix(node.sheet, opts) + node.name, BP_ATOM]
    case 'call':
      return [
        `${node.name}(${node.args.map((a) => ser(a, opts)[0]).join(',')})`,
        BP_ATOM,
      ]
    case 'unary': {
      if (node.op === '%') {
        return [`${wrap(node.operand, BP_PERCENT, false, opts)}%`, BP_PERCENT]
      }
      return [
        `${node.op}${wrap(node.operand, BP_UNARY, false, opts)}`,
        BP_UNARY,
      ]
    }
    case 'binary': {
      const bp = BP[node.op]!
      const l = wrap(node.left, bp, false, opts)
      const rgt = wrap(node.right, bp, true, opts)
      return [`${l}${node.op}${rgt}`, bp]
    }
  }
}

// Wrap a child in parens when its binding power is lower than the parent's, or
// equal and on the right of a (left-associative) operator.
function wrap(
  child: Node,
  parentBp: number,
  isRight: boolean,
  opts: SerializeOptions,
): string {
  const [text, bp] = ser(child, opts)
  if (bp < parentBp || (bp === parentBp && isRight)) return `(${text})`
  return text
}

function serRange(
  start: RefNode,
  end: RefNode,
  opts: SerializeOptions,
): string {
  // 3D range (`Jan!A1:Dec!A1`): endpoints on different sheets — qualify both.
  if (start.sheet !== end.sheet) {
    return (
      sheetPrefix(start.sheet, opts, true) +
      formatA1(start) +
      ':' +
      sheetPrefix(end.sheet, opts, true) +
      formatA1(end)
    )
  }
  const prefix = sheetPrefix(start.sheet, opts)
  // Whole-column range: A:A
  if (start.row === 0 && end.row === MAX_ROWS - 1) {
    const a = (start.colAbs ? '$' : '') + colToLetter(start.col)
    const b = (end.colAbs ? '$' : '') + colToLetter(end.col)
    return `${prefix}${a}:${b}`
  }
  // Whole-row range: 1:1
  if (start.col === 0 && end.col === MAX_COLS - 1) {
    const a = (start.rowAbs ? '$' : '') + (start.row + 1)
    const b = (end.rowAbs ? '$' : '') + (end.row + 1)
    return `${prefix}${a}:${b}`
  }
  return `${prefix}${formatA1(start)}:${formatA1(end)}`
}

/** Serialize an AST to formula text. */
export function serialize(node: Node, opts: SerializeOptions = {}): string {
  const body = ser(node, opts)[0]
  return opts.leadingEquals ? `=${body}` : body
}
