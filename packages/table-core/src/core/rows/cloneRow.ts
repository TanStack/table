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
  const prototype = Object.getPrototypeOf(row)
  const RowConstructor = row.table._rowConstructor
  // The table's constructor gives the copy the same layout as other rows. A row
  // with another prototype keeps that one, so its own methods still work.
  const clone: any =
    RowConstructor?.prototype === prototype
      ? new RowConstructor!(
          row.id,
          row.original,
          row.index,
          row.depth,
          subRows,
          row.parentId,
        )
      : Object.create(prototype)
  copyInstancePropertiesWithoutMemos(clone, row)
  clone.subRows = subRows
  return clone
}
