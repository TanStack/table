---
'@tanstack/angular-table': patch
---

Remove the `sourceMappingURL` comment from the published `tanstack-angular-table.mjs` bundle. The package ships no source maps, so tools such as the Vite dev server failed to load the referenced `.map` file.
