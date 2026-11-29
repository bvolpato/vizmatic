/**
 * What moves while the shutter is open. A frame has a few moments of that time, and the camera and the parts have a place
 * at each of them.
 */
import { clock } from '../track'
import { mulPose, STILL, type Mesh3D, type Pose3D } from './mesh'
import type { Geometry, Many, Placed, Shape, View } from './solid-geometry'
import { copyOf, manyOf, radiusOf } from './solid-many'
import { read } from './solid-light'
import { Instances3D, type Part3D } from './solid-part'
import type { Rgb } from './solid-color'

/** The most moments of a frame, and about how many pixels a thing moves from one to the next. */
const MOMENTS = 16
export const STRIDE = 24
/** A thing that moves less than this, in pixels, is still: its light does not come to another pixel. */
const LEAST = 1
/** A thing that moves more than this, in pixels, has no dark corners, and makes none. */
export const SLOW = 40
/** How far a thing turns from one moment to the next, in radians. Its light changes as it turns, also where it is small on the picture. */
const TURN = 0.24

/** The camera and the parts at one time. `live` has the points of a mesh that changes, such as a person that walks. */
export interface Moment { view: View; m: Pose3D[]; many: (Many | null)[]; live: (Shape | null)[] }
export interface Motion {
    camera: boolean
    /** For each part: that it moves on the picture, and that it moves in the scene. */
    moves: boolean[]
    inScene: boolean[]
    /** The pixels that each part goes in the whole time, and as many as it needs moments for: a small thing that turns needs some too. */
    far: number[]
    need: number[]
    /** How many moments there can be: 1, 2, 4, 8 or 16. */
    most: number
    /** The start, the middle and the end of each of that many moments, one after the other. The middle of all of it is the time of the frame. */
    at: Moment[]
}

/** What the parts of a frame are when the film is at the time of the frame, which a moment keeps. */
export interface Base { list: readonly Part3D[]; shutter: number; time: number; view: View; viewAt: (time: number) => View; parts: readonly Placed[]; shown: readonly boolean[]; base: (part: Instances3D) => Rgb }

const moment = (time: number, shutter: number, f: number) => Math.max(0, time + shutter * (f - 0.5))

// ── Jumps ───────────────────────────────────────────────────────────────────

// The middle is one of them: a cut at the time of the frame is on one side of it.
const PROBES = [0, 0.13, 0.25, 0.37, 0.5, 0.63, 0.75, 0.87, 1]
/** The share of the time that the shutter is open in which a thing does not jump, for each part of the tree and for the camera. */
export interface Spans { low: number[]; high: number[]; camera: readonly [number, number] }

const apart = (a: readonly number[], b: readonly number[]) => Math.hypot(...a.map((v, k) => v - b[k]!))
/**
 * The span around the middle with no jump: a cut of a camera, a thing that is at another place at once, or one that comes.
 * A thing that moves goes half as far in half of the time, and a jump stays as far.
 */
function spanOf(at: (f: number) => readonly number[]): [number, number] {
    const values = PROBES.map(at), steps = values.slice(1).map((v, k) => apart(values[k]!, v)), middle = [...steps].sort((a, b) => a - b)[steps.length >> 1]!
    let low = 0, high = 1
    steps.forEach((step, k) => {
        if (step <= middle * 3 + 1e-9) return
        let a = PROBES[k]!, b = PROBES[k + 1]!, va = values[k]!, vb = values[k + 1]!
        for (let n = 0; n < 8; n++) {
            const f = (a + b) / 2, v = at(f)
            if (apart(va, v) > apart(v, vb)) { b = f; vb = v } else { a = f; va = v }
        }
        if (apart(va, vb) < step * 0.6) return
        if (b <= 0.5) low = Math.max(low, b)
        else high = Math.min(high, a)
    })
    return [low, high]
}

