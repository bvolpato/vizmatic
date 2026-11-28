/**
 * Meshes for solids: points, normals, texture places, and triangles. Each maker gives a mesh of its own, and a film
 * puts meshes together as parts of a rig.
 */
import type { Path } from '../geometry'
import type { Vec3 } from './index'

export interface Mesh {
    /** Three numbers for each point. */
    readonly p: Float32Array
    /** The direction that the surface looks to at each point. */
    readonly n: Float32Array
    /** Two numbers for each point, for the texture. */
    readonly uv: Float32Array
    /** Three points for each triangle. */
    readonly i: Uint32Array
    /** The mesh has no inside to look at, so a triangle that looks away is hidden by another one. */
    readonly closed: boolean
}

/** A place in space: rows of a matrix with a move in the fourth column. */
export type Pose = readonly [number, number, number, number, number, number, number, number, number, number, number, number]

export const STILL: Pose = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]

export function mulPose(a: Pose, b: Pose): Pose {
    const out = new Array<number>(12)
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
        out[r * 4 + c] = a[r * 4]! * b[c]! + a[r * 4 + 1]! * b[4 + c]! + a[r * 4 + 2]! * b[8 + c]! + (c === 3 ? a[r * 4 + 3]! : 0)
    }
    return out as unknown as Pose
}

/** A pose from a place, turns around the three axes (x first, then y, then z, in radians), and a scale. */
export function pose(options: { at?: Vec3; turn?: Vec3; scale?: number | Vec3 } = {}): Pose {
    const [x, y, z] = options.at ?? [0, 0, 0], [a, b, c] = options.turn ?? [0, 0, 0]
    const s = options.scale ?? 1, [sx, sy, sz] = typeof s === 'number' ? [s, s, s] : s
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
    done(closed: boolean): Mesh {
        return { p: Float32Array.from(this.p), n: Float32Array.from(this.n), uv: Float32Array.from(this.uv), i: Uint32Array.from(this.i), closed }
    }
}

