/**
 * Phase 5 — XLSX round-trip honesty: merges and defined names travel; the
 * import reports degraded cells as issues; the 1904 date system is honoured; a
 * sheet-name collision aborts atomically; export asks Excel to recalc on load.
 */

import { describe, expect, it } from 'vitest'
import { strToU8, strFromU8, unzipSync, zipSync } from 'fflate'
import { createWorkbook, makeRect } from '@tanstack/spreadsheet-core'
import { exportXlsx, importXlsx } from '../src/index'

function source() {
  const wb = createWorkbook()
  wb.addSheet('Sheet1')
  wb.applyPatches([
    ...wb.setInput({ sheet: 'Sheet1', row: 0, col: 0 }, '10'),
    ...wb.setInput({ sheet: 'Sheet1', row: 1, col: 0 }, '20'),
    ...wb.setInput({ sheet: 'Sheet1', row: 2, col: 0 }, '=SUM(Names)'),
  ])
  wb.mergeCells('Sheet1', makeRect(0, 0, 0, 2)) // A1:C1
  wb.defineName('Names', 'Sheet1!A1:A2') // workbook-scoped range name
  return wb
}

describe('merges and defined names round-trip', () => {
  it('survive export → import intact', () => {
    const { workbook: wb } = importXlsx(exportXlsx(source()))

    expect(wb.getMerges('Sheet1')).toEqual([{ r0: 0, c0: 0, r1: 0, c1: 2 }])

    const name = wb.getName('Names')
    expect(name?.definition).toContain('A1:A2')
    // the name resolves and the dependent formula recomputes
    expect(wb.getCell({ sheet: 'Sheet1', row: 2, col: 0 })?.value).toBe(30)
  })
})

describe('export asks Excel to recalc on load', () => {
  it('writes calcPr fullCalcOnLoad', () => {
    const files = unzipSync(exportXlsx(source()))
    const wbXml = strFromU8(files['xl/workbook.xml']!)
    expect(wbXml).toContain('fullCalcOnLoad="1"')
    expect(wbXml).toContain('<definedName name="Names"')
  })
})

// --- raw-xlsx helpers for the 1904 and collision cases ---------------------

function rawXlsx(parts: {
  workbook: string
  sheets: Array<{ path: string; rid: string; xml: string }>
  styles?: string
}): Uint8Array {
  const rels = parts.sheets
    .map((s) => `<Relationship Id="${s.rid}" Target="${s.path}"/>`)
    .join('')
  const files: Record<string, Uint8Array> = {
    'xl/workbook.xml': strToU8(parts.workbook),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`,
    ),
  }
  if (parts.styles) files['xl/styles.xml'] = strToU8(parts.styles)
  for (const s of parts.sheets) files['xl/' + s.path] = strToU8(s.xml)
  return zipSync(files)
}

describe('1904 date system', () => {
  it("shifts a date-formatted serial off the 1904 epoch to the engine's 1900 one", () => {
    const bytes = rawXlsx({
      workbook: `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookPr date1904="1"/><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      styles: `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cellXfs count="1"><xf numFmtId="14"/></cellXfs></styleSheet>`,
      sheets: [
        {
          path: 'worksheets/sheet1.xml',
          rid: 'rId1',
          xml: `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" s="0"><v>1000</v></c></row></sheetData></worksheet>`,
        },
      ],
    })
    const { workbook: wb } = importXlsx(bytes)
    // 1904 serial 1000 → 1900-system serial 1000 + 1462 = 2462
    expect(wb.getCell({ sheet: 'S', row: 0, col: 0 })?.value).toBe(2462)
  })
})

describe('atomic against sheet-name collisions', () => {
  it('aborts before adding any sheet on a duplicate name', () => {
    const bytes = rawXlsx({
      workbook: `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Dup" sheetId="1" r:id="rId1"/><sheet name="Dup" sheetId="2" r:id="rId2"/></sheets></workbook>`,
      sheets: [
        {
          path: 'worksheets/sheet1.xml',
          rid: 'rId1',
          xml: `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/></worksheet>`,
        },
        {
          path: 'worksheets/sheet2.xml',
          rid: 'rId2',
          xml: `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/></worksheet>`,
        },
      ],
    })
    const wb = createWorkbook()
    expect(() => importXlsx(bytes, { workbook: wb })).toThrow(/colliding sheet/)
    // nothing was half-imported
    expect(wb.getSheet('Dup')).toBeUndefined()
  })
})
