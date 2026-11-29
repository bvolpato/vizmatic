import { describe, expect, it } from 'vitest'
import { circle, compileFilm, figure3d, film, group, linear, pose3d, prop3d, propSizes3d, rect, rig3d, text, to, type Node, type Part3D, type Prop3D, type Pose3D, type Prop3DName, type Vec3 } from '../src/stage'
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
            const prop = make(name), { low, high } = boxOf(seen(prop)), size = [0, 1, 2].map((k) => high[k]! - low[k]!), most = Math.max(...prop.size), table = propSizes3d[name]
            expect(size.every(Number.isFinite), name).toBe(true)
            expect(triangles(prop), name).toBeLessThan(90_000)
            for (let k = 0; k < 3; k++) expect(Math.abs(size[k]! - prop.size[k]!), `${name} ${'xyz'[k]}`).toBeLessThan(prop.size[k]! * 0.06 + most * 0.02)
            // The middle of its foot is at its place.
            expect(Math.abs(low[2]!), name).toBeLessThan(most * 0.012)
            const foot = seen(prop).flatMap((q) => q.points).filter((q) => q[2] < low[2]! + most * 0.05), across = [0, 1].map((k) => (foot.reduce((v, q) => Math.min(v, q[k]!), Infinity) + foot.reduce((v, q) => Math.max(v, q[k]!), -Infinity)) / 2)
            expect(Math.hypot(across[0]!, across[1]!), `${name} foot ${across.join(' ')}`).toBeLessThan(most * 0.12)
            table.size.forEach((v, k) => expect(prop.size[k]! / v, `${name} in the table`).toBeCloseTo(1, 1))
            expect([...table.spots], name).toEqual(prop.spotNames)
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
        const who = figure3d({ alive: false, detail: 0.3, pose: 'phone', at: [1, 0, 0] }), phone = prop3d.phone({ place: who.grip('right'), at: [0, 0, -0.06] })
        expect(near(phone.spot('middle', 0), who.spot('right hand', 0))).toBeLessThan(0.06)
        expect(() => phone.spot('tail', 0)).toThrow('prop3d.phone: there is no spot "tail". Give one of screen, middle')
        expect(make('battery', { scale: 2 }).size[2]).toBeCloseTo(0.428, 3)
        // In a rig, a spot is where the rig has it.
        const desk = prop3d.desk({ at: [1, 0, 0] })
        rig3d([desk], (t) => pose3d({ at: [0, 3, t] }))
        expect(desk.spot('top', 2)).toEqual([1, 3, 2.74])
        // A rig that was thrown away does not count, and many rigs around one part are not kept.
        for (let k = 0; k < 5; k++) rig3d([desk], pose3d({ at: [0, k, 0] }))
        expect(desk.spot('top', 2)).toEqual([1, 4, 0.74])
        const arm = prop3d.robotArm({ reach: [0.4, -0.4, 0.4] })
        rig3d([arm], pose3d({ scale: [1, 1, -1] }))
        rig3d([arm], pose3d({ at: [1, 0, 0] }))
        expect(drawSolids([arm], { eye: [0, -3, 1], target: [0, 0, 0.4] }, 200, 100, 0)).not.toBeNull()
    })

    it('have copies that are of their own', () => {
        for (const name of ['book', 'flask', 'robotArm', 'lamp'] as const) {
            const options: Any = { book: { open: (t: number) => Math.min(1, t) }, flask: { fill: (t: number) => t }, robotArm: { reach: (t: number) => [0.4, -0.3 - 0.2 * t, 0.3] }, lamp: { bend: (t: number) => t / 2 } }[name], prop = make(name, options), copy = prop.clone() as Prop3D
            expect(copy.spotNames).toEqual(prop.spotNames)
            expect(boxOf(seen(copy, 0.2))).toEqual(boxOf(seen(prop, 0.2)))
            copy.pose = pose3d({ at: [2, 0, 0] })
            const spot = prop.spotNames[0]!
            if (name !== 'robotArm') expect(near(copy.spot(spot, 0.6), [prop.spot(spot, 0.6)[0] + 2, prop.spot(spot, 0.6)[1], prop.spot(spot, 0.6)[2]])).toBeLessThan(1e-6)
            else expect(near(copy.spot('hand', 0.6), prop.spot('hand', 0.6))).toBeGreaterThan(0.3)
        }
    })

    it('say what to give', () => {
        expect(() => make('book', { opne: 1 })).toThrow('prop3d.book: there is no option "opne". Give one of open, page')
        expect(() => make('book', { open: 2 })).toThrow('prop3d.book: open is 2. Give a number from 0, closed, to 1, open')
        expect(() => make('serverRack', { servers: 3 })).toThrow('prop3d.serverRack: servers is 3. Give a whole number from 4 to 20')
        expect(() => make('die', { face: 7 })).toThrow('prop3d.die: face is 7. Give a whole number from 1 to 6')
        expect(() => make('card', { suit: 'stars' })).toThrow("prop3d.card: suit is \"stars\". Give one of 'spades'")
        expect(() => make('laptop', { screen: 'no such color' })).toThrow("prop3d.laptop: screen is \"no such color\". Give a color, 'code'")
        expect(() => make('lamp', { scale: 0 })).toThrow('prop3d.lamp: scale is 0. Give a number over 0')
        expect(() => seen(make('lever', { pull: () => Number.NaN }))).toThrow('prop3d.lever: pull is NaN. Give a number from 0')
        expect(() => make('phone', { place: 'hold' })).toThrow("prop3d.phone: place is \"hold\". Give a place, such as ada.grip('right')")
        expect(() => make('lamp', { color: 'no such color' })).toThrow('prop3d.lamp: color is "no such color". Give a color')
        expect(() => make('serverRack', { alarm: 0 })).toThrow('prop3d.serverRack: alarm is 0. Give the number of a machine from 1, at the top, to 16, or null')
        expect(() => make('desk').spot('top', undefined as never)).toThrow('the time of spot("top") is missing')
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

    it('have the parts of a thing where they belong', () => {
        const points = (name: Prop3DName, options: Any, t = 0) => seen(make(name, options), t)
        // A closed lock has both ends of its bow in its body, and its key goes into the front of it.
        const ends = (open: number) => { const bow = points('lock', { open }).find(({ part }) => part.material?.rough === 0.2)!.points, right = bow.filter((q) => q[0] > 0.011); return Math.min(...right.map((q) => q[2])) }
        expect(ends(0)).toBeLessThan(0.047)
        expect(ends(0.5)).toBeGreaterThan(0.051)
        const key = points('lock', { key: 0.25 }), plain = points('lock', {})
        expect(key.length).toBe(plain.length + 1)
        const inside = key[key.length - 1]!.points.map((q) => q[1])
        expect(Math.max(...inside)).toBeGreaterThan(-0.005)
        expect(Math.min(...inside)).toBeLessThan(-0.035)
        // The needle of a gauge goes from the left over the top to the right.
        const tip = (value: number) => { const needle = points('gauge', { value }).find(({ part }) => part.material?.color === '#b3261c')!.points; return needle.reduce((a, b) => (Math.hypot(b[0], b[2] - 0.14) > Math.hypot(a[0], a[2] - 0.14) ? b : a)) }
        expect(tip(0.1)[0]).toBeLessThan(-0.03)
        expect(tip(0.5)[2]).toBeGreaterThan(0.18)
        expect(tip(0.9)[0]).toBeGreaterThan(0.03)
        // A card that shows has its face up, and a coin turns over.
        for (const show of [0, 1]) {
            const [face, back] = points('card', { show, bend: 0, suit: 'hearts', rank: 'A' }), middle = (list: Vec3[]) => list.reduce((sum, q) => sum + q[2], 0) / list.length, color = face!.part.material!.texture!(0.5, 0.5, 0) as readonly number[]
            expect(color[0]).toBeGreaterThan(color[1]! * 5)
            expect(middle(face!.points) > middle(back!.points), String(show)).toBe(show === 1)
        }
        const coin = boxOf(points('coin', { flip: 0.25 }))
        expect(coin.high[2]! - coin.low[2]!).toBeCloseTo(0.03, 3)
        // The light of an alarm is at the machine that has its number.
        const rack = make('serverRack', { alarm: 5 }) as Prop3D, lights = seen(rack).find(({ part }) => part.material?.glow === 2.6)!, uv = lights.part.mesh!.uv
        const red = lights.points.filter((_q, k) => { const c = lights.part.material!.texture!(uv[k * 2]!, uv[k * 2 + 1]!, 0); return Array.isArray(c) && c[0]! > 5 && c[1]! < 0.5 })
        expect(red.length).toBeGreaterThan(20)
        for (const q of red) expect(Math.abs(q[2] - rack.spot('server 5', 0)[2])).toBeLessThan(0.02)
        // A book has its spine on the side that its pages turn around.
        for (const open of [0, 0.5, 1]) {
            const list = points('book', { open }), boards = list.filter(({ part }) => part.material?.rough === 0.5 && part.mesh!.p.length > 200), spine = boxOf(list.filter(({ part }) => part.mesh!.p.length === 90)), gap = Math.min(...boards.flatMap(({ points: p }) => p.map((q) => Math.hypot(Math.max(spine.low[0]! - q[0], 0, q[0] - spine.high[0]!), Math.max(spine.low[2]! - q[2], 0, q[2] - spine.high[2]!)))))
            expect(gap, String(open)).toBeLessThan(0.002)
            expect(spine.high[0]! - spine.low[0]!, String(open)).toBeLessThan(0.05)
        }
    })

    it('have hands of a person at their own side', () => {
        for (const name of ['laptop', 'keyboard'] as const) {
            const prop = make(name, { at: [0, -0.1, 0.74] }) as Prop3D, who = figure3d({ alive: false, detail: 0.3, at: [0, -0.5, 0], turn: Math.PI, pose: 'type', hands: { left: (t) => prop.spot('left hand', t), right: (t) => prop.spot('right hand', t) } })
            expect(Math.sign(who.spot('left hand', 0)[0]), name).toBe(Math.sign(who.spot('left shoulder', 0)[0]))
            expect(Math.sign(who.spot('right hand', 0)[0]), name).toBe(Math.sign(who.spot('right shoulder', 0)[0]))
        }
    })

    it('turn gears that fit: their teeth touch and do not overlap', () => {
        // Each tooth of one gear is between two teeth of the other one, at each turn.
        const a = { teeth: 18, module: 0.02 }, b = { teeth: 12, module: 0.02 }, apart = (18 + 12) * 0.02 / 2
        for (const turn of [0, 0.013, 0.021]) {
            const one = seen(prop3d.gear({ ...a, spin: turn })).flatMap((s) => s.points), two = seen(prop3d.gear({ ...b, spin: -turn * 18 / 12 + 0.5 / 12, at: [apart, 0, (18 - 12) * 0.02 / 2] })).flatMap((s) => s.points)
            const Z = 0.2, rim = (list: Vec3[], x: number, r: number) => list.filter((p) => Math.hypot(p[0] - x, p[2] - Z) > r - 0.0235).map((p) => ({ p }))
            let least = Infinity
            for (const { p } of rim(one, 0, 0.2)) if (p[0] > 0.12 && Math.abs(p[2] - Z) < 0.06) for (const { p: q } of rim(two, apart, 0.14)) if (q[0] < 0.24) least = Math.min(least, Math.hypot(p[0] - q[0], p[2] - q[2]))
            expect(least).toBeLessThan(0.012)
        }
    })
})

