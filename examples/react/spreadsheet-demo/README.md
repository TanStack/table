# Spreadsheet demo

A [TanStack Start](https://tanstack.com/start) app (M13) that exercises the
spreadsheet engine across one route per capability, all bound to live
workbooks.

## Routes

| Route        | Demonstrates                                                                             | Milestone |
| ------------ | ---------------------------------------------------------------------------------------- | --------- |
| `/`          | Landing page and index of the routes below.                                              | M13       |
| `/grid`      | The live spreadsheet grid on the TanStack Table v9 adapter (selection, fill, formulas).  | M13       |
| `/functions` | The function registry and pluggable function packs (toggling a pack rebuilds the sheet). | M13       |
| `/async`     | Asynchronous cell equations: a `pending` value resolved through the scheduler.           | M13 (M9)  |
| `/agent`     | A live TanStack AI Code Mode agent that builds a sheet and authors a Code Mode function. | M15       |
| `/budget`    | The "Fluid Budget" capstone — guardrails-as-formulas, async classification, runway.      | M14       |

## Running

From the repository root (build the workspace packages first if you have not):

```bash
pnpm install
pnpm --filter spreadsheet-demo dev
```

## `ANTHROPIC_API_KEY` (the `/agent` route)

Only `/agent` calls a live LLM. It needs an `ANTHROPIC_API_KEY`:

```bash
cp .env.example .env.local   # in this directory
# then edit .env.local and set ANTHROPIC_API_KEY=...
```

The key is read **server-side** by the `/api/agent` route (via
`@tanstack/ai-anthropic`) and never reaches the browser. The browser runs the
agent loop and executes the generated TypeScript locally in a QuickJS WASM
isolate. Every other route works without any key.
