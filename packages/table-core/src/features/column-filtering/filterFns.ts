import {
  FILTER_TAG_ARR_HAS,
  FILTER_TAG_CUSTOM,
  FILTER_TAG_ENDS_WITH,
  FILTER_TAG_EQUALS_STRING,
  FILTER_TAG_GT,
  FILTER_TAG_INCLUDES_STRING,
  FILTER_TAG_STARTS_WITH,
  createdFilterFns,
} from './builtInFilterFns'
import type { Row } from '../../types/Row'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'
import type {
  CreatedFilterFn,
  ExtractFilterMeta,
  FilterFnDef,
} from './columnFilteringFeature.types'

/* @__NO_SIDE_EFFECTS__ */
function buildFilterFn<
  TFeatures extends TableFeatures = any,
  TData extends RowData = any,
>(
  def: FilterFnDef<TFeatures, TData>,
  tag?: number,
): CreatedFilterFn<TFeatures, TData> {
  const filterFn: CreatedFilterFn<TFeatures, TData> = Object.assign(
    <TRowFeatures extends TableFeatures, TRowData extends RowData>(
      row: Row<TRowFeatures, TRowData>,
      columnId: string,
      filterValue: any,
      addMeta?: (meta: ExtractFilterMeta<TRowFeatures>) => void,
    ): boolean => {
      const rawValue = row.getValue(columnId)
      const dataValue = filterFn.resolveDataValue
        ? filterFn.resolveDataValue(rawValue)
        : rawValue
      // The def's comparator is typed against the factory's TFeatures/TData;
      // the caller's row generics are erased at this boundary.
      return filterFn.filter(
        dataValue,
        filterValue,
        row as any,
        columnId,
        addMeta as any,
      )
    },
    def,
  )
  createdFilterFns.set(filterFn, [tag, def])
  return filterFn
}

/**
 * Builds a `FilterFn` from a value-level comparator plus optional resolvers.
 *
 * The `filter` comparator receives the row's data value (already passed
 * through `resolveDataValue` when one is defined) and the filter value
 * (already passed through `resolveFilterValue` by the table). Keeping
 * normalization in the resolvers means a variant of an existing filter
 * function only has to swap the resolvers, not re-implement the comparison.
 *
 * The definition is attached to the returned function, so a variant can be
 * created by spreading a built-in filter function and overriding what differs:
 *
 * ```ts
 * const normalize = (value: unknown) =>
 *   String(value ?? '')
 *     .toLowerCase()
 *     .normalize('NFD')
 *     .replace(/\p{Diacritic}/gu, '')
 *
 * const includesStringIgnoreDiacritics = constructFilterFn({
 *   ...filterFn_includesString,
 *   resolveFilterValue: normalize,
 *   resolveDataValue: normalize,
 * })
 * ```
 *
 * Note: the table applies `resolveFilterValue` once per filter before any rows
 * are tested. When calling a filter function directly (outside of a table),
 * apply it yourself: `fn(row, columnId, fn.resolveFilterValue?.(value) ?? value)`.
 */
/* @__NO_SIDE_EFFECTS__ */
export function constructFilterFn<
  TFeatures extends TableFeatures = any,
  TData extends RowData = any,
>(def: FilterFnDef<TFeatures, TData>): CreatedFilterFn<TFeatures, TData> {
  return buildFilterFn(def, FILTER_TAG_CUSTOM)
}

// Shared resolver and autoRemove helpers

const testFalsy = (val: any) => val === undefined || val === null || val === ''
const autoRemoveBlankFlag = (val: any) => testFalsy(val) || val === false
const autoRemoveRange = (val: any) =>
  testFalsy(val) ||
  (Array.isArray(val) && testFalsy(val[0]) && testFalsy(val[1]))
const autoRemoveArray = (val: any) => testFalsy(val) || !val?.length
const resolveString = (val: any) => String(val)
const resolveDataString = (val: any) => (val == null ? undefined : String(val))
const resolveLowerString = (val: any) => String(val).toLowerCase()
const resolveDataLowerString = (val: any) =>
  val == null ? undefined : String(val).toLowerCase()

