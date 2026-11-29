/**
 * A frame of solids as plain numbers, for the GPU: the meshes, where they are at each moment, the materials, the lights
 * and the camera. Nothing here is a function, so a frame can go to another process. The film can be at another time when
 * the GPU draws it.
 */
import { clock } from '../../track'
import { mulPose, STILL, type Mesh3D, type Pose3D } from '../mesh'
import { linear } from '../solid-color'
import { dot, sub, type Many, type Side, type View } from '../solid-geometry'
import { lightOf, materialOf, read, shown, type FrameLight, type Surface } from '../solid-light'
import { placed as onRig, spansOf, steady, type Spans } from '../solid-blur'
import { copyOf, Levels, manyOf } from '../solid-many'
import { behind, mirrorOf } from '../solid-mirror'
import { checkShutter, Instances3D, type Material3D, type Moving, type Part3D } from '../solid-part'
import { viewOf } from '../solid-picture'
import type { Solid3DOptions } from '../solid'
import type { Vec3 } from '../index'
import { from, sunFit, type SunFit } from './fit'
import { airOf, type Air, type Air3D } from './air'
import { fieldOf, Field3D, type FieldBody } from './field'
import { Skins, type SkinUse } from './skin'

/** A mesh at a time. One that changes is another one for each shape. */
export interface GpuMesh { id: number; closed: boolean; p: Float32Array; n: Float32Array; uv: Float32Array; c: Float32Array | null; i: Uint32Array; low: Vec3; high: Vec3 }

/** Many things of one mesh: the place of each at the start, in the middle and at the end of the shutter, its color and its glow. Clear ones are from far to near, and `far` is how far each is. */
export interface GpuMany { count: number; places: Float32Array[]; color: Float32Array; levels: { mesh: GpuMesh; from: number; count: number }[]; casts: { mesh: GpuMesh; from: number; count: number }[]; far: Float32Array | null }

/** What is clear, from far to near: the part and the first point of each triangle, and the draws. A draw is some of these triangles, with -1 for the part, or some of the many things of a part. */
export interface GpuOrder { part: Int32Array; at: Int32Array; draws: { part: number; mesh: GpuMesh | null; from: number; count: number }[] }

/** A part with a mesh. Its places are in the list of all places, from `place` on: one, or one for each moment. */
export interface GpuPart {
    /** What says that it is the same part in the next frame. */
    key: string
    mesh: GpuMesh
    /** Its points and normals at the start, in the middle and at the end of the shutter, for a mesh that changes. */
    live: { p: Float32Array; n: Float32Array }[] | null
    material: number[]
    skin: SkinUse | null
    clear: boolean
    glass: boolean
    casts: boolean
    /** The light comes out of a part that glows, so it has no shadow of a lamp. */
    lampCasts: boolean
    mirror: boolean
    moves: boolean
    places: Float32Array
    many: GpuMany | null
}

export interface GpuFrame {
    /** The place of the picture in stage pixels from the node, and its size in pixels. */
    x0: number; y0: number; w: number; h: number; detail: number
    /** Samples of each pixel. The moments of the shutter are as many, or one when nothing moves. */
    samples: number; moments: number
    /** How many pixels of the picture something goes while the shutter is open. */
    far: number
    /** How wide the blur of the lens is, in pixels, from its middle. */
    blur: number
    /** The camera at each moment: where it is, its three ways, its lens, its middle and how near it sees. */
    cameras: View[]
    /** How far the sharp plane is at each moment, and how wide the lens is open, in units of the scene. */
    focus: { far: number[]; open: number } | null
    meshes: GpuMesh[]
    parts: GpuPart[]
    fields: FieldBody[]
    light: FrameLight
    /** The lamps that throw a shadow, by their place in the list. */
    shadows: number[]
    sun: SunFit | null
    soft: number
    corners: { strength: number; reach: number }
    exposure: number
    film: boolean
    mirror: Side | null
    air: Air | null
    time: number
    /** What is clear, from far to near. The eye behind the mirror sees another order. */
    order: GpuOrder
    mirrorOrder: GpuOrder
    skins: Skins
}

// ── Meshes ──────────────────────────────────────────────────────────────────

const ids = new WeakMap<object, number>()
let last = 0
/** A number for a thing, the same for as long as it lives. */
export const idOf = (thing: object): number => { let id = ids.get(thing); if (id === undefined) ids.set(thing, id = ++last); return id }

const kept = new WeakMap<Mesh3D, GpuMesh>()
const same = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => {
    if (a.length !== b.length) return false
    for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return false
    return true
}

/** The mesh as it is now. Its points are a copy, because a mesh can change when the film goes to another time. */
export function meshOf(mesh: Mesh3D): GpuMesh {
    const old = kept.get(mesh)
    if (old && same(old.p, mesh.p) && same(old.n, mesh.n) && same(old.uv, mesh.uv) && (old.c === null ? !mesh.c : !!mesh.c && same(old.c, mesh.c))) return old
    const low: [number, number, number] = [Infinity, Infinity, Infinity], high: [number, number, number] = [-Infinity, -Infinity, -Infinity], p = mesh.p.slice()
    for (let k = 0; k < p.length; k++) { const c = k % 3; if (p[k]! < low[c]!) low[c] = p[k]!; if (p[k]! > high[c]!) high[c] = p[k]! }
    const made: GpuMesh = { id: idOf(mesh), closed: mesh.closed, p, n: mesh.n.slice(), uv: mesh.uv.slice(), c: mesh.c ? mesh.c.slice() : null, i: turned(mesh, old?.i), low, high }
    kept.set(mesh, made)
    return made
}

