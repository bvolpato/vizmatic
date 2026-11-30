import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { parseFilmArgs } from '../src/film-cli'
import { budgetLine, costLines, costMoments, costShots, encoderMs, estimate, filmCost, hintsOf, lanesOf, longTime, lowest, numbersOf, slowest, sureOf, usedOf, type CostMoment, type CostShot, type Trials } from '../src/film-cost'
import { compileFilm, dynamic, film, rect, shader, shots, type FilmOptions, type Stage } from '../src/stage'
import { chooseFilmMovie, movieEncoder, renderFilmVideo } from '../src/stage/export'
import { gpuPicturesOf, type FrameTimes } from '../src/stage/frame-cost'
import type { GpuPicture } from '../src/stage/gpu-picture'
import { gpuCosts, Meter } from '../src/stage/gpu-cost'
import { gpuUseBetween, readGpuUsers } from '../src/stage/gpu-load'
import type { ShaderData } from '../src/stage/gpu-shader'
import { glslSteps } from '../src/stage/gpu-steps'
import { narrated } from '../src/stage/narrated'
import { renderRgbaVideo } from '../src/video'

const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' }).status === 0
const tempDirs: string[] = []
afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

const compiled = (put: (s: Stage) => void, options: FilmOptions = {}) => compileFilm(film({ width: 320, height: 180, fps: 30, bloom: 0, ...options }, put))
const paint = (name: string) => shader({ name, glsl: 'vec3 paint(vec2 at) { return vec3(fract(time)); }' })

/** Work for the processor that takes about as long at each time: some milliseconds. */
function work(rounds: number): number {
    let sum = 0
    for (let i = 0; i < rounds * 100_000; i++) sum += Math.sin(i) * Math.cos(sum)
    return sum
}

const moment = (time: number, seconds: number, more: Partial<CostMoment> = {}): CostMoment => ({
    time, scene: '', seconds, now: seconds * 1.5, high: seconds * 2, limit: 'GPU', gpu: seconds, javascript: 0.01, transfer: 0.02, marks: 0.03, encoder: 0.01, still: false, compile: 0, once: 0, sure: true, pictures: [], spent: [], megabytes: 0, gpuShared: null, ...more,
})

/** What one frame took. */
const frame = (more: Partial<FrameTimes> = {}): FrameTimes => ({
    time: 0, js: 10, pack: 2, marks: 4, rest: 3, busy: 25, decode: 1, build: 0, submit: 2, paint: 0, read: 5, compile: 0, gpu: 100, raster: 60, bytes: 0,
    pictures: [], spent: [], frames: [], resting: [], same: false, pixels: new Uint8Array(0), ...more,
})