// Basic filters

/**
 * Keeps rows whose column value is strictly equal to the filter value.
 *
 * Uses JavaScript `===` comparison and auto-removes empty filter values.
 */
export const filterFn_equals = /* @__PURE__ */ buildFilterFn({
  filter: (dataValue, filterValue) => dataValue === filterValue,
  autoRemove: testFalsy,
})

/**
 * Keeps rows whose column value is loosely equal to the filter value.
 *
 * Uses JavaScript `==` comparison and auto-removes empty filter values. This is
 * useful for matching string input against numeric row values.
 */
export const filterFn_weakEquals = /* @__PURE__ */ buildFilterFn({
  filter: (dataValue, filterValue) => dataValue == filterValue,
  autoRemove: testFalsy,
})

// String filters

/**
 * Keeps rows whose stringified column value includes the filter text.
 *
 * Matching is case-sensitive and empty filter values are auto-removed.
 */
export const filterFn_includesStringSensitive = /* @__PURE__ */ buildFilterFn({
  filter: (dataValue, filterValue) => Boolean(dataValue?.includes(filterValue)),
  autoRemove: testFalsy,
  resolveFilterValue: resolveString,
  resolveDataValue: resolveDataString,
})

/**
 * Keeps rows whose stringified column value includes the filter text.
 *
 * Both values are lowercased before comparison, and empty filter values are
 * auto-removed.
 */
export const filterFn_includesString = /* @__PURE__ */ buildFilterFn(
  {
    filter: (dataValue, filterValue) =>
      Boolean(dataValue?.includes(filterValue)),
    autoRemove: testFalsy,
    resolveFilterValue: resolveLowerString,
    resolveDataValue: resolveDataLowerString,
  },
  FILTER_TAG_INCLUDES_STRING,
)

/**
 * Keeps rows whose stringified column value equals the filter text.
 *
 * Both values are lowercased before comparison, and empty filter values are
 * auto-removed.
 */
export const filterFn_equalsString = /* @__PURE__ */ buildFilterFn(
  {
    filter: (dataValue, filterValue) => dataValue === filterValue,
    autoRemove: testFalsy,
    resolveFilterValue: resolveLowerString,
    resolveDataValue: resolveDataLowerString,
  },
  FILTER_TAG_EQUALS_STRING,
)

/**
 * Keeps rows whose stringified column value exactly equals the filter text.
 *
 * Matching is case-sensitive and empty filter values are auto-removed.
 */
export const filterFn_equalsStringSensitive = /* @__PURE__ */ buildFilterFn({
  filter: (dataValue, filterValue) => dataValue === filterValue,
  autoRemove: testFalsy,
  resolveFilterValue: resolveString,
  resolveDataValue: resolveDataString,
})

/**
 * Keeps rows whose stringified column value starts with the filter text.
 *
 * Both values are lowercased before comparison, and empty filter values are
 * auto-removed.
 */
export const filterFn_startsWith = /* @__PURE__ */ buildFilterFn(
  {
    filter: (dataValue, filterValue) =>
      Boolean(dataValue?.startsWith(filterValue)),
    autoRemove: testFalsy,
    resolveFilterValue: resolveLowerString,
    resolveDataValue: resolveDataLowerString,
  },
  FILTER_TAG_STARTS_WITH,
)

/**
 * Keeps rows whose stringified column value ends with the filter text.
 *
 * Both values are lowercased before comparison, and empty filter values are
 * auto-removed.
 */
export const filterFn_endsWith = /* @__PURE__ */ buildFilterFn(
  {
    filter: (dataValue, filterValue) =>
      Boolean(dataValue?.endsWith(filterValue)),
    autoRemove: testFalsy,
    resolveFilterValue: resolveLowerString,
    resolveDataValue: resolveDataLowerString,
  },
  FILTER_TAG_ENDS_WITH,
)

// Blank filters

/**
 * Keeps rows whose column value is empty.
 *
 * A value is empty when it is nullish or stringifies to whitespace only. The
 * filter value acts as an on/off flag: `false` and blank values are
 * auto-removed.
 */
