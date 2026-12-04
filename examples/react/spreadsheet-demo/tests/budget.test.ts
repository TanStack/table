/**
 * M14 — the Fluid Budget capstone (§8). The verification script reconciles; the
 * async classification fills; guardrails are formulas; the reallocation lands as
 * a staged diff that moves the runway while guardrails stay green.
 */

import { describe, expect, it } from 'vitest'
import {
  BUDGET,
  MODEL_CELLS,
  buildBudgetWorkbook,
  modelVal,
  ref,
} from '../src/budget/model'
import { verifyBudget } from '../src/budget/verify'
import {
  approveReallocation,
  pullForwardHardware,
} from '../src/budget/scenario'

describe('M14 Fluid Budget', () => {
  it('verification reconciles end-to-end (numbers tie out)', async () => {
    const wb = buildBudgetWorkbook()
    const report = await verifyBudget(wb)
    expect(report.checks.filter((c) => !c.ok)).toEqual([]) // every check passes
    expect(report.ok).toBe(true)
    expect(report.errorCount).toBe(0)
  })

  it('actuals are pending until the async classification settles', async () => {
    const wb = buildBudgetWorkbook()
    // before settle, a SUMIF over the pending category column is itself pending
    const cloudActual = wb.getCell(ref(BUDGET, 1, 2))?.value
    expect(
      cloudActual !== null &&
        typeof cloudActual === 'object' &&
        cloudActual.kind === 'pending',
    ).toBe(true)

    await wb.settle()
    expect(wb.getCell(ref(BUDGET, 1, 2))?.value).toBe(21) // Cloud: 18 + 3
  })

  it('the reallocation moves runway 11.2 → 10.7 with guardrails still green', async () => {
    const wb = buildBudgetWorkbook()
    await wb.settle()
    expect(modelVal(wb, MODEL_CELLS.trueRunway)).toBe(11.2)

    const realloc = pullForwardHardware(wb)
    expect(realloc.diff).toHaveLength(2)
    const audit = approveReallocation(wb, realloc, 'CFO')

    expect(audit.runwayBefore).toBe(11.2)
    expect(audit.runwayAfter).toBe(10.7)
    expect(
      audit.functions.some((f) => f.name === 'FN.TRUE_RUNWAY' && f.version),
    ).toBe(true)

    // Marketing guardrail stays green after the anchor trim (12 → 10, actual 10)
    expect(wb.getCell(ref(BUDGET, 5, 5))?.value).toBe('OK')
  })
})
