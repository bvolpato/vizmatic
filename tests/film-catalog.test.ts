import { spawnSync } from 'child_process'
import { existsSync } from 'fs'
import { mkdtemp, readFile, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildCatalog, catalogJson, missingExports, type CatalogBuild } from '../scripts/catalog/build'
import { catalogProblems, coverageOf, readCoverage, staleFile } from '../scripts/catalog/check'
import { compileExample } from '../scripts/catalog/draw'
import { readExample } from '../scripts/catalog/examples'
import { readComment } from '../scripts/catalog/params'
import { readMoods, readSounds } from '../scripts/catalog/sounds'
import { CatalogSearch, stem } from '../src/catalog/search'
import type { CatalogEntry } from '../src/catalog/types'
import { FILM_RECORDS } from '../src/stage/catalog'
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

    it('answers a wrong id with the nearest ones, and nonsense with nothing', () => {
        expect(search.nearest('barchrt')).toContain('barChart')
        expect(search.nearest('prop3d.labtop')[0]).toBe('prop3d.laptop')
        expect(search.search('zzzz qqqq')).toEqual([])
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
        expect(missingExports(values)).toEqual(['newThing'])
        // A state list that no record covers is missing too.
        expect(missingExports(['TABLE_STATES'], FILM_RECORDS.filter(({ name }) => name !== 'table'))).toEqual(['TABLE_STATES'])
    })

    it('says what to run when an example has changed, has no picture, or is missing', () => {
        const examples = new Map(build.examples), bar = examples.get('barChart')!
        examples.set('barChart', readExample('barChart', bar.path, `${bar.source}// changed\n`))
        expect(catalogProblems({ ...build, examples }, {}).join('\n')).toMatch(/older than their example.*barChart.*pnpm catalog:update/)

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
        expect(json).toMatchObject({ schemaVersion: 1, query: 'rain', hits: [{ id: 'sound/rain', kind: 'sound' }, {}] })
        expect(json.hits).toHaveLength(2)
    }, 60_000)

    it('shows one entry with its parameters and its example', () => {
        const shown = cli(['show', 'barChart']).stdout
        for (const part of ["import { barChart } from 'vizmatic/stage'", 'labelSize?', 'Notes:', 'Guide: https://', 'export default film(']) expect(shown).toContain(part)
        const json = JSON.parse(cli(['show', 'circle', '--json']).stdout)
        expect(json.entry).toMatchObject({ id: 'circle', sets: ['ShapeStyle'] })
        expect(json.paramSets.ShapeStyle.length).toBeGreaterThan(4)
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

    it('stops on a mistake with what to do', () => {
        expect(cli(['show', 'barchrt']).stderr).toMatch(/no entry "barchrt".*nearest are: .*barChart/)
        expect(cli(['serch', 'rain']).stderr).toContain('vizmatic catalog search "serch rain"')
        expect(cli(['search', 'rain', '--kind', 'weather']).stderr).toContain('--kind is one of object, chart')
        expect(cli(['search', 'rain', '--limit', '0']).stderr).toContain('--limit must be a whole number over 0')
        expect(cli(['example', 'sound/rain']).stderr).toContain('vizmatic sounds render rain --out rain.wav')
        expect(cli(['show', 'barChart', '--kind', 'chart']).stderr).toContain('Unknown option --kind')
    }, 60_000)
})
