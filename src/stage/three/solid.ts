/**
 * Solids: meshes in space with a light, shadows and materials, drawn as a picture. Each pixel has its own depth, so
 * parts go through each other in the right order, and its own light, so a round thing is round. The picture is made
 * in plain numbers, with no GPU, so each machine draws the same one.
 */
import { Node, objectName } from '../node'
import type { Block } from '../layout'
import { parseColor, toPaint, type ColorInput, type Rgba } from '../color'
import { apply, matScale, rectPath, type Vec } from '../geometry'
import { clock } from '../track'
import type { PixelImage } from '../pixels'
import { isPose, mulPose, normalMatrix, STILL, type Mesh3D, type Pose3D } from './mesh'
import type { Vec3 } from './index'

export interface Material3D {
    color: ColorInput
    /** How rough it is, from 0, a mirror, to 1, chalk. Defaults to 0.7. */
    rough?: number
    /** How much it is a metal, from 0 to 1. */
    metal?: number
    /** How much light goes through it, such as a cloth with the sun behind it. From 0 to 1. */
    through?: number
    /** How much of its color it gives without any light. */
    glow?: number
    /** Multiply the color at a place of the surface, such as a weave, ribs or grain. Give a number, or three for red, green and blue. */
    texture?: (u: number, v: number, time: number) => number | readonly [number, number, number]
    /** A clear material: a propeller in motion, glass, smoke. From 0 to 1 at a place of the surface. It throws no shadow. */
    clear?: (u: number, v: number, time: number) => number
    /** It shows only the shadow that falls on it, in its color: the ground of a picture. How dark the shadow is, from 0 to 1, or true for 0.6. With 0 it shows nothing. */
    catcher?: boolean | number
    /** Set to false for a part that throws no shadow. */
    shadow?: boolean
}

type Moving<T> = T | ((time: number) => T)
const read = <T>(value: Moving<T>, time: number): T => (typeof value === 'function' ? (value as (time: number) => T)(time) : value)

/** A mesh with its material, or parts that move together. */
export class Part3D {
    readonly parts: Part3D[] = []
    /** The rig that it was put in last, or null in the scene itself. A rig that mirrors it or lays it flat is a picture of it, and does not count. */
    rig: Part3D | null = null
    constructor(readonly mesh: Mesh3D | null, readonly material: Material3D | null, public pose: Moving<Pose3D> = STILL, public visible: Moving<boolean> = true) {
        if (typeof pose !== 'function' && !isPose(pose)) throw new Error(`part3d: the place is ${shown(pose)}. Give pose3d({ at: [x, y, z], turn: [a, b, c] }), or a function of the time that gives one`)
    }
    add(...parts: Part3D[]): this {
        for (const part of parts) {
            this.parts.push(isPart('rig3d', part))
            if (typeof this.pose === 'function' || isUpright(this.pose)) part.rig = this
        }
        return this
    }
    /** A copy with parts of its own. Meshes and materials are shared. */
    clone(): Part3D {
        return new Part3D(this.mesh, this.material, this.pose, this.visible).add(...this.parts.map((part) => part.clone()))
    }
}

/** Does a place keep the shape of what is in it, and not mirror it or lay it flat? */
export function isUpright(m: Pose3D): boolean {
    const size = Math.max(Math.hypot(m[0], m[4], m[8]), Math.hypot(m[1], m[5], m[9]), Math.hypot(m[2], m[6], m[10]))
    return m[0] * (m[5] * m[10] - m[6] * m[9]) - m[1] * (m[4] * m[10] - m[6] * m[8]) + m[2] * (m[4] * m[9] - m[5] * m[8]) > 0.02 * size ** 3
}
const shown = (value: unknown) => { try { return JSON.stringify(value)?.slice(0, 60) ?? String(value) } catch { return String(value) } }
function isPart(what: string, value: unknown): Part3D {
    if (value instanceof Part3D) return value
    throw new Error(`${what}: a part is ${Array.isArray(value) ? 'a list' : value && typeof value === 'object' && 'p' in value ? 'a mesh with no material' : shown(value)}. Give part3d(mesh, material, pose), or rig3d([...], pose) for parts that move together`)
}

/** A mesh with a material and a place. The place is a `pose3d`, or a function of the time of the film that gives one. */
export function part3d(mesh: Mesh3D, material: Material3D, pose: Moving<Pose3D> = STILL): Part3D {
    if (!mesh || !(mesh.p instanceof Float32Array) || !(mesh.i instanceof Uint32Array)) throw new Error(`part3d: the mesh is ${shown(mesh)}. Give a mesh, such as mesh3d.box(1, 1, 1) or mesh3d.tube(points, 0.1)`)
    if (!material || typeof material !== 'object' || material.color === undefined) throw new Error(`part3d: the material is ${shown(material)}. Give one with a color, such as { color: '#c79a5e', rough: 0.5 }`)
    for (const name of ['texture', 'clear'] as const) if (material[name] !== undefined && typeof material[name] !== 'function') throw new Error(`part3d: ${name} is ${shown(material[name])}. Give a function of the place on the surface, such as (u, v) => ${name === 'clear' ? '0.4' : '0.9 + 0.1 * Math.sin(v * 40)'}`)
    return new Part3D(mesh, material, pose)
}

/** Parts that move together. The place can be a function of the time of the film. */
export function rig3d(parts: readonly Part3D[], pose: Moving<Pose3D> = STILL): Part3D {
    if (!Array.isArray(parts)) throw new Error(`rig3d: the parts are ${shown(parts)}. Give a list of them: rig3d([wheel, axle], pose3d({ at: [0, 0, 1] }))`)
    return new Part3D(null, null, pose).add(...parts)
}

export interface Solid3DOptions {
    /** The place of the camera, in units of the scene. z is up. */
    eye: Moving<Vec3>
    target: Moving<Vec3>
    /** Turn the camera around its own line of sight, in radians. */
    roll?: Moving<number>
    /** How long the lens is, in stage pixels. 1680 is a normal view. */
    lens?: Moving<number>
    /** Where on the stage the target is, from the place of the node. */
    center?: Moving<Vec>
    /** The size of the picture on the stage. Defaults to the frame. */
    width?: number
    height?: number
    /** Pixels of the picture for each pixel of the stage. 2 is sharp at 3840 by 2160. Defaults to 2. */
    detail?: number
    sun?: Moving<{ from: Vec3; color?: ColorInput; strength?: number }>
    /** The light from above, from the side and from below, and what a metal reflects. */
    sky?: Moving<{ top?: ColorInput; horizon?: ColorInput; ground?: ColorInput; strength?: number }>
    /** Distance in which the color of the air takes over, and that color. */
    fog?: Moving<{ color: ColorInput; from: number; to: number } | null>
    /** How light the picture is. At 1, a surface that looks to the sun has its own color. */
    exposure?: Moving<number>
    /** What becomes of the light on its way to the screen. 'plain' keeps the colors that you give. 'film' has the contrast of a film, and bright colors go to a warm white. Defaults to 'plain'. */
    tone?: 'plain' | 'film'
    /** How dark corners and folds are, from 0 to 1, and how far their dark reaches, in units of the scene. Defaults to 0.6 and 0.2. */
    corners?: number | { strength?: number; reach?: number }
    /** How soft the edge of a shadow is, in units of the scene. Defaults to 0.03. */
    soft?: number
    /** Samples in each direction of a pixel, for edges. Defaults to 2. */
    smooth?: number
}

