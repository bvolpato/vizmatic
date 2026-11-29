/**
 * Meshes from distances. A field says how far a place is from a surface, and is less than 0 inside. Fields blend into
 * each other, as an arm into a shoulder, and the mesh of a field has fewer triangles where the surface is calm.
 */
import { clamp, lerp } from '../numbers'
import { scatter } from '../noise'
import type { Mesh3D } from './mesh'
import type { Vec3 } from './index'

/** How far a place is from a surface. It is less than 0 inside. */
export type Field = (x: number, y: number, z: number) => number

export const add3 = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
export const sub3 = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const dot3 = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross3 = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const len3 = (a: Vec3): number => Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2])
export const unit3 = (a: Vec3): Vec3 => { const l = len3(a) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
export const mix3 = (a: Vec3, b: Vec3, t: number): Vec3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]

/** From 0 at `a` to 1 at `b`, with a soft start and a soft end. `a` can be larger than `b`. */
export const ramp = (x: number, a: number, b: number): number => { const u = clamp((x - a) / (b - a)); return u * u * (3 - 2 * u) }
/** A hill around 0 that is 1 at its top and `wide` from its middle to its foot. */
export const hill = (x: number, wide: number): number => { const u = Math.abs(x) / wide; return u >= 1 ? 0 : (1 - u * u) * (1 - u * u) }

/** Random numbers at the corners of a lattice that repeats after 32 cells. A mesh asks for them hundreds of thousands of times. */
let corners: Float32Array | null = null
/** Smooth noise in space, from 0 to 1. */
export function noise3(x: number, y: number, z: number, seed = 0): number {
    x += seed * 7.31; y += seed * 3.77; z += seed * 5.93
    const xf = Math.floor(x), yf = Math.floor(y), zf = Math.floor(z), a = x - xf, b = y - yf, c = z - zf, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b), w = c * c * (3 - 2 * c)
    const x0 = xf & 31, x1 = (xf + 1) & 31, y0 = (yf & 31) << 5, y1 = ((yf + 1) & 31) << 5, z0 = (zf & 31) << 10, z1 = ((zf + 1) & 31) << 10, t = corners ??= Float32Array.from({ length: 32 * 32 * 32 }, (_, k) => scatter(7, k & 1023, k >> 10))
    const p = t[z0 + y0 + x0]!, q = t[z0 + y1 + x0]!, r = t[z1 + y0 + x0]!, s = t[z1 + y1 + x0]!
    const low = p + (t[z0 + y0 + x1]! - p) * u, high = q + (t[z0 + y1 + x1]! - q) * u, low2 = r + (t[z1 + y0 + x1]! - r) * u, high2 = s + (t[z1 + y1 + x1]! - s) * u, front = low + (high - low) * v
    return front + (low2 + (high2 - low2) * v - front) * w
}

// ── Shapes ──────────────────────────────────────────────────────────────────

/** The nearer of two surfaces, with a soft seam of size `k` between them. */
export const join = (a: number, b: number, k: number): number => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25 }
/** What is in both, with a soft edge. */
export const meet = (a: number, b: number, k: number): number => -join(-a, -b, k)
/** Fields as one, with soft seams. */
export const union = (k: number, ...list: Field[]): Field => (x, y, z) => { let d = list[0]!(x, y, z); for (let i = 1; i < list.length; i++) d = join(d, list[i]!(x, y, z), k); return d }
/** A field without another one, with a soft edge of size `k`. */
export const without = (k: number, f: Field, cut: Field): Field => (x, y, z) => meet(f(x, y, z), -cut(x, y, z), k)

