/**
 * Meshes for solids: points, normals, texture places, and triangles. Each maker gives a mesh of its own, and a film
 * puts meshes together as parts of a rig.
 */
import type { ColorInput } from '../color'
import type { Path } from '../geometry'
import { linearInto } from './solid-color'
import type { Vec3 } from './index'

export interface Mesh3D {
    /** Three numbers for each point. */
    readonly p: Float32Array
    /** The direction that the surface looks to at each point. */
    readonly n: Float32Array
    /** Two numbers for each point, for the texture. */
    readonly uv: Float32Array
    /** Three points for each triangle. */
    readonly i: Uint32Array
    /** The color of each point, three numbers of plain light that the color of the material is multiplied by. `mesh3d.paint` makes them. */
    readonly c?: Float32Array
    /** The mesh has no inside to look at, so a triangle that looks away is hidden by another one. */
    readonly closed: boolean
}

/**
 * A simpler mesh for a place where a mesh is small, from the pixels that one unit of it has there. Many things of one
 * mesh take it. It is so near to the mesh that the eye does not see the change.
 */
export const simpler = new WeakMap<Mesh3D, (pixels: number) => Mesh3D>()

/** A place in space: rows of a matrix with a move in the fourth column. */
export type Pose3D = readonly [number, number, number, number, number, number, number, number, number, number, number, number]

export const STILL: Pose3D = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]

/** The matrix for normals: a thing that is made flat looks another way than its points move. The last number is -1 for a mirror. */
export function normalMatrix(m: Pose3D): [number, number, number, number, number, number, number, number, number, number] {
    const a = m[5] * m[10] - m[6] * m[9], b = m[6] * m[8] - m[4] * m[10], c = m[4] * m[9] - m[5] * m[8]
    return [
        a, b, c,
        m[2] * m[9] - m[1] * m[10], m[0] * m[10] - m[2] * m[8], m[1] * m[8] - m[0] * m[9],
        m[1] * m[6] - m[2] * m[5], m[2] * m[4] - m[0] * m[6], m[0] * m[5] - m[1] * m[4],
        m[0] * a + m[1] * b + m[2] * c < 0 ? -1 : 1,
    ]
}

export function mulPose(a: Pose3D, b: Pose3D): Pose3D {
    const out = new Array<number>(12)
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
        out[r * 4 + c] = a[r * 4]! * b[c]! + a[r * 4 + 1]! * b[4 + c]! + a[r * 4 + 2]! * b[8 + c]! + (c === 3 ? a[r * 4 + 3]! : 0)
    }
    return out as unknown as Pose3D
}

export interface Pose3DOptions {
    at?: Vec3
    /** Turns around the three axes, in radians: x first, then y, then z. */
    turn?: Vec3
    scale?: number | Vec3
}

export const isPose = (value: unknown): value is Pose3D => Array.isArray(value) && value.length === 12 && value.every((n) => Number.isFinite(n))

/**
 * A place in space: turns, a scale, and a move. More than one is a chain, as of a rig and its part: the last one is done
 * first. With nothing, it is the place where a mesh is made.
 */
export function pose3d(...moves: readonly (Pose3D | Pose3DOptions)[]): Pose3D {
    return moves.map(oneMove).reduce(mulPose, STILL)
}

const isVec3 = (value: unknown) => Array.isArray(value) && value.length === 3 && value.every((n) => Number.isFinite(n))
function oneMove(move: Pose3D | Pose3DOptions): Pose3D {
    if (isPose(move)) return move
    const { at = [0, 0, 0], turn = [0, 0, 0], scale: s = 1 } = (move ?? {}) as Pose3DOptions
    if (!move || typeof move !== 'object' || Array.isArray(move)) throw new Error(`pose3d: a move is ${shown(move)}. Give { at: [x, y, z], turn: [a, b, c], scale }, or a pose`)
    if (!isVec3(at)) throw new Error(`pose3d: at is ${shown(at)}. Give [x, y, z]`)
    if (!isVec3(turn)) throw new Error(`pose3d: turn is ${shown(turn)}. Give [a, b, c] in radians`)
    if (!isVec3(s) && !Number.isFinite(s)) throw new Error(`pose3d: scale is ${shown(s)}. Give a number or [x, y, z]`)
    const [x, y, z] = at, [a, b, c] = turn, [sx, sy, sz] = typeof s === 'number' ? [s, s, s] : s
    const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cc = Math.cos(c), sc = Math.sin(c)
    return [
        cc * cb * sx, (cc * sb * sa - sc * ca) * sy, (cc * sb * ca + sc * sa) * sz, x,
        sc * cb * sx, (sc * sb * sa + cc * ca) * sy, (sc * sb * ca - cc * sa) * sz, y,
        -sb * sx, cb * sa * sy, cb * ca * sz, z,
    ]
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (v: Vec3): Vec3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l] }