// ── Color ───────────────────────────────────────────────────────────────────

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => Math.pow(i / 255, 2.2))
const linear = (input: ColorInput): [number, number, number] => {
    const paint = toPaint(typeof input === 'string' ? parseColor(input) : input) as Rgba
    return [0, 1, 2].map((k) => LINEAR[Math.max(0, Math.min(255, Math.round(paint[k]!)))]!) as [number, number, number]
}
const STEPS = 4096
/** Plain light to a byte, in 64 parts of a level. */
const SHOW = Uint16Array.from({ length: STEPS + 1 }, (_, i) => Math.round(Math.pow(i / STEPS, 1 / 2.2) * 255 * 64))

/** The curve of a film, for light from 0 to 4, in the same parts (the fit of Narkowicz to ACES). */
const FILM = Uint16Array.from({ length: STEPS + 1 }, (_, i) => {
    const x = i / STEPS * 4, y = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)
    return Math.round(Math.pow(Math.min(1, y), 1 / 2.2) * 255 * 64)
})

/**
 * Light for a screen. A color that is not brighter than the screen stays as it is, and a brighter one goes to white
 * with a shoulder, so that a cloth in the sun keeps its form (the PBR neutral curve of Khronos).
 */
function shoulder(c: Float32Array): void {
    const low = Math.min(c[0]!, c[1]!, c[2]!), offset = low < 0.08 ? low - 6.25 * low * low : 0.04
    c[0]! -= offset; c[1]! -= offset; c[2]! -= offset
    const peak = Math.max(c[0]!, c[1]!, c[2]!), start = 0.76
    if (peak < start) return
    const d = 1 - start, next = 1 - d * d / (peak + d - start), k = next / peak, g = 1 - 1 / (0.15 * (peak - next) + 1)
    for (let j = 0; j < 3; j++) c[j] = c[j]! * k * (1 - g) + next * g
}

// ── Buffers ─────────────────────────────────────────────────────────────────

/** Buffers that frames use in turn. They only grow. */
class Pool {
    private readonly kept = new Map<string, Float32Array | Int32Array | Float64Array>()
    float(name: string, size: number): Float32Array {
        let a = this.kept.get(name) as Float32Array | undefined
        if (!a || a.length < size) this.kept.set(name, a = new Float32Array(Math.ceil(size * 1.2)))
        return a
    }
    int(name: string, size: number): Int32Array {
        let a = this.kept.get(name) as Int32Array | undefined
        if (!a || a.length < size) this.kept.set(name, a = new Int32Array(Math.ceil(size * 1.2)))
        return a
    }
}
const pool = new Pool()

/** The most texels of a side of the shadow map, and the side of a tile of it. */
const SHADOW = 2048
const TILE = 16
/** What is nearer to the camera than this is cut. For a small thing that is near the camera it is less: a tenth of the way to the target. */
const NEAR = 0.05

interface Part { mesh: Mesh3D; surface: Surface; casts: boolean; m: Pose3D }

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (v: Vec3): Vec3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l] }

/** The camera at a time: where a point of the scene is on the picture. */
interface View { eye: Vec3; right: Vec3; up: Vec3; forward: Vec3; lens: number; cx: number; cy: number; near: number }

function viewOf(options: Solid3DOptions, time: number): View {
    const eye = read(options.eye, time), target = read(options.target, time), roll = read(options.roll ?? 0, time)
    if (![eye, target].every((q) => Array.isArray(q) && q.length === 3 && q.every(Number.isFinite))) throw new Error(`solid3d: the eye is ${shown(eye)} and the target is ${shown(target)}. Give points [x, y, z]`)
    if (Math.hypot(...sub(target, eye)) < 1e-9) throw new Error(`solid3d: the eye and the target are at one place, [${eye.join(', ')}], so the camera looks nowhere. Move one of them`)
    const forward = unit(sub(target, eye))
    let right = cross(forward, [0, 0, 1])
    if (Math.hypot(...right) < 1e-6) right = [1, 0, 0]
    right = unit(right)
    let up = cross(right, forward)
    if (roll) {
        const c = Math.cos(roll), s = Math.sin(roll), r = right, u = up
        right = [r[0] * c + u[0] * s, r[1] * c + u[1] * s, r[2] * c + u[2] * s]
        up = [u[0] * c - r[0] * s, u[1] * c - r[1] * s, u[2] * c - r[2] * s]
    }
    const [cx, cy] = read(options.center ?? [0, 0], time), lens = read(options.lens ?? 1680, time)
    if (!(lens > 0) || !Number.isFinite(lens)) throw new Error(`solid3d: the lens is ${shown(lens)}. Give its length in stage pixels, such as 1680`)
    return { eye, right, up, forward, lens, cx, cy, near: Math.min(NEAR, Math.hypot(...sub(target, eye)) * 0.1) }
}

/** The parts of a tree with their place in the scene. */
function collect(parts: readonly Part3D[], m: Pose3D, time: number, out: Part[]): void {
    for (const part of parts) {
        if (!read(part.visible, time)) continue
        const own = read(part.pose, time), at = own === STILL ? m : mulPose(m, own)
        if (part.mesh && part.material) {
            const surface = materialOf(part.material, part.mesh.closed)
            out.push({ mesh: part.mesh, surface, casts: part.material.shadow !== false && surface.catcher === null && !surface.clear, m: at })
        }
        collect(part.parts, at, time, out)
    }
}

