/**
 * Is the movie of a film current? `narrated build --changed` and `narrated batch --changed` ask here, and nowhere else.
 *
 * A build takes the hash of everything that a film is made from, before its first step and after its last one. When
 * both are the same, it keeps them in `dist/<name>.build.json` beside the movie, with the hash of the movie itself. The
 * movie is current while all of that is the same. Otherwise there is no record, and the film is built again: a mistake
 * here costs a render, and it never leaves a stale movie.
 *
 * Nothing looks at what a film reads while it runs. What counts is the folder of the film, each module that it imports
 * from another place, what film.json declares in "inputs" and "env", and Vizmatic.
 */
import { createHash } from 'crypto'
import { createReadStream, existsSync } from 'fs'
import { mkdir, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'fs/promises'
import { basename, dirname, join, posix, relative, resolve, sep } from 'path'
import { fileURLToPath } from 'url'
import { loadEsbuild } from './stage/gpu-source'

export interface CheckFinding {
    severity: string
    code: string
    message: string
    time?: number
    until?: number
}

/** A movie of a film, with what film.json says of it. */
export interface FilmMovie {
    folder: string
    entry: string
    /** The name of the movie, without .mp4. */
    name: string
    /** The options of the build. Those in film.json are in the hash of that file. */
    options: string
    /** Paths from the folder, and names of variables, that the film declares. */
    inputs: readonly string[]
    env: readonly string[]
}

/** The hash of each file that a film is made from, by its path from the folder, of each variable, and of Vizmatic. */
export type FilmHashes = Record<string, string>

export interface BuildRecord {
    version: 3
    options: string
    /** The hash of each file in dist/ that the build made, and of poster.png when the build drew it. */
    outputs: Record<string, string>
    poster?: string
    film: FilmHashes
    /** What the check found. */
    findings: CheckFinding[]
    /** Seconds of film. */
    length: number
}

export interface MovieState {
    current: boolean
    /** What changed, or why nobody knows. */
    why: string
    /** poster.png is the one that the build made. */
    poster: boolean
    record?: BuildRecord
}

/** The file of a film that draws its poster, as a scene does. */
export const POSTER_SOURCE = join('scenes', 'poster.ts')

/**
 * What the sound steps of a build write into the folder of a film, with the WAV of the score. They are in the record,
 * and a build can change them until its check.
 */
const SOUND = ['timing.json', 'narration.wav']
/** Its caches: the takes of the voice, the marks of the picture, the record of the mix, and what Python compiles. They follow from the other files. */
const CACHE = /^audio\/(?:(?:mix|marks)\.json|[^/]+-\d+-[0-9a-f]{12}\.(?:wav|json))$|(?:^|\/)__pycache__$/
/** What the batch and the gallery read and write beside a film. The movie does not come from it, unless the film imports or declares it. */
const BESIDE = /^(?:dist|stills|meta\.json|poster\.png|narrated-batch\.json)$/
/** What is there only while a command runs, and what the Finder writes into a folder that it shows. */
const PASSING = /(?:^|\/)(?:\.narrated\.lock|\.poster-film\.ts|\.[^/]+\.vizmatic-[0-9a-f-]{36}\.\w+|\.DS_Store)$/

export function fileHash(path: string): Promise<string | undefined> {
    return new Promise((done) => {
        const hash = createHash('sha256')
        createReadStream(path).on('error', () => done(undefined)).on('data', (chunk) => hash.update(chunk)).on('end', () => done(hash.digest('hex')))
    })
}

/** Each file in a folder and in the folders of it, also behind links. */
async function* filesIn(folder: string, skip: (path: string, isFolder: boolean) => boolean, above: readonly string[] = []): AsyncGenerator<string> {
    const place = await realpath(folder)
    // A link can lead to a folder that it is in.
    if (above.includes(place)) return
    for (const name of (await readdir(folder)).sort()) {
        const path = join(folder, name), kind = await stat(path).catch(() => undefined)
        if (!kind || skip(path, kind.isDirectory())) continue
        if (kind.isDirectory()) yield* filesIn(path, skip, [...above, place])
        else if (kind.isFile()) yield path
    }
}

/** The modules that a file imports, in any folder. */
async function modulesOf(folder: string, entry: string): Promise<string[]> {
    const { metafile } = await loadEsbuild().build({
        entryPoints: [join(folder, entry)], bundle: true, write: false, metafile: true, platform: 'node', format: 'esm', target: 'es2022',
        absWorkingDir: folder, outfile: 'film.js', logLevel: 'silent', jsx: 'automatic', loader: { '.node': 'empty' }, external: ['vizmatic', 'vizmatic/*'],
    })
    return Object.keys(metafile.inputs).map((path) => resolve(folder, path))
}

/** Each file that a film is made from. The folder is the real one, because a module has its real path. */
async function filmFiles(folder: string, { entry, inputs }: FilmMovie): Promise<Set<string>> {
    const left = (path: string) => {
        const name = relative(folder, path).split(sep).join('/')
        return BESIDE.test(name) || CACHE.test(name) || PASSING.test(name)
    }
    const found = new Set<string>()
    for await (const path of filesIn(folder, (path, isFolder) => left(path) || (isFolder && /^(?:\..*|node_modules)$/.test(basename(path))))) found.add(path)
    for (const path of await modulesOf(folder, entry).catch(() => { throw new Error('the modules of the film cannot be listed') })) found.add(path)
    // A poster with a mistake does not stop the film, and the file itself is in the folder.
    if (existsSync(join(folder, POSTER_SOURCE))) for (const path of await modulesOf(folder, POSTER_SOURCE).catch(() => [])) found.add(path)
    for (const input of inputs) {
        const at = resolve(folder, input), kind = await stat(at).catch(() => undefined)
        if (kind?.isFile()) found.add(at)
        else if (kind?.isDirectory()) for await (const path of filesIn(at, left)) found.add(path)
        else throw new Error(`film.json: inputs: ${JSON.stringify(input)} is not there`)
    }
    return found
}

const HERE = dirname(fileURLToPath(import.meta.url))

/** One hash for Vizmatic: this command line, the engine that the film imports when it has its own, the fonts and the sound tools. */
async function vizmaticHash(film: string): Promise<string> {
    const folders = new Set([HERE])
    for (let folder = film; ; folder = dirname(folder)) {
        const engine = await realpath(join(folder, 'node_modules', 'vizmatic', 'dist')).catch(() => undefined)
        if (engine) folders.add(engine)
        if (engine || dirname(folder) === folder) break
    }
    const hash = createHash('sha256')
    for (const folder of folders) {
        const root = dirname(folder), parts = [folder, join(root, 'assets', 'fonts'), join(root, 'tools', 'narration')].filter((part) => existsSync(part))
        // The versions of the packages that rasterize and encode are in the first file.
        const paths = [join(root, 'package.json')]
        for (const part of parts) for await (const path of filesIn(part, (path) => basename(path) === '__pycache__')) paths.push(path)
        for (const path of paths) hash.update(`${relative(root, path)} ${await fileHash(path)}\n`)
    }
    return hash.digest('hex')
}

/** What a film is made from now. It throws when a module or a declared input is not there. */
export async function filmHashes(movie: FilmMovie): Promise<FilmHashes> {
    const folder = await realpath(movie.folder), files = await filmFiles(folder, movie)
    const hashes: FilmHashes = { 'the code of Vizmatic': await vizmaticHash(folder) }
    for (const path of [...files].sort()) {
        const hash = await fileHash(path)
        if (hash) hashes[relative(folder, path).split(sep).join('/')] = hash
    }
    // A value can be a secret, so the record has its hash. The view of the tables is one for a whole build.
    for (const name of new Set([...movie.env, 'VIZMATIC_TABLETOP'])) if (process.env[name] !== undefined) hashes[`the variable ${name}`] = createHash('sha256').update(process.env[name]).digest('hex')
    return hashes
}

/**
 * When the last file of a film was written, of those that the sound steps write or of the others. A file can be put in
 * place with an old time of its content, so the time of its entry counts.
 */
export async function lastWrite(movie: FilmMovie, which: 'film' | 'sound'): Promise<number> {
    const folder = await realpath(movie.folder), sound = await soundOf(folder)
    let last = 0
    for (const path of await filmFiles(folder, movie).catch(() => [])) {
        if (sound.includes(relative(folder, path).split(sep).join('/')) === (which === 'sound')) last = Math.max(last, (await stat(path).catch(() => undefined))?.ctimeMs ?? 0)
    }
    return last
}

/** A difference between two states of a film, in words. A file that changed says more than a module that it imports no more. */
function difference(before: FilmHashes, now: FilmHashes, except: readonly string[] = []): string | undefined {
    const names = [...new Set([...Object.keys(before), ...Object.keys(now)])].sort().filter((key) => before[key] !== now[key] && !except.includes(key))
    const name = names.find((key) => before[key] !== undefined && now[key] !== undefined) ?? names[0]
    return name && `${name} ${before[name] === undefined ? 'is new' : now[name] === undefined ? 'is gone' : 'changed'}`
}

/** The files that the sound steps write. */
async function soundOf(folder: string): Promise<string[]> {
    if (!existsSync(join(folder, 'score.json'))) return SOUND
    const wav = (await readJson<{ mix?: { music?: { wav?: unknown } } }>(join(folder, 'film.json')))?.mix?.music?.wav
    return [...SOUND, typeof wav === 'string' ? posix.normalize(wav) : 'audio/score.wav']
}

const recordPath = (folder: string, name: string): string => join(folder, 'dist', `${name}.build.json`)

async function readJson<T>(path: string): Promise<T | undefined> {
    try {
        return JSON.parse(await readFile(path, 'utf8')) as T
    } catch {
        return undefined
    }
}

/** Write a small file in one step: a reader never sees half of it. */
async function writeRecord(folder: string, name: string, record: BuildRecord): Promise<void> {
    const path = recordPath(folder, name), part = join(dirname(path), `.${basename(path)}.${process.pid}`)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(part, `${JSON.stringify(record, null, 1)}\n`)
    await rename(part, path)
}

export async function readBuildRecord(folder: string, name: string): Promise<BuildRecord | undefined> {
    const record = await readJson<BuildRecord>(recordPath(folder, name))
    return record?.version === 3 ? record : undefined
}

export const removeBuildRecord = (folder: string, name: string): Promise<void> => rm(recordPath(folder, name), { force: true })

export interface Built {
    /** What the film was made from before the first step of the build. */
    before: FilmHashes | undefined
    /** When its last file was written: before the sound steps, and before the check for the files that the sound steps write. */
    written: { film: number; sound: number }
    findings: CheckFinding[]
    length: number
    /** The build drew poster.png too. */
    poster: boolean
}

/** Keep what a build made and what it was made from. Returns why there is no record, when the film was not one film all the time. */
export async function writeBuildRecord(movie: FilmMovie, { before, written, findings, length, poster }: Built): Promise<string | undefined> {
    const { folder, name, options } = movie, film = await filmHashes(movie).catch((error: Error) => error.message)
    if (typeof film === 'string') return film
    if (!before) return 'its modules could not be listed at the start'
    const other = difference(before, film, await soundOf(folder))
    if (other) return `${other} while it was built`
    // A file that changed and came back has the same hash, and the movie can be made from what it was in between.
    for (const which of ['film', 'sound'] as const) if (await lastWrite(movie, which) !== written[which]) return `a file of the ${which} was written while it was built`
    const outputs: Record<string, string> = {}
    for (const end of ['mp4', 'timing.json', 'vtt']) {
        const hash = await fileHash(join(folder, 'dist', `${name}.${end}`))
        if (hash) outputs[`${name}.${end}`] = hash
    }
    await writeRecord(folder, name, { version: 3, options, outputs, ...(poster ? { poster: await fileHash(join(folder, 'poster.png')) } : {}), film, findings, length })
    return undefined
}

/** Keep the poster of a movie that is current. Nothing of the film was written since the time before it, or the poster has no record. */
export async function recordPoster(movie: FilmMovie, written: number): Promise<void> {
    const { current, record } = await movieState(movie, true)
    if (current && await lastWrite(movie, 'film') === written) await writeRecord(movie.folder, movie.name, { ...record!, poster: await fileHash(join(movie.folder, 'poster.png')) })
}

/** Is the movie what a build would make now? A movie with findings of its check is right only when they are allowed. */
export async function movieState(movie: FilmMovie, allowFindings: boolean): Promise<MovieState> {
    const { folder, name } = movie, record = await readBuildRecord(folder, name)
    if (!record) return { current: false, why: 'no build of it is on record', poster: false }
    const poster = record.poster !== undefined && await fileHash(join(folder, 'poster.png')) === record.poster
    const no = (why: string): MovieState => ({ current: false, why, poster, record })
    if (record.options !== movie.options) return no('the options of the build changed')
    if (record.findings.length > 0 && !allowFindings) return no(`its check had ${record.findings.length} finding(s)`)
    if (!record.outputs[`${name}.mp4`]) return no('its movie was not there when the build ended')
    for (const [output, hash] of Object.entries(record.outputs)) if (await fileHash(join(folder, 'dist', output)) !== hash) return no(`dist/${output} is not the file that the build made`)
    const film = await filmHashes(movie).catch((error: Error) => error.message)
    if (typeof film === 'string') return no(film)
    const changed = difference(record.film, film)
    return changed ? no(changed) : { current: true, why: 'nothing of it changed', poster, record }
}