export function spansOf(of: Pick<Base, 'list' | 'shutter' | 'time' | 'viewAt' | 'shown'>): Spans {
    const low: number[] = [], high: number[] = [], { now } = clock
    const viewed = (view: View): number[] => [...view.eye, ...view.forward, ...view.right, view.lens, view.cx, view.cy]
    let at = 0
    const walk = (parts: readonly Part3D[], shutter: number) => {
        for (const part of parts) {
            const node = at++
            low[node] = 0; high[node] = 1
            if (!of.shown[node]) continue
            const own = part.shutter ?? shutter
            if (own > 0 && (typeof part.pose === 'function' || typeof part.visible === 'function')) {
                [low[node], high[node]] = spanOf((f) => { const time = clock.now = moment(of.time, own, f); return [read(part.visible, time) ? 1e3 : 0, ...read(part.pose, time)] })
            }
            walk(part.parts, own)
        }
    }
    try {
        const camera = of.shutter > 0 ? spanOf((f) => { const time = clock.now = moment(of.time, of.shutter, f); return viewed(of.viewAt(time)) }) : ([0, 1] as const)
        walk(of.list, of.shutter)
        return { low, high, camera }
    } finally {
        clock.now = now
    }
}

// ── Moments ─────────────────────────────────────────────────────────────────

/** The places of the parts at a share of the time that the shutter is open. `shape` takes the points of a mesh as it is then. */
function placesAt(of: Base, spans: Spans, f: number, locals: (index: number, part: Instances3D, time: (f: number) => number, f: number) => Many | null, shape: (index: number, mesh: Mesh3D) => Shape | null): Moment {
    const m: Pose3D[] = [], many: (Many | null)[] = [], live: (Shape | null)[] = [], { now } = clock
    let at = 0
    const walk = (parts: readonly Part3D[], rig: Pose3D, shutter: number, low: number, high: number) => {
        for (const part of parts) {
            const node = at++
            if (!of.shown[node]) continue
            const own = part.shutter ?? shutter, from = Math.max(low, spans.low[node]!), to = Math.min(high, spans.high[node]!), timeAt = (share: number) => (own > 0 ? moment(of.time, own, from + (to - from) * share) : of.time), time = timeAt(f)
            clock.now = own > 0 ? time : now
            const pose = read(part.pose, time), here = pose === STILL ? rig : mulPose(rig, pose)
            if (part.mesh && part.material) {
                const index = m.length, local = part instanceof Instances3D ? locals(index, part, timeAt, f) : null
                m.push(here)
                many.push(local && placed(local, here))
                live.push(own > 0 && !local ? shape(index, part.mesh) : null)
            }
            walk(part.parts, here, own, from, to)
        }
    }
    try {
        const [from, to] = spans.camera
        walk(of.list, STILL, of.shutter, from, to)
        if (!(of.shutter > 0)) return { view: of.view, m, many, live }
        const time = clock.now = moment(of.time, of.shutter, from + (to - from) * f)
        return { view: of.viewAt(time), m, many, live }
    } finally {
        clock.now = now
    }
}

/** Many things of a rig, at the place of the rig. */
export function placed(many: Many, rig: Pose3D): Many {
    const { count, m, color } = many, out = new Float32Array(m.length)
    for (let o = 0; o < m.length; o += 12) for (let r = 0; r < 12; r += 4) for (let c = 0; c < 4; c++) out[o + r + c] = rig[r]! * m[o + c]! + rig[r + 1]! * m[o + 4 + c]! + rig[r + 2]! * m[o + 8 + c]! + (c === 3 ? rig[r + 3]! : 0)
    return { count, m: out, color }
}

const none = new Float32Array(0)
/** Between two sets of places, in a line. */
function between(a: Many, b: Many, f: number): Many {
    const m = new Float32Array(a.m.length)
    for (let k = 0; k < m.length; k++) m[k] = a.m[k]! + (b.m[k]! - a.m[k]!) * f
    return { count: a.count, m, color: b.color }
}
/** One of many that comes, goes, or is at another place at once, is where it is in the middle for the whole time. */
export function steady(start: Many, middle: Many, end: Many, radius: number): void {
    const { m } = middle
    for (let o = 0; o < m.length; o += 12) {
        const size = radiusOf(m, o) * radius, way = (other: Many) => (radiusOf(other.m, o) === 0 ? Infinity : Math.hypot(other.m[o + 3]! - m[o + 3]!, other.m[o + 7]! - m[o + 7]!, other.m[o + 11]! - m[o + 11]!))
        const before = way(start), after = way(end), hold = (other: Many) => { for (let k = 0; k < 12; k++) other.m[o + k] = m[o + k]! }
        if (size === 0 || !(before < (after + size) * 8)) hold(start)
        if (size === 0 || !(after < (before + size) * 8)) hold(end)
    }
}

