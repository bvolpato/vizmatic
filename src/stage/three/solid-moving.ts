/**
 * What moves while the shutter is open, in the picture of a frame. At each moment of that time, the things are drawn where
 * they are, in the light of their place there, and each pixel of them is spread along its way to the next moment. So a
 * highlight stays where the light is, and a fast thing is a smear and not a row of copies.
 *
 * The picture has tiles. A tile has as many moments as the fastest thing that comes over it needs, and all that comes over
 * it is in each of them, so a slow thing hides a fast one, and shows it, as it does in a camera.
 */
import { liveWays, SLOW, STRIDE, turnsOf, undo, wayOf, ways, type Moment, type Motion } from './solid-blur'
import { give, rasterize, take, type Geometry, type Pool, type Side, type View } from './solid-geometry'
import { Shader, type Light, type Surface } from './solid-light'
import { copyOf, drawMany, radiusOf } from './solid-many'
import type { Shot } from './solid-picture'
import { drawClear, kindCount, kindOf, kindsAt, type Front } from './solid-screen'

/** The side of a tile in pixels, and how many rows of them are drawn at a time. */
const TILE = 32
const ROWS = 8
/** What goes less than this in a moment, in pixels, is drawn as still for it. */
const CALM = 2
/** The pixels that a clear thing goes from one time to the next. It has no smear, so it is at more places than the others. */
const CLEAR = 6

/** The picture of what is still in the scene, at the time of the frame. A camera that moves sees it from other places. */
export interface Ground { flat: Float32Array; z: Float32Array; id: Int32Array; W: number; g: Geometry; shader: Shader; corner: Float32Array | null; coarse: number; cw: number }

// ── How far things go over each tile ────────────────────────────────────────

/** For each tile, the pixels that what comes over it goes in all the time, of all things, and of what only the camera moves. */
function waysOver({ parts, x0, y0, w, h, detail, source, has }: Shot, motion: Motion, { g }: Ground): { all: Float32Array; camera: Float32Array; across: number; down: number } {
    const across = Math.ceil(w / TILE), down = Math.ceil(h / TILE), all = new Float32Array(across * down), camera = new Float32Array(across * down), { most, at } = motion, middle = at[most]!
    const mark = (into: Float32Array, left: number, top: number, right: number, bottom: number, far: number) => {
        for (let j = Math.max(0, Math.floor(top / TILE)), je = Math.min(down - 1, Math.floor(bottom / TILE)); j <= je; j++) for (let i = Math.max(0, Math.floor(left / TILE)), ie = Math.min(across - 1, Math.floor(right / TILE)); i <= ie; i++) if (into[j * across + i]! < far) into[j * across + i] = far
    }
    const pixel = (view: View, x: number, y: number, z: number, out: Float64Array): boolean => {
        const a = x - view.eye[0], b = y - view.eye[1], c = z - view.eye[2], d = a * view.forward[0] + b * view.forward[1] + c * view.forward[2]
        if (d <= view.near) return false
        out[0] = (view.cx + (a * view.right[0] + b * view.right[1] + c * view.right[2]) * view.lens / d - x0) * detail
        out[1] = (view.cy - (a * view.up[0] + b * view.up[1] + c * view.up[2]) * view.lens / d - y0) * detail
        return true
    }
    const p = new Float64Array(2), q = new Float64Array(2), here = new Float64Array(2), turn = new Float64Array(12)
    /** The pixels that a place that is still in the scene goes because the camera moves. Its place at the time of the frame is in `here`. */
    const way = (x: number, y: number, z: number): number => {
        if (!pixel(middle.view, x, y, z, here)) return 0
        return (pixel(at[0]!.view, x, y, z, p) ? Math.hypot(p[0]! - here[0]!, p[1]! - here[1]!) : 0) + (pixel(at[most * 2]!.view, x, y, z, q) ? Math.hypot(q[0]! - here[0]!, q[1]! - here[1]!) : 0)
    }
    parts.forEach((part, index) => {
        if (!has(index) || !motion.moves[index] || part.surface.clear) return
        const { many, mesh } = part, whole = copyOf(mesh)
        if (!motion.inScene[index]) {
            if (!many) return
            for (let i = 0, o = 0; i < many.count; i++, o += 12) {
                const size = radiusOf(many.m, o) * whole.r
                if (size === 0) continue
                const far = Math.max(1, way(many.m[o + 3]!, many.m[o + 7]!, many.m[o + 11]!)), r = far / 2 + 2 + size * middle.view.lens * detail / Math.max(middle.view.near, Math.hypot(many.m[o + 3]! - middle.view.eye[0], many.m[o + 7]! - middle.view.eye[1], many.m[o + 11]! - middle.view.eye[2])) * 1.2
                mark(camera, here[0]! - r, here[1]! - r, here[0]! + r, here[1]! + r, far)
            }
            return
        }
        // A part that moves in the scene can come over all of the box that it goes through.
        const from = many ? 0 : source.start[index]!, count = many ? many.count : mesh.p.length / 3, step = Math.max(1, Math.floor(count / 600))
        let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity, long = 0, behind = false
        for (let k = 0; k < count; k += step) {
            let known = false
            for (const one of at) {
                let x: number, y: number, z: number, size = 0
                const shape = one.live[index], m = one.m[index]!
                if (many) { const a = one.many[index]!.m, o = k * 12; x = a[o + 3]!; y = a[o + 7]!; z = a[o + 11]!; size = radiusOf(a, o) * whole.r * one.view.lens * detail / Math.max(one.view.near, Math.hypot(x - one.view.eye[0], y - one.view.eye[1], z - one.view.eye[2])) * 1.2; if (size === 0) continue } else {
                    if (shape) turn.set(m); else undo(part.m, 0, m, 0, turn)
                    const P = shape ? shape.p : source.x, o = shape ? k * 3 : (from + k) * 3, a = P[o]!, b = P[o + 1]!, c = P[o + 2]!
                    x = turn[0]! * a + turn[1]! * b + turn[2]! * c + turn[3]!; y = turn[4]! * a + turn[5]! * b + turn[6]! * c + turn[7]!; z = turn[8]! * a + turn[9]! * b + turn[10]! * c + turn[11]!
                }
                if (!pixel(one.view, x, y, z, p)) { behind = true; known = false; continue }
                left = Math.min(left, p[0]! - size); right = Math.max(right, p[0]! + size); top = Math.min(top, p[1]! - size); bottom = Math.max(bottom, p[1]! + size)
                if (known) long = Math.max(long, Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!))
                q[0] = p[0]!; q[1] = p[1]!; known = true
            }
        }
        const pad = Math.min(long, 4096) / 2 + 4 + (step > 1 ? Math.min(right - left, bottom - top, 4096) * 0.05 : 0)
        if (behind) mark(all, 0, 0, w, h, motion.need[index]!)
        else mark(all, left - pad, top - pad, right + pad, bottom + pad, motion.need[index]!)
    })
    if (motion.camera) {
        const known = new Float32Array(g.points).fill(-1), vertex = (k: number) => (known[k]! >= 0 ? known[k]! : (known[k] = way(g.x[k * 3]!, g.x[k * 3 + 1]!, g.x[k * 3 + 2]!)))
        for (let t = 0; t < g.triangles; t++) {
            const index = g.part[t]!
            if ((motion.inScene[index] && motion.moves[index]) || parts[index]!.surface.clear) continue
            const a = g.tri[t * 3]!, b = g.tri[t * 3 + 1]!, c = g.tri[t * 3 + 2]!, s = g.s
            const ax = (s[a * 4]! - x0) * detail, ay = (s[a * 4 + 1]! - y0) * detail, bx = (s[b * 4]! - x0) * detail, by = (s[b * 4 + 1]! - y0) * detail, cx = (s[c * 4]! - x0) * detail, cy = (s[c * 4 + 1]! - y0) * detail
            const left = Math.min(ax, bx, cx), right = Math.max(ax, bx, cx), top = Math.min(ay, by, cy), bottom = Math.max(ay, by, cy)
            if (right - left < TILE * 4 && bottom - top < TILE * 4) {
                const far = Math.max(1, vertex(a), vertex(b), vertex(c)), r = far / 2 + 2
                mark(camera, left - r, top - r, right + r, bottom + r, far)
                continue
            }
            // A large triangle has another way at each place.
            const inv = 1 / ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)), az = s[a * 4 + 2]!, bz = s[b * 4 + 2]!, cz = s[c * 4 + 2]!, X = g.x, half = TILE / 2
            if (!Number.isFinite(inv)) continue
            const slack = half * Math.abs(inv), du = slack * (Math.abs(cy - by) + Math.abs(cx - bx)), dv = slack * (Math.abs(ay - cy) + Math.abs(ax - cx)), dw = slack * (Math.abs(by - ay) + Math.abs(bx - ax))
            for (let y = Math.max(half / 2, top - half), ye = Math.min(h + half, bottom + half); y <= ye; y += half) for (let x = Math.max(half / 2, left - half), xe = Math.min(w + half, right + half); x <= xe; x += half) {
                let u = ((cx - bx) * (y - by) - (cy - by) * (x - bx)) * inv, v = ((ax - cx) * (y - cy) - (ay - cy) * (x - cx)) * inv
                if (u < -du || v < -dv || 1 - u - v < -dw) continue
                u = Math.max(0, Math.min(1, u)); v = Math.max(0, Math.min(1 - u, v))
                const ua = u * az, vb = v * bz, wc = (1 - u - v) * cz, sum = 1 / (ua + vb + wc), far = Math.max(1, way((X[a * 3]! * ua + X[b * 3]! * vb + X[c * 3]! * wc) * sum, (X[a * 3 + 1]! * ua + X[b * 3 + 1]! * vb + X[c * 3 + 1]! * wc) * sum, (X[a * 3 + 2]! * ua + X[b * 3 + 2]! * vb + X[c * 3 + 2]! * wc) * sum)), r = far / 2 + half
                mark(camera, x - r, y - r, x + r, y + r, far)
            }
        }
        for (let k = 0; k < all.length; k++) if (camera[k]! > all[k]!) all[k] = camera[k]!
    }
    return { all, camera, across, down }
}

