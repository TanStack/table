/**
 * M9 — pending value + async scheduler (§3 of the Extension Spec v0.2).
 *
 * Acceptance: an async test function taints dependents pending; resolution
 * re-invalidates + recalcs; dedupe/batching are verified by call counts; a
 * precedent change mid-flight discards the stale result; `settle()` resolves;
 * a saved cache reloads without refiring; a rejected request is negative-cached.
 */

import { describe, expect, it, vi } from 'vitest'
import { Workbook } from '../src/workbook'
import { isErr, isPending } from '../src/eval'
import type {
  AsyncPort,
  AsyncRequest,
  AsyncResult,
  FunctionPack,
} from '../src/ports'
import type { CellValue, Ref } from '../src/types'

// ---------------------------------------------------------------------------
// A mock async pack + a controllable port (deterministic, simulated latency)
// ---------------------------------------------------------------------------

/** DOUBLE(x) -> 2x, but async: results arrive through the scheduler. */
function asyncPack(): FunctionPack {
  return {
    name: 'ASYNC',
    version: '1',
    functions: [
      {
        name: 'ASYNC.DOUBLE',
        kind: 'async',
        minArgs: 1,
        maxArgs: 1,
        description: 'Double a number, asynchronously.',
        returns: 'number',
      },
    ],
  }
}

/**
 * A port whose resolutions are driven by the test. `execute` records each batch
 * and returns a promise the test releases via `flush()`. Counts executions
 * (batches) and total requests (round-trips) for the dedupe/batch assertions.
 */
function controllablePort() {
  let batches = 0
  let requests = 0
  const waiting: Array<() => void> = []
  const compute = (r: AsyncRequest): CellValue => Number(r.args[0]) * 2

  const port: AsyncPort = {
    execute(_name, reqs): Promise<Array<AsyncResult>> {
      batches++
      requests += reqs.length
      return new Promise((resolve) => {
        waiting.push(() =>
          resolve(reqs.map((r) => ({ key: r.key, value: compute(r) }))),
        )
      })
    },
  }
  return {
    port,
    get batches() {
      return batches
    },
    get requests() {
      return requests
    },
    /** Release all queued batches. */
    flush() {
      const pending = waiting.splice(0)
      for (const r of pending) r()
    },
  }
}

const ref = (row: number, col: number): Ref => ({ sheet: 's1', row, col })
function set(w: Workbook, ...e: Array<[number, number, string]>) {
  return w.applyPatches(e.flatMap(([r, c, i]) => w.setInput(ref(r, c), i)))
}
const val = (w: Workbook, r: number, c: number): CellValue =>
  w.getCell(ref(r, c))?.value ?? null

// ---------------------------------------------------------------------------
// Pending taint + resolution
// ---------------------------------------------------------------------------

