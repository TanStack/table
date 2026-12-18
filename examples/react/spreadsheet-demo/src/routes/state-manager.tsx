import { useMemo, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import {
  colToLetter,
  createWorkbook,
  formatValue,
} from '@tanstack/spreadsheet-core'
import { isError } from '../seed'
import type { CellValue, Ref, Workbook } from '@tanstack/spreadsheet-core'

export const Route = createFileRoute('/state-manager')({
  component: StateManager,
})

const SHEET = 'trip'

// The whole demo is driven by this one declarative sheet spec. Inputs live in
// column B rows 2–8; the form writes them. Formulas live in column B rows
// 11–15; they read the inputs and each other. Nothing in React computes a
// total — the workbook is the single source of truth, and the form is just an
// editor for a handful of its cells.

interface InputSpec {
  key: string
  row: number // 0-based; A1 row is row + 1
  label: string
  value: number
  prefix?: string
  unit?: string
  min?: number
  step?: number
  fmt?: string
}

interface OutputSpec {
  row: number
  label: string
  formula: string
  hero?: boolean
}

const INPUTS: Array<InputSpec> = [
  {
    key: 'distance',
    row: 1,
    label: 'Round-trip distance',
    value: 900,
    unit: 'mi',
    min: 0,
    step: 10,
  },
  {
    key: 'mpg',
    row: 2,
    label: 'Fuel efficiency',
    value: 28,
    unit: 'mpg',
    min: 1,
    step: 1,
  },
  {
    key: 'gas',
    row: 3,
    label: 'Gas price',
    value: 3.85,
    prefix: '$',
    unit: '/gal',
    min: 0,
    step: 0.05,
    fmt: '$0.00',
  },
  { key: 'travelers', row: 4, label: 'Travelers', value: 4, min: 1, step: 1 },
  { key: 'nights', row: 5, label: 'Nights away', value: 3, min: 0, step: 1 },
  {
    key: 'lodging',
    row: 6,
    label: 'Lodging',
    value: 140,
    prefix: '$',
    unit: '/night',
    min: 0,
    step: 5,
    fmt: '$#,##0',
  },
  {
    key: 'food',
    row: 7,
    label: 'Food',
    value: 35,
    prefix: '$',
    unit: '/person·day',
    min: 0,
    step: 5,
    fmt: '$#,##0',
  },
]

const OUTPUTS: Array<OutputSpec> = [
  // gallons = distance / mpg, then × price per gallon
  { row: 10, label: 'Fuel', formula: '=ROUND(B2/B3*B4,2)' },
  // nights × nightly rate
  { row: 11, label: 'Lodging', formula: '=B6*B7' },
  // per-person-per-day × travelers × days (days = nights + 1)
  { row: 12, label: 'Food', formula: '=B8*B5*(B6+1)' },
  { row: 13, label: 'Trip total', formula: '=SUM(B11:B13)', hero: true },
  { row: 14, label: 'Per person', formula: '=ROUND(B14/B5,2)', hero: true },
]

const MONEY = '$#,##0.00'
const INPUT_ROW = new Set(INPUTS.map((i) => i.row))
const OUTPUT_ROW = new Set(OUTPUTS.map((o) => o.row))
const ROWS = 15
const COLS = 2

type Values = Record<string, string>
const DEFAULTS: Values = Object.fromEntries(
  INPUTS.map((i) => [i.key, String(i.value)]),
)

const ref = (row: number, col: number): Ref => ({ sheet: SHEET, row, col })

/**
 * Build the trip workbook from the current form values. Pure: the form holds
 * raw text, this folds it into cells, and every derived number falls out of the
 * engine. Rebuilding on each edit keeps the data flow one-directional — React
 * never owns a computed value, it only renders what the sheet reports.
 */
function buildWorkbook(values: Values): Workbook {
  const wb = createWorkbook()
  wb.addSheet(SHEET)

  const edits: Array<{ ref: Ref; input: string }> = [
    { ref: ref(0, 0), input: 'TRIP INPUTS' },
    { ref: ref(9, 0), input: 'COMPUTED' },
  ]
  for (const i of INPUTS) {
    edits.push({ ref: ref(i.row, 0), input: i.label })
    // Empty field → 0 so a mid-edit blank never produces a parse error.
    edits.push({
      ref: ref(i.row, 1),
      input: values[i.key] === '' ? '0' : values[i.key],
    })
  }
  for (const o of OUTPUTS) {
    edits.push({ ref: ref(o.row, 0), input: o.label })
    edits.push({ ref: ref(o.row, 1), input: o.formula })
  }
  wb.setMany(edits)

  for (const i of INPUTS) if (i.fmt) wb.setFormat(ref(i.row, 1), i.fmt)
  for (const o of OUTPUTS) wb.setFormat(ref(o.row, 1), MONEY)
  return wb
}

function StateManager() {
  const [values, setValues] = useState<Values>(DEFAULTS)
  const [focused, setFocused] = useState<string | null>(null)
  const [showFormulas, setShowFormulas] = useState(false)

  // The sheet is derived state: inputs in → recompute → values out.
  const wb = useMemo(() => buildWorkbook(values), [values])

  const cellValue = (row: number): CellValue =>
    wb.getCell(ref(row, 1))?.value ?? null
  const display = (row: number): string =>
    formatValue(cellValue(row), wb.getFormat(ref(row, 1)))

  const focusedRow =
    focused != null ? INPUTS.find((i) => i.key === focused)?.row : undefined

  const breakdown = OUTPUTS.filter((o) => !o.hero)
  const total = OUTPUTS.find((o) => o.label === 'Trip total')!
  const perPerson = OUTPUTS.find((o) => o.label === 'Per person')!

  return (
    <div className="page">
      <header className="page-head">
        <h1>Spreadsheet as state manager</h1>
        <p>
          A plain form on the left; a headless workbook in the middle; computed
          results on the right. The form only ever writes the input cells —
          every number on the right is read straight back out of the sheet, so
          the spreadsheet <em>is</em> the application state. The live preview is
          read-only: you can see the cells and their formulae, but you drive it
          through the form.
        </p>
      </header>

      <div className="ssm-layout">
        {/* ---- inputs: the form ---- */}
        <form className="ssm-form" onSubmit={(e) => e.preventDefault()}>
          <div className="ssm-section">Trip inputs</div>
          {INPUTS.map((i) => (
            <label
              key={i.key}
              className={`ssm-field ${focused === i.key ? 'active' : ''}`}
            >
              <span className="ssm-field-label">
                {i.label}
                <span className="ssm-ref">B{i.row + 1}</span>
              </span>
              <span className="ssm-input">
                {i.prefix && <span className="ssm-affix">{i.prefix}</span>}
                <input
                  type="number"
                  value={values[i.key]}
                  min={i.min}
                  step={i.step}
                  onFocus={() => setFocused(i.key)}
                  onBlur={() => setFocused(null)}
                  onChange={(e) =>
                    setValues((v) => ({ ...v, [i.key]: e.target.value }))
                  }
                />
                {i.unit && <span className="ssm-affix unit">{i.unit}</span>}
              </span>
            </label>
          ))}
          <button
            type="button"
            className="btn"
            onClick={() => setValues(DEFAULTS)}
          >
            Reset
          </button>
        </form>

        {/* ---- outputs: read back out of the sheet ---- */}
        <div className="ssm-results">
          <div className="ssm-section">Computed</div>
          <div className="ssm-receipt">
            {breakdown.map((o) => (
              <div key={o.label} className="ssm-line">
                <span className="ssm-line-label">{o.label}</span>
                <span className="ssm-line-val">{display(o.row)}</span>
              </div>
            ))}
            <div className="ssm-line total">
              <span className="ssm-line-label">{total.label}</span>
              <span
                className={`ssm-line-val ${isError(cellValue(total.row)) ? 'err' : ''}`}
              >
                {display(total.row)}
              </span>
            </div>
          </div>
          <div className="ssm-hero">
            <span className="ssm-hero-label">{perPerson.label}</span>
            <span
              className={`ssm-hero-val ${isError(cellValue(perPerson.row)) ? 'err' : ''}`}
            >
              {display(perPerson.row)}
            </span>
            <span className="ssm-hero-note">
              <code>{perPerson.formula}</code>
            </span>
          </div>
        </div>
      </div>

      {/* ---- the live, read-only sheet ---- */}
      <div className="query" style={{ marginTop: 24 }}>
        <div className="query-title ssm-preview-head">
          <span>
            Live preview — <code>workbook.getCell(ref)</code>. Read-only: inputs
            are filled by the form, formulae recompute on every edit.
          </span>
          <label className="switch">
            <input
              type="checkbox"
              checked={showFormulas}
              onChange={(e) => setShowFormulas(e.target.checked)}
            />
            Show formulae
          </label>
        </div>

        <div
          className="grid-wrap"
          style={{ borderRadius: 8, borderTop: '1px solid var(--line-strong)' }}
        >
          <table className="grid ssm-grid">
            <thead>
              <tr>
                <th className="corner" />
                {Array.from({ length: COLS }, (_, c) => (
                  <th key={c}>{colToLetter(c)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: ROWS }, (_, row) => {
                const isInput = INPUT_ROW.has(row)
                const isOutput = OUTPUT_ROW.has(row)
                const header = row === 0 || row === 9
                const v = cellValue(row)
                const cell = wb.getCell(ref(row, 1))
                const text =
                  showFormulas && cell?.kind === 'formula'
                    ? cell.input
                    : display(row)
                return (
                  <tr key={row}>
                    <th className="gutter">{row + 1}</th>
                    <td
                      className={`cell ssm-label ${header ? 'ssm-head' : ''}`}
                    >
                      {wb.getCell(ref(row, 0))?.value as string}
                    </td>
                    <td
                      className={[
                        'cell',
                        typeof v === 'number' ? 'num' : '',
                        isError(v) ? 'err' : '',
                        isInput ? 'ssm-in' : '',
                        isOutput ? 'formula' : '',
                        focusedRow === row ? 'selected' : '',
                      ].join(' ')}
                      title={cell?.kind === 'formula' ? cell.input : undefined}
                    >
                      {text}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