// ── A band of the picture at a moment ───────────────────────────────────────

/** The light of what moves at a moment, and how far each pixel of it goes. The middle of a thing has the mean of the light along its way. */
interface Moved { tint: Float32Array; way: Float32Array; near: Float32Array; place: Int32Array; mean: Float32Array }
/** What is behind, for each sample of a pixel: one over its distance. A band begins at a pixel of it. `near` has the nearest for each pixel of a band. */
interface Still { z: Float32Array; W: number; smooth: number; x: number; y: number; near: Float32Array }
/** A part of the picture, with what is near it. The part itself goes from `left` and `top` to `right` and `bottom`. */
interface Part { x: number; y: number; w: number; h: number; left: number; top: number; right: number; bottom: number }
/**
 * What comes over each pixel of a part of the picture: `patch` is what is nearer than the thing at the pixel, what is as
 * far, and what is farther, four numbers each, and `by` one over the distance of the nearest of that.
 */
interface Band extends Part { patch: Float32Array; by: Float32Array }
/** The picture of what is still, at a moment when it is behind what moves. */
interface Back { id: Int32Array; shader: Shader }

function stillOf(pool: Pool, z: Float32Array, W: number, smooth: number, x: number, y: number, w: number, h: number): Still {
    const near = pool.float('still near', w * h)
    for (let p = 0, py = 0; py < h; py++) for (let px = 0; px < w; px++, p++) {
        let most = 0
        for (let j = 0, o = (py + y) * smooth * W + (px + x) * smooth; j < smooth; j++, o += W) for (let i = 0; i < smooth; i++) if (z[o + i]! > most) most = z[o + i]!
        near[p] = most
    }
    return { z, W, smooth, x, y, near }
}

/** How much of a pixel shows a thing at a distance, in front of what is still. */
function seenPart(still: Still | null, x: number, y: number, inv: number): number {
    if (!still) return 1
    const { z, W, smooth } = still
    let free = 0
    for (let j = 0, o = (y + still.y) * smooth * W + (x + still.x) * smooth; j < smooth; j++, o += W) for (let i = 0; i < smooth; i++) if (z[o + i]! <= inv) free++
    return free / (smooth * smooth)
}