/** A limb with its own radius at each end. `flat` squeezes it along y. */
export function limb(a: Vec3, b: Vec3, ra: number, rb: number, flat = 1): Field {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l2 = dx * dx + dy * dy + dz * dz || 1
    return (x, y, z) => {
        const px = x - a[0], py = y - a[1], pz = z - a[2], t = clamp((px * dx + py * dy + pz * dz) / l2), ex = px - dx * t, ey = (py - dy * t) / flat, ez = pz - dz * t
        return Math.sqrt(ex * ex + ey * ey + ez * ez) - (ra + (rb - ra) * t)
    }
}
/** An egg: a ball with its own radius along each axis. */
export function egg(c: Vec3, r: Vec3): Field {
    return (x, y, z) => {
        const a = (x - c[0]) / r[0], b = (y - c[1]) / r[1], d = (z - c[2]) / r[2], k = Math.sqrt(a * a + b * b + d * d)
        const g = Math.sqrt(a * a / (r[0] * r[0]) + b * b / (r[1] * r[1]) + d * d / (r[2] * r[2]))
        return k < 1e-6 ? -Math.min(r[0], r[1], r[2]) : k * (k - 1) / g
    }
}
/** A box with round edges, around a place. */
export function block(c: Vec3, half: Vec3, round = 0): Field {
    return (x, y, z) => {
        const a = Math.abs(x - c[0]) - half[0] + round, b = Math.abs(y - c[1]) - half[1] + round, d = Math.abs(z - c[2]) - half[2] + round
        return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(d, 0)) + Math.min(0, Math.max(a, b, d)) - round
    }
}

/** A value on a smooth line through points of `[x, value]`, with x in rising order. Outside of them it stays. The line is a table, because a field reads it at each place. */
export function along(points: readonly (readonly [number, number])[]): (x: number) => number {
    const n = points.length, N = 256, from = points[0]![0], to = points[n - 1]![0], k = N / (to - from)
    const slopes = points.map((_, i) => { const a = points[Math.max(0, i - 1)]!, b = points[Math.min(n - 1, i + 1)]!; return (b[1] - a[1]) / (b[0] - a[0] || 1) })
    const table = Float64Array.from({ length: N + 2 }, (_, q) => {
        const x = Math.min(to, from + q / k)
        let i = 0
        while (i + 2 < n && points[i + 1]![0] < x) i++
        const [x0, y0] = points[i]!, [x1, y1] = points[i + 1]!, w = x1 - x0, t = (x - x0) / w, t2 = t * t, t3 = t2 * t
        return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * slopes[i]! * w + (3 * t2 - 2 * t3) * y1 + (t3 - t2) * slopes[i + 1]! * w
    })
    return (x) => {
        const q = (x - from) * k
        if (q <= 0) return table[0]!
        if (q >= N) return table[N]!
        const i = q | 0
        return table[i]! + (table[i + 1]! - table[i]!) * (q - i)
    }
}

// ── A mesh of a field ───────────────────────────────────────────────────────

export interface FieldMeshOptions {
    /** The box that the surface is in. */
    low: Vec3
    high: Vec3
    /** The side of a cell of the first mesh. A smaller thing is lost. */
    cell: number
    /** The count of triangles that stay. A calm place loses its triangles first. */
    triangles?: number
    /** How even the triangles are: 1 is normal, and more is for a skin that has no long triangle. */
    even?: number
    /** Where triangles are worth more: 1 is normal, and 4 keeps about twice as many in each direction. */
    worth?: (x: number, y: number, z: number) => number
    /** The texture place of a point, with its normal. */
    uv?: (p: Vec3, n: Vec3) => readonly [number, number]
    /** A point that is not there, such as skin under a coat. A triangle with three of them is left out. */
    hidden?: Field
}

/** The way that a field grows at a place. */
export function slope(f: Field, x: number, y: number, z: number, e: number): Vec3 {
    return unit3([f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)])
}

/** The mesh of the surface of a field. */
export function fieldMesh(f: Field, { low, high, cell: h, triangles, even = 1, worth, uv, hidden }: FieldMeshOptions): Mesh3D {
    let { p, tri } = net(f, low, high, h)
    if (hidden) tri = keepSeen(p, tri, hidden)
    if (triangles !== undefined && tri.length / 3 > triangles) ({ p, tri } = simplify(p, tri, triangles, even, worth))
    const count = p.length / 3, P = new Float32Array(count * 3), N = new Float32Array(count * 3), UV = new Float32Array(count * 2), e = h * 0.5
    for (let k = 0; k < count; k++) {
        let x = p[k * 3]!, y = p[k * 3 + 1]!, z = p[k * 3 + 2]!
        // A step to the surface, because a point of a cell is near to it and not on it.
        for (let step = 0; step < 2; step++) {
            const g = slope(f, x, y, z, e), d = clamp(f(x, y, z), -h * 0.7, h * 0.7)
            x -= g[0] * d; y -= g[1] * d; z -= g[2] * d
        }
        const n = slope(f, x, y, z, e)
        P[k * 3] = x; P[k * 3 + 1] = y; P[k * 3 + 2] = z
        N[k * 3] = n[0]; N[k * 3 + 1] = n[1]; N[k * 3 + 2] = n[2]
        const place = uv ? uv([x, y, z], n) : [x, z] as const
        UV[k * 2] = place[0]; UV[k * 2 + 1] = place[1]
    }
    settle(P, N, tri)
    return { p: P, n: N, uv: UV, i: Uint32Array.from(tri), closed: !hidden }
}

