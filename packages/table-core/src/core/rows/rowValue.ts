import { hasOwn } from '../../utils'
import type { Column } from '../../types/Column'
import type { Row } from '../../types/Row'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'

// Inherits nothing, so column ids such as `__proto__` stay plain keys.
const emptyPrototype: object = /* @__PURE__ */ Object.freeze(
  /* @__PURE__ */ Object.create(null),
)

// Every row creates these caches, and grouping fills in the same column keys
// across many rows. V8 stores `Object.create(null)` as a hash table, and
// `Object.setPrototypeOf` is slow per call. A shared empty prototype avoids
// both and lets rows share property layouts.
export function createRowValueCache(): Record<string, unknown> {
  return Object.create(emptyPrototype)
}

/** Reuse one accessor for the entire aggregation without bypassing row overrides. */
export function createValueReader<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(column: Column<TFeatures, TData>) {
  const { id, table } = column
  const method = (table as any)._coreGetValue
  return (row: Row<TFeatures, TData>) => {
    if (row.getValue !== method) return row.getValue(id)
    const cache = row._valuesCache
    if (hasOwn(cache, id)) return cache[id]
    if (!column.accessorFn) return undefined
    return (cache[id] = column.accessorFn(row.original, row.index))
  }
}
