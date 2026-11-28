import { describe, expect, it } from 'vitest'
import {
    ball, block, capsule, compileFilm, drawSolids, extrude, film, lathe, loft, merge, mulPose, pose, rectPath, rig, sheet, solid, solid3d, tube, STILL,
    type Mesh, type Solid, type Solid3DOptions, type Vec3,
} from '../src/stage'

/** The volume that a mesh closes. Its sign does not matter: the normals say which side is out. */
const volume = (mesh: Mesh) => {
    let sum = 0
    for (let t = 0; t < mesh.i.length; t += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((j) => mesh.p[mesh.i[t + k]! * 3 + j]!)) as [number[], number[], number[]]
        const n = [0, 1, 2].map((j) => [0, 1, 2].reduce((all, k) => all + mesh.n[mesh.i[t + k]! * 3 + j]!, 0))
        const cross = [(b[1]! - a[1]!) * (c[2]! - a[2]!) - (b[2]! - a[2]!) * (c[1]! - a[1]!), (b[2]! - a[2]!) * (c[0]! - a[0]!) - (b[0]! - a[0]!) * (c[2]! - a[2]!), (b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!)]
        const out = cross[0]! * n[0]! + cross[1]! * n[1]! + cross[2]! * n[2]! >= 0 ? 1 : -1
        sum += out * (a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) - a[1]! * (b[0]! * c[2]! - b[2]! * c[0]!) + a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!)) / 6
    }
    return sum
}

