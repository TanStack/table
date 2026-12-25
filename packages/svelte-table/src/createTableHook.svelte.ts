import { createColumnHelper as coreCreateColumnHelper } from '@tanstack/table-core'
import { getContext } from 'svelte'
import AppCellSvelte from './AppCell.svelte'
import AppHeaderSvelte from './AppHeader.svelte'
import AppTableSvelte from './AppTable.svelte'
import FlexRenderSvelte from './FlexRender.svelte'
import {
  cellContextKey,
  headerContextKey,
  tableContextKey,
} from './context-keys.js'
import { createTable } from './createTable.svelte'
import { mergeObjects } from './merge-objects'
import type {
  AccessorFn,
  AccessorFnColumnDef,
  AccessorKeyColumnDef,
  Cell,
  CellContext,
  CellData,
  Column,
  ColumnDef,
  DeepKeys,
  DeepValue,
  DisplayColumnDef,
  GroupColumnDef,
  Header,
  IdentifiedColumnDef,
  NoInfer,
  Row,
  RowData,
  Table,
  TableFeatures,
  TableOptions,
} from '@tanstack/table-core'
import type { Component, Snippet } from 'svelte'
import type { SvelteTable } from './createTable.svelte'

export type ComponentType<T extends Record<string, any>> = Component<T>

// =============================================================================
// Enhanced Context Types with Pre-bound Components
// =============================================================================

/**
 * Enhanced CellContext with pre-bound cell components.
 * The `cell` property includes the registered cellComponents.
 */
export type AppCellContext<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData,
  TCellComponents extends Record<string, ComponentType<any>>,
> = {
  cell: Cell<TFeatures, TData, TValue> &
    TCellComponents & { FlexRender: typeof FlexRenderSvelte }
  column: Column<TFeatures, TData, TValue>
  getValue: CellContext<TFeatures, TData, TValue>['getValue']
  renderValue: CellContext<TFeatures, TData, TValue>['renderValue']
  row: Row<TFeatures, TData>
  table: Table<TFeatures, TData>
}

/**
 * Enhanced HeaderContext with pre-bound header components.
 * The `header` property includes the registered headerComponents.
 */
export type AppHeaderContext<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData,
  THeaderComponents extends Record<string, ComponentType<any>>,
> = {
  column: Column<TFeatures, TData, TValue>
  header: Header<TFeatures, TData, TValue> &
    THeaderComponents & { FlexRender: typeof FlexRenderSvelte }
  table: Table<TFeatures, TData>
}

// =============================================================================
// Enhanced Column Definition Types
// =============================================================================

/**
 * Template type for column definitions that can be a string or a function.
 */
export type AppColumnDefTemplate<TProps extends object> =
  | string
  | ((props: TProps) => any)

/**
 * Enhanced column definition base with pre-bound components in
 * cell/aggregatedCell/header/footer contexts.
 */
export type AppColumnDefBase<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData,
  TCellComponents extends Record<string, ComponentType<any>>,
  THeaderComponents extends Record<string, ComponentType<any>>,
> = Omit<
  IdentifiedColumnDef<TFeatures, TData, TValue>,
  'cell' | 'aggregatedCell' | 'header' | 'footer'
> & {
  cell?: AppColumnDefTemplate<
    AppCellContext<TFeatures, TData, TValue, TCellComponents>
  >
  aggregatedCell?: AppColumnDefTemplate<
    AppCellContext<TFeatures, TData, TValue, TCellComponents>
  >
  header?: AppColumnDefTemplate<
    AppHeaderContext<TFeatures, TData, TValue, THeaderComponents>
  >
  footer?: AppColumnDefTemplate<
    AppHeaderContext<TFeatures, TData, TValue, THeaderComponents>
  >
}

/**
 * Enhanced display column definition with pre-bound components.
 */
export type AppDisplayColumnDef<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TCellComponents extends Record<string, ComponentType<any>>,
  THeaderComponents extends Record<string, ComponentType<any>>,
