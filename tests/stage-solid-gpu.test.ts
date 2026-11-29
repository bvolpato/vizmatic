import { describe, expect, it } from 'vitest'
import { compileFilm, field3d, film, floor3d, instances3d, mesh3d, part3d, pose3d, rig3d, shader, solid3d, text, type ImageOp, type Mesh3D, type ShaderNode, type Solid3D, type Solid3DOptions, type Vec3 } from '../src/stage'
import { checkFilm } from '../src/stage/check'
import type { GpuPicture } from '../src/stage/gpu-picture'
import { fieldFragment } from '../src/stage/three/gpu/field-glsl'
import { gpuSolids } from '../src/stage/three/gpu/data'
import type { SolidData } from '../src/stage/three/gpu/paint'
import { sunFit } from '../src/stage/three/gpu/fit'
import { EDGE, TILE, toHalf } from '../src/stage/three/gpu/skin'
import type { Part3D } from '../src/stage/three/solid-part'
import { drawSolids, viewOf } from '../src/stage/three/solid-picture'

const { ball, box, sheet } = mesh3d
const VIEW: Solid3DOptions = { eye: [0, -10, 0], target: [0, 0, 0], lens: 1000, detail: 1 }
const gray = { color: '#808080' }
const made = (parts: readonly Part3D[], options: Partial<Solid3DOptions> = {}, time = 0) => gpuSolids(1, parts, { ...VIEW, ...options }, 400, 300, time)!
const dataOf = (parts: readonly Part3D[], options: Partial<Solid3DOptions> = {}, time = 0): SolidData => made(parts, options, time).picture.data
/** The value of a half float. */
const half = (h: number) => { const e = (h >> 10) & 31, m = h & 1023; return (h & 0x8000 ? -1 : 1) * (e === 0 ? m / 1024 * 2 ** -14 : (1 + m / 1024) * 2 ** (e - 15)) }

