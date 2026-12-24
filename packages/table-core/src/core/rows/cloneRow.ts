import { copyInstancePropertiesWithoutMemos } from '../../utils'
import type { Row } from '../../types/Row'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'

/**
 * Copies a row with everything set on it, except for its memoized results, and
 * gives the copy its own `subRows`.
 */
export function cloneRowWithSubRows<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  row: Row<TFeatures, TData>,
  subRows: Array<Row<TFeatures, TData>>,
): Row<TFeatures, TData> {
  // Preserve prototype chain so methods like getValue() remain accessible
  const clone = Object.create(Object.getPrototypeOf(row))
  copyInstancePropertiesWithoutMemos(clone, row)
  clone.subRows = subRows
  return clone
}
