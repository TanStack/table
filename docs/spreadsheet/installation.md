---
title: Installation
---

> **Experimental.** The spreadsheet packages ship alongside TanStack Table and
> share its version line, but the API is still settling — expect changes between
> minor releases.

## The packages

Start with `@tanstack/spreadsheet-core`; add the others only as you need them.

```bash
npm install @tanstack/spreadsheet-core
```

| Package                             | Install it when you need…                                                            |
| ----------------------------------- | ------------------------------------------------------------------------------------ |
| `@tanstack/spreadsheet-core`        | The engine itself — addressing, parser, dependency graph, evaluator. Always.         |
| `@tanstack/spreadsheet-table-v9`    | To project a sheet into a TanStack Table **v9** grid, with the `spreadsheetFeature`. |
| `@tanstack/spreadsheet-table-utils` | Projection helpers shared by the table adapter — a transitive dependency.            |
| `@tanstack/react-spreadsheet`       | React bindings (hooks) over workbook subscriptions.                                  |
| `@tanstack/spreadsheet-xlsx`        | To import/export `.xlsx` workbooks (values + formulas).                              |
| `@tanstack/spreadsheet-packs`       | Async function packs: a mock decision model and a REST data pack.                    |
| `@tanstack/spreadsheet-store`       | TanStack Store interop: cell/range facades, virtual sheets, Tier-1 staging.          |
| `@tanstack/spreadsheet-codemode`    | Code Mode cell functions authored on the fly, plus an AI read/build toolkit.         |
| `@tanstack/spreadsheet-agent`       | A framework-agnostic agent toolkit (read/write/explain/verify) over a workbook.      |

The React bindings also need their peers:

```bash
npm install @tanstack/react-spreadsheet @tanstack/table-core react react-dom
```

## Build from source

The packages live in the TanStack Table monorepo.

```bash
git clone https://github.com/TanStack/table.git
cd table
pnpm install
pnpm build        # builds all packages (ESM + .d.ts via tsdown)
```

See [Quick Start](./quick-start.md) for first usage, and the repository's
[Contributing guide](https://github.com/TanStack/table/blob/main/CONTRIBUTING.md)
for the full development loop.
