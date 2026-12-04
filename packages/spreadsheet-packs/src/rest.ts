/**
 * REST data pack (Extension Spec §4.2). `REST.GET(url, jsonPath)` pulls a scalar
 * out of a JSON endpoint through the async scheduler. URLs and paths are plain
 * arguments, hence precedents: changing the URL cell refires exactly that cell's
 * dependents — there is no special "data connection" object in the core.
 *
 * `REST.TABLE` (a range-valued fetch) is intentionally *not* implemented here: it
 * spills into a staging sheet, which is the Tier-1 story in §6 (M12). The pure
 * pull-scalar case is what M10 proves.
 */

import type {
  AsyncPort,
  AsyncRequest,
  AsyncResult,
  CellValue,
  FunctionPack,
} from '@tanstack/spreadsheet-core'

/** Fetch + parse a URL to JSON. Injected so tests/hosts control I/O and auth. */
export type JsonFetcher = (url: string) => Promise<unknown>

export function restPack(opts: { version?: string } = {}): FunctionPack {
  const version = opts.version ?? '1'
  return {
    name: 'REST',
    version,
    functions: [
      {
        name: 'REST.GET',
        kind: 'async',
        minArgs: 1,
        maxArgs: 2,
        version,
        description:
          'Fetch a JSON endpoint and extract a scalar by dotted path.',
        returns: 'any',
        args: [
          { name: 'url', type: 'string' },
          { name: 'jsonPath', type: 'string', optional: true },
        ],
      },
    ],
  }
}

/**
 * Resolve `obj` at a dotted path like `data.items.0.price`. Returns `undefined`
 * if the path is missing. An empty/absent path returns the whole value.
 */
export function getPath(obj: unknown, path: string): unknown {
  if (!path) return obj
  let cur: unknown = obj
  for (const seg of path.split('.')) {
    if (cur == null) return undefined
    if (Array.isArray(cur)) {
      const i = Number(seg)
      cur = Number.isInteger(i) ? cur[i] : undefined
    } else if (typeof cur === 'object') {
      cur = (cur as Record<string, unknown>)[seg]
    } else {
      return undefined
    }
  }
  return cur
}

/** Coerce an extracted JSON value to a spreadsheet scalar. */
function toCell(v: unknown): CellValue {
  if (v === null || v === undefined) return null
  if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean')
    return v
  // objects/arrays aren't scalars — surface a value error rather than "[object]"
  return { kind: 'error', code: '#VALUE!' }
}

export interface RestPortOptions {
  /** Called with each URL fetched (for inspection/tests). */
  onFetch?: (url: string) => void
}

/**
 * A host {@link AsyncPort} that resolves `REST.GET` requests via `fetcher`.
 * Each request is an independent fetch (distinct URLs can't share a round trip),
 * but the scheduler still dedupes identical (url, path) call keys and caches
 * results, so only a changed URL cell refires.
 *
 * **SSRF warning.** The URL comes from a spreadsheet cell — i.e. from whoever
 * can edit the workbook. If you wire `fetcher` to a real `fetch` on a server,
 * you have built a server-side request proxy that will fetch any URL a cell
 * names (internal metadata endpoints, `file://`, localhost, …). On a server,
 * pass a `fetcher` that validates/allowlists the URL (scheme, host, port) before
 * fetching; keep unrestricted `fetch` to trusted/client-side use only.
 */
export function restPort(
  fetcher: JsonFetcher,
  opts: RestPortOptions = {},
): AsyncPort {
  return {
    async execute(
      _name: string,
      requests: Array<AsyncRequest>,
    ): Promise<Array<AsyncResult>> {
      return Promise.all(
        requests.map(async (req) => {
          const url = String(req.args[0] ?? '')
          const path = req.args[1] == null ? '' : String(req.args[1])
          try {
            opts.onFetch?.(url)
            const json = await fetcher(url)
            return { key: req.key, value: toCell(getPath(json, path)) }
          } catch (e) {
            // A fetch/parse failure is an honest error with a reachable reason —
            // not `#N/A` (which means "no match"). Per-request value, never a throw.
            const detail = e instanceof Error ? e.message : String(e)
            return {
              key: req.key,
              value: { kind: 'error', code: '#VALUE!', detail } as CellValue,
            }
          }
        }),
      )
    },
  }
}