/** Spread the light of a pixel along its way, over what is behind it. */
function smear(to: Band, of: Moved, still: Still | null, x: number, y: number, vx: number, vy: number, r: number, g: number, b: number, a: number, inv: number): void {
    const ax = vx < 0 ? -vx : vx, ay = vy < 0 ? -vy : vy, long = ax > ay ? ax : ay
    if (long <= 1) { put(to, of, still, x, y, 1, r, g, b, a, inv); return }
    const half = long / 2, steps = Math.ceil(half - 0.5), full = 1 / long, ends = (half - steps + 0.5) * full, flat = ax >= ay, slope = flat ? vy / vx : vx / vy
    for (let i = -steps, across = -steps * slope; i <= steps; i++, across += slope) {
        // How much of a line of that length is over this pixel.
        const share = i === -steps || i === steps ? ends : full, low = Math.floor(across), next = share * (across - low)
        if (flat) {
            put(to, of, still, x + i, y + low, share - next, r, g, b, a, inv)
            if (next > 0.001) put(to, of, still, x + i, y + low + 1, next, r, g, b, a, inv)
        } else {
            put(to, of, still, x + low, y + i, share - next, r, g, b, a, inv)
            if (next > 0.001) put(to, of, still, x + low + 1, y + i, next, r, g, b, a, inv)
        }
    }
}
function put(to: Band, of: Moved, still: Still | null, x: number, y: number, k: number, r: number, g: number, b: number, a: number, inv: number): void {
    if (x < 0 || y < 0 || x >= to.w || y >= to.h) return
    const p = y * to.w + x, near = of.near[p]!
    // A thing that has a pixel for the whole moment hides what is behind it, and what it is itself is known there.
    if (inv < near * 1.02 && of.place[p]! > 0) return
    if (still !== null && inv < still.near[p]!) {
        k *= seenPart(still, x, y, inv)
        if (k === 0) return
    }
    const o = p * 12 + (inv > near * 1.02 ? 0 : inv > near * 0.98 ? 4 : 8), n = to.patch
    n[o]! += r * k; n[o + 1]! += g * k; n[o + 2]! += b * k; n[o + 3]! += a * k
    if (inv > to.by[p]!) to.by[p] = inv
}

const STEP = 8
/** The tiles of a moment that have more in them than one slow change of light: a side of a thing, an edge, a pattern, a step to another thing. */
function roughTiles(pool: Pool, { tint, near, way }: Moved, w: number, h: number): Int32Array {
    const across = Math.ceil(w / STEP), size = across * Math.ceil(h / STEP), out = pool.int('moving rough', size).fill(0, 0, size)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const p = y * w + x, o = p * 4
        if (tint[o + 3]! >= 0.999) {
            const r = x + 1 < w ? p + 1 : p, d = y + 1 < h ? p + w : p, right = r * 4, down = d * 4
            const change = Math.abs(tint[o]! - tint[right]!) + Math.abs(tint[o + 1]! - tint[right + 1]!) + Math.abs(tint[o + 2]! - tint[right + 2]!) + Math.abs(tint[o]! - tint[down]!) + Math.abs(tint[o + 1]! - tint[down + 1]!) + Math.abs(tint[o + 2]! - tint[down + 2]!)
            if (change <= (tint[o]! + tint[o + 1]! + tint[o + 2]!) * 0.1 + 0.004 && Math.abs(near[p]! - near[r]!) + Math.abs(near[p]! - near[d]!) <= near[p]! * 0.008 && Math.abs(way[p * 2]! - way[r * 2]!) + Math.abs(way[p * 2 + 1]! - way[r * 2 + 1]!) + Math.abs(way[p * 2]! - way[d * 2]!) + Math.abs(way[p * 2 + 1]! - way[d * 2 + 1]!) <= 1) continue
        }
        out[(y >> 3) * across + (x >> 3)] = 1
        x |= STEP - 1
    }
    return out
}

function roughAt(rough: Int32Array, across: number, w: number, h: number, x: number, y: number): boolean {
    const px = Math.round(x), py = Math.round(y)
    return px < 0 || py < 0 || px >= w || py >= h || rough[(py >> 3) * across + (px >> 3)] === 1
}

const mean = new Float64Array(3)
/**
 * Where a pixel is in its thing: 1 for one that has the thing along its way, and 2 for one that has it two times as far.
 * It is -1 for one that has another thing on its way too, as where one blade is over another, and 0 next to a gap.
 * `mean` gets the mean of the light along the way. A thing goes one way, and one over its distance changes evenly, so what
 * goes another way, or is at another distance at once, is another thing. What is off the picture goes on there.
 */
