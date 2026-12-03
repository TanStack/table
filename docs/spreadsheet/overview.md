---
title: Overview
---

TanStack Spreadsheet is a headless, framework-agnostic spreadsheet engine — a
dependency-graph compute core with TanStack Table display/editing on top — that
can serve as an application's state manager. It adds a plugin function registry;
asynchronous cell equations for decision models and live data, resolved through
a cached, graph-aware scheduler; Code Mode functions authored on the fly and
stored in the workbook as Snippets; bidirectional TanStack Store interop; and AI
that reads, explains, builds, and generates UI over the workbook — all proven by
a fluid-budgeting demo in which every number on screen can be flipped over and
read as an equation.

> **Status: unreleased.** Every package is `0.0.0` and `private`; nothing is
> published to npm yet. See [Installation](./installation.md) for clone-and-build
> instructions.

![The Fluid Budget capstone — a runway dashboard, an editable spreadsheet, and an async-classified feed, all on one live workbook.](./media/budget.png)

## Two roles in one dependency

TanStack Spreadsheet plays two roles at once, and they are the same object seen
from two sides:

- **A headless spreadsheet control** — the interaction layer (selection, formula
  bar, fill, clipboard, merges) projected onto the TanStack Table v9 adapter, with
  React bindings. You render; it computes.
- **A reactive state manager** — the workbook _is_ your application state. Mutate
  through patches, subscribe to regions, read settled values — no UI required.
  Every value is backed by an equation you can read back.

Because the core depends only on `@tanstack/store`, the state-manager role runs
anywhere JavaScript runs, and the control is just its first consumer.

## How it layers

- The **compute core** (`@tanstack/spreadsheet-core`) is the whole model:
  addressing, parser, dependency graph, and evaluator. Its only dependency is
  `@tanstack/store`, so it runs in Node, a worker, or a serverless function.
- **Display and editing** sit on top as adapters — the TanStack Table v9
  projection and the React bindings — none of which the core depends on.
- Because the core has no UI dependency, the **workbook is usable on its own as
  a reactive state manager**: mutate through patches, subscribe to regions, and
  read settled values. A grid is one consumer of that model, not a requirement.

A spreadsheet is not a table: a table is row-oriented with columns as schema,
while a sheet is a sparse 2D cell store with its own address space and ordering
independent of how it is displayed. The core owns addressing; TanStack Table is
a consumer of it.

## Where to go next

- [Quick Start](./quick-start.md) — build and read a workbook in a few lines.
- [Installation](./installation.md) — the packages and how to build them today.
- [Workbook API](./workbook-api.md) — the full `Workbook` surface.
