/**
 * The colors of a texture function as tiles of a picture. A function of an author is not GLSL, so its values are made
 * here, for the parts of a surface that can be seen and as fine as the picture needs them. A tile is kept while its
 * function does not change with the time.
 */
import { from } from './fit'
import type { View } from '../solid-geometry'
import type { Material3D } from '../solid-part'
import type { GpuMesh } from './frame'

type Texture = NonNullable<Material3D['texture']>
type Clear = NonNullable<Material3D['clear']>

/** The texels of a side of a tile, and how many more it has on each side, for a mix with the neighbors. */
export const TILE = 128
export const EDGE = 2
export const SLOT = TILE + EDGE * 2
/** The cells in a row of the page. */
export const PAGE = 1024
/** The tiles in a row of the atlas. */
export const ACROSS = 31
const ROOM = ACROSS * ACROSS
/** The bytes of tiles that are kept. */
const KEEP = 192 * 1024 * 1024

/** A part of a surface with its values: half floats of red, green, blue and how clear it is, for the texels from x and y on. */
export interface SkinTile { x: number; y: number; w: number; h: number; data: Uint16Array }
/** Where the tiles of one part are: the corner of its list on the page, its size, and from uv to its cells. */
export interface SkinPage { x: number; y: number; across: number; down: number; u: number; v: number; ku: number; kv: number }
export interface SkinData {
    tiles: SkinTile[]
    pages: SkinPage[]
    /** Four numbers for each cell: the tile in the list, and how many cells the tile covers to the right and up, as powers of two, and its corner. */
    page: Float32Array; width: number; height: number
}
export interface SkinUse { index: number }

type Region = { x0: number; y0: number; w: number; h: number; detail: number }
interface Request { stamp: string; texture: Texture | undefined; clear: Clear | undefined; mesh: GpuMesh; places: Float32Array; count: number; views: readonly View[]; region: Region }

/** A few triangles of a mesh that are next to each other. */
interface Bunch { x: number; y: number; z: number; r: number; u0: number; u1: number; v0: number; v1: number; from: number; to: number }
interface Plan { bunches: Bunch[]; ways: Float32Array; order: Uint32Array }
const orders = new WeakMap<Uint32Array, Uint32Array>()
/** The triangles of a mesh, so that those that are next to each other on the texture are next to each other in the list. */
function orderOf({ uv, i }: GpuMesh): Uint32Array {
    let made = orders.get(i)
    if (made) return made
    const count = i.length / 3, place = new Float64Array(count), [u0, u1, v0, v1] = reachOf({ uv }), ku = 1023 / Math.max(1e-9, u1 - u0), kv = 1023 / Math.max(1e-9, v1 - v0)
    const spread = (n: number) => { n = (n | (n << 8)) & 0x00ff00ff; n = (n | (n << 4)) & 0x0f0f0f0f; n = (n | (n << 2)) & 0x33333333; return (n | (n << 1)) & 0x55555555 }
    for (let t = 0; t < count; t++) { let u = 0, v = 0; for (let j = 0; j < 3; j++) { const k = i[t * 3 + j]! * 2; u += uv[k]!; v += uv[k + 1]! } place[t] = spread(Math.floor((u / 3 - u0) * ku)) + spread(Math.floor((v / 3 - v0) * kv)) * 2 }
    orders.set(i, made = new Uint32Array(count).map((_, t) => t).sort((a, b) => place[a]! - place[b]! || a - b))
    return made
}
const plans = new WeakMap<GpuMesh, Plan>()
const BUNCH = 48
function planOf(mesh: GpuMesh): Plan {
    let made = plans.get(mesh)
    if (made) return made
    const { p, uv, i } = mesh, bunches: Bunch[] = [], ways = new Float32Array(i.length / 3 * 9), order = orderOf(mesh)
    for (let from = 0; from < order.length; from += BUNCH) {
        const to = Math.min(order.length, from + BUNCH), low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity]
        let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity
        for (let t = from; t < to; t++) for (let j = 0; j < 3; j++) {
            const k = i[order[t]! * 3 + j]!
            for (let c = 0; c < 3; c++) { const w = p[k * 3 + c]!; if (w < low[c]!) low[c] = w; if (w > high[c]!) high[c] = w }
            const u = uv[k * 2]!, v = uv[k * 2 + 1]!
            if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v
        }
        for (let t = from; t < to; t++) waysOf(mesh, order[t]! * 3, ways)
        const x = (low[0]! + high[0]!) / 2, y = (low[1]! + high[1]!) / 2, z = (low[2]! + high[2]!) / 2
        bunches.push({ x, y, z, r: Math.hypot(high[0]! - x, high[1]! - y, high[2]! - z), u0, u1, v0, v1, from, to })
    }
    plans.set(mesh, made = { bunches, ways, order })
    return made
}

