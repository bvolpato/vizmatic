/**
 * Make the catalog of the package: dist/catalog.json, which the CLI reads. `pnpm build` runs it, and the build of the
 * site copies the file to docs/catalog.json.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { buildCatalog, catalogJson } from './catalog/build'

export const CATALOG_FILE = 'dist/catalog.json'

const { catalog } = await buildCatalog()
await mkdir('dist', { recursive: true })
await writeFile(CATALOG_FILE, catalogJson(catalog))
console.log(`catalog: ${catalog.count} entries`)