> = Omit<
  DisplayColumnDef<TFeatures, TData, unknown>,
  'cell' | 'aggregatedCell' | 'header' | 'footer'
> & {
  cell?: AppColumnDefTemplate<
    AppCellContext<TFeatures, TData, unknown, TCellComponents>
  >
  aggregatedCell?: AppColumnDefTemplate<
    AppCellContext<TFeatures, TData, unknown, TCellComponents>
  >
  header?: AppColumnDefTemplate<
    AppHeaderContext<TFeatures, TData, unknown, THeaderComponents>
  >
  footer?: AppColumnDefTemplate<
    AppHeaderContext<TFeatures, TData, unknown, THeaderComponents>
  >
}

/**
 * Enhanced group column definition with pre-bound components.
 */
export type AppGroupColumnDef<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TCellComponents extends Record<string, ComponentType<any>>,
  THeaderComponents extends Record<string, ComponentType<any>>,
> = Omit<
  GroupColumnDef<TFeatures, TData, unknown>,
  'cell' | 'aggregatedCell' | 'header' | 'footer' | 'columns'
> & {
  cell?: AppColumnDefTemplate<
    AppCellContext<TFeatures, TData, unknown, TCellComponents>
  >
  aggregatedCell?: AppColumnDefTemplate<
    AppCellContext<TFeatures, TData, unknown, TCellComponents>
  >
  header?: AppColumnDefTemplate<
    AppHeaderContext<TFeatures, TData, unknown, THeaderComponents>
  >
  footer?: AppColumnDefTemplate<
    AppHeaderContext<TFeatures, TData, unknown, THeaderComponents>
  >
  columns?: ReadonlyArray<ColumnDef<TFeatures, TData, unknown>>
}

// =============================================================================
// Enhanced Column Helper Type
// =============================================================================

/**
 * Enhanced column helper with pre-bound components in cell/header/footer contexts.
 * This enables TypeScript to know about the registered components when defining columns.
 */
export type AppColumnHelper<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TCellComponents extends Record<string, ComponentType<any>>,
  THeaderComponents extends Record<string, ComponentType<any>>,
> = {
  /**
   * Creates a data column definition with an accessor key or function.
   * The cell, header, and footer contexts include pre-bound components.
   */
  accessor: <
    TAccessor extends AccessorFn<TData> | DeepKeys<TData>,
    TValue extends (TAccessor extends AccessorFn<TData, infer TReturn>
      ? TReturn
      : TAccessor extends DeepKeys<TData>
        ? DeepValue<TData, TAccessor>
        : never),
  >(
    accessor: TAccessor,
    column: TAccessor extends AccessorFn<TData>
      ? AppColumnDefBase<
          TFeatures,
          TData,
          TValue,
          TCellComponents,
          THeaderComponents
        > & { id: string }
      : AppColumnDefBase<
          TFeatures,
          TData,
          TValue,
          TCellComponents,
          THeaderComponents
        >,
  ) => TAccessor extends AccessorFn<TData>
    ? AccessorFnColumnDef<TFeatures, TData, TValue>
    : AccessorKeyColumnDef<TFeatures, TData, TValue>

  /**
   * Wraps an array of column definitions to preserve each column's individual TValue type.
   */
  columns: <TColumns extends ReadonlyArray<ColumnDef<TFeatures, TData, any>>>(
    columns: [...TColumns],
  ) => Array<ColumnDef<TFeatures, TData, any>> & [...TColumns]

  /**
   * Creates a display column definition for non-data columns.
   * The cell, header, and footer contexts include pre-bound components.
   */
  display: (
    column: AppDisplayColumnDef<
      TFeatures,
      TData,
      TCellComponents,
      THeaderComponents
    >,
  ) => DisplayColumnDef<TFeatures, TData, unknown>

  /**
   * Creates a group column definition with nested child columns.
   * The cell, header, and footer contexts include pre-bound components.
   */
  group: (
    column: AppGroupColumnDef<
      TFeatures,
      TData,
      TCellComponents,
      THeaderComponents
    >,
  ) => GroupColumnDef<TFeatures, TData, unknown>
}

