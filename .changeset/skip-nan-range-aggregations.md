---
'@tanstack/table-core': patch
---

Skip `NaN` in the `min`, `max` and `extent` aggregations, as v8 did. A group whose first value was `NaN` previously aggregated to `NaN`.