/** What moves while the shutter is open, or null when nothing does. `detail` is the pixels of a stage pixel. */
export function motionOf(of: Base, width: number, height: number, detail: number): Motion | null {
    if (!(of.shutter > 0) && !of.parts.some((part) => part.shutter > 0)) return null
    const spans = spansOf(of)
    // The places of many things are known at the start, in the middle and at the end, and are in lines between them.
    const known = new Map<number, Many[]>()
    const locals = (index: number, part: Instances3D, time: (f: number) => number, f: number): Many | null => {
        let three = known.get(index)
        if (!three) {
            const { now } = clock, moving = of.parts[index]!.shutter > 0
            three = (moving ? [0, 0.5, 1] : [0.5]).map((share) => {
                if (moving) clock.now = time(share)
                return manyOf(part, STILL, of.parts[index]!.surface, of.base(part), time(share))
            })
            clock.now = now
            if (moving) steady(three[0]!, three[1]!, three[2]!, copyOf(part.mesh!).r)
            known.set(index, three)
        }
        return three.length === 1 ? three[0]! : f < 0.5 ? between(three[0]!, three[1]!, f * 2) : between(three[2]!, three[1]!, 2 - f * 2)
    }
    // A mesh that has other points at another time is live. Its points are kept for each moment.
    const first = new Map<number, Float32Array>(), live = new Set<number>()
    const look = (index: number, mesh: Mesh3D): null => {
        const before = first.get(index)
        if (!before) first.set(index, mesh.p.slice())
        else if (!live.has(index)) for (let k = 0; k < before.length; k++) if (before[k] !== mesh.p[k]) { live.add(index); break }
        return null
    }
    for (const f of [0, 0.5, 1]) placesAt(of, spans, f, locals, look)
    const keep = (index: number, mesh: Mesh3D): Shape | null => (live.has(index) ? { p: mesh.p.slice(), n: mesh.n.slice() } : null)
    const placesOf = (f: number) => placesAt(of, spans, f, locals, keep), probes = PROBES.map(placesOf), ends = [probes[0]!, probes[4]!, probes[8]!]
    const inScene = of.parts.map((part, index) => part.shutter > 0 && (live.has(index) || probes.some((probe) => differs(ends[1]!, probe, index))))
    const pan = of.shutter > 0 ? cameraWay(of, ends, width, height) * detail : 0, camera = pan > LEAST
    if (!camera && !inScene.some(Boolean)) return null
    const far = of.parts.map((part, index) => (inScene[index] ? way(part, probes, index, width, height) * detail : camera ? pan : 0))
    const moves = far.map((pixels, index) => camera || (inScene[index]! && pixels > LEAST))
    if (!moves.some(Boolean)) return null
    const need = far.map((pixels, index) => (of.parts[index]!.surface.clear ? pixels * STRIDE / 8 : moves[index] && inScene[index] ? Math.max(pixels, STRIDE * turnOf(probes, index) / TURN) : pixels))
    const most = Math.pow(2, Math.ceil(Math.log2(Math.max(1, Math.min(MOMENTS, Math.ceil(Math.max(...need) / STRIDE))))))
    return { camera, moves, inScene, far, need, most, at: Array.from({ length: most * 2 + 1 }, (_, k) => placesOf(k / most / 2)) }
}

function differs(a: Moment, b: Moment, index: number): boolean {
    if (a.m[index]!.some((n, k) => Math.abs(n - b.m[index]![k]!) > 1e-9)) return true
    const p = a.many[index]?.m ?? none, q = b.many[index]?.m ?? none
    for (let k = 0; k < p.length; k++) if (Math.abs(p[k]! - q[k]!) > 1e-6) return true
    return false
}

/** How far a part turns, over the moments, in radians. */
function turnOf(moments: readonly Moment[], index: number): number {
    let sum = 0
    for (let k = 1; k < moments.length; k++) {
        const a = moments[k - 1]!.m[index]!, b = moments[k]!.m[index]!, size = (m: Pose3D, c: number) => Math.hypot(m[c]!, m[4 + c]!, m[8 + c]!)
        let trace = 0
        for (let c = 0; c < 3; c++) trace += (a[c]! * b[c]! + a[4 + c]! * b[4 + c]! + a[8 + c]! * b[8 + c]!) / (size(a, c) * size(b, c) || 1)
        sum += Math.acos(Math.max(-1, Math.min(1, (trace - 1) / 2)))
    }
    return sum
}

