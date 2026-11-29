/** Props of a room: furniture, books, papers and what lies on a desk. Sizes are in meters. */
import { clamp, lerp } from '../../numbers'
import { hash } from '../../noise'
import type { ColorInput } from '../../color'
import { Prop3D, TAU, amount, box, brass, checked, grained, inMeters, isColor, lathe, leather, loft, merge, moved, once, oneOf, paper, part3d, painted, plastic, pose3d, rig3d, rounded, sheet, shown, slab, spun, steel, tile, tube, way, whole, wood, type Material3D, type Mesh3D, type Moving, type Pose3D, type PropOptions, type Vec3 } from './kit'

type Piece = readonly [Mesh3D, Pose3D]
const soft = (t: number) => t * t * (3 - 2 * t)

export interface DeskOptions extends PropOptions {
    width?: number
    depth?: number
    /** How high its top is. Defaults to 0.74. */
    height?: number
    /** How far its drawer is open, from 0 to 1. */
    drawer?: Moving<number>
    color?: ColorInput
}
const sized = (name: string, key: string, value: number | undefined, start: number, low: number, high: number): number => {
    const v = value ?? start
    if (!(Number.isFinite(v) && v >= low && v <= high)) throw new Error(`prop3d.${name}: ${key} is ${shown(v)}. Give a length in meters from ${low} to ${high}`)
    return v
}
/** A desk of wood with a drawer. A person sits at its far side or at its front, which is -y. */
export function desk(options?: DeskOptions): Prop3D {
    const o = checked('desk', options, ['width', 'depth', 'height', 'drawer', 'color']), W = sized('desk', 'width', o.width, 1.4, 0.6, 4), D = sized('desk', 'depth', o.depth, 0.7, 0.4, 2), H = sized('desk', 'height', o.height, 0.74, 0.4, 1.2), drawer = amount('desk', 'drawer', o.drawer, 0, 0, 1, 'a number from 0, closed, to 1, open')
    const m = once(`desk ${W} ${D} ${H}`, () => {
        const top = inMeters(merge(moved(slab(W, D, 0.03, 0.012, 0.006, 4), [0, 0, H - 0.03])))
        // A leg gets thinner to its foot and stands a little out.
        const leg = (sx: number, sy: number): Mesh3D => loft([0, 0.01, 0.5, 0.97, 1].map((u) => { const z = u * (H - 0.03), w = lerp(0.016, 0.026, u), x = sx * (W / 2 - 0.075 + (1 - u) * 0.035), y = sy * (D / 2 - 0.07 + (1 - u) * 0.03); return Array.from({ length: 16 }, (_, k) => { const a = k / 16 * TAU, c = Math.cos(a), s = Math.sin(a), q = Math.pow(Math.pow(Math.abs(c), 5) + Math.pow(Math.abs(s), 5), -0.2); return [x + c * q * w, y + s * q * w, z] as Vec3 }) }))
        const legs = grained(leg(1, 1), leg(-1, 1), leg(1, -1), leg(-1, -1)), z = H - 0.03 - 0.05
        const apron = grained(moved(box(W - 0.2, 0.02, 0.09, 0.003), [0, D / 2 - 0.07, z + 0.002]), moved(box(0.02, D - 0.2, 0.09, 0.003), [W / 2 - 0.075, 0, z + 0.002]), moved(box(0.02, D - 0.2, 0.09, 0.003), [-W / 2 + 0.075, 0, z + 0.002]))
        const w = W - 0.36, face = inMeters(merge(moved(box(w, 0.02, 0.085, 0.004), [0, 0, 0])), 8), tray = inMeters(merge(moved(box(w - 0.03, 0.4, 0.008), [0, 0.21, -0.03]), moved(box(0.01, 0.4, 0.05), [w / 2 - 0.015, 0.21, -0.008]), moved(box(0.01, 0.4, 0.05), [-w / 2 + 0.015, 0.21, -0.008]), moved(box(w - 0.03, 0.01, 0.05), [0, 0.41, -0.008])), 9), sides = inMeters(merge(...[-1, 1].map((s) => moved(box(0.07, 0.022, 0.09, 0.003), [s * (w / 2 + 0.0385), -D / 2 + 0.071, z + 0.002]))), 11)
        const knob = merge([spun([[0.006, 0], [0.006, 0.01], [0.014, 0.016], [0.015, 0.022], [0.011, 0.027], [0, 0.028]], 0.002, 28), pose3d({ turn: [Math.PI / 2, 0, 0] })])
        return { top, legs, apron, face, tray, sides, knob, z }
    })
    const oak = wood(o.color ?? '#a87a4c', 0.46), y0 = -D / 2 + 0.068
    return new Prop3D('desk', [W, D, H], [part3d(m.top, oak), part3d(m.legs, oak), part3d(m.apron, oak), part3d(m.sides, oak), rig3d([part3d(m.face, oak), part3d(m.tray, wood('#c49a68', 0.6)), part3d(m.knob, brass(), pose3d({ at: [0, -0.01, 0] }))], (t) => pose3d({ at: [0, y0 - 0.26 * drawer(t), m.z] }))], o, { top: [0, 0, H], drawer: (t) => [0, y0 - 0.26 * drawer(t) - 0.03, m.z], seat: [0, -D / 2 - 0.12, 0] })
}
export interface ChairOptions extends PropOptions {
    /** 'office' has wheels and turns. 'wood' has four legs. Defaults to 'office'. */
    kind?: 'office' | 'wood'
    /** How far the seat of an office chair has turned, in turns. */
    spin?: Moving<number>
    /** How high its seat is. Defaults to 0.46. */
    seat?: number
    color?: ColorInput
}
/** A chair. A person that sits on it looks to -y. */
export function chair(options?: ChairOptions): Prop3D {
    const o = checked('chair', options, ['kind', 'spin', 'seat', 'color']), kind = oneOf('chair', 'kind', o.kind, 'office', ['office', 'wood']), S = sized('chair', 'seat', o.seat, 0.46, 0.3, 0.8), spin = amount('chair', 'spin', o.spin, 0, -1e6, 1e6, 'a count of turns')
    if (kind === 'wood') {
        const m = once(`chair wood ${S}`, () => {
            const rod = (a: Vec3, b: Vec3, r0: number, r1: number) => tube([a, [lerp(a[0], b[0], 0.5), lerp(a[1], b[1], 0.5), lerp(a[2], b[2], 0.5)], b], (u) => lerp(r0, r1, u) * (1 + 0.12 * Math.sin(u * Math.PI)), { sides: 14 })
            // The seat is one piece: round edges, and a dish on its top.
            const around = (w: number, d: number, z: (x: number, y: number) => number): Vec3[] => Array.from({ length: 56 }, (_, k) => { const a = k / 56 * TAU, c = Math.cos(a), n = Math.sin(a), q = Math.pow(Math.pow(Math.abs(c), 4) + Math.pow(Math.abs(n), 4), -0.25), x = c * q * w, y = n * q * d; return [x, y, z(x, y)] }), dish = (x: number, y: number) => S + 0.004 - 0.012 * Math.exp(-(((x / 0.22) ** 2 + (y / 0.21 - 0.1) ** 2) / 0.3)) * clamp((1 - Math.max(Math.abs(x) / 0.215, Math.abs(y) / 0.205)) * 4)
            const seat = loft([[0.0002, 0.0002, -0.03], [0.185, 0.175, -0.03], [0.205, 0.195, -0.03], [0.213, 0.203, -0.026], [0.2165, 0.2065, -0.017], [0.2155, 0.2055, -0.006]].map(([w, d, z]) => around(w!, d!, () => S + z!)).concat([[0.212, 0.202], [0.205, 0.195], [0.19, 0.18], [0.165, 0.155], [0.13, 0.122], [0.09, 0.085], [0.05, 0.047], [0.0002, 0.0002]].map(([w, d], k) => around(w!, d!, (x, y) => dish(x, y) - (k === 0 ? 0.0035 : k === 1 ? 0.0008 : 0)))), { caps: false })
            const legs = [...[1, -1].flatMap((sx) => [rod([sx * 0.16, -0.15, S - 0.02], [sx * 0.2, -0.2, 0], 0.019, 0.013), rod([sx * 0.16, 0.15, S - 0.02], [sx * 0.2, 0.23, 0], 0.019, 0.013)]), ...[1, -1].map((sx) => rod([sx * 0.183, -0.178, 0.2], [sx * 0.183, 0.196, 0.2], 0.009, 0.009)), rod([-0.183, 0.01, 0.2], [0.183, 0.01, 0.2], 0.009, 0.009)]
            // The spindles end in the rail.
            const back = [...[-2, -1, 0, 1, 2].map((k) => tube(way([[k * 0.072, 0.165, S - 0.01], [k * 0.08, 0.205, S + 0.21], [k * 0.084, 0.244 - 0.0006 * k * k, S + 0.436 - 0.002 * k * k]], 5), 0.0075, { sides: 10 })), ...[1, -1].map((s) => tube(way([[s * 0.185, 0.15, S - 0.01], [s * 0.2, 0.19, S + 0.2], [s * 0.21, 0.23, S + 0.44]], 5), (u) => 0.0135 - 0.003 * u, { sides: 12 })), tube(way([[-0.225, 0.222, S + 0.41], [-0.1, 0.243, S + 0.435], [0, 0.248, S + 0.44], [0.1, 0.243, S + 0.435], [0.225, 0.222, S + 0.41]], 6), 0.028, { sides: 14, flat: 0.42 })]
            return grained(seat, ...legs, ...back)
        })
        return new Prop3D('chair', [0.46, 0.48, S + 0.46], [part3d(m, wood(o.color ?? '#9b6a3d', 0.42))], o, { seat: [0, 0, S] })
    }
    const m = once(`chair office ${S}`, () => {
        const pad = (w: number, d: number, h: number, crown: number): Mesh3D => { const grid = (z: number, inset: number) => Array.from({ length: 40 }, (_, k): Vec3 => { const a = k / 40 * TAU, c = Math.cos(a), s = Math.sin(a), q = Math.pow(Math.pow(Math.abs(c), 3.6) + Math.pow(Math.abs(s), 3.6), -1 / 3.6); return [c * q * (w / 2 - inset), s * q * (d / 2 - inset), z] }); return loft([grid(0, 0.02), grid(h * 0.12, 0.006), grid(h * 0.4, 0), grid(h * 0.72, 0.004), grid(h * 0.92, 0.018), grid(h, 0.045), grid(h + crown * 0.6, 0.1), grid(h + crown, 0.17)]) }
        const seat = merge(moved(pad(0.5, 0.48, 0.07, 0.008), [0, 0, S - 0.07])), under = merge(moved(slab(0.3, 0.28, 0.03, 0.04, 0.01), [0, 0.01, S - 0.098]), spun([[0.026, 0.14], [0.026, S - 0.09], [0.04, S - 0.075]], 0.004, 24))
        const back = merge([pad(0.45, 0.52, 0.055, 0.008), pose3d({ at: [0, 0.2, S + 0.44], turn: [Math.PI / 2 - 0.12, 0, 0] })]), spine = merge(tube(way([[0, 0.1, S - 0.085], [0, 0.25, S - 0.06], [0, 0.285, S + 0.06], [0, 0.265, S + 0.32]], 6), 0.024, { sides: 12, flat: 0.55 }))
        const arms = merge(...[1, -1].map((s) => merge(tube(way([[s * 0.2, 0.04, S - 0.05], [s * 0.275, 0.04, S - 0.02], [s * 0.285, 0.03, S + 0.1], [s * 0.283, 0.02, S + 0.19]], 6), 0.013, { sides: 10 }), moved(slab(0.06, 0.24, 0.024, 0.026, 0.01, 6), [s * 0.28, -0.02, S + 0.19]))))
        const star = merge(...Array.from({ length: 5 }, (_, k) => { const a = k / 5 * TAU + 0.3, c = Math.cos(a), s = Math.sin(a); return tube([[c * 0.03, s * 0.03, 0.12], [c * 0.16, s * 0.16, 0.1], [c * 0.3, s * 0.3, 0.075]], (u) => 0.026 - 0.011 * u, { sides: 12, flat: 0.7 }) }), spun([[0, 0.08], [0.045, 0.08], [0.045, 0.14], [0.034, 0.15], [0, 0.15]], 0.006, 28))
        const wheels = merge(...Array.from({ length: 5 }, (_, k) => { const a = k / 5 * TAU + 0.3, c = Math.cos(a), s = Math.sin(a), wheel = spun([[0.006, -0.011], [0.026, -0.011], [0.03, -0.006], [0.03, 0.006], [0.026, 0.011], [0.006, 0.011]], 0.003, 24); return merge(...[-1, 1].map((d) => [wheel, pose3d({ at: [c * 0.3, s * 0.3, 0.03], turn: [0, 0, a + 1.1] }, { at: [d * 0.016, 0, 0], turn: [0, Math.PI / 2, 0] })] as const), moved(spun([[0.009, 0.03], [0.009, 0.075]], 0.001, 12), [c * 0.3, s * 0.3, 0])) }))
        return { seat, under, back, spine, arms, star, wheels }
    })
    const cloth: Material3D = { color: o.color ?? '#50627d', rough: 0.95, texture: (u, v) => 0.86 + 0.2 * tile(u * 14, v * 9) }, dark = plastic('#4a4f58', 0.5)
    return new Prop3D('chair', [0.64, 0.64, S + 0.7], [part3d(m.star, dark), part3d(m.wheels, plastic('#3a3d43', 0.6)), rig3d([part3d(m.seat, cloth), part3d(m.back, cloth), part3d(m.under, dark), part3d(m.spine, dark), part3d(m.arms, dark)], (t) => pose3d({ turn: [0, 0, spin(t) * TAU] }))], o, { seat: [0, 0, S] })
}
export interface LampOptions extends PropOptions {
    /** How bright it is, from 0 to 1. */
    glow?: Moving<number>
    /** How far its head is turned down to its foot, in radians, from -1.5 to 0.8. */
    bend?: Moving<number>
    color?: ColorInput
    /** The color of its light. */
    light?: ColorInput
}
/** A desk lamp with two arms. The scene has its own lights: put one at `lamp.spot('bulb', time)`. */
export function lamp(options?: LampOptions): Prop3D {
    const o = checked('lamp', options, ['glow', 'bend', 'color', 'light']), on = amount('lamp', 'glow', o.glow, 1, 0, 1, 'a number from 0, off, to 1'), bend = amount('lamp', 'bend', o.bend, 0.5, -1.5, 0.8, 'a turn in radians from -1.5, to the front, to 0.8, to its foot')
    const A: Vec3 = [0, 0.02, 0.03], B: Vec3 = [0, 0.17, 0.3], C: Vec3 = [0, -0.14, 0.46]
    const m = once('lamp', () => {
        const rod = (a: Vec3, b: Vec3, x: number): Mesh3D => tube([[x, a[1], a[2]], [x, b[1], b[2]]], 0.0042, { sides: 10 }), joint = (p: Vec3) => merge([spun([[0, -0.016], [0.013, -0.016], [0.013, 0.016], [0, 0.016]], 0.003, 24), pose3d({ at: p, turn: [0, Math.PI / 2, 0] })]), spring = (a: Vec3, b: Vec3) => tube(Array.from({ length: 91 }, (_, k) => { const u = 0.12 + 0.3 * k / 90, w = k / 90 * TAU * 11; return [Math.cos(w) * 0.0055, lerp(a[1], b[1], u) + Math.sin(w) * 0.0045, lerp(a[2], b[2], u) + Math.sin(w) * 0.003 + 0.011] as Vec3 }), 0.0009, { sides: 5 })
        const shade = lathe(rounded([[0.0, 0.066], [0.022, 0.066], [0.026, 0.06], [0.026, 0.034], [0.034, 0.022], [0.078, -0.05], [0.08, -0.056], [0.077, -0.055], [0.033, 0.016], [0.0, 0.03]], 0.004, 4), { sides: 56 }), inner = lathe([[0.0, 0.028], [0.032, 0.0155], [0.0765, -0.0545]], { sides: 48 })
        return { base: spun([[0, 0], [0.085, 0], [0.088, 0.006], [0.085, 0.016], [0.07, 0.022], [0.018, 0.026], [0.014, 0.04], [0, 0.04]], 0.004, 56), low: merge(rod(A, B, 0.008), rod(A, B, -0.008)), high: merge(rod(B, C, 0.008), rod(B, C, -0.008)), joints: merge(joint(A), joint(B), joint(C)), springs: merge(spring(A, B), spring(B, C)), stem: tube([[0, 0.052, 0.047], [0, 0.018, 0.047]], 0.0055, { sides: 12 }), shade, inner, bulb: spun([[0, -0.028], [0.012, -0.026], [0.024, -0.012], [0.024, 0], [0.014, 0.018], [0.012, 0.03]], 0.006, 28, 5) }
    })
    const paint: Material3D = { color: o.color ?? '#c8483a', rough: 0.35 }, light = o.light ?? '#ffdca0', head = (t: number): Pose3D => pose3d({ at: C, turn: [bend(t), 0, 0] }, { at: [0, -0.058, -0.047] })
    return new Prop3D('lamp', [0.176, 0.405, 0.475], [part3d(m.base, paint), part3d(m.low, steel(0.3)), part3d(m.high, steel(0.3)), part3d(m.joints, plastic('#4a4d53')), part3d(m.springs, steel(0.35, '#8d9299')), rig3d([part3d(m.shade, paint), part3d(m.stem, steel(0.3)), part3d(m.inner, { color: light, rough: 0.6, glow: 0.9, texture: (_u, _v, t) => 0.12 + on(t) }), part3d(m.bulb, { color: light, rough: 0.3, glow: 3, texture: (_u, _v, t) => 0.2 + 1.3 * on(t) })], head)], o, { bulb: (t) => { const p = head(t); return [p[3] - p[2] * 0.04, p[7] - p[6] * 0.04, p[11] - p[10] * 0.04] }, switch: [0, 0, 0.03] })
}

