/** Small things of stories and of mathematics: dice, coins, cards, glass and instruments. Sizes are in meters. */
import { clamp, lerp } from '../../numbers'
import { hash, scatter } from '../../noise'
import { toPaint, type ColorInput, type Rgba } from '../../color'
import { circlePath, type Path } from '../../geometry'
import { Prop3D, TAU, amount, ball, box, brass, checked, extrude, gold, lathe, merge, moved, oneOf, once, part3d, plastic, pose3d, rig3d, ringOf, rounded, sheet, shown, slab, spun, steel, tile, tube, way, whole, type Material3D, type Mesh3D, type Moving, type Pose3D, type PropOptions, type Vec3 } from './kit'

const meters = (name: string, key: string, value: number | undefined, start: number, low: number, high: number): number => {
    const v = value ?? start
    if (!(Number.isFinite(v) && v >= low && v <= high)) throw new Error(`prop3d.${name}: ${key} is ${shown(v)}. Give a length in meters from ${low} to ${high}`)
    return v
}

// ── Chance ──────────────────────────────────────────────────────────────────

/** The turn that brings each face of a die to the top: the faces of two sides have seven pips together. */
const FACE_UP: Readonly<Record<number, Vec3>> = { 1: [0, 0, 0], 6: [Math.PI, 0, 0], 2: [Math.PI / 2, 0, 0], 5: [-Math.PI / 2, 0, 0], 3: [0, -Math.PI / 2, 0], 4: [0, Math.PI / 2, 0] }
export interface DieOptions extends PropOptions {
    /** The face that is up, or that comes up after a roll. Defaults to 1. */
    face?: number
    /** A roll: when it starts, how long it takes, and where the die comes from. It ends at its place, with its face up. */
    roll?: { start?: number; duration?: number; from?: Vec3; seed?: number }
    size?: number
    color?: ColorInput
    /** The color of its pips. */
    pips?: ColorInput
}
/** A die that lands on the face that you say. */
export function die(options?: DieOptions): Prop3D {
    const o = checked('die', options, ['face', 'roll', 'size', 'color', 'pips']), face = whole('die', 'face', o.face, 1, 1, 6), S = meters('die', 'size', o.size, 0.016, 0.004, 5)
    const m = once('die', () => {
        // A cube with round corners, of one meter, with dishes for the pips.
        const rings: Mesh3D[] = [], r = 0.5, spots: readonly (readonly [n: number, list: readonly (readonly [number, number])[]])[] = [[1, [[0, 0]]], [2, [[-1, 1], [1, -1]]], [3, [[-1, 1], [0, 0], [1, -1]]], [4, [[-1, 1], [1, 1], [-1, -1], [1, -1]]], [5, [[-1, 1], [1, 1], [0, 0], [-1, -1], [1, -1]]], [6, [[-1, 1], [1, 1], [-1, 0], [1, 0], [-1, -1], [1, -1]]]]
        const side = (n: number, p: Vec3): Vec3 => { const [a, b, c] = p; return n === 1 ? [a, b, c] : n === 6 ? [a, -b, -c] : n === 2 ? [a, c, -b] : n === 5 ? [a, -c, b] : n === 3 ? [c, b, -a] : [-c, b, a] }
        const pips: Mesh3D[] = []
        for (const [n, list] of spots) {
            rings.push(sheet((u, v): Vec3 => {
                // More points at the round edges.
                const bend = (q: number) => { const s = (q - 0.5) * 2; return Math.sign(s) * Math.min(1, Math.abs(s) < 0.72 ? Math.abs(s) * 1.06 : 0.763 + (Math.abs(s) - 0.72) * 0.8464) }, a = bend(u), b = bend(v), k = Math.pow(Math.pow(Math.abs(a), 9) + Math.pow(Math.abs(b), 9) + 1, -1 / 9)
                return side(n, [a * k * r, b * k * r, k * r])
            }, 22, 22))
            for (const [x, y] of list) pips.push(merge([lathe([[0.1, 0.0012], [0.092, -0.0006], [0.06, -0.011], [0, -0.0135]], { sides: 26 }), pose3d({ at: side(n, [x * 0.25, y * 0.25, 0.4995]), turn: FACE_TURN[n]! })]), merge([lathe([[0.101, 0.0008], [0.0, 0.0009]], { sides: 26 }), pose3d({ at: side(n, [x * 0.25, y * 0.25, 0.4995]), turn: FACE_TURN[n]! })]))
        }
        return { body: { ...merge(...rings), closed: true }, pips: merge(...pips) }
    })
    const roll = o.roll, up = pose3d({ turn: FACE_UP[face]! })
    const at = (t: number): Pose3D => {
        const start = roll?.start ?? 0, long = roll?.duration ?? 1.4, u = roll ? clamp((t - start) / long) : 1, seed = roll?.seed ?? 1
        if (u >= 1) return pose3d({ at: [0, 0, S / 2] }, up, { scale: S })
        // It flies in, hops three times with less and less height, and turns slower as it comes to rest.
        const from = roll?.from ?? [-S * 14, -S * 5, S * 12], left = Math.pow(1 - u, 1.6), hops = [0, 0.34, 0.62, 0.82, 0.94, 1], high = [from[2], S * 3.2, S * 1.4, S * 0.5, S * 0.12]
        let k = 0
        while (k + 1 < hops.length - 1 && u >= hops[k + 1]!) k++
        const w = (u - hops[k]!) / (hops[k + 1]! - hops[k]!), z = k === 0 ? high[0]! * (1 - w * w) : high[k]! * 4 * w * (1 - w)
        const spin = left * TAU * (1.6 + scatter(seed, 1, 2)), axis: Vec3 = [0.5 + 0.5 * scatter(seed, 3, 1), 0.6 + 0.4 * scatter(seed, 5, 2), 0.4 * (scatter(seed, 7, 3) - 0.5)], l = Math.hypot(axis[0], axis[1], axis[2])
        // A die that stands on an edge is higher than one on a face.
        const c = Math.cos(spin), s = Math.sin(spin), q = 1 - c, [ax, ay, az] = [axis[0] / l, axis[1] / l, axis[2] / l], turn: Pose3D = [c + ax * ax * q, ax * ay * q - az * s, ax * az * q + ay * s, 0, ay * ax * q + az * s, c + ay * ay * q, ay * az * q - ax * s, 0, az * ax * q - ay * s, az * ay * q + ax * s, c + az * az * q, 0]
        const reach = (Math.abs(turn[8]) + Math.abs(turn[9]) + Math.abs(turn[10])) / 2 * S
        return pose3d({ at: [from[0] * left, from[1] * left, z + reach * 0.96 + S * 0.02] }, turn, up, { scale: S })
    }
    return new Prop3D('die', [S, S, S], [rig3d([part3d(m.body, { color: o.color ?? '#f3eee2', rough: 0.22 }), part3d(m.pips, { color: o.pips ?? '#26221f', rough: 0.35 })], at)], o, { top: [0, 0, S], middle: (t) => { const p = at(t); return [p[3], p[7], p[11]] } })
}
/** The turn of a pip on each face. */
const FACE_TURN: Readonly<Record<number, Vec3>> = { 1: [0, 0, 0], 6: [Math.PI, 0, 0], 2: [Math.PI / 2, 0, 0], 5: [-Math.PI / 2, 0, 0], 3: [0, Math.PI / 2, 0], 4: [0, -Math.PI / 2, 0] }

