import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { measureBundleSizes } from './bundle-size.ts'
import { renderReport } from './report/render.ts'
import { scenarios } from './scenarios/index.ts'
import { buildIfStale, getVersions, libSource } from './versions.ts'
import type { AddressInfo } from 'node:net'
import type { Browser } from 'playwright'
import type { PageApi } from './page.ts'
import type { Measurement, Results, Role, ScenarioResult } from './results.ts'

declare const bench: PageApi

const CASE_TIMEOUT_MS = 120_000
const root = path.resolve(import.meta.dirname, '..')

const { values: flags } = parseArgs({
  options: {
    local: { type: 'boolean', default: false },
    repo: { type: 'string', default: path.resolve(root, '..') },
    only: { type: 'string' },
    quick: { type: 'boolean', default: false },
    out: { type: 'string' },
    help: { type: 'boolean', short: 'h', default: false },
  },
})

if (flags.help) {
  console.log(`pnpm bench [options]

  --local        Measure the local build in place of the latest release
  --repo <path>  Table checkout that --local reads (default: this one)
  --only <list>  Scenario ids or groups, separated by commas
  --quick        Skip sizes above 10,000
  --out <path>   Report folder (default: reports/<version>, or reports/local
                 when --local, --only or --quick is set)`)
  process.exit()
}

const only = flags.only?.split(',')
const selected = scenarios
  .filter(({ id, group }) => !only || only.includes(id) || only.includes(group))
  .map((scenario) => ({
    ...scenario,
    sizes: scenario.sizes.filter((size) => !flags.quick || size <= 10_000),
  }))
if (selected.length === 0) throw new Error(`No scenario matches ${flags.only}`)

const versions = getVersions(flags.local ? flags.repo : undefined)
if (flags.local) buildIfStale(versions[2])

const partial = flags.local || flags.quick || only
const outDir = path.resolve(
  flags.out ??
    path.join(root, 'reports', partial ? 'local' : versions[2].label),
)
mkdirSync(outDir, { recursive: true })

const scripts = new Map<string, string>()
for (const version of versions) {
  const { outputFiles } = await build({
    stdin: {
      contents: `import * as lib from 'lib'
import { install } from './page.ts'
import { createTable } from './drivers/v${version.major}.ts'
install(lib, createTable, ${version.major})`,
      resolveDir: import.meta.dirname,
    },
    plugins: [
      {
        name: 'lib',
        setup: ({ onResolve, onLoad }) => {
          onResolve({ filter: /^lib$/ }, () => ({
            path: 'lib',
            namespace: 'lib',
          }))
          onLoad({ filter: /.*/, namespace: 'lib' }, () => ({
            contents: libSource(version),
            resolveDir: version.dir,
          }))
        },
      },
    ],
    bundle: true,
    minify: true,
    format: 'esm',
    write: false,
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  scripts.set(version.role, outputFiles[0].text)
}

const server = createServer((request, response) => {
  const role = path.basename(request.url!, '.js')
  const isScript = request.url!.endsWith('.js')
  // These two headers give the page the precise timer
  response.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
  response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
  response.setHeader('Content-Type', isScript ? 'text/javascript' : 'text/html')
  response.end(
    isScript
      ? scripts.get(role)
      : `<!doctype html><script type="module" src="/${role}.js"></script>`,
  )
})
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

const launch = () => chromium.launch({ args: ['--js-flags=--expose-gc'] })

/** Opens a page of its own, so no version inherits another's heap or JIT state. */
async function measure(
  browser: Browser,
  role: Role,
  id: string,
  size: number,
): Promise<Measurement> {
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    const crashed = new Promise<never>((_, reject) => {
      page.on('crash', () => reject(new Error('The page crashed')))
      page.on('pageerror', reject)
      setTimeout(() => reject(new Error('Timed out')), CASE_TIMEOUT_MS).unref()
    })
    const open = async () => {
      await page.goto(`${origin}/${role}`)
      await page.waitForFunction(() => 'bench' in window)
      await page.evaluate(([id, size]) => bench.setup(id, size), [
        id,
        size,
      ] as const)
    }
    const work = async () => {
      await open()
      const time = await page.evaluate(() => bench.measure())

      // A reload clears what the timed runs left behind
      await open()
      const session = await context.newCDPSession(page)
      const readHeap = async () => {
        await session.send('HeapProfiler.collectGarbage')
        await session.send('HeapProfiler.collectGarbage')
        const usage = await session.send('Runtime.getHeapUsage')
        return usage.usedSize + usage.backingStorageSize
      }
      const before = await readHeap()
      await page.evaluate(() => bench.hold())
      const heap = Math.max(0, (await readHeap()) - before)
      const hash = await page.evaluate(() => bench.hash())
      return { ...time, heap, hash }
    }
    return await Promise.race([work(), crashed])
  } finally {
    await context.close().catch(() => {})
  }
}

let browser = await launch()
const results: Results = {
  startedAt: new Date().toISOString(),
  machine: `${os.cpus()[0].model}, ${Math.round(os.totalmem() / 2 ** 30)} GB`,
  chromium: browser.version(),
  versions: versions.map(({ role, label }) => ({ role, label })),
  planned: selected.length,
  bundle: {},
  scenarios: [],
}
const save = () => {
  writeFileSync(path.join(outDir, 'results.json'), JSON.stringify(results))
  renderReport(outDir)
}

for (const version of versions) {
  results.bundle[version.role] = await measureBundleSizes(version)
}
save()
console.log(`Report: ${path.join(outDir, 'index.html')}`)

const tryMeasure = async (role: Role, id: string, size: number) => {
  try {
    return await measure(browser, role, id, size)
  } catch (error) {
    console.log(`  ${role} at ${size}: ${(error as Error).message}`)
    if (!browser.isConnected()) browser = await launch()
    return null
  }
}

let mismatches = 0
for (const [index, scenario] of selected.entries()) {
  const { id, sizes, v9Only } = scenario
  const { setup: _, ...details } = scenario
  const result: ScenarioResult = { ...details, versions: {} }
  const roles = versions
    .filter(({ major }) => major === 9 || !v9Only)
    .map(({ role }) => role)
  for (const role of roles) result.versions[role] = []

  for (const [sizeIndex, size] of sizes.entries()) {
    // Versions take turns going first, so a slow drift favors none of them
    const offset = (index + sizeIndex) % roles.length
    for (const role of [...roles.slice(offset), ...roles.slice(0, offset)]) {
      const measured = result.versions[role]!
      // A version that failed at one size is not tried at larger ones
      const failed = sizeIndex > 0 && measured[sizeIndex - 1] === null
      measured[sizeIndex] = failed ? null : await tryMeasure(role, id, size)
    }
    const hashes = roles.flatMap(
      (role) => result.versions[role]![sizeIndex]?.hash ?? [],
    )
    if (new Set(hashes).size > 1) {
      mismatches++
      console.log(`  Output differs at ${size}: ${hashes.join(', ')}`)
    }
  }
  result.repeat = result.versions.newest!.at(-1)
    ? await tryMeasure('newest', id, sizes.at(-1)!)
    : null
  results.scenarios.push(result)
  save()

  const last = roles.map((role) => {
    const measured = result.versions[role]!.at(-1)
    return measured ? `${measured.ms.toFixed(2)} ms` : 'no result'
  })
  console.log(`${index + 1}/${selected.length} ${id}: ${last.join(' | ')}`)
}

results.finishedAt = new Date().toISOString()
save()
await browser.close()
server.close()
if (mismatches > 0) {
  console.error(`Versions returned different output in ${mismatches} cases`)
  process.exitCode = 1
}