function onPicture(view: View, x: number, y: number, z: number): [number, number] | null {
    const a = x - view.eye[0], b = y - view.eye[1], c = z - view.eye[2], d = a * view.forward[0] + b * view.forward[1] + c * view.forward[2]
    if (d <= view.near) return null
    return [view.cx + (a * view.right[0] + b * view.right[1] + c * view.right[2]) * view.lens / d, view.cy - (a * view.up[0] + b * view.up[1] + c * view.up[2]) * view.lens / d]
}

/** The stage pixels that what is on the picture goes because the camera moves. */
function cameraWay(of: Base, ends: readonly Moment[], width: number, height: number): number {
    const [first, middle, last] = ends
    let most = 0
    const point = (x: number, y: number, z: number) => {
        const here = onPicture(middle!.view, x, y, z)
        if (!here || Math.abs(here[0]) > width / 2 || Math.abs(here[1]) > height / 2) return
        const a = onPicture(first!.view, x, y, z), b = onPicture(last!.view, x, y, z)
        most = Math.max(most, (a ? Math.hypot(a[0] - here[0], a[1] - here[1]) : 0) + (b ? Math.hypot(b[0] - here[0], b[1] - here[1]) : 0))
    }
    of.parts.forEach((part, index) => {
        const { p } = part.mesh, count = part.many?.count ?? p.length / 3, step = Math.max(1, Math.floor(count / 256)), m = middle!.m[index]!
        for (let k = 0; k < count; k += step) {
            if (part.many) { const a = part.many.m, o = k * 12; point(a[o + 3]!, a[o + 7]!, a[o + 11]!) } else { const x = p[k * 3]!, y = p[k * 3 + 1]!, z = p[k * 3 + 2]!; point(m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]) }
        }
    })
    // A large thing has no points on the picture, so a few places as far as the target count too.
    const { eye, right, up, forward, lens } = middle!.view, d = Math.max(middle!.view.near * 10, 1)
    for (const far of [d, d * 4, d * 16]) for (const u of [-0.45, 0, 0.45]) for (const v of [-0.45, 0, 0.45]) { const x = u * width / lens * far, y = v * height / lens * far; point(...([0, 1, 2].map((k) => eye[k]! + forward[k]! * far + right[k]! * x + up[k]! * y) as [number, number, number])) }
    return most
}

/** The stage pixels that a part that moves in the scene goes, over the moments. */
function way(part: Placed, moments: readonly Moment[], index: number, width: number, height: number): number {
    const center = copyOf(part.mesh), count = part.many?.count ?? part.mesh.p.length / 3, step = Math.max(1, Math.floor(count / 4000))
    let far = 0
    for (let k = 0; k < count; k += step) {
        let path = 0, before: [number, number] | null = null
        for (const one of moments) {
            const many = one.many[index], m = many ? many.m : one.m[index]!, o = many ? k * 12 : 0, p = one.live[index]?.p ?? part.mesh.p
            const x = many ? center.x : p[k * 3]!, y = many ? center.y : p[k * 3 + 1]!, z = many ? center.z : p[k * 3 + 2]!
            const here = onPicture(one.view, m[o]! * x + m[o + 1]! * y + m[o + 2]! * z + m[o + 3]!, m[o + 4]! * x + m[o + 5]! * y + m[o + 6]! * z + m[o + 7]!, m[o + 8]! * x + m[o + 9]! * y + m[o + 10]! * z + m[o + 11]!)
            if (!here) { before = null; continue }
            // The way that is far off the picture does not count.
            here[0] = Math.max(-width, Math.min(width, here[0])); here[1] = Math.max(-height, Math.min(height, here[1]))
            if (before) path += Math.hypot(here[0] - before[0], here[1] - before[1])
            before = here
        }
        if (path > far) far = path
    }
    return far
}

// ── Ways ────────────────────────────────────────────────────────────────────

