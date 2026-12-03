import { useCallback, useEffect, useRef, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { colToLetter, formatValue } from '@tanstack/spreadsheet-core'
import { exportXlsx, importXlsx } from '@tanstack/spreadsheet-xlsx'
import { useInteriorTableComponent } from '@tanstack/react-spreadsheet'
import { sheetColumnId, sheetRowId } from '@tanstack/spreadsheet-table-v9'
import { sampleXlsxBytes } from '../sample'
import { SEED_SHEET, isError, seedWorkbook } from '../seed'
import type { CellValue, Clipboard, Workbook } from '@tanstack/spreadsheet-core'

export const Route = createFileRoute('/grid')({
  component: Grid,
})

const ROWS = 16
const COLS = 7
const clampRow = (r: number) => Math.max(0, Math.min(ROWS - 1, r))
const cellId = (row: number, col: number) => ({
  rowId: sheetRowId({ sheetRow: row }),
  columnId: sheetColumnId(col),
})

function Grid() {
  const [wb, setWb] = useState<Workbook>(seedWorkbook)
  const [sheet, setSheet] = useState<string>(SEED_SHEET)

  // The agnostic v9 controller, wrapped for React. Selection, the formula bar,
  // fill, and clipboard all flow through `table.*` — React only renders.
  const table = useInteriorTableComponent(wb, {
    sheet,
    rows: ROWS,
    cols: COLS,
    gutter: false,
  })

  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState('SUM(E2:E4) / COUNTA(A2:A4)')
  const dirty = useRef(false)
  const clip = useRef<Clipboard | null>(null)
  const fxRef = useRef<HTMLInputElement>(null)

  const sheets = wb.atoms.sheets.get()

  // Focused cell in sheet coordinates, read back off the table instance.
  const focusedCell = table.getFocusedCell()
  const focus =
    focusedCell && !focusedCell.column.columnDef.meta?.isGutter
      ? {
          row: focusedCell.row.original.sheetRow,
          col: focusedCell.column.columnDef.meta!.col,
        }
      : null

  // Default the focus to the first data cell when the table (re)builds.
  useEffect(() => {
    const id = cellId(1, 1)
    table.setFocusedCell(id.rowId, id.columnId)
    table.selectCellRange({
      anchorRowId: id.rowId,
      anchorColumnId: id.columnId,
      focusRowId: id.rowId,
      focusColumnId: id.columnId,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table])

  // Keep the formula-bar draft in sync with the focused cell unless being edited.
  const focusKey = focus ? `${focus.row}:${focus.col}` : ''
  useEffect(() => {
    if (!dirty.current) setDraft(table.getFormulaBarValue())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, table])

  const selectCell = (row: number, col: number) => {
    if (dirty.current) {
      table.commitFocusedCell(draft)
      dirty.current = false
    }
    const id = cellId(row, col)
    table.setFocusedCell(id.rowId, id.columnId)
    table.selectCellRange({
      anchorRowId: id.rowId,
      anchorColumnId: id.columnId,
      focusRowId: id.rowId,
      focusColumnId: id.columnId,
    })
    requestAnimationFrame(() => fxRef.current?.focus())
  }

  const commit = useCallback(
    (moveDown: boolean) => {
      table.commitFocusedCell(draft)
      dirty.current = false
      if (moveDown && focus) selectCell(clampRow(focus.row + 1), focus.col)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [table, draft, focus],
  )

  const onImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const buf = await file.arrayBuffer()
    const { workbook, sheetNames } = importXlsx(buf)
    dirty.current = false
    setWb(workbook)
    setSheet(sheetNames[0] ?? workbook.atoms.sheets.get()[0])
  }

  const onExport = () => {
    const bytes = exportXlsx(wb)
    const blob = new Blob([bytes as BlobPart], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${sheet || 'spreadsheet'}.xlsx`
    a.click()
    URL.revokeObjectURL(url)
  }

  const loadSample = () => {
    dirty.current = false
    setWb(seedWorkbook())
    setSheet(SEED_SHEET)
  }

  const loadXlsxSample = () => {
    dirty.current = false
    const { workbook, sheetNames } = importXlsx(sampleXlsxBytes())
    setWb(workbook)
    setSheet(sheetNames[0])
    setQuery('SUM(C2:C4) - SUM(B2:B4)')
  }

  const rows = table.getRowModel().rows
  const selRect = table.getSelectionRect()
  const inSelection = (row: number, col: number) =>
    !!selRect &&
    row >= selRect.r0 &&
    row <= selRect.r1 &&
    col >= selRect.c0 &&
    col <= selRect.c1

  let queryOut: string
  let queryOk = true
  try {
    queryOut = formatValue(wb.runFormula(query, { sheet }))
  } catch (err) {
    queryOut = (err as Error).message
    queryOk = false
  }

  return (
    <div className="page">
      <header className="page-head">
        <h1>Grid</h1>
        <p>
          The agnostic v9 interaction layer (<code>createSpreadsheetTable</code>
          ) driven through <code>useInteriorTableComponent</code>. Selection,
          the formula bar, fill, and clipboard all flow through the table
          instance — React only renders.
        </p>
      </header>

      <div className="toolbar">
        <label className="btn primary">
          Import .xlsx
          <input type="file" accept=".xlsx" onChange={onImport} hidden />
        </label>
        <button className="btn" onClick={loadXlsxSample}>
          Load .xlsx sample
        </button>
        <button className="btn" onClick={onExport}>
          Export .xlsx
        </button>
        <button className="btn" onClick={loadSample}>
          Reset
        </button>
        <span className="toolbar-sep" />
        <button className="btn" onClick={() => table.fillDown()}>
          Fill down
        </button>
        <button className="btn" onClick={() => table.fillRight()}>
          Fill right
        </button>
        <button
          className="btn"
          onClick={() => {
            clip.current = table.copySelection()
          }}
        >
          Copy
        </button>
        <button
          className="btn"
          onClick={() => {
            if (clip.current) table.pasteToSelection(clip.current)
          }}
        >
          Paste
        </button>
        {sheets.length > 1 && (
          <div className="tabs">
            {sheets.map((s) => (
              <button
                key={s}
                className={`tab ${s === sheet ? 'active' : ''}`}
                onClick={() => {
                  setSheet(s)
                  dirty.current = false
                }}
              >
                {s}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="formula-bar">
        <span className="addr">
          {focus ? `${colToLetter(focus.col)}${focus.row + 1}` : '—'}
        </span>
        <input
          ref={fxRef}
          className="fx"
          value={draft}
          placeholder="Enter a value or a =formula"
          onChange={(e) => {
            dirty.current = true
            setDraft(e.target.value)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              commit(true)
            }
            if (e.key === 'Escape') {
              dirty.current = false
              setDraft(table.getFormulaBarValue())
            }
          }}
          onBlur={() => {
            if (dirty.current) commit(false)
          }}
        />
      </div>

      <div className="grid-wrap">
        <table className="grid">
          <thead>
            <tr>
              <th className="corner" />
              {Array.from({ length: COLS }, (_, c) => (
                <th key={c} className={focus?.col === c ? 'active' : ''}>
                  {colToLetter(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const sheetRow = row.original.sheetRow
              return (
                <tr key={row.id}>
                  <th
                    className={`gutter ${focus?.row === sheetRow ? 'active' : ''}`}
                  >
                    {sheetRow + 1}
                  </th>
                  {row.getAllCells().map((cell) => {
                    const col = cell.column.columnDef.meta!.col
                    const v = cell.getValue() as CellValue
                    const selected =
                      focus?.row === sheetRow && focus.col === col
                    const raw = wb.getCell({ sheet, row: sheetRow, col })
                    return (
                      <td
                        key={cell.id}
                        className={[
                          'cell',
                          selected ? 'selected' : '',
                          !selected && inSelection(sheetRow, col)
                            ? 'in-range'
                            : '',
                          typeof v === 'number' ? 'num' : '',
                          isError(v) ? 'err' : '',
                          raw?.kind === 'formula' ? 'formula' : '',
                        ].join(' ')}
                        title={raw?.kind === 'formula' ? raw.input : undefined}
                        onMouseDown={() => selectCell(sheetRow, col)}
                      >
                        {formatValue(
                          v,
                          wb.getFormat({ sheet, row: sheetRow, col }),
                        )}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="query">
        <div className="query-title">
          <code>workbook.runFormula(…)</code> — the model as a headless data
          engine, evaluated with no cell involved:
        </div>
        <div className="query-row">
          <span className="q-fn">runFormula(</span>
          <input
            className="q-input"
            value={query}
            spellCheck={false}
            onChange={(e) => setQuery(e.target.value)}
          />
          <span className="q-fn">)</span>
          <span className="q-eq">=</span>
          <span className={`q-out ${queryOk ? '' : 'q-err'}`}>{queryOut}</span>
        </div>
      </div>
    </div>
  )
}