export const filterFn_empty = /* @__PURE__ */ buildFilterFn({
  filter: testValueEmpty,
  autoRemove: autoRemoveBlankFlag,
})

/**
 * Keeps rows whose column value is not empty.
 *
 * A value is empty when it is nullish or stringifies to whitespace only. The
 * filter value acts as an on/off flag: `false` and blank values are
 * auto-removed.
 */
export const filterFn_notEmpty = /* @__PURE__ */ buildFilterFn({
  filter: (dataValue) => !testValueEmpty(dataValue),
  autoRemove: autoRemoveBlankFlag,
})

// Number filters

/**
 * Keeps rows whose value is greater than the filter value.
 *
 * Numeric values are compared numerically when both sides can be coerced to
 * numbers; otherwise normalized strings are compared.
 */
export const filterFn_greaterThan = /* @__PURE__ */ buildFilterFn(
  {
    filter: compareGreaterThan,
    autoRemove: testFalsy,
  },
  FILTER_TAG_GT,
)

/**
 * Keeps rows whose value is greater than or equal to the filter value.
 *
 * Equality uses the same normalization as greater-than, so `30` equals `'30'`
 * and two `Date`s with the same time are equal. A blank row value is not
 * equal to `0`.
 */
export const filterFn_greaterThanOrEqualTo = /* @__PURE__ */ buildFilterFn({
  filter: compareGreaterThanOrEqualTo,
  autoRemove: testFalsy,
})

/**
 * Keeps rows whose value is less than the filter value.
 *
 * This is implemented as the inverse of greater-than-or-equal comparison.
 */
export const filterFn_lessThan = /* @__PURE__ */ buildFilterFn({
  filter: (dataValue, filterValue) =>
    !compareGreaterThanOrEqualTo(dataValue, filterValue),
  autoRemove: testFalsy,
})

/**
 * Keeps rows whose value is less than or equal to the filter value.
 *
 * This is implemented as the inverse of greater-than comparison.
 */
export const filterFn_lessThanOrEqualTo = /* @__PURE__ */ buildFilterFn({
  filter: (dataValue, filterValue) =>
    !compareGreaterThan(dataValue, filterValue),
  autoRemove: testFalsy,
})

// Range filters

/**
 * Keeps rows whose value falls between an exclusive min/max pair.
 *
 * Blank range endpoints are treated as open-ended.
 */
export const filterFn_between = /* @__PURE__ */ buildFilterFn({
  filter: (dataValue, filterValues: [unknown, unknown]) =>
    compareBetween(dataValue, filterValues, false),
  resolveFilterValue: (val: [any, any]) => toRange(val, 'between'),
  autoRemove: autoRemoveRange,
})

/**
 * Keeps rows whose value falls between an inclusive min/max pair.
 *
 * Blank range endpoints are treated as open-ended.
 */
export const filterFn_betweenInclusive = /* @__PURE__ */ buildFilterFn({
  filter: (dataValue, filterValues: [unknown, unknown]) =>
    compareBetween(dataValue, filterValues, true),
  resolveFilterValue: (val: [any, any]) => toRange(val, 'betweenInclusive'),
  autoRemove: autoRemoveRange,
})

/**
 * Keeps rows whose numeric value is inside an inclusive `[min, max]` range.
 *
 * Filter values are normalized so blank endpoints become open-ended and
 * reversed endpoints are swapped. Only real numbers can fall inside the
 * range: non-numeric row values (`null`, `undefined`, strings, booleans)
 * never match. A filter value that is not an array leaves the range fully
 * open and warns in development, instead of being split per character or
 * throwing.
 */
export const filterFn_inNumberRange = /* @__PURE__ */ buildFilterFn({
  filter: (dataValue: number, filterValue: [number, number]) =>
    typeof dataValue === 'number' && testInRange(dataValue, filterValue),
  resolveFilterValue: (val: [any, any]) => {
    const [min, max] = toRange(val, 'inNumberRange')
    return normalizeRange(parseRangeNumber(min), parseRangeNumber(max))
  },
  autoRemove: autoRemoveRange,
})

// Date filters