// =============================================================================
// CreateTableHook Options
// =============================================================================

/**
 * Options for creating a table hook with pre-bound components and default table options.
 * Extends all TableOptions except 'columns' | 'data' | 'store' | 'state' | 'initialState'.
 */
export type CreateTableHookOptions<
  TFeatures extends TableFeatures,
  TTableComponents extends Record<string, ComponentType<any>>,
  TCellComponents extends Record<string, ComponentType<any>>,
  THeaderComponents extends Record<string, ComponentType<any>>,
> = Omit<
  TableOptions<TFeatures, any>,
  'columns' | 'data' | 'store' | 'state' | 'initialState'
> & {
  /**
   * Table-level components that need access to the table instance.
   * These are available directly on the table object returned by createAppTable.
   * Use `useTableContext()` inside these components.
   * @example { PaginationControls, GlobalFilter, RowCount }
   */
  tableComponents?: TTableComponents
  /**
   * Cell-level components that need access to the cell instance.
   * These are available on the cell object passed to AppCell's children.
   * Use `useCellContext()` inside these components.
   * @example { TextCell, NumberCell, DateCell, CurrencyCell }
   */
  cellComponents?: TCellComponents
  /**
   * Header-level components that need access to the header instance.
   * These are available on the header object passed to AppHeader/AppFooter's children.
   * Use `useHeaderContext()` inside these components.
   * @example { SortIndicator, ColumnFilter, ResizeHandle }
   */
  headerComponents?: THeaderComponents
}

// =============================================================================
// Extended Table Type
// =============================================================================

/**
 * Svelte-aware table returned by `createAppTable`, extended with the registered
 * table components and the `App*` context wrappers.
 */
export type AppSvelteTable<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TTableComponents extends Record<string, ComponentType<any>>,
  TCellComponents extends Record<string, ComponentType<any>>,
  THeaderComponents extends Record<string, ComponentType<any>>,
> = SvelteTable<TFeatures, TData> &
  NoInfer<TTableComponents> & {
    /**
     * Root wrapper component that provides table context.
     * @example
     * ```svelte
     * <table.AppTable>
     *   <table>...</table>
     * </table.AppTable>
     * ```
     */
    AppTable: Component<{ children: Snippet }>
    /**
     * Wraps a cell and provides cell context with pre-bound cellComponents.
     * @example
     * ```svelte
     * <table.AppCell cell={cell}>
     *   {#snippet children(c)}
     *     <td><c.TextCell /></td>
     *   {/snippet}
     * </table.AppCell>
     * ```
     */
    AppCell: Component<{
      cell: Cell<TFeatures, TData, any>
      children: Snippet<
        [
          Cell<TFeatures, TData, any> &
            NoInfer<TCellComponents> & { FlexRender: typeof FlexRenderSvelte },
        ]
      >
    }>
    /**
     * Wraps a header and provides header context with pre-bound headerComponents.
     * @example
     * ```svelte
     * <table.AppHeader header={header}>
     *   {#snippet children(h)}
     *     <th><h.SortIndicator /></th>
     *   {/snippet}
     * </table.AppHeader>
     * ```
     */
    AppHeader: Component<{
      header: Header<TFeatures, TData, any>
      children: Snippet<
        [
          Header<TFeatures, TData, any> &
            NoInfer<THeaderComponents> & {
              FlexRender: typeof FlexRenderSvelte
            },
        ]
      >
    }>
    /**
     * Wraps a footer and provides header context with pre-bound headerComponents.
     * @example
     * ```svelte
     * <table.AppFooter header={footer}>
     *   {#snippet children(f)}
     *     <td><f.FlexRender /></td>
     *   {/snippet}
     * </table.AppFooter>
     * ```
     */
    AppFooter: Component<{
      header: Header<TFeatures, TData, any>
      children: Snippet<
        [
          Header<TFeatures, TData, any> &
            NoInfer<THeaderComponents> & {
              FlexRender: typeof FlexRenderSvelte
            },
        ]
      >
    }>
    /**
     * Convenience FlexRender component attached to the table instance.
     */
    FlexRender: typeof FlexRenderSvelte
  }

