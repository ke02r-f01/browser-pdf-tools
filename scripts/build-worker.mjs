import { relative, join } from 'node:path'
import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'

// Run after Vite has copied PDF.js fonts, character maps and decoders.
const files = (await readdir('dist', { recursive: true, withFileTypes: true }))
  .filter(entry => entry.isFile() && entry.name !== 'sw.js')
  .map(entry => relative('dist', join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
  .sort()
const source = await readFile('scripts/sw.js', 'utf8')
const hash = createHash('sha256').update(source)
for (const file of files) hash.update(file).update(await readFile('dist/' + file))
await writeFile('dist/sw.js', `const version = '${hash.digest('hex')}'\nconst files = ${JSON.stringify(files)}\n${source}`)
