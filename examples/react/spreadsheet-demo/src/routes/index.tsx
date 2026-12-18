import { Link, createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/')({
  component: Tour,
})

const CARDS: Array<{
  to: string
  title: string
  milestone: string
  body: string
}> = [
  {
    to: '/simple-spreadsheet',
    title: 'The spreadsheet',
    milestone: 'M1–M7',
    body: 'The headless engine itself — parser, dependency graph, evaluator. Import a real .xlsx, edit a total, watch everything recompute live.',
  },
  {
    to: '/state-manager',
    title: 'Spreadsheet as state manager',
    milestone: 'M1–M7',
    body: 'The headless engine as your app’s compute layer. A plain form writes input cells; derived numbers read straight back out of the workbook — the spreadsheet is the state, with a live read-only preview of the cells and formulae.',
  },
  {
    to: '/functions',
    title: 'Function registry',
    milestone: 'M8',
    body: 'Custom functions as plugins, not core code. Browse the function catalog, toggle a namespaced demo pack, and evaluate formulas against it.',
  },
  {
    to: '/async',
    title: 'Async cell equations',
    milestone: 'M9',
    body: 'Decision models and live data as cells. A classification column fills down pending → resolved through a cached, graph-aware scheduler — the evaluator never blocks.',
  },
  {
    to: '/agent',
    title: 'Agent builds a sheet',
    milestone: 'M11·M15',
    body: 'A live agent (Claude Sonnet 4.6, TanStack AI Code Mode) writes TypeScript that runs in a QuickJS-WASM sandbox in your browser to build a budget tracker, then authors a Code Mode function and — on your approval — wires it into the sheet.',
  },
]

function Tour() {
  return (
    <div className="page">
      <header className="page-head">
        <h1>A spreadsheet engine you can build an application on</h1>
        <p>
          A headless, framework-agnostic compute core with TanStack Table on
          top. Each route below is one capability — a deep-linkable demo of one
          seam. This shell is a TanStack Start app; the workbook runs on the
          client, and async execution runs on a server route.
        </p>
      </header>

      <div className="cards">
        {CARDS.map((c) => (
          <Link key={c.to} to={c.to} className="card">
            <span className="card-tag">{c.milestone}</span>
            <h2>{c.title}</h2>
            <p>{c.body}</p>
            <span className="card-go">Open {c.title} →</span>
          </Link>
        ))}
      </div>

      <footer className="page-foot">
        <span>
          Everything on screen can be flipped over and read as an equation. The
          spreadsheet is not the reporting layer — it is the state the app runs
          on.
        </span>
      </footer>
    </div>
  )
}
