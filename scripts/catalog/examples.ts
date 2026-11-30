import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'

/** One film for each entry, by its id: catalog/examples/barChart.ts, catalog/examples/sound/rain.ts. */
export const EXAMPLE_DIR = 'catalog/examples'
/** The stills of the examples, which the site shows. */
export const PREVIEW_DIR = 'docs/assets/catalog'
/** What was drawn, from which source, and what a frame cost. `pnpm catalog:update` writes it. */
export const PREVIEWS_FILE = 'catalog/previews.json'
export const SINCE_FILE = 'catalog/since.json'
export const PREVIEW_WIDTH = 960
export const PREVIEW_HEIGHT = 540

export interface Example {
    id: string
    path: string
    /** The source as a reader gets it, without the line that says when the still is. */
    source: string
    /** When the still is, in seconds of the film. Null is near its end. */
    still: number | null
    hash: string
}

export interface PreviewRecord {
    /** The hash of the example that it was drawn from. */
    source: string
    /** The time of the still, in seconds. */
    time: number
    /** Seconds for one frame of 1920 by 1080, and who draws it in a render. 0 is not measured. */
    cost: number
    by: 'cpu' | 'gpu'
}

export interface PreviewsFile {
    note: string
    /** The machine of the costs. */
    on: { cpu: string; gpu: string }
    previews: Record<string, PreviewRecord>
}

export const previewFile = (id: string): string => `assets/catalog/${id}.webp`
export const previewPath = (id: string): string => join(PREVIEW_DIR, `${id}.webp`)

async function walk(directory: string): Promise<string[]> {
    const entries = await readdir(directory, { withFileTypes: true }).catch(() => [])
    const found = await Promise.all(entries.map((entry) => (entry.isDirectory() ? walk(join(directory, entry.name)) : entry.name.endsWith('.ts') ? [join(directory, entry.name)] : [])))
    return found.flat()
}

/** `// still: 1.2` on the first line is the time of the still. A reader does not need it. */
export function readExample(id: string, path: string, text: string): Example {
    const unix = text.replace(/\r\n/g, '\n'), line = /^\/\/ still: (\d+(?:\.\d+)?)\n/.exec(unix)
    return { id, path, source: line ? unix.slice(line[0].length) : unix, still: line ? Number(line[1]) : null, hash: createHash('sha256').update(unix).digest('hex').slice(0, 16) }
}

export async function readExamples(directory = EXAMPLE_DIR): Promise<Map<string, Example>> {
    const files = (await walk(directory)).sort()
    const examples = await Promise.all(files.map(async (path) => readExample(relative(directory, path).split(sep).join('/').replace(/\.ts$/, ''), path, await readFile(path, 'utf8'))))
    return new Map(examples.map((example) => [example.id, example]))
}

export async function readPreviews(): Promise<PreviewsFile> {
    const text = await readFile(PREVIEWS_FILE, 'utf8').catch(() => null)
    return text ? JSON.parse(text) as PreviewsFile : { note: 'Written by pnpm catalog:update.', on: { cpu: '', gpu: '' }, previews: {} }
}

export const hasPreview = (id: string): boolean => existsSync(previewPath(id))