function inside({ tint, way, near }: Moved, rough: Int32Array, rw: number, rh: number, rx: number, ry: number, w: number, h: number, x: number, y: number, gap: number): -1 | 0 | 1 | 2 {
    const p = y * rw + x, o = p * 4, vx = way[p * 2]!, vy = way[p * 2 + 1]!, long = Math.max(Math.abs(vx), Math.abs(vy)), other = (Math.abs(vx) + Math.abs(vy)) * 0.5 + 0.5, across = Math.ceil(rw / STEP)
    // A thin bright line on the way needs each pixel of it. Where the light changes slowly, a few are enough.
    const few = Math.max(1, Math.ceil(long / 12)), each = Math.max(1, Math.ceil(long / 2 / gap)), own = rough[(y >> 3) * across + (x >> 3)] === 1
    let count = 0, r = 0, g = 0, b = 0, both = false, place: 1 | 2 = 2
    for (let side = -0.5; side <= 0.5; side += 1) {
        let inner = own, outer = false
        for (let i = 1; i <= few && !inner; i++) inner = roughAt(rough, across, rw, rh, x + vx * side * i / few, y + vy * side * i / few)
        for (let i = 0; i <= few && !outer; i++) outer = roughAt(rough, across, rw, rh, x + vx * side * (1 + i / few), y + vy * side * (1 + i / few))
        const half = inner ? each : few, sx = vx * side / half, sy = vy * side / half, jump = near[p]! * (0.008 + 0.0008 * long / half)
        // The place itself and the end of the way count half.
        r += tint[o]! * 0.5 / half; g += tint[o + 1]! * 0.5 / half; b += tint[o + 2]! * 0.5 / half; count += 0.5 / half
        let last = near[p]!, slope = Infinity, ends = false
        if (inner) { const px = Math.round(x - sx), py = Math.round(y - sy); if (px >= 0 && py >= 0 && px < rw && py < rh) slope = last - near[py * rw + px]! }
        for (let i = 1; i <= half; i++) {
            const px = Math.round(x + sx * i), py = Math.round(y + sy * i)
            if (px < 0 || py < 0 || px >= rw || py >= rh) {
                if (px + rx < 0 || py + ry < 0 || px + rx >= w || py + ry >= h) { ends = true; break }
                return 0
            }
            const q = py * rw + px, n = q * 4
            if (inner) {
                const part = tint[n + 3]!, here = near[q]!, step = here - last
                if (part < 0.5) return 0
                if (part < 0.999 || Math.abs(way[q * 2]! - vx) + Math.abs(way[q * 2 + 1]! - vy) > other || (Math.abs(step) > jump && !(Math.abs(step - slope) < jump))) both = true
                slope = step
                last = here
            }
            const k = (i === half ? 0.5 : 1) / half
            r += tint[n]! * k; g += tint[n + 1]! * k; b += tint[n + 2]! * k; count += k
        }
        if (ends || !outer || place === 1) continue
        const steps = Math.ceil(long / 4)
        slope *= 2 / gap
        for (let i = 1; i <= steps; i++) {
            const f = Math.min(2, 1 + i * 4 / long), px = Math.round(x + vx * side * f), py = Math.round(y + vy * side * f)
            if (px < 0 || py < 0 || px >= rw || py >= rh) {
                if (!(px + rx < 0 || py + ry < 0 || px + rx >= w || py + ry >= h)) place = 1
                break
            }
            const q = py * rw + px, here = near[q]!, step = here - last
            if (tint[q * 4 + 3]! < 0.999 || Math.abs(way[q * 2]! - vx) + Math.abs(way[q * 2 + 1]! - vy) > other || (Math.abs(step) > jump * 2 && !(Math.abs(step - slope) < jump * 2))) { place = 1; break }
            slope = step
            last = here
        }
    }
    if (both) return -1
    mean[0] = r / count; mean[1] = g / count; mean[2] = b / count
    return place
}

// ── What is still, for a camera that moves ──────────────────────────────────

/** The light of what is still in the scene, as the picture of it has it, for a camera that has moved. */
class Seen {
    constructor(private readonly of: Ground, private readonly shot: Shot, private readonly view: View, private readonly at: View, private readonly smooth: number) {}
    /** The light of a part at a place of the picture of a moment. False where the picture at the time of the frame does not show it. */
    get(index: number, px: number, py: number, inv: number, into: Float32Array): boolean {
        const { view: v, at: c, shot, of, smooth } = this, d = 1 / inv, sx = (px - v.cx) / v.lens, sy = (py - v.cy) / v.lens
        const x = v.eye[0] + (v.forward[0] + v.right[0] * sx - v.up[0] * sy) * d - c.eye[0], y = v.eye[1] + (v.forward[1] + v.right[1] * sx - v.up[1] * sy) * d - c.eye[1], z = v.eye[2] + (v.forward[2] + v.right[2] * sx - v.up[2] * sy) * d - c.eye[2]
        const far = x * c.forward[0] + y * c.forward[1] + z * c.forward[2]
        if (far <= c.near) return false
        const k = c.lens / far, qx = (c.cx + (x * c.right[0] + y * c.right[1] + z * c.right[2]) * k - shot.x0) * shot.detail - 0.5, qy = (c.cy - (x * c.up[0] + y * c.up[1] + z * c.up[2]) * k - shot.y0) * shot.detail - 0.5
        const i = Math.floor(qx), j = Math.floor(qy), { w, h } = shot
        if (i < 0 || j < 0 || i + 1 >= w || j + 1 >= h) return false
        const fx = qx - i, fy = qy - j, { flat, id, z: Z, W, g } = of, o = j * w + i
        for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) {
            const s = (j + b) * smooth * W + (i + a) * smooth, t = id[s]!
            if (t < 0 || g.part[t] !== index || flat[(o + b * w + a) * 4 + 3]! < 0.999 || Math.abs(Z[s]! * far - 1) > 0.04) return false
        }
        const A = (1 - fx) * (1 - fy), B = fx * (1 - fy), C = (1 - fx) * fy, D = fx * fy, p = o * 4, q = p + w * 4
        for (let n = 0; n < 4; n++) into[n] = flat[p + n]! * A + flat[p + 4 + n]! * B + flat[q + n]! * C + flat[q + 4 + n]! * D
        return true
    }
}

// ── All of it ───────────────────────────────────────────────────────────────

/** What is the same for all moments of a frame. */
interface Frame { shot: Shot; motion: Motion; pool: Pool; ground: Ground; mats: readonly Surface[]; things: Geometry; mover: readonly boolean[]; sum: Float32Array; front: Front; depth: boolean; across: number; down: number }
/** A moment of some of the tiles. What is near one of them comes over it, so it is drawn too. */
interface Pass { n: number; j: number; active: Uint8Array; near: Uint8Array; samples: number; before: Moment; middle: Moment; after: Moment; turns: Float64Array; seen: Seen | null }

