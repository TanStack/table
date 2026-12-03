/**
 * M15 — the `/agent` demo (Extension Spec v0.3 §12), live TanStack AI Code Mode.
 *
 * Shared constants for the agent's workbook tools + the deterministic test. The
 * *live* agent builds the sheet itself (see `routes/api.agent.ts` system prompt);
 * these constants fix the layout the prompt asks for, so the KPIs, the verify
 * checks, and the runway formula know where to look.
 */

import { createWorkbook } from '@tanstack/spreadsheet-core'
import type { Workbook } from '@tanstack/spreadsheet-core'
import type { CellValue, Ref } from '@tanstack/spreadsheet-core'
import type { CodeFunctionSpec, Example } from '@tanstack/spreadsheet-codemode'

export const AGENT_SHEET = 's1'
export const ref = (row: number, col: number): Ref => ({
  sheet: AGENT_SHEET,
  row,
  col,
})

/** The grid the UI renders (the tracker + runway block fit inside). */
export const AGENT_ROWS = 13
export const AGENT_COLS = 6

/** The category anchors/actuals the prompt asks the agent to enter (all land green). */
export const CATS = [
  { name: 'Cloud', anchor: 20, actual: 21 },
  { name: 'Software', anchor: 8, actual: 8 },
  { name: 'Contractors', anchor: 30, actual: 28 },
  { name: 'Travel', anchor: 5, actual: 4 },
  { name: 'Marketing', anchor: 12, actual: 10 },
]
export const ANCHOR_TOTAL = CATS.reduce((s, c) => s + c.anchor, 0) // 75

// Fixed layout the system prompt enforces (0-based rows).
const FIRST_CAT_ROW = 1
const TOTAL_ROW = 6 // A1 row 7
const CASH_ROW = 8 // A1 row 9
const BURN_ROW = 9 // A1 row 10
const ONEOFF_ROW = 10 // A1 row 11
const BUILTIN_RUNWAY_ROW = 11 // A1 row 12
export const TRUE_RUNWAY_ROW = 12 // A1 row 13

/** Cell refs the UI reads back / patches. */
export const CELLS = {
  firstAnchor: ref(FIRST_CAT_ROW, 1), // B2
  anchorTotal: ref(TOTAL_ROW, 1), // B7
  builtinRunway: ref(BUILTIN_RUNWAY_ROW, 1), // B12
  trueRunway: ref(TRUE_RUNWAY_ROW, 1), // B13
  trueRunwayLabel: ref(TRUE_RUNWAY_ROW, 0), // A13
}

/** Act-1 self-verification checks (run through `buildAndVerify`, which also scans errors). */
export function agentChecks(
  wb: Workbook,
): Array<{ label: string; ok: boolean }> {
  const anchorTotal = wb.getCell(CELLS.anchorTotal)?.value
  const builtin = wb.getCell(CELLS.builtinRunway)?.value
  const statuses = CATS.map(
    (_, i) => wb.getCell(ref(FIRST_CAT_ROW + i, 5))?.value,
  )
  const allStatuses = statuses.every(
    (s) => s === 'OK' || s === 'OVER' || s === 'UNDER',
  )
  return [
    {
      label: `Anchor total ties out (= ${ANCHOR_TOTAL})`,
      ok: anchorTotal === ANCHOR_TOTAL,
    },
    { label: 'Every category has an OK/OVER/UNDER status', ok: allStatuses },
    { label: 'Built-in runway computes (= 11.2)', ok: builtin === 11.2 },
  ]
}

// --- Act 2: the Code Mode function the agent authors -----------------------------

/** The CFO's definition: runway excluding one-off hardware spikes from burn. */
export const TRUE_RUNWAY_SPEC: CodeFunctionSpec = {
  name: 'FN.TRUE_RUNWAY',
  args: [{ name: 'burn' }, { name: 'cash' }, { name: 'oneOff' }],
  returns: 'number',
  description:
    'Months of runway, excluding a one-off hardware spike from burn.',
  source: 'return Math.round((cash / (burn - oneOff)) * 10) / 10',
}

/** Supplied examples — registration is blocked until all of these pass. */
export const TRUE_RUNWAY_EXAMPLES: Array<Example> = [
  { args: [100, 1120, 0], expected: 11.2 },
  { args: [120, 1500, 20], expected: 15 },
]

/** The formula wired into the runway cell after approval (burn B10, cash B9, oneOff B11). */
export const RUNWAY_FORMULA = '=FN.TRUE_RUNWAY(B10,B9,B11)'

/** A fresh, empty workbook with the sheet added. Pure — SSR-safe. */
export function freshWorkbook(): Workbook {
  const wb = createWorkbook()
  wb.addSheet(AGENT_SHEET)
  return wb
}

/** 'B12' → { sheet, row, col } (0-based row/col). Used by the set_cells tool. */
export function a1ToRef(a1: string): Ref {
  const m = /^([A-Za-z]+)(\d+)$/.exec(a1.trim())
  if (!m) throw new Error(`Bad A1 reference: ${a1}`)
  const letters = m[1].toUpperCase()
  let col = 0
  for (const ch of letters) col = col * 26 + (ch.charCodeAt(0) - 64)
  return ref(Number(m[2]) - 1, col - 1)
}

export const cellValue = (wb: Workbook, r: Ref): CellValue =>
  wb.getCell(r)?.value ?? null
