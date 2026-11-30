/** The parts of `vizmatic/parts` in a film that a browser draws. They share the engine of the page, because it has the clock. */
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

interface Resolver { onResolve(options: { filter: RegExp }, callback: (args: { path: string; importer: string }) => unknown): void }

/** The file of the parts: beside this one in the package, and in the source one folder up. */
function partsFile(): string | undefined {
    const here = typeof __dirname !== 'undefined' ? __dirname : dirname(fileURLToPath(import.meta.url))
    return [join(here, 'parts.js'), join(here, '..', 'parts.ts'), join(here, '..', '..', 'parts.ts')].find(existsSync)
}

/** Let a bundle of a film have the parts, with `engine` as what they import. */
export function withParts(build: Resolver, engine: string): void {
    const file = partsFile()
    if (!file) return
    const folder = join(dirname(file), 'parts')
    build.onResolve({ filter: /^vizmatic\/parts$/ }, () => ({ path: file }))
    build.onResolve({ filter: /^\.\.?\/stage(\.js)?$/ }, ({ importer }) => (importer === file || dirname(importer) === folder ? { path: engine, external: true } : undefined))
}
