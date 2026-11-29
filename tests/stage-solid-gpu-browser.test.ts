import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { compileFilm, field3d, film, floor3d, instances3d, mesh3d, part3d, pose3d, rig3d, solid3d, type CompiledFilm, type ImageOp, type Mesh3D, type Part3D, type Solid3DOptions, type Vec3 } from '../src/stage'
import { GpuPictures } from '../src/stage/gpu-pictures'

const { ball, box, lathe, sheet } = mesh3d
const W = 192, H = 108

/** Each picture is small and has few samples, so that a machine with no GPU draws it in a moment. */
describe.runIf(process.env.VIZMATIC_BROWSER_TESTS === '1')('solids on the GPU', { timeout: 120_000 }, () => {
    const held = new GpuPictures()
    beforeAll(() => { vi.stubEnv('VIZMATIC_BROWSER_EXECUTABLE_PATH', process.env.VIZMATIC_BROWSER_EXECUTABLE_PATH ?? chromium.executablePath()) })
    afterAll(async () => { await held.close(); vi.unstubAllEnvs() })

    const VIEW: Solid3DOptions = { eye: [0, -8, 3], target: [0, 0, 0.6], lens: 200, detail: 1, width: W, height: H, samples: 4, sun: { from: [-0.6, -0.5, 0.9] } }
    const DARK: Partial<Solid3DOptions> = { sun: null, sky: { top: '#000', horizon: '#000', ground: '#000', strength: 0 }, corners: 0 }
    const TOP: Partial<Solid3DOptions> = { eye: [0, -0.01, 12], target: [0, 0, 0], lens: 200 }
    const ground = (extra: object = {}) => part3d(sheet((u, v): Vec3 => [u * 30 - 15, v * 30 - 12, 0], 2, 2), { color: '#8a8f98', rough: 0.9, ...extra })
    const red = { color: '#b8372e', rough: 0.45 }

    interface Picture { d: Float32Array; at(x: number, y: number): [number, number, number]; r(x: number, y: number): number }
    function laid(op: ImageOp | undefined, page = 0): Picture {
        const d = new Float32Array(W * H * 3).fill(page)
        if (op) {
            const { image: { pixels }, matrix } = op, x0 = Math.round(matrix[4]), y0 = Math.round(matrix[5])
            for (let y = 0; y < pixels!.height; y++) for (let x = 0; x < pixels!.width; x++) {
                const o = (y * pixels!.width + x) * 4, q = ((y + y0) * W + x + x0) * 3, a = pixels!.data[o + 3]! / 255
                if (y + y0 < 0 || y + y0 >= H || x + x0 < 0 || x + x0 >= W) continue
                for (let c = 0; c < 3; c++) d[q + c] = pixels!.data[o + c]! * a + page * (1 - a)
            }
        }
        const at = (x: number, y: number): [number, number, number] => [0, 1, 2].map((c) => d[(Math.round(y) * W + Math.round(x)) * 3 + c]!) as [number, number, number]
        return { d, at, r: (x, y) => at(x, y)[0] }
    }
    const filmOf = (parts: readonly Part3D[], options: Partial<Solid3DOptions>, solids: 'gpu' | 'cpu' | 'auto') => compileFilm(film({ width: W, height: H, fps: 10, bloom: 0, background: '#000000' }, (s) => { s.add(solid3d({ ...VIEW, ...options }).add(...parts)); s.wait(3) }), { solids })
    const draw = async (parts: readonly Part3D[], options: Partial<Solid3DOptions> = {}, time = 0.5, part: Parameters<CompiledFilm['frame']>[1] = null, page = 0): Promise<Picture> => laid((await held.frame((await filmOf(parts, options, 'gpu')).frame(time, part), W)).ops[0] as ImageOp, page)
    const cpu = async (parts: readonly Part3D[], options: Partial<Solid3DOptions> = {}, time = 0.5): Promise<Picture> => laid((await filmOf(parts, options, 'cpu')).frame(time).ops[0] as ImageOp)
    const apart = (a: Picture, b: Picture) => a.d.reduce((sum, v, k) => sum + Math.abs(v - b.d[k]!), 0) / a.d.length
    /** The light of a row of the picture, from one x to another. */
    const row = (picture: Picture, y: number, from = 0, to = W) => Array.from({ length: to - from }, (_, k) => picture.r(from + k, y))
    const light = (value: number) => (value / 255) ** 2.2

    it('means the same as on the CPU: light, shadows, textures, glass, lamps, instances and a mirror', async () => {
        const checks = { texture: (u: number, v: number) => (Math.floor(u * 40) + Math.floor(v * 40)) % 2 ? 0.5 : 1 }
        const day = [ground(checks), part3d(ball(0.9), red, pose3d({ at: [-1.2, 0, 0.9] })), part3d(box(1.2, 1.2, 1.2, 0.06), { color: '#3a6ea8', rough: 0.7 }, pose3d({ at: [1.4, 0.4, 0.6], turn: [0, 0, 0.5] })), part3d(lathe([[0.4, 0], [0.5, 1]]), { color: '#dff2ff', clear: () => 0.3 }, pose3d({ at: [0.1, -1.6, 0] }))]
        expect(apart(await draw(day), await cpu(day))).toBeLessThan(4)
        const night: Partial<Solid3DOptions> = { sun: null, tone: 'film', sky: { top: '#303850', horizon: '#202838', ground: '#101010', strength: 0.5 }, lights: [{ at: [1, -1, 2.4], reach: 7, size: 0.2, shadow: true }] }
        const lamp = [ground(), part3d(ball(0.8), red, pose3d({ at: [0, 0, 0.8] })), instances3d(ball(0.15), { color: '#40c0ff' }, 12, (i) => ({ at: [(i - 5.5) * 0.5, -1.4, 0.15], glow: i % 3 }))]
        expect(apart(await draw(lamp, night), await cpu(lamp, night))).toBeLessThan(4)
        const mirror = [floor3d({ radius: 14, rough: 0.2, mirror: 0.6 }), part3d(box(1, 1, 1), { color: '#ffb040', glow: 2 }, pose3d({ at: [0, 0, 1.2] }))]
        expect(apart(await draw(mirror, { ...night, lights: [] }), await cpu(mirror, { ...night, lights: [] }))).toBeLessThan(4)
        // A rough mirror is soft: the light under a bar has no edge.
        const bar = part3d(box(3, 0.2, 0.2), { color: '#ffffff', glow: 1 }, pose3d({ at: [0, 1, 1.5] })), under = async (rough: number) => { const seen = await draw([floor3d({ radius: 14, rough, mirror: 0.9 }), bar], { ...DARK, tone: 'film', eye: [0, -8, 2] }), column = Array.from({ length: H - 60 }, (_, k) => seen.r(W / 2, 60 + k)); return Math.max(...column) }
        expect(await under(0.5)).toBeLessThan(await under(0.02) * 0.8)
        // Fog takes over far away, and a mesh can have a color at each point.
        const white = ball(1), colors = { ...white, c: new Float32Array(white.p.length).map((_, k) => (k % 3 === 0 ? 1 : 0)) }
        const far = await draw([part3d(colors, { color: '#ffffff' }, pose3d({ at: [-1.2, 0, 0.6] })), part3d(ball(6), { color: '#000000' }, pose3d({ at: [16, 40, -11] }))], { sun: null, sky: { top: '#ffffff', horizon: '#ffffff', ground: '#ffffff', strength: 1 }, corners: 0, fog: { color: '#00ff00', from: 20, to: 30 } })
        expect(far.r(W / 2 - 28, H / 2)).toBeGreaterThan(100)
        expect(far.at(W / 2 - 28, H / 2)[1]).toBeLessThan(80)
        expect(far.at(W / 2 + 66, H / 2)[1]).toBeGreaterThan(150)
    })

    it('gives the same bytes each time, whatever was drawn before', async () => {
        // A mesh that rests until a time, and one that changes all the time.
        const soft = (x: number, from: number) => { const rest = ball(0.9), live: Mesh3D = { ...rest, p: rest.p.slice() }; return part3d(live, red, (t) => { const k = 1 + 4 * Math.max(0, t - from); for (let j = 2; j < live.p.length; j += 3) live.p[j] = rest.p[j]! * k; return pose3d({ at: [x, 0, 0.9] }) }) }
        const parts = [ground({ texture: (u: number, v: number) => 0.7 + 0.3 * Math.sin(u * 90 + v * 60) }), rig3d([soft(-1.2, 1), soft(1.2, 0)], pose3d(), { shutter: 1 / 10 }), rig3d([part3d(box(3, 0.2, 0.2), { color: '#c8ced8', metal: 1, rough: 0.3 })], (t) => pose3d({ at: [0, -2, 1.2], turn: [0, 0, t * 20] }), { shutter: 1 / 50 })]
        const first = await draw(parts, {}, 0.5)
        await draw([part3d(ball(1), { color: '#fff', texture: (u: number) => u })], { eye: [0, -3, 1] }, 1)
        // Another user of the same page, which does not have the first picture.
        const other = new GpuPictures(), compiled = await filmOf(parts, {}, 'gpu'), shown = async (time: number) => laid((await other.frame(compiled.frame(time), W)).ops[0] as ImageOp)
        try {
            await shown(1.5)
            await shown(1)
            expect(apart(await shown(0.5), first)).toBe(0)
        } finally {
            await other.close()
        }
    })

    it('throws the shadow of a lamp to all sides, and to the ground behind what is between', async () => {
        const posts = [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]].map(([x, y]) => part3d(box(0.5, 0.5, 2), { color: '#ffffff' }, pose3d({ at: [x!, y!, 1] })))
        const lit = await draw([ground(), ...posts], { ...DARK, ...TOP, lights: [{ at: [0, 0, 0.8], reach: 12, strength: 8, size: 0.05, bounce: 0, shadow: true }] }), x = W / 2, y = H / 2, far = 50
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 0.95], [0, -0.95]] as const) expect(lit.r(x + dx * far, y + dy * far)).toBeLessThan(2)
        for (const [dx, dy] of [[1, 0.5], [-1, 0.5], [1, -0.5], [-1, -0.5], [0.5, 0.95], [0.5, -0.95], [-0.5, 0.95], [-0.5, -0.95]] as const) expect(lit.r(x + dx * 48, y + dy * 48)).toBeGreaterThan(25)
        // Over it is another side of the map.
        const roof = await draw([part3d(sheet((u, v): Vec3 => [u * 12 - 6, v * 12 - 6, 4], 2, 2), { color: '#ffffff' }), part3d(box(0.6, 0.6, 0.1), red, pose3d({ at: [0.8, 0, 2] }))], { ...DARK, eye: [0, -0.01, -6], target: [0, 0, 4], lens: 160, lights: [{ at: [0, 0, 1], reach: 12, strength: 8, size: 0.05, bounce: 0, shadow: true }] })
        const line = row(roof, H / 2)
        expect(Math.min(...line.slice(40, 150))).toBeLessThan(5)
        expect(Math.max(...line)).toBeGreaterThan(60)
        // The shadow of a field, from a lamp.
        const body = await draw([ground(), field3d({ distance: 'sdSphere(p, 0.5)', material: { color: '#ffffff' }, bound: 0.55 }, pose3d({ at: [1.5, 0, 0.5] }))], { ...DARK, ...TOP, lights: [{ at: [0, 0, 1.2], reach: 12, strength: 8, size: 0.05, bounce: 0, shadow: true }] })
        expect(body.r(x + 40, y)).toBeLessThan(3)
        expect(body.r(x - 40, y)).toBeGreaterThan(25)
    })

    it('shows in metal what is around it, with no more light than that has', async () => {
        const glow = part3d(box(3, 0.4, 3), { color: '#ff0000', glow: 0.25, rough: 1 }, pose3d({ at: [0, 2, 1.5] })), plate = (rough: number) => part3d(sheet((u, v): Vec3 => [u * 30 - 15, v * 30 - 12, 0], 2, 2), { color: '#ffffff', metal: 1, rough })
        for (const rough of [0.05, 0.3]) {
            const seen = await draw([plate(rough), glow], { ...DARK, eye: [0, -8, 2], target: [0, 0, 0.6] }), thing = light(seen.r(W / 2, 38)), mirrored = light(seen.r(W / 2, 74))
            expect(thing).toBeGreaterThan(0.15)
            expect(mirrored / thing).toBeGreaterThan(0.8)
            expect(mirrored / thing).toBeLessThan(1.1)
        }
        // A thing with nothing around it has the light of the sky, as on the CPU.
        const alone = [part3d(ball(1), { color: '#ffffff', metal: 1, rough: 0.3 })], options: Partial<Solid3DOptions> = { eye: [0, -6, 0], target: [0, 0, 0], sun: null, sky: { top: '#808080', horizon: '#808080', ground: '#808080', strength: 1 }, corners: 0, exposure: 0.5 }
        expect((await draw(alone, options)).r(W / 2, H / 2)).toBeCloseTo((await cpu(alone, options)).r(W / 2, H / 2), -0.5)
    })

    it('bends light in closed glass, so that the world is on its head, and lets light through a thin cloth', async () => {
        const wall = part3d(sheet((u, v): Vec3 => [u * 20 - 10, 6, v * 12 - 6], 2, 2), { color: '#ffffff', glow: 0.5, rough: 1, texture: (u: number) => (u > 0.5 ? 1 : 0) }), glass = part3d(ball(1, { sides: 64, rings: 32 }), { color: '#ffffff', glass: true })
        const seen = await draw([wall, glass], { ...DARK, eye: [0, -8, 0], target: [0, 0, 0] })
        // The wall is dark on the left and light on the right, and in the ball it is the other way around.
        expect(seen.r(20, H / 2)).toBeLessThan(5)
        expect(seen.r(W - 20, H / 2)).toBeGreaterThan(100)
        expect(seen.r(W / 2 - 12, H / 2)).toBeGreaterThan(seen.r(W / 2 + 12, H / 2) + 60)
        const cloth = (through: number) => part3d(sheet((u, v): Vec3 => [u * 4 - 2, 0, v * 4 - 2], 2, 2), { color: '#ffffff', through, rough: 1 }), back: Partial<Solid3DOptions> = { ...DARK, sun: { from: [0, 1, 0.2], strength: 1 }, eye: [0, -8, 0], target: [0, 0, 0] }
        expect((await draw([cloth(0.8)], back)).r(W / 2, H / 2)).toBeGreaterThan((await draw([cloth(0)], back)).r(W / 2, H / 2) + 80)
    })

    it('spreads what goes fast over its whole way, and shows one side of a cut', async () => {
        const path = (parts: readonly Part3D[], time = 1) => draw(parts, { ...DARK, eye: [0, -8, 0], target: [0, 0, 0] }, time), bright = { color: '#ffffff', glow: 0.6, rough: 1 }
        // 4 samples over 90 pixels have no gaps: the row changes slowly, and both ends have a part of it.
        const even = (picture: Picture) => { const line = row(picture, H / 2), top = Math.max(...line), first = line.findIndex((v) => v > top * 0.3), last = W - 1 - [...line].reverse().findIndex((v) => v > top * 0.3), inside = line.slice(first + 6, last - 5); return { wide: last - first, middle: (first + last) / 2, least: Math.min(...inside) / top } }
        const moving = rig3d([part3d(ball(0.25), bright)], (t) => pose3d({ at: [(t - 1) * 40, 0, 0] }), { shutter: 0.09 })
        const thing = even(await path([moving]))
        expect(thing.wide).toBeGreaterThan(75)
        expect(thing.middle).toBeGreaterThan(W / 2 - 8)
        expect(thing.middle).toBeLessThan(W / 2 + 8)
        expect(thing.least).toBeGreaterThan(0.4)
        // Many things of one mesh, and a mesh that changes, go the same way.
        const many = even(await path([rig3d([instances3d(ball(0.25), bright, 1, (_, t) => ({ at: [(t - 1) * 40, 0, 0], glow: 0.6 }))], pose3d(), { shutter: 0.09 })]))
        expect(many.wide).toBeGreaterThan(75)
        expect(many.least).toBeGreaterThan(0.4)
        const rest = ball(0.25), live: Mesh3D = { ...rest, p: rest.p.slice() }, changes = part3d(live, bright, (t) => { for (let j = 0; j < live.p.length; j += 3) live.p[j] = rest.p[j]! + (t - 1) * 40; return pose3d() })
        const soft = even(await path([rig3d([changes], pose3d(), { shutter: 0.09 })]))
        expect(soft.wide).toBeGreaterThan(75)
        expect(soft.least).toBeGreaterThan(0.4)
        const body = even(await path([rig3d([field3d({ distance: 'sdSphere(p, 0.25)', material: bright, bound: 0.3 })], (t) => pose3d({ at: [(t - 1) * 40, 0, 0] }), { shutter: 0.09 })]))
        expect(body.wide).toBeGreaterThan(75)
        expect(body.least).toBeGreaterThan(0.4)
        const jump = rig3d([part3d(ball(0.8), bright)], (t) => pose3d({ at: [t < 1 ? -2.5 : 2.5, 0, 0] }), { shutter: 0.09 }), cut = await path([jump])
        expect(cut.r(W / 2 - 62, H / 2)).toBe(0)
        expect(cut.r(W / 2 + 62, H / 2)).toBeGreaterThan(150)
        // Each part of the shutter of an export has its own place on the lens.
        const lens: Partial<Solid3DOptions> = { ...DARK, eye: [0, -8, 0], target: [0, 0, 0], samples: 2, focus: 4, aperture: 0.4 }, far = [part3d(box(1, 1, 1), bright, pose3d({ at: [0, 4, 0] }))], parts = await Promise.all([0, 1].map((index) => draw(far, lens, 1, { index, of: 2, open: 0.02 })))
        const middle = (picture: Picture) => { let sum = 0, all = 0; picture.d.forEach((v, k) => { sum += v * (Math.floor(k / 3) % W); all += v }); return sum / all }
        expect(Math.abs(middle(parts[0]!) - middle(parts[1]!))).toBeGreaterThan(3)
    })

    it('blurs what is out of focus as wide as the lens says, and a small light is a disc with its light', async () => {
        const wall = [part3d(sheet((u, v): Vec3 => [u * 30 - 15, 8, v * 20 - 10], 2, 2), { color: '#ffffff', glow: 0.5, rough: 1, texture: (u: number) => (u > 0.5 ? 1 : 0) })]
        const view: Partial<Solid3DOptions> = { ...DARK, eye: [0, -8, 0], target: [0, 0, 0], lens: 400, samples: 8 }
        // The wall is at 16 and the lens is sharp at 8: the edge is as wide as the aperture * lens * (1/8 - 1/16) to each side.
        const wide = (picture: Picture) => { const line = row(picture, H / 2), top = Math.max(...line); return line.filter((v) => light(v) > light(top) * 0.04 && light(v) < light(top) * 0.96).length }, sharp = await draw(wall, view), soft = await draw(wall, { ...view, aperture: 0.8 })
        expect(wide(sharp)).toBeLessThan(4)
        expect(wide(soft)).toBeGreaterThan(2 * 0.8 * 25 * 0.6)
        expect(wide(soft)).toBeLessThan(2 * 0.8 * 25 * 1.15)
        const bulb = [part3d(ball(0.08), { color: '#ffffff', glow: 12 }, pose3d({ at: [0, 8, 0] }))], disc = async (aperture: number) => draw(bulb, { ...view, samples: 4, aperture }), sum = (picture: Picture) => picture.d.reduce((all, v) => all + light(v), 0)
        const a = await disc(0.4), b = await disc(0.8), R = 20
        // Flat inside, nothing outside, and round.
        const at = (r: number, turn: number) => b.r(W / 2 + Math.cos(turn) * r, H / 2 + Math.sin(turn) * r), turns = [0, 1, 2, 3, 4, 5, 6]
        for (const turn of turns) expect(at(R * 1.3, turn)).toBeLessThan(14)
        const inside = turns.flatMap((turn) => [at(R * 0.3, turn), at(R * 0.75, turn)])
        expect(Math.min(...inside)).toBeGreaterThan(20)
        expect(Math.max(...inside) / Math.min(...inside)).toBeLessThan(1.35)
        expect(sum(a) / sum(b)).toBeGreaterThan(0.6)
        expect(sum(a) / sum(b)).toBeLessThan(2)
    })

    it('shows the light of lamps and of the sun in the air, and their shadows', async () => {
        const plate = part3d(box(1.6, 3, 0.05), { color: '#000000', rough: 1 }, pose3d({ at: [-0.8, 0, 2.4] })), view: Partial<Solid3DOptions> = { ...DARK, eye: [0, -8, 1.5], target: [0, 0, 1.5], air: { sight: 20, uneven: 0 } }
        const lamp = await draw([plate], { ...view, lights: [{ at: [0, 0, 3.2], reach: 8, strength: 12, size: 0.02, bounce: 0, shadow: true }] })
        // Under the plate the air is dark.
        expect(lamp.r(W / 2 + 25, 62)).toBeGreaterThan(12)
        expect(lamp.r(W / 2 - 25, 62)).toBeLessThan(lamp.r(W / 2 + 25, 62) * 0.5)
        // All ways, with the light of the sun on the whole of a long way: what the air takes is what it shows.
        const sun: Partial<Solid3DOptions> = { ...DARK, eye: [0, -8, 1.5], target: [0, 0, 1.5], sun: { from: [1, 0, 0], color: '#ffffff', strength: 1 }, air: { sight: 5, uneven: 0, ahead: 0, color: '#ffffff' }, exposure: 0.5 }, open = await draw([part3d(ball(0.01), { color: '#000000' }, pose3d({ at: [0, -20, 0] }))], sun)
        const strength = light((await cpu([part3d(sheet((u, v): Vec3 => [1, u * 8 - 4, v * 8 - 4], 1, 1), { color: '#ffffff', rough: 1 })], { ...DARK, sun: { from: [1, 0, 0], color: '#ffffff', strength: 1 }, exposure: 0.5, eye: [9, 0, 0], target: [0, 0, 0] })).r(W / 2, H / 2))
        const shown = light(open.r(W / 2, H / 2)) / (Math.PI / 4 * (1 - Math.exp(-4))) / strength
        expect(shown).toBeGreaterThan(0.7)
        expect(shown).toBeLessThan(1.4)
        const shaft = await draw([part3d(box(0.1, 40, 3), { color: '#000000' }, pose3d({ at: [3, 0, 1.5] }))], sun)
        expect(shaft.r(W / 2, 60)).toBeLessThan(open.r(W / 2, 60) * 0.7)
    })

    it('darkens the ground at the foot of a thing as the CPU does, and catches shadows over a page', async () => {
        const corner = [ground({ color: '#c0c0c0' }), part3d(box(2, 2, 1.2), { color: '#c0c0c0', rough: 0.9 }, pose3d({ at: [0, 1, 0.6] }))], view: Partial<Solid3DOptions> = { eye: [0, -6, 3], target: [0, 0, 0.3], lens: 300, sun: null, samples: 8 }, a = await draw(corner, view), b = await cpu(corner, view)
        for (let y = 60; y < 80; y += 3) expect(Math.abs(a.r(W / 2, y) - b.r(W / 2, y))).toBeLessThan(26)
        expect(Math.min(...Array.from({ length: 12 }, (_, k) => a.r(W / 2, 58 + k)))).toBeLessThan(a.r(W / 2, 100) * 0.6)
        // Near the eye, a cloth keeps its sun at its edges and folds. Nothing but the shadow map takes the sun away.
        const cloth = [part3d(sheet((u, v): Vec3 => [u * 40 - 20, v * 40 - 20, 0], 2, 2), { color: '#8a8f98', rough: 0.9 }), part3d(sheet((u, v): Vec3 => [u * 1.6 - 0.8, 0.06 * Math.sin(u * 30) + 0.03 * Math.sin(v * 18), v * 1.2 + 0.1], 80, 60), { color: '#e8dcc0', rough: 0.9, through: 0.4 })], near: Partial<Solid3DOptions> = { eye: [0.3, -2.4, 0.9], target: [0.3, 0, 0.9], lens: 900, corners: 0, samples: 8, sun: { from: [-0.9, -0.25, 0.35] } }, c = await draw(cloth, near), d = await cpu(cloth, near)
        expect(c.d.filter((v, k) => k % 3 === 0 && v < d.d[k]! - 10).length).toBeLessThan(30)
        const things = [ground({ color: '#000', catcher: 0.8 }), part3d(box(1, 1, 1), red, pose3d({ at: [0, 0, 0.5] }))], caught = await draw(things, { ...TOP, sun: { from: [-1, 0, 1] }, corners: 0 }, 0.5, null, 240)
        expect(caught.r(W / 2 + 14, H / 2)).toBeLessThan(120)
        expect(caught.r(W / 2 - 25, H / 2)).toBeGreaterThan(230)
    })

    it('draws a field with the depth, the shadows and the mirror of the meshes, and at its time, and names the line of GLSL that is wrong', async () => {
        const shape = { color: '#b8372e', rough: 0.7 }, field = (z: number) => field3d({ distance: 'sdSphere(p, 1.0)', material: shape, bound: 1.05 }, pose3d({ at: [0, 0, z] })), mesh = (z: number) => part3d(ball(1, { sides: 96, rings: 48 }), shape, pose3d({ at: [0, 0, z] })), bar = part3d(box(0.4, 2.6, 0.4), { color: '#3a6ea8' }, pose3d({ at: [0.4, 0, 1.2] }))
        expect(apart(await draw([ground(), field(1), bar]), await draw([ground(), mesh(1), bar]))).toBeLessThan(1)
        // Half under a mirror, as a thing in water.
        const water = () => floor3d({ radius: 14, rough: 0.05, mirror: 0.8 }), low: Partial<Solid3DOptions> = { eye: [0, -8, 1.2] }
        expect(apart(await draw([water(), field(-0.5)], low), await draw([water(), mesh(-0.5)], low))).toBeLessThan(1)
        const grows = [field3d({ distance: 'sdSphere(p, 0.4 + 0.6 * time)', material: { color: '#ffffff', glow: 0.5 }, bound: 1.2 })], at = async (time: number) => row(await draw(grows, { ...DARK, eye: [0, -8, 0], target: [0, 0, 0] }, time), H / 2).filter((v) => v > 40).length
        expect(await at(1)).toBeGreaterThan(await at(0) * 2)
        await expect(draw([field3d({ distance: 'float map(vec3 p) {\n    return sdSpheer(p, 1.0);\n}', material: { color: '#fff' }, bound: 1 })])).rejects.toThrow(/field3d: the GLSL does not compile[\s\S]*line 2[\s\S]*sdSpheer/)
    })

    it('leaves the solids to the CPU where the browser has no GPU, but for what only a GPU draws', async () => {
        // The machine can have options of its own, such as no sandbox.
        vi.stubEnv('VIZMATIC_BROWSER_ARGS', `${process.env.VIZMATIC_BROWSER_ARGS ?? ''} --use-gl=angle --use-angle=swiftshader`)
        // The page with the GPU is open. This one is another process of the browser.
        await held.close()
        vi.resetModules()
        const { chooseSolids: choose } = await import('../src/stage/solids'), { GpuPictures: Pictures } = await import('../src/stage/gpu-pictures')
        const parts = [ground(), part3d(ball(0.9), red, pose3d({ at: [0, 0, 0.9] }))], plain = await filmOf(parts, {}, 'auto'), own = new Pictures()
        try {
            // A frame that nobody chose for has the pixels of the CPU.
            expect(apart(laid((await own.frame(plain.frame(0.5), W)).ops[0] as ImageOp), await cpu(parts))).toBe(0)
            expect(await choose(plain)).toMatchObject({ by: 'cpu', reason: expect.stringContaining('the browser has no GPU') })
            expect(plain.frame(0.5).gpu).toBeUndefined()
            const haze = await filmOf(parts, { air: true }, 'auto')
            expect(await choose(haze)).toMatchObject({ by: 'gpu', reason: expect.stringContaining('because they have air') })
            expect(haze.frame(0.5).gpu).toBe(true)
        } finally {
            await own.close()
        }
    })
})
