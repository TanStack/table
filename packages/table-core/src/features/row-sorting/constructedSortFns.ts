const constructedSortFns = /* @__PURE__ */ new WeakSet<Function>()

/**
 * Records that calling a sort function gives the same result as passing its own
 * `resolveDataValue` results to its own `sort`. The sorted row model then does
 * that itself, so it can keep the resolved values between comparisons.
 */
/* @__NO_SIDE_EFFECTS__ */
export function markConstructedSortFn<TSortFn extends Function>(
  sortFn: TSortFn,
): TSortFn {
  constructedSortFns.add(sortFn)
  return sortFn
}

/**
 * Whether a sort function was marked. Having a definition does not prove that.
 * `Object.assign(customSortFn, sortFn_text)` copies one that is never used.
 */
export function isConstructedSortFn(sortFn: Function): boolean {
  return constructedSortFns.has(sortFn)
}
