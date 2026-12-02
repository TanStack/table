import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.argv[2] ?? 'dist'
const comment = /\r?\n\/\/# sourceMappingURL=.*\n?$/

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      walk(path)
      continue
    }
    if (!name.endsWith('.mjs')) continue
    const text = readFileSync(path, 'utf8')
    const next = text.replace(comment, '\n')
    if (next !== text) writeFileSync(path, next)
  }
}

walk(root)
