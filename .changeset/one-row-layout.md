---
'@tanstack/table-core': patch
---

Give every row, cell, column, and header of a table the same own properties for its whole lifetime. Memoized results, group row fields, and pinned positions now go into properties that exist from the start, and copies of rows keep that layout too. This speeds up repeated row and cell reads in tables that mix group rows, sorted copies, and pinned cells.
