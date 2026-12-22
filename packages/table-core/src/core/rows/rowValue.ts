import { hasOwn } from '../../utils'
import type { Column } from '../../types/Column'
import type { Row } from '../../types/Row'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'

// Inherits nothing, so column ids such as `__proto__` stay plain keys.
const emptyPrototype: object = /* @__PURE__ */ Object.freeze(
  /* @__PURE__ */ Object.create(null),
)

// Every row has such a cache, and grouping fills in the same column keys
// across many rows. V8 stores `Object.create(null)` as a hash table, and
// `Object.setPrototypeOf` is slow per call. A shared empty prototype avoids
// both and lets rows share property layouts.
export function createRowValueCache(): Record<string, unknown> {
  return Object.create(emptyPrototype)
}

/** Where a row's unique values are kept, see `assignLazyRowValueCache`. */
export const uniqueValuesKey = /* @__PURE__ */ Symbol()

/**
 * Gives rows a second value cache that is only created when it is first read,
 * because most tables never use it.
 *
 * It lives inside `row._valuesCache`, under a symbol so that no column id can
 * collide with it. Copies of a row share that object, so they share this cache
 * too, no matter which of them reads it first.
 */
export function assignLazyRowValueCache(
  prototype: Record<string, any>,
  name: string,
  key: symbol,
): void {
  Object.defineProperty(prototype, name, {
    configurable: true,
    get(this: { _valuesCache?: Record<symbol, unknown> }) {
      const caches = this._valuesCache
      // Read it back, because a reactive row returns its own version of it
      if (caches) caches[key] ??= createRowValueCache()
      return caches?.[key]
    },
    set(this: { _valuesCache: Record<symbol, unknown> }, cache: unknown) {
      this._valuesCache[key] = cache
    },
  })
}

/** Reuse one accessor for the entire aggregation without bypassing row overrides. */
export function createValueReader<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(column: Column<TFeatures, TData>) {
  const { id, table } = column
  const method = (table as any)._coreGetValue
  return (row: Row<TFeatures, TData>) => {
    // Read once, because an override can be a getter
    const { getValue } = row
    if (getValue !== method) return getValue.call(row, id)
    const cache = row._valuesCache
    // Match row_getValue: a cached value is only reused while the column's
    // accessor is the one that produced it, and the accessor identity is
    // recorded so the two paths share cache entries instead of recomputing.
    // An entry with no recorded accessor was written directly to the cache
    // (editing UIs do this), so it is honored as-is.
    if (
      hasOwn(cache, id) &&
      (!hasOwn(row._accessorFnsCache, id) ||
        row._accessorFnsCache[id] === column.accessorFn)
    ) {
      return cache[id]
    }
    if (!column.accessorFn) return undefined
    const value = column.accessorFn(row.original, row.index)
    row._accessorFnsCache[id] = column.accessorFn
    cache[id] = value
    // Read it back, because a reactive row returns its own version of an object
    return cache[id]
  }
}
