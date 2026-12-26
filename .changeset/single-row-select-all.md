---
'@tanstack/table-core': patch
---

`toggleAllRowsSelected` respects `enableMultiRowSelection: false`, so it no longer selects every row when only one row can be selected.