/** All points and triangles of a frame, in one list. A triangle that goes behind the camera is cut. */
class Geometry {
    points = 0
    triangles = 0
    // The point in the scene, its normal, its texture place, and the place on the picture with one over its depth.
    x = new Float32Array(0)
    n = new Float32Array(0)
    uv = new Float32Array(0)
    s = new Float32Array(0)
    tri = new Int32Array(0)
    part = new Int32Array(0)
    /** The first point of each part. A cut adds points after those of its part. */
    start: number[] = []
    private room(points: number, triangles: number): void {
        if (this.x.length < points * 3) {
            const size = Math.ceil(points * 1.3)
            const grow = (a: Float32Array, k: number) => { const b = new Float32Array(size * k); b.set(a); return b }
            this.x = grow(this.x, 3); this.n = grow(this.n, 3); this.uv = grow(this.uv, 2); this.s = grow(this.s, 4)
        }
        if (this.part.length < triangles) {
            const size = Math.ceil(triangles * 1.3), t = new Int32Array(size * 3), p = new Int32Array(size)
            t.set(this.tri); p.set(this.part)
            this.tri = t; this.part = p
        }
    }
    fill(parts: readonly Part[], view: View): void {
        this.points = this.triangles = 0
        this.start = []
        parts.forEach((part, index) => this.addPart(part, index, view))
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
    private addPart({ mesh, m }: Part, index: number, view: View): void {
        const count = mesh.p.length / 3, base = this.points
        this.start[index] = base
        this.room(base + count + 64, this.triangles + mesh.i.length / 3 * 2)
        const [nx0, nx1, nx2, ny0, ny1, ny2, nz0, nz1, nz2, mirror] = normalMatrix(m)
        for (let k = 0; k < count; k++) {
            const o = k * 3, at = (base + k) * 3, x = mesh.p[o]!, y = mesh.p[o + 1]!, z = mesh.p[o + 2]!
            this.x[at] = m[0] * x + m[1] * y + m[2] * z + m[3]
            this.x[at + 1] = m[4] * x + m[5] * y + m[6] * z + m[7]
            this.x[at + 2] = m[8] * x + m[9] * y + m[10] * z + m[11]
            const a = mesh.n[o]!, b = mesh.n[o + 1]!, c = mesh.n[o + 2]!
            const nx = (nx0 * a + nx1 * b + nx2 * c) * mirror, ny = (ny0 * a + ny1 * b + ny2 * c) * mirror, nz = (nz0 * a + nz1 * b + nz2 * c) * mirror, l = 1 / (Math.hypot(nx, ny, nz) || 1)
            this.n[at] = nx * l; this.n[at + 1] = ny * l; this.n[at + 2] = nz * l
            this.uv[(base + k) * 2] = mesh.uv[k * 2]!
            this.uv[(base + k) * 2 + 1] = mesh.uv[k * 2 + 1]!
            this.place(base + k, view)
        }
        this.points += count
        const { eye, near } = view
        for (let t = 0; t < mesh.i.length; t += 3) {
            const a = base + mesh.i[t]!, b = base + mesh.i[t + 1]!, c = base + mesh.i[t + 2]!
            if (mesh.closed && this.away(a, eye) && this.away(b, eye) && this.away(c, eye)) continue
            const da = this.s[a * 4 + 3]!, db = this.s[b * 4 + 3]!, dc = this.s[c * 4 + 3]!
            if (da > near && db > near && dc > near) this.push(a, b, c, index)
            else if (da > near || db > near || dc > near) this.cut([a, b, c], index, view)
        }
    }
    private away(k: number, eye: Vec3): boolean {
        const o = k * 3
        return (this.x[o]! - eye[0]) * this.n[o]! + (this.x[o + 1]! - eye[1]) * this.n[o + 1]! + (this.x[o + 2]! - eye[2]) * this.n[o + 2]! > 0
    }
    private push(a: number, b: number, c: number, part: number): void {
        this.room(this.points, this.triangles + 4)
        const o = this.triangles * 3
        this.tri[o] = a; this.tri[o + 1] = b; this.tri[o + 2] = c
        this.part[this.triangles++] = part
    }
    /** Cut a triangle at the plane just in front of the camera. */
    private cut(list: readonly number[], part: number, view: View): void {
        const out: number[] = [], { near } = view
        list.forEach((k, at) => {
            const next = list[(at + 1) % 3]!, dk = this.s[k * 4 + 3]!, dn = this.s[next * 4 + 3]!
            if (dk > near) out.push(k)
            if (dk > near !== dn > near) {
                this.room(this.points + 2, this.triangles + 4)
                const t = (near * 1.001 - dk) / (dn - dk), made = this.points++
                for (let j = 0; j < 3; j++) {
                    this.x[made * 3 + j] = this.x[k * 3 + j]! + (this.x[next * 3 + j]! - this.x[k * 3 + j]!) * t
                    this.n[made * 3 + j] = this.n[k * 3 + j]! + (this.n[next * 3 + j]! - this.n[k * 3 + j]!) * t
                }
                for (let j = 0; j < 2; j++) this.uv[made * 2 + j] = this.uv[k * 2 + j]! + (this.uv[next * 2 + j]! - this.uv[k * 2 + j]!) * t
                // A point of the cut is in front of the camera, also when the numbers round it behind.
                this.place(made, view, near * 1.001)
                out.push(made)
            }
        })
        for (let k = 1; k + 1 < out.length; k++) this.push(out[0]!, out[k]!, out[k + 1]!, part)
    }
}
/** Lists of frames that are painted, for the next frames. */
const spare: Geometry[] = []

// ── Shadow ──────────────────────────────────────────────────────────────────

interface Shade { right: Vec3; up: Vec3; to: Vec3; x: number; y: number; scale: number; size: number; depth: Float32Array; near: Float32Array; far: Float32Array; tiles: number; texel: number }

/**
 * How far the first thing is that the sun meets, for each place of a map that looks from the sun. The map covers what
 * is seen and can have a shadow. `seen` is points of the surfaces on the picture.
 */
function shadowMap(g: Geometry, parts: readonly Part[], to: Vec3, seen: Float32Array, seenCount: number, soft: number): Shade | null {
    const right = unit(Math.abs(to[2]) > 0.95 ? cross([1, 0, 0], to) : cross([0, 0, 1], to)), up = cross(to, right)
    const casts = parts.map((part) => part.casts)
    const map = pool.float('shadow points', g.points * 3)
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
    parts.forEach((part, index) => {
        if (!casts[index]) return
        for (let k = g.start[index]!, end = k + part.mesh.p.length / 3; k < end; k++) {
            const o = k * 3, x = g.x[o]!, y = g.x[o + 1]!, z = g.x[o + 2]!
            const a = x * right[0] + y * right[1] + z * right[2], b = x * up[0] + y * up[1] + z * up[2]
            map[o] = a; map[o + 1] = b; map[o + 2] = x * to[0] + y * to[1] + z * to[2]
            if (a < x0) x0 = a; if (a > x1) x1 = a; if (b < y0) y0 = b; if (b > y1) y1 = b
        }
    })
    let sx0 = Infinity, sx1 = -Infinity, sy0 = Infinity, sy1 = -Infinity
    for (let k = 0; k < seenCount; k++) {
        const x = seen[k * 3]!, y = seen[k * 3 + 1]!, z = seen[k * 3 + 2]!, a = x * right[0] + y * right[1] + z * right[2], b = x * up[0] + y * up[1] + z * up[2]
        if (a < sx0) sx0 = a; if (a > sx1) sx1 = a; if (b < sy0) sy0 = b; if (b > sy1) sy1 = b
    }
    const pad = soft * 2
    x0 = Math.max(x0, sx0 - pad); x1 = Math.min(x1, sx1 + pad); y0 = Math.max(y0, sy0 - pad); y1 = Math.min(y1, sy1 + pad)
    if (!(x1 > x0) || !(y1 > y0)) return null
    // The size of the map has steps, and its corner is on a texel, so that a shadow does not crawl when the camera moves.
    const wanted = Math.max(x1 - x0, y1 - y0) * 1.03, size = Math.pow(1.15, Math.ceil(Math.log(wanted) / Math.log(1.15)))
    // A soft shadow needs a coarse map: the looks around a place are then near to each other.
    const side = Math.max(64, Math.min(SHADOW, Math.ceil(size / Math.max(soft, 1e-6) * 5)))
    const texel = size / side, scale = 1 / texel
    const cx = Math.floor((x0 + x1 - size) / 2 / texel) * texel, cy = Math.floor((y0 + y1 - size) / 2 / texel) * texel
    const depth = pool.float('shadow', side * side).fill(-Infinity, 0, side * side)
    parts.forEach((part, index) => {
        if (!casts[index]) return
        const base = g.start[index]!
        for (let t = 0; t < part.mesh.i.length; t += 3) shadowTriangle(map, depth, side, base + part.mesh.i[t]!, base + part.mesh.i[t + 1]!, base + part.mesh.i[t + 2]!, cx, cy, scale)
    })
    // The nearest and the farthest of each tile say at once that a place is in the sun, or out of it.
    const tiles = Math.ceil(side / TILE), near = pool.float('shadow near', tiles * tiles), far = pool.float('shadow far', tiles * tiles)
    for (let j = 0; j < tiles; j++) for (let i = 0; i < tiles; i++) {
        let least = Infinity, most = -Infinity
        for (let y = j * TILE, ye = Math.min(side, y + TILE); y < ye; y++) for (let x = i * TILE, xe = Math.min(side, x + TILE); x < xe; x++) {
            const d = depth[y * side + x]!
            if (d < least) least = d
            if (d > most) most = d
        }
        near[j * tiles + i] = least
        far[j * tiles + i] = most
    }
    return { right, up, to, x: cx, y: cy, scale, size: side, depth, near, far, tiles, texel }
}

function shadowTriangle(map: Float32Array, depth: Float32Array, side: number, a: number, b: number, c: number, cx: number, cy: number, scale: number): void {
    const ax = (map[a * 3]! - cx) * scale, ay = (map[a * 3 + 1]! - cy) * scale, bx = (map[b * 3]! - cx) * scale, by = (map[b * 3 + 1]! - cy) * scale, dx = (map[c * 3]! - cx) * scale, dy = (map[c * 3 + 1]! - cy) * scale
    const area = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax)
    if (Math.abs(area) < 1e-9) return
    const left = Math.max(0, Math.floor(Math.min(ax, bx, dx) - 0.5)), right = Math.min(side - 1, Math.ceil(Math.max(ax, bx, dx) + 0.5))
    const top = Math.max(0, Math.floor(Math.min(ay, by, dy) - 0.5)), bottom = Math.min(side - 1, Math.ceil(Math.max(ay, by, dy) + 0.5))
    if (right < left || bottom < top) return
    const az = map[a * 3 + 2]!, bz = map[b * 3 + 2]!, dz = map[c * 3 + 2]!, inv = 1 / area
    // A thin wire is thinner than a texel. A texel that is half a texel from a triangle counts, so its shadow has no gaps.
    const edge = (x0: number, y0: number, x1: number, y1: number) => -0.5 * (Math.abs(x1 - x0) + Math.abs(y1 - y0)) * Math.abs(inv)
    const lu = Math.max(-1, edge(bx, by, dx, dy)), lv = Math.max(-1, edge(dx, dy, ax, ay)), lw = Math.max(-1, edge(ax, ay, bx, by))
    const long = Math.max((bx - ax) ** 2 + (by - ay) ** 2, (dx - bx) ** 2 + (dy - by) ** 2, (ax - dx) ** 2 + (ay - dy) ** 2), thin = long > Math.abs(area) * 4, low = Math.min(az, bz, dz), high = Math.max(az, bz, dz)
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
        const px = x + 0.5, py = y + 0.5
        let u = ((dx - bx) * (py - by) - (dy - by) * (px - bx)) * inv, v = ((ax - dx) * (py - dy) - (ay - dy) * (px - dx)) * inv
        const w = 1 - u - v
        if (u < lu || v < lv || w < lw) continue
        // In a long and thin triangle, a place that is held to its edge is far along it. There the plane of the triangle counts.
        let z: number
        if (thin) z = Math.max(low, Math.min(high, az * u + bz * v + dz * w))
        else {
            u = Math.max(0, Math.min(1, u)); v = Math.max(0, Math.min(1 - u, v))
            z = az * u + bz * v + dz * (1 - u - v)
        }
        const o = y * side + x
        if (z > depth[o]!) depth[o] = z
    }
}