/** A place that does what a second place does after the first one is undone. */
export function undo(m: ArrayLike<number>, o: number, then: ArrayLike<number>, q: number, out: Float64Array, to = 0): void {
    const a = m[o]!, b = m[o + 1]!, c = m[o + 2]!, d = m[o + 4]!, e = m[o + 5]!, f = m[o + 6]!, g = m[o + 8]!, h = m[o + 9]!, i = m[o + 10]!
    const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, inv = 1 / (a * A + b * B + c * C || 1e-30)
    const r = [A * inv, (c * h - b * i) * inv, (b * f - c * e) * inv, B * inv, (a * i - c * g) * inv, (c * d - a * f) * inv, C * inv, (b * g - a * h) * inv, (a * e - b * d) * inv]
    const x = m[o + 3]!, y = m[o + 7]!, z = m[o + 11]!
    for (let k = 0; k < 3; k++) {
        const n = q + k * 4, t0 = then[n]!, t1 = then[n + 1]!, t2 = then[n + 2]!, w = to + k * 4
        out[w] = t0 * r[0]! + t1 * r[3]! + t2 * r[6]!
        out[w + 1] = t0 * r[1]! + t1 * r[4]! + t2 * r[7]!
        out[w + 2] = t0 * r[2]! + t1 * r[5]! + t2 * r[8]!
        out[w + 3] = then[n + 3]! - out[w]! * x - out[w + 1]! * y - out[w + 2]! * z
    }
}
const toStart = new Float64Array(12), toEnd = new Float64Array(12)

/** For each part, what a point of it does from the middle of a moment to its start, and to its end: twelve numbers each. */
export function turnsOf(middle: Moment, before: Moment, after: Moment): Float64Array {
    const out = new Float64Array(middle.m.length * 24)
    middle.m.forEach((m, index) => {
        undo(m, 0, before.m[index]!, 0, out, index * 24)
        undo(m, 0, after.m[index]!, 0, out, index * 24 + 12)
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
        const k = v.lens / Math.max(v.near, a * v.forward[0] + b * v.forward[1] + c * v.forward[2])
        const qx = v.cx + (a * v.right[0] + b * v.right[1] + c * v.right[2]) * k, qy = v.cy - (a * v.up[0] + b * v.up[1] + c * v.up[2]) * k
        if (side === 0) { out[0] = -qx; out[1] = -qy } else { out[0]! += qx; out[1]! += qy }
    }
}

/** How far the points from one number to another go on the picture from the start of a moment to its end, in stage pixels, for one of many. */
export function ways(g: Geometry, from: number, to: number, middle: ArrayLike<number>, o: number, start: ArrayLike<number>, end: ArrayLike<number>, before: View, after: View): void {
    undo(middle, o, start, o, toStart)
    undo(middle, o, end, o, toEnd)
    for (let k = from; k < to; k++) wayFrom(g, k, toStart, g.x[k * 3]!, g.x[k * 3 + 1]!, g.x[k * 3 + 2]!, toEnd, g.x[k * 3]!, g.x[k * 3 + 1]!, g.x[k * 3 + 2]!, before, after)
}
/** The same for a mesh that changes: its points at the start and at the end. */
export function liveWays(g: Geometry, from: number, count: number, start: Pose3D, a: Float32Array, end: Pose3D, b: Float32Array, before: View, after: View): void {
    for (let k = 0; k < count; k++) wayFrom(g, from + k, start, a[k * 3]!, a[k * 3 + 1]!, a[k * 3 + 2]!, end, b[k * 3]!, b[k * 3 + 1]!, b[k * 3 + 2]!, before, after)
}
function wayFrom(g: Geometry, k: number, m: ArrayLike<number>, x: number, y: number, z: number, n: ArrayLike<number>, X: number, Y: number, Z: number, before: View, after: View): void {
    for (let side = 0; side < 2; side++) {
        const t = side === 0 ? m : n, v = side === 0 ? before : after, px = side === 0 ? x : X, py = side === 0 ? y : Y, pz = side === 0 ? z : Z
        const a = t[0]! * px + t[1]! * py + t[2]! * pz + t[3]! - v.eye[0], b = t[4]! * px + t[5]! * py + t[6]! * pz + t[7]! - v.eye[1], c = t[8]! * px + t[9]! * py + t[10]! * pz + t[11]! - v.eye[2]
        const d = v.lens / Math.max(v.near, a * v.forward[0] + b * v.forward[1] + c * v.forward[2])
        const qx = v.cx + (a * v.right[0] + b * v.right[1] + c * v.right[2]) * d, qy = v.cy - (a * v.up[0] + b * v.up[1] + c * v.up[2]) * d
        if (side === 0) { g.v[k * 2] = -qx; g.v[k * 2 + 1] = -qy } else { g.v[k * 2]! += qx; g.v[k * 2 + 1]! += qy }
    }
}