describe('the moments of a film', () => {
    it('starts a shot at each scene and where a GPU picture comes or goes, to the frame', async () => {
        const made = await compiled((s) => {
            const a = paint('sea'), b = paint('stone')
            s.chapter('One')
            s.add(a)
            s.wait(2)
            s.chapter('Two')
            s.wait(1.3)
            s.remove(a)
            s.add(b)
            s.wait(2.7)
        })
        expect(costShots(made, 0, 6)).toEqual([
            { from: 0, to: 2, scene: 'One', pictures: ['sea'] },
            { from: 2, to: 3.3, scene: 'Two', pictures: ['sea'] },
            { from: 3.3, to: 6, scene: 'Two', pictures: ['stone'] },
        ])
        // A part of the film has the scene that started before it.
        expect(costShots(made, 1, 3)).toEqual([{ from: 1, to: 2, scene: 'One', pictures: ['sea'] }, { from: 2, to: 3, scene: 'Two', pictures: ['sea'] }])
    })

    it('takes the shots of the film, with their names and their scenes, and a short one too', async () => {
        const timing = { lead: 0.5, gap: 0.5, scenes: [{ id: 'hook', beats: [{ say: 'One.', duration: 3 }] }, { id: 'close', title: 'The end', beats: [{ say: 'Two.', duration: 3 }] }] }
        const made = await compileFilm(narrated({
            width: 320, height: 180, fps: 30, timing, intro: false, sceneFade: 'cut', firstSceneTransition: 'cut', lastSceneTransition: 'cut',
            scenes: { hook: (_s, c) => { c.shots([[0, () => paint('sea'), 'the sea'], [1, () => paint('bell'), 'the bell'], [1.2, () => paint('stone')]]) }, close: (s) => { s.add(rect(20, 20)) } },
        }))
        await made.prepare()
        const parts = costShots(made, 0, made.duration)
        expect(parts.slice(0, 3)).toEqual([
            { from: 0, to: 1, name: 'the sea', scene: 'hook', pictures: ['sea'] }, { from: 1, to: 1.2, name: 'the bell', scene: 'hook', pictures: ['bell'] },
            { from: 1.2, to: expect.any(Number), name: 'hook 3', scene: 'hook', pictures: ['stone'] },
        ])
        // What is in no shot has the chapter.
        expect(parts[parts.length - 1]).toEqual({ from: expect.any(Number), to: made.duration, scene: 'The end', pictures: [] })
        expect(costMoments(parts).slice(0, 3)).toEqual([0.5, 1.1, (1.2 + parts[2]!.to) / 2].map((time) => expect.closeTo(time, 6)))
    })

    it('measures the frames of a short shot and no frame of the next one', async () => {
        const made = await compiled((s) => {
            shots(s, [[0, () => rect(20, 20), 'calm'], [1, () => dynamic((time) => rect(20 + (work(8) > 1e9 ? 1 : 0) + time, 20)), 'blow'], [1.1, () => rect(40, 40), 'after']], { end: 2 })
            s.wait(2)
        })
        await made.prepare()
        const cost = await filmCost(made, { ffmpegPath: '/missing/ffmpeg' }), of = (name: string) => cost.moments.find(({ shot }) => shot === name)!
        expect(cost.moments.map(({ shot }) => shot).sort()).toEqual(['after', 'blow', 'calm'])
        expect(cost.moments[0]!.shot).toBe('blow')
        expect(of('blow').javascript).toBeGreaterThan(of('calm').javascript * 3)
        expect(of('after').still).toBe(true)
        expect(costLines('film.ts', cost).join('\n')).toMatch(/at +shot +a frame/)
    }, 60_000)

    it('takes one moment of a short part and more of a long one, and a grid with an interval', () => {
        const parts: CostShot[] = [{ from: 0, to: 2, scene: 'a', pictures: [] }, { from: 2, to: 2.2, scene: 'b', pictures: [] }, { from: 2.2, to: 14.2, scene: 'c', pictures: [] }]
        expect(costMoments(parts).map((time) => Math.round(time * 10) / 10)).toEqual([1, 2.1, 4.2, 8.2, 12.2])
        expect(costMoments(parts, 7.1)).toEqual([3.55, 10.65].map((time) => expect.closeTo(time, 6)))
        const many: CostShot[] = Array.from({ length: 100 }, (_, i) => ({ from: i, to: i + 1, scene: '', pictures: [] }))
        expect(costMoments(many)).toHaveLength(40)
        // Each shot that the film names has a moment.
        expect(costMoments(many.map((part, i) => ({ ...part, name: `shot ${i}` })))).toHaveLength(100)
    })
})

describe('the estimate of a render', () => {
    const shots: CostShot[] = [{ from: 0, to: 10, scene: 'a', pictures: ['sea'] }, { from: 10, to: 12, scene: 'b', pictures: ['stone'] }, { from: 12, to: 14, scene: 'c', pictures: ['sea'] }]

    it('gives each shot the mean of its moments, and a shot with none the time of those that show the same', () => {
        const { shots: costed, render } = estimate(shots, [moment(2, 0.1), moment(7, 0.3), moment(11, 1, { compile: 2, limit: 'JavaScript' })], { fps: 30, count: 420 }, 5000)
        // 300 frames of 0.2 s, 60 frames of 1 s, and 60 frames of 0.2 s, with 5 s to start and 2 s to compile.
        expect(costed.map(({ scene, seconds }) => [scene, Math.round(seconds)])).toEqual([['a', 60], ['b', 60], ['c', 12]])
        expect(render.seconds).toBeCloseTo(132 + 7, 6)
        expect(render.now).toBeCloseTo(132 * 1.5 + 7, 6)
        expect(render.frame).toBeCloseTo(132 / 420, 6)
        expect(render.limits.JavaScript).toBeCloseTo(60 / 132, 6)
    })

    it('takes the slowest of the parts that work at the same time, and says what is most of the main thread', () => {
        const lanes = { js: 30, marks: 10, rest: 5, busy: 50, page: 4, build: 0, paint: 0, gpu: 38, threads: 3 }
        expect(slowest(lanes, 12)).toEqual({ limit: 'JavaScript', ms: 45 })
        // The page waits for the GPU and the GPU for the page.
        expect(slowest({ ...lanes, gpu: 60 }, 12)).toEqual({ limit: 'GPU', ms: 64 })
        expect(slowest({ ...lanes, js: 2, marks: 31 }, 12)).toEqual({ limit: 'GPU', ms: 42 })
        expect(slowest({ ...lanes, js: 2, marks: 41 }, 12)).toEqual({ limit: 'marks', ms: 48 })
        expect(slowest({ ...lanes, page: 30, gpu: 20 }, 12)).toEqual({ limit: 'transfer', ms: 50 })
        expect(slowest({ ...lanes, threads: 80 }, 12)).toEqual({ limit: 'raster', ms: 80 })
        expect(slowest({ ...lanes, gpu: 0, js: 1, marks: 1, rest: 1 }, 12)).toEqual({ limit: 'encoder', ms: 12 })
        // The page of the GPU backend builds a frame and paints it, one after the other.
        expect(slowest({ ...lanes, build: 20, paint: 50 }, 12)).toEqual({ limit: 'GPU', ms: 74 })
        expect(longTime(59)).toBe('59 s')
        expect(longTime(185)).toBe('3 min 5 s')
        expect(longTime(9700)).toBe('2 h 42 min')
    })
})

