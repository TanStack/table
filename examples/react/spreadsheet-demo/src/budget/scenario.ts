/**
 * The "fluid moment" (§8.3 Act 4). A $40k hardware need is pulled forward,
 * reallocating from underspent Marketing. It lands as a **staged patch diff**
 * (input strings only) that a human approves on `/budget/review`; approval
 * applies it and records an audit trail (the diff, the approver, the runway
 * before/after, and the function versions involved).
 */

import { exportCodeFunctions } from '@tanstack/spreadsheet-codemode'
import { BUDGET, MODEL, MODEL_CELLS, modelVal, ref } from './model'
import type { CellValue, Ref, Workbook } from '@tanstack/spreadsheet-core'

export interface DiffRow {
  ref: Ref
  a1: string
  label: string
  before: string
  after: string
}

export interface Reallocation {
  label: string
  rationale: string
  diff: Array<DiffRow>
}

// Marketing is category index 4 → budget row 5 (A1 row 6).
const MARKETING_ANCHOR = ref(BUDGET, 5, 1)
const ONE_OFF = ref(MODEL, MODEL_CELLS.oneOff, 1)

const inputOf = (wb: Workbook, r: Ref) => wb.getCell(r)?.input ?? ''

/** The staged reallocation: amortize the hardware, trim the Marketing anchor. */
export function pullForwardHardware(wb: Workbook): Reallocation {
  return {
    label: 'Pull forward $40k hardware',
    rationale:
      'Amortize the one-off hardware (+5/mo) and reallocate from underspent Marketing (12 → 10). Guardrails stay green.',
    diff: [
      {
        ref: ONE_OFF,
        a1: 'model!B6',
        label: 'Pulled-forward one-off',
        before: inputOf(wb, ONE_OFF),
        after: '5',
      },
      {
        ref: MARKETING_ANCHOR,
        a1: 'budget!B6',
        label: 'Marketing anchor',
        before: inputOf(wb, MARKETING_ANCHOR),
        after: '10',
      },
    ],
  }
}

export interface AuditEntry {
  approver: string
  label: string
  diff: Array<DiffRow>
  runwayBefore: CellValue
  runwayAfter: CellValue
  functions: Array<{ name: string; version: string }>
}

/**
 * Apply an approved reallocation (inputs only) and return an audit entry. The
 * runway before/after is read from the live model; function versions come from
 * the code-function manifest.
 */
export function approveReallocation(
  wb: Workbook,
  realloc: Reallocation,
  approver: string,
): AuditEntry {
  const runwayBefore = modelVal(wb, MODEL_CELLS.trueRunway)
  const patches = realloc.diff.flatMap((d) => wb.setInput(d.ref, d.after))
  wb.applyPatches(patches)
  const runwayAfter = modelVal(wb, MODEL_CELLS.trueRunway)
  return {
    approver,
    label: realloc.label,
    diff: realloc.diff,
    runwayBefore,
    runwayAfter,
    functions: exportCodeFunctions(wb).map((f) => ({
      name: f.name,
      version: f.version,
    })),
  }
}
