import { createServerFn } from '@tanstack/react-start'
import {
  composeAsyncPort,
  decisionPort,
  namespacedPort,
  restPort,
} from '@tanstack/spreadsheet-packs'
import { CANNED_ENDPOINTS, decisionModel } from './model'
import type { AsyncArgValue, AsyncPort } from '@tanstack/spreadsheet-core'

interface Payload {
  name: string
  version: string
  // Async args include range grids (CellValue[][]), so this is AsyncArgValue,
  // not CellValue — matching what AsyncRequest.args carries.
  requests: Array<{ key: string; args: Array<AsyncArgValue> }>
}

/**
 * The async execution proxy as a TanStack Start **server function** (§8.0). This
 * handler runs server-side only, so the model, the canned endpoints, and (in a
 * real deployment) API keys never reach the client bundle. It routes each batch
 * to the right pack port by function name.
 */
export const decideServerFn = createServerFn({ method: 'POST' })
  .validator((d: Payload) => d)
  .handler(async ({ data }) => {
    const port = composeAsyncPort([
      namespacedPort('JEV', decisionPort(decisionModel, { latency: 600 })),
      namespacedPort(
        'REST',
        restPort(async (url) => {
          if (!(url in CANNED_ENDPOINTS)) throw new Error('404')
          return CANNED_ENDPOINTS[url]
        }),
      ),
    ])
    const requests = data.requests.map((r) => ({
      name: data.name,
      version: data.version,
      key: r.key,
      args: r.args,
    }))
    return port.execute(data.name, requests)
  })

/** Client {@link AsyncPort} that forwards each batch to the server function. */
export function serverAsyncPort(): AsyncPort {
  return {
    async execute(name, requests) {
      return decideServerFn({
        data: {
          name,
          version: requests[0]?.version ?? '',
          requests: requests.map((r) => ({ key: r.key, args: r.args })),
        },
      })
    },
  }
}
