/**
 * The blur of things that move while the shutter is open. A frame has a few moments of that time. The things that move
 * are drawn at each moment, in the light of their place there, and each pixel of them is spread along its way to the
 * next moment. So a highlight stays where the light is, and a fast thing is a smear and not a row of copies.
 */
import { clock } from '../track'
import { mulPose, STILL, type Pose3D } from './mesh'
import { NEAR, type Geometry, type Many, type Placed, type View } from './solid-geometry'
import { copyOf, manyOf } from './solid-many'
import { read } from './solid-light'
import { Instances3D, type Part3D } from './solid-part'
import type { Rgb } from './solid-color'

/** The most moments of a frame, and about how many pixels a thing moves from one to the next. */
const MOMENTS = 16
const STRIDE = 24
/** A thing that moves less than this, in pixels, is still: its light does not come to another pixel. */
const LEAST = 1
/** A thing that moves more than this, in pixels, has no dark corners, and makes none. */
export const SLOW = 40

export interface Moment { view: View; m: Pose3D[]; many: (Many | null)[] }
/** Parts that are drawn at the same moments. `middle` has the moments, and `edge` the start of each of them and the end of the last. */
export interface Movers { has: boolean[]; middle: Moment[]; edge: Moment[] }
/** What moves while the shutter is open. The parts that go a short way come first: they need few moments, and are nearly still for the others. */
export interface Motion {
    /** For each part: that it moves on the picture, and that it moves in the scene. */
    moves: boolean[]
    inScene: boolean[]
    groups: Movers[]
    /** The pixels that each part goes in the whole time. */
    far: number[]
}
/** The most moments of the parts of each group. */
const GROUPS = [2, 6, MOMENTS]

/** What the parts of a frame are when the film is at the time of the frame, which a moment keeps. */
export interface Base { list: readonly Part3D[]; shutter: number; time: number; view: View; viewAt: (time: number) => View; parts: readonly Placed[]; shown: readonly boolean[]; base: (part: Instances3D) => Rgb }

const moment = (time: number, shutter: number, f: number) => Math.max(0, time + shutter * (f - 0.5))

/** The places of the parts at a share of the time that the shutter is open. */
function placesAt(of: Base, f: number, locals: (index: number, part: Instances3D, f: number) => Many | null): Moment {
    const m: Pose3D[] = [], many: (Many | null)[] = []
    let at = 0
    const walk = (parts: readonly Part3D[], rig: Pose3D, shutter: number) => {
        for (const part of parts) {
            if (!of.shown[at++]) continue
            const own = part.shutter ?? shutter, time = own > 0 ? moment(of.time, own, f) : of.time
            clock.now = own > 0 ? time : now
            const pose = read(part.pose, time), here = pose === STILL ? rig : mulPose(rig, pose)
            if (part.mesh && part.material) {
                const index = m.length, local = part instanceof Instances3D ? locals(index, part, f) : null
                m.push(here)
                many.push(local && placed(local, here))
            }
            walk(part.parts, here, own)
        }
    }
    const { now } = clock
    try {
        walk(of.list, STILL, of.shutter)
        if (of.shutter > 0) clock.now = moment(of.time, of.shutter, f)
        return { view: of.shutter > 0 ? of.viewAt(moment(of.time, of.shutter, f)) : of.view, m, many }
    } finally {
        clock.now = now
    }
}

/** Many things of a rig, at the place of the rig. */
function placed(many: Many, rig: Pose3D): Many {
    const { count, m, color } = many, out = new Float32Array(m.length)
    for (let o = 0; o < m.length; o += 12) for (let r = 0; r < 12; r += 4) for (let c = 0; c < 4; c++) out[o + r + c] = rig[r]! * m[o + c]! + rig[r + 1]! * m[o + 4 + c]! + rig[r + 2]! * m[o + 8 + c]! + (c === 3 ? rig[r + 3]! : 0)
    return { count, m: out, color }
}

const still = new Float32Array(0)
/** Between two sets of places, in a line. */
function between(a: Many, b: Many, f: number): Many {
    const m = new Float32Array(a.m.length)
    for (let k = 0; k < m.length; k++) m[k] = a.m[k]! + (b.m[k]! - a.m[k]!) * f
    return { count: a.count, m, color: a.color }
}

