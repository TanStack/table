import { markConstructedSortFn } from './constructedSortFns'
import type { Row } from '../../types/Row'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'
import type { CreatedSortFn, SortFnDef } from './rowSortingFeature.types'

/**
 * Regular expression used to split mixed text and numeric chunks.
 *
 * The alphanumeric sort functions use these chunks for natural sorting of
 * strings like `item2` before `item10`.
 */
export const reSplitAlphaNumeric = /([0-9]+)/gm

/**
 * Builds a `SortFn` from a value-level comparator plus an optional
 * `resolveDataValue` normalizer.
 *
 * The `sort` comparator receives both rows' data values, each already passed
 * through `resolveDataValue` when one is defined. Keeping normalization in the
 * resolver means a variant of an existing sorting function only has to swap
 * the resolver, not re-implement the comparison.
 *
 * Make `resolveDataValue` depend only on the value it receives. The sorted row
 * model can reuse a primitive result for the rest of the sort.
 *
 * The definition is attached to the returned function, so a variant can be
 * created by spreading a built-in sorting function and overriding what
 * differs:
 *
 * ```ts
 * const stripDiacritics = (value: string) =>
 *   value.normalize('NFD').replace(/\p{Diacritic}/gu, '')
 *
 * const alphanumericIgnoreDiacritics = constructSortFn({
 *   ...sortFn_alphanumeric,
 *   resolveDataValue: (value) =>
 *     stripDiacritics(sortFn_alphanumeric.resolveDataValue!(value)),
 * })
 * ```
 */
/* @__NO_SIDE_EFFECTS__ */
export function constructSortFn<
  TFeatures extends TableFeatures = any,
  TData extends RowData = any,
>(def: SortFnDef<TFeatures, TData>): CreatedSortFn<TFeatures, TData> {
  const sortFn: CreatedSortFn<TFeatures, TData> = Object.assign(
    <TRowFeatures extends TableFeatures, TRowData extends RowData>(
      rowA: Row<TRowFeatures, TRowData>,
      rowB: Row<TRowFeatures, TRowData>,
      columnId: string,
    ): number => {
      let dataValueA = rowA.getValue(columnId)
      let dataValueB = rowB.getValue(columnId)
      const resolveDataValue = sortFn.resolveDataValue
      if (resolveDataValue) {
        dataValueA = resolveDataValue(dataValueA)
        dataValueB = resolveDataValue(dataValueB)
      }
      // The def's comparator is typed against the factory's TFeatures/TData;
      // the caller's row generics are erased at this boundary.
      return sortFn.sort(
        dataValueA,
        dataValueB,
        rowA as any,
        rowB as any,
        columnId,
      )
    },
    def,
  )
  return markConstructedSortFn(sortFn)
}

/**
 * Sorts rows with the built-in alphanumeric strategy.
 *
 * This comparator returns ascending-order results; descending order is applied by the sorting row model.
 */
export const sortFn_alphanumeric: CreatedSortFn<any, any> =
  /* @__PURE__ */ markConstructedSortFn(
    /* @__PURE__ */ Object.assign(
      <TRowFeatures extends TableFeatures, TRowData extends RowData>(
        rowA: Row<TRowFeatures, TRowData>,
        rowB: Row<TRowFeatures, TRowData>,
        columnId: string,
      ): number => {
        let dataValueA: any = rowA.getValue(columnId)
        let dataValueB: any = rowB.getValue(columnId)
        const resolveDataValue = sortFn_alphanumeric.resolveDataValue
        // A member was reassigned. Keep this in sync with `constructSortFn`: a
        // resolver may replace `sort`, so read it after resolving.
        if (
          resolveDataValue !== toLowerCase ||
          sortFn_alphanumeric.sort !== compareAlphanumeric
        ) {
          if (resolveDataValue) {
            dataValueA = resolveDataValue(dataValueA)
            dataValueB = resolveDataValue(dataValueB)
          }
          return sortFn_alphanumeric.sort(
            dataValueA,
            dataValueB,
            rowA as any,
            rowB as any,
            columnId,
          )
        }
        // The definition's result, without lowercasing two strings up front.
        // `toString` turns these integers into one run of digits each, and those
        // compare as numbers.
        return Number.isSafeInteger(dataValueA) &&
          Number.isSafeInteger(dataValueB) &&
          dataValueA >= 0 &&
          dataValueB >= 0
          ? compareBasic(dataValueA, dataValueB)
          : compareChunks(toString(dataValueA), toString(dataValueB), true)
      },
      { resolveDataValue: toLowerCase, sort: compareAlphanumeric },
    ),
  )

