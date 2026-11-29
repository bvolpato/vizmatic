/** What the props share: their options, their materials, and shapes with round edges. */
import type { ColorInput } from '../../color'
import { clamp, lerp } from '../../numbers'
import { hash } from '../../noise'
import { circlePath, polyPath, reverseRing, type Ring } from '../../geometry'
import { ball, box, capsule, extrude, lathe, loft, merge, mulPose, pose3d, sheet, tube, type Mesh3D, type Pose3D } from '../mesh'
import { Part3D, part3d, rig3d, type Material3D } from '../solid'
import type { Vec3 } from '../index'

export type Moving<T> = T | ((time: number) => T)
export const read = <T>(value: Moving<T>, time: number): T => (typeof value === 'function' ? (value as (time: number) => T)(time) : value)
export const TAU = Math.PI * 2
export const shown = (value: unknown): string => { try { return JSON.stringify(value)?.slice(0, 60) ?? String(value) } catch { return String(value) } }

export interface PropOptions {
    /** Where its foot is, in meters of the scene. A prop stands on the ground of its own space, and its front looks to -y. */
    at?: Moving<Vec3>
    /** How far it is turned to the left, in radians, or turns around the three axes. */
    turn?: Moving<number | Vec3>
    /** How much larger it is than the real thing. Defaults to 1. */
    scale?: number
    /** A place to be in, such as the hand of a person: `pose: ada.grip('right')`. `at` and `turn` are then in that place. */
    pose?: Moving<Pose3D>
}

/** A thing of the scene: parts, its size, and named places on it. */
export class Prop3D extends Part3D {
    constructor(readonly name: string, /** Width, depth and height in meters. */ readonly size: Vec3, parts: readonly Part3D[], private readonly options: PropOptions, private readonly spots: Readonly<Record<string, Vec3 | ((time: number) => Vec3)>> = {}) {
        super(null, null)
        this.add(...parts)
        this.pose = (time) => this.place(time)
    }
    /** Where it is at a time. */
    place(time: number): Pose3D {
        const { at, turn, scale = 1, pose } = this.options, t = read(turn ?? 0, time), own = at === undefined && turn === undefined && scale === 1 ? null : pose3d({ at: read(at ?? ([0, 0, 0] as Vec3), time), turn: typeof t === 'number' ? [0, 0, t] : t, scale })
        return pose === undefined ? own ?? pose3d() : own ? mulPose(read(pose, time), own) : read(pose, time)
    }
    /** A named place on it, as a point of the scene at a time: where a hand takes it, or where a light shines. */
    spot(name: string, time: number): Vec3 {
        const spot = Object.hasOwn(this.spots, name) ? this.spots[name]! : undefined
        if (!spot) throw new Error(`prop3d.${this.name}: there is no spot ${shown(name)}. Give one of ${Object.keys(this.spots).join(', ') || '(this prop has none)'}`)
        const p = typeof spot === 'function' ? spot(time) : spot, m = this.place(time)
        return [m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3], m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7], m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11]]
    }
    /** The names of its places. */
    get spotNames(): string[] { return Object.keys(this.spots) }
}

