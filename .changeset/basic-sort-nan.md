---
'@tanstack/table-core': patch
---

Sort `NaN` last in the `basic` sort function. A `NaN` in the column could previously leave the other rows out of order.
