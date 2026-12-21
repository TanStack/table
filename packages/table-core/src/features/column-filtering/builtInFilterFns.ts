import type { FilterFnDef } from './columnFilteringFeature.types'

// Internal built-in filter tags (private module — not re-exported by package index)
export const FILTER_TAG_CUSTOM = 0
export const FILTER_TAG_GT = 1
export const FILTER_TAG_IN_DATE_RANGE = 2
export const FILTER_TAG_ARR_HAS = 3
// Text tags encode anchor bits: bit 0 = ^ (start), bit 1 = $ (end)
export const FILTER_TAG_INCLUDES_STRING = 4
export const FILTER_TAG_STARTS_WITH = 5
export const FILTER_TAG_ENDS_WITH = 6
export const FILTER_TAG_EQUALS_STRING = 7

export type CreatedFilterFnMeta = readonly [
  tag: number | undefined,
  def: FilterFnDef<any, any>,
]

export const createdFilterFns = /* @__PURE__ */ new WeakMap<
  Function,
  CreatedFilterFnMeta
>()
