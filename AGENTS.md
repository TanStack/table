# Agent Instructions

Before analyzing or changing this repository, read and follow
[`CONTRIBUTING.md`](./CONTRIBUTING.md). Its contribution, development, testing,
pull request, and changeset requirements apply to AI-assisted work as well as
human-authored work.

Keep every change focused on one topic. Understand and verify all generated
code, run the required checks, and provide a concise pull request description
that follows the repository template.

## Packages that cannot be upgraded yet

Leave these pins alone during routine dependency bumps. They are either
intentionally deferred or need a manual version choice that `ncu` gets wrong.

- **TypeScript** — keep `6.0.3`. Do not bump it as part of a general upgrade.
- **Highest semver is not the real latest.** `ncu` can pick a version that
  outranks the package's `latest` dist-tag. Check `npm view <name> dist-tags`
  and take the newest release on the `latest` line that meets
  `minimumReleaseAge`:
  - `octane`: `1.0.3` is an unrelated 2015 release. Use the 0.x line. Octane
    peers on an exact `@tsrx/oxc` version, so set `@tsrx/oxc` to that exact
    version even when `ncu` offers a newer one.
  - `@tanstack/react-pacer-devtools` and `@tanstack/solid-pacer-devtools`:
    `0.14.0` is an old release that lacks the `pacerDevtoolsPlugin` export the
    Form and Router examples use.
  - `@tanstack/preact-form`: `1.33.x` sits above `latest` and removes
    `createFormHookContexts` and `withForm`, which the Preact Form example uses.
- **Solid 2** — keep `solid-js` on `^1.9`. `solid-js@latest` is 2.x, which
  needs a port of solid-table and the Solid-built devtools panel. These
  packages require Solid 2 and stay on their last Solid 1 line until that
  port lands:
  - `@tanstack/devtools-utils` and `@tanstack/devtools-ui`: stay on `0.7.x`.
    `0.8.0` peers on `solid-js@^2`.
  - `@tanstack/solid-hotkeys`: stay on `0.25.x`. `0.26.0` and later, including
    `1.x`, peer on `solid-js@^2`. The other Hotkeys adapters can take `1.x`.
- **Solid devtools panels** — keep `@tanstack/solid-query-devtools` at
  `5.108.1` and `@tanstack/solid-router-devtools` at `1.167.3` in the Solid
  examples. `@tanstack/query-devtools` 5.108.2 through at least 5.108.9 and
  `@tanstack/router-devtools-core` 1.168.4 and later adopt a constructed
  stylesheet that the browser rejects when the panel renders inside TanStack
  Devtools ("Sharing constructed stylesheets in multiple documents is not
  allowed"), which fails the Solid Query and Router E2E suites.
- **`@tanstack/angular-virtual`** — keep `6.2.3` in the Angular examples.
  `6.2.4` pulls in `@tanstack/virtual-core` 3.22.2, which ignores every scroll
  element resize when `useCachedMeasurements` is on. The Angular realtime
  trading example then renders no rows and fails its E2E suite. The other
  Virtual adapters can take the newer release.
- **`pnpm-workspace.yaml` overrides** — `csstype` is overridden to one version
  because Octane pins it exactly, and a second copy makes `React.CSSProperties`
  incompatible with MUI `sx` types. Recheck it when Octane updates.
- **`rollup`** — keep `^4` in ember-table. `@embroider/addon-dev` doesn't
  accept Rollup 5 yet.
- **`@testing-library/jest-dom`** — keep `^7`. `vite-plugin-solid` 2.x peers
  on `^7` at most.
- **Babel 8 peer warnings** — `@rollup/plugin-babel` and some transitive Babel 7
  plugins still declare `@babel/core@^7` peers. The Ember toolchain
  (`@nullvoxpopuli/ember-vite`) supports Babel 8, and Ember builds and tests
  pass on it, so these `pnpm peers check` warnings are expected. Do not pin
  Babel back to 7 because of them.
- **Ember `.gts` files have no formatter.** oxfmt can't parse them and skips
  them. ESLint lints the `.gts` files in `packages/ember-table` only, so the
  ones in `examples/ember` have neither a formatter nor a linter. Add them back
  when oxfmt supports Ember templates.
- **Other expected `pnpm peers check` warnings** — Angular's build tooling
  pulls in a `rolldown-plugin-dts` that wants `vue-tsc` `~3.3`, and
  `@napi-rs/wasm-runtime` wants a non-alpha `@emnapi`. Neither affects the
  builds.
- **pnpm skill approvals** — pnpm lists packages that ship agent skills as
  awaiting approval. Leave them pending: the repository installs skills
  through Intent, and pending skills don't fail an install.
- **`@tanstack/intent`** — keep `0.4.0`. The 0.5 checker compiles TS and JS
  fences without framework TypeScript configuration or surrounding context. It
  rejects valid Preact and Lit examples, class-member excerpts, and deliberately
  wrong examples. 0.5.6 still reports 64 such errors. 0.5 can skip a fence
  with a `no-check` fence property or expect one with `expect-error`, but the
  repository's snippet checker only accepts bare `ts`/`tsx` fences after a
  `skill-snippet:check` marker. Keep the repository's content and
  annotated-snippet checks enabled while this migration is deferred.
