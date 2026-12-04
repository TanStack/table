import { useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { createFileRoute } from '@tanstack/react-router'
import { colToLetter, formatValue } from '@tanstack/spreadsheet-core'
import { useRevision } from '@tanstack/react-spreadsheet'
import { fetchServerSentEvents, useChat } from '@tanstack/ai-react'
import {
  approveAndRegister,
  exportCodeFunctions,
} from '@tanstack/spreadsheet-codemode'
import { createAgentCodeMode } from '../agent/tools'
import {
  AGENT_COLS,
  AGENT_ROWS,
  CELLS,
  RUNWAY_FORMULA,
  freshWorkbook,
} from '../agent/model'
import { isError, isPendingValue } from '../seed'
import type { AgentEvent } from '../agent/tools'
import type { CellValue, Ref, Workbook } from '@tanstack/spreadsheet-core'
import type { StagedFunction } from '@tanstack/spreadsheet-codemode'

export const Route = createFileRoute('/agent')({
  component: AgentRoute,
})

type CodeMode = Awaited<ReturnType<typeof createAgentCodeMode>>

const ACT1_PROMPT =
  'Build a Q1 budget tracker: five categories with anchor budgets, ±20% guardrail bands, actuals, an OK/OVER/UNDER status, totals, and a runway line. Then verify your work.'
const ACT2_PROMPT =
  'Runway is wrong — it should exclude one-off hardware spikes.'

function AgentRoute() {
  const [wb, setWb] = useState<Workbook>(freshWorkbook)
  const [resetN, setResetN] = useState(0)
  const [cm, setCm] = useState<CodeMode | null>(null)
  // cm is built in the outer component so useChat has stable client tools from
  // the first render; its onEvent is routed to the inner demo via this ref.
  const eventsRef = useRef<(e: AgentEvent) => void>(() => {})

  useEffect(() => {
    let alive = true
    setCm(null)
    createAgentCodeMode(wb, { onEvent: (e) => eventsRef.current(e) }).then(
      (r) => {
        if (alive) setCm(r)
      },
    )
    return () => {
      alive = false
    }
  }, [wb])

  return (
    <div className="page">
      <header className="page-head">
        <h1>Agent builds a sheet</h1>
        <p>
          A <b>live</b> agent (Claude Sonnet 4.6, via TanStack AI Code Mode)
          builds a Q1 budget tracker by writing TypeScript that runs in a{' '}
          <b>QuickJS-WASM sandbox in your browser</b> and calls tools that
          mutate this workbook. When the runway definition is wrong, it authors
          a Code Mode function, tests it, and — on your approval — it's
          registered and wired into the sheet. Only the model completion runs
          server-side (the API key never reaches the browser).
        </p>
      </header>
      {cm ? (
        <AgentDemo
          key={resetN}
          wb={wb}
          cm={cm}
          eventsRef={eventsRef}
          onReset={() => {
            setWb(freshWorkbook())
            setResetN((n) => n + 1)
          }}
        />
      ) : (
        <div className="muted">Booting the in-browser sandbox…</div>
      )}
    </div>
  )
}

/* ---------------- the live demo ---------------- */

interface ActivityItem {
  kind: 'code' | 'tool'
  text: string
}

function AgentDemo({
  wb,
  cm,
  eventsRef,
  onReset,
}: {
  wb: Workbook
  cm: CodeMode
  eventsRef: React.MutableRefObject<(e: AgentEvent) => void>
  onReset: () => void
}) {
  const rev = useRevision(wb)
  const [activity, setActivity] = useState<Array<ActivityItem>>([])
  const [staged, setStaged] = useState<StagedFunction | null>(null)
  const [registered, setRegistered] = useState(false)

  // Route Code Mode tool events (fired from inside the WASM isolate) to the feed.
  useEffect(() => {
    eventsRef.current = (e: AgentEvent) => {
      if (e.kind === 'code')
        setActivity((a) => [...a, { kind: 'code', text: e.code }])
      else if (e.kind === 'tool')
        setActivity((a) => [
          ...a,
          { kind: 'tool', text: `${e.name} — ${e.summary}` },
        ])
      else if (e.kind === 'staged') setStaged(e.staged)
    }
  }, [eventsRef])

  const [input, setInput] = useState('')

  const chat = useChat({
    threadId: 'agent',
    connection: fetchServerSentEvents('/api/agent'),
    tools: [cm.executeTypescript],
    forwardedProps: { codeModeSystemPrompt: cm.codeModeSystemPrompt },
  })

  const send = (text: string) => {
    const t = text.trim()
    if (!t || chat.isLoading) return
    void chat.sendMessage(t)
  }
  const submit = () => {
    send(input)
    setInput('')
  }

  // The runway formula references the cash/burn/one-off inputs, so it only makes
  // sense once the tracker is built — guard "Fix runway" to avoid a #NUM!.
  const built = typeof wb.getCell(CELLS.builtinRunway)?.value === 'number'

  const approve = () => {
    if (!staged?.passed) return
    approveAndRegister(wb, staged)
    wb.applyPatches([
      ...wb.setInput(CELLS.trueRunwayLabel, 'True runway'),
      ...wb.setInput(CELLS.trueRunway, RUNWAY_FORMULA),
    ])
    setRegistered(true)
  }

  const cellVal = (r: Ref): CellValue => wb.getCell(r)?.value ?? null
  const show = (r: Ref) => {
    const v = cellVal(r)
    if (v === null) return '—'
    if (isPendingValue(v)) return '…'
    return formatValue(v, wb.getFormat(r))
  }

  return (
    <div className="agent-layout" data-rev={rev}>
      {/* ---------------- left: the live sheet ---------------- */}
      <div className="agent-sheet-col">
        <div className="kpis">
          <Kpi label="Built-in runway" value={show(CELLS.builtinRunway)} />
          <Kpi
            label="True runway"
            value={registered ? show(CELLS.trueRunway) : '—'}
            highlight={registered}
          />
        </div>
        <AgentSheet wb={wb} />
        <p className="muted" style={{ marginTop: 10 }}>
          The agent writes equations, not painted numbers — edit any{' '}
          <b>blue anchor</b> (column B) and the bands, status, and totals
          recalc.
        </p>
        {registered && <Inspect wb={wb} />}
      </div>

      {/* ---------------- right: the conversation ---------------- */}
      <div className="agent-chat-col">
        <div className="toolbar">
          <span className="muted" style={{ marginRight: 2 }}>
            Try:
          </span>
          <button
            className="btn"
            onClick={() => send(ACT1_PROMPT)}
            disabled={chat.isLoading}
          >
            Build tracker
          </button>
          <button
            className="btn"
            onClick={() => send(ACT2_PROMPT)}
            disabled={chat.isLoading || !built}
            title={built ? undefined : 'Build the tracker first'}
          >
            Fix runway
          </button>
          {chat.isLoading ? (
            <button className="btn" onClick={() => chat.stop()}>
              Stop
            </button>
          ) : (
            <button className="btn" onClick={onReset}>
              Reset
            </button>
          )}
          <span
            className={`settle ${chat.isLoading ? 'busy' : 'idle'}`}
            style={{ marginLeft: 'auto' }}
          >
            {chat.isLoading ? 'thinking…' : 'idle'}
          </span>
        </div>

        {chat.error && (
          <div className="cell err" style={{ padding: 10 }}>
            {chat.error.message}
          </div>
        )}

        {/* transcript: the model's narration + the TypeScript it runs */}
        <div className="feed">
          {chat.messages.length === 0 && (
            <div className="muted" style={{ padding: 8 }}>
              Type a message below, or click a suggestion above. The agent is
              Claude Sonnet 4.6 writing TypeScript that runs in your browser.
            </div>
          )}
          {chat.messages.map((m, i) => (
            <Message key={i} role={m.role} parts={m.parts} />
          ))}
          {activity.map((item, i) => (
            <div key={`a${i}`} className="feed-item">
              <span
                className={`feed-dot ${item.kind === 'code' ? 'step' : 'ok'}`}
              />
              <div style={{ minWidth: 0 }}>
                {item.kind === 'code' ? (
                  <>
                    <div className="feed-title">ran code in the sandbox</div>
                    <pre className="feed-detail">{item.text}</pre>
                  </>
                ) : (
                  <div className="feed-title">{item.text}</div>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* approval gate for the authored function */}
        {staged && (
          <div className="panel">
            <div className="panel-row">
              <b className="mono">FN.TRUE_RUNWAY</b>
              <span className="chip custom">v{staged.compiled.version}</span>
              <span
                className={`settle ${staged.passed ? 'idle' : 'busy'}`}
                style={{ marginLeft: 'auto' }}
              >
                {staged.passed ? 'examples pass' : 'examples fail'}
              </span>
            </div>
            <pre className="fn-src">{staged.compiled.spec.source}</pre>
            <table className="examples">
              <thead>
                <tr>
                  <th>args</th>
                  <th>expected</th>
                  <th>actual</th>
                  <th>pass</th>
                </tr>
              </thead>
              <tbody>
                {staged.results.map((r, i) => (
                  <tr key={i} className={r.pass ? 'pass' : 'fail'}>
                    <td className="mono">
                      ({(r.args as Array<number>).join(', ')})
                    </td>
                    <td>{String(r.expected)}</td>
                    <td>{String(r.actual)}</td>
                    <td>{r.pass ? '✓' : '✗'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button
              className="btn primary"
              onClick={approve}
              disabled={!staged.passed || registered}
            >
              {registered ? 'Registered ✓' : 'Approve & register'}
            </button>
          </div>
        )}

        {/* real chat input — type anything to the agent */}
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <textarea
            className="composer-input"
            rows={2}
            placeholder="Message the agent… (e.g. “add a Headcount category at 15”)"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                submit()
              }
            }}
          />
          <button
            className="btn primary"
            type="submit"
            disabled={chat.isLoading || !input.trim()}
          >
            Send
          </button>
        </form>
      </div>
    </div>
  )
}

function Message({ role, parts }: { role: string; parts: ReadonlyArray<any> }) {
  if (role === 'user') {
    const text = parts
      .filter((p) => p.type === 'text')
      .map((p) => p.content)
      .join('')
    if (!text) return null
    return (
      <div className="feed-item">
        <span className="feed-dot" style={{ background: 'var(--muted)' }} />
        <div className="feed-title" style={{ color: 'var(--muted)' }}>
          {text}
        </div>
      </div>
    )
  }
  return (
    <>
      {parts.map((p, i) => {
        if (p.type === 'text' && p.content) {
          return (
            <div key={i} className="feed-item">
              <span className="feed-dot ok" />
              <div className="markdown" style={{ minWidth: 0 }}>
                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                  {p.content}
                </ReactMarkdown>
              </div>
            </div>
          )
        }
        if (p.type === 'tool-call' && p.name === 'execute_typescript') {
          const code = p.input?.typescriptCode ?? ''
          return (
            <div key={i} className="feed-item">
              <span className="feed-dot step" />
              <div style={{ minWidth: 0 }}>
                <div className="feed-title">execute_typescript · {p.state}</div>
                {code && <pre className="feed-detail">{code}</pre>}
              </div>
            </div>
          )
        }
        return null
      })}
    </>
  )
}

function Kpi({
  label,
  value,
  highlight,
}: {
  label: string
  value: string
  highlight?: boolean
}) {
  return (
    <div className={`kpi ${highlight ? 'hot' : ''}`}>
      <span className="kpi-value">{value}</span>
      <span className="kpi-label">{label}</span>
    </div>
  )
}

function Inspect({ wb }: { wb: Workbook }) {
  const [open, setOpen] = useState(false)
  const saved = exportCodeFunctions(wb)
  if (saved.length === 0) return null
  return (
    <div style={{ marginTop: 10 }}>
      <button className="btn" onClick={() => setOpen((o) => !o)}>
        {open ? 'Hide' : 'Inspect'} registered function
        {saved.length === 1 ? '' : 's'}
      </button>
      {open &&
        saved.map((rec) => (
          <div className="fn-card" key={rec.name}>
            <div className="fn-head">
              <span className="mono">{rec.name}</span>
              <span className="chip custom">v{rec.version}</span>
            </div>
            <pre className="fn-src">{rec.source}</pre>
          </div>
        ))}
    </div>
  )
}

/* ---------------- the editable sheet (same as /budget) ---------------- */

function AgentSheet({ wb }: { wb: Workbook }) {
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')

  const commit = (row: number, col: number) => {
    wb.applyPatches(wb.setInput({ sheet: 's1', row, col }, draft))
    setEditing(null)
  }
  const display = (v: CellValue, fmt?: string) =>
    isPendingValue(v) ? '…' : formatValue(v, fmt)

  return (
    <div className="grid-wrap">
      <table className="grid">
        <thead>
          <tr>
            <th className="corner" />
            {Array.from({ length: AGENT_COLS }, (_, c) => (
              <th key={c}>{colToLetter(c)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: AGENT_ROWS }, (_, r) => (
            <tr key={r}>
              <th className="gutter">{r + 1}</th>
              {Array.from({ length: AGENT_COLS }, (_, c) => {
                const cl = wb.getCell({ sheet: 's1', row: r, col: c })
                const v = cl?.value ?? null
                const fmt = wb.getFormat({ sheet: 's1', row: r, col: c })
                const isFormula = cl?.kind === 'formula'
                const editable = !isFormula && typeof v === 'number'
                const key = `${r}:${c}`
                if (editing === key) {
                  return (
                    <td key={c} className="cell num editing">
                      <input
                        className="editor"
                        autoFocus
                        size={1}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onBlur={() => commit(r, c)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commit(r, c)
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
  )
}