describe('the frames that count', () => {
    it('takes the mean of a row and the lowest of the rows', () => {
        const a = lanesOf([frame({ gpu: 100, js: 10 }), frame({ gpu: 140, js: 20 })], 12, 5), b = lanesOf([frame({ gpu: 90, js: 40 })], 12, 5)
        expect(a).toEqual({ js: 17, marks: 4, rest: 3, busy: 25, page: 8, build: 0, paint: 0, gpu: 120, threads: 5 })
        expect(lowest([a, b])).toEqual({ ...a, gpu: 90, js: 17 })
        // A read that waits for the frame behind it is not the time of a read.
        expect(lanesOf([frame({ read: 900 })], 12, 5).page).toBe(8)
    })

    it('counts the frame behind where a picture is at rest, and the first one as a thing of one time', () => {
        const moving = [frame(), frame()], resting = [frame({ gpu: 400 }), frame({ gpu: 0, read: 0, decode: 0, submit: 0, rest: 0, resting: ['rock'] })]
        expect(usedOf([moving, moving], 12, 5)).toMatchObject({ used: [moving, moving], still: false, resting: [], once: 0 })
        const rests = usedOf([[frame({ gpu: 400 })], resting, resting], 12, 5)
        expect(rests.used).toEqual([[resting[1]], [resting[1]]])
        expect(rests).toMatchObject({ still: false, resting: ['rock'] })
        expect(rests.lanes.map(({ gpu }) => gpu)).toEqual([0, 0])
        // 408 ms of the GPU and the page, less the 16 ms of the main thread for the frame behind.
        expect(rests.once).toBeCloseTo(392, 6)
        // The film starts to move: the rows that move say what a frame takes.
        expect(usedOf([resting, moving], 12, 5)).toMatchObject({ used: [moving], resting: [], once: 0 })
        const same = [frame(), frame({ same: true, gpu: 0, raster: 0 })]
        expect(usedOf([same, same], 12, 5)).toMatchObject({ used: [[same[1]], [same[1]]], still: true })
    })

    it('knows what other programs can make slow', () => {
        expect(sureOf({ limit: 'GPU', gpuShared: 0.1 }, false, true)).toBe(true)
        expect(sureOf({ limit: 'GPU', gpuShared: 0.5 }, false, false)).toBe(false)
        expect(sureOf({ limit: 'GPU', gpuShared: null }, true, false)).toBe(false)
        expect(sureOf({ limit: 'encoder', gpuShared: 0.9 }, false, false)).toBe(true)
        expect(sureOf({ limit: 'encoder', gpuShared: 0 }, false, true)).toBe(false)
        expect(sureOf({ limit: 'JavaScript', gpuShared: 0.9 }, false, true)).toBe('threadCpuUsage' in process)
        expect(budgetLine({ over: 0, unsure: 0, mostCost: 2 })).toBe('No moment takes more than 2 s.')
        expect(budgetLine({ over: 3, unsure: 1, mostCost: 2 })).toBe('3 moments take more than 2 s. 1 of them is not sure, because other programs or a machine with no GPU can be the reason: measure again.')
    })

    it.runIf(hasFfmpeg)('times a new frame of the encoder, and a repeat, which takes less', async () => {
        const made = await compiled((s) => { s.wait(3) }, { width: 1280, height: 720 }), { plan } = await chooseFilmMovie(made, { backend: 'cpu', h264Encoder: 'libx264' })
        const frames = Array.from({ length: 20 }, (_, k) => Uint8Array.from({ length: 1280 * 720 * 4 }, (_v, i) => (i * 7 + k * 31 + (i >> 9) * k) & 255))
        const ms = (await encoderMs(plan, frames, {}, true))!
        const directory = await mkdtemp(join(tmpdir(), 'vizmatic-cost-encode-'))
        tempDirs.push(directory)
        const started = performance.now()
        await renderRgbaVideo(({ index }) => Promise.resolve(frames[index % 20]!), { width: 1280, height: 720, fps: 30, duration: 2000, outputPath: join(directory, 'a.mp4'), ...movieEncoder(plan) })
        // With its start, an encode takes more for each frame, and never a half or twice as much less.
        const real = (performance.now() - started) / 60
        expect(ms.frame).toBeGreaterThan(real * 0.2)
        expect(ms.frame).toBeLessThan(real * 3)
        expect(ms.repeat).toBeLessThan(ms.frame)
        expect(await encoderMs(plan, frames, { ffmpegPath: '/missing/ffmpeg' }, false)).toBeNull()
    }, 120_000)
})

