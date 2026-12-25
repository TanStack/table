---
'@tanstack/table-core': patch
---

getPageOptions returns an empty array for a non-finite page count instead of throwing RangeError, matching the behaviour getCanLastPage and lastPage already have for unknown page counts.
