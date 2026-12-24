import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { groups } from '../types.ts'

const PLACEHOLDER = "'RESULTS'"

/** Writes `index.html` from the `results.json` in the same folder. */
export function renderReport(dir: string) {
  const template = readFileSync(
    path.join(import.meta.dirname, 'template.html'),
    'utf8',
  )
  if (!template.includes(PLACEHOLDER)) {
    throw new Error(`template.html has no ${PLACEHOLDER} to fill in`)
  }
  const results = JSON.parse(
    readFileSync(path.join(dir, 'results.json'), 'utf8'),
  )
  const data = JSON.stringify({ ...results, groups }).replaceAll('<', '\\u003c')
  writeFileSync(
    path.join(dir, 'index.html'),
    template.replace(PLACEHOLDER, () => data),
  )
}

if (import.meta.main) {
  const dir = process.argv[2]
  if (!dir) throw new Error('Usage: pnpm report <report folder>')
  renderReport(path.resolve(dir))
}