/** The way that a triangle goes in the scene for one of u and for one of v, and the side that it looks to: nine numbers. */
function waysOf({ p, uv, i }: GpuMesh, t: number, out: Float32Array): void {
    const a = i[t]!, b = i[t + 1]!, c = i[t + 2]!, o = t * 3
    const ex = p[b * 3]! - p[a * 3]!, ey = p[b * 3 + 1]! - p[a * 3 + 1]!, ez = p[b * 3 + 2]! - p[a * 3 + 2]!, fx = p[c * 3]! - p[a * 3]!, fy = p[c * 3 + 1]! - p[a * 3 + 1]!, fz = p[c * 3 + 2]! - p[a * 3 + 2]!
    const du = uv[b * 2]! - uv[a * 2]!, dv = uv[b * 2 + 1]! - uv[a * 2 + 1]!, gu = uv[c * 2]! - uv[a * 2]!, gv = uv[c * 2 + 1]! - uv[a * 2 + 1]!, det = du * gv - dv * gu
    out[o + 6] = ey * fz - ez * fy; out[o + 7] = ez * fx - ex * fz; out[o + 8] = ex * fy - ey * fx
    if (Math.abs(det) < 1e-12) {
        // All of it is on a line of the texture, or on a point of it.
        for (const [n, d, g] of [[0, du, gu], [3, dv, gv]] as const) { const first = Math.abs(d) >= Math.abs(g), k = first ? d : g; if (Math.abs(k) > 1e-6) { out[o + n] = (first ? ex : fx) / k; out[o + n + 1] = (first ? ey : fy) / k; out[o + n + 2] = (first ? ez : fz) / k } }
        return
    }
    const inv = 1 / det
    out[o] = (ex * gv - fx * dv) * inv; out[o + 1] = (ey * gv - fy * dv) * inv; out[o + 2] = (ez * gv - fz * dv) * inv
    out[o + 3] = (fx * du - ex * gu) * inv; out[o + 4] = (fy * du - ey * gu) * inv; out[o + 5] = (fz * du - ez * gu) * inv
}

const kept = new Map<string, SkinTile>()
let bytes = 0
const fns = new WeakMap<object, number>()
let last = 0
const idOf = (f: object | undefined): number => { if (!f) return 0; let id = fns.get(f); if (id === undefined) fns.set(f, id = ++last); return id }

/** A tile that is needed, and the part of it: its texels from x0 and y0 to x1 and y1, in steps of `STEP`. */
interface Mark { lu: number; lv: number; tx: number; ty: number; x0: number; y0: number; x1: number; y1: number }
const STEP = 16
/** The values of a function that are made for each frame, to know if it changed. */
const PROBES = 512

/** The textures of a frame. */
export class Skins {
    private readonly list: Request[] = []
    private made: SkinData | null = null
    constructor(private readonly time: number) {}

    use(texture: Texture | undefined, clear: Clear | undefined, mesh: GpuMesh, places: Float32Array, count: number, views: readonly View[], region: Region): SkinUse {
        this.list.push({ stamp: this.stamp(texture, clear, mesh), texture, clear, mesh, places, count, views, region })
        return { index: this.list.length - 1 }
    }

    /** The names of the functions with their values. */
    names(): string[] {
        return this.list.map(({ stamp }) => stamp)
    }

