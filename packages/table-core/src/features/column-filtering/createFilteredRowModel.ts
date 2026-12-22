import { table_getColumn } from '../../core/columns/coreColumnsFeature.utils'
import {
  autoResetPageIndex,
  getCanGlobalFilter,
  getGlobalFilterFn,
} from '../../core/featureStubs'
import { hasOwn, makeObjectMap, skipFirstRun, tableMemo } from '../../utils'
import {
  FILTER_TAG_ARR_HAS,
  FILTER_TAG_CUSTOM,
  FILTER_TAG_GT,
  FILTER_TAG_INCLUDES_STRING,
  createdFilterFns,
} from './builtInFilterFns'
import { column_getFilterFn } from './columnFilteringFeature.utils'
import { filterRowsByFlags } from './filterRowsUtils'
import {
  UNSET,
  assignRowFilterResults,
  findLivePass,
  getFilterFlagsMask,
  getPassResults,
  maxFilterBits,
  setFilterPass,
} from './rowFilterResults'
import type { RowModel } from '../../core/row-models/coreRowModelsFeature.types'
import type { Column } from '../../types/Column'
import type { Row } from '../../types/Row'
import type { Table, Table_Internal } from '../../types/Table'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'
import type { CreatedFilterFnMeta } from './builtInFilterFns'
import type { FilterFn, FilterFnDef } from './columnFilteringFeature.types'
import type {
  CleanToken,
  FilterPass,
  RowFilterResults,
} from './rowFilterResults'

type ValueMatcher = (dataValue: any) => boolean

interface BaseRun<TFeatures extends TableFeatures, TData extends RowData> {
  fn: FilterFn<TFeatures, TData>
  matcher: ValueMatcher | null
  meta: CreatedFilterFnMeta | undefined
  val: unknown
}

interface ColumnRun<
  TFeatures extends TableFeatures,
  TData extends RowData,
> extends BaseRun<TFeatures, TData> {
  col: Column<TFeatures, TData, unknown>
}

/**
 * Creates a memoized filtered row model factory.
 *
 * The factory reads the relevant table state atoms and options, then returns a row model function used by the table row-model pipeline.
 *
 * Register the filter functions you use with the `filterFns` slot on the
 * `features` option:
 * `tableFeatures({ columnFilteringFeature, filteredRowModel: createFilteredRowModel(), filterFns: { includesString: filterFn_includesString } })`.
 * Importing individual `filterFn_*` functions keeps unused built-ins out of
 * your bundle; filter functions passed directly to the `filterFn` column
 * option need no registration at all.
 */
export function createFilteredRowModel<
  TFeatures extends TableFeatures,
  TData extends RowData = any,
>(): (table: Table<TFeatures, TData>) => () => RowModel<TFeatures, TData> {
  return (_table) => {
    const table = _table as unknown as Table_Internal<TFeatures, TData>
    return tableMemo({
      feature: 'columnFilteringFeature',
      table,
      fnName: 'table.getFilteredRowModel',
      memoDeps: () => [
        table.getPreFilteredRowModel(),
        table.atoms.columnFilters?.get(),
        table.atoms.globalFilter?.get(),
      ],
      fn: () => _createFilteredRowModel(table),
      onAfterUpdate: skipFirstRun(() => autoResetPageIndex(table)),
    })
  }
}

function partsIntact(fn: any, def: FilterFnDef<any, any>): boolean {
  return (
    fn.filter === def.filter && fn.resolveDataValue === def.resolveDataValue
  )
}

function isBuiltInMeta(
  fn: any,
  meta: CreatedFilterFnMeta | undefined,
): meta is CreatedFilterFnMeta {
  return (
    meta !== undefined &&
    meta[0] !== FILTER_TAG_CUSTOM &&
    partsIntact(fn, meta[1])
  )
}

function prepareRun<TFeatures extends TableFeatures, TData extends RowData>(
  fn: FilterFn<TFeatures, TData>,
  rawVal: unknown,
): BaseRun<TFeatures, TData> {
  return {
    fn,
    matcher: null,
    meta: createdFilterFns.get(fn),
    val: fn.resolveFilterValue?.(rawVal) ?? rawVal,
  }
}

function _createFilteredRowModel<
  TFeatures extends TableFeatures,
  TData extends RowData = any,
