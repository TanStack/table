/**
 * M10 — decision-model pack (§4.1). Acceptance: a mock decision pack classifies
 * a filled-down column end-to-end with confidence thresholding; batching is
 * verified by call counts; the model/pack version participates in the cache key.
 */

import { describe, expect, it } from 'vitest'
import { Workbook } from '@tanstack/spreadsheet-core'
import {
  composeAsyncPort,
  decisionPack,
  decisionPort,
  mockDecisionModel,
  namespacedPort,
} from '../src/index'
import type { CellValue, Ref } from '@tanstack/spreadsheet-core'
import type { DecisionRule } from '../src/index'

const RULES: Array<DecisionRule> = [
  { match: /aws|cloud/i, choice: 'Cloud', confidence: 0.96 },
  { match: /figma|slack|saas/i, choice: 'Software', confidence: 0.91 },
  { match: /contractor|invoice/i, choice: 'Contractors', confidence: 0.87 },
]
const LABELS = 'Cloud,Software,Contractors'
const TXNS = [
  'AWS cloud bill',
  'Figma subscription',
  'Contractor invoice',
  'Mystery charge 9',
]

const ref = (row: number, col: number): Ref => ({ sheet: 's1', row, col })
const val = (w: Workbook, r: number, c: number): CellValue =>
  w.getCell(ref(r, c))?.value ?? null

function makeWorkbook(onBatch?: (name: string, size: number) => void) {
  const model = mockDecisionModel({
    id: 'mock-jev',
    version: '1',
    rules: RULES,
  })
  const port = composeAsyncPort([
    namespacedPort('JEV', decisionPort(model, { onBatch })),
  ])
  const w = new Workbook({ packs: [decisionPack(model)], asyncPort: port })
  w.addSheet('s1')
  const patches = TXNS.flatMap((t, i) => w.setInput(ref(i, 0), t))
  for (let i = 0; i < TXNS.length; i++) {
    const n = i + 1
    patches.push(...w.setInput(ref(i, 1), `=JEV.CHOICE(A${n},"${LABELS}")`))
    patches.push(...w.setInput(ref(i, 2), `=JEV.CONFIDENCE(A${n},"${LABELS}")`))
    patches.push(...w.setInput(ref(i, 3), `=IF(C${n}<0.6,"REVIEW",B${n})`))
  }
  w.applyPatches(patches)
  return w
}

describe('M10 decision pack', () => {
  it('classifies a filled-down column with confidence thresholding', async () => {
    const w = makeWorkbook()
    await w.settle()

    // category column
    expect(val(w, 0, 1)).toBe('Cloud')
    expect(val(w, 1, 1)).toBe('Software')
    expect(val(w, 2, 1)).toBe('Contractors')
    expect(val(w, 3, 1)).toBe('Uncategorized') // no rule matched

    // confidence column
    expect(val(w, 0, 2)).toBeCloseTo(0.96)
    expect(val(w, 3, 2)).toBeCloseTo(0.42) // fallback confidence

    // status column: low-confidence row flags itself by ordinary formula
    expect(val(w, 0, 3)).toBe('Cloud')
    expect(val(w, 3, 3)).toBe('REVIEW')
  })

  it('batches: one round trip per function across the whole column', async () => {
    const batches: Array<{ name: string; size: number }> = []
    const w = makeWorkbook((name, size) => batches.push({ name, size }))
    await w.settle()

    // Exactly two batches — JEV.CHOICE and JEV.CONFIDENCE — each with 4 requests.
    expect(batches).toHaveLength(2)
    expect(batches.every((b) => b.size === 4)).toBe(true)
    const names = batches.map((b) => b.name).sort()
    expect(names).toEqual(['JEV.CHOICE', 'JEV.CONFIDENCE'])
  })

  it('folds the model version into the call key — a model upgrade refires', async () => {
    const w1 = makeWorkbook()
    await w1.settle()
    expect(val(w1, 0, 1)).toBe('Cloud')
    const saved = w1.exportAsyncCache()

    // v2 model: identical inputs + labels (so only the VERSION differs in the
    // call key), but a different decision for the same transaction.
    const modelV2 = mockDecisionModel({
      id: 'mock-jev',
      version: '2',
      rules: [{ match: /aws|cloud/i, choice: 'Software', confidence: 0.99 }],
    })
    let v2Calls = 0
    const port2 = composeAsyncPort([
      namespacedPort(
        'JEV',
        decisionPort(modelV2, { onBatch: () => v2Calls++ }),
      ),
    ])
    const w2 = new Workbook({
      packs: [decisionPack(modelV2)],
      asyncPort: port2,
      asyncCache: saved, // seeded with v1 results
    })
    w2.addSheet('s1')
    w2.applyPatches([
      ...w2.setInput(ref(0, 0), 'AWS cloud bill'),
      ...w2.setInput(ref(0, 1), `=JEV.CHOICE(A1,"${LABELS}")`),
    ])
    await w2.settle()

    // The v1 cache entry was NOT reused (different version → different key).
    expect(v2Calls).toBeGreaterThan(0)
    expect(val(w2, 0, 1)).toBe('Software')
  })

  it('JEV.CHOICE over a label range matches the comma-separated form', async () => {
    const model = mockDecisionModel({
      id: 'mock-jev',
      version: '1',
      rules: RULES,
    })
    const port = composeAsyncPort([namespacedPort('JEV', decisionPort(model))])
    const w = new Workbook({ packs: [decisionPack(model)], asyncPort: port })
    w.addSheet('s1')
    w.applyPatches([
      ...w.setInput(ref(0, 0), 'AWS cloud bill'),
      // labels as a range E1:E3
      ...w.setInput(ref(0, 4), 'Cloud'),
      ...w.setInput(ref(1, 4), 'Software'),
      ...w.setInput(ref(2, 4), 'Contractors'),
      ...w.setInput(ref(0, 1), `=JEV.CHOICE(A1,"${LABELS}")`), // CSV form
      ...w.setInput(ref(0, 2), '=JEV.CHOICE(A1,E1:E3)'), // range form
    ])
    await w.settle()
    expect(val(w, 0, 2)).toBe('Cloud')
    expect(val(w, 0, 2)).toBe(val(w, 0, 1))
  })
})