/** What moves, over the picture of what is still. It takes the place of the light in `ground`. */
export function drawMoving(shot: Shot, pool: Pool, side: Side | null, light: Light, mats: readonly Surface[], ground: Ground, depth: boolean): Front {
    const { parts, x0, y0, w, h, detail, smooth, has } = shot, motion = shot.motion!, { most, at, camera } = motion, size = w * h, { flat } = ground
    const front: Front = { sum: pool.float('moving part', depth ? size : 1).fill(0, 0, depth ? size : 1), near: pool.float('moving near', depth ? size : 1).fill(0, 0, depth ? size : 1), clear: null }
    const mover = parts.map((_, index) => has(index) && motion.moves[index]! && motion.inScene[index]!), drawn = parts.map((_, index) => has(index) && !mats[index]!.clear && (mover[index] || camera)), sum = pool.float('moving', size * 4).fill(0, 0, size * 4)
    const over = waysOver(shot, motion, ground), { across, down } = over, levelOf = (far: number) => { let n = 1; while (n < most && far > n * STRIDE) n *= 2; return n }
    const level = Int32Array.from(over.all, (far) => (far > 0 ? levelOf(far) : 0)), things = take(), frame: Frame = { shot, motion, pool, ground, mats, things, mover, sum, front, depth, across, down }
    for (let n = 1; n <= most; n *= 2) {
        let far = 0, pan = 0
        const active = new Uint8Array(across * down), near = new Uint8Array(across * down)
        level.forEach((value, k) => { if (value === n) { active[k] = 1; far = Math.max(far, over.all[k]!); pan = Math.max(pan, over.camera[k]!) } })
        if (far === 0) continue
        const margin = Math.min(192, Math.ceil(far / n / 2) + 2), reach = Math.ceil(margin / TILE), few = n < 4, samples = few ? smooth : Math.min(2, smooth)
        for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) if (active[j * across + i]) for (let b = Math.max(0, j - reach); b <= Math.min(down - 1, j + reach); b++) near.fill(1, b * across + Math.max(0, i - reach), b * across + Math.min(across - 1, i + reach) + 1)
        // A picture of what is still that goes a short way in a moment is behind what moves, and hides it.
        const calm = camera && pan / n <= CALM
        for (let j = 0; j < n; j++) {
            const middle = at[(j * 2 + 1) * most / n]!, before = at[j * 2 * most / n]!, after = at[(j + 1) * 2 * most / n]!, g = things
            listAt(g, shot, middle, side, drawn)
            for (let index = 0; index < parts.length; index++) if (middle.live[index] && g.start[index] !== undefined) liveWays(g, g.start[index]!, parts[index]!.mesh.p.length / 3, before.m[index]!, before.live[index]!.p, after.m[index]!, after.live[index]!.p, before.view, after.view)
            parts.forEach((part, index) => {
                if (!drawn[index] || !part.many) return
                const a = middle.many[index]!.m, b = before.many[index]!.m, c = after.many[index]!.m
                drawMany(g, { ...part, many: middle.many[index]! }, index, middle.view, { x0, y0, k: detail, W: w, H: h, z: null, id: null, hidden: null }, [], (i, from, to) => ways(g, from, to, a, i * 12, b, c, before.view, after.view))
            })
            const pass: Pass = { n, j, active, near, samples, before, middle, after, turns: turnsOf(middle, before, after), seen: camera ? new Seen(ground, shot, middle.view, shot.view, smooth) : null }
            // With few moments, they are all at the middle of a pixel. With many, each has its place in it.
            const jx = few ? 0 : (spiral(j, 2) - 0.5) / detail, jy = few ? 0 : (spiral(j, 3) - 0.5) / detail
            for (let row = 0; row < down; row += ROWS) {
                // The part of the picture that has a tile in these rows, and what is near it.
                let left = across, right = -1, top = down, bottom = -1
                for (let b = row; b < Math.min(down, row + ROWS); b++) for (let i = 0; i < across; i++) if (active[b * across + i]) { left = Math.min(left, i); right = Math.max(right, i); top = Math.min(top, b); bottom = Math.max(bottom, b) }
                if (right < 0) continue
                const rx = Math.max(0, left * TILE - margin), ry = Math.max(0, top * TILE - margin), rw = Math.min(w, (right + 1) * TILE + margin) - rx, rh = Math.min(h, (bottom + 1) * TILE + margin) - ry
                const part: Part = { x: rx, y: ry, w: rw, h: rh, left: left * TILE - rx, top: top * TILE - ry, right: Math.min(rw, (right + 1) * TILE - rx), bottom: Math.min(rh, (bottom + 1) * TILE - ry) }
                drawPart(frame, pass, part, light, calm, x0 + rx / detail + jx, y0 + ry / detail + jy)
            }
        }
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (level[(y >> 5) * across + (x >> 5)] === 0) { x += TILE - 1 - (x & (TILE - 1)); continue }
        const q = (y * w + x) * 4
        for (let c = 0; c < 4; c++) flat[q + c] = sum[q + c]!
    }
    front.clear = clearMoving(frame, side, light)
    give(things)
    return front
}

/** A part of the picture at a moment, for which the place 0, 0 of the stage is at `ox` and `oy`. */
function drawPart(frame: Frame, pass: Pass, part: Part, light: Light, calm: boolean, ox: number, oy: number): void {
    const { shot: { x0, y0, detail, smooth }, motion: { camera }, pool, ground, mats, mover, things: g } = frame, { samples, middle } = pass, { x: rx, y: ry, w, h } = part, all = w * h, W = w * samples, H = h * samples
    const z = pool.float('moving depth', W * H).fill(0, 0, W * H), id = pool.int('moving id', W * H).fill(-1, 0, W * H), left = x0 + rx / detail, top = y0 + ry / detail
    let still: Still | null = camera ? null : stillOf(pool, ground.z, ground.W, smooth, rx, ry, w, h), back: Back | null = null
    if (calm) {
        const BW = w * smooth, BH = h * smooth, far = pool.float('calm depth', BW * BH).fill(0, 0, BW * BH), ids = pool.int('calm id', BW * BH).fill(-1, 0, BW * BH)
        for (let t = 0; t < g.triangles; t++) if (!mover[g.part[t]!]) rasterize(g, t, left, top, detail * smooth, BW, BH, far, ids)
        still = stillOf(pool, far, BW, smooth, 0, 0, w, h)
        back = { id: ids, shader: new Shader(g, middle.view, mats, light, left, top, 1 / detail) }
        back.shader.mirror = ground.shader.mirror
    }
    let some = 0
    for (let t = 0; t < g.triangles; t++) if (!calm || mover[g.part[t]!]) { some++; rasterize(g, t, ox, oy, detail * samples, W, H, z, id) }
    const of: Moved = { tint: pool.float('moved tint', all * 4).fill(0, 0, all * 4), way: pool.float('moved way', all * 2), near: pool.float('moved near', all).fill(0, 0, all), place: pool.int('moved place', all).fill(0, 0, all), mean: pool.float('moved mean', all * 3) }
    const to: Band = { ...part, patch: pool.float('patch', all * 12).fill(0, 0, all * 12), by: pool.float('patch by', all).fill(0, 0, all) }
    if (some > 0) {
        const shader = new Shader(g, middle.view, mats, light, ox, oy, 1 / detail)
        shader.mirror = ground.shader.mirror
        lightAll(frame, pass, to, of, shader, id, ox, oy)
        insideAll(frame, pass, to, of, roughTiles(pool, of, w, h))
        smearAll(to, of, still)
    }
    compose(frame, pass, to, of, still, back)
}

