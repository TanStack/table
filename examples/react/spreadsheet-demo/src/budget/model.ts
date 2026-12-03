/**
 * The Fluid Budget model (Extension Spec §8.1) — a deterministic budgeting
 * workbook that ties out. An anchor budget per category, ±20% guardrail bands as
 * *formulas*, actuals summed from an async-classified transactions feed, and a
 * runway driven by a Code Mode `FN.TRUE_RUNWAY` function.
 *
 * Everything is pure + seeded so the verification script (`verify.ts`) can assert
 * exact numbers. The decision model runs in-page here (a deterministic mock) —
 * the `/async` route shows the server-function variant.
 */

import { createWorkbook } from '@tanstack/spreadsheet-core'
import type { Workbook } from '@tanstack/spreadsheet-core'
import { decisionPack, decisionPort } from '@tanstack/spreadsheet-packs'
import {
  compileCodeFunction,
  registerCompiled,
} from '@tanstack/spreadsheet-codemode'
import type { Ref } from '@tanstack/spreadsheet-core'
import type { DecisionRule } from '@tanstack/spreadsheet-packs'

export const BUDGET = 'budget'
export const TXN = 'txn'
export const MODEL = 'model'

export const CATEGORIES = 'Cloud,Software,Contractors,Travel,Marketing'
export const CONFIDENCE_THRESHOLD = 0.6

const RULES: Array<DecisionRule> = [
  {
    match: /aws|cloud|gcp|azure|render|vercel/i,
    choice: 'Cloud',
    confidence: 0.97,
  },
  {
    match: /figma|notion|slack|github|subscription|saas/i,
    choice: 'Software',
    confidence: 0.93,
  },
  {
    match: /contractor|invoice|consult|design/i,
    choice: 'Contractors',
    confidence: 0.88,
  },
  {
    match: /uber|flight|hotel|travel|lyft/i,
    choice: 'Travel',
    confidence: 0.9,
  },
  { match: /ads?|marketing|campaign/i, choice: 'Marketing', confidence: 0.84 },
]

export const budgetModel = {
  id: 'mock-jev',
  version: '2026.11',
  decide(value: unknown, labels: Array<string>) {
    const text = String(value ?? '')
    const hit = RULES.find((r) => r.match.test(text))
    if (hit && labels.includes(hit.choice))
      return { choice: hit.choice, confidence: hit.confidence }
    return { choice: 'Uncategorized', confidence: 0.42 }
  },
  probability(value: unknown) {
    const text = String(value ?? '')
    return RULES.find((r) => r.match.test(text))?.confidence ?? 0.42
  },
  bool(value: unknown) {
    return this.probability(value) >= 0.5
  },
}

export interface Txn {
  desc: string
  amount: number
}

/** The scripted feed. Amounts in $k. Two rows are deliberately low-confidence. */
export const SEED_TXNS: Array<Txn> = [
  { desc: 'AWS cloud bill — November', amount: 18 },
  { desc: 'GCP data egress', amount: 3 },
  { desc: 'Figma annual subscription', amount: 7 },
  { desc: 'Slack + Notion renewal', amount: 1 },
  { desc: 'Contractor invoice — Rivera Design', amount: 28 },
  { desc: 'Google Ads campaign', amount: 10 },
  { desc: 'Uber to the airport', amount: 4 },
  { desc: 'Mystery charge 4821', amount: 3 }, // → Uncategorized, REVIEW
  { desc: 'Unlabeled wire 7781', amount: 2 }, // → Uncategorized, REVIEW
]

const CATS = [
  { name: 'Cloud', anchor: 20 },
  { name: 'Software', anchor: 8 },
  { name: 'Contractors', anchor: 30 },
  { name: 'Travel', anchor: 5 },
  { name: 'Marketing', anchor: 12 },
]
export const CATEGORY_NAMES = CATS.map((c) => c.name)

// --- Model-sheet cell map (row indices) ------------------------------------
export const MODEL_CELLS = {
  cash: 0,
  payroll: 1,
  categorized: 2,
  uncategorized: 3,
  burn: 4,
  oneOff: 5,
  builtinRunway: 6,
  trueRunway: 7,
  /** Approvals-enabled gate — TRUE iff every guardrail is green. */
  gate: 8,
} as const

export const ref = (sheet: string, row: number, col: number): Ref => ({
  sheet,
  row,
  col,
})
const r1 = (row: number) => row + 1 // 0-based row → A1 row number

export interface BuildOptions {
  /** Simulated classification latency (ms) for the UI; 0 for headless tests. */
  latency?: number
}

/** The `FN.TRUE_RUNWAY` spec — exactly what `/code-functions` authors. */
export const TRUE_RUNWAY_SPEC = {
  name: 'FN.TRUE_RUNWAY',
  args: [{ name: 'cash' }, { name: 'burn' }, { name: 'oneOff' }],
  returns: 'number' as const,
  description: 'Runway months: cash ÷ (burn + pulled-forward one-off spend).',
  source: 'return Math.round((cash / (burn + oneOff)) * 10) / 10',
}

/**
 * Build the full budget workbook. Transactions are seeded as inputs; their
 * classification columns are async (fill pending → resolved on `settle()`).
 */
