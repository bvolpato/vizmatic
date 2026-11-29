import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { noReads, readFilmInputs, type FilmInputs } from '../src/film-inputs'
import { fileTime, movieState, posterState, readBuildRecord, writeBuildRecord, writePosterRecord, type Declared, type WantedMovie } from '../src/narrated-record'

const tempDirs: string[] = []
afterEach(async () => {
    delete process.env.NIGHT_SIZE
    await Promise.all(tempDirs.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

/** A film folder as a build leaves it, with no tool and no render: the record reads files, and nothing else. */
async function builtFilm(): Promise<string> {
    const folder = await mkdtemp(join(tmpdir(), 'vizmatic-record-'))
    tempDirs.push(folder)
    for (const name of ['dist', 'audio', 'data', 'assets']) await mkdir(join(folder, name))
    for (const [name, text] of Object.entries({
        'film.ts': 'import { word } from "./word"\nexport default word\n', 'word.ts': 'export const word = 1\n', 'film.json': '{}', 'script.json': '{}', 'timing.json': '{}', 'narration.wav': 'sound',
        'audio/mix.json': '{ "wavs": { "assets/score.wav": "x" } }', 'assets/score.wav': 'score', 'data/a.csv': '1', 'dist/T.mp4': 'movie', 'dist/T.timing.json': '{}', 'dist/T.vtt': 'WEBVTT',
    })) await writeFile(join(folder, name), text)
    await wait(20)
    return folder
}

const declaredNothing: Declared = { env: [], before: false }
const wanted = (folder: string, declared = declaredNothing): WantedMovie => ({ folder, entry: 'film.ts', name: 'T', options: 'delivered, quality standard', declared, allowFindings: false })

/** Write the record of a build that read what a watch saw. `during` happens while the film is built. */
async function record(folder: string, { declared = declaredNothing, reads = noReads(), findings = [] as { severity: string; code: string; message: string }[], during = async () => {} } = {}) {
    const started = await fileTime(folder)
    await wait(20)
    await writeFile(join(folder, 'dist', 'T.manifest.json'), JSON.stringify({ films: [{ inputs: await readFilmInputs(join(folder, 'film.ts'), reads) }] }))
    await during()
    await writeBuildRecord({ ...wanted(folder, declared), started, findings, length: 3 })
}
const why = async (folder: string, declared = declaredNothing, more: Partial<WantedMovie> = {}) => {
    const { current, why: reason } = await movieState({ ...wanted(folder, declared), ...more })
    return current ? 'current' : reason
}

describe('a movie is current', () => {
    it('only when each file that it was made from, and each file that the build made, is the same', async () => {
        const folder = await builtFilm()
        expect(await why(folder)).toBe('no build of it is on record')
        await record(folder)
        expect(await why(folder)).toBe('current')
        expect((await readBuildRecord(folder, 'T'))!.length).toBe(3)
        const change = async (path: string, text: string | undefined, reason: string) => {
            const at = join(folder, path), before = await readFile(at).catch(() => undefined)
            if (text === undefined) await rm(at)
            else await writeFile(at, text)
            expect(await why(folder)).toBe(reason)
            if (before) await writeFile(at, before)
            else await rm(at)
            expect(await why(folder)).toBe('current')
        }
        await change('dist/T.mp4', 'a movie with another sound', 'dist/T.mp4 is not the file that the build made')
        await change('dist/T.mp4', undefined, 'dist/T.mp4 is not the file that the build made')
        await change('dist/T.timing.json', '{ "picture": 1 }', 'dist/T.timing.json is not the file that the build made')
        await change('dist/T.vtt', undefined, 'dist/T.vtt is not the file that the build made')
        for (const source of ['film.json', 'script.json', 'narration.wav', 'assets/score.wav']) await change(source, 'other', `${source} changed`)
        await change('score.json', '{}', 'score.json changed')
        await change('word.ts', 'export const word = 2\n', 'word.ts changed')
        expect(await why(folder, declaredNothing, { options: 'delivered, quality high' })).toBe('the options of the build changed')
        // Another draft or another film has a record of its own.
        expect(await why(folder, declaredNothing, { name: 'T-draft' })).toBe('no build of it is on record')
        await writeFile(join(folder, 'dist', 'T.build.json'), '{ "version": 1 }')
        expect(await why(folder)).toBe('no build of it is on record')
    })

    it('never when a file was written while the film was built: the check and the render can have seen two films', async () => {
        for (const path of ['word.ts', 'film.json', 'narration.wav']) {
            const folder = await builtFilm()
            await record(folder, { during: async () => { await writeFile(join(folder, path), 'export const word = 3\n') } })
            expect(await why(folder)).toBe(`${path} was written while the film was built`)
        }
        const folder = await builtFilm()
        await record(folder, { during: async () => { await rm(join(folder, 'dist', 'T.manifest.json')) } })
        expect(await why(folder)).toBe('the render wrote no list of its files')
        // Vizmatic was replaced between the render and the end of the build, and then it was put back.
        const other = await builtFilm(), manifest = join(other, 'dist', 'T.manifest.json')
        await record(other, { during: async () => {
            const { films: [film] } = JSON.parse(await readFile(manifest, 'utf8')) as { films: { inputs: FilmInputs }[] }
            await writeFile(manifest, JSON.stringify({ films: [{ inputs: { ...film!.inputs, library: 'of before' } }] }))
        } })
        expect(await why(other)).toBe('Vizmatic changed while the film was built')
        // A movie that was not there when the build ended.
        const gone = await builtFilm()
        await record(gone, { during: async () => { await rm(join(gone, 'dist', 'T.mp4')) } })
        expect(await why(gone)).toBe('its movie was not there when the build ended')
    })

    it('with a program or a variable only when film.json declares what it reads', async () => {
        const folder = await builtFilm(), reads = noReads()
        reads.unknown.add('it runs a program (make)')
        reads.env.add('NIGHT_SIZE')
        await record(folder, { reads, declared: { env: ['NIGHT_SIZE'], before: false } })
        expect(await why(folder, { env: ['NIGHT_SIZE'], before: false })).toBe('it runs a program (make)')
        const declared: Declared = { inputs: ['data'], env: ['NIGHT_SIZE'], before: true }
        await record(folder, { reads, declared })
        expect(await why(folder, declared)).toBe('current')
        expect(await why(folder, { ...declared, env: [] })).toBe('it reads the variable NIGHT_SIZE, and film.json does not declare it in "env"')
        process.env.NIGHT_SIZE = '4'
        expect(await why(folder, declared)).toBe('the variable NIGHT_SIZE changed')
        // The value is in the record as a hash: it can be a secret.
        await record(folder, { reads, declared })
        expect(await why(folder, declared)).toBe('current')
        expect((await readBuildRecord(folder, 'T'))!.env.NIGHT_SIZE).toMatch(/^[0-9a-f]{64}$/)
        await writeFile(join(folder, 'data', 'b.csv'), '2')
        expect(await why(folder, declared)).toBe('data changed')
        await rm(join(folder, 'data', 'b.csv'))
        expect(await why(folder, declared)).toBe('current')
        // Programs before the voice read what they read.
        const before: Declared = { env: ['NIGHT_SIZE'], before: true }
        await record(folder, { reads: noReads(), declared: before })
        expect(await why(folder, before)).toBe('film.json runs programs before the voice, and declares no "inputs" for them')
        // What is declared covers programs, and no other thread and no network.
        reads.unknown.add('it asks a network (x)')
        await record(folder, { reads, declared })
        expect(await why(folder, declared)).toBe('it asks a network (x)')
    })

    it('with findings of its check only when they are allowed', async () => {
        const folder = await builtFilm()
        await record(folder, { findings: [{ severity: 'warning', code: 'film.blank', message: 'Nothing is visible.' }] })
        expect(await why(folder)).toBe('its check had 1 finding(s)')
        expect(await why(folder, declaredNothing, { allowFindings: true })).toBe('current')
    })
})

describe('a poster is current', () => {
    it('only when it, its files and film.json are the same', async () => {
        const folder = await builtFilm()
        await mkdir(join(folder, 'scenes'))
        await writeFile(join(folder, 'scenes', 'poster.ts'), 'export const poster = 1\n')
        await writeFile(join(folder, 'poster.png'), 'picture')
        const state = async () => (await posterState(folder)).why
        expect(await state()).toBe('no poster is on record')
        await wait(20)
        const started = await fileTime(folder)
        const write = async () => writePosterRecord(folder, 'scenes/poster.ts', 'scenes', await readFilmInputs(join(folder, 'scenes', 'poster.ts'), noReads()), declaredNothing, started)
        await write()
        expect(await state()).toBe('nothing of it changed')
        await writeFile(join(folder, 'film.json'), '{ "look": "paper" }')
        expect(await state()).toBe('film.json changed')
        await writeFile(join(folder, 'film.json'), '{}')
        await rm(join(folder, 'poster.png'))
        expect(await state()).toBe('poster.png is not the file that the build made')
        await writeFile(join(folder, 'poster.png'), 'picture')
        await writeFile(join(folder, 'scenes', 'poster.ts'), 'export const poster = 2\n')
        expect(await state()).toBe('poster.ts changed')
        await write()
        expect(await state()).toBe('poster.ts was written while the poster was made')
    })
})
