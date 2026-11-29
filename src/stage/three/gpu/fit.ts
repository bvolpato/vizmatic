/** What a map of shadows must cover: what throws a shadow, and what can be seen. */
import { cross, unit, type View } from '../solid-geometry'
import type { Vec3 } from '../index'

/** A map that looks from the sun. Its corner is at x and y on the two ways across, and it is `size` wide. */
export interface SunFit { right: Vec3; up: Vec3; to: Vec3; x: number; y: number; size: number; side: number; low: number; high: number }

/** A box of a thing at its places. */
export interface Boxed { low: Vec3; high: Vec3; places: ArrayLike<number>; casts: boolean; many: boolean }

/** The most texels of a side of the map. */
const MOST = 4096

type P3 = [number, number, number]
const FACES = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]] as const

/** The corners of a box at a place. */
export function cornersOf({ low, high }: { low: Vec3; high: Vec3 }, m: ArrayLike<number> | null, o: number): P3[] {
    return Array.from({ length: 8 }, (_, k): P3 => {
        const x = k & 1 ? high[0] : low[0], y = k & 2 ? high[1] : low[1], z = k & 4 ? high[2] : low[2]
        return m ? [m[o]! * x + m[o + 1]! * y + m[o + 2]! * z + m[o + 3]!, m[o + 4]! * x + m[o + 5]! * y + m[o + 6]! * z + m[o + 7]!, m[o + 8]! * x + m[o + 9]! * y + m[o + 10]! * z + m[o + 11]!] : [x, y, z]
    })
}

/** The five sides of what a camera sees: n . x > d. */
function sides(view: View, region: { x0: number; y0: number; w: number; h: number; detail: number }, near: number): { n: Vec3; d: number }[] {
    const { eye, forward: f, right: r, up: u, lens, cx, cy } = view, at = (a: number, b: number, c: number): Vec3 => [f[0] * a + r[0] * b + u[0] * c, f[1] * a + r[1] * b + u[1] * c, f[2] * a + r[2] * b + u[2] * c]
    const left = (region.x0 - cx) / lens, right = (region.x0 + region.w / region.detail - cx) / lens, top = (cy - region.y0) / lens, bottom = (cy - region.y0 - region.h / region.detail) / lens
    const dotEye = (n: Vec3) => n[0] * eye[0] + n[1] * eye[1] + n[2] * eye[2]
    return [...[at(-left, 1, 0), at(right, -1, 0), at(top, 0, -1), at(-bottom, 0, 1)].map((n) => ({ n, d: dotEye(n) })), { n: f, d: dotEye(f) + near }]
}

function clip(list: P3[], { n, d }: { n: Vec3; d: number }): P3[] {
    const out: P3[] = []
    for (let k = 0; k < list.length; k++) {
        const a = list[k]!, b = list[(k + 1) % list.length]!, da = n[0] * a[0] + n[1] * a[1] + n[2] * a[2] - d, db = n[0] * b[0] + n[1] * b[1] + n[2] * b[2] - d
        if (da >= 0) out.push(a)
        if (da >= 0 !== db >= 0) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]) }
    }
    return out
}

