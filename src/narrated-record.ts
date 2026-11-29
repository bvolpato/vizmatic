/**
 * What a build knows of a movie that it made before: `dist/<name>.build.json`.
 *
 * The record says what the picture was made from, which check it passed, and which sound it has. So a build renders a
 * picture again only when something of it changed, and a new sound alone goes into the movie without a render.
 */
import { spawn } from 'child_process'
import { createHash } from 'crypto'
import { createReadStream, existsSync } from 'fs'
import { readFile, rename, rm, writeFile } from 'fs/promises'
import { join } from 'path'
import { changedInput, type FilmInputs } from './film-inputs'

export interface CheckFinding {
    severity: string
    code: string
    message: string
    time?: number
    until?: number
}

export interface CheckRecord {
    /** The command of the check, in the words that a person reads. */
    words: string
    findings: CheckFinding[]
}

export interface BuildRecord {
    version: 1
    /** The files that the picture was made from, and the library. Absent when nobody can know them. */
    inputs?: FilmInputs
    /** The options of the render, with nothing that leaves the picture as it is. */
    render: string
    /** The hash of the pictures in the movie. A new sound does not change it. */
    picture: string
    /** The hash of the narration.wav that the movie has. */
    sound: string
    check?: CheckRecord
    /** The files of the script and of the sound, for a look at what changed without a tool. */
    sources: Record<string, string>
}

/** What a build finds before its check and its render. */
export interface PictureState {
    current: boolean
    /** Why the picture is current, or why it must be rendered. */
    why: string
    /** The movie has the sound of narration.wav. */
    sound: boolean
    /** What the check found in this picture, when it ran with these options. */
    check?: CheckRecord
}

export function fileHash(path: string): Promise<string | undefined> {
    return new Promise((done) => {
        const hash = createHash('sha256')
        createReadStream(path).on('error', () => done(undefined)).on('data', (chunk) => hash.update(chunk)).on('end', () => done(hash.digest('hex')))
    })
}

/** The hash of the pictures of a movie, as the tools compute it. */
export function pictureHash(movie: string): Promise<string | undefined> {
    return new Promise((done) => {
        const child = spawn('ffmpeg', ['-nostdin', '-v', 'error', '-i', movie, '-map', '0:v:0', '-c', 'copy', '-f', 'md5', '-'], { stdio: ['ignore', 'pipe', 'ignore'] })
        let said = ''
        child.stdout.on('data', (chunk) => { said += chunk })
        child.once('error', () => done(undefined))
        child.once('close', (code) => done(code === 0 ? said.trim().replace(/^MD5=/, '') : undefined))
    })
}

const recordPath = (folder: string, name: string): string => join(folder, 'dist', `${name}.build.json`)

export async function readBuildRecord(folder: string, name: string): Promise<BuildRecord | undefined> {
    try {
        const record = JSON.parse(await readFile(recordPath(folder, name), 'utf8')) as BuildRecord
        return record.version === 1 && typeof record.render === 'string' && typeof record.picture === 'string' ? record : undefined
    } catch {
        return undefined
    }
}

export async function writeBuildRecord(folder: string, name: string, record: BuildRecord): Promise<void> {
    const path = recordPath(folder, name), part = join(folder, 'dist', `.${name}.build.json.${process.pid}`)
    await writeFile(part, `${JSON.stringify(record, null, 1)}\n`)
    await rename(part, path)
}

export const removeBuildRecord = (folder: string, name: string): Promise<void> => rm(recordPath(folder, name), { force: true })

/** The files that the script and the sound of a film come from. Each one that is there has its hash. */
export async function soundSources(folder: string): Promise<Record<string, string>> {
    const names = ['film.json', 'script.json', 'score.json', 'timing.json', 'narration.wav']
    try {
        // The WAVs of the film itself, which the mix read.
        const mix = JSON.parse(await readFile(join(folder, 'audio', 'mix.json'), 'utf8')) as { wavs?: Record<string, string> }
        names.push(...Object.keys(mix.wavs ?? {}))
    } catch {
        // No mix was made, or its record is not whole.
    }
    const found: Record<string, string> = {}
    for (const name of names) {
        const hash = await fileHash(join(folder, name))
        if (hash) found[name] = hash
    }
    return found
}

/** What changed since the last build of a movie, or undefined when nothing did. No tool runs for it. */
export async function changedSince(folder: string, entry: string, name: string): Promise<string | undefined> {
    const record = await readBuildRecord(folder, name)
    if (!record?.inputs) return `no build of ${name} is on record`
    if (!existsSync(join(folder, 'dist', `${name}.mp4`))) return `dist/${name}.mp4 is missing`
    const now = await soundSources(folder)
    for (const source of new Set([...Object.keys(record.sources), ...Object.keys(now)])) if (record.sources[source] !== now[source]) return `${source} changed`
    if (record.sources['narration.wav'] !== record.sound) return 'the sound of the movie is not narration.wav'
    return changedInput(join(folder, entry), record.inputs)
}

/** Can a build leave the picture of a movie as it is? The movie must hold the picture of the record, and nothing that it was made from changed. */
export async function pictureState(folder: string, entry: string, name: string, render: string, checkWords: string): Promise<PictureState> {
    const no = (why: string): PictureState => ({ current: false, why, sound: false })
    const record = await readBuildRecord(folder, name)
    if (!record) return no('no build of it is on record')
    if (!record.inputs) return no('nobody knows what its picture was made from')
    if (record.render !== render) return no('the options of the render changed')
    const changed = await changedInput(join(folder, entry), record.inputs)
    if (changed) return no(changed)
    const picture = await pictureHash(join(folder, 'dist', `${name}.mp4`))
    if (picture === undefined) return no('the movie is missing, or it is not whole')
    if (picture !== record.picture) return no('the movie has another picture than the one on record')
    // The sync, probe and resound steps read the timing of the picture from this file.
    try {
        const timing = JSON.parse(await readFile(join(folder, 'dist', `${name}.timing.json`), 'utf8')) as { picture?: string }
        if (timing.picture !== picture) return no('the record of its timing is of another picture')
    } catch {
        return no('it has no record of its timing')
    }
    const sound = await fileHash(join(folder, 'narration.wav'))
    return {
        current: true, why: 'no file of the picture changed', sound: sound !== undefined && sound === record.sound,
        ...(record.check && record.check.words === checkWords ? { check: record.check } : {}),
    }
}