export interface CreateTableHookResult<
  TFeatures extends TableFeatures,
  TTableComponents extends Record<string, ComponentType<any>>,
  TCellComponents extends Record<string, ComponentType<any>>,
  THeaderComponents extends Record<string, ComponentType<any>>,
> {
  /** The features object that was passed to `createTableHook`. */
  appFeatures: TFeatures
  /**
   * A column helper pre-bound to `TFeatures` and the registered components, so
   * the cell/header/footer render props expose the bound components.
   */
  createAppColumnHelper: <TData extends RowData>() => AppColumnHelper<
    TFeatures,
    TData,
    TCellComponents,
    THeaderComponents
  >
  /**
   * Creates a table with the `App*` wrapper components and registered
   * `tableComponents` attached. `TData` is inferred from the `data` option.
   *
   * Read table state with `table.atoms.<slice>.get()` or `table.store.get()`.
   * These reads participate in Svelte dependency tracking inside templates,
   * `$derived`, and `$effect`.
   */
  createAppTable: <TData extends RowData>(
    tableOptions: Omit<TableOptions<TFeatures, TData>, 'features'>,
  ) => AppSvelteTable<
    TFeatures,
    TData,
    TTableComponents,
    TCellComponents,
    THeaderComponents
  >
  /**
   * Reads the table provided by the nearest `<table.AppTable>`. This is the same
   * extended instance `createAppTable` returns, so the `App*` components and your
   * `tableComponents` are available on it.
   */
  useTableContext: <TData extends RowData = RowData>() => AppSvelteTable<
    TFeatures,
    TData,
    TTableComponents,
    TCellComponents,
    THeaderComponents
  >
  /**
   * Reads the cell provided by the nearest `<table.AppCell>`, extended with your
   * `cellComponents` and a context-bound `FlexRender`.
   */
  useCellContext: <TValue extends CellData = CellData>() => Cell<
    TFeatures,
    any,
    TValue
  > &
    TCellComponents & { FlexRender: typeof FlexRenderSvelte }
  /**
   * Reads the header provided by the nearest `<table.AppHeader>` /
   * `<table.AppFooter>`, extended with your `headerComponents` and a
   * context-bound `FlexRender`.
   */
  useHeaderContext: <TValue extends CellData = CellData>() => Header<
    TFeatures,
    any,
    TValue
  > &
    THeaderComponents & { FlexRender: typeof FlexRenderSvelte }
}

// =============================================================================
// createTableHook Factory
// =============================================================================

/**
 * Creates a custom table hook with pre-bound components for composition.
 *
 * This is the table equivalent of TanStack Form's `createFormHook`. It allows you to:
 * - Define features, row models, and default options once, shared across all tables
 * - Register reusable table, cell, and header components
 * - Access table/cell/header instances via context in those components
 * - Get a `createAppTable` hook that returns an extended table with App wrapper components
 * - Get a `createAppColumnHelper` function pre-bound to your features
 *
 * @example
 * ```ts
 * // hooks/table.ts
 * export const {
 *   createAppTable,
 *   createAppColumnHelper,
 *   useTableContext,
 *   useCellContext,
 *   useHeaderContext,
 * } = createTableHook({
 *   features: tableFeatures({
 *     rowPaginationFeature,
 *     rowSortingFeature,
 *     columnFilteringFeature,
 *     paginatedRowModel: createPaginatedRowModel(),
 *     sortedRowModel: createSortedRowModel(),
 *     filteredRowModel: createFilteredRowModel(),
 *     sortFns,
 *     filterFns,
 *   }),
 *   tableComponents: { PaginationControls, RowCount },
 *   cellComponents: { TextCell, NumberCell },
 *   headerComponents: { SortIndicator, ColumnFilter },
 * })
 * ```
 */
