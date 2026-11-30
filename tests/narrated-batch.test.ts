import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { decode } from 'fast-png'
import { afterEach, describe, expect, it } from 'vitest'
import { autoFilms, batchTable, chooseFilms, findFilms, parseBatchArgs, turns, type BatchReport, type FilmReport } from '../src/narrated-batch'
import { parseGalleryArgs, readVtt } from '../src/narrated-gallery'
import { galleryPage, type Gallery } from '../src/narrated-gallery-page'

const hasUv = spawnSync('uv', ['--version'], { encoding: 'utf8' }).status === 0
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0 && spawnSync('ffprobe', ['-version']).status === 0
const tempDirs: string[] = []
afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((directory) => rm(directory, { recursive: true, force: true, maxRetries: 5 })))
})

async function project(): Promise<string> {
    const directory = await mkdtemp(join(tmpdir(), 'vizmatic-batch-'))
    tempDirs.push(directory)
    await mkdir(join(directory, 'node_modules'))
    await symlink(resolve('.'), join(directory, 'node_modules', 'vizmatic'))
    return directory
}

const CLI = ['--import', `file://${resolve('node_modules/tsx/dist/loader.mjs')}`, resolve('src/cli.ts')]
function environment(): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...process.env, VIZMATIC_DISABLE_NETWORK: '1', COLUMNS: '200' }
    delete env.NODE_OPTIONS
    for (const key of Object.keys(env)) if (key.startsWith('TSX_') || key.startsWith('VITEST')) delete env[key]
    return env
}
const cli = (args: string[], cwd: string) => spawnSync(process.execPath, [...CLI, ...args], { cwd, encoding: 'utf8', env: environment(), maxBuffer: 32 * 1024 * 1024 })

const TOOLS = resolve('tools/narration')
const filmFile = (title: string, more = '') => `import { narrated, sceneKit } from 'vizmatic/stage'
import timing from './timing.json'
const { heading } = sceneKit()
export default narrated({ title: ${JSON.stringify(title)}, fps: 10, intro: false, timing, scenes: { one: (s) => { s.add(heading('A heading')${more}) } } })
`

