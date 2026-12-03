# Spreadsheet demo

A [TanStack Start](https://tanstack.com/start) app that exercises the headless
spreadsheet engine across one route per capability, all bound to live workbooks.

## Routes

| Route                 | Demonstrates                                                                              |
| --------------------- | ----------------------------------------------------------------------------------------- |
| `/`                   | Landing page and index of the routes below.                                               |
| `/simple-spreadsheet` | The live grid on the TanStack Table v9 adapter (selection, fill, formulas, xlsx I/O).     |
| `/state-manager`      | A plain form whose inputs/outputs are workbook cells — the spreadsheet as app state.      |
| `/functions`          | The function registry and pluggable function packs (toggling a pack rebuilds the sheet).  |
| `/async`              | Asynchronous cell equations: a `pending` value resolved through the scheduler.            |
| `/agent`              | A live TanStack AI Code Mode agent that builds a sheet and authors a Code Mode function.  |
| `/budget`             | The "Fluid Budget" capstone — guardrails-as-formulas, async classification, runway.       |

## Running

From the repository root (build the workspace packages first if you have not):

```bash
pnpm install
pnpm --filter tanstack-react-table-example-spreadsheet-demo dev
```

## `ANTHROPIC_API_KEY` (the `/agent` route)

Only `/agent` calls a live LLM. It needs an `ANTHROPIC_API_KEY`:

```bash
cp .env.example .env.local   # in this directory
# then edit .env.local and set ANTHROPIC_API_KEY=...
```

The key is read **server-side** by the `/api/agent` route (via
`@tanstack/ai-anthropic`) and never reaches the browser. The browser runs the
agent loop and executes the generated orchestration TypeScript locally in a
QuickJS WASM isolate. Every other route works without any key.

> [!WARNING]
> `/api/agent` is an **unauthenticated** proxy to the server's Anthropic key with
> no rate limiting — it's built for local development. Do not deploy this example
> publicly as-is; anyone who can reach the route can spend your key. Add
> authentication and rate limiting before hosting it anywhere.