/** A map of the sun that covers what throws a shadow and what can be seen. In air, the shadows are seen as far as `air` too. Null when there is no such place. */
export function sunFit(boxes: readonly Boxed[], to: Vec3, views: readonly View[], region: { x0: number; y0: number; w: number; h: number; detail: number }, soft: number, air = 0): SunFit | null {
    const right = unit(Math.abs(to[2]) > 0.95 ? cross([1, 0, 0], to) : cross([0, 0, 1], to)), up = cross(to, right)
    const on = (p: P3, v: Vec3) => p[0] * v[0] + p[1] * v[1] + p[2] * v[2]
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, low = Infinity, high = -Infinity, sx0 = Infinity, sx1 = -Infinity, sy0 = Infinity, sy1 = -Infinity
    for (const box of boxes) {
        if (!(box.high[0] >= box.low[0])) continue
        const places = box.many ? null : box.places, count = places ? places.length / 12 : 1
        for (let k = 0, step = Math.max(1, Math.floor(count / 4)); k < count; k += step) {
            const corners = cornersOf(box, places, k * 12)
            if (box.casts) for (const p of corners) { const a = on(p, right), b = on(p, up), c = on(p, to); x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); low = Math.min(low, c); high = Math.max(high, c) }
            for (const view of views) {
                const planes = sides(view, region, 0.01)
                for (const face of FACES) {
                    let list: P3[] = face.map((j) => corners[j]!)
                    for (const plane of planes) { if (list.length === 0) break; list = clip(list, plane) }
                    for (const p of list) { const a = on(p, right), b = on(p, up); sx0 = Math.min(sx0, a); sx1 = Math.max(sx1, a); sy0 = Math.min(sy0, b); sy1 = Math.max(sy1, b) }
                }
                // The eye can be in the box.
                const a = on(view.eye as P3, right), b = on(view.eye as P3, up)
                if (planes.length > 0 && inside(corners, view.eye)) { sx0 = Math.min(sx0, a); sx1 = Math.max(sx1, a); sy0 = Math.min(sy0, b); sy1 = Math.max(sy1, b) }
            }
        }
    }
    if (air > 0) for (const { eye, forward: f, right: r, up: u, lens, cx, cy } of views) for (const x of [region.x0, region.x0 + region.w / region.detail]) for (const y of [region.y0, region.y0 + region.h / region.detail]) for (const far of [0, air]) {
        const p = [0, 1, 2].map((j) => eye[j]! + (f[j]! + r[j]! * (x - cx) / lens - u[j]! * (y - cy) / lens) * far) as P3, a = on(p, right), b = on(p, up)
        sx0 = Math.min(sx0, a); sx1 = Math.max(sx1, a); sy0 = Math.min(sy0, b); sy1 = Math.max(sy1, b)
    }
    const pad = soft * 2
    x0 = Math.max(x0, sx0 - pad); x1 = Math.min(x1, sx1 + pad); y0 = Math.max(y0, sy0 - pad); y1 = Math.min(y1, sy1 + pad)
    if (!(x1 > x0) || !(y1 > y0)) return null
    // The size has steps, and the corner is on a texel, so that a shadow does not crawl when the camera moves.
    const wanted = Math.max(x1 - x0, y1 - y0) * 1.03, size = Math.pow(1.15, Math.ceil(Math.log(wanted) / Math.log(1.15))), side = Math.max(256, Math.min(MOST, Math.ceil(size / Math.max(soft, 1e-6) * 10 / 256) * 256)), texel = size / side
    return { right, up, to, x: Math.floor((x0 + x1 - size) / 2 / texel) * texel, y: Math.floor((y0 + y1 - size) / 2 / texel) * texel, size, side, low: low - (high - low) * 0.01 - 1e-3, high: high + (high - low) * 0.01 + 1e-3 }
}

function inside(corners: readonly P3[], eye: Vec3): boolean {
    const o = corners[0]!
    for (const k of [1, 2, 4]) {
        const c = corners[k]!, v = [c[0] - o[0], c[1] - o[1], c[2] - o[2]], l = v[0]! ** 2 + v[1]! ** 2 + v[2]! ** 2, t = v[0]! * (eye[0] - o[0]) + v[1]! * (eye[1] - o[1]) + v[2]! * (eye[2] - o[2])
        if (t < 0 || t > l) return false
    }
    return true
}

/** A place of the scene, as a place of a mesh. */
export function from(m: ArrayLike<number>, o: number, [x, y, z]: Vec3): Vec3 {
    const a = m[o]!, b = m[o + 1]!, c = m[o + 2]!, d = m[o + 4]!, e = m[o + 5]!, f = m[o + 6]!, g = m[o + 8]!, h = m[o + 9]!, i = m[o + 10]!, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, inv = 1 / (a * A + b * B + c * C || 1e-30), X = x - m[o + 3]!, Y = y - m[o + 7]!, Z = z - m[o + 11]!
    return [(A * X + (c * h - b * i) * Y + (b * f - c * e) * Z) * inv, (B * X + (a * i - c * g) * Y + (c * d - a * f) * Z) * inv, (C * X + (b * g - a * h) * Y + (a * e - b * d) * Z) * inv]
}
