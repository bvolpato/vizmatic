/** The points and the triangles of a frame of solids, as a camera sees them. */
import { normalMatrix, STILL, type Mesh3D, type Pose3D } from './mesh'
import type { Surface } from './solid-light'
import type { Vec3 } from './index'

/** What is nearer to the camera than this is cut. For a small thing that is near the camera it is less: a tenth of the way to the target. */
export const NEAR = 0.05

export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const unit = (v: Vec3): Vec3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l] }

/** Buffers that frames use in turn. */
export class Pool {
    private readonly kept = new Map<string, { data: Float32Array | Int32Array; used: number }>()
    private frame = 0
    private of<T extends Float32Array | Int32Array>(name: string, size: number, make: (size: number) => T): T {
        let one = this.kept.get(name)
        // The frames of a film are not all as large. A little more than a large frame needs is enough for the next ones.
        if (!one || one.data.length < size) this.kept.set(name, one = { data: make(Math.ceil(size * (size > 1e6 ? 1.05 : 1.2))), used: 0 })
        one.used = this.frame
        return one.data as T
    }
    float(name: string, size: number): Float32Array {
        return this.of(name, size, (n) => new Float32Array(n))
    }
    int(name: string, size: number): Int32Array {
        return this.of(name, size, (n) => new Int32Array(n))
    }
    /** A frame is done. What the last few frames did not use goes. */
    next(): void {
        this.frame++
        for (const [name, { used }] of this.kept) if (this.frame - used > 3) this.kept.delete(name)
    }
}

/** The camera at a time: where a point of the scene is on the picture. */
export interface View { eye: Vec3; right: Vec3; up: Vec3; forward: Vec3; lens: number; cx: number; cy: number; near: number }

/** Many things of one mesh at a time: twelve numbers for the place of each in the scene, and four for its color and its glow. */
export interface Many { count: number; m: Float32Array; color: Float32Array }

/** The points and the normals of a mesh that changes, at a time. */
export interface Shape { p: Float32Array; n: Float32Array }

/** A part with its place in the scene at a time. `shutter` is how long it blurs, in seconds. */
export interface Placed { mesh: Mesh3D; surface: Surface; casts: boolean; m: Pose3D; many: Many | null; shutter: number }

/** The side of a plane that stays: n . x > d. */
export interface Side { n: Vec3; d: number }

let made = new Int32Array(0)

/** All points and triangles of a frame, in one list. A triangle that goes behind the camera is cut. */
export class Geometry {
    points = 0
    triangles = 0
    // The point in the scene, its normal, its texture place, and the place on the picture with one over its depth.
    x = new Float32Array(0)
    n = new Float32Array(0)
    uv = new Float32Array(0)
    s = new Float32Array(0)
    /** The color and the glow of each point, in a frame that has a part with colors of its own. */
    c = new Float32Array(0)
    /** How far each point goes on the picture in a moment, in a frame that has a blur. */
    v = new Float32Array(0)
    tri = new Int32Array(0)
    part = new Int32Array(0)
    /** The first point of each part. A cut adds points after those of its part. */
    start: number[] = []
    blurs = false
    private colors = false
    side: Side | null = null

