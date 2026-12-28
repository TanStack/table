---
'@tanstack/table-core': patch
---

fix(table-core): keep row `depth` and `parentId` correct when a grouped table is filtered, including when a grouped column is removed or unknown, so pinned rows no longer throw "getRow could not find row" and `row.getParentRows()` keeps the group row