describe('M9 pending value + resolution', () => {
  it('an async cell is pending and taints its dependents, then resolves', async () => {
    const io = controllablePort()
    const w = new Workbook({ packs: [asyncPack()], asyncPort: io.port })
    w.addSheet('s1')

    set(w, [0, 0, '21'], [0, 1, '=ASYNC.DOUBLE(A1)'], [0, 2, '=B1+1'])

    // before resolution: B1 pending, and its dependent C1 is pending too
    expect(isPending(val(w, 0, 1))).toBe(true)
    expect(isPending(val(w, 0, 2))).toBe(true)

    io.flush()
    await w.settle()

    expect(val(w, 0, 1)).toBe(42)
    expect(val(w, 0, 2)).toBe(43) // dependent recalculated after resolution
  })

  it('an aggregate over a range containing a pending cell is pending', async () => {
    const io = controllablePort()
    const w = new Workbook({ packs: [asyncPack()], asyncPort: io.port })
    w.addSheet('s1')
    set(
      w,
      [0, 0, '10'],
      [1, 0, '=ASYNC.DOUBLE(A1)'],
      [2, 0, '5'],
      [3, 0, '=SUM(A1:A3)'],
    )
    expect(isPending(val(w, 3, 0))).toBe(true)
    io.flush()
    await w.settle()
    expect(val(w, 3, 0)).toBe(10 + 20 + 5)
  })

  it('IFPENDING supplies a fallback until the value arrives; ISRESOLVED flips', async () => {
    const io = controllablePort()
    const w = new Workbook({ packs: [asyncPack()], asyncPort: io.port })
    w.addSheet('s1')
    set(
      w,
      [0, 0, '4'],
      [0, 1, '=ASYNC.DOUBLE(A1)'],
      [0, 2, '=IFPENDING(B1, -1)'],
      [0, 3, '=ISRESOLVED(B1)'],
    )
    expect(val(w, 0, 2)).toBe(-1)
    expect(val(w, 0, 3)).toBe(false)
    io.flush()
    await w.settle()
    expect(val(w, 0, 2)).toBe(8)
    expect(val(w, 0, 3)).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// Dedupe + batching
// ---------------------------------------------------------------------------

describe('M9 dedupe + batching', () => {
  it('fills a column down in ONE batch and dedupes identical args', async () => {
    const io = controllablePort()
    const w = new Workbook({ packs: [asyncPack()], asyncPort: io.port })
    w.addSheet('s1')
    // 5 rows, but two share the same argument (10) → 4 distinct call keys
    set(
      w,
      [0, 0, '10'],
      [0, 1, '=ASYNC.DOUBLE(A1)'],
      [1, 0, '20'],
      [1, 1, '=ASYNC.DOUBLE(A2)'],
      [2, 0, '30'],
      [2, 1, '=ASYNC.DOUBLE(A3)'],
      [3, 0, '40'],
      [3, 1, '=ASYNC.DOUBLE(A4)'],
      [4, 0, '10'],
      [4, 1, '=ASYNC.DOUBLE(A5)'],
    )
    io.flush()
    await w.settle()

    expect(io.batches).toBe(1) // one round trip for the whole column
    expect(io.requests).toBe(4) // 5 cells, but arg 10 deduped → 4 requests
    expect(val(w, 0, 1)).toBe(20)
    expect(val(w, 4, 1)).toBe(20) // the deduped cell still got its value
    expect(io.batches).toBe(1) // settling fired nothing new
  })

  it('does not re-fire a cached result on an unrelated recalc', async () => {
    const io = controllablePort()
    const w = new Workbook({ packs: [asyncPack()], asyncPort: io.port })
    w.addSheet('s1')
    set(w, [0, 0, '7'], [0, 1, '=ASYNC.DOUBLE(A1)'])
    io.flush()
    await w.settle()
    expect(io.requests).toBe(1)
    expect(val(w, 0, 1)).toBe(14)

    // edit an unrelated cell; the async cell must not re-request
    set(w, [5, 5, '99'])
    io.flush()
    await w.settle()
    expect(io.requests).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// Race: precedent change mid-flight
// ---------------------------------------------------------------------------

describe('M9 race handling', () => {
  it('a precedent change mid-flight discards the stale result', async () => {
    const io = controllablePort()
    const w = new Workbook({ packs: [asyncPack()], asyncPort: io.port })
    w.addSheet('s1')
    set(w, [0, 0, '1'], [0, 1, '=ASYNC.DOUBLE(A1)']) // request for arg=1 in flight

    // change the precedent BEFORE the first request resolves → new key (arg=2)
    set(w, [0, 0, '2'])
    expect(isPending(val(w, 0, 1))).toBe(true)

    // release everything (both the stale arg=1 batch and the new arg=2 batch)
    io.flush()
    await w.settle()

    // the cell reflects the CURRENT precedent, never the superseded result
    expect(val(w, 0, 1)).toBe(4)
  })
})

// ---------------------------------------------------------------------------
// Persistence: reload from cache without refiring
// ---------------------------------------------------------------------------

describe('M9 persistence', () => {
  it('a reopened workbook renders the cached value without firing a request', async () => {
    const io = controllablePort()
    const w1 = new Workbook({ packs: [asyncPack()], asyncPort: io.port })
    w1.addSheet('s1')
    set(w1, [0, 0, '9'], [0, 1, '=ASYNC.DOUBLE(A1)'])
    io.flush()
    await w1.settle()
    expect(val(w1, 0, 1)).toBe(18)
    const saved = w1.exportAsyncCache()

    // reopen with the saved cache + a port that must NOT be called
    const port2: AsyncPort = {
      execute: vi.fn(async () => []),
    }
    const w2 = new Workbook({
      packs: [asyncPack()],
      asyncPort: port2,
      asyncCache: saved,
    })
    w2.addSheet('s1')
    set(w2, [0, 0, '9'], [0, 1, '=ASYNC.DOUBLE(A1)'])
    await w2.settle()

    expect(val(w2, 0, 1)).toBe(18) // from cache
    expect(port2.execute).not.toHaveBeenCalled()
  })
})

// ---------------------------------------------------------------------------
// Negative caching
// ---------------------------------------------------------------------------

describe('M9 negative caching', () => {
  it('a rejected batch becomes an error value and is not re-fired', async () => {
    let calls = 0
    const port: AsyncPort = {
      execute: async () => {
        calls++
        throw new Error('provider down')
      },
    }
    const w = new Workbook({ packs: [asyncPack()], asyncPort: port })
    w.addSheet('s1')
    set(w, [0, 0, '3'], [0, 1, '=ASYNC.DOUBLE(A1)'])
    await w.settle()

    expect(isErr(val(w, 0, 1))).toBe(true)
    expect(calls).toBe(1)

    // an unrelated recalc must not retry the failed request
    set(w, [9, 9, '1'])
    await w.settle()
    expect(calls).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// Budget
// ---------------------------------------------------------------------------

describe('M9 budget', () => {
  it('pauses requests past the budget (they stay pending, not errors)', async () => {
    const io = controllablePort()
    const w = new Workbook({
      packs: [asyncPack()],
      asyncPort: io.port,
      asyncBudget: 1,
    })
    w.addSheet('s1')
    set(
      w,
      [0, 0, '1'],
      [0, 1, '=ASYNC.DOUBLE(A1)'],
      [1, 0, '2'],
      [1, 1, '=ASYNC.DOUBLE(A2)'],
    )
    io.flush()
    await w.settle()

    const resolved = [val(w, 0, 1), val(w, 1, 1)]
    expect(resolved.filter((v) => v === 2 || v === 4)).toHaveLength(1) // one resolved
    expect(resolved.filter(isPending)).toHaveLength(1) // one paused (still pending)
    expect(w.asyncStats().paused).toBe(1)
  })
})
