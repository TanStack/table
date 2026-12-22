import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'
import type {
  AggregationContext,
  AggregationFnDef,
} from './rowAggregationFeature.types'

/**
 * Creates a typed context-based aggregation definition for a column or
 * aggregation-function registry.
 */
/* @__NO_SIDE_EFFECTS__ */
export function constructAggregationFn<
  TFeatures extends TableFeatures = any,
  TData extends RowData = any,
  TValue = unknown,
  TResult = unknown,
>(
  definition: AggregationFnDef<TFeatures, TData, TValue, TResult>,
): AggregationFnDef<TFeatures, TData, TValue, TResult> {
  return definition
}

type RangeValue = Date | number

type Extent = [RangeValue | undefined, RangeValue | undefined]
type Context = AggregationContext<any, any, unknown>

function sumResults({
  subRowResults,
}: {
  subRowResults: ReadonlyArray<number>
}) {
  let sum = 0
  for (let i = 0; i < subRowResults.length; i++) {
    const value = subRowResults[i]
    if (typeof value === 'number') sum += value
  }
  return sum
}

/**
 * Sums numeric selected-row values. Non-number values contribute zero. As in
 * the previous API, `NaN` is a number and therefore propagates through the sum.
 */
export const aggregationFn_sum = /* @__PURE__ */ constructAggregationFn<
  any,
  any,
  unknown,
  number
>({
  aggregate: (context) => {
    const rows = context.rows
    let sum = 0
    for (let i = 0; i < rows.length; i++) {
      const value = context.getValue(rows[i]!)
      sum += typeof value === 'number' ? value : 0
    }
    return sum
  },
  merge: sumResults,
})

// The first valid value selects the type and seeds both bounds, even for
// NaN. Keep the actual values so ties retain the first Date or signed zero.
function range(
  context: Context,
  results?: ReadonlyArray<RangeValue | undefined>,
): Extent {
  const rows = context.rows
  const length = results ? results.length : rows.length
  let min: RangeValue | undefined
  let max: RangeValue | undefined
  let low = 0
  let high = 0
  for (let i = 0; i < length; i++) {
    const value = results ? results[i] : context.getValue(rows[i]!)
    let comparable: number
    if (typeof value === 'number') {
      if (min instanceof Date) continue
      comparable = value
    } else {
      if (!(value instanceof Date) || typeof min === 'number') continue
      comparable = value.getTime()
      if (Number.isNaN(comparable)) continue
    }
    if (min === undefined || comparable < low) {
      min = value
      low = comparable
    }
    if (max === undefined || comparable > high) {
      max = value
      high = comparable
    }
  }
  return [min, max]
}

/** Finds the minimum numeric or Date value from the selected rows. */
export const aggregationFn_min = /* @__PURE__ */ constructAggregationFn<
  any,
  any,
  unknown,
  RangeValue | undefined
>({
  aggregate: (context) => range(context)[0],
  merge: (context) => range(context, context.subRowResults)[0],
})

/** Finds the maximum numeric or Date value from the selected rows. */
export const aggregationFn_max = /* @__PURE__ */ constructAggregationFn<
  any,
  any,
  unknown,
  RangeValue | undefined
>({
  aggregate: (context) => range(context)[1],
  merge: (context) => range(context, context.subRowResults)[1],
})

/** Finds both bounds, returning [undefined, undefined] for empty inputs. */
export const aggregationFn_extent = /* @__PURE__ */ constructAggregationFn<
  any,
  any,
  unknown,
  Extent
>({
  aggregate: (context) => range(context),
  merge: ({ subRowResults }) => {
    let min: RangeValue | undefined
    let max: RangeValue | undefined
    for (let i = 0; i < subRowResults.length; i++) {
      const extent = subRowResults[i]!
      const low = extent[0]
      const high = extent[1]
      if (low === undefined || high === undefined) continue
      if (
        typeof low !== 'number' &&
        (!(low instanceof Date) || Number.isNaN(low.getTime()))
      )
        continue
      if (min !== undefined && typeof min !== typeof low) continue
      if (min === undefined || rangeNumber(low) < rangeNumber(min)) min = low
      if (max === undefined || rangeNumber(high) > rangeNumber(max)) max = high
    }
    return [min, max]
  },
})

function rangeNumber(value: RangeValue) {
  return value instanceof Date ? value.getTime() : value
}

/**
 * Averages number and number-like row values. Nullish and non-numeric values
 * are ignored; other values retain the legacy unary-plus coercion behavior.
 */
export const aggregationFn_mean = /* @__PURE__ */ constructAggregationFn<
  any,
  any,
  unknown,
  number | undefined
