---
'@tanstack/table-core': patch
---

Keep column spans inside their pinned region when `columnPinningFeature` is registered without `columnVisibilityFeature`. Previously, `cellSpanningFeature` fell back to unpinned leaf column order, allowing a spanning cell to cross pinned boundaries and cover pinned columns.
