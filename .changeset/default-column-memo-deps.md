---
'@tanstack/table-core': patch
---

Recompute column, header, row-model, and feature memos when `options.defaultColumn` changes, invalidate affected cached row/unique/grouping values, and avoid resetting pagination or expanded state on definition-only `defaultColumn` updates.
