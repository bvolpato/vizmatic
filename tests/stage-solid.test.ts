import { describe, expect, it } from 'vitest'
import { compileFilm, film, mesh3d, part3d, pose3d, rectPath, rig3d, solid3d, text, type Mesh3D, type Part3D, type Solid3DOptions, type Vec3 } from '../src/stage'
import { drawSolids } from '../src/stage/three/solid'
import { reverseRing, transformPath } from '../src/stage/geometry'

const { ball, box, capsule, extrude, lathe, loft, merge, sheet, tube } = mesh3d

/** The volume that a mesh closes. Its sign does not matter: the normals say which side is out. */
const volume = (mesh: Mesh3D) => {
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
        expect(volume(box(2, 3, 4))).toBeCloseTo(24, 3)
        expect(volume(box(2, 3, 4, 0.2))).toBeGreaterThan(22)
        expect(volume(box(2, 3, 4, 0.2))).toBeLessThan(24)
        expect(volume(ball(1, { sides: 64, rings: 32 }))).toBeCloseTo(4.15, 1)
        expect(volume(tube([[0, 0, 0], [0, 0, 5]], 1, { sides: 64 }))).toBeCloseTo(Math.PI * 5, 1)
        expect(volume(tube([[0, 0, 0], [5, 0, 0]], 1, { sides: 64, flat: 0.5 }))).toBeCloseTo(Math.PI * 2.5, 1)
        expect(volume(capsule([0, 0, 0], [0, 3, 0], 1, 1, { sides: 48, rings: 16 }))).toBeCloseTo(Math.PI * 3 + 4.19, 0)
        expect(volume(extrude(rectPath(0, 0, 2, 3), 4))).toBeCloseTo(24, 4)
        // A ring with a hole.
        expect(volume(extrude([...rectPath(-2, -2, 4, 4), reverseRing(rectPath(-1, -1, 2, 2)[0]!)], 1))).toBeCloseTo(12, 4)
        // Two outlines of a letter that overlap are one shape.
        expect(volume(extrude([...rectPath(0, 0, 4, 1), ...rectPath(1, -2, 1, 5)], 1))).toBeCloseTo(4 + 5 - 1, 4)
        expect(volume(lathe([[0, 0], [1, 0], [1, 2], [0, 2]], { sides: 96 }))).toBeGreaterThan(4)
        expect(volume(loft([[[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], [[0, 0, 2], [1, 0, 2], [1, 1, 2], [0, 1, 2]]] as Vec3[][]))).toBeCloseTo(2, 4)
    })

    it('has no hole and no lost part in a letter', async () => {
        await compileFilm(film({ width: 400, height: 300, fps: 10 }, (s) => {
            for (const weight of [400, 700] as const) for (const char of 'ADKPe$&8gø') {
                const glyph = text(char, { size: 100, weight }).chars[0]!, path = glyph.get('path')!, made = extrude(transformPath(path, [1, 0, 0, 1, 0, 0]), 10)
                // The two flat sides have the same area, and the volume is the area times the depth.
                let area = 0
                for (let t = 0; t < made.i.length; t += 3) {
                    if (made.n[made.i[t]! * 3 + 2] !== 1) continue
                    const [a, b, c] = [0, 1, 2].map((k) => [made.p[made.i[t + k]! * 3]!, made.p[made.i[t + k]! * 3 + 1]!]) as [number[], number[], number[]]
                    area += Math.abs((b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!)) / 2
                }
                expect(volume(made) / (area * 10), `${char} ${weight}`).toBeCloseTo(1, 2)
                expect(area).toBeGreaterThan(300)
            }
            s.wait(1)
        }))
    })

    it('says what to give', () => {
        expect(() => sheet(3 as never)).toThrow('mesh3d.sheet: give a function of u and v')
        expect(() => tube([[0, 0, 0]], 1)).toThrow('mesh3d.tube: give two or more points')
        expect(() => lathe([[1, 0]])).toThrow('mesh3d.lathe: give two or more points of [radius, height]')
        expect(() => lathe([[1, 0], [1, 1]], { sides: 2 })).toThrow('mesh3d.lathe: sides is 2. Give a whole number of 3 or more')
        expect(() => extrude(rectPath(0, 0, 1, 1), 0)).toThrow('mesh3d.extrude: give a depth over 0')
        expect(() => part3d(null as never, { color: '#fff' })).toThrow('part3d: the mesh is null')
        expect(() => part3d(box(1, 1, 1), {} as never)).toThrow('Give one with a color')
        expect(() => part3d(box(1, 1, 1), { color: '#fff' }, { at: [0, 0, 0] } as never)).toThrow('Give pose3d({ at: [x, y, z]')
        expect(() => rig3d(part3d(box(1, 1, 1), { color: '#fff' }) as never)).toThrow('rig3d: the parts are')
        expect(() => solid3d({ eye: [0, -5, 0], target: [0, 0, 0] }).add(box(1, 1, 1) as never)).toThrow('a mesh with no material')
        expect(() => solid3d({ eye: [0, 0, 0], target: [0, 0, 0], width: 10, height: 10 }).add(part3d(box(1, 1, 1), { color: '#fff' })).pictureAt(0)).toThrow('the eye and the target are at one place')
        expect(() => solid3d({ eye: [Number.NaN, 0, 0], target: [0, 0, 0], width: 10, height: 10 }).add(part3d(box(1, 1, 1), { color: '#fff' })).pictureAt(0)).toThrow('Give points [x, y, z]')
    })

    it('do not twist along a tube that turns', () => {
        const ring = tube(Array.from({ length: 40 }, (_, i) => [Math.cos(i / 6), Math.sin(i / 6), i / 20] as Vec3), 0.1, { sides: 8, caps: false })
        for (let s = 0; s + 1 < 40; s++) {
            const at = (k: number) => [0, 1, 2].map((j) => ring.p[(s * 9 + k) * 3 + j]!)
            expect(Math.hypot(...[0, 1, 2].map((j) => at(0)[j]! - at(9)[j]!))).toBeLessThan(0.3)
        }
    })

    it('move, turn and join', () => {
        const turned = merge([box(2, 2, 2), pose3d({ at: [10, 0, 0], turn: [0, 0, Math.PI / 2], scale: 2 })])
        const xs = Array.from(turned.p).filter((_, i) => i % 3 === 0)
        expect(Math.min(...xs)).toBeCloseTo(8, 5)
        expect(volume(turned)).toBeCloseTo(64, 3)
        const both = pose3d({ at: [1, 0, 0] }, { turn: [0, 0, Math.PI / 2], at: [0, 2, 0] })
        expect([both[3], both[7]]).toEqual([1, 2])
        expect(pose3d(pose3d(), {})).toEqual(pose3d())
        expect(() => pose3d({ at: [0, 1] as never })).toThrow('pose3d: at is [0,1]')
        expect(() => pose3d([1, 2, 3] as never)).toThrow('pose3d: a move is [1,2,3]')
    })
})

