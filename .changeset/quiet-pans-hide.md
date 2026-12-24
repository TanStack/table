---
'@tanstack/table-core': patch
---

fix(table-core): keep the visibility of columns that cannot be hidden when toggling all columns

`toggleAllColumnsVisible` no longer shows a hidden column that has `enableHiding: false`, and `getIsAllColumnsVisible` ignores such columns.