// ── The picture ─────────────────────────────────────────────────────────────

export interface Picture3D { pixels: PixelImage; x: number; y: number; width: number; height: number }

/** All that the picture of a frame needs. The film can be at another time, or have another look, when someone reads the pixels. */
interface Shot { g: Geometry; view: View; parts: Part[]; x0: number; y0: number; w: number; h: number; detail: number; smooth: number; time: number; light: Glow3D; soft: number; corners: { strength: number; reach: number }; exposure: number; film: boolean }

/** What a frame of solids shows, and where. */
function prepare(list: readonly Part3D[], options: Solid3DOptions, width: number, height: number, time: number): Shot | null {
    const view = viewOf(options, time), parts: Part[] = []
    collect(list, STILL, time, parts)
    const light = lightOf(options, time), film = toneOf(options) === 'film', exposure = read(options.exposure ?? 1, time)
    if (parts.length === 0) return null
    const g = spare.pop() ?? new Geometry()
    g.fill(parts, view)
    // Only the part of the picture that has something on it.
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
    for (let t = 0; t < g.triangles * 3; t++) {
        const o = g.tri[t]! * 4, x = g.s[o]!, y = g.s[o + 1]!
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
    }
    x0 = Math.max(Math.floor(x0) - 1, -Math.ceil(width / 2)); x1 = Math.min(Math.ceil(x1) + 1, Math.ceil(width / 2))
    y0 = Math.max(Math.floor(y0) - 1, -Math.ceil(height / 2)); y1 = Math.min(Math.ceil(y1) + 1, Math.ceil(height / 2))
    if (!(x1 > x0) || !(y1 > y0)) {
        spare.push(g)
        return null
    }
    const detail = options.detail ?? 2
    return {
        g, view, parts, x0, y0, w: Math.max(1, Math.round((x1 - x0) * detail)), h: Math.max(1, Math.round((y1 - y0) * detail)), detail, smooth: Math.max(1, Math.round(options.smooth ?? 2)),
        time, light, soft: Math.max(0, options.soft ?? 0.03), corners: cornersOf(options.corners), exposure, film,
    }
}

/**
 * Draw parts at a time. The place of the picture is in stage pixels from the node. The pixels are made when someone
 * reads them, so a film that compiles or a check that looks at places does not wait for them.
 */
export function drawSolids(list: readonly Part3D[], options: Solid3DOptions, width: number, height: number, time: number): Picture3D | null {
    let shot = prepare(list, options, width, height, time)
    if (!shot) return null
    const { x0, y0, w, h, detail } = shot
    let data: Uint8ClampedArray | null = null
    const pixels: PixelImage = {
        width: w, height: h,
        get data() {
            if (!data) {
                data = paintSolids(shot!)
                // The lists of two frames are enough for the frames to come.
                if (spare.length < 2) spare.push(shot!.g)
                shot = null
            }
            return data
        },
    }
    return { pixels, x: x0, y: y0, width: w / detail, height: h / detail }
}

