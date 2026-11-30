import { readdir, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { DRAWN_KINDS, type Catalog, type CatalogKind } from '../../src/catalog/types'
import { buildCatalog, catalogJson, type CatalogBuild } from './build'
import { defaultPoolSize, framesToJob, RasterPool } from '../../src/stage/raster'
import { compileExample } from './draw'
import { type Example, EXAMPLE_DIR, hasPreview, pictureHash, PREVIEW_DIR, PREVIEWS_FILE } from './examples'

/** How many entries of a kind have an example and a picture, at the least. `pnpm catalog:update` raises the numbers. */
export const COVERAGE_FILE = 'catalog/coverage.json'

/** Entries of a drawn kind that have no example, and why. */
export const NO_EXAMPLE: Readonly<Record<string, string>> = {
    registerFont: 'a font is a file beside the film, and an example is one file',
}

export type Coverage = Partial<Record<CatalogKind, { examples: number; previews: number }>>

export function coverageOf(catalog: Catalog): Coverage {
    return Object.fromEntries(catalog.kinds.filter(({ examples, previews }) => examples + previews > 0).map(({ kind, examples, previews }) => [kind, { examples, previews }]))
}

export async function readCoverage(): Promise<Coverage> {
    return JSON.parse(await readFile(COVERAGE_FILE, 'utf8').catch(() => '{}')) as Coverage
}

/** What is wrong with the entries, the examples and the pictures. Nothing is drawn. One line each, with what to run. */
export function catalogProblems({ catalog, examples, previews, problems }: CatalogBuild, floor: Coverage): string[] {
    const found = [...problems]
    for (const entry of catalog.entries) {
        if (DRAWN_KINDS.includes(entry.kind) && entry.example === null && !Object.hasOwn(NO_EXAMPLE, entry.id)) {
            found.push(`${entry.id} is of the kind ${entry.kind} and has no example. Write a whole film of 8 to 25 lines in ${EXAMPLE_DIR}/${entry.id}.ts, then run pnpm catalog:update and look at its picture.`)
        }
    }
    const listed = (ids: readonly string[]) => `${ids.slice(0, 5).join(', ')}${ids.length > 5 ? ` and ${ids.length - 5} more` : ''}`
    const none: string[] = [], old: string[] = [], other: string[] = []
    for (const { id, hash } of examples.values()) {
        const record = previews.previews[id]
        if (!record || !hasPreview(id)) none.push(id)
        else if (record.source !== hash) old.push(id)
        else if (record.picture !== pictureHash(id)) other.push(id)
    }
    if (none.length > 0) found.push(`These examples of ${EXAMPLE_DIR} have no picture: ${listed(none)}. Run pnpm catalog:update, and look at them.`)
    if (old.length > 0) found.push(`These pictures are older than their example in ${EXAMPLE_DIR}: ${listed(old)}. Run pnpm catalog:update, and look at them.`)
    if (other.length > 0) found.push(`These pictures are not the ones that were drawn from their example in ${EXAMPLE_DIR}: ${listed(other)}. Run pnpm catalog:update, and look at them.`)
    for (const id of Object.keys(previews.previews)) if (!examples.has(id)) found.push(`${PREVIEWS_FILE} has a picture of ${id}, and there is no such example. Run pnpm catalog:update.`)
    const now = coverageOf(catalog)
    for (const [kind, least] of Object.entries(floor) as [CatalogKind, { examples: number; previews: number }][]) {
        for (const what of ['examples', 'previews'] as const) {
            const have = now[kind]?.[what] ?? 0
            if (have < least[what]) found.push(`${have} entries of the kind ${kind} have ${what}, and ${COVERAGE_FILE} says ${least[what]} at the least. Give the entries their ${what} back, or lower the number when an entry is gone on purpose.`)
        }
    }
    return found
}

/** Pictures that no example has. */
export async function orphanPictures(ids: ReadonlySet<string>): Promise<string[]> {
    const walk = async (directory: string): Promise<string[]> => (await Promise.all((await readdir(directory, { withFileTypes: true }).catch(() => [])).map((entry) => (entry.isDirectory() ? walk(join(directory, entry.name)) : [join(directory, entry.name)])))).flat()
    return (await walk(PREVIEW_DIR)).filter((path) => !ids.has(relative(PREVIEW_DIR, path).split(sep).join('/').replace(/\.webp$/, '')))
}

/** A built file that is not what the sources say. */
export async function staleFile(path: string, catalog: Catalog, run: string): Promise<string | null> {
    const text = await readFile(path, 'utf8').catch(() => null)
    if (text === null) return `${path} does not exist. Run ${run}.`
    return text === catalogJson(catalog) ? null : `${path} is not current. Run ${run}.`
}

export interface CatalogCheck {
    build: CatalogBuild
    problems: string[]
    /** How many examples ran as a film, and how many of them were drawn. */
    compiled: number
    drawn: number
}

/** The width at which an example is drawn for the check. */
const DRAWN_WIDTH = 160

/**
 * Run each example as a film, and draw a small frame of those that the processor draws fast: text, charts, systems, light.
 * A frame of the rest takes seconds on a processor (solids, materials) or needs a GPU (GLSL), so only its film runs.
 */
async function runExamples(examples: readonly Example[], problems: string[]): Promise<{ compiled: number; drawn: number }> {
    const pool = new RasterPool(Math.min(4, defaultPoolSize())), drawings: Promise<void>[] = []
    let compiled = 0
    const broken = ({ id, path }: Example, error: unknown) => { problems.push(`${path} does not run: ${(error as Error).message} Change the example, then run pnpm catalog:update ${id}.`) }
    try {
        for (const example of examples) {
            try {
                const { film, gpu, solid, time } = await compileExample(example)
                compiled++
                if (gpu || solid || /\bmaterial\(/.test(example.source)) continue
                const frame = film.frame(time), height = Math.round(DRAWN_WIDTH * film.height / film.width)
                if (frame.ops.length === 0) throw new Error(`Its still at ${time} s is empty.`)
                drawings.push(pool.run(framesToJob([frame], DRAWN_WIDTH, () => [0, 0, 0], height, false)).then(() => undefined, (error: unknown) => broken(example, error)))
            } catch (error) { broken(example, error) }
        }
        await Promise.all(drawings)
    } finally {
        await pool.close()
    }
    return { compiled, drawn: drawings.length }
}

/** All that can be checked with no GPU: the records, the hashes, the coverage, the built files, and each example as a film. */
export async function checkCatalog(files: Readonly<Record<string, string>> = { 'dist/catalog.json': 'pnpm build' }): Promise<CatalogCheck> {
    const build = await buildCatalog()
    const problems = catalogProblems(build, await readCoverage())
    for (const path of await orphanPictures(new Set(build.examples.keys()))) problems.push(`${path} is a picture of no example. Remove it, or write the example.`)
    for (const [path, run] of Object.entries(files)) {
        const stale = await staleFile(path, build.catalog, run)
        if (stale) problems.push(stale)
    }
    const { compiled, drawn } = await runExamples([...build.examples.values()], problems)
    return { build, problems, compiled, drawn }
}

/** The coverage as a table. */
export function coverageTable(catalog: Catalog): string {
    const share = (part: number, whole: number) => `${part}/${whole}`.padStart(9)
    const rows = catalog.kinds.map(({ kind, entries, examples, previews }) => `  ${kind.padEnd(10)}${String(entries).padStart(6)}${share(examples, entries)}${share(previews, entries)}${DRAWN_KINDS.includes(kind) ? '  all' : ''}`)
    const sum = (key: 'entries' | 'examples' | 'previews') => catalog.kinds.reduce((total, row) => total + row[key], 0)
    return [`  ${'kind'.padEnd(10)}entries examples previews`, ...rows, `  ${'all'.padEnd(10)}${String(sum('entries')).padStart(6)}${share(sum('examples'), sum('entries'))}${share(sum('previews'), sum('entries'))}`].join('\n')
}