const shown = (value: unknown) => { try { return JSON.stringify(value)?.slice(0, 60) ?? String(value) } catch { return String(value) } }
function need(what: string, ok: boolean, give: string): void {
    if (!ok) throw new Error(`mesh3d.${what}: give ${give}`)
}
function count(what: string, name: string, value: number, least: number): number {
    if (!Number.isInteger(value) || value < least) throw new Error(`mesh3d.${what}: ${name} is ${shown(value)}. Give a whole number of ${least} or more`)
    return value
}

class Builder {
    readonly p: number[] = []
    readonly n: number[] = []
    readonly uv: number[] = []
    readonly i: number[] = []
    point(p: Vec3, n: Vec3, u: number, v: number): number {
        this.p.push(p[0], p[1], p[2])
        this.n.push(n[0], n[1], n[2])
        this.uv.push(u, v)
        return this.p.length / 3 - 1
    }
    quad(a: number, b: number, c: number, d: number): void { this.i.push(a, b, c, a, c, d) }
    done(closed: boolean): Mesh3D {
        return { p: Float32Array.from(this.p), n: Float32Array.from(this.n), uv: Float32Array.from(this.uv), i: Uint32Array.from(this.i), closed }
    }
}

/** A surface from a function of two numbers from 0 to 1. It has two sides. */
export function sheet(f: (u: number, v: number) => Vec3, nu = 16, nv = 16): Mesh3D {
    need('sheet', typeof f === 'function', 'a function of u and v that gives a point [x, y, z]')
    count('sheet', 'nu', nu, 1)
    count('sheet', 'nv', nv, 1)
    const b = new Builder(), e = 1e-4
    for (let j = 0; j <= nv; j++) for (let k = 0; k <= nu; k++) {
        const u = k / nu, v = j / nv
        const du = sub(f(Math.min(1, u + e), v), f(Math.max(0, u - e), v)), dv = sub(f(u, Math.min(1, v + e)), f(u, Math.max(0, v - e)))
        b.point(f(u, v), unit(cross(du, dv)), u, v)
    }
    for (let j = 0; j < nv; j++) for (let k = 0; k < nu; k++) { const a = j * (nu + 1) + k; b.quad(a, a + 1, a + nu + 2, a + nu + 1) }
    return b.done(false)
}

/**
 * Sections in a row, each a closed ring of the same count of points, with a skin around them. The rings run forward
 * when they are seen from the last section. The ends are closed.
 */
export function loft(sections: readonly (readonly Vec3[])[], options: { caps?: boolean } = {}): Mesh3D {
    need('loft', Array.isArray(sections) && sections.length > 1 && sections.every((ring) => ring.length === sections[0]!.length && ring.length > 2), 'two or more sections, each a ring of the same count of points, three or more')
    const b = new Builder(), m = sections.length, n = sections[0]!.length
    const at = (s: number, k: number): Vec3 => sections[Math.max(0, Math.min(m - 1, s))]![((k % n) + n) % n]!
    for (let s = 0; s < m; s++) for (let k = 0; k <= n; k++) {
        const along = sub(at(s + 1, k), at(s - 1, k)), around = sub(at(s, k + 1), at(s, k - 1))
        b.point(at(s, k), unit(cross(around, along)), k / n, s / Math.max(1, m - 1))
    }
    for (let s = 0; s + 1 < m; s++) for (let k = 0; k < n; k++) { const a = s * (n + 1) + k; b.quad(a, a + 1, a + n + 2, a + n + 1) }
    if (options.caps !== false) for (const [s, next] of [[0, 1], [m - 1, m - 2]] as const) {
        const ring = sections[s]!, middle: Vec3 = [0, 1, 2].map((c) => ring.reduce((sum, q) => sum + q[c]!, 0) / n) as unknown as Vec3
        const other = sections[Math.max(0, next)]!, back: Vec3 = [0, 1, 2].map((c) => other.reduce((sum, q) => sum + q[c]!, 0) / n) as unknown as Vec3
        const out = unit(sub(middle, back)), centre = b.point(middle, out, 0.5, 0.5)
        const first = b.p.length / 3
        ring.forEach((q) => b.point(q, out, 0.5, 0.5))
        for (let k = 0; k < n; k++) b.i.push(centre, first + k, first + (k + 1) % n)
    }
    return b.done(options.caps !== false)
}