export interface CoinOptions extends PropOptions {
    /** How far it has turned around its lying axis, in turns: 0 shows heads, and 0.5 shows tails. */
    flip?: Moving<number>
    /** How high it is over its place, in meters. */
    high?: Moving<number>
    /** It stands on its edge, and `spin` is how far it has turned, in turns. */
    stand?: boolean
    spin?: Moving<number>
    material?: 'gold' | 'silver' | 'copper'
    radius?: number
}
/** A coin with a star on one side and a wreath on the other. It lies on the ground. */
export function coin(options?: CoinOptions): Prop3D {
    const o = checked('coin', options, ['flip', 'high', 'stand', 'spin', 'material', 'radius']), kind = oneOf('coin', 'material', o.material, 'gold', ['gold', 'silver', 'copper']), k = meters('coin', 'radius', o.radius, 0.015, 0.003, 5) / 0.015, flip = amount('coin', 'flip', o.flip, 0, -1e6, 1e6, 'a count of turns'), high = amount('coin', 'high', o.high, 0, 0, 1e4, 'a height in meters'), spin = amount('coin', 'spin', o.spin, 0, -1e6, 1e6, 'a count of turns'), R = 0.015, T = 0.0022
    const m = once('coin', () => {
        const edge = sheet((u, v): Vec3 => { const a = u * TAU, r = R - 0.00012 * (0.5 + 0.5 * Math.cos(a * 90)) * (v > 0.12 && v < 0.88 ? 1 : 0); return [Math.cos(a) * r, Math.sin(a) * r, (v - 0.5) * T] }, 360, 5), face = spun([[R, T / 2 - 0.0003], [R, T / 2], [R - 0.0011, T / 2 + 0.00005], [R - 0.0014, T / 2 - 0.0003], [0, T / 2 - 0.00022]], 0.00018, 72, 3)
        const beads = merge(...Array.from({ length: 48 }, (_, j) => moved(ball(0.00038, { sides: 8, rings: 5 }), [Math.cos(j / 48 * TAU) * (R - 0.0021), Math.sin(j / 48 * TAU) * (R - 0.0021), T / 2 - 0.0003], [0, 0, 0], [1, 1, 0.6])))
        // A star with a ridge on each arm.
        const star: Mesh3D = (() => { const pts = Array.from({ length: 10 }, (_, j): Vec3 => { const a = j / 10 * TAU + Math.PI / 2, r = j % 2 ? 0.0035 : 0.0086; return [Math.cos(a) * r, Math.sin(a) * r, T / 2 - 0.00028] }), top: Vec3 = [0, 0, T / 2 + 0.00055], p: number[] = [], n: number[] = [], i: number[] = []; pts.forEach((q, j) => { const w = pts[(j + 1) % 10]!, u = [w[0] - q[0], w[1] - q[1], w[2] - q[2]], v = [top[0] - q[0], top[1] - q[1], top[2] - q[2]], c = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!], l = Math.hypot(c[0]!, c[1]!, c[2]!); for (const e of [q, w, top]) { i.push(p.length / 3); p.push(...e); n.push(c[0]! / l, c[1]! / l, c[2]! / l) } }); return { p: Float32Array.from(p), n: Float32Array.from(n), uv: new Float32Array(p.length / 3 * 2), i: Uint32Array.from(i), closed: false } })()
        const leaf = merge([ball(1, { sides: 12, rings: 8 }), pose3d({ scale: [0.0022, 0.00085, 0.00042] })]), wreath = merge(...[-1, 1].flatMap((s) => Array.from({ length: 9 }, (_, j) => { const a = -Math.PI / 2 + s * (0.25 + j * 0.27), r = 0.0078 + 0.0005 * (j % 2); return [moved(leaf, [Math.cos(a) * (r + 0.0009), Math.sin(a) * (r + 0.0009), T / 2 - 0.0002], [0, 0, a + s * (Math.PI / 2 - 0.45)]), moved(leaf, [Math.cos(a) * (r - 0.0011), Math.sin(a) * (r - 0.0011), T / 2 - 0.0002], [0, 0, a + s * (Math.PI / 2 + 0.5)])] }).flat()), ...[-1, 1].map((s) => tube(Array.from({ length: 16 }, (_, j): Vec3 => { const a = -Math.PI / 2 + s * (0.1 + j * 0.165); return [Math.cos(a) * 0.0079, Math.sin(a) * 0.0079, T / 2 - 0.00025] }), 0.00022, { sides: 6 })), [extrude(circlePath(0, 0, 0.0032) as Path, 0.0006), pose3d({ at: [0, 0, T / 2 - 0.0003] })])
        const back = pose3d({ turn: [Math.PI, 0, 0] })
        return merge(edge, face, [face, back], beads, [beads, back], star, [wreath, back])
    })
    const look = kind === 'gold' ? gold(0.3) : kind === 'silver' ? steel(0.28, '#cfd4d9') : { color: '#d88f66', metal: 1, rough: 0.34 }, pose = (t: number): Pose3D => (o.stand ? pose3d({ at: [0, 0, R * k + high(t)], turn: [0, 0, spin(t) * TAU] }, { turn: [Math.PI / 2, 0, 0], scale: k }) : pose3d({ at: [0, 0, T / 2 * k + high(t)], turn: [flip(t) * TAU, 0, 0] }, { turn: [0, 0, spin(t) * TAU], scale: k }))
    return new Prop3D('coin', [2 * R * k, 2 * R * k, (o.stand ? 2 * R : T) * k], [part3d(m, look, pose)], o, { middle: (t) => { const p = pose(t); return [p[3], p[7], p[11]] } })
}
const SUITS = ['spades', 'hearts', 'diamonds', 'clubs'] as const
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const
export interface CardOptions extends PropOptions {
    suit?: 'spades' | 'hearts' | 'diamonds' | 'clubs'
    /** 'A', '2' to '10', 'J', 'Q' or 'K'. */
    rank?: string
    /** How far it is turned over, from 0, its back, to 1, its face. */
    show?: Moving<number>
    /** How much it bends, from 0 to 1. */
    bend?: Moving<number>
    /** The color of its back. */
    back?: ColorInput
}
/** A heart with its tip down: two circles, and the lines from them to the tip. `v` is up. */
const inHeart = (a: number, v: number): boolean => Math.hypot(a - 0.215, v - 0.16) < 0.262 || (v < -0.009 ? a < 0.846 * (v + 0.5) : v < 0.16 && a < 0.215)
/** Is a place in the sign of a suit? The sign is one unit high and has its middle at 0, and `y` is down. */
export function inSuit(suit: string, x: number, y: number): boolean {
    const a = Math.abs(x), stem = y > 0.05 && y < 0.5 && a < 0.03 + 0.5 * Math.max(0, y - 0.2) ** 1.6
    if (suit === 'diamonds') return Math.pow(a / 0.39, 0.92) + Math.pow(Math.abs(y) / 0.5, 0.92) < 1
    if (suit === 'hearts') return inHeart(a, -y + 0.02)
    if (suit === 'spades') return stem || inHeart(a / 0.96, (y + 0.06) / 0.92)
    return stem || Math.hypot(a, y + 0.25) < 0.225 || Math.hypot(a - 0.245, y - 0.075) < 0.222 || (a < 0.12 && Math.abs(y + 0.02) < 0.14)
}
/** Strokes of the letters of a rank, in a box that is one unit high. */
const RANK_STROKES: Readonly<Record<string, readonly (readonly (readonly [number, number])[])[]>> = {
    A: [[[-0.3, 0.5], [0, -0.5], [0.3, 0.5]], [[-0.19, 0.16], [0.19, 0.16]]], J: [[[0.16, -0.5], [0.16, 0.22], [0.1, 0.42], [-0.06, 0.5], [-0.2, 0.42], [-0.24, 0.24]]], Q: [[[0, -0.5], [0.22, -0.4], [0.3, -0.12], [0.3, 0.12], [0.22, 0.4], [0, 0.5], [-0.22, 0.4], [-0.3, 0.12], [-0.3, -0.12], [-0.22, -0.4], [0, -0.5]], [[0.06, 0.24], [0.32, 0.54]]], K: [[[-0.24, -0.5], [-0.24, 0.5]], [[0.28, -0.5], [-0.22, 0.1]], [[-0.06, -0.08], [0.3, 0.5]]],
    '2': [[[-0.24, -0.28], [-0.14, -0.46], [0.05, -0.5], [0.22, -0.38], [0.22, -0.16], [-0.26, 0.5], [0.27, 0.5]]], '3': [[[-0.24, -0.5], [0.24, -0.5], [-0.02, -0.1], [0.18, -0.02], [0.26, 0.2], [0.16, 0.44], [-0.06, 0.5], [-0.26, 0.4]]], '4': [[[0.14, 0.5], [0.14, -0.5], [-0.3, 0.2], [0.3, 0.2]]], '5': [[[0.22, -0.5], [-0.2, -0.5], [-0.24, -0.06], [0.04, -0.12], [0.24, 0.04], [0.26, 0.26], [0.1, 0.47], [-0.12, 0.5], [-0.28, 0.38]]], '6': [[[0.2, -0.46], [0, -0.5], [-0.2, -0.3], [-0.27, 0.1], [-0.2, 0.4], [0, 0.5], [0.2, 0.4], [0.26, 0.2], [0.18, 0.0], [0, -0.06], [-0.2, 0.04]]], '7': [[[-0.26, -0.5], [0.26, -0.5], [-0.06, 0.5]]], '8': [[[0, -0.5], [0.2, -0.4], [0.2, -0.16], [0, -0.04], [-0.24, 0.12], [-0.24, 0.38], [0, 0.5], [0.24, 0.38], [0.24, 0.12], [0, -0.04], [-0.2, -0.16], [-0.2, -0.4], [0, -0.5]]], '9': [[[0.2, -0.04], [0, 0.06], [-0.18, 0], [-0.26, -0.2], [-0.2, -0.4], [0, -0.5], [0.2, -0.4], [0.27, -0.1], [0.2, 0.3], [0, 0.5], [-0.2, 0.46]]], '10': [[[-0.4, -0.5], [-0.4, 0.5]], [[0.18, -0.5], [0.36, -0.36], [0.38, 0], [0.36, 0.36], [0.18, 0.5], [0, 0.36], [-0.02, 0], [0, -0.36], [0.18, -0.5]]],
}
const near = (strokes: readonly (readonly (readonly [number, number])[])[], x: number, y: number, r: number): boolean => strokes.some((line) => { for (let k = 0; k + 1 < line.length; k++) { const [ax, ay] = line[k]!, [bx, by] = line[k + 1]!, dx = bx - ax, dy = by - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)); if (Math.hypot(x - ax - dx * t, y - ay - dy * t) < r) return true } return false })
const PIPS: Readonly<Record<number, readonly (readonly [number, number])[]>> = (() => { const L = -1, M = 0, R = 1, third = 0.333; return { 1: [[M, 0]], 2: [[M, -1], [M, 1]], 3: [[M, -1], [M, 0], [M, 1]], 4: [[L, -1], [R, -1], [L, 1], [R, 1]], 5: [[L, -1], [R, -1], [M, 0], [L, 1], [R, 1]], 6: [[L, -1], [R, -1], [L, 0], [R, 0], [L, 1], [R, 1]], 7: [[L, -1], [R, -1], [M, -0.5], [L, 0], [R, 0], [L, 1], [R, 1]], 8: [[L, -1], [R, -1], [M, -0.5], [L, 0], [R, 0], [M, 0.5], [L, 1], [R, 1]], 9: [[L, -1], [R, -1], [L, -third], [R, -third], [M, 0], [L, third], [R, third], [L, 1], [R, 1]], 10: [[L, -1], [R, -1], [M, -0.67], [L, -third], [R, -third], [L, third], [R, third], [M, 0.67], [L, 1], [R, 1]] } })()
/** A playing card that lies on the ground and turns over. */
export function card(options?: CardOptions): Prop3D {
    const o = checked('card', options, ['suit', 'rank', 'show', 'bend', 'back']), suit = oneOf('card', 'suit', o.suit, 'hearts', SUITS), rank = oneOf('card', 'rank', o.rank as (typeof RANKS)[number] | undefined, 'A', RANKS), show = amount('card', 'show', o.show, 1, 0, 1, 'a number from 0, its back, to 1, its face'), bend = amount('card', 'bend', o.bend, 0.12, 0, 1, 'a number from 0 to 1'), W = 0.063, H = 0.088, r = 0.0032
    const red = suit === 'hearts' || suit === 'diamonds', ink: readonly [number, number, number] = red ? [0.62, 0.016, 0.02] : [0.012, 0.012, 0.016], white: readonly [number, number, number] = [0.93, 0.91, 0.86], strokes = RANK_STROKES[rank]!, value = rank === 'A' ? 1 : Number(rank)
    const corner = (x: number, y: number): boolean => near(strokes, (x + W / 2 - 0.0058) / 0.0072, (y + H / 2 - 0.0075) / 0.0072, 0.085) || inSuit(suit, (x + W / 2 - 0.0058) / 0.0056, (y + H / 2 - 0.0168) / 0.0056)
    const face = (u: number, v: number): readonly [number, number, number] => {
        const x = (u - 0.5) * W, y = (0.5 - v) * H
        if (corner(x, y) || corner(-x, -y)) return ink
        if (Number.isFinite(value)) {
            const size = value === 1 ? 0.03 : 0.0125
            for (const [px, py] of PIPS[value]!) { const dx = x - px * 0.0125, dy = y - py * 0.0285, turned = py > 0.01 && value > 1 ? -1 : 1; if (Math.abs(dx) < size && Math.abs(dy) < size && inSuit(suit, dx / size * turned, dy / size * turned)) return ink }
            return white
        }
        // A picture card: a frame, with the letter and its sign, the same from both sides.
        const s = y < 0 ? 1 : -1, X = x * s, Y = y * s, inside = Math.abs(x) < 0.0215 && Math.abs(y) < 0.0345
        if (Math.abs(Math.max(Math.abs(x) - 0.0215, Math.abs(y) - 0.0345)) < 0.0004) return ink
        if (!inside) return white
        if (Math.abs(Y + X * 0.35) < 0.0011) return ink
        if (near(strokes, (X - 0.003) / 0.017, (Y + 0.018) / 0.017, 0.09)) return ink
        if (inSuit(suit, (X + 0.0145) / 0.0095, (Y + 0.0275) / 0.0095)) return ink
        return (Math.floor((x + y) * 900) + Math.floor((x - y) * 900)) % 2 === 0 ? [0.9, 0.84, 0.66] : [0.93, 0.88, 0.74]
    }
    const paint = toPaint((o.back ?? '#27468a') as ColorInput) as Rgba, own = [0, 1, 2].map((k) => Math.pow(paint[k]! / 255, 2.2)), pale = own.map((c) => c + (0.9 - c) * 0.55)
    const behind = (u: number, v: number): readonly [number, number, number] => {
        const x = (u - 0.5) * W, y = (v - 0.5) * H, edge = Math.max(Math.abs(x) - W / 2, Math.abs(y) - H / 2)
        if (edge > -0.0042 || (edge < -0.0052 && edge > -0.0058)) return white
        // A lattice of lines with a dot in each of its fields.
        const frac = (q: number) => q - Math.floor(q), a = frac((x + y) * 190), b = frac((x - y) * 190), line = Math.min(a, 1 - a, b, 1 - b)
        return (line < 0.09 || Math.hypot(a - 0.5, b - 0.5) < 0.17 ? pale : own) as unknown as readonly [number, number, number]
    }
    // More points at the corners, so that they are round.
    const stops = (long: number) => { const q = [0, 0.08, 0.2, 0.36, 0.6, 1].map((k) => k * r); return [...q, ...[0.3, 0.5, 0.7].map((k) => k * long), ...q.map((k) => long - k).reverse()] }, xs = stops(W), ys = stops(H), N = xs.length - 1
    const flatSheet = (z: number): Mesh3D => {
        const mesh = sheet((u, v): Vec3 => [u, v, 0], N, N), p = mesh.p.slice(), uv = mesh.uv.slice()
        for (let j = 0; j <= N; j++) for (let k = 0; k <= N; k++) {
            const x = xs[k]! - W / 2, y = ys[j]! - H / 2, cx = Math.max(Math.abs(x) - (W / 2 - r), 0), cy = Math.max(Math.abs(y) - (H / 2 - r), 0), d = Math.hypot(cx, cy), s = d > r ? r / d : 1, o3 = j * (N + 1) + k
            p[o3 * 3] = Math.sign(x) * (Math.min(Math.abs(x), W / 2 - r) + cx * s); p[o3 * 3 + 1] = Math.sign(y) * (Math.min(Math.abs(y), H / 2 - r) + cy * s); p[o3 * 3 + 2] = z
            uv[o3 * 2] = p[o3 * 3]! / W + 0.5; uv[o3 * 2 + 1] = p[o3 * 3 + 1]! / H + 0.5
        }
        return { ...mesh, p, uv }
    }
    const front = flatSheet(0.00012), rear = flatSheet(-0.00012), live = [front, rear].map((mesh) => ({ rest: mesh.p.slice(), mesh: { ...mesh, p: mesh.p.slice(), n: mesh.n.slice() } as Mesh3D }))
    const shape = (t: number): void => { const c = bend(t) * 11; for (const { rest, mesh } of live) for (let k = 0; k < rest.length; k += 3) { const y = rest[k + 1]!, a = y * c; mesh.p[k] = rest[k]!; mesh.p[k + 1] = y * (1 - a * a / 6); mesh.p[k + 2] = rest[k + 2]! + y * a / 2; mesh.n[k] = 0; mesh.n[k + 1] = -Math.sin(a); mesh.n[k + 2] = Math.cos(a) } }
    const pose = (t: number): Pose3D => { shape(t); const a = (1 - show(t)) * Math.PI, lift = Math.abs(Math.sin(a)) * W / 2; return pose3d({ at: [0, 0, 0.0004 + lift + Math.max(0, -Math.cos(a)) * bend(t) * 0.0107], turn: [0, a, 0] }) }
    return new Prop3D('card', [W, H, 0.001], [rig3d([part3d(live[0]!.mesh, { color: '#ffffff', rough: 0.4, texture: face }), part3d(live[1]!.mesh, { color: '#ffffff', rough: 0.4, texture: behind })], pose)], o, { middle: [0, 0, 0.001] })
}

