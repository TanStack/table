import { describe, expect, it } from 'vitest'
import {
  aggregationFn_count,
  aggregationFn_extent,
  aggregationFn_first,
  aggregationFn_last,
  aggregationFn_max,
  aggregationFn_mean,
  aggregationFn_median,
  aggregationFn_min,
  aggregationFn_sum,
  aggregationFn_unique,
  aggregationFn_uniqueCount,
  aggregationFns,
} from '../../../src'

// Plain reference implementations of the documented built-in semantics. The
// built-ins are free to be implemented differently, but must agree with these
// on every input below.

type Range = Date | number

function rangeKind(value: unknown): 'date' | 'number' | undefined {
  if (typeof value === 'number' && !Number.isNaN(value)) return 'number'
  if (value instanceof Date && !Number.isNaN(value.getTime())) return 'date'
  return undefined
}

function rangeNumber(value: Range) {
  return value instanceof Date ? value.getTime() : value
}

function referenceRange(values: ReadonlyArray<unknown>, pick: 1 | -1) {
  let kind: 'date' | 'number' | undefined
  let result: Range | undefined
  for (const value of values) {
    const valueKind = rangeKind(value)
    if (!valueKind) continue
    if (kind === undefined) {
      kind = valueKind
      result = value as Range
      continue
    }
    if (valueKind !== kind) continue
    const difference = rangeNumber(value as Range) - rangeNumber(result!)
    if (pick === -1 ? difference < 0 : difference > 0) result = value as Range
  }
  return result
}

const reference = {
  sum: (values: ReadonlyArray<unknown>) => {
    let sum = 0
    for (const value of values) sum += typeof value === 'number' ? value : 0
    return sum
  },
  sumMerge: (values: ReadonlyArray<unknown>) => {
    let sum = 0
    for (const value of values) if (typeof value === 'number') sum += value
    return sum
  },
  min: (values: ReadonlyArray<unknown>) => referenceRange(values, -1),
  max: (values: ReadonlyArray<unknown>) => referenceRange(values, 1),
  extent: (values: ReadonlyArray<unknown>) => {
    const min = referenceRange(values, -1)
    if (min === undefined) return [undefined, undefined]
    return [min, referenceRange(values, 1)]
  },
  extentMerge: (extents: ReadonlyArray<ReadonlyArray<unknown>>) => {
    let kind: 'date' | 'number' | undefined
    let min: Range | undefined
    let max: Range | undefined
    for (const extent of extents) {
      const [low, high] = extent
      const valueKind = rangeKind(low)
      if (!valueKind || low === undefined || high === undefined) continue
      kind ??= valueKind
      if (kind !== valueKind) continue
      if (min === undefined) {
        min = low as Range
        max = high as Range
        continue
      }
      if (rangeNumber(low as Range) - rangeNumber(min) < 0) min = low as Range
      if (
        max === undefined ||
        rangeNumber(high as Range) - rangeNumber(max) > 0
      ) {
        max = high as Range
      }
    }
    return [min, max]
  },
  mean: (values: ReadonlyArray<unknown>) => {
    let count = 0
    let sum = 0
    for (const value of values) {
      if (value == null) continue
      const number = typeof value === 'number' ? value : +(value as any)
      if (Number.isNaN(number)) continue
      count++
      sum += number
    }
    return count ? sum / count : undefined
  },
  median: (values: ReadonlyArray<unknown>) => {
    const numbers = values.filter(
      (value): value is number =>
        typeof value === 'number' && !Number.isNaN(value),
    )
    if (!numbers.length) return undefined
    numbers.sort((a, b) => a - b)
    const mid = Math.floor(numbers.length / 2)
    return numbers.length % 2
      ? numbers[mid]
      : (numbers[mid - 1]! + numbers[mid]!) / 2
  },
  unique: (values: ReadonlyArray<unknown>) => Array.from(new Set(values)),
  uniqueCount: (values: ReadonlyArray<unknown>) => new Set(values).size,
}

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const sharedDates = Array.from(
  { length: 6 },
  (_, index) => new Date(Date.UTC(2024, index, 1 + index)),
)
const sharedObject = { label: 'shared' }

