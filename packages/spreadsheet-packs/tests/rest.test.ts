/**
 * M10 — REST pack (§4.2). Acceptance: `REST.GET` pulls a scalar from JSON, and
 * refires only when the URL cell changes (URLs are precedents, not a special
 * data-connection object).
 */

import { describe, expect, it } from 'vitest'
import { Workbook } from '@tanstack/spreadsheet-core'
import {
  composeAsyncPort,
  getPath,
  namespacedPort,
  restPack,
  restPort,
} from '../src/index'
import type { CellValue, Ref } from '@tanstack/spreadsheet-core'
import type { JsonFetcher } from '../src/index'

const ref = (row: number, col: number): Ref => ({ sheet: 's1', row, col })
const val = (w: Workbook, r: number, c: number): CellValue =>
  w.getCell(ref(r, c))?.value ?? null

const DB: Record<string, unknown> = {
  'https://api.test/a': { data: { price: 42, name: 'Alpha' } },
  'https://api.test/b': { data: { price: 99, name: 'Beta' } },
}

function makeFetcher() {
  const urls: Array<string> = []
  const fetcher: JsonFetcher = async (url) => {
    urls.push(url)
    if (!(url in DB)) throw new Error('404')
    return DB[url]
  }
  return { fetcher, urls }
}

describe('getPath', () => {
  it('resolves dotted paths, array indices, and missing segments', () => {
    const obj = { a: { b: [{ c: 7 }] }, list: [1, 2, 3] }
    expect(getPath(obj, 'a.b.0.c')).toBe(7)
    expect(getPath(obj, 'list.2')).toBe(3)
    expect(getPath(obj, 'a.missing.x')).toBeUndefined()
    expect(getPath(obj, '')).toBe(obj)
  })
})

describe('M10 REST pack', () => {
  it('fetches a scalar by json path and refires only on URL-cell change', async () => {
    const { fetcher, urls } = makeFetcher()
    const port = composeAsyncPort([namespacedPort('REST', restPort(fetcher))])
    const w = new Workbook({ packs: [restPack()], asyncPort: port })
    w.addSheet('s1')

    w.applyPatches([
      ...w.setInput(ref(0, 0), 'https://api.test/a'),
      ...w.setInput(ref(0, 1), '=REST.GET(A1, "data.price")'),
      ...w.setInput(ref(0, 2), '=B1 * 2'),
    ])
    await w.settle()
    expect(val(w, 0, 1)).toBe(42)
    expect(val(w, 0, 2)).toBe(84) // dependents of the REST cell recompute
    expect(urls).toEqual(['https://api.test/a'])

    // an unrelated edit must not refetch
    w.applyPatches(w.setInput(ref(5, 5), 'noise'))
    await w.settle()
    expect(urls).toEqual(['https://api.test/a'])

    // changing the URL cell refires exactly this dependent
    w.applyPatches(w.setInput(ref(0, 0), 'https://api.test/b'))
    await w.settle()
    expect(val(w, 0, 1)).toBe(99)
    expect(val(w, 0, 2)).toBe(198)
    expect(urls).toEqual(['https://api.test/a', 'https://api.test/b'])
  })

  it('a missing endpoint becomes a negative-cached error, not a refetch loop', async () => {
    const { fetcher, urls } = makeFetcher()
    const port = composeAsyncPort([namespacedPort('REST', restPort(fetcher))])
    const w = new Workbook({ packs: [restPack()], asyncPort: port })
    w.addSheet('s1')
    w.applyPatches([
      ...w.setInput(ref(0, 0), 'https://api.test/missing'),
      ...w.setInput(ref(0, 1), '=REST.GET(A1, "data.price")'),
    ])
    await w.settle()
    const v = val(w, 0, 1)
    // An honest failure code with a reachable reason — not a #N/A "no match" costume.
    expect(v !== null && typeof v === 'object' && v.kind === 'error').toBe(true)
    if (v !== null && typeof v === 'object' && v.kind === 'error') {
      expect(v.code).toBe('#VALUE!')
      expect(typeof v.detail).toBe('string')
    }

    w.applyPatches(w.setInput(ref(9, 9), 'noise'))
    await w.settle()
    expect(urls.filter((u) => u.endsWith('/missing'))).toHaveLength(1) // not retried
  })
})
