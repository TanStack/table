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
  metaHelper,
  rowSortingFeature,
  tableFeatures,
} from '@tanstack/table-core'
import { storeReactivityBindings } from '@tanstack/table-core/store-reactivity-bindings'
import type { SheetColumnMeta } from '@tanstack/spreadsheet-table-utils'

/** Construct a fresh feature map (row models are per-table, so build per call). */
export function makeSpreadsheetFeatures() {
  return tableFeatures({
    coreReactivityFeature: storeReactivityBindings(),
    cellSelectionFeature,
    cellSpanningFeature,
    rowSortingFeature,
    coreRowModel: createCoreRowModel(),
    sortedRowModel: createSortedRowModel(),
    // Per-table `columnMeta` slot: types `column.columnDef.meta` as
    // SheetColumnMeta for THIS table only, so the projection's `col`/`letter`
    // are fully typed without a global `ColumnMeta` augmentation that would
    // leak required members onto every unrelated table in a consumer app.
    columnMeta: metaHelper<SheetColumnMeta>(),
  })
}

/** The concrete feature-map type threaded through `Table`/`ColumnDef`. */
export type SpreadsheetFeatures = ReturnType<typeof makeSpreadsheetFeatures>
