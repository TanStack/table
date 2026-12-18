/**
 * Build a small but realistic `.xlsx` in memory (currency, percent, and date
 * formats; SUM/COUNTIF formulas) so the demo can exercise the *real* import
 * pipeline — unzip → parse OOXML → map to the model — without a file dialog.
 */
import { strToU8, zipSync } from 'fflate'

const SHARED = [
  'Category',
  'Budget',
  'Actual',
  'Variance',
  '% Used',
  'Marketing',
  'Sales',
  'Ops',
  'Total',
  'Over budget?',
  'As of',
]

const WORKBOOK = `<?xml version="1.0"?>
<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="Budget" sheetId="1" r:id="rId1"/></sheets>
</workbook>`

const RELS = `<?xml version="1.0"?>
<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`

const SHARED_XML = `<?xml version="1.0"?>
<sst count="${SHARED.length}" uniqueCount="${SHARED.length}">
${SHARED.map((s) => `  <si><t>${s}</t></si>`).join('\n')}
</sst>`

// s=0 General, s=1 $#,##0, s=2 0.0%, s=3 m/d/yyyy (builtin 14)
const STYLES = `<?xml version="1.0"?>
<styleSheet>
  <numFmts count="2">
    <numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0"/>
    <numFmt numFmtId="165" formatCode="0.0%"/>
  </numFmts>
  <cellXfs count="4">
    <xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="165"/><xf numFmtId="14"/>
  </cellXfs>
</styleSheet>`

type C = { r: string; s?: number; t?: string; f?: string; v?: string | number }
function cell({ r, s, t, f, v }: C): string {
  const attrs = `r="${r}"${s ? ` s="${s}"` : ''}${t ? ` t="${t}"` : ''}`
  const body = (f ? `<f>${f}</f>` : '') + (v !== undefined ? `<v>${v}</v>` : '')
  return `<c ${attrs}>${body}</c>`
}
function row(n: number, cells: Array<C>): string {
  return `<row r="${n}">${cells.map(cell).join('')}</row>`
}

const SHEET = `<?xml version="1.0"?>
<worksheet><sheetData>
${row(1, [
  { r: 'A1', t: 's', v: 0 },
  { r: 'B1', t: 's', v: 1 },
  { r: 'C1', t: 's', v: 2 },
  { r: 'D1', t: 's', v: 3 },
  { r: 'E1', t: 's', v: 4 },
])}
${row(2, [
  { r: 'A2', t: 's', v: 5 },
  { r: 'B2', s: 1, v: 50000 },
  { r: 'C2', s: 1, v: 42000 },
  { r: 'D2', s: 1, f: 'C2-B2', v: -8000 },
  { r: 'E2', s: 2, f: 'C2/B2', v: 0.84 },
])}
${row(3, [
  { r: 'A3', t: 's', v: 6 },
  { r: 'B3', s: 1, v: 30000 },
  { r: 'C3', s: 1, v: 35000 },
  { r: 'D3', s: 1, f: 'C3-B3', v: 5000 },
  { r: 'E3', s: 2, f: 'C3/B3', v: 1.1666 },
])}
${row(4, [
  { r: 'A4', t: 's', v: 7 },
  { r: 'B4', s: 1, v: 20000 },
  { r: 'C4', s: 1, v: 18000 },
  { r: 'D4', s: 1, f: 'C4-B4', v: -2000 },
  { r: 'E4', s: 2, f: 'C4/B4', v: 0.9 },
])}
${row(6, [
  { r: 'A6', t: 's', v: 8 },
  { r: 'B6', s: 1, f: 'SUM(B2:B4)', v: 100000 },
  { r: 'C6', s: 1, f: 'SUM(C2:C4)', v: 95000 },
])}
${row(8, [
  { r: 'A8', t: 's', v: 9 },
  { r: 'B8', f: 'COUNTIF(D2:D4,"&gt;0")', v: 1 },
])}
${row(10, [
  { r: 'A10', t: 's', v: 10 },
  { r: 'B10', s: 3, v: 45566 },
])}
</sheetData></worksheet>`

export function sampleXlsxBytes(): Uint8Array {
  return zipSync({
    'xl/workbook.xml': strToU8(WORKBOOK),
    'xl/_rels/workbook.xml.rels': strToU8(RELS),
    'xl/sharedStrings.xml': strToU8(SHARED_XML),
    'xl/styles.xml': strToU8(STYLES),
    'xl/worksheets/sheet1.xml': strToU8(SHEET),
  })
}
