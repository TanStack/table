import { expect, test } from 'vitest'
import { createSSRApp, defineComponent, h, reactive, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import {
  columnVisibilityFeature,
  createTableHook,
  rowSelectionFeature,
  tableFeatures,
  useTable,
} from '../../src'

const features = tableFeatures({ columnVisibilityFeature, rowSelectionFeature })
const data = [{ name: 'Ada' }, { name: 'Bob' }]
const columns: Array<any> = [{ accessorKey: 'name' }]
const createTable = (options: object = {}) =>
  useTable({ features, data, columns, ...options })

test('a table in a ref or reactive object has its options and rows', () => {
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

test('a row in a ref works after the table has rendered it', () => {
  const table = createTable()
  const row = table.getRowModel().rows[1]!
  const cells = row.getVisibleCells()
  const context = cells[0]!.getContext()
  const selected = ref<any>(null)
  selected.value = row

  expect(selected.value.id).toBe('1')
  expect(selected.value.getValue('name')).toBe('Bob')
  expect(selected.value.getVisibleCells()).toHaveLength(1)
  expect(selected.value.getVisibleCells()[0].getValue()).toBe('Bob')
  expect(selected.value.original.name).toBe('Bob')
  expect(cells[0]!.getContext()).toBe(context)
  expect(row.getVisibleCells()).toBe(cells)
})

test('a row works when it is only read through a ref', () => {
  const row: any = ref(createTable().getRowModel().rows[1]).value
  expect(row.getVisibleCells().map((cell: any) => cell.id)).toEqual(['1_name'])
  expect(row.getVisibleCells()[0].getValue()).toBe('Bob')
  expect(row.getAllCells()[0].getContext().getValue()).toBe('Bob')
  expect(row.getValue('name')).toBe('Bob')
  expect(row.getCanSelect()).toBe(true)
  expect(row.renderValue('name')).toBe('Bob')
})

test('options can be read and set through a ref', () => {
  const table = createTable()
  const proxy: any = ref(table).value
  proxy.setOptions((old: any) => ({ ...old, meta: { tag: 'set' } }))
  expect((table.options.meta as any).tag).toBe('set')
  expect(ref(table.getColumn('name')).value!.getCanHide()).toBe(true)
  const header: any = ref(table.getHeaderGroups()[0]!.headers[0]).value
  expect(header.getContext().column.id).toBe('name')
})

test('App wrappers accept the cells and headers of another table', async () => {
  const hook = createTableHook({
    features,
    cellComponents: {
      Label: defineComponent({ setup: () => () => h('i', 'cell') }),
    },
    headerComponents: {
      Label: defineComponent({ setup: () => () => h('b', 'header') }),
    },
  })
  const App = defineComponent({
    setup() {
      const table: any = hook.useAppTable({ data, columns })
      const other = createTable()
      return () => [
        h(
          table.AppHeader,
          { header: other.getHeaderGroups()[0]!.headers[0] },
          { default: ({ header }: any) => h(header.Label) },
        ),
        h(
          table.AppCell,
          { cell: other.getRowModel().rows[0]!.getAllCells()[0] },
          { default: ({ cell }: any) => h(cell.Label) },
        ),
      ]
    },
  })
  const html = await renderToString(createSSRApp(App))
  expect(html).toContain('<b>header</b>')
  expect(html).toContain('<i>cell</i>')
})
