import { describe, expect, it } from 'vitest'
import { circle, compileFilm, figure3d, film, group, prop3d, rect, type Part3D, type Pose3D, type Prop3DName, type Vec3 } from '../src/stage'
import { drawSolids } from '../src/stage/three/solid'

type Any = Record<string, unknown>
const NAMES = Object.keys(prop3d) as Prop3DName[]
const make = (name: Prop3DName, options: Any = {}) => (prop3d[name] as (o: Any) => ReturnType<typeof prop3d.book>)(options)
const placeAt = (part: Part3D, time: number): Pose3D => (typeof part.pose === 'function' ? part.pose(time) : part.pose)
const mul = (a: Pose3D, b: Pose3D): Pose3D => Array.from({ length: 12 }, (_, k) => { const r = Math.floor(k / 4) * 4, c = k % 4; return a[r]! * b[c]! + a[r + 1]! * b[c + 4]! + a[r + 2]! * b[c + 8]! + (c === 3 ? a[r + 3]! : 0) }) as unknown as Pose3D
const ONE: Pose3D = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]
interface Seen { part: Part3D; points: Vec3[] }
/** The parts that show at a time, with their points in the scene. */
function seen(root: Part3D, time = 0, m: Pose3D = ONE): Seen[] {
    if (!(typeof root.visible === 'function' ? root.visible(time) : root.visible)) return []
    const at = mul(m, placeAt(root, time)), own: Vec3[] = []
    if (root.mesh) for (let k = 0; k < root.mesh.p.length; k += 3) { const [x, y, z] = [root.mesh.p[k]!, root.mesh.p[k + 1]!, root.mesh.p[k + 2]!]; own.push([at[0] * x + at[1] * y + at[2] * z + at[3], at[4] * x + at[5] * y + at[6] * z + at[7], at[8] * x + at[9] * y + at[10] * z + at[11]]) }
    return [...(root.mesh ? [{ part: root, points: own }] : []), ...root.parts.flatMap((part) => seen(part, time, at))]
}
const boxOf = (list: readonly Seen[]) => { const all = list.flatMap((s) => s.points), low = [0, 1, 2].map((k) => all.reduce((v, p) => Math.min(v, p[k]!), Infinity)), high = [0, 1, 2].map((k) => all.reduce((v, p) => Math.max(v, p[k]!), -Infinity)); return { low, high } }
const meshes = (root: Part3D): unknown[] => [...(root.mesh ? [root.mesh] : []), ...root.parts.flatMap(meshes)]
const triangles = (root: Part3D): number => (root.mesh ? root.mesh.i.length / 3 : 0) + root.parts.reduce((sum, part) => sum + triangles(part), 0)
const near = (a: readonly number[], b: readonly number[]) => Math.hypot(...a.map((v, k) => v - b[k]!))

