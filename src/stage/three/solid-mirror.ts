/**
 * The picture that a flat mirror shows: the scene from behind the mirror. A rough mirror is sharp where a thing stands on
 * it and soft far from it, and a low eye sees each light as a streak that goes up and down.
 */
import type { Mesh3D, Pose3D } from './mesh'
import { dot, type Placed, type Pool, type Side, type View } from './solid-geometry'
import type { Vec3 } from './index'

/** The plane of the points of a flat mesh. Null for a mesh that is not flat. */
const flats = new WeakMap<Mesh3D, { n: Vec3; d: number } | null>()
function flatOf(mesh: Mesh3D): { n: Vec3; d: number } | null {
    let made = flats.get(mesh)
    if (made !== undefined) return made
    const { p, n, i } = mesh
    made = null
    // The largest triangle says the plane.
    let most = 0
    for (let t = 0; t < i.length; t += 3) {
        const a = i[t]! * 3, b = i[t + 1]! * 3, c = i[t + 2]! * 3, ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!, vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!
        const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, size = Math.hypot(x, y, z)
        if (size <= most) continue
        most = size
        const side = x * n[a]! + y * n[a + 1]! + z * n[a + 2]! < 0 ? -1 / size : 1 / size
        made = { n: [x * side, y * side, z * side], d: (x * p[a]! + y * p[a + 1]! + z * p[a + 2]!) * side }
    }
    const reach = Math.sqrt(most)
    for (let k = 0; made && k < p.length; k += 3) if (Math.abs(made.n[0] * p[k]! + made.n[1] * p[k + 1]! + made.n[2] * p[k + 2]! - made.d) > reach * 1e-3) made = null
    flats.set(mesh, made)
    return made
}

/** The plane of the mirrors of a frame, on the side of the eye. Null with no mirror, and for one seen from behind. */
export function mirrorOf(parts: readonly Placed[], view: View): Side | null {
    let plane: Side | null = null
    for (const { mesh, m, surface } of parts) {
        if (!(surface.mirror > 0)) continue
        const flat = flatOf(mesh)
        if (!flat) throw new Error('part3d: a part with a mirror is not flat. Give it a mesh with all its points in one plane, such as mesh3d.sheet((u, v) => [u, v, 0]), or use floor3d()')
        const here = placed(flat, m)
        if (plane && (Math.abs(Math.abs(dot(here.n, plane.n)) - 1) > 1e-4 || Math.abs(here.d - plane.d * Math.sign(dot(here.n, plane.n))) > 1e-3 * (1 + Math.abs(plane.d)))) throw new Error('solid3d: the mirrors of the scene are in two planes. A scene can have mirrors in one plane, so take the mirror from the material of the other one')
        plane ??= here
    }
    if (!plane) return null
    const high = dot(plane.n, view.eye) - plane.d
    return high > 1e-6 ? plane : null
}
function placed({ n, d }: { n: Vec3; d: number }, m: Pose3D): Side {
    const p = [n[0] * d, n[1] * d, n[2] * d], x: Vec3 = [m[0] * p[0]! + m[1] * p[1]! + m[2] * p[2]! + m[3], m[4] * p[0]! + m[5] * p[1]! + m[6] * p[2]! + m[7], m[8] * p[0]! + m[9] * p[1]! + m[10] * p[2]! + m[11]]
    // Normals of a place: two ways along the plane, and what is across them.
    const t: Vec3 = Math.abs(n[0]) < 0.6 ? [1, 0, 0] : [0, 1, 0], a: Vec3 = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]], b: Vec3 = [n[1] * a[2] - n[2] * a[1], n[2] * a[0] - n[0] * a[2], n[0] * a[1] - n[1] * a[0]]
    const turn = (v: Vec3): Vec3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[4] * v[0] + m[5] * v[1] + m[6] * v[2], m[8] * v[0] + m[9] * v[1] + m[10] * v[2]]
    const A = turn(a), B = turn(b), c: Vec3 = [A[1] * B[2] - A[2] * B[1], A[2] * B[0] - A[0] * B[2], A[0] * B[1] - A[1] * B[0]], l = Math.hypot(...c) || 1, up = turn(n), side = dot(c, up) < 0 ? -1 / l : 1 / l
    const N: Vec3 = [c[0] * side, c[1] * side, c[2] * side]
    return { n: N, d: dot(N, x) }
}

/** The camera behind the mirror. A point and its picture in the mirror are at one place on the picture. */
export function behind(view: View, { n, d }: Side): View {
    const turn = (v: Vec3): Vec3 => { const k = 2 * dot(v, n); return [v[0] - k * n[0], v[1] - k * n[1], v[2] - k * n[2]] }
    const k = 2 * (dot(view.eye, n) - d)
    return { ...view, eye: [view.eye[0] - k * n[0], view.eye[1] - k * n[1], view.eye[2] - k * n[2]], right: turn(view.right), up: turn(view.up), forward: turn(view.forward) }
}