>(table: Table_Internal<TFeatures, TData>): RowModel<TFeatures, TData> {
  const rowModel = table.getPreFilteredRowModel()
  const columnFilters = table.atoms.columnFilters?.get()
  const globalFilter = table.atoms.globalFilter?.get()
  const hasGlobalFilter =
    globalFilter !== undefined && globalFilter !== null && globalFilter !== ''
  const t = table as any
  t._filteredClean = undefined
  const coreGetValue = t._coreGetValue
  const flatRows = rowModel.flatRows as Array<
    Row<TFeatures, TData> & RowFilterResults
  >

  // Install lazy accessors when createFilteredRowModel is used without
  // columnFilteringFeature (e.g. global-only filtering in JS).
  const rowProto = table._rowPrototype as RowFilterResults | undefined
  if (rowProto && !rowProto._hasFilterAccessors) {
    assignRowFilterResults(rowProto)
  }

  if (!rowModel.rows.length || (!columnFilters?.length && !hasGlobalFilter)) {
    for (let i = 0; i < flatRows.length; i++) {
      const row = flatRows[i]!
      if (row._hasFilterAccessors) {
        if (row._filterResults !== undefined) row._filterResults = undefined
      } else {
        row.columnFilters = makeObjectMap()
        row.columnFiltersMeta = makeObjectMap()
      }
    }
    return rowModel
  }

  const columnRuns: Array<ColumnRun<TFeatures, TData>> = []
  const passIds: Array<string> = []
  const filterableIds = columnFilters?.map((d) => d.id) ?? []
  let allBuiltIn = true
  let hasGlobalColId = false

  if (columnFilters) {
    for (let i = 0; i < columnFilters.length; i++) {
      const cf = columnFilters[i]!
      const col = table_getColumn(table, cf.id)
      const fn = col && column_getFilterFn(col)
      if (!fn) continue
      if (cf.id === '__global__') hasGlobalColId = true
      const run = prepareRun(fn, cf.value) as ColumnRun<TFeatures, TData>
      run.col = col
      if (!isBuiltInMeta(fn, run.meta)) allBuiltIn = false
      columnRuns.push(run)
      passIds.push(cf.id)
    }
  }

  let globalRun: BaseRun<TFeatures, TData> | undefined
  let globalColumns: Array<Column<TFeatures, TData, unknown>> = []

  if (hasGlobalFilter) {
    const fn = getGlobalFilterFn(table)
    if (fn) {
      globalColumns = table.getAllLeafColumns().filter(getCanGlobalFilter)
      if (globalColumns.length) {
        globalRun = prepareRun(fn, globalFilter)
        if (!isBuiltInMeta(fn, globalRun.meta)) allBuiltIn = false
        filterableIds.push('__global__')
        passIds.push('__global__')
      }
    }
  }

  for (let i = 0; i < columnRuns.length; i++) {
    columnRuns[i]!.matcher = compileRunMatcher(columnRuns[i]!, allBuiltIn)
  }
  if (globalRun) {
    globalRun.matcher = compileRunMatcher(globalRun, allBuiltIn)
  }

  const lazyFlags =
    passIds.length <= maxFilterBits && (!globalRun || !hasGlobalColId)
  const token: CleanToken = { dirty: !lazyFlags }
  const pass: FilterPass = {
    bits: 1,
    ids: passIds,
    parent: undefined,
    row: undefined,
    rowMaps: undefined,
    replaced: undefined,
    states: [],
    token,
  }

  const isFlat =
    lazyFlags &&
    !table.options.filterFromLeafRows &&
    rowModel.rows.length === flatRows.length

  let directResult: RowModel<TFeatures, TData> | null = null
  let startIndex = 0

  if (
    allBuiltIn &&
    isFlat &&
    rowProto &&
    coreGetValue !== undefined &&
    columnRuns.length === 1 &&
    !globalRun
  ) {
    const res = runSingleBuiltInFlat(
      pass,
      flatRows,
      rowModel.rows,
      columnRuns[0]!,
      coreGetValue,
    )
    if (typeof res === 'number') startIndex = res
    else directResult = res
  }

  if (!directResult) {
    const canDirect = isFlat && startIndex === 0
    const mask = canDirect ? getFilterFlagsMask(passIds, filterableIds) : 0
    directResult = runPass(
      pass,
      flatRows,
      rowModel.rows,
      columnRuns,
      globalColumns,
      globalRun,
      coreGetValue,
      lazyFlags,
      canDirect,
      mask,
      startIndex,
    )
  }

  const result =
    directResult && !token.dirty
      ? directResult
      : filterRowsByFlags(rowModel.rows, filterableIds, table)
  if (!token.dirty) t._filteredClean = [token, result]
  return result
}

