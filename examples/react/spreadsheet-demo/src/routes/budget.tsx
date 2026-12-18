import { Outlet, createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/budget')({
  component: BudgetLayout,
})

function BudgetLayout() {
  return (
    <div className="page">
      <header className="page-head">
        <h1>Fluid Budget</h1>
        <p>
          One living workbook, three renderings — dashboard, spreadsheet, and
          review queue, all on this page. An anchor budget per category with
          ±20% guardrail bands <b>as formulas</b>; actuals summed from an
          async-classified feed; a runway driven by the Code Mode{' '}
          <code>FN.TRUE_RUNWAY</code>. Flexibility without loosening control —
          the guardrails are formulas, not vibes.
        </p>
      </header>
      <Outlet />
    </div>
  )
}
