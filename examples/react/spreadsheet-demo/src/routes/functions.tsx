import { useMemo, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { formatValue } from '@tanstack/spreadsheet-core'
import { seedWorkbook } from '../seed'
import { acmePack } from '../packs'
import type { FunctionCatalogEntry } from '@tanstack/spreadsheet-core'

export const Route = createFileRoute('/functions')({
  component: FunctionsExplorer,
})

function FunctionsExplorer() {
  const [packOn, setPackOn] = useState(true)
  const [filter, setFilter] = useState('')
  const [formula, setFormula] = useState(
    'ACME.TAX(1000) + ACME.MARGIN(500, 320)',
  )

  // Rebuild the workbook when the pack toggles — register/unregister a pack (§8.0).
  const wb = useMemo(
    () => seedWorkbook(packOn ? { packs: [acmePack()] } : undefined),
    [packOn],
  )

  const catalog = wb.functionCatalog()
  const manifest = wb.functionManifest()
  const needle = filter.trim().toUpperCase()
  const rows = catalog.filter(
    (e) =>
      !needle ||
      e.name.includes(needle) ||
      (e.description ?? '').toUpperCase().includes(needle),
  )

  let out: string
  let ok = true
  try {
    out = formatValue(wb.runFormula(formula))
  } catch (e) {
    out = (e as Error).message
    ok = false
  }

  const builtinCount = catalog.filter((e) => e.origin === 'builtin').length
  const customCount = catalog.filter((e) => e.origin !== 'builtin').length

  return (
    <div className="page">
      <header className="page-head">
        <h1>Function registry</h1>
        <p>
          Builtins and custom packs register through one mechanism (§2). The
          descriptor is the single source for validation, help, and this
          catalog. Bare names are reserved for builtins; packs are namespaced
          and cannot shadow them.
        </p>
      </header>

      <div className="panel">
        <div className="panel-row">
          <label className="switch">
            <input
              type="checkbox"
              checked={packOn}
              onChange={(e) => setPackOn(e.target.checked)}
            />
            <span>
              Register demo pack <code>ACME</code>
            </span>
          </label>
          <span className="muted">
            {builtinCount} builtins · {customCount} custom
          </span>
          <span className="muted">
            manifest:{' '}
            {manifest.length
              ? manifest.map((m) => `${m.name}@${m.version}`).join(', ')
              : '(none)'}
          </span>
        </div>

        <div className="query-row">
          <span className="q-fn">runFormula(</span>
          <input
            className="q-input"
            value={formula}
            spellCheck={false}
            onChange={(e) => setFormula(e.target.value)}
          />
          <span className="q-fn">)</span>
          <span className="q-eq">=</span>
          <span className={`q-out ${ok ? '' : 'q-err'}`}>{out}</span>
        </div>
      </div>

      <input
        className="search"
        placeholder={`Filter ${catalog.length} functions…`}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />

      <div className="catalog-wrap">
        <table className="catalog">
          <thead>
            <tr>
              <th>Name</th>
              <th>Kind</th>
              <th>Args</th>
              <th>Returns</th>
              <th>Origin</th>
              <th>Description</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.name}>
                <td className="mono">{e.name}</td>
                <td>
                  <span className={`chip ${e.kind}`}>{e.kind}</span>
                  {e.volatile && <span className="chip vol">volatile</span>}
                </td>
                <td className="mono small">{argSummary(e)}</td>
                <td className="mono small">{e.returns ?? '—'}</td>
                <td>
                  <span className={`chip ${e.origin}`}>
                    {e.origin === 'pack' && e.pack ? e.pack : e.origin}
                  </span>
                </td>
                <td className="desc">{e.description ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function argSummary(e: FunctionCatalogEntry): string {
  if (e.args && e.args.length) {
    return e.args.map((a) => (a.optional ? `[${a.name}]` : a.name)).join(', ')
  }
  const max = e.maxArgs === Infinity ? '…' : e.maxArgs
  return e.minArgs === e.maxArgs ? `${e.minArgs}` : `${e.minArgs}–${max}`
}