/** A surface from a function of two numbers from 0 to 1. It has two sides. */
export function sheet(f: (u: number, v: number) => Vec3, nu: number, nv: number): Mesh {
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
export function loft(sections: readonly (readonly Vec3[])[], options: { caps?: boolean } = {}): Mesh {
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
export function tube(points: readonly Vec3[], radius: number | ((u: number) => number), options: { sides?: number; flat?: number; caps?: boolean } = {}): Mesh {
    const sides = options.sides ?? 10, flat = options.flat ?? 1, m = points.length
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
export function capsule(a: Vec3, b: Vec3, ra: number, rb: number, options: { sides?: number; rings?: number } = {}): Mesh {
    const rings = options.rings ?? 6, axis = sub(b, a), points: Vec3[] = [], radii: number[] = []
    const length = Math.hypot(axis[0], axis[1], axis[2]) || 1e-6, d: Vec3 = [axis[0] / length, axis[1] / length, axis[2] / length]
    const put = (base: Vec3, along: number, r: number) => { points.push([base[0] + d[0] * along, base[1] + d[1] * along, base[2] + d[2] * along]); radii.push(Math.max(1e-5, r)) }
    for (let k = 0; k <= rings; k++) { const t = -Math.PI / 2 + k / rings * Math.PI / 2; put(a, Math.sin(t) * ra, Math.cos(t) * ra) }
    for (let k = 0; k <= rings; k++) { const t = k / rings * Math.PI / 2; put(b, Math.sin(t) * rb, Math.cos(t) * rb) }
    return tube(points, (u) => radii[Math.round(u * (radii.length - 1))]!, { sides: options.sides ?? 14, caps: false })
}

/** A shape that turns around the z axis. The profile is points of [radius, height], from the bottom up for an outside. */
export function lathe(profile: readonly (readonly [number, number])[], options: { sides?: number; from?: number; to?: number } = {}): Mesh {
    const sides = options.sides ?? 48, from = options.from ?? 0, to = options.to ?? Math.PI * 2, b = new Builder(), m = profile.length
    for (let s = 0; s < m; s++) {
        const [r0, z0] = profile[Math.max(0, s - 1)]!, [r1, z1] = profile[Math.min(m - 1, s + 1)]!, [r, z] = profile[s]!
        const l = Math.hypot(r1 - r0, z1 - z0) || 1, nr = (z1 - z0) / l, nz = -(r1 - r0) / l
        for (let k = 0; k <= sides; k++) { const a = from + (to - from) * k / sides; b.point([Math.cos(a) * r, Math.sin(a) * r, z], [Math.cos(a) * nr, Math.sin(a) * nr, nz], k / sides, s / Math.max(1, m - 1)) }
    }
    for (let s = 0; s + 1 < m; s++) for (let k = 0; k < sides; k++) { const a = s * (sides + 1) + k; b.quad(a, a + 1, a + sides + 2, a + sides + 1) }
    return b.done(false)
}

export function ball(radius: number, options: { sides?: number; rings?: number } = {}): Mesh {
    const rings = options.rings ?? 16
    return { ...lathe(Array.from({ length: rings + 1 }, (_, k) => { const t = -Math.PI / 2 + k / rings * Math.PI; return [Math.cos(t) * radius, Math.sin(t) * radius] as const }), { sides: options.sides ?? 28 }), closed: true }
}

/** A box around the origin, with edges that catch the light when `bevel` is over 0. */
export function block(width: number, depth: number, height: number, bevel = 0): Mesh {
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

/** A flat shape with a depth, such as a letter or a gear. It stands on the xy plane and goes up to `depth`. */
export function extrude(path: Path, depth: number, options: { pieces?: number } = {}): Mesh {
    const b = new Builder(), pieces = options.pieces ?? 6
    const rings = path.map((ring) => {
        const p = ring.p, out: [number, number][] = [[p[0]!, p[1]!]]
        for (let o = 0; o + 7 < p.length; o += 6) for (let k = 1; k <= (ring.straight ? 1 : pieces); k++) {
            const t = ring.straight ? 1 : k / pieces, s = 1 - t, a = s * s * s, c = 3 * s * s * t, d = 3 * s * t * t, e = t * t * t
            out.push([a * p[o]! + c * p[o + 2]! + d * p[o + 4]! + e * p[o + 6]!, a * p[o + 1]! + c * p[o + 3]! + d * p[o + 5]! + e * p[o + 7]!])
        }
        const [first, last] = [out[0]!, out[out.length - 1]!]
        if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-6) out.pop()
        return out
    }).filter((ring) => ring.length > 2)
    // The picture has y down, and space has y up.
    for (const ring of rings) for (const q of ring) q[1] = -q[1]
    // An outline runs forward and a hole runs back, whatever the path did, so that each side looks out.
    const inward = rings.map((ring, k) => rings.filter((other, o) => o !== k && insideRing(ring[0]![0], ring[0]![1], other)).length % 2 === 1)
    rings.forEach((ring, k) => { if (area(ring) > 0 === inward[k]) ring.reverse() })
    for (const ring of rings) {
        const n = ring.length
        for (let k = 0; k < n; k++) {
            const [ax, ay] = ring[k]!, [bx, by] = ring[(k + 1) % n]!, l = Math.hypot(bx - ax, by - ay) || 1, out: Vec3 = [(by - ay) / l, -(bx - ax) / l, 0]
            const q = [b.point([ax, ay, 0], out, 0, 0), b.point([bx, by, 0], out, 1, 0), b.point([bx, by, depth], out, 1, 1), b.point([ax, ay, depth], out, 0, 1)]
            b.quad(q[0]!, q[1]!, q[2]!, q[3]!)
        }
    }
    for (const [z, nz] of [[depth, 1], [0, -1]] as const) for (const tri of earcut(rings)) {
        const q = tri.map(([x, y]) => b.point([x, y, z], [0, 0, nz], x, y))
        b.i.push(q[0]!, q[1]!, q[2]!)
    }
    return b.done(false)
}

function insideRing(x: number, y: number, ring: readonly (readonly [number, number])[]): boolean {
    let odd = false
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i]!, [xj, yj] = ring[j]!
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) odd = !odd
    }
    return odd
}

const area = (ring: readonly (readonly [number, number])[]) => ring.reduce((sum, [x, y], k) => { const [nx, ny] = ring[(k + 1) % ring.length]!; return sum + x * ny - nx * y }, 0) / 2

