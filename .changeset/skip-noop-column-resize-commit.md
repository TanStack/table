---
'@tanstack/table-core': patch
---

Skip committing `columnSizing` when clicking a column resize handle without dragging (`deltaOffset === 0` and no prior sizing commit in the gesture)