/**
 * Sorts rows with the built-in alphanumeric case sensitive strategy.
 *
 * This comparator returns ascending-order results; descending order is applied by the sorting row model.
 */
export const sortFn_alphanumericCaseSensitive = /* @__PURE__ */ constructSortFn(
  {
    resolveDataValue: toString,
    sort: compareAlphanumeric,
  },
)

// The text sort is more basic (less numeric support)
// but is much faster
/**
 * Sorts rows with the built-in text strategy.
 *
 * This comparator returns ascending-order results; descending order is applied by the sorting row model.
 */
export const sortFn_text = /* @__PURE__ */ constructSortFn({
  resolveDataValue: toLowerCase,
  sort: compareBasic,
})

// The text sort is more basic (less numeric support)
// but is much faster
/**
 * Sorts rows with the built-in text case sensitive strategy.
 *
 * This comparator returns ascending-order results; descending order is applied by the sorting row model.
 */
export const sortFn_textCaseSensitive = /* @__PURE__ */ constructSortFn({
  resolveDataValue: toString,
  sort: compareBasic,
})

/**
 * Sorts rows with the built-in datetime strategy.
 *
 * Invalid dates are ordered after valid ones.
 *
 * This comparator returns ascending-order results; descending order is applied by the sorting row model.
 */
export const sortFn_datetime = /* @__PURE__ */ constructSortFn({
  resolveDataValue: (dataValue) =>
    dataValue instanceof Date ? dataValue.getTime() : dataValue,
  // Can handle nullish values
  // Use > and < because == (and ===) doesn't work with
  // Date objects (would require calling getTime()).
  // An invalid date resolves to NaN, which is neither > nor < any other date.
  // Order it after the valid ones: if it tied with all of them, the comparator
  // would be inconsistent and the valid dates could end up out of order.
  sort: (dataValueA, dataValueB) =>
    dataValueA > dataValueB
      ? 1
      : dataValueA < dataValueB
        ? -1
        : Number(Number.isNaN(dataValueA)) - Number(Number.isNaN(dataValueB)),
})

/**
 * Sorts rows with the built-in basic strategy.
 *
 * This comparator returns ascending-order results; descending order is applied by the sorting row model.
 */
export const sortFn_basic = /* @__PURE__ */ constructSortFn({
  sort: (dataValueA, dataValueB) => {
    if (dataValueA === dataValueB) return 0
    if (dataValueA > dataValueB) return 1
    // Without this, NaN would sort before every other value and every other
    // value before it, which leaves the rest of the rows unsorted.
    if (Number.isNaN(dataValueA)) return Number.isNaN(dataValueB) ? 0 : 1
    return -1
  },
})

// Utils

function compareBasic(a: any, b: any) {
  return a === b ? 0 : a > b ? 1 : -1
}

function toString(a: any) {
  return typeof a === 'string'
    ? a
    : typeof a === 'number' && isFinite(a)
      ? String(a)
      : ''
}

function toLowerCase(a: any) {
  return toString(a).toLowerCase()
}

// Digits are char codes 48 to 57, the only ones that XOR with 48 to 9 or less
function isDigit(charCode: number) {
  return (charCode ^ 48) <= 9
}

// The `sort` member of the alphanumeric fns. It drops the row arguments, which
// would otherwise land in `ignoreCase`.
function compareAlphanumeric(a: string, b: string) {
  return compareChunks(a, b)
}

