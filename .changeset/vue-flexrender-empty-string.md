---
'@tanstack/vue-table': patch
---

fix(vue-table): render an empty string from `FlexRender` as `null` so SSR and client hydration match
