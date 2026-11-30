import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import type { CatalogCost } from '../../src/catalog/types'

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
    /** The hash of the example that it was drawn from, and of the picture itself. */
    source: string
    picture: string
    /** The time of the still, in seconds. */
    time: number
    /** What a frame costs. Null when it is nearly that of an empty frame, or not measured. */
    cost: CatalogCost | null
}

export interface PreviewsFile {
    note: string
    previews: Record<string, PreviewRecord>
}

export const previewFile = (id: string): string => `assets/catalog/${id}.webp`
export const previewPath = (id: string): string => join(PREVIEW_DIR, `${id}.webp`)

async function walk(directory: string): Promise<string[]> {
    const entries = await readdir(directory, { withFileTypes: true }).catch(() => [])
    const found = await Promise.all(entries.map((entry) => (entry.isDirectory() ? walk(join(directory, entry.name)) : entry.name.endsWith('.ts') ? [join(directory, entry.name)] : [])))
    return found.flat()
}

export const hashOf = (content: string | Uint8Array): string => createHash('sha256').update(content).digest('hex').slice(0, 16)

/** `// still: 1.2` on the first line is the time of the still. A reader does not need it. */
export function readExample(id: string, path: string, text: string): Example {
    const unix = text.replace(/\r\n/g, '\n'), line = /^\/\/ still: (\d+(?:\.\d+)?)\n/.exec(unix)
    return { id, path, source: line ? unix.slice(line[0].length) : unix, still: line ? Number(line[1]) : null, hash: hashOf(unix) }
}

export async function readExamples(directory = EXAMPLE_DIR): Promise<Map<string, Example>> {
    const files = (await walk(directory)).sort()
    const examples = await Promise.all(files.map(async (path) => readExample(relative(directory, path).split(sep).join('/').replace(/\.ts$/, ''), path, await readFile(path, 'utf8'))))
    return new Map(examples.map((example) => [example.id, example]))
}

export async function readPreviews(): Promise<PreviewsFile> {
    const text = await readFile(PREVIEWS_FILE, 'utf8').catch(() => null)
    return text ? JSON.parse(text) as PreviewsFile : { note: 'Written by pnpm catalog:update.', previews: {} }
}

export const hasPreview = (id: string): boolean => existsSync(previewPath(id))

/** The hash of the picture that is there now, or an empty text. */
export const pictureHash = (id: string): string => (hasPreview(id) ? hashOf(readFileSync(previewPath(id))) : '')