/** The corners of a pixel of a part of the picture, at the time of the frame. */
function openAt({ ground: { corner, coarse, cw } }: Frame, { x: rx, y: ry }: Part, x: number, y: number): number {
    return corner ? corner[(((y + ry) / coarse) | 0) * cw + (((x + rx) / coarse) | 0)]! : 1
}

/** The light of each pixel of what moves, and how far it goes. */
function lightAll(frame: Frame, { n, j, near, samples, before, middle, after, turns, seen }: Pass, part: Part, of: Moved, shader: Shader, id: Int32Array, ox: number, oy: number): void {
    const { shot: { parts, detail, exposure }, motion, pool, mover, across, things: g } = frame, { x: rx, y: ry, w, h } = part, W = w * samples, whole = samples * samples, out = new Float32Array(8), way = new Float64Array(2)
    // With many moments, the four pixels of a square have one light.
    const share = n >= 8, hw = (w >> 1) + 1, tags = share ? hw * ((h >> 1) + 1) : 1, tag = pool.int('tag', tags).fill(-1, 0, tags), known = pool.float('tag tint', tags * 4), at = Math.min(motion.most - 1, ((j * 2 + 1) * motion.most / n) >> 1), { tint } = of
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (near[((y + ry) >> 5) * across + ((x + rx) >> 5)] === 0) { x += TILE - 1 - ((x + rx) & (TILE - 1)); continue }
        const kinds = kindsAt(id, W, x, y, samples), p = y * w + x, px = ox + (x + 0.5) / detail, py = oy + (y + 0.5) / detail
        let best = 0, shared = 0
        for (let k = 0; k < kinds; k++) {
            const t = kindOf[k]!, index = g.part[t]!, inv = depthAt(g, t, px, py), q = share ? (y >> 1) * hw + (x >> 1) : 0, moves = mover[index]!
            if (!moves && seen!.get(index, px, py, inv, out)) { /* the picture has it */ } else if (share && tag[q] === t) { for (let c = 0; c < 4; c++) out[c] = known[q * 4 + c]! } else {
                const fade = moves ? Math.max(0, 1 - motion.far[index]! / SLOW) : 1
                shader.open[0] = fade > 0 ? 1 + (openAt(frame, part, x, y) - 1) * fade : 1
                shader.turn = ((x + j) & 3) * 4 + (y & 3)
                shader.moment = moves ? at : -1
                shader.at(t, x, y, false, out)
                // A very bright edge that is thinner than a pixel comes and goes along it, and a smear shows that. So its light has a limit, which comes with the speed.
                const peak = Math.max(out[0]!, out[1]!, out[2]!) * exposure
                if (peak > 1.5 && moves) { const limit = (1.5 + (peak - 1.5) / (1 + (peak - 1.5) * 0.6)) / peak, c = 1 + (limit - 1) * (1 - fade); out[0]! *= c; out[1]! *= c; out[2]! *= c }
                if (share) { tag[q] = t; for (let c = 0; c < 4; c++) known[q * 4 + c] = out[c]! }
            }
            // As for a thing at rest, a very bright part of a pixel counts less.
            const a = out[3]! * kindCount[k]! / whole, weight = kinds > 1 ? a / (1 + Math.max(out[0]!, out[1]!, out[2]!) * exposure) : a
            for (let c = 0; c < 3; c++) tint[p * 4 + c]! += out[c]! * weight
            tint[p * 4 + 3]! += a
            shared += weight
            if (kindCount[k]! <= best) continue
            // The pixel goes the way of the thing that it has most of.
            best = kindCount[k]!
            of.near[p] = inv
            if (parts[index]!.many || middle.live[index]) wayAt(g, t, px, py, way)
            else wayOf(turns, index, middle.view, before.view, after.view, px, py, inv, way)
            of.way[p * 2] = way[0]! * detail; of.way[p * 2 + 1] = way[1]! * detail
        }
        if (kinds > 1 && shared > 0) { const k = tint[p * 4 + 3]! / shared; for (let c = 0; c < 3; c++) tint[p * 4 + c]! *= k }
    }
}

/** Where each pixel is in its thing. */
function insideAll({ shot }: Frame, { n }: Pass, { x: rx, y: ry, w, h }: Part, of: Moved, rough: Int32Array): void {
    // Many moments have each pixel of the way between them.
    const { tint, place, mean: means } = of, gap = n >= 8 ? 2 : 1
    for (let p = 0, y = 0; y < h; y++) for (let x = 0; x < w; x++, p++) {
        if (tint[p * 4 + 3]! < 0.999) continue
        const found = place[p] = inside(of, rough, w, h, rx, ry, shot.w, shot.h, x, y, gap)
        if (found > 0) for (let c = 0; c < 3; c++) means[p * 3 + c] = mean[c]!
    }
}

