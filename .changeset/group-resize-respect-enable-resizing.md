---
'@tanstack/table-core': patch
---

Skip leaf columns with `enableResizing: false` (or under a child group with `enableResizing: false`) when resizing a group header, base the resize `startSize` on the resizable leaves so the group edge tracks the pointer delta, and return `false` from `column.getCanResize()` on group columns with no resizable children.