    /**
     * What says that the functions give the same colors as before: a few of their values, for each frame. A function can
     * change with the time, also when it does not name it, or with something else of the film.
     */
    private stamp(texture: Texture | undefined, clear: Clear | undefined, mesh: GpuMesh): string {
        const [u0, u1, v0, v1] = reachOf(mesh), { time } = this, one = new Float32Array(1), word = new Uint32Array(one.buffer)
        let a = 2166136261, b = 5381
        const put = (value: number) => { one[0] = value; a = Math.imul(a ^ word[0]!, 16777619); b = Math.imul(b, 33) ^ word[0]! }
        for (let k = 1; k <= PROBES; k++) {
            const u = u0 + (u1 - u0) * (k * 0.7548776662 % 1), v = v0 + (v1 - v0) * (k * 0.5698402910 % 1), color = texture?.(u, v, time)
            if (typeof color === 'number') put(color)
            else if (color) for (let c = 0; c < 3; c++) put(color[c]!)
            if (clear) put(clear(u, v, time))
        }
        return `${idOf(texture)} ${idOf(clear)} ${(a >>> 0).toString(36)} ${(b >>> 0).toString(36)} ${(texture?.length ?? 0) > 2 || (clear?.length ?? 0) > 2 ? time : ''}`
    }

    /** The tiles of all parts. They are made when someone asks for them. */
    data(): SkinData {
        if (this.made) return this.made
        for (let down = 0; ; down++) {
            const marks = this.list.map((request) => marksOf(request, down))
            if (marks.reduce((sum, one) => sum + one.size, 0) > ROOM && down < 8) continue
            return this.made = this.build(marks)
        }
    }

    private build(marks: Map<number, Mark>[]): SkinData {
        const tiles: SkinTile[] = [], at = new Map<SkinTile, number>(), pages: SkinPage[] = [], WIDTH = PAGE
        const parts = marks.map((set, index) => {
            const list = joined([...set.values()], reachOf(this.list[index]!.mesh))
            if (list.length === 0) return null
            let lu = -Infinity, lv = -Infinity
            for (const mark of list) { if (mark.lu > lu) lu = mark.lu; if (mark.lv > lv) lv = mark.lv }
            // A cell of the page is half of the finest tile.
            lu++; lv++
            let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
            for (const { lu: a, lv: b, tx, ty } of list) { const ku = 2 ** (lu - a), kv = 2 ** (lv - b); x0 = Math.min(x0, tx * ku); x1 = Math.max(x1, (tx + 1) * ku); y0 = Math.min(y0, ty * kv); y1 = Math.max(y1, (ty + 1) * kv) }
            // A coarse tile is wider than the surface.
            const [u0, u1, v0, v1] = reachOf(this.list[index]!.mesh)
            x0 = Math.max(x0, Math.floor(u0 * 2 ** lu)); x1 = Math.max(x0 + 1, Math.min(x1, Math.floor(u1 * 2 ** lu) + 1)); y0 = Math.max(y0, Math.floor(v0 * 2 ** lv)); y1 = Math.max(y0 + 1, Math.min(y1, Math.floor(v1 * 2 ** lv) + 1))
            return { list, lu, lv, x0, y0, across: Math.min(WIDTH, x1 - x0), down: Math.min(4096, y1 - y0), request: this.list[index]! }
        })
        // The pages lie in rows, from the highest on.
        const order = parts.map((_, k) => k).filter((k) => parts[k] !== null).sort((a, b) => parts[b]!.down - parts[a]!.down), spots = new Map<number, [number, number]>()
        let x = 0, y = 0, row = 0
        for (const k of order) {
            const { across, down } = parts[k]!
            if (x + across > WIDTH) { x = 0; y += row; row = 0 }
            spots.set(k, [x, y])
            x += across; row = Math.max(row, down)
        }
        const height = Math.max(1, y + row), page = new Float32Array(WIDTH * height * 4).fill(-1)
        parts.forEach((part, k) => {
            if (!part) { pages.push({ x: 0, y: 0, across: 0, down: 0, u: 0, v: 0, ku: 1, kv: 1 }); return }
            const [px, py] = spots.get(k)!, { list, lu, lv, x0, y0, across, down, request } = part
            pages.push({ x: px, y: py, across, down, u: x0 / 2 ** lu, v: y0 / 2 ** lv, ku: 2 ** lu, kv: 2 ** lv })
            // A fine tile lies over a coarse one, so a part of the coarse one can be all that is needed of it, or none.
            list.sort((a, b) => a.lu + a.lv - b.lu - b.lv)
            const owner = new Int32Array(across * down).fill(-1)
            list.forEach((mark, n) => {
                const su = 2 ** (lu - mark.lu), sv = 2 ** (lv - mark.lv), cx = mark.tx * su - x0, cy = mark.ty * sv - y0, left = cx + Math.floor(mark.x0 / TILE * su), right = cx + Math.ceil(mark.x1 / TILE * su), low = cy + Math.floor(mark.y0 / TILE * sv), top = cy + Math.ceil(mark.y1 / TILE * sv)
                for (let j = Math.max(0, low); j < Math.min(down, top); j++) for (let i = Math.max(0, left); i < Math.min(across, right); i++) owner[j * across + i] = n
            })
            list.forEach((mark, n) => {
                const su = lu - mark.lu, sv = lv - mark.lv, wide = 2 ** su, high = 2 ** sv, cx = mark.tx * wide - x0, cy = mark.ty * high - y0
                let x1 = -1, x2 = -1, y1 = -1, y2 = -1
                for (let j = Math.max(0, cy); j < Math.min(down, cy + high); j++) for (let i = Math.max(0, cx); i < Math.min(across, cx + wide); i++) if (owner[j * across + i] === n) { if (x1 < 0 || i < x1) x1 = i; if (i > x2) x2 = i; if (y1 < 0) y1 = j; y2 = j }
                if (x1 < 0) return
                const block = (texel: number, up: boolean) => (up ? Math.ceil(texel / STEP) : Math.floor(texel / STEP)) * STEP
                const tile = this.tile(request, { ...mark, x0: block((x1 - cx) / wide * TILE, false), x1: block((x2 + 1 - cx) / wide * TILE, true), y0: block((y1 - cy) / high * TILE, false), y1: block((y2 + 1 - cy) / high * TILE, true) })
                let at0 = at.get(tile)
                if (at0 === undefined) { at.set(tile, at0 = tiles.length); tiles.push(tile) }
                for (let j = y1; j <= y2; j++) for (let i = x1; i <= x2; i++) {
                    if (owner[j * across + i] !== n) continue
                    const o = ((py + j) * WIDTH + px + i) * 4
                    page[o] = at0; page[o + 1] = su * 64 + sv; page[o + 2] = cx; page[o + 3] = cy
                }
            })
        })
        return { tiles, pages, page, width: WIDTH, height }
    }