/** Near the side of a thing, a pixel spreads along its way, and covers a part of what is around. */
function smearAll(to: Band, of: Moved, still: Still | null): void {
    const { tint, place, way, near } = of, { w, h } = to
    for (let p = 0, y = 0; y < h; y++) for (let x = 0; x < w; x++, p++) {
        const o = p * 4, a = tint[o + 3]!
        if (a > 0 && place[p]! < 2) smear(to, of, still, x, y, way[p * 2]!, way[p * 2 + 1]!, tint[o]!, tint[o + 1]!, tint[o + 2]!, a, near[p]!)
    }
}

/** Put a part of the picture at a moment together, and add it to the picture of the frame. */
function compose(frame: Frame, { n, active, seen }: Pass, to: Band, of: Moved, still: Still | null, back: Back | null): void {
    const { shot: { x0, y0, w: W, detail, smooth }, motion: { camera }, ground: { flat }, sum, front, depth, across, things: g } = frame, { x: rx, y: ry, w, h, patch } = to, { tint, near } = of, out = new Float32Array(8), slots = new Float32Array(4)
    for (let y = Math.max(0, to.top); y < to.bottom; y++) for (let x = Math.max(0, to.left); x < to.right; x++) {
        if (active[((y + ry) >> 5) * across + ((x + rx) >> 5)] === 0) { x += TILE - 1 - ((x + rx) & (TILE - 1)); continue }
        const p = y * w + x, o = p * 4, s = (y + ry) * W + x + rx, q = s * 4, own = tint[o + 3]!, place = of.place[p]!
        // What is behind all that moves.
        let r = 0, gr = 0, b = 0, a = 0
        if (!camera) { r = flat[q]!; gr = flat[q + 1]!; b = flat[q + 2]!; a = flat[q + 3]! } else if (back) {
            const kinds = kindsAt(back.id, w * smooth, x, y, smooth), px = x0 + (x + rx + 0.5) / detail, py = y0 + (y + ry + 0.5) / detail
            for (let k = 0; k < kinds; k++) {
                const t = kindOf[k]!, weight = kindCount[k]! / (smooth * smooth)
                if (!seen!.get(g.part[t]!, px, py, depthAt(g, t, px, py), out)) {
                    back.shader.open[0] = openAt(frame, to, x, y); back.shader.turn = (x & 3) * 4 + (y & 3)
                    back.shader.at(t, x, y, false, out)
                    for (let c = 0; c < 3; c++) out[c]! *= out[3]!
                }
                r += out[0]! * weight; gr += out[1]! * weight; b += out[2]! * weight; a += out[3]! * weight
            }
        }
        const comes = patch[p * 12 + 3]! + patch[p * 12 + 7]! + patch[p * 12 + 11]!
        if (own > 0 || comes > 0) {
            const part = place > 0 ? seenPart(still, x, y, near[p]!) : 0
            // A pixel in the middle of a thing has it, and over it what is nearer and comes for a part of the moment.
            if (part > 0) { const m = of.mean, f = 1 - part; r = m[p * 3]! * part + r * f; gr = m[p * 3 + 1]! * part + gr * f; b = m[p * 3 + 2]! * part + b * f; a = part + a * f } else if (own > 0.999 && comes < 0.99 && place <= 0) {
                // At the side of a thing, what it hides now comes into view in this moment. The nearest place beside it says what that is.
                if (behind(of, still, w, h, x, y, slots)) { r = slots[0]!; gr = slots[1]!; b = slots[2]!; a = 1 } else if (place < 0) {
                    // Where there is none, and no gap, it is the thing itself.
                    const k = seenPart(still, x, y, near[p]!), f = 1 - k
                    r = tint[o]! * k + r * f; gr = tint[o + 1]! * k + gr * f; b = tint[o + 2]! * k + b * f; a = k + a * f
                }
            }
            // What is nearer has its share of the moment, and what is farther what is left.
            let free = 1, nr = 0, ng = 0, nb = 0
            for (let c = p * 12, end = c + 12; c < end && free > 0; c += 4) {
                const share = patch[c + 3]!
                if (share === 0) continue
                const k = share > free ? free / share : 1
                nr += patch[c]! * k; ng += patch[c + 1]! * k; nb += patch[c + 2]! * k
                free -= share * k
            }
            if (free < 1e-6) free = 0
            r = nr + r * free; gr = ng + gr * free; b = nb + b * free; a = 1 - free + a * free
            if (depth) { front.sum[s]! += (1 - free + part * free) / n; const inv = Math.max(own > 0 ? near[p]! : 0, to.by[p]!); if (inv > front.near[s]!) front.near[s] = inv }
        }
        sum[q]! += r / n; sum[q + 1]! += gr / n; sum[q + 2]! += b / n; sum[q + 3]! += a / n
    }
}

/** The list of the parts at a moment, as they are seen from the camera then. */
function listAt(g: Geometry, { parts, source, motion }: Shot, moment: Moment, side: Side | null, drawn: readonly boolean[]): void {
    g.blurs = true
    const turn = new Float64Array(12)
    g.fillFrom(source, parts.map((part, index) => ({ ...part, m: moment.m[index]! })), moment.view, side, (index) => { if (!motion!.inScene[index]) return null; undo(parts[index]!.m, 0, moment.m[index]!, 0, turn); return turn }, (index) => moment.live[index]!, (index) => drawn[index]!)
}

/** The light of what is behind the thing at a pixel: that of the nearest place along its way that is farther. */
function behind({ tint, way, near }: Moved, still: Still | null, w: number, h: number, x: number, y: number, out: Float32Array): boolean {
    const p = y * w + x, vx = way[p * 2]!, vy = way[p * 2 + 1]!, steps = Math.max(2, Math.min(12, Math.ceil(Math.max(Math.abs(vx), Math.abs(vy)) / 3)))
    for (let i = 1; i <= steps; i++) for (let side = -1; side <= 1; side += 2) {
        const px = Math.round(x + vx * side * i / steps * 0.75), py = Math.round(y + vy * side * i / steps * 0.75)
        if (px < 0 || py < 0 || px >= w || py >= h) continue
        const q = py * w + px
        // Next to a gap, what is still comes into view.
        if (tint[q * 4 + 3]! < 0.5) return false
        if (tint[q * 4 + 3]! < 0.999 || near[q]! > near[p]! * 0.98) continue
        // What is still can be nearer than that.
        if (still && seenPart(still, x, y, near[q]!) < 0.5) return false
        out[0] = tint[q * 4]!; out[1] = tint[q * 4 + 1]!; out[2] = tint[q * 4 + 2]!
        return true
    }
    return false
}

