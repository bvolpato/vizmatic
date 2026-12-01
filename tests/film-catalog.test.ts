import { spawnSync } from 'child_process'
import { existsSync } from 'fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { buildCatalog, catalogJson, missingExports, type CatalogBuild } from '../scripts/catalog/build'
import { catalogProblems, coverageOf, readCoverage, staleFile } from '../scripts/catalog/check'
import { compileExample } from '../scripts/catalog/draw'
import { readExample } from '../scripts/catalog/examples'
import { readComment } from '../scripts/catalog/params'
import { readMoods, readSounds } from '../scripts/catalog/sounds'
import { runCatalogCommand } from '../src/catalog-cli'
import { CatalogSearch, stem, strongHits } from '../src/catalog/search'
import type { CatalogEntry } from '../src/catalog/types'
import { ENGINE_EXPORTS, FILM_RECORDS } from '../src/stage/catalog'
import { framesToJob, RasterPool } from '../src/stage/raster'

let build: CatalogBuild
let search: CatalogSearch<CatalogEntry>
const top = (words: string, options = {}) => search.search(words, { limit: 3, ...options }).map(({ entry }) => entry.id)

const folders: string[] = []
async function newFolder(): Promise<string> {
    const folder = await mkdtemp(join(tmpdir(), 'vizmatic-film-catalog-'))
    folders.push(folder)
    return folder
}

afterAll(() => Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true }))))

beforeAll(async () => {
    build = await buildCatalog()
    search = new CatalogSearch(build.catalog.entries)
}, 60_000)