/** A tube along points. The radius is a number, or a function of the way along it, and `flat` makes it an ellipse. */
export function tube(points: readonly Vec3[], radius: number | ((u: number) => number), options: { sides?: number; flat?: number; caps?: boolean } = {}): Mesh3D {
    need('tube', Array.isArray(points) && points.length > 1 && points.every((q) => q.length === 3 && q.every(Number.isFinite)), 'two or more points [x, y, z]')
    need('tube', typeof radius === 'function' || Number.isFinite(radius), 'a radius, such as 0.1, or a function of the way along the tube')
    const sides = count('tube', 'sides', options.sides ?? 12, 3), flat = options.flat ?? 1, m = points.length
    let up: Vec3 = [0, 0, 1]
    const sections = points.map((point, s) => {
        const along = unit(sub(points[Math.min(m - 1, s + 1)]!, points[Math.max(0, s - 1)]!))
        if (Math.abs(along[0] * up[0] + along[1] * up[1] + along[2] * up[2]) > 0.98) up = Math.abs(along[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
        const side = unit(cross(up, along))
        // The frame goes along with the tube, so that it does not twist.
        up = cross(along, side)
        const r = typeof radius === 'function' ? radius(m > 1 ? s / (m - 1) : 0) : radius
        return Array.from({ length: sides }, (_, k) => {
            const a = k / sides * Math.PI * 2, c = Math.cos(a) * r, d = Math.sin(a) * r * flat
            return [point[0] + side[0] * c + up[0] * d, point[1] + side[1] * c + up[1] * d, point[2] + side[2] * c + up[2] * d] as Vec3
        })
    })
    return loft(sections, { caps: options.caps ?? true })
}

/** A limb: two balls of their own radius and the skin between them. */
export function capsule(a: Vec3, b: Vec3, ra: number, rb: number, options: { sides?: number; rings?: number } = {}): Mesh3D {
    const rings = options.rings ?? 6, axis = sub(b, a), points: Vec3[] = [], radii: number[] = []
    const length = Math.hypot(axis[0], axis[1], axis[2]) || 1e-6, d: Vec3 = [axis[0] / length, axis[1] / length, axis[2] / length]
    const put = (base: Vec3, along: number, r: number) => { points.push([base[0] + d[0] * along, base[1] + d[1] * along, base[2] + d[2] * along]); radii.push(Math.max(1e-5, r)) }
    for (let k = 0; k <= rings; k++) { const t = -Math.PI / 2 + k / rings * Math.PI / 2; put(a, Math.sin(t) * ra, Math.cos(t) * ra) }
    for (let k = 0; k <= rings; k++) { const t = k / rings * Math.PI / 2; put(b, Math.sin(t) * rb, Math.cos(t) * rb) }
    return tube(points, (u) => radii[Math.round(u * (radii.length - 1))]!, { sides: options.sides ?? 14, caps: false })
}

/**
 * A shape that turns around the z axis. The profile is points of [radius, height], from the bottom up for an outside.
 * A corner of the profile that is sharper than 35 degrees is an edge, and the rest is round.
 */
export function lathe(profile: readonly (readonly [number, number])[], options: { sides?: number; from?: number; to?: number } = {}): Mesh3D {
    need('lathe', Array.isArray(profile) && profile.length > 1 && profile.every((q) => q.length === 2 && q.every(Number.isFinite)), 'two or more points of [radius, height]')
    const sides = count('lathe', 'sides', options.sides ?? 64, 3), from = options.from ?? 0, to = options.to ?? Math.PI * 2, b = new Builder()
    const normals = profile.slice(1).map(([r1, z1], k) => { const [r0, z0] = profile[k]!, l = Math.hypot(r1 - r0, z1 - z0) || 1; return [(z1 - z0) / l, -(r1 - r0) / l] as const })
    // One row for a round place, and two for an edge.
    const rows: { r: number; z: number; nr: number; nz: number; v: number; next: boolean }[] = []
    profile.forEach(([r, z], k) => {
        const before = normals[k - 1] ?? normals[k]!, after = normals[k] ?? before, v = k / (profile.length - 1)
        if (k > 0 && k < normals.length && before[0] * after[0] + before[1] * after[1] < Math.cos(35 * Math.PI / 180)) {
            rows.push({ r, z, nr: before[0], nz: before[1], v, next: false }, { r, z, nr: after[0], nz: after[1], v, next: true })
        } else {
            const nr = before[0] + after[0], nz = before[1] + after[1], l = Math.hypot(nr, nz) || 1
            rows.push({ r, z, nr: nr / l, nz: nz / l, v, next: true })
        }
    })
    for (const row of rows) for (let k = 0; k <= sides; k++) { const t = from + (to - from) * k / sides; b.point([Math.cos(t) * row.r, Math.sin(t) * row.r, row.z], [Math.cos(t) * row.nr, Math.sin(t) * row.nr, row.nz], k / sides, row.v) }
    for (let s = 0; s + 1 < rows.length; s++) if (rows[s]!.next) for (let k = 0; k < sides; k++) { const q = s * (sides + 1) + k; b.quad(q, q + 1, q + sides + 2, q + sides + 1) }
    return b.done(false)
}

export function ball(radius: number, options: { sides?: number; rings?: number } = {}): Mesh3D {
    const rings = options.rings ?? 24, sides = options.sides ?? 48, mesh = roundBall(radius, sides, rings), made = new Map<number, Mesh3D>()
    simpler.set(mesh, (pixels) => {
        // The side of a ball is a chain of lines. They are under a seventh of a pixel from the circle.
        const need = BALLS.find((n) => n >= 2.5 * Math.sqrt(radius * pixels) + 3) ?? sides
        if (need >= sides) return mesh
        if (!made.has(need)) made.set(need, roundBall(radius, need, Math.max(4, Math.min(rings, need >> 1))))
        return made.get(need)!
    })
    return mesh
}
const BALLS = [8, 12, 16, 24, 32, 40] as const
function roundBall(radius: number, sides: number, rings: number): Mesh3D {
    return { ...lathe(Array.from({ length: rings + 1 }, (_, k) => { const t = -Math.PI / 2 + k / rings * Math.PI; return [Math.cos(t) * radius, Math.sin(t) * radius] as const }), { sides }), closed: true }
}

/** A box around the origin, with edges that catch the light when `bevel` is over 0. */
export function box(width: number, depth: number, height: number, bevel = 0): Mesh3D {
    const mesh = boxOf(width, depth, height, bevel)
    if (bevel > 0) {
        let plain: Mesh3D | undefined
        simpler.set(mesh, (pixels) => (bevel * pixels > 0.4 ? mesh : plain ??= boxOf(width, depth, height, 0)))
    }
    return mesh
}
function boxOf(width: number, depth: number, height: number, bevel: number): Mesh3D {
    const b = new Builder(), h: Vec3 = [width / 2, depth / 2, height / 2], k = Math.min(bevel, h[0], h[1], h[2])
    const faces: [Vec3, Vec3, Vec3][] = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, -1, 0], [0, 0, 1]], [[0, 1, 0], [-1, 0, 0], [0, 0, 1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]]
    const size = (v: Vec3) => Math.abs(v[0]) * h[0] + Math.abs(v[1]) * h[1] + Math.abs(v[2]) * h[2]
    const place = (n: Vec3, u: Vec3, v: Vec3, a: number, c: number, out: number): Vec3 => [0, 1, 2].map((j) => n[j]! * out + u[j]! * a + v[j]! * c) as unknown as Vec3
    for (const [n, u, v] of faces) {
        const o = size(n), w = size(u) - k, t = size(v) - k
        const q = [[-w, -t], [w, -t], [w, t], [-w, t]].map(([a, c], j) => b.point(place(n, u, v, a!, c!, o), n, j === 1 || j === 2 ? 1 : 0, j > 1 ? 1 : 0))
        b.quad(q[0]!, q[1]!, q[2]!, q[3]!)
        if (k > 0) for (const [side, along, reach, far] of [[u, v, w, t], [[-u[0], -u[1], -u[2]] as Vec3, v, w, t], [v, u, t, w], [[-v[0], -v[1], -v[2]] as Vec3, u, t, w]] as const) {
            // Half of the round edge: the neighbor face has the other half.
            const middle = unit([n[0] + side[0], n[1] + side[1], n[2] + side[2]])
            const inner = [-far, far].map((c) => b.point([0, 1, 2].map((j) => n[j]! * o + side[j]! * reach + along[j]! * c) as unknown as Vec3, n, 0, 0))
            const outer = [-far, far].map((c) => b.point([0, 1, 2].map((j) => (n[j]! * (o - k) + side[j]! * reach + middle[j]! * k * 1) + along[j]! * c) as unknown as Vec3, middle, 0, 0))
            b.quad(inner[0]!, inner[1]!, outer[1]!, outer[0]!)
        }
    }
    if (k > 0) for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
        // The eighth of a ball at each corner.
        const c: Vec3 = [sx * (h[0] - k), sy * (h[1] - k), sz * (h[2] - k)]
        const ways: Vec3[] = [[sx, 0, 0], [sx, sy, 0], [0, sy, 0], [0, sy, sz], [0, 0, sz], [sx, 0, sz]]
        const put = (way: Vec3) => { const n = unit(way); return b.point([c[0] + n[0] * k, c[1] + n[1] * k, c[2] + n[2] * k], n, 0, 0) }
        const middle = put([sx, sy, sz]), ring = ways.map(put)
        for (let j = 0; j < 6; j++) b.i.push(middle, ring[j]!, ring[(j + 1) % 6]!)
    }
    return b.done(true)
}

