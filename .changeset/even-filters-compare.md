---
'@tanstack/table-core': patch
---

Make `greaterThanOrEqualTo`, `lessThan`, `between` and `betweenInclusive` compare equal values the same way `greaterThan` does. `30` now equals `'30'`, two `Date`s with the same time are equal, and strings that differ only in case are equal.
