/** Many things of one mesh: where each of them is, and the triangles of those that are seen. */
import { linearInto } from './solid-color'
import { mulPose, pose3d, simpler, type Mesh3D, type Pose3D } from './mesh'
import { rasterize, type Geometry, type Many, type Placed, type View } from './solid-geometry'
import { shown, type Surface } from './solid-light'
import type { Instances3D } from './solid-part'

/** The place, the color and the glow of each at a time. One that is not there has a place of no size. */
export function manyOf(part: Instances3D, rig: Pose3D, surface: Surface, base: readonly [number, number, number], time: number): Many {
    const { count, place } = part, m = new Float32Array(count * 12), color = new Float32Array(count * 4)
    for (let i = 0; i < count; i++) {
        const one = place(i, time)
        if (one === null) continue
        const o = i * 12, q = i * 4
        let own: Pose3D
        if (Array.isArray(one)) own = one as unknown as Pose3D
        else if (one && typeof one === 'object') own = 'pose' in one && one.pose ? mulPose(one.pose, pose3d(one)) : pose3d(one)
        else throw new Error(`instances3d: the place of number ${i} is ${shown(one)}. Give { at: [x, y, z], turn, scale, color, glow }, a pose3d, or null for one that is not there`)
        let sum = 0
        for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) sum += m[o + r * 4 + c] = rig[r * 4]! * own[c]! + rig[r * 4 + 1]! * own[4 + c]! + rig[r * 4 + 2]! * own[8 + c]! + (c === 3 ? rig[r * 4 + 3]! : 0)
        const { color: paint, glow = surface.glow } = one as { color?: never; glow?: number }
        if (!Number.isFinite(sum + glow)) throw new Error(`instances3d: number ${i} has a place or a glow that is not a number at ${time} seconds: ${shown(one)}`)
        if (paint !== undefined) linearInto(paint, color, q)
        else { color[q] = base[0]; color[q + 1] = base[1]; color[q + 2] = base[2] }
        color[q + 3] = glow
    }
    return { count, m, color }
}

/** What a mesh has for its copies: the plane of each triangle of a closed one, and the ball that it is in. */
interface Copy { mesh: Mesh3D; planes: Float32Array | null; x: number; y: number; z: number; r: number }
const copies = new WeakMap<Mesh3D, Copy>()
export function copyOf(mesh: Mesh3D): Copy {
    let made = copies.get(mesh)
    if (made) return made
    const { p, n, i } = mesh, low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity]
    for (let k = 0; k < p.length; k++) { const c = k % 3; if (p[k]! < low[c]!) low[c] = p[k]!; if (p[k]! > high[c]!) high[c] = p[k]! }
    const [x, y, z] = [0, 1, 2].map((c) => (low[c]! + high[c]!) / 2) as [number, number, number]
    let far = 0
    for (let k = 0; k < p.length; k += 3) far = Math.max(far, (p[k]! - x) ** 2 + (p[k + 1]! - y) ** 2 + (p[k + 2]! - z) ** 2)
    let planes: Float32Array | null = null
    if (mesh.closed) {
        planes = new Float32Array(i.length / 3 * 4)
        for (let t = 0; t < i.length; t += 3) {
            const a = i[t]! * 3, b = i[t + 1]! * 3, c = i[t + 2]! * 3, ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!, vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!
            let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
            // The normals of the points say which side is out.
            if (nx * (n[a]! + n[b]! + n[c]!) + ny * (n[a + 1]! + n[b + 1]! + n[c + 1]!) + nz * (n[a + 2]! + n[b + 2]! + n[c + 2]!) < 0) { nx = -nx; ny = -ny; nz = -nz }
            const o = t / 3 * 4
            planes[o] = nx; planes[o + 1] = ny; planes[o + 2] = nz; planes[o + 3] = nx * p[a]! + ny * p[a + 1]! + nz * p[a + 2]!
        }
    }
    copies.set(mesh, made = { mesh, planes, x, y, z, r: Math.sqrt(far) })
    return made
}

/** The part of the mesh that is right where one unit of it has this many pixels. Steps of half of a power of two. */
export class Levels {
    private readonly made: (Copy | undefined)[] = []
    constructor(private readonly mesh: Mesh3D) {}
    at(pixels: number): Copy {
        const pick = simpler.get(this.mesh)
        if (!pick) return this.made[0] ??= copyOf(this.mesh)
        const step = Math.max(0, Math.min(63, Math.ceil(Math.log2(Math.max(1e-6, pixels)) * 2) + 24))
        return this.made[step] ??= copyOf(pick(Math.pow(2, (step - 24) / 2)))
    }
}