describe('the search of the catalog', () => {
    it.each([
        ['show a queue that fills up', 'requestQueue'],
        ['a person who walks', 'walk3d'],
        ['night sky', 'sky'],
        ['typewriter sound', 'sound/typewriter'],
        ['storm sea at night', 'glsl/waves'],
        ['a server rack in a data center', 'prop3d.serverRack'],
        ['confidence interval around a forecast', 'band'],
        ['zoom the camera into one part', 'focusOn'],
        ['an equation that changes step by step', 'morphMatching'],
        ['sad music at the end', 'music/heart'],
        ['two columns with no pixel numbers', 'sceneArea'],
        ['an old letter that a pen writes', 'handwriting'],
        ['lamp that swings in a dark room', 'prop3d.lamp'],
        ['cut to another picture as an editor does', 'shots'],
        ['a crowd of people who talk', 'sound/crowd'],
        ['softmax probabilities that change with the temperature', 'barChart'],
        ['packets that get lost on the network', 'connector'],
        ['database', 'pictogram'],
        ['clock', 'pictogram'],
        ['people in an audience', 'figure3d'],
        ['before and after', 'crossfade'],
        ['chart of percentages', 'donut'],
        ['percentages', 'pie'],
        ['countdown from ten', 'counter'],
        ['a heart that beats', 'breathe'],
        ['dashed line', 'line'],
        ['progress ring', 'arc'],
        ['fade to black', 'fadeOut'],
        ['water', 'glsl/waves'],
        ['timeline of events', 'dateLine'],
        ['truck', 'pictogram'],
        ['text that types itself', 'typewriter'],
        ['sound of a heavy door', 'sound/door-close'],
    ])('finds what "%s" asks for in the first three hits', (words, id) => {
        expect(top(words)).toContain(id)
    })

    it('finds a name in any spelling, and forgives a wrong letter', () => {
        for (const words of ['barChart', 'barchart', 'bar chart', 'BARCHART', 'bar chrat']) expect(top(words)[0], words).toBe('barChart')
        expect(top('confeti')[0]).toBe('particles/confetti')
        expect(stem('walking')).toBe(stem('walks'))
    })

    it('finds an export and a state by the entry that is about it', () => {
        expect(top('overshoot')[0]).toBe('smooth')
        expect(top('TABLE_STATES')[0]).toBe('table')
    })

    it('keeps to a kind and to a tag, and gives the same order each time', () => {
        expect(search.search('rain', { kind: 'sound' }).every(({ entry }) => entry.kind === 'sound')).toBe(true)
        expect(search.search('', { tag: 'computing' }).map(({ entry }) => entry.id)).toContain('prop3d.gpu')
        const again = new CatalogSearch(build.catalog.entries)
        for (const words of ['light', 'a line of people', 'grow']) expect(again.search(words).map(({ entry }) => entry.id)).toEqual(search.search(words).map(({ entry }) => entry.id))
    })

    it('knows other words for a word', () => {
        // Only the list of other words leads from these to an entry.
        for (const [words, id] of [['heaven', 'sky'], ['percentage ratio', 'pie'], ['handshake', 'lanes']] as const) expect(top(words), words).toContain(id)
    })

    it('leaves out what fits much less, and never hides the first four', () => {
        const hits = search.search('a person who walks'), shown = strongHits(hits)
        expect(shown.length).toBeLessThan(hits.length / 4)
        const entry = build.catalog.entries[0]!, weak = [10, 1, 1, 1, 1, 6].map((strength) => ({ entry, strength, score: strength }))
        expect(strongHits(weak).map(({ strength }) => strength)).toEqual([10, 1, 1, 1, 6])
        // A name that is the search itself gets a bonus, and the bonus hides nothing.
        const clock = search.search('clock'), best = clock[0]!
        expect(best.score).toBeGreaterThan(best.strength)
        expect(strongHits(clock).map(({ entry }) => entry.id)).toEqual(expect.arrayContaining(['sound/clock', 'pictogram']))
    })

    it('puts a picture before a sound, unless the search asks for a sound', () => {
        expect(top('water')[0]).toBe('glsl/waves')
        expect(top('sound of water')[0]).toMatch(/^sound\//)
        expect(top('music for a sad ending')[0]).toMatch(/^music\//)
    })

    it('answers a wrong id with the nearest ones, and nonsense with nothing', () => {
        expect(search.nearest('barchrt')).toContain('barChart')
        expect(search.nearest('prop3d.labtop')[0]).toBe('prop3d.laptop')
        for (const words of ['zzzz qqqq', '日本', 'ü', '!?', 'brain']) expect(search.search(words), words).toEqual([])
        expect(search.search('').length).toBe(build.catalog.count)
    })
})

describe('the index', () => {
    it('reads a default and a range from a comment, and leaves the rest', () => {
        expect(readComment('How dark the shadow is, from 0 to 1. Defaults to 0.65.')).toEqual({ default: '0.65', range: '0 to 1', about: 'How dark the shadow is, from 0 to 1.' })
        expect(readComment('Set the words in italic. On by default.')).toEqual({ default: 'true', about: 'Set the words in italic.' })
        expect(readComment('')).toEqual({})
    })

    it('takes the parameters from the types', () => {
        const entry = (id: string) => build.catalog.entries.find((one) => one.id === id)!
        expect(entry('quote').params.find(({ name }) => name === 'size')).toMatchObject({ type: 'number', default: '32' })
        expect(entry('quote').params[0]).toMatchObject({ name: 'words', argument: true, required: true })
        expect(entry('material').params[0]!.type).toContain("'brick' | 'concrete'")
        expect(entry('fadeIn').sets).toEqual(['AnimOptions'])
        expect(build.catalog.paramSets['ShapeStyle']!.map(({ name }) => name)).toEqual(expect.arrayContaining(['fill', 'stroke', 'width']))
        expect(entry('prop3d.die').params.map(({ name }) => name)).toContain('roll')
    })

    it('links an entry to the section whose heading names it, or that its record names', () => {
        const guide = (id: string) => build.catalog.entries.find((one) => one.id === id)!.guide
        for (const [id, link] of [['requestQueue', 'docs/objects.html#request-queues'], ['boundary', 'docs/objects.html#boundaries'], ['lagged', 'docs/animations.html#par-seq-and-lagged'], ['morph', 'docs/animations.html#morph'], ['tokens', 'docs/objects.html#token-strips'], ['sceneKit', 'docs/narrated-films.html#the-kit'], ['row', 'docs/layout.html#the-pieces']] as const) expect(guide(id), id).toBe(link)
        // A page that only uses one of these says nothing about it.
        for (const id of ['arc', 'float', 'spin', 'typewriter', 'orbit', 'focusOn', 'film']) expect(guide(id), id).toBe('')
    })

    it('has ids that differ by more than their large letters, and that a file can have as its name', () => {
        const ids = build.catalog.entries.map(({ id }) => id.toLowerCase())
        expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([])
        expect(ids.filter((id) => !/^[a-z0-9]+(?:[/.][a-z0-9-]+)?$/.test(id))).toEqual([])
    })

    it('says what a frame costs where it costs more than an empty one, and on which machine', () => {
        const priced = build.catalog.entries.filter(({ cost }) => cost)
        expect(priced.length).toBeGreaterThan(40)
        for (const { id, cost } of priced) {
            expect(cost!.seconds, id).toBeGreaterThan(0)
            expect(['cpu', 'gpu']).toContain(cost!.by)
            expect(cost!.on.length, id).toBeGreaterThan(3)
        }
        expect(new Set(priced.map(({ cost }) => cost!.by))).toEqual(new Set(['cpu', 'gpu']))
        // A dot costs what an empty frame costs, so it has no number.
        expect(build.catalog.entries.find(({ id }) => id === 'dot')!.cost).toBeNull()
    })

    it('has each sound and each mood of the tools', async () => {
        const ids = new Set(build.catalog.entries.map(({ id }) => id))
        const sounds = await readSounds(), source = await readFile('tools/narration/checks.py', 'utf8')
        expect(sounds.length).toBe([...source.matchAll(/^ {4}"[a-z-]+": \{"description"/gm)].length)
        for (const { name } of sounds) expect(ids.has(`sound/${name}`)).toBe(true)
        for (const { name } of await readMoods()) expect(ids.has(`music/${name}`)).toBe(true)
    })

    it('is the same bytes for the same sources', async () => {
        expect(catalogJson((await buildCatalog()).catalog)).toBe(catalogJson(build.catalog))
    }, 60_000)
})

describe('the checks', () => {
    it('finds nothing wrong here', async () => {
        expect(catalogProblems(build, await readCoverage())).toEqual([])
    })

    it('names an export with no entry', () => {
        const values = [...FILM_RECORDS.map(({ name }) => name), 'tangentLine', 'newThing']
        expect(missingExports(values, FILM_RECORDS, ENGINE_EXPORTS)).toEqual(['newThing'])
        // A state list that no record covers is missing too.
        expect(missingExports(['TABLE_STATES'], FILM_RECORDS.filter(({ name }) => name !== 'table'), ENGINE_EXPORTS)).toEqual(['TABLE_STATES'])
    })

    it('says what to run when an example has changed, has no picture, or is missing', () => {
        const examples = new Map(build.examples), bar = examples.get('barChart')!
        examples.set('barChart', readExample('barChart', bar.path, `${bar.source}// changed\n`))
        expect(catalogProblems({ ...build, examples }, {}).join('\n')).toMatch(/older than their example.*barChart.*pnpm catalog:update/)

        const swapped = { ...build.previews.previews, barChart: { ...build.previews.previews['barChart']!, picture: build.previews.previews['circle']!.picture } }
        expect(catalogProblems({ ...build, previews: { ...build.previews, previews: swapped } }, {}).join('\n')).toMatch(/not the ones that were drawn.*barChart/)

        const { barChart: _gone, ...previews } = build.previews.previews
        expect(catalogProblems({ ...build, previews: { ...build.previews, previews } }, {}).join('\n')).toMatch(/no picture: barChart.*pnpm catalog:update/)

        const entries = build.catalog.entries.map((entry) => (entry.id === 'lanes' ? { ...entry, example: null } : entry))
        expect(catalogProblems({ ...build, catalog: { ...build.catalog, entries } }, {}).join('\n')).toMatch(/lanes is of the kind object and has no example.*catalog\/examples\/lanes\.ts/)
    })

    it('does not let the coverage fall', () => {
        const floor = coverageOf(build.catalog), motion = floor.motion!
        expect(catalogProblems(build, { ...floor, motion: { ...motion, previews: motion.previews + 1 } }).join('\n')).toMatch(/of the kind motion have previews.*coverage\.json/)
    })

    it('finds a built file that is not current', async () => {
        const folder = await newFolder()
        expect(await staleFile(join(folder, 'catalog.json'), build.catalog, 'pnpm build')).toMatch(/does not exist\. Run pnpm build/)
        expect(await staleFile('package.json', build.catalog, 'pnpm build')).toMatch(/is not current\. Run pnpm build/)
    })
})

describe('the examples', () => {
    it('reads the time of the still from the first line, and leaves the line out', () => {
        expect(readExample('a', 'a.ts', '// still: 1.5\nimport x\n')).toMatchObject({ still: 1.5, source: 'import x\n' })
        expect(readExample('a', 'a.ts', 'import x\n')).toMatchObject({ still: null, source: 'import x\n' })
    })

    it.each(['barChart', 'sceneArea', 'particles/snow', 'morph', 'look/paper'])('draws %s', async (id) => {
        const { film, time } = await compileExample(build.examples.get(id)!), pool = new RasterPool(1)
        try {
            const pixels = await pool.run(framesToJob([film.frame(time)], 160, () => [11, 12, 16], 90, false))
            expect(new Set(Array.from({ length: 160 * 90 }, (_, i) => pixels.slice(i * 4, i * 4 + 3).join())).size).toBeGreaterThan(8)
        } finally {
            await pool.close()
        }
    })
})

describe('vizmatic catalog', () => {
    const built = resolve('dist/cli.js'), useBuilt = process.env['VIZMATIC_TEST_USE_EXISTING_BUILD'] === '1' && existsSync(built)
    const cli = (args: string[], cwd = process.cwd()) => {
        const env: NodeJS.ProcessEnv = { ...process.env, VIZMATIC_DISABLE_NETWORK: '1' }
        for (const key of Object.keys(env)) if (key.startsWith('TSX_') || key.startsWith('VITEST')) delete env[key]
        const own = useBuilt ? [built] : ['--import', `file://${resolve('node_modules/tsx/dist/loader.mjs')}`, resolve('src/cli.ts')]
        return spawnSync(process.execPath, [...own, 'catalog', ...args], { cwd, encoding: 'utf8', env, maxBuffer: 32 * 1024 * 1024 })
    }

    it('prints a short table, and a line for each hit', () => {
        const table = cli([])
        expect(table.status, table.stderr).toBe(0)
        expect(table.stdout.trimEnd().split('\n').length).toBeLessThan(60)
        const hits = cli(['search', 'a', 'person', 'who', 'walks']).stdout.trimEnd().split('\n')
        expect(hits[0]).toMatch(/^walk3d\s+person\s+A walk of a person/)
        expect(hits.length).toBeLessThanOrEqual(8)
        const json = JSON.parse(cli(['search', 'rain', '--kind', 'sounds', '--limit', '2', '--json']).stdout)
        expect(json).toMatchObject({ schemaVersion: 1, query: 'rain', hits: [{ id: 'sound/rain', kind: 'sound', hasExample: false }, {}] })
        expect(json.hits).toHaveLength(2)
    }, 60_000)

    it('shows one entry with its parameters and its example', () => {
        const shown = cli(['show', 'barChart']).stdout
        for (const part of ["import { barChart } from 'vizmatic/stage'", 'labelSize?', 'Notes:', 'Guide: https://', 'export default film(']) expect(shown).toContain(part)
        const json = JSON.parse(cli(['show', 'circle', '--json']).stdout)
        expect(json.entry).toMatchObject({ id: 'circle', sets: ['ShapeStyle'] })
        expect(json.paramSets.ShapeStyle.length).toBeGreaterThan(4)
        // The options that many entries share have their types and defaults too.
        expect(cli(['show', 'circle']).stdout).toMatch(/Options of ShapeStyle:[\s\S]*width\?\s+number\s+\(default 3\)/)
        // An export that another entry is about leads to that entry.
        expect(cli(['show', 'overshoot']).stdout).toMatch(/^smooth /)
    }, 60_000)

    it('writes the example, and draws it', async () => {
        const folder = await newFolder()
        expect(cli(['example', 'particles/snow', '--out', 'snow.ts'], folder).stdout).toContain('wrote snow.ts')
        expect(await readFile(join(folder, 'snow.ts'), 'utf8')).toBe(build.catalog.entries.find(({ id }) => id === 'particles/snow')!.example)
        const again = cli(['example', 'particles/snow', '--out', 'snow.ts'], folder)
        expect(again.status).toBe(1)
        expect(again.stderr).toContain('is there already')
        const still = cli(['still', 'legend', '--out', 'stills', '--width', '320'], folder)
        expect(still.status, still.stderr).toBe(0)
        const png = await readFile(join(folder, 'stills', 'legend.png'))
        expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([320, 180])
    }, 60_000)

    it('draws the pictures of an example in a folder of their own, and goes on after a run that could not', async () => {
        const folder = await newFolder(), asked: string[][] = [], said = vi.spyOn(console, 'log').mockImplementation(() => {}), file = join(folder, 'the lake.ts')
        let names: string[] | null = null
        const drawer = { film: async () => {}, frame: async () => {}, plates: async (...args: string[]) => { asked.push(args); if (!names) throw new Error('no browser'); return names } }, make = (id: string, out = file) => runCatalogCommand(['example', id, '--out', out], drawer)
        try {
            await make('circle', join(folder, 'circle.ts'))
            expect(asked).toEqual([])
            await expect(make('farWorld')).rejects.toThrow('no browser')
            const text = await readFile(file, 'utf8')
            expect(text).toContain("new URL('./the-lake-plates/', import.meta.url)")
            expect(text).not.toContain('./plates/')
            // The next run draws what is missing. When all is there, the file is taken.
            names = ['the-lake-plates/sky-dawn.png']
            await make('farWorld')
            expect(said.mock.calls.some(([line]) => /^drew .*the-lake-plates\/sky-dawn\.png$/.test(String(line).replaceAll('\\', '/')))).toBe(true)
            names = []
            await expect(make('farWorld')).rejects.toThrow('the lake.ts is there already')
            expect(asked).toEqual(Array.from({ length: 3 }, () => [file, 'the-lake-plates']))
            // A film that an author has changed, and the pictures of another film, stay.
            await writeFile(file, `${text}// Mine.\n`)
            await expect(make('farWorld')).rejects.toThrow('the lake.ts is there already')
            await mkdir(join(folder, 'pond-plates'))
            await expect(make('farWorld', join(folder, 'pond.mjs'))).rejects.toThrow('pond-plates is there already. Give --out another name')
            expect(existsSync(join(folder, 'pond.mjs'))).toBe(false)
            expect(asked).toHaveLength(3)
            await runCatalogCommand(['still', 'farWorld', '--out', join(folder, 'stills')], drawer)
            expect(asked[3]![1]).toBe('plates')
        } finally { said.mockRestore() }
    })

    it('stops on a mistake with what to do', () => {
        expect(cli(['show', 'barchrt']).stderr).toMatch(/no entry "barchrt".*nearest are: .*barChart/)
        expect(cli(['serch', 'rain']).stderr).toContain('vizmatic catalog search "serch rain"')
        expect(cli(['search', 'rain', '--kind', 'weather']).stderr).toContain('--kind is one of object, chart')
        expect(cli(['search', 'rain', '--limit', '0']).stderr).toContain('--limit must be a whole number over 0')
        expect(cli(['example', 'sound/rain']).stderr).toContain('vizmatic sounds render rain --out rain.wav')
        expect(cli(['show', 'barChart', '--kind', 'chart']).stderr).toContain('Unknown option --kind')
    }, 60_000)
})
