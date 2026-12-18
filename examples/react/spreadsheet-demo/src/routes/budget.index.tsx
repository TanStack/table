import { useEffect, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { colToLetter, formatValue } from '@tanstack/spreadsheet-core'
import { useRevision } from '@tanstack/react-spreadsheet'
import { cellValueFacade } from '@tanstack/spreadsheet-store'
import {
  BUDGET,
  CATEGORY_NAMES,
  MODEL,
  MODEL_CELLS,
  TXN,
  modelVal,
  ref,
} from '../budget/model'
import { approveReallocation, pullForwardHardware } from '../budget/scenario'
import {
  auditLog,
  budgetWorkbook,
  recordAudit,
  resetBudget,
} from '../budget/store'
import { isError, isPendingValue } from '../seed'
import type { CellValue, Workbook } from '@tanstack/spreadsheet-core'

export const Route = createFileRoute('/budget/')({
  component: BudgetPageRoute,
})

function BudgetPageRoute() {
  const [wb, setWb] = useState<Workbook | null>(null)
  const [resetN, setResetN] = useState(0)
  useEffect(() => setWb(budgetWorkbook()), [])
  if (!wb) return <div className="muted">Loading budget…</div>
  return (
    <BudgetPage
      key={resetN}
      wb={wb}
      onReset={() => {
        setWb(resetBudget())
        setResetN((n) => n + 1)
      }}
    />
  )
}

const num = (v: CellValue): number => (typeof v === 'number' ? v : NaN)

/** One living workbook: spreadsheet + data on the left, the guardrail graph on the right (60/40). */
function BudgetPage({ wb, onReset }: { wb: Workbook; onReset: () => void }) {
  const rev = useRevision(wb)
  return (
    <div data-rev={rev} className="budget-layout">
      <div className="budget-main">
        <section className="budget-section">
          <h2 className="section-title">Dashboard</h2>
          <KpiRow wb={wb} onReset={onReset} />
        </section>

        <section className="budget-section">
          <h2 className="section-title">Spreadsheet</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            Every number here is live. The{' '}
            <b>underlined blue cells are editable raw inputs</b> (category
            anchors, transaction amounts, cash/payroll/one-off) — click one,
            type a value, press Enter, and watch the graph and runway react.
            Everything else (Actual, Lower, Upper, Total, burn, runway) is a{' '}
            <b>computed formula</b> and is read-only — hover to read its
            equation.
          </p>
          <SheetStack wb={wb} />
        </section>

        <section className="budget-section">
          <h2 className="section-title">Review queue</h2>
          <Review wb={wb} />
        </section>
      </div>

      <aside className="budget-aside">
        <section className="budget-section">
          <h2 className="section-title">Guardrails</h2>
          <BarsChart wb={wb} />
        </section>
      </aside>
    </div>
  )
}

/* ---------------- Dashboard ---------------- */

function readCats(wb: Workbook) {
  return CATEGORY_NAMES.map((name, i) => {
    const r = i + 1
    return {
      name,
      anchor: num(wb.getCell(ref(BUDGET, r, 1))?.value ?? null),
      actual: wb.getCell(ref(BUDGET, r, 2))?.value ?? null,
      lower: num(wb.getCell(ref(BUDGET, r, 3))?.value ?? null),
      upper: num(wb.getCell(ref(BUDGET, r, 4))?.value ?? null),
      status: wb.getCell(ref(BUDGET, r, 5))?.value ?? null,
    }
  })
}

/** KPIs + feed status (the "data", left column). */
function KpiRow({ wb, onReset }: { wb: Workbook; onReset: () => void }) {
  const classifying = readCats(wb).some((c) => isPendingValue(c.actual))
  const trueRunway = modelVal(wb, MODEL_CELLS.trueRunway)
  const builtinRunway = modelVal(wb, MODEL_CELLS.builtinRunway)
  const burn = modelVal(wb, MODEL_CELLS.burn)

  return (
    <>
      <div className="toolbar">
        <span
          className={`settle ${classifying ? 'busy' : 'idle'}`}
          style={{ marginLeft: 0 }}
        >
          {classifying ? 'classifying feed…' : 'settled'}
        </span>
        <button className="btn" onClick={onReset}>
          Reset feed
        </button>
      </div>

      <div className="kpis">
        <Kpi
          label="True runway (months)"
          value={formatValue(trueRunway)}
          highlight
          pending={isPendingValue(trueRunway)}
        />
        <Kpi
          label="Built-in runway"
          value={formatValue(builtinRunway)}
          pending={isPendingValue(builtinRunway)}
        />
        <Kpi
          label="Monthly burn ($k)"
          value={formatValue(burn)}
          pending={isPendingValue(burn)}
        />
      </div>
    </>
  )
}

/** Category spend vs guardrail band — the graph (right column). */
function BarsChart({ wb }: { wb: Workbook }) {
  const cats = readCats(wb)
  const scaleMax =
    Math.max(...cats.map((c) => (Number.isFinite(c.upper) ? c.upper : 0)), 1) *
    1.25

  return (
    <>
      <div className="muted" style={{ margin: '0 0 12px' }}>
        Category spend vs guardrail band (anchor ±20%):
      </div>
      <div className="bars">
        {cats.map((c) => {
          const actual = isPendingValue(c.actual) ? null : num(c.actual)
          const pct = (v: number) => `${Math.min(100, (v / scaleMax) * 100)}%`
          const status = String(c.status ?? '')
          return (
            <div key={c.name} className="bar-row">
              <span className="bar-name">{c.name}</span>
              <div className="bar-track">
                <div
                  className="bar-band"
                  style={{
                    left: pct(c.lower),
                    width: `calc(${pct(c.upper)} - ${pct(c.lower)})`,
                  }}
                />
                <div className="bar-anchor" style={{ left: pct(c.anchor) }} />
                {actual !== null && (
                  <div
                    className={`bar-fill ${status === 'OK' ? 'ok' : 'warn'}`}
                    style={{ width: pct(actual) }}
                  />
                )}
              </div>
              <span className={`bar-status ${status === 'OK' ? 'ok' : 'warn'}`}>
                {isPendingValue(c.actual)
                  ? '…'
                  : `${formatValue(c.actual)} · ${status}`}
              </span>
            </div>
          )
        })}
      </div>
    </>
  )
}

function Kpi({
  label,
  value,
  highlight,
  pending,
}: {
  label: string
  value: string
  highlight?: boolean
  pending?: boolean
}) {
  return (
    <div className={`kpi ${highlight ? 'hot' : ''}`}>
      <span className="kpi-value">{pending ? '…' : value}</span>
      <span className="kpi-label">{label}</span>
    </div>
  )
}

/* ---------------- Editable spreadsheet ---------------- */

const SHEETS = [
  { id: BUDGET, label: 'Budget', rows: 7, cols: 6 },
  { id: TXN, label: 'Transactions', rows: 10, cols: 5 },
  { id: MODEL, label: 'Model', rows: 9, cols: 2 },
]

function SheetStack({ wb }: { wb: Workbook }) {
  // key of the cell being edited: `${sheet}:${row}:${col}`
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')

  const display = (v: CellValue, fmt?: string) =>
    isPendingValue(v) ? '…' : formatValue(v, fmt)

  const commit = (sheet: string, row: number, col: number) => {
    wb.applyPatches(wb.setInput({ sheet, row, col }, draft))
    setEditing(null)
  }

  return (
    <div className="sheet-stack">
      {SHEETS.map((sheet) => (
        <div key={sheet.id}>
          <div className="sheet-caption">{sheet.label}</div>
          <div className="grid-wrap">
            <table className="grid">
              <thead>
                <tr>
                  <th className="corner" />
                  {Array.from({ length: sheet.cols }, (_, c) => (
                    <th key={c}>{colToLetter(c)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: sheet.rows }, (_, r) => (
                  <tr key={r}>
                    <th className="gutter">{r + 1}</th>
                    {Array.from({ length: sheet.cols }, (_, c) => {
                      const cl = wb.getCell({ sheet: sheet.id, row: r, col: c })
                      const v = cl?.value ?? null
                      const fmt = wb.getFormat({
                        sheet: sheet.id,
                        row: r,
                        col: c,
                      })
                      const isFormula = cl?.kind === 'formula'
                      // A number that isn't computed by a formula is a raw input: editable.
                      const editable = !isFormula && typeof v === 'number'
                      const key = `${sheet.id}:${r}:${c}`
                      if (editing === key) {
                        return (
                          <td key={c} className="cell num editing">
                            <input
                              className="editor"
                              autoFocus
                              size={1}
                              value={draft}
                              onChange={(e) => setDraft(e.target.value)}
                              onBlur={() => commit(sheet.id, r, c)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commit(sheet.id, r, c)
                                else if (e.key === 'Escape') setEditing(null)
                              }}
                            />
                          </td>
                        )
                      }
                      return (
                        <td
                          key={c}
                          className={[
                            'cell',
                            typeof v === 'number' ? 'num' : '',
                            isError(v) ? 'err' : '',
                            isPendingValue(v) ? 'pending' : '',
                            isFormula ? 'formula' : '',
                            editable ? 'editable' : '',
                          ].join(' ')}
                          title={
                            isFormula
                              ? cl?.input
                              : editable
                                ? 'Click to edit'
                                : undefined
                          }
                          onClick={
                            editable
                              ? () => {
                                  setDraft(cl?.input ?? String(v))
                                  setEditing(key)
                                }
                              : undefined
                          }
                        >
                          {display(v, fmt)}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  )
}

/* ---------------- Review queue ---------------- */

/** Rewrite the guardrail band formulas to a tighter/looser percentage. */
function setBands(wb: Workbook, pct: number) {
  const lo = (1 - pct).toFixed(2)
  const hi = (1 + pct).toFixed(2)
  const patches = []
  for (let i = 0; i < 5; i++) {
    const r = i + 1
    const a = r + 1
    patches.push(...wb.setInput(ref(BUDGET, r, 3), `=B${a}*${lo}`))
    patches.push(...wb.setInput(ref(BUDGET, r, 4), `=B${a}*${hi}`))
  }
  wb.applyPatches(patches)
}

function Review({ wb }: { wb: Workbook }) {
  const [applied, setApplied] = useState(false)

  const realloc = pullForwardHardware(wb)
  const gate = cellValueFacade(wb, ref(MODEL, MODEL_CELLS.gate, 1)) // the gate IS a cell
  const gateOpen = gate.get() === true
  const log = auditLog()

  const approve = () => {
    const entry = approveReallocation(wb, realloc, 'CFO')
    recordAudit(entry)
    setApplied(true)
  }

  return (
    <>
      {/* --- staged reallocation diff --- */}
      <div className="panel">
        <div className="panel-row">
          <b>{realloc.label}</b>
          <span className="muted">{realloc.rationale}</span>
        </div>
        <table className="catalog">
          <thead>
            <tr>
              <th>Cell</th>
              <th>What</th>
              <th>Before</th>
              <th>After</th>
            </tr>
          </thead>
          <tbody>
            {realloc.diff.map((d) => (
              <tr key={d.a1}>
                <td className="mono small">{d.a1}</td>
                <td>{d.label}</td>
                <td className="mono">{d.before || '(blank)'}</td>
                <td className="mono">{d.after}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="panel-row">
          <span className="muted">
            Runway {formatValue(modelVal(wb, MODEL_CELLS.trueRunway))} months →
            preview after approval.
          </span>
          <button
            className="btn primary"
            onClick={approve}
            disabled={!gateOpen || applied}
          >
            {applied ? 'Approved ✓' : 'Approve & apply'}
          </button>
        </div>
      </div>

      {/* --- state-manager proof: the button's enabled state IS a cell --- */}
      <div className="panel">
        <div className="panel-row">
          <b>Approval gate</b>
          <span className={`chip ${gateOpen ? 'sync' : 'async'}`}>
            model!B9 = {formatValue(gate.get())}
          </span>
        </div>
        <div className="muted">
          The Approve button is enabled by a <b>cell</b> (
          <code>=COUNTIF(budget!F2:F6,"OK")=5</code>), read through a §6.1 Store
          facade. Change the guardrail equation and the button's behaviour
          changes — no code edited.
        </div>
        <div className="toolbar">
          <button className="btn" onClick={() => setBands(wb, 0.05)}>
            Tighten bands to ±5%
          </button>
          <button className="btn" onClick={() => setBands(wb, 0.2)}>
            Restore ±20%
          </button>
        </div>
      </div>

      {/* --- audit trail --- */}
      <div className="muted" style={{ margin: '18px 0 8px' }}>
        Audit trail
      </div>
      {log.length === 0 && <div className="muted">(no approvals yet)</div>}
      {log.map((e, i) => (
        <div key={i} className="fn-card">
          <div className="fn-head">
            <span>
              <b>{e.label}</b> — approved by {e.approver}
            </span>
            <span className="chip custom">
              runway {formatValue(e.runwayBefore)} →{' '}
              {formatValue(e.runwayAfter)}
            </span>
          </div>
          <pre className="fn-src">
            {e.diff
              .map((d) => `${d.a1}: ${d.before || '∅'} → ${d.after}`)
              .join('\n')}
            {'\n'}functions:{' '}
            {e.functions.map((f) => `${f.name}@${f.version}`).join(', ')}
          </pre>
        </div>
      ))}
    </>
  )
}