/** What moves while the shutter is open, or null when nothing does. `detail` is the pixels of a stage pixel. */
export function motionOf(of: Base, width: number, height: number, detail: number): Motion | null {
    if (!(of.shutter > 0) && !of.parts.some((part) => part.shutter > 0)) return null
    // The places of many things are known at the start, in the middle and at the end, and are in lines between them.
    const known = new Map<number, Many[]>()
    const locals = (index: number, part: Instances3D, f: number): Many | null => {
        const own = of.parts[index]!.shutter
        let three = known.get(index)
        if (!three) {
            const { now } = clock
            three = (own > 0 ? [0, 0.5, 1] : [0.5]).map((share) => {
                const time = own > 0 ? moment(of.time, own, share) : of.time
                if (own > 0) clock.now = time
                return manyOf(part, STILL, of.parts[index]!.surface, of.base(part), time)
            })
            clock.now = now
            known.set(index, three)
        }
        return three.length === 1 ? three[0]! : f < 0.5 ? between(three[0]!, three[1]!, f * 2) : between(three[1]!, three[2]!, f * 2 - 1)
    }
    const placesOf = (f: number) => placesAt(of, f, locals), ends = [placesOf(0), placesOf(0.46), placesOf(1)]
    const { view } = of, camera = of.shutter > 0 && cameraWay(ends, width, height) * detail > LEAST
    const inScene = of.parts.map((part, index) => part.shutter > 0 && ends.some((end) => differs(ends[1]!, end, index)))
    if (!camera && !inScene.some(Boolean)) return null
    const probes = [ends[0]!, ...[0.13, 0.25, 0.37].map(placesOf), ends[1]!, ...[0.63, 0.75, 0.87].map(placesOf), ends[2]!]
    const far = of.parts.map((part, index) => (camera || inScene[index]! ? way(part, probes, index, camera ? null : view, width, height) * detail : 0))
    const moves = far.map((pixels, index) => camera || (inScene[index]! && pixels > LEAST))
    if (!moves.some(Boolean)) return null
    const need = far.map((pixels) => Math.max(1, Math.min(MOMENTS, Math.ceil(pixels / STRIDE))))
    const groups = GROUPS.flatMap((most, at): Movers[] => {
        const has = need.map((count, index) => moves[index]! && count <= most && count > (GROUPS[at - 1] ?? 0)), count = Math.max(0, ...need.filter((_, index) => has[index]))
        return count > 0 ? [{ has, middle: Array.from({ length: count }, (_, k) => placesOf((k + 0.5) / count)), edge: Array.from({ length: count + 1 }, (_, k) => placesOf(k / count)) }] : []
    })
    return { moves, inScene, far, groups }
}

function differs(a: Moment, b: Moment, index: number): boolean {
    if (a.m[index]!.some((n, k) => Math.abs(n - b.m[index]![k]!) > 1e-9)) return true
    const p = a.many[index]?.m ?? still, q = b.many[index]?.m ?? still
    for (let k = 0; k < p.length; k++) if (Math.abs(p[k]! - q[k]!) > 1e-6) return true
    return false
}

function onPicture(view: View, x: number, y: number, z: number): [number, number] | null {
    const a = x - view.eye[0], b = y - view.eye[1], c = z - view.eye[2], d = a * view.forward[0] + b * view.forward[1] + c * view.forward[2]
    if (d <= NEAR) return null
    return [view.cx + (a * view.right[0] + b * view.right[1] + c * view.right[2]) * view.lens / d, view.cy - (a * view.up[0] + b * view.up[1] + c * view.up[2]) * view.lens / d]
}

/** The pixels that a thing in the middle of the picture moves because the camera does. */
function cameraWay(ends: readonly Moment[], width: number, height: number): number {
    const [first, , last] = ends, { eye, right, up, forward, lens } = first!.view
    let most = 0
    for (const u of [-0.4, 0, 0.4]) for (const v of [-0.4, 0, 0.4]) for (const d of [1, 4, 16]) {
        const x = u * width / lens * d, y = v * height / lens * d, p = [0, 1, 2].map((k) => eye[k]! + forward[k]! * d + right[k]! * x + up[k]! * y) as [number, number, number]
        const a = onPicture(first!.view, ...p), b = onPicture(last!.view, ...p)
        if (a && b) most = Math.max(most, Math.hypot(a[0] - b[0], a[1] - b[1]))
    }
    return most
}

/** The stage pixels that a part goes, over the moments. */
function way(part: Placed, moments: readonly Moment[], index: number, view: View | null, width: number, height: number): number {
    const { p } = part.mesh, count = part.many?.count ?? p.length / 3, step = Math.max(1, Math.floor(count / 48)), center = copyOf(part.mesh)
    let most = 0
    for (let k = 0; k < count; k += step) {
        let long = 0, before: [number, number] | null = null
        for (const one of moments) {
            const many = one.many[index], m = many ? many.m : one.m[index]!, o = many ? k * 12 : 0
            const x = many ? center.x : p[k * 3]!, y = many ? center.y : p[k * 3 + 1]!, z = many ? center.z : p[k * 3 + 2]!
            const here = onPicture(view ?? one.view, m[o]! * x + m[o + 1]! * y + m[o + 2]! * z + m[o + 3]!, m[o + 4]! * x + m[o + 5]! * y + m[o + 6]! * z + m[o + 7]!, m[o + 8]! * x + m[o + 9]! * y + m[o + 10]! * z + m[o + 11]!)
            if (!here) { before = null; continue }
            // The way that is far off the picture does not count.
            here[0] = Math.max(-width, Math.min(width, here[0])); here[1] = Math.max(-height, Math.min(height, here[1]))
            if (before) long += Math.hypot(here[0] - before[0], here[1] - before[1])
            before = here
        }
        if (long > most) most = long
    }
    return most
}