const COMMON = ['at', 'turn', 'scale', 'pose']
/** The options of a prop, checked: each name is one that it has, and each number is in its range. */
export function checked<T extends PropOptions>(name: string, options: T | undefined, own: readonly (keyof T & string)[]): T {
    const o = options ?? ({} as T)
    if (typeof o !== 'object' || Array.isArray(o)) throw new Error(`prop3d.${name}: the options are ${shown(o)}. Give an object, such as { at: [0, 0, 0] }`)
    const unknown = Object.keys(o).find((key) => !COMMON.includes(key) && !(own as readonly string[]).includes(key))
    if (unknown) throw new Error(`prop3d.${name}: there is no option ${shown(unknown)}. Give one of ${[...own, ...COMMON].join(', ')}`)
    if (o.scale !== undefined && !(Number.isFinite(o.scale) && o.scale > 0)) throw new Error(`prop3d.${name}: scale is ${shown(o.scale)}. Give a number over 0`)
    return o
}
/** A number that can move, held in its range. `what` says what to give. */
export function amount(name: string, key: string, value: Moving<number> | undefined, start: number, low: number, high: number, what: string): (time: number) => number {
    const say = (v: unknown) => new Error(`prop3d.${name}: ${key} is ${shown(v)}. Give ${what}`)
    if (value !== undefined && typeof value !== 'function' && !(Number.isFinite(value) && value >= low - 1e-9 && value <= high + 1e-9)) throw say(value)
    return (time) => { const v = value === undefined ? start : read(value, time); if (!Number.isFinite(v)) throw say(v); return clamp(v, low, high) }
}
export function whole(name: string, key: string, value: number | undefined, start: number, low: number, high: number): number {
    const v = value ?? start
    if (!(Number.isInteger(v) && v >= low && v <= high)) throw new Error(`prop3d.${name}: ${key} is ${shown(v)}. Give a whole number from ${low} to ${high}`)
    return v
}
export function oneOf<T extends string>(name: string, key: string, value: T | undefined, start: T, list: readonly T[]): T {
    const v = value ?? start
    if (!list.includes(v)) throw new Error(`prop3d.${name}: ${key} is ${shown(v)}. Give one of ${list.map((q) => `'${q}'`).join(', ')}`)
    return v
}

// ── Meshes that each prop makes one time ────────────────────────────────────

const kept = new Map<string, unknown>()
/** A thing that is made one time, and that all props of a kind share. */
export function once<T>(key: string, make: () => T): T {
    if (!kept.has(key)) kept.set(key, make())
    return kept.get(key) as T
}

// ── Materials ───────────────────────────────────────────────────────────────

const N = 128
/** Smooth noise that repeats after 1, from 0 to 1. A texture reads it at each pixel, so it is a table. */
const TILE = (() => {
    const out = new Float32Array(N * N)
    for (let o = 0; o < 4; o++) {
        const cells = 8 << o, a = Math.pow(0.55, o), at = (i: number, j: number) => hash(((i % cells) + cells) % cells * 1.37 + (((j % cells) + cells) % cells) * 91.7 + o * 513.1)
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const u = x / N * cells, v = y / N * cells, i = Math.floor(u), j = Math.floor(v), s = soft(u - i), t = soft(v - j); out[y * N + x]! += a * lerp(lerp(at(i, j), at(i + 1, j), s), lerp(at(i, j + 1), at(i + 1, j + 1), s), t) }
    }
    let low = Infinity, high = -Infinity
    for (const q of out) { low = Math.min(low, q); high = Math.max(high, q) }
    return out.map((q) => (q - low) / (high - low))
})()
function soft(t: number): number { return t * t * (3 - 2 * t) }
export function tile(x: number, y: number): number {
    const u = (x - Math.floor(x)) * N, v = (y - Math.floor(y)) * N, i = u | 0, j = v | 0, s = u - i, t = v - j, i1 = (i + 1) & 127, j1 = ((j + 1) & 127) * N, j0 = (j & 127) * N
    const a = TILE[j0 + (i & 127)]!, b = TILE[j0 + i1]!, c = TILE[j1 + (i & 127)]!, d = TILE[j1 + i1]!
    return a + (b - a) * s + (c - a + (a - b - c + d) * s) * t
}
type Tint = readonly [number, number, number]
/** The grain of wood: `x` along the board and `y` across it, in meters. */
export function grainAt(x: number, y: number): Tint {
    const warp = tile(x * 0.5, y * 1.1) * 2.2, band = tile(x * 0.28 + 0.3, y * 7.5 + warp * 0.22), fine = tile(x * 2.4, y * 46 + warp * 0.6), v = Math.max(0.2, 0.52 + 0.72 * band + 0.26 * (fine - 0.5)) * (tile(x * 8 + 0.5, y * 110) > 0.75 ? 0.86 : 1)
    return [v, v * (0.86 + 0.14 * v), v * (0.76 + 0.24 * v)]
}
/** Wood. The texture place of a box is in meters when it is made with `inMeters`. */
export const wood = (color: ColorInput, rough = 0.5): Material3D => ({ color, rough, texture: grainAt })
export const steel = (rough = 0.34, color: ColorInput = '#aeb4ba'): Material3D => ({ color, rough, metal: 1 })
export const brass = (rough = 0.3): Material3D => ({ color: '#e8b068', rough, metal: 1 })
export const gold = (rough = 0.28): Material3D => ({ color: '#f6bf5a', rough, metal: 1 })
export const copper = (rough = 0.35): Material3D => ({ color: '#e0916a', rough, metal: 1 })
/** Metal that was made flat by a brush: fine lines along u. */
export const brushed = (color: ColorInput = '#9ba1a8', rough = 0.4, lines = 60): Material3D => ({ color, rough, metal: 0.9, texture: (u, v) => 0.9 + 0.18 * tile(u * 0.7, v * lines) })
export const plastic = (color: ColorInput, rough = 0.42): Material3D => ({ color, rough })
/** Paint on metal, with a little wear. */
export const painted = (color: ColorInput, rough = 0.45): Material3D => ({ color, rough, texture: (u, v) => 0.95 + 0.08 * tile(u * 1.7, v * 1.7) })
export const paper = (color: ColorInput = '#f3ecdb'): Material3D => ({ color, rough: 0.95, through: 0.12, texture: (u, v) => 0.96 + 0.06 * tile(u * 3, v * 3) })
export const leather = (color: ColorInput): Material3D => ({ color, rough: 0.5, texture: (u, v) => 0.82 + 0.3 * tile(u * 4, v * 4) })
export const rubber: Material3D = { color: '#3a3c40', rough: 0.85 }
/** Light of its own. */
export const lit = (color: ColorInput, glow = 1.6): Material3D => ({ color, rough: 1, glow, shadow: false })

