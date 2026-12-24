// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import {
  computed,
  createApp,
  defineComponent,
  h,
  nextTick,
  ref,
  watch,
} from 'vue'
import {
  FlexRender,
  columnVisibilityFeature,
  rowSelectionFeature,
  tableFeatures,
  useTable,
} from '../../src'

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

// A details panel often keeps the clicked cell in a ref
describe('instances in a Vue ref', () => {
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

  it('renders a header from a ref after the table rendered it', async () => {
    const picked = ref<any>()
    let table: any
    const texts = mountTable((t) => {
      table = t
      return h('div', [
        ...t
          .getFlatHeaders()
          .map((header: any) => h('th', [h(FlexRender as any, { header })])),
        picked.value
          ? h('p', [h(FlexRender as any, { header: picked.value })])
          : null,
      ])
    })
    expect(texts('th')).toEqual(['name header'])
    picked.value = table.getFlatHeaders()[0]
    await nextTick()
    expect(texts('p')).toEqual(['name header'])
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
