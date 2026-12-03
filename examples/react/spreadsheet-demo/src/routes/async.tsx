import { useEffect, useRef, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { createWorkbook, formatValue } from '@tanstack/spreadsheet-core'
import type { Workbook } from '@tanstack/spreadsheet-core'
import { useRevision } from '@tanstack/react-spreadsheet'
import { CATEGORIES, jevPack, restDataPack } from '../model'
import { serverAsyncPort } from '../decide'
import { isError, isPendingValue } from '../seed'
import type { CellValue } from '@tanstack/spreadsheet-core'

export const Route = createFileRoute('/async')({
  component: AsyncLab,
})

const SHEET = 'txns'
const REST_CELL = { sheet: SHEET, row: 20, col: 0 } // out-of-view cell: REST.GET demo
const SEED_TXNS = [
  'AWS cloud bill — November',
  'Figma annual subscription',
  'Contractor invoice — Rivera Design',
  'Mystery charge 4821',
  'Uber to the airport',
  'Google Ads campaign',
]

/** Descriptions only (inputs) — constructing this never fires the port in SSR. */
function buildWorkbook(): Workbook {
  const wb = createWorkbook({
    packs: [jevPack, restDataPack],
    asyncPort: serverAsyncPort(),
  })
  wb.addSheet(SHEET)
  const patches = [
    ...wb.setInput({ sheet: SHEET, row: 0, col: 0 }, 'Description'),
    ...wb.setInput({ sheet: SHEET, row: 0, col: 1 }, 'Category'),
    ...wb.setInput({ sheet: SHEET, row: 0, col: 2 }, 'Confidence'),
    ...wb.setInput({ sheet: SHEET, row: 0, col: 3 }, 'Status'),
  ]
  SEED_TXNS.forEach((t, i) =>
    patches.push(...wb.setInput({ sheet: SHEET, row: i + 1, col: 0 }, t)),
  )
  wb.applyPatches(patches)
  return wb
}

const catFormula = (n: number) => `=JEV.CHOICE(A${n},"${CATEGORIES}")`
const confFormula = (n: number) => `=JEV.CONFIDENCE(A${n},"${CATEGORIES}")`
const statusFormula = (n: number) => `=IF(C${n}<0.6,"REVIEW",B${n})`

/** Add the async JEV classification columns + the REST.GET cell (client only). */
function classify(wb: Workbook, count: number) {
  const patches = []
  for (let r = 1; r <= count; r++) {
    const n = r + 1
    patches.push(
      ...wb.setInput({ sheet: SHEET, row: r, col: 1 }, catFormula(n)),
    )
    patches.push(
      ...wb.setInput({ sheet: SHEET, row: r, col: 2 }, confFormula(n)),
    )
    patches.push(
      ...wb.setInput({ sheet: SHEET, row: r, col: 3 }, statusFormula(n)),
    )
  }
  patches.push(
    ...wb.setInput(
      REST_CELL,
      '=REST.GET("https://rates.demo/runway","months")',
    ),
  )
  wb.applyPatches(patches)
}

function AsyncLab() {
  const [wb, setWb] = useState<Workbook>(buildWorkbook)
  const rowCount = useRef(SEED_TXNS.length)
  const rev = useRevision(wb)

  useEffect(() => {
    classify(wb, rowCount.current)
  }, [wb])

  const reset = () => {
    rowCount.current = SEED_TXNS.length
    setWb(buildWorkbook())
  }

  const addTxn = () => {
    const r = rowCount.current + 1
    rowCount.current = r
    const n = r + 1
    wb.applyPatches([
      ...wb.setInput({ sheet: SHEET, row: r, col: 0 }, `Slack invoice #${r}`),
      ...wb.setInput({ sheet: SHEET, row: r, col: 1 }, catFormula(n)),
      ...wb.setInput({ sheet: SHEET, row: r, col: 2 }, confFormula(n)),
      ...wb.setInput({ sheet: SHEET, row: r, col: 3 }, statusFormula(n)),
    ])
  }

  const stats = wb.asyncStats()
  const val = (r: number, c: number): CellValue =>
    wb.getCell({ sheet: SHEET, row: r, col: c })?.value ?? null
  const cell = (r: number, c: number) => {
    const v = val(r, c)
    const cls = isPendingValue(v)
      ? 'pending'
      : isError(v)
        ? 'err'
        : typeof v === 'number'
          ? 'num'
          : ''
    const review = c === 3 && v === 'REVIEW'
    return (
      <td key={c} className={`cell ${cls} ${review ? 'review' : ''}`}>
        {formatValue(v)}
      </td>
    )
  }

  const restVal = val(REST_CELL.row, REST_CELL.col)
  const anyPending =
    Array.from({ length: rowCount.current }, (_, i) => i + 1).some((r) =>
      [1, 2, 3].some((c) => isPendingValue(val(r, c))),
    ) || isPendingValue(restVal)

  return (
    <div className="page">
      <header className="page-head">
        <h1>Async cell equations</h1>
        <p>
          The classification columns call a mock decision model (
          <code>JEV.*</code>,<code> kind:&nbsp;'async'</code>) and the live
          figure calls <code>REST.GET</code> — both through one TanStack Start{' '}
          <b>server function</b>. The evaluator never blocks: cells read{' '}
          <b>pending</b> (<code>…</code>), the scheduler batches by function,
          and a normal recalc fills them in on resolution. Row 4 lands below the
          confidence threshold and flags itself for review — by an ordinary
          formula.
        </p>
      </header>

      <div className="toolbar">
        <button className="btn primary" onClick={addTxn}>
          + Add transaction
        </button>
        <button className="btn" onClick={reset}>
          Reset
        </button>
        <span className={`settle ${anyPending ? 'busy' : 'idle'}`}>
          {anyPending ? 'settling…' : 'settled'}
        </span>
      </div>

      <div className="inspector" data-rev={rev}>
        <Stat label="cached" value={stats.cached} />
        <Stat label="in flight" value={stats.inFlight} />
        <Stat
          label="dispatched"
          value={stats.dispatched}
          hint="requests sent to the port"
        />
        <Stat
          label="batches"
          value={stats.batches}
          hint="port.execute calls — ≪ dispatched when batched"
        />
        <Stat label="paused" value={stats.paused} />
      </div>

      <div className="rest-strip">
        <span className="muted">
          <code>=REST.GET("…/runway","months")</code> →
        </span>
        <span
          className={`rest-val ${isPendingValue(restVal) ? 'pending' : ''}`}
        >
          {formatValue(restVal)}{' '}
          {typeof restVal === 'number' ? 'months runway' : ''}
        </span>
      </div>

      <div className="grid-wrap">
        <table className="grid txns">
          <thead>
            <tr>
              <th className="corner" />
              <th>Description</th>
              <th>Category</th>
              <th>Confidence</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: rowCount.current }, (_, i) => {
              const r = i + 1
              return (
                <tr key={r}>
                  <th className="gutter">{r + 1}</th>
                  {[0, 1, 2, 3].map((c) => cell(r, c))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="query">
        <div className="query-title">
          Every result is cached by call key (function + <b>model version</b> +
          args). Add a transaction: only the new row round-trips — identical
          descriptions dedupe, and the whole fill is one batch per function.
        </div>
      </div>
    </div>
  )
}

function Stat({
  label,
  value,
  hint,
}: {
  label: string
  value: number
  hint?: string
}) {
  return (
    <div className="stat" title={hint}>
      <span className="stat-value">{value}</span>
      <span className="stat-label">{label}</span>
    </div>
  )
}