const FRONT: Solid3DOptions = { eye: [0, -10, 0], target: [0, 0, 0], lens: 1000, detail: 1, corners: 0, sun: { from: [0, -1, 0], color: '#ffffff', strength: 1 }, sky: { top: '#000000', horizon: '#000000', ground: '#000000' } }
const draw = (parts: Part3D[], options: Solid3DOptions = FRONT, time = 0) => {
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
        const at = draw([part3d(box(1, 1, 1), paint('#ff0000'))])
        expect(at(0, 0)[3]).toBe(255)
        expect(at(0, 0)[0]).toBeGreaterThan(150)
        expect(at(0, 0)[2]).toBeLessThan(40)
        // The near face is at 9.5, where one unit is 105 pixels.
        expect(at(51, 0)[3]).toBe(255)
        expect(at(55, 0)[3]).toBe(0)
        const moved = draw([part3d(box(1, 1, 1), paint('#ff0000'), pose3d({ at: [1, 0, 0.5] }))])
        expect(moved(100, -50)[3]).toBe(255)
        expect(moved(0, 60)[3]).toBe(0)
    })

    it('shows the near thing, at each pixel, whatever the order of the parts', () => {
        const cross = [part3d(sheet((u, v): Vec3 => [u * 2 - 1, (u - 0.5) * 2, v * 2 - 1], 4, 4), paint('#ff0000')), part3d(sheet((u, v): Vec3 => [u * 2 - 1, (0.5 - u) * 2, v * 2 - 1], 4, 4), paint('#0000ff'))]
        for (const parts of [cross, [...cross].reverse()]) {
            const at = draw(parts)
            expect(at(-60, 0)[0]).toBeGreaterThan(at(-60, 0)[2]!)
            expect(at(60, 0)[2]).toBeGreaterThan(at(60, 0)[0]!)
        }
    })

    it('lights what looks to the sun, and throws a shadow', () => {
        const wall = part3d(sheet((u, v): Vec3 => [u * 4 - 2, 1, v * 4 - 2], 2, 2), paint('#ffffff'))
        const screen = part3d(box(0.6, 0.1, 0.6), paint('#ffffff'))
        const side: Solid3DOptions = { ...FRONT, sun: { from: [-1, -1, 0], color: '#ffffff', strength: 1 }, soft: 0.01 }
        const at = draw([wall, screen], side)
        // The shadow of the screen falls one unit to the right.
        expect(at(90, 0)[0]).toBeLessThan(20)
        expect(at(-90, 0)[0]).toBeGreaterThan(150)
        const none = draw([wall, part3d(box(0.6, 0.1, 0.6), paint('#ffffff', { shadow: false }))], side)
        expect(none(90, 0)[0]).toBeGreaterThan(150)
        // A floor that is only a shadow.
        const caught = draw([part3d(sheet((u, v): Vec3 => [u * 4 - 2, 1, v * 4 - 2], 2, 2), paint('#000000', { catcher: 0.9 })), screen], side)
        expect(caught(-90, 0)[3]).toBeLessThan(10)
        expect(caught(90, 0)[3]).toBeGreaterThan(200)
    })

    it('throws no shadow on itself where the sun is in front of it, and soft edges that are as soft as they say', () => {
        const low: Solid3DOptions = { ...FRONT, eye: [0, -10, 6], target: [0, 0, 0], sun: { from: [-1, -0.2, 0.36], color: '#ffffff', strength: 1 }, soft: 0.05 }
        const plate = part3d(sheet((u, v): Vec3 => [u * 4 - 2, v * 4 - 2, 0], 8, 8), paint('#ffffff'))
        const bright = draw([plate], { ...low })(0, 0)[0]!
        const alone = draw([part3d(sheet((u, v): Vec3 => [u * 4 - 2, v * 4 - 2, 0], 8, 8), paint('#ffffff', { shadow: false }))], low)(0, 0)[0]!
        expect(Math.abs(bright - alone)).toBeLessThan(3)
        const orb = draw([part3d(ball(1.2), paint('#ffffff'))], { ...low, sun: { from: [0, -1, 0.6], color: '#ffffff', strength: 1 } }), clean = draw([part3d(ball(1.2), paint('#ffffff', { shadow: false }))], { ...low, sun: { from: [0, -1, 0.6], color: '#ffffff', strength: 1 } })
        let wrong = 0
        for (let y = -90; y < 90; y += 3) for (let x = -90; x < 90; x += 3) if (Math.abs(orb(x, y)[0]! - clean(x, y)[0]!) > 8) wrong++
        expect(wrong).toBeLessThan(20)
        // How wide the edge of a shadow is, on a wall behind a screen.
        const edge = (soft: number) => {
            const at = draw([part3d(sheet((u, v): Vec3 => [u * 8 - 4, 1, v * 8 - 4], 2, 2), paint('#ffffff')), part3d(box(2, 0.05, 4), paint('#ffffff'), pose3d({ at: [-1, 0, 0] }))], { ...FRONT, lens: 600, sun: { from: [-1, -1, 0], color: '#ffffff', strength: 1 }, soft })
            let width = 0
            for (let x = 0; x < 150; x++) { const level = at(x, 0)[0]!; if (level > 60 && level < 150) width++ }
            return width
        }
        expect(edge(0.6)).toBeGreaterThan(edge(0.02) + 8)
    })

    it('keeps the color of a thing that looks to the sun', () => {
        const shownColor = (color: string) => draw([part3d(sheet((u, v): Vec3 => [u - 0.5, 0, v - 0.5], 2, 2), { color, rough: 1 })], { width: 400, height: 300, eye: [0, -10, 0], target: [0, 0, 0], lens: 1000, detail: 1, corners: 0, sun: { from: [0, -1, 0.3], color: '#ffffff' }, sky: { top: '#ffffff', horizon: '#ffffff', ground: '#ffffff' } })(0, 0)
        for (const color of ['#d08850', '#888888', '#4c70aa']) {
            const want = [1, 3, 5].map((k) => parseInt(color.slice(k, k + 2), 16)), got = shownColor(color)
            want.forEach((value, k) => expect(Math.abs(value - got[k]!), `${color} ${got}`).toBeLessThan(26))
        }
    })

    it('has the contrast of a film where the scene asks for it', () => {
        const gray = (tone: 'true' | 'film', strength: number) => draw([part3d(sheet((u, v): Vec3 => [u - 0.5, 0, v - 0.5], 2, 2), { color: '#808080', rough: 1 })], { width: 400, height: 300, eye: [0, -10, 0], target: [0, 0, 0], lens: 1000, detail: 1, corners: 0, tone, sun: { from: [0, -1, 0.3], color: '#ffffff', strength }, sky: { strength: 0.1 } })(0, 0)[0]!
        // More light in the middle, and white only far later.
        expect(gray('film', 1)).toBeGreaterThan(gray('true', 1) + 15)
        expect(gray('film', 12)).toBeLessThan(255)
        expect(() => gray('aces' as never, 1)).toThrow("Give 'true' for the colors as you give them, or 'film'")
    })

    it('lets light through a cloth, draws a clear thing over what is behind it, and reads a texture', () => {
        const behind: Solid3DOptions = { ...FRONT, sun: { from: [0, 1, 0], color: '#ffffff', strength: 1 } }
        const cloth = (through: number) => draw([part3d(sheet((u, v): Vec3 => [u - 0.5, 0, v - 0.5], 2, 2), paint('#ffffff', { through }))], behind)(0, 0)[0]!
        expect(cloth(0)).toBeLessThan(10)
        expect(cloth(0.6)).toBeGreaterThan(100)
        const glass = draw([part3d(box(1, 0.1, 1), paint('#ff0000'), pose3d({ at: [0, 1, 0] })), part3d(sheet((u, v): Vec3 => [u - 0.5, 0, v - 0.5], 2, 2), paint('#0000ff', { clear: () => 0.5 }))])
        expect(glass(0, 0)[0]).toBeGreaterThan(60)
        expect(glass(0, 0)[2]).toBeGreaterThan(60)
        const halves = draw([part3d(sheet((u, v): Vec3 => [u - 0.5, 0, v - 0.5], 2, 2), paint('#ffffff', { texture: (u: number) => (u < 0.5 ? 1 : [0, 1, 0]) }))])
        expect(halves(-30, 0)[0]).toBeGreaterThan(100)
        expect(halves(30, 0)[0]).toBeLessThan(40)
        expect(halves(30, 0)[1]).toBeGreaterThan(100)
    })

    it('cuts what goes behind the camera, and keeps what is in front', () => {
        const floor = draw([part3d(sheet((u, v): Vec3 => [u * 40 - 20, v * 40 - 20, -1], 1, 1), paint('#00ff00'))], { ...FRONT, sun: { from: [0, 0, 1], color: '#ffffff', strength: 1 } })
        expect(floor(0, 140)[1]).toBeGreaterThan(100)
        expect(floor(0, -60)[3]).toBe(0)
        expect(drawSolids([part3d(box(1, 1, 1), paint('#fff'), pose3d({ at: [0, -20, 0] }))], FRONT, 400, 300, 0)).toBeNull()
    })

    it('moves rigs with the time, and leaves out what is not there', () => {
        const arm = rig3d([part3d(box(0.4, 0.4, 0.4), paint('#ff0000'), pose3d({ at: [1, 0, 0] }))], (time) => pose3d({ turn: [0, time, 0] }))
        expect(draw([arm])(100, 0)[3]).toBe(255)
        expect(draw([arm], FRONT, Math.PI / 2)(0, 100)[3]).toBe(255)
        const copy = arm.clone()
        copy.parts.length = 0
        expect(arm.parts).toHaveLength(1)
        arm.visible = (time) => time < 1
        expect(draw([arm], FRONT, 2)(0, 0)[3]).toBe(0)
    })

    it('has smooth edges, and fog that takes over', () => {
        const at = draw([part3d(box(1, 1, 1), paint('#ffffff'), pose3d({ turn: [0, 0.3, 0] }))])
        const alphas = new Set(Array.from({ length: 1200 }, (_, i) => at(i % 120, Math.floor(i / 120) * 7 - 35)[3]))
        expect([...alphas].some((value) => value! > 10 && value! < 245)).toBe(true)
        const fog = draw([part3d(box(1, 1, 1), paint('#ff0000'))], { ...FRONT, fog: { color: '#0000ff', from: 0, to: 5 } })
        expect(fog(0, 0)[2]).toBeGreaterThan(fog(0, 0)[0]!)
    })

    it('is the same picture each time, and a part of a film', async () => {
        const build = () => solid3d({ ...FRONT, width: 400, height: 300, eye: (time) => [time, -10, 2] }).add(part3d(ball(1), paint('#ff8800')))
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
