/**
 * A single budget workbook shared across the `/budget*` routes (the dashboard,
 * the spreadsheet, and the review queue are three renderings of one living
 * workbook). Built lazily on the client so SSR never fires the classifier.
 */

import { buildBudgetWorkbook } from './model'
import type { Workbook } from '@tanstack/spreadsheet-core'
import type { AuditEntry } from './scenario'

let wb: Workbook | null = null
let audit: Array<AuditEntry> = []

export function budgetWorkbook(): Workbook {
  if (!wb) wb = buildBudgetWorkbook({ latency: 500 })
  return wb
}

export function resetBudget(): Workbook {
  wb = buildBudgetWorkbook({ latency: 500 })
  audit = []
  return wb
}

export function auditLog(): Array<AuditEntry> {
  return audit
}

export function recordAudit(entry: AuditEntry): void {
  audit = [entry, ...audit]
}

export function reallocationApplied(): boolean {
  return audit.length > 0
}
