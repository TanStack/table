import { hasOwn } from '../../utils'
import type { Column } from '../../types/Column'
import type { Row } from '../../types/Row'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'

// Grouping and aggregation populate the same column keys across many rows.
// Keep a null prototype while allowing V8 to share property layouts.
export function createRowValueCache(): Record<string, unknown> {
  return Object.setPrototypeOf({}, null)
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