    private room(points: number, triangles: number): void {
        if (this.x.length < points * 3) {
            const size = Math.ceil(points * 1.3)
            const grow = (a: Float32Array, k: number) => { const b = new Float32Array(size * k); b.set(a); return b }
            this.x = grow(this.x, 3); this.n = grow(this.n, 3); this.uv = grow(this.uv, 2); this.s = grow(this.s, 4)
        }
        if (this.colors && this.c.length < this.x.length / 3 * 4) { const b = new Float32Array(this.x.length / 3 * 4); b.set(this.c); this.c = b }
        if (this.blurs && this.v.length < this.x.length / 3 * 2) { const b = new Float32Array(this.x.length / 3 * 2); b.set(this.v); this.v = b }
        if (this.part.length < triangles) {
            const size = Math.ceil(triangles * 1.3), t = new Int32Array(size * 3), p = new Int32Array(size)
            t.set(this.tri); p.set(this.part)
            this.tri = t; this.part = p
        }
    }
    /** All parts that are one mesh. Parts of many things come later, one by one, while they are drawn. */
    fill(parts: readonly Placed[], view: View): void {
        this.points = this.triangles = 0
        this.start = []
        this.side = null
        this.colors = parts.some((part) => part.surface.painted)
        parts.forEach((part, index) => { if (!part.many) this.addPart(part, index, view) })
    }
    private place(k: number, view: View, least = -Infinity): void {
        const { eye, right, up, forward } = view, o = k * 3
        const x = this.x[o]! - eye[0], y = this.x[o + 1]! - eye[1], z = this.x[o + 2]! - eye[2]
        const d = Math.max(least, x * forward[0] + y * forward[1] + z * forward[2]), q = k * 4
        this.s[q + 3] = d
        if (d <= view.near) return
        const w = view.lens / d
        this.s[q] = view.cx + (x * right[0] + y * right[1] + z * right[2]) * w
        this.s[q + 1] = view.cy - (x * up[0] + y * up[1] + z * up[2]) * w
        this.s[q + 2] = 1 / d
    }
    private addPart({ mesh, m, surface }: Placed, index: number, view: View): void {
        const count = mesh.p.length / 3, base = this.points
        this.start[index] = base
        this.room(base + count + 64, this.triangles + mesh.i.length / 3 * 2)
        const [nx0, nx1, nx2, ny0, ny1, ny2, nz0, nz1, nz2, mirror] = normalMatrix(m)
        const [m0, m1, m2, m3, m4, m5, m6, m7, m8, m9, m10, m11] = m
        const { x: X, n: N, uv: UV, c: C } = this, { p: P, n: MN, uv: MUV, c: MC } = mesh
        for (let k = 0; k < count; k++) {
            const o = k * 3, at = (base + k) * 3, x = P[o]!, y = P[o + 1]!, z = P[o + 2]!
            X[at] = m0 * x + m1 * y + m2 * z + m3
            X[at + 1] = m4 * x + m5 * y + m6 * z + m7
            X[at + 2] = m8 * x + m9 * y + m10 * z + m11
            const a = MN[o]!, b = MN[o + 1]!, c = MN[o + 2]!
            const nx = (nx0 * a + nx1 * b + nx2 * c) * mirror, ny = (ny0 * a + ny1 * b + ny2 * c) * mirror, nz = (nz0 * a + nz1 * b + nz2 * c) * mirror, l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1)
            N[at] = nx * l; N[at + 1] = ny * l; N[at + 2] = nz * l
            UV[(base + k) * 2] = MUV[k * 2]!
            UV[(base + k) * 2 + 1] = MUV[k * 2 + 1]!
            if (surface.painted) {
                const q = (base + k) * 4
                for (let j = 0; j < 3; j++) C[q + j] = MC ? MC[o + j]! : 1
                C[q + 3] = surface.glow
            }
            this.place(base + k, view)
        }
        this.points += count
        const { eye } = view
        for (let t = 0; t < mesh.i.length; t += 3) {
            const a = base + mesh.i[t]!, b = base + mesh.i[t + 1]!, c = base + mesh.i[t + 2]!
            if (mesh.closed && this.away(a, eye) && this.away(b, eye) && this.away(c, eye)) continue
            this.add(a, b, c, index, view)
        }
    }
    /**
     * The parts of a filled list at another time, or for another camera: each with a turn from where it is there. The list
     * has the points as they were when it was filled. A mesh can have others since, so it is not read again. A mesh that
     * changes has a shape and a place.
     */
    fillFrom(from: Geometry, parts: readonly Placed[], view: View, side: Side | null, turn: (index: number) => Float64Array | null, shape: (index: number) => Shape | null, has: (index: number) => boolean): void {
        this.points = this.triangles = 0
        this.start = []
        this.side = side
        this.colors = parts.some((part) => part.surface.painted)
        parts.forEach((part, index) => {
            if (part.many || !has(index)) return
            const { mesh } = part, count = mesh.p.length / 3, base = this.points, at = from.start[index]!, t = turn(index), own = shape(index)
            this.start[index] = base
            this.room(base + count + 64, this.triangles + mesh.i.length / 3 * 2)
            const m = own ? part.m : t ? (t as unknown as Pose3D) : null, P = own ? own.p : from.x, Q = own ? own.n : from.n, first = own ? 0 : at * 3
            const [n0, n1, n2, n3, n4, n5, n6, n7, n8, mirror] = normalMatrix(m ?? STILL), [m0, m1, m2, m3, m4, m5, m6, m7, m8, m9, m10, m11] = m ?? STILL
            const { x: X, n: N } = this
            for (let k = 0; k < count; k++) {
                const o = first + k * 3, w = (base + k) * 3, x = P[o]!, y = P[o + 1]!, z = P[o + 2]!, a = Q[o]!, b = Q[o + 1]!, c = Q[o + 2]!
                if (m) {
                    X[w] = m0 * x + m1 * y + m2 * z + m3; X[w + 1] = m4 * x + m5 * y + m6 * z + m7; X[w + 2] = m8 * x + m9 * y + m10 * z + m11
                    const nx = (n0 * a + n1 * b + n2 * c) * mirror, ny = (n3 * a + n4 * b + n5 * c) * mirror, nz = (n6 * a + n7 * b + n8 * c) * mirror, l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1)
                    N[w] = nx * l; N[w + 1] = ny * l; N[w + 2] = nz * l
                } else { X[w] = x; X[w + 1] = y; X[w + 2] = z; N[w] = a; N[w + 1] = b; N[w + 2] = c }
                this.place(base + k, view)
            }
            this.uv.set(from.uv.subarray(at * 2, (at + count) * 2), base * 2)
            if (part.surface.painted) this.c.set(from.c.subarray(at * 4, (at + count) * 4), base * 4)
            this.points += count
            for (let k = 0; k < mesh.i.length; k += 3) {
                const a = base + mesh.i[k]!, b = base + mesh.i[k + 1]!, c = base + mesh.i[k + 2]!
                if (mesh.closed && this.away(a, view.eye) && this.away(b, view.eye) && this.away(c, view.eye)) continue
                this.add(a, b, c, index, view)
            }
        })
    }
    /** One of many. `m` has its place in the scene from `o` on, and `color` its color and glow from `q` on. Only what looks to the eye is added. */
    addCopy({ mesh, planes }: { mesh: Mesh3D; planes: Float32Array | null }, m: Float32Array, o: number, color: Float32Array, q: number, index: number, view: View, cut: boolean): void {
        const { p: P, n: MN, uv: MUV, c: MC, i: I } = mesh, count = P.length / 3, base = this.points
        // A cut adds points and triangles. They have room, so the lists stay where they are.
        const slow = cut
        this.room(base + count + (slow ? I.length * 2 : 0), this.triangles + (slow ? I.length : I.length / 3))
        const { x: X, n: N, uv: UV, c: C, s: S } = this
        const m0 = m[o]!, m1 = m[o + 1]!, m2 = m[o + 2]!, m3 = m[o + 3]!, m4 = m[o + 4]!, m5 = m[o + 5]!, m6 = m[o + 6]!, m7 = m[o + 7]!, m8 = m[o + 8]!, m9 = m[o + 9]!, m10 = m[o + 10]!, m11 = m[o + 11]!
        // What turns normals, as in `normalMatrix`.
        const n0 = m5 * m10 - m6 * m9, n1 = m6 * m8 - m4 * m10, n2 = m4 * m9 - m5 * m8, n3 = m2 * m9 - m1 * m10, n4 = m0 * m10 - m2 * m8, n5 = m1 * m8 - m0 * m9, n6 = m1 * m6 - m2 * m5, n7 = m2 * m4 - m0 * m6, n8 = m0 * m5 - m1 * m4
        const det = m0 * n0 + m1 * n1 + m2 * n2, mirror = det < 0 ? -1 : 1
        const [ex, ey, ez] = view.eye, [rx, ry, rz] = view.right, [ux, uy, uz] = view.up, [fx, fy, fz] = view.forward, { lens, cx, cy } = view
        // The eye, from the mesh.
        const dx = ex - m3, dy = ey - m7, dz = ez - m11, lx = (n0 * dx + n3 * dy + n6 * dz) / det, ly = (n1 * dx + n4 * dy + n7 * dz) / det, lz = (n2 * dx + n5 * dy + n8 * dz) / det
        if (made.length < count) made = new Int32Array(Math.ceil(count * 1.3))
        made.fill(-1, 0, count)
        for (let t = 0; t < I.length; t += 3) {
            if (planes) { const k = t / 3 * 4; if (planes[k]! * lx + planes[k + 1]! * ly + planes[k + 2]! * lz <= planes[k + 3]!) continue }
            for (let j = 0; j < 3; j++) {
                const k = I[t + j]!
                if (made[k]! >= 0) continue
                const at = this.points++, w = k * 3, v = at * 3, x = P[w]!, y = P[w + 1]!, z = P[w + 2]!
                made[k] = at
                const sx = m0 * x + m1 * y + m2 * z + m3, sy = m4 * x + m5 * y + m6 * z + m7, sz = m8 * x + m9 * y + m10 * z + m11
                X[v] = sx; X[v + 1] = sy; X[v + 2] = sz
                const a = MN[w]!, b = MN[w + 1]!, c = MN[w + 2]!, nx = (n0 * a + n1 * b + n2 * c) * mirror, ny = (n3 * a + n4 * b + n5 * c) * mirror, nz = (n6 * a + n7 * b + n8 * c) * mirror, l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1)
                N[v] = nx * l; N[v + 1] = ny * l; N[v + 2] = nz * l
                UV[at * 2] = MUV[k * 2]!; UV[at * 2 + 1] = MUV[k * 2 + 1]!
                const e = at * 4
                C[e] = color[q]!; C[e + 1] = color[q + 1]!; C[e + 2] = color[q + 2]!; C[e + 3] = color[q + 3]!
                if (MC) { C[e]! *= MC[w]!; C[e + 1]! *= MC[w + 1]!; C[e + 2]! *= MC[w + 2]! }
                const px = sx - ex, py = sy - ey, pz = sz - ez, d = px * fx + py * fy + pz * fz
                S[e + 3] = d
                if (d <= view.near) continue
                const scale = lens / d
                S[e] = cx + (px * rx + py * ry + pz * rz) * scale
                S[e + 1] = cy - (px * ux + py * uy + pz * uz) * scale
                S[e + 2] = 1 / d
            }
            const a = made[I[t]!]!, b = made[I[t + 1]!]!, c = made[I[t + 2]!]!
            if (slow) { this.add(a, b, c, index, view); continue }
            const f = this.triangles * 3
            this.tri[f] = a; this.tri[f + 1] = b; this.tri[f + 2] = c
            this.part[this.triangles++] = index
        }
    }
    private away(k: number, eye: Vec3): boolean {
        const o = k * 3
        return (this.x[o]! - eye[0]) * this.n[o]! + (this.x[o + 1]! - eye[1]) * this.n[o + 1]! + (this.x[o + 2]! - eye[2]) * this.n[o + 2]! > 0
    }
    /** A triangle, or what is left of it in front of the camera and on the side that stays. */
    private add(a: number, b: number, c: number, part: number, view: View): void {
        const da = this.s[a * 4 + 3]!, db = this.s[b * 4 + 3]!, dc = this.s[c * 4 + 3]!
        const { near } = view, front = da > near && db > near && dc > near
        if (!front && da <= near && db <= near && dc <= near) return
        if (this.side) {
            const ha = this.height(a), hb = this.height(b), hc = this.height(c)
            if (ha <= 0 && hb <= 0 && hc <= 0) return
            if (ha <= 0 || hb <= 0 || hc <= 0) {
                let list = this.cut([a, b, c], (k) => this.height(k), 0, view)
                if (!front) list = this.cut(list, (k) => this.s[k * 4 + 3]!, near, view)
                this.fan(list, part)
                return
            }
        }
        if (front) this.push(a, b, c, part)
        else this.fan(this.cut([a, b, c], (k) => this.s[k * 4 + 3]!, near, view), part)
    }
    private height(k: number): number {
        const { n, d } = this.side!, o = k * 3
        return n[0] * this.x[o]! + n[1] * this.x[o + 1]! + n[2] * this.x[o + 2]! - d
    }
    private push(a: number, b: number, c: number, part: number): void {
        this.room(this.points, this.triangles + 1)
        const o = this.triangles * 3
        this.tri[o] = a; this.tri[o + 1] = b; this.tri[o + 2] = c
        this.part[this.triangles++] = part
    }
    private fan(list: readonly number[], part: number): void {
        for (let k = 1; k + 1 < list.length; k++) this.push(list[0]!, list[k]!, list[k + 1]!, part)
    }
    /** The part of a shape where a value is over a limit. The value of a place is in a line between those of two points. */
    private cut(list: readonly number[], value: (k: number) => number, limit: number, view: View): number[] {
        const out: number[] = []
        list.forEach((k, at) => {
            const next = list[(at + 1) % list.length]!, dk = value(k), dn = value(next)
            if (dk > limit) out.push(k)
            if (dk > limit !== dn > limit) {
                this.room(this.points + 1, this.triangles)
                const t = (limit * 1.001 - dk) / (dn - dk), made = this.points++
                for (let j = 0; j < 3; j++) {
                    this.x[made * 3 + j] = this.x[k * 3 + j]! + (this.x[next * 3 + j]! - this.x[k * 3 + j]!) * t
                    this.n[made * 3 + j] = this.n[k * 3 + j]! + (this.n[next * 3 + j]! - this.n[k * 3 + j]!) * t
                }
                for (let j = 0; j < 2; j++) this.uv[made * 2 + j] = this.uv[k * 2 + j]! + (this.uv[next * 2 + j]! - this.uv[k * 2 + j]!) * t
                if (this.colors) for (let j = 0; j < 4; j++) this.c[made * 4 + j] = this.c[k * 4 + j]! + (this.c[next * 4 + j]! - this.c[k * 4 + j]!) * t
                // A point of the cut is in front of the camera, also when the numbers round it behind.
                this.place(made, view, limit > 0 ? limit * 1.001 : -Infinity)
                out.push(made)
            }
        })
        return out
    }
}

