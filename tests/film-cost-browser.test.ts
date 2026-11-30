import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { filmCost } from '../src/film-cost'
import { compileFilm, dynamic, film, rect, shader, type ShaderOptions } from '../src/stage'
import { gpuPicturesOf } from '../src/stage/frame-cost'
import { GpuPictures } from '../src/stage/gpu-pictures'

describe.runIf(process.env.VIZMATIC_BROWSER_TESTS === '1')('the cost of a shader in a browser', () => {
    beforeAll(() => { vi.stubEnv('VIZMATIC_BROWSER_EXECUTABLE_PATH', process.env.VIZMATIC_BROWSER_EXECUTABLE_PATH ?? chromium.executablePath()) })
    afterAll(() => { vi.unstubAllEnvs() })

    const compiled = (options: ShaderOptions) => compileFilm(film({ width: 320, height: 180, fps: 30, bloom: 0, background: '#000000' }, (s) => {
        s.add(shader(options))
        s.wait(3)
    }))
    /** Noise in the left half, and one color in the right half. */
    const half = 'vec3 paint(vec2 at) { float v = fract(time); for (int i = 0; i < 64; i++) v = fract(sin(v * 12.9898 + at.x * 0.001) * 3.7); return at.x < 0.0 ? vec3(random(3) + 0.0001 * v) : vec3(0.5 + 0.0001 * v); }'

    it('says the time of the GPU, the samples that were drawn, and the compile of the first frame alone', async () => {
        const cost = await filmCost(await compiled({ name: 'grainy', samples: 16, glsl: half }), { every: 1, ffmpegPath: '/missing/ffmpeg' })
        expect(cost.moments).toHaveLength(3)
        expect(cost.device).toBeTruthy()
        for (const one of cost.moments) {
            expect(one.gpu).toBeGreaterThan(0)
            expect(one.still).toBe(false)
            expect(one.pictures).toMatchObject([{ name: 'grainy', width: 320, height: 180, of: 16, most: 16, share: 1 }])
            // The right half has the fewest samples, and the left one has all of them.
            expect(one.pictures[0]!.samples).toBeGreaterThan(8)
            expect(one.pictures[0]!.samples).toBeLessThan(12.5)
        }
        // The program is compiled for the first moment of the film.
        const inTime = [...cost.moments].sort((a, b) => a.time - b.time)
        expect(inTime[0]!.compile).toBeGreaterThan(0)
        expect(inTime[1]!.compile).toBe(0)
        expect(inTime[2]!.compile).toBe(0)
        expect(cost.render!.start).toBeGreaterThanOrEqual(inTime[0]!.compile)
    }, 120_000)

    it('counts a picture at rest behind a mark that moves one time', async () => {
        const made = await compileFilm(film({ width: 320, height: 180, fps: 30, bloom: 0, background: '#000000' }, (s) => {
            s.add(shader({ name: 'rock', samples: 16, glsl: half.replace('fract(time)', '0.5') }))
            s.add(dynamic((time) => rect(20 + 20 * time, 20, { fill: '#ff8800' })))
            s.wait(3)
        }))
        const cost = await filmCost(made, { every: 1, ffmpegPath: '/missing/ffmpeg' }), inTime = [...cost.moments].sort((a, b) => a.time - b.time)
        for (const one of inTime) expect(one).toMatchObject({ gpu: 0, still: false, pictures: [{ name: 'rock', rests: true }] })
        // It is drawn at the first moment of the film, and it is there for the others.
        expect(inTime[0]!.once).toBeGreaterThan(0)
        expect(inTime.slice(1).map(({ once }) => once)).toEqual([0, 0])
        expect(cost.render!.start).toBeGreaterThanOrEqual(inTime[0]!.once)
    }, 120_000)

    it('draws the same bytes with and without the question, and forgets the question', async () => {
        const made = await compiled({ name: 'grainy', samples: 16, glsl: half }), picture = gpuPicturesOf(made.frame(1).ops)[0]!
        const held = new GpuPictures()
        try {
            const page = (await held.page())!, shot = { width: 320, height: 180, matrix: [1, 0, 0, 1, 160, 90] as const, quality: 'film' as const }, asked: unknown[] = []
            const plain = await page.picture({ picture, shot: { ...shot, matrix: [...shot.matrix] } })
            page.onCost = (cost) => { asked.push(cost) }
            const timed = await page.picture({ picture, shot: { ...shot, matrix: [...shot.matrix] } })
            page.onCost = undefined
            const after = await page.picture({ picture, shot: { ...shot, matrix: [...shot.matrix] } })
            expect(Buffer.from(timed).equals(Buffer.from(plain))).toBe(true)
            expect(Buffer.from(after).equals(Buffer.from(plain))).toBe(true)
            expect(asked).toHaveLength(1)
            expect(asked[0]).toMatchObject({ picture, pictures: [{ name: "shader 'grainy'", painter: 'shader', of: 16 }] })
        } finally {
            await held.close()
        }
    }, 120_000)
})