describe('what to try first', () => {
    const glsl = `float map(vec3 p) { float d = 1.0; for (int i = 0; i < 48; i++) d = min(d, length(p)); return d; }
float unused(vec3 p) { for (int i = 0; i < 300; i++) p.x += 1.0; return p.x; }
vec3 light(Ray ray) { Hit hit = march(ray, 60.0, 120); return vec3(hit.t) + throughAir(ray, hit.t, 40).rgb; }
float air(vec3 p) { return 0.1; } vec3 airLight(vec3 p) { return vec3(1.0); }`
    const scene = async (text = glsl, name = 'road') => gpuPicturesOf((await compiled((s) => {
        s.add(shader({ name, camera: (t) => ({ eye: [t, -6, 1], target: [0, 0, 0] }), glsl: text }))
        s.wait(2)
    })).frame(1).ops)[0]! as GpuPicture<ShaderData>
    const slow = (picture: GpuPicture, more: Partial<CostMoment> = {}) => moment(1, 1, { scene: 'turn', pictures: [{ name: picture.name.slice(8, -1), width: 320, height: 180, samples: 12, of: 16, most: 16, share: 1, rests: false }], ...more })
    /** A GPU whose time follows the GLSL, and whose samples follow the picture. */
    const trials = (picture: GpuPicture<ShaderData>, time: (glsl: string) => number, busy: () => number = () => 0): Trials & { drawn: number } => {
        const made = {
            drawn: 0,
            costs: {
                chosen: { plan: { from: 0, fps: 30, motionBlur: 1 } }, threads: 12,
                frame: async () => ({ frame: { ops: [{ kind: 'image', image: { gpu: picture } }] }, spent: [{ who: "shader 'road'", what: 'uniform cells', ms: 600 }] }) as never,
                draw: async (_first: number, count: number, change: (one: GpuPicture) => GpuPicture = (one) => one) => {
                    made.drawn++
                    // A part of a picture gets as many as the film asks for, or more where it may have more.
                    const now = change(picture) as GpuPicture<ShaderData>, film = Math.max(now.samples.film, now.adapts?.most ?? 0)
                    return Array.from({ length: count }, () => frame({ gpu: time(now.data.glsl), pictures: [{ name: now.name, painter: 'shader', width: 320, height: 180, samples: Math.min(12, film * 0.9), of: film, most: film, submit: 1, compile: 0, gpu: 1, read: 1 }] }))
                },
            },
            busy: async () => busy(),
        }
        return made
    }
    const rows = (picture: GpuPicture | null) => [{ time: 1, rows: [[frame({ time: 1, ...(picture ? { frames: [{ ops: [{ kind: 'image', image: { gpu: picture } }] } as never] } : {}) })]] }]
    const texts = async (given: Trials, picture: GpuPicture, shown: GpuPicture | null = picture, more: Partial<CostMoment> = {}) => (await hintsOf(given, rows(shown), [slow(picture, more)])).map(({ text }) => text)
    const air = (text: string) => 100 + 10 * Number(/throughAir\(ray, hit\.t, (\d+)\)/.exec(text)![1])

    it('says what half of the samples and half of the steps bring, from a picture that was drawn with them', async () => {
        const picture = await scene()
        expect(await texts(trials(picture, air), picture)).toEqual([
            'it draws 12.0 samples of 16. With 8 at the most it draws 7.2, which is 40% fewer samples, with more noise where it has much.',
            'throughAir has 40 steps. With 20 a frame takes 300 ms or less in place of 500 ms or more. Look at the picture with fewer.',
            // A loop that nothing calls is not there, though it has the most turns.
            'march has 120 steps, the loop of map has 48 turns. Half of them makes no clear difference, so they are not what to change.',
        ])
        // The page of the GPU renderer builds the film, so this process makes the frame for the trials.
        expect(await texts(trials(picture, air), picture, null)).toHaveLength(3)
    })

    it('claims nothing from a time that a faster machine can have made', async () => {
        const picture = await scene()
        // The machine is twice as fast for a part of the trials: for one time of a trial, and then also for the picture as it is.
        for (const fast of [[1], [3], [1, 2, 3, 4], [5, 6, 7]]) {
            const given = trials(picture, () => 500), draw = given.costs.draw
            let timed = 0
            given.costs.draw = async (first, count, change) => {
                const row = await draw(first, count, change)
                return count === 2 && fast.includes(timed++) ? row.map((one) => ({ ...one, gpu: 250 })) : row
            }
            const said = await texts(given, picture)
            expect(said.filter((text) => text.includes('in place of')), String(fast)).toEqual([])
            expect(said[1]).toContain('makes no clear difference')
        }
    })

    it('measures no steps while other programs use the GPU, before or after', async () => {
        const picture = await scene(), blind = 'march has 120 steps, the loop of map has 48 turns, throughAir has 40 steps. What fewer bring is not measured, because other programs use the GPU.'
        const before = trials(picture, air, () => 0.5)
        expect((await texts(before, picture))[1]).toBe(blind)
        expect(before.drawn).toBe(1)
        let looks = 0
        expect((await texts(trials(picture, air, () => (looks++ === 0 ? 0 : 0.5)), picture))[1]).toBe(blind)
    })

    it('tries two pictures with one list of steps, and one GLSL in two shots one time', async () => {
        const a = await scene(), b = await scene(glsl.replace('0.1', '0.2')), moments = [slow(a), { ...slow(b), time: 1 }]
        const given = (second: GpuPicture) => [...rows(a), ...rows(second)]
        const two = await hintsOf(trials(a, air), given(b), moments), one = await hintsOf(trials(a, air), given(a), moments)
        expect(two.filter(({ text }) => text.includes('march'))).toHaveLength(2)
        expect(one.filter(({ text }) => text.includes('march'))).toHaveLength(1)
    })

    it('keeps the report when a trial fails, and leaves out a GLSL that is wrong with half of its steps', async () => {
        const picture = await scene(), broken = trials(picture, air), draw = broken.costs.draw
        broken.costs.draw = async (...args) => {
            if (/march\(ray, 60\.0, 60\)/.test((args[2]?.(picture) as GpuPicture<ShaderData>).data.glsl)) throw Object.assign(new Error('no'), { name: 'GpuPictureError' })
            return draw(...args)
        }
        const said = await texts(broken, picture)
        expect(said.some((text) => text.includes('march'))).toBe(false)
        expect(said.some((text) => text.startsWith('throughAir has 40 steps. With 20'))).toBe(true)
        broken.costs.draw = async () => { throw new Error('the page is gone') }
        expect(await texts(broken, picture)).toEqual(['what to try was not measured: the page is gone'])
        // A stop is a stop.
        const controller = new AbortController()
        controller.abort()
        await expect(hintsOf(broken, rows(picture), [slow(picture)], controller.signal)).rejects.toThrow()
    })

    it('names what JavaScript spends its time on, also where the page makes the frames', async () => {
        const picture = await scene()
        expect(await texts(trials(picture, air), picture, null, { limit: 'JavaScript' })).toEqual(['JavaScript of one frame: uniform cells of road 600 ms.'])
    })
})

