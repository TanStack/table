# @tanstack/react-spreadsheet

React bindings for [`@tanstack/spreadsheet-core`](https://www.npmjs.com/package/@tanstack/spreadsheet-core),
built on `@tanstack/react-store`'s `useSelector` — the same read primitive
`@tanstack/react-table` uses.

```bash
npm install @tanstack/react-spreadsheet @tanstack/table-core react react-dom
```

```tsx
import { useCell, useSpreadsheet } from '@tanstack/react-spreadsheet'

function Cell({ wb, row, col }) {
  const cell = useCell(wb, { sheet: 's1', row, col })
  return <span>{cell.display}</span> // re-renders only when this cell changes
}
```

The root entry is pure workbook hooks (`useCellValue`, `useCell`,
`useSheetValues`, `useRevision`, `useSpreadsheet`). The v9 grid hook lives
behind `@tanstack/react-spreadsheet/table` so cells-only consumers don't pull in
the table adapter:

```ts
import { useSpreadsheetTable } from '@tanstack/react-spreadsheet/table'
```

**Experimental.** See the [React bindings guide](https://tanstack.com/table/latest/docs/spreadsheet/react-guide).
