---
'@tanstack/table-core': patch
---

Skip `NaN` in the `median` aggregation, so the result no longer depends on row order.
