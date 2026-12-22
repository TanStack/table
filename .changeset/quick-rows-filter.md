---
'@tanstack/table-core': patch
---

Speed up column and global filtering, and use less memory per filtered row, by storing filter flags compactly and building `row.columnFilters` and `row.columnFiltersMeta` when they are first read.