/** Clear things that move, with what is in front of them at each time: a layer over the picture. Null when there are none. */
function clearMoving(frame: Frame, side: Side | null, light: Light): Float32Array | null {
    const { shot, motion, pool, ground, mats, mover, things: g } = frame, { parts, x0, y0, w, h, detail, time, has } = shot, { most, at, camera } = motion
    const clear = parts.map((_, index) => has(index) && motion.moves[index]! && mats[index]!.clear !== undefined), solid = parts.map((_, index) => has(index) && !mats[index]!.clear && (camera || mover[index]!)), drawn = clear.map((is, index) => is || solid[index]!)
    if (!clear.some(Boolean)) return null
    const far = Math.max(...motion.far.filter((_, index) => clear[index])), sum = pool.float('clear', w * h * 4).fill(0, 0, w * h * 4), out = new Float32Array(8)
    let step = most * 2
    while (step > 1 && far * step > most * 2 * CLEAR) step /= 2
    const count = most * 2 / step, smooth = count < 8 ? Math.min(2, shot.smooth) : 1
    for (let k = 0; k <= count; k++) {
        // The first and the last time have half of the weight.
        const moment = at[k * step]!, weight = (k === 0 || k === count ? 0.5 : 1) / count, list: number[] = []
        listAt(g, shot, moment, side, drawn)
        parts.forEach((part, index) => { if (drawn[index] && part.many) drawMany(g, { ...part, many: moment.many[index]! }, index, moment.view, { x0, y0, k: detail, W: w, H: h, z: null, id: null, hidden: null }, []) })
        let left = w, right = 0, top = h, bottom = 0
        for (let t = 0; t < g.triangles; t++) {
            if (!clear[g.part[t]!]) continue
            list.push(t)
            for (let j = 0; j < 3; j++) { const o = g.tri[t * 3 + j]! * 4, x = (g.s[o]! - x0) * detail, y = (g.s[o + 1]! - y0) * detail; left = Math.min(left, x - 1); right = Math.max(right, x + 2); top = Math.min(top, y - 1); bottom = Math.max(bottom, y + 2) }
        }
        left = Math.max(0, Math.floor(left)); top = Math.max(0, Math.floor(top)); right = Math.min(w, Math.ceil(right)); bottom = Math.min(h, Math.ceil(bottom))
        const bw = right - left, bh = bottom - top, W = bw * smooth, H = bh * smooth
        if (bw <= 0 || bh <= 0) continue
        const layer = pool.float('clear moment', bw * bh * 4).fill(0, 0, bw * bh * 4), z = pool.float('clear depth', W * H).fill(0, 0, W * H), id = pool.int('clear id', W * H)
        if (!camera) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) z[y * W + x] = ground.z[(top * shot.smooth + (y * shot.smooth / smooth | 0)) * ground.W + left * shot.smooth + (x * shot.smooth / smooth | 0)]!
        // With many times, each has its place in a pixel.
        const px = x0 + left / detail + (smooth > 1 ? 0 : (spiral(k, 2) - 0.5) / detail), py = y0 + top / detail + (smooth > 1 ? 0 : (spiral(k, 3) - 0.5) / detail)
        for (let t = 0; t < g.triangles; t++) if (solid[g.part[t]!]) rasterize(g, t, px, py, detail * smooth, W, H, z, id)
        drawClear(g, list, px, py, detail, smooth, bw, bh, W, z, mats, new Shader(g, moment.view, mats, light, px, py, 1 / detail), time, layer, out, null)
        for (let y = 0; y < bh; y++) for (let o = y * bw * 4, q = ((y + top) * w + left) * 4, end = o + bw * 4; o < end; o++, q++) sum[q]! += layer[o]! * weight
    }
    return sum
}

/** Places in a pixel that are far from each other, one after the other. */
function spiral(n: number, base: number): number {
    let f = 1, r = 0
    for (let i = n + 1; i > 0; i = Math.floor(i / base)) { f /= base; r += f * (i % base) }
    return r
}

/** One over the distance of a triangle at a place of the picture. */
function depthAt(g: Geometry, t: number, px: number, py: number): number {
    const a = g.tri[t * 3]! * 4, b = g.tri[t * 3 + 1]! * 4, c = g.tri[t * 3 + 2]! * 4, s = g.s, ax = s[a]!, ay = s[a + 1]!, bx = s[b]!, by = s[b + 1]!, cx = s[c]!, cy = s[c + 1]!, inv = 1 / ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax))
    const u = Math.max(0, Math.min(1, ((cx - bx) * (py - by) - (cy - by) * (px - bx)) * inv)), v = Math.max(0, Math.min(1 - u, ((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) * inv))
    return s[a + 2]! * u + s[b + 2]! * v + s[c + 2]! * (1 - u - v)
}

/** How far a small thing at a place of the picture goes, from its points. */
function wayAt(g: Geometry, t: number, px: number, py: number, out: Float64Array): void {
    const a = g.tri[t * 3]!, b = g.tri[t * 3 + 1]!, c = g.tri[t * 3 + 2]!, { s, v: V } = g
    const ax = s[a * 4]!, ay = s[a * 4 + 1]!, bx = s[b * 4]!, by = s[b * 4 + 1]!, cx = s[c * 4]!, cy = s[c * 4 + 1]!, inv = 1 / ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax))
    let u = ((cx - bx) * (py - by) - (cy - by) * (px - bx)) * inv, v = ((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) * inv
    u = u < 0 ? 0 : u > 1 ? 1 : u; v = v < 0 ? 0 : v > 1 - u ? 1 - u : v
    const w = 1 - u - v
    out[0] = V[a * 2]! * u + V[b * 2]! * v + V[c * 2]! * w
    out[1] = V[a * 2 + 1]! * u + V[b * 2 + 1]! * v + V[c * 2 + 1]! * w
}
