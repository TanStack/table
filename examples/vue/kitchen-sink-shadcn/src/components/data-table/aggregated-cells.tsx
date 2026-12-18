import { defineComponent } from 'vue'
import { formatDate } from '@/lib/utils'
import type { Component, PropType } from 'vue'

// These take the aggregated value as a prop instead of reading the cell
// context, so this module doesn't import `@/hooks/table`. `columns.ts` imports
// it, and a `columns.ts` import of `cell-components` would evaluate
// `@/hooks/table` before `cell-components` finishes, which `@/hooks/table`
// needs for `createTableHook`.

export const AgeAggregatedCell: Component = defineComponent({
  name: 'AgeAggregatedCell',
  props: {
    value: { type: Number, required: true },
  },
  setup(props) {
    return () => (
      <span class="text-muted-foreground">
        Avg: {Math.round(Number(props.value) * 10) / 10}
      </span>
    )
  },
})

export const JoinDateAggregatedCell: Component = defineComponent({
  name: 'JoinDateAggregatedCell',
  props: {
    value: { type: [String, Date] as PropType<string | Date | undefined> },
  },
  setup(props) {
    return () => (
      <span class="text-muted-foreground">
        Earliest: {props.value ? formatDate(props.value) : '—'}
      </span>
    )
  },
})
