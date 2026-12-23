import { warmInstanceShape } from '../../utils'
import { createRowValueCache } from './rowValue'
import type { Row } from '../../types/Row'
import type { Table_Internal } from '../../types/Table'
import type { TableFeatures } from '../../types/TableFeatures'
import type { RowData } from '../../types/type-utils'
import type { Row_CoreProperties } from './coreRowsFeature.types'

interface RowConstructor<
  TFeatures extends TableFeatures,
  TData extends RowData,
> {
  new (
    id: string,
    original: TData,
    index: number,
    depth: number,
    subRows: Array<Row<TFeatures, TData>>,
    parentId?: string,
  ): Row<TFeatures, TData>
  prototype: object
}

/**
 * Caches one constructor per table so that all its rows share a prototype.
 */
function getRowConstructor<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>): RowConstructor<TFeatures, TData> {
  if (!table._rowPrototype) {
    table._rowPrototype = { table }
    const features = Object.values(table._features)
    for (let i = 0; i < features.length; i++) {
      features[i]!.assignRowPrototype?.(table._rowPrototype, table)
    }
  }
  if (table._rowConstructor?.prototype !== table._rowPrototype) {
    // Assigning every field here lets engines store them together on the row.
    // It still invokes setters installed by features. Fields without a value
    // yet are declared too, so that setting them later keeps the row's layout.
    const RowConstructor = function (
      this: Row_CoreProperties<TFeatures, TData>,
      id: string,
      original: TData,
      index: number,
      depth: number,
      subRows: Array<Row<TFeatures, TData>>,
      parentId?: string,
    ) {
      this._cellsCache = undefined
      this._displayIndexCache = -1
      this._memoGetAllCells = undefined
      this._memoGetAllCellsByColumnId = undefined
      this._memos = undefined
      this._valuesCache = createRowValueCache()
      this.depth = depth
      this.id = id
      this.index = index
      this.original = original
      this.originalSubRows = undefined
      this.parentId = parentId
      this.subRows = subRows
    } as unknown as RowConstructor<TFeatures, TData>
    RowConstructor.prototype = table._rowPrototype
    table._rowConstructor = RowConstructor
  }
  return table._rowConstructor as RowConstructor<TFeatures, TData>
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
  const isFirstRow = !table._rowConstructor
  const row = new (getRowConstructor(table))(
    id,
    original,
    rowIndex,
    depth,
    subRows ?? [],
    parentId,
  )

  // Initialize instance-specific data (e.g., caches) for features that need it
  const initFns = table._rowInstanceInitFns
  for (let i = 0; i < initFns.length; i++) {
    initFns[i]!(row)
  }

  if (isFirstRow) warmInstanceShape(row)

  return row
}
