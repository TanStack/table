<script lang="ts">
  import DebouncedInput from './DebouncedInput.svelte'
  import type { Column, Table } from '@tanstack/svelte-table'
  import type { features } from './features'
  import type { Person } from './makeData'

  let {
    column,
    table,
  }: {
    column: Column<typeof features, Person, unknown>
    table: Table<typeof features, Person>
  } = $props()

  const firstValue = $derived(
    table.getPreFilteredRowModel().flatRows[0]?.getValue(column.id),
  )

  const isNumber = $derived(typeof firstValue === 'number')
</script>

{#if isNumber}
  <div>
    <div class="filter-row">
      <DebouncedInput
        type="number"
        min={0}
        max={100}
        value={(column.getFilterValue() as [number, number] | undefined)?.[0] ??
          ''}
        onchange={(value) =>
          column.setFilterValue((old: [number, number] | undefined) => [
            value,
            old?.[1] ?? '',
          ])}
        debounce={500}
        placeholder="Min"
        class="filter-input"
      />
      <DebouncedInput
        type="number"
        min={0}
        max={100}
        value={(column.getFilterValue() as [number, number] | undefined)?.[1] ??
          ''}
        onchange={(value) =>
          column.setFilterValue((old: [number, number] | undefined) => [
            old?.[0] ?? '',
            value,
          ])}
        debounce={500}
        placeholder="Max"
        class="filter-input"
      />
    </div>
  </div>
{:else}
  <div>
    <DebouncedInput
      type="text"
      value={(column.getFilterValue() ?? '') as string}
      onchange={(value) => column.setFilterValue(value)}
      debounce={500}
      placeholder="Search..."
      class="filter-select"
      list="{column.id}list"
    />
  </div>
{/if}