// ── Glass and light ─────────────────────────────────────────────────────────

export interface BulbOptions extends PropOptions {
    /** How bright it is, from 0 to 1. */
    on?: Moving<number>
    light?: ColorInput
}
/** A light bulb that stands on its screw, with a wire that glows. */
export function bulb(options?: BulbOptions): Prop3D {
    const o = checked('bulb', options, ['on', 'light']), on = amount('bulb', 'on', o.on, 1, 0, 1, 'a number from 0, off, to 1'), light = o.light ?? '#ffb44f'
    const m = once('bulb', () => {
        const shape = [[0.013, 0.027], [0.0145, 0.034], [0.019, 0.046], [0.0255, 0.06], [0.0295, 0.073], [0.03, 0.084], [0.027, 0.095], [0.02, 0.1045], [0.01, 0.1095], [0, 0.111]] as const, profile = rounded(shape, 0.02, 4), screw = tube(Array.from({ length: 20 * 5 + 1 }, (_, k): Vec3 => { const a = k / 20 * TAU; return [Math.cos(a) * 0.0128, Math.sin(a) * 0.0128, 0.006 + k / 100 * 0.017] }), 0.0019, { sides: 8 })
        const coil = tube(Array.from({ length: 121 }, (_, k): Vec3 => { const u = k / 120, a = u * TAU * 13, x = lerp(-0.011, 0.011, u), up = 0.076 + 0.004 * Math.sin(u * Math.PI * 4) * 0.6; return [x, Math.cos(a) * 0.0016, up + Math.sin(a) * 0.0016] }), 0.00042, { sides: 5 }), posts = merge(...[-1, 1].map((s) => tube(way([[s * 0.0026, 0, 0.044], [s * 0.005, 0, 0.056], [s * 0.011, 0, 0.0765]], 5), 0.0005, { sides: 6 })), tube([[0, 0, 0.05], [0, 0, 0.072]], 0.0004, { sides: 5 }))
        return { screw: merge(screw, spun([[0, 0.0], [0.0045, 0.0], [0.0055, 0.003], [0.0118, 0.005], [0.0122, 0.024], [0.0135, 0.027], [0.0135, 0.0295]], 0.0008, 40)), foot: spun([[0, 0], [0.0042, 0.0], [0.0042, 0.002], [0.0085, 0.0045]], 0.0006, 28), stem: spun([[0.0105, 0.028], [0.006, 0.034], [0.0032, 0.042], [0.0034, 0.05], [0.0016, 0.053], [0, 0.0535]], 0.002, 28), coil, posts, glass: lathe(profile, { sides: 56 }), shine: lathe(profile.map(([r, z]) => [r * 0.985, z] as const), { sides: 56, from: 2.6, to: 3.3 }) }
    })
    return new Prop3D('bulb', [0.06, 0.06, 0.111], [part3d(m.screw, brass(0.32)), part3d(m.foot, plastic('#2b2825', 0.5)), part3d(m.stem, { color: '#cfdad8', rough: 0.15, shadow: false, clear: () => 0.45 }), part3d(m.posts, steel(0.4, '#8f9396')), part3d(m.coil, { color: light, rough: 0.6, glow: 4, texture: (_u, _v, t) => 0.12 + 1.1 * on(t) }), part3d(m.glass, { color: light, rough: 0.05, shadow: false, glow: 0.5, clear: (_u, _v, t) => 0.07 + 0.24 * on(t) }), part3d(m.shine, { color: '#ffffff', rough: 0.1, glow: 0.6, shadow: false, clear: (u, v) => 0.34 * Math.sin(u * Math.PI) ** 2 * Math.sin(clamp((v - 0.32) / 0.5) * Math.PI) ** 2 })], o, { light: [0, 0, 0.077], top: [0, 0, 0.111] })
}
export interface FlaskOptions extends PropOptions {
    kind?: 'cone' | 'round' | 'tube'
    /** How full it is, from 0 to 1. */
    fill?: Moving<number>
    /** The color of what is in it. */
    color?: ColorInput
    /** How much it bubbles, from 0 to 1. */
    bubbles?: Moving<number>
}
/** A flask of a laboratory with a liquid in it. */
export function flask(options?: FlaskOptions): Prop3D {
    const o = checked('flask', options, ['kind', 'fill', 'color', 'bubbles']), kind = oneOf('flask', 'kind', o.kind, 'cone', ['cone', 'round', 'tube']), fill = amount('flask', 'fill', o.fill, 0.5, 0, 1, 'a number from 0 to 1'), bubbles = amount('flask', 'bubbles', o.bubbles, 0, 0, 1, 'a number from 0 to 1')
    const shape: readonly (readonly [number, number])[] = kind === 'cone' ? [[0, 0], [0.046, 0], [0.05, 0.004], [0.049, 0.01], [0.017, 0.092], [0.0155, 0.1], [0.0155, 0.142], [0.0185, 0.146], [0.0185, 0.149]] : kind === 'round' ? [[0, 0.0], [0.02, 0.0], [0.036, 0.011], [0.0465, 0.028], [0.05, 0.048], [0.0465, 0.068], [0.036, 0.085], [0.0215, 0.094], [0.0155, 0.1], [0.015, 0.15], [0.018, 0.154], [0.018, 0.157]] : [[0, 0], [0.006, 0.0012], [0.0095, 0.0045], [0.011, 0.011], [0.011, 0.14], [0.0135, 0.1435], [0.0135, 0.1455]]
    const top = shape[shape.length - 1]![1], profile = rounded(shape, 0.006, 4), high = kind === 'cone' ? 0.088 : kind === 'round' ? 0.09 : 0.128
    const m = once(`flask ${kind}`, () => ({ wall: lathe(profile, { sides: 56 }), lip: merge([ringOf(shape[shape.length - 1]![0], 0.0012, 56, 8), pose3d({ at: [0, 0, top] })]), foot: merge([ringOf(Math.max(0.006, shape[1]![0] * 0.96), 0.0011, 56, 6), pose3d({ at: [0, 0, 0.0016] })]), bubble: ball(1, { sides: 12, rings: 8 }) }))
    const widthAt = (z: number) => { let k = 0; while (k + 2 < profile.length && profile[k + 1]![1] < z) k++; const [a, b] = [profile[k]!, profile[k + 1]!]; return lerp(a[0], b[0], clamp((z - a[1]) / (b[1] - a[1] || 1))) }
    // The liquid is made again for each height, so that its side is the side of the glass.
    const SIDES = 40, ROWS = 14, liquid = lathe(Array.from({ length: ROWS + 3 }, (_, k) => [1 + k * 1e-3, k] as const), { sides: SIDES }), live: Mesh3D = { ...liquid, p: liquid.p.slice(), n: liquid.n.slice(), closed: true }
    const shapeOf = (t: number): void => {
        const level = Math.max(0.0016, fill(t) * high)
        for (let j = 0; j <= ROWS + 2; j++) for (let k = 0; k <= SIDES; k++) {
            const a = k / SIDES * TAU, o3 = (j * (SIDES + 1) + k) * 3, q = Math.min(1, j / ROWS), z = 0.0012 + level * q, w = widthAt(z) - 0.0016, r = j <= ROWS ? Math.max(0, w) + (j === ROWS ? 0.0004 : 0) : j === ROWS + 1 ? Math.max(0, w) * 0.86 : 0, top2 = j > ROWS
            live.p[o3] = Math.cos(a) * r; live.p[o3 + 1] = Math.sin(a) * r; live.p[o3 + 2] = z - (top2 ? 0.0006 : 0)
            const dz = 0.001, slope = (widthAt(z + dz) - widthAt(Math.max(0, z - dz))) / (2 * dz), l = Math.hypot(1, slope)
            live.n[o3] = top2 ? 0 : Math.cos(a) / l; live.n[o3 + 1] = top2 ? 0 : Math.sin(a) / l; live.n[o3 + 2] = top2 ? 1 : -slope / l
        }
    }
    const color = o.color ?? '#3aa0d8', body = part3d(live, { color, rough: 0.1, glow: 0.14, through: 0.5 }, (t) => { shapeOf(t); return pose3d() })
    body.visible = (t) => fill(t) > 0.004
    const rising = Array.from({ length: 14 }, (_, k) => { const b = part3d(m.bubble, { color: '#ffffff', rough: 0.05, shadow: false, clear: () => 0.45 }, (t) => { const speed = 0.25 + 0.3 * hash(k * 3), u = (t * speed + hash(k)) % 1, z = 0.004 + u * fill(t) * high, w = Math.max(0, widthAt(z) - 0.004), a = hash(k * 7) * TAU + t * 0.6, r = (0.0009 + 0.0016 * hash(k * 5)) * (0.6 + 0.5 * u); return pose3d({ at: [Math.cos(a) * w * 0.96, Math.sin(a) * w * 0.96, z], scale: r }) }); b.visible = (t) => bubbles(t) > k / 14; return b })
    return new Prop3D('flask', [0.1, 0.1, top], [body, ...rising, part3d(m.wall, { color: '#e9f4f8', rough: 0.04, shadow: false, clear: (u, v) => 0.1 + 0.1 * Math.abs(Math.cos(u * TAU * 1 + 0.6)) ** 10 + (v < 0.03 ? 0.15 : 0) }), part3d(m.lip, { color: '#e6f1f5', rough: 0.06, shadow: false, clear: () => 0.5 }), part3d(m.foot, { color: '#e6f1f5', rough: 0.06, shadow: false, clear: () => 0.4 }), part3d(once(`flask shine ${kind}`, () => lathe(profile.map(([r, z]) => [r * 1.003, z] as const), { sides: 40, from: 3.5, to: 3.95 })), { color: '#ffffff', rough: 0.1, glow: 0.7, shadow: false, clear: (u, v) => 0.42 * Math.sin(u * Math.PI) ** 2 * (v > 0.12 && v < 0.94 ? 1 : 0) })], o, { mouth: [0, 0, top], level: (t) => [0, 0, fill(t) * high] })
}
export interface MagnifierOptions extends PropOptions { color?: ColorInput }
/** A magnifying glass that lies on the ground, with its handle to the front. */
export function magnifier(options?: MagnifierOptions): Prop3D {
    const o = checked('magnifier', options, ['color']), R = 0.042
    const m = once('magnifier', () => ({ ring: spun([[R - 0.0015, -0.005], [R + 0.004, -0.005], [R + 0.0055, -0.003], [R + 0.0055, 0.003], [R + 0.004, 0.005], [R - 0.0015, 0.005], [R - 0.0005, 0.0025], [R - 0.0005, -0.0025], [R - 0.0015, -0.005]], 0.0012, 72), lens: lathe(Array.from({ length: 9 }, (_, k) => [R * Math.cos(k / 8 * Math.PI / 2), 0.005 * Math.sin(k / 8 * Math.PI / 2)] as const), { sides: 56 }), neck: merge([spun([[0.0048, 0], [0.0062, 0.002], [0.0062, 0.005], [0.0045, 0.007], [0.0045, 0.018], [0.0075, 0.021], [0.0082, 0.028], [0.0082, 0.032]], 0.0012, 28), pose3d({ at: [0, -R - 0.004, 0], turn: [Math.PI / 2, 0, 0] })]), handle: merge([spun([[0.0078, 0.031], [0.009, 0.036], [0.0105, 0.06], [0.0112, 0.09], [0.0108, 0.112], [0.0122, 0.118], [0.0118, 0.126], [0.006, 0.13], [0, 0.1305]], 0.003, 32, 4), pose3d({ at: [0, -R - 0.004, 0], turn: [Math.PI / 2, 0, 0] })]) }))
    return new Prop3D('magnifier', [R * 2 + 0.011, R * 2 + 0.14, 0.022], [rig3d([part3d(m.ring, brass(0.22)), part3d(m.neck, brass(0.24)), part3d(m.handle, { color: o.color ?? '#5b3623', rough: 0.28, texture: (u, v) => 0.75 + 0.4 * tile(u * 0.6, v * 5) }), part3d(m.lens, { color: '#e3f1f6', rough: 0.03, shadow: false, clear: (u, v) => 0.1 + 0.18 * (1 - v) ** 4 + 0.1 * Math.max(0, Math.cos((u - 0.62) * TAU)) ** 8 * (1 - v) })], pose3d({ at: [0, 0, 0.0115] }))], o, { lens: [0, 0, 0.012], handle: [0, -R - 0.09, 0.0115] })
}
export interface TelescopeOptions extends PropOptions {
    /** How far it looks up, in radians. */
    up?: Moving<number>
    /** How far it is turned to its left, in radians. */
    around?: Moving<number>
    color?: ColorInput
}
/** A telescope of brass on three legs. Its large end looks away from the camera, to +y. */
export function telescope(options?: TelescopeOptions): Prop3D {
    const o = checked('telescope', options, ['up', 'around', 'color']), up = amount('telescope', 'up', o.up, 0.45, -0.3, 1.5, 'a turn in radians from -0.3 to 1.5'), about = amount('telescope', 'around', o.around, 0, -1e6, 1e6, 'a turn in radians'), Z = 1.12
    const m = once('telescope', () => {
        const along = (mesh: Mesh3D): readonly [Mesh3D, Pose3D] => [mesh, pose3d({ turn: [-Math.PI / 2, 0, 0] })]
        const tubeMesh = merge(along(spun([[0.04, -0.34], [0.044, -0.34], [0.044, -0.33], [0.041, -0.325], [0.041, 0.46], [0.047, 0.47], [0.052, 0.48], [0.053, 0.6], [0.05, 0.605], [0.047, 0.6]], 0.003, 48))), bands = merge(...[-0.2, 0.02, 0.24, 0.46].map((z) => along(spun([[0.04, z], [0.0435, z + 0.002], [0.0435, z + 0.016], [0.04, z + 0.018]], 0.0015, 48)))), draw = merge(along(spun([[0.028, -0.47], [0.032, -0.47], [0.032, -0.33]], 0.002, 40)), along(spun([[0.023, -0.56], [0.026, -0.56], [0.026, -0.46]], 0.002, 36))), eye = merge(along(spun([[0, -0.585], [0.011, -0.585], [0.011, -0.59], [0.03, -0.602], [0.033, -0.598], [0.03, -0.58], [0.02, -0.565], [0.02, -0.55], [0.026, -0.545]], 0.003, 40))), lens = merge(along(lathe(Array.from({ length: 7 }, (_, k) => [0.047 * Math.cos(k / 6 * Math.PI / 2), 0.585 + 0.006 * Math.sin(k / 6 * Math.PI / 2)] as const), { sides: 40 }))), cradle = merge(...[-0.06, 0.1].map((y) => [ringOf(0.0445, 0.0045, 40, 8), pose3d({ at: [0, y, 0], turn: [Math.PI / 2, 0, 0] })] as const), moved(box(0.026, 0.22, 0.016, 0.004), [0, 0.02, -0.052]))
        const head = merge(spun([[0, -0.12], [0.05, -0.12], [0.052, -0.11], [0.03, -0.095], [0.018, -0.08], [0.016, -0.07]], 0.004, 36)), fork = merge(...[-1, 1].map((s) => tube(way([[0, 0, -0.085], [s * 0.028, 0, -0.07], [s * 0.034, 0, -0.04], [s * 0.034, 0, -0.01]], 5), 0.0085, { sides: 12 })), [spun([[0, -0.052], [0.012, -0.052], [0.014, -0.044], [0.014, 0.044], [0.012, 0.052], [0, 0.052]], 0.003, 28), pose3d({ at: [0, 0, -0.04], turn: [0, Math.PI / 2, 0] })])
        const legs = merge(...[0, 1, 2].map((k) => { const a = k / 3 * TAU + 0.5, c = Math.cos(a), s = Math.sin(a); return tube([[c * 0.036, s * 0.036, Z - 0.11], [c * 0.2, s * 0.2, Z * 0.48], [c * 0.4, s * 0.4, 0.02]], (u) => 0.0175 - 0.006 * u, { sides: 14, flat: 0.72 }) })), feet = merge(...[0, 1, 2].map((k) => { const a = k / 3 * TAU + 0.5; return moved(spun([[0, 0], [0.009, 0.004], [0.013, 0.03], [0.011, 0.034]], 0.002, 20), [Math.cos(a) * 0.404, Math.sin(a) * 0.404, 0]) })), knees = merge(...[0, 1, 2].map((k) => { const a = k / 3 * TAU + 0.5; return moved(spun([[0.016, -0.018], [0.0175, -0.016], [0.0175, 0.016], [0.016, 0.018]], 0.002, 24), [Math.cos(a) * 0.2, Math.sin(a) * 0.2, Z * 0.48]) })), stay = merge(...[0, 1, 2].map((k) => { const a = k / 3 * TAU + 0.5; return tube([[0, 0, Z * 0.42], [Math.cos(a) * 0.21, Math.sin(a) * 0.21, Z * 0.45]], 0.0035, { sides: 8 }) }))
        return { tubeMesh, bands, draw, eye, lens, cradle, head, fork, legs, feet, knees, stay }
    })
    const wood: Material3D = { color: o.color ?? '#7a4a2a', rough: 0.36, texture: (u, v) => 0.75 + 0.4 * tile(u * 0.5, v * 9) }
    return new Prop3D('telescope', [0.8, 1.2, 1.5], [part3d(m.legs, wood), part3d(m.feet, brass()), part3d(m.knees, brass()), part3d(m.stay, brass()), rig3d([part3d(m.head, brass(0.3)), part3d(m.fork, brass(0.3)), rig3d([part3d(m.tubeMesh, { color: '#e2b368', metal: 1, rough: 0.22 }), part3d(m.bands, brass(0.34)), part3d(m.draw, gold(0.22)), part3d(m.eye, plastic('#2c2622', 0.4)), part3d(m.lens, { color: '#9fc4d8', rough: 0.04, metal: 0.4 }), part3d(m.cradle, brass(0.32))], (t) => pose3d({ turn: [up(t), 0, 0] }))], (t) => pose3d({ at: [0, 0, Z], turn: [0, 0, about(t)] }))], o, { eye: (t) => { const a = up(t), b = about(t), y = -0.6 * Math.cos(a), z = Z - 0.6 * Math.sin(a); return [-Math.sin(b) * y, Math.cos(b) * y, z] }, lens: (t) => { const a = up(t), b = about(t), y = 0.6 * Math.cos(a), z = Z + 0.6 * Math.sin(a); return [-Math.sin(b) * y, Math.cos(b) * y, z] } })
}
export interface PackageOptions extends PropOptions {
    width?: number
    depth?: number
    height?: number
    /** How far its flaps are open, from 0 to 1. */
    open?: Moving<number>
    color?: ColorInput
    /** The color of its tape, or none. */
    tape?: ColorInput | null
}
/** A package of cardboard with flaps that open. */
export function parcel(options?: PackageOptions): Prop3D {
    const o = checked('package', options, ['width', 'depth', 'height', 'open', 'color', 'tape']), W = meters('package', 'width', o.width, 0.4, 0.02, 5), D = meters('package', 'depth', o.depth, 0.3, 0.02, 5), H = meters('package', 'height', o.height, 0.28, 0.02, 5), open = amount('package', 'open', o.open, 0, 0, 1, 'a number from 0, shut, to 1, open'), T = 0.004
    const m = once(`package ${W} ${D} ${H}`, () => {
        const wall = (w: number, h: number): Mesh3D => box(w, T, h, 0.0012), body = merge(moved(wall(W, H), [0, -D / 2 + T / 2, H / 2]), moved(wall(W, H), [0, D / 2 - T / 2, H / 2]), moved(wall(D - 2 * T, H), [W / 2 - T / 2, 0, H / 2], [0, 0, Math.PI / 2]), moved(wall(D - 2 * T, H), [-W / 2 + T / 2, 0, H / 2], [0, 0, Math.PI / 2]), moved(box(W - T, D - T, T), [0, 0, T / 2]))
        const flap = (w: number, d: number): Mesh3D => merge(moved(slab(w - 0.003, d - 0.001, T * 0.8, 0.004, 0.0008, 3), [0, d / 2, 0])), long = flap(W, D / 2), short = flap(D, Math.min(D, W) / 2)
        const label = merge(moved(box(W * 0.32, 0.0006, H * 0.34), [W * 0.18, -D / 2 - 0.0004, H * 0.4])), tape = sheet((u, v): Vec3 => { const s = (v - 0.5) * 2 * (D / 2 + H * 0.22), over = Math.max(0, Math.abs(s) - D / 2); return [(u - 0.5) * 0.05, Math.sign(s) * Math.min(Math.abs(s), D / 2 + 0.0006), H + 0.0042 - over] }, 4, 60)
        return { body, long, short, label, tape }
    })
    const card: Material3D = { color: o.color ?? '#c29a68', rough: 0.9, texture: (u, v) => (0.93 + 0.1 * tile(u * 1.3, v * 1.3)) * (0.985 + 0.02 * Math.sin(u * 240)) }
    const label: Material3D = { color: '#f4f1ea', rough: 0.7, texture: (u, v) => { const bars = v > 0.1 && v < 0.36 && u > 0.1 && u < 0.9 && hash(Math.floor(u * 46) * 3.7) > 0.5, lines = v > 0.5 && v < 0.88 && Math.abs(((v - 0.5) * 8) % 1 - 0.5) < 0.16 && u > 0.1 && u < 0.45 + 0.4 * hash(Math.floor((v - 0.5) * 8)); return bars || lines ? 0.06 : 1 } }
    const ease = (t: number, from: number, to: number) => { const u = clamp((open(t) - from) / (to - from)); return u * u * (3 - 2 * u) }
    const long = (s: 1 | -1) => part3d(m.long, card, (t) => pose3d({ at: [0, s * D / 2, H + 0.0009], turn: [0, 0, s > 0 ? Math.PI : 0] }, { turn: [ease(t, 0.05, 0.7) * 2.35, 0, 0] })), short = (s: 1 | -1) => part3d(m.short, card, (t) => pose3d({ at: [s * W / 2, 0, H - 0.0028], turn: [0, 0, s > 0 ? Math.PI / 2 : -Math.PI / 2] }, { turn: [ease(t, 0.4, 1) * 2.2, 0, 0] }))
    const tape = part3d(m.tape, { color: o.tape ?? '#d9bd8d', rough: 0.2 })
    tape.visible = (t) => o.tape !== null && open(t) < 0.02
    return new Prop3D('package', [W, D, H], [part3d(m.body, card), part3d(m.label, label), long(1), long(-1), short(1), short(-1), tape], o, { top: [0, 0, H], left: [W / 2, 0, H / 2], right: [-W / 2, 0, H / 2], inside: [0, 0, H / 2] })
}