/** A film folder whose voice is made: the take is a tone, so no voice model runs. */
async function spokenFilm(folder: string, title: string, given: object = {}, more = ''): Promise<void> {
    const say = 'The page is slow.'
    await mkdir(join(folder, 'audio'), { recursive: true })
    await writeFile(join(folder, 'package.json'), '{ "private": true, "type": "module" }')
    await writeFile(join(folder, 'film.ts'), filmFile(title, more))
    await writeFile(join(folder, 'film.json'), JSON.stringify({ output: title, render: { workers: 2, draftWorkers: 2 }, ...given }))
    await writeFile(join(folder, 'script.json'), JSON.stringify({ timeline: { intro: 0, pause: 0.4, gap: 0.4, tail: 0.4 }, scenes: [{ id: 'one', title: 'One', beats: [{ say, hold: 0.5 }] }] }))
    const take = join(folder, 'audio', `one-0-${createHash('sha1').update(`af_heart|1.12|${say}`).digest('hex').slice(0, 12)}`)
    expect(spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=1.2:sample_rate=24000', `${take}.wav`]).status).toBe(0)
    await writeFile(`${take}.json`, JSON.stringify({ duration: 1.2, words: say.split(' ').map((text, index) => ({ text, start: 0.05 + index * 0.2, end: 0.2 + index * 0.2 })) }))
    const voice = spawnSync('uv', ['run', '--no-project', '--python', '3.12', 'python', join(TOOLS, 'voice.py'), folder], { encoding: 'utf8', env: { ...process.env, PYTHONPATH: TOOLS, PYTHONDONTWRITEBYTECODE: '1' } })
    expect(voice.status, voice.stderr).toBe(0)
}

describe('the films of a batch', () => {
    it('are the folders with a film.json, in the order of meta.json, and a person names them by id or by folder', async () => {
        const root = await project()
        for (const [path, meta] of [['b-second', { order: 2 }], ['a-last', undefined], ['series/one', { order: 1, title: 'The first' }], ['other/one', undefined], ['audio/lesson', undefined], ['x,y', undefined]] as const) {
            await mkdir(join(root, path), { recursive: true })
            await writeFile(join(root, path, 'film.json'), '{}')
            if (meta) await writeFile(join(root, path, 'meta.json'), JSON.stringify(meta))
        }
        // A film inside a film, a package and a hidden folder hold no film of the batch. Any other name is a name.
        for (const path of ['a-last/dist/old', 'a-last/inner', 'node_modules/pkg', '.hidden/film']) {
            await mkdir(join(root, path), { recursive: true })
            await writeFile(join(root, path, 'film.json'), '{}')
        }
        const films = findFilms(root)
        expect(films.map((film) => film.id)).toEqual(['series/one', 'b-second', 'a-last', 'audio/lesson', 'other/one', 'x,y'])
        expect(films[0]!.meta.title).toBe('The first')
        expect(chooseFilms(films, ['a-last', 'other/one/']).map((film) => film.id)).toEqual(['a-last', 'other/one'])
        // A comma parts names, and it can be in a name.
        expect(chooseFilms(films, ['a-last,b-second', 'x,y']).map((film) => film.id)).toEqual(['b-second', 'a-last', 'x,y'])
        expect(() => chooseFilms(films, ['one'])).toThrow('--only names "one", and these films have that name: series/one, other/one. Give the whole path of one.')
        expect(() => chooseFilms(films, ['tow'])).toThrow('--only names "tow", and no film has that name. The films are: series/one, b-second, a-last, audio/lesson, other/one, x,y')
        const problem = async (meta: string) => {
            await writeFile(join(root, 'a-last', 'meta.json'), meta)
            const found = findFilms(root).find((film) => film.id === 'a-last')!
            return found.problem ?? found.warnings.join()
        }
        expect(await problem('{ "order": "first" }')).toBe('meta.json: order must be a number')
        // Other keys are for other readers, and one that looks like a mistake has a warning.
        expect(await problem('{ "title": "T", "featured": true, "fps": 30, "height": 1080, "posterAt": 3, "published": "2026", "release": 1, "score": "x", "series": "s", "width": 1920, "tags": [], "slug": "t", "date": 1 }')).toBe('')
        expect(await problem('{ "catagory": "Systems", "Title": "T" }')).toBe('meta.json: "catagory" is not a key of the batch or of the gallery. Did you mean "category"?,meta.json: "Title" is not a key of the batch or of the gallery. Did you mean "title"?')
        expect(await problem('{ "thumbnail": 3 }')).toContain('Did you mean "thumbnailAt"?')
        expect(await problem('{ "thumbnailAt": -5 }')).toContain('thumbnailAt is a time from the start of the movie, in seconds, so it must be 0 or more')
        expect(await problem('{ not JSON')).toContain('meta.json is not JSON')
    })

    it('have options that are checked before any film is built', () => {
        expect(parseBatchArgs(['videos', '--only', 'a', 'b,c', '--films', '3', '--jobs', '2', '--draft', '--changed'])).toMatchObject({ shown: 'videos', only: ['a', 'b,c'], films: 3, jobs: '2', draft: true, changed: true })
        expect(parseBatchArgs(['videos']).films).toBe('auto')
        expect(() => parseBatchArgs([])).toThrow('vizmatic narrated batch needs the folder that holds the films')
        expect(() => parseBatchArgs(['videos', '--job', '2'])).toThrow('Unknown option --job for vizmatic narrated batch. Its options are: --films, --only')
        expect(() => parseBatchArgs(['videos', '--films', '1e1'])).toThrow('--films is auto, or how many films are built at a time')
        expect(() => parseBatchArgs(['videos', '--jobs', 'all'])).toThrow('--jobs is auto, or how many processes render one film, such as 4, but received all. For films at a time: --films')
        expect(() => parseBatchArgs(['videos', '--quality', 'best'])).toThrow('--quality must be one of draft, standard, high, master, but received best')
        expect(() => parseBatchArgs(['videos', '--only', '--draft'])).toThrow('--only needs the films to build')
        expect(() => parseGalleryArgs(['videos'])).toThrow('vizmatic narrated gallery needs the folder of the page: --out <folder>')
        expect(() => parseGalleryArgs(['videos', '--output', 'x'])).toThrow('Unknown option --output for vizmatic narrated gallery')
    })

    it('are built as many at a time as the cores and the memory hold', () => {
        const laptop = { cores: 18, memory: 64 * 1024 ** 3, free: 40 * 1024 ** 3, load: 0 }
        expect(autoFilms(laptop, 100)).toBe(4)
        expect(autoFilms(laptop, 2)).toBe(2)
        expect(autoFilms({ ...laptop, free: 6 * 1024 ** 3 }, 100)).toBe(1)
        expect(autoFilms({ ...laptop, cores: 2 }, 100)).toBe(1)
    })

    it('make their voices one at a time, and their other steps together', async () => {
        const turn = turns(), order: string[] = []
        const film = async (name: string, label: string) => {
            const give = await turn(label)
            order.push(`${name} starts`)
            await new Promise((done) => setTimeout(done, 20))
            order.push(`${name} ends`)
            give()
        }
        await Promise.all([film('a', 'voice'), film('b', 'voice'), film('c', 'voice')])
        expect(order).toEqual(['a starts', 'a ends', 'b starts', 'b ends', 'c starts', 'c ends'])
        order.length = 0
        await Promise.all([film('a', 'render'), film('b', 'render')])
        expect(order.slice(0, 2)).toEqual(['a starts', 'b starts'])
        // Two that measure would measure each other. A voice does not wait for one.
        order.length = 0
        await Promise.all([film('a', 'cost'), film('b', 'cost'), film('v', 'voice')])
        expect(order.filter((line) => !line.startsWith('v'))).toEqual(['a starts', 'a ends', 'b starts', 'b ends'])
        expect(order.indexOf('v starts')).toBeLessThan(order.indexOf('a ends'))
    })

    it('come out as a table, with the next command for each one that failed', () => {
        const made: FilmReport = { id: 'raft', folder: 'videos/raft', result: 'built', log: 'videos/raft/dist/Raft.batch.log', length: 150.4, bytes: 40_100_000, check: { errors: 0, warnings: 3, findings: [] }, seconds: 251, ran: ['render'] }
        const failed: FilmReport = { id: 'series/zk-snarks', folder: 'videos/series/zk-snarks', result: 'failed', step: 'check', error: 'the check has 2 errors and 1 warning', again: 'vizmatic narrated build videos/series/zk-snarks --draft', log: 'videos/series/zk-snarks/dist/ZK.batch.log', check: { errors: 2, warnings: 1, findings: [] }, seconds: 4000, ran: [] }
        expect(batchTable([made, failed]).split('\n')).toEqual([
            'film              result  length     size  errors  warnings     time',
            'raft              built     2:30  38.2 MB       0         3     4:11',
            'series/zk-snarks  failed       -        -       2         1  1:06:40',
            '',
            '1 of 2 failed:',
            '  series/zk-snarks: the check has 2 errors and 1 warning',
            '    log:   videos/series/zk-snarks/dist/ZK.batch.log',
            '    again: vizmatic narrated build videos/series/zk-snarks --draft',
        ])
    })
})

describe.skipIf(!hasUv || !hasFfmpeg || process.platform === 'win32')('vizmatic narrated batch', () => {
    it('builds each film with the work that it has, goes on after a failure, and writes a page to review them', async () => {
        const directory = await project(), root = join(directory, 'videos')
        await spokenFilm(join(root, 'first'), 'First')
        await spokenFilm(join(root, 'second'), 'Second')
        // Two headings at one place: the check stops the build of this film.
        await spokenFilm(join(root, 'crowded'), 'Crowded', {}, ", heading('Another heading at its place')")
        await spokenFilm(join(root, 'broken'), 'Broken', { look: 'sepia' })
        await spokenFilm(join(root, 'spoiled'), 'Spoiled', { before: [['rm', '-rf', 'dist'], ['false']] })
        await spokenFilm(join(root, 'outside'), 'Outside')
        await writeFile(join(root, 'outside', 'film.json'), JSON.stringify({ output: '../../escaped' }))
        await writeFile(join(root, 'second', 'meta.json'), JSON.stringify({ title: 'The second film', description: 'Two </script> words', category: 'Systems', order: 1 }))
        const batch = (...more: string[]) => cli(['narrated', 'batch', 'videos', '--draft', '--films', '2', ...more], directory)
        const report = async () => JSON.parse(await readFile(join(root, 'narrated-batch.json'), 'utf8')) as BatchReport
        const results = async () => Object.fromEntries((await report()).films.map((film) => [film.id, film.result]))

        const first = batch()
        expect(first.status, first.stderr).toBe(1)
        expect(await results()).toEqual({ second: 'built', broken: 'failed', crowded: 'failed', first: 'built', outside: 'failed', spoiled: 'failed' })
        const { films } = await report()
        expect(films.map((film) => film.id)).toEqual(['second', 'broken', 'crowded', 'first', 'outside', 'spoiled'])
        const of = (id: string) => films.find((film) => film.id === id)!
        expect(of('first')).toMatchObject({ length: 2.9, movie: 'videos/first/dist/First-draft.mp4', check: { errors: 0, warnings: 0 }, ran: ['mix', 'check', 'render', 'record'] })
        expect(of('first').bytes).toBeGreaterThan(1000)
        expect(of('crowded')).toMatchObject({ step: 'check', again: 'vizmatic narrated build videos/crowded --draft', log: 'videos/crowded/dist/Crowded-draft.batch.log' })
        expect(of('crowded').error).toMatch(/^the check has \d errors? and \d warnings?$/)
        expect(of('crowded').check!.findings.some((found) => found.code === 'film.text_overlap')).toBe(true)
        expect(of('broken').error).toMatch(/^verify: film\.json: look: "sepia" is not a look/)
        expect(first.stdout).toContain('4 of 6 failed:')
        expect(first.stdout).toContain('    again: vizmatic narrated build videos/broken --draft')
        // The log of a film has what its steps said, also when the files of the film are wrong.
        expect(await readFile(join(root, 'broken', 'dist', 'Broken-draft.batch.log'), 'utf8')).toContain('film.json: look: "sepia" is not a look')
        expect(await readFile(join(root, 'crowded', 'dist', 'Crowded-draft.batch.log'), 'utf8')).toContain('film.text_overlap')
        // A film that removes its own folder of movies stops nothing, and no film keeps its lock.
        expect(of('spoiled')).toMatchObject({ step: 'before', error: 'the step "before" failed with exit code 1' })
        for (const { id } of films) expect(existsSync(join(root, id, '.narrated.lock')), id).toBe(false)
        // A name of a movie with a folder in it writes nothing outside the film.
        expect(of('outside').error).toContain('film.json: output: "../../escaped" is not a name for a movie')
        expect((await readdir(directory)).filter((name) => name.startsWith('escaped'))).toEqual([])
        expect((await readdir(root)).filter((name) => name.startsWith('escaped'))).toEqual([])

        // With --changed, the films of the last build that did not change stay as they are.
        await rm(join(root, 'outside'), { recursive: true })
        await rm(join(root, 'spoiled'), { recursive: true })
        const bytes = async (id: string, name: string) => (await readFile(join(root, id, 'dist', `${name}-draft.mp4`))).toString('base64')
        const firstMovie = await bytes('first', 'First')
        batch('--changed')
        expect(await results()).toEqual({ second: 'current', broken: 'failed', crowded: 'failed', first: 'current' })
        expect((await report()).films.find((film) => film.id === 'first')).toMatchObject({ ran: [], length: 2.9, check: { errors: 0, warnings: 0 }, movie: 'videos/first/dist/First-draft.mp4' })
        expect(await bytes('first', 'First')).toBe(firstMovie)
        // Another quality is another movie, and without --changed each film is built.
        const quality = batch('--changed', '--only', 'first', '--quality', 'standard')
        expect(quality.stdout).toMatch(/first +built/)
        batch('--only', 'first', 'second')
        expect(await results()).toEqual({ second: 'built', first: 'built' })
        // A new mix, and a new scene: each one builds its film again, and the other film stays.
        await writeFile(join(root, 'first', 'film.json'), JSON.stringify({ output: 'First', render: { workers: 2, draftWorkers: 2 }, mix: { seed: 5 } }))
        batch('--changed', '--only', 'first', 'second')
        expect(await results()).toEqual({ second: 'current', first: 'built' })
        await writeFile(join(root, 'second', 'film.ts'), filmFile('Second').replace('A heading', 'A new heading'))
        const work = batch('--changed', '--only', 'first', 'second', 'crowded', '--allow-findings')
        expect(work.status, work.stderr).toBe(0)
        expect(await results()).toEqual({ second: 'built', crowded: 'built', first: 'current' })
        // A movie with findings is current only where they are allowed.
        batch('--changed', '--only', 'crowded', '--allow-findings')
        expect(await results()).toEqual({ crowded: 'current' })
        batch('--changed', '--only', 'crowded')
        expect(await results()).toEqual({ crowded: 'failed' })
        // Another run that works on a film: that film fails, and its movie stays.
        await writeFile(join(root, 'first', '.narrated.lock'), `vizmatic narrated build, process ${process.pid}`)
        batch('--only', 'first', 'second')
        expect(await results()).toEqual({ second: 'built', first: 'failed' })
        expect((await report()).films.find((film) => film.id === 'first')!.error).toContain(`Another run works on videos/first: vizmatic narrated build, process ${process.pid}`)
        expect(existsSync(join(root, 'first', '.narrated.lock'))).toBe(true)
        await rm(join(root, 'first', '.narrated.lock'))
        // One film is built by its own command in the same way.
        const build = (...more: string[]) => cli(['narrated', 'build', 'videos/second', '--draft', ...more], directory)
        expect(build('--changed').stderr.trim()).toBe('build: dist/Second-draft.mp4 is current: nothing of it changed since its build. Without --changed, the build makes it again.')
        await writeFile(join(root, 'second', 'script.json'), `${await readFile(join(root, 'second', 'script.json'), 'utf8')}\n`)
        expect(build('--changed').stderr).toContain('build: dist/Second-draft.mp4 is made again: script.json changed')

        // The check alone: no movie changes.
        const checked = cli(['narrated', 'batch', 'videos', '--check-only', '--only', 'first', 'crowded', '--json', '--report', join(directory, 'checks.json')], directory)
        expect(checked.status, checked.stderr).toBe(0)
        const said = JSON.parse(checked.stdout) as BatchReport
        expect(said.films.map((film) => [film.id, film.result, film.check!.findings.length > 0])).toEqual([['crowded', 'checked', true], ['first', 'checked', false]])
        expect(JSON.parse(await readFile(join(directory, 'checks.json'), 'utf8'))).toEqual(said)

        // The page: one file with all films, its pictures beside it, and the movies where they are.
        const gallery = cli(['narrated', 'gallery', 'videos', '--out', 'review'], directory)
        expect(gallery.status, gallery.stderr).toBe(0)
        expect(gallery.stdout.trim()).toBe(join('review', 'index.html'))
        const html = await readFile(join(directory, 'review', 'index.html'), 'utf8')
        const data = JSON.parse(/<script type="application\/json" id="data">(.*)<\/script>\n<script>/.exec(html)![1]!) as Gallery
        expect(data.films.map((film) => [film.id, film.title, film.draft])).toEqual([['second', 'The second film', true], ['broken', 'broken', false], ['crowded', 'Crowded', true], ['first', 'First', true]])
        // The page does not say where the folder is, and each folder has verdicts of its own.
        expect(data.id).toMatch(/^[0-9a-f]{16}$/)
        expect(html).not.toContain(directory)
        const [second, broken, crowded] = data.films
        expect(second).toMatchObject({
            description: 'Two </script> words', category: 'Systems', movie: '../videos/second/dist/Second-draft.mp4', poster: 'posters/second.jpg',
            picture: '1920 × 1080, 10 fps', chapters: [{ title: 'One', time: 0 }], check: { errors: 0, warnings: 0, findings: [] },
        })
        expect(second!.captions.map((cue) => cue.text).join(' ')).toContain('The page is slow.')
        expect(existsSync(join(directory, 'review', second!.movie!))).toBe(true)
        expect(existsSync(join(directory, 'review', second!.poster!))).toBe(true)
        // A verdict is of one file: the version is the hash of the movie.
        const hash = async (id: string, name: string) => createHash('sha256').update(await readFile(join(root, id, 'dist', `${name}-draft.mp4`))).digest('hex')
        expect(await hash('second', 'Second')).toMatch(new RegExp(`^${second!.version}`))
        expect(broken!.movie).toBeUndefined()
        expect(broken!.failed).toContain('"sepia" is not a look')
        expect(crowded!.failed).toMatch(/^the check has/)
        expect(crowded!.movie).toBeDefined()
        expect(crowded!.check!.findings.some((found) => found.code === 'film.text_overlap')).toBe(true)
        // Nothing on the page asks a network, and the words of a film do not end its data.
        expect(html).not.toMatch(/(?:src|href)="(?:https?:)?\/\//)
        expect(html.match(/<\/script>/g)).toHaveLength(2)
        // A mistake in a file of one film does not keep the others from the page, and from the batch.
        await writeFile(join(root, 'second', 'meta.json'), '{ "title": 3 }')
        await writeFile(join(root, 'broken', 'film.json'), '{ not JSON')
        const wrong = cli(['narrated', 'gallery', 'videos', '--out', 'wrong'], directory)
        expect(wrong.status, wrong.stderr).toBe(0)
        expect(wrong.stderr).toContain('gallery: 4 films, 3 with a movie.')
        const after = JSON.parse(batch('--only', 'second', 'broken', 'first', '--json').stdout) as BatchReport
        expect(after.films.map((film) => [film.id, film.result, film.error?.split(':')[0]])).toEqual([['broken', 'failed', 'film.json is not JSON'], ['first', 'built', undefined], ['second', 'failed', 'meta.json']])
        // Two films never have one file, whatever their names are, and a percent sign is a sign.
        await cp(join(root, 'first'), join(root, 'a', 'b'), { recursive: true })
        await cp(join(root, 'first'), join(root, 'a--b'), { recursive: true })
        await cp(join(root, 'first'), join(root, '100%d'), { recursive: true })
        expect(spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=green:s=192x108', '-frames:v', '1', join(directory, 'green.png')]).status).toBe(0)
        await rename(join(directory, 'green.png'), join(root, '100%d', 'poster.png'))
        // With --copy, the folder can go to another place.
        const copied = cli(['narrated', 'gallery', 'videos', '--out', 'site', '--copy', '--title', 'A title'], directory)
        expect(copied.status, copied.stderr).toBe(0)
        expect((await readdir(join(directory, 'site', 'movies'), { recursive: true })).filter((name) => name.endsWith('.mp4')).sort()).toEqual(['100%d.mp4', 'a--b.mp4', join('a', 'b.mp4'), 'crowded.mp4', 'first.mp4', 'second.mp4'])
        expect((await readdir(join(directory, 'site', 'posters'), { recursive: true })).filter((name) => name.endsWith('.jpg')).sort()).toEqual(['100%d.jpg', 'a--b.jpg', join('a', 'b.jpg'), 'crowded.jpg', 'first.jpg', 'second.jpg'])
        // A thumbnail follows its moment.
        const thumbnail = async () => (await readFile(join(directory, 'site', 'posters', 'a--b.jpg'))).toString('base64')
        const before = await thumbnail()
        await writeFile(join(root, 'a--b', 'meta.json'), '{ "thumbnailAt": 0 }')
        cli(['narrated', 'gallery', 'videos', '--out', 'site'], directory)
        expect(await thumbnail()).not.toBe(before)
    }, 600_000)

    it('keeps no record of a film that changed while it was built, and says what changed', async () => {
        const directory = await project(), folder = join(directory, 'videos', 'first'), bin = join(directory, 'bin')
        await mkdir(folder, { recursive: true })
        await writeFile(join(folder, '..', 'size.txt'), 'old')
        await spokenFilm(folder, 'First', { before: [['node', 'make.mjs']], inputs: ['../size.txt'] })
        await mkdir(bin)
        const path = `${bin}:${process.env.PATH}`
        const build = () => {
            const made = spawnSync(process.execPath, [...CLI, 'narrated', 'build', 'videos/first', '--draft', '--changed'], { cwd: directory, encoding: 'utf8', env: { ...environment(), PATH: path } })
            expect(made.status, made.stderr).toBe(0)
            return [made.stderr.split('\n').find((line) => line.startsWith('build: dist/'))!.replace(/ since its build.*/, ''), /so the next one with --changed makes the movie again: (.*)/.exec(made.stderr)?.[1]]
        }
        const remix = () => rm(join(folder, 'narration.wav'), { force: true })
        // A command before the voice, and the author while it runs.
        await writeFile(join(folder, 'make.mjs'), "import { writeFileSync } from 'fs'\nwriteFileSync('../size.txt', 'new')\n")
        expect(build()).toEqual(['build: dist/First-draft.mp4 is made again: no build of it is on record', '../size.txt changed while it was built'])
        // The second build has the same input from its start to its end.
        expect(build()).toEqual(['build: dist/First-draft.mp4 is made again: no build of it is on record', undefined])
        expect(build()[0]).toBe('build: dist/First-draft.mp4 is current: nothing of it changed')
        // A save of the film in the mix, and one of the timing in the check, with the content of before.
        const ffmpeg = spawnSync('which', ['ffmpeg'], { encoding: 'utf8' }).stdout.trim()
        await writeFile(join(bin, 'ffmpeg'), `#!/bin/bash\ncase "$*" in *loudnorm*) touch ${JSON.stringify(join(folder, 'film.ts'))};; esac\nexec ${ffmpeg} "$@"\n`, { mode: 0o755 })
        await remix()
        expect(build()).toEqual(['build: dist/First-draft.mp4 is made again: narration.wav is gone', 'a file of the film was written while it was built'])
        await rm(join(bin, 'ffmpeg'))
        await writeFile(join(folder, 'film.ts'), `import { readFileSync, writeFileSync } from 'node:fs'\nif (process.argv.includes('check')) writeFileSync('timing.json', readFileSync('timing.json'))\n${filmFile('First')}`)
        expect(build()[1]).toBe('a file of the sound was written while it was built')
        await writeFile(join(folder, 'film.ts'), filmFile('First'))
        expect(build()[1]).toBeUndefined()
        expect(build()[0]).toBe('build: dist/First-draft.mp4 is current: nothing of it changed')
        // The place of the film in the gallery, and a poster that was made by hand, leave the movie as it is.
        await writeFile(join(folder, 'meta.json'), '{ "order": 5 }')
        expect(cli(['narrated', 'poster', 'videos/first'], directory).status).toBe(0)
        expect(existsSync(join(folder, 'poster.png'))).toBe(true)
        expect(build()[0]).toBe('build: dist/First-draft.mp4 is current: nothing of it changed')
        // An input that is not there stops the build.
        await rm(join(folder, '..', 'size.txt'))
        const stopped = cli(['narrated', 'build', 'videos/first', '--draft', '--changed'], directory)
        expect(stopped.status).toBe(1)
        expect(stopped.stderr).toContain('build: dist/First-draft.mp4 is made again: film.json: inputs: "../size.txt" is not there')
        expect(stopped.stderr).toContain('verify: film.json: inputs: "../size.txt" is not there. Give paths from this folder')
    }, 300_000)

    it.each(['SIGTERM', 'SIGINT'] as const)('stops on %s: it says which films did not start, and leaves no lock and no process', async (signal) => {
        const directory = await project(), root = join(directory, 'videos')
        await spokenFilm(join(root, 'a'), 'A')
        await writeFile(join(root, 'a', 'film.ts'), `${filmFile('A')}\nawait new Promise((done) => setTimeout(done, 20_000))\n`)
        for (const id of ['b', 'c']) await cp(join(root, 'a'), join(root, id), { recursive: true })
        const child = spawn(process.execPath, [...CLI, 'narrated', 'batch', 'videos', '--draft', '--films', '2'], { cwd: directory, env: environment(), stdio: ['ignore', 'pipe', 'pipe'] })
        let out = '', progress = ''
        child.stdout.on('data', (chunk) => { out += chunk })
        child.stderr.on('data', (chunk) => { progress += chunk })
        const log = join(root, 'a', 'dist', 'A-draft.batch.log')
        for (let i = 0; i < 600 && !(existsSync(log) && (await readFile(log, 'utf8')).includes('> vizmatic check')); i++) await new Promise((done) => setTimeout(done, 50))
        const steps = spawnSync('pgrep', ['-P', String(child.pid)], { encoding: 'utf8' }).stdout.trim().split('\n').filter(Boolean)
        expect(steps.length).toBeGreaterThan(0)
        child.kill(signal)
        expect(await new Promise((done) => child.once('close', done))).toBe(130)
        for (const pid of steps) expect(spawnSync('ps', ['-p', pid]).status, pid).not.toBe(0)
        const report = JSON.parse(await readFile(join(root, 'narrated-batch.json'), 'utf8')) as BatchReport
        expect(report.ok).toBe(false)
        expect(report.films.map((film) => [film.id, film.result])).toEqual([['a', 'stopped'], ['b', 'stopped'], ['c', 'not started']])
        expect(out).toMatch(/c +not started/)
        // Each film that ends has the next number.
        expect(progress.split('\n').filter((line) => line.startsWith('[')).map((line) => /^\[\d\/3\]/.exec(line)?.[0])).toEqual(['[1/3]', '[2/3]'])
        for (const id of ['a', 'b', 'c']) expect(existsSync(join(root, id, '.narrated.lock'))).toBe(false)
    }, 120_000)

    it('draws the poster of a film from scenes/poster.ts, with its look, and a failure of it is a failure of the poster', async () => {
        const directory = await project(), root = join(directory, 'videos'), folder = join(root, 'first')
        await spokenFilm(folder, 'First')
        await mkdir(join(folder, 'scenes'))
        const poster = (color: string) => `import { rect, type IntroFunction } from 'vizmatic/stage'\nexport const poster: IntroFunction = (s) => { s.add(rect(1920, 1080, { fill: '${color}', stroke: null })) }\n`
        const color = async () => { const { data } = decode(await readFile(join(folder, 'poster.png'))); return [...data.slice(0, 3)] }
        await writeFile(join(folder, 'scenes', 'poster.ts'), poster('#ff0000'))
        const batch = () => JSON.parse(cli(['narrated', 'batch', 'videos', '--json', '--changed'], directory).stdout).films[0] as FilmReport
        expect(batch().ran).toEqual(['mix', 'check', 'render', 'record', 'poster'])
        expect(await color()).toEqual([255, 0, 0])
        expect(batch()).toMatchObject({ result: 'current', ran: [] })
        // scenes/poster.ts is a file of the folder, so the movie is made again too. A poster that is gone is drawn alone.
        await writeFile(join(folder, 'scenes', 'poster.ts'), poster('#0000ff'))
        expect(batch()).toMatchObject({ result: 'built', ran: ['check', 'render', 'record', 'poster'] })
        expect(await color()).toEqual([0, 0, 255])
        await rm(join(folder, 'poster.png'))
        expect(batch().ran).toEqual(['poster'])
        expect(batch()).toMatchObject({ result: 'current', ran: [] })
        // A build by hand makes no poster, so the batch draws it one time.
        expect(cli(['narrated', 'build', 'videos/first'], directory).status).toBe(0)
        expect(batch().ran).toEqual(['poster'])
        expect(batch()).toMatchObject({ result: 'current', ran: [] })
        // A color of the look: the poster follows film.json.
        await writeFile(join(folder, 'scenes', 'poster.ts'), poster('bg'))
        expect(batch().ran).toContain('poster')
        const dark = await color()
        await writeFile(join(folder, 'film.json'), JSON.stringify({ output: 'First', look: 'paper', render: { workers: 2, draftWorkers: 2 } }))
        expect(batch().ran).toContain('poster')
        expect((await color())[0]!).toBeGreaterThan(dark[0]! + 100)
        expect((await readdir(folder)).filter((name) => name.startsWith('.'))).toEqual([])
        // A poster that fails: the movie is there, the reason is of the poster, and what runs again is the poster.
        await writeFile(join(folder, 'scenes', 'poster.ts'), "import { nothing } from './missing'\nexport const poster = () => { nothing() }\n")
        expect(batch()).toMatchObject({ result: 'failed', step: 'poster', again: 'vizmatic narrated poster videos/first', movie: 'videos/first/dist/First.mp4', error: expect.stringMatching(/^the step "poster" failed with exit code 1: .*missing/) })
        await writeFile(join(folder, 'scenes', 'poster.ts'), 'export const card = 1\n')
        expect(batch()).toMatchObject({ result: 'failed', step: 'poster', ran: ['check', 'render', 'record'], error: expect.stringContaining('scenes/poster.ts draws no poster. Export a function from it') })
        // The movie is current after that, and only the poster is tried again.
        expect(batch()).toMatchObject({ result: 'failed', step: 'poster', ran: [] })
        // A poster can be a film of its own.
        await writeFile(join(folder, 'scenes', 'poster.ts'), "import { film, rect } from 'vizmatic/stage'\nexport default film({ poster: 0 }, (s) => { s.add(rect(1920, 1080, { fill: '#00ff00', stroke: null })); s.wait(1) })\n")
        expect(batch().ran).toEqual(['check', 'render', 'record', 'poster'])
        expect(await color()).toEqual([0, 255, 0])
        expect(batch()).toMatchObject({ result: 'current', ran: [] })
    }, 300_000)
})

describe('the page of a gallery', () => {
    it('holds the words of a film as data, and reads the cues of a WebVTT file', () => {
        const page = galleryPage({ id: 'x', title: 'A <b> & "title"', films: [{ id: 'a', title: '</script><img src=x onerror=alert(1)>', description: '', category: '', folder: 'a', length: 1, draft: false, version: '1', chapters: [], captions: [] }] })
        expect(page).toContain('<title>A &lt;b&gt; &amp; &quot;title&quot;</title>')
        expect(page).not.toContain('<img src=x')
        expect(readVtt('WEBVTT\n\n00:01.500 --> 00:02.000\nOne\ntwo\n\nnote\n1:00:00.000 --> 1:00:01.250 align:start\nThree\n\n00:03.000 --> 00:03.000\nnever up\n')).toEqual([
            { from: 1.5, to: 2, text: 'One\ntwo' }, { from: 3600, to: 3601.25, text: 'Three' },
        ])
    })
})