    private tile({ stamp, texture, clear, mesh }: Request, { lu, lv, tx, ty, x0: left, y0: low, x1: right, y1: top }: Mark): SkinTile {
        const [u0, u1, v0, v1] = reachOf(mesh)
        const step = 2 ** -lu / TILE, high = 2 ** -lv / TILE
        // Only the texels that the surface has, and those next to it.
        const x0 = Math.max(left - EDGE, Math.floor((u0 - tx * 2 ** -lu) / step) - EDGE), x1 = Math.min(right + EDGE, Math.ceil((u1 - tx * 2 ** -lu) / step) + EDGE), y0 = Math.max(low - EDGE, Math.floor((v0 - ty * 2 ** -lv) / high) - EDGE), y1 = Math.min(top + EDGE, Math.ceil((v1 - ty * 2 ** -lv) / high) + EDGE)
        const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0), key = `${stamp} ${lu} ${lv} ${tx} ${ty} ${x0} ${y0} ${w} ${h}`
        const known = kept.get(key)
        if (known) { kept.delete(key); kept.set(key, known); return known }
        const data = new Uint16Array(w * h * 4), { time } = this
        for (let j = 0, o = 0; j < h; j++) {
            const v = Math.max(v0, Math.min(v1, (ty + (y0 + j + 0.5) / TILE) * 2 ** -lv))
            for (let i = 0; i < w; i++, o += 4) {
                const u = Math.max(u0, Math.min(u1, (tx + (x0 + i + 0.5) / TILE) * 2 ** -lu))
                if (texture) {
                    const k = texture(u, v, time)
                    if (typeof k === 'number') { const half = toHalf(k); data[o] = half; data[o + 1] = half; data[o + 2] = half } else if (k) { data[o] = toHalf(k[0]); data[o + 1] = toHalf(k[1]); data[o + 2] = toHalf(k[2]) } else throw new Error(`part3d: the texture gives ${String(k)} at (${u.toFixed(2)}, ${v.toFixed(2)}). Give a number, or three for red, green and blue`)
                } else data[o] = data[o + 1] = data[o + 2] = ONE
                data[o + 3] = clear ? toHalf(Math.max(0, Math.min(1, clear(u, v, time)))) : ONE
            }
        }
        const made = { x: x0 + EDGE, y: y0 + EDGE, w, h, data }
        kept.set(key, made)
        bytes += data.byteLength
        for (const [old, tile] of kept) {
            if (bytes < KEEP || old === key) break
            kept.delete(old)
            bytes -= tile.data.byteLength
        }
        return made
    }
}