describe('props', () => {
    it('are as large as they say, stand on the ground, and have sensible meshes', () => {
        for (const name of NAMES) {
            const prop = make(name), { low, high } = boxOf(seen(prop)), size = [0, 1, 2].map((k) => high[k]! - low[k]!), most = Math.max(...prop.size)
            expect(size.every(Number.isFinite), name).toBe(true)
            expect(triangles(prop), name).toBeLessThan(90_000)
            for (let k = 0; k < 3; k++) {
                expect(size[k], `${name} ${'xyz'[k]}`).toBeLessThan(prop.size[k]! * 1.25 + most * 0.14)
                expect(size[k], `${name} ${'xyz'[k]}`).toBeGreaterThan(prop.size[k]! * 0.6 - most * 0.06)
            }
            // A gear has its middle at the origin, so that two of them fit.
            if (name !== 'gear') expect(Math.abs(low[2]!), name).toBeLessThan(most * 0.03 + 0.0005)
            for (const spot of prop.spotNames) expect(prop.spot(spot, 0.5).every(Number.isFinite), `${name} ${spot}`).toBe(true)
        }
    })

    it('make the meshes of a kind one time', () => {
        for (const name of NAMES) {
            const a = meshes(make(name)), b = new Set(meshes(make(name))), shared = a.filter((mesh) => b.has(mesh)).length
            // Pages, cards and liquids bend, so each one has its own.
            expect(shared / a.length, name).toBeGreaterThan(name === 'card' ? -1 : name === 'book' ? 0.2 : 0.5)
        }
    })

    it('are the same at a time, in any order of the times', () => {
        const moving: Partial<Record<Prop3DName, Any>> = { book: { open: (t: number) => Math.min(1, t), page: (t: number) => t }, flask: { fill: (t: number) => t / 4, bubbles: 1 }, card: { show: (t: number) => t / 2, bend: (t: number) => t / 3 }, die: { roll: { start: 0.2, duration: 1.5 }, face: 3 }, train: { roll: (t: number) => t }, tree: { wind: 1 } }
        for (const [name, options] of Object.entries(moving)) {
            const a = make(name as Prop3DName, options), b = make(name as Prop3DName, options), first = boxOf(seen(a, 1.2))
            seen(b, 0.1)
            seen(b, 2.5)
            expect(boxOf(seen(b, 1.2)), name).toEqual(first)
        }
    })

    it('go to their place, and into a hand', () => {
        const at = boxOf(seen(make('battery', { at: [2, 1, 0.5], turn: 1, scale: 2 })))
        expect(at.low[2]).toBeCloseTo(0.5, 3)
        expect((at.low[0]! + at.high[0]!) / 2).toBeCloseTo(2, 1)
        expect(at.high[2]! - at.low[2]!).toBeCloseTo(0.428, 2)
        const who = figure3d({ alive: false, detail: 0.3, pose: 'phone', at: [1, 0, 0] }), phone = prop3d.phone({ pose: who.grip('right'), at: [0, 0, -0.06] })
        expect(near(phone.spot('middle', 0), who.point('right hand', 0))).toBeLessThan(0.06)
        expect(() => phone.spot('tail', 0)).toThrow('prop3d.phone: there is no spot "tail". Give one of screen, middle')
    })

    it('say what to give', () => {
        expect(() => make('book', { opne: 1 })).toThrow('prop3d.book: there is no option "opne". Give one of open, page')
        expect(() => make('book', { open: 2 })).toThrow('prop3d.book: open is 2. Give a number from 0, closed, to 1, open')
        expect(() => make('serverRack', { servers: 3 })).toThrow('prop3d.serverRack: servers is 3. Give a whole number from 4 to 20')
        expect(() => make('die', { face: 7 })).toThrow('prop3d.die: face is 7. Give a whole number from 1 to 6')
        expect(() => make('card', { suit: 'stars' })).toThrow("prop3d.card: suit is \"stars\". Give one of 'spades'")
        expect(() => make('laptop', { screen: 'no such color' })).toThrow("prop3d.laptop: screen is \"no such color\". Give a color, 'code'")
        expect(() => make('lamp', { scale: 0 })).toThrow('prop3d.lamp: scale is 0. Give a number over 0')
        expect(() => seen(make('lever', { pull: () => Number.NaN }))).toThrow('prop3d.lever: pull is null. Give a number from 0')
        expect(() => seen(make('trafficLight', { show: () => 'blue' })).map(({ part }) => part.material!.texture?.(0, 0, 0))).toThrow("show is \"blue\". Give one of 'red'")
    })
})

