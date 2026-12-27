---
"@tanstack/table-core": patch
---

Return an empty array from `getPageOptions()` when `pageCount` is non-finite instead of throwing `RangeError`.
