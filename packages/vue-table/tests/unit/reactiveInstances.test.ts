// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import {
  computed,
  createApp,
  defineComponent,
  h,
  nextTick,
  reactive,
  ref,
  watch,
  watchEffect,
} from 'vue'
import {
  FlexRender,
  assignTableAPIs,
  columnVisibilityFeature,
  rowSelectionFeature,
  tableFeatures,
  useTable,
} from '../../src'

const features = tableFeatures({ columnVisibilityFeature, rowSelectionFeature })
const data = [{ name: 'Ada' }, { name: 'Bob' }]
const columns: Array<any> = [{ accessorKey: 'name' }]
const createTable = (options: object = {}) =>
  useTable({ features, data, columns, ...options })

function mountTable(render: (table: any) => any) {
  const container = document.createElement('div')
  createApp(
    defineComponent({
      setup() {
        const table: any = useTable({
          features: tableFeatures({
            columnVisibilityFeature,
            rowSelectionFeature,
          }),
          data: [{ name: 'Ada' }, { name: 'Grace' }],
          columns: [
            {
              accessorKey: 'name',
              header: ({ column }: any) => `${column.id} header`,
              cell: ({ row, getValue }: any) =>
                `${getValue()} ${row.getIsSelected()}`,
            },
          ] as any,
        })
        return () => render(table)
      },
    }),
  ).mount(container)
  return (selector: string) =>
    Array.from(container.querySelectorAll(selector), (el) => el.textContent)
}

describe('a table in a ref or reactive object', () => {
  it('has its options and rows', () => {
    const table = createTable({ meta: { tag: 'mine' } })
    for (const proxy of [
      ref(table).value as typeof table,
      reactive({ table }).table as typeof table,
    ]) {
      expect(proxy.options.columns).toHaveLength(1)
      expect((proxy.options.meta as any).tag).toBe('mine')
      expect(proxy.getRowModel().rows.map((row) => row.id)).toEqual(['0', '1'])
      expect(proxy.getHeaderGroups()[0]!.headers[0]!.id).toBe('name')
    }
  })

  it('sets options', () => {
    const table = createTable()
    const proxy: any = ref(table).value
    proxy.setOptions((old: any) => ({ ...old, meta: { tag: 'set' } }))
    expect((table.options.meta as any).tag).toBe('set')
  })

  it('tells watchers about an API that is added later', () => {
    const table: any = reactive(createTable())
    const seen: Array<unknown> = []
    watchEffect(() => seen.push(table.hello?.()), { flush: 'sync' })
    assignTableAPIs('custom' as never, table, {
      table_hello: { fn: () => 'hello' },
    })
    expect(seen).toEqual([undefined, 'hello'])
  })
})

// A details panel often keeps the clicked row or cell in a ref
describe('a row or cell in a ref', () => {
  it('works when it is only read through the ref', () => {
    const row: any = ref(createTable().getRowModel().rows[1]).value
    expect(row.getVisibleCells().map((cell: any) => cell.id)).toEqual([
      '1_name',
    ])
    expect(row.getVisibleCells()[0].getValue()).toBe('Bob')
    expect(row.getAllCells()[0].getContext().getValue()).toBe('Bob')
    expect(row.getValue('name')).toBe('Bob')
    expect(row.getCanSelect()).toBe(true)
    expect(row.renderValue('name')).toBe('Bob')
  })

  it('renders a cell from a ref after the table rendered it', async () => {
    const picked = ref<any>()
    let table: any
    const texts = mountTable((t) => {
      table = t
      return h('div', [
        ...t
          .getRowModel()
          .rows.flatMap((row: any) =>
            row
              .getVisibleCells()
              .map((cell: any) => h('td', [h(FlexRender as any, { cell })])),
          ),
        picked.value
          ? h('p', [h(FlexRender as any, { cell: picked.value })])
          : null,
      ])
    })
    expect(texts('td')).toEqual(['Ada false', 'Grace false'])
    picked.value = table.getRowModel().rows[1].getVisibleCells()[0]
    await nextTick()
    expect(texts('p')).toEqual(['Grace false'])
    table.getRowModel().rows[1].toggleSelected()
    await nextTick()
    expect(texts('p')).toEqual(['Grace true'])
  })

  it('watches a row deeply', async () => {
    let table: any
    mountTable((t) => {
      table = t
      return h('div')
    })
    const row = table.getRowModel().rows[0]
    row.getVisibleCells()
    const picked = ref<any>(row)
    let calls = 0
    watch(picked, () => calls++, { deep: true })
    picked.value = table.getRowModel().rows[1]
    await nextTick()
    expect(calls).toBe(1)
  })

  it('keeps one context for a cell and follows changes in its data', () => {
    let table: any
    mountTable((t) => {
      table = t
      return h('div')
    })
    const cell = ref<any>(table.getRowModel().rows[0].getAllCells()[0]).value
    expect(cell.getContext()).toBe(cell.getContext())
    const name = computed(() => cell.getContext().row.original.name)
    expect(name.value).toBe('Ada')
    cell.row.original.name = 'Ada Lovelace'
    expect(name.value).toBe('Ada Lovelace')
  })
})
