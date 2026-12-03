/**
 * The v9 feature set the spreadsheet adapter composes. Kept in its own module
 * so both the projection (column typing) and the controller (table typing) can
 * refer to the same `SpreadsheetFeatures` type.
 */

import {
  cellSelectionFeature,
  cellSpanningFeature,
  createCoreRowModel,
  createSortedRowModel,
  rowSortingFeature,
  tableFeatures,
} from '@tanstack/table-core'
import { storeReactivityBindings } from '@tanstack/table-core/store-reactivity-bindings'

/** Construct a fresh feature map (row models are per-table, so build per call). */
export function makeSpreadsheetFeatures() {
  return tableFeatures({
    coreReactivityFeature: storeReactivityBindings(),
    cellSelectionFeature,
    cellSpanningFeature,
    rowSortingFeature,
    coreRowModel: createCoreRowModel(),
    sortedRowModel: createSortedRowModel(),
  })
}

/** The concrete feature-map type threaded through `Table`/`ColumnDef`. */
export type SpreadsheetFeatures = ReturnType<typeof makeSpreadsheetFeatures>
