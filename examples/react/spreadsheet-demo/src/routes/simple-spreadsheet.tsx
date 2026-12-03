import { useCallback, useEffect, useRef, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { colToLetter, formatValue } from '@tanstack/spreadsheet-core'
import { exportXlsx, importXlsx } from '@tanstack/spreadsheet-xlsx'
import { useInteriorTableComponent } from '@tanstack/react-spreadsheet'
import { sheetColumnId, sheetRowId } from '@tanstack/spreadsheet-table-v9'
import { sampleXlsxBytes } from '../sample'
import { SEED_SHEET, isError, seedWorkbook } from '../seed'
import type { CellValue, Clipboard, Workbook } from '@tanstack/spreadsheet-core'

export const Route = createFileRoute('/simple-spreadsheet')({
  component: SimpleSpreadsheet,
})

const ROWS = 16
const COLS = 7
const clampRow = (r: number) => Math.max(0, Math.min(ROWS - 1, r))
const cellId = (row: number, col: number) => ({
  rowId: sheetRowId({ sheetRow: row }),
  columnId: sheetColumnId(col),
})

function SimpleSpreadsheet() {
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
  // Pending rAF that focuses the formula bar after a click, so a double-click
  // into the in-cell editor can cancel it before it steals focus.
  const fxFocusRaf = useRef<number | null>(null)

  // In-cell editing. The editor is a second view over the same `draft`/`commit`
  // the formula bar uses — so a cell edit takes the identical, proven commit path
  // (grid recompute + selection move) and only differs in where you type. `null`
  // means no cell is being edited inline.
  const [editing, setEditing] = useState<{ row: number; col: number } | null>(
    null,
  )
  const editRef = useRef<HTMLInputElement>(null)
  // Whether the next editor mount should select-all (double-click) vs. place the
  // caret at the end (seeded by a typed character).
  const editSelect = useRef(true)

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
    // Focus the formula bar on the next frame so a single click lets you type
    // there. Held in a ref so an immediately-following double-click (which opens
    // the in-cell editor) can cancel it — otherwise it would steal focus back.
    if (fxFocusRaf.current != null) cancelAnimationFrame(fxFocusRaf.current)
    fxFocusRaf.current = requestAnimationFrame(() => {
      fxFocusRaf.current = null
      fxRef.current?.focus()
    })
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

  // Open an in-cell editor on the given cell. `initial` seeds the draft (e.g. the
  // first typed character); omitted, it loads the cell's editable content and
  // selects it, matching the formula bar. Focus/selection of the editor is done
  // by the mount effect below, so it is reliable before the first keystroke.
  const beginEdit = (row: number, col: number, initial?: string) => {
    // Cancel the pending formula-bar focus from the opening click, so it does
    // not steal focus away from the editor we are about to mount.
    if (fxFocusRaf.current != null) {
      cancelAnimationFrame(fxFocusRaf.current)
      fxFocusRaf.current = null
    }
    const id = cellId(row, col)
    table.setFocusedCell(id.rowId, id.columnId)
    table.selectCellRange({
      anchorRowId: id.rowId,
      anchorColumnId: id.columnId,
      focusRowId: id.rowId,
      focusColumnId: id.columnId,
    })
    editSelect.current = initial === undefined
    if (initial !== undefined) {
      dirty.current = true
      setDraft(initial)
    } else {
      dirty.current = false
      setDraft(table.getFormulaBarValue())
    }
    setEditing({ row, col })
  }

  // Close the editor after committing (via the shared `commit`) or cancelling.
  const endEdit = () => setEditing(null)

  const cancelEdit = () => {
    dirty.current = false
    setDraft(table.getFormulaBarValue())
    endEdit()
  }

  // Focus (and optionally select) the in-cell editor when it opens. Keyed on the
  // editing cell, so it runs once per edit session — not on every keystroke.
  useEffect(() => {
    if (!editing) return
    const el = editRef.current
    if (!el) return
    el.focus()
    if (editSelect.current) el.select()
    else {
      const end = el.value.length
      el.setSelectionRange(end, end)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing])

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
        <h1>Simple Spreadsheet</h1>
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
                    const isEditing =
                      editing?.row === sheetRow && editing.col === col
                    const raw = wb.getCell({ sheet, row: sheetRow, col })
                    return (
                      <td
                        key={cell.id}
                        className={[
                          'cell',
                          selected ? 'selected' : '',
                          isEditing ? 'editing' : '',
                          !selected && inSelection(sheetRow, col)
                            ? 'in-range'
                            : '',
                          typeof v === 'number' ? 'num' : '',
                          isError(v) ? 'err' : '',
                          raw?.kind === 'formula' ? 'formula' : '',
                        ].join(' ')}
                        title={raw?.kind === 'formula' ? raw.input : undefined}
                        onMouseDown={() => {
                          if (!isEditing) selectCell(sheetRow, col)
                        }}
                        onDoubleClick={() => beginEdit(sheetRow, col)}
                      >
                        {isEditing ? (
                          <input
                            ref={editRef}
                            className="editor"
                            value={draft}
                            spellCheck={false}
                            onMouseDown={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              dirty.current = true
                              setDraft(e.target.value)
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault()
                                // Same commit path as the formula bar. The extra
                                // `refresh()` rebuilds the row model that the
                                // editor-close render would otherwise race, so the
                                // grid shows the recomputed values immediately.
                                commit(true)
                                table.refresh()
                                endEdit()
                              } else if (e.key === 'Escape') {
                                e.preventDefault()
                                cancelEdit()
                              }
                            }}
                            onBlur={() => {
                              if (dirty.current) {
                                commit(false)
                                table.refresh()
                              }
                              endEdit()
                            }}
                          />
                        ) : (
                          formatValue(
                            v,
                            wb.getFormat({ sheet, row: sheetRow, col }),
                          )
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