function runSingleBuiltInFlat<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  pass: FilterPass,
  flatRows: Array<Row<TFeatures, TData> & RowFilterResults>,
  rootRows: Array<Row<TFeatures, TData>>,
  run: ColumnRun<TFeatures, TData>,
  coreGetValue: unknown,
): RowModel<TFeatures, TData> | number {
  const { col, fn } = run
  const matcher = run.matcher!
  const origDef = run.meta![1]
  const passState = getPassResults(pass, 3)
  const failState = getPassResults(pass, 2)
  const id = col.id
  const len = flatRows.length
  const rows: Array<Row<TFeatures, TData>> = []
  const rowsById = makeObjectMap<Row<TFeatures, TData>>()
  let i = 0
  try {
    for (; i < len; i++) {
      const row = flatRows[i]!
      if ((rootRows[i] as unknown) !== row || row.getValue !== coreGetValue) {
        return i
      }
      const cache = row._valuesCache
      let val: any
      if (hasOwn(cache, id)) {
        val = cache[id]
      } else {
        row._filterResults = undefined
        val = col.accessorFn
          ? (cache[id] = col.accessorFn(row.original, row.index))
          : undefined
        if (!partsIntact(fn, origDef)) {
          run.matcher = null
          return i
        }
      }
      const keep = matcher(val)
      row._filterResults = keep ? passState : failState
      if (keep) {
        rows.push(row)
        rowsById[row.id] = row
      }
    }
  } catch (err) {
    flatRows[i]!._filterResults = getPassResults(pass, 1)
    throw err
  }
  return { rows, flatRows: rows.slice(), rowsById }
}

function createAddMeta(row: RowFilterResults, id: string) {
  return (filterMeta: unknown) => {
    const active = findLivePass(row)
    if (active && !active.rowMaps) {
      active.rowMaps = row._filterResults = {
        flags: UNSET,
        meta: UNSET,
        state: active,
        mId: id,
        mVal: filterMeta,
      }
      return
    }
    const cur = ((
      row as { columnFiltersMeta?: Record<string, any> }
    ).columnFiltersMeta ??= makeObjectMap())
    cur[id] = filterMeta
  }
}

function evalRun<TFeatures extends TableFeatures, TData extends RowData>(
  run: BaseRun<TFeatures, TData>,
  col: Column<TFeatures, TData, unknown>,
  row: Row<TFeatures, TData> & RowFilterResults,
  coreGetValue: unknown,
): any {
  const { fn, matcher, meta, val } = run
  const id = col.id
  if (!meta) return fn(row, id, val, createAddMeta(row, id))
  const getValue = row.getValue
  let raw: any
  if (getValue !== coreGetValue) {
    raw = getValue.call(row, id)
  } else {
    const cache = row._valuesCache
    if (hasOwn(cache, id)) {
      raw = cache[id]
    } else {
      raw = col.accessorFn
        ? (cache[id] = col.accessorFn(row.original, row.index))
        : undefined
    }
  }
  if (matcher) {
    if (partsIntact(fn, meta[1])) {
      return matcher(raw)
    }
    run.matcher = null
  }
  const data = fn.resolveDataValue ? fn.resolveDataValue(raw) : raw
  return (fn as any).filter(data, val, row, id, createAddMeta(row, id))
}

function commitRowResults(pass: FilterPass, row: RowFilterResults): void {
  const state = getPassResults(pass, pass.bits)
  if (pass.rowMaps) pass.rowMaps.state = state
  else row._filterResults = state
}

