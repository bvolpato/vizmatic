/**
 * Solids: meshes in space with a light, shadows and materials, drawn as a picture. Each pixel has its own depth, so
 * parts go through each other in the right order, and its own light, so a round thing is round. The picture is made
 * in plain numbers, with no GPU, so each machine draws the same one.
 */
import { Node, objectName } from '../node'
import { parseColor, toPaint, type ColorInput, type Rgba } from '../color'
import { rectPath, type Vec } from '../geometry'
import { clock } from '../track'
import type { PixelImage } from '../pixels'
import { mulPose, STILL, type Mesh, type Pose } from './mesh'
import type { Vec3 } from './index'

export interface SolidMaterial {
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
    texture?: (u: number, v: number) => number | readonly [number, number, number]
    /** A clear material: a propeller in motion, glass, smoke. From 0 to 1 at a place of the surface. It throws no shadow. */
    clear?: (u: number, v: number) => number
    /** It shows only the shadow that falls on it: the ground of a picture. */
    catcher?: boolean
    /** Set to false for a part that throws no shadow. */
    shadow?: boolean
}

type Moving<T> = T | ((time: number) => T)
const read = <T>(value: Moving<T>, time: number): T => (typeof value === 'function' ? (value as (time: number) => T)(time) : value)

/** A mesh with its material, or parts that move together. */
export class Solid {
    readonly parts: Solid[] = []
    constructor(readonly mesh: Mesh | null, readonly material: SolidMaterial | null, public pose: Moving<Pose> = STILL, public visible: Moving<boolean> = true) {}
    add(...parts: Solid[]): this {
        this.parts.push(...parts)
        return this
    }
}

export const solid = (mesh: Mesh, material: SolidMaterial, pose: Moving<Pose> = STILL): Solid => new Solid(mesh, material, pose)
/** Parts that move together. The pose can be a function of the time of the film. */
export const rig = (parts: readonly Solid[], pose: Moving<Pose> = STILL): Solid => new Solid(null, null, pose).add(...parts)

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
    /** How light the picture is. Defaults to 1. */
    exposure?: Moving<number>
    /** How dark corners and folds are, from 0 to 1. Defaults to 0.6. */
    corners?: number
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
/** Light to a byte, with a shoulder for bright light, so that a white cloth in the sun keeps its form. */
const SHOW = Uint16Array.from({ length: STEPS + 1 }, (_, i) => {
    const x = i / STEPS * 4, y = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)
    return Math.round(Math.pow(Math.min(1, y), 1 / 2.2) * 255 * 64)
})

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

const SHADOW = 2048
const NEAR = 0.05

interface Part { mesh: Mesh; material: SolidMaterial; m: Pose }

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (v: Vec3): Vec3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l] }

/** The camera at a time: where a point of the scene is on the picture. */
interface View { eye: Vec3; right: Vec3; up: Vec3; forward: Vec3; lens: number; cx: number; cy: number }

function viewOf(options: Solid3DOptions, time: number): View {
    const eye = read(options.eye, time), target = read(options.target, time), roll = read(options.roll ?? 0, time)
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
    const [cx, cy] = read(options.center ?? [0, 0], time)
    return { eye, right, up, forward, lens: read(options.lens ?? 1680, time), cx, cy }
}