// ── Shapes ──────────────────────────────────────────────────────────────────

/** Texture places in meters of the two long directions of each face, so that grain has one size on each part. */
export function inMeters(mesh: Mesh3D, shift = 0): Mesh3D {
    const { p, n } = mesh, uv = new Float32Array(p.length / 3 * 2), size = [0, 1, 2].map((k) => { let low = Infinity, high = -Infinity; for (let i = k; i < p.length; i += 3) { low = Math.min(low, p[i]!); high = Math.max(high, p[i]!) } return high - low }), long = size.indexOf(Math.max(...size))
    for (let k = 0; k < p.length / 3; k++) {
        const a = [Math.abs(n[k * 3]!), Math.abs(n[k * 3 + 1]!), Math.abs(n[k * 3 + 2]!)], flat = a.indexOf(Math.max(...a)), rest = [0, 1, 2].filter((q) => q !== flat), along = rest.includes(long) ? long : rest[0]!, across = rest.find((q) => q !== along)!
        uv[k * 2] = p[k * 3 + along]! + shift * 1.37 + flat * 0.31; uv[k * 2 + 1] = p[k * 3 + across]! + shift * 0.53 + flat * 0.17
    }
    return { ...mesh, uv }
}
/** A plate with round corners and round edges. It lies on z = 0 and goes up to `high`. */
export function slab(wide: number, deep: number, high: number, corner: number, edge = Math.min(high, corner) * 0.4, steps = 5): Mesh3D {
    const e = Math.min(edge, high / 2 - 1e-6, corner > 0 ? corner : edge), ring = (inset: number, z: number): Vec3[] => {
        const out: Vec3[] = [], r = Math.max(1e-5, corner - inset), w = wide / 2 - inset - r, d = deep / 2 - inset - r
        for (const [sx, sy, from] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]] as const) for (let k = 0; k <= steps; k++) { const a = (from + k / steps) * Math.PI / 2; out.push([sx * w + Math.cos(a) * r, sy * d + Math.sin(a) * r, z]) }
        return out
    }
    const rings: Vec3[][] = [], n = e > 1e-5 ? 3 : 0
    for (let k = 0; k <= n; k++) { const a = n ? k / n * Math.PI / 2 : 0; rings.push(ring(e * (1 - Math.sin(a)), e * (1 - Math.cos(a)))) }
    for (let k = n; k >= 0; k--) { const a = n ? k / n * Math.PI / 2 : 0; rings.push(ring(e * (1 - Math.sin(a)), high - e * (1 - Math.cos(a)))) }
    return loft(rings)
}
export type Profile = readonly (readonly [number, number])[]
/** A profile with round corners, so that each edge catches the light. */
export function rounded(points: Profile, radius: number, steps = 3): [number, number][] {
    const out: [number, number][] = [[points[0]![0], points[0]![1]]]
    for (let i = 1; i + 1 < points.length; i++) {
        const [a, b, c] = [points[i - 1]!, points[i]!, points[i + 1]!], la = Math.hypot(a[0] - b[0], a[1] - b[1]), lc = Math.hypot(c[0] - b[0], c[1] - b[1]), k = Math.min(radius, la * 0.45, lc * 0.45)
        const p = [b[0] + (a[0] - b[0]) / la * k, b[1] + (a[1] - b[1]) / la * k], q = [b[0] + (c[0] - b[0]) / lc * k, b[1] + (c[1] - b[1]) / lc * k]
        for (let s = 0; s <= steps; s++) { const t = s / steps, u = 1 - t; out.push([u * u * p[0]! + 2 * u * t * b[0] + t * t * q[0]!, u * u * p[1]! + 2 * u * t * b[1] + t * t * q[1]!]) }
    }
    out.push([points[points.length - 1]![0], points[points.length - 1]![1]])
    return out
}
/** A shape that turns around the z axis, with round corners. */
export const spun = (points: Profile, radius = 0.003, sides = 40, steps = 3): Mesh3D => lathe(rounded(points, radius, steps), { sides })
export const moved = (mesh: Mesh3D, at: Vec3, turn: Vec3 = [0, 0, 0], scale: number | Vec3 = 1): readonly [Mesh3D, Pose3D] => [mesh, pose3d({ at, turn, scale })]
/** A smooth way through points. */
export function way(points: readonly Vec3[], pieces = 8): Vec3[] {
    const out: Vec3[] = []
    for (let k = 0; k + 1 < points.length; k++) for (let j = 0; j < pieces; j++) {
        const [a, b, c, d] = [points[Math.max(0, k - 1)]!, points[k]!, points[k + 1]!, points[Math.min(points.length - 1, k + 2)]!], t = j / pieces
        out.push([0, 1, 2].map((n) => 0.5 * (2 * b[n]! + (c[n]! - a[n]!) * t + (2 * a[n]! - 5 * b[n]! + 4 * c[n]! - d[n]!) * t * t + (3 * b[n]! - a[n]! - 3 * c[n]! + d[n]!) * t * t * t)) as unknown as Vec3)
    }
    out.push(points[points.length - 1]!)
    return out
}
/** A ring of a round wire around an axis. */
export const ringOf = (radius: number, thick: number, sides = 48, round = 10): Mesh3D => lathe(Array.from({ length: round + 1 }, (_, k) => { const a = k / round * TAU; return [radius + Math.cos(a) * thick, Math.sin(a) * thick] as const }), { sides })
/** A flat disc at z = 0 that looks up. */
export const disc = (radius: number, sides = 32): Mesh3D => lathe([[radius, 0], [0, 0]], { sides })
/** Flat faces, each with its own light. */
export function facets(triangles: readonly (readonly [Vec3, Vec3, Vec3])[]): Mesh3D {
    const p: number[] = [], n: number[] = [], i: number[] = []
    for (const [a, b, c] of triangles) {
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], w = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!], l = Math.hypot(w[0]!, w[1]!, w[2]!) || 1
        for (const q of [a, b, c]) { i.push(p.length / 3); p.push(...q); n.push(w[0]! / l, w[1]! / l, w[2]! / l) }
    }
    return { p: Float32Array.from(p), n: Float32Array.from(n), uv: new Float32Array(p.length / 3 * 2), i: Uint32Array.from(i), closed: false }
}
/** A ring that goes around against another one, so that it is a hole in it. */
export function against(outer: Ring, hole: Ring): Ring {
    const area = ({ p }: Ring) => { let sum = 0; for (let k = 0; k + 1 < p.length; k += 2) { const j = (k + 2) % p.length; sum += p[k]! * p[j + 1]! - p[j]! * p[k + 1]! } return sum }
    return area(outer) > 0 === area(hole) > 0 ? reverseRing(hole) : hole
}
/** A plate from a flat outline that goes around once, with edges that catch the light, and with a round hole at the origin. The outline lies in the xy plane, and the plate goes up to `high`. */
export function plate(outline: readonly (readonly [number, number])[], high: number, edge = 0, hole = 0): Mesh3D {
    const n = outline.length, area = outline.reduce((s, q, k) => { const r = outline[(k + 1) % n]!; return s + q[0] * r[1] - r[0] * q[1] }, 0), points = area < 0 ? [...outline].reverse() : outline
    const inset = (by: number): [number, number][] => points.map((q, k) => {
        const a = points[(k + n - 1) % n]!, b = points[(k + 1) % n]!, la = Math.hypot(q[0] - a[0], q[1] - a[1]) || 1, lb = Math.hypot(b[0] - q[0], b[1] - q[1]) || 1
        const x = -(q[1] - a[1]) / la - (b[1] - q[1]) / lb, y = (q[0] - a[0]) / la + (b[0] - q[0]) / lb, k2 = 2 / Math.max(0.5, x * x + y * y)
        return [q[0] + x * k2 * by, q[1] + y * k2 * by]
    })
    const stops: readonly (readonly [number, number])[] = edge > 0 ? [[edge, 0], [edge * 0.3, edge * 0.3], [0, edge], [0, high - edge], [edge * 0.3, high - edge * 0.3], [edge, high]] : [[0, 0], [0, high]]
    const rows = stops.map(([by, z]) => inset(by).map(([x, y]): Vec3 => [x, y, z])), triangles: [Vec3, Vec3, Vec3][] = []
    for (let s = 0; s + 1 < rows.length; s++) for (let k = 0; k < n; k++) { const a = rows[s]![k]!, b = rows[s]![(k + 1) % n]!, c = rows[s + 1]![(k + 1) % n]!, d = rows[s + 1]![k]!; triangles.push([a, b, c], [a, c, d]) }
    // Where the outline is round, its sides have one light.
    const sides = facets(triangles), smooth = new Map<string, number[]>()
    for (let k = 0; k < sides.p.length / 3; k++) { const key = [0, 1, 2].map((j) => Math.round(sides.p[k * 3 + j]! * 1e6)).join(' '); smooth.set(key, [...(smooth.get(key) ?? []), k]) }
    const own = sides.n.slice()
    for (const list of smooth.values()) for (const k of list) {
        let x = 0, y = 0, z = 0
        for (const j of list) if (own[k * 3]! * own[j * 3]! + own[k * 3 + 1]! * own[j * 3 + 1]! + own[k * 3 + 2]! * own[j * 3 + 2]! > 0.8) { x += own[j * 3]!; y += own[j * 3 + 1]!; z += own[j * 3 + 2]! }
        const l = Math.hypot(x, y, z) || 1
        sides.n.set([x / l, y / l, z / l], k * 3)
    }
    return merge(sides, extrude([...polyPath(inset(edge).map(([x, y]) => [x, -y] as [number, number]), true), ...(hole > 0 ? [against(polyPath(inset(edge).map(([x, y]) => [x, -y] as [number, number]), true)[0]!, circlePath(0, 0, hole)[0]!)] : [])], high, { pieces: 12 }))
}
export { Part3D, part3d, rig3d, ball, box, capsule, extrude, lathe, loft, merge, pose3d, sheet, tube, clamp, lerp, hash }
export type { Mesh3D, Pose3D, Material3D, Vec3 }