/** A place that does what a second place does after the first one is undone. */
function undo(m: ArrayLike<number>, o: number, then: ArrayLike<number>, q: number, out: Float64Array): void {
    const a = m[o]!, b = m[o + 1]!, c = m[o + 2]!, d = m[o + 4]!, e = m[o + 5]!, f = m[o + 6]!, g = m[o + 8]!, h = m[o + 9]!, i = m[o + 10]!
    const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, inv = 1 / (a * A + b * B + c * C || 1e-30)
    const r = [A * inv, (c * h - b * i) * inv, (b * f - c * e) * inv, B * inv, (a * i - c * g) * inv, (c * d - a * f) * inv, C * inv, (b * g - a * h) * inv, (a * e - b * d) * inv]
    const x = m[o + 3]!, y = m[o + 7]!, z = m[o + 11]!
    for (let k = 0; k < 3; k++) {
        const n = q + k * 4, t0 = then[n]!, t1 = then[n + 1]!, t2 = then[n + 2]!
        out[k * 4] = t0 * r[0]! + t1 * r[3]! + t2 * r[6]!
        out[k * 4 + 1] = t0 * r[1]! + t1 * r[4]! + t2 * r[7]!
        out[k * 4 + 2] = t0 * r[2]! + t1 * r[5]! + t2 * r[8]!
        out[k * 4 + 3] = then[n + 3]! - out[k * 4]! * x - out[k * 4 + 1]! * y - out[k * 4 + 2]! * z
    }
}
const toStart = new Float64Array(12), toEnd = new Float64Array(12)

/** For each part, what a point of it does from the middle of a moment to its start, and to its end: twelve numbers each. */
export function turnsOf(middle: Moment, before: Moment, after: Moment, has: readonly boolean[]): Float64Array {
    const out = new Float64Array(has.length * 24)
    has.forEach((yes, index) => {
        if (!yes) return
        undo(middle.m[index]!, 0, before.m[index]!, 0, toStart)
        undo(middle.m[index]!, 0, after.m[index]!, 0, toEnd)
        out.set(toStart, index * 24); out.set(toEnd, index * 24 + 12)
    })
    return out
}

/**
 * How far the thing at a place of the picture goes in a moment, in stage pixels. `inv` is one over its distance. A large
 * flat thing has another way at each pixel, which its points do not say.
 */
export function wayOf(turns: Float64Array, index: number, view: View, before: View, after: View, px: number, py: number, inv: number, out: Float64Array): void {
    const sx = (px - view.cx) / view.lens, sy = (py - view.cy) / view.lens, d = 1 / inv, { eye: e, forward: f, right: r, up: u } = view
    const x = e[0] + (f[0] + r[0] * sx - u[0] * sy) * d, y = e[1] + (f[1] + r[1] * sx - u[1] * sy) * d, z = e[2] + (f[2] + r[2] * sx - u[2] * sy) * d
    for (let side = 0; side < 2; side++) {
        const o = index * 24 + side * 12, v = side === 0 ? before : after, g = v.eye
        const a = turns[o]! * x + turns[o + 1]! * y + turns[o + 2]! * z + turns[o + 3]! - g[0], b = turns[o + 4]! * x + turns[o + 5]! * y + turns[o + 6]! * z + turns[o + 7]! - g[1], c = turns[o + 8]! * x + turns[o + 9]! * y + turns[o + 10]! * z + turns[o + 11]! - g[2]
        const k = v.lens / Math.max(NEAR, a * v.forward[0] + b * v.forward[1] + c * v.forward[2])
        const qx = v.cx + (a * v.right[0] + b * v.right[1] + c * v.right[2]) * k, qy = v.cy - (a * v.up[0] + b * v.up[1] + c * v.up[2]) * k
        if (side === 0) { out[0] = -qx; out[1] = -qy } else { out[0]! += qx; out[1]! += qy }
    }
}