/** The parts of a tree with their place in the scene. */
function collect(parts: readonly Solid[], m: Pose, time: number, out: Part[]): void {
    for (const part of parts) {
        if (!read(part.visible, time)) continue
        const own = read(part.pose, time), at = own === STILL ? m : mulPose(m, own)
        if (part.mesh && part.material) out.push({ mesh: part.mesh, material: part.material, m: at })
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
    private place(k: number, view: View): void {
        const { eye, right, up, forward } = view, o = k * 3
        const x = this.x[o]! - eye[0], y = this.x[o + 1]! - eye[1], z = this.x[o + 2]! - eye[2]
        const d = x * forward[0] + y * forward[1] + z * forward[2], q = k * 4
        this.s[q + 3] = d
        if (d <= NEAR) return
        const w = view.lens / d
        this.s[q] = view.cx + (x * right[0] + y * right[1] + z * right[2]) * w
        this.s[q + 1] = view.cy - (x * up[0] + y * up[1] + z * up[2]) * w
        this.s[q + 2] = 1 / d
    }
    private addPart({ mesh, m }: Part, index: number, view: View): void {
        const count = mesh.p.length / 3, base = this.points
        this.start[index] = base
        this.room(base + count + 64, this.triangles + mesh.i.length / 3 * 2)
        // A scale that is not the same in all directions turns normals the other way around.
        const nx0 = m[5] * m[10] - m[6] * m[9], nx1 = m[6] * m[8] - m[4] * m[10], nx2 = m[4] * m[9] - m[5] * m[8]
        const ny0 = m[2] * m[9] - m[1] * m[10], ny1 = m[0] * m[10] - m[2] * m[8], ny2 = m[1] * m[8] - m[0] * m[9]
        const nz0 = m[1] * m[6] - m[2] * m[5], nz1 = m[2] * m[4] - m[0] * m[6], nz2 = m[0] * m[5] - m[1] * m[4]
        const mirror = m[0] * nx0 + m[1] * nx1 + m[2] * nx2 < 0 ? -1 : 1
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
        const { eye } = view
        for (let t = 0; t < mesh.i.length; t += 3) {
            const a = base + mesh.i[t]!, b = base + mesh.i[t + 1]!, c = base + mesh.i[t + 2]!
            if (mesh.closed && this.away(a, eye) && this.away(b, eye) && this.away(c, eye)) continue
            const da = this.s[a * 4 + 3]!, db = this.s[b * 4 + 3]!, dc = this.s[c * 4 + 3]!
            if (da > NEAR && db > NEAR && dc > NEAR) this.push(a, b, c, index)
            else if (da > NEAR || db > NEAR || dc > NEAR) this.cut([a, b, c], index, view)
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
        const out: number[] = []
        list.forEach((k, at) => {
            const next = list[(at + 1) % 3]!, dk = this.s[k * 4 + 3]!, dn = this.s[next * 4 + 3]!
            if (dk > NEAR) out.push(k)
            if (dk > NEAR !== dn > NEAR) {
                this.room(this.points + 2, this.triangles + 4)
                const t = (NEAR * 1.001 - dk) / (dn - dk), made = this.points++
                for (let j = 0; j < 3; j++) {
                    this.x[made * 3 + j] = this.x[k * 3 + j]! + (this.x[next * 3 + j]! - this.x[k * 3 + j]!) * t
                    this.n[made * 3 + j] = this.n[k * 3 + j]! + (this.n[next * 3 + j]! - this.n[k * 3 + j]!) * t
                }
                for (let j = 0; j < 2; j++) this.uv[made * 2 + j] = this.uv[k * 2 + j]! + (this.uv[next * 2 + j]! - this.uv[k * 2 + j]!) * t
                this.place(made, view)
                out.push(made)
            }
        })
        for (let k = 1; k + 1 < out.length; k++) this.push(out[0]!, out[k]!, out[k + 1]!, part)
    }
}
const geometry = new Geometry()

// ── Shadow ──────────────────────────────────────────────────────────────────

interface Shade { right: Vec3; up: Vec3; to: Vec3; x: number; y: number; scale: number; depth: Float32Array; texel: number }

/** How far the first thing is that the sun meets, for each place of a map that looks from the sun. */
function shadowMap(parts: readonly Part[], to: Vec3): Shade | null {
    const right = unit(Math.abs(to[2]) > 0.95 ? cross([1, 0, 0], to) : cross([0, 0, 1], to)), up = cross(to, right)
    const g = geometry, casts = parts.map((part) => part.material.shadow !== false && !part.material.catcher && !part.material.clear)
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
    const used = new Uint8Array(g.points)
    parts.forEach((part, index) => { if (casts[index]) used.fill(1, g.start[index], g.start[index]! + part.mesh.p.length / 3) })
    // A triangle that the camera does not see still throws a shadow, so all points of a part that throws one count.
    const map = pool.float('shadow points', g.points * 3)
    for (let k = 0; k < g.points; k++) {
        const o = k * 3, x = g.x[o]!, y = g.x[o + 1]!, z = g.x[o + 2]!
        const a = x * right[0] + y * right[1] + z * right[2], b = x * up[0] + y * up[1] + z * up[2]
        map[o] = a; map[o + 1] = b; map[o + 2] = x * to[0] + y * to[1] + z * to[2]
        if (!used[k]) continue
        if (a < x0) x0 = a; if (a > x1) x1 = a; if (b < y0) y0 = b; if (b > y1) y1 = b
    }
    if (!(x1 >= x0)) return null
    const size = Math.max(x1 - x0, y1 - y0, 1e-6) * 1.04, cx = (x0 + x1) / 2 - size / 2, cy = (y0 + y1) / 2 - size / 2, scale = SHADOW / size
    const depth = pool.float('shadow', SHADOW * SHADOW).fill(-Infinity, 0, SHADOW * SHADOW)
    parts.forEach((part, index) => {
        const base = g.start[index]!
        if (casts[index]) for (let t = 0; t < part.mesh.i.length; t += 3) shadowTriangle(map, depth, base + part.mesh.i[t]!, base + part.mesh.i[t + 1]!, base + part.mesh.i[t + 2]!, cx, cy, scale)
    })
    return { right, up, to, x: cx, y: cy, scale, depth, texel: size / SHADOW }
}

function shadowTriangle(map: Float32Array, depth: Float32Array, a: number, b: number, c: number, cx: number, cy: number, scale: number): void {
    const ax = (map[a * 3]! - cx) * scale, ay = (map[a * 3 + 1]! - cy) * scale, bx = (map[b * 3]! - cx) * scale, by = (map[b * 3 + 1]! - cy) * scale, dx = (map[c * 3]! - cx) * scale, dy = (map[c * 3 + 1]! - cy) * scale
    const area = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax)
    if (Math.abs(area) < 1e-9) return
    const az = map[a * 3 + 2]!, bz = map[b * 3 + 2]!, dz = map[c * 3 + 2]!
    // A thin wire is thinner than a texel. It is drawn a little wider, so that its shadow has no gaps.
    const left = Math.max(0, Math.floor(Math.min(ax, bx, dx) - 0.5)), right = Math.min(SHADOW - 1, Math.ceil(Math.max(ax, bx, dx) + 0.5))
    const top = Math.max(0, Math.floor(Math.min(ay, by, dy) - 0.5)), bottom = Math.min(SHADOW - 1, Math.ceil(Math.max(ay, by, dy) + 0.5))
    const inv = 1 / area, grow = -0.6 * (Math.abs(bx - ax) + Math.abs(dx - ax) + Math.abs(by - ay) + Math.abs(dy - ay)) * Math.abs(inv) * 0.5
    const limit = Math.max(-0.6, grow)
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
        const px = x + 0.5, py = y + 0.5
        const u = ((dx - bx) * (py - by) - (dy - by) * (px - bx)) * inv, v = ((ax - dx) * (py - dy) - (ay - dy) * (px - dx)) * inv, w = 1 - u - v
        if (u < limit || v < limit || w < limit) continue
        const z = az * u + bz * v + dz * w, o = y * SHADOW + x
        if (z > depth[o]!) depth[o] = z
    }
}

