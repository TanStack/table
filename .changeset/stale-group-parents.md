---
'@tanstack/table-core': patch
---

Keep `depth` and `parentId` in step with the current grouping, so rows no longer point at a group row that is gone. This fixes `table.getTopRows()` and `getBottomRows()` throwing for a pinned row whose group was filtered out, `row.getParentRows()` throwing or missing the group for filtered sub rows, and stale parents after grouping by a missing column.