/** The triangles of a closed mesh, each with its points in the order that says which side is out. A mesh that starts as nothing gets its order when it is there. */
function turned({ p, n, i, closed }: Mesh3D, old: Uint32Array | undefined): Uint32Array {
    if (!closed) return i
    const out = old ? old.slice() : i.slice()
    for (let t = 0; t < i.length; t += 3) {
        const a = i[t]! * 3, b = i[t + 1]! * 3, c = i[t + 2]! * 3, ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!, vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!
        const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, out0 = x * (n[a]! + n[b]! + n[c]!) + y * (n[a + 1]! + n[b + 1]! + n[c + 1]!) + z * (n[a + 2]! + n[b + 2]! + n[c + 2]!)
        if (out0 !== 0) { out[t + 1] = i[t + (out0 < 0 ? 2 : 1)]!; out[t + 2] = i[t + (out0 < 0 ? 1 : 2)]! }
    }
    return old && same(old, out) ? old : out
}

// ── The parts at a time ─────────────────────────────────────────────────────

interface Found { part: Part3D; key: string; m: Pose3D; shutter: number }
interface Body { part: Field3D; key: string; m: Pose3D; shutter: number }

/** The parts of a tree that are there, with their place in the scene. */
function walk(list: readonly Part3D[], time: number, shutter: number): { found: Found[]; bodies: Body[]; shown: boolean[] } {
    const found: Found[] = [], bodies: Body[] = [], shown: boolean[] = [], seen = new Map<number, number>()
    const go = (parts: readonly Part3D[], m: Pose3D, open: number) => {
        for (const part of parts) {
            const here = read(part.visible, time)
            shown.push(here)
            if (!here) continue
            const own = read(part.pose, time), at = own === STILL ? m : mulPose(m, own), wide = part.shutter ?? open, id = idOf(part), times = seen.get(id) ?? 0
            seen.set(id, times + 1)
            if (part instanceof Field3D) bodies.push({ part, key: `${id}:${times}`, m: at, shutter: wide })
            else if (part.mesh && part.material) found.push({ part, key: `${id}:${times}:${idOf(part.mesh)}`, m: at, shutter: wide })
            go(part.parts, at, wide)
        }
    }
    go(list, STILL, shutter)
    return { found, bodies, shown }
}

/** Read the camera and the values of fields at a time, and stop at one that is wrong, with no picture. */
export function readSolids(list: readonly Part3D[], options: Solid3DOptions, time: number): void {
    viewOf(options, time)
    for (const { part, key } of walk(list, time, 0).bodies) fieldOf(part, key, new Float32Array(12), time, [time])
}

const momentOf = (time: number, shutter: number, f: number) => Math.max(0, time + shutter * (f - 0.5))

/** The time at a share of the time that the shutter is open for a part. A share goes over the side of a cut that the frame is on. */
type TimeAt = (f: number) => number
const FULL: Pick<Spans, 'low' | 'high' | 'camera'> = { low: [], high: [], camera: [0, 1] }

/** The places of the same parts at a share of the time that the shutter is open. A part that `skip` names is not asked. */
function placesAt(list: readonly Part3D[], time: number, shutter: number, spans: Spans, shown: readonly boolean[], f: number, each: (index: number, part: Part3D, at: Pose3D, timeAt: TimeAt) => void, field: (index: number, at: Pose3D, timeAt: TimeAt) => void, skip: (index: number) => boolean): void {
    let at = 0, index = 0, bodies = 0
    const { now } = clock
    const go = (parts: readonly Part3D[], rig: Pose3D, open: number, low: number, high: number) => {
        for (const part of parts) {
            const node = at++
            if (!shown[node]) continue
            const own = part.shutter ?? open, from = Math.max(low, spans.low[node] ?? 0), to = Math.min(high, spans.high[node] ?? 1), timeAt: TimeAt = (share) => (own > 0 ? momentOf(time, own, from + (to - from) * share) : time)
            const moment = timeAt(f), leaf = part.mesh !== null && part.material !== null && !(part instanceof Field3D)
            if (leaf && part.parts.length === 0 && skip(index)) { index++; continue }
            clock.now = own > 0 ? moment : now
            const pose = read(part.pose, moment), here = pose === STILL ? rig : mulPose(rig, pose)
            if (part instanceof Field3D) field(bodies++, here, timeAt)
            else if (leaf) each(index++, part, here, timeAt)
            go(part.parts, here, own, from, to)
        }
    }
    try { go(list, STILL, shutter, spans.camera[0], spans.camera[1]) } finally { clock.now = now }
}

const moved = (a: Pose3D, b: Pose3D) => a.some((n, k) => Math.abs(n - b[k]!) > 1e-9)

// ── Materials ───────────────────────────────────────────────────────────────

