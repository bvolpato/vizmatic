import { describe, expect, it } from 'vitest'
import { checkFilmFile } from '../src/film-cli'
import { alike, darkSide, flatFindings, pictureReport, quiet, repeatFindings, smallPicture, stillFindings } from '../src/picture-report'
import { circle, compileFilm, film, linearGradient, rect, shader, shots, to, type Stage } from '../src/stage'

/** A small picture from a function of its places, each from 0 to 1. */
const picture = (time: number, light: (x: number, y: number) => number) => {
    const bytes = new Uint8Array(96 * 54 * 4)
    for (let i = 0; i < 96 * 54; i++) bytes.fill(Math.round(255 * light((i % 96) / 96, Math.floor(i / 96) / 54)), i * 4, i * 4 + 3)
    return smallPicture(time, 96, 54, bytes)
}
const row = (count: number, light: (k: number) => (x: number, y: number) => number) => Array.from({ length: count }, (_, k) => picture(k / 2, light(k)))
const speaks = (...parts: [number, number][]) => ({ captions: parts.map(([t0, t1]) => ({ t0, t1, text: 'words' })) })
const clock = (time: number) => time.toFixed(1)

describe('a picture that stays the same while the voice speaks', () => {
    const still = row(20, () => (x) => x)

    it('is reported when it lasts longer than the limit, and not in silence', () => {
        expect(stillFindings(speaks([0, 10]), still, 4)).toMatchObject([{ code: 'film.still_picture', time: 0, until: 9.5, message: expect.stringContaining('The voice speaks for 9.5 s, and the picture stays the same') }])
        // Only the part with the voice counts. A breath does not end it.
        expect(stillFindings(speaks([0, 3], [3.8, 6]), still, 4)).toMatchObject([{ time: 0, until: 6 }])
        expect(stillFindings(speaks([0, 3], [5, 8]), still, 4)).toEqual([])
        expect(stillFindings(speaks(), still, 4)).toEqual([])
        expect(stillFindings(speaks([0, 10]), still, 10)).toEqual([])
    })

    it('is not a picture in which a small thing moves, or that moves slowly', () => {
        const spot = (size: number) => row(20, (k) => (x, y) => (Math.abs(x - 0.1 - 0.04 * k) < size && Math.abs(y - 0.5) < size ? 1 : 0.2))
        expect(stillFindings(speaks([0, 10]), spot(0.04), 4)).toEqual([])
        // A change that is smaller than the size is none, and neither is a shimmer of some percent.
        expect(stillFindings(speaks([0, 10]), spot(0.006), 4)).toHaveLength(1)
        expect(stillFindings(speaks([0, 10]), row(20, (k) => (x) => x * 0.8 + 0.03 * (k % 2)), 4)).toHaveLength(1)
        // Each step is small, and they add up.
        expect(stillFindings(speaks([0, 10]), row(20, (k) => (x) => x * 0.5 + 0.02 * k), 4)).toEqual([])
    })

    it('is reported for each part of the voice', () => {
        expect(stillFindings(speaks([0, 6], [10, 18]), row(40, () => (x) => x), 4)).toMatchObject([{ time: 0, until: 6 }, { time: 10, until: 18 }])
    })

    it('ends where the picture changes, and the next one can be still too', () => {
        expect(stillFindings(speaks([0, 20]), row(40, (k) => (x) => (k < 12 ? x : k < 16 ? x * (k - 12) / 4 : 1 - x)), 4)).toMatchObject([{ time: 0, until: 5.5 }, { time: 8, until: 19.5 }])
    })
})

describe('a film with no dark side', () => {
    it('has a twentieth of the picture that is not dark in more than a third of its time', () => {
        expect(darkSide(picture(0, (x) => x))).toBeCloseTo(0.05, 1)
        const some = (share: number) => row(30, (k) => (x) => (k < share * 30 ? 0.5 + x / 2 : x))
        expect(flatFindings(some(0.5), clock)).toMatchObject([{ code: 'film.flat_light', time: 0, until: 7, message: expect.stringMatching(/^50% of the film has no dark side: .* The longest part is from 0\.0 to 7\.0\./) }])
        expect(flatFindings(some(0.3), clock)).toEqual([])
        // A title of a second has no light of its own.
        expect(flatFindings(row(3, () => () => 0.9), clock)).toEqual([])
        expect(flatFindings(row(4, () => () => 0.9), clock)).toHaveLength(1)
        // One dark thing that is large enough is a dark side.
        expect(flatFindings(row(30, () => (x, y) => (x < 0.25 && y < 0.25 ? 0.1 : 0.9)), clock)).toEqual([])
    })
})

