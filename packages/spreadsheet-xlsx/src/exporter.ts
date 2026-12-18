/**
 * Export a `@tanstack/spreadsheet-core` `Workbook` to `.xlsx` bytes.
 *
 * The mirror of the importer: formula text comes straight from `cell.input`,
 * the cached `<v>` from `cell.value`, and number formats from
 * `workbook.getFormat`, assembled into the minimal OOXML skeleton Excel needs
 * and zipped with fflate.
 *
 * Merges and defined names travel (they are core state). What does NOT travel
 * is the single shared list in `drops.ts` (the importer reports surviving drops
 * from the same source), so import and export cannot disagree about it.
 */

import { strToU8, zipSync } from 'fflate'
import { colOf, colToLetter, isErr, rowOf } from '@tanstack/spreadsheet-core'
import { BUILTIN_NUMFMTS } from './numfmt'
import type { Cell, CellValue, Workbook } from '@tanstack/spreadsheet-core'

const escText = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const escAttr = (s: string): string => escText(s).replace(/"/g, '&quot;')

const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const NS_R =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const REL =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

/** code -> builtin numFmtId, for reusing standard ids on export. */
const BUILTIN_BY_CODE: Record<string, number> = Object.fromEntries(
  Object.entries(BUILTIN_NUMFMTS).map(([id, code]) => [code, Number(id)]),
)

// ---------------------------------------------------------------------------
// Style table
// ---------------------------------------------------------------------------

class StyleTable {
  private readonly indexByCode = new Map<string, number>()
  private readonly custom: Array<{ id: number; code: string }> = []
  private readonly xfs: Array<number> = [0] // cellXf index 0 = default (numFmtId 0)
  private nextCustomId = 164

  /** Return the cellXf index for a format code (creating one if needed). */
  styleFor(code: string): number {
    const existing = this.indexByCode.get(code)
    if (existing !== undefined) return existing
    let numFmtId = BUILTIN_BY_CODE[code]
    if (numFmtId === undefined) {
      numFmtId = this.nextCustomId++
      this.custom.push({ id: numFmtId, code })
    }
    const idx = this.xfs.length
    this.xfs.push(numFmtId)
    this.indexByCode.set(code, idx)
    return idx
  }

  xml(): string {
    const numFmts = this.custom.length
      ? `<numFmts count="${this.custom.length}">${this.custom
          .map(
            (n) =>
              `<numFmt numFmtId="${n.id}" formatCode="${escAttr(n.code)}"/>`,
          )
          .join('')}</numFmts>`
      : ''
    const cellXfs = this.xfs
      .map((numFmtId) =>
        numFmtId === 0
          ? `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>`
          : `<xf numFmtId="${numFmtId}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`,
      )
      .join('')
    return (
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<styleSheet xmlns="${NS_MAIN}">` +
      numFmts +
      `<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>` +
      `<fills count="2"><fill><patternFill patternType="none"/></fill>` +
      `<fill><patternFill patternType="gray125"/></fill></fills>` +
      `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="${this.xfs.length}">${cellXfs}</cellXfs>` +
      `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
      `</styleSheet>`
    )
  }
}

// ---------------------------------------------------------------------------
// Cell / sheet XML
// ---------------------------------------------------------------------------

function cellXml(a1: string, cell: Cell, styleIdx: number | undefined): string {
  const attrs: Array<string> = [`r="${a1}"`]
  if (styleIdx) attrs.push(`s="${styleIdx}"`)
  let t: string | undefined
  let body = ''

  const v: CellValue = cell.value
  if (cell.kind === 'formula') {
    const f = cell.input.startsWith('=') ? cell.input.slice(1) : cell.input
    body += `<f>${escText(f)}</f>`
    if (typeof v === 'number') body += `<v>${v}</v>`
    else if (typeof v === 'boolean') {
      t = 'b'
      body += `<v>${v ? 1 : 0}</v>`
    } else if (isErr(v)) {
      t = 'e'
      body += `<v>${escText(v.code)}</v>`
    } else if (typeof v === 'string') {
      t = 'str'
      body += `<v>${escText(v)}</v>`
    }
    // null result: emit the formula with no cached value
  } else {
    if (typeof v === 'number') body += `<v>${v}</v>`
    else if (typeof v === 'boolean') {
      t = 'b'
      body += `<v>${v ? 1 : 0}</v>`
    } else if (isErr(v)) {
      t = 'e'
      body += `<v>${escText(v.code)}</v>`
    } else if (typeof v === 'string') {
      t = 'inlineStr'
      body += `<is><t xml:space="preserve">${escText(v)}</t></is>`
    } else return '' // null — nothing to write
  }

  if (t) attrs.push(`t="${t}"`)
  return `<c ${attrs.join(' ')}>${body}</c>`
}

function worksheetXml(
  rows: Array<{ n: number; cells: Array<string> }>,
  merges: Array<string>,
): string {
  const body = rows
    .map((row) => `<row r="${row.n}">${row.cells.join('')}</row>`)
    .join('')
  const mergeXml = merges.length
    ? `<mergeCells count="${merges.length}">${merges
        .map((ref) => `<mergeCell ref="${ref}"/>`)
        .join('')}</mergeCells>`
    : ''
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="${NS_MAIN}"><sheetData>${body}</sheetData>${mergeXml}</worksheet>`
  )
}

/** A merge {@link Rect} as an A1 range (`A1:C1`). */
function mergeRefOf(m: {
  r0: number
  c0: number
  r1: number
  c1: number
}): string {
  return `${colToLetter(m.c0)}${m.r0 + 1}:${colToLetter(m.c1)}${m.r1 + 1}`
}

// ---------------------------------------------------------------------------
// Package parts
// ---------------------------------------------------------------------------

function contentTypes(sheetCount: number): string {
  const sheets = Array.from(
    { length: sheetCount },
    (_, i) =>
      `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
  ).join('')
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    sheets +
    `</Types>`
  )
}