/** A picture in plain light, for a part of the stage: four numbers for each pixel. */
export interface Light2D { data: Float32Array; x0: number; y0: number; w: number; h: number; detail: number }

/** The light that a mirror shows. */
export class Mirror {
    constructor(private readonly of: Light2D) {}
    /** The light at a place of the stage: three colors times how much is covered, and how much is covered. */
    at(px: number, py: number, out: Float64Array): void {
        const { data, x0, y0, w, h, detail } = this.of
        sample(data, 4, w, h, (px - x0) * detail - 0.5, (py - y0) * detail - 0.5, out)
    }
}

function sample(data: Float32Array, n: number, w: number, h: number, x: number, y: number, out: Float64Array): void {
    x = x < 0 ? 0 : x > w - 1.001 ? w - 1.001 : x; y = y < 0 ? 0 : y > h - 1.001 ? h - 1.001 : y
    const i = x | 0, j = y | 0, fx = x - i, fy = y - j, o = (j * w + i) * n, right = w > 1 ? n : 0, down = h > 1 ? w * n : 0, a = (1 - fx) * (1 - fy), b = fx * (1 - fy), c = (1 - fx) * fy, d = fx * fy
    for (let k = 0; k < n; k++) out[k] = data[o + k]! * a + data[o + right + k]! * b + data[o + down + k]! * c + data[o + right + down + k]! * d
}

/** Five numbers for each pixel: the light, how much is covered, and how far its light spreads, times that. */
interface Level { data: Float32Array; w: number; h: number }
const LEVELS = 8

/**
 * The picture of a rough mirror, from that of a perfect one. `z` is one over the distance of each pixel of it. The light
 * of a pixel spreads as far as the thing that it shows is from the mirror: what spreads far goes to a smaller picture,
 * and the small pictures come back, smooth, to the large one.
 */
export function roughMirror(pool: Pool, of: Light2D, z: Float32Array, view: View, { n, d }: Side, rough: number): Mirror {
    const { data, x0, y0, w, h, detail } = of, alpha = rough * rough
    if (alpha < 0.004) return new Mirror(of)
    const levels: Level[] = [{ data: pool.float('mirror 0', w * h * 5), w, h }], first = levels[0]!.data
    const { eye, right, up, forward, lens, cx, cy } = view, high = d - dot(n, eye), nr = dot(n, right), nu = dot(n, up), nf = dot(n, forward)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4, q = (y * w + x) * 5, a = data[o + 3]!, there = z[y * w + x]!
        for (let k = 0; k < 4; k++) first[q + k] = data[o + k]!
        first[q + 4] = 0
        if (a <= 0) continue
        const sx = (x0 + (x + 0.5) / detail - cx) / lens, sy = (y0 + (y + 0.5) / detail - cy) / lens, inv = (nf + nr * sx - nu * sy) / high
        if (!(inv > 0)) continue
        // A thing with a moving edge has no distance there. It is as far as a thing on the mirror.
        const ray = Math.sqrt(1 + sx * sx + sy * sy), deep = there > 0 ? Math.max(0, 1 / there - 1 / inv) : 0, facing = Math.min(1, Math.abs(nf + nr * sx - nu * sy) / ray)
        first[q + 4] = 2 * alpha * facing * deep / (1 / inv + deep) * lens * detail * a
    }
    while (levels.length < LEVELS && Math.min(levels[levels.length - 1]!.w, levels[levels.length - 1]!.h) > 8) {
        // What spreads no farther than a pixel of this picture stays in it, and the rest goes on.
        const { data, w, h } = levels[levels.length - 1]!, level = levels.length - 1, rest = pool.float(`mirror rest ${level}`, w * h * 5)
        for (let q = 0; q < w * h * 5; q += 5) {
            const a = data[q + 3]!, l = a > 0 ? Math.log2(Math.max(1e-6, data[q + 4]! / a / 0.8)) - level : 0, go = l <= 0 ? 0 : l >= 1 ? 1 : l
            for (let k = 0; k < 5; k++) { const v = data[q + k]!; rest[q + k] = v * go; data[q + k] = v * (1 - go) }
        }
        levels.push(half(pool, { data: rest, w, h }, levels.length))
    }
    // The way on the picture that the mirror looks to. A light on a mirror that the eye sees at a flat angle is long that way.
    const long = Math.hypot(nr, nu) || 1, ux = nr / long, uy = -nu / long
    let back: Level | null = null
    for (let k = levels.length - 1; k >= 0; k--) {
        const one = levels[k]!
        if (k > 0) stretch(pool, one, (x, y) => {
            const sx = (x0 + (x + 0.5) / one.w * w / detail - cx) / lens, sy = (y0 + (y + 0.5) / one.h * h / detail - cy) / lens
            return Math.min(1, Math.abs(nf + nr * sx - nu * sy) / Math.sqrt(1 + sx * sx + sy * sy))
        }, ux, uy)
        if (back) addUp(one, back)
        back = one
    }
    const out = pool.float('mirror', w * h * 4)
    for (let i = 0, o = 0, q = 0; i < w * h; i++, o += 4, q += 5) {
        // Light from far that comes over a near thing adds to it, and covers no more than all.
        const a = first[q + 3]!, k = a > 1 ? 1 / a : 1
        out[o] = first[q]! * k; out[o + 1] = first[q + 1]! * k; out[o + 2] = first[q + 2]! * k; out[o + 3] = a * k
    }
    return new Mirror({ ...of, data: out })
}

