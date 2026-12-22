import { makeObjectMap } from '../../utils'

// Internal results of the last filter pass, read through `row.columnFilters` and
// `row.columnFiltersMeta`. This is not a general row state API. Rows with the
// same results can share one object, so other per-row data cannot go in it.

// A primitive, because an object read through a proxy (Vue `ref(row)`, the
// Alpine adapter) is no longer identical to itself. Must survive structuredClone.
export const UNSET: any = 0

export interface CleanToken {
  dirty: boolean
}

export interface RowFilterResults {
  _hasFilterAccessors?: boolean
  _filterResults?: FilterFlags | FilterMaps
  columnFilters: Record<string, any>
  columnFiltersMeta: Record<string, any>
}

export interface FilterFlags {
  bits: number
  ids: Array<string>
  token?: CleanToken
}

interface FilterMaps {
  bits?: undefined
  flags: any
  meta: any
  state: FilterFlags | undefined
  mId?: string
  mVal?: any
}

export interface FilterPass extends FilterFlags {
  parent: FilterPass | undefined
  row: RowFilterResults | undefined
  rowMaps: FilterMaps | undefined
  /** The flags the running filter replaced. Its own result still goes there. */
  replaced: Record<string, any> | undefined
  states: Array<FilterFlags | undefined>
  token: CleanToken
}

export const maxFilterBits = 29

let livePass: FilterPass | undefined

export function setFilterPass(pass: FilterPass | undefined): void {
  if (pass) {
    pass.parent = livePass
    livePass = pass
  } else if (livePass) {
    const prev = livePass.parent
    livePass.parent = undefined
    livePass = prev
  }
}

export function findLivePass(row: RowFilterResults): FilterPass | undefined {
  for (let p = livePass; p; p = p.parent) {
    if (p.row === row) return p
  }
  return undefined
}

function markDirty(token: CleanToken | undefined): void {
  if (token) token.dirty = true
  for (let p = livePass; p; p = p.parent) {
    p.token.dirty = true
  }
}

export function getPassResults(pass: FilterPass, bits: number): FilterFlags {
  return (pass.states[bits] ??= { bits, ids: pass.ids, token: pass.token })
}

function setMaps(
  row: RowFilterResults,
  flags: any,
  meta: any,
  state: FilterFlags | undefined,
): FilterMaps {
  const maps: FilterMaps = { flags, meta, state }
  const active = findLivePass(row)
  if (active) active.rowMaps = maps
  return (row._filterResults = maps)
}

function getMaps(row: RowFilterResults): FilterMaps {
  const active = findLivePass(row)
  const state = active ? (active.rowMaps ?? active) : row._filterResults
  return state && state.bits === undefined
    ? state
    : setMaps(row, UNSET, UNSET, state)
}

function readFlags(maps: FilterMaps): Record<string, any> {
  const flags = makeObjectMap<boolean>()
  const { state } = maps
  if (state) {
    const { bits, ids } = state
    for (let i = 0; bits >> i > 1; i++) {
      flags[ids[i]!] = ((bits >> i) & 1) === 1
    }
  }
  markDirty(state?.token)
  return flags
}

function readMeta(maps: FilterMaps): Record<string, any> {
  const m = makeObjectMap()
  if (maps.mId !== undefined) {
    m[maps.mId] = maps.mVal
    maps.mId = maps.mVal = undefined
  }
  return m
}

export function assignRowFilterResults(prototype: object): void {
  Object.defineProperties(prototype, {
    _hasFilterAccessors: { value: true },
    columnFilters: {
      configurable: true,
      enumerable: true,
      get(this: RowFilterResults) {
        const maps = getMaps(this)
        return maps.flags === UNSET
          ? (maps.flags = readFlags(maps))
          : maps.flags
      },
      set(this: RowFilterResults, flags: Record<string, any>) {
        const active = findLivePass(this)
        if (active) active.replaced ??= this.columnFilters
        const maps = getMaps(this)
        markDirty(maps.state?.token)
        setMaps(this, flags, this.columnFiltersMeta, maps.state)
      },
    },
    columnFiltersMeta: {
      configurable: true,
      enumerable: true,
      get(this: RowFilterResults) {
        const maps = getMaps(this)
        return maps.meta === UNSET ? (maps.meta = readMeta(maps)) : maps.meta
      },
      set(this: RowFilterResults, meta: Record<string, any>) {
        setMaps(this, this.columnFilters, meta, getMaps(this).state)
      },
    },
  })
}

export function initRowFilterResults(row: RowFilterResults): void {
  row._filterResults = undefined
}

export function shareRowFilterResults(
  clone: RowFilterResults,
  source: RowFilterResults,
): void {
  if (source._hasFilterAccessors) {
    clone._filterResults = getMaps(source)
  } else {
    clone.columnFilters = source.columnFilters
    clone.columnFiltersMeta = source.columnFiltersMeta
  }
}

export function getFilterFlagsMask(
  ids: Array<string>,
  filterIds: Array<string>,
): number {
  let mask = 0
  for (let i = 0; i < filterIds.length; i++) {
    const bit = ids.lastIndexOf(filterIds[i]!)
    if (bit >= 0) mask |= 1 << bit
  }
  return mask
}

function checkFlagsMap(
  flags: Record<string, any> | null | undefined,
  filterIds: Array<string>,
): boolean {
  if (!flags) return true
  for (let i = 0; i < filterIds.length; i++) {
    if (flags[filterIds[i]!] === false) return false
  }
  return true
}

export function createFilterFlagsPredicate(filterIds: Array<string>) {
  let maskIds: Array<string> | undefined
  let mask = 0
  return (row: RowFilterResults) => {
    let state = row._filterResults
    if (state && state.bits === undefined) {
      if (state.flags !== UNSET) return checkFlagsMap(state.flags, filterIds)
      state = state.state
    }
    if (!state) return checkFlagsMap(row.columnFilters, filterIds)
    if (state.ids !== maskIds) {
      mask = getFilterFlagsMask((maskIds = state.ids), filterIds)
    }
    return (state.bits & mask) === mask
  }
}
