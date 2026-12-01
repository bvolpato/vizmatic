import { mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { filmHashes, lastWrite, movieState, readBuildRecord, recordPoster, writeBuildRecord, type FilmMovie } from '../src/narrated-record'

const tempDirs: string[] = []
afterEach(async () => {
    delete process.env.NIGHT_SIZE
    delete process.env.VIZMATIC_TABLETOP
    await Promise.all(tempDirs.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

const write = async (folder: string, files: Record<string, string>) => {
    for (const [name, text] of Object.entries(files)) {
        await mkdir(dirname(join(folder, name)), { recursive: true })
        await writeFile(join(folder, name), text)
    }
}

/** A film folder as a build leaves it, with no tool and no render: the record reads files, and nothing else. */
async function builtFilm(more: Record<string, string> = {}): Promise<string> {
    const folder = join(await realpath(await mkdtemp(join(tmpdir(), 'vizmatic-record-'))), 'film')
    tempDirs.push(dirname(folder))
    await write(folder, {
        'film.ts': 'import { word } from "./word"\nimport { kit } from "../kit: shared/kit"\nexport default word + kit\n', 'word.ts': 'export const word = 1\n', '../kit: shared/kit.ts': 'export const kit = 1\n',
        'film.json': '{}', 'script.json': '{}', 'timing.json': '{}', 'narration.wav': 'sound', 'assets/score.wav': 'score', 'data/a.csv': '1', 'pictures/logo.png': 'png',
        'dist/T.mp4': 'movie', 'dist/T.timing.json': '{}', 'dist/T.vtt': 'WEBVTT', ...more,
    })
    return folder
}

type More = Partial<FilmMovie>
const film = (folder: string, more: More = {}): FilmMovie => ({ folder, entry: 'film.ts', name: 'T', options: 'delivered, quality standard', inputs: [], env: [], ...more })

interface Steps {
    /** What happens in the commands before the voice, in the sound steps, and from the check on. */
    before?: () => Promise<void>
    sound?: () => Promise<void>
    render?: () => Promise<void>
}

/** A build as `narrated build` does it. Returns why it has no record. */
async function build(folder: string, more: More = {}, steps: Steps = {}, { findings = [] as { severity: string; code: string; message: string }[], poster = false } = {}): Promise<string | undefined> {
    const movie = film(folder, more), before = await filmHashes(movie).catch(() => undefined), written = { film: 0, sound: 0 }
    await steps.before?.()
    written.film = await lastWrite(movie, 'film')
    await steps.sound?.()
    written.sound = await lastWrite(movie, 'sound')
    await steps.render?.()
    return writeBuildRecord(movie, { before, written, findings, length: 3, poster })
}

const why = async (folder: string, more: More = {}, allowFindings = false) => {
    const { current, why: reason } = await movieState(film(folder, more), allowFindings)
    return current ? 'current' : reason
}
/** Change a file, see what the state says, and put it back. */
async function changed(folder: string, path: string, text: string | undefined, more: More = {}): Promise<string> {
    const at = join(folder, path), before = await readFile(at).catch(() => undefined)
    if (text === undefined) await rm(at)
    else await write(folder, { [path]: text })
    const said = await why(folder, more)
    if (before) await writeFile(at, before)
    else await rm(at)
    expect(await why(folder, more)).toBe('current')
    return said
}

describe('a movie is current', () => {
    it('only when each file of its folder, each module and each file that the build made is the same', async () => {
        const folder = await builtFilm()
        expect(await why(folder)).toBe('no build of it is on record')
        expect(await build(folder)).toBeUndefined()
        expect(await why(folder)).toBe('current')
        expect((await readBuildRecord(folder, 'T'))!.length).toBe(3)
        for (const name of ['film.ts', 'word.ts', 'film.json', 'script.json', 'timing.json', 'narration.wav', 'assets/score.wav', 'data/a.csv', 'pictures/logo.png', '../kit: shared/kit.ts']) {
            // A film file that imports a module less is the file that changed.
            const text = name.endsWith('film.ts') ? 'import { word } from "./word"\nexport default word\n' : 'export const word = 2, kit = 2\n'
            expect(await changed(folder, name, text)).toBe(`${name} changed`)
        }
        expect(await changed(folder, 'data/b.csv', '1')).toBe('data/b.csv is new')
        expect(await changed(folder, 'data/a.csv', undefined)).toBe('data/a.csv is gone')
        expect(await changed(folder, 'score.json', '{}')).toBe('score.json is new')
        expect(await changed(folder, '.env', 'A=1')).toBe('.env is new')
        for (const [name, text] of [['dist/T.mp4', 'a movie with another sound'], ['dist/T.mp4', undefined], ['dist/T.timing.json', '[]'], ['dist/T.vtt', undefined]] as const) {
            expect(await changed(folder, name, text)).toBe(`${name} is not the file that the build made`)
        }
        expect(await why(folder, { options: 'delivered, quality high' })).toBe('the options of the build changed')
        // Another draft or another film has a record of its own.
        expect(await why(folder, { name: 'T-draft' })).toBe('no build of it is on record')
        const path = join(folder, 'dist', 'T.build.json'), record = JSON.parse(await readFile(path, 'utf8')) as { film: Record<string, string> }
        await writeFile(path, JSON.stringify({ ...record, film: { ...record.film, 'the code of Vizmatic': 'of before' } }))
        expect(await why(folder)).toBe('the code of Vizmatic changed')
        await writeFile(path, JSON.stringify({ ...record, version: 2 }))
        expect(await why(folder)).toBe('no build of it is on record')
        // A movie that was not there when the build ended.
        await rm(join(folder, 'dist', 'T.mp4'))
        await build(folder)
        expect(await why(folder)).toBe('its movie was not there when the build ended')
    })

    it('whatever is in dist/, in stills/, in node_modules, in a dot folder and in a cache, but for a module', async () => {
        const folder = await builtFilm({ 'node_modules/kit/index.js': 'export const size = 1\n', 'node_modules/kit/package.json': '{ "name": "kit", "type": "module", "main": "index.js" }', 'word.ts': 'export { size as word } from "kit"\n' })
        await build(folder)
        for (const name of ['dist/other.mp4', 'stills/beats/0.png', 'node_modules/other/index.js', '.git/HEAD', 'data/.cache/x', 'audio/one-0-0123456789ab.wav', 'audio/one-0-0123456789ab.json', 'audio/mix.json', 'audio/marks.json', 'data/__pycache__/make.pyc', '.narrated.lock', '.poster-film.ts', `.film.vizmatic-${crypto.randomUUID()}.mts`, 'data/.DS_Store', 'narrated-batch.json', 'meta.json', 'poster.png']) {
            expect(await changed(folder, name, 'x'), name).toBe('current')
        }
        // A file of the author is not a cache, and a package that the film imports is a module.
        expect(await changed(folder, 'audio/wind.wav', 'x')).toBe('audio/wind.wav is new')
        expect(await changed(folder, 'scenes/dist/data.json', 'x')).toBe('scenes/dist/data.json is new')
        expect(await changed(folder, 'node_modules/kit/index.js', 'export const size = 2\n')).toBe('node_modules/kit/index.js changed')
        // Those names are for the folder of the film, and a file of them counts when the film imports or declares it.
        for (const name of ['data/narrated-batch.json', 'data/meta.json', 'data/poster.png']) expect(await changed(folder, name, '{}')).toBe(`${name} is new`)
        await write(folder, { 'meta.json': '{ "order": 1 }', 'poster.png': 'x', 'film.ts': 'import meta from "./meta.json"\nexport default meta.order\n' })
        const declared: More = { inputs: ['poster.png'] }
        expect(await build(folder, declared)).toBeUndefined()
        expect(await changed(folder, 'meta.json', '{ "order": 2 }', declared)).toBe('meta.json changed')
        expect(await changed(folder, 'poster.png', 'y', declared)).toBe('poster.png changed')
        // A link is what it leads to, and one that leads to its own folder ends.
        await symlink('../../kit: shared', join(folder, 'data', 'kit'))
        await symlink('..', join(folder, 'data', 'up'))
        expect(await build(folder)).toBeUndefined()
        expect(await changed(folder, '../kit: shared/notes.md', 'x')).toBe('data/kit/notes.md is new')
    })

    it('only when what film.json declares is the same: files, folders and variables', async () => {
        const folder = await builtFilm({ '../data/in/a.csv': '1', '../size.txt': '1' })
        const more: More = { inputs: ['../data', '../size.txt', '.'], env: ['NIGHT_SIZE'] }
        expect(await build(folder, more)).toBeUndefined()
        expect(await why(folder, more)).toBe('current')
        expect(await changed(folder, '../data/in/a.csv', '2', more)).toBe('../data/in/a.csv changed')
        expect(await changed(folder, '../data/in/node_modules/x', '2', more)).toBe('../data/in/node_modules/x is new')
        expect(await changed(folder, '../size.txt', '2', more)).toBe('../size.txt changed')
        expect(await changed(folder, '../other.txt', '2', more)).toBe('current')
        // A path that is not there is a mistake, and no input that never changes.
        expect(await changed(folder, '../size.txt', undefined, more)).toBe('film.json: inputs: "../size.txt" is not there')
        expect(await build(folder, { ...more, inputs: ['../dta'] })).toBe('film.json: inputs: "../dta" is not there')
        process.env.NIGHT_SIZE = '4'
        expect(await why(folder, more)).toBe('the variable NIGHT_SIZE is new')
        await build(folder, more)
        expect(await why(folder, more)).toBe('current')
        process.env.NIGHT_SIZE = '5'
        expect(await why(folder, more)).toBe('the variable NIGHT_SIZE changed')
        // The value is in the record as a hash: it can be a secret.
        expect((await readBuildRecord(folder, 'T'))!.film['the variable NIGHT_SIZE']).toMatch(/^[0-9a-f]{64}$/)
        // The view of the tables is one for a whole build.
        await build(folder, more)
        process.env.VIZMATIC_TABLETOP = 'flat'
        expect(await why(folder, more)).toBe('the variable VIZMATIC_TABLETOP is new')
    })

    it('only when it was one film all the time that it was built', async () => {
        const folder = await builtFilm({ '../size.txt': 'old' }), more: More = { inputs: ['../size.txt'] }
        const put = (name: string, text: string) => async () => { await write(folder, { [name]: text }) }
        let edit = 0
        // A declared input in each phase, a file of film.json, and a file of the sound after the sound steps.
        for (const phase of ['before', 'sound', 'render'] as const) {
            for (const name of ['../size.txt', 'film.json', 'data/a.csv', '../kit: shared/kit.ts']) {
                expect(await build(folder, more, { [phase]: put(name, `export const kit = ${edit++}`) })).toBe(`${name} changed while it was built`)
                expect(await why(folder, more)).toBe('no build of it is on record')
            }
        }
        for (const name of ['timing.json', 'narration.wav']) expect(await build(folder, more, { render: put(name, String(edit++)) })).toBe('a file of the sound was written while it was built')
        expect(await build(folder, more, { render: put('data/new.csv', '1') })).toBe('data/new.csv is new while it was built')
        // An edit that is taken back: the files are the same at the end, and the movie can be another one.
        for (const phase of ['sound', 'render'] as const) {
            expect(await build(folder, more, { [phase]: async () => {
                await put('word.ts', 'export const word = 3\n')()
                await put('word.ts', 'export const word = 1\n')()
            } })).toBe('a file of the film was written while it was built')
        }
        // A file that comes with an old time of its content.
        await put('../old.ts', 'export const word = 1\n')()
        await put('data/last.csv', '1')()
        expect(await build(folder, more, { render: async () => { await rename(join(folder, '..', 'old.ts'), join(folder, 'word.ts')) } })).toBe('a file of the film was written while it was built')
        // The sound steps write their files, and a score has one more.
        expect(await build(folder, more, { sound: async () => { await put('timing.json', '{ "new": 1 }')(); await put('narration.wav', 'new')(); await put('audio/one-0-0123456789ab.wav', 'take')() } })).toBeUndefined()
        expect(await why(folder, more)).toBe('current')
        for (const [given, wav] of [['{}', 'audio/score.wav'], ['{ "mix": { "music": { "wav": "./assets/score.wav" } } }', 'assets/score.wav']] as const) {
            await write(folder, { 'score.json': '{}', 'film.json': given })
            expect(await build(folder, more, { sound: put(wav, `composed ${edit++}`) })).toBeUndefined()
            expect(await changed(folder, wav, 'other', more)).toBe(`${wav} changed`)
        }
        // A command before the voice that writes a module: the second build has a record.
        const make = { before: put('word.ts', 'export const word = 9\n') }
        expect(await build(folder, more, make)).toBe('word.ts changed while it was built')
        expect(await build(folder, more, make)).toBeUndefined()
        expect(await why(folder, more)).toBe('current')
        // A film whose modules cannot be listed.
        await write(folder, { 'word.ts': 'import "./nothing"\n' })
        expect(await why(folder, more)).toBe('the modules of the film cannot be listed')
        expect(await build(folder, more)).toBe('the modules of the film cannot be listed')
        expect(await build(folder, more, { before: put('word.ts', 'export const word = 1\n') })).toBe('its modules could not be listed at the start')
    })

    it('with findings of its check only when they are allowed', async () => {
        const folder = await builtFilm()
        await build(folder, {}, {}, { findings: [{ severity: 'warning', code: 'film.blank', message: 'Nothing is visible.' }] })
        expect(await why(folder)).toBe('its check had 1 finding(s)')
        expect(await why(folder, {}, true)).toBe('current')
    })

    it('and its poster is, when the build drew it and it is the same', async () => {
        const folder = await builtFilm({ 'scenes/poster.ts': 'export const poster = 1\n', 'poster.png': 'old' }), movie = film(folder)
        const poster = async () => { const { current, poster } = await movieState(movie, false); return [current, poster] }
        await build(folder)
        expect(await poster()).toEqual([true, false])
        await writeFile(join(folder, 'poster.png'), 'picture')
        await recordPoster(movie, await lastWrite(movie, 'film'))
        expect(await poster()).toEqual([true, true])
        await writeFile(join(folder, 'poster.png'), 'another picture')
        expect(await poster()).toEqual([true, false])
        await build(folder, {}, { render: () => writeFile(join(folder, 'poster.png'), 'new picture') }, { poster: true })
        expect(await poster()).toEqual([true, true])
        await rm(join(folder, 'poster.png'))
        expect(await poster()).toEqual([true, false])
        // A poster that was drawn while a file of the film changed has no record.
        const before = await lastWrite(movie, 'film')
        await writeFile(join(folder, 'word.ts'), 'export const word = 1\n')
        await writeFile(join(folder, 'poster.png'), 'a picture of something else')
        await recordPoster(movie, before)
        expect(await poster()).toEqual([true, false])
        await writeFile(join(folder, 'scenes', 'poster.ts'), 'export const poster = 2\n')
        expect(await why(folder)).toBe('scenes/poster.ts changed')
    })
})