// ── The picture ─────────────────────────────────────────────────────────────

export interface SolidPicture { pixels: PixelImage; x: number; y: number; width: number; height: number }

/** Draw parts at a time. The place of the picture is in stage pixels from the node. */
export function drawSolids(list: readonly Solid[], options: Solid3DOptions, width: number, height: number, time: number): SolidPicture | null {
    const view = viewOf(options, time), parts: Part[] = []
    collect(list, STILL, time, parts)
    if (parts.length === 0) return null
    const g = geometry
    g.fill(parts, view)
    if (g.triangles === 0) return null
    // Only the part of the picture that has something on it.
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
    for (let t = 0; t < g.triangles * 3; t++) {
        const o = g.tri[t]! * 4, x = g.s[o]!, y = g.s[o + 1]!
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
    }
    x0 = Math.max(Math.floor(x0) - 1, -Math.ceil(width / 2)); x1 = Math.min(Math.ceil(x1) + 1, Math.ceil(width / 2))
    y0 = Math.max(Math.floor(y0) - 1, -Math.ceil(height / 2)); y1 = Math.min(Math.ceil(y1) + 1, Math.ceil(height / 2))
    if (!(x1 > x0) || !(y1 > y0)) return null
    const detail = options.detail ?? 2, smooth = Math.max(1, Math.round(options.smooth ?? 2))
    const w = Math.round((x1 - x0) * detail), h = Math.round((y1 - y0) * detail), W = w * smooth, H = h * smooth, k = detail * smooth
    const z = pool.float('depth', W * H).fill(0, 0, W * H), id = pool.int('id', W * H).fill(-1, 0, W * H)
    const clearOnes: number[] = []
    for (let t = 0; t < g.triangles; t++) {
        if (parts[g.part[t]!]!.material.clear) { clearOnes.push(t); continue }
        rasterize(g, t, x0, y0, k, W, H, z, id)
    }
    const sun = read(options.sun ?? { from: [-0.5, -0.6, 0.8] as Vec3 }, time), to = unit(sun.from)
    const shade = shadowMap(parts, to)
    const light = new Light(options, time, sun, to, shade, view)
    const data = new Uint8ClampedArray(w * h * 4)
    // The dark of a corner is soft, so half of the pixels are enough for it in a sharp picture.
    const coarse = detail >= 2 ? 2 : 1, cw = Math.ceil(w / coarse)
    const corner = (options.corners ?? 0.6) > 0 ? corners(z, W, cw, Math.ceil(h / coarse), smooth * coarse, view.lens * detail / coarse, options.corners ?? 0.6, W * H) : null
    const mats = parts.map((part) => materialOf(part.material))
    const out = new Float32Array(4), samples = smooth * smooth, seen = new Int32Array(samples), count = new Int32Array(samples)
    const flat = pool.float('flat', w * h * 4)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4
        let kinds = 0, covered = 0
        for (let j = 0; j < smooth; j++) for (let i = 0; i < smooth; i++) {
            const t = id[(y * smooth + j) * W + x * smooth + i]!
            if (t < 0) continue
            covered++
            let at = 0
            while (at < kinds && seen[at] !== t) at++
            if (at === kinds) { seen[kinds] = t; count[kinds++] = 1 } else count[at]!++
        }
        let r = 0, gr = 0, b = 0, a = 0
        if (covered > 0) {
            const px = x0 + (x + 0.5) / detail, py = y0 + (y + 0.5) / detail, open = corner ? corner[((y / coarse) | 0) * cw + ((x / coarse) | 0)]! : 1
            for (let m = 0; m < kinds; m++) {
                const t = seen[m]!, weight = count[m]! / samples
                shadeAt(g, t, px, py, mats[g.part[t]!]!, light, open, out)
                r += out[0]! * out[3]! * weight; gr += out[1]! * out[3]! * weight; b += out[2]! * out[3]! * weight; a += out[3]! * weight
            }
        }
        flat[o] = r; flat[o + 1] = gr; flat[o + 2] = b; flat[o + 3] = a
    }
    // Clear parts lie over the finished picture, from far to near.
    if (clearOnes.length > 0) drawClear(g, clearOnes, x0, y0, detail, smooth, w, h, W, z, mats, light, flat, out)
    const exposure = read(options.exposure ?? 1, time) * STEPS / 4
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4, a = flat[o + 3]!
        if (a <= 0.001) continue
        // A pattern of thresholds in place of rounding, so that a smooth side of a thing has no lines.
        const t = ((x * 7 + y * 11) % 16 * 4 + ((x * 5 + y * 3) % 4)) & 63
        for (let c = 0; c < 3; c++) data[o + c] = (SHOW[Math.min(STEPS, Math.max(0, flat[o + c]! / a * exposure)) | 0]! + t) >> 6
        data[o + 3] = Math.min(255, Math.round(a * 255))
    }
    return { pixels: { width: w, height: h, data }, x: x0, y: y0, width: w / detail, height: h / detail }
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
function corners(z: Float32Array, W: number, w: number, h: number, smooth: number, focal: number, strength: number, size: number): Float32Array {
    const open = pool.float('open', w * h), soft = pool.float('open soft', w * h), d = pool.float('near', w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * smooth * W + x * smooth; d[y * w + x] = o < size ? z[o]! : 0 }
    const REACH = 0.22, TAPS = 10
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
            if (over > 0.004 && over < REACH * 2) hidden += Math.min(1, over / (REACH * 0.35))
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
                if (other <= 0 || Math.abs(1 / other - 1 / inv) > 0.1) continue
                sum += from[q]!; weight++
            }
            into[o] = weight > 0 ? sum / weight : from[o]!
        }
    }
    return open
}