/** A flat shape with a depth, such as a letter or a gear. It stands on the xy plane and goes up to `depth`. Its y is up. */
export function extrude(path: Path, depth: number, options: { pieces?: number } = {}): Mesh3D {
    need('extrude', Array.isArray(path) && path.length > 0, 'a path, such as the path of a shape or of a letter')
    need('extrude', Number.isFinite(depth) && depth > 0, 'a depth over 0')
    const b = new Builder(), pieces = options.pieces ?? 6
    const rings = path.map((ring) => {
        const p = ring.p, out: [number, number][] = [[p[0]!, -p[1]!]]
        for (let o = 0; o + 7 < p.length; o += 6) for (let k = 1; k <= (ring.straight ? 1 : pieces); k++) {
            const t = ring.straight ? 1 : k / pieces, q = 1 - t, a = q * q * q, c = 3 * q * q * t, d = 3 * q * t * t, e = t * t * t
            out.push([a * p[o]! + c * p[o + 2]! + d * p[o + 4]! + e * p[o + 6]!, -(a * p[o + 1]! + c * p[o + 3]! + d * p[o + 5]! + e * p[o + 7]!)])
        }
        const [first, last] = [out[0]!, out[out.length - 1]!]
        if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-6) out.pop()
        return out
    }).filter((ring) => ring.length > 2)
    type Edge = readonly [readonly [number, number], readonly [number, number]]
    const whole: Edge[] = rings.flatMap((ring) => ring.map((q, k) => [q, ring[(k + 1) % ring.length]!] as const)).filter(([q, r]) => Math.hypot(q[0] - r[0], q[1] - r[1]) > 1e-9)
    const reach = (k: 0 | 1) => Math.max(...whole.map(([q]) => q[k])) - Math.min(...whole.map(([q]) => q[k]))
    const size = Math.max(reach(0), reach(1)) * 1e-5, near = size * 1e-2, done = new Set<string>()
    // Each edge in pieces from one crossing to the next, so that a piece has one side in the shape, or both, or none.
    const edges: Edge[] = whole.flatMap((edge, i) => {
        const [a, c] = edge, cuts = [0, 1], wx = c[0] - a[0], wy = c[1] - a[1], long = wx * wx + wy * wy
        whole.forEach(([d, e], j) => {
            if (i === j) return
            // A corner of the other edge on this one, also where the two are on one line.
            const t0 = ((d[0] - a[0]) * wx + (d[1] - a[1]) * wy) / long, off = Math.hypot(a[0] + wx * t0 - d[0], a[1] + wy * t0 - d[1])
            if (t0 > 1e-9 && t0 < 1 - 1e-9 && off < near) cuts.push(t0)
            const den = wx * (e[1] - d[1]) - wy * (e[0] - d[0])
            if (Math.abs(den) < 1e-12) return
            const t = ((d[0] - a[0]) * (e[1] - d[1]) - (d[1] - a[1]) * (e[0] - d[0])) / den, u = ((d[0] - a[0]) * wy - (d[1] - a[1]) * wx) / den
            if (t > 1e-9 && t < 1 - 1e-9 && u > 0 && u < 1) cuts.push(t)
        })
        if (cuts.length === 2) return [edge]
        const at = (t: number) => (t === 0 ? a : t === 1 ? c : [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t] as const)
        return cuts.sort((m, n) => m - n).slice(1).map((t, k): Edge => [at(cuts[k]!), at(t)]).filter(([q, r]) => Math.hypot(q[0] - r[0], q[1] - r[1]) > 1e-9)
    })
    /** How many times the outlines go around a place. A place is in the shape when this is not 0, as it is for a font. */
    const winding = (x: number, y: number) => whole.reduce((sum, [q, r]) => {
        if ((q[1] <= y) === (r[1] <= y)) return sum
        return q[0] + (y - q[1]) / (r[1] - q[1]) * (r[0] - q[0]) > x ? sum + (r[1] > q[1] ? 1 : -1) : sum
    }, 0)
    for (const [q, r] of edges) {
        const l = Math.hypot(r[0] - q[0], r[1] - q[1]), nx = (r[1] - q[1]) / l, ny = -(r[0] - q[0]) / l, mx = (q[0] + r[0]) / 2, my = (q[1] + r[1]) / 2
        const right = winding(mx + nx * size, my + ny * size) !== 0, left = winding(mx - nx * size, my - ny * size) !== 0
        // An edge with the shape on both sides is where two outlines overlap.
        if (right === left) continue
        // Two outlines can share an edge. It is one wall.
        const key = [q, r].map(([x, y]) => `${Math.round(x / size / 4)},${Math.round(y / size / 4)}`).sort().join(' ')
        if (done.has(key)) continue
        done.add(key)
        const n: Vec3 = right ? [-nx, -ny, 0] : [nx, ny, 0]
        const at = [b.point([q[0], q[1], 0], n, 0, 0), b.point([r[0], r[1], 0], n, 1, 0), b.point([r[0], r[1], depth], n, 1, 1), b.point([q[0], q[1], depth], n, 0, 1)]
        b.quad(at[0]!, at[1]!, at[2]!, at[3]!)
    }
    // The shape in strips from one corner or crossing to the next, where each edge is one line from side to side.
    const levels = new Set(edges.flatMap(([q, r]) => [q[1], r[1]]))
    const ys = [...levels].sort((m, n) => m - n)
    const xAt = ([q, r]: Edge, y: number) => q[0] + (y - q[1]) / (r[1] - q[1]) * (r[0] - q[0])
    // A strip goes on from level to level while it has the same two edges.
    let open = new Map<string, { left: Edge; right: Edge; low: number }>()
    const close = ({ left, right, low }: { left: Edge; right: Edge; low: number }, high: number) => {
        const corners: [number, number][] = [[xAt(left, low), low], [xAt(right, low), low], [xAt(right, high), high], [xAt(left, high), high]]
        for (const [z, nz] of [[depth, 1], [0, -1]] as const) {
            const q = corners.map(([x, y]) => b.point([x, y, z], [0, 0, nz], x, y))
            b.quad(q[0]!, q[1]!, q[2]!, q[3]!)
        }
    }
    // The edges that cross a level, from their first level on.
    const byLow = edges.map((edge, at) => ({ edge, at, low: Math.min(edge[0][1], edge[1][1]), high: Math.max(edge[0][1], edge[1][1]) })).filter(({ low, high }) => high - low > 1e-9).sort((m, n) => m.low - n.low)
    let next = 0, active: typeof byLow = [], last = ys[0] ?? 0
    for (let k = 0; k + 1 < ys.length; k++) {
        const low = ys[k]!, high = ys[k + 1]!, middle = (low + high) / 2
        if (high - low < 1e-9) continue
        while (next < byLow.length && byLow[next]!.low <= middle) active.push(byLow[next++]!)
        active = active.filter((entry) => entry.high > middle)
        const here = active.map(({ edge, at }) => ({ edge, at, x: xAt(edge, middle), way: edge[1][1] > edge[0][1] ? 1 : -1 })).sort((m, n) => m.x - n.x)
        const now: typeof open = new Map()
        let turns = 0, from = -1
        here.forEach(({ way }, i) => {
            const before = turns
            turns += way
            if (before === 0) from = i
            if (turns !== 0) return
            const key = `${here[from]!.at} ${here[i]!.at}`
            now.set(key, open.get(key) ?? { left: here[from]!.edge, right: here[i]!.edge, low })
        })
        for (const [key, strip] of open) if (!now.has(key)) close(strip, low)
        open = now
        last = high
    }
    for (const strip of open.values()) close(strip, last)
    return b.done(false)
}