/** Triangles of rings with holes, by the ears of one ring that a bridge joins to its holes. */
function earcut(rings: readonly (readonly [number, number])[][]): [number, number][][] {
    const inside = insideRing
    const depthOf = rings.map((ring, k) => rings.filter((other, o) => o !== k && inside(ring[0]![0], ring[0]![1], other)).length)
    const out: [number, number][][] = []
    rings.forEach((ring, k) => {
        if (depthOf[k]! % 2 === 1) return
        let outer = (area(ring) > 0 ? ring : [...ring].reverse()).map((q) => [q[0], q[1]] as [number, number])
        const holes = rings.filter((hole, o) => o !== k && depthOf[o] === depthOf[k]! + 1 && inside(hole[0]![0], hole[0]![1], ring)).map((hole) => (area(hole) < 0 ? hole : [...hole].reverse()).map((q) => [q[0], q[1]] as [number, number]))
        holes.sort((a, b) => Math.max(...b.map((q) => q[0])) - Math.max(...a.map((q) => q[0])))
        for (const hole of holes) {
            const from = hole.reduce((best, q, i) => (q[0] > hole[best]![0] ? i : best), 0), [hx, hy] = hole[from]!
            let best = -1, near = Infinity
            outer.forEach(([ox, oy], i) => {
                const d = Math.hypot(ox - hx, oy - hy)
                if (d >= near || ox < hx - 1e-9) return
                const blocked = outer.some((a, j) => { const c = outer[(j + 1) % outer.length]!; return j !== i && (j + 1) % outer.length !== i && crosses(hx, hy, ox, oy, a, c) })
                if (!blocked) { best = i; near = d }
            })
            if (best < 0) best = 0
            outer = [...outer.slice(0, best + 1), ...hole.slice(from), ...hole.slice(0, from + 1), ...outer.slice(best)]
        }
        const index = outer.map((_, i) => i)
        let guard = index.length * index.length
        while (index.length > 3 && guard-- > 0) {
            let cut = false
            for (let i = 0; i < index.length; i++) {
                const a = outer[index[(i + index.length - 1) % index.length]!]!, c = outer[index[i]!]!, d = outer[index[(i + 1) % index.length]!]!
                if ((c[0] - a[0]) * (d[1] - a[1]) - (c[1] - a[1]) * (d[0] - a[0]) <= 1e-12) continue
                const ear = !index.some((j) => { const q = outer[j]!; return q !== a && q !== c && q !== d && !(same(q, a) || same(q, c) || same(q, d)) && within(q, a, c, d) })
                if (!ear) continue
                out.push([a, c, d])
                index.splice(i, 1)
                cut = true
                break
            }
            if (!cut) break
        }
        if (index.length === 3) out.push(index.map((i) => outer[i]!))
    })
    return out
}
const same = (a: readonly [number, number], b: readonly [number, number]) => a[0] === b[0] && a[1] === b[1]
const within = (q: readonly [number, number], a: readonly [number, number], b: readonly [number, number], c: readonly [number, number]) => {
    const s = (p: readonly [number, number], r: readonly [number, number]) => (r[0] - p[0]) * (q[1] - p[1]) - (r[1] - p[1]) * (q[0] - p[0])
    return s(a, b) >= 0 && s(b, c) >= 0 && s(c, a) >= 0
}
const crosses = (ax: number, ay: number, bx: number, by: number, c: readonly [number, number], d: readonly [number, number]) => {
    const s = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => (qx - px) * (ry - py) - (qy - py) * (rx - px)
    return s(ax, ay, bx, by, c[0], c[1]) * s(ax, ay, bx, by, d[0], d[1]) < 0 && s(c[0], c[1], d[0], d[1], ax, ay) * s(c[0], c[1], d[0], d[1], bx, by) < 0
}

/** Meshes as one, with a move of each. */
export function merge(...parts: readonly (Mesh | readonly [Mesh, Pose])[]): Mesh {
    const list = parts.map((part) => ('p' in part ? [part, STILL] as const : part))
    const points = list.reduce((sum, [mesh]) => sum + mesh.p.length, 0), count = list.reduce((sum, [mesh]) => sum + mesh.i.length, 0)
    const p = new Float32Array(points), n = new Float32Array(points), uv = new Float32Array(points / 3 * 2), i = new Uint32Array(count)
    let at = 0, ai = 0
    for (const [mesh, m] of list) {
        for (let k = 0; k < mesh.p.length; k += 3) {
            const x = mesh.p[k]!, y = mesh.p[k + 1]!, z = mesh.p[k + 2]!, a = mesh.n[k]!, b = mesh.n[k + 1]!, c = mesh.n[k + 2]!
            for (let r = 0; r < 3; r++) p[at + k + r] = m[r * 4]! * x + m[r * 4 + 1]! * y + m[r * 4 + 2]! * z + m[r * 4 + 3]!
            const nx = m[0] * a + m[1] * b + m[2] * c, ny = m[4] * a + m[5] * b + m[6] * c, nz = m[8] * a + m[9] * b + m[10] * c, l = Math.hypot(nx, ny, nz) || 1
            n[at + k] = nx / l
            n[at + k + 1] = ny / l
            n[at + k + 2] = nz / l
        }
        uv.set(mesh.uv, at / 3 * 2)
        for (let k = 0; k < mesh.i.length; k++) i[ai + k] = mesh.i[k]! + at / 3
        at += mesh.p.length
        ai += mesh.i.length
    }
    return { p, n, uv, i, closed: list.every(([mesh]) => mesh.closed) }
}
