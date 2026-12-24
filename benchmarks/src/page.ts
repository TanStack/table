import { fingerprint } from './fingerprint.ts'
import { scenarios } from './scenarios/index.ts'
import type { Driver, Lib, ScenarioCase } from './types.ts'

declare const gc: () => void

const WARM_UP_MS = 150
const SAMPLE_MS = 400
const MIN_SAMPLES = 5
const MAX_SAMPLES = 40
/** Short runs repeat until a sample takes at least this long. */
const BATCH_MS = 2
const MAX_BATCH = 200
/** Keeps a batch of large tables from filling the page's memory. */
const MAX_PREPARE_MS = 250

export interface PageApi {
  setup: (id: string, size: number) => void
  measure: () => Promise<{
    ms: number
    min: number
    max: number
    samples: number
  }>
  /** Runs once and keeps the table and output alive for the heap reading. */
  hold: () => Promise<void>
  /** Hashes the held output. Call it after the heap reading, since it reads rows. */
  hash: () => number
}

const median = (values: Array<number>) => {
  const sorted = values.toSorted((a, b) => a - b)
  const middle = sorted.length >> 1
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2
}

/** Runs in the browser, with one version of the library per page. */
export function install(lib: Lib, driver: Driver, major: 8 | 9) {
  let current: ScenarioCase<unknown>
  let held: { state: unknown; output: unknown } | undefined

  // Every run gets a fresh table. Only `run` is timed.
  const sample = async (batch: number) => {
    const prepareStart = performance.now()
    const states = Array.from({ length: batch }, () => current.prepare())
    const prepareMs = (performance.now() - prepareStart) / batch
    // v8 queues microtasks that keep its tables alive. Without this pause, dead
    // tables from earlier samples pile up until the page runs out of memory.
    await new Promise((resolve) => setTimeout(resolve))
    gc()
    const start = performance.now()
    for (const state of states) {
      const output = current.run(state)
      if (output instanceof Promise) await output
    }
    return { ms: (performance.now() - start) / batch, prepareMs }
  }

  const api: PageApi = {
    setup: (id, size) => {
      const scenario = scenarios.find((item) => item.id === id)!
      current = scenario.setup({
        size,
        major,
        lib,
        create: (config) => driver(lib, config),
      })
    },
    measure: async () => {
      let batch = 1
      const warmUpEnd = performance.now() + WARM_UP_MS
      do {
        const { ms, prepareMs } = await sample(batch)
        const wanted = Math.min(MAX_BATCH, Math.ceil(BATCH_MS / ms))
        batch = Math.max(
          1,
          Math.min(wanted, Math.floor(MAX_PREPARE_MS / prepareMs)),
        )
      } while (performance.now() < warmUpEnd)

      const times: Array<number> = []
      const end = performance.now() + SAMPLE_MS
      while (
        times.length < MIN_SAMPLES ||
        (performance.now() < end && times.length < MAX_SAMPLES)
      ) {
        times.push((await sample(batch)).ms)
      }
      return {
        ms: median(times),
        min: Math.min(...times),
        max: Math.max(...times),
        samples: times.length,
      }
    },
    hold: async () => {
      const state = current.prepare()
      held = { state, output: await current.run(state) }
    },
    hash: () => fingerprint(held!.output),
  }
  Object.assign(window, { bench: api })
}