const HIDE = 16
/** How near the farthest thing of each tile of the picture is. What is all behind that is hidden. */
export class Hidden {
    private readonly w: number
    private readonly h: number
    private readonly least: Float32Array
    private readonly stale: Uint8Array
    constructor(private readonly z: Float32Array, private readonly W: number, private readonly H: number) {
        this.w = Math.ceil(W / HIDE); this.h = Math.ceil(H / HIDE)
        this.least = new Float32Array(this.w * this.h)
        this.stale = new Uint8Array(this.w * this.h).fill(1)
    }
    touch(left: number, top: number, right: number, bottom: number): void {
        const { w, stale } = this
        for (let j = Math.max(0, top >> 4), je = Math.min(this.h - 1, bottom >> 4); j <= je; j++) for (let i = Math.max(0, left >> 4), ie = Math.min(w - 1, right >> 4); i <= ie; i++) stale[j * w + i] = 1
    }
    has(left: number, top: number, right: number, bottom: number, inv: number): boolean {
        const { w, least, stale } = this
        for (let j = Math.max(0, top >> 4), je = Math.min(this.h - 1, bottom >> 4); j <= je; j++) for (let i = Math.max(0, left >> 4), ie = Math.min(w - 1, right >> 4); i <= ie; i++) {
            const o = j * w + i
            if (least[o]! > inv) continue
            if (stale[o] === 0) return false
            stale[o] = 0
            let low = Infinity
            for (let y = j * HIDE, ye = Math.min(this.H, y + HIDE); y < ye && low > 0; y++) for (let x = y * this.W + i * HIDE, xe = Math.min((y + 1) * this.W, x + HIDE); x < xe; x++) { const d = this.z[x]!; if (d < low) low = d }
            least[o] = low
            if (low <= inv) return false
        }
        return true
    }
}

/** Where many things are drawn. With no depths, they are only put in the list. */
export interface Target { x0: number; y0: number; k: number; W: number; H: number; z: Float32Array | null; id: Int32Array | null; hidden: Hidden | null }

let order = new Int32Array(0), depths = new Float32Array(0)
const bins = new Int32Array(1025)

/** Draw many things, from near to far. `clear` takes the triangles of a clear material, and `each` the points of each thing. */
export function drawMany(g: Geometry, part: Placed, index: number, view: View, to: Target, clear: number[], each?: (i: number, from: number, to: number) => void): void {
    const { count, m, color } = part.many!, whole = copyOf(part.mesh), levels = new Levels(part.mesh), { side } = g
    const [ex, ey, ez] = view.eye, [rx, ry, rz] = view.right, [ux, uy, uz] = view.up, [fx, fy, fz] = view.forward
    if (order.length < count) { order = new Int32Array(Math.ceil(count * 1.3)); depths = new Float32Array(Math.ceil(count * 1.3)) }
    // The order from near to far, in steps that are fine enough.
    let low = Infinity, high = -Infinity
    for (let i = 0; i < count; i++) {
        const o = i * 12, x = m[o]! * whole.x + m[o + 1]! * whole.y + m[o + 2]! * whole.z + m[o + 3]! - ex, y = m[o + 4]! * whole.x + m[o + 5]! * whole.y + m[o + 6]! * whole.z + m[o + 7]! - ey, z = m[o + 8]! * whole.x + m[o + 9]! * whole.y + m[o + 10]! * whole.z + m[o + 11]! - ez
        depths[i] = x * fx + y * fy + z * fz
        // The number of the list, which has fewer digits.
        const d = depths[i]!
        if (d < low) low = d; if (d > high) high = d
    }
    const steps = high > low ? 1023 / (high - low) : 0
    bins.fill(0)
    for (let i = 0; i < count; i++) bins[((depths[i]! - low) * steps | 0) + 1]!++
    for (let k = 0; k < 1024; k++) bins[k + 1]! += bins[k]!
    for (let i = 0; i < count; i++) order[bins[(depths[i]! - low) * steps | 0]!++] = i

    for (let n = 0; n < count; n++) {
        const i = order[n]!, o = i * 12, d = depths[i]!
        const a0 = m[o]!, a1 = m[o + 1]!, a2 = m[o + 2]!, a4 = m[o + 4]!, a5 = m[o + 5]!, a6 = m[o + 6]!, a8 = m[o + 8]!, a9 = m[o + 9]!, a10 = m[o + 10]!
        const size = Math.sqrt(Math.max(a0 * a0 + a4 * a4 + a8 * a8, a1 * a1 + a5 * a5 + a9 * a9, a2 * a2 + a6 * a6 + a10 * a10)), r = whole.r * size
        if (size === 0 || d + r <= view.near) continue
        const x = a0 * whole.x + a1 * whole.y + a2 * whole.z + m[o + 3]! - ex, y = a4 * whole.x + a5 * whole.y + a6 * whole.z + m[o + 7]! - ey, z = a8 * whole.x + a9 * whole.y + a10 * whole.z + m[o + 11]! - ez
        // What is all on the other side of a mirror is left out, and what is on both sides is cut.
        const high = side ? side.n[0] * (x + ex) + side.n[1] * (y + ey) + side.n[2] * (z + ez) - side.d : Infinity, close = d - r <= view.near * 2
        if (high + r <= 0) continue
        const cut = close || high - r <= 0
        let near = Infinity
        if (!close) {
            // The square on the picture that holds the ball of it.
            near = 1 / (d - r)
            const w = view.lens / d * to.k, px = (view.cx - to.x0) * to.k + (x * rx + y * ry + z * rz) * w, py = (view.cy - to.y0) * to.k - (x * ux + y * uy + z * uz) * w, pr = r * view.lens * near * to.k * 1.05 + 1
            if (px + pr < 0 || py + pr < 0 || px - pr >= to.W || py - pr >= to.H) continue
            const left = Math.max(0, Math.floor(px - pr)), right = Math.min(to.W - 1, Math.ceil(px + pr)), top = Math.max(0, Math.floor(py - pr)), bottom = Math.min(to.H - 1, Math.ceil(py + pr))
            if (to.hidden?.has(left, top, right, bottom, near)) continue
            if (!part.surface.clear) to.hidden?.touch(left, top, right, bottom)
        }
        const from = g.triangles, first = g.points
        g.addCopy(levels.at(close ? 1e6 : size * view.lens / d * to.k), m, o, color, i * 4, index, view, cut)
        each?.(i, first, g.points)
        if (part.surface.clear) for (let t = from; t < g.triangles; t++) clear.push(t)
        else if (to.z && to.id) for (let t = from; t < g.triangles; t++) rasterize(g, t, to.x0, to.y0, to.k, to.W, to.H, to.z, to.id)
    }
}

