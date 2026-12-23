import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')

export interface Version {
  /** The version's fixed place in every chart: oldest, middle, newest */
  role: 'v8' | 'v9-first' | 'newest'
  label: string
  major: 8 | 9
  /** The `table-core` package folder */
  dir: string
}

const readPackage = (dir: string) =>
  JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'))

const installed = (alias: string) => path.join(root, 'node_modules', alias)

/** Every run compares exactly three versions, so every chart has the same three lines. */
export function getVersions(local?: string): [Version, Version, Version] {
  const v8 = installed('table-v8')
  const first = installed('table-v9-first')
  const newest = local
    ? path.resolve(local, 'packages/table-core')
    : installed('table-v9-latest')
  return [
    { role: 'v8', label: `v${readPackage(v8).version}`, major: 8, dir: v8 },
    {
      role: 'v9-first',
      label: `v${readPackage(first).version}`,
      major: 9,
      dir: first,
    },
    {
      role: 'newest',
      label: local ? 'local' : `v${readPackage(newest).version}`,
      major: 9,
      dir: newest,
    },
  ]
}

const newestMtime = (dir: string) =>
  Math.max(
    ...readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map(
        (entry) => statSync(path.join(entry.parentPath, entry.name)).mtimeMs,
      ),
  )

/** Rebuilds a local checkout when its source is newer than its build. */
export function buildIfStale(version: Version) {
  const dist = path.join(version.dir, 'dist/index.js')
  const built = statSync(dist, { throwIfNoEntry: false })?.mtimeMs ?? 0
  if (built > newestMtime(path.join(version.dir, 'src'))) return
  console.log(`Building ${version.dir}`)
  execFileSync('pnpm', ['build'], { cwd: version.dir, stdio: 'inherit' })
}

/** Source of a module that exports everything a driver needs from a version. */
export function libSource({ major, dir }: Version) {
  if (major === 8) {
    return `export * from ${JSON.stringify(path.join(dir, 'build/lib/index.mjs'))}`
  }
  const from = (file: string) => JSON.stringify(path.join(dir, 'dist', file))
  return `export * from ${from('index.js')}
export { storeReactivityBindings } from ${from('store-reactivity-bindings.js')}`
}
