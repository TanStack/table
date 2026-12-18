# @tanstack/spreadsheet-codemode

Author spreadsheet functions as small TypeScript programs ("Code Mode") and wire
them into a `@tanstack/spreadsheet-core` workbook on approval. Compilation
enforces purity (no `fetch`, timers, `Math.random`/`Date` unless declared
volatile) and gates registration behind passing examples.

> The default in-process executor uses `new Function` and is **not a sandbox** —
> a speed bump, not a security boundary. Inject a `CodeExecutor` (e.g. a QuickJS
> isolate) for untrusted code.

```bash
npm install @tanstack/spreadsheet-codemode @tanstack/spreadsheet-core
```

**Experimental.** See the [Spreadsheet docs](https://tanstack.com/table/latest/docs/spreadsheet/overview).