// ── Books and papers ────────────────────────────────────────────────────────

/** Lines of type, as a page of a book has them. `seed` is another page. */
export function printed(seed: number, o: { lines?: number; margin?: number; picture?: boolean; title?: boolean } = {}): (u: number, v: number) => number {
    const lines = o.lines ?? 30, margin = o.margin ?? 0.12
    return (u, v) => {
        const x = (u - margin) / (1 - 2 * margin), y = (1 - v - margin) / (1 - 2 * margin)
        if (x < 0 || x > 1 || y < 0 || y > 1) return 1
        const r = y * lines, i = Math.floor(r), b = r - i
        if (o.picture && y > 0.08 && y < 0.4) return x > 0.12 && x < 0.88 ? 0.62 + 0.25 * tile(x * 2.3 + seed, y * 2.3) - 0.3 * Math.exp(-(((x - 0.5) ** 2 + (y - 0.24) ** 2) / 0.012)) : 1
        if (o.title && y < 0.1) return y > 0.02 && y < 0.07 && x > 0.2 && x < 0.8 && tile(x * 4 + seed, 0.3) > 0.32 ? 0.2 : 1
        if (b < 0.3 || b > 0.72) return 1
        const end = hash(i * 5 + seed * 91) < 0.16 ? 0.35 + 0.5 * hash(i + seed * 7) : 1
        return x < end && tile(x * 3.1 + i * 0.37 + seed * 0.61, i * 0.23) > 0.34 ? 0.42 : 0.97
    }
}
export interface BookOptions extends PropOptions {
    /** How far it is open, from 0, closed, to 1, flat. A book that opens lies on its back. */
    open?: Moving<number>
    /** Which pages are turned, in pages from 0: `(t) => t * 0.5` turns a page in two seconds. It is for a book that is open. */
    page?: Moving<number>
    color?: ColorInput
    /** A line of gold on its cover. */
    trim?: ColorInput
    width?: number
    height?: number
    thickness?: number
    seed?: number
}
/** A book that opens, with pages that turn. It lies on its back cover, its foot looks to -y, and it stays in the middle of its place as it opens. */
export function book(options?: BookOptions): Prop3D {
    const o = checked('book', options, ['open', 'page', 'color', 'trim', 'width', 'height', 'thickness', 'seed']), open = amount('book', 'open', o.open, 0, 0, 1, 'a number from 0, closed, to 1, open'), page = amount('book', 'page', o.page, 0, 0, 1e6, 'a count of pages from 0'), W = sized('book', 'width', o.width, 0.15, 0.05, 1), H = sized('book', 'height', o.height, 0.22, 0.05, 1), T = sized('book', 'thickness', o.thickness, 0.032, 0.006, 0.2), seed = o.seed ?? 1, C = 0.0028, over = 0.004
    const m = once(`book ${W} ${H} ${T}`, () => {
        const board = merge([slab(W + over, H + 2 * over, C, 0.002, 0.0009, 3), pose3d({ at: [(W + over) / 2 + 0.004, 0, 0] })])
        const line = merge(...([[0, 0.44, 0.8, 0.0022], [0, -0.44, 0.8, 0.0022]] as const).map(([x, y, w, h]) => moved(box(W * w, h, 0.0004), [W / 2 + 0.006 + x * W, y * H, 0])), ...[-0.4, 0.4].map((x) => moved(box(0.0022, H * 0.88, 0.0004), [W / 2 + 0.006 + x * W, 0, 0])), moved(slab(W * 0.4, H * 0.1, 0.0004, 0.002, 0.0001), [W / 2 + 0.006, H * 0.18, -0.0002]))
        return { board, line }
    })
    const cover = leather(o.color ?? '#8c3a32'), trim: Material3D = { color: o.trim ?? '#d8b25e', metal: 1, rough: 0.32 }, edges: Material3D = { color: '#efe5cf', rough: 0.9, texture: (u, v) => 0.86 + 0.07 * Math.sin(v * 190) + 0.07 * tile(u * 0.5, v * 5) }, face = (n: number): Material3D => ({ color: '#f3ead6', rough: 0.92, through: 0.1, texture: printed(seed * 10 + n, { picture: n % 3 === 1 }) })
    const share = T / 2, opened = (t: number) => soft(open(t)), N = 16
    /** How high the pages are over their cover, at a place from the middle of the book. Open, they go down into the fold. */
    const hill2 = (u: number, q: number) => share * (1 - q * (1 - soft(clamp(u / 0.16))) * 0.94)
    // Half of the pages: the page that shows, and the edges of the others. It is made again for each frame, because it bends.
    const half = (s: 1 | -1): { face: Mesh3D; walls: Mesh3D; shape: (q: number) => void } => {
        const page2 = sheet((u, v): Vec3 => [u, v, 0], N, 1), wall = sheet((u, v): Vec3 => [u, v, 0], N, 1), live = (mesh: Mesh3D): Mesh3D => ({ ...mesh, p: mesh.p.slice(), n: mesh.n.slice() }), top = live(page2), front = live(wall), behind = live(wall), fore = sheet((u, v): Vec3 => [W, (u - 0.5) * H, v * share], 1, 1)
        const walls = live(merge(front, behind, fore)), each = front.p.length
        if (s < 0) for (let k = 0; k < top.uv.length; k += 2) top.uv[k] = 1 - top.uv[k]!
        const shape = (q: number) => {
            for (let k = 0; k <= N; k++) {
                const u = k / N, x = lerp(0.002 * (1 - q) - share * q, W, u), z = hill2(u, q), du = 1e-3, slope = (hill2(u + du, q) - hill2(u - du, q)) / (2 * du * W), l = Math.hypot(slope, 1)
                for (const j of [0, 1]) {
                    const o3 = (j * (N + 1) + k) * 3, y = (j - 0.5) * H
                    top.p[o3] = x; top.p[o3 + 1] = y; top.p[o3 + 2] = z
                    top.n[o3] = -slope / l; top.n[o3 + 1] = 0; top.n[o3 + 2] = 1 / l
                    for (const [w, side] of [[0, -1], [each, 1]] as const) { walls.p[w + o3] = x; walls.p[w + o3 + 1] = side * H / 2; walls.p[w + o3 + 2] = j * z; walls.n[w + o3] = 0; walls.n[w + o3 + 1] = side; walls.n[w + o3 + 2] = 0 }
                }
            }
        }
        return { face: top, walls, shape }
    }
    const right = half(1), left = half(-1), shift = (t: number) => share * opened(t)
    const rightPages = rig3d([part3d(right.walls, edges), part3d(right.face, face(2))], (t) => { right.shape(opened(t)); return pose3d({ at: [0, 0, C] }) })
    const leftPages = rig3d([part3d(left.walls, edges), part3d(left.face, face(1))], (t) => { left.shape(opened(t)); return pose3d({ scale: [1, 1, -1] }) })
    const back = rig3d([part3d(m.board, cover), rightPages], (t) => pose3d({ at: [shift(t), 0, 0] }))
    // The front cover turns around the spine, with its half of the pages under it.
    const front = rig3d([part3d(m.board, cover), part3d(m.line, trim, pose3d({ at: [0, 0, C + 0.0001] })), leftPages], (t) => { const a = opened(t) * Math.PI; return pose3d({ at: [-shift(t), 0, C + share], turn: [0, -a, 0] }, { at: [0, 0, share] }) })
    // The spine is round, and it lies flat when the book does.
    const spineMesh = sheet((u, v): Vec3 => [u, v, 0], 14, 1), spineLive: Mesh3D = { ...spineMesh, p: spineMesh.p.slice(), n: spineMesh.n.slice() }
    const spine = part3d(spineLive, { ...cover, texture: (u, v) => 0.85 + 0.25 * tile(u * 2, v * 4) + (Math.min(...[0.12, 0.3, 0.7, 0.88].map((b) => Math.abs(v - b))) < 0.008 ? 1.4 : 0) }, (t) => {
        const q = opened(t)
        // From the front cover over the back of the book to the back cover.
        const a0: Vec3 = [-shift(t) + 0.004 * Math.cos(q * Math.PI), 0, lerp(T + 2 * C - 0.0006, 0.0006, soft(q))], a1: Vec3 = [shift(t) + 0.004, 0, 0.0006]
        for (let k = 0; k <= 14; k++) {
            const u = k / 14, bulge = Math.sin(u * Math.PI), x = lerp(a0[0], a1[0], u) - 0.0095 * bulge * (1 - q), z = lerp(a0[2], a1[2], u), n: Vec3 = [-(1 - q) * 0.9, 0, q > 0.5 ? -0.4 : (0.5 - u) * 1.1], l = Math.hypot(n[0], n[2]) || 1
            for (const j of [0, 1]) { const o3 = (j * 15 + k) * 3; spineLive.p[o3] = x; spineLive.p[o3 + 1] = (j - 0.5) * (H + 2 * over); spineLive.p[o3 + 2] = z; spineLive.n[o3] = n[0] / l; spineLive.n[o3 + 1] = 0; spineLive.n[o3 + 2] = n[2] / l }
        }
        return pose3d()
    })
    // A page that turns: it bends as it goes over.
    const turnOf = (t: number) => { const p = page(t); return p - Math.floor(p) }, leafMesh = sheet((u, v): Vec3 => [u, v - 0.5, 0], 18, 4), rest = leafMesh.p.slice(), live: Mesh3D = { ...leafMesh, p: leafMesh.p.slice(), n: leafMesh.n.slice() }
    const bendLeaf = (t: number): void => {
        const q = soft(turnOf(t)), low = Math.atan2(share * 0.9, W * 0.16), from = low * Math.exp(-q * 9), to = Math.PI - low * Math.exp(-(1 - q) * 9)
        for (let j = 0; j <= 4; j++) {
            let x = 0, z = 0
            for (let k = 0; k <= 18; k++) {
                const o3 = (j * 19 + k) * 3, u = k / 18
                // The edge that a finger takes goes first, and the rest comes after it.
                const late = clamp(q * 1.35 - 0.35 * (1 - u)), ang = lerp(lerp(from, 0.0, u), lerp(to, Math.PI, u), soft(late))
                if (k > 0) { x += Math.cos(ang) * (W - 0.004) / 18; z += Math.sin(ang) * (W - 0.004) / 18 }
                live.p[o3] = x; live.p[o3 + 1] = rest[o3 + 1]! * (H - 0.002); live.p[o3 + 2] = z
                live.n[o3] = -Math.sin(ang); live.n[o3 + 1] = 0; live.n[o3 + 2] = Math.cos(ang)
            }
        }
    }
    const leaf = part3d(live, { color: '#f3ead6', rough: 0.92, through: 0.25, texture: (u, v, t) => printed(seed * 10 + 5 + Math.floor(page(t)))(u, v) }, (t) => { bendLeaf(t); return pose3d({ at: [0, 0, C + 0.0012] }) })
    leaf.visible = (t) => open(t) > 0.97 && turnOf(t) > 0.002
    // It stays in the middle of its place as it opens.
    const slide = (t: number) => -(W / 2 + 0.004) * (1 - opened(t)), on = (x: (t: number) => number, z: number) => (t: number): Vec3 => [x(t) + slide(t), 0, z], prop = new Prop3D('book', typeof o.open === 'number' ? [lerp(W + 0.012, 2 * (W + T / 2 + 0.008), soft(o.open)), H + 2 * over, lerp(T + 2 * C, T / 2 + C, soft(o.open))] : [W + 0.012, H + 2 * over, T + 2 * C], [rig3d([back, front, spine, leaf], (t) => pose3d({ at: [slide(t), 0, 0] }))], o, { middle: (t) => [0, 0, lerp(T + 2 * C, C + share * 0.5, opened(t))], page: on((t) => W / 2 + shift(t), C + share), 'left hand': on((t) => lerp(0, -W - shift(t), opened(t)), T / 2), 'right hand': on((t) => W + shift(t), T / 2) })
    prop.remake = () => book(options)
    return prop
}
export interface PaperStackOptions extends PropOptions {
    /** How high the stack is, in meters. Defaults to 0.04. */
    height?: Moving<number>
    /** 'typed', 'plain', or a drawing of your own as a function of the place that gives a number from 0 to 1. */
    page?: 'typed' | 'plain' | ((x: number, y: number) => number)
    color?: ColorInput
    seed?: number
}
/** A stack of paper. No sheet lies just as the one below it. */
export function paperStack(options?: PaperStackOptions): Prop3D {
    const o = checked('paperStack', options, ['height', 'page', 'color', 'seed']), high = amount('paperStack', 'height', o.height, 0.04, 0.0005, 2, 'a height in meters, such as 0.04'), seed = o.seed ?? 1, W = 0.21, D = 0.297, most = 40
    const m = once(`paper ${seed}`, () => ({
        leaf: slab(W, D, 1, 0.0004, 0, 1), page: sheet((u, v): Vec3 => [(u - 0.5) * W, (v - 0.5) * D, 0.001 * Math.pow(Math.max(0, u + v - 1.4), 2) * 12], 12, 12),
        at: Array.from({ length: most }, (_, k) => { const loose = hash(k * 3 + seed) > 0.82 ? 2.4 : 1; return [(hash(k + seed * 7) - 0.5) * 0.005 * loose, (hash(k * 2.3 + seed) - 0.5) * 0.005 * loose, (hash(k * 5.1 + seed) - 0.5) * 0.035 * loose] as Vec3 }),
    }))
    const white: Material3D = { ...paper(o.color ?? '#f4efe3'), texture: (_u, v) => 0.95 + 0.05 * Math.sin(v * 9) }, count = (t: number) => Math.max(1, Math.min(most, Math.ceil(high(t) / 0.0016)))
    const typed = printed(seed, { title: true, lines: 42, margin: 0.13 }), page = o.page ?? 'typed'
    if (typeof page !== 'function' && page !== 'typed' && page !== 'plain') throw new Error(`prop3d.paperStack: page is ${shown(page)}. Give 'typed', 'plain', or a function of x and y that gives a number from 0 to 1`)
    const layers = m.at.map(([x, y, a], k) => { const part = part3d(m.leaf, white, (t) => { const n = count(t), h = high(t) / n; return pose3d({ at: [x, y, k * h], turn: [0, 0, a], scale: [1, 1, h * 0.999] }) }); part.visible = (t) => k < count(t); return part })
    const top = part3d(m.page, { ...paper(o.color ?? '#f4efe3'), texture: page === 'plain' ? () => 1 : page === 'typed' ? typed : (u, v) => page(u, 1 - v) }, (t) => { const q = m.at[count(t) - 1]!; return pose3d({ at: [q[0], q[1], high(t) + 0.0004], turn: [0, 0, q[2]] }) })
    return new Prop3D('paperStack', [0.223, 0.31, (typeof o.height === 'number' ? o.height : 0.04) + 0.005], [...layers, top], o, { top: (t) => [0, 0, high(t)] })
}
export interface EnvelopeOptions extends PropOptions {
    /** How far its flap is open, from 0 to 1. */
    open?: Moving<number>
    /** How far the letter is out of it, from 0 to 1. */
    letter?: Moving<number>
    /** A seal of wax on its flap, or none. */
    seal?: ColorInput | null
    color?: ColorInput
}
/** An envelope with a letter in it. It stands, and its flap is at the front. */
export function envelope(options?: EnvelopeOptions): Prop3D {
    const o = checked('envelope', options, ['open', 'letter', 'seal', 'color']), open = amount('envelope', 'open', o.open, 0, 0, 1, 'a number from 0, closed, to 1, open'), letter = amount('envelope', 'letter', o.letter, 0, 0, 1, 'a number from 0, inside, to 1, out'), W = 0.22, H = 0.11
    const m = once('envelope', () => {
        const tri = (points: readonly Vec3[], bulge: number): Mesh3D => sheet((u, v): Vec3 => { const a = lerp(points[0]![0], points[1]![0], u), az = lerp(points[0]![2], points[1]![2], u), x = lerp(a, points[2]![0], v), z = lerp(az, points[2]![2], v); return [x, points[0]![1] - bulge * Math.sin(Math.PI * u) * (1 - v) * v * 4 * 0.5, z] }, 16, 12)
        return { back: merge([slab(W, H, 0.0006, 0.002, 0.0002), pose3d({ at: [0, 0.0012, H / 2], turn: [Math.PI / 2, 0, 0] })]), sides: merge(tri([[-W / 2, -0.0006, 0.0005], [-W / 2, -0.0006, H - 0.0005], [-0.004, -0.0006, H * 0.52]], 0.0015), tri([[W / 2, -0.0006, H - 0.0005], [W / 2, -0.0006, 0.0005], [0.004, -0.0006, H * 0.52]], 0.0015)), low: tri([[-W / 2, -0.0012, 0], [W / 2, -0.0012, 0], [0, -0.0016, H * 0.6]], 0.002), flap: tri([[-W / 2, 0, 0], [W / 2, 0, 0], [0, 0, -H * 0.62]], 0.0016), liner: tri([[-W / 2 + 0.006, 0, 0], [W / 2 - 0.006, 0, 0], [0, 0, -H * 0.58]], 0.001), page: sheet((u, v): Vec3 => [(u - 0.5) * (W - 0.014), 0, v * 0.2], 6, 20), seal: spun([[0, 0.0026], [0.009, 0.0026], [0.0105, 0.0036], [0.0125, 0.003], [0.0135, 0.0012], [0.0132, 0]], 0.0008, 32) }
    })
    const cream = paper(o.color ?? '#e9dcc0'), inside: Material3D = { color: '#8fa6bd', rough: 0.95, texture: (u, v) => 0.85 + 0.15 * (Math.sin(u * 130) * Math.sin(v * 70) > 0 ? 1 : 0) }, flap = (t: number): Pose3D => pose3d({ at: [0, 0.0006, H], turn: [-soft(open(t)) * Math.PI * 1.05 - 0.07 * (1 - open(t)), 0, 0] })
    const page = part3d(m.page, { ...paper('#fbf6ea'), texture: printed(7, { lines: 22, margin: 0.1 }) }, (t) => pose3d({ at: [0, 0, 0.004 + 0.085 * letter(t)], scale: [1, 1, 0.42 + 0.58 * letter(t)] }))
    const seal = o.seal === null ? [] : [part3d(m.seal, { color: o.seal ?? '#a3271f', rough: 0.32 }, pose3d({ at: [0, -0.0008, -H * 0.5], turn: [Math.PI / 2, 0, 0] }))]
    return new Prop3D('envelope', [W, 0.006, H], [part3d(m.back, cream), page, part3d(m.sides, cream), part3d(m.low, cream), rig3d([part3d(m.flap, cream), part3d(m.liner, inside, pose3d({ at: [0, 0.0006, -0.001] })), ...seal], flap)], o, { middle: [0, 0, H / 2] })
}
export interface ShelfOptions extends PropOptions {
    /** How many boards it has for books, from 1 to 7. Defaults to 5. */
    rows?: number
    width?: number
    /** How full it is, from 0 to 1. */
    full?: number
    color?: ColorInput
    /** The colors of the books. */
    books?: readonly ColorInput[]
    seed?: number
}
/** A shelf of a library with books that lean here and there. */
export function shelf(options?: ShelfOptions): Prop3D {
    const o = checked('shelf', options, ['rows', 'width', 'full', 'color', 'books', 'seed']), rows = whole('shelf', 'rows', o.rows, 5, 1, 7), W = sized('shelf', 'width', o.width, 0.9, 0.4, 3), seed = o.seed ?? 1, full = o.full ?? 0.92, D = 0.3, each = 0.36, H = 0.1 + rows * each + 0.04
    if (!(Number.isFinite(full) && full >= 0 && full <= 1)) throw new Error(`prop3d.shelf: full is ${shown(full)}. Give a number from 0, empty, to 1`)
    if (o.books !== undefined && !(Array.isArray(o.books) && o.books.length > 0 && o.books.every(isColor))) throw new Error(`prop3d.shelf: books is ${shown(o.books)}. Give a list of colors, such as ['#7a3029', '#2f4c3f']`)
    const colors = o.books ?? ['#7a3029', '#2f4c3f', '#33496b', '#94703a', '#5b3048', '#4d4036', '#86623a', '#3a4146', '#a3543c', '#657a5a']
    const m = once(`shelf ${rows} ${W} ${seed} ${full} ${colors.length}`, () => {
        const boards: Piece[] = [moved(box(W, D + 0.02, 0.035, 0.004), [0, 0, H - 0.0175]), moved(box(W - 0.04, D - 0.02, 0.02, 0.002), [0, 0.0, 0.085]), moved(box(W - 0.05, 0.016, 0.075, 0.002), [0, -D / 2 + 0.03, 0.0375])]
        for (let r = 1; r < rows; r++) boards.push(moved(box(W - 0.04, D - 0.01, 0.02, 0.003), [0, 0, 0.085 + r * each]))
        for (const s of [-1, 1]) boards.push(moved(box(0.022, D, H - 0.03, 0.004), [s * (W / 2 - 0.011), 0, (H - 0.03) / 2]))
        const spines: Mesh3D[][] = colors.map(() => []), pages: Piece[] = [], gilt: Piece[] = []
        for (let r = 0; r < rows; r++) {
            const z = 0.096 + r * each - (r === 0 ? 0.001 : 0)
            let x = -W / 2 + 0.03, n = r * 100 + seed * 1000, lean = 0
            const end = W / 2 - 0.03 - (1 - full) * (W - 0.06) * (0.4 + 1.2 * hash(n + 5))
            while (x < end) {
                const w = 0.018 + 0.034 * hash(n + 3), h = 0.2 + 0.09 * hash(n + 5), d = 0.15 + 0.06 * hash(n + 8), c = Math.floor(hash(n + 1) * colors.length)
                // Now and then a book lies on others, or leans on its neighbor.
                if (hash(n + 13) > 0.955 && x + 0.22 < end) {
                    const stack = 2 + Math.floor(hash(n + 17) * 3)
                    let up = z
                    for (let k = 0; k < stack; k++) { const t = 0.022 + 0.018 * hash(n + k * 7), l = 0.2 + 0.02 * hash(n + k), c2 = Math.floor(hash(n + k * 3 + 1) * colors.length); spines[c2]!.push(merge(moved(box(l, d, t - 0.001, 0.004), [x + l / 2 + 0.008 * hash(n + k * 11), -0.03, up + t / 2], [0, 0, 0.05 * (hash(n + k * 2) - 0.5)]))); up += t }
                    x += 0.235; n++
                    continue
                }
                lean = hash(n + 11) > 0.93 ? 0.16 : lean > 0 && hash(n + 12) > 0.5 ? 0.16 : 0
                const pose = pose3d({ at: [x + lean * 0.1, -D / 2 + 0.035 + d / 2 + 0.012 * hash(n + 9), z], turn: [0, lean, 0] })
                // The spine is round, and the pages show at the top.
                spines[c]!.push(merge([merge(moved(slab(w - 0.0015, d, h, 0.006, 0.0012, 3), [w / 2, 0, 0])), pose]))
                pages.push([box(w - 0.007, d - 0.014, 0.003), mul(pose, [w / 2, 0.006, h + 0.0006])])
                if (hash(n + 2) > 0.4) for (const q of hash(n + 4) > 0.5 ? [0.82, 0.18] : [0.76]) gilt.push([box(w - 0.0028, 0.002, 0.0045), mul(pose, [w / 2, -d / 2 + 0.0002, h * q])])
                if (hash(n + 6) > 0.5) gilt.push([box(w * 0.5, 0.002, h * 0.16), mul(pose, [w / 2, -d / 2 + 0.0002, h * 0.52])])
                x += w + lean * 0.06 + 0.0005; n++
            }
        }
        return { boards: grained(...boards), back: inMeters(merge(moved(box(W - 0.03, 0.008, H - 0.06), [0, D / 2 - 0.008, H / 2])), 6), spines: spines.map((list) => (list.length ? merge(...list) : null)), pages: pages.length ? merge(...pages) : null, gilt: gilt.length ? merge(...gilt) : null }
    })
    const board = wood(o.color ?? '#8a5d38', 0.48)
    return new Prop3D('shelf', [W, D + 0.02, H], [part3d(m.boards, board), part3d(m.back, wood(o.color ?? '#6e4a2d', 0.6)), ...m.spines.flatMap((mesh, k) => (mesh ? [part3d(mesh, leather(colors[k]!))] : [])), ...(m.pages ? [part3d(m.pages, paper('#e9dfc8'))] : []), ...(m.gilt ? [part3d(m.gilt, { color: '#d3ab58', metal: 1, rough: 0.34 })] : [])], o, { top: [0, 0, H] })
}
const mul = (pose: Pose3D, at: Vec3): Pose3D => pose3d(pose, { at })
export interface FilingCabinetOptions extends PropOptions {
    /** How far each of its four drawers is open, from 0 to 1, from the top. */
    drawers?: Moving<readonly number[]>
    color?: ColorInput
}
/** A filing cabinet with four drawers full of folders. */
export function filingCabinet(options?: FilingCabinetOptions): Prop3D {
    const o = checked('filingCabinet', options, ['drawers', 'color']), W = 0.46, D = 0.62, H = 1.32, n = 4, each = (H - 0.08) / n
    const openOf = (t: number, k: number) => { const v = o.drawers === undefined ? 0 : typeof o.drawers === 'function' ? o.drawers(t) : o.drawers; if (typeof v === 'number' || !Array.isArray(v as unknown)) { if (o.drawers === undefined) return 0; throw new Error(`prop3d.filingCabinet: drawers is ${shown(v)}. Give a list of numbers from 0 to 1, such as [0, 1, 0, 0]`) } return clamp((v as readonly number[])[k] ?? 0) }
    if (o.drawers !== undefined && typeof o.drawers !== 'function') openOf(0, 0)
    const m = once('filing', () => {
        const shell = merge(moved(box(W, D, 0.02, 0.004), [0, 0, H - 0.01]), moved(box(W, D, 0.05, 0.004), [0, 0, 0.025]), moved(box(0.012, D, H - 0.02, 0.003), [W / 2 - 0.006, 0, H / 2]), moved(box(0.012, D, H - 0.02, 0.003), [-W / 2 + 0.006, 0, H / 2]), moved(box(W, 0.01, H - 0.02, 0.003), [0, D / 2 - 0.005, H / 2]), ...Array.from({ length: n - 1 }, (_, k) => moved(box(W - 0.02, 0.02, 0.012, 0.002), [0, -D / 2 + 0.03, 0.06 + (k + 1) * each])))
        const face = merge(moved(box(W - 0.03, 0.022, each - 0.014, 0.005), [0, 0, 0])), tray = merge(moved(box(W - 0.06, D - 0.08, 0.004), [0, (D - 0.06) / 2, -each * 0.36]), ...[-1, 1].map((s) => moved(box(0.004, D - 0.08, each * 0.5), [s * (W / 2 - 0.032), (D - 0.06) / 2, -each * 0.12])), moved(box(W - 0.06, 0.004, each * 0.5), [0, D - 0.075, -each * 0.12]))
        const pull = merge(tube(way([[-0.045, 0, 0], [-0.043, -0.024, 0], [0, -0.028, 0], [0.043, -0.024, 0], [0.045, 0, 0]], 5), 0.0062, { sides: 10 })), frame = merge(...([[0, 0.016, 0.076, 0.004], [0, -0.016, 0.076, 0.004]] as const).map(([x, z, w, h]) => moved(box(w, 0.004, h, 0.001), [x, 0, z])), ...[-0.038, 0.038].map((x) => moved(box(0.004, 0.004, 0.036, 0.001), [x, 0, 0]))), card = merge(moved(box(0.07, 0.001, 0.028), [0, 0, 0]))
        const folders = [0, 1, 2].map((c) => merge(...Array.from({ length: 22 }, (_, k) => k).filter((k) => Math.floor(hash(k * 3.7) * 3) === c).flatMap((k) => { const y = 0.05 + k * 0.0225, lean = 0.1 * (hash(k) - 0.3); return [moved(box(W - 0.09, 0.0016, each * 0.6), [0, y, -each * 0.06], [lean, 0, 0]), moved(box(0.07, 0.0016, 0.014, 0.0005), [(Math.floor(hash(k * 7) * 4) - 1.5) * 0.085, y + lean * -0.09, each * 0.255], [lean, 0, 0])] })))
        return { shell, face, tray, pull, frame, card, folders, inside: merge(moved(box(W - 0.03, 0.004, H - 0.08), [0, -D / 2 + 0.06, H / 2])) }
    })
    const paint = painted(o.color ?? '#6f7f78', 0.42)
    return new Prop3D('filingCabinet', [W, D + 0.037, H], [part3d(m.shell, paint), part3d(m.inside, { color: '#2a2d30', rough: 0.9 }), ...Array.from({ length: n }, (_, k) => {
        const z = H - 0.02 - (k + 0.5) * each, at = (t: number) => -D / 2 + 0.008 - openOf(t, k) * 0.42
        const inner = rig3d([part3d(m.tray, steel(0.5, '#9aa0a4')), ...m.folders.map((mesh, c) => part3d(mesh, { color: ['#d9b36a', '#cfa35e', '#e3c07c'][c]!, rough: 0.9 }))])
        inner.visible = (t) => openOf(t, k) > 0.01
        return rig3d([part3d(m.face, paint), part3d(m.pull, steel(0.28, '#c3c8cc'), pose3d({ at: [0, -0.011, -0.03] })), part3d(m.frame, steel(0.3, '#c3c8cc'), pose3d({ at: [0, -0.012, 0.055] })), part3d(m.card, paper(), pose3d({ at: [0, -0.0115, 0.055] })), inner], (t) => pose3d({ at: [0, at(t), z] }))
    })], o, { top: [0, 0, H], ...Object.fromEntries(Array.from({ length: n }, (_, k) => [`drawer ${k + 1}`, (t: number): Vec3 => [0, -D / 2 - openOf(t, k) * 0.42 - 0.03, H - 0.02 - (k + 0.5) * each - 0.03]])) })
}
export interface DoorOptions extends PropOptions {
    /** How far it is open, from 0 to 1, which is 100 degrees. It opens to the front. */
    open?: Moving<number>
    /** The light that comes through it when it opens, or none. */
    light?: ColorInput | null
    color?: ColorInput
    /** The color of its frame. */
    frame?: ColorInput
}
/** A door with panels, in its frame. */
export function door(options?: DoorOptions): Prop3D {
    const o = checked('door', options, ['open', 'light', 'color', 'frame']), open = amount('door', 'open', o.open, 0, 0, 1, 'a number from 0, closed, to 1, open'), W = 0.86, H = 2.04, T = 0.042, angle = (t: number) => open(t) * 100 / 180 * Math.PI
    const m = once('door', () => {
        const rails: readonly (readonly [x: number, z: number, w: number, h: number])[] = [[-W / 2 + 0.055, H / 2, 0.11, H], [W / 2 - 0.055, H / 2, 0.11, H], [0, H / 2, 0.1, H], [0, 0.11, W, 0.22], [0, H - 0.055, W, 0.11], [0, 0.98, W, 0.15], [0, 1.56, W, 0.1]]
        const leaf = grained(...rails.map(([x, z, w, h]) => moved(box(w, T, h, 0.004), [x + W / 2, 0, z])), moved(box(W - 0.08, T * 0.4, H - 0.08), [W / 2, 0, H / 2]))
        const raised: Piece[] = []
        for (const [z0, z1] of [[0.22, 0.905], [1.055, 1.51], [1.61, H - 0.11]] as const) for (const s of [-1, 1]) for (const side of [-1, 1]) { const w = (W - 0.22 - 0.1) / 2, h = z1 - z0; raised.push([loft([[0, 0.012], [0.004, 0.012], [0.011, 0.04], [0.013, 0.044]].map(([y, inset]) => ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]): Vec3 => [a * (w / 2 - inset!), b * (h / 2 - inset!), y!]))), pose3d({ at: [W / 2 + s * (w / 2 + 0.05), side * T * 0.2, (z0 + z1) / 2], turn: [side < 0 ? Math.PI / 2 : -Math.PI / 2, 0, 0] })]) }
        const frame = inMeters(merge(moved(box(0.11, 0.13, H + 0.09, 0.006), [-W / 2 - 0.058, 0, (H + 0.09) / 2]), moved(box(0.11, 0.13, H + 0.09, 0.006), [W / 2 + 0.058, 0, (H + 0.09) / 2]), moved(box(W + 0.226, 0.13, 0.1, 0.006), [0, 0, H + 0.054]), moved(box(W + 0.3, 0.16, 0.035, 0.008), [0, 0, H + 0.12]), ...[-1, 1].map((s) => moved(box(0.02, 0.02, H, 0.002), [s * (W / 2 - 0.004), 0.034, H / 2])), moved(box(W, 0.13, 0.014, 0.004), [0, 0, 0.007])), 7)
        const knob = (s: number): Piece => [spun([[0.026, 0], [0.026, 0.004], [0.02, 0.008], [0.011, 0.012], [0.01, 0.026], [0.022, 0.038], [0.028, 0.05], [0.024, 0.062], [0.01, 0.068], [0, 0.068]], 0.004, 36), pose3d({ at: [W - 0.065, s * T / 2, 0.98], turn: [s < 0 ? Math.PI / 2 : -Math.PI / 2, 0, 0] })]
        const plate = (s: number): Piece => moved(slab(0.05, 0.16, 0.003, 0.012, 0.001), [W - 0.065, s * (T / 2 + 0.0001), 0.965], [s < 0 ? Math.PI / 2 : -Math.PI / 2, 0, 0])
        const hinges = merge(...[0.22, 1.02, 1.82].map((z) => moved(spun([[0, 0], [0.008, 0], [0.008, 0.09], [0, 0.09]], 0.002, 16), [-0.002, 0.012, z])))
        return { leaf, raised: inMeters(merge(...raised), 4), frame, brass: merge(knob(-1), knob(1), plate(-1), plate(1)), hinges, beam: sheet((u, v): Vec3 => [(u - 0.5) * W, 0.07, v * H], 2, 2) }
    })
    const paint: Material3D = { color: o.color ?? '#35597a', rough: 0.4, texture: (u, v) => 0.93 + 0.1 * tile(u * 0.6, v * 3) }, white: Material3D = { color: o.frame ?? '#e4dfd4', rough: 0.45 }
    const beam = part3d(m.beam, { color: o.light ?? '#ffe3b0', rough: 1, metal: 1, glow: 1.5, shadow: false })
    beam.visible = (t) => o.light !== null && o.light !== undefined && open(t) > 0.004
    const hinge: Vec3 = [-W / 2, -0.012, 0], leaf = (t: number): Pose3D => pose3d({ at: hinge, turn: [0, 0, -angle(t)] })
    return new Prop3D('door', [W + 0.3, 0.18, H + 0.14], [part3d(m.frame, white), beam, rig3d([part3d(m.leaf, paint), part3d(m.raised, paint), part3d(m.brass, brass(0.24)), part3d(m.hinges, steel(0.4, '#8d8f92'))], leaf)], o, { knob: (t) => { const p = leaf(t), x = W - 0.065, y = -0.075; return [p[0] * x + p[1] * y + p[3], p[4] * x + p[5] * y + p[7], 0.98] }, middle: [0, 0, 1] })
}