export function createTableHook<
  TFeatures extends TableFeatures,
  const TTableComponents extends Record<string, ComponentType<any>>,
  const TCellComponents extends Record<string, ComponentType<any>>,
  const THeaderComponents extends Record<string, ComponentType<any>>,
>({
  tableComponents,
  cellComponents,
  headerComponents,
  ...defaultTableOptions
}: CreateTableHookOptions<
  TFeatures,
  TTableComponents,
  TCellComponents,
  THeaderComponents
>): CreateTableHookResult<
  TFeatures,
  TTableComponents,
  TCellComponents,
  THeaderComponents
> {
  /**
   * Create a column helper pre-bound to the features and components configured in this table hook.
   * The cell, header, and footer contexts include pre-bound components (e.g., `cell.TextCell`).
   */
  function createAppColumnHelper<TData extends RowData>(): AppColumnHelper<
    TFeatures,
    TData,
    TCellComponents,
    THeaderComponents
  > {
    return coreCreateColumnHelper<TFeatures, TData>() as AppColumnHelper<
      TFeatures,
      TData,
      TCellComponents,
      THeaderComponents
    >
  }

  /**
   * Access the table instance from within an `AppTable` wrapper.
   * Use this in custom `tableComponents` passed to `createTableHook`.
   * TFeatures is already known from the createTableHook call.
   */
  function useTableContext<TData extends RowData = RowData>(): AppSvelteTable<
    TFeatures,
    TData,
    TTableComponents,
    TCellComponents,
    THeaderComponents
  > {
    const table = getContext(tableContextKey)

    if (!table) {
      throw new Error(
        '`useTableContext` must be used within an `AppTable` component. ' +
          'Make sure your component is wrapped with `<table.AppTable>...</table.AppTable>`.',
      )
    }

    // `<table.AppTable>` provides the extended table (the App* wrapper
    // components and `tableComponents` are Object.assign-ed onto the same
    // instance `createAppTable` returns), so this asserts the runtime shape.
    return table as unknown as AppSvelteTable<
      TFeatures,
      TData,
      TTableComponents,
      TCellComponents,
      THeaderComponents
    >
  }

  /**
   * Access the cell instance from within an `AppCell` wrapper.
   * Use this in custom `cellComponents` passed to `createTableHook`.
   * TFeatures is already known from the createTableHook call.
   */
  function useCellContext<TValue extends CellData = CellData>(): Cell<
    TFeatures,
    any,
    TValue
  > &
    TCellComponents & { FlexRender: typeof FlexRenderSvelte } {
    const cell = getContext(cellContextKey)

    if (!cell) {
      throw new Error(
        '`useCellContext` must be used within an `AppCell` component. ' +
          'Make sure your component is wrapped with `<table.AppCell cell={cell}>...</table.AppCell>`.',
      )
    }

    // `<table.AppCell>` Object.assign-es `cellComponents` and `FlexRender` onto
    // its cell and puts a live view of the current cell in context, so this
    // asserts the runtime shape.
    return cell as unknown as Cell<TFeatures, any, TValue> &
      TCellComponents & { FlexRender: typeof FlexRenderSvelte }
  }

  /**
   * Access the header instance from within an `AppHeader` or `AppFooter` wrapper.
   * Use this in custom `headerComponents` passed to `createTableHook`.
   * TFeatures is already known from the createTableHook call.
   */
  function useHeaderContext<TValue extends CellData = CellData>(): Header<
    TFeatures,
    any,
    TValue
  > &
    THeaderComponents & { FlexRender: typeof FlexRenderSvelte } {
    const header = getContext(headerContextKey)

    if (!header) {
      throw new Error(
        '`useHeaderContext` must be used within an `AppHeader` or `AppFooter` component.',
      )
    }

    // `<table.AppHeader>` / `<table.AppFooter>` Object.assign `headerComponents`
    // and `FlexRender` onto their header and put a live view of it in context.
    return header as unknown as Header<TFeatures, any, TValue> &
      THeaderComponents & { FlexRender: typeof FlexRenderSvelte }
  }

  /**
   * Enhanced createTable hook that returns a table with App wrapper components
   * and pre-bound tableComponents attached directly to the table object.
   *
   * Default options from createTableHook are automatically merged with
   * the options passed here. Options passed here take precedence.
   *
   * TFeatures is already known from the createTableHook call; TData is inferred from the data prop.
   */
  function createAppTable<TData extends RowData>(
    tableOptions: Omit<TableOptions<TFeatures, TData>, 'features'>,
  ): AppSvelteTable<
    TFeatures,
    TData,
    TTableComponents,
    TCellComponents,
    THeaderComponents
  > {
    // Merge default options with provided options (provided takes precedence)
    const mergedTableOptions = mergeObjects(
      defaultTableOptions,
      tableOptions,
    ) as TableOptions<TFeatures, TData>

    const table = createTable<TFeatures, TData>(mergedTableOptions)

    // Build cellComponents with FlexRender included
    const cellComponentsWithFlexRender = {
      FlexRender: FlexRenderSvelte,
      ...(cellComponents ?? {}),
    }

    // Build headerComponents with FlexRender included
    const headerComponentsWithFlexRender = {
      FlexRender: FlexRenderSvelte,
      ...(headerComponents ?? {}),
    }

    // Create wrapper components using the svelte-form (internal, props) => pattern.
    // They only add props: each App*Svelte component sets its own context while
    // it initializes. Calling setContext here would run before that component
    // exists and write into the context of the component rendering it.
    // Props are forwarded through getters: Svelte props are getters, and reading
    // them here would pass the first value to the inner component forever.
    const AppTable = ((internal: any, props: any) => {
      return AppTableSvelte(internal, {
        get children() {
          return props.children
        },
        table,
      })
    }) as Component<{ children: Snippet }>

    const AppCell = ((internal: any, props: any) => {
      return AppCellSvelte(internal, {
        get cell() {
          return props.cell
        },
        cellComponents: cellComponentsWithFlexRender,
        get children() {
          return props.children
        },
      })
    }) as Component<{
      cell: Cell<TFeatures, TData, any>
      children: Snippet<[any]>
    }>

    const AppHeader = ((internal: any, props: any) => {
      return AppHeaderSvelte(internal, {
        get header() {
          return props.header
        },
        headerComponents: headerComponentsWithFlexRender,
        get children() {
          return props.children
        },
      })
    }) as Component<{
      header: Header<TFeatures, TData, any>
      children: Snippet<[any]>
    }>

    // AppFooter reuses AppHeaderSvelte (footers use Header type in table-core)
    const AppFooter = ((internal: any, props: any) => {
      return AppHeaderSvelte(internal, {
        get header() {
          return props.header
        },
        headerComponents: headerComponentsWithFlexRender,
        get children() {
          return props.children
        },
      })
    }) as Component<{
      header: Header<TFeatures, TData, any>
      children: Snippet<[any]>
    }>

    // Combine everything into the extended table API
    return Object.assign(table, {
      AppTable,
      AppCell,
      AppHeader,
      AppFooter,
      FlexRender: FlexRenderSvelte,
      ...(tableComponents ?? {}),
    }) as AppSvelteTable<
      TFeatures,
      TData,
      TTableComponents,
      TCellComponents,
      THeaderComponents
    >
  }

  return {
    appFeatures: defaultTableOptions.features,
    createAppColumnHelper,
    createAppTable,
    useTableContext,
    useCellContext,
    useHeaderContext,
  }
}
