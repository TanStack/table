---
'@tanstack/table-core': patch
---

Select-all respects `enableMultiRowSelection: false`. `toggleAllRowsSelected` keeps one row instead of selecting every row, and `getIsAllRowsSelected` and `getIsAllPageRowsSelected` are true while one row is selected, so toggling again clears it.
