import { useState } from 'react'
import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRoute,
} from '@tanstack/react-router'
import appCss from '../styles.css?url'
import type { ReactNode } from 'react'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'TanStack Spreadsheet — demo' },
    ],
    links: [{ rel: 'stylesheet', href: appCss }],
  }),
  component: RootComponent,
})

/** One route per capability (§8.0): the demo is a tour, not a mega-screen. */
const NAV: Array<{ to: string; label: string; blurb: string }> = [
  { to: '/', label: 'Tour', blurb: 'start here' },
  {
    to: '/simple-spreadsheet',
    label: 'Simple Spreadsheet',
    blurb: 'the spreadsheet (M1–M7)',
  },
  {
    to: '/state-manager',
    label: 'State Manager',
    blurb: 'form in → sheet → values out',
  },
  { to: '/functions', label: 'Functions', blurb: 'registry + catalog (M8)' },
  { to: '/async', label: 'Async', blurb: 'pending → resolved (M9)' },
  {
    to: '/agent',
    label: 'Agent',
    blurb: 'live Code Mode builds a sheet (M15)',
  },
  { to: '/budget', label: 'Fluid Budget', blurb: 'the capstone (M14)' },
]

function RootComponent() {
  const [navOpen, setNavOpen] = useState(false)
  const close = () => setNavOpen(false)
  return (
    <RootDocument>
      <div className="shell">
        <button
          className="nav-toggle"
          onClick={() => setNavOpen((o) => !o)}
          aria-label="Toggle menu"
          aria-expanded={navOpen}
        >
          ☰
        </button>
        {navOpen && <div className="nav-backdrop" onClick={close} />}
        <aside className={`nav ${navOpen ? 'open' : ''}`}>
          <div className="brand">
            <span className="brand-mark">▦</span>
            <span>TanStack Spreadsheet</span>
            <button
              className="nav-close"
              onClick={close}
              aria-label="Close menu"
            >
              ✕
            </button>
          </div>
          <nav>
            {NAV.map((n) => (
              <Link
                key={n.to}
                to={n.to}
                activeOptions={{ exact: n.to === '/' }}
                className="nav-link"
                activeProps={{ className: 'nav-link active' }}
                onClick={close}
              >
                <span className="nav-label">{n.label}</span>
                <span className="nav-blurb">{n.blurb}</span>
              </Link>
            ))}
          </nav>
          <div className="nav-foot">headless engine · TanStack Start shell</div>
        </aside>
        <main className="main">
          <Outlet />
        </main>
      </div>
    </RootDocument>
  )
}

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
