/**
 * A workbook has one async port, but a workbook may hold several async packs
 * (decision + REST + …). The scheduler groups requests by function name and
 * calls the port once per function, so routing by name is all that's needed.
 */

import type { AsyncPort, AsyncRequest } from '@tanstack/spreadsheet-core'

export interface PortRoute {
  /** Which function names this port handles (e.g. `/^JEV\./`). */
  test: (name: string) => boolean
  port: AsyncPort
}

/**
 * Compose several ports into one, routing each function-name batch to the first
 * matching route. Unmatched functions resolve to `#NAME?` (no handler).
 */
export function composeAsyncPort(routes: Array<PortRoute>): AsyncPort {
  return {
    execute(name, requests, signal) {
      const route = routes.find((r) => r.test(name))
      if (!route) {
        return Promise.resolve(
          requests.map((req: AsyncRequest) => ({
            key: req.key,
            value: { kind: 'error', code: '#NAME?' },
          })),
        )
      }
      return route.port.execute(name, requests, signal)
    },
  }
}

/** Convenience: route a port by a namespace prefix like `'JEV'` or `'REST'`. */
export function namespacedPort(namespace: string, port: AsyncPort): PortRoute {
  const prefix = namespace.toUpperCase() + '.'
  return { test: (name) => name.toUpperCase().startsWith(prefix), port }
}