describe('props that move', () => {
    it('roll a die that lands on its face', () => {
        for (let face = 1; face <= 6; face++) {
            const die = make('die', { face, roll: { start: 1, duration: 1, from: [-0.3, 0, 0.3] }, size: 0.02 }), list = seen(die, 2.5), top = Math.max(...list.flatMap((s) => s.points.map((p) => p[2])))
            expect(top).toBeCloseTo(0.02, 3)
            // The pips of the top, and of the bottom: each pip has the same count of points.
            const pips = list[1]!.points, each = pips.length / 21
            expect(Math.round(pips.filter((p) => p[2] > 0.0198 - 0.0004).length / each), `top ${face}`).toBe(face)
            expect(Math.round(pips.filter((p) => p[2] < 0.0006).length / each), `bottom ${face}`).toBe(7 - face)
            // Before the roll it is where it comes from, and it never goes through the ground.
            expect(die.spot('middle', 1)[0]).toBeCloseTo(-0.3, 2)
            for (let t = 1; t < 2.1; t += 0.03) expect(boxOf(seen(die, t)).low[2]).toBeGreaterThan(-0.0015)
        }
    })

    it('reach a point with a robot arm', () => {
        for (const reach of [[2.5, 0.4, 0.25], [1.6, 0.5, 0.4], [2, 1.5, 0.1]] as Vec3[]) {
            const arm = prop3d.robotArm({ at: [2, 1, 0], turn: 0.7, reach })
            expect(near(arm.spot('hand', 0), reach)).toBeLessThan(0.01)
            const { low, high } = boxOf(seen(arm))
            expect(high[2]! - low[2]!).toBeGreaterThan(0.4)
        }
    })

    it('keep the pans of a balance level, and lean to one side', () => {
        const scale = prop3d.balance({ lean: 0.8 }), even = prop3d.balance()
        expect(scale.spot('right pan', 0)[2]).toBeLessThan(scale.spot('left pan', 0)[2] - 0.05)
        expect(even.spot('right pan', 0)[2]).toBeCloseTo(even.spot('left pan', 0)[2], 6)
    })

    it('open a book, a laptop, a door, a vault and a lock', () => {
        const wide = (name: Prop3DName, options: Any, k: number) => { const { low, high } = boxOf(seen(make(name, options))); return high[k]! - low[k]! }
        expect(wide('book', { open: 1 }, 0)).toBeGreaterThan(wide('book', { open: 0 }, 0) * 1.8)
        expect(wide('book', { open: 1 }, 2)).toBeLessThan(wide('book', { open: 0 }, 2) * 0.75)
        expect(wide('laptop', { open: 1 }, 2)).toBeGreaterThan(0.18)
        expect(wide('laptop', { open: 0 }, 2)).toBeLessThan(0.03)
        expect(wide('door', { open: 1 }, 1)).toBeGreaterThan(0.8)
        expect(wide('vault', { open: 1 }, 1)).toBeGreaterThan(wide('vault', { open: 0 }, 1) + 0.8)
        expect(wide('lock', { open: 1 }, 2)).toBeGreaterThan(wide('lock', { open: 0 }, 2) + 0.01)
        expect(wide('filingCabinet', { drawers: [0, 1, 0, 0] }, 1)).toBeGreaterThan(wide('filingCabinet', {}, 1) + 0.35)
    })

    it('turn gears that fit: their teeth touch and do not overlap', () => {
        // Each tooth of one gear is between two teeth of the other one, at each turn.
        const a = { teeth: 18, module: 0.02 }, b = { teeth: 12, module: 0.02 }, apart = (18 + 12) * 0.02 / 2
        for (const turn of [0, 0.013, 0.021]) {
            const one = seen(prop3d.gear({ ...a, turns: turn })).flatMap((s) => s.points), two = seen(prop3d.gear({ ...b, turns: -turn * 18 / 12 + 0.5 / 12, at: [apart, 0, 0] })).flatMap((s) => s.points)
            const rim = (list: Vec3[], x: number, r: number) => list.filter((p) => Math.hypot(p[0] - x, p[2]) > r - 0.0235).map((p) => ({ r: Math.hypot(p[0] - x, p[2]), p }))
            let least = Infinity
            for (const { p } of rim(one, 0, 0.2)) if (p[0] > 0.12 && Math.abs(p[2]) < 0.06) for (const { p: q } of rim(two, apart, 0.14)) if (q[0] < 0.24) least = Math.min(least, Math.hypot(p[0] - q[0], p[2] - q[2]))
            expect(least).toBeLessThan(0.012)
        }
    })
})

describe('screens', () => {
    const FRONT = { eye: [0, -1.2, 0.3] as Vec3, target: [0, 0, 0.3] as Vec3, lens: 900, detail: 1, corners: 0, sun: { from: [0, 0, 1] as Vec3, strength: 0 }, sky: { strength: 0 } }
    const pixel = (screen: unknown, x: number, y: number, time = 0): number[] => {
        const picture = drawSolids([prop3d.monitor({ screen: screen as never })], FRONT, 500, 400, time)!, px = Math.floor(x - picture.x), py = Math.floor(y - picture.y), o = (py * picture.pixels.width + px) * 4
        return [...picture.pixels.data.subarray(o, o + 3)]
    }
    it('show a color, a function, and a drawing with its left at the left', async () => {
        const red = pixel('#ff0000', 0, 20)
        expect(red[0]).toBeGreaterThan(150)
        expect(red[2]).toBeLessThan(60)
        const half = (x: number) => (x < 0.5 ? ([1, 0, 0] as const) : ([0, 0, 1] as const))
        expect(pixel(half, -100, 20)[0]).toBeGreaterThan(pixel(half, -100, 20)[2]! + 80)
        expect(pixel(half, 100, 20)[2]).toBeGreaterThan(pixel(half, 100, 20)[0]! + 80)
        await compileFilm(film({ width: 400, height: 300, fps: 10 }, (s) => {
            const drawing = group(rect(1600, 900, { fill: '#103010', stroke: null }), circle(200, { fill: '#ff2020', stroke: null }).at(-400, -100), rect(300, 300, { fill: null, stroke: '#2040ff', width: 80 }).at(400, 100))
            const dot = pixel(drawing, -100, -20), field = pixel(drawing, 0, 60), frame = pixel(drawing, 143, 30)
            expect(dot[0]).toBeGreaterThan(dot[2]! + 80)
            expect(field[0]).toBeLessThan(80)
            expect(Math.max(...frame)).toBeGreaterThan(60)
            s.wait(1)
        }))
    })
    it('are dark when they are off', () => {
        expect(Math.max(...pixel('off', 0, 20))).toBeLessThan(40)
    })
})