describe('screens', () => {
    const FRONT = { eye: [0, -1.2, 0.3] as Vec3, target: [0, 0, 0.3] as Vec3, lens: 900, detail: 1, corners: 0, sun: { from: [0, 0, 1] as Vec3, strength: 0 }, sky: { strength: 0 } }
    const pixel = (screen: unknown, x: number, y: number, time = 0): number[] => pixelOf(prop3d.monitor({ screen: screen as never }), x, y, time)
    const pixelOf = (monitor: Part3D, x: number, y: number, time = 0): number[] => {
        const picture = drawSolids([monitor], FRONT, 500, 400, time)!, px = Math.floor(x - picture.x), py = Math.floor(y - picture.y), o = (py * picture.pixels.width + px) * 4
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
    it('show a drawing that moves, with its dashes, its clips, its mattes, its blurs and its blends', async () => {
        await compileFilm(film({ width: 400, height: 300, fps: 10 }, (s) => {
            const back = () => rect(1600, 900, { fill: '#000000', stroke: null }), white = { fill: '#ffffff', stroke: null }
            const dot = rect(400, 900, white).at(-600, 0), moving = group(back(), dot)
            s.add(group(moving).hide())
            s.play(to(dot, (n) => n.at(600, 0)), { duration: 1, ease: linear })
            s.wait(1)
            const at = (drawing: unknown, x: number, y = 20, time = 0) => Math.max(...pixel(drawing, x, y, time))
            const screen = prop3d.monitor({ screen: moving })
            for (const [time, full, empty] of [[0, -150, 150], [1.5, 150, -150], [0, -150, 150]] as const) {
                expect(Math.max(...pixelOf(screen, full, 20, time))).toBeGreaterThan(150)
                expect(Math.max(...pixelOf(screen, empty, 20, time))).toBeLessThan(40)
            }
            // One dash at the left. The line goes to the right and back.
            const line = group(back(), rect(1200, 1, { fill: null, stroke: '#ffffff', width: 300 }).dash([500, 1400]))
            expect(at(line, -80)).toBeGreaterThan(150)
            expect(at(line, 100)).toBeLessThan(60)
            const cut = (inner: Node) => group(back(), inner)
            expect(at(cut(rect(1600, 900, white).matte(rect(800, 900, white).at(-400, 0))), 120)).toBeLessThan(40)
            expect(at(cut(rect(1600, 900, white).matte(rect(800, 900, white).at(-400, 0))), -120)).toBeGreaterThan(150)
            expect(at(cut(rect(1600, 900, white).matte(rect(800, 900, white).at(-400, 0), { invert: true })), 120)).toBeGreaterThan(150)
            const soft = cut(group(rect(800, 900, white).at(-400, 0)).blur(120)), edge = [-60, -20, 20, 60].map((x) => at(soft, x))
            expect(edge[0]! - edge[1]!).toBeGreaterThan(8)
            expect(edge[1]! - edge[2]!).toBeGreaterThan(8)
            const multiplied = pixel(group(rect(1600, 900, { fill: '#ff0000', stroke: null }), rect(1600, 900, { fill: '#00ff00', stroke: null }).set('blend', 'multiply')), 0, 20)
            expect(Math.max(...multiplied)).toBeLessThan(40)
        }))
    })
    it('paint a drawing that does not change one time', async () => {
        await compileFilm(film({ width: 400, height: 300, fps: 10 }, (s) => {
            const drawing = group(rect(1600, 900, { fill: '#101830', stroke: null }), ...Array.from({ length: 12 }, (_, k) => text(`const value${k} = compute(${k})`, { size: 34 }).at(0, -300 + k * 50))), screen = prop3d.monitor({ screen: drawing }), texture = seen(screen).find(({ part }) => part.material?.metal === 0.94)!.part.material!.texture!
            const start = performance.now()
            texture(0.5, 0.5, 0)
            const first = performance.now() - start
            for (let k = 1; k <= 20; k++) texture(0.5, 0.5, k / 30)
            expect((performance.now() - start - first) / 20).toBeLessThan(Math.max(4, first / 3))
            s.wait(1)
        }))
    })
    it('stand the right way up on a laptop', () => {
        const laptop = prop3d.laptop({ screen: (x, y) => [x, y, 0] }), screen = seen(laptop).find(({ part }) => part.material?.metal === 0.94)!, { uv } = screen.part.mesh!
        const at = (x: number, z: number) => { const k = screen.points.reduce((best, q, i) => (Math.hypot(q[0] - x, q[2] - z) < Math.hypot(screen.points[best]![0] - x, screen.points[best]![2] - z) ? i : best), 0); return screen.part.material!.texture!(uv[k * 2]!, uv[k * 2 + 1]!, 0) as readonly number[] }
        expect(at(-0.14, 0.1)[0]).toBeLessThan(0.1)
        expect(at(0.14, 0.1)[0]).toBeGreaterThan(0.8)
        expect(at(0, 0.2)[1]).toBeLessThan(at(0, 0.03)[1]! - 0.5)
    })
    it('are dark when they are off', () => {
        expect(Math.max(...pixel('off', 0, 20))).toBeLessThan(40)
    })
})

describe('small things near the camera', () => {
    it('have no hole, and no shadow of their own edge', () => {
        // A die that is 5.2 cm from the camera looks as one that is ten times as large and as far.
        const die = (scale: number) => drawSolids([prop3d.die({ scale })], { eye: [0, -0.052 * scale, 0.02 * scale], target: [0, 0, 0.008 * scale], lens: 1680, detail: 0.5, soft: 0.0005 * scale, corners: 0 }, 1920, 1080, 0)!.pixels, near = die(1), large = die(10)
        expect([near.width, near.height]).toEqual([large.width, large.height])
        expect(near.height).toBeGreaterThan(200)
        let off = 0
        for (let k = 0; k < near.data.length; k += 4) if (Math.abs(near.data[k]! - large.data[k]!) + Math.abs(near.data[k + 3]! - large.data[k + 3]!) > 40) off++
        expect(off).toBeLessThan(near.data.length / 4 * 0.01)
        // The narrow triangles at the edges of a card are as bright as its middle.
        const card = drawSolids([prop3d.card({ suit: 'clubs', rank: '2', bend: 0.12 })], { eye: [0, -0.12, 0.26], target: [0, 0, 0], lens: 900, detail: 1, soft: 0.0016, corners: 0, sun: { from: [-0.6, -0.8, 1] } }, 600, 600, 0)!
        const light = (x: number, y: number) => { const px = Math.round(x - card.x), py = Math.round(y - card.y); return card.pixels.data[(py * card.pixels.width + px) * 4 + 1]! }
        const middle = light(40, 0)
        for (const y of [-60, -30, 0, 30, 60]) for (const x of [-92, 92]) expect(light(x, y), `${x} ${y}`).toBeGreaterThan(middle * 0.9)
    })
})