/** A small part has one tile and not many. */
function joined(list: Mark[], [u0, u1, v0, v1]: readonly [number, number, number, number]): Mark[] {
    if (list.length < 2) return list
    let lu = -Infinity, lv = -Infinity, work = 0
    for (const mark of list) { lu = Math.max(lu, mark.lu); lv = Math.max(lv, mark.lv); work += (mark.x1 - mark.x0 + EDGE * 2) * (mark.y1 - mark.y0 + EDGE * 2) }
    const ku = 2 ** lu, kv = 2 ** lv, tx = Math.floor(u0 * ku + 1e-6), ty = Math.floor(v0 * kv + 1e-6), across = Math.max(1, Math.ceil(u1 * ku - 1e-6) - tx), down = Math.max(1, Math.ceil(v1 * kv - 1e-6) - ty)
    if (across * down > 4 || (u1 - u0) * ku * (v1 - v0) * kv * TILE * TILE > work * 1.5) return list
    return Array.from({ length: across * down }, (_, k) => ({ lu, lv, tx: tx + k % across, ty: ty + Math.floor(k / across), x0: 0, y0: 0, x1: TILE, y1: TILE }))
}

const reaches = new WeakMap<Float32Array, [number, number, number, number]>()
/** The least and the most of u and of v. */
function reachOf({ uv }: Pick<GpuMesh, 'uv'>): [number, number, number, number] {
    let made = reaches.get(uv)
    if (made) return made
    made = [Infinity, -Infinity, Infinity, -Infinity]
    for (let k = 0; k < uv.length; k += 2) { made[0] = Math.min(made[0], uv[k]!); made[1] = Math.max(made[1], uv[k]!); made[2] = Math.min(made[2], uv[k + 1]!); made[3] = Math.max(made[3], uv[k + 1]!) }
    reaches.set(uv, made)
    return made
}

