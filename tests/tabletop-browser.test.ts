import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { compileFilm, film, flatOps, type Stage } from '../src/stage'
import { GpuPictures } from '../src/stage/gpu-pictures'
import { daylight, tabletop, type Tabletop, type TabletopOptions, type TableThing } from '../src/tabletop'

// The whole of it needs a GPU. CI has none, and runs tabletop-small-browser.test.ts.
describe.runIf(process.env.VIZMATIC_BROWSER_TESTS === '1')('a tabletop in a browser', () => {
    const pictures = new GpuPictures()
    beforeAll(() => { vi.stubEnv('VIZMATIC_BROWSER_EXECUTABLE_PATH', process.env.VIZMATIC_BROWSER_EXECUTABLE_PATH ?? chromium.executablePath()) })
    afterAll(async () => {
        await pictures.close()
        vi.unstubAllEnvs()
    })
    const WIDTH = 960
    /** The picture of a table at 1 s. */
    async function drawn(options: TabletopOptions) {
        let table: Tabletop
        const made = await compileFilm(film({ fps: 30, bloom: 0 }, (s: Stage) => { table = tabletop(s, { view: 'solid', sway: 0, depth: 0, ...options }); s.wait(2) }))
        const frame = await pictures.frame(made.frame(1), WIDTH, 'live'), op = flatOps(frame.ops).find((one) => one.kind === 'image')!
        if (op.kind !== 'image') throw new Error('no picture')
        return { table: table!, pixels: op.image.pixels!, node: table!.node }
    }
    /** A ground of one green, so that what stands on it is found by its color. */
    const green = { ...daylight, pale: false, mirror: 0, glsl: '', textures: {}, ground: { color: '#0a7a22', grain: 'plaster', rough: 1, gloss: 0 },
        film: { exposure: 0.74, vignette: 0, grain: 0, glare: 0 } } as const

    it('has the layout of the flat view, for each kind', async () => {
        const list: TableThing[] = [
            { kind: 'block', id: 'one', text: 'Token', num: '3797', x: -400, y: -200 }, { kind: 'plate', id: 'one', text: '72,600', x: 400, y: 200 },
                { kind: 'card', id: 'one', x: 300, y: -220, w: 700, h: 180 }, { kind: 'row', id: 'one', row: ['1', 'strawberry'], x: -300, y: 260 },
                { kind: 'model', id: 'one', x: -300, y: -100, w: 520, h: 260 },
            { kind: 'layer', id: 'one', w: 900, h: 130 }, { kind: 'vector', id: 'one', x: 100, y: -200, values: [1, -1, 1] },
                { kind: 'tiles', id: 'one', x: 200, n: 24, cols: 8, tone: () => 'body' }, { kind: 'card', id: 'one', stand: true, w: 500, h: 220, y: 60 },
                { kind: 'tower', id: 'one', levels: ['a', 'b', 'c'], w: 500 },
        ]
        for (const thing of list) {
            const { table, pixels } = await drawn({ place: green, light: 'open', camera: { shot: 'wide' }, things: [thing] }), { width, height, data } = pixels,
                k = width / 1920, rows = new Uint32Array(height), cols = new Uint32Array(width)
            for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const o = (y * width + x) * 4, r = data[o]!, g = data[o + 1]!,
                b = data[o + 2]!; if (g / (r + g + b + 1e-6) < 0.47) { rows[y]!++; cols[x]!++ } }
            const first = (list_: Uint32Array) => list_.findIndex((n) => n > 1),
                last = (list_: Uint32Array) => list_.length - [...list_].reverse().findIndex((n) => n > 1), box = table.box('one', 1)!,
                want = [box.x - box.w / 2 + 960, box.y - box.h / 2 + 540, box.x + box.w / 2 + 960, box.y + box.h / 2 + 540],
                have = [first(cols) / k, first(rows) / k, last(cols) / k, last(rows) / k]
            have.forEach((v, i) => expect(Math.abs(v - want[i]!), `${thing.kind} ${JSON.stringify(want)} ${JSON.stringify(have)}`).toBeLessThan(14))
        }
    }, 240_000)

    it('draws each look in each place, and each kind', async () => {
        const all: TableThing[] = [
            { kind: 'heading', step: 1, text: 'One' }, { kind: 'block', text: 'cat', num: '1', dot: true, x: -300 }, { kind: 'block', text: 'sat', num: '2', x: 0 },
                { kind: 'beam', from: 'cat', to: 'sat' }, { kind: 'store', w: 400, h: 200, x: 500 }, { kind: 'paper', w: 200, h: 150, x: 500, y: -200, lines: 4 },
                { kind: 'counter', value: 1234, unit: 'ms', x: -300, y: 260 }, { kind: 'mark', of: 'check', x: 100, y: 260 },
            { kind: 'bars', x: 500, y: 380, w: 300, h: 160, values: [{ name: 'a', value: 2 }, { name: 'b', value: 1 }] },
                { kind: 'many', x: -700, y: 200, w: 300, rows: 40, at: 2, cell: (row) => [String(row), 'a'] }, { kind: 'socket', x: 760, y: -200 }, { kind: 'ring', of: 'sat' },
        ]
        for (const [materials, place] of [['porcelain', 'daylight'], ['letterpress', 'workbench'], ['porcelain', 'nightHall'], ['letterpress', 'daylight']] as const) {
            const { pixels } = await drawn({ materials, place, things: all }),
                light = Array.from({ length: pixels.data.length / 4 }, (_, i) => 0.2126 * pixels.data[i * 4]! + 0.7152 * pixels.data[i * 4 + 1]! + 0.0722 * pixels.data[i * 4 + 2]!),
                mean = light.reduce((a, b) => a + b, 0) / light.length
            expect(mean, `${materials} in ${place}`).toBeGreaterThan(12)
            expect(mean, `${materials} in ${place}`).toBeLessThan(225)
            expect(Math.max(...light.filter((_, i) => i % 7 === 0)), `${materials} in ${place}`).toBeGreaterThan(150)
        }
    }, 240_000)

    it('gives the same pixels each time, with much on the table', async () => {
        const all: TableThing[] = [{ kind: 'heading', step: 1, text: 'One' },
            { kind: 'table', x: -400, y: 60, rows: [['1', 'a'], ['2', 'b'], ['3', 'c']], find: 1, found: 1 }, { kind: 'block', text: 'cat', num: '1', x: 300 },
            { kind: 'block', text: 'sat', num: '2', x: 560 }, { kind: 'beam', from: 'cat', to: 'sat' },
            { kind: 'vector', x: 400, y: 200, values: [0.8, -0.3, 0.1], digits: 1 }]
        for (const [materials, place] of [['porcelain', 'daylight'], ['letterpress', 'workbench'], ['porcelain', 'nightHall']] as const) {
            const [first, second] = [await drawn({ materials, place, things: all, depth: 1 }), await drawn({ materials, place, things: all, depth: 1 })]
            expect(Buffer.compare(Buffer.from(first.pixels.data.buffer), Buffer.from(second.pixels.data.buffer)), `${materials} in ${place}`).toBe(0)
        }
    }, 240_000)

    it('finds a text with too little contrast on its picture', async () => {
        const said = async (color: `#${string}`) => {
            const { node, pixels } = await drawn({ camera: { shot: 'wide' }, things: [{ kind: 'label', text: 'can you read it', size: 56, ink: color }] }),
                picture = node.children[0]!.children[0]!, look = picture.data['looks'] as { at(time: number, pixels: unknown): { message: string }[] }
            return look.at(1, pixels).map(({ message }) => message)
        }
        expect(await said('#111318')).toEqual([])
        expect(await said('#d9d4cc')).toEqual([expect.stringMatching(/"can you read it" .* has too little contrast with what is behind it, measured on the picture: \d/)])
    }, 120_000)
})
