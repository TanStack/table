import {
  decisionPack,
  mockDecisionModel,
  restPack,
} from '@tanstack/spreadsheet-packs'
import type { DecisionRule } from '@tanstack/spreadsheet-packs'

/** The budget classifier — a deterministic "System One" model (mocked). */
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
    match: /contractor|invoice|consult/i,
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

export const CATEGORIES = 'Cloud,Software,Contractors,Travel,Marketing'

/** Shared model (client registers the pack descriptors; server runs the port). */
export const decisionModel = mockDecisionModel({
  id: 'mock-jev',
  version: '2026.11',
  rules: RULES,
  fallback: { choice: 'Uncategorized', confidence: 0.42 },
})

/** The `JEV.*` and `REST.*` packs — descriptors registered per-workbook. */
export const jevPack = decisionPack(decisionModel)
export const restDataPack = restPack({ version: '1' })

/** A canned "REST endpoint" the server port serves (deterministic, offline). */
export const CANNED_ENDPOINTS: Record<string, unknown> = {
  'https://rates.demo/runway': { months: 11.2, asOf: '2026-11-01' },
}