describe('what a slow frame is made of', () => {
    it('finds a slow drawing, and a budget that it is over', async () => {
        const made = await compiled((s) => {
            s.add(dynamic((time) => rect(20 + (work(6) > 1e9 ? 1 : 0) + time, 20)))
            s.wait(3)
        })
        const cost = await filmCost(made, { every: 1, mostCost: 0.004, ffmpegPath: '/missing/ffmpeg' })
        expect(cost.moments).toHaveLength(3)
        for (const one of cost.moments) {
            expect(one).toMatchObject({ limit: 'JavaScript', gpu: 0, still: false, encoder: null })
            expect(one.seconds).toBeGreaterThan(0.004)
            expect(one.seconds).toBeLessThanOrEqual(one.now)
            expect(one.now).toBeLessThanOrEqual(one.high)
            expect(one.spent[0]).toMatchObject({ what: 'drawings' })
            expect(one.spent[0]!.seconds).toBeGreaterThan(one.javascript * 0.5)
        }
        expect(cost).toMatchObject({ over: 3, ok: false, mostCost: 0.004, backend: 'cpu' })
        expect(costLines('film.ts', cost).join('\n')).toContain('3 moments take more than 0.004 s.')
        expect((await filmCost(made, { every: 3, mostCost: 30, ffmpegPath: '/missing/ffmpeg' }))).toMatchObject({ over: 0, ok: true })
    }, 60_000)

    it('knows a picture at rest, whose frames are drawn one time', async () => {
        const made = await compiled((s) => {
            s.add(rect(100, 100))
            s.wait(4)
        })
        const cost = await filmCost(made, { every: 2, ffmpegPath: '/missing/ffmpeg' })
        expect(cost.moments.map(({ still }) => still)).toEqual([true, true])
        // No render is estimated from moments of the author's choice, and a moment of the film must be in it.
        const chosen = await filmCost(made, { times: [1], ffmpegPath: '/missing/ffmpeg' })
        expect(chosen.render).toBeUndefined()
        expect(chosen.moments.map(({ time }) => time)).toEqual([1])
        await expect(filmCost(made, { times: [9], ffmpegPath: '/missing/ffmpeg' })).rejects.toThrow('--frame 9 is not in the film, which is from 0.00 s to 4.00 s here.')
    }, 60_000)

    it.runIf(hasFfmpeg)('gives a still moment the time of a repeat, for the film and for the encoder', async () => {
        const made = await compiled((s) => {
            s.add(dynamic((time) => Array.from({ length: 60 }, (_, i) => rect(40, 40, { fill: i % 2 ? '#ff8800' : '#2266ff' }).at(Math.sin(i + time * 3) * 600, Math.cos(i * 2 + time * 5) * 320))))
            s.wait(2)
            s.remove(...s.root.children)
            s.add(rect(100, 100))
            s.wait(2)
        }, { width: 1280, height: 720 })
        const cost = await filmCost(made, { every: 2, h264Encoder: 'libx264' }), [moving, still] = [...cost.moments].sort((a, b) => a.time - b.time)
        expect([moving!.still, still!.still]).toEqual([false, true])
        expect(still!.encoder!).toBeLessThan(moving!.encoder!)
        expect(still!.seconds).toBeLessThan(moving!.seconds)
        // Like is compared with like: no other program is blamed for the encoder.
        expect(still!.now).toBeLessThan(moving!.encoder!)
    }, 120_000)

    it('stops at once when it is told to', async () => {
        const made = await compiled((s) => {
            s.add(dynamic((time) => rect(20 + time, 20)))
            s.wait(9)
        }), controller = new AbortController()
        let moments = 0
        await expect(filmCost(made, { every: 1, ffmpegPath: '/missing/ffmpeg', signal: controller.signal, onMoment: (done) => { moments = done; if (done === 2) controller.abort() } })).rejects.toThrow(/abort/i)
        expect(moments).toBe(2)
    }, 60_000)

    it('does not count the time to compile a program as a time of the GPU', () => {
        const list = gpuCosts.now = [] as NonNullable<typeof gpuCosts.now>
        try {
            const meter = Meter.open({} as WebGL2RenderingContext, { name: 'a', painter: 'shader' } as GpuPicture, 320, 180, 4, false)!
            meter.compiled(60_000)
            meter.end()
            meter.done()
            expect(list).toEqual([expect.objectContaining({ name: 'a', compile: 60_000, gpu: 0, submit: 0, samples: 4 })])
        } finally {
            gpuCosts.now = null
        }
        expect(Meter.open({} as WebGL2RenderingContext, { name: 'a', painter: 'shader' } as GpuPicture, 320, 180, 4, false)).toBeNull()
    })

    it.runIf(hasFfmpeg)('estimates the time of a real render', async () => {
        const directory = await mkdtemp(join(tmpdir(), 'vizmatic-cost-test-'))
        tempDirs.push(directory)
        const made = await compiled((s) => {
            s.add(dynamic((time) => rect(20 + (work(12) > 1e9 ? 1 : 0) + time * 40, 20)))
            s.wait(4)
        })
        const { render } = await filmCost(made, { every: 1, h264Encoder: 'libx264' })
        const started = performance.now()
        await renderFilmVideo(made, join(directory, 'film.mp4'), { backend: 'cpu', h264Encoder: 'libx264' })
        const real = (performance.now() - started) / 1000
        // A machine with other work can be slow in one of the two. A wrong unit or a wrong count of frames is far outside of this.
        expect(render!.seconds / real).toBeGreaterThan(0.25)
        expect(render!.seconds / real).toBeLessThan(4)
    }, 120_000)

    it('finds the steps of a GLSL, and writes it with half of them', () => {
        const glsl = `float map(vec3 p) { float d = 1.0; for (int i = 0; i < 48; i++) d = min(d, length(p)); return d; } // for (int i = 0; i < 99; i++)
vec3 light(Ray ray) {
    Hit hit = march(ray, max(2.0, 60.0), 120), far = march(ray);
    float s = shadow(hit.p, vec3(1.0, 0.0, 0.0)) * shadow(hit.p, UP, 20.0, 0.1, STEPS);
    for (int k = 0; k < 3; k++) s += 0.1;
    return vec3(s) + throughAir(ray, hit.t, 40).rgb + throughAir(ray, far.t, 40).rgb;
}`
        const found = glslSteps(glsl)
        expect(found.map(({ say, half }) => [say, half])).toEqual([
            ['march has 160 steps, which it has when none are given', 80], ['march has 120 steps', 60], ['the loop of map has 48 turns', 24],
            ['shadow has 44 steps, which it has when none are given', 22], ['throughAir has 40 steps', 20],
        ])
        expect(found[0]!.halved).toContain('march(ray, max(2.0, 60.0), 120), far = march(ray, 100.0, 80);')
        expect(found[1]!.halved).toContain('march(ray, max(2.0, 60.0), 60), far = march(ray);')
        expect(found[2]!.halved).toContain('for (int i = 0; i < 24; i++) d')
        expect(found[3]!.halved).toContain('shadow(hit.p, vec3(1.0, 0.0, 0.0), 30.0, 0.02, 22) * shadow(hit.p, UP, 20.0, 0.1, STEPS)')
        expect(found[4]!.halved).toContain('throughAir(ray, hit.t, 20).rgb + throughAir(ray, far.t, 20)')
        // A function of the film takes the place of the one of the library.
        expect(glslSteps('Hit march(Ray ray) { return Hit(false, 0.0, vec3(0.0), vec3(0.0), 0.0); } vec3 light(Ray ray) { return march(ray).p; }')).toEqual([])
    })

    it('counts the numbers that change, and finds a list that is made again with the same numbers', () => {
        const list = Float32Array.from({ length: 4096 }, (_, i) => i), moved = list.map((v, i) => (i < 100 ? v + 1 : v))
        const data = (texture: Float32Array, uniform: number): ShaderData => ({
            glsl: '', entry: 'paint', returns: 'vec3', up: 'z', camera: null, times: [0], points: [],
            uniforms: [{ name: 'open', type: 'float', list: 0, values: Float32Array.of(uniform), moments: 1 }],
            textures: [{ kind: 'numbers', name: 'cells', array: texture, size: [4096], channels: 1, smooth: false, repeat: false }],
        })
        expect(numbersOf(data(list, 1), data(list, 1))).toEqual({ of: 4097, changed: 0, copies: [] })
        expect(numbersOf(data(list, 1), data(list.slice(), 2))).toEqual({ of: 4097, changed: 1, copies: ['texture cells'] })
        expect(numbersOf(data(list, 1), data(moved, 1))).toEqual({ of: 4097, changed: 100, copies: [] })
    })
})

