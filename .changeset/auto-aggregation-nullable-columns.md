---
'@tanstack/table-core': patch
---

Infer `aggregationFn: 'auto'` from the first non-nullish value in a column. Previously only the first row was checked, so a leading `null` or `undefined` turned off automatic aggregation for the whole column.
