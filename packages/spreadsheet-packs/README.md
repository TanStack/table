# @tanstack/spreadsheet-packs

Async function packs for `@tanstack/spreadsheet-core`: a mock decision-model
pack and a REST data pack, plus the plumbing to compose and namespace async
ports. I/O is injected, so tests and hosts control fetching and auth — a cell
formula can await a classification or a REST value while the evaluator never
blocks (it returns `pending` and resolves through the scheduler).

```bash
npm install @tanstack/spreadsheet-packs @tanstack/spreadsheet-core
```

**Experimental.** See [Functions, Packs & the Registry](https://tanstack.com/table/latest/docs/spreadsheet/registry-and-packs).