/**
 * At a sharp edge, the normals of a field and the triangles of its mesh do not agree. A normal goes as far to the side
 * of its triangles as it must, so that a triangle that looks at the eye has a corner that does.
 */
function settle(p: Float32Array, n: Float32Array, tri: readonly number[]): void {
    const faces = new Float64Array(tri.length)
    for (let t = 0; t < tri.length; t += 3) {
        const [a, b, c] = [tri[t]! * 3, tri[t + 1]! * 3, tri[t + 2]! * 3], g = cross3([p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!], [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!])
        // The way around a triangle can be the other one. Its three normals say which side is out.
        const out = g[0] * (n[a]! + n[b]! + n[c]!) + g[1] * (n[a + 1]! + n[b + 1]! + n[c + 1]!) + g[2] * (n[a + 2]! + n[b + 2]! + n[c + 2]!) < 0 ? -1 : 1
        faces.set([g[0] * out, g[1] * out, g[2] * out], t)
    }
    for (let round = 0; round < 3; round++) {
        const add = new Float64Array(n.length)
        for (let t = 0; t < tri.length; t += 3) {
            const g: Vec3 = [faces[t]!, faces[t + 1]!, faces[t + 2]!], l = len3(g)
            if (l < 1e-12) continue
            for (let k = 0; k < 3; k++) { const o = tri[t + k]! * 3, d = (g[0] * n[o]! + g[1] * n[o + 1]! + g[2] * n[o + 2]!) / l; if (d < 0.72) { const q = (0.72 - d) / l; add[o]! += g[0] * q; add[o + 1]! += g[1] * q; add[o + 2]! += g[2] * q } }
        }
        for (let o = 0; o < n.length; o += 3) {
            const x = n[o]! + add[o]!, y = n[o + 1]! + add[o + 1]!, z = n[o + 2]! + add[o + 2]!, l = Math.sqrt(x * x + y * y + z * z) || 1
            n[o] = x / l; n[o + 1] = y / l; n[o + 2] = z / l
        }
    }
}

