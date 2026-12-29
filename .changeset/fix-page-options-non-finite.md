---
"@tanstack/table-core": patch
---

Return an empty array from `getPageOptions()` when `pageCount` is non-finite or not a valid array length instead of throwing `RangeError`.
