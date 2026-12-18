# @tanstack/spreadsheet-agent

A framework-agnostic agent toolkit over a `@tanstack/spreadsheet-core` workbook:
read a sheet, write cells in one transaction, explain a cell via the real
dependency graph, list errors and pending cells, and verify expectations. Exports
plain functions plus JSON-schema tool specs — no LLM SDK dependency, so it drops
into any agent runtime.

```bash
npm install @tanstack/spreadsheet-agent @tanstack/spreadsheet-core
```

**Experimental.** See the [agent surface guide](https://tanstack.com/table/latest/docs/spreadsheet/agent-guide).
