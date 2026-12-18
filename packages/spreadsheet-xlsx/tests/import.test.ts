import { describe, expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { formatValue } from '@tanstack/spreadsheet-core'
import { importXlsx } from '../src/index'
import type { Ref, Workbook } from '@tanstack/spreadsheet-core'

// --- Build a minimal but valid .xlsx entirely in memory (no binary fixture) ---

const WORKBOOK = `<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Sales" sheetId="1" r:id="rId1"/>
    <sheet name="Meta" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`

const RELS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Target="worksheets/sheet2.xml"/>
</Relationships>`

const SHARED = `<?xml version="1.0" encoding="UTF-8"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="3" uniqueCount="3">
  <si><t>Widgets</t></si>
  <si><t>Gadgets</t></si>
  <si><t>Total</t></si>
</sst>`

const STYLES = `<?xml version="1.0" encoding="UTF-8"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1"><numFmt numFmtId="164" formatCode="0.00%"/></numFmts>
  <cellXfs count="3">
    <xf numFmtId="0"/>
    <xf numFmtId="164"/>
    <xf numFmtId="14"/>
  </cellXfs>
</styleSheet>`

// Sales: shared formula (C1 master → C2), a SUM, a %-formatted literal, a date,
// and an unsupported-function formula (SUMPRODUCT) with a cached value.
const SHEET1 = `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1">
      <c r="A1" t="s"><v>0</v></c>
      <c r="B1"><v>120</v></c>
      <c r="C1"><f t="shared" ref="C1:C2" si="0">B1*2</f><v>240</v></c>
    </row>
    <row r="2">
      <c r="A2" t="s"><v>1</v></c>
      <c r="B2"><v>90</v></c>
      <c r="C2"><f t="shared" si="0"/><v>180</v></c>
    </row>
    <row r="3">
      <c r="A3" t="s"><v>2</v></c>
      <c r="B3"><f>SUM(B1:B2)</f><v>210</v></c>
    </row>
    <row r="4"><c r="B4" s="1"><v>0.1</v></c></row>
    <row r="5"><c r="B5" s="2"><v>45536</v></c></row>
    <row r="6"><c r="B6"><f>SUMPRODUCT(B1:B2,B1:B2)</f><v>22500</v></c></row>
  </sheetData>
</worksheet>`

// Meta: a cross-sheet formula into Sales.
const SHEET2 = `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1"><c r="A1"><f>Sales!B3+1</f><v>211</v></c></row>
  </sheetData>
</worksheet>`

function buildXlsx(): Uint8Array {
  return zipSync({
    'xl/workbook.xml': strToU8(WORKBOOK),
    'xl/_rels/workbook.xml.rels': strToU8(RELS),
    'xl/sharedStrings.xml': strToU8(SHARED),
    'xl/styles.xml': strToU8(STYLES),
    'xl/worksheets/sheet1.xml': strToU8(SHEET1),
    'xl/worksheets/sheet2.xml': strToU8(SHEET2),
  })
}

const S1 = (row: number, col: number): Ref => ({ sheet: 'Sales', row, col })
const cell = (w: Workbook, r: Ref) => w.getCell(r)

describe('importXlsx', () => {
  it('imports sheets, literals, and formulas', () => {
    const { workbook, sheetNames } = importXlsx(buildXlsx())
    expect(sheetNames).toEqual(['Sales', 'Meta'])

    // shared string literal (kept as text)
    expect(cell(workbook, S1(0, 0))?.value).toBe('Widgets')
    expect(cell(workbook, S1(0, 1))?.value).toBe(120)

    // SUM formula computed live by our engine
    expect(cell(workbook, S1(2, 1))?.value).toBe(210)
    expect(cell(workbook, S1(2, 1))?.kind).toBe('formula')
  })

  it('translates shared formulas', () => {
    const { workbook } = importXlsx(buildXlsx())
    expect(cell(workbook, S1(0, 2))?.input).toBe('=B1*2') // C1 master
    expect(cell(workbook, S1(1, 2))?.input).toBe('=B2*2') // C2 translated
    expect(cell(workbook, S1(0, 2))?.value).toBe(240)
    expect(cell(workbook, S1(1, 2))?.value).toBe(180)
  })

  it('carries number formats through for display', () => {
    const { workbook } = importXlsx(buildXlsx())
    expect(workbook.getFormat(S1(3, 1))).toBe('0.00%')
    expect(
      formatValue(
        cell(workbook, S1(3, 1))!.value,
        workbook.getFormat(S1(3, 1)),
      ),
    ).toBe('10.00%')
    // date serial → formatted
    expect(workbook.getFormat(S1(4, 1))).toBe('m/d/yyyy')
    expect(formatValue(45536, 'm/d/yyyy')).toBe('9/1/2024')
  })

  it('falls back to the cached value for unsupported functions, reporting an issue', () => {
    const { workbook, issues, summary } = importXlsx(buildXlsx())
    expect(summary.byKind['unsupported-formula']).toBe(1)
    const issue = issues.find((i) => i.kind === 'unsupported-formula')
    expect(issue?.ref).toEqual(S1(5, 1)) // cell-addressable
    expect(issue?.original).toBeTruthy() // original formula text kept
    const b6 = cell(workbook, S1(5, 1))
    expect(b6?.kind).toBe('literal') // imported as its cached value
    expect(b6?.value).toBe(22500)
  })

  it('resolves cross-sheet references and stays live after import', () => {
    const { workbook } = importXlsx(buildXlsx())
    expect(cell(workbook, { sheet: 'Meta', row: 0, col: 0 })?.value).toBe(211)

    // Edit a precedent — the imported model recomputes (it is not static)
    workbook.applyPatches(workbook.setInput(S1(0, 1), '100')) // Sales!B1 = 100
    expect(cell(workbook, S1(0, 2))?.value).toBe(200) // C1 = B1*2
    expect(cell(workbook, S1(2, 1))?.value).toBe(190) // B3 = SUM(B1:B2) = 100+90
    expect(cell(workbook, { sheet: 'Meta', row: 0, col: 0 })?.value).toBe(191) // Meta!A1 = B3+1
  })
})