/** The numbers of a material, sixteen of them, as the shaders read them. */
export const MATERIAL = 16
function numbersOf(s: Surface, painted: boolean): number[] {
    return [
        s.r, s.g, s.b, s.glow,
        s.rough, s.metal, s.through, s.mirror,
        s.closed ? 1 : 0, s.catcher ?? -1, s.fade, painted ? 1 : 0,
        s.shine, s.cut, s.wide, s.glass ? 1 : 0,
    ]
}

// ── The frame ───────────────────────────────────────────────────────────────

/** What only the GPU draws. A film can give these too when the machine has none: the CPU draws it with no blur of the lens. */
export interface Gpu3DOptions {
    /** How wide the lens is open, as a radius in units of the scene: 0.02 is a little, and more is a softer back. Without it, everything is sharp. */
    aperture?: Moving<number>
    /** The point that is sharp, or its distance from the eye. Defaults to the target. It needs an aperture. */
    focus?: Moving<Vec3 | number>
    /** Air that light shows in, such as the beam of a lamp in haze: true, or what it is like. */
    air?: Moving<boolean | Air3D | null>
    /** The samples of each pixel, for edges, focus and motion. Defaults to 16, to as many as 24 for a wide blur of the lens and 48 for what is fast, and to 4 in a draft. */
    samples?: number | { film: number; draft?: number }
}

const cornersOf = (value: Solid3DOptions['corners']) => (typeof value === 'object' ? { strength: value.strength ?? 0.6, reach: value.reach ?? 0.2 } : { strength: value ?? 0.6, reach: 0.2 })

/** Every lamp can throw a shadow here. The list of the CPU has one, so it is read with none, and they come back after it. */
function lightsOf(options: Solid3DOptions, view: View, time: number): { light: FrameLight; shadows: number[] } {
    const list = read(options.lights ?? [], time)
    if (!Array.isArray(list)) return { light: lightOf(options, view, time), shadows: [] }
    const read1 = list.map((lamp) => read(lamp, time)), wants = read1.map((lamp) => lamp && typeof lamp === 'object' && lamp.shadow === true)
    const light = lightOf({ ...options, lights: read1.map((lamp) => (lamp && typeof lamp === 'object' ? { ...lamp, shadow: false } : lamp)) }, view, time)
    // A lamp with no strength is not in the list.
    const shadows: number[] = []
    let at = 0
    read1.forEach((lamp, i) => { if (lamp.strength === 0) return; if (wants[i]) shadows.push(at); at++ })
    return { light, shadows }
}

