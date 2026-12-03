# @tanstack/spreadsheet-table-v9

Projects a `@tanstack/spreadsheet-core` workbook into a **TanStack Table v9**
grid. `createSpreadsheetTable` composes a real `spreadsheetFeature` with the
stock cell-selection and cell-spanning features, so selection, the formula bar,
fill, clipboard, and merges are all `table.*` verbs — and sorting by computed
value falls out of the ordinary row model.

```bash
npm install @tanstack/spreadsheet-table-v9 @tanstack/spreadsheet-core @tanstack/table-core
```

```ts
import { createSpreadsheetTable } from '@tanstack/spreadsheet-table-v9'

const table = createSpreadsheetTable(workbook, {
  sheet: 's1',
  rows: 50,
  cols: 12,
})
table.fillRight()
table.getSelectionRect()
```

**Experimental.** See the [projection guide](https://tanstack.com/table/latest/docs/spreadsheet/projection-guide).
