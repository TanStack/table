/**
 * Parse-time validation (M8, §2.2). The same descriptor metadata that drives
 * the catalog also validates a formula *before* it is committed: unknown
 * function names and out-of-range argument counts are reported up front rather
 * than only surfacing as `#NAME?` / `#VALUE!` cell values at eval time.
 *
 * This is an inspection surface for UI (formula-bar linting) and AI agents; it
 * deliberately does not change the evaluator's own error-as-value behaviour.
 */

import type { FunctionRegistry } from './ports'
import type { Node } from './types'

/** One problem found by {@link validateCalls}. */
export interface FunctionDiagnostic {
  /** The cell error this would produce at eval time. */
  code: '#NAME?' | '#VALUE!'
  kind: 'unknown-function' | 'arg-count'
  /** The offending function name (as written). */
  name: string
  message: string
}

/**
 * Walk an AST and validate every function call against the registry. Returns a
 * diagnostic per problem (empty = valid). Does not throw.
 */
export function validateCalls(
  ast: Node,
  registry: FunctionRegistry,
): Array<FunctionDiagnostic> {
  const out: Array<FunctionDiagnostic> = []

  const walk = (node: Node): void => {
    switch (node.type) {
      case 'call': {
        const def = registry.get(node.name)
        if (!def) {
          out.push({
            code: '#NAME?',
            kind: 'unknown-function',
            name: node.name,
            message: `unknown function '${node.name}'`,
          })
        } else {
          const min = def.minArgs ?? 0
          const max = def.maxArgs ?? min
          const n = node.args.length
          if (n < min || n > max) {
            const range =
              max === Infinity
                ? `at least ${min}`
                : min === max
                  ? `${min}`
                  : `${min}–${max}`
            out.push({
              code: '#VALUE!',
              kind: 'arg-count',
              name: node.name,
              message: `'${node.name}' expects ${range} argument(s) but got ${n}`,
            })
          }
        }
        for (const a of node.args) walk(a)
        break
      }
      case 'unary':
        walk(node.operand)
        break
      case 'binary':
        walk(node.left)
        walk(node.right)
        break
      default:
        break
    }
  }

  walk(ast)
  return out
}