interface Surface { r: number; g: number; b: number; rough: number; shine: number; metal: number; through: number; glow: number; texture: SolidMaterial['texture']; clear: SolidMaterial['clear']; catcher: boolean }
const surfaces = new WeakMap<SolidMaterial, Surface>()
function materialOf(m: SolidMaterial): Surface {
    let made = surfaces.get(m)
    if (!made) {
        const [r, g, b] = linear(m.color)
        surfaces.set(m, made = { r, g, b, rough: m.rough ?? 0.7, shine: 2 / Math.max(0.0016, Math.pow(m.rough ?? 0.7, 4)) - 2, metal: m.metal ?? 0, through: m.through ?? 0, glow: m.glow ?? 0, texture: m.texture, clear: m.clear, catcher: m.catcher ?? false })
    }
    return made
}

class Light {
    readonly sun: [number, number, number]
    readonly top: [number, number, number]
    readonly horizon: [number, number, number]
    readonly ground: [number, number, number]
    readonly fog: { color: [number, number, number]; from: number; to: number } | null
    readonly soft: number
    constructor(options: Solid3DOptions, time: number, sun: { color?: ColorInput; strength?: number }, readonly to: Vec3, readonly shade: Shade | null, readonly view: View) {
        const power = sun.strength ?? 2.6, own = linear(sun.color ?? '#fff1d8')
        this.sun = [own[0] * power, own[1] * power, own[2] * power]
        const sky = read(options.sky ?? {}, time), k = sky.strength ?? 0.55
        const scale = (c: ColorInput): [number, number, number] => { const l = linear(c); return [l[0] * k, l[1] * k, l[2] * k] }
        this.top = scale(sky.top ?? '#b4ccf2')
        this.horizon = scale(sky.horizon ?? '#e8eefc')
        this.ground = scale(sky.ground ?? '#8a7a62')
        const fog = read(options.fog ?? null, time)
        this.fog = fog ? { color: linear(fog.color), from: fog.from, to: fog.to } : null
        this.soft = options.soft ?? 0.03
    }
    /** How much of the sun reaches a place, from 0 to 1. */
    sunAt(x: number, y: number, z: number, slope: number): number {
        const m = this.shade
        if (!m) return 1
        const a = ((x * m.right[0] + y * m.right[1] + z * m.right[2]) - m.x) * m.scale, b = ((x * m.up[0] + y * m.up[1] + z * m.up[2]) - m.y) * m.scale
        const d = x * m.to[0] + y * m.to[1] + z * m.to[2] + m.texel * (1.5 + slope * 4) + 0.004
        const reach = Math.max(1.7, Math.min(9, this.soft * m.scale))
        // Most places are in the sun, or out of it, as a whole. Five looks say so.
        const hit = (px: number, py: number) => (px < 0 || py < 0 || px >= SHADOW || py >= SHADOW || m.depth[(py | 0) * SHADOW + (px | 0)]! <= d ? 1 : 0)
        let lit = hit(a, b) + hit(a - reach, b - reach) + hit(a + reach, b - reach) + hit(a - reach, b + reach) + hit(a + reach, b + reach)
        if (lit === 0 || lit === 5) return lit / 5
        lit = 0
        for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) lit += hit(a + i * reach / 3, b + j * reach / 3)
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
    if (facing < 0) { nx = -nx; ny = -ny; nz = -nz; facing = -facing }
    const [lx, ly, lz] = light.to, lambert = nx * lx + ny * ly + nz * lz
    const reach = lambert > 0 || m.catcher ? light.sunAt(x, y, z, 1 - Math.abs(lambert)) : 0
    if (m.catcher) {
        out[0] = out[1] = out[2] = 0
        out[3] = Math.max(0, (1 - reach) * m.r + (1 - open) * 0.5)
        return
    }
    let r = m.r, gr = m.g, bl = m.b
    if (m.texture) {
        const tu = g.uv[a * 2]! * u + g.uv[b * 2]! * v + g.uv[c * 2]! * w, tv = g.uv[a * 2 + 1]! * u + g.uv[b * 2 + 1]! * v + g.uv[c * 2 + 1]! * w, k = m.texture(tu, tv)
        if (typeof k === 'number') { r *= k; gr *= k; bl *= k } else { r *= k[0]; gr *= k[1]; bl *= k[2] }
    }
    const { sun, top, horizon, ground } = light
    const hemi = nz >= 0 ? nz : -nz, far1 = nz >= 0 ? top : ground
    const front = Math.max(0, lambert) * reach, behind = m.through > 0 && lambert < 0 ? m.through * -lambert * light.sunAt(x - nx * 0.02, y - ny * 0.02, z - nz * 0.02, 0.5) : 0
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
    for (const t of list) {
        const a = g.tri[t * 3]!, b = g.tri[t * 3 + 1]!, c = g.tri[t * 3 + 2]!, s = g.s, m = mats[g.part[t]!]!
        const ax = (s[a * 4]! - x0) * detail, ay = (s[a * 4 + 1]! - y0) * detail, bx = (s[b * 4]! - x0) * detail, by = (s[b * 4 + 1]! - y0) * detail, cx = (s[c * 4]! - x0) * detail, cy = (s[c * 4 + 1]! - y0) * detail
        const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
        if (Math.abs(area) < 1e-9) continue
        const left = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), right = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx) - 0.5)), top = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)), bottom = Math.min(h - 1, Math.floor(Math.max(ay, by, cy) - 0.5)), inv = 1 / area
        for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
            const px = x + 0.5, py = y + 0.5
            const u = ((cx - bx) * (py - by) - (cy - by) * (px - bx)) * inv, v = ((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) * inv, q = 1 - u - v
            if (u < 0 || v < 0 || q < 0) continue
            const d = s[a * 4 + 2]! * u + s[b * 4 + 2]! * v + s[c * 4 + 2]! * q
            if (d <= z[(y * smooth + (smooth >> 1)) * W + x * smooth + (smooth >> 1)]!) continue
            const ua = u * s[a * 4 + 2]! / d, vb = v * s[b * 4 + 2]! / d, wc = 1 - ua - vb
            const alpha = Math.max(0, Math.min(1, m.clear!(g.uv[a * 2]! * ua + g.uv[b * 2]! * vb + g.uv[c * 2]! * wc, g.uv[a * 2 + 1]! * ua + g.uv[b * 2 + 1]! * vb + g.uv[c * 2 + 1]! * wc)))
            if (alpha <= 0.002) continue
            shadeAt(g, t, x0 + px / detail, y0 + py / detail, m, light, 1, out)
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
    readonly parts: Solid[] = []
    readonly size: readonly [number, number]
    private last: { time: number; picture: SolidPicture | null } | null = null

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

    /** Add solids or rigs. */
    put(...parts: Solid[]): this {
        this.parts.push(...parts)
        this.last = null
        return this
    }

    /** The picture at a time. A time that is asked for again gives the same one. */
    pictureAt(time: number): SolidPicture | null {
        if (this.last?.time !== time) this.last = { time, picture: drawSolids(this.parts, this.options, this.size[0], this.size[1], time) }
        return this.last.picture
    }

    /** Where a point of the scene is, from the place of this node, and how many pixels one unit is there. Null behind the camera. */
    spot(point: Vec3, time: number = clock.now): { x: number; y: number; scale: number } | null {
        const view = viewOf(this.options, time), q = sub(point, view.eye)
        const d = q[0] * view.forward[0] + q[1] * view.forward[1] + q[2] * view.forward[2]
        if (d <= NEAR) return null
        const k = view.lens / d
        return { x: view.cx + (q[0] * view.right[0] + q[1] * view.right[1] + q[2] * view.right[2]) * k, y: view.cy - (q[0] * view.up[0] + q[1] * view.up[1] + q[2] * view.up[2]) * k, scale: k }
    }
}

/** A scene of solids: meshes with light, shadows and materials. `put` adds parts to it. */
export function solid3d(options: Solid3DOptions): Solid3D {
    return new Solid3D(options)
}