/** What the GPU draws of parts at a time, or null when nothing of them is on the picture. */
export function describe(list: readonly Part3D[], options: Solid3DOptions & Gpu3DOptions, width: number, height: number, time: number, detail: number, samples: number): GpuFrame | null {
    const view = viewOf(options, time), shutter = checkShutter('solid3d', options.shutter ?? 0), { found, bodies, shown } = walk(list, time, shutter), { light, shadows } = lightsOf(options, view, time)
    const air = airOf(options.air, time, Math.hypot(...sub(read(options.target, time), view.eye)))
    if (found.length === 0 && bodies.length === 0 && !air) return null

    const skins = new Skins(time), bases = found.map(({ part }) => meshOf(part.mesh!)), painted = (part: Part3D): false | 'each' | 'own' => (part instanceof Instances3D ? 'own' : part.mesh!.c ? 'each' : false)
    const surfaces = found.map(({ part }) => materialOf(part.material!, time, part.mesh!.closed, painted(part)))
    const color = (part: Part3D) => linear(read(part.material!.color, time))

    // What moves while the shutter is open: the camera, the parts, and the points of a mesh that changes.
    const views: View[] = [view], ends: { m: Pose3D; live: { p: Float32Array; n: Float32Array } | null }[][] = [], fieldEnds: Pose3D[][] = [], times: TimeAt[] = [], fieldTimes: TimeAt[] = []
    const opens = shutter > 0 || found.some((one) => one.shutter > 0) || bodies.some((one) => one.shutter > 0)
    const viewAt = (at: number) => viewOf(options, at), spans = opens ? spansOf({ list, shutter, time, viewAt, shown }) : FULL
    let camera = false
    /** The meshes go back to the time of the frame, for those who ask for it after this. */
    const back = () => placesAt(list, time, 0, FULL, shown, 0.5, () => {}, () => {}, () => false)
    if (opens) {
        for (const f of [0, 0.5, 1]) {
            const here: (typeof ends)[number] = [], there: Pose3D[] = []
            placesAt(list, time, shutter, spans, shown, f, (index, part, m, timeAt) => {
                const base = bases[index]!, live = found[index]!.shutter > 0 && !(part instanceof Instances3D) && !(same(base.p, part.mesh!.p) && same(base.n, part.mesh!.n))
                here[index] = { m, live: live ? { p: part.mesh!.p.slice(), n: part.mesh!.n.slice() } : null }
                times[index] = timeAt
            }, (index, m, timeAt) => { there[index] = m; fieldTimes[index] = timeAt }, () => false)
            ends.push(here)
            fieldEnds.push(there)
        }
        back()
        if (shutter > 0) {
            const { now } = clock, [from, to] = spans.camera, at = (f: number) => { clock.now = momentOf(time, shutter, from + (to - from) * f); try { return viewAt(clock.now) } finally { clock.now = now } }
            const flat = (v: View) => [...v.eye, ...v.right, ...v.up, ...v.forward, v.lens, v.cx, v.cy], here = flat(view)
            camera = [0, 0.5, 1].some((f) => flat(at(f)).some((n, k) => Math.abs(n - here[k]!) > 1e-9))
            if (camera) { views.length = 0; for (let s = 0; s < samples; s++) views.push(at((s + 0.5) / samples)) }
        }
    }
    const many = found.map((one, index): Many[] | null => {
        if (!(one.part instanceof Instances3D)) return null
        const part = one.part, surface = surfaces[index]!, base = color(part)
        if (!(one.shutter > 0)) return [manyOf(part, one.m, surface, base, time)]
        const { now } = clock, rigs = ends.map((end) => end[index]!.m)
        const three = [0, 0.5, 1].map((f) => { const t = times[index]!(f); clock.now = t; try { return manyOf(part, STILL, surface, base, t) } finally { clock.now = now } })
        steady(three[0]!, three[1]!, three[2]!, copyOf(part.mesh!).r)
        const all = three.map((set, k) => onRig(set, rigs[k]!))
        return same(all[0]!.m, all[1]!.m) && same(all[1]!.m, all[2]!.m) ? [all[1]!] : all
    })
    const lives = found.map((_, index) => (ends.some((end) => end[index]!.live) ? ends.map((end) => end[index]!.live ?? { p: bases[index]!.p, n: bases[index]!.n }) : null))
    const moves = found.map((one, index) => ends.some((end) => moved(end[index]!.m, one.m)))
    const fieldMoves = bodies.map((one, index) => fieldEnds.some((end) => moved(end[index]!, one.m)))
    const changes = bodies.map((one) => one.shutter > 0 && (one.part.timed || Object.values(one.part.field.uniforms ?? {}).some((value) => typeof value === 'function')))
    const moving = camera || changes.some(Boolean) || moves.some(Boolean) || lives.some(Boolean) || many.some((sets) => sets !== null && sets.length > 1) || fieldMoves.some(Boolean)
    const moments = moving ? samples : 1
    const places = found.map(({ m }, index) => { if (!moves[index]) return Float32Array.from(m); return new Float32Array(moments * 12) }), fieldPlaces = bodies.map(({ m }, index) => (fieldMoves[index] ? new Float32Array(moments * 12) : Float32Array.from(m)))
    if (moves.some(Boolean) || fieldMoves.some(Boolean)) {
        // A mesh that changes is slow to ask for, and it goes a short way: it is in a line between the start and the end.
        for (let s = 0; s < moments; s++) placesAt(list, time, shutter, spans, shown, (s + 0.5) / moments, (index, _part, m) => { if (moves[index]) places[index]!.set(m, s * 12) }, (index, m) => { if (fieldMoves[index]) fieldPlaces[index]!.set(m, s * 12) }, (index) => !moves[index] || lives[index] !== null)
        back()
        found.forEach((_, index) => {
            if (!moves[index] || !lives[index] || found[index]!.part.parts.length > 0) return
            for (let s = 0; s < moments; s++) { const f = (s + 0.5) / moments, a = ends[f < 0.5 ? 0 : 1]![index]!.m, b = ends[f < 0.5 ? 1 : 2]![index]!.m, k = f < 0.5 ? f * 2 : f * 2 - 1; for (let j = 0; j < 12; j++) places[index]![s * 12 + j] = a[j]! + (b[j]! - a[j]!) * k }
        })
    }

    const placed = found.map((one, index) => ({ ...one, mesh: one.part.mesh!, base: bases[index]!, surface: surfaces[index]!, many: many[index]!, casts: one.part.material!.shadow !== false && surfaces[index]!.catcher === null && !surfaces[index]!.clear }))
    const fields = bodies.map((one, index) => {
        return fieldOf(one.part, one.key, fieldPlaces[index]!, time, changes[index] && moments > 1 ? Array.from({ length: moments }, (_, s) => fieldTimes[index]!((s + 0.5) / moments)) : [time])
    })
    const edges = views.length > 1 ? [views[0]!, views[views.length >> 1]!, views[views.length - 1]!] : views

    // The part of the picture that has something on it.
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, nearest = Infinity, farthest = 0
    const put = (low: Vec3, high: Vec3, m: ArrayLike<number>, o: number) => {
        for (const eye of edges) {
            let behind = false
            for (let k = 0; k < 8; k++) {
                const x = k & 1 ? high[0] : low[0], y = k & 2 ? high[1] : low[1], z = k & 4 ? high[2] : low[2]
                const q: Vec3 = [m[o]! * x + m[o + 1]! * y + m[o + 2]! * z + m[o + 3]! - eye.eye[0], m[o + 4]! * x + m[o + 5]! * y + m[o + 6]! * z + m[o + 7]! - eye.eye[1], m[o + 8]! * x + m[o + 9]! * y + m[o + 10]! * z + m[o + 11]! - eye.eye[2]], d = dot(q, eye.forward)
                if (d < nearest) nearest = d
                if (d > farthest) farthest = d
                if (d <= eye.near) { behind = true; continue }
                const w = eye.lens / d, px = eye.cx + dot(q, eye.right) * w, py = eye.cy - dot(q, eye.up) * w
                if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py
            }
            if (behind) { x0 = y0 = -Infinity; x1 = y1 = Infinity }
        }
    }
    const boxes = placed.map(({ base, many: sets, m }, index): { low: Vec3; high: Vec3; many: boolean } => {
        if (!sets) {
            const all = places[index]!
            let { low, high } = base
            for (const live of lives[index] ?? []) { const l = [...low] as [number, number, number], h = [...high] as [number, number, number]; for (let k = 0; k < live.p.length; k++) { const c = k % 3; l[c] = Math.min(l[c]!, live.p[k]!); h[c] = Math.max(h[c]!, live.p[k]!) } low = l; high = h }
            for (let o = 0; o < all.length; o += moves[index] && all.length > 60 ? Math.max(12, Math.floor(all.length / 60) * 12) : 12) put(low, high, all, o)
            if (moves[index]) put(low, high, all, all.length - 12)
            return { low, high, many: false }
        }
        // The box of many things is in the scene.
        const low: [number, number, number] = [Infinity, Infinity, Infinity], high: [number, number, number] = [-Infinity, -Infinity, -Infinity], whole = copyOf(found[index]!.part.mesh!)
        for (const { count, m: list } of sets) for (let i = 0, o = 0; i < count; i++, o += 12) {
            const r = radiusAt(list, o) * whole.r
            if (r === 0) continue
            for (let c = 0; c < 3; c++) { const v = list[o + c * 4]! * whole.x + list[o + c * 4 + 1]! * whole.y + list[o + c * 4 + 2]! * whole.z + list[o + c * 4 + 3]!; if (v - r < low[c]!) low[c] = v - r; if (v + r > high[c]!) high[c] = v + r }
        }
        if (low[0] <= high[0]) put(low, high, STILL, 0)
        void m
        return { low, high, many: true }
    })
    for (const body of fields) for (let o = 0; o < body.places.length; o += 12) put(body.low, body.high, body.places, o)
    if (air) { x0 = y0 = -Infinity; x1 = y1 = Infinity }
    const focus = focusOf(options, views, time), far = moments > 1 ? Math.max(0, ...boxes.map((box, index) => Math.max(moves[index] || camera ? wayOf(box, box.many ? null : places[index]!, views, width, height) : 0, lives[index] ? liveWay(lives[index]!, ends.map((end) => end[index]!.m), view, width) : 0))) * detail : 0
    // What is out of focus is wider than it is: the nearest thing, or the farthest.
    const wide = focus ? Math.max(...focus.far.map((far, s) => focus.open * views[s]!.lens * Math.max(...[nearest, farthest].map((d) => Math.abs(1 / Math.max(view.near, d) - 1 / far))))) : 0, pad = Math.min(width, wide + 1)
    x0 = Math.max(Math.floor(x0 - pad) - 1, -Math.ceil(width / 2)); x1 = Math.min(Math.ceil(x1 + pad) + 1, Math.ceil(width / 2))
    y0 = Math.max(Math.floor(y0 - pad) - 1, -Math.ceil(height / 2)); y1 = Math.min(Math.ceil(y1 + pad) + 1, Math.ceil(height / 2))
    if (!(x1 > x0) || !(y1 > y0)) return null
    const w = Math.max(1, Math.round((x1 - x0) * detail)), h = Math.max(1, Math.round((y1 - y0) * detail)), frame = { x0, y0, w, h, detail }

    const meshes = new Map<number, GpuMesh>(), use = (mesh: GpuMesh) => { meshes.set(mesh.id, mesh); return mesh }
    const parts = placed.map((one, index): GpuPart => {
        const { part, surface, many: sets } = one, material = part.material!, casts = one.casts
        return {
            key: one.key, mesh: use(one.base), live: lives[index]!, material: numbersOf(surface, surface.painted), clear: surface.clear !== undefined, glass: surface.glass, casts, lampCasts: casts && (sets !== null || !(surface.glow > 0)), mirror: surface.mirror > 0,
            moves: moves[index]! || lives[index] !== null || (sets !== null && sets.length > 1), places: places[index]!,
            skin: skinOf(skins, material, one.base, surface, sets, places[index]!, edges, frame),
            many: sets ? manyFor(part as Instances3D, sets, edges, frame, use, surface.clear !== undefined ? view : null) : null,
        }
    })
    const eyes = views.map((one): View => ({ ...one, near: Math.max(one.near, Math.min(nearest * 0.9, 1e6)) }))
    const soft = Math.max(0, options.soft ?? 0.03), strong = light.sun.some((c) => c > 0)
    const casters = placed.map((one, index) => ({ ...boxes[index]!, places: places[index]!, casts: one.casts }))
    const bodiesAt = fields.map((body) => ({ low: body.low, high: body.high, places: body.places, casts: body.casts, many: false }))
    const mirror = mirrorOf(placed.map(({ mesh, m, surface }) => ({ mesh, m, surface, casts: false, many: null, shutter: 0 })), view)
    return {
        ...frame, samples, moments, far, blur: focus ? blurOf(boxes.map((box, index) => ({ ...box, places: places[index]! })), focus, views, time) * detail : 0, cameras: eyes, focus, meshes: [...meshes.values()], parts, fields, light, shadows, soft, corners: cornersOf(options.corners), exposure: read(options.exposure ?? 1, time), film: toneOf(options) === 'film',
        sun: strong ? sunFit([...casters, ...bodiesAt], light.to, edges, frame, soft, air?.far) : null, mirror, air, time, order: orderOf(parts, view), mirrorOrder: mirror ? orderOf(parts, behind(view, mirror)) : NO_ORDER, skins,
    }
}

