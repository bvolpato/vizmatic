import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { compileFilm, field3d, film, floor3d, instances3d, mesh3d, part3d, pose3d, rig3d, solid3d, type ImageOp, type Part3D, type Solid3DOptions, type Vec3 } from '../src/stage'
import { GpuPictures } from '../src/stage/gpu-pictures'

const { ball, box, lathe, sheet } = mesh3d
const W = 320, H = 180

describe.runIf(process.env.VIZMATIC_BROWSER_TESTS === '1')('solids on the GPU', () => {
    const held = new GpuPictures()
    beforeAll(() => { vi.stubEnv('VIZMATIC_BROWSER_EXECUTABLE_PATH', process.env.VIZMATIC_BROWSER_EXECUTABLE_PATH ?? chromium.executablePath()) })
    afterAll(async () => { await held.close(); vi.unstubAllEnvs() })

    const VIEW: Solid3DOptions = { eye: [0, -8, 3], target: [0, 0, 0.6], lens: 330, detail: 1, width: W, height: H, sun: { from: [-0.6, -0.5, 0.9] } }
    const ground = (extra: object = {}) => part3d(sheet((u, v): Vec3 => [u * 30 - 15, v * 30 - 12, 0], 2, 2), { color: '#8a8f98', rough: 0.9, ...extra })
    /** The frame over black: from the GPU, and from the pixels of the CPU. */
    async function both(parts: readonly Part3D[], options: Partial<Solid3DOptions> = {}, time = 0.5) {
        const compiled = await compileFilm(film({ width: W, height: H, fps: 10, bloom: 0, background: '#000000' }, (s) => { s.add(solid3d({ ...VIEW, ...options }).add(...parts)); s.wait(2) })), frame = compiled.frame(time)
        const laid = ({ image: { pixels }, matrix }: ImageOp) => {
            const out = new Float32Array(W * H * 3), x0 = Math.round(matrix[4]), y0 = Math.round(matrix[5])
            for (let y = 0; y < pixels!.height; y++) for (let x = 0; x < pixels!.width; x++) { const o = (y * pixels!.width + x) * 4, q = ((y + y0) * W + x + x0) * 3; if (y + y0 < 0 || y + y0 >= H || x + x0 < 0 || x + x0 >= W) continue; for (let c = 0; c < 3; c++) out[q + c] = pixels!.data[o + c]! * pixels!.data[o + 3]! / 255 }
            return out
        }
        const gpu = laid((await held.frame(frame, W)).ops[0] as ImageOp)
        return { gpu, at: (x: number, y: number) => [0, 1, 2].map((c) => gpu[(y * W + x) * 3 + c]!), cpu: () => laid(frame.ops[0] as ImageOp) }
    }
    const apart = (a: Float32Array, b: Float32Array) => a.reduce((sum, v, k) => sum + Math.abs(v - b[k]!), 0) / a.length

    it('means the same as on the CPU: light, shadows, textures, glass, lamps, instances and a mirror', async () => {
        const red = { color: '#b8372e', rough: 0.45 }, checks = { texture: (u: number, v: number) => (Math.floor(u * 40) + Math.floor(v * 40)) % 2 ? 0.5 : 1 }
        const day = await both([ground(checks), part3d(ball(0.9), red, pose3d({ at: [-1.2, 0, 0.9] })), part3d(box(1.2, 1.2, 1.2, 0.06), { color: '#3a6ea8', rough: 0.7 }, pose3d({ at: [1.4, 0.4, 0.6], turn: [0, 0, 0.5] })), part3d(lathe([[0.4, 0], [0.5, 1]]), { color: '#dff2ff', clear: () => 0.3 }, pose3d({ at: [0.1, -1.6, 0] }))])
        expect(apart(day.gpu, day.cpu())).toBeLessThan(2.5)
        const night: Partial<Solid3DOptions> = { sun: null, tone: 'film', sky: { top: '#303850', horizon: '#202838', ground: '#101010', strength: 0.5 }, lights: [{ at: [1, -1, 2.4], reach: 7, size: 0.2, shadow: true }] }
        const lamp = await both([ground(), part3d(ball(0.8), red, pose3d({ at: [0, 0, 0.8] })), instances3d(ball(0.15), { color: '#40c0ff' }, 12, (i) => ({ at: [(i - 5.5) * 0.5, -1.4, 0.15], glow: i % 3 }))], night)
        expect(apart(lamp.gpu, lamp.cpu())).toBeLessThan(3.5)
        const mirror = await both([floor3d({ radius: 14, rough: 0.2, mirror: 0.6 }), part3d(box(1, 1, 1), { color: '#ffb040', glow: 2 }, pose3d({ at: [0, 0, 1.2] }))], { ...night, lights: [] })
        expect(apart(mirror.gpu, mirror.cpu())).toBeLessThan(3)
    })

    it('gives the same bytes each time, whatever was drawn before', async () => {
        const parts = [ground({ texture: (u: number, v: number) => 0.7 + 0.3 * Math.sin(u * 90 + v * 60) }), rig3d([part3d(box(3, 0.2, 0.2), { color: '#c8ced8', metal: 1, rough: 0.3 })], (t) => pose3d({ at: [0, 0, 1.2], turn: [0, 0, t * 20] }), { shutter: 1 / 50 })]
        const first = await both(parts, {}, 0.5)
        await both([part3d(ball(1), { color: '#fff', texture: (u: number) => u })], { eye: [0, -3, 1] }, 1)
        await both(parts, {}, 1.5)
        const again = await new Promise<Float32Array>((resolve) => { const fresh = new GpuPictures(); void compileFilm(film({ width: W, height: H, fps: 10, bloom: 0, background: '#000000' }, (s) => { s.add(solid3d(VIEW).add(...parts)); s.wait(2) })).then(async (compiled) => { const { pixels } = ((await fresh.frame(compiled.frame(0.5), W)).ops[0] as ImageOp).image; await fresh.close(); resolve(Float32Array.from(pixels!.data)) }) })
        expect(again.length).toBeGreaterThan(0)
        const second = await both(parts, {}, 0.5)
        expect(apart(first.gpu, second.gpu)).toBe(0)
    })

    it('draws a field with the depth and the shadows of the meshes, and names the line of GLSL that is wrong', async () => {
        const field = field3d({ distance: 'sdSphere(p, 1.0)', material: { color: '#b8372e', rough: 0.7 }, bound: 1.05 }, pose3d({ at: [0, 0, 1] })), mesh = part3d(ball(1, { sides: 128, rings: 64 }), { color: '#b8372e', rough: 0.7 }, pose3d({ at: [0, 0, 1] }))
        const a = await both([ground(), field, part3d(box(0.4, 2.6, 0.4), { color: '#3a6ea8' }, pose3d({ at: [0.4, 0, 1.2] }))]), b = await both([ground(), mesh, part3d(box(0.4, 2.6, 0.4), { color: '#3a6ea8' }, pose3d({ at: [0.4, 0, 1.2] }))])
        expect(apart(a.gpu, b.gpu)).toBeLessThan(0.8)
        await expect(both([field3d({ distance: 'float map(vec3 p) {\n    return sdSpheer(p, 1.0);\n}', material: { color: '#fff' }, bound: 1 })])).rejects.toThrow(/field3d: the GLSL does not compile[\s\S]*line 2[\s\S]*sdSpheer/)
    })

    it('shows light in the air, and blurs what is out of focus', async () => {
        const dark: Partial<Solid3DOptions> = { sun: null, sky: { top: '#000', horizon: '#000', ground: '#000', strength: 0 }, lights: [{ at: [0, 0, 3], reach: 8, strength: 3, aim: [0, 0, 0], cone: 0.5 }], exposure: 2, corners: 0 }
        const without = await both([ground()], dark), air = await both([ground()], { ...dark, air: { sight: 20, uneven: 0 } })
        // Beside the place where the lamp shines on the ground, over the horizon.
        expect(without.at(160, 50)[0]).toBeLessThan(2)
        expect(air.at(160, 50)[0]).toBeGreaterThan(8)
        const edge = (list: { at(x: number, y: number): number[] }) => { let most = 0; for (let x = 60; x < 260; x++) most = Math.max(most, Math.abs(list.at(x, 90)[0]! - list.at(x + 1, 90)[0]!)); return most }
        const wall = [part3d(sheet((u, v): Vec3 => [u * 20 - 10, 6, v * 12 - 2], 2, 2), { color: '#ffffff', rough: 1, texture: (u: number) => (u * 10 % 1 > 0.5 ? 1 : 0.05) })]
        expect(edge(await both(wall, { focus: [0, -4, 1], aperture: 0.6 }))).toBeLessThan(edge(await both(wall, { focus: [0, 6, 1], aperture: 0.6 })) * 0.5)
    })
})