/** A picture of half of the size, from four by four pixels for each one. */
function half(pool: Pool, from: Level, level: number): Level {
    const w = Math.ceil(from.w / 2), h = Math.ceil(from.h / 2), data = pool.float(`mirror ${level}`, w * h * 5), rows = pool.float('mirror rows', w * from.h * 5), side = (n: number, most: number) => (n < 0 ? 0 : n >= most ? most - 1 : n) * 5
    for (let y = 0; y < from.h; y++) for (let x = 0; x < w; x++) {
        const o = y * from.w * 5, a = o + side(x * 2 - 1, from.w), b = o + side(x * 2, from.w), c = o + side(x * 2 + 1, from.w), d = o + side(x * 2 + 2, from.w), q = (y * w + x) * 5
        for (let k = 0; k < 5; k++) rows[q + k] = (from.data[a + k]! + from.data[d + k]!) * 0.125 + (from.data[b + k]! + from.data[c + k]!) * 0.375
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const o = x * 5, a = o + side(y * 2 - 1, from.h) * w, b = o + side(y * 2, from.h) * w, c = o + side(y * 2 + 1, from.h) * w, d = o + side(y * 2 + 2, from.h) * w, q = (y * w + x) * 5
        for (let k = 0; k < 5; k++) data[q + k] = (rows[a + k]! + rows[d + k]!) * 0.125 + (rows[b + k]! + rows[c + k]!) * 0.375
    }
    return { data, w, h }
}

/** Add a picture of half of the size, smooth. */
function addUp(to: Level, from: Level): void {
    const { data, w, h } = to
    for (let y = 0; y < h; y++) {
        const j = y >> 1, near = Math.min(from.h - 1, j) * from.w, far = Math.max(0, Math.min(from.h - 1, (y & 1) === 0 ? j - 1 : j + 1)) * from.w
        for (let x = 0; x < w; x++) {
            const i = x >> 1, a = Math.min(from.w - 1, i), b = Math.max(0, Math.min(from.w - 1, (x & 1) === 0 ? i - 1 : i + 1)), q = (y * w + x) * 5
            const o = (near + a) * 5, r = (near + b) * 5, s = (far + a) * 5, t = (far + b) * 5
            for (let k = 0; k < 4; k++) data[q + k]! += from.data[o + k]! * 0.5625 + (from.data[r + k]! + from.data[s + k]!) * 0.1875 + from.data[t + k]! * 0.0625
        }
    }
}

/** Make the light of a picture long in one way. `narrow` says how wide it is for its length, at each pixel. */
function stretch(pool: Pool, one: Level, narrow: (x: number, y: number) => number, ux: number, uy: number): void {
    const { data, w, h } = one, out = pool.float('mirror long', w * h * 5)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const s = Math.min(4, 1 / Math.max(0.1, narrow(x, y))) - 1, reach = Math.ceil(s * 1.5), q = (y * w + x) * 5
        let r = 0, g = 0, b = 0, a = 0, sum = 0
        for (let i = -reach; i <= reach; i++) {
            const px = Math.round(x + ux * i), py = Math.round(y + uy * i), weight = Math.exp(-(i * i) / (s * s * 0.72 + 0.05))
            sum += weight
            if (px < 0 || py < 0 || px >= w || py >= h) continue
            const o = (py * w + px) * 5
            r += data[o]! * weight; g += data[o + 1]! * weight; b += data[o + 2]! * weight; a += data[o + 3]! * weight
        }
        out[q] = r / sum; out[q + 1] = g / sum; out[q + 2] = b / sum; out[q + 3] = a / sum
    }
    for (let q = 0; q < w * h * 5; q++) data[q] = out[q]!
}
