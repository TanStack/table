import { constructTable } from '@tanstack/table-core'
import { getCurrentScope, onScopeDispose, unref, watch } from 'vue'
import { flatMerge, mergeProxy } from './merge-proxy'
import { vueReactivity } from './reactivity'
import type {
  RowData,
  Table,
  TableFeatures,
  TableOptions,
} from '@tanstack/table-core'
import type { MaybeRef, VNode } from 'vue'

export type TableOptionsWithReactiveData<
  TFeatures extends TableFeatures,
  TData extends RowData,
> = {
  [K in keyof TableOptions<TFeatures, TData>]: K extends 'data'
    ? MaybeRef<ReadonlyArray<TData>>
    : MaybeRef<TableOptions<TFeatures, TData>[K]>
}

function getOptionsWithReactiveValues<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(options: TableOptionsWithReactiveData<TFeatures, TData>) {
  const resolvedOptions: Record<string, unknown> = {}

  for (const key of Object.keys(options)) {
    resolvedOptions[key] = unref(
      options[key as keyof TableOptionsWithReactiveData<TFeatures, TData>],
    )
  }

  return mergeProxy(options, resolvedOptions)
}

function getReactiveOptionDeps<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(options: TableOptionsWithReactiveData<TFeatures, TData>) {
  return Object.keys(options).map((key) =>
    unref(options[key as keyof TableOptionsWithReactiveData<TFeatures, TData>]),
  )
}

export type VueTable<
  TFeatures extends TableFeatures,
  TData extends RowData,
> = Table<TFeatures, TData> & {
  /**
   * @deprecated Read table APIs or `table.atoms` directly inside templates,
   * render functions, computed values, or watcher sources. Vue tracks those
   * reads natively. This compatibility wrapper only passes atoms to its child
   * function and adds no subscription logic.
   */
  Subscribe: (props: {
    children: (atoms: Table<TFeatures, TData>['atoms']) => VNode | Array<VNode>
  }) => VNode | Array<VNode>
}

/**
 * Creates a Vue table instance backed by Vue-aware TanStack Store atoms.
 *
 * Table options may contain Vue refs or computed values. The adapter unwraps
 * those reactive inputs, watches them with synchronous flushing, and keeps the
 * table options in sync. Read table APIs or atoms inside templates, render
 * functions, computed values, or watcher sources to track updates.
 *
 * @example
 * ```ts
 * const table = useTable(
 *   {
 *     features,
 *     columns,
 *     data,
 *   },
 * )
 * ```
 */
export function useTable<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  tableOptions:
    | TableOptions<TFeatures, TData>
    | TableOptionsWithReactiveData<TFeatures, TData>,
): VueTable<TFeatures, TData> {
  const syncTableOptions = (
    table: Table<TFeatures, TData>,
    options: TableOptionsWithReactiveData<TFeatures, TData>,
  ) => {
    table.setOptions((prev) =>
      flatMerge(prev, getOptionsWithReactiveValues(options)),
    )
  }

  const reactivity = vueReactivity()

  const mergedOptions = mergeProxy(tableOptions, {
    features: {
      coreReactivityFeature: reactivity,
      ...(unref(tableOptions.features) ?? {}),
    },
  }) as TableOptionsWithReactiveData<TFeatures, TData>

  const resolvedOptions = mergeProxy(
    getOptionsWithReactiveValues(mergedOptions),
    {
      // Remove state and onStateChange - store handles it internally
      mergeOptions: (
        defaultOptions: TableOptions<TFeatures, TData>,
        newOptions: Partial<TableOptions<TFeatures, TData>>,
      ) => {
        return flatMerge(defaultOptions, newOptions)
      },
    },
  ) as TableOptions<TFeatures, TData>

  const coreTable = constructTable(resolvedOptions)
  const table = coreTable as unknown as VueTable<TFeatures, TData>

  if (getCurrentScope()) {
    onScopeDispose(() => reactivity.unmount?.())
  }

  watch(
    () => getReactiveOptionDeps(mergedOptions),
    () => {
      syncTableOptions(coreTable, mergedOptions)
    },
    { immediate: true },
  )

  watch(
    () => {
      const controlledState = unref(tableOptions.state) as
        | Record<string, unknown>
        | undefined
      const controlledAtoms = unref(tableOptions.atoms) as
        | Record<string, unknown>
        | undefined

      if (!controlledState) {
        return []
      }

      const controlledValues: Array<unknown> = []

      for (const key of Object.keys(table.initialState)) {
        if (!(key in controlledState) || controlledAtoms?.[key] !== undefined) {
          continue
        }

        // Reading only controlled state slices here lets Vue subscribe to
        // getters/computed values that are passed through `options.state`.
        controlledValues.push(controlledState[key])
      }

      return controlledValues
    },
    (controlledValues) => {
      if (controlledValues.length > 0) {
        syncTableOptions(coreTable, mergedOptions)
      }
    },
    { immediate: true },
  )

  table.Subscribe = (props: {
    children: (atoms: Table<TFeatures, TData>['atoms']) => VNode | Array<VNode>
  }) => {
    return props.children(table.atoms as Table<TFeatures, TData>['atoms'])
  }

  return table
}