describe('shots with nearly the same picture', () => {
    const hill = (at: number) => (x: number, y: number) => (Math.hypot(x - at, y - 0.5) < 0.2 ? 0.9 : 0.2 + 0.2 * y)

    it('are alike when the light is at the same places', () => {
        expect(alike(picture(0, hill(0.4)), picture(0, hill(0.41)))).toBe(true)
        expect(alike(picture(0, hill(0.2)), picture(0, hill(0.8)))).toBe(false)
        // The same places in another light, and two pictures with nothing in them.
        expect(alike(picture(0, hill(0.4)), picture(0, (x, y) => 0.4 * hill(0.4)(x, y)))).toBe(false)
        for (const flat of [() => 0.3, (x: number) => (x < 0.5 ? 0.3 : 0.304)]) expect(alike(picture(0, flat), picture(0, flat))).toBe(false)
        // Pale marks at other places: the colors are near, and the pictures are not.
        const pale = (at: number) => (x: number, y: number) => 0.8 + 0.1 * hill(at)(x, y)
        expect([alike(picture(0, pale(0.2)), picture(0, pale(0.8))), alike(picture(0, pale(0.2)), picture(0, pale(0.2)))]).toEqual([false, true])
    })

    it('are reported when more than three are alike', () => {
        const run = (places: number[]) => repeatFindings(places.map((_, k) => ({ from: k * 4, ...(k === 0 ? { name: 'the hill' } : {}) })), places.map((at, k) => picture(k * 4 + 2, hill(at))), clock)
        expect(run([0.3, 0.8, 0.3, 0.31, 0.5, 0.3])).toMatchObject([{ code: 'film.same_shots', time: 2, until: 22, message: expect.stringMatching(/^4 shots have nearly the same picture: 0\.0 "the hill", 8\.0, 12\.0, 20\.0\. 3 may\./) }])
        expect(run([0.3, 0.8, 0.3, 0.31, 0.5])).toEqual([])
    })
})

describe('the picture report of a film', () => {
    const full = (fill: string) => rect(1920, 1080, { fill, stroke: null })
    const options = { width: 1920, height: 1080, fps: 10, bloom: 0, background: '#f4f4f4' }

    it('draws the film small, and reports what it sees', async () => {
        const scene = (s: Stage) => {
            const ball = circle(160, { fill: '#b0c4d8', stroke: null })
            s.add(ball)
            s.caption('the ball stays where it is', 6)
            s.wait(6)
            s.play(to(ball, (node) => node.shift(700, 0)), { duration: 4 })
        }
        const report = await pictureReport(await compileFilm(film(options, scene)))
        expect(report).toMatchObject([
            { code: 'film.still_picture', severity: 'warning', time: 0.25, until: 6, box: { x: 0, y: 0, width: 1920, height: 1080 } },
            { code: 'film.flat_light', severity: 'warning', message: expect.stringContaining('100% of the film has no dark side') },
        ])
        expect((await pictureReport(await compileFilm(film(options, scene)), { stillSeconds: 0 })).map(({ code }) => code)).toEqual(['film.flat_light'])
        expect((await pictureReport(await compileFilm(film(options, scene)), { stillSeconds: 6 })).map(({ code }) => code)).toEqual(['film.flat_light'])
        await expect(pictureReport(await compileFilm(film(options, scene)), { stillSeconds: -1 })).rejects.toThrow('pictureReport: stillSeconds is the seconds')
        // A film with no voice says nothing about what stays the same, and a dark film has a dark side.
        expect(await pictureReport(await compileFilm(film({ ...options, background: '#101018' }, (s) => { s.add(circle(160)); s.wait(6) })))).toEqual([])
    })

    it('is a part of a check that asks for it', async () => {
        const load = async () => ({ default: film(options, (s) => { shots(s, Array.from({ length: 5 }, (_, k) => [k, () => [full('#444'), rect(300, 700, { fill: linearGradient([0, -300], [0, 300], ['#eee', '#999']), stroke: null }).at(k === 3 ? 600 : -600 + k, 0)]] as const), { end: 5 }) }) })
        const [plain] = await checkFilmFile('a.ts', load, []), [look] = await checkFilmFile('a.ts', load, [], { pictureReport: true })
        expect(plain!.diagnostics).toEqual([])
        expect(look!.diagnostics.map(({ code }) => code)).toEqual(['film.same_shots'])
        expect(look!.diagnostics[0]!.message).toContain('4 shots have nearly the same picture: 0:00.0 "shot 1", 0:01.0 "shot 2", 0:02.0 "shot 3", 0:04.0 "shot 5"')
        expect(look).toMatchObject({ ok: true, summary: { errors: 0, warnings: 1 } })
    })

    it('gives the pictures of a GPU one noise for all times', async () => {
        const compiled = await compileFilm(film(options, (s) => { s.add(shader({ uniforms: { k: (t) => t }, glsl: 'vec3 paint(vec2 at) { return vec3(k) * random(7, 1); }' })); s.wait(2) }))
        const seeds = (change: typeof quiet) => [0.5, 1].map((time) => change(compiled.frame(time)).ops.map((op) => (op.kind === 'image' ? op.image.gpu!.seed : NaN))[0])
        expect(seeds((frame) => frame)[0]).not.toBe(seeds((frame) => frame)[1])
        expect(seeds(quiet)).toEqual([0, 0])
    })
})