/** One point for each cell that the surface goes through, and two triangles for each edge that it crosses (surface nets). */
function net(f: Field, lo: Vec3, hi: Vec3, h: number): { p: number[]; tri: number[] } {
    const nx = Math.ceil((hi[0] - lo[0]) / h) + 1, ny = Math.ceil((hi[1] - lo[1]) / h) + 1, nz = Math.ceil((hi[2] - lo[2]) / h) + 1
    const val = new Float32Array(nx * ny * nz), at = (i: number, j: number, k: number) => (k * ny + j) * nx + i
    // Far from the surface one look says enough for a whole block of cells.
    const S = 4
    for (let k = 0; k < nz; k += S) for (let j = 0; j < ny; j += S) for (let i = 0; i < nx; i += S) {
        const m = f(lo[0] + (i + 1.5) * h, lo[1] + (j + 1.5) * h, lo[2] + (k + 1.5) * h), whole = Math.abs(m) > h * 6.5
        for (let c = k; c < Math.min(nz, k + S); c++) for (let b = j; b < Math.min(ny, j + S); b++) for (let a = i; a < Math.min(nx, i + S); a++) val[at(a, b, c)] = whole ? m : f(lo[0] + a * h, lo[1] + b * h, lo[2] + c * h)
    }
    const index = new Int32Array(nx * ny * nz).fill(-1), p: number[] = [], tri: number[] = []
    for (let k = 0; k + 1 < nz; k++) for (let j = 0; j + 1 < ny; j++) for (let i = 0; i + 1 < nx; i++) {
        const o = at(i, j, k)
        let inside = 0
        for (let c = 0; c < 8; c++) if (val[o + (c & 1) + ((c >> 1) & 1) * nx + (c >> 2) * nx * ny]! < 0) inside++
        if (inside === 0 || inside === 8) continue
        let sx = 0, sy = 0, sz = 0, count = 0
        for (let c = 0; c < 8; c++) for (const bit of [1, 2, 4]) {
            if (c & bit) continue
            const d = c | bit, u = val[o + (c & 1) + ((c >> 1) & 1) * nx + (c >> 2) * nx * ny]!, v = val[o + (d & 1) + ((d >> 1) & 1) * nx + (d >> 2) * nx * ny]!
            if (u < 0 === v < 0) continue
            const t = u / (u - v)
            sx += (c & 1) + (bit === 1 ? t : 0); sy += ((c >> 1) & 1) + (bit === 2 ? t : 0); sz += (c >> 2) + (bit === 4 ? t : 0)
            count++
        }
        index[o] = p.length / 3
        p.push(lo[0] + (i + sx / count) * h, lo[1] + (j + sy / count) * h, lo[2] + (k + sz / count) * h)
    }
    const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
        if (a < 0 || b < 0 || c < 0 || d < 0) return
        // The shorter diagonal, so that a ridge is a ridge.
        const far = (q: number, r: number) => (p[q * 3]! - p[r * 3]!) ** 2 + (p[q * 3 + 1]! - p[r * 3 + 1]!) ** 2 + (p[q * 3 + 2]! - p[r * 3 + 2]!) ** 2
        const list = far(a, c) <= far(b, d) ? [a, b, c, a, c, d] : [b, c, d, b, d, a]
        if (flip) for (let t = 0; t < 6; t += 3) tri.push(list[t]!, list[t + 2]!, list[t + 1]!)
        else tri.push(...list)
    }
    for (let k = 1; k + 1 < nz; k++) for (let j = 1; j + 1 < ny; j++) for (let i = 1; i + 1 < nx; i++) {
        const o = val[at(i, j, k)]! < 0
        if (o !== val[at(i + 1, j, k)]! < 0) quad(index[at(i, j - 1, k - 1)]!, index[at(i, j, k - 1)]!, index[at(i, j, k)]!, index[at(i, j - 1, k)]!, !o)
        if (o !== val[at(i, j + 1, k)]! < 0) quad(index[at(i - 1, j, k - 1)]!, index[at(i - 1, j, k)]!, index[at(i, j, k)]!, index[at(i, j, k - 1)]!, !o)
        if (o !== val[at(i, j, k + 1)]! < 0) quad(index[at(i - 1, j - 1, k)]!, index[at(i, j - 1, k)]!, index[at(i, j, k)]!, index[at(i - 1, j, k)]!, !o)
    }
    return { p, tri }
}

/** The triangles that can be seen, and only their points. */
function keepSeen(p: number[], tri: number[], hidden: Field): number[] {
    const away = new Uint8Array(p.length / 3)
    for (let k = 0; k < away.length; k++) away[k] = hidden(p[k * 3]!, p[k * 3 + 1]!, p[k * 3 + 2]!) < 0 ? 1 : 0
    const out: number[] = []
    for (let t = 0; t < tri.length; t += 3) if (!away[tri[t]!] || !away[tri[t + 1]!] || !away[tri[t + 2]!]) out.push(tri[t]!, tri[t + 1]!, tri[t + 2]!)
    return out
}

/**
 * Fewer triangles: the edge whose loss changes the shape least goes first (Garland and Heckbert, 1997). An edge of a hole stays.
 */
