/**
 * M15 — the live `/agent` demo (§12). The agent itself is non-deterministic, so
 * these tests exercise the deterministic machinery it drives: the fixed layout
 * the system prompt pins, the verify checks, and the Code Mode author → gate →
 * register → wire flow (via the real `@tanstack/spreadsheet-codemode` API).
 */

import { describe, expect, it } from 'vitest'
import {
  approveAndRegister,
  exportCodeFunctions,
  stageFunction,
} from '@tanstack/spreadsheet-codemode'
import {
  ANCHOR_TOTAL,
  CATS,
  CELLS,
  RUNWAY_FORMULA,
  TRUE_RUNWAY_EXAMPLES,
  TRUE_RUNWAY_SPEC,
  a1ToRef,
  agentChecks,
  freshWorkbook,
} from '../src/agent/model'
import type { Workbook } from '@tanstack/spreadsheet-core'

/** What the agent's generated code is expected to do (set_cells with the pinned layout). */
function buildTracker(wb: Workbook) {
  const cells: Array<[string, string]> = [
    ['A1', 'Category'],
    ['B1', 'Anchor'],
    ['C1', 'Actual'],
    ['D1', 'Lower'],
    ['E1', 'Upper'],
    ['F1', 'Status'],
  ]
  CATS.forEach((c, i) => {
    const r = i + 2
    cells.push(
      [`A${r}`, c.name],
      [`B${r}`, String(c.anchor)],
      [`C${r}`, String(c.actual)],
    )
    cells.push([`D${r}`, `=B${r}*0.8`], [`E${r}`, `=B${r}*1.2`])
    cells.push([
      `F${r}`,
      `=IF(C${r}>E${r},"OVER",IF(C${r}<D${r},"UNDER","OK"))`,
    ])
  })
  cells.push(['A7', 'Total'], ['B7', '=SUM(B2:B6)'], ['C7', '=SUM(C2:C6)'])
  cells.push(['A9', 'Cash on hand'], ['B9', '1120'])
  cells.push(['A10', 'Monthly burn'], ['B10', '100'])
  cells.push(['A11', 'One-off spike'], ['B11', '20'])
  cells.push(['A12', 'Built-in runway'], ['B12', '=ROUND(B9/B10,1)'])
  for (const [a1, input] of cells)
    wb.applyPatches(wb.setInput(a1ToRef(a1), input))
}

describe('M15 live agent — deterministic machinery', () => {
  it('a1ToRef parses A1 addresses', () => {
    expect(a1ToRef('A1')).toEqual({ sheet: 's1', row: 0, col: 0 })
    expect(a1ToRef('B12')).toEqual({ sheet: 's1', row: 11, col: 1 })
    expect(a1ToRef('F6')).toEqual({ sheet: 's1', row: 5, col: 5 })
  })

  it('the pinned layout ties out and passes the verify checks', () => {
    const wb = freshWorkbook()
    buildTracker(wb)
    expect(wb.getCell(CELLS.anchorTotal)?.value).toBe(ANCHOR_TOTAL) // 75
    expect(wb.getCell(CELLS.builtinRunway)?.value).toBe(11.2)
    expect(agentChecks(wb).filter((c) => !c.ok)).toEqual([])
    // band + status are real formulas
    expect(wb.getCell(a1ToRef('D2'))?.kind).toBe('formula')
    expect(wb.getCell(a1ToRef('F2'))?.value).toBe('OK')
  })

  it('editing an anchor recalcs band, status, and total', () => {
    const wb = freshWorkbook()
    buildTracker(wb)
    wb.applyPatches(wb.setInput(CELLS.firstAnchor, '40'))
    expect(wb.getCell(a1ToRef('E2'))?.value).toBe(48) // 40 * 1.2
    expect(wb.getCell(a1ToRef('F2'))?.value).toBe('UNDER') // actual 21 < lower 32
    expect(wb.getCell(CELLS.anchorTotal)?.value).toBe(ANCHOR_TOTAL + 20) // 95
  })

  it('blocks registration until the supplied examples pass', () => {
    const wb = freshWorkbook()
    const failing = stageFunction(
      { ...TRUE_RUNWAY_SPEC, source: 'return 0' },
      TRUE_RUNWAY_EXAMPLES,
    )
    expect(failing.passed).toBe(false)
    expect(() => approveAndRegister(wb, failing)).toThrow()
  })

  it('authors, registers, and wires FN.TRUE_RUNWAY to value 14', () => {
    const wb = freshWorkbook()
    buildTracker(wb)
    const staged = stageFunction(TRUE_RUNWAY_SPEC, TRUE_RUNWAY_EXAMPLES)
    expect(staged.passed).toBe(true)
    approveAndRegister(wb, staged)

    const entry = wb.functionCatalog().find((f) => f.name === 'FN.TRUE_RUNWAY')
    expect(entry?.origin).toBe('code-mode')
    const record = exportCodeFunctions(wb).find(
      (f) => f.name === 'FN.TRUE_RUNWAY',
    )
    expect(record?.version).toBe(staged.compiled.version)

    wb.applyPatches(wb.setInput(CELLS.trueRunway, RUNWAY_FORMULA))
    expect(wb.getCell(CELLS.trueRunway)?.input).toBe(RUNWAY_FORMULA)
    expect(wb.getCell(CELLS.trueRunway)?.value).toBe(14) // 1120 / (100 - 20)
  })
})
