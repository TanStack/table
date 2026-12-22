import { createRowValueCache } from './rowValue'
import type { Row } from '../../types/Row'
import type { Table_Internal } from '../../types/Table'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'
import type { Row_CoreProperties } from './coreRowsFeature.types'

interface RowConstructor {
  new (): object
  prototype: object
}

/**
 * Caches one constructor per table so that all its rows share a prototype.
 */
function getRowConstructor<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  table: Table_Internal<TFeatures, TData> & {
    _rowConstructor?: RowConstructor
  },
) {
  if (!table._rowPrototype) {
    table._rowPrototype = { table }
    const features = Object.values(table._features)
    for (let i = 0; i < features.length; i++) {
      features[i]!.assignRowPrototype?.(table._rowPrototype, table)
    }
  }
  // A constructor lets engines store the hot fields together on the row.
  // Assigning the fields below still invokes setters installed by features.
  if (table._rowConstructor?.prototype !== table._rowPrototype) {
    const RowConstructor = function () {} as unknown as RowConstructor
    RowConstructor.prototype = table._rowPrototype
    table._rowConstructor = RowConstructor
  }
  return table._rowConstructor
}

/**
 * Constructs a row instance from normalized table internals.
 *
 * This wires core properties, feature prototype APIs, and instance data used by table rendering and row-model operations.
 */
export const constructRow = <
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  table: Table_Internal<TFeatures, TData>,
  id: string,
  original: TData,
  rowIndex: number,
  depth: number,
  subRows?: Array<Row<TFeatures, TData>>,
  parentId?: string,
): Row<TFeatures, TData> => {
  const RowConstructor = getRowConstructor(table)
  const row = new RowConstructor() as Row_CoreProperties<TFeatures, TData>
  row._displayIndexCache = -1
  row._uniqueValuesCache = createRowValueCache()
  row._valuesCache = createRowValueCache()
  row.depth = depth
  row.id = id
  row.index = rowIndex
  row.original = original
  row.parentId = parentId
  row.subRows = subRows ?? []

  // Initialize instance-specific data (e.g., caches) for features that need it
  const initFns = table._rowInstanceInitFns
  for (let i = 0; i < initFns.length; i++) {
    initFns[i]!(row as Row<TFeatures, TData>)
  }

  return row as Row<TFeatures, TData>
}