/** The tiles that a part needs. Each step of `down` is half of the texels. */
function marksOf({ mesh, places, count, views, region }: Request, down: number): Map<number, Mark> {
    const out = new Map<number, Mark>(), { bunches, ways, order } = planOf(mesh), right = region.x0 + region.w / region.detail, bottom = region.y0 + region.h / region.detail, fine = region.detail * 2 ** -down
    const [U0, U1, V0, V1] = reachOf(mesh), mostU = Math.floor(Math.log2(256 / Math.max(1e-6, U1 - U0))), mostV = Math.floor(Math.log2(256 / Math.max(1e-6, V1 - V0)))
    const level = (pixels: number, most: number) => Math.max(-12, Math.min(most, Math.ceil(Math.log2(Math.max(1e-6, pixels * fine) / TILE))))
    // `wide` is how many pixels it is from side to side. It has no more texels than that, also where a triangle that is
    // thin goes far on the texture.
    const mark = (u0: number, u1: number, v0: number, v1: number, pu: number, pv: number, wide: number, last = true): boolean => {
        let lu = level(Math.min(pu, wide * 1.5 / Math.max(1e-6, u1 - u0)), mostU), lv = level(Math.min(pv, wide * 1.5 / Math.max(1e-6, v1 - v0)), mostV)
        // A part of a surface that is near the eye can be large. It has few tiles in each direction, and not thousands.
        while ((u1 - u0) * 2 ** lu > 64) lu--
        while ((v1 - v0) * 2 ** lv > 64) lv--
        const ku = 2 ** lu, kv = 2 ** lv, eps = 1e-6
        // The box of a triangle is two times as large as the triangle, so a large one is cut first.
        if (!last && ((u1 - u0) * ku > 1.5 || (v1 - v0) * kv > 1.5)) return false
        for (let ty = Math.floor(v0 * kv + eps), ye = Math.max(ty, Math.ceil(v1 * kv - eps) - 1); ty <= ye; ty++) for (let tx = Math.floor(u0 * ku + eps), xe = Math.max(tx, Math.ceil(u1 * ku - eps) - 1); tx <= xe; tx++) {
            const x0 = Math.max(0, Math.floor((u0 * ku - tx) * TILE / STEP - 0.01)) * STEP, x1 = Math.min(TILE, Math.ceil((u1 * ku - tx) * TILE / STEP + 0.01) * STEP), y0 = Math.max(0, Math.floor((v0 * kv - ty) * TILE / STEP - 0.01)) * STEP, y1 = Math.min(TILE, Math.ceil((v1 * kv - ty) * TILE / STEP + 0.01) * STEP)
            const key = ((lu + 16) * 64 + lv + 16) * 1e9 + (ty & 16383) * 16384 + (tx & 16383), old = out.get(key)
            if (!old) out.set(key, { lu, lv, tx, ty, x0, y0, x1, y1 })
            else { if (x0 < old.x0) old.x0 = x0; if (y0 < old.y0) old.y0 = y0; if (x1 > old.x1) old.x1 = x1; if (y1 > old.y1) old.y1 = y1 }
        }
        return true
    }
    const step = Math.max(1, Math.floor(count / 400))
    for (let n = 0; n < count; n += step) {
        const o = n * 12, m = places, size = Math.sqrt(Math.max(m[o]! ** 2 + m[o + 4]! ** 2 + m[o + 8]! ** 2, m[o + 1]! ** 2 + m[o + 5]! ** 2 + m[o + 9]! ** 2, m[o + 2]! ** 2 + m[o + 6]! ** 2 + m[o + 10]! ** 2))
        if (size === 0) continue
        for (const { eye, right: rx, up, forward, lens, cx, cy } of views) {
            // The eye from the mesh, for the triangles of a closed one that look away.
            const back = mesh.closed ? from(m, o, eye) : null
            /** How far one of u, or of v, goes across the way of the eye, for each unit of the distance. */
            const across = (q: number, X: number, Y: number, Z: number, far: number) => {
                const a = ways[q]!, b = ways[q + 1]!, c = ways[q + 2]!, wx = m[o]! * a + m[o + 1]! * b + m[o + 2]! * c, wy = m[o + 4]! * a + m[o + 5]! * b + m[o + 6]! * c, wz = m[o + 8]! * a + m[o + 9]! * b + m[o + 10]! * c, along = (wx * X + wy * Y + wz * Z) / far
                return Math.sqrt(Math.max(0, wx * wx + wy * wy + wz * wz - along * along))
            }
            const away = (t: number) => { if (!back) return false; const q = t * 3, k = mesh.i[t]! * 3; return ways[q + 6]! * (back[0] - mesh.p[k]!) + ways[q + 7]! * (back[1] - mesh.p[k + 1]!) + ways[q + 8]! * (back[2] - mesh.p[k + 2]!) < 0 }
            for (const bunch of bunches) {
                const X = m[o]! * bunch.x + m[o + 1]! * bunch.y + m[o + 2]! * bunch.z + m[o + 3]! - eye[0], Y = m[o + 4]! * bunch.x + m[o + 5]! * bunch.y + m[o + 6]! * bunch.z + m[o + 7]! - eye[1], Z = m[o + 8]! * bunch.x + m[o + 9]! * bunch.y + m[o + 10]! * bunch.z + m[o + 11]! - eye[2], r = bunch.r * size
                const d = X * forward[0] + Y * forward[1] + Z * forward[2]
                if (d + r <= 0.02) continue
                if (d - r > r * 4) {
                    const k = lens / d, px = cx + (X * rx[0] + Y * rx[1] + Z * rx[2]) * k, py = cy - (X * up[0] + Y * up[1] + Z * up[2]) * k, pr = r * lens / (d - r) * 1.1
                    if (px + pr < region.x0 || px - pr > right || py + pr < region.y0 || py - pr > bottom) continue
                    const far = Math.sqrt(X * X + Y * Y + Z * Z), near = lens / (d - r)
                    let pu = -1, pv = -1
                    for (let n = bunch.from; n < bunch.to; n++) { const t = order[n]! * 3; if (away(t)) continue; const a = across(t * 3, X, Y, Z, far), b = across(t * 3 + 3, X, Y, Z, far); if (a > pu) pu = a; if (b > pv) pv = b }
                    if (pu >= 0) mark(bunch.u0, bunch.u1, bunch.v0, bunch.v1, pu * near, pv * near, 2 * r * near)
                    continue
                }
                // It is large and near. Its triangles are cut until each piece is as far as its corners.
                for (let n = bunch.from; n < bunch.to; n++) {
                    const t = order[n]! * 3
                    if (away(t)) continue
                    const at: number[][] = []
                    for (let j = 0; j < 3; j++) {
                        const q = mesh.i[t + j]!, x = mesh.p[q * 3]!, y = mesh.p[q * 3 + 1]!, z = mesh.p[q * 3 + 2]!
                        const wx = m[o]! * x + m[o + 1]! * y + m[o + 2]! * z + m[o + 3]! - eye[0], wy = m[o + 4]! * x + m[o + 5]! * y + m[o + 6]! * z + m[o + 7]! - eye[1], wz = m[o + 8]! * x + m[o + 9]! * y + m[o + 10]! * z + m[o + 11]! - eye[2]
                        at.push([wx * rx[0] + wy * rx[1] + wz * rx[2], wx * up[0] + wy * up[1] + wz * up[2], wx * forward[0] + wy * forward[1] + wz * forward[2], mesh.uv[q * 2]!, mesh.uv[q * 2 + 1]!])
                    }
                    piece(at as Corner[], 0, (u0, u1, v0, v1, d, wide, sx, sy, sd, last) => {
                        // The middle of the piece, as the eye sees it.
                        const x = rx[0] * sx + up[0] * sy + forward[0] * sd, y = rx[1] * sx + up[1] * sy + forward[1] * sd, z = rx[2] * sx + up[2] * sy + forward[2] * sd, far = Math.sqrt(x * x + y * y + z * z) || 1
                        return mark(u0, u1, v0, v1, across(t * 3, x, y, z, far) * lens / d, across(t * 3 + 3, x, y, z, far) * lens / d, wide * lens / d, last)
                    }, { left: (region.x0 - cx) / lens, right: (right - cx) / lens, top: (cy - region.y0) / lens, bottom: (cy - bottom) / lens })
                }
            }
        }
    }
    return out
}

