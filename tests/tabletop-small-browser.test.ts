import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { compileFilm, film, flatOps, type Stage } from '../src/stage'
import { GpuPictures } from '../src/stage/gpu-pictures'
import { tabletop, type Tabletop, type TabletopOptions, type TableThing } from '../src/tabletop'

/** Small pictures of one program, so that a machine with no GPU draws them. */
describe.runIf(process.env.VIZMATIC_BROWSER_TESTS === '1')('a small picture of a tabletop in a browser', () => {
    const pictures = new GpuPictures()
    beforeAll(() => { vi.stubEnv('VIZMATIC_BROWSER_EXECUTABLE_PATH', process.env.VIZMATIC_BROWSER_EXECUTABLE_PATH ?? chromium.executablePath()) })
    afterAll(async () => {
        await pictures.close()
        vi.unstubAllEnvs()
    })
    async function drawn(options: TabletopOptions, { time = 1, width = 192, fps = 30 } = {}) {
        let table: Tabletop
        const made = await compileFilm(film({ fps, bloom: 0 }, (s: Stage) => { table = tabletop(s, { view: 'solid', sway: 0, depth: 0, samples: 2, ...options }); s.wait(3) }))
        const op = flatOps((await pictures.frame(made.frame(time), width, 'live')).ops).find((one) => one.kind === 'image')
        return { table: table!, pixels: op?.kind === 'image' ? op.image.pixels! : null }
    }
    const B: TableThing = { kind: 'block', text: 'cat', num: '3797', y: 120 }

    it('has the room behind it, also in a small picture', async () => {
        // The steps of a ray that goes far come to an end. That is no hit: the wall has the light of the window, and it is not flat.
        const { width, height, data } = (await drawn({ things: [B] }, { width: 128 })).pixels!, parts = [0, 0, 0, 0]
        for (let y = 0; y < height * 0.25; y++) for (let x = 0; x < width; x++) {
            const o = (y * width + x) * 4
            parts[Math.floor(x / width * 4)]! += (data[o]! + data[o + 1]! + data[o + 2]!) / 3 / (height * 0.25) / (width / 4)
        }
        expect(parts[1]! - parts[3]!).toBeGreaterThan(40)
    }, 240_000)

    it('draws texts with spaces, texts that are typed, and a part of a film', async () => {
        const text = 'the quick brown fox jumps over the lazy dog'
        for (const things of [[{ ...B, text: ' cat ' }], [{ kind: 'counter', value: 3, unit: ' ms' }]] as TableThing[][]) expect((await drawn({ things })).pixels).not.toBeNull()
        for (const time of [1.004, 2.117]) expect((await drawn({ things: (t) => [{ kind: 'label', id: 'w', text: text.slice(0, Math.max(1, Math.floor((t - 1) * 45))) }] }, { time, fps: 60 })).pixels).not.toBeNull()
        const part: TabletopOptions = { pictures: [{ things: [{ kind: 'heading', text: 'One' }] }, { at: 1, by: 'cut', things: [{ kind: 'heading', text: 'Two' }] }], on: 1, off: 2 }
        for (const time of [1, 1.99]) expect((await drawn(part, { time })).pixels).not.toBeNull()
        for (const time of [0.9, 2.1]) expect((await drawn(part, { time })).pixels).toBeNull()
    }, 240_000)

    it('draws a pointer at the part that it points at', async () => {
        const tower: TableThing[] = [{ kind: 'tower', id: 'stack', x: 200, y: 60, w: 600, levels: ['a', 'b', 'c', 'd'] }, { kind: 'plate', id: 'p', text: '1', x: -700, y: 200 }], camera = { shot: 'low', of: 'stack' } as const
        const { pixels: without } = await drawn({ things: tower, camera }, { width: 320 }), { pixels: with_, table } = await drawn({ things: [...tower, { kind: 'arrow', id: 'up', from: 'p', to: 'stack.3', width: 16 }], camera }, { width: 320 }), { width, height } = with_!
        let right = 0, high = height
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const o = (y * width + x) * 4; if (Math.abs(with_!.data[o + 1]! - without!.data[o + 1]!) > 40) { right = Math.max(right, x); high = Math.min(high, y) } }
        const tip = table.box('up', 1)!, k = 1920 / width
        expect(Math.abs(right * k - 960 - (tip.x + tip.w / 2))).toBeLessThan(30)
        expect(Math.abs(high * k - 540 - (tip.y - tip.h / 2))).toBeLessThan(40)
    }, 240_000)

    it('finds a text with too little contrast', async () => {
        const said = async (ink: string) => {
            const { table, pixels } = await drawn({ camera: { shot: 'wide' }, things: [{ kind: 'label', text: 'can you read it', size: 70, ink }], samples: 4 }, { width: 480 })
            return (table.node.children[0]!.children[0]!.data['looks'] as { at(time: number, pixels: unknown): { message: string }[] }).at(1, pixels).map(({ message }) => message)
        }
        expect(await said('#111318')).toEqual([])
        expect(await said('#d9d4cc')).toEqual([expect.stringMatching(/"can you read it" .* has too little contrast with what is behind it, measured on the picture: \d/)])
    }, 240_000)
})