/** The point of the scene that a place of the picture shows, on a triangle. */
export function pointAt(g: Geometry, t: number, px: number, py: number, into: Float32Array, at: number): void {
    const a = g.tri[t * 3]!, b = g.tri[t * 3 + 1]!, c = g.tri[t * 3 + 2]!, s = g.s
    const ax = s[a * 4]!, ay = s[a * 4 + 1]!, bx = s[b * 4]!, by = s[b * 4 + 1]!, cx = s[c * 4]!, cy = s[c * 4 + 1]!
    const inv = 1 / ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax))
    let u = ((cx - bx) * (py - by) - (cy - by) * (px - bx)) * inv, v = ((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) * inv
    u = Math.max(0, Math.min(1, u)); v = Math.max(0, Math.min(1 - u, v))
    const ua = u * s[a * 4 + 2]!, vb = v * s[b * 4 + 2]!, wc = (1 - u - v) * s[c * 4 + 2]!, sum = 1 / (ua + vb + wc)
    for (let j = 0; j < 3; j++) into[at + j] = (g.x[a * 3 + j]! * ua + g.x[b * 3 + j]! * vb + g.x[c * 3 + j]! * wc) * sum
}

/** Lists of frames that are painted, for the next frames. A few are enough for the frames to come. */
const spare: Geometry[] = []
export const take = (): Geometry => spare.pop() ?? new Geometry()
export const give = (g: Geometry): void => { if (spare.length < 3) spare.push(g) }