function mixedValue(random: () => number): unknown {
  const pick = Math.floor(random() * 22)
  switch (pick) {
    case 0:
      return null
    case 1:
      return undefined
    case 2:
      return Number.NaN
    case 3:
      return Infinity
    case 4:
      return -Infinity
    case 5:
      return 0
    case 6:
      return -0
    case 7:
      return String(Math.floor(random() * 100))
    case 8:
      return 'not a number'
    case 9:
      return ''
    case 10:
      return random() < 0.5
    case 11:
      return sharedDates[Math.floor(random() * sharedDates.length)]
    case 12:
      return new Date(Number.NaN)
    case 13:
      return new Date(Date.UTC(2020, 0, 1) + Math.floor(random() * 1e10))
    case 14:
      return sharedObject
    case 15:
      return [1]
    case 16:
      return Number.MAX_VALUE * (random() < 0.5 ? 1 : -1)
    case 17:
      return Number.MIN_VALUE
    default:
      return Math.round((random() - 0.5) * 2000) / 10
  }
}

function numericValue(random: () => number): unknown {
  const pick = Math.floor(random() * 10)
  if (pick === 0) return null
  if (pick === 1) return 'text'
  if (pick === 2) return Math.floor(random() * 5) // duplicates
  return Math.round((random() - 0.5) * 20000) / 100
}

function context(values: ReadonlyArray<unknown>) {
  const rows = values.map((value, index) => ({
    id: String(index),
    getValue: () => value,
  }))
  let getValueCalls = 0
  return {
    ctx: {
      column: { id: 'value' },
      columnId: 'value',
      getValue: (row: any) => {
        getValueCalls++
        return row.getValue('value')
      },
      maxDepth: 0,
      rows,
      table: {},
    } as any,
    rows,
    getValueCalls: () => getValueCalls,
  }
}

function mergeContext(subRowResults: ReadonlyArray<unknown>) {
  return {
    ...context([]).ctx,
    subRowResults,
    subRows: subRowResults.map((_, index) => ({ id: String(index) })),
  }
}

function inputs(
  seed: number,
  makeValue: (random: () => number) => unknown,
  sizes: ReadonlyArray<number> = [0, 1, 2, 3, 7, 32, 257],
) {
  const random = mulberry32(seed)
  const result: Array<Array<unknown>> = []
  for (const size of sizes) {
    for (let repeat = 0; repeat < 8; repeat++) {
      result.push(Array.from({ length: size }, () => makeValue(random)))
    }
  }
  return result
}

const mixedInputs = inputs(1, mixedValue)
const numericInputs = inputs(2, numericValue)
const allInputs = [...mixedInputs, ...numericInputs]