/** How far each point from one number to another goes on the picture from the start of a moment to its end, in stage pixels. */
export function ways(g: Geometry, from: number, to: number, middle: ArrayLike<number>, o: number, start: ArrayLike<number>, end: ArrayLike<number>, before: View, after: View): void {
    undo(middle, o, start, o, toStart)
    undo(middle, o, end, o, toEnd)
    const X = g.x, into = g.v
    for (let k = from; k < to; k++) {
        const x = X[k * 3]!, y = X[k * 3 + 1]!, z = X[k * 3 + 2]!
        for (let side = 0; side < 2; side++) {
            const m = side === 0 ? toStart : toEnd, { eye, right, up, forward, lens, cx, cy } = side === 0 ? before : after
            const a = m[0]! * x + m[1]! * y + m[2]! * z + m[3]! - eye[0], b = m[4]! * x + m[5]! * y + m[6]! * z + m[7]! - eye[1], c = m[8]! * x + m[9]! * y + m[10]! * z + m[11]! - eye[2]
            const d = Math.max(NEAR, a * forward[0] + b * forward[1] + c * forward[2])
            const px = cx + (a * right[0] + b * right[1] + c * right[2]) * lens / d, py = cy - (a * up[0] + b * up[1] + c * up[2]) * lens / d
            if (side === 0) { into[k * 2] = -px; into[k * 2 + 1] = -py } else { into[k * 2]! += px; into[k * 2 + 1]! += py }
        }
    }
}

/** How near what is still is, for each pixel: the nearest and the farthest of its samples, and all of them. */
export interface Still { near: Float32Array; far: Float32Array; z: Float32Array; W: number; smooth: number; w: number; h: number }

export function stillOf(near: Float32Array, far: Float32Array, z: Float32Array, W: number, smooth: number, w: number, h: number): Still {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let low = Infinity, high = 0
        for (let j = 0; j < smooth; j++) for (let i = 0; i < smooth; i++) { const d = z[(y * smooth + j) * W + x * smooth + i]!; if (d < low) low = d; if (d > high) high = d }
        near[y * w + x] = high; far[y * w + x] = low
    }
    return { near, far, z, W, smooth, w, h }
}

/** Light on a part of the picture, four numbers for each pixel, and one over the distance of the nearest of it, where that is asked for. */
export interface Patch { n: Float32Array; near: Float32Array | null; x: number; y: number; w: number; h: number }

/** Spread the light of a pixel along its way, over what is still and behind it. */
export function smear(to: Patch, still: Still, x: number, y: number, vx: number, vy: number, r: number, g: number, b: number, a: number, inv: number): void {
    const ax = vx < 0 ? -vx : vx, ay = vy < 0 ? -vy : vy, long = ax > ay ? ax : ay
    if (long <= 1) { put(to, still, x, y, r, g, b, a, inv); return }
    const half = long / 2, steps = Math.ceil(half - 0.5), full = 1 / long, ends = (half - steps + 0.5) * full, flat = ax >= ay, slope = flat ? vy / vx : vx / vy
    for (let i = -steps, across = -steps * slope; i <= steps; i++, across += slope) {
        // How much of a line of that length is over this pixel.
        const share = i === -steps || i === steps ? ends : full
        const low = Math.floor(across), next = share * (across - low), here = share - next
        put(to, still, flat ? x + i : x + low, flat ? y + low : y + i, r * here, g * here, b * here, a * here, inv)
        if (next > 0.001) put(to, still, flat ? x + i : x + low + 1, flat ? y + low + 1 : y + i, r * next, g * next, b * next, a * next, inv)
    }
}

/** How much of a pixel shows a thing at a distance, in front of what is still. `q` is the pixel of the picture. */
export function seenPart({ near, far, z, W, smooth, w }: Still, q: number, inv: number): number {
    if (inv >= near[q]!) return 1
    if (inv < far[q]!) return 0
    const x = q % w, y = (q - x) / w
    let free = 0
    for (let j = 0; j < smooth; j++) for (let c = 0; c < smooth; c++) if (z[(y * smooth + j) * W + x * smooth + c]! <= inv) free++
    return free / (smooth * smooth)
}

function put(to: Patch, still: Still, x: number, y: number, r: number, g: number, b: number, a: number, inv: number): void {
    const px = x - to.x, py = y - to.y
    if (px < 0 || py < 0 || px >= to.w || py >= to.h) return
    const q = y * still.w + x, n = to.n, o = (py * to.w + px) * 4
    if (inv < still.near[q]!) {
        const free = seenPart(still, q, inv)
        if (free === 0) return
        r *= free; g *= free; b *= free; a *= free
    }
    n[o]! += r; n[o + 1]! += g; n[o + 2]! += b; n[o + 3]! += a
    if (to.near && inv > to.near[o >> 2]!) to.near[o >> 2] = inv
}