const ROOT_RELS =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  `<Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/>` +
  `</Relationships>`

function workbookXml(
  sheetNames: Array<string>,
  definedNames: Array<{ name: string; scope?: string; definition: string }>,
): string {
  const sheets = sheetNames
    .map(
      (name, i) =>
        `<sheet name="${escAttr(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
    )
    .join('')
  const names = definedNames.length
    ? `<definedNames>${definedNames
        .map((d) => {
          const local =
            d.scope !== undefined && sheetNames.indexOf(d.scope) >= 0
              ? ` localSheetId="${sheetNames.indexOf(d.scope)}"`
              : ''
          const body = d.definition.startsWith('=')
            ? d.definition.slice(1)
            : d.definition
          return `<definedName name="${escAttr(d.name)}"${local}>${escText(body)}</definedName>`
        })
        .join('')}</definedNames>`
    : ''
  // fullCalcOnLoad: Excel recalculates on open, so a cell we exported without a
  // cached value (e.g. a pending async cell) shows a real number, not 0.
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_R}"><sheets>${sheets}</sheets>` +
    names +
    `<calcPr fullCalcOnLoad="1"/></workbook>`
  )
}

function workbookRels(sheetCount: number): string {
  const sheetRels = Array.from(
    { length: sheetCount },
    (_, i) =>
      `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
  ).join('')
  const stylesRel = `<Relationship Id="rId${sheetCount + 1}" Type="${REL}/styles" Target="styles.xml"/>`
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    sheetRels +
    stylesRel +
    `</Relationships>`
  )
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export function exportXlsx(workbook: Workbook): Uint8Array {
  const sheetIds = workbook.atoms.sheets.get()
  const styles = new StyleTable()
  const files: Record<string, Uint8Array> = {}

  sheetIds.forEach((sheetId, i) => {
    const sheet = workbook.getSheet(sheetId)
    const byRow = new Map<
      number,
      Array<{ col: number; a1: string; xml: string }>
    >()

    if (sheet) {
      for (const key of sheet.keys()) {
        const row = rowOf(key)
        const col = colOf(key)
        const cell = sheet.get(key)!
        const a1 = colToLetter(col) + (row + 1)
        const code = workbook.getFormat({ sheet: sheetId, row, col })
        const styleIdx = code ? styles.styleFor(code) : undefined
        const xml = cellXml(a1, cell, styleIdx)
        if (xml === '') continue
        let list = byRow.get(row)
        if (!list) byRow.set(row, (list = []))
        list.push({ col, a1, xml })
      }
    }

    const rows = [...byRow.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([n, cells]) => ({
        n: n + 1, // A1 rows are 1-based
        cells: cells.sort((a, b) => a.col - b.col).map((c) => c.xml),
      }))

    const merges = workbook.getMerges(sheetId).map(mergeRefOf)
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(
      worksheetXml(rows, merges),
    )
  })

  files['[Content_Types].xml'] = strToU8(contentTypes(sheetIds.length))
  files['_rels/.rels'] = strToU8(ROOT_RELS)
  files['xl/workbook.xml'] = strToU8(
    workbookXml(sheetIds, workbook.listNames()),
  )
  files['xl/_rels/workbook.xml.rels'] = strToU8(workbookRels(sheetIds.length))
  files['xl/styles.xml'] = strToU8(styles.xml())

  return zipSync(files)
}
