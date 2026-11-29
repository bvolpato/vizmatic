import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, realpath, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { changedInput, noReads, readFilmInputs, writtenSince, type FilmInputs } from '../src/film-inputs'

const tempDirs: string[] = []
afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((directory) => rm(directory, { recursive: true, force: true, maxRetries: 5 })))
})

async function project(): Promise<{ directory: string; folder: string; file: string }> {
    const directory = await realpath(await mkdtemp(join(tmpdir(), 'vizmatic-inputs-'))), folder = join(directory, 'film')
    tempDirs.push(directory)
    await mkdir(folder)
    await writeFile(join(folder, 'package.json'), '{ "type": "module" }')
    return { directory, folder, file: join(folder, 'film.ts') }
}

/** Watch a film of one module in a process of its own, as the film command does, and return what it is made from. */
async function inputsOf(folder: string, source: string): Promise<FilmInputs> {
    const file = join(folder, 'film.ts'), probe = join(folder, 'probe.mts')
    await writeFile(file, source)
    await writeFile(probe, `import { libraryFolders, noReads, readFilmInputs, watchReads } from ${JSON.stringify(resolve('src/film-inputs.ts'))}
const file = ${JSON.stringify(file)}, reads = noReads(), watch = watchReads(reads, await libraryFolders(file))
const { frame } = await import(${JSON.stringify(file)})
watch.framesOnly()
// The render reads files too, and they are not files of the film.
const { readLater } = await import('reader').catch(() => ({ readLater: () => {} }))
await readLater(${JSON.stringify(join(folder, 'rendered.txt'))})
frame?.()
watch.stop()
console.log(JSON.stringify(await readFilmInputs(file, reads)))
`)
    const env: NodeJS.ProcessEnv = { ...process.env }
    delete env.NODE_OPTIONS
    for (const key of Object.keys(env)) if (key.startsWith('TSX_') || key.startsWith('VITEST')) delete env[key]
    const result = spawnSync(process.execPath, ['--import', `file://${resolve('node_modules/tsx/dist/loader.mjs')}`, probe], { cwd: folder, encoding: 'utf8', env })
    expect(result.status, result.stderr).toBe(0)
    const inputs = JSON.parse(result.stdout.trim().split('\n').at(-1)!) as FilmInputs
    // The loader of TypeScript looks for its own files, and they are in the list too.
    const own = (path: string) => !/(?:package|tsconfig)\.json$/.test(path) && !path.includes('node_modules')
    return { ...inputs, files: Object.fromEntries(Object.entries(inputs.files).filter(([path]) => own(path))), absent: inputs.absent.filter(own).sort() }
}

