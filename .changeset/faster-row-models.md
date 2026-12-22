---
'@tanstack/table-core': patch
---

Speed up the core, filtered, faceted, sorted, expanded, and paginated row models and row selection, and use less memory per row. Sorting by a function made with `constructSortFn` no longer calls its `resolveDataValue` again for every comparison. It keeps each result for the rest of the sort, unless that result is an object, a function, `null`, or `undefined`.
