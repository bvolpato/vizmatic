import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { decode } from 'fast-png'
import { afterEach, describe, expect, it } from 'vitest'
import { autoFilms, batchTable, chooseFilms, findFilms, parseBatchArgs, type BatchReport, type FilmReport } from '../src/narrated-batch'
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

function cli(args: string[], cwd: string) {
    const env: NodeJS.ProcessEnv = { ...process.env, VIZMATIC_DISABLE_NETWORK: '1', COLUMNS: '200' }
    delete env.NODE_OPTIONS
    for (const key of Object.keys(env)) if (key.startsWith('TSX_') || key.startsWith('VITEST')) delete env[key]
    return spawnSync(process.execPath, ['--import', `file://${resolve('node_modules/tsx/dist/loader.mjs')}`, resolve('src/cli.ts'), ...args], { cwd, encoding: 'utf8', env, maxBuffer: 32 * 1024 * 1024 })
}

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
        for (const [path, meta] of [['b-second', { order: 2 }], ['a-last', undefined], ['series/one', { order: 1, title: 'The first' }], ['other/one', undefined]] as const) {
            await mkdir(join(root, path), { recursive: true })
            await writeFile(join(root, path, 'film.json'), '{}')
            if (meta) await writeFile(join(root, path, 'meta.json'), JSON.stringify(meta))
        }
        // What a build writes, and a film inside a film, are no films of the batch.
        for (const path of ['a-last/dist/old', 'a-last/inner', 'node_modules/pkg', '.hidden/film']) {
            await mkdir(join(root, path), { recursive: true })
            await writeFile(join(root, path, 'film.json'), '{}')
        }
        const films = findFilms(root)
        expect(films.map((film) => film.id)).toEqual(['series/one', 'b-second', 'a-last', 'other/one'])
        expect(films[0]!.meta.title).toBe('The first')
        expect(chooseFilms(films, ['a-last', 'other/one/']).map((film) => film.id)).toEqual(['a-last', 'other/one'])
        expect(() => chooseFilms(films, ['one'])).toThrow('--only names "one", and these films have that name: series/one, other/one. Give the whole path of one.')
        expect(() => chooseFilms(films, ['tow'])).toThrow('--only names "tow", and no film has that name. The films are: series/one, b-second, a-last, other/one')
        await writeFile(join(root, 'a-last', 'meta.json'), '{ "order": "first" }')
        expect(findFilms(root).find((film) => film.id === 'a-last')!.problem).toBe('meta.json: order must be a number')
    })

    it('have options that are checked before any film is built', () => {
        expect(parseBatchArgs(['videos', '--only', 'a', 'b,c', '--jobs', '3', '--draft', '--changed'])).toMatchObject({ shown: 'videos', only: ['a', 'b', 'c'], jobs: 3, draft: true, changed: true })
        expect(parseBatchArgs(['videos']).jobs).toBe('auto')
        expect(() => parseBatchArgs([])).toThrow('vizmatic narrated batch needs the folder that holds the films')
        expect(() => parseBatchArgs(['videos', '--job', '2'])).toThrow('Unknown option --job for vizmatic narrated batch. Its options are: --jobs, --only')
        expect(() => parseBatchArgs(['videos', '--jobs', 'all'])).toThrow('--jobs is auto, or how many films are built at a time')
        expect(() => parseBatchArgs(['videos', '--only', '--draft'])).toThrow('--only needs the films to build')
        expect(() => parseBatchArgs(['videos', '--changed', '--force'])).toThrow('--changed leaves out the films that did not change, and --force builds them')
        expect(() => parseGalleryArgs(['videos'])).toThrow('vizmatic narrated gallery needs the folder of the page: --out <folder>')
        expect(() => parseGalleryArgs(['videos', '--output', 'x'])).toThrow('Unknown option --output for vizmatic narrated gallery')
    })

    it('are built as many at a time as the cores and the memory hold', () => {
        const laptop = { cores: 18, memory: 64 * 1024 ** 3, free: 40 * 1024 ** 3 }
        expect(autoFilms(laptop, 100)).toBe(4)
        expect(autoFilms(laptop, 2)).toBe(2)
        expect(autoFilms({ ...laptop, free: 6 * 1024 ** 3 }, 100)).toBe(1)
        expect(autoFilms({ ...laptop, cores: 2 }, 100)).toBe(1)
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
        await writeFile(join(root, 'second', 'meta.json'), JSON.stringify({ title: 'The second film', description: 'Two </script> words', category: 'Systems', order: 1 }))
        const batch = (...more: string[]) => cli(['narrated', 'batch', 'videos', '--draft', '--jobs', '2', ...more], directory)
        const report = async () => JSON.parse(await readFile(join(root, 'narrated-batch.json'), 'utf8')) as BatchReport
        const results = async () => Object.fromEntries((await report()).films.map((film) => [film.id, film.result]))
        const picture = async (name: string) => spawnSync('ffmpeg', ['-v', 'error', '-i', join(root, name.toLowerCase(), 'dist', `${name}-draft.mp4`), '-map', '0:v', '-c', 'copy', '-f', 'md5', '-'], { encoding: 'utf8' }).stdout

        const first = batch()
        expect(first.status, first.stderr).toBe(1)
        expect(await results()).toEqual({ second: 'built', broken: 'failed', crowded: 'failed', first: 'built' })
        const { films } = await report()
        expect(films.map((film) => film.id)).toEqual(['second', 'broken', 'crowded', 'first'])
        const of = (id: string) => films.find((film) => film.id === id)!
        expect(of('first')).toMatchObject({ length: 2.9, movie: 'videos/first/dist/First-draft.mp4', check: { errors: 0, warnings: 0 }, ran: ['mix', 'check', 'render', 'record'] })
        expect(of('first').bytes).toBeGreaterThan(1000)
        expect(of('crowded')).toMatchObject({ step: 'check', again: 'vizmatic narrated build videos/crowded --draft', log: 'videos/crowded/dist/Crowded-draft.batch.log' })
        expect(of('crowded').check!.errors + of('crowded').check!.warnings).toBeGreaterThan(0)
        expect(of('crowded').error).toMatch(/^the check has \d errors? and \d warnings?$/)
        expect(of('crowded').check!.findings.some((found) => found.code === 'film.text_overlap')).toBe(true)
        expect(of('broken').error).toMatch(/^verify: film\.json: look: "sepia" is not a look/)
        expect(first.stdout).toContain('2 of 4 failed:')
        expect(first.stdout).toContain('    again: vizmatic narrated build videos/broken --draft')
        // The log of a film has what its steps said, also when the files of the film are wrong.
        expect(await readFile(join(root, 'broken', 'dist', 'Broken-draft.batch.log'), 'utf8')).toContain('film.json: look: "sepia" is not a look')
        expect(await readFile(join(root, 'crowded', 'dist', 'Crowded-draft.batch.log'), 'utf8')).toContain('film.text_overlap')

        // Nothing changed for two films, so nothing runs for them, and --changed leaves them out.
        const madePicture = await picture('First')
        const changed = batch('--changed')
        expect((await report()).unchanged.sort()).toEqual(['first', 'second'])
        expect(await results()).toEqual({ broken: 'failed', crowded: 'failed' })
        expect(changed.stderr).toContain('batch: 2 films (2 did not change), 2 at a time')
        batch('--only', 'first')
        expect((await report()).films).toMatchObject([{ id: 'first', result: 'current', ran: [], check: { errors: 0, warnings: 0 } }])

        // A new mix goes into the movie without a render, and a new scene renders that film alone.
        await writeFile(join(root, 'first', 'film.json'), JSON.stringify({ output: 'First', render: { workers: 2, draftWorkers: 2 }, mix: { seed: 5 } }))
        await writeFile(join(root, 'second', 'film.ts'), filmFile('Second').replace('A heading', 'A new heading'))
        const work = batch('--changed', '--only', 'first', 'second', 'crowded', '--allow-findings')
        expect(work.status, work.stderr).toBe(0)
        expect(await results()).toEqual({ second: 'built', crowded: 'built', first: 'resounded' })
        expect((await report()).films.find((film) => film.id === 'first')!.ran).toEqual(['mix', 'resound'])
        expect(await picture('First')).toBe(madePicture)

        // The check alone: no movie changes.
        const checked = cli(['narrated', 'batch', 'videos', '--check-only', '--only', 'first', 'crowded', '--json', '--report', join(directory, 'checks.json')], directory)
        expect(checked.status, checked.stderr).toBe(0)
        const said = JSON.parse(checked.stdout) as BatchReport
        expect(said.films.map((film) => [film.id, film.result, film.check!.findings.length > 0])).toEqual([['crowded', 'checked', true], ['first', 'checked', false]])
        expect(JSON.parse(await readFile(join(directory, 'checks.json'), 'utf8'))).toEqual(said)

        // The page: one file with all films, its pictures beside it, and the movies where they are.
        batch()
        const gallery = cli(['narrated', 'gallery', 'videos', '--out', 'review'], directory)
        expect(gallery.status, gallery.stderr).toBe(0)
        expect(gallery.stdout.trim()).toBe(join('review', 'index.html'))
        const html = await readFile(join(directory, 'review', 'index.html'), 'utf8')
        const data = JSON.parse(/<script type="application\/json" id="data">(.*)<\/script>\n<script>/.exec(html)![1]!) as Gallery
        expect(data.films.map((film) => [film.id, film.title, film.draft])).toEqual([['second', 'The second film', true], ['broken', 'broken', false], ['crowded', 'Crowded', true], ['first', 'First', true]])
        const [second, broken, crowded] = data.films
        expect(second).toMatchObject({
            description: 'Two </script> words', category: 'Systems', movie: '../videos/second/dist/Second-draft.mp4', poster: 'posters/second.jpg',
            picture: '1920 × 1080, 10 fps', chapters: [{ title: 'One', time: 0 }], check: { errors: 0, warnings: 0, findings: [] },
        })
        expect(second!.captions.map((cue) => cue.text).join(' ')).toContain('The page is slow.')
        expect(existsSync(join(directory, 'review', second!.movie!))).toBe(true)
        expect(existsSync(join(directory, 'review', second!.poster!))).toBe(true)
        expect(broken!.movie).toBeUndefined()
        expect(broken!.failed).toContain('"sepia" is not a look')
        expect(crowded!.check!.findings.some((found) => found.code === 'film.text_overlap')).toBe(true)
        // Nothing on the page asks a network, and the words of a film do not end its data.
        expect(html).not.toMatch(/(?:src|href)="(?:https?:)?\/\//)
        expect(html.match(/<\/script>/g)).toHaveLength(2)
        // A mistake in a file of one film does not keep the others from the page, and from the batch.
        await writeFile(join(root, 'second', 'meta.json'), '{ "title": 3 }')
        await writeFile(join(root, 'broken', 'film.json'), '{ not JSON')
        const wrong = cli(['narrated', 'gallery', 'videos', '--out', 'wrong'], directory)
        expect(wrong.status, wrong.stderr).toBe(0)
        expect(wrong.stderr).toContain('gallery: 4 films, 2 with a movie.')
        const after = JSON.parse(batch('--only', 'second', 'broken', 'first', '--json').stdout) as BatchReport
        expect(after.films.map((film) => [film.id, film.result, film.error?.split(':')[0]])).toEqual([['broken', 'failed', 'film.json is not JSON'], ['first', 'current', undefined], ['second', 'failed', 'meta.json']])
        // With --copy, the folder can go to another place.
        const copied = cli(['narrated', 'gallery', 'videos', '--out', 'site', '--copy', '--title', 'A title'], directory)
        expect(copied.status, copied.stderr).toBe(0)
        expect((await readdir(join(directory, 'site', 'movies'))).sort()).toEqual(['crowded.mp4', 'first.mp4'])
    }, 600_000)

    it('draws the poster of a film from scenes/poster.ts, and again only when it changed', async () => {
        const directory = await project(), root = join(directory, 'videos'), folder = join(root, 'first')
        await spokenFilm(folder, 'First')
        await mkdir(join(folder, 'scenes'))
        const poster = (color: string) => `import { rect, type IntroFunction } from 'vizmatic/stage'\nexport const poster: IntroFunction = (s) => { s.add(rect(1920, 1080, { fill: '${color}', stroke: null })) }\n`
        const color = async () => { const { data } = decode(await readFile(join(folder, 'poster.png'))); return [...data.slice(0, 3)] }
        await writeFile(join(folder, 'scenes', 'poster.ts'), poster('#ff0000'))
        const batch = () => JSON.parse(cli(['narrated', 'batch', 'videos', '--json'], directory).stdout).films[0] as FilmReport
        expect(batch().ran).toEqual(['mix', 'check', 'render', 'record', 'poster'])
        expect(await color()).toEqual([255, 0, 0])
        expect(batch()).toMatchObject({ result: 'current', ran: [] })
        await writeFile(join(folder, 'scenes', 'poster.ts'), poster('#0000ff'))
        // The poster is not a file of the film, so the movie stays.
        expect(batch()).toMatchObject({ result: 'current', ran: ['poster'] })
        expect(await color()).toEqual([0, 0, 255])
        expect((await readdir(folder)).filter((name) => name.startsWith('.'))).toEqual([])
        // A poster can be a film of its own, and a file with no poster is an error that says what to write.
        await writeFile(join(folder, 'scenes', 'poster.ts'), "import { film, rect } from 'vizmatic/stage'\nexport default film({ poster: 0 }, (s) => { s.add(rect(1920, 1080, { fill: '#00ff00', stroke: null })); s.wait(1) })\n")
        const made = cli(['narrated', 'poster', 'videos/first', '--width', '320'], directory)
        expect(made.status, made.stderr).toBe(0)
        expect(await color()).toEqual([0, 255, 0])
        await writeFile(join(folder, 'scenes', 'poster.ts'), 'export const card = 1\n')
        expect(cli(['narrated', 'poster', 'videos/first'], directory).stderr).toContain('scenes/poster.ts draws no poster. Export a function from it')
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
