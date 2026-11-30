import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { circle, compileFilm, film, frameToSvg, group, letters, numbers, picture, rect, rectPath, shader, text, tileAt, type CompiledFilm, type Frame, type ImageOp, type ShaderNode, type ShaderOptions, type Stage } from '../src/stage'
import { renderFilmVideo } from '../src/stage/export'
import { authorError, functionsOf, glslFor } from '../src/stage/gpu-glsl'
import { GLSL_LIBRARY } from '../src/stage/gpu-glsl-library'
import { orderOf, sampleAt, sampleCount, type GpuPicture } from '../src/stage/gpu-picture'
import { GpuPictures } from '../src/stage/gpu-pictures'
import { exactPixels, placeOf, withPixels, type GpuAsk } from '../src/stage/gpu-place'
import { sameFrame } from '../src/stage/gpu-same'
import type { ShaderData, ShaderUniform } from '../src/stage/gpu-shader'
import { decodeGpuJob, encodeGpuJob, frameContent, PageTextures, TextureLedger } from '../src/stage/gpu-wire'
import { outlineSegments } from '../src/stage/outline-segments'
import { reverseRing } from '../src/stage/geometry'
import { clock } from '../src/stage/track'

const CAMERA = { eye: [0, -10, 0], target: [0, 0, 0], lens: 1000 } as const
const LIGHT = 'vec3 light(Ray ray) { return vec3(1.0); }', PAINT = 'vec4 paint(vec2 at) { return vec4(1.0); }'

async function frameOf(build: (s: Stage) => void, time = 1, part: Parameters<CompiledFilm['frame']>[1] = null): Promise<Frame> {
    const compiled = await compileFilm(film({ width: 400, height: 300, fps: 10 }, (s) => { build(s); s.wait(2) }))
    return compiled.frame(time, part)
}
const opOf = (frame: Frame) => frame.ops.find((op): op is ImageOp => op.kind === 'image' && !!op.image.gpu)!
const pictureOf = (frame: Frame) => opOf(frame).image.gpu as GpuPicture<ShaderData>
const uniformOf = async (options: Partial<ShaderOptions>, name = 'a', time = 1): Promise<ShaderUniform> =>
    pictureOf(await frameOf((s) => { s.add(shader({ glsl: `${PAINT} // time`, ...options })) }, time)).data.uniforms.find((u) => u.name === name)!