function toneOf({ tone = 'plain' }: Solid3DOptions): 'plain' | 'film' {
    if (tone === 'plain' || tone === 'film') return tone
    throw new Error(`solid3d: the tone is ${shown(tone)}. Give 'plain' for the colors as you give them, or 'film' for the contrast of a film`)
}

/** The sharp plane of the lens and how wide it is open. A lens with no aperture sees all things sharp. */
function focusOf(options: Solid3DOptions & Gpu3DOptions, views: readonly View[], time: number): GpuFrame['focus'] {
    const open = read(options.aperture ?? 0, time), at = read(options.focus ?? options.target, time), place = Array.isArray(at) && at.length === 3 && at.every(Number.isFinite)
    if (!(typeof open === 'number' && Number.isFinite(open) && open >= 0)) throw new Error(`solid3d: the aperture is ${shown(open)}. Give how wide the lens is open, as a radius in units of the scene, such as 0.03`)
    if (!place && !(typeof at === 'number' && at > 0 && Number.isFinite(at))) throw new Error(`solid3d: the focus is ${shown(at)}. Give the point that is sharp, such as [0, 0, 1], or its distance from the eye`)
    if (open === 0) return null
    return { open, far: views.map((view) => Math.max(view.near * 2, place ? dot(sub(at as Vec3, view.eye), view.forward) : at as number)) }
}

