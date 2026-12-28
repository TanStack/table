---
'@tanstack/table-core': patch
---

Skip `null` and `undefined` values when `sortFn: 'auto'` and the first sort direction sample a column. A string column whose first 10 rows were empty fell back to the `basic` sort function and offered descending first, which could leave the column unsorted.