/** Meshes as one, with a move of each. */
export function merge(...parts: readonly (Mesh3D | readonly [Mesh3D, Pose3D])[]): Mesh3D {
    const list = parts.map((part) => ('p' in part ? [part, STILL] as const : part))
    const points = list.reduce((sum, [mesh]) => sum + mesh.p.length, 0), count = list.reduce((sum, [mesh]) => sum + mesh.i.length, 0)
    const p = new Float32Array(points), n = new Float32Array(points), uv = new Float32Array(points / 3 * 2), i = new Uint32Array(count)
    // A mesh with no colors has the color of its material, which is white times that color.
    const c = list.some(([mesh]) => mesh.c) ? new Float32Array(points).fill(1) : undefined
    let at = 0, ai = 0
    for (const [mesh, m] of list) {
        const f = normalMatrix(m)
        for (let k = 0; k < mesh.p.length; k += 3) {
            const x = mesh.p[k]!, y = mesh.p[k + 1]!, z = mesh.p[k + 2]!, a = mesh.n[k]!, b = mesh.n[k + 1]!, c = mesh.n[k + 2]!
            for (let r = 0; r < 3; r++) p[at + k + r] = m[r * 4]! * x + m[r * 4 + 1]! * y + m[r * 4 + 2]! * z + m[r * 4 + 3]!
            const nx = (f[0] * a + f[1] * b + f[2] * c) * f[9], ny = (f[3] * a + f[4] * b + f[5] * c) * f[9], nz = (f[6] * a + f[7] * b + f[8] * c) * f[9], l = Math.hypot(nx, ny, nz) || 1
            n[at + k] = nx / l
            n[at + k + 1] = ny / l
            n[at + k + 2] = nz / l
        }
        uv.set(mesh.uv, at / 3 * 2)
        if (mesh.c) c!.set(mesh.c, at)
        for (let k = 0; k < mesh.i.length; k++) i[ai + k] = mesh.i[k]! + at / 3
        at += mesh.p.length
        ai += mesh.i.length
    }
    return { p, n, uv, i, closed: list.every(([mesh]) => mesh.closed), ...(c && { c }) }
}

