---
'@tanstack/table-core': patch
---

Skip `NaN` values in the built-in `median` aggregation so the result no longer depends on where a `NaN` sits in the group
