---
'@tanstack/table-core': patch
---

Sort invalid dates last in the `datetime` sort function. An invalid date in the column could previously leave the valid dates out of order.
