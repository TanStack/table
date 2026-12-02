// ng-packagr always emits source maps for the FESM bundles and has no option
// to turn them off.
import { readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const distDir = fileURLToPath(new URL('../dist/', import.meta.url))
const sourceMappingUrlComment = /\s*\/\/# sourceMappingURL=\S+\.map\s*$/

async function listDistFiles() {
  const entries = await readdir(distDir, {
    recursive: true,
    withFileTypes: true,
  })

  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
}

async function removeSourceMappingUrlComment(file) {
  const content = await readFile(file, 'utf8')
  const contentWithoutComment = content.replace(sourceMappingUrlComment, '\n')

  if (contentWithoutComment !== content) {
    await writeFile(file, contentWithoutComment)
  }
}

const files = await listDistFiles()
const sourceMaps = files.filter((file) => file.endsWith('.map'))
const bundles = files.filter((file) => file.endsWith('.mjs'))

await Promise.all([
  ...sourceMaps.map((file) => rm(file)),
  ...bundles.map((file) => removeSourceMappingUrlComment(file)),
])