/** The widest blur of a thing that is not close to the eye, in stage pixels. */
function blurOf(boxes: readonly { low: Vec3; high: Vec3; many: boolean; places: ArrayLike<number> }[], { far, open }: NonNullable<GpuFrame['focus']>, views: readonly View[], _time: number): number {
    const view = views[views.length >> 1]!, sharp = far[far.length >> 1]!
    let most = 0
    for (const box of boxes) for (let k = 0; k < 8; k++) {
        const x = k & 1 ? box.high[0] : box.low[0], y = k & 2 ? box.high[1] : box.low[1], z = k & 4 ? box.high[2] : box.low[2], m = box.many ? STILL : box.places
        const d = dot([m[0]! * x + m[1]! * y + m[2]! * z + m[3]! - view.eye[0], m[4]! * x + m[5]! * y + m[6]! * z + m[7]! - view.eye[1], m[8]! * x + m[9]! * y + m[10]! * z + m[11]! - view.eye[2]], view.forward)
        // A floor goes to the eye, and what is there is off the picture.
        if (d > sharp * 0.3) most = Math.max(most, open * view.lens * Math.abs(1 / d - 1 / sharp))
    }
    return most
}

const radiusAt = (m: ArrayLike<number>, o: number) => Math.sqrt(Math.max(m[o]! ** 2 + m[o + 4]! ** 2 + m[o + 8]! ** 2, m[o + 1]! ** 2 + m[o + 5]! ** 2 + m[o + 9]! ** 2, m[o + 2]! ** 2 + m[o + 6]! ** 2 + m[o + 10]! ** 2))

/** The stage pixels that the points of a mesh that changes go, in a line from the start to the end. */
function liveWay(live: readonly { p: Float32Array }[], m: readonly Pose3D[], { eye, forward, right, up, lens }: View, width: number): number {
    let most = 0
    const on = (p: Float32Array, k: number, a: Pose3D): [number, number] | null => { const q: Vec3 = [a[0] * p[k]! + a[1] * p[k + 1]! + a[2] * p[k + 2]! + a[3] - eye[0], a[4] * p[k]! + a[5] * p[k + 1]! + a[6] * p[k + 2]! + a[7] - eye[1], a[8] * p[k]! + a[9] * p[k + 1]! + a[10] * p[k + 2]! + a[11] - eye[2]], d = dot(q, forward); return d > 0.05 ? [dot(q, right) * lens / d, dot(q, up) * lens / d] : null }
    for (let k = 0, step = Math.max(3, Math.floor(live[0]!.p.length / 3 / 200) * 3); k < live[0]!.p.length; k += step) { const a = on(live[0]!.p, k, m[0]!), b = on(live[2]!.p, k, m[2]!); if (a && b) most = Math.max(most, Math.hypot(a[0] - b[0], a[1] - b[1])) }
    return Math.min(width, most)
}

