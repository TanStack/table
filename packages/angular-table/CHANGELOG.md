# @tanstack/angular-table

## 9.3.9

### Patch Changes

- [#6690](https://github.com/TanStack/table/pull/6690) [`fd32d8e`](https://github.com/TanStack/table/commit/fd32d8eaf8140fc2c1eba45fa923d50c171a0cf4) - Remove the `sourceMappingURL` comment from the published `tanstack-angular-table.mjs` bundle. The package ships no source maps, so tools such as the Vite dev server failed to load the referenced `.map` file.

## 9.3.8

### Patch Changes

- Updated dependencies [[`ec6de7c`](https://github.com/TanStack/table/commit/ec6de7ce0f1036c105c284fb285f1d13c4c1f635), [`6d7fd3e`](https://github.com/TanStack/table/commit/6d7fd3e6c8ca6e0b42b5908bd15cf4ea4ecf219e), [`6d7fd3e`](https://github.com/TanStack/table/commit/6d7fd3e6c8ca6e0b42b5908bd15cf4ea4ecf219e)]:
  - @tanstack/table-core@9.3.8

## 9.3.7

### Patch Changes

- Updated dependencies [[`3527daa`](https://github.com/TanStack/table/commit/3527daa5cc784bb6963f7aae346ed6055b3b1dbb)]:
  - @tanstack/table-core@9.3.7

## 9.3.6

### Patch Changes

- Updated dependencies [[`968b7db`](https://github.com/TanStack/table/commit/968b7db8d27521b135d8638377f4d7b8cf67ca41), [`968b7db`](https://github.com/TanStack/table/commit/968b7db8d27521b135d8638377f4d7b8cf67ca41), [`968b7db`](https://github.com/TanStack/table/commit/968b7db8d27521b135d8638377f4d7b8cf67ca41), [`968b7db`](https://github.com/TanStack/table/commit/968b7db8d27521b135d8638377f4d7b8cf67ca41), [`968b7db`](https://github.com/TanStack/table/commit/968b7db8d27521b135d8638377f4d7b8cf67ca41), [`968b7db`](https://github.com/TanStack/table/commit/968b7db8d27521b135d8638377f4d7b8cf67ca41), [`968b7db`](https://github.com/TanStack/table/commit/968b7db8d27521b135d8638377f4d7b8cf67ca41), [`968b7db`](https://github.com/TanStack/table/commit/968b7db8d27521b135d8638377f4d7b8cf67ca41)]:
  - @tanstack/table-core@9.3.6

## 9.3.5

### Patch Changes

- Updated dependencies [[`a946de1`](https://github.com/TanStack/table/commit/a946de1b3d3af7e569d321fcb5127ca089193302)]:
  - @tanstack/table-core@9.3.5

## 9.3.4

### Patch Changes

- Updated dependencies [[`51d3ba9`](https://github.com/TanStack/table/commit/51d3ba9bdfc09cb5970b8852136be84d09fb79d9)]:
  - @tanstack/table-core@9.3.4

## 9.3.3

### Patch Changes

- [#6703](https://github.com/TanStack/table/pull/6703) [`58b1e09`](https://github.com/TanStack/table/commit/58b1e09dfb5c28f8a0b207fa39942fb37459b683) - Raise minimum versions of runtime dependencies: `@tanstack/store` ^0.11.3 and each adapter's TanStack Store package to its latest patch, plus `goober` ^2.2.0 and `solid-js` ^1.9.21 in the devtools panel
- Updated dependencies [[`359601b`](https://github.com/TanStack/table/commit/359601b43fa499184ecb01ace2a712e4252b771b), [`58b1e09`](https://github.com/TanStack/table/commit/58b1e09dfb5c28f8a0b207fa39942fb37459b683)]:
  - @tanstack/table-core@9.3.3

## 9.3.2

### Patch Changes

- [#6662](https://github.com/TanStack/table/pull/6662) [`38ade3a`](https://github.com/TanStack/table/commit/38ade3a375c782ff3bd264b77b718a31ea9859e9) - Raise minimum versions of runtime dependencies: `@tanstack/devtools-utils` ^0.7.2, `@tanstack/devtools-ui` ^0.7.2, `@tanstack/svelte-store` ^0.12.3, `@embroider/addon-shim` ^1.11.0, `solid-js` ^1.9.19, and `tslib` ^2.9.1

## 9.3.1

### Patch Changes

- Updated dependencies [[`2d5f5b6`](https://github.com/TanStack/table/commit/2d5f5b65a98350949ac9ce7397a29ee9bbe2fd5e), [`87c6bcc`](https://github.com/TanStack/table/commit/87c6bcc52a5cd614d83d698c76048b4c1c2bb8f7)]:
  - @tanstack/table-core@9.3.1

## 9.2.8

### Patch Changes

- Updated dependencies [[`f1c3409`](https://github.com/TanStack/table/commit/f1c3409bb4aae6c07ebb1cb0a0723372ed64223e)]:
  - @tanstack/table-core@9.2.8

## 9.2.6

### Patch Changes

- [#6611](https://github.com/TanStack/table/pull/6611) [`b9b007f`](https://github.com/TanStack/table/commit/b9b007fa038328a795d1f3b5e8f80cea8a55a3b4) - Refactor bundled Intent skills into smaller entry points with references loaded for the current task. Keep core feature architecture and shared state directly discoverable, and move individual features, adapter compositions, and detailed migration guidance into references.

  Consumers with individual skill permissions or explicit agent mappings must replace retired feature/composition IDs with their owning entry points and refresh Intent mappings. See the Agent Skills guide for the replacement paths.

- Updated dependencies [[`b9b007f`](https://github.com/TanStack/table/commit/b9b007fa038328a795d1f3b5e8f80cea8a55a3b4)]:
  - @tanstack/table-core@9.2.6

## 9.2.5

### Patch Changes

- [#6609](https://github.com/TanStack/table/pull/6609) [`e9158e7`](https://github.com/TanStack/table/commit/e9158e7be837525ab99abd78550266d7cdcc58b2) - Update TanStack Store dependencies to the latest compatible patch releases.
- Updated dependencies [[`e9158e7`](https://github.com/TanStack/table/commit/e9158e7be837525ab99abd78550266d7cdcc58b2)]:
  - @tanstack/table-core@9.2.5

## 9.2.4

### Patch Changes

- [#6561](https://github.com/TanStack/table/pull/6561) [`f72e516`](https://github.com/TanStack/table/commit/f72e5164bcfe749403ec173035c226f8719647fc) - improve flexRender instance reuse and reduce adapter allocations
- Updated dependencies [[`f72e516`](https://github.com/TanStack/table/commit/f72e5164bcfe749403ec173035c226f8719647fc)]:
  - @tanstack/table-core@9.2.4

## 9.2.3

### Patch Changes

- Updated dependencies [[`468f267`](https://github.com/TanStack/table/commit/468f26768d6f7e31010e14c3363b54696cb6a1eb), [`3b94648`](https://github.com/TanStack/table/commit/3b946481795b53a53d6d823cea0ab3e368befec7)]:
  - @tanstack/table-core@9.2.3

## 9.2.2

### Patch Changes

- [#6560](https://github.com/TanStack/table/pull/6560) [`adfc6c5`](https://github.com/TanStack/table/commit/adfc6c5adf2995a0485c37ad2032855f86926c4a) - Simplify lazy initialization for injected table instances

## 9.2.1

### Patch Changes

- [#6562](https://github.com/TanStack/table/pull/6562) [`5c210bb`](https://github.com/TanStack/table/commit/5c210bb3bea1cced0702c77419d1794b3106a90d) - improve flexRender instance reuse and reduce adapter allocations

## 9.1.3

### Patch Changes

- [#6534](https://github.com/TanStack/table/pull/6534) [`a498a81`](https://github.com/TanStack/table/commit/a498a8124924912343266c0d763149c98009e389) - Ensure options updates are not missed during first mount

## 9.1.2

### Patch Changes

- Updated dependencies [[`ff43666`](https://github.com/TanStack/table/commit/ff436663f808e22091e8a4d2ee7ca81b37ea99c2)]:
  - @tanstack/table-core@9.1.2

## 9.1.1

### Patch Changes

- Updated dependencies [[`269e0d8`](https://github.com/TanStack/table/commit/269e0d81c8b5c128de01cbab4ddb40240a4b8b38)]:
  - @tanstack/table-core@9.1.1

## 9.1.0

### Patch Changes

- Updated dependencies [[`09598d2`](https://github.com/TanStack/table/commit/09598d2e413fe63396d183a8a4fc145c31c6d2ea)]:
  - @tanstack/table-core@9.1.0

## 9.0.1

### Patch Changes

- Updated dependencies []:
  - @tanstack/table-core@9.0.1

## 9.0.0

### Major Changes

- [#6512](https://github.com/TanStack/table/pull/6512) [`2327f80`](https://github.com/TanStack/table/commit/2327f80906bebbfef5766cebf556d195952f459e) - TanStack Table v9 stable release. See the "Migrating to V9" guide for your framework (e.g. [React](https://tanstack.com/table/latest/docs/framework/react/guide/migrating)) for upgrade instructions.

### Patch Changes

- Updated dependencies [[`2327f80`](https://github.com/TanStack/table/commit/2327f80906bebbfef5766cebf556d195952f459e)]:
  - @tanstack/table-core@9.0.0
