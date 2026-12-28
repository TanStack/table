/**
 * The two majors have different types, so scenarios use the small part of the
 * table API that both share.
 */
export type Table = any
export type Lib = any

export type Feature =
  | 'columns'
  | 'expand'
  | 'facet'
  | 'filter'
  | 'group'
  | 'page'
  | 'select'
  | 'sort'

export interface TableConfig {
  data: Array<unknown>
  columns: Array<Record<string, unknown>>
  /** Features to register. v8 always bundles all of them. */
  uses?: Array<Feature>
  state?: Record<string, unknown>
  options?: Record<string, unknown>
}

export type Driver = (lib: Lib, config: TableConfig) => Table

export interface ScenarioContext {
  size: number
  major: 8 | 9
  lib: Lib
  create: (config: TableConfig) => Table
}

export interface ScenarioCase<TState> {
  /** Untimed. Builds what `run` needs, such as a table with its earlier stages done. */
  prepare: () => TState
  /** Timed. Returns the output that every version must agree on. A promise is awaited. */
  run: (state: TState) => unknown
}

export interface Scenario {
  id: string
  group: GroupId
  title: string
  /** What the x-axis counts */
  unit: string
  sizes: Array<number>
  v9Only?: boolean
  setup: (context: ScenarioContext) => ScenarioCase<any>
}

export const groups = {
  'real-use': 'Real use',
  'row-models': 'Row models',
  sort: 'Sort functions',
  filter: 'Filter functions',
  aggregation: 'Aggregation functions',
} as const

export type GroupId = keyof typeof groups