/** The stage pixels that the corners of a box go, over all moments. */
function wayOf(box: { low: Vec3; high: Vec3 }, places: Float32Array | null, views: readonly View[], width: number, height: number): number {
    const count = Math.max(views.length, places ? places.length / 12 : 1), step = Math.max(1, Math.floor(count / 16))
    let most = 0
    for (let k = 0; k < 8; k++) {
        const x = k & 1 ? box.high[0] : box.low[0], y = k & 2 ? box.high[1] : box.low[1], z = k & 4 ? box.high[2] : box.low[2]
        let sum = 0, px = NaN, py = NaN
        for (let s = 0; s < count; s += step) {
            const m = places ?? STILL, o = places ? Math.min(places.length / 12 - 1, s) * 12 : 0, { eye, right, up, forward, lens, cx, cy } = views[Math.min(views.length - 1, s)]!
            const q: Vec3 = [m[o]! * x + m[o + 1]! * y + m[o + 2]! * z + m[o + 3]! - eye[0], m[o + 4]! * x + m[o + 5]! * y + m[o + 6]! * z + m[o + 7]! - eye[1], m[o + 8]! * x + m[o + 9]! * y + m[o + 10]! * z + m[o + 11]! - eye[2]], d = dot(q, forward)
            if (d < 0.05) { px = NaN; continue }
            // The way that is far off the picture does not count.
            const ax = Math.max(-width, Math.min(width, cx + dot(q, right) * lens / d)), ay = Math.max(-height, Math.min(height, cy - dot(q, up) * lens / d))
            if (!Number.isNaN(px)) sum += Math.hypot(ax - px, ay - py)
            px = ax; py = ay
        }
        most = Math.max(most, sum * (1 + step / count))
    }
    return most
}

type Region = { x0: number; y0: number; w: number; h: number; detail: number }

/** Many things in the order of their meshes: those on the picture, and those that throw a shadow. */
function manyFor(part: Instances3D, sets: readonly Many[], views: readonly View[], { x0, y0, w, h, detail }: Region, use: (mesh: GpuMesh) => GpuMesh, clear: View | null): GpuMany {
    const middle = sets[sets.length >> 1]!, { count, m } = middle, whole = copyOf(part.mesh!), levels = new Levels(part.mesh!), seen = new Map<Mesh3D, number[]>(), all = new Map<Mesh3D, number[]>()
    const into = (map: Map<Mesh3D, number[]>, mesh: Mesh3D, i: number) => { const list = map.get(mesh); if (list) list.push(i); else map.set(mesh, [i]) }
    const right = x0 + w / detail, bottom = y0 + h / detail
    for (let i = 0, o = 0; i < count; i++, o += 12) {
        const size = radiusAt(m, o), r = size * whole.r
        if (size === 0) continue
        const cx = m[o]! * whole.x + m[o + 1]! * whole.y + m[o + 2]! * whole.z + m[o + 3]!, cy = m[o + 4]! * whole.x + m[o + 5]! * whole.y + m[o + 6]! * whole.z + m[o + 7]!, cz = m[o + 8]! * whole.x + m[o + 9]! * whole.y + m[o + 10]! * whole.z + m[o + 11]!
        let most = 0
        for (const { eye, right: rx, up, forward, lens, cx: mx, cy: my } of views) {
            const x = cx - eye[0], y = cy - eye[1], z = cz - eye[2], d = x * forward[0] + y * forward[1] + z * forward[2]
            if (d + r <= 0) continue
            if (d - r <= 0.1) { most = 1e6; break }
            const k = lens / d, px = mx + (x * rx[0] + y * rx[1] + z * rx[2]) * k, py = my - (x * up[0] + y * up[1] + z * up[2]) * k, pr = r * lens / (d - r) * 1.1 + 2
            if (px + pr < x0 || px - pr > right || py + pr < y0 || py - pr > bottom) continue
            most = Math.max(most, size * k * detail * 2)
        }
        if (most > 0) into(seen, levels.at(most).mesh, i)
        into(all, levels.at(size * 60 / Math.max(1e-6, whole.r * 2)).mesh, i)
    }
    const cut = (map: Map<Mesh3D, number[]>) => [...map.entries()].map(([mesh, list]) => ({ mesh, list }))
    let rows = cut(seen), far: Float32Array | null = null
    const casts = cut(all)
    if (clear) {
        // From far to near, whatever their meshes are.
        const { eye, forward } = clear, depth = (i: number) => dot([m[i * 12]! * whole.x + m[i * 12 + 1]! * whole.y + m[i * 12 + 2]! * whole.z + m[i * 12 + 3]! - eye[0], m[i * 12 + 4]! * whole.x + m[i * 12 + 5]! * whole.y + m[i * 12 + 6]! * whole.z + m[i * 12 + 7]! - eye[1], m[i * 12 + 8]! * whole.x + m[i * 12 + 9]! * whole.y + m[i * 12 + 10]! * whole.z + m[i * 12 + 11]! - eye[2]], forward)
        const sorted = rows.flatMap(({ mesh, list }) => list.map((i) => ({ mesh, i, d: depth(i) }))).sort((a, b) => b.d - a.d || a.i - b.i)
        rows = []
        for (const { mesh, i } of sorted) { const open = rows[rows.length - 1]; if (open?.mesh === mesh) open.list.push(i); else rows.push({ mesh, list: [i] }) }
        far = Float32Array.from(sorted, ({ d }) => d)
    }
    const total = [...rows, ...casts].reduce((sum, { list }) => sum + list.length, 0)
    const places = sets.map(() => new Float32Array(total * 12)), color = new Float32Array(total * 4)
    let at = 0
    const lay = ({ mesh, list }: { mesh: Mesh3D; list: number[] }) => {
        const from = at
        for (const i of list) {
            sets.forEach((set, k) => places[k]!.set(set.m.subarray(i * 12, i * 12 + 12), at * 12))
            color.set(middle.color.subarray(i * 4, i * 4 + 4), at * 4)
            at++
        }
        return { mesh: use(meshOf(mesh)), from, count: list.length }
    }
    return { count: total, places, color, levels: rows.map(lay), casts: casts.map(lay), far }
}

