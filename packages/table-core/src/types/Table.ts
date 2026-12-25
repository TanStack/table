import type { ReadonlyStore } from '@tanstack/store'
import type { Table_Columns } from '../core/columns/coreColumnsFeature.types'
import type { Table_Headers } from '../core/headers/coreHeadersFeature.types'
import type { Table_RowModels } from '../core/row-models/coreRowModelsFeature.types'
import type { Table_Rows } from '../core/rows/coreRowsFeature.types'
import type {
  Atoms,
  Atoms_All,
  BaseAtoms,
  BaseAtoms_All,
  ExternalAtoms_All,
  Table_Table,
} from '../core/table/coreTablesFeature.types'
import type { Table_CellSelection } from '../features/cell-selection/cellSelectionFeature.types'
import type { Table_CellSpanning } from '../features/cell-spanning/cellSpanningFeature.types'
import type { Table_ColumnFaceting } from '../features/column-faceting/columnFacetingFeature.types'
import type { Table_ColumnFiltering } from '../features/column-filtering/columnFilteringFeature.types'
import type { Table_ColumnGrouping } from '../features/column-grouping/columnGroupingFeature.types'
import type { Table_ColumnOrdering } from '../features/column-ordering/columnOrderingFeature.types'
import type { Table_ColumnPinning } from '../features/column-pinning/columnPinningFeature.types'
import type { Table_ColumnResizing } from '../features/column-resizing/columnResizingFeature.types'
import type { Table_ColumnSizing } from '../features/column-sizing/columnSizingFeature.types'
import type { Table_ColumnVisibility } from '../features/column-visibility/columnVisibilityFeature.types'
import type { Table_GlobalFiltering } from '../features/global-filtering/globalFilteringFeature.types'
import type { Table_RowAggregation } from '../features/row-aggregation/rowAggregationFeature.types'
import type { Table_RowExpanding } from '../features/row-expanding/rowExpandingFeature.types'
import type { Table_RowPagination } from '../features/row-pagination/rowPaginationFeature.types'
import type { Table_RowPinning } from '../features/row-pinning/rowPinningFeature.types'
import type { Table_RowSelection } from '../features/row-selection/rowSelectionFeature.types'
import type { Table_RowSorting } from '../features/row-sorting/rowSortingFeature.types'
import type { CachedRowModel_All } from './RowModel'
import type { RowModelFns_All } from './RowModelFns'
import type { ExtractFeatureMapTypes, TableFeatures } from './TableFeatures'
import type { DebugOptions, TableOptions_All } from './TableOptions'
import type { TableState, TableState_All } from './TableState'
import type { RowData } from './type-utils'

/**
 * The core table object that only includes the core table functionality such as column, header, row, and table APIS.
 * No features are included.
 */
export interface Table_Core<
  in out TFeatures extends TableFeatures,
  in out TData extends RowData,
>
  extends
    Table_Table<TFeatures, TData>,
    Table_Columns<TFeatures, TData>,
    Table_Rows<TFeatures, TData>,
    Table_RowModels<TFeatures, TData>,
    Table_Headers<TFeatures, TData> {}

export interface Table_FeatureMap<
  in out TFeatures extends TableFeatures,
  in out TData extends RowData,
> {
  cellSelectionFeature: Table_CellSelection<TFeatures, TData>
  cellSpanningFeature: Table_CellSpanning<TFeatures, TData>
  columnFacetingFeature: Table_ColumnFaceting<TFeatures, TData>
  columnFilteringFeature: Table_ColumnFiltering
  columnGroupingFeature: Table_ColumnGrouping<TFeatures, TData>
  columnOrderingFeature: Table_ColumnOrdering<TFeatures, TData>
  columnPinningFeature: Table_ColumnPinning<TFeatures, TData>
  columnResizingFeature: Table_ColumnResizing
  columnSizingFeature: Table_ColumnSizing
  columnVisibilityFeature: Table_ColumnVisibility<TFeatures, TData>
  globalFilteringFeature: Table_GlobalFiltering<TFeatures, TData>
  rowAggregationFeature: Table_RowAggregation
  rowExpandingFeature: Table_RowExpanding<TFeatures, TData>
  rowPaginationFeature: Table_RowPagination<TFeatures, TData>
  rowPinningFeature: Table_RowPinning<TFeatures, TData>
  rowSelectionFeature: Table_RowSelection<TFeatures, TData>
  rowSortingFeature: Table_RowSorting<TFeatures, TData>
}

/**
 * The table object that includes both the core table functionality and the features that are enabled via the `features` table option.
 */
export type Table<
  TFeatures extends TableFeatures,
  TData extends RowData,
> = Table_Core<TFeatures, TData> &
  ExtractFeatureMapTypes<TFeatures, Table_FeatureMap<TFeatures, TData>>

/**
 * `Table` with the options, state, and row models widened to their
 * all-features types.
 *
 * `TableFeature` hooks receive this so a feature can read the options and state
 * it contributes itself, which `Table` alone cannot describe because its
 * members are narrowed to `TFeatures`.
 */
export type Table_All<
  TFeatures extends TableFeatures,
  TData extends RowData = any,
> = Table<TFeatures, TData> & {
  _rowModels: CachedRowModel_All<TFeatures, TData>
  _rowModelFns: RowModelFns_All<TFeatures, TData>
  options: DebugOptions<TableFeatures> &
    TableOptions_All<TFeatures, TData> & {
      state?: TableState_All
      initialState?: TableState_All
      atoms?: ExternalAtoms_All
    }
  initialState: TableState<TFeatures> & TableState_All
  baseAtoms: BaseAtoms<TFeatures> & BaseAtoms_All
  atoms: Atoms<TFeatures> & Atoms_All
  store: ReadonlyStore<TableState<TFeatures>> & ReadonlyStore<TableState_All>
}

/**
 * `Table_Table` members that `Table_Internal` re-declares with broadened
 * (all-features) types so internal code can read any feature's slots and
 * construction code can assign them.
 */
type Table_InternalBroadenedKeys =
  | '_rowModels'
  | '_rowModelFns'
  | 'options'
  | 'initialState'
  | 'store'

/**
 * Internal broad table shape used by feature implementations.
 */
export interface Table_Internal<
  in out TFeatures extends TableFeatures,
  in out TData extends RowData = any,
>
  extends
    Omit<Table_Table<TFeatures, TData>, Table_InternalBroadenedKeys>,
    Table_Columns<TFeatures, TData>,
    Table_Rows<TFeatures, TData>,
    Table_RowModels<TFeatures, TData>,
    Table_Headers<TFeatures, TData> {
  _rowModels: CachedRowModel_All<TFeatures, TData>
  _rowModelFns: RowModelFns_All<TFeatures, TData>
  options: DebugOptions<TableFeatures> &
    TableOptions_All<TFeatures, TData> & {
      state?: TableState_All
      initialState?: TableState_All
      atoms?: ExternalAtoms_All
    }
  initialState: TableState<TFeatures> & TableState_All
  baseAtoms: BaseAtoms<TFeatures> & BaseAtoms_All
  atoms: Atoms<TFeatures> & Atoms_All
  store: ReadonlyStore<TableState<TFeatures>> & ReadonlyStore<TableState_All>
}
