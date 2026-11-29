/**
 * Is the movie of a film current? `narrated build --changed` and `narrated batch --changed` ask here, and nowhere else.
 *
 * A build keeps `dist/<name>.build.json` beside its movie: the hash of each file that it made and of each thing that it
 * made it from. The movie is current when all of that is the same now. A movie with something that nobody can compare,
 * or that changed while it was built, has a record that says so, and it is never current. So a mistake here costs a
 * render, and it never leaves a stale movie.
 */
import { createHash } from 'crypto'
import { createReadStream, existsSync } from 'fs'
import { mkdir, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'fs/promises'
import { basename, dirname, join, resolve } from 'path'
import { changedInput, filmLibrary, isWrittenSince, writtenSince, type FilmInputs } from './film-inputs'

export interface CheckFinding {
    severity: string
    code: string
    message: string
    time?: number
    until?: number
}

/** What a film declares in film.json for a record: the files that its programs read, and the variables that it reads. */
export interface Declared {
    inputs?: string[]
    env: string[]
    /** Commands that run before the voice. */
    before: boolean
}

export interface BuildRecord {
    version: 2
    /** The options of the build. The options in film.json are in the hash of that file. */
    options: string
    /** Why the movie can never be current. */
    unknown?: string
    /** The hash of each file in dist/ that the build made. */
    outputs: Record<string, string>
    /** The hash of the files of the script and of the sound. A file that is not there has none. */
    sources: Record<string, string>
    /** The hash of what film.json declares as inputs, by its path. */
    declared: Record<string, string>
    /** The hash of the value of each declared variable. A variable that is not set has none. */
    env: Record<string, string>
    inputs: FilmInputs
    /** What the check found in the film that was rendered. */
    findings: CheckFinding[]
    /** Seconds of film. */
    length: number
}

export interface MovieState {
    current: boolean
    /** What changed, or why nobody knows. */
    why: string
    record?: BuildRecord
}

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex')

export function fileHash(path: string): Promise<string | undefined> {
    return new Promise((done) => {
        const hash = createHash('sha256')
        createReadStream(path).on('error', () => done(undefined)).on('data', (chunk) => hash.update(chunk)).on('end', () => done(hash.digest('hex')))
    })
}

/** The hash of a file, or of all files in a folder with their names. */
async function treeHash(path: string): Promise<string | undefined> {
    const found = await stat(path).catch(() => undefined)
    if (!found) return undefined
    if (!found.isDirectory()) return fileHash(path)
    const names = (await readdir(path)).sort()
    return sha256(JSON.stringify(await Promise.all(names.map(async (name) => [name, await treeHash(join(path, name))]))))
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
async function writeJson(path: string, content: unknown): Promise<void> {
    await mkdir(dirname(path), { recursive: true })
    const part = join(dirname(path), `.${basename(path)}.${process.pid}`)
    await writeFile(part, `${JSON.stringify(content, null, 1)}\n`)
    await rename(part, path)
}

export async function readBuildRecord(folder: string, name: string): Promise<BuildRecord | undefined> {
    const record = await readJson<BuildRecord>(recordPath(folder, name))
    return record?.version === 2 ? record : undefined
}

export const removeBuildRecord = (folder: string, name: string): Promise<void> => rm(recordPath(folder, name), { force: true })

/** A time of the file system of the film. A clock of the machine can be ahead of it or behind it. */
export async function fileTime(folder: string): Promise<number> {
    const place = existsSync(join(folder, 'audio')) ? join(folder, 'audio') : folder, mark = join(place, `.time.${process.pid}`)
    await writeFile(mark, '')
    try {
        return (await stat(mark)).mtimeMs
    } finally {
        await rm(mark, { force: true })
    }
}

/** The files that the script and the sound of a film come from, and the hash of each one that is there. */
async function soundSources(folder: string): Promise<Record<string, string>> {
    // The WAVs of the film itself, which the mix read, are in the record of the mix.
    const mix = await readJson<{ wavs?: Record<string, string> }>(join(folder, 'audio', 'mix.json'))
    const found: Record<string, string> = {}
    for (const name of ['film.json', 'script.json', 'score.json', 'timing.json', 'narration.wav', 'audio/mix.json', ...Object.keys(mix?.wavs ?? {})]) {
        const hash = await fileHash(join(folder, name))
        if (hash) found[name] = hash
    }
    return found
}

async function declaredHashes(folder: string, declared: Declared): Promise<Record<string, string>> {
    const found: Record<string, string> = {}
    for (const path of declared.inputs ?? []) {
        const hash = await treeHash(resolve(folder, path))
        if (hash) found[path] = hash
    }
    return found
}

function variableHashes(names: readonly string[]): Record<string, string> {
    return Object.fromEntries(names.filter((name) => process.env[name] !== undefined).map((name) => [name, sha256(process.env[name]!)]))
}

const same = (a: Record<string, string>, b: Record<string, string>): string | undefined => [...new Set([...Object.keys(a), ...Object.keys(b)])].sort().find((key) => a[key] !== b[key])

/** Why nobody can know if a film changed, beside what its modules read. */
function unknownOf(inputs: FilmInputs, declared: Declared): string | undefined {
    if (declared.before && !declared.inputs) return 'film.json runs programs before the voice, and declares no "inputs" for them'
    // The author says what the programs read.
    const left = declared.inputs ? inputs.unknown.filter((reason) => !reason.startsWith('it runs a program')) : inputs.unknown
    if (left.length > 0) return left[0]
    const variable = inputs.env.find((name) => !declared.env.includes(name))
    return variable === undefined ? undefined : `it reads the variable ${variable}, and film.json does not declare it in "env"`
}

/** Programs that the author declared are known, so the comparison does not stop at them. */
const declaredInputs = (inputs: FilmInputs, declared: Declared): FilmInputs => (declared.inputs ? { ...inputs, unknown: inputs.unknown.filter((reason) => !reason.startsWith('it runs a program')) } : inputs)

export interface BuiltFilm {
    folder: string
    entry: string
    name: string
    options: string
    declared: Declared
    /** A time of the file system, from before the check of the build. */
    started: number
    findings: CheckFinding[]
    length: number
}

/** Keep what a build made and what it was made from. The check and the render saw one film when nothing of it was written since `started`. */
export async function writeBuildRecord(built: BuiltFilm): Promise<void> {
    const { folder, entry, name, declared, started } = built
    const file = join(folder, entry), dist = (end: string) => `${name}.${end}`
    const manifest = await readJson<{ films: { inputs?: FilmInputs }[] }>(join(folder, 'dist', dist('manifest.json')))
    const inputs = manifest?.films[0]?.inputs ?? { library: '', files: {}, folders: {}, absent: [], env: [], unknown: ['the render wrote no list of its files'] }
    const outputs: Record<string, string> = {}
    for (const end of ['mp4', 'timing.json', 'vtt']) {
        const hash = await fileHash(join(folder, 'dist', dist(end)))
        if (hash) outputs[dist(end)] = hash
    }
    const sources = await soundSources(folder), declaredNow = await declaredHashes(folder, declared)
    let unknown = unknownOf(inputs, declared)
    if (unknown === undefined) {
        let late = await writtenSince(file, inputs, started)
        for (const path of [...Object.keys(sources), ...declared.inputs ?? []]) if (late === undefined && await isWrittenSince(resolve(folder, path), started)) late = path
        if (late !== undefined) unknown = `${late} was written while the film was built`
        else if (await filmLibrary(file) !== inputs.library) unknown = 'Vizmatic changed while the film was built'
    }
    await writeJson(recordPath(folder, name), {
        version: 2, options: built.options, ...(unknown === undefined ? {} : { unknown }), outputs, sources, declared: declaredNow, env: variableHashes(declared.env),
        inputs, findings: built.findings, length: built.length,
    } satisfies BuildRecord)
}

export interface WantedMovie {
    folder: string
    entry: string
    name: string
    options: string
    declared: Declared
    /** A movie with findings of its check is right when they are allowed. */
    allowFindings: boolean
}

/** Is the movie what a build would make now? */
export async function movieState({ folder, entry, name, options, declared, allowFindings }: WantedMovie): Promise<MovieState> {
    const record = await readBuildRecord(folder, name)
    const no = (why: string): MovieState => ({ current: false, why, ...(record ? { record } : {}) })
    if (!record) return no('no build of it is on record')
    if (record.unknown !== undefined) return no(record.unknown)
    if (record.options !== options) return no('the options of the build changed')
    if (record.findings.length > 0 && !allowFindings) return no(`its check had ${record.findings.length} finding(s)`)
    if (!record.outputs[`${name}.mp4`]) return no('its movie was not there when the build ended')
    for (const [output, hash] of Object.entries(record.outputs)) if (await fileHash(join(folder, 'dist', output)) !== hash) return no(`dist/${output} is not the file that the build made`)
    const source = same(record.sources, await soundSources(folder))
    if (source !== undefined) return no(`${source} changed`)
    const unknown = unknownOf(record.inputs, declared)
    if (unknown !== undefined) return no(unknown)
    const input = same(record.declared, await declaredHashes(folder, declared))
    if (input !== undefined) return no(`${input} changed`)
    const variable = same(record.env, variableHashes(declared.env))
    if (variable !== undefined) return no(`the variable ${variable} changed`)
    const changed = await changedInput(join(folder, entry), declaredInputs(record.inputs, declared))
    return changed === undefined ? { current: true, why: 'nothing of it changed', record } : no(changed)
}

/** The record of a poster. It is hidden, because a film can have a movie with the name "poster". */
const posterPath = (folder: string): string => join(folder, 'dist', '.poster.json')

interface PosterRecord {
    version: 2
    /** The file that draws it, and the folder that the paths of its inputs count from. */
    entry: string
    base: string
    unknown?: string
    /** The hash of poster.png, and of film.json, which has the look. */
    poster: string
    film: string
    inputs: FilmInputs
}

export async function writePosterRecord(folder: string, entry: string, base: string, inputs: FilmInputs | undefined, declared: Declared, started: number): Promise<void> {
    const poster = await fileHash(join(folder, 'poster.png')), film = await fileHash(join(folder, 'film.json')) ?? ''
    if (!poster || !inputs) return
    const late = await writtenSince(join(folder, entry), inputs, started, await realpath(join(folder, base)))
    const unknown = unknownOf(inputs, declared) ?? (inputs.env.length > 0 ? `it reads the variable ${inputs.env[0]}` : late === undefined ? undefined : `${late} was written while the poster was made`)
    await writeJson(posterPath(folder), { version: 2, entry, base, ...(unknown === undefined ? {} : { unknown }), poster, film, inputs } satisfies PosterRecord)
}

/** Is poster.png what a build would make now? */
export async function posterState(folder: string): Promise<{ current: boolean; why: string }> {
    const record = await readJson<PosterRecord>(posterPath(folder))
    const no = (why: string) => ({ current: false, why })
    if (record?.version !== 2) return no('no poster is on record')
    if (record.unknown !== undefined) return no(record.unknown)
    if (await fileHash(join(folder, 'poster.png')) !== record.poster) return no('poster.png is not the file that the build made')
    if (await fileHash(join(folder, 'film.json')) !== record.film) return no('film.json changed')
    const changed = await changedInput(join(folder, record.entry), record.inputs, await realpath(join(folder, record.base)))
    return changed === undefined ? { current: true, why: 'nothing of it changed' } : no(changed)
}