describe('built-in aggregation fns agree with reference semantics', () => {
  it('sum', () => {
    for (const values of allInputs) {
      expect(aggregationFn_sum.aggregate(context(values).ctx)).toBe(
        reference.sum(values),
      )
      expect(aggregationFn_sum.merge!(mergeContext(values))).toBe(
        reference.sumMerge(values),
      )
    }
  })

  it('min / max keep the first valid kind and identity, and skip NaN', () => {
    for (const values of allInputs) {
      expect(aggregationFn_min.aggregate(context(values).ctx)).toBe(
        reference.min(values),
      )
      expect(aggregationFn_max.aggregate(context(values).ctx)).toBe(
        reference.max(values),
      )
      expect(aggregationFn_min.merge!(mergeContext(values))).toBe(
        reference.min(values),
      )
      expect(aggregationFn_max.merge!(mergeContext(values))).toBe(
        reference.max(values),
      )
    }
  })

  it('extent', () => {
    for (const values of allInputs) {
      const actual = aggregationFn_extent.aggregate(context(values).ctx)
      const expected = reference.extent(values)
      expect(actual).toHaveLength(2)
      expect(actual[0]).toBe(expected[0])
      expect(actual[1]).toBe(expected[1])
    }
  })

  it('extent merge over child extents', () => {
    const random = mulberry32(3)
    for (let i = 0; i < 200; i++) {
      const extents = Array.from({ length: Math.floor(random() * 6) }, () =>
        aggregationFn_extent.aggregate(
          context(
            Array.from({ length: Math.floor(random() * 5) }, () =>
              mixedValue(random),
            ),
          ).ctx,
        ),
      )
      const snapshot = extents.map((extent) => [...extent])
      const actual = aggregationFn_extent.merge!(mergeContext(extents))
      const expected = reference.extentMerge(extents)
      expect(actual[0]).toBe(expected[0])
      expect(actual[1]).toBe(expected[1])
      // Child results are cached on grouped rows; merging must not mutate them.
      expect(extents).toEqual(snapshot)
      for (const extent of extents) expect(actual).not.toBe(extent)
    }
  })

  it('mean', () => {
    for (const values of allInputs) {
      const actual = aggregationFn_mean.aggregate(context(values).ctx)
      const expected = reference.mean(values)
      if (typeof expected === 'number' && Number.isNaN(expected)) {
        expect(actual).toBeNaN()
      } else {
        expect(actual).toBe(expected)
      }
    }
  })

  it('median over numeric inputs without NaN or negative zero', () => {
    // NaN ordering and the sign of zero in median are engine-sort artifacts,
    // not part of the median contract, so they are excluded here.
    const clean = allInputs.map((values) =>
      values.filter(
        (value) =>
          !(typeof value === 'number' && Number.isNaN(value)) &&
          !Object.is(value, -0),
      ),
    )
    for (const values of clean) {
      const { ctx, rows } = context(values)
      const rowsBefore = [...rows]
      expect(aggregationFn_median.aggregate(ctx)).toBe(reference.median(values))
      // median must not reorder the caller's rows
      expect(rows).toEqual(rowsBefore)
    }
  })

  it('unique / uniqueCount use Set semantics and first-seen order', () => {
    for (const values of allInputs) {
      expect(aggregationFn_unique.aggregate(context(values).ctx)).toEqual(
        reference.unique(values),
      )
      expect(aggregationFn_uniqueCount.aggregate(context(values).ctx)).toBe(
        reference.uniqueCount(values),
      )
    }
    const unique = aggregationFn_unique.aggregate(
      context([sharedObject, Number.NaN, Number.NaN, 0, -0, sharedObject]).ctx,
    )
    expect(unique).toHaveLength(3)
    expect(unique[0]).toBe(sharedObject)
    expect(unique[1]).toBeNaN()
  })

  it('count, first and last', () => {
    for (const values of allInputs) {
      const { ctx, getValueCalls } = context(values)
      expect(aggregationFn_count.aggregate(ctx)).toBe(values.length)
      // count never needs cell values
      expect(getValueCalls()).toBe(0)
      expect(aggregationFn_count.merge!(mergeContext(values))).toBe(
        reference.sumMerge(values),
      )
      expect(aggregationFn_first.aggregate(context(values).ctx)).toBe(values[0])
      expect(aggregationFn_last.aggregate(context(values).ctx)).toBe(
        values[values.length - 1],
      )
      expect(aggregationFn_first.merge!(mergeContext(values))).toBe(values[0])
      expect(aggregationFn_last.merge!(mergeContext(values))).toBe(
        values[values.length - 1],
      )
    }
  })

  it('range fns return the original Date instances', () => {
    const [a, b, c] = sharedDates
    const values = [b, null, a, new Date(Number.NaN), c, 5]
    expect(aggregationFn_min.aggregate(context(values).ctx)).toBe(a)
    expect(aggregationFn_max.aggregate(context(values).ctx)).toBe(c)
    const extent = aggregationFn_extent.aggregate(context(values).ctx)
    expect(extent[0]).toBe(a)
    expect(extent[1]).toBe(c)
  })

  it('handles NaN, signed zero and infinities like the reference', () => {
    const cases: Array<Array<unknown>> = [
      [Number.NaN, 1, 2],
      [1, Number.NaN, 0],
      [0, -0],
      [-0, 0],
      [Infinity, Infinity, 1],
      [-Infinity, -Infinity],
      [Infinity, -Infinity],
      [new Date(Number.NaN), 3, sharedDates[0]],
    ]
    for (const values of cases) {
      expect(aggregationFn_min.aggregate(context(values).ctx)).toBe(
        reference.min(values),
      )
      expect(aggregationFn_max.aggregate(context(values).ctx)).toBe(
        reference.max(values),
      )
      const extent = aggregationFn_extent.aggregate(context(values).ctx)
      const expected = reference.extent(values)
      expect(extent[0]).toBe(expected[0])
      expect(extent[1]).toBe(expected[1])
    }
  })

  it('keeps the registry keys and identities', () => {
    expect(Object.keys(aggregationFns)).toEqual([
      'sum',
      'min',
      'max',
      'extent',
      'mean',
      'median',
      'unique',
      'uniqueCount',
      'count',
      'first',
      'last',
    ])
    expect(aggregationFns.sum).toBe(aggregationFn_sum)
    expect(aggregationFns.median).toBe(aggregationFn_median)
    expect(aggregationFn_mean.merge).toBeUndefined()
    expect(aggregationFn_median.merge).toBeUndefined()
    expect(aggregationFn_unique.merge).toBeUndefined()
    expect(aggregationFn_uniqueCount.merge).toBeUndefined()
  })
})
