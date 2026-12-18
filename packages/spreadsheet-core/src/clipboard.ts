/**
 * Clipboard interchange: serialize a rectangle to TSV and turn pasted TSV into
 * patches.
 *
 * The formula-injection guard is *conditional* (this is the M5 refinement over
 * the demo): a formula cell copies its real `=…` text verbatim, while a literal
 * whose text begins with `= + @ -` is prefixed with `'` so another app can't
 * execute it. On paste back into the engine, the leading `'` is understood as
 * force-text, so the round-trip is lossless.
 */

import { pack } from './addr'
import { isFormula } from './tx'
import { translateFormula } from './fill'
import type { Cell, Patch, Rect, Ref, SheetId } from './types'
import type { WorkbookKernelBase } from './kernel'

const DANGEROUS = /^[=+@-]/

/** A copied block plus its origin, so pasted formulas can be re-anchored. */
export interface Clipboard {
  text: string
  origin: Ref
}

// ---------------------------------------------------------------------------
// Serialize
// ---------------------------------------------------------------------------

function cellToken(cell: Cell | undefined): string {
  if (!cell) return ''
  if (cell.kind === 'formula') return cell.input // real formula, copied verbatim
  // Literal text that looks like a formula gets the injection guard.
  if (typeof cell.value === 'string' && DANGEROUS.test(cell.input)) {
    return "'" + cell.input
  }
  return cell.input
}

function escapeField(s: string): string {
  if (
    s.includes('\t') ||
    s.includes('\n') ||
    s.includes('\r') ||
    s.includes('"')
  ) {
    return '"' + s.replace(/"/g, '""') + '"'
  }
  return s
}

/** Serialize a rectangle to TSV (dense, row-major; blanks are empty fields). */
export function rangeToTSV(
  workbook: WorkbookKernelBase,
  sheet: SheetId,
  rect: Rect,
): string {
  const lines: Array<string> = []
  for (let r = rect.r0; r <= rect.r1; r++) {
    const fields: Array<string> = []
    for (let c = rect.c0; c <= rect.c1; c++) {
      fields.push(
        escapeField(cellToken(workbook.getSheet(sheet)?.get(pack(r, c)))),
      )
    }
    lines.push(fields.join('\t'))
  }
  return lines.join('\n')
}

/** Copy a rectangle, capturing its origin for formula translation on paste. */
export function copyRange(
  workbook: WorkbookKernelBase,
  sheet: SheetId,
  rect: Rect,
): Clipboard {
  return {
    text: rangeToTSV(workbook, sheet, rect),
    origin: { sheet, row: rect.r0, col: rect.c0 },
  }
}

// ---------------------------------------------------------------------------
// Parse
// ---------------------------------------------------------------------------

/** Parse TSV into a grid of string tokens, honoring quoted fields. */
export function parseTsv(text: string): Array<Array<string>> {
  const rows: Array<Array<string>> = []
  let row: Array<string> = []
  let field = ''
  let quoted = false
  let i = 0
  const n = text.length

  const endField = () => {
    row.push(field)
    field = ''
  }
  const endRow = () => {
    endField()
    rows.push(row)
    row = []
  }

  while (i < n) {
    const ch = text[i]!
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 2
          continue
        }
        quoted = false
        i++
        continue
      }
      field += ch
      i++
      continue
    }
    if (ch === '"') {
      quoted = true
      i++
    } else if (ch === '\t') {
      endField()
      i++
    } else if (ch === '\n') {
      endRow()
      i++
    } else if (ch === '\r') {
      // swallow CR (handles CRLF)
      i++
    } else {
      field += ch
      i++
    }
  }
  // trailing field/row (unless the text ended exactly on a newline)
  if (field !== '' || row.length > 0) endRow()
  return rows
}

// ---------------------------------------------------------------------------
// Paste
// ---------------------------------------------------------------------------

/**
 * Build patches for pasting `clip` at `target`.
 *
 * - A {@link Clipboard} (internal copy) translates formulas by the offset from
 *   its origin to `target`, so relative refs move like Excel's copy/paste.
 * - A raw TSV string (external paste) is applied verbatim — no translation.
 * - `into` enables single-value-fills-range: a 1×1 clip fills the whole rect.
 */
export function buildPastePatches(
  workbook: WorkbookKernelBase,
  target: Ref,
  clip: Clipboard | string,
  into?: Rect,
): Array<Patch> {
  const text = typeof clip === 'string' ? clip : clip.text
  const grid = parseTsv(text)
  if (grid.length === 0) return []

  const dRow = typeof clip === 'string' ? 0 : target.row - clip.origin.row
  const dCol = typeof clip === 'string' ? 0 : target.col - clip.origin.col
  const translateFormulas = typeof clip !== 'string'

  const tokenAt = (r: number, c: number): string =>
    grid[r % grid.length]![c % grid[r % grid.length]!.length] ?? ''

  const patches: Array<Patch> = []
  const put = (row: number, col: number, token: string) => {
    let input = token
    if (translateFormulas && isFormula(token)) {
      input = translateFormula(token, dRow, dCol)
    }
    patches.push(...workbook.setInput({ sheet: target.sheet, row, col }, input))
  }

  const singleValueFill = into && grid.length === 1 && grid[0]!.length === 1
  if (singleValueFill) {
    const src = grid[0]![0]!
    const origin = typeof clip === 'string' ? target : clip.origin
    for (let row = into.r0; row <= into.r1; row++) {
      for (let col = into.c0; col <= into.c1; col++) {
        const input =
          translateFormulas && isFormula(src)
            ? translateFormula(src, row - origin.row, col - origin.col)
            : src
        patches.push(
          ...workbook.setInput({ sheet: target.sheet, row, col }, input),
        )
      }
    }
    return patches
  }

  for (let r = 0; r < grid.length; r++) {
    const cols = grid[r]!.length
    for (let c = 0; c < cols; c++) {
      put(target.row + r, target.col + c, tokenAt(r, c))
    }
  }
  return patches
}