describe('other programs at the GPU', () => {
    const client = (pid: number, name: string, ...ns: number[]) => `+-o AGXDeviceUserClient  <class AGXDeviceUserClient, id 0x1>\n    "AppUsage" = (${ns.map((one) => `{"API"="Metal","lastSubmittedTime"=1,"accumulatedGPUTime"=${one}}`).join(',')})\n    "IOUserClientCreator" = "pid ${pid}, ${name}"\n`

    it('reads what each process used, and what it used between two counts', () => {
        const before = readGpuUsers(client(7, 'Chrome', 5e6, 1e6) + client(7, 'Chrome', 2e6) + client(9, 'WindowServer', 4e6))!
        const after = readGpuUsers(client(7, 'Chrome', 15e6, 1e6) + client(9, 'WindowServer', 6e6) + client(11, 'python3', 90e6))!
        expect(before.get(7)).toEqual({ name: 'Chrome', ms: 8 })
        // A client that ended takes its count with it.
        expect(gpuUseBetween(before, after)).toEqual([{ name: 'python3', pid: 11, ms: 90 }, { name: 'Chrome', pid: 7, ms: 8 }, { name: 'WindowServer', pid: 9, ms: 2 }])
        expect(readGpuUsers('')).toBeNull()
    })

    it('says in the report when they make the numbers high', () => {
        const base = { width: 1920, height: 1080, fps: 30, quality: 'standard', backend: 'cpu' as const, from: 0, to: 4, frames: 120, shots: [], hints: [], over: 1, unsure: 1, ok: false, mostCost: 1 }
        const busy = costLines('film.ts', { ...base, moments: [moment(1, 1.24, { gpuShared: 0.6, sure: false, scene: 'turn', pictures: [{ name: 'road', width: 1920, height: 1080, samples: 13.04, of: 16, most: 16, share: 1, rests: false }] })], machine: { gpuBusy: 0.6, programs: [{ name: 'python3', share: 0.55 }], load: 4, cores: 8 } }).join('\n')
        expect(busy).toMatch(/1\.00 turn +1\.24 s \? +2\.48 s +GPU +1240\*/)
        expect(busy).toContain('13.0/16')
        expect(busy).toContain('Other programs used 60% of the GPU between the moments (python3 55%).')
        expect(busy.replace(/\n/g, ' ')).toContain('1 moment takes more than 1 s. It is not sure, because other programs or a machine with no GPU can be the reason: measure again.')
        const quiet = costLines('film.ts', { ...base, over: 0, unsure: 0, moments: [moment(1, 0.4, { gpuShared: 0.02 })], machine: { gpuBusy: 0.02, programs: [], load: 4, cores: 8 } }).join('\n')
        expect(quiet).not.toContain('Other programs')
        expect(quiet).not.toContain('*')
        expect(quiet).toContain('No moment takes more than 1 s.')
    })
})