type Corner = [x: number, y: number, d: number, u: number, v: number]
interface Sight { left: number; right: number; top: number; bottom: number }
function piece(at: Corner[], depth: number, mark: (u0: number, u1: number, v0: number, v1: number, d: number, wide: number, x: number, y: number, z: number, last: boolean) => boolean, sight: Sight): void {
    const [a, b, c] = at as [Corner, Corner, Corner], near = 0.04
    if (a[2] < near && b[2] < near && c[2] < near) return
    const out = (f: (q: Corner) => boolean) => f(a) && f(b) && f(c)
    if (out((q) => q[0] < sight.left * q[2]) || out((q) => q[0] > sight.right * q[2]) || out((q) => q[1] > sight.top * q[2]) || out((q) => q[1] < sight.bottom * q[2])) return
    const least = Math.min(a[2], b[2], c[2]), most = Math.max(a[2], b[2], c[2]), flat = !(least < near || most > least * 1.25)
    if ((flat || depth >= 14) && mark(Math.min(a[3], b[3], c[3]), Math.max(a[3], b[3], c[3]), Math.min(a[4], b[4], c[4]), Math.max(a[4], b[4], c[4]), Math.max(near, least), Math.max(len(a, b), len(b, c), len(c, a)), (a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3, depth >= 14)) return
    const long = [len(a, b), len(b, c), len(c, a)], k = long.indexOf(Math.max(...long)), p = at[k]!, q = at[(k + 1) % 3]!, r = at[(k + 2) % 3]!, m = p.map((n, j) => (n + q[j]!) / 2) as Corner
    piece([p, m, r], depth + 1, mark, sight)
    piece([m, q, r], depth + 1, mark, sight)
}
const len = (a: Corner, b: Corner) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

const ONE = 0x3c00
const bits = new Float32Array(1), whole = new Uint32Array(bits.buffer)
/** A number as a half float. */
export function toHalf(value: number): number {
    if (!(value > 0)) { if (Number.isNaN(value)) throw new Error('part3d: a texture gives NaN. Give a number, or three for red, green and blue'); if (value === 0) return 0 }
    bits[0] = value
    const x = whole[0]!, sign = (x >>> 16) & 0x8000, e = ((x >>> 23) & 0xff) - 112
    if (e <= 0) return e < -10 ? sign : sign | (((x & 0x7fffff) | 0x800000) >> (14 - e))
    if (e >= 31) return sign | 0x7bff
    return sign | (e << 10) | ((x & 0x7fffff) >> 13)
}
