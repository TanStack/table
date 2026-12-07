/**
 * The agent's workbook tools + client-side Code Mode wiring (§12, live).
 *
 * `createAgentCodeMode(wb, handlers)` builds a QuickJS **WASM** isolate in the
 * browser and exposes four tools to the model's generated TypeScript as
 * `external_*` functions. The tools are plain async closures over the live
 * client `Workbook`, so when the model's code runs it mutates the real sheet and
 * the grid re-renders. The returned `execute_typescript` is a **client tool** for
 * `useChat` — only the LLM completion crosses to the server.
 */

import { toolDefinition } from '@tanstack/ai'
import { z } from 'zod'
import { createCodeMode } from '@tanstack/ai-code-mode'
import { stageFunction } from '@tanstack/spreadsheet-codemode'
import {
  readSheet as readSheetImpl,
  setCells as setCellsImpl,
  verify as verifyImpl,
} from '@tanstack/spreadsheet-agent'
import { formatValue } from '@tanstack/spreadsheet-core'
import {
  AGENT_SHEET,
  TRUE_RUNWAY_EXAMPLES,
  TRUE_RUNWAY_SPEC,
  agentChecks,
} from './model'
import type { Workbook } from '@tanstack/spreadsheet-core'
import type { StagedFunction } from '@tanstack/spreadsheet-codemode'

export type AgentEvent =
  | { kind: 'code'; code: string }
  | { kind: 'tool'; name: string; summary: string }
  | { kind: 'staged'; staged: StagedFunction }

export interface AgentHandlers {
  onEvent: (event: AgentEvent) => void
}

/**
 * Build the workbook tools (as Code Mode `ServerTool`s) over a live workbook.
 * The tool bodies dogfood the packaged `@tanstack/spreadsheet-agent` surface —
 * `setCells` / `readSheet` / `verify` — rather than re-implementing workbook
 * access here.
 */
function workbookTools(wb: Workbook, { onEvent }: AgentHandlers) {
  const setCells = toolDefinition({
    name: 'set_cells',
    description:
      'Write raw values or formulas into cells. Each cell is { a1, input } where input is a literal ("20") or a formula starting with "=". Returns the resulting values.',
    inputSchema: z.object({
      cells: z
        .array(z.object({ a1: z.string(), input: z.string() }))
        .describe(
          'Cells to write, e.g. [{ a1: "A1", input: "Category" }, { a1: "D2", input: "=B2*0.8" }]',
        ),
    }),
    outputSchema: z.object({
      cells: z.array(z.object({ a1: z.string(), value: z.string() })),
    }),
  }).server(async ({ cells }) => {
    // One batched transaction through the packaged tool (no display side effect;
    // the Phase-4 formatter owns display now).
    const written = setCellsImpl(wb, cells, AGENT_SHEET)
    onEvent({
      kind: 'tool',
      name: 'set_cells',
      summary: `wrote ${cells.length} cell(s)`,
    })
    return {
      cells: written.map((c) => ({ a1: c.a1, value: formatValue(c.value) })),
    }
  })

  const readSheet = toolDefinition({
    name: 'read_sheet',
    description:
      'Read the populated cells of the sheet: their A1 address, input (formula or literal), computed value, and kind (formula | literal).',
    inputSchema: z.object({}),
    outputSchema: z.object({
      cells: z.array(
        z.object({
          a1: z.string(),
          input: z.string(),
          value: z.string(),
          kind: z.string(),
        }),
      ),
    }),
  }).server(async () => {
    const cells = readSheetImpl(wb, AGENT_SHEET).map((c) => ({
      a1: c.a1,
      input: c.input,
      value: formatValue(c.value),
      kind: c.kind === 'formula' ? 'formula' : 'literal',
    }))
    onEvent({
      kind: 'tool',
      name: 'read_sheet',
      summary: `${cells.length} populated cell(s)`,
    })
    return { cells }
  })

  const authorRunway = toolDefinition({
    name: 'author_runway_function',
    description:
      'Author FN.TRUE_RUNWAY as a Code Mode function. Provide the JS function BODY (params are burn, cash, oneOff; must `return` a number). It is compiled and TESTED against the supplied examples but NOT registered — a human approves registration in the UI. Returns { passed, version, results }.',
    inputSchema: z.object({
      source: z
        .string()
        .describe(
          'Function body, e.g. "return Math.round((cash / (burn - oneOff)) * 10) / 10"',
        ),
    }),
    outputSchema: z.object({
      passed: z.boolean(),
      version: z.string(),
      results: z.array(
        z.object({
          args: z.array(z.number()),
          expected: z.number(),
          actual: z.string(),
          pass: z.boolean(),
        }),
      ),
    }),
  }).server(async ({ source }) => {
    const staged = stageFunction(
      { ...TRUE_RUNWAY_SPEC, source },
      TRUE_RUNWAY_EXAMPLES,
    )
    onEvent({ kind: 'staged', staged })
    return {
      passed: staged.passed,
      version: staged.compiled.version,
      results: staged.results.map((r) => ({
        args: r.args as Array<number>,
        expected: r.expected as number,
        actual: String(r.actual),
        pass: r.pass,
      })),
    }
  })

  const verify = toolDefinition({
    name: 'verify',
    description:
      'Self-verify the built sheet: settles async work, runs the budget checks, and scans for error cells. Returns { ok, checks, errors }.',
    inputSchema: z.object({}),
    outputSchema: z.object({
      ok: z.boolean(),
      checks: z.array(z.object({ label: z.string(), ok: z.boolean() })),
      errorCount: z.number(),
    }),
  }).server(async () => {
    // The caller sequences build + settle, then the pure `verify` returns Issues.
    await wb.settle()
    const checks = agentChecks(wb)
    const issues = verifyImpl(wb, { sheet: AGENT_SHEET, checks })
    onEvent({
      kind: 'tool',
      name: 'verify',
      summary: issues.length === 0 ? 'all checks passed' : 'checks failed',
    })
    return {
      ok: issues.length === 0,
      checks,
      errorCount: issues.filter((i) => i.ref !== undefined).length,
    }
  })

  return [setCells, readSheet, authorRunway, verify]
}

/**
 * Build the browser QuickJS-WASM Code Mode and return the `execute_typescript`
 * CLIENT tool + the generated system prompt (forward it to the server so the LLM
 * knows the available `external_*` functions). Dynamic-imports the WASM isolate
 * so it never loads during SSR.
 */
export async function createAgentCodeMode(
  wb: Workbook,
  handlers: AgentHandlers,
) {
  const { createQuickJSIsolateDriver } =
    await import('@tanstack/ai-isolate-quickjs')
  const cm = createCodeMode({
    driver: createQuickJSIsolateDriver(),
    tools: workbookTools(wb, handlers),
    timeout: 60000,
    memoryLimit: 128,
  })

  const executeTypescript = toolDefinition({
    name: 'execute_typescript',
    description:
      'Run TypeScript in a sandbox. Call the external_* functions to build and inspect the sheet. Use `return` to pass a result back.',
    inputSchema: z.object({ typescriptCode: z.string() }),
  }).client(async (input: { typescriptCode: string }) => {
    handlers.onEvent({ kind: 'code', code: input.typescriptCode })
    return cm.tool.execute!(input)
  })

  return { executeTypescript, codeModeSystemPrompt: cm.systemPrompt }
}