describe('a frame of solids for the GPU', () => {
    it('is plain data, whose arrays stay the same while a mesh does', () => {
        const parts = [part3d(ball(1), gray, (t) => pose3d({ at: [t, 0, 0] })), instances3d(box(1, 1, 1), gray, 3, (i) => ({ at: [i, 0, 0] }))], a = dataOf(parts, {}, 0), b = dataOf(parts, {}, 1)
        const plain = (value: unknown): boolean => value === null || ['number', 'string', 'boolean'].includes(typeof value) || ArrayBuffer.isView(value) || (Array.isArray(value) ? value.every(plain) : typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value)) && Object.values(value as object).every(plain))
        expect(plain(a)).toBe(true)
        expect(b.meshes[0]!.p).toBe(a.meshes[0]!.p)
        expect(b.parts[1]!.many!.places[0]).toBe(a.parts[1]!.many!.places[0])
        expect(b.places).not.toEqual(a.places)
    })

    it('keeps the points that a mesh had, when the mesh changes later', () => {
        const rest = ball(1), live: Mesh3D = { ...rest, p: rest.p.slice() }, part = part3d(live, gray, (t) => { for (let k = 0; k < live.p.length; k++) live.p[k] = rest.p[k]! * (1 + t); return pose3d() })
        const soon = made([part], {}, 0), later = made([part], {}, 1)
        expect(soon.picture.data.meshes[0]!.p[0]).toBeCloseTo(rest.p[0]!, 6)
        expect(later.picture.data.meshes[0]!.p[0]).toBeCloseTo(rest.p[0]! * 2, 6)
        expect(soon.picture.key).not.toBe(later.picture.key)
    })

    it('has one key for one picture, and another one for each change', () => {
        const ground = part3d(sheet((u, v): Vec3 => [u, v, 0], 1, 1), gray), key = (options: Partial<Solid3DOptions> = {}, parts: readonly Part3D[] = [ground], time = 0) => made(parts, options, time).picture.key
        expect(key()).toBe(key())
        expect(key({}, [ground], 5)).toBe(key())
        const others = [key({ samples: 20 }), key({ samples: { film: 20, draft: 2 } }), key({ eye: [0, -10, 1] }), key({ exposure: 1.1 }), key({ sun: { from: [1, 0, 1] } }), key({ lights: [{ at: [0, 0, 1], reach: 3 }] }), key({ corners: 0.1 }), key({ focus: 8, aperture: 0.1 }), key({ air: true }), key({ tone: 'film' }), key({}, [ground, ground]), key({}, [part3d(ground.mesh!, { color: '#909090' })])]
        // A texture that gives other values is another one, also when it does not name the time.
        let level = 0
        const part = (texture: (...args: [number, number, number]) => number) => [part3d(ground.mesh!, { ...gray, texture })], still = part((u) => u), moves = part((u, _v, t) => u + t), rest = part((...args) => args[0] + args[2]), state = part((u) => u + level)
        expect(key({}, still, 5)).toBe(key({}, still))
        expect(key({}, moves, 5)).not.toBe(key({}, moves))
        expect(key({}, rest, 5)).not.toBe(key({}, rest))
        const before = key({}, state)
        level = 0.5
        expect(key({}, state)).not.toBe(before)
        // So is a field whose GLSL reads the time.
        const body = (distance: string) => [field3d({ distance, material: gray, bound: 1 })], steady = body('sdSphere(p, 1.0)'), timed = body('sdSphere(p, sin(time))')
        expect(key({}, steady, 5)).toBe(key({}, steady))
        expect(key({}, timed, 5)).not.toBe(key({}, timed))
        expect(new Set([key(), ...others]).size).toBe(13)
    })

    it('asks a texture function when someone reads the data, and only for what is seen and as fine as it is seen', () => {
        let calls = 0, most = 0
        const wall = (width: number) => part3d(sheet((u, v): Vec3 => [(u - 0.5) * width, 0, (v - 0.5) * width * 0.75], 8, 8), { ...gray, texture: (u, v) => { calls++; most = Math.max(most, u); return u + v } })
        const small = made([wall(0.4)])
        // A few values say if the function changed.
        expect(calls).toBeLessThan(600)
        calls = 0
        void small.picture.data
        // 40 by 30 pixels.
        expect(calls).toBeGreaterThan(40 * 30)
        expect(calls).toBeLessThan(20000)
        calls = 0
        const { skins } = dataOf([wall(4)])
        expect(calls).toBeGreaterThan(400 * 300)
        expect(most).toBe(1)
        const { pages, tiles, page, width } = skins!, { x, y, u, v, ku, kv } = pages[0]!, entry = page.subarray((y * width + x) * 4, (y * width + x) * 4 + 4), tile = tiles[entry[0]!]!, wide = 2 ** Math.floor(entry[1]! / 64)
        // The tile has the value of the place that the page gives it.
        const texel = [TILE / 2 + EDGE, TILE / 2 + EDGE], at = ((texel[1]! - tile.y) * tile.w + texel[0]! - tile.x) * 4
        expect(half(tile.data[at]!)).toBeCloseTo(u + (TILE / 2 + 0.5) / TILE * wide / ku + v + (TILE / 2 + 0.5) / TILE * 2 ** (entry[1]! % 64) / kv, 2)
        expect(() => dataOf([part3d(ball(1), { ...gray, texture: () => Number.NaN })])).toThrow('a texture gives NaN')
        expect([0.1, 1, 7.5, 1e-4].map((n) => Math.abs(half(toHalf(n)) / n - 1) < 2e-2)).toEqual([true, true, true, true])
    })

    it('has a moment for each step of an open shutter, and more samples for what goes far', () => {
        const fan = (speed: number) => [rig3d([part3d(box(3, 0.2, 0.2), gray)], (t) => pose3d({ turn: [0, t * speed, 0] }), { shutter: 1 / 50 }), part3d(ball(0.2), gray)]
        const still = made(fan(0), {}, 1), slow = made(fan(3), {}, 1), fast = made(fan(60), {}, 1)
        expect([still, slow, fast].map(({ picture }) => picture.data.moments)).toEqual([1, 48, 48])
        expect(still.picture.samples.film).toBe(16)
        expect(slow.picture.samples.film).toBe(16)
        expect(fast.picture.samples.film).toBeGreaterThan(20)
        const { places, moments } = fast.picture.data, turn = (s: number) => places[(s * 2) * 12]!
        // The time of each moment is in the middle of its step.
        expect(turn(0)).toBeCloseTo(Math.cos(60 * (1 + 1 / 50 * (0.5 / moments - 0.5))), 5)
        expect(turn(moments - 1)).toBeCloseTo(Math.cos(60 * (1 + 1 / 50 * (0.5 - 0.5 / moments))), 5)
        expect(made(fan(60), { samples: 9 }, 1).picture.samples.film).toBe(9)
    })

    it('takes only the moments on the side of a cut that the frame is on', () => {
        const jump = (shutter: number) => rig3d([part3d(ball(0.5), gray)], (t) => pose3d({ at: [t < 1 ? -2 : 2, 0, 0] }), { shutter }), xs = (time: number) => { const { places, moments, parts } = dataOf([jump(1 / 24)], {}, time); return [...new Set(Array.from({ length: moments }, (_, s) => places[s * parts.length * 12 + 3]!))] }
        expect(xs(0.995)).toEqual([-2])
        expect(xs(1)).toEqual([2])
        const camera = dataOf([part3d(ball(1), gray)], { eye: (t) => (t < 1 ? [0, -10, 0] : [10, 0, 0]), shutter: 1 / 24 }, 1), eyes = Array.from({ length: camera.moments }, (_, s) => camera.cameras[s * 18]!)
        expect(new Set(eyes)).toEqual(new Set([10]))
        // What goes on a line before the cut goes on it.
        const moving = dataOf([rig3d([part3d(ball(0.5), gray)], (t) => pose3d({ at: [t < 1 ? t : 5, 0, 0] }), { shutter: 0.1 })], {}, 0.97), ends = [0, moving.moments - 1].map((s) => moving.places[s * 12 + 3]!)
        expect(ends[0]).toBeCloseTo(0.92, 2)
        expect(ends[1]).toBeLessThan(1)
        const many = dataOf([rig3d([instances3d(ball(0.3), gray, 2, (i, t) => ({ at: [t < 1 ? -2 : 2, 0, i] }))], pose3d(), { shutter: 1 / 24 })], {}, 1).parts[0]!.many!
        expect(many.places.every((list) => list[3] === 2)).toBe(true)
    })

    it('is as large as the blur of the farthest thing, and not only of the nearest', () => {
        const lamp = part3d(ball(0.05), { ...gray, glow: 5 }, pose3d({ at: [0, 30, 0] })), sharp = part3d(ball(0.05), gray), { picture } = made([sharp, lamp], { focus: 10, aperture: 0.6, lens: 1000 })
        // The lamp is at 40: its disc goes 0.6 * 1000 * (1/10 - 1/40) pixels from its middle.
        expect(picture.height / 2).toBeGreaterThan(45)
    })

    it('turns the triangles of a mesh that starts as nothing, when it is there', () => {
        const rest = box(1.6, 1.6, 1.6, 0.25), grown = () => { const live: Mesh3D = { ...rest, p: rest.p.slice() }; return [part3d(live, gray, (t) => { for (let j = 0; j < live.p.length; j++) live.p[j] = rest.p[j]! * Math.min(1, t); return pose3d() })] }, parts = grown()
        dataOf(parts, {}, 0)
        expect([...dataOf(parts, {}, 1).meshes[0]!.i]).toEqual([...dataOf(grown(), {}, 1).meshes[0]!.i])
    })

    it('lets each lamp throw a shadow, and each has its own maps', () => {
        const data = dataOf([part3d(ball(1), gray)], { lights: [{ at: [0, 0, 3], reach: 5, shadow: true }, { at: [1, 0, 3], reach: 5, strength: 0, shadow: true }, { at: [2, 0, 3], reach: 5 }, { at: [3, 0, 3], reach: 5, aim: [0, 0, 0], shadow: true }] })
        expect(data.shadows.map(({ lamp, faces, first }) => [lamp, faces, first])).toEqual([[0, 6, 0], [2, 1, 6]])
        expect(data.layers).toBe(7)
    })

    it('puts the clear triangles from far to near, for the eye and for a mirror, and leaves out the backs of what is closed', () => {
        const pane = (y: number) => part3d(sheet((u, v): Vec3 => [u, y, v + 1], 1, 1), { color: '#fff', clear: () => 0.5 }), data = dataOf([floor3d(), pane(0), pane(4), pane(-4)], { eye: [0, -10, 2] })
        expect([...data.order.part]).toEqual([2, 2, 1, 1, 3, 3])
        expect([...data.mirror!.order.part]).toEqual([2, 2, 1, 1, 3, 3])
        // Many clear things are in that order too, between the triangles.
        const many = dataOf([pane(0), instances3d(ball(0.2), { color: '#fff', clear: () => 0.5 }, 5, (i) => ({ at: [0, [1, -3, 3, -1, 2][i]!, 1] }))], { eye: [0, -10, 2] })
        expect(many.order.draws.flatMap(({ part, count }) => Array.from({ length: count }, () => part))).toEqual([1, 1, 1, -1, -1, 1, 1])
        expect(Array.from({ length: 5 }, (_, k) => many.parts[1]!.many!.places[0]![k * 12 + 7])).toEqual([3, 2, 1, -1, -3])
        const one = ball(1), glass = dataOf([part3d(one, { color: '#fff', glass: true })])
        expect(glass.order.part.length).toBeLessThan(one.i.length / 3 * 0.65)
        expect(glass.order.part.length).toBeGreaterThan(one.i.length / 3 * 0.4)
    })

    it('covers with the map of the sun what throws a shadow and can be seen', () => {
        const region = { x0: -200, y0: -150, w: 400, h: 300, detail: 1 }, view = viewOf(VIEW, 0), at = (x: number) => [1, 0, 0, x, 0, 1, 0, 0, 0, 0, 1, 0], cube = { low: [-1, -1, -1] as Vec3, high: [1, 1, 1] as Vec3, casts: true, many: false }
        const near = sunFit([{ ...cube, places: at(0) }], [0, 0, 1], [view], region, 0.1)!, beside = sunFit([{ ...cube, places: at(0) }, { ...cube, places: at(50) }], [0, 0, 1], [view], region, 0.1)!
        expect(near.size).toBeGreaterThan(2)
        // Its corner is on a texel, so that a shadow does not crawl when the camera moves.
        for (const x of [0.013, 0.027, 0.041]) { const fit = sunFit([{ ...cube, places: at(x).map((v, k) => (k === 7 ? x * 1.7 : v)) }], [0, 0, 1], [view], region, 0.1)!, texels = [fit.x, fit.y].map((v) => v / (fit.size / fit.side)); for (const n of texels) expect(Math.abs(n - Math.round(n))).toBeLessThan(1e-6) }
        // In air, a shadow that starts off the picture is seen.
        expect(sunFit([{ ...cube, places: at(0) }, { ...cube, places: at(50) }], [0, 0, 1], [view], region, 0.1, 200)!.size).toBeGreaterThan(40)
        expect(near.size).toBeLessThan(3)
        // What is far off the picture does not take texels from what is on it.
        expect(beside.size).toBeLessThan(6)
        expect(sunFit([{ ...cube, places: at(0), casts: false }], [0, 0, 1], [view], region, 0.1)).toBeNull()
    })

    it('has the pixels of the CPU where nobody chose who draws, in the look and at the time of its frame', async () => {
        const options: Solid3DOptions = { ...VIEW, width: 400, height: 300, eye: (t) => [t, -10, 0] }, build = (parts: readonly Part3D[]) => film({ width: 400, height: 300, fps: 10, bloom: 0 }, (s) => { s.add(solid3d(options).add(...parts)); s.wait(2) })
        const parts = [part3d(ball(1), { color: 'blue' }, (t) => pose3d({ at: [0, 0, t] }))], compiled = await compileFilm(build(parts)), op = compiled.frame(1).ops[0] as ImageOp, picture = op.image.gpu as GpuPicture
        expect(picture.painter).toBe('solids')
        compiled.frame(0.1)
        await compileFilm(build(parts), { look: 'paper' })
        // The blue of the look is known while the film draws, so the second film draws its frame with it.
        const cpu = await compileFilm(film({ width: 400, height: 300, fps: 10, bloom: 0 }, (s) => { const scene = solid3d(options).add(...parts); scene.rawOps = function (_matrix, alpha, ops) { const p = drawSolids(parts, options, 400, 300, 1)!; ops.push({ kind: 'image', image: { src: '', width: p.width, height: p.height, pixels: p.pixels }, matrix: [1, 0, 0, 1, p.x, p.y], alpha, blend: 'normal', node: this }) }; s.add(scene); s.wait(2) })), want = cpu.frame(1).ops[0] as ImageOp, have = op.image.pixels!
        const colorAt = ({ image, matrix }: ImageOp, pixels: { width: number; data: Uint8ClampedArray }, x: number, y: number) => { const o = ((y - Math.round(matrix[5])) * pixels.width + x - Math.round(matrix[4])) * 4; void image; return [...pixels.data.subarray(o, o + 4)] }
        for (const [x, y] of [[0, -100], [-60, -130], [-100, -60]] as const) expect(colorAt(op, have, x + 200, y + 150)).toEqual(colorAt({ ...want, matrix: [1, 0, 0, 1, want.matrix[4] + 200, want.matrix[5] + 150] }, want.image.pixels!, x + 200, y + 150))
    })

    it('stops at a focus, an air and a field that are wrong', () => {
        const parts = [part3d(ball(1), gray)]
        // An aperture alone is sharp at the target, and a focus alone does nothing.
        expect(dataOf(parts, { aperture: 0.1 }).cameras[16]).toBeCloseTo(10, 6)
        expect(dataOf(parts, { aperture: 0.1 }).open).toBe(0.1)
        expect(dataOf(parts, { focus: 4, aperture: 0.1 }).cameras[16]).toBeCloseTo(4, 6)
        expect(dataOf(parts, { focus: 4 }).open).toBe(0)
        expect(() => made(parts, { focus: -1 })).toThrow('the focus is -1. Give the point that is sharp')
        expect(() => made(parts, { focus: Number.NaN, aperture: 0.1 })).toThrow('the focus is NaN')
        expect(() => made(parts, { aperture: -0.1 })).toThrow('the aperture is -0.1')
        for (const samples of [0, -5, 2.5, Number.NaN, 5000, '8', { film: 16, draft: 0 }, null]) expect(() => made(parts, { samples: samples as never })).toThrow('Give a whole number from 1 to 4096')
        expect(made(parts, { samples: { film: 64, draft: 8 } }).picture.samples).toEqual({ film: 64, draft: 8 })
        expect(made(parts, { samples: 9 }).picture.samples.film).toBe(9)
        expect(() => made(parts, { air: { sight: 0 } })).toThrow('air.sight is 0')
        expect(() => made(parts, { air: { thick: 1 } as never })).toThrow("there is no option 'thick'")
        const field = { distance: 'sdSphere(p, 1.0)', material: gray, bound: 1 }
        expect(() => field3d({ ...field, bound: 0 })).toThrow('bound is 0')
        expect(() => field3d({ ...field, material: { ...gray, texture: () => 1 } })).toThrow('Give paint: GLSL')
        expect(() => field3d({ ...field, uniforms: { p: 1 } })).toThrow('a name of letters and digits that is not p')
        expect(() => field3d({ ...field, distances: 'x' } as never)).toThrow("Did you mean 'distance'?")
        expect(() => dataOf([field3d({ ...field, uniforms: { size: 'no color' } })])).toThrow('the uniform size is "no color"')
    })

    it('gives a field its numbers at each moment, and its own text of GLSL', () => {
        const field = rig3d([field3d({ distance: 'sdSphere(p, size)', material: gray, bound: 2, uniforms: { size: (t) => t, tint: '#ffffff' } })], pose3d(), { shutter: 0.1 }), { fields, moments } = dataOf([field], {}, 1), body = fields[0]!
        expect(body.names).toEqual([{ name: 'size', size: 1 }, { name: 'tint', size: 3 }])
        expect(body.values.length).toBe(moments * 4)
        expect(body.values[0]).toBeCloseTo(1 - 0.05 + 0.1 * 0.5 / moments, 5)
        expect(fieldFragment({ glsl: 'sdSphere(p, 1.0)', paint: '', names: [] }, 'surface', false).author).toBe('float map(vec3 p) { return sdSphere(p, 1.0); }')
        expect(fieldFragment({ glsl: 'float map(vec3 p) { return p.x; }', paint: 'vec3(1.0)', names: [] }, 'surface', false).author).toContain('vec3 paint(vec3 p) { return vec3(1.0); }')
    })
})