describe('the node of a shader', () => {
    it('is a picture in the draw list, with its middle at the node, and says that the frame needs a GPU', async () => {
        const frame = await frameOf((s) => s.add(shader({ glsl: PAINT, width: 200, height: 100 }).at(30, -20)))
        expect(frame.gpu).toBe(true)
        expect(opOf(frame).matrix).toEqual([1, 0, 0, 1, 200 + 30 - 100, 150 - 20 - 50])
        expect(pictureOf(frame)).toMatchObject({ painter: 'shader', width: 200, height: 100, data: { entry: 'paint', returns: 'vec4', camera: null } })
        expect((await frameOf((s) => s.add(circle(10)))).gpu).toBeUndefined()
        // An SVG has no GPU, and the message says what to do.
        expect(() => frameToSvg(frame)).toThrow(/a GPU draws this picture.*renderFilmFrame/)
    })

    it('gives the place of a point of the scene on the stage, through the move of the node', async () => {
        let node!: ShaderNode
        await frameOf((s) => { node = s.add(shader({ glsl: LIGHT, camera: CAMERA }).at(50, 0)) })
        // Right is x and up is z: ten units away, a unit is 100 pixels.
        expect(node.spot([1, 0, 0.5])!.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([150, -50, 100])
        expect(node.spot([0, -20, 0])).toBeNull()
        const tall = shader({ glsl: LIGHT, camera: { eye: [0, 0, 10], target: [0, 0, 0], lens: 1000 }, up: 'y' })
        expect(tall.spot([1, 0.5, 0])!.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([100, -50, 100])
        expect(() => shader({ glsl: PAINT }).spot([0, 0, 0])).toThrow(/has no camera/)
    })

    it('turns values into uniforms, and colors into light', async () => {
        expect(await uniformOf({ uniforms: { a: 2 } })).toMatchObject({ type: 'float', list: 0, values: Float32Array.of(2) })
        expect(await uniformOf({ uniforms: { a: true } })).toMatchObject({ type: 'bool', values: Float32Array.of(1) })
        const gray = await uniformOf({ uniforms: { a: '#808080' } })
        expect(gray).toMatchObject({ type: 'vec3', list: 0 })
        expect(gray.values[0]).toBeCloseTo(0.2158, 3)
        expect(await uniformOf({ uniforms: { a: [1, 2] } })).toMatchObject({ type: 'vec2' })
        expect(await uniformOf({ uniforms: { a: [1, 0, 0, 0, 1, 0, 0, 0, 1] } })).toMatchObject({ type: 'mat3', list: 0 })
        expect(await uniformOf({ uniforms: { a: [[1, 2, 3], [4, 5, 6]] } })).toMatchObject({ type: 'vec3', list: 2, values: Float32Array.of(1, 2, 3, 4, 5, 6) })
        expect(await uniformOf({ uniforms: { a: ['#ffffff', '#000000'] } })).toMatchObject({ type: 'vec3', list: 2, values: Float32Array.of(1, 1, 1, 0, 0, 0) })
        expect(await uniformOf({ uniforms: { a: [1, 2, 3, 4, 5] } })).toMatchObject({ type: 'float', list: 5 })
    })

    it('reads a function of the time at each sample while the shutter is open, and a value of the timeline at its time', async () => {
        const moved = await uniformOf({ shutter: 0.1, samples: 4, uniforms: { a: (t) => t } })
        expect([...moved.values].map((v) => Math.round(v * 1e4) / 1e4)).toEqual([0.9625, 0.9875, 1.0125, 1.0375])
        // A film has no time before 0.
        expect([...(await uniformOf({ shutter: 0.1, samples: 4, uniforms: { a: (t) => t } }, 'a', 0)).values].map((v) => Math.round(v * 1e4) / 1e4)).toEqual([0, 0, 0.0125, 0.0375])
        expect(await uniformOf({ shutter: 0, uniforms: { a: (t) => t } })).toMatchObject({ moments: 1, values: Float32Array.of(1) })
        // What does not change is one number.
        expect(await uniformOf({ samples: 4, uniforms: { a: () => 3 } })).toMatchObject({ moments: 1 })
        let picture!: GpuPicture<ShaderData>
        await frameOf((s) => {
            const glow = s.value(0)
            const node = s.add(shader({ glsl: PAINT, shutter: 0, uniforms: { glow } }))
            s.update(node, (n, t) => { if (Math.abs(t - 1) < 1e-9) picture = n.pictureAt(t) as GpuPicture<ShaderData> })
            s.play(glow.to(10, { duration: 2, ease: (x) => x }))
        })
        expect(picture.data.uniforms[0]!.values[0]).toBeCloseTo(5, 6)
        // A longer list later has room, and says how many are in use.
        const list = await uniformOf({ shutter: 0, uniforms: { a: (t) => Array.from({ length: t < 1 ? 1 : 3 }, () => [1, 2]) } })
        expect(list).toMatchObject({ type: 'vec2', list: 4, counts: [3] })
    })

    it('keeps what a list is at the start of the film, when its length is that of a vector later', async () => {
        const list = (n: (t: number) => number) => ({ shutter: 0, uniforms: { a: (t: number) => Array.from({ length: n(t) }, () => t) } })
        expect(await uniformOf(list((t) => (t < 1 ? 5 : 4)))).toMatchObject({ type: 'float', list: 4, counts: [4] })
        expect(await uniformOf(list((t) => (t < 1 ? 5 : 1)))).toMatchObject({ type: 'float', counts: [1] })
        await expect(uniformOf(list((t) => (t < 1 ? 4 : 5)))).rejects.toThrow(/is a vec4 at 0\.00 s and a list of 5 float at 1\.00 s.*give a Float32Array/)
        expect(await uniformOf({ shutter: 0, uniforms: { a: (t) => new Float32Array(t < 1 ? 4 : 5) } })).toMatchObject({ type: 'float', counts: [5] })
        // A value of a later scene can have no number at the start.
        for (const a of [(t: number) => Math.sqrt(t - 0.5), (t: number) => (t < 0.5 ? undefined as never : 1)]) {
            const late = await frameOf((s) => { s.wait(0.6); s.add(shader({ glsl: PAINT, uniforms: { a } })) })
            expect(pictureOf(late).data.uniforms[0]).toMatchObject({ type: 'float' })
        }
    })

    it('finds a point of the scene with the lens, the roll and the center of its camera', () => {
        const of = (camera: Partial<ShaderOptions['camera'] & object>) => shader({ glsl: LIGHT, camera: { ...CAMERA, ...camera } as never }).spot([1, 0, 0.5])!.map((v) => Math.round(v * 1e6) / 1e6)
        expect(of({ lens: 500 })).toEqual([50, -25, 50])
        expect(of({ center: [7, -3] })).toEqual([107, -53, 100])
        expect(of({ roll: Math.PI / 2 })).toEqual([50, 100, 100])
    })

    it('takes a part of the samples and of the time in an export that blurs motion itself', async () => {
        const build = (s: Stage) => { s.add(shader({ glsl: PAINT, samples: 16, shutter: 0.5, uniforms: { a: (t) => t } })) }
        const picture = pictureOf(await frameOf(build, 1, { index: 2, of: 4, open: 0.01 }))
        expect(sampleCount(picture, 'film')).toBe(4)
        const [a] = picture.data.uniforms
        expect(a!.moments).toBe(4)
        // Around the time of the part, as its marks are.
        expect(Math.max(...a!.values)).toBeLessThan(1.005)
        expect(Math.min(...a!.values)).toBeGreaterThan(0.995)
        expect(clock.part).toBeNull()
        // The parts together have each place in the pixel and on the lens one time.
        const places = (of: number) => Array.from({ length: of }, (_, index) => Array.from({ length: 16 / of }, (_, i) => sampleAt(i, 16 / of, { index, of, open: 1 }))).flat().map(({ jitter, lens }) => [...jitter, ...lens].map((v) => v.toFixed(9)).join()).sort()
        expect(places(4)).toEqual(places(1))
        expect(new Set(places(1)).size).toBe(16)
    })

    it('has an order of the samples whose first ones are spread as all of them are', () => {
        for (const count of [8, 12, 16, 24, 64]) {
            expect([...orderOf(count)].sort((a, b) => a - b)).toEqual(Array.from({ length: count }, (_, i) => i))
            // Each one is the sample that a picture without an order has.
            const key = (adapts: boolean) => Array.from({ length: count }, (_, i) => JSON.stringify(sampleAt(i, count, undefined, adapts))).sort()
            expect(key(true)).toEqual(key(false))
            for (const first of [4, 8]) {
                const own = Array.from({ length: first }, (_, i) => sampleAt(i, count, undefined, true)), mean = (of: (one: (typeof own)[number]) => number) => own.reduce((sum, one) => sum + of(one), 0) / first
                expect(Math.abs(mean((one) => one.shutter) - 0.5), `the time of the first ${first} of ${count}`).toBeLessThan(0.12)
                expect(Math.abs(mean((one) => one.lens[0] ** 2 + one.lens[1] ** 2) - 0.5)).toBeLessThan(0.12)
                for (const axis of [0, 1] as const) expect(Math.abs(mean((one) => one.jitter[axis]))).toBeLessThan(0.2)
            }
        }
    })

    it('limits the light of one sample, as the exposure shows it', async () => {
        const of = async (options: Partial<ShaderOptions>) => pictureOf(await frameOf((s) => s.add(shader({ glsl: PAINT, ...options }))))
        expect((await of({})).data.mostLight).toBeUndefined()
        expect((await of({ mostLight: 8 })).data.mostLight).toBe(8)
        expect((await of({ mostLight: 8, exposure: 2 })).data.mostLight).toBe(4)
        expect((await of({ mostLight: 8 })).key).not.toBe((await of({ mostLight: 9 })).key)
    })

    it('says how many samples a part of a picture can have', async () => {
        const of = async (samples: ShaderOptions['samples']) => pictureOf(await frameOf((s) => s.add(shader({ glsl: PAINT, samples }))))
        expect((await of(16)).adapts).toMatchObject({ least: 4, most: 16 })
        expect((await of({ film: 16, most: 64 })).adapts).toMatchObject({ least: 4, most: 64 })
        for (const samples of [4, { film: 16, least: 16 }]) expect((await of(samples)).adapts).toBeUndefined()
        await expect(of({ film: 16, most: 8 })).rejects.toThrow(/the samples are from 4 to 8, and film is 16/)
        expect((await of(16)).key).not.toBe((await of({ film: 16, most: 32 })).key)
    })

    it.skipIf(process.platform === 'win32')('is a part in each picture of a frame that an export blurs', async () => {
        const folder = await mkdtemp(join(tmpdir(), 'vizmatic-part-')), encoder = join(folder, 'encoder.sh'), parts: unknown[] = []
        try {
            await writeFile(encoder, '#!/bin/sh\ncase "$1" in -h) exit 0;; esac\nfor last; do :; done\nexec cat > "$last"\n', { mode: 0o755 })
            const compiled = await compileFilm(film({ width: 40, height: 30, fps: 10, bloom: 0 }, (s) => { s.update(s.add(rect(10, 10)), () => { parts.push(clock.part) }); s.wait(0.2) }))
            parts.length = 0
            await renderFilmVideo(compiled, join(folder, 'film.mp4'), { workers: 1, backend: 'cpu', motionBlur: 4, shutter: 0.5, ffmpegPath: encoder })
            expect(new Set(parts.map((part) => JSON.stringify(part)))).toEqual(new Set([0, 1, 2, 3].map((index) => JSON.stringify({ index, of: 4, open: 0.0125 }))))
        } finally {
            await rm(folder, { recursive: true, force: true })
        }
    })

    it('has one key while it shows the same, so a hold is drawn one time', async () => {
        const at = async (time: number, options: Partial<ShaderOptions> = {}) => frameOf((s) => s.add(shader({ glsl: PAINT, uniforms: { a: 1 }, ...options })), time)
        const [one, two] = [await at(0.5), await at(1.5)]
        expect(pictureOf(one).key).toBe(pictureOf(two).key)
        expect(sameFrame(one, two)).toBe(true)
        expect(sameFrame(one, await at(0.5, { uniforms: { a: 2 } }))).toBe(false)
        const timed = { glsl: 'vec4 paint(vec2 at) { return vec4(time); }' }
        expect(pictureOf(await at(0.5, timed)).key).not.toBe(pictureOf(await at(1.5, timed)).key)
        // Snow falls, also where the author does not write the time.
        const snow = { glsl: 'vec3 light(Ray ray) { return vec3(snowfall(ray, 50.0, 1.0)); }', uniforms: {}, camera: CAMERA }
        expect(pictureOf(await at(0.5, snow)).key).not.toBe(pictureOf(await at(1.5, snow)).key)
        expect(pictureOf(await at(0.5, snow)).data.times[0]).toBeCloseTo(0.5, 1)
    })

    it('has another key for each thing that changes its pixels, its noise too', async () => {
        const SCENE = 'vec3 light(Ray ray) { return vec3(1.0); }', dots = Float32Array.of(0, 0, 0, 1, 1, 1), places = [[0, 0, 0], [1, 1, 1]] as [number, number, number][]
        const grid = new Float32Array(16)
        const key = async (given: Partial<ShaderOptions> | (() => Partial<ShaderOptions>), time = 1) => pictureOf(await frameOf((s) => {
            const options = typeof given === 'function' ? given() : given
            s.add(shader({ glsl: options.camera ? SCENE : PAINT, ...options }))
        }, time)).key
        const pairs: [Parameters<typeof key>[0], Parameters<typeof key>[0]][] = [
            [{ uniforms: { a: (t) => new Float32Array(t < 0.5 ? 3 : 1), b: 1 } }, { uniforms: { a: (t) => new Float32Array(t < 0.5 ? 3 : 2), b: 1 } }],
            [{ camera: CAMERA }, { camera: { ...CAMERA, aperture: 0.1 } }],
            [{ camera: CAMERA, points: { p: { at: dots } } }, { camera: CAMERA, points: { p: { at: dots, reach: 2 } } }],
            [{ camera: CAMERA, points: { p: { at: places } } }, { camera: CAMERA, points: { p: { at: [...places, [2, 2, 2]] } } }],
            [{ textures: { t: numbers(grid, { size: [4, 4] }) } }, { textures: { t: numbers(grid, { size: [4, 4], smooth: false }) } }],
            [{ textures: { t: numbers(grid, { size: [4, 4] }) } }, { textures: { t: numbers(grid, { size: [2, 8] }) } }],
            [{ samples: 16 }, { samples: 8 }], [{ tone: 'film' }, { tone: 'plain' }], [{ up: 'y' }, { up: 'z' }],
        ]
        for (const [i, [a, b]] of pairs.entries()) expect(await key(a), `pair ${i}`).not.toBe(await key(b))
        // One texture, with one thing that changes in time.
        const changes = async (make: () => ShaderOptions['textures']) => {
            const compiled = await compileFilm(film({ width: 400, height: 300, fps: 10 }, (s) => { s.add(shader({ glsl: PAINT, textures: make() })); s.wait(2) }))
            return pictureOf(compiled.frame(0.2)).key !== pictureOf(compiled.frame(1)).key
        }
        expect(await changes(() => { const node = group(rect(200, 100)); return { t: () => picture(node, { width: 2 }) } })).toBe(false)
        expect(await changes(() => { const node = group(rect(200, 100)); return { t: (t) => picture(node, { width: t < 0.5 ? 2 : 3 }) } })).toBe(true)
        expect(await changes(() => { const node = group(rect(200, 100)); return { t: (t) => picture(node, { texels: t < 0.5 ? 64 : 128 }) } })).toBe(true)
        expect(await changes(() => { const word = letters('a'); return { t: (t) => ({ ...word, fat: t < 0.5 ? 0 : 0.1 }) } })).toBe(true)
        // Two frames with one look and other noise are two pictures, so a frame is the same whatever was drawn before it.
        const turns = { camera: () => CAMERA, uniforms: { k: (t: number) => (t > 0.99 && t < 1.01 ? t : 0) } }
        const [still, moved] = [await frameOf((s) => s.add(shader({ glsl: SCENE, ...turns })), 0.2), await frameOf((s) => s.add(shader({ glsl: SCENE, ...turns })), 1)].map(pictureOf)
        expect(still!.seed).toBe(0)
        expect(moved!.seed).not.toBe(0)
        expect(await key({ shutter: 0, uniforms: { k: () => 1 } }, 0.2)).not.toBe(await key({ shutter: 0, uniforms: { k: () => 1 } }, 1))
    })

    it.each([
        [{ glsl: PAINT, sample: 4 }, /there is no option sample.*samples/],
        [{ glsl: 'float map(vec3 p) { return 1.0; }' }, /has no function that the picture starts with.*vec3 light\(Ray ray\)/],
        [{ glsl: 'out vec4 c;\nvoid main() { c = vec4(1.0); }' }, /no main\(\)/],
        [{ glsl: LIGHT }, /needs a camera/],
        [{ glsl: `uniform vec2 resolution;\n${PAINT}` }, /declares the uniform resolution, and it has no value/],
        [{ glsl: 'float paint(vec2 at) { return 1.0; }' }, /paint returns float/],
        [{ glsl: PAINT, uniforms: { float: 1 } }, /cannot be a name in GLSL/],
        [{ glsl: `float word(vec2 p) { return 1.0; }\n${PAINT}`, textures: { word: 'word' } }, /has a function word/],
        [{ glsl: 'vec3 light(Ray ray) { return moon(ray.direction, vec3(0.0, 0.0, 1.0), 0.1); }', camera: CAMERA, uniforms: { moon: '#ffffff' } }, /moon is a function of the library/],
        [{ glsl: PAINT, points: { stars: { at: [[0, 0, 0]] } } }, /points need a scene in space/],
        [{ glsl: PAINT, camera: CAMERA }, /paint has no camera/],
        [{ glsl: PAINT, up: 'x' }, /up is "x"/],
        [{ glsl: PAINT, glare: 'x' }, /glare is "x". Give a number from 0 to 1/],
        [{ glsl: PAINT, vignette: 5 }, /vignette is 5/],
        [{ glsl: PAINT, grain: Number.NaN }, /grain is NaN/],
        [{ glsl: PAINT, mostLight: 0 }, /mostLight is 0. Give the most light of one sample/],
        [{ glsl: PAINT, uniforms: { mix: 1 } }, /mix is a function of GLSL/],
        [{ glsl: 'vec4 paint() { return vec4(1.0); }' }, /paint takes \(\)\. Write vec4 paint\(vec2 at\)/],
        [{ glsl: 'vec3 light(vec3 ro, vec3 rd) { return rd; }', camera: CAMERA }, /light takes \(vec3 ro, vec3 rd\)\. Write vec3 light\(Ray ray\)/],
        [{ glsl: `in vec2 vUv;\n${PAINT}` }, /vUv as an input, and a picture has no vertex shader/],
    ] as [Record<string, unknown>, RegExp][])('stops with what to do: %j', (options, message) => {
        expect(() => shader(options as unknown as ShaderOptions)).toThrow(message)
    })

    it.each([
        [{ uniforms: { glow: (t: number) => Math.log(t - 0.5) } }, /the uniform glow is (NaN|-Infinity) at 0\.00 s/],
        [{ uniforms: { glow: [1, [2]] } }, /the uniform glow is \[1,\[2\]\]/],
        [{ uniforms: { glow: (t: number) => (t < 1.02 ? 1 : [1, 2]) }, shutter: 0.1 }, /is a float at 0\.00 s and a vec2 at 1\.0\d s\. Give one kind of value/],
        [{ samples: 0 }, /the samples are 0/],
        [{ samples: { film: 4, drafts: 1 } as never }, /the samples have no drafts. They have film, draft, least and most/],
        [{ tone: 'aces' }, /the tone is "aces"\. Give 'film', 'neutral' or 'plain'/],
        [{ exposure: -1 }, /exposure is -1/],
        [{ exposure: () => Number.NaN }, /exposure is NaN/],
    ] as [Partial<ShaderOptions>, RegExp][])('names the value that is wrong and the time: %#', async (options, message) => {
        await expect(frameOf((s) => s.add(shader({ glsl: PAINT, ...options })))).rejects.toThrow(message)
    })

    it('names what is wrong with a camera and with points', async () => {
        const wrong = (options: Partial<ShaderOptions>) => frameOf((s) => s.add(shader({ glsl: LIGHT, camera: CAMERA, ...options })))
        await expect(wrong({ camera: { eye: [0, 0, 0], target: [0, 0, 0] } })).rejects.toThrow(/at one place/)
        await expect(wrong({ camera: { ...CAMERA, focus: [0, -20, 0] } })).rejects.toThrow(/not in front of it/)
        await expect(wrong({ camera: { ...CAMERA, aperture: -1 } })).rejects.toThrow(/aperture of the camera is -1/)
        await expect(wrong({ points: { flies: { at: [[0, 0, 0]], reach: -1 } } })).rejects.toThrow(/reach of the points flies is -1/)
        await expect(wrong({ camera: { ...CAMERA, fov: 60 } as never })).rejects.toThrow(/the camera has no fov/)
        await expect(wrong({ points: { flies: { at: [[0, 0]] as never } } })).rejects.toThrow(/at of the points flies/)
        await expect(wrong({ points: { flies: { at: [[0, 0, 0], [1, 0, 0]], color: ['#fff', '#fff', '#fff'] } } })).rejects.toThrow(/one for each of the 2 points/)
    })
})

describe('textures of a shader', () => {
    it('has the outline of a shape with no edge inside of it', () => {
        // A cross of two bars: the outline of the union has 12 sides, and a hole stays.
        const edgesOf = (...of: Parameters<typeof outlineSegments>) => { const { segments, edges } = outlineSegments(...of); return segments.subarray(0, edges * 4) }
        const bars = [...rectPath(-3, -1, 6, 2), ...rectPath(-1, -3, 2, 6)], lengthOf = (list: Float32Array) => Array.from({ length: list.length / 4 }, (_, i) => Math.hypot(list[i * 4 + 2]! - list[i * 4]!, list[i * 4 + 3]! - list[i * 4 + 1]!)).reduce((a, b) => a + b, 0)
        expect(lengthOf(edgesOf(bars, (x, y) => [x, y]))).toBeCloseTo(24, 5)
        expect(lengthOf(edgesOf([...rectPath(-3, -3, 6, 6), reverseRing(rectPath(-1, -1, 2, 2)[0]!)], (x, y) => [x, y]))).toBeCloseTo(24 + 8, 5)
        // Two bars that share a part of a side are one bar.
        const bar = edgesOf([...rectPath(0, 0, 2, 1), ...rectPath(1, 0, 3, 1)], (x, y) => [x, y])
        for (let o = 0; o < bar.length; o += 4) expect([0, 4].includes((bar[o]! + bar[o + 2]!) / 2) || [0, 1].includes((bar[o + 1]! + bar[o + 3]!) / 2)).toBe(true)
    })

    it('measures letters by their capitals, and a node by its height', async () => {
        await frameOf(() => {
            const word = letters('H', { size: 2 }), ys = [...word.segments].filter((_, i) => i % 2 === 1)
            expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(2, 4)
            // The middle is at 0, 0.
            expect(Math.max(...ys) + Math.min(...ys)).toBeCloseTo(0, 4)
            const ring = letters(circle(50, { stroke: 'ink', width: 20 }), { size: 1 }), reach = [...ring.segments].map(Math.abs)
            expect(Math.max(...reach)).toBeCloseTo(0.5, 2)
            // A line is a shape with its width.
            expect(Math.min(...Array.from({ length: ring.segments.length / 4 }, (_, i) => Math.hypot(ring.segments[i * 4]!, ring.segments[i * 4 + 1]!)))).toBeCloseTo(0.5 * 40 / 60, 2)
            expect(() => letters(' ')).toThrow(/the text is empty/)
            expect(() => letters(group())).toThrow(/there is no shape/)
        })
    })

    it('says how many numbers a grid needs', () => {
        expect(numbers([[1, 2, 3], [4, 5, 6]])).toMatchObject({ size: [2], channels: 3 })
        expect(numbers(new Float32Array(12), { size: [2, 3] })).toMatchObject({ channels: 2 })
        expect(() => numbers([1, 2, 3], { size: [2, 2], channels: 1 })).toThrow(/there are 3 numbers.*needs 4/)
        expect(() => numbers([[1, 2], [3]])).toThrow(/item 1 has 1 numbers, and item 0 has 2/)
        expect(() => numbers([1, 2, 3, 4], { size: [1.5, 2], channels: 1 })).toThrow(/Give whole numbers/)
    })

    it('puts many words on one sheet, on one line and with no word over another one', async () => {
        await frameOf(() => {
            const words = ['ANNA', 'gypsy', 'AVATAR', 'H', 'a much longer line of words'], sheet = letters(words, { font: 'serif', size: 2 }), one = letters('AVATAR', { font: 'serif', size: 2 })
            const at = (i: number) => { const [cx, , width] = sheet.places.subarray(i * 4), [first, count, , x, y, wide, deep] = sheet.parts.subarray(i * 7), own = sheet.segments.subarray(first! * 4, (first! + count!) * 4); return { cx: cx!, width: width!, x: x!, y: y!, wide: wide!, deep: deep!, ys: [...own].filter((_, k) => k % 2 === 1), xs: [...own].filter((_, k) => k % 2 === 0) } }
            // Capitals are around 0, what goes under the line is lower, and each word is as wide as its ink, with its kerning.
            for (const i of [0, 3]) expect(Math.max(...at(i).ys) + Math.min(...at(i).ys)).toBeCloseTo(0, 1)
            expect(Math.max(...at(3).ys) - Math.min(...at(3).ys)).toBeCloseTo(2, 4)
            expect(Math.min(...at(1).ys)).toBeLessThan(-1.2)
            expect(at(2).width).toBeCloseTo(Math.max(...[...one.segments].filter((_, k) => k % 2 === 0)) * 2, 4)
            for (let i = 0; i < words.length; i++) {
                expect(Math.max(...at(i).xs)).toBeCloseTo(at(i).width / 2, 4)
                expect(at(i).x + at(i).wide).toBeLessThanOrEqual(sheet.texels[0])
                expect(at(i).y + at(i).deep).toBeLessThanOrEqual(sheet.texels[1])
                for (let j = 0; j < i; j++) expect(at(i).y !== at(j).y || at(j).x + at(j).wide <= at(i).x).toBe(true)
            }
            expect(() => letters([])).toThrow(/the list is empty\. Give words/)
            expect(() => letters(['ANNA'], { detail: 100.5 })).toThrow(/detail is 100\.5/)
            expect(() => letters(['ANNA'], { detail: 20000 })).toThrow(/not over 16384/)
            expect(() => shader({ glsl: PAINT, uniforms: { tSize: 1 }, textures: { t: ['ANNA'] } }).pictureAt(0)).toThrow(/the texture t is a sheet of words, which gives tSize/)
            expect(() => letters(['ANNA', ' '])).toThrow(/word 1 is " "/)
            expect(() => letters(['ANNA', 'x'.repeat(400)])).toThrow(/"x+" is too long for a sheet of 2048 texels\. Its capitals would be \d+ texels high, and 24 are the least\. .*detail: 4096/)
            expect(() => letters(Array.from({ length: 200 }, (_, i) => `number ${i}`), { detail: 512 })).toThrow(/200 words do not fit on a sheet of 512 by 512 texels/)
            expect(() => letters(Array.from({ length: 300 }, (_, i) => `${i}`))).toThrow(/300 words, and one sheet has room for 256/)
            // A list of strings is words, as a string is letters.
            expect(shader({ glsl: PAINT, textures: { t: ['ANNA', 'MARIA'] } }).pictureAt(0).data).toMatchObject({ textures: [{ kind: 'words', name: 't' }] })
            // More words are smaller, and they fit.
            expect(letters(Array.from({ length: 200 }, (_, i) => `number ${i}`)).unit).toBeGreaterThan(letters(['number']).unit)
        })
    })

    it('has numbers in a text, and reads them back', () => {
        const values = Array.from({ length: 64 }, (_, i) => Math.sin(i) * 3)
        for (const [type, by] of [['i8', 3 / 127], ['i16', 3 / 32767], ['f32', 1e-6]] as const) {
            const file = JSON.parse(JSON.stringify(numbers.pack(values, { type }))), read = numbers.packed(file.data, { ...file, size: [8, 8], repeat: true })
            expect(read).toMatchObject({ kind: 'numbers', size: [8, 8], channels: 1, repeat: true })
            values.forEach((v, i) => expect(Math.abs(read.array[i]! - v), type).toBeLessThanOrEqual(by))
        }
        // The bytes are those of a list of numbers, as NumPy writes it.
        expect(numbers.packed(Buffer.from(Int16Array.of(-2, 300).buffer).toString('base64'), { type: 'i16', scale: 0.5 }).array).toEqual(Float32Array.of(-1, 150))
        expect(numbers.pack([0, 255], { type: 'u8', scale: 1 })).toEqual({ data: 'AP8=', type: 'u8', scale: 1 })
        expect(() => numbers.pack([-1], { type: 'u8' })).toThrow(/number 0 is -1\. The type u8 has no number under 0/)
        for (const [values, type] of [[[300], 'i8'], [[127.5], 'i8'], [[255.5], 'u8'], [[-129], 'i8']] as const) expect(() => numbers.pack(values, { type, scale: 1 }), `${values}`).toThrow(/number 0 is -?[\d.]+, and [iu]8 with the scale 1 goes from (-128 to 127|0 to 255)\. Give a larger scale/)
        expect(() => numbers.pack([1e40], { type: 'f32' })).toThrow(/number 0 is 1e\+40/)
        // Both ends of a type are in it.
        expect(numbers.pack([-128, 127], { type: 'i8' })).toEqual({ data: 'gH8=', type: 'i8', scale: 1 })
        // A list of vectors keeps how many numbers each has.
        const points = numbers.pack([[1, 2, 3], [4, 5, 6]], { type: 'f32' })
        expect(numbers.packed(points.data, points)).toEqual(numbers([[1, 2, 3], [4, 5, 6]]))
        expect(() => numbers.pack([])).toThrow(/the list is empty/)
        expect(() => numbers.packed(7 as never, { type: 'u8' })).toThrow(/the data is 7/)
        expect(() => numbers.packed('AP8=', { type: 'f32' })).toThrow(/has 2 bytes, and a number of the type f32 has 4/)
        expect(() => numbers.packed('AP8=', {} as never)).toThrow(/the type is undefined\. Give one of 'u8', 'i8'/)
        expect(() => numbers.packed('no base64!', { type: 'u8' })).toThrow(/is no base64/)
    })

    it('gives the noise of a place to a film, smooth and with no end', () => {
        const at = (x: number) => tileAt([x, 2, -5])
        expect(at(0.5)).toEqual(at(0.5))
        let far = 0, sum = 0
        for (let i = 0; i < 4000; i++) {
            const v = at(i * 0.01), next = at(i * 0.01 + 0.001)
            v.forEach((one, k) => { expect(Math.abs(one)).toBeLessThanOrEqual(1); far = Math.max(far, Math.abs(one - next[k]!)) })
            sum += v[0]
        }
        expect(far).toBeLessThan(0.03)
        expect(Math.abs(sum / 4000)).toBeLessThan(0.05)
        expect(() => tileAt([1, 2] as never)).toThrow(/tileAt: the place is \[1,2\]/)
    })

    it('keeps the marks of a drawing that does not change, so that its texture stays', async () => {
        const sheet = group(rect(200, 100, { fill: 'blue' }), text('page', { size: 30 }))
        const compiled = await compileFilm(film({ width: 400, height: 300, fps: 10 }, (s) => {
            s.add(shader({ glsl: 'vec4 paint(vec2 at) { return sheet(at) * (1.0 + 0.0 * time); }', textures: { sheet } }))
            s.wait(2)
        }))
        const layers = [0.5, 1.5].map((t) => pictureOf(compiled.frame(t)).layers![0]!)
        expect(layers[0]!.box).toEqual({ x: -101.5, y: -51.5, width: 203, height: 103 })
        expect(layers[1]!.ops).toBe(layers[0]!.ops)
        expect(pictureOf(compiled.frame(0.5)).data.textures[0]).toMatchObject({ kind: 'layer', box: [-101.5, -51.5, 203, 103] })
    })
})

describe('the place of a GPU picture in the output', () => {
    const op = (matrix: ImageOp['matrix'], extra: Partial<ImageOp> = {}): ImageOp => ({ kind: 'image', image: { src: '', width: 200, height: 100, gpu: { painter: 'shader', key: 'k', name: 'shader', width: 200, height: 100, data: {}, develop: { tone: 'plain' }, samples: { film: 1, draft: 1 }, seed: 0 } }, matrix, alpha: 1, ...extra })
    const frame = { width: 400, height: 300, background: null, bloom: 0, dark: true, gpu: true }
    const at = (mark: ImageOp, scale = 1, room = 0) => placeOf(mark, mark.image.gpu!, frame, scale, room, 'film')!

    it('is the pixels that the frame shows of it, through a zoom', () => {
        expect(at(op([1, 0, 0, 1, 100, 100]))).toMatchObject({ x: 100, y: 100, shot: { width: 200, height: 100, matrix: [1, 0, 0, 1, 100, 50] } })
        // Four times as large, it covers the frame, and no more than the frame is drawn.
        const zoomed = at(op([4, 0, 0, 4, -200, -50]), 2)
        expect(zoomed).toMatchObject({ x: 0, y: 0, shot: { width: 800, height: 600 } })
        // The middle of the picture is where it was: at 200, 150 of the frame.
        expect([zoomed.shot.matrix[4], zoomed.shot.matrix[5]]).toEqual([400, 300])
        expect(placeOf(op([1, 0, 0, 1, 500, 0]), op([1, 0, 0, 1, 0, 0]).image.gpu!, frame, 1, 0, 'film')).toBeNull()
        // A blur brings in what is beside the frame.
        expect(at(op([1, 0, 0, 1, 390, 100]), 1, 30).shot.width).toBe(40)
    })

    it('becomes a picture from pixels, each on a pixel of the output, with its dim in them', async () => {
        const asked: GpuAsk[] = [], draw = async (ask: GpuAsk) => { asked.push(ask); return exactPixels(ask.shot.width, ask.shot.height, new Uint8Array(ask.shot.width * ask.shot.height * 4)) }
        const mark = op([1, 0, 0, 1, 100, 100], { dim: 0.5, backdrop: [1, 2, 3, 1], alpha: 0.7, blend: 'screen' })
        const inner = { kind: 'layer' as const, ops: [op([1, 0, 0, 1, 395, 0])], alpha: 1, blend: 'normal' as const, blur: 4, matte: null }
        const drawn = await withPixels({ ...frame, ops: [mark, inner] }, 2, 'draft', draw)
        expect(drawn.gpu).toBeUndefined()
        expect(drawn.ops[0]).toMatchObject({ matrix: [0.5, 0, 0, 0.5, 100, 100], alpha: 0.7, blend: 'screen', image: { width: 400, height: 200 } })
        expect((drawn.ops[0] as ImageOp).dim).toBeUndefined()
        expect(asked[0]!.shot).toMatchObject({ dim: 0.5, backdrop: [1, 2, 3, 1], quality: 'draft' })
        // The blur of a layer reaches 3 times its size outside the frame.
        expect(asked[1]!.shot.width).toBe((400 + 12 - 395) * 2)
        expect(frameToSvg(drawn)).toContain('image-rendering="optimizeSpeed"')
    })

    it('is drawn from its own pixels where there is no GPU', async () => {
        const own = { width: 1, height: 1, data: new Uint8ClampedArray(4) }, mark = op([1, 0, 0, 1, 0, 0])
        const drawn = await withPixels({ ...frame, ops: [{ ...mark, image: { ...mark.image, pixels: own } }] }, 1, 'film', async () => null)
        expect((drawn.ops[0] as ImageOp).image).toMatchObject({ pixels: own, gpu: undefined })
    })
})

describe('a machine with no browser', () => {
    afterEach(() => vi.unstubAllEnvs())
    it('says what to install, and draws an image from its own pixels', async () => {
        vi.stubEnv('VIZMATIC_BROWSER_EXECUTABLE_PATH', '/no/browser')
        const frame = await frameOf((s) => s.add(shader({ glsl: PAINT, name: 'night' }))), pictures = new GpuPictures()
        try {
            await expect(pictures.frame(frame, 400)).rejects.toThrow(/shader 'night': a GPU picture needs a browser.*VIZMATIC_BROWSER_EXECUTABLE_PATH/)
            const mark = opOf(frame), own = { width: 1, height: 1, data: new Uint8ClampedArray(4) }
            const drawn = await pictures.frame({ ...frame, ops: [{ ...mark, image: { ...mark.image, pixels: own } }] }, 400)
            expect((drawn.ops[0] as ImageOp).image.pixels).toBe(own)
        } finally {
            await pictures.close()
        }
    })
})

describe('the page of GPU pictures', () => {
    afterEach(() => { vi.doUnmock('../src/stage/gpu-raster'); vi.resetModules() })
    /** A page that gives gray pixels, and stops when it is asked to. */
    async function pages() {
        const opened: { asked: number; closed: number }[] = []
        let fails = 0
        vi.resetModules()
        vi.doMock('../src/stage/gpu-raster', () => ({ GpuRasterizer: { create: async () => {
            const page = { asked: 0, closed: 0 }
            opened.push(page)
            return {
                software: false, device: 'mock', close: async () => { page.closed++ },
                picture: async ({ shot }: GpuAsk) => {
                    page.asked++
                    if (fails-- > 0) throw Object.assign(new Error('The GPU rendering page crashed'), { name: 'GpuUnavailableError' })
                    return new Uint8Array(shot.width * shot.height * 4).fill(128)
                },
            }
        } } }))
        const { GpuPictures: Pictures } = await import('../src/stage/gpu-pictures')
        return { opened, Pictures, fail: (times: number) => { fails = times } }
    }
    const frame = () => frameOf((s) => s.add(shader({ glsl: PAINT })))

    it('closes with its last user, and draws a picture of a hold one time for each size', async () => {
        const { opened, Pictures } = await pages(), [one, two] = [new Pictures(), new Pictures()], marks = await frame()
        await one.frame(marks, 400)
        await one.frame(await frame(), 400)
        expect(opened).toEqual([{ asked: 1, closed: 0 }])
        await one.frame(marks, 200)
        await one.frame(marks, 400, 'draft')
        expect(opened[0]!.asked).toBe(3)
        await two.frame(marks, 400)
        await one.close()
        expect(opened[0]!.closed).toBe(0)
        await two.close()
        expect(opened).toEqual([{ asked: 4, closed: 1 }])
    })

    it('opens again when its browser stopped, and one time only', async () => {
        const { opened, Pictures, fail } = await pages(), pictures = new Pictures(), marks = await frame()
        fail(1)
        const drawn = await pictures.frame(marks, 400)
        expect((drawn.ops[0] as ImageOp).image.pixels!.data[0]).toBe(128)
        expect(opened.map(({ closed }) => closed)).toEqual([1, 0])
        fail(2)
        await expect(pictures.frame(marks, 300)).rejects.toThrow(/shader: a GPU picture needs a browser.*The GPU rendering page crashed/)
        await pictures.close()
        expect(opened.every(({ closed }) => closed === 1)).toBe(true)
    })

    it('takes the samples of the shot, with no noise where the export has no dither', async () => {
        const shots: GpuAsk['shot'][] = [], draw = async ({ shot }: GpuAsk) => { shots.push(shot); return new Uint8Array(shot.width * shot.height * 4) }, marks = await frame()
        await new GpuPictures(draw).frame(marks, 400, 'draft')
        await new GpuPictures(draw, false).frame(marks, 400)
        expect(shots).toMatchObject([{ quality: 'draft' }, { quality: 'film', dither: false }])
        expect(shots[0]!.dither).toBeUndefined()
    })
})

describe('GPU pictures on the wire', () => {
    const picture = (array: Float32Array, key = 'k'): GpuPicture => ({ painter: 'shader', key, name: 'shader', width: 4, height: 4, data: { list: [{ array }], small: Uint32Array.of(1, 2) }, develop: { tone: 'plain' }, samples: { film: 1, draft: 1 }, seed: 0 })
    const job = (p: GpuPicture) => ({ picture: p, shot: { width: 4, height: 4, matrix: [1, 0, 0, 1, 0, 0] as const, quality: 'film' as const }, width: 4, height: 4 })
    const arrayOf = (decoded: ReturnType<typeof decodeGpuJob>) => ((decoded as ReturnType<typeof job>).picture.data as { list: { array: Float32Array }[] }).list[0]!.array

    it('sends a large array one time, and the page has the same array again', () => {
        const ledger = new TextureLedger(), page = new PageTextures(), array = Float32Array.from({ length: 5000 }, (_, i) => i)
        const send = (p: GpuPicture) => { const packet = encodeGpuJob(job(p), ledger); return { size: packet.length, decoded: decodeGpuJob(packet.buffer as ArrayBuffer, page) } }
        const first = send(picture(array)), second = send(picture(array, 'other'))
        expect([...arrayOf(first.decoded)]).toEqual([...array])
        expect(arrayOf(second.decoded)).toBe(arrayOf(first.decoded))
        expect(second.size).toBeLessThan(first.size / 10)
        expect((second.decoded as ReturnType<typeof job>).picture.data).toMatchObject({ small: Uint32Array.of(1, 2) })
        // Both sides forget it after some jobs, so it goes again.
        for (let i = 0; i < 20; i++) send(picture(new Float32Array(1)))
        expect(send(picture(array)).size).toBe(first.size)
    })

    it('is the same for two processes, whatever each of them made before', async () => {
        const dots = () => Float32Array.from({ length: 5000 * 3 }, (_, i) => i), content = async (list: Float32Array, k = 1) => Buffer.from(frameContent({
            frames: [await frameOf((s) => s.add(shader({ glsl: LIGHT, camera: CAMERA, uniforms: { k }, points: { p: { at: list } } })))], width: 400, height: 300, dither: false,
        })).toString('base64')
        const first = await content(dots())
        expect(await content(dots())).toBe(first)
        expect(await content(dots(), 2)).not.toBe(first)
        const other = dots()
        other[9000] = 7
        expect(await content(other)).not.toBe(first)
    })

    it('does not read the pixels that stand for a picture', () => {
        const pixels = { width: 1, height: 1, get data(): Uint8ClampedArray { throw new Error('the CPU drew it') } }
        const mark: ImageOp = { kind: 'image', image: { src: '', width: 4, height: 4, gpu: picture(new Float32Array(1)), pixels }, matrix: [1, 0, 0, 1, 0, 0], alpha: 1 }
        const decoded = decodeGpuJob(encodeGpuJob({ frames: [{ width: 4, height: 4, background: null, bloom: 0, dark: true, ops: [mark] }], width: 4, height: 4, dither: false }).buffer as ArrayBuffer)
        expect(((decoded as unknown as { frames: Frame[] }).frames[0]!.ops[0] as ImageOp).image.gpu).toMatchObject({ painter: 'shader', key: 'k' })
    })
})

describe('the GLSL of an author', () => {
    const of = (text: string, own: string[] = []) => glslFor(text, { who: 'shader', up: 'z', own })

    it('gets the parts of the library that it uses, and what they need', () => {
        const { before, names } = of('float map(vec3 p) { return 1.0; }\nvec3 light(Ray ray) { return vec3(march(ray).t * fbm(ray.origin)); }')
        expect(names).toContain('#define march vz_march')
        for (const part of ['vz_Hit vz_march', 'vec3 vz_normal', 'float vz_fbm', 'float vz_noise', 'struct vz_Ray']) expect(before).toContain(part)
        for (const part of ['vz_stars', 'vz_voronoi', 'vz_landAt', 'vz_sky']) expect(before).not.toContain(part)
    })

    it('keeps the functions, the structs and the uniforms of the author that have a name of the library', () => {
        expect(of('float noise(vec2 p) { return 0.5; }\nvec4 paint(vec2 at) { return vec4(noise(at)); }').names).not.toContain('noise')
        expect(of('struct Hit { float t; };\nvec4 paint(vec2 at) { Hit h; return vec4(h.t); }').names).not.toContain('Hit')
        expect(of('vec4 paint(vec2 at) { return vec4(snowfall); }', ['snowfall']).names).not.toContain('snowfall')
        for (const own of ['const float focus = 2.0;', 'const float near = 1.0, focus = 3.0;', 'const mat3 focus = mat3(1.0);', 'const ivec2 near = ivec2(1, 2), focus = ivec2(3);', 'const float[2] focus = float[2](0.1, 0.2);', 'float focus[2];', 'struct Lens { float a; } focus;', 'float two(float x) { return x; } vec2 focus;'])
            expect(of(`${own}\nvec4 paint(vec2 at) { return vec4(focus); }`).names, own).not.toContain('focus')
        // One in a function hides that of the library there, and not in the others.
        for (const own of ['float f(float focus) { return focus; }', 'float f() { float near = 1.0, focus = 2.0; return focus; }', 'struct Lens { float a, focus; };', 'const float x = max(1.0, 2.0);', '#define NEAR focus'])
            expect(of(`${own}\nvec4 paint(vec2 at) { return vec4(focus); }`).names, own).toContain('focus vz_focus')
        expect(of('vec3 light(Ray ray) { return vec3(focus * aperture); }').names).toMatch(/focus vz_focus[^]*aperture vz_open/)
        expect(of('#define hash(p) fract(sin(p) * 43758.5453)\nvec4 paint(vec2 at) { return vec4(hash(at.x)); }').names).not.toContain('hash')
        for (const own of ['const float Window = 0.5;', 'float Window = 0.5;', 'float[2] Window(vec2 p) { return float[2](1.0, 2.0); }', 'struct Window { float a; };']) expect(of(`${own}\nvec4 paint(vec2 at) { return vec4(Window); }`).names, own).not.toContain('Window')
        expect(of('Window day() { return window(vec3(0.0), vec3(1.0), vec3(1.0), vec3(1.0)); }\nconst float a = 1.0;\nvec4 paint(vec2 at) { return vec4(day().color, a); }').names).toContain('#define Window vz_Window')
    })

    it('needs no scene for a variable, a parameter or a field with the name of a function', () => {
        for (const text of [
            'vec4 paint(vec2 at) { vec3 normal = vec3(1.0); float shadow = 0.5; return vec4(normal * shadow, 1.0); }',
            'vec3 lit(vec3 p, vec3 normal) { return normal; }\nvec4 paint(vec2 at) { return vec4(lit(vec3(at, 0.0), vec3(1.0)), 1.0); }',
            'struct Cell { vec3 normal; float thin; };\nvec4 paint(vec2 at) { Cell c; c.normal = vec3(1.0); c.thin = 1.0; return vec4(c.normal, c.thin); }',
            '#define TWICE (shadow * 2.0)\n#define HALF(thin) (thin * 0.5)\nvec4 paint(vec2 at) { float shadow = 0.5; return vec4(TWICE, HALF(1.0), 0.0, 1.0); }',
            'float[2] normal(vec2 p) { return float[2](1.0, 2.0); }\nvec4 paint(vec2 at) { return vec4(normal(at)[0]); }',
            '#define normal(p) normalize(p)\nvec4 paint(vec2 at) { return vec4(normal(vec3(at, 1.0)), 1.0); }',
        ]) expect(of(text).names).not.toMatch(/normal|shadow|thin/)
        // A macro can call a function of the library, also at the end of its body.
        for (const body of ['noise', '0.5 * noise']) expect(of(`#define bumpy ${body}\nvec4 paint(vec2 at) { return vec4(bumpy(at)); }`).names).toContain('#define noise vz_noise')
    })

    it.each([
        ['smoothstep(0, 1, at.x)', 'smoothstep', 'write 2.0 and not 2'], ['pow(at.x, 2)', 'pow', 'write 2.0 and not 2'], ['max(at.x, 0)', 'max', 'write 2.0 and not 2'], ['march(ray, 60)', 'march', 'write 2.0 and not 2'],
        ['own(at, 3)', 'own', 'write 2.0 and not 2'], ['fbm(at, 5.0)', 'fbm', 'write 5 and not 5.0'], ['sdRoundBox(at, vec2(5.0))', 'sdRoundBox', 'The library has: float sdRoundBox'], ['mix(at, 1.0)', 'mix', 'No form of mix takes these types'],
        ['texture2D(page, at)', 'texture2D', 'is a function with its name'], ['lerp(a, b, c)', 'lerp', 'It is mix'], ['saturate(x)', 'saturate', 'clamp(x, 0.0, 1.0)'], ['page(1.0)', 'page', 'page is your texture'],
    ])('says what is wrong with the call %s', (call, token, hint) => {
        const author = `float own(vec2 p, float x) { return x; }\nvec4 paint(vec2 at) {\n  return vec4(${call});\n}`
        expect(authorError('shader', `ERROR: 1:3: '${token}' : no matching overloaded function found`, author, { textures: [{ name: 'page' }] }).message).toContain(hint)
    })

    it.each([['gl_FragColor', 'Return the color'], ['iResolution', 'The size of the picture is size'], ['iTime', 'The time is time'], ['iMouse', 'no mouse'], ['barsCount', 'Give new Float32Array'], ['nothing', 'Give it as a uniform']])('says what %s is here', (token, hint) => {
        expect(authorError('shader', `ERROR: 1:1: '${token}' : undeclared identifier`, `float x = ${token};`, { uniforms: [{ name: 'bars', type: 'vec3', list: 0 }] }).message).toContain(hint)
    })

    it('loses what the library says before it, and keeps each line on its line', () => {
        const { author } = of('#version 300 es\nprecision highp float;\nuniform float glow;\nout vec4 color;\nvec4 paint(vec2 at) { return vec4(glow); }', ['glow'])
        expect(author.split('\n')).toEqual(['', '', '', '', 'vec4 paint(vec2 at) { return vec4(glow); }'])
    })

    it('takes the map of an author for shadows, and then needs no other one', () => {
        const LIT = 'vec3 light(Ray ray) { return vec3(shadow(ray.origin, UP) * occlusion(ray.origin, UP)); }'
        expect(() => of(`float shadowMap(vec3 p) { return 1.0; }\n${LIT}`)).not.toThrow()
        expect(() => of(LIT)).toThrow(/calls shadow, occlusion, which needs the distance of the scene/)
        // Another function with that name is not it.
        for (const own of ['float block(vec3 p) { return 1.0; }', 'vec2 shadowMap(vec3 p) { return vec2(1.0); }', 'float shadowMap(vec2 p) { return 1.0; }', 'float shadowMap(vec3 p, float t) { return 1.0; }', 'float shadowMap(vec3 p[2]) { return 1.0; }']) expect(() => of(`${own}\n${LIT}`)).toThrow(/Write float map\(vec3 p\)/)
        expect(() => of('float shadowMap(vec3 p) { return 1.0; }\nvec3 light(Ray ray) { return march(ray).n; }')).toThrow(/calls march, which needs the distance of the scene/)
    })

    it('says which function the library needs', () => {
        expect(() => of('vec3 light(Ray ray) { return march(ray).n; }')).toThrow(/calls march, which needs the distance of the scene. Write float map\(vec3 p\)/)
        expect(() => of('vec3 map(vec3 p) { return p; }\nvec3 light(Ray ray) { return march(ray).n; }')).toThrow(/and not vec3 map/)
    })

    it('finds functions in comments and calls only where they are defined', () => {
        expect([...functionsOf('// float a(vec2 p) {\nfloat b(vec2 p, float x) {\n  return c(x);\n}\nif (d(1.0)) { }').keys()]).toEqual(['b'])
    })

    it('shows the line of an error with a hint', () => {
        const author = 'float map(vec3 p) {\n    return length(p) - 1;\n}\nvec3 light(Ray ray) { return fmb(ray.origin) * glwo; }'
        const { message } = authorError('shader \'night\'', "ERROR: 1:2: '-' : wrong operand types - no operation '-' exists that takes a left-hand operand of type 'highp float' and a right operand of type 'const int' (or there is no acceptable conversion)\nERROR: 1:4: 'fmb' : no matching overloaded function found\nERROR: 1:4: 'return' : function return is not matching type\n\0", author, { uniforms: [{ name: 'glow' }] })
        expect(message).toContain("shader 'night': the GLSL does not compile")
        expect(message).toContain('>    2 |     return length(p) - 1;')
        expect(message).toContain('write 2.0 and not 2')
        expect(message).toContain('Is it fbm?')
        // One error of a line makes others on it.
        expect(message).not.toContain('not matching type')
        expect(authorError('shader', "ERROR: 1:4: 'glwo' : undeclared identifier", author, { uniforms: [{ name: 'glow' }] }).message).toContain('Is it glow?')
    })

    it('documents each public part', () => {
        for (const { name, usage, hidden } of GLSL_LIBRARY) if (!hidden) expect(usage, name).toMatch(new RegExp(`\\b${name}\\b.*[:{] `))
    })
})
