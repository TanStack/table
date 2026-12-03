# @tanstack/spreadsheet-xlsx

Import and export `.xlsx` workbooks for `@tanstack/spreadsheet-core` — values,
formulas (including shared formulas), number formats, merges, defined names, and
the 1900/1904 date systems. Unsupported features degrade **non-silently**: each
dropped or unrecognized construct is reported as an `Issue`, with the original
formula preserved as a cached value. Light deps (`fast-xml-parser`, `fflate`).

```bash
npm install @tanstack/spreadsheet-xlsx @tanstack/spreadsheet-core
```

```ts
import { importXlsx, exportXlsx } from '@tanstack/spreadsheet-xlsx'

const { workbook, summary } = importXlsx(bytes)
const out = exportXlsx(workbook)
```

**Experimental.** See the [XLSX fidelity guide](https://tanstack.com/table/latest/docs/spreadsheet/xlsx-fidelity).
