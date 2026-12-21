---
'@tanstack/table-core': patch
---

Speed up grouped aggregations and column totals by reusing resolved columns and selecting the median without sorting every value.
