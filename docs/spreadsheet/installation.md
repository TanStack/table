---
title: Installation
---

> **Not yet on npm.** Every package is `0.0.0` and `private`, so there is no
> `npm install` to run yet. For now, clone the repository and build from source
> (see [Build from source](#build-from-source) below). The package names below
> are the ones the published packages will carry.

## The packages

Start with `@tanstack/spreadsheet-core`; add the others only as you need them.

| Package                             | Install it when you need…                                                                         |
| ----------------------------------- | ------------------------------------------------------------------------------------------------- |
| `@tanstack/spreadsheet-core`        | The engine itself — addressing, parser, dependency graph, evaluator. Always.                      |
| `@tanstack/spreadsheet-table-v9`    | To project a sheet into a TanStack Table **v9** grid, with the `spreadsheetFeature`.              |
| `@tanstack/spreadsheet-table-utils` | Internal projection helpers for the v9 adapter — a transitive dependency, not installed directly. |
| `@tanstack/react-spreadsheet`       | React bindings (hooks) over workbook subscriptions.                                               |
| `@tanstack/spreadsheet-xlsx`        | To import/export `.xlsx` workbooks (values + formulas).                                           |
| `@tanstack/spreadsheet-packs`       | Async function packs: a mock decision model (`JEV.*`) and a REST data pack.                       |
| `@tanstack/spreadsheet-store`       | TanStack Store interop: cell/range facades, virtual sheets, Tier-1 staging.                       |
| `@tanstack/spreadsheet-codemode`    | Code Mode cell functions authored on the fly, plus an AI read/build toolkit.                      |

## Build from source

```bash
git clone <this-repo>
cd spreadsheet
nvm use          # Node version from .nvmrc
corepack enable  # use the pinned pnpm
pnpm install
pnpm build       # builds all packages (ESM + CJS + .d.ts via tsup)
```

Then reference a package by its workspace path, or wire the built `dist/`
outputs into your app. See [Quick Start](./quick-start.md) for first usage and
[Contributing](../CONTRIBUTING.md) for the full development loop.