/**
 * Keeps rows whose date value is inside an inclusive `[min, max]` date range.
 *
 * Row values and range endpoints may be `Date` objects, timestamps, or
 * parseable date strings. Blank or invalid endpoints become open-ended and
 * reversed endpoints are swapped. Rows without a valid date never match. A
 * filter value that is not an array leaves the range fully open and warns in
 * development, instead of being split per character or throwing.
 */
export const filterFn_inDateRange = /* @__PURE__ */ buildFilterFn({
  filter: testInRange,
  resolveFilterValue: (val: [any, any]) => {
    const [min, max] = toRange(val, 'inDateRange')
    return normalizeRange(toDateTimestamp(min), toDateTimestamp(max))
  },
  resolveDataValue: toDateTimestamp,
  autoRemove: autoRemoveRange,
})

// Array filters

/**
 * Keeps rows whose scalar column value equals at least one filter value.
 */
export const filterFn_arrHas = /* @__PURE__ */ buildFilterFn(
  {
    filter: (dataValue, filterValue: Array<unknown>) => {
      for (let i = 0; i < filterValue.length; i++) {
        if (dataValue === filterValue[i]) {
          return true
        }
      }
      return false
    },
    autoRemove: autoRemoveArray,
  },
  FILTER_TAG_ARR_HAS,
)

/**
 * Keeps rows whose array or string column value includes at least one filter value.
 */
export const filterFn_arrIncludes = /* @__PURE__ */ buildFilterFn({
  filter: (dataValue, filterValue: Array<unknown>) => {
    if (typeof dataValue !== 'string' && !Array.isArray(dataValue)) {
      return false
    }
    for (let i = 0; i < filterValue.length; i++) {
      if (dataValue.includes(filterValue[i] as any)) return true
    }
    return false
  },
  autoRemove: autoRemoveArray,
})

/**
 * Keeps rows whose array column value includes every filter value.
 */
export const filterFn_arrIncludesAll = /* @__PURE__ */ buildFilterFn({
  filter: (dataValue, filterValue: Array<unknown>) => {
    if (!Array.isArray(dataValue)) return false
    for (let i = 0; i < filterValue.length; i++) {
      if (!dataValue.includes(filterValue[i])) {
        return false
      }
    }
    return true
  },
  autoRemove: autoRemoveArray,
})

/**
 * Keeps rows whose array column value includes at least one filter value.
 */
export const filterFn_arrIncludesSome = /* @__PURE__ */ buildFilterFn({
  filter: (dataValue, filterValue: Array<unknown>) => {
    if (!Array.isArray(dataValue)) return false
    for (let i = 0; i < filterValue.length; i++) {
      if (dataValue.includes(filterValue[i])) return true
    }
    return false
  },
  autoRemove: autoRemoveArray,
})

// Export

/**
 * The built-in filter function registry.
 *
 * Registering this full object opts out of tree-shaking: every built-in
 * filter function ends up in your bundle. Prefer importing the `filterFn_*`
 * functions you actually use and registering just those in the `filterFns`
 * slot, or passing them directly to the `filterFn` column option.
 *
 * @deprecated Import individual `filterFn_*` functions instead for a smaller
 * bundle. This export still works and is not going away in v9, but built-in
 * name resolution (including `filterFn: 'auto'`) only finds functions you
 * register yourself.
 */
export const filterFns = {
  arrIncludes: filterFn_arrIncludes,
  arrIncludesAll: filterFn_arrIncludesAll,
  arrHas: filterFn_arrHas,
  arrIncludesSome: filterFn_arrIncludesSome,
  between: filterFn_between,
  betweenInclusive: filterFn_betweenInclusive,
  empty: filterFn_empty,
  endsWith: filterFn_endsWith,
  equals: filterFn_equals,
  equalsString: filterFn_equalsString,
  equalsStringSensitive: filterFn_equalsStringSensitive,
  greaterThan: filterFn_greaterThan,
  greaterThanOrEqualTo: filterFn_greaterThanOrEqualTo,
  inDateRange: filterFn_inDateRange,
  inNumberRange: filterFn_inNumberRange,
  includesString: filterFn_includesString,
  includesStringSensitive: filterFn_includesStringSensitive,
  lessThan: filterFn_lessThan,
  lessThanOrEqualTo: filterFn_lessThanOrEqualTo,
  notEmpty: filterFn_notEmpty,
  startsWith: filterFn_startsWith,
  weakEquals: filterFn_weakEquals,
}