>({
  aggregate: (context) => {
    const rows = context.rows
    let count = 0
    let sum = 0
    for (let i = 0; i < rows.length; i++) {
      const value = context.getValue(rows[i]!)
      if (value == null) continue
      const numberValue = typeof value === 'number' ? value : +value
      if (!Number.isNaN(numberValue)) {
        count++
        sum += numberValue
      }
    }
    if (!count) return undefined
    if (Number.isFinite(sum)) return sum / count

    // The sum overflowed, or a value is infinite. Divide before adding.
    let mean = 0
    for (let i = 0; i < rows.length; i++) {
      const value = context.getValue(rows[i]!) as any
      if (value != null && !Number.isNaN(+value)) mean += value / count
    }
    return mean
  },
})

/**
 * Computes the median of the numeric row values. Non-numeric values are
 * ignored, matching the `sum`/`min`/`max`/`mean` aggregations. Returns
 * `undefined` when no numeric values remain.
 */
export const aggregationFn_median = /* @__PURE__ */ constructAggregationFn<
  any,
  any,
  unknown,
  number | undefined
>({
  aggregate: (context) => {
    const rows = context.rows
    const values: Array<number> = []
    for (let i = 0; i < rows.length; i++) {
      const value = context.getValue(rows[i]!)
      if (typeof value === 'number') values.push(value)
    }
    if (!values.length) return undefined
    return median(values)
  },
})

// Select the upper middle element. Bound the total partition work before
// falling back to sort for poor pivots. NaN needs the original sort ordering.
function median(values: Array<number>) {
  const mid = Math.floor(values.length / 2)
  let left = 0
  let right = values.length - 1
  let budget = values.includes(NaN) ? 0 : values.length * 8
  while (left < right) {
    budget -= right - left + 1
    if (budget < 0) {
      values.sort((a, b) => a - b)
      return values.length % 2
        ? values[mid]
        : (values[mid - 1]! + values[mid]!) / 2
    }
    const pivot = values[Math.floor((left + right) / 2)]!
    let i = left
    let j = right
    while (i <= j) {
      while (values[i]! < pivot) i++
      while (values[j]! > pivot) j--
      if (i <= j) {
        const temp = values[i]!
        values[i++] = values[j]!
        values[j--] = temp
      }
    }
    if (mid <= j) right = j
    else if (mid >= i) left = i
    else break
  }
  if (values.length % 2) return values[mid]

  // The lower half is partitioned but not necessarily sorted.
  let lower = values[0]!
  for (let i = 1; i < mid; i++) {
    if (values[i]! > lower) lower = values[i]!
  }
  return (lower + values[mid]!) / 2
}

function distinct(context: Context) {
  const values = new Set<unknown>()
  for (let i = 0; i < context.rows.length; i++) {
    values.add(context.getValue(context.rows[i]!))
  }
  return values
}

/** Collects distinct row values using JavaScript `Set` semantics. */
export const aggregationFn_unique = /* @__PURE__ */ constructAggregationFn<
  any,
  any,
  unknown,
  Array<unknown>
>({
  aggregate: (context) => Array.from(distinct(context)),
})

/** Counts distinct row values using JavaScript `Set` semantics. */
export const aggregationFn_uniqueCount = /* @__PURE__ */ constructAggregationFn<
  any,
  any,
  unknown,
  number
>({
  aggregate: (context) => distinct(context).size,
})

/** Counts rows, independently of the column's values. */
export const aggregationFn_count = /* @__PURE__ */ constructAggregationFn<
  any,
  any,
  unknown,
  number
>({
  aggregate: ({ rows }) => rows.length,
  merge: sumResults,
})

/** Returns the first row's value, including a nullish value. */
export const aggregationFn_first = /* @__PURE__ */ constructAggregationFn<
  any,
  any,
  unknown,
  unknown
>({
  aggregate: (context) =>
    context.rows[0] ? context.getValue(context.rows[0]) : undefined,
  merge: ({ subRowResults }) => subRowResults[0],
})

/** Returns the last row's value, including a nullish value. */
export const aggregationFn_last = /* @__PURE__ */ constructAggregationFn<
  any,
  any,
  unknown,
  unknown
>({
  aggregate: (context) => {
    const row = context.rows[context.rows.length - 1]
    return row ? context.getValue(row) : undefined
  },
  merge: ({ subRowResults }) => subRowResults[subRowResults.length - 1],
})

/**
 * Full built-in registry. Register individual definitions for tree-shaking.
 *
 * @deprecated Import individual `aggregationFn_*` definitions instead for a
 * smaller bundle. This registry remains available for compatibility.
 */
export const aggregationFns = {
  sum: aggregationFn_sum,
  min: aggregationFn_min,
  max: aggregationFn_max,
  extent: aggregationFn_extent,
  mean: aggregationFn_mean,
  median: aggregationFn_median,
  unique: aggregationFn_unique,
  uniqueCount: aggregationFn_uniqueCount,
  count: aggregationFn_count,
  first: aggregationFn_first,
  last: aggregationFn_last,
}

export type BuiltInAggregationFn = keyof typeof aggregationFns
