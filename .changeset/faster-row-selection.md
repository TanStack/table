---
'@tanstack/table-core': patch
---

Speed up row selection. Checking whether any rows are selected, building the selected row models when few rows are selected, rendering parent rows with checkboxes, and selecting or deselecting many rows at once all take less time, and rendered rows use less memory.
