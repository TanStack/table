# @tanstack/spreadsheet-store

TanStack Store interop for `@tanstack/spreadsheet-core`: store-backed virtual
sheets a formula can reference, and Tier-1 staging with provenance.

> The cell/range facades (`cellValueFacade`, `rangeFacade`, `writeCells`) now
> live in `@tanstack/spreadsheet-core` and are re-exported here for
> back-compat; import them from core in new code.

```bash
npm install @tanstack/spreadsheet-store @tanstack/spreadsheet-core @tanstack/store
```

**Experimental.** See the [Store interop guide](https://tanstack.com/table/latest/docs/spreadsheet/store-guide).