describe('the meshes of solids', () => {
    it('are closed, with normals that look out', () => {
        expect(volume(block(2, 3, 4))).toBeCloseTo(24, 3)
        expect(volume(block(2, 3, 4, 0.2))).toBeGreaterThan(22)
        expect(volume(block(2, 3, 4, 0.2))).toBeLessThan(24)
        expect(volume(ball(1, { sides: 64, rings: 32 }))).toBeCloseTo(4.15, 1)
        expect(volume(tube([[0, 0, 0], [0, 0, 5]], 1, { sides: 64 }))).toBeCloseTo(Math.PI * 5, 1)
        expect(volume(tube([[0, 0, 0], [5, 0, 0]], 1, { sides: 64, flat: 0.5 }))).toBeCloseTo(Math.PI * 2.5, 1)
        expect(volume(capsule([0, 0, 0], [0, 3, 0], 1, 1, { sides: 48, rings: 16 }))).toBeCloseTo(Math.PI * 3 + 4.19, 0)
        expect(volume(extrude(rectPath(0, 0, 2, 3), 4))).toBeCloseTo(24, 4)
        // A ring with a hole.
        expect(volume(extrude([...rectPath(-2, -2, 4, 4), ...rectPath(-1, -1, 2, 2)], 1))).toBeCloseTo(12, 4)
        expect(volume(lathe([[0, 0], [1, 0], [1, 2], [0, 2]], { sides: 96 }))).toBeGreaterThan(4)
        expect(volume(loft([[[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], [[0, 0, 2], [1, 0, 2], [1, 1, 2], [0, 1, 2]]] as Vec3[][]))).toBeCloseTo(2, 4)
    })

    it('do not twist along a tube that turns', () => {
        const ring = tube(Array.from({ length: 40 }, (_, i) => [Math.cos(i / 6), Math.sin(i / 6), i / 20] as Vec3), 0.1, { sides: 8, caps: false })
        for (let s = 0; s + 1 < 40; s++) {
            const at = (k: number) => [0, 1, 2].map((j) => ring.p[(s * 9 + k) * 3 + j]!)
            expect(Math.hypot(...[0, 1, 2].map((j) => at(0)[j]! - at(9)[j]!))).toBeLessThan(0.3)
        }
    })

    it('move, turn and join', () => {
        const turned = merge([block(2, 2, 2), pose({ at: [10, 0, 0], turn: [0, 0, Math.PI / 2], scale: 2 })])
        const xs = Array.from(turned.p).filter((_, i) => i % 3 === 0)
        expect(Math.min(...xs)).toBeCloseTo(8, 5)
        expect(volume(turned)).toBeCloseTo(64, 3)
        const both = mulPose(pose({ at: [1, 0, 0] }), pose({ turn: [0, 0, Math.PI / 2], at: [0, 2, 0] }))
        expect([both[3], both[7]]).toEqual([1, 2])
        expect(mulPose(STILL, STILL)).toEqual([...STILL])
    })
})

const FRONT: Solid3DOptions = { eye: [0, -10, 0], target: [0, 0, 0], lens: 1000, detail: 1, corners: 0, sun: { from: [0, -1, 0], color: '#ffffff', strength: 1 }, sky: { top: '#000000', horizon: '#000000', ground: '#000000' } }
const draw = (parts: Solid[], options: Solid3DOptions = FRONT, time = 0) => {
    const picture = drawSolids(parts, options, 400, 300, time)
    return (x: number, y: number): number[] => {
        if (!picture) return [0, 0, 0, 0]
        const px = Math.floor(x - picture.x), py = Math.floor(y - picture.y), { width, height, data } = picture.pixels
        return px < 0 || py < 0 || px >= width || py >= height ? [0, 0, 0, 0] : [...data.subarray((py * width + px) * 4, (py * width + px) * 4 + 4)]
    }
}
const paint = (color: string, more: object = {}) => ({ color, rough: 1, ...more })

describe('a picture of solids', () => {
    it('draws a thing at its place and its size, and nothing around it', () => {
        const at = draw([solid(block(1, 1, 1), paint('#ff0000'))])
        expect(at(0, 0)[3]).toBe(255)
        expect(at(0, 0)[0]).toBeGreaterThan(150)
        expect(at(0, 0)[2]).toBeLessThan(40)
        // The near face is at 9.5, where one unit is 105 pixels.
        expect(at(51, 0)[3]).toBe(255)
        expect(at(55, 0)[3]).toBe(0)
        const moved = draw([solid(block(1, 1, 1), paint('#ff0000'), pose({ at: [1, 0, 0.5] }))])
        expect(moved(100, -50)[3]).toBe(255)
        expect(moved(0, 60)[3]).toBe(0)
    })

    it('shows the near thing, at each pixel, whatever the order of the parts', () => {
        const cross = [solid(sheet((u, v): Vec3 => [u * 2 - 1, (u - 0.5) * 2, v * 2 - 1], 4, 4), paint('#ff0000')), solid(sheet((u, v): Vec3 => [u * 2 - 1, (0.5 - u) * 2, v * 2 - 1], 4, 4), paint('#0000ff'))]
        for (const parts of [cross, [...cross].reverse()]) {
            const at = draw(parts)
            expect(at(-60, 0)[0]).toBeGreaterThan(at(-60, 0)[2]!)
            expect(at(60, 0)[2]).toBeGreaterThan(at(60, 0)[0]!)
        }
    })

    it('lights what looks to the sun, and throws a shadow', () => {
        const wall = solid(sheet((u, v): Vec3 => [u * 4 - 2, 1, v * 4 - 2], 2, 2), paint('#ffffff'))
        const screen = solid(block(0.6, 0.1, 0.6), paint('#ffffff'))
        const side: Solid3DOptions = { ...FRONT, sun: { from: [-1, -1, 0], color: '#ffffff', strength: 1 }, soft: 0.01 }
        const at = draw([wall, screen], side)
        // The shadow of the screen falls one unit to the right.
        expect(at(90, 0)[0]).toBeLessThan(20)
        expect(at(-90, 0)[0]).toBeGreaterThan(150)
        const none = draw([wall, solid(block(0.6, 0.1, 0.6), paint('#ffffff', { shadow: false }))], side)
        expect(none(90, 0)[0]).toBeGreaterThan(150)
        // A floor that is only a shadow.
        const caught = draw([solid(sheet((u, v): Vec3 => [u * 4 - 2, 1, v * 4 - 2], 2, 2), paint('#ffffff', { catcher: true })), screen], side)
        expect(caught(-90, 0)[3]).toBeLessThan(10)
        expect(caught(90, 0)[3]).toBeGreaterThan(200)
    })

    it('lets light through a cloth, draws a clear thing over what is behind it, and reads a texture', () => {
        const behind: Solid3DOptions = { ...FRONT, sun: { from: [0, 1, 0], color: '#ffffff', strength: 1 } }
        const cloth = (through: number) => draw([solid(sheet((u, v): Vec3 => [u - 0.5, 0, v - 0.5], 2, 2), paint('#ffffff', { through }))], behind)(0, 0)[0]!
        expect(cloth(0)).toBeLessThan(10)
        expect(cloth(0.6)).toBeGreaterThan(100)
        const glass = draw([solid(block(1, 0.1, 1), paint('#ff0000'), pose({ at: [0, 1, 0] })), solid(sheet((u, v): Vec3 => [u - 0.5, 0, v - 0.5], 2, 2), paint('#0000ff', { clear: () => 0.5 }))])
        expect(glass(0, 0)[0]).toBeGreaterThan(60)
        expect(glass(0, 0)[2]).toBeGreaterThan(60)
        const halves = draw([solid(sheet((u, v): Vec3 => [u - 0.5, 0, v - 0.5], 2, 2), paint('#ffffff', { texture: (u: number) => (u < 0.5 ? 1 : [0, 1, 0]) }))])
        expect(halves(-30, 0)[0]).toBeGreaterThan(100)
        expect(halves(30, 0)[0]).toBeLessThan(40)
        expect(halves(30, 0)[1]).toBeGreaterThan(100)
    })

    it('cuts what goes behind the camera, and keeps what is in front', () => {
        const floor = draw([solid(sheet((u, v): Vec3 => [u * 40 - 20, v * 40 - 20, -1], 1, 1), paint('#00ff00'))], { ...FRONT, sun: { from: [0, 0, 1], color: '#ffffff', strength: 1 } })
        expect(floor(0, 140)[1]).toBeGreaterThan(100)
        expect(floor(0, -60)[3]).toBe(0)
        expect(drawSolids([solid(block(1, 1, 1), paint('#fff'), pose({ at: [0, -20, 0] }))], FRONT, 400, 300, 0)).toBeNull()
    })

    it('moves rigs with the time, and leaves out what is not there', () => {
        const arm = rig([solid(block(0.4, 0.4, 0.4), paint('#ff0000'), pose({ at: [1, 0, 0] }))], (time) => pose({ turn: [0, time, 0] }))
        expect(draw([arm])(100, 0)[3]).toBe(255)
        expect(draw([arm], FRONT, Math.PI / 2)(0, 100)[3]).toBe(255)
        arm.visible = (time) => time < 1
        expect(draw([arm], FRONT, 2)(0, 0)[3]).toBe(0)
    })

    it('has smooth edges, and fog that takes over', () => {
        const at = draw([solid(block(1, 1, 1), paint('#ffffff'), pose({ turn: [0, 0.3, 0] }))])
        const alphas = new Set(Array.from({ length: 1200 }, (_, i) => at(i % 120, Math.floor(i / 120) * 7 - 35)[3]))
        expect([...alphas].some((value) => value! > 10 && value! < 245)).toBe(true)
        const fog = draw([solid(block(1, 1, 1), paint('#ff0000'))], { ...FRONT, fog: { color: '#0000ff', from: 0, to: 5 } })
        expect(fog(0, 0)[2]).toBeGreaterThan(fog(0, 0)[0]!)
    })

    it('is the same picture each time, and a part of a film', async () => {
        const build = () => solid3d({ ...FRONT, width: 400, height: 300, eye: (time) => [time, -10, 2] }).put(solid(ball(1), paint('#ff8800')))
        const a = build(), b = build()
        expect(Array.from(a.pictureAt(0.7)!.pixels.data)).toEqual(Array.from(b.pictureAt(0.7)!.pixels.data))
        expect(a.pictureAt(0.7)).toBe(a.pictureAt(0.7))
        let scene!: ReturnType<typeof solid3d>
        const compiled = await compileFilm(film({ width: 400, height: 300, fps: 10, bloom: 0 }, (s) => { scene = build(); s.add(scene.opacity(0.5)); s.wait(1) }))
        const ops = compiled.frame(0.5).ops
        expect(ops).toHaveLength(1)
        expect(ops[0]).toMatchObject({ kind: 'image', alpha: 0.5 })
        expect(scene.spot([0, 0, 0], 0)).toMatchObject({ scale: expect.closeTo(1000 / Math.hypot(10, 2), 3) })
        expect(scene.spot([0, -30, 0], 0)).toBeNull()
    })
})