describe('what a film is made from', () => {
    it('is each module, each file and folder that it reads or looks for, and each variable, and a change of one is named', async () => {
        const { directory, folder, file } = await project()
        await writeFile(join(directory, 'color.json'), '{ "color": "yellow" }')
        await writeFile(join(folder, 'part.ts'), 'export const word = "one"\n')
        await writeFile(join(folder, 'late.txt'), 'late')
        await writeFile(join(folder, 'blob.txt'), 'blob')
        await writeFile(join(folder, 'promise.txt'), 'promise')
        await writeFile(join(folder, 'computed.ts'), 'export const other = 1\n')
        await mkdir(join(folder, 'node_modules', 'reader'), { recursive: true })
        await writeFile(join(folder, 'node_modules', 'reader', 'package.json'), '{ "name": "reader", "type": "module", "exports": "./index.js" }')
        await writeFile(join(folder, 'node_modules', 'reader', 'index.js'), "import { readFileSync } from 'node:fs'\nexport const readLater = (path) => new Promise((done) => setImmediate(() => { done(readFileSync(path)) }))\n")
        await writeFile(join(folder, 'rendered.txt'), '')
        await mkdir(join(folder, 'pictures'))
        await writeFile(join(folder, 'pictures', 'a.png'), '')
        const inputs = await inputsOf(folder, `import { existsSync, openAsBlob, readFileSync, readdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { word } from './part'
const { other } = await import(['./computed', 'ts'].join('.'))
export const all = [word, other]
readFileSync('../color.json')
await readFile(new URL('./promise.txt', import.meta.url))
await openAsBlob('blob.txt')
export const real = existsSync(new URL('./data.csv', import.meta.url))
try { readFileSync('missing.txt') } catch { /* A film can do without a file. */ }
readdirSync('pictures')
export const night = process.env.NIGHT_SIZE
export const day = [new Date(0) instanceof Date, new Date(2026, 1, 1).getFullYear(), Date.UTC(2026, 1)]
export const { DAY_SIZE } = process.env
export const frame = () => { readFileSync('late.txt'); existsSync('late.csv') }
`)
        expect(Object.keys(inputs.files).sort()).toEqual(['../color.json', 'blob.txt', 'computed.ts', 'film.ts', 'late.txt', 'part.ts', 'promise.txt'])
        expect(inputs.absent).toEqual(['data.csv', 'late.csv', 'missing.txt'])
        expect(Object.keys(inputs.folders)).toEqual(['pictures'])
        expect(inputs).toMatchObject({ env: ['DAY_SIZE', 'NIGHT_SIZE'], unknown: [] })
        expect(await changedInput(file, inputs)).toBeUndefined()
        const change = async (path: string, content: string | undefined, why: string) => {
            const at = join(folder, path), before = existsSync(at) ? await readFile(at, 'utf8') : undefined
            if (content === undefined) await rm(at)
            else await writeFile(at, content)
            expect(await changedInput(file, inputs)).toBe(why)
            if (before === undefined) await rm(at)
            else await writeFile(at, before)
            expect(await changedInput(file, inputs)).toBeUndefined()
        }
        await change('../color.json', '{ "color": "red" }', '../color.json changed')
        await change('part.ts', undefined, 'part.ts is gone')
        await change('computed.ts', 'export const other = 2\n', 'computed.ts changed')
        await change('late.txt', 'later', 'late.txt changed')
        await change('data.csv', '1', 'data.csv is new')
        await change('late.csv', '1', 'late.csv is new')
        await change('pictures/b.png', '', 'the names in pictures changed')
        // A module that takes the place of another one with the same name.
        await change('part.tsx', 'export const word = "two"\n', 'part.tsx is new')
        expect(await changedInput(file, { ...inputs, library: 'another one' })).toBe('Vizmatic changed')
        expect(await changedInput(file, { ...inputs, unknown: ['it runs a program (cat)'] })).toBe('it runs a program (cat)')
        // A file that was written after a time, also one that was put in place with an old time.
        const { mtimeMs } = await stat(join(folder, 'part.ts'))
        expect(await writtenSince(file, inputs, mtimeMs + 60_000)).toBeUndefined()
        const start = Date.now()
        await wait(30)
        await utimes(join(folder, 'part.ts'), 1, 1)
        expect(await writtenSince(file, { ...inputs, folders: {} }, start)).toBe('part.ts')
    }, 60_000)

    it.each([
        ['a program', `import { execFileSync } from 'node:child_process'\nexecFileSync('cat', ['part.ts'])`, 'it runs a program (cat)'],
        ['a program with a computed name of its module', `const { execSync } = process.getBuiltinModule('child' + '_process')\nexecSync('cat part.ts')`, 'it runs a program (cat)'],
        ['a thread', `import { Worker } from 'node:worker_threads'\nawait new Worker('', { eval: true }).terminate()`, 'it runs another thread'],
        ['a network', `await fetch('http://127.0.0.1:9/x').catch(() => {})`, 'it asks a network (127.0.0.1:9)'],
        ['a socket', `import { connect } from 'node:net'\nconnect(9, '127.0.0.1').on('error', () => {}).destroy()`, 'it asks a network'],
        ['a pipe', `import { connect } from 'node:net'\nconnect('/nowhere/pipe').on('error', () => {}).destroy()`, 'it asks a network'],
        ['a folder with its folders', `import { readdirSync } from 'node:fs'\nreaddirSync('.', { recursive: true })`, 'it lists a folder and the folders in it (readdirSync)'],
        ['all variables', `export const all = { ...process.env }`, 'it reads all variables of the environment'],
        ['a file with no end', `import { readFileSync } from 'node:fs'\nreadFileSync('/dev/null')`, 'it reads /dev/null, which is no file'],
        ['a random number', `export const size = Math.random()`, 'it takes a random number with no seed'],
        ['a random number of a package', `import { shake } from 'shaker'\nexport const frame = () => shake()`, 'it takes a random number with no seed'],
        ['a random name', `import { randomUUID } from 'node:crypto'\nexport const name = randomUUID()`, 'it takes a random number with no seed'],
        ['the date', `export const frame = () => new Date().getHours()`, 'it reads the clock'],
        ['the time', `export const made = [Date.now(), performance.now()]`, 'it reads the clock'],
        ['a program in a frame', `import { execFileSync } from 'node:child_process'\nexport const frame = () => { execFileSync('cat', ['part.ts']) }`, 'it runs a program (cat)'],
    ])('cannot be known with %s', async (_what, source, why) => {
        const { folder } = await project()
        await writeFile(join(folder, 'part.ts'), 'export {}\n')
        await mkdir(join(folder, 'node_modules', 'shaker'), { recursive: true })
        await writeFile(join(folder, 'node_modules', 'shaker', 'package.json'), '{ "name": "shaker", "type": "module", "exports": "./index.js" }')
        await writeFile(join(folder, 'node_modules', 'shaker', 'index.js'), 'export const shake = () => Math.random()\n')
        expect((await inputsOf(folder, source)).unknown).toEqual([why])
    }, 30_000)

    it('cannot be known when the film cannot be bundled, or when a file comes or goes while it is read', async () => {
        const { folder, file } = await project()
        const reads = noReads()
        await writeFile(file, 'import "./nothing"\n')
        expect((await readFilmInputs(file, reads)).unknown).toEqual(['its modules cannot be listed'])
        await writeFile(file, 'export {}\n')
        await writeFile(join(folder, 'came.txt'), '')
        reads.looked.set(join(folder, 'gone.txt'), true)
        reads.looked.set(join(folder, 'came.txt'), false)
        expect((await readFilmInputs(file, reads)).unknown).toEqual(['came.txt came while the film was read', 'gone.txt went away while the film was read'])
    })
})
