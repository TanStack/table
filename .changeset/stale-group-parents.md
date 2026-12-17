---
'@tanstack/table-core': patch
---

Reset `depth` and `parentId` on every row before each grouped pass, so rows that a filter removes no longer point at a group row that is gone. This fixes `table.getTopRows()` and `getBottomRows()` throwing for a pinned row whose group was filtered out, and stale parents after grouping by a missing column.