function paintSolids({ g, view, parts, x0, y0, w, h, detail, smooth, time, light: glow, soft, corners: { strength, reach }, exposure, film }: Shot): Uint8ClampedArray {
    const W = w * smooth, H = h * smooth, k = detail * smooth, mats = parts.map((part) => part.surface)
    const z = pool.float('depth', W * H).fill(0, 0, W * H), id = pool.int('id', W * H).fill(-1, 0, W * H)
    const clearOnes: number[] = []
    for (let t = 0; t < g.triangles; t++) {
        if (mats[g.part[t]!]!.clear) { clearOnes.push(t); continue }
        rasterize(g, t, x0, y0, k, W, H, z, id)
    }
    // A part of the points that are seen says what the shadow map must cover.
    const step = 6 * smooth, seen = pool.float('seen', (Math.ceil(W / step) + 1) * (Math.ceil(H / step) + 1) * 3)
    let seenCount = 0
    for (let y = step >> 1; y < H; y += step) for (let x = step >> 1; x < W; x += step) {
        const t = id[y * W + x]!
        if (t >= 0) { pointAt(g, t, x0 + (x + 0.5) / k, y0 + (y + 0.5) / k, seen, seenCount * 3); seenCount++ }
    }
    for (const t of clearOnes) for (let j = 0; j < 3 && (seenCount + 1) * 3 <= seen.length; j++, seenCount++) { const q = g.tri[t * 3 + j]! * 3; seen[seenCount * 3] = g.x[q]!; seen[seenCount * 3 + 1] = g.x[q + 1]!; seen[seenCount * 3 + 2] = g.x[q + 2]! }
    const light = new Light(glow, view, shadowMap(g, parts, glow.to, seen, seenCount, soft), soft, time)
    const data = new Uint8ClampedArray(w * h * 4)
    // The dark of a corner is soft, so half of the pixels are enough for it in a sharp picture.
    const coarse = detail >= 2 ? 2 : 1, cw = Math.ceil(w / coarse)
    const corner = strength > 0 ? corners(z, W, cw, Math.ceil(h / coarse), smooth * coarse, view.lens * detail / coarse, strength, reach, W * H) : null
    const out = new Float32Array(4), samples = smooth * smooth, kinds1 = new Int32Array(samples), count = new Int32Array(samples)
    const flat = pool.float('flat', w * h * 4).fill(0, 0, w * h * 4)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let kinds = 0
        for (let j = 0; j < smooth; j++) for (let i = 0; i < smooth; i++) {
            const t = id[(y * smooth + j) * W + x * smooth + i]!
            if (t < 0) continue
            let at = 0
            while (at < kinds && kinds1[at] !== t) at++
            if (at === kinds) { kinds1[kinds] = t; count[kinds++] = 1 } else count[at]!++
        }
        if (kinds === 0) continue
        const o = (y * w + x) * 4, px = x0 + (x + 0.5) / detail, py = y0 + (y + 0.5) / detail, open = corner ? corner[((y / coarse) | 0) * cw + ((x / coarse) | 0)]! : 1
        for (let m = 0; m < kinds; m++) {
            const t = kinds1[m]!, weight = count[m]! / samples
            shadeAt(g, t, px, py, mats[g.part[t]!]!, light, open, out)
            const a = out[3]! * weight
            flat[o]! += out[0]! * a; flat[o + 1]! += out[1]! * a; flat[o + 2]! += out[2]! * a; flat[o + 3]! += a
        }
    }
    // Clear parts lie over the finished picture, from far to near.
    if (clearOnes.length > 0) drawClear(g, clearOnes, x0, y0, detail, smooth, w, h, W, z, mats, light, flat, out)
    const SCREEN = film ? FILM : SHOW, full = film ? STEPS / 4 : STEPS
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4, a = flat[o + 3]!
        if (a <= 0.001) continue
        for (let c = 0; c < 3; c++) out[c] = flat[o + c]! / a * exposure
        if (!film) shoulder(out)
        // A pattern of thresholds in place of rounding, so that a smooth side of a thing has no lines.
        const t = ((x * 7 + y * 11) % 16 * 4 + ((x * 5 + y * 3) % 4)) & 63
        for (let c = 0; c < 3; c++) data[o + c] = (SCREEN[Math.min(STEPS, Math.max(0, out[c]! * full)) | 0]! + t) >> 6
        data[o + 3] = Math.min(255, Math.round(a * 255))
    }
    return data
}

function toneOf({ tone = 'plain' }: Solid3DOptions): 'plain' | 'film' {
    if (tone === 'plain' || tone === 'film') return tone
    throw new Error(`solid3d: the tone is ${shown(tone)}. Give 'plain' for the colors as you give them, or 'film' for the contrast of a film`)
}
const cornersOf = (value: Solid3DOptions['corners']) => (typeof value === 'object' ? { strength: value.strength ?? 0.6, reach: value.reach ?? 0.2 } : { strength: value ?? 0.6, reach: 0.2 })

/** The point of the scene that a place of the picture shows, on a triangle. */
function pointAt(g: Geometry, t: number, px: number, py: number, into: Float32Array, at: number): void {
    const a = g.tri[t * 3]!, b = g.tri[t * 3 + 1]!, c = g.tri[t * 3 + 2]!, s = g.s
    const ax = s[a * 4]!, ay = s[a * 4 + 1]!, bx = s[b * 4]!, by = s[b * 4 + 1]!, cx = s[c * 4]!, cy = s[c * 4 + 1]!
    const inv = 1 / ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax))
    let u = ((cx - bx) * (py - by) - (cy - by) * (px - bx)) * inv, v = ((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) * inv
    u = Math.max(0, Math.min(1, u)); v = Math.max(0, Math.min(1 - u, v))
    const ua = u * s[a * 4 + 2]!, vb = v * s[b * 4 + 2]!, wc = (1 - u - v) * s[c * 4 + 2]!, sum = 1 / (ua + vb + wc)
    for (let j = 0; j < 3; j++) into[at + j] = (g.x[a * 3 + j]! * ua + g.x[b * 3 + j]! * vb + g.x[c * 3 + j]! * wc) * sum
}

function rasterize(g: Geometry, t: number, x0: number, y0: number, k: number, W: number, H: number, z: Float32Array, id: Int32Array): void {
    const a = g.tri[t * 3]! * 4, b = g.tri[t * 3 + 1]! * 4, c = g.tri[t * 3 + 2]! * 4, s = g.s
    const ax = (s[a]! - x0) * k, ay = (s[a + 1]! - y0) * k, bx = (s[b]! - x0) * k, by = (s[b + 1]! - y0) * k, cx = (s[c]! - x0) * k, cy = (s[c + 1]! - y0) * k
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    if (Math.abs(area) < 1e-10) return
    const left = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), right = Math.min(W - 1, Math.floor(Math.max(ax, bx, cx) - 0.5))
    const top = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)), bottom = Math.min(H - 1, Math.floor(Math.max(ay, by, cy) - 0.5))
    if (right < left || bottom < top) return
    const inv = 1 / area, az = s[a + 2]!, bz = s[b + 2]!, cz = s[c + 2]!
    const ux = -(cy - by) * inv, vx = -(ay - cy) * inv
    for (let y = top; y <= bottom; y++) {
        const px = left + 0.5, py = y + 0.5
        let u = ((cx - bx) * (py - by) - (cy - by) * (px - bx)) * inv, v = ((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) * inv
        for (let x = left, o = y * W + left; x <= right; x++, o++, u += ux, v += vx) {
            const w = 1 - u - v
            if (u < -1e-7 || v < -1e-7 || w < -1e-7) continue
            const d = az * u + bz * v + cz * w
            if (d > z[o]!) { z[o] = d; id[o] = t }
        }
    }
}

