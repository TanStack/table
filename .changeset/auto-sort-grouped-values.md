---
'@tanstack/table-core': patch
---

Choose the `sortFn: 'auto'` function for grouped rows from their own values. A `count` of a text column was sorted as text, so 10 came before 2.