export function buildBudgetWorkbook(opts: BuildOptions = {}): Workbook {
  const wb = createWorkbook({
    packs: [decisionPack(budgetModel)],
    asyncPort: decisionPort(budgetModel, { latency: opts.latency ?? 0 }),
  })
  wb.addSheet(BUDGET)
  wb.addSheet(TXN)
  wb.addSheet(MODEL)
  registerCompiled(wb, compileCodeFunction(TRUE_RUNWAY_SPEC))

  const P = [] as Array<ReturnType<Workbook['setInput']>[number]>
  const set = (sheet: string, row: number, col: number, input: string) =>
    P.push(...wb.setInput(ref(sheet, row, col), input))

  // --- Transactions: description + amount inputs, async classification -------
  const headers = ['Description', 'Category', 'Confidence', 'Status', 'Amount']
  headers.forEach((h, c) => set(TXN, 0, c, h))
  const n = SEED_TXNS.length
  SEED_TXNS.forEach((t, i) => {
    const row = i + 1
    const a = r1(row)
    set(TXN, row, 0, t.desc)
    set(TXN, row, 1, `=JEV.CHOICE(A${a},"${CATEGORIES}")`)
    set(TXN, row, 2, `=JEV.CONFIDENCE(A${a},"${CATEGORIES}")`)
    set(TXN, row, 3, `=IF(C${a}<${CONFIDENCE_THRESHOLD},"REVIEW",B${a})`)
    set(TXN, row, 4, String(t.amount))
  })
  const catRange = `$B$2:$B$${n + 1}`
  const amtRange = `$E$2:$E$${n + 1}`

  // --- Budget: anchors, actuals (SUMIF over classified txns), guardrails -----
  ;['Category', 'Anchor', 'Actual', 'Lower', 'Upper', 'Status'].forEach(
    (h, c) => set(BUDGET, 0, c, h),
  )
  CATS.forEach((cat, i) => {
    const row = i + 1
    const a = r1(row)
    set(BUDGET, row, 0, cat.name)
    set(BUDGET, row, 1, String(cat.anchor))
    set(BUDGET, row, 2, `=SUMIF(${TXN}!${catRange}, A${a}, ${TXN}!${amtRange})`)
    set(BUDGET, row, 3, `=B${a}*0.8`)
    set(BUDGET, row, 4, `=B${a}*1.2`)
    set(BUDGET, row, 5, `=IF(C${a}>E${a},"OVER",IF(C${a}<D${a},"UNDER","OK"))`)
  })
  const totalRow = CATS.length + 1
  set(BUDGET, totalRow, 0, 'Total')
  set(BUDGET, totalRow, 1, `=SUM(B2:B${CATS.length + 1})`)
  set(BUDGET, totalRow, 2, `=SUM(C2:C${CATS.length + 1})`)

  // --- Model: cash, burn, runway --------------------------------------------
  const M = MODEL_CELLS
  const mset = (row: number, label: string, b: string) => {
    set(MODEL, row, 0, label)
    set(MODEL, row, 1, b)
  }
  mset(M.cash, 'Cash on hand', '1120')
  mset(M.payroll, 'Payroll', '24')
  mset(
    M.categorized,
    'Categorized spend',
    `=SUM(${BUDGET}!C2:C${CATS.length + 1})`,
  )
  mset(
    M.uncategorized,
    'Uncategorized',
    `=SUMIF(${TXN}!${catRange},"Uncategorized",${TXN}!${amtRange})`,
  )
  mset(
    M.burn,
    'Monthly burn',
    `=B${r1(M.payroll)}+B${r1(M.categorized)}+B${r1(M.uncategorized)}`,
  )
  mset(M.oneOff, 'Pulled-forward one-off', '0')
  mset(
    M.builtinRunway,
    'Built-in runway',
    `=ROUND(B${r1(M.cash)}/B${r1(M.burn)},1)`,
  )
  mset(
    M.trueRunway,
    'True runway',
    `=FN.TRUE_RUNWAY(B${r1(M.cash)},B${r1(M.burn)},B${r1(M.oneOff)})`,
  )
  // The approval gate IS a cell: TRUE only when every guardrail is green.
  mset(
    M.gate,
    'Approvals enabled',
    `=COUNTIF(${BUDGET}!F2:F${CATS.length + 1},"OK")=${CATS.length}`,
  )

  wb.applyPatches(P)

  // Display the numeric budget columns (B Anchor, C Actual, D Lower, E Upper)
  // as fixed one-decimal — otherwise `*0.8` / `*1.2` leak float noise.
  const NUM1 = '0.0'
  for (let i = 0; i < CATS.length; i++) {
    const row = i + 1
    for (const col of [1, 2, 3, 4]) wb.setFormat(ref(BUDGET, row, col), NUM1)
  }
  wb.setFormat(ref(BUDGET, totalRow, 1), NUM1)
  wb.setFormat(ref(BUDGET, totalRow, 2), NUM1)

  return wb
}

export const modelVal = (wb: Workbook, row: number) =>
  wb.getCell(ref(MODEL, row, 1))?.value ?? null