/** How open each place is to the light of the sky, from the depths around it. */
function corners(z: Float32Array, W: number, w: number, h: number, smooth: number, focal: number, strength: number, REACH: number, size: number): Float32Array {
    const open = pool.float('open', w * h), soft = pool.float('open soft', w * h), d = pool.float('near', w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * smooth * W + x * smooth; d[y * w + x] = o < size ? z[o]! : 0 }
    const TAPS = 10
    const ways = Float32Array.from({ length: 16 * TAPS * 2 }, (_, i) => { const k = (i >> 1) % TAPS, turn = Math.floor((i >> 1) / TAPS) / 16 * Math.PI * 2, a = turn + k * 2.399963, r = Math.sqrt((k + 0.5) / TAPS); return (i & 1) === 0 ? Math.cos(a) * r : Math.sin(a) * r })
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const o = y * w + x, inv = d[o]!
        if (inv <= 0) { open[o] = 1; continue }
        const depth = 1 / inv, radius = Math.min(48, Math.max(2, REACH * focal * inv)), first = ((x & 3) * 4 + (y & 3)) * TAPS * 2
        let hidden = 0
        for (let k = 0; k < TAPS * 2; k += 2) {
            const sx = Math.round(x + ways[first + k]! * radius), sy = Math.round(y + ways[first + k + 1]! * radius), mx = 2 * x - sx, my = 2 * y - sy
            if (sx < 0 || sy < 0 || sx >= w || sy >= h || mx < 0 || my < 0 || mx >= w || my >= h) continue
            const near = d[sy * w + sx]!, other = d[my * w + mx]!
            if (near <= 0 || other <= 0) continue
            // A flat surface has its two neighbors as far over it as under it, so their mean is the surface.
            const over = depth - (1 / near + 1 / other) / 2
            if (over > REACH * 0.02 && over < REACH * 2) hidden += Math.min(1, over / (REACH * 0.35))
        }
        open[o] = 1 - Math.min(1, hidden / TAPS * 1.8) * strength
    }
    // The turn of the samples repeats in 4 by 4 pixels, so a mean of that size takes it away.
    for (let pass = 0; pass < 2; pass++) {
        const from = pass === 0 ? open : soft, into = pass === 0 ? soft : open, step = pass === 0 ? 1 : w
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            const o = y * w + x, inv = d[o]!
            if (inv <= 0) { into[o] = 1; continue }
            let sum = 0, weight = 0
            for (let k = -2; k <= 2; k++) {
                const at = pass === 0 ? x + k : y + k
                if (at < 0 || at >= (pass === 0 ? w : h)) continue
                const q = o + k * step, other = d[q]!
                if (other <= 0 || Math.abs(1 / other - 1 / inv) > REACH * 0.5) continue
                sum += from[q]!; weight++
            }
            into[o] = weight > 0 ? sum / weight : from[o]!
        }
    }
    return open
}

interface Surface { key: string; closed: boolean; r: number; g: number; b: number; rough: number; shine: number; metal: number; through: number; glow: number; texture: Material3D['texture']; clear: Material3D['clear']; catcher: number | null }
const surfaces = new WeakMap<Material3D, Surface>()
function materialOf(m: Material3D, closed: boolean): Surface {
    const rough = m.rough ?? 0.7, color = linear(m.color), catcher = m.catcher === true ? 0.6 : m.catcher === false ? null : m.catcher ?? null
    // A color of the look is another color in another film.
    const key = [...color, rough, m.metal, m.through, m.glow, catcher, closed].join(' ')
    let made = surfaces.get(m)
    if (made?.key !== key) surfaces.set(m, made = { key, closed, r: color[0], g: color[1], b: color[2], rough, shine: 2 / Math.max(0.0016, Math.pow(rough, 4)) - 2, metal: m.metal ?? 0, through: m.through ?? 0, glow: m.glow ?? 0, texture: m.texture, clear: m.clear, catcher })
    return made!
}

type Rgb = [number, number, number]
/** The light of a frame: the sun and where it is, the sky, and the air. */
interface Glow3D { to: Vec3; sun: Rgb; top: Rgb; horizon: Rgb; ground: Rgb; fog: { color: Rgb; from: number; to: number } | null }
function lightOf(options: Solid3DOptions, time: number): Glow3D {
    const { from, color, strength = 0.8 } = read(options.sun ?? { from: [-0.5, -0.6, 0.8] as Vec3 }, time)
    if (!Array.isArray(from) || from.length !== 3 || !from.every(Number.isFinite) || Math.hypot(...from) < 1e-9) throw new Error(`solid3d: sun.from is ${shown(from)}. Give the direction that the sun is in, such as [1, -1, 2]`)
    const scale = (c: ColorInput, k: number): Rgb => { const l = linear(c); return [l[0] * k, l[1] * k, l[2] * k] }
    const sky = read(options.sky ?? {}, time), k = sky.strength ?? 0.4, fog = read(options.fog ?? null, time)
    return {
        to: unit(from), sun: scale(color ?? '#fff1d8', strength), top: scale(sky.top ?? '#b4ccf2', k), horizon: scale(sky.horizon ?? '#e8eefc', k), ground: scale(sky.ground ?? '#8a7a62', k),
        fog: fog ? { color: linear(fog.color), from: fog.from, to: fog.to } : null,
    }
}

class Light {
    readonly to: Vec3
    readonly sun: Rgb
    readonly top: Rgb
    readonly horizon: Rgb
    readonly ground: Rgb
    readonly fog: Glow3D['fog']
    private readonly reach: number
    constructor(glow: Glow3D, readonly view: View, readonly shade: Shade | null, soft: number, readonly time: number) {
        this.to = glow.to
        this.sun = glow.sun
        this.top = glow.top
        this.horizon = glow.horizon
        this.ground = glow.ground
        this.fog = glow.fog
        // More than about five texels around, and the looks would be so far from each other that they show as lines.
        this.reach = shade ? Math.max(1.7, Math.min(5.5, soft * shade.scale)) : 0
    }
    /** How much of the sun reaches a place, from 0 to 1. The triangle there looks to n. */
    sunAt(x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
        const m = this.shade
        if (!m) return 1
        const { reach } = this, { size, depth, tiles, right: r, up: u, to, texel } = m
        const a = ((x * r[0] + y * r[1] + z * r[2]) - m.x) * m.scale, b = ((x * u[0] + y * u[1] + z * u[2]) - m.y) * m.scale
        const left = a - reach, right = a + reach, top = b - reach, bottom = b + reach
        if (right < 0 || bottom < 0 || left >= size || top >= size) return 1
        // A surface that leans to the sun is deeper at one side of a look than at its place. Each look is at the depth of its plane.
        const facing = nx * to[0] + ny * to[1] + nz * to[2], k = -texel / (facing > 0 ? Math.max(facing, 1e-3) : Math.min(facing, -1e-3))
        let ga = (nx * r[0] + ny * r[1] + nz * r[2]) * k, gb = (nx * u[0] + ny * u[1] + nz * u[2]) * k
        let lean = Math.sqrt(ga * ga + gb * gb)
        if (lean > texel * 8) { ga *= texel * 8 / lean; gb *= texel * 8 / lean; lean = texel * 8 }
        const d = x * to[0] + y * to[1] + z * to[2] + texel * 1.5 + lean * 2
        const spread = (Math.abs(ga) + Math.abs(gb)) * (reach + 1)
        const i0 = Math.max(0, (left / TILE) | 0), i1 = Math.min(tiles - 1, (right / TILE) | 0), j0 = Math.max(0, (top / TILE) | 0), j1 = Math.min(tiles - 1, (bottom / TILE) | 0)
        let least = Infinity, most = -Infinity
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const o = j * tiles + i; if (m.near[o]! < least) least = m.near[o]!; if (m.far[o]! > most) most = m.far[o]! }
        if (most <= d - spread) return 1
        if (least > d + spread && left >= 0 && top >= 0 && right < size && bottom < size) return 0
        let lit = 0
        const each = reach / 3
        for (let j = -3; j <= 3; j++) {
            const py = (b + j * each) | 0, row = d + (py + 0.5 - b) * gb
            for (let i = -3; i <= 3; i++) {
                const px = (a + i * each) | 0
                if (px < 0 || py < 0 || px >= size || py >= size || depth[py * size + px]! <= row + (px + 0.5 - a) * ga) lit++
            }
        }
        return lit / 49
    }
}

