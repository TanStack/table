import type { GroupId } from './types.ts'
import type { Version } from './versions.ts'

export type Role = Version['role']

/** `null` means the version crashed, ran out of memory or took too long. */
export interface Measurement {
  ms: number
  min: number
  max: number
  samples: number
  /** Bytes kept after garbage collection, not counting the data */
  heap: number
  hash: number
}

export interface ScenarioResult {
  id: string
  group: GroupId
  title: string
  unit: string
  sizes: Array<number>
  v9Only?: boolean
  /** One entry per size, in the same order */
  versions: Partial<Record<Role, Array<Measurement | null>>>
  /** The newest version's second run at the largest size */
  repeat?: Measurement | null
}

export interface Results {
  startedAt: string
  finishedAt?: string
  machine: string
  chromium: string
  versions: Array<{ role: Role; label: string }>
  /** Scenarios this run will measure */
  planned: number
  bundle: Partial<Record<Role, Record<string, number>>>
  scenarios: Array<ScenarioResult>
}