describe('the command line of the cost', () => {
    it('ends with an exit code when a moment is over the budget, and prints a report for a script', async () => {
        const directory = await mkdtemp(join(tmpdir(), 'vizmatic-cost-cli-'))
        tempDirs.push(directory)
        await mkdir(join(directory, 'node_modules'))
        await symlink(resolve('.'), join(directory, 'node_modules', 'vizmatic'))
        await writeFile(join(directory, 'package.json'), '{ "type": "module" }')
        await writeFile(join(directory, 'film.ts'), `import { dynamic, film, rect } from 'vizmatic/stage'
export default film({ title: 'Slow', width: 320, height: 180, fps: 30 }, (s) => {
    s.add(dynamic((time) => { let sum = 0; for (let i = 0; i < 400000; i++) sum += Math.sin(i + sum); return rect(20 + time + (sum > 1e9 ? 1 : 0), 20) }))
    s.wait(2)
})
`)
        const run = (...args: string[]) => {
            const env: NodeJS.ProcessEnv = { ...process.env, VIZMATIC_DISABLE_NETWORK: '1' }
            for (const key of Object.keys(env)) if (key.startsWith('TSX_') || key.startsWith('VITEST') || key === 'NODE_OPTIONS') delete env[key]
            return spawnSync(process.execPath, ['--import', `file://${resolve('node_modules/tsx/dist/loader.mjs')}`, resolve('src/cli.ts'), 'film', 'film.ts', '--cost', '--frame', '0.5,1', '--ffmpeg', '/missing/ffmpeg', ...args], { cwd: directory, encoding: 'utf8', env })
        }
        const over = run('--most-cost', '0.0001', '--json'), report = JSON.parse(over.stdout)
        expect(over.status, over.stderr).toBe(1)
        expect(report).toMatchObject({ schemaVersion: 1, command: 'cost', ok: false, films: [{ source: 'film.ts', title: 'Slow', over: 2, mostCost: 0.0001, width: 320, frames: 60 }] })
        expect(report.films[0].moments).toHaveLength(2)
        const under = run('--most-cost', '60')
        expect(under.status, under.stderr).toBe(0)
        expect(under.stdout).toContain('film.ts: 2 moments of 2.0 s, 320x180, 30 fps, standard, cpu renderer')
        expect(under.stdout).toContain('No moment takes more than 60 s.')
        // It writes no file.
        expect((await readdir(directory)).sort()).toEqual(['film.ts', 'node_modules', 'package.json'])
    }, 120_000)

    it('reads the options, and stops at what it cannot do', () => {
        expect(parseFilmArgs(['a.ts', '--cost', '--most-cost', '1.2', '--every', '5', '--range', '1:9'])).toMatchObject({ cost: true, mostCost: 1.2, every: 5, from: 1, to: 9 })
        expect(() => parseFilmArgs(['a.ts', '--most-cost', '1.2'])).toThrow('--most-cost is the most seconds that a frame may take, so it needs --cost.')
        expect(() => parseFilmArgs(['a.ts', '--cost', '--most-cost', 'none'])).toThrow('--most-cost must be a positive number')
        for (const more of [['--format', 'mp4'], ['--sheet'], ['--poster']]) expect(() => parseFilmArgs(['a.ts', '--cost', ...more])).toThrow('--cost measures frames and writes no file')
        expect(() => parseFilmArgs(['a.ts', '--cost', '--jobs', '2'])).toThrow('--cost measures the render in one process.')
        expect(() => parseFilmArgs(['a.ts', '--cost', '--look', 'paper,neon'])).toThrow('--cost measures one look.')
    })
})
