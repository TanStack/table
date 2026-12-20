---
'@tanstack/table-core': patch
---

Speed up `sortFn_alphanumeric` and `sortFn_alphanumericCaseSensitive`. Sort order is unchanged, and sorting now allocates far less memory.