/** The light of one place of a triangle, in plain light, and how much it covers. */
function shadeAt(g: Geometry, t: number, px: number, py: number, m: Surface, light: Light, open: number, out: Float32Array): void {
    const a = g.tri[t * 3]!, b = g.tri[t * 3 + 1]!, c = g.tri[t * 3 + 2]!, s = g.s
    const ax = s[a * 4]!, ay = s[a * 4 + 1]!, bx = s[b * 4]!, by = s[b * 4 + 1]!, cx = s[c * 4]!, cy = s[c * 4 + 1]!
    const inv = 1 / ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax))
    let u = ((cx - bx) * (py - by) - (cy - by) * (px - bx)) * inv, v = ((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) * inv
    // The middle of a pixel can be outside of a triangle that covers a part of the pixel.
    u = Math.max(0, Math.min(1, u)); v = Math.max(0, Math.min(1 - u, v))
    let w = 1 - u - v
    const ua = u * s[a * 4 + 2]!, vb = v * s[b * 4 + 2]!, wc = w * s[c * 4 + 2]!, sum = 1 / (ua + vb + wc)
    u = ua * sum; v = vb * sum; w = wc * sum
    const X = g.x, N = g.n
    const x = X[a * 3]! * u + X[b * 3]! * v + X[c * 3]! * w, y = X[a * 3 + 1]! * u + X[b * 3 + 1]! * v + X[c * 3 + 1]! * w, z = X[a * 3 + 2]! * u + X[b * 3 + 2]! * v + X[c * 3 + 2]! * w
    let nx = N[a * 3]! * u + N[b * 3]! * v + N[c * 3]! * w, ny = N[a * 3 + 1]! * u + N[b * 3 + 1]! * v + N[c * 3 + 1]! * w, nz = N[a * 3 + 2]! * u + N[b * 3 + 2]! * v + N[c * 3 + 2]! * w
    const nl = 1 / (Math.hypot(nx, ny, nz) || 1)
    nx *= nl; ny *= nl; nz *= nl
    const { eye } = light.view
    let vx = eye[0] - x, vy = eye[1] - y, vz = eye[2] - z
    const far = Math.hypot(vx, vy, vz), vl = 1 / (far || 1)
    vx *= vl; vy *= vl; vz *= vl
    let facing = nx * vx + ny * vy + nz * vz
    if (facing < 0) {
        if (m.closed) {
            // The outline of a round thing: its normal there looks to the side, and not to the back.
            nx -= vx * facing; ny -= vy * facing; nz -= vz * facing
            const l = 1 / (Math.hypot(nx, ny, nz) || 1)
            nx *= l; ny *= l; nz *= l
            facing = 0
        } else { nx = -nx; ny = -ny; nz = -nz; facing = -facing }
    }
    const [lx, ly, lz] = light.to, lambert = nx * lx + ny * ly + nz * lz
    // The map of the shadow has flat triangles, so the plane of the triangle counts there, and not the smooth normal.
    const px1 = X[b * 3]! - X[a * 3]!, py1 = X[b * 3 + 1]! - X[a * 3 + 1]!, pz1 = X[b * 3 + 2]! - X[a * 3 + 2]!, px2 = X[c * 3]! - X[a * 3]!, py2 = X[c * 3 + 1]! - X[a * 3 + 1]!, pz2 = X[c * 3 + 2]! - X[a * 3 + 2]!
    let fx = py1 * pz2 - pz1 * py2, fy = pz1 * px2 - px1 * pz2, fz = px1 * py2 - py1 * px2
    const fl = 1 / (Math.sqrt(fx * fx + fy * fy + fz * fz) || 1)
    fx *= fl; fy *= fl; fz *= fl
    const reach = lambert > 0 || m.catcher !== null ? light.sunAt(x, y, z, fx, fy, fz) : 0
    if (m.catcher !== null) {
        out[0] = m.r; out[1] = m.g; out[2] = m.b
        out[3] = Math.min(1, ((1 - reach) + (1 - open) * 0.6) * m.catcher)
        return
    }
    let r = m.r, gr = m.g, bl = m.b
    if (m.texture) {
        const tu = g.uv[a * 2]! * u + g.uv[b * 2]! * v + g.uv[c * 2]! * w, tv = g.uv[a * 2 + 1]! * u + g.uv[b * 2 + 1]! * v + g.uv[c * 2 + 1]! * w, k = m.texture(tu, tv, light.time)
        if (typeof k === 'number') { r *= k; gr *= k; bl *= k } else { r *= k[0]; gr *= k[1]; bl *= k[2] }
    }
    const { sun, top, horizon, ground } = light
    const hemi = nz >= 0 ? nz : -nz, far1 = nz >= 0 ? top : ground
    const front = Math.max(0, lambert) * reach, behind = m.through > 0 && lambert < 0 ? m.through * -lambert * light.sunAt(x, y, z, fx, fy, fz) : 0
    const dull = 1 - m.metal
    const dr = (sun[0] * (front + behind) + (horizon[0] + (far1[0] - horizon[0]) * hemi) * open) * dull
    const dg = (sun[1] * (front + behind) + (horizon[1] + (far1[1] - horizon[1]) * hemi) * open) * dull
    const db = (sun[2] * (front + behind) + (horizon[2] + (far1[2] - horizon[2]) * hemi) * open) * dull
    // The mirror of the sun, and of the sky: at a flat angle each thing is a mirror.
    const { shine } = m
    let hx = lx + vx, hy = ly + vy, hz = lz + vz
    const hl = 1 / (Math.hypot(hx, hy, hz) || 1)
    hx *= hl; hy *= hl; hz *= hl
    const spec = lambert > 0 && reach > 0 ? Math.pow(Math.max(0, nx * hx + ny * hy + nz * hz), shine) * (shine + 2) / 8 * lambert * reach : 0
    const flatness = 1 - facing, square = flatness * flatness, base = 0.04
    // A rough thing is less of a mirror at a flat angle than a polished one.
    const fres = square * square * flatness * (1 - m.rough) * (1 - m.rough)
    const rz = 2 * facing * nz - vz, sky = rz >= 0 ? top : ground, up = Math.min(1, Math.abs(rz) * (1.2 - m.rough * 0.5)), gloss = (1 - m.rough) * (0.35 + 0.65 * open)
    const er = horizon[0] + (sky[0] - horizon[0]) * up, eg = horizon[1] + (sky[1] - horizon[1]) * up, eb = horizon[2] + (sky[2] - horizon[2]) * up
    const fr = base + (r - base) * m.metal, fg = base + (gr - base) * m.metal, fb = base + (bl - base) * m.metal
    const kr = fr + (1 - fr) * fres, kg = fg + (1 - fg) * fres, kb = fb + (1 - fb) * fres
    const mirror = m.metal * 0.75 + gloss
    let R = r * (dr + m.glow) + kr * (sun[0] * spec + er * mirror), G = gr * (dg + m.glow) + kg * (sun[1] * spec + eg * mirror), B = bl * (db + m.glow) + kb * (sun[2] * spec + eb * mirror)
    if (light.fog) {
        const f = Math.max(0, Math.min(1, (far - light.fog.from) / (light.fog.to - light.fog.from)))
        R += (light.fog.color[0] - R) * f; G += (light.fog.color[1] - G) * f; B += (light.fog.color[2] - B) * f
    }
    out[0] = R; out[1] = G; out[2] = B; out[3] = 1
}