function runPass<TFeatures extends TableFeatures, TData extends RowData>(
  pass: FilterPass,
  flatRows: Array<Row<TFeatures, TData> & RowFilterResults>,
  rootRows: Array<Row<TFeatures, TData>>,
  columnRuns: Array<ColumnRun<TFeatures, TData>>,
  globalColumns: Array<Column<TFeatures, TData, unknown>>,
  globalRun: BaseRun<TFeatures, TData> | undefined,
  coreGetValue: unknown,
  lazyFlags: boolean,
  isFlat: boolean,
  mask: number,
  startIndex: number,
): RowModel<TFeatures, TData> | null {
  const { token } = pass
  const len = flatRows.length
  const colLen = columnRuns.length
  const gLen = globalRun ? globalColumns.length : 0
  const rows: Array<Row<TFeatures, TData>> | null = isFlat ? [] : null
  const rowsById = isFlat ? makeObjectMap<Row<TFeatures, TData>>() : null

  setFilterPass(pass)
  try {
    for (let i = startIndex; i < len; i++) {
      const row = flatRows[i]!
      if (isFlat && (rootRows[i] as unknown) !== row) token.dirty = true
      const isNative = Boolean(row._hasFilterAccessors)
      if (!isNative) {
        pass.row = undefined
        token.dirty = true
        row.columnFilters = makeObjectMap()
        row.columnFiltersMeta = makeObjectMap()
      } else {
        pass.row = row
        pass.bits = 1
        pass.rowMaps = undefined
        if (!lazyFlags) {
          pass.rowMaps = row._filterResults = {
            flags: makeObjectMap(),
            meta: UNSET,
            state: pass,
          }
        }
      }

      for (let j = 0; j < colLen; j++) {
        const run = columnRuns[j]!
        // Read first, because the filter may replace a plain row's flags
        const plainFlags = isNative ? undefined : row.columnFilters
        const res = evalRun(run, run.col, row, coreGetValue)
        const flags =
          plainFlags ??
          pass.replaced ??
          (pass.rowMaps ? pass.rowMaps.flags : UNSET)
        if (flags !== UNSET) {
          flags[run.col.id] = res
          pass.replaced = undefined
        } else if (res !== true && res !== false) {
          row.columnFilters[run.col.id] = res
        } else {
          pass.bits += res ? 2 << j : 1 << j
        }
      }

      if (gLen) {
        let matched = false
        for (let c = 0; c < gLen; c++) {
          if (evalRun(globalRun!, globalColumns[c]!, row, coreGetValue)) {
            matched = true
            break
          }
        }
        const flags = isNative
          ? pass.rowMaps
            ? pass.rowMaps.flags
            : UNSET
          : row.columnFilters
        if (flags !== UNSET) {
          if (matched || flags.__global__ !== true) {
            flags.__global__ = matched
          }
        } else {
          pass.bits += matched ? 2 << colLen : 1 << colLen
        }
      }

      if (isNative) {
        pass.replaced = undefined
        commitRowResults(pass, row)
        if (rows && (pass.bits & mask) === mask) {
          rows.push(row)
          rowsById![row.id] = row
        }
      }
    }
    pass.row = undefined
  } finally {
    if (pass.row) {
      // A filter threw. Later filters have no bits, which would read as failed,
      // so turn the flags so far into a dictionary.
      void pass.row.columnFilters
      commitRowResults(pass, pass.row)
    }
    pass.row = pass.rowMaps = undefined
    setFilterPass(undefined)
  }

  return rows && !token.dirty
    ? { rows, flatRows: rows.slice(), rowsById: rowsById! }
    : null
}

// ---------------------------------------------------------------------------
// Built-in filter matcher compilation
// ---------------------------------------------------------------------------

// eslint-disable-next-line no-control-regex
const RE_LOWER_ASCII = /^[\x00-\x40\x5b-\x7f]{1,256}$/
const RE_FINITE_NUM = /^[0-9.+\-e]*$/

function compileRunMatcher(
  run: BaseRun<any, any>,
  allowSet: boolean,
): ValueMatcher | null {
  const { fn, meta, val } = run
  if (!isBuiltInMeta(fn, meta)) return null
  const [tag, { filter, resolveDataValue }] = meta
  const fnFilter = filter as (dataValue: any, filterValue: any) => boolean
  const fallback: ValueMatcher = resolveDataValue
    ? (v) => fnFilter(resolveDataValue(v), val)
    : (v) => fnFilter(v, val)

  if (tag === undefined) return fallback

  if (tag >= FILTER_TAG_INCLUDES_STRING) {
    if (typeof val !== 'string' || !RE_LOWER_ASCII.test(val)) {
      return fallback
    }
    const finiteCanMatch = RE_FINITE_NUM.test(val)
    // Only U+212A ('K' -> 'k') and U+0130 ('İ' -> 'i\u0307') map to ASCII
    // under toLowerCase(); U+0130 matches an ASCII needle only at the end
    // of an unanchored-right match (includesString / startsWith).
    let p = val
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/k/g, '[k\\u212a]')
    if (!(tag & 2)) p = p.replace(/i$/, '[i\\u0130]')
    if (tag & 1) p = `^${p}`
    if (tag & 2) p = `${p}$`
    const re = new RegExp(p, 'i')
    return (v) =>
      typeof v === 'string'
        ? re.test(v)
        : v != null &&
          (finiteCanMatch || !Number.isFinite(v)) &&
          re.test(String(v))
  }

  if (tag === FILTER_TAG_GT) {
    const numF = Number(val)
    let strF: string | undefined
    return (v) => {
      if (numF === numF) {
        const n = v == null ? 0 : Number(v)
        if (n === n) return n > numF
      }
      return (
        String(v ?? '')
          .toLowerCase()
          .trim() > (strF ??= String(val).toLowerCase().trim())
      )
    }
  }

  if (
    tag === FILTER_TAG_ARR_HAS &&
    allowSet &&
    Array.isArray(val) &&
    val.length >= 4
  ) {
    const set = new Set<unknown>()
    for (let i = 0; i < val.length; i++) {
      const item = val[i]
      // Set.has uses SameValueZero while arrHas uses ===, so exclude NaN
      if (item === item) set.add(item)
    }
    return (v) => set.has(v)
  }

  return fallback
}
