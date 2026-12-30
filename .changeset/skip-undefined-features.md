---
'@tanstack/table-core': patch
---

Treat a feature set to `undefined` in the `features` option like a feature that is left out. It used to throw `Cannot read properties of undefined (reading 'getDefaultTableOptions')` when the table was created.
