import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as v8 from 'table-v8'
import * as v9First from 'table-v9-first'
import * as v9FirstStore from 'table-v9-first/store-reactivity-bindings'
import * as v9Latest from 'table-v9-latest'
import * as v9LatestStore from 'table-v9-latest/store-reactivity-bindings'
import { createTable as createV8 } from '../src/drivers/v8.ts'
import { createTable as createV9 } from '../src/drivers/v9.ts'
import { fingerprint } from '../src/fingerprint.ts'
import { scenarios } from '../src/scenarios/index.ts'
import { getVersions } from '../src/versions.ts'
import type { Driver, Lib, Scenario } from '../src/types.ts'

const versions: Array<[8 | 9, Driver, Lib]> = [
  [8, createV8, v8],
  [9, createV9, { ...v9First, ...v9FirstStore }],
  [9, createV9, { ...v9Latest, ...v9LatestStore }],
]

const runScenario = (
  scenario: Scenario,
  [major, driver, lib]: (typeof versions)[number],
) => {
  const size = Math.min(500, scenario.sizes.at(-1)!)
  const { prepare, run } = scenario.setup({
    size,
    major,
    lib,
    create: (config) => driver(lib, config),
  })
  return run(prepare())
}

test('the aliases install the intended versions', () => {
  const [first, second] = getVersions()
  assert.equal(first.label, 'v8.21.3')
  assert.equal(second.label, 'v9.0.0')
})

test('scenario ids are unique', () => {
  const ids = scenarios.map((scenario) => scenario.id)
  assert.equal(new Set(ids).size, ids.length)
})

for (const scenario of scenarios) {
  test(`${scenario.id} returns the same output in every version`, async () => {
    const outputs = await Promise.all(
      versions
        .filter(([major]) => major === 9 || !scenario.v9Only)
        .map((version) => runScenario(scenario, version)),
    )
    const hashes = outputs.map(fingerprint)
    assert.equal(new Set(hashes).size, 1, `hashes ${hashes.join(', ')}`)
    assert.notEqual(hashes[0], fingerprint([]), 'the output is empty')
  })
}