// A chunk is a run of digits or a run of anything else. Both strings are read
// once, from the start to the chunk that decides the comparison.
//
// With `ignoreCase`, the result equals comparing the lowercased strings, but
// nothing is lowercased up front. Characters that are the same in both
// strings lowercase the same way, so only a differing pair needs folding, and
// only ASCII is folded here. Two cases fall back to lowercasing both strings:
// a differing pair with a non-ASCII character, and a shared capital sigma
// (char code 931), the one character whose lowercase form depends on its
// neighbors.
function compareChunks(a: string, b: string, ignoreCase?: boolean): number {
  const aLen = a.length
  const bLen = b.length
  let ai = 0
  let bi = 0

  while (ai < aLen && bi < bLen) {
    let ac = a.charCodeAt(ai)
    let bc = b.charCodeAt(bi)

    if (!isDigit(ac)) {
      if (ac !== bc || ac === 931) {
        // After the first character both sides are inside a string chunk, so
        // a digit ends the shorter chunk, which sorts first. At the first
        // character it starts a number chunk, which sorts after a string.
        if (isDigit(bc)) {
          return ai ? 1 : -1
        }
        if (ignoreCase) {
          if (ac > 127 || bc > 127) {
            return compareChunks(a.toLowerCase(), b.toLowerCase())
          }
          // Fold ASCII capitals
          ac += ac > 64 && ac < 91 ? 32 : 0
          bc += bc > 64 && bc < 91 ? 32 : 0
        }
        if (ac !== bc) {
          return ac > bc ? 1 : -1
        }
      }
      ai++
      bi++
      continue
    }
    if (!isDigit(bc)) {
      return ai ? -1 : 1
    }

    // Both are number chunks
    const aStart = ai
    const bStart = bi
    let aNumber = ac - 48
    let bNumber = bc - 48
    while (++ai < aLen && isDigit((ac = a.charCodeAt(ai)))) {
      aNumber = aNumber * 10 + ac - 48
    }
    while (++bi < bLen && isDigit((bc = b.charCodeAt(bi)))) {
      bNumber = bNumber * 10 + bc - 48
    }
    // Adding digit by digit is exact up to 15 digits. When both numbers are
    // longer, compare their digits. When only one is, it is the larger one.
    if (aNumber >= 1e15 && bNumber >= 1e15) {
      const aDigits = a.slice(aStart, ai).replace(/^0+/, '')
      const bDigits = b.slice(bStart, bi).replace(/^0+/, '')
      if (aDigits !== bDigits) {
        return (
          aDigits.length === bDigits.length
            ? aDigits > bDigits
            : aDigits.length > bDigits.length
        )
          ? 1
          : -1
      }
    } else if (aNumber !== bNumber) {
      return aNumber > bNumber ? 1 : -1
    }
  }

  // One side is exhausted — compare the counts of remaining non-empty chunks
  return countRemainingChunks(a, ai) - countRemainingChunks(b, bi)
}

// Counts the chunks from `index` on. The loop above stops either at the start
// of a chunk or inside a string chunk that the other side has less of. That
// longer string chunk decides alone, so anything after it does not count.
function countRemainingChunks(str: string, index: number) {
  let count = 0
  let wasDigit = index ? isDigit(str.charCodeAt(index - 1)) : undefined
  for (; index < str.length; index++) {
    const digit = isDigit(str.charCodeAt(index))
    if (digit !== wasDigit) {
      count++
    } else if (!count) {
      return 1
    }
    wasDigit = digit
  }
  return count
}

// Exports

/**
 * The built-in sorting function registry.
 *
 * Registering this full object opts out of tree-shaking: every built-in
 * sorting function ends up in your bundle. Prefer importing the `sortFn_*`
 * functions you actually use and registering just those in the `sortFns`
 * slot, or passing them directly to the `sortFn` column option.
 *
 * @deprecated Import individual `sortFn_*` functions instead for a smaller
 * bundle. This export still works and is not going away in v9, but built-in
 * name resolution (including `sortFn: 'auto'`) only finds functions you
 * register yourself.
 */
export const sortFns = {
  alphanumeric: sortFn_alphanumeric,
  alphanumericCaseSensitive: sortFn_alphanumericCaseSensitive,
  basic: sortFn_basic,
  datetime: sortFn_datetime,
  text: sortFn_text,
  textCaseSensitive: sortFn_textCaseSensitive,
}

export type BuiltInSortFn = keyof typeof sortFns