/** The colors of a texture, for the places of the parts that use it. */
function skinOf(skins: Skins, material: Material3D, mesh: GpuMesh, surface: Surface, many: readonly Many[] | null, places: Float32Array, views: readonly View[], frame: Region): SkinUse | null {
    if (!surface.texture && !material.clear) return null
    return skins.use(surface.texture, material.clear, mesh, many ? many[many.length >> 1]!.m : places, many ? many[many.length >> 1]!.count : places.length / 12, views, frame)
}

const NO_ORDER: GpuOrder = { part: new Int32Array(0), at: new Int32Array(0), draws: [] }
/** The most draws of what is clear. */
const DRAWS = 96
/** The triangles and the things of clear parts from far to near, as the eye sees them. */
function orderOf(parts: readonly GpuPart[], view: View): GpuOrder {
    const list = parts.map((part, index) => ({ part, index })).filter(({ part }) => part.clear && !part.many), total = list.reduce((sum, { part }) => sum + part.mesh.i.length / 3, 0)
    const part = new Int32Array(total), at = new Int32Array(total), depth = new Float32Array(total), { eye, forward } = view
    let k = 0
    for (const { part: one, index } of list) {
        const { p, i } = one.mesh, m = one.places, o = one.moves && m.length > 12 ? (m.length / 24 | 0) * 12 : 0
        // How far a point of the mesh is along the way of the eye, as one plane.
        const a = m[o]! * forward[0] + m[o + 4]! * forward[1] + m[o + 8]! * forward[2], b = m[o + 1]! * forward[0] + m[o + 5]! * forward[1] + m[o + 9]! * forward[2], c = m[o + 2]! * forward[0] + m[o + 6]! * forward[1] + m[o + 10]! * forward[2], d = (m[o + 3]! - eye[0]) * forward[0] + (m[o + 7]! - eye[1]) * forward[1] + (m[o + 11]! - eye[2]) * forward[2]
        // The eye, from the mesh. What looks away on a closed mesh is hidden by the rest of it.
        const { n, closed } = one.mesh, at3 = closed ? from(m, o, eye) : null, away = (q: number) => (p[q]! - at3![0]) * n[q]! + (p[q + 1]! - at3![1]) * n[q + 1]! + (p[q + 2]! - at3![2]) * n[q + 2]! > 0
        for (let t = 0; t < i.length; t += 3) {
            let sum = 0
            if (at3 && away(i[t]! * 3) && away(i[t + 1]! * 3) && away(i[t + 2]! * 3)) continue
            for (let j = 0; j < 3; j++) { const q = i[t + j]! * 3; sum += a * p[q]! + b * p[q + 1]! + c * p[q + 2]! + d }
            part[k] = index; at[k] = t; depth[k++] = sum
        }
    }
    const order = new Uint32Array(k).map((_, n) => n).sort((x, y) => depth[y]! - depth[x]! || x - y)
    return { part: Int32Array.from(order, (n) => part[n]!), at: Int32Array.from(order, (n) => at[n]!), draws: drawsOf(parts, Float32Array.from(order, (n) => depth[n]! / 3)) }
}

/** The triangles, and the things of each part that is many, are from far to near. This puts the lists in each other. */
function drawsOf(parts: readonly GpuPart[], triangles: Float32Array): GpuOrder['draws'] {
    const lists = [{ part: -1, far: triangles, runs: [{ mesh: null as GpuMesh | null, from: 0, count: triangles.length }], at: 0, run: 0 }]
    parts.forEach((part, index) => { if (part.clear && part.many?.far) lists.push({ part: index, far: part.many.far, runs: part.many.levels, at: 0, run: 0 }) })
    const some = lists.filter(({ far }) => far.length > 0)
    if (some.length === 0) return []
    for (let step = 0; ; step = step === 0 ? Math.max(1e-6, (Math.max(...some.map(({ far }) => far[0]!)) - Math.min(...some.map(({ far }) => far[far.length - 1]!))) / DRAWS) : step * 2) {
        const draws: GpuOrder['draws'] = []
        for (const one of some) { one.at = 0; one.run = 0 }
        for (;;) {
            const open = some.filter(({ at, far }) => at < far.length)
            if (open.length === 0) return draws
            // The list whose next thing is the farthest goes on until another one has something that is farther, by more than a step.
            const next = open.reduce((a, b) => (b.far[b.at]! > a.far[a.at]! ? b : a)), limit = Math.max(-Infinity, ...open.filter((one) => one !== next).map(({ far, at }) => far[at]!)) - step
            while (next.at < next.far.length && next.far[next.at]! >= limit) {
                const { mesh, from, count } = next.runs[next.run]!, end = from + count
                let to = next.at
                while (to < end && next.far[to]! >= limit) to++
                draws.push({ part: next.part, mesh, from: next.at, count: to - next.at })
                next.at = to
                if (to === end) next.run++
            }
            if (draws.length > DRAWS && step < 1e9 && some.length > 1) break
        }
    }
}
