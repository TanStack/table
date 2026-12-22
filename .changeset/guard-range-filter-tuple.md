---
'@tanstack/table-core': patch
---

Guard the `between`, `betweenInclusive`, `inNumberRange` and `inDateRange` filter functions against filter values that are not arrays. A string was split per character, so `'30'` became the range `[0, 3]`, and a number, boolean or `Date` threw. These values now leave the range open and warn in development.
