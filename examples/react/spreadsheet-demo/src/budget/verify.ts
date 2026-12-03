/**
 * The demo verification (§8.4 "numbers tie out"). Settles the workbook, then
 * asserts category totals = transaction sums, runway figures match hand-computed
 * expectations, guardrails are green, exactly the scripted rows are flagged for
 * review, and there are zero unexpected error cells. A budgeting demo whose
 * numbers don't reconcile is an own goal.
 */

import { listErrors } from '@tanstack/spreadsheet-agent'
import {
  BUDGET,
  CATEGORY_NAMES,
  MODEL_CELLS,
  SEED_TXNS,
  TXN,
  modelVal,
  ref,
} from './model'
import type { CellValue, Workbook } from '@tanstack/spreadsheet-core'

export interface Check {
  label: string
  ok: boolean
  detail?: string
}

export interface VerifyReport {
  ok: boolean
  checks: Array<Check>
  errorCount: number
}

const num = (v: CellValue): number => (typeof v === 'number' ? v : NaN)

/** Run the verification against a (freshly built) budget workbook. */
export async function verifyBudget(wb: Workbook): Promise<VerifyReport> {
  await wb.settle()
  const checks: Array<Check> = []
  const check = (label: string, ok: boolean, detail?: string) =>
    checks.push({ label, ok, detail })

  const totalTxns = SEED_TXNS.reduce((s, t) => s + t.amount, 0) // 76
  const categorized = num(modelVal(wb, MODEL_CELLS.categorized))
  const uncategorized = num(modelVal(wb, MODEL_CELLS.uncategorized))
  check(
    'category totals + uncategorized = transaction sum',
    categorized + uncategorized === totalTxns,
    `${categorized} + ${uncategorized} = ${categorized + uncategorized} (expected ${totalTxns})`,
  )

  check('monthly burn = 100', num(modelVal(wb, MODEL_CELLS.burn)) === 100)
  check(
    'built-in runway = 11.2',
    num(modelVal(wb, MODEL_CELLS.builtinRunway)) === 11.2,
  )
  check(
    'true runway = 11.2',
    num(modelVal(wb, MODEL_CELLS.trueRunway)) === 11.2,
  )

  // guardrails: every category OK
  const statuses = CATEGORY_NAMES.map(
    (_, i) => wb.getCell(ref(BUDGET, i + 1, 5))?.value,
  )
  check(
    'all guardrails green (OK)',
    statuses.every((s) => s === 'OK'),
    statuses.join(', '),
  )

  // exactly two rows flagged for review (the low-confidence transactions)
  let reviews = 0
  for (let r = 1; r <= SEED_TXNS.length; r++) {
    if (wb.getCell(ref(TXN, r, 3))?.value === 'REVIEW') reviews++
  }
  check(
    'exactly 2 transactions flagged REVIEW',
    reviews === 2,
    `${reviews} flagged`,
  )

  const errors = listErrors(wb)
  check(
    'zero unexpected error cells',
    errors.length === 0,
    errors.map((e) => e.code).join(', '),
  )

  return { ok: checks.every((c) => c.ok), checks, errorCount: errors.length }
}
