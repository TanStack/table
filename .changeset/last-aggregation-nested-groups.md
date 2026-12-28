---
'@tanstack/table-core': patch
---

Fix the `last` aggregation on grouped rows with two or more grouping columns. A parent group took the value from its last child group, which did not always contain its last row.
