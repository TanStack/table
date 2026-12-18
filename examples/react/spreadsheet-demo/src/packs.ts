import { toNum } from '@tanstack/spreadsheet-core'
import type { FunctionPack } from '@tanstack/spreadsheet-core'

/**
 * A test/demo sync pack (§2) — the kind a domain team would ship. Namespaced
 * under `ACME`, registered per-workbook, impossible to shadow a builtin.
 */
export function acmePack(): FunctionPack {
  return {
    name: 'ACME',
    version: '1.0.0',
    functions: [
      {
        name: 'ACME.TAX',
        kind: 'sync',
        minArgs: 1,
        maxArgs: 1,
        description: 'Apply the ACME 9% tax rate to an amount.',
        returns: 'number',
        args: [{ name: 'amount', type: 'number' }],
        evaluate(ctx) {
          const n = toNum(ctx.args.scalar(0))
          return typeof n === 'number' ? n * 0.09 : n
        },
      },
      {
        name: 'ACME.MARGIN',
        kind: 'sync',
        minArgs: 2,
        maxArgs: 2,
        description: 'Gross margin % from revenue and cost.',
        returns: 'number',
        args: [
          { name: 'revenue', type: 'number' },
          { name: 'cost', type: 'number' },
        ],
        evaluate(ctx) {
          const rev = toNum(ctx.args.scalar(0))
          const cost = toNum(ctx.args.scalar(1))
          if (typeof rev !== 'number') return rev
          if (typeof cost !== 'number') return cost
          if (rev === 0) return { kind: 'error', code: '#DIV/0!' }
          return Math.round(((rev - cost) / rev) * 1000) / 10
        },
      },
    ],
  }
}