export type BuiltInFilterFn = keyof typeof filterFns

// Utils

function parseRangeNumber(val: any): number {
  return typeof val !== 'number' ? parseFloat(val) : val
}

/**
 * Reads a `[min, max]` filter value. `setFilterValue()` accepts anything at
 * runtime, and destructuring a string would split it per character (`'30'`
 * becomes `'3'` and `'0'`), while a number, boolean or `Date` would throw. A
 * value that is not an array becomes an open range instead.
 */
function toRange(val: any, filterFnName: string): [any, any] {
  if (Array.isArray(val)) {
    return val as [any, any]
  }

  if (process.env.NODE_ENV === 'development') {
    console.warn(
      `filterFn '${filterFnName}' expects a [min, max] tuple, received:`,
      val,
    )
  }

  return [undefined, undefined]
}

function normalizeRange(parsedMin: number, parsedMax: number) {
  const min = Number.isNaN(parsedMin) ? -Infinity : parsedMin
  const max = Number.isNaN(parsedMax) ? Infinity : parsedMax
  return min > max ? ([max, min] as const) : ([min, max] as const)
}

function testValueEmpty(v: any): boolean {
  return v == null || (typeof v !== 'number' && String(v).trim() === '')
}

function testInRange(dataValue: number, filterValue: [number, number]) {
  // Indexing is about twice as fast as destructuring here
  return dataValue >= filterValue[0] && dataValue <= filterValue[1]
}

function toDateTimestamp(value: any): number {
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'number') return value
  // Guard nullish and blank values explicitly: `new Date(null)` is the epoch,
  // not an invalid date.
  if (value == null || value === '') return NaN
  return typeof value === 'string'
    ? Date.parse(value)
    : new Date(value).getTime()
}

function compareValues(
  dataValue: any,
  filterValue: any,
  orEqual: boolean,
): boolean {
  const numericDataValue = dataValue == null ? 0 : Number(dataValue)
  const numericFilterValue = Number(filterValue)

  if (!Number.isNaN(numericFilterValue) && !Number.isNaN(numericDataValue)) {
    // An empty value compares as 0, but `>= 0` must not keep rows without a value
    return (
      numericDataValue > numericFilterValue ||
      (orEqual &&
        numericDataValue === numericFilterValue &&
        !testValueEmpty(dataValue))
    )
  }

  const stringDataValue = String(dataValue ?? '')
    .toLowerCase()
    .trim()
  const stringFilterValue = String(filterValue).toLowerCase().trim()
  return orEqual
    ? stringDataValue >= stringFilterValue
    : stringDataValue > stringFilterValue
}

function compareGreaterThan(dataValue: any, filterValue: any): boolean {
  return compareValues(dataValue, filterValue, false)
}

function compareGreaterThanOrEqualTo(dataValue: any, filterValue: any) {
  return (
    dataValue === filterValue || compareValues(dataValue, filterValue, true)
  )
}

function compareBetween(
  dataValue: any,
  filterValues: [unknown, unknown],
  inclusive: boolean,
): boolean {
  const min = filterValues[0]
  const hasMin = min !== '' && min !== undefined
  if (hasMin) {
    const passesMin = inclusive
      ? compareGreaterThanOrEqualTo(dataValue, min)
      : compareGreaterThan(dataValue, min)
    if (!passesMin) {
      return false
    }
  }

  const max = filterValues[1]
  if (max === '' || max === undefined) {
    return true
  }

  if (hasMin) {
    const numericMin = Number(min)
    const numericMax = Number(max)
    if (
      !Number.isNaN(numericMin) &&
      !Number.isNaN(numericMax) &&
      numericMin > numericMax
    ) {
      return true
    }
  }

  return inclusive
    ? !compareGreaterThan(dataValue, max)
    : !compareGreaterThanOrEqualTo(dataValue, max)
}