/** The near one of each sample. `k` is the samples for each stage pixel. */
export function rasterize(g: Geometry, t: number, x0: number, y0: number, k: number, W: number, H: number, z: Float32Array, id: Int32Array): void {
    const a = g.tri[t * 3]! * 4, b = g.tri[t * 3 + 1]! * 4, c = g.tri[t * 3 + 2]! * 4, s = g.s
    const ax = (s[a]! - x0) * k, ay = (s[a + 1]! - y0) * k, bx = (s[b]! - x0) * k, by = (s[b + 1]! - y0) * k, cx = (s[c]! - x0) * k, cy = (s[c + 1]! - y0) * k
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    if (Math.abs(area) < 1e-10) return
    const left = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), right = Math.min(W - 1, Math.floor(Math.max(ax, bx, cx) - 0.5))
    const top = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)), bottom = Math.min(H - 1, Math.floor(Math.max(ay, by, cy) - 0.5))
    if (right < left || bottom < top) return
    const inv = 1 / area, az = s[a + 2]!, bz = s[b + 2]!, cz = s[c + 2]!
    const ux = -(cy - by) * inv, vx = -(ay - cy) * inv, wx = -ux - vx, dx = (az - cz) * ux + (bz - cz) * vx, px = left + 0.5, n = right - left
    const iu = 1 / ux, iv = 1 / vx, iw = 1 / wx
    for (let y = top, row = top * W + left; y <= bottom; y++, row += W) {
        const py = y + 0.5, u = ((cx - bx) * (py - by) - (cy - by) * (px - bx)) * inv, v = ((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) * inv, w = 1 - u - v
        // The samples of the row that are in the triangle: from the last side that it comes in by, to the first that it goes out by.
        let from = 0, to = n
        if (ux > 0) { if (u < -1e-7) from = Math.ceil((-1e-7 - u) * iu) } else if (ux < 0) { const e = (-1e-7 - u) * iu; if (e < to) to = Math.floor(e) } else if (u < -1e-7) continue
        if (vx > 0) { if (v < -1e-7) { const e = Math.ceil((-1e-7 - v) * iv); if (e > from) from = e } } else if (vx < 0) { const e = (-1e-7 - v) * iv; if (e < to) to = Math.floor(e) } else if (v < -1e-7) continue
        if (wx > 0) { if (w < -1e-7) { const e = Math.ceil((-1e-7 - w) * iw); if (e > from) from = e } } else if (wx < 0) { const e = (-1e-7 - w) * iw; if (e < to) to = Math.floor(e) } else if (w < -1e-7) continue
        const d0 = az * u + bz * v + cz * w
        for (let i = from, o = row + from; i <= to; i++, o++) {
            const d = d0 + dx * i
            if (d > z[o]!) { z[o] = d; id[o] = t }
        }
    }
}
