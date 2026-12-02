/** Pictures of a far world that are drawn one time and kept beside the film. Each has in it from what it was drawn. */
import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { renderFilmFrame } from './export'
import { frameAt } from './export-frame'
import type { FilmDefinition } from './stage'

export interface PlatesOptions {
    /** How wide a picture is, in pixels. Defaults to 2880. What is out of focus needs half of it. */
    width?: number
    /** Set to true to draw all of them again, or give the names of some. Defaults to false: a picture stays while its GLSL, its values, its camera, its size and the library are the same. */
    again?: boolean | readonly string[]
    /** Set to false to keep a picture that another version of the library has drawn. Defaults to true. */
    version?: boolean
    /** Set to false to draw nothing, and to get the names of what it would draw. */
    draw?: boolean
}

/** How a picture is written. It goes up when the same values make other bytes: 2 has no alpha in the colors. */
const FORMAT = 2
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), KEY = 'vizmatic plate\0'
function crc(bytes: Uint8Array): number {
    let c = 0xffffffff
    for (const byte of bytes) { c ^= byte; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1 }
    return (c ^ 0xffffffff) >>> 0
}
/** A PNG with a line of text in it. */
export function signed(png: Buffer, text: string): Buffer {
    const data = Buffer.from(`tEXt${KEY}${text}`, 'latin1'), chunk = Buffer.alloc(data.length + 8)
    chunk.writeUInt32BE(data.length - 4, 0)
    data.copy(chunk, 4)
    chunk.writeUInt32BE(crc(data), data.length + 4)
    return Buffer.concat([png.subarray(0, -12), chunk, png.subarray(-12)])
}
/** What a file has in it: nothing where it is not there or is no whole PNG, and an empty text where an author made it. */
export async function textOf(file: string): Promise<string | null> {
    const png = await readFile(file).catch((error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT') return null; throw error })
    if (!png || !png.subarray(0, 8).equals(SIGNATURE)) return null
    for (let at = 8; at + 12 <= png.length;) {
        const long = png.readUInt32BE(at), type = png.toString('latin1', at + 4, at + 8), data = png.toString('latin1', at + 8, Math.min(at + 8 + long, at + 120))
        if (type === 'tEXt' && data.startsWith(KEY)) return png.subarray(-8, -4).toString('latin1') === 'IEND' ? data.slice(KEY.length) : null
        if (type === 'IEND') return ''
        at += 12 + long
    }
    return null
}
/** The version of the library, from its package. */
async function versionOf(): Promise<string> {
    for (let folder = dirname(import.meta.url ? fileURLToPath(import.meta.url) : __filename); ; folder = dirname(folder)) {
        const text = await readFile(join(folder, 'package.json'), 'utf8').catch(() => ''), { name, version } = (text ? JSON.parse(text) : {}) as { name?: string; version?: string }
        if (name === 'vizmatic') return version ?? '0.0.0'
        if (dirname(folder) === folder) return '0.0.0'
    }
}
/** A number of all that makes a picture. The GLSL counts with no comments and no spaces, because a build has other ones, and six digits of a value, because the last ones are those of the machine. */
export async function numberOf(plate: FilmDefinition, width: number): Promise<string> {
    const { width: w, height: h, ops } = await frameAt(await plate.compile(), 0), hash = (value: string | Buffer): string => createHash('sha256').update(value).digest('hex').slice(0, 16)
    const plain = (key: string, value: unknown): unknown => {
        // The key of a GPU picture has numbers of this process, and a node is what a mark came from.
        if (key === 'node' || key === 'key' || key === 'sources' || key === 'asset') return undefined
        if (value instanceof Float32Array || value instanceof Float64Array) return [...value]
        if (ArrayBuffer.isView(value)) return hash(Buffer.from(value.buffer, value.byteOffset, value.byteLength))
        if (key === 'glsl') return String(value).replace(/\/\*[^]*?\*\/|\/\/.*/g, '').replace(/\s+/g, '')
        return typeof value === 'number' ? Number(value.toPrecision(6)) : value
    }
    return hash(JSON.stringify([FORMAT, width, w, h, ops], plain))
}

/**
 * Draw the pictures of `farWorld` into a folder: `await renderPlates(new URL('./plates', import.meta.url), { 'hills-day': farWorld.plate({ camera, glsl }), ... })`.
 * What is there stays, so it costs one time, until its picture is another one. Each film has a folder of its own. It gives the names that it has drawn.
 */
export async function renderPlates(folder: string | URL, plates: Readonly<Record<string, FilmDefinition>>, options: PlatesOptions = {}): Promise<string[]> {
    for (const key of Object.keys(options)) if (!['width', 'again', 'version', 'draw'].includes(key)) throw new Error(`renderPlates: there is no option ${key}. The options are width, again, version and draw`)
    const { width = 2880, again = false, version = true, draw = true } = options, names = Object.keys(plates ?? {}), path = resolve(typeof folder === 'string' ? folder : fileURLToPath(folder)), drawn: string[] = []
    if (names.length === 0) throw new Error("renderPlates: there are no pictures. Give them by their names: { 'hills-day': farWorld.plate({ camera, glsl }) }")
    if (!Number.isInteger(width) || width < 16 || width > 8192) throw new Error(`renderPlates: width is ${String(width)}. Give a whole number of pixels from 16 to 8192`)
    const wrong = Array.isArray(again) ? again.find((name) => !names.includes(name)) : undefined, library = await versionOf()
    if (wrong !== undefined) throw new Error(`renderPlates: again has ${JSON.stringify(wrong)}, which is no picture. They are ${names.join(', ')}`)
    for (const [name, plate] of Object.entries(plates)) {
        if (!/^[A-Za-z0-9_-]+$/.test(name)) throw new Error(`renderPlates: ${JSON.stringify(name)} is no name of a file. Give letters, digits, - and _`)
        if (typeof plate?.build !== 'function') throw new Error(`renderPlates: ${name} is ${JSON.stringify(plate)?.slice(0, 60) ?? String(plate)}. Give farWorld.plate({ camera, glsl })`)
        const file = join(path, `${name}.png`), half = join(path, `.${name}.${process.pid}.png`)
        try {
            const text = await textOf(file), number = await numberOf(plate, width), [of, by] = (text ?? '').split(' ')
            // A picture with no text is one of an author, and it stays.
            if (text !== null && (text === '' || of === number && (!version || by === library)) && !(Array.isArray(again) ? again.includes(name) : again)) continue
            drawn.push(name)
            if (!draw) continue
            await mkdir(path, { recursive: true })
            await renderFilmFrame(plate, 0, half, { width })
            // A picture is whole when it has its name.
            await writeFile(half, signed(await readFile(half), `${number} ${library}`))
            await rename(half, file)
        } catch (error) {
            await rm(half, { force: true })
            throw new Error(`renderPlates: ${file}: ${(error as Error).message}`, { cause: error })
        }
    }
    return drawn
}

/** How the examples of the catalog have theirs: small, and the same in the next version of the library. */
export const EXAMPLE_PLATES: PlatesOptions = { width: 1280, version: false }
/** The pictures of an example of the catalog, in a folder beside its file. An example with a far world or with cards exports its `plates`. A sheet of many pictures is wider than a frame. */
export async function drawExamplePlates(file: string, module: unknown, folder = 'plates', more: PlatesOptions = {}): Promise<string[]> {
    const { plates = {} } = module as { plates?: Readonly<Record<string, FilmDefinition>> }, drawn: string[] = []
    for (const [name, plate] of Object.entries(plates)) drawn.push(...await renderPlates(join(dirname(file), folder), { [name]: plate }, { ...EXAMPLE_PLATES, ...((await plate.compile()).width > 3000 ? { width: 2240 } : {}), ...more }))
    return drawn
}