function drawClear(g: Geometry, list: number[], x0: number, y0: number, detail: number, smooth: number, w: number, h: number, W: number, z: Float32Array, mats: readonly Surface[], light: Light, flat: Float32Array, out: Float32Array): void {
    const depthOf = (t: number) => g.s[g.tri[t * 3]! * 4 + 3]! + g.s[g.tri[t * 3 + 1]! * 4 + 3]! + g.s[g.tri[t * 3 + 2]! * 4 + 3]!
    list.sort((a, b) => depthOf(b) - depthOf(a))
    const all = smooth * smooth
    for (const t of list) {
        const a = g.tri[t * 3]!, b = g.tri[t * 3 + 1]!, c = g.tri[t * 3 + 2]!, s = g.s, m = mats[g.part[t]!]!
        const ax = (s[a * 4]! - x0) * detail, ay = (s[a * 4 + 1]! - y0) * detail, bx = (s[b * 4]! - x0) * detail, by = (s[b * 4 + 1]! - y0) * detail, cx = (s[c * 4]! - x0) * detail, cy = (s[c * 4 + 1]! - y0) * detail
        const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
        if (Math.abs(area) < 1e-9) continue
        const left = Math.max(0, Math.floor(Math.min(ax, bx, cx))), right = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx))), top = Math.max(0, Math.floor(Math.min(ay, by, cy))), bottom = Math.min(h - 1, Math.floor(Math.max(ay, by, cy))), inv = 1 / area
        const az = s[a * 4 + 2]!, bz = s[b * 4 + 2]!, cz = s[c * 4 + 2]!
        for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
            // The samples of the pixel that it covers, and that nothing is in front of. A side of two triangles is in one of them.
            let hits = 0, mu = 0, mv = 0
            for (let j = 0; j < smooth; j++) for (let i = 0; i < smooth; i++) {
                const px = x + (i + 0.5) / smooth, py = y + (j + 0.5) / smooth
                const u = ((cx - bx) * (py - by) - (cy - by) * (px - bx)) * inv, v = ((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) * inv, q = 1 - u - v
                if (u < 0 || v < 0 || q <= 0 || (u === 0 && cy < by) || (v === 0 && ay < cy)) continue
                if (az * u + bz * v + cz * q <= z[(y * smooth + j) * W + x * smooth + i]!) continue
                hits++; mu += u; mv += v
            }
            if (hits === 0) continue
            const u = mu / hits, v = mv / hits, q = 1 - u - v, d = az * u + bz * v + cz * q, ua = u * az / d, vb = v * bz / d, wc = 1 - ua - vb
            const alpha = Math.max(0, Math.min(1, m.clear!(g.uv[a * 2]! * ua + g.uv[b * 2]! * vb + g.uv[c * 2]! * wc, g.uv[a * 2 + 1]! * ua + g.uv[b * 2 + 1]! * vb + g.uv[c * 2 + 1]! * wc, light.time))) * hits / all
            if (alpha <= 0.002) continue
            shadeAt(g, t, x0 + (x + 0.5) / detail, y0 + (y + 0.5) / detail, m, light, 1, out)
            const o = (y * w + x) * 4
            flat[o] = out[0]! * alpha + flat[o]! * (1 - alpha)
            flat[o + 1] = out[1]! * alpha + flat[o + 1]! * (1 - alpha)
            flat[o + 2] = out[2]! * alpha + flat[o + 2]! * (1 - alpha)
            flat[o + 3] = alpha + flat[o + 3]! * (1 - alpha)
        }
    }
}

/** A scene of solids on the stage. */
export class Solid3D extends Node {
    readonly parts: Part3D[] = []
    readonly size: readonly [number, number]
    private last: { time: number; picture: Picture3D | null } | null = null

    constructor(readonly options: Solid3DOptions) {
        const width = options.width ?? clock.canvas?.width ?? 1920, height = options.height ?? clock.canvas?.height ?? 1080
        super(rectPath(-width / 2, -height / 2, width, height))
        this.size = [width, height]
        objectName(this, 'solids')
        this.rawOps = function (this: Solid3D, matrix, alpha, ops, blend) {
            const picture = this.pictureAt(clock.now)
            if (!picture) return
            const [a, b, c, d, e, f] = matrix
            ops.push({
                kind: 'image', image: { src: '', width: picture.width, height: picture.height, pixels: picture.pixels },
                matrix: [a, b, c, d, e + a * picture.x + c * picture.y, f + b * picture.x + d * picture.y],
                alpha, blend: this.get('blend') !== 'normal' ? this.get('blend') : (blend ?? 'normal'), node: this,
            })
        } as Node['rawOps']
    }

    /** Add parts and rigs to the scene. A node, such as a label, is drawn over the picture. */
    override add(...items: (Part3D | Node | Block)[]): this {
        for (const item of items) {
            if (item instanceof Node || (item && typeof item === 'object' && 'nodes' in item)) super.add(item)
            else {
                this.parts.push(isPart('solid3d', item))
                item.rig = null
            }
        }
        this.last = null
        return this
    }

    /** A copy with parts of its own. Meshes and materials are shared. */
    override clone(): this {
        const copy = super.clone()
        ;(copy as { parts: Part3D[] }).parts = this.parts.map((part) => part.clone())
        copy.last = null
        return copy
    }

    /** The picture at a time. A time that is asked for again gives the same one. */
    pictureAt(time: number): Picture3D | null {
        if (this.last?.time !== time) this.last = { time, picture: drawSolids(this.parts, this.options, this.size[0], this.size[1], time) }
        return this.last.picture
    }

    /** Where a point of the scene is on the stage, and how many pixels one unit is there, for a label or a spark on the stage. Null behind the camera. */
    stagePoint(point: Vec3, time: number = clock.now): [x: number, y: number, scale: number] | null {
        const view = viewOf(this.options, time), q = sub(point, view.eye)
        const d = q[0] * view.forward[0] + q[1] * view.forward[1] + q[2] * view.forward[2]
        if (d <= view.near) return null
        const k = view.lens / d, m = this.worldMatrix()
        const [x, y] = apply(m, view.cx + (q[0] * view.right[0] + q[1] * view.right[1] + q[2] * view.right[2]) * k, view.cy - (q[0] * view.up[0] + q[1] * view.up[1] + q[2] * view.up[2]) * k)
        return [x, y, k * matScale(m)]
    }
}

/** A scene of solids: meshes with light, shadows and materials. `add` puts parts in it. */
export function solid3d(options: Solid3DOptions): Solid3D {
    return new Solid3D(options)
}
