---
'@tanstack/table-core': patch
---

Sort `NaN` consistently in the `basic`, `datetime`, and `text` sorting functions. `NaN` now sorts after every other value when ascending, and before every other value when descending
