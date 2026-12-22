import { isDevMode, provideBrowserGlobalErrorListeners } from '@angular/core'
import { provideRouter } from '@angular/router'
import { provideTanStackDevtools } from '@tanstack/angular-devtools/provider'
import {
  QueryClient,
  provideTanStackQuery,
} from '@tanstack/angular-query-experimental'
import { TableDevtoolsPanel } from '@tanstack/angular-table-devtools'
import { routes } from './app.routes'
import { queryDevtoolsPanel } from './query-devtools-panel'
import type { ApplicationConfig } from '@angular/core'

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideTanStackQuery(new QueryClient()),
    isDevMode()
      ? provideTanStackDevtools(() => ({
          plugins: [
            {
              name: 'TanStack Table',
              render: TableDevtoolsPanel,
            },
            {
              name: 'TanStack Query',
              render: () => queryDevtoolsPanel,
            },
          ],
        }))
      : [],
  ],
}
