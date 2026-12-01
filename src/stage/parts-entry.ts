/** The modules beside the engine, `vizmatic/parts` and `vizmatic/tabletop`, in a film that a browser draws. They share the engine of the page, because it has the clock. */
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

interface Resolver { onResolve(options: { filter: RegExp }, callback: (args: { path: string; importer: string }) => unknown): void }

/** The file of a module: beside this one in the package, and in the source one folder up. */
function fileOf(module: string): string | undefined {
    const here = typeof __dirname !== 'undefined' ? __dirname : dirname(fileURLToPath(import.meta.url))
    return [join(here, `${module}.js`), join(here, '..', `${module}.ts`), join(here, '..', '..', `${module}.ts`)].find(existsSync)
}

/** Let a bundle of a film have the modules, with `engine` as what they import. */
export function withParts(build: Resolver, engine: string): void {
    const files = ['parts', 'tabletop'].flatMap((module) => { const file = fileOf(module); return file ? [{ module, file, folder: join(dirname(file), module) }] : [] })
    if (files.length === 0) return
    for (const { module, file } of files) build.onResolve({ filter: new RegExp(`^vizmatic/${module}$`) }, () => ({ path: file }))
    build.onResolve({ filter: /^\.\.?\/stage(\.js)?$/ }, ({ importer }) => (files.some(({ file, folder }) => importer === file || dirname(importer) === folder) ? { path: engine, external: true } : undefined))
}

/** The view of the tables that the environment asks for. A page has no environment, so a bundle of a film has its value. */
export const viewOfTables = (): Record<string, string> => ({ 'process.env.VIZMATIC_TABLETOP': JSON.stringify(process.env.VIZMATIC_TABLETOP ?? '') })
