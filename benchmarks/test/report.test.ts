import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { renderReport } from '../src/report/render.ts'

test('the report contains the results', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'table-benchmarks-'))
  try {
    writeFileSync(
      path.join(dir, 'results.json'),
      JSON.stringify({ machine: 'test </script> machine' }),
    )
    renderReport(dir)
    const html = readFileSync(path.join(dir, 'index.html'), 'utf8')
    assert.match(
      html,
      /const data = \{"machine":"test \\u003c\/script> machine"/,
    )
  } finally {
    rmSync(dir, { recursive: true })
  }
})