/** The square of the picture that many things are in. */
export function spread(part: Placed, view: View): [left: number, top: number, right: number, bottom: number] {
    const { count, m } = part.many!, whole = copyOf(part.mesh), [ex, ey, ez] = view.eye
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
    for (let i = 0; i < count; i++) {
        const o = i * 12, r = radiusOf(m, o) * whole.r
        if (r === 0) continue
        const x = m[o]! * whole.x + m[o + 1]! * whole.y + m[o + 2]! * whole.z + m[o + 3]! - ex, y = m[o + 4]! * whole.x + m[o + 5]! * whole.y + m[o + 6]! * whole.z + m[o + 7]! - ey, z = m[o + 8]! * whole.x + m[o + 9]! * whole.y + m[o + 10]! * whole.z + m[o + 11]! - ez
        const d = x * view.forward[0] + y * view.forward[1] + z * view.forward[2]
        if (d + r <= view.near) continue
        if (d - r <= view.near * 2) return [-Infinity, -Infinity, Infinity, Infinity]
        const w = view.lens / d, px = view.cx + (x * view.right[0] + y * view.right[1] + z * view.right[2]) * w, py = view.cy - (x * view.up[0] + y * view.up[1] + z * view.up[2]) * w, pr = r * view.lens / (d - r) * 1.05
        if (px - pr < x0) x0 = px - pr; if (px + pr > x1) x1 = px + pr; if (py - pr < y0) y0 = py - pr; if (py + pr > y1) y1 = py + pr
    }
    return [x0, y0, x1, y1]
}

/** How much larger a thing is at its place, along its longest side. */
export function radiusOf(m: Float32Array, o: number): number {
    const a = m[o]!, b = m[o + 1]!, c = m[o + 2]!, d = m[o + 4]!, e = m[o + 5]!, f = m[o + 6]!, g = m[o + 8]!, h = m[o + 9]!, i = m[o + 10]!
    return Math.sqrt(Math.max(a * a + d * d + g * g, b * b + e * e + h * h, c * c + f * f + i * i))
}

/** The points of a mesh in the scene, at a place. */
export function pointsOf(mesh: Mesh3D, m: ArrayLike<number>, o: number, into: Float32Array): void {
    const { p } = mesh
    for (let k = 0; k < p.length; k += 3) {
        const x = p[k]!, y = p[k + 1]!, z = p[k + 2]!
        into[k] = m[o]! * x + m[o + 1]! * y + m[o + 2]! * z + m[o + 3]!
        into[k + 1] = m[o + 4]! * x + m[o + 5]! * y + m[o + 6]! * z + m[o + 7]!
        into[k + 2] = m[o + 8]! * x + m[o + 9]! * y + m[o + 10]! * z + m[o + 11]!
    }
}