/**
 * A copy of a mesh with a color at each point, from a function of the place of the point and of the direction that the
 * surface looks to there. Between points, colors mix in plain light. The color of the material is multiplied by them.
 */
export function paint(mesh: Mesh3D, color: (at: Vec3, out: Vec3) => ColorInput): Mesh3D {
    need('paint', mesh?.p instanceof Float32Array, 'a mesh, such as mesh3d.ball(1)')
    need('paint', typeof color === 'function', "a function of a place that gives a color, such as ([x, y, z]) => (z > 0 ? '#ffcc66' : '#223344')")
    const c = new Float32Array(mesh.p.length)
    for (let k = 0; k < c.length; k += 3) {
        const at: Vec3 = [mesh.p[k]!, mesh.p[k + 1]!, mesh.p[k + 2]!], made = color(at, [mesh.n[k]!, mesh.n[k + 1]!, mesh.n[k + 2]!])
        need('paint', !!made, `a color for each place, such as '#ffcc66'. At [${at.map((n) => Math.round(n * 100) / 100).join(', ')}], the function gives ${shown(made)}`)
        linearInto(made, c, k)
    }
    return { ...mesh, c }
}

/** The makers of meshes for a `solid3d` scene. */
export const mesh3d = { box, ball, capsule, tube, lathe, sheet, loft, extrude, merge, paint } as const