function simplify(p: number[], tri: number[], wanted: number, even: number, worth?: (x: number, y: number, z: number) => number): { p: number[]; tri: number[] } {
    const points = p.length / 3, count = tri.length / 3, Q = new Float64Array(points * 10), P = Float64Array.from(p), T = Int32Array.from(tri)
    const around: number[][] = Array.from({ length: points }, () => []), gone = new Uint8Array(count), stamp = new Int32Array(points), lost = new Uint8Array(points)
    const cost1 = Float64Array.from({ length: points }, (_, k) => (worth ? worth(P[k * 3]!, P[k * 3 + 1]!, P[k * 3 + 2]!) : 1))
    const fixed = new Uint8Array(points), edges = new Map<number, number>()
    for (let t = 0; t < count; t++) {
        const [a, b, c] = [T[t * 3]!, T[t * 3 + 1]!, T[t * 3 + 2]!], ux = P[b * 3]! - P[a * 3]!, uy = P[b * 3 + 1]! - P[a * 3 + 1]!, uz = P[b * 3 + 2]! - P[a * 3 + 2]!, vx = P[c * 3]! - P[a * 3]!, vy = P[c * 3 + 1]! - P[a * 3 + 1]!, vz = P[c * 3 + 2]! - P[a * 3 + 2]!
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
        const area = Math.sqrt(nx * nx + ny * ny + nz * nz)
        if (area > 0) { nx /= area; ny /= area; nz /= area }
        const d = -(nx * P[a * 3]! + ny * P[a * 3 + 1]! + nz * P[a * 3 + 2]!), q = [nx * nx, nx * ny, nx * nz, nx * d, ny * ny, ny * nz, ny * d, nz * nz, nz * d, d * d]
        for (const k of [a, b, c]) { for (let j = 0; j < 10; j++) Q[k * 10 + j]! += q[j]! * area; around[k]!.push(t) }
        for (const [m, n] of [[a, b], [b, c], [c, a]] as const) { const key = Math.min(m, n) * points + Math.max(m, n); edges.set(key, (edges.get(key) ?? 0) + 1) }
    }
    for (const [key, n] of edges) if (n === 1) { fixed[Math.floor(key / points)] = 1; fixed[key % points] = 1 }
    // A heap of edges with the least cost at its top. An edge whose end has moved since is dropped when it comes up.
    interface Edge { cost: number; a: number; b: number; sa: number; sb: number; x: number; y: number; z: number }
    const heap: Edge[] = []
    const before = (m: Edge, n: Edge) => m.cost < n.cost || (m.cost === n.cost && (m.a < n.a || (m.a === n.a && m.b < n.b)))
    const up = (k: number) => { const e = heap[k]!; while (k > 0) { const q = (k - 1) >> 1; if (!before(e, heap[q]!)) break; heap[k] = heap[q]!; k = q } heap[k] = e }
    const down = (k: number) => { const e = heap[k]!; for (;;) { let q = 2 * k + 1; if (q >= heap.length) break; if (q + 1 < heap.length && before(heap[q + 1]!, heap[q]!)) q++; if (!before(heap[q]!, e)) break; heap[k] = heap[q]!; k = q } heap[k] = e }
    const q = new Float64Array(10)
    const push = (a: number, b: number) => {
        if (fixed[a] || fixed[b]) return
        if (a > b) [a, b] = [b, a]
        for (let j = 0; j < 10; j++) q[j] = Q[a * 10 + j]! + Q[b * 10 + j]!
        // The place with the least error, where there is one that is near the edge.
        const ax = P[a * 3]!, ay = P[a * 3 + 1]!, az = P[a * 3 + 2]!, bx = P[b * 3]!, by = P[b * 3 + 1]!, bz = P[b * 3 + 2]!, l2 = (bx - ax) ** 2 + (by - ay) ** 2 + (bz - az) ** 2
        let x = (ax + bx) / 2, y = (ay + by) / 2, z = (az + bz) / 2
        const m00 = q[4]! * q[7]! - q[5]! * q[5]!, m01 = q[2]! * q[5]! - q[1]! * q[7]!, m02 = q[1]! * q[5]! - q[2]! * q[4]!, det = q[0]! * m00 + q[1]! * m01 + q[2]! * m02
        const trace = q[0]! + q[4]! + q[7]!
        if (Math.abs(det) > 1e-4 * trace * trace * trace) {
            const m11 = q[0]! * q[7]! - q[2]! * q[2]!, m12 = q[1]! * q[2]! - q[0]! * q[5]!, m22 = q[0]! * q[4]! - q[1]! * q[1]!
            const sx = -(m00 * q[3]! + m01 * q[6]! + m02 * q[8]!) / det, sy = -(m01 * q[3]! + m11 * q[6]! + m12 * q[8]!) / det, sz = -(m02 * q[3]! + m12 * q[6]! + m22 * q[8]!) / det
            if ((sx - x) ** 2 + (sy - y) ** 2 + (sz - z) ** 2 < l2) { x = sx; y = sy; z = sz }
        }
        const error = Math.max(0, q[0]! * x * x + 2 * q[1]! * x * y + 2 * q[2]! * x * z + 2 * q[3]! * x + q[4]! * y * y + 2 * q[5]! * y * z + 2 * q[6]! * y + q[7]! * z * z + 2 * q[8]! * z + q[9]!)
        // On a flat place the short edges go first, so that triangles stay as wide as they are long.
        const cost = (error + 1e-5 * even * l2 * l2) * Math.max(cost1[a]!, cost1[b]!) ** 2
        heap.push({ cost, a, b, sa: stamp[a]!, sb: stamp[b]!, x, y, z })
        up(heap.length - 1)
    }
    for (const key of edges.keys()) push(Math.floor(key / points), key % points)
    const flips = (t: number, k: number, x: number, y: number, z: number): boolean => {
        const list = [T[t * 3]!, T[t * 3 + 1]!, T[t * 3 + 2]!], normal = (moved: boolean): Vec3 => {
            const c = list.map((j): Vec3 => (moved && j === k ? [x, y, z] : [P[j * 3]!, P[j * 3 + 1]!, P[j * 3 + 2]!]))
            return cross3(sub3(c[1]!, c[0]!), sub3(c[2]!, c[0]!))
        }
        const n0 = normal(false), n1 = normal(true)
        return dot3(n0, n1) < 0.3 * len3(n0) * len3(n1)
    }
    let left = count
    while (left > wanted && heap.length > 0) {
        const e = heap[0]!, last = heap.pop()!
        if (heap.length > 0) { heap[0] = last; down(0) }
        const { a, b, x, y, z } = e
        if (lost[a] || lost[b] || stamp[a] !== e.sa || stamp[b] !== e.sb) continue
        const ta = around[a]!.filter((t) => !gone[t]), tb = around[b]!.filter((t) => !gone[t]), shared = ta.filter((t) => tb.includes(t))
        // Two ends that meet at more than two other points would pinch the skin.
        const near = (list: number[], k: number) => new Set(list.flatMap((t) => [T[t * 3]!, T[t * 3 + 1]!, T[t * 3 + 2]!]).filter((j) => j !== k))
        const na = near(ta, a), nb = near(tb, b)
        let common = 0
        for (const j of na) if (nb.has(j)) common++
        if (common !== 2 || shared.length !== 2) continue
        if (ta.some((t) => !shared.includes(t) && flips(t, a, x, y, z)) || tb.some((t) => !shared.includes(t) && flips(t, b, x, y, z))) continue
        for (const t of shared) { gone[t] = 1; left-- }
        for (const t of tb) if (!gone[t]) for (let j = 0; j < 3; j++) if (T[t * 3 + j] === b) T[t * 3 + j] = a
        P[a * 3] = x; P[a * 3 + 1] = y; P[a * 3 + 2] = z
        for (let j = 0; j < 10; j++) Q[a * 10 + j]! += Q[b * 10 + j]!
        cost1[a] = Math.max(cost1[a]!, cost1[b]!)
        lost[b] = 1
        stamp[a]!++
        around[a] = [...ta, ...tb].filter((t, i, all) => !gone[t] && all.indexOf(t) === i)
        const next = new Set(around[a]!.flatMap((t) => [T[t * 3]!, T[t * 3 + 1]!, T[t * 3 + 2]!]))
        for (const j of next) if (j !== a) push(a, j)
    }
    const at = new Int32Array(points).fill(-1), outP: number[] = [], outT: number[] = []
    for (let t = 0; t < count; t++) {
        if (gone[t]) continue
        for (let j = 0; j < 3; j++) {
            const k = T[t * 3 + j]!
            if (at[k]! < 0) { at[k] = outP.length / 3; outP.push(P[k * 3]!, P[k * 3 + 1]!, P[k * 3 + 2]!) }
            outT.push(at[k]!)
        }
    }
    return { p: outP, tri: outT }
}