describe('a check of each frame of a film with pictures', () => {
    const FILM = { width: 400, height: 300, fps: 40 }
    const cubes = (place: (time: number) => boolean) => solid3d({ ...VIEW, width: 200, height: 200 }).add(instances3d(box(1, 1, 1), gray, 2, (i, time) => (place(time) ? { at: [i, 0, 0] } : null)))

    it('makes a picture four times in a second, and looks at the texts over it in each frame', async () => {
        const solid = new Set<number>(), shade = new Set<number>(), seen = new Set<number>()
        const compiled = await compileFilm(film(FILM, (s) => {
            s.add(cubes((time) => !!solid.add(time)))
            s.add(shader({ glsl: 'vec3 light(Ray ray) { return vec3(1.0); }', width: 100, height: 100, shutter: 0, camera: { eye: [0, -5, 0], target: [0, 0, 0] }, points: { p: { at: (time) => { shade.add(time); return [[0, 0, 0]] } } } }))
            const a = s.add(text('One text', { size: 30 })), b = s.add(text('Two texts', { size: 30 }))
            // The two are over each other for four frames, between two looks.
            s.update(a, (node, time) => { seen.add(time); node.set('opacity', time > 2.52 && time < 2.63 ? 1 : 0); b.set('opacity', node.get('opacity')) })
            s.wait(5)
        }))
        solid.clear(); shade.clear(); seen.clear()
        const { diagnostics } = await checkFilm(compiled, { times: [1], motion: true })
        expect(seen.size).toBe(5 * FILM.fps)
        for (const made of [solid, shade]) { expect(made.size).toBeGreaterThanOrEqual(20); expect(made.size).toBeLessThanOrEqual(22) }
        expect(diagnostics.find((found) => found.code === 'film.text_overlap')?.time).toBeCloseTo(2.525, 6)
    })

    it('reads the values of each frame', async () => {
        const at = (time: number, value: number) => (time > 1.04 && time < 1.11 ? Number.NaN : value), paint = 'vec4 paint(vec2 at) { return vec4(1.0); }', light = 'vec3 light(Ray ray) { return vec3(1.0); }', sides = { width: 200, height: 200 }
        const wrong: [RegExp, () => ShaderNode | Solid3D][] = [
            [/uniform a is NaN at 1\.05/, () => shader({ ...sides, glsl: paint, uniforms: { a: (time) => at(time, 1) } })],
            [/exposure is NaN at 1\.05/, () => shader({ ...sides, glsl: paint, exposure: (time) => at(time, 1) })],
            [/lens of the camera is NaN at 1\.05/, () => shader({ ...sides, glsl: light, camera: { eye: [0, -5, 0], target: [0, 0, 0], lens: (time) => at(time, 900) } })],
            [/solid3d: the lens is NaN/, () => solid3d({ ...VIEW, ...sides, lens: (time) => at(time, 900) }).add(part3d(box(1, 1, 1), gray))],
            [/NaN/, () => solid3d({ ...VIEW, ...sides }).add(field3d({ distance: 'length(p) - r', bound: 1, material: gray, uniforms: { r: (time) => at(time, 1) } }))],
        ]
        for (const [says, make] of wrong) {
            const compiled = await compileFilm(film(FILM, (s) => { s.add(make()); s.wait(3) }))
            await expect(checkFilm(compiled, { times: [0.5], motion: true }), String(says)).rejects.toThrow(says)
        }
    })

    it('sees when a picture is gone, and the frame where it is there again', async () => {
        const compiled = await compileFilm(film(FILM, (s) => {
            s.add(cubes((time) => time < 1 || time > 2.31))
            s.wait(5)
        }))
        const { diagnostics } = await checkFilm(compiled, { times: [0.5], motion: true })
        const blank = diagnostics.find((found) => found.code === 'film.blank')!
        expect(Math.abs(blank.time - 1)).toBeLessThanOrEqual(0.25)
        expect(blank.until).toBeCloseTo(2.3, 1)
    })

    it('has the picture of its own time in each frame that is not a check', async () => {
        const compiled = await compileFilm(film(FILM, (s) => {
            const node = s.add(solid3d({ ...VIEW, width: 200, height: 200 }).add(part3d(box(1, 1, 1), gray, (time) => pose3d({ at: [time, 0, 0] }))))
            s.add(shader({ glsl: 'uniform float a; vec4 paint(vec2 at) { return vec4(a); }', width: 100, height: 100, uniforms: { a: (time) => time } }))
            s.update(node, (one, time) => one.set('x', time * 10))
            s.wait(5)
        }))
        const ops = (time: number, late = 0) => compiled.frame(time, null, late).ops as ImageOp[], keys = (list: ImageOp[]) => list.map((op) => op.image.gpu!.key)
        const first = ops(1), late = ops(1.1, 0.25), own = ops(1.1)
        expect(keys(late)).toEqual(keys(first))
        expect(late.map((op, i) => op.image === first[i]!.image)).toEqual([true, true])
        expect(late[0]!.matrix[4] - first[0]!.matrix[4]).toBeCloseTo(1, 6)
        expect(keys(own).some((key) => keys(first).includes(key))).toBe(false)
        for (const [time, since] of [[1.3, 0.1], [1.05, 0.25]] as const) expect(keys(ops(time, since))).toEqual(keys(ops(time)))
    })
})
