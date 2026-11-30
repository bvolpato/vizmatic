/** The painter of solids: it draws a frame of them with WebGL, one sample at a time. */
import { type Gpu, type GpuPainter, type GpuProgram, type GpuSurface, type GpuTarget, type GpuView } from '../../gpu-picture'
import { mul as mulMat, type Mat } from '../../geometry'
import { authorError } from '../../gpu-glsl'
import type { Air } from './air'
import type { FieldBody } from './field'
import { fieldFragment, FIELD_VERTEX } from './field-glsl'
import { tileTexture } from '../../tile'
import { ADD_FRAGMENT, AIR_FRAGMENT, AROUND_FRAGMENT, BACK_FRAGMENT, BACK_OF_GLASS, CALM_FRAGMENT, CLEAR_FRAGMENT, DISC_FRAGMENT, DISC_VERTEX, HALF_FRAGMENT, LIGHT_FRAGMENT, MEAN_FRAGMENT, OPEN_FRAGMENT, PART_FRAGMENT, SHADOW_FRAGMENT, SMOOTH_FRAGMENT, SPREAD_FRAGMENT, STAY_FRAGMENT, SURFACE_FRAGMENT, VERTEX } from './glsl'
import { ACROSS, PAGE, SLOT, type SkinData, type SkinTile } from './skin'

export interface MeshData { closed: boolean; p: Float32Array; n: Float32Array; uv: Float32Array; c: Float32Array | null; i: Uint32Array }
/** What is clear, from far to near. A draw with a part of -1 is some of the triangles. */
export interface OrderData { part: Int32Array; at: Int32Array; draws: { part: number; mesh: number; from: number; count: number }[] }
export interface RunData { mesh: number; from: number; count: number }
export interface PartData {
    mesh: number; live: Shape[] | null
    clear: boolean; glass: boolean; casts: boolean; lampCasts: boolean; mirror: boolean; catcher: boolean; moves: boolean; flipped: boolean
    many: { places: Float32Array[]; color: Float32Array; levels: RunData[]; casts: RunData[] } | null
}
export interface SunData { right: readonly number[]; up: readonly number[]; to: readonly number[]; x: number; y: number; size: number; side: number; low: number; high: number }
export interface LampData { lamp: number; at: readonly number[]; axis: readonly number[]; nearest: number; span: number; faces: 1 | 6; first: number }

/** A frame of solids as the page gets it: numbers and lists of numbers. */
export interface SolidData {
    scene: number
    middle: readonly [number, number]
    moments: number
    /** Eighteen numbers for each moment: the eye, its three ways, the lens, the middle, the near plane, the sharp plane. */
    cameras: Float32Array
    open: number
    /** Which of several pictures of one moment this is, of how many. */
    part: readonly [index: number, of: number]
    meshes: MeshData[]
    parts: PartData[]
    /** Bodies that are distances. Their materials come after those of the parts. */
    fields: Omit<FieldBody, 'key'>[]
    /** Twelve numbers for each part at each moment. */
    places: Float32Array
    materials: Float32Array
    skins: SkinData | null
    skinOf: Int32Array
    lamps: Float32Array
    shadows: LampData[]
    layers: number
    light: { to: readonly number[]; sun: readonly number[]; top: readonly number[]; horizon: readonly number[]; ground: readonly number[]; fog: readonly number[] | null; fogRange: readonly number[] }
    sun: SunData | null
    air: Air | null
    soft: number
    corners: readonly [strength: number, reach: number]
    exposure: number
    film: boolean
    order: OrderData
    /** The plane of the mirrors, and how rough the roughest is. The clear triangles have another order there. */
    mirror: { n: readonly number[]; d: number; rough: number; order: OrderData } | null
    /** Something that throws a shadow moves. */
    shadowMoves: boolean
}

const CAM = 18
/** The texels of a side of a map of a lamp. */
const LAMP = 1024
/** The triangles that a picture may draw into the maps of its lamps. */
const WORK = 80e6

type Surface = { width: number; height: number; framebuffer: WebGLFramebuffer; textures: readonly WebGLTexture[] }

/** What the GPU can do that not each one can. */
interface Able { clip: { clipControlEXT(origin: number, depth: number): void; LOWER_LEFT_EXT: number; ZERO_TO_ONE_EXT: number; NEGATIVE_ONE_TO_ONE_EXT: number } | null }
const able = new WeakMap<Gpu, Able>()
function ableOf(gpu: Gpu): Able {
    let made = able.get(gpu)
    if (!made) able.set(gpu, made = { clip: gpu.gl.getExtension('EXT_clip_control') as Able['clip'] })
    return made
}

function texture(gl: WebGL2RenderingContext, target: number, internal: number, width: number, height: number, layers: number, filter: number): WebGLTexture {
    const made = gl.createTexture()!
    gl.bindTexture(target, made)
    if (target === gl.TEXTURE_2D_ARRAY) gl.texStorage3D(target, 1, internal, width, height, layers)
    else gl.texStorage2D(target, 1, internal, width, height)
    for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(target, name, filter)
    for (const name of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(target, name, gl.CLAMP_TO_EDGE)
    return made
}

/** The textures of one picture: the surface of each pixel, its light, how open it is, and the sums. */
type Values = Record<string, number | boolean | ArrayLike<number>>

interface Targets { width: number; height: number; depth: WebGLTexture; surface: Surface; lit: Surface; open: Surface; soft: Surface; sums: Surface; all: WebGLTexture[]; buffers: WebGLFramebuffer[] }
function targetsOf(gpu: Gpu, name: string, width: number, height: number, whole = true): Targets {
    const { gl } = gpu
    return gpu.keep('solids targets', `${name} ${width} ${height}`, (): Targets => {
        const all: WebGLTexture[] = [], buffers: WebGLFramebuffer[] = []
        const make = (internal: number, filter: number = gl.NEAREST) => { const t = texture(gl, gl.TEXTURE_2D, internal, width, height, 1, filter); all.push(t); return t }
        const into = (textures: WebGLTexture[], depth: WebGLTexture | null): Surface => {
            const framebuffer = gl.createFramebuffer()!
            buffers.push(framebuffer)
            gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
            textures.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0))
            if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0)
            gl.drawBuffers(textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i))
            if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) throw new Error(`This browser cannot draw solids of ${width} by ${height} pixels.`)
            return { width, height, framebuffer, textures }
        }
        const depth = make(gl.DEPTH_COMPONENT32F)
        return {
            width, height, depth, all, buffers,
            surface: into([make(gl.RGBA16F), make(gl.RGBA16F), make(gl.RGBA16F), make(gl.RGBA32F)], depth),
            lit: into([make(gl.RGBA16F, gl.LINEAR)], depth),
            open: into([whole ? make(gl.R8) : texture1(all, gl, gl.R8)], null), soft: into([whole ? make(gl.R8) : texture1(all, gl, gl.R8)], null),
            sums: into(whole ? [make(gl.RGBA32F), make(gl.RG32F)] : [texture1(all, gl, gl.RGBA32F), texture1(all, gl, gl.RG32F)], null),
        }
    }, width * height * (whole ? 82 : 54), ({ all, buffers }) => { all.forEach((t) => gl.deleteTexture(t)); buffers.forEach((b) => gl.deleteFramebuffer(b)) })
}

const texture1 = (all: WebGLTexture[], gl: WebGL2RenderingContext, internal: number): WebGLTexture => { const made = texture(gl, gl.TEXTURE_2D, internal, 1, 1, 1, gl.NEAREST); all.push(made); return made }

/** A map of shadows with its depth, or many of them in layers. */
interface Map2D { texture: WebGLTexture; buffers: WebGLFramebuffer[] }
function shadowMap(gpu: Gpu, name: string, side: number, layers: number): Map2D {
    const { gl } = gpu
    return gpu.keep('solids shadows', `${name} ${side} ${layers}`, (): Map2D => {
        const target = layers > 0 ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, made = texture(gl, target, gl.DEPTH_COMPONENT32F, side, side, layers, gl.NEAREST)
        const buffers = Array.from({ length: Math.max(1, layers) }, (_, k) => {
            const buffer = gl.createFramebuffer()!
            gl.bindFramebuffer(gl.FRAMEBUFFER, buffer)
            if (layers > 0) gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, made, 0, k)
            else gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, made, 0)
            gl.drawBuffers([gl.NONE])
            return buffer
        })
        return { texture: made, buffers }
    }, side * side * 4 * Math.max(1, layers), ({ texture: t, buffers }) => { gl.deleteTexture(t); buffers.forEach((b) => gl.deleteFramebuffer(b)) })
}

// ── Geometry ────────────────────────────────────────────────────────────────

/** The bytes of a point: where it is, its normal, its place on the texture, its color, and its part. */
const POINT = 40
/** Triangles of the merged list that are drawn together. */
interface Run { glass: boolean; from: number; count: number; cull: 0 | 1 | -1; casts: boolean; lampCasts: boolean; mirrors: boolean; catcher: boolean; parts: { part: number; from: number; count: number }[] }
/** Where the points of a part are. `live`: they are those of a moment, and `goes`: they have a way. */
interface Entry { at: number; mesh: MeshData; live: boolean; goes: boolean }
interface Merged { vao: WebGLVertexArrayObject; points: WebGLBuffer; index: WebGLBuffer; ways: WebGLBuffer | null; runs: Run[]; first: Map<number, Entry>; signature: string; parts: number; clear: [Clear | null, Clear | null] }
interface Shape { p: Float32Array; n: Float32Array }
interface Clear { vao: WebGLVertexArrayObject; index: WebGLBuffer; count: number }

class Geometry {
    merged: Merged | null = null
    constructor(private readonly gl: WebGL2RenderingContext) {}

    private attributes(points: WebGLBuffer): void {
        const { gl } = this
        gl.bindBuffer(gl.ARRAY_BUFFER, points)
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, POINT, 0)
        gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.SHORT, true, POINT, 12)
        gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, POINT, 20)
        gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_SHORT, true, POINT, 28)
        gl.enableVertexAttribArray(4); gl.vertexAttribIPointer(4, 1, gl.UNSIGNED_INT, POINT, 36)
    }

    private bytes(mesh: MeshData, part: number, p = mesh.p, n = mesh.n): ArrayBuffer {
        const count = mesh.p.length / 3, out = new ArrayBuffer(count * POINT), f = new Float32Array(out), s = new Int16Array(out), h = new Uint16Array(out), u = new Uint32Array(out)
        for (let k = 0; k < count; k++) {
            const a = k * 10, b = k * 20, o = k * 3
            f[a] = p[o]!; f[a + 1] = p[o + 1]!; f[a + 2] = p[o + 2]!
            s[b + 6] = n[o]! * 32767; s[b + 7] = n[o + 1]! * 32767; s[b + 8] = n[o + 2]! * 32767
            f[a + 5] = mesh.uv[k * 2]!; f[a + 6] = mesh.uv[k * 2 + 1]!
            for (let c = 0; c < 3; c++) h[b + 14 + c] = mesh.c ? Math.min(65535, Math.max(0, mesh.c[o + c]! * 65535)) : 65535
            u[a + 9] = part
        }
        return out
    }

    /** The list of all parts that are one mesh, made again when the parts change. */
    update(data: SolidData): Merged {
        const { gl } = this, parts = data.parts
        let signature = ''
        parts.forEach((part) => { signature += part.many ? 'm ' : `${data.meshes[part.mesh]!.p.length} ${part.flipped ? 1 : 0}${part.casts ? 1 : 0}${part.lampCasts ? 1 : 0}${part.mirror ? 1 : 0}${part.catcher ? 1 : 0}${part.clear ? 1 : 0} ` })
        const old = this.merged
        if (old && old.signature === signature && [...old.first].every(([index, { mesh }]) => data.meshes[parts[index]!.mesh]!.i === mesh.i)) {
            for (const [index, entry] of old.first) {
                const mesh = data.meshes[parts[index]!.mesh]!
                if (!entry.live && mesh.p === entry.mesh.p && mesh.n === entry.mesh.n && mesh.uv === entry.mesh.uv && mesh.c === entry.mesh.c) continue
                gl.bindBuffer(gl.ARRAY_BUFFER, old.points)
                gl.bufferSubData(gl.ARRAY_BUFFER, entry.at * POINT, this.bytes(mesh, index))
                entry.mesh = mesh
                entry.live = false
            }
            this.orders(old, data)
            return old
        }
        this.free()
        const list = parts.map((part, index) => ({ part, index, mesh: data.meshes[part.mesh]! })).filter(({ part }) => !part.many), total = list.reduce((sum, { mesh }) => sum + mesh.p.length / 3, 0)
        const points = gl.createBuffer()!, first = new Map<number, Entry>()
        gl.bindVertexArray(null)
        gl.bindBuffer(gl.ARRAY_BUFFER, points)
        gl.bufferData(gl.ARRAY_BUFFER, Math.max(1, total) * POINT, gl.DYNAMIC_DRAW)
        let at = 0
        for (const { index, mesh } of list) {
            gl.bufferSubData(gl.ARRAY_BUFFER, at * POINT, this.bytes(mesh, index))
            first.set(index, { at, mesh, live: false, goes: false })
            at += mesh.p.length / 3
        }
        const kindOf = ({ part, mesh }: (typeof list)[number]): string => `${mesh.closed ? (part.flipped ? -1 : 1) : 0} ${part.casts ? 1 : 0} ${part.lampCasts ? 1 : 0} ${part.mirror ? 1 : 0} ${part.catcher ? 1 : 0} ${part.clear ? 1 : 0}`
        // Closed glass is in the list too, for what is behind its back.
        const solid = list.filter(({ part, mesh }) => !part.clear || (part.glass && mesh.closed)), kinds = [...new Set(solid.map(kindOf))].sort(), runs: Run[] = [], index = new Uint32Array(solid.reduce((sum, { mesh }) => sum + mesh.i.length, 0))
        let next = 0
        for (const kind of kinds) {
            const from = next, inRun: Run['parts'] = [], [cull, casts, lampCasts, mirrors, catcher, glass] = kind.split(' ').map(Number)
            for (const one of solid) {
                if (kindOf(one) !== kind) continue
                const base = first.get(one.index)!.at, { i } = one.mesh
                inRun.push({ part: one.index, from: next, count: i.length })
                for (let k = 0; k < i.length; k++) index[next++] = i[k]! + base
            }
            runs.push({ glass: glass === 1, from, count: next - from, cull: cull as Run['cull'], casts: casts === 1, lampCasts: lampCasts === 1, mirrors: mirrors === 1, catcher: catcher === 1, parts: inRun })
        }
        const vao = gl.createVertexArray()!, buffer = gl.createBuffer()!
        gl.bindVertexArray(vao)
        this.attributes(points)
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer)
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW)
        gl.bindVertexArray(null)
        const made: Merged = { vao, points, index: buffer, ways: null, runs, first, signature, parts: parts.length, clear: [null, null] }
        this.merged = made
        this.orders(made, data)
        return made
    }

    private orders(merged: Merged, data: SolidData): void {
        this.order(merged, 0, data.order)
        if (data.mirror) this.order(merged, 1, data.mirror.order)
    }

    /** The clear triangles, from far to near, as the eye or a mirror sees them. */
    private order(merged: Merged, which: 0 | 1, { part, at }: SolidData['order']): void {
        const { gl } = this
        let clear = merged.clear[which]
        if (part.length === 0) { if (clear) clear.count = 0; return }
        if (!clear) {
            const vao = gl.createVertexArray()!, index = gl.createBuffer()!
            gl.bindVertexArray(vao)
            this.attributes(merged.points)
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index)
            gl.bindVertexArray(null)
            merged.clear[which] = clear = { vao, index, count: 0 }
        }
        const list = new Uint32Array(part.length * 3)
        for (let k = 0; k < part.length; k++) {
            const base = merged.first.get(part[k]!)!, { i } = base.mesh
            for (let j = 0; j < 3; j++) list[k * 3 + j] = i[at[k]! + j]! + base.at
        }
        gl.bindVertexArray(null)
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, clear.index)
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, list, gl.DYNAMIC_DRAW)
        clear.count = list.length
    }

    /** The points of meshes that change, at a moment, and how far they go from the moment before it to the one after it. */
    live(data: SolidData, shares: readonly number[], merged: Merged): void {
        const { gl } = this
        data.parts.forEach((part, index) => {
            const entry = merged.first.get(index)
            if (!entry) return
            if (!part.live) {
                if (!entry.goes) return
                // It went in another frame.
                gl.bindBuffer(gl.ARRAY_BUFFER, merged.ways!)
                gl.bufferSubData(gl.ARRAY_BUFFER, entry.at * 12, new Float32Array(entry.mesh.p.length))
                entry.goes = false
                return
            }
            entry.live = entry.goes = true
            const [a, middle, b] = part.live as [Shape, Shape, Shape], mesh = entry.mesh, size = mesh.p.length
            /** The numbers of a list at a share of the time. */
            const at = (name: 'p' | 'n', share: number) => { const from = (share < 0.5 ? a : middle)[name], to = (share < 0.5 ? middle : b)[name], k = share < 0.5 ? share * 2 : share * 2 - 1, out = new Float32Array(size); for (let j = 0; j < size; j++) out[j] = from[j]! + (to[j]! - from[j]!) * k; return out }
            const n = at('n', shares[0]!)
            for (let j = 0; j < size; j += 3) { const l = Math.hypot(n[j]!, n[j + 1]!, n[j + 2]!) || 1; n[j]! /= l; n[j + 1]! /= l; n[j + 2]! /= l }
            gl.bindBuffer(gl.ARRAY_BUFFER, merged.points)
            gl.bufferSubData(gl.ARRAY_BUFFER, entry.at * POINT, this.bytes(mesh, index, at('p', shares[0]!), n))
            if (!merged.ways) {
                let total = 0
                for (const one of merged.first.values()) total = Math.max(total, one.at + one.mesh.p.length / 3)
                merged.ways = gl.createBuffer()!
                gl.bindBuffer(gl.ARRAY_BUFFER, merged.ways)
                gl.bufferData(gl.ARRAY_BUFFER, total * 12, gl.DYNAMIC_DRAW)
                gl.bindVertexArray(merged.vao)
                gl.enableVertexAttribArray(5)
                gl.vertexAttribPointer(5, 3, gl.FLOAT, false, 12, 0)
                gl.bindVertexArray(null)
            }
            const way = at('p', shares[2]!), before = at('p', shares[1]!)
            for (let j = 0; j < size; j++) way[j]! -= before[j]!
            gl.bindBuffer(gl.ARRAY_BUFFER, merged.ways)
            gl.bufferSubData(gl.ARRAY_BUFFER, entry.at * 12, way)
        })
    }

    free(): void {
        const { gl, merged } = this
        if (!merged) return
        gl.deleteVertexArray(merged.vao); gl.deleteBuffer(merged.points); gl.deleteBuffer(merged.index)
        for (const clear of merged.clear) if (clear) { gl.deleteVertexArray(clear.vao); gl.deleteBuffer(clear.index) }
        if (merged.ways) gl.deleteBuffer(merged.ways)
        this.merged = null
    }
}

const balls = new WeakMap<Float32Array, readonly [number, number, number, number]>()
/** The middle of a mesh, and how far it goes from there. */
function ballOf({ p }: MeshData): readonly [number, number, number, number] {
    let made = balls.get(p)
    if (made) return made
    const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity]
    for (let k = 0; k < p.length; k++) { const c = k % 3; if (p[k]! < low[c]!) low[c] = p[k]!; if (p[k]! > high[c]!) high[c] = p[k]! }
    const [x, y, z] = [0, 1, 2].map((c) => (low[c]! + high[c]!) / 2) as [number, number, number]
    let far = 0
    for (let k = 0; k < p.length; k += 3) far = Math.max(far, (p[k]! - x) ** 2 + (p[k + 1]! - y) ** 2 + (p[k + 2]! - z) ** 2)
    balls.set(p, made = [x, y, z, Math.sqrt(far)])
    return made
}

/** The points of a mesh for many things of it, kept by its points. */
function copyPoints(gpu: Gpu, mesh: MeshData): WebGLBuffer {
    const { gl } = gpu
    return gpu.keep(mesh.p, 'solids copy', () => {
        const count = mesh.p.length / 3, out = new ArrayBuffer(count * POINT), f = new Float32Array(out), s = new Int16Array(out), h = new Uint16Array(out)
        for (let k = 0; k < count; k++) {
            const a = k * 10, b = k * 20, o = k * 3
            f[a] = mesh.p[o]!; f[a + 1] = mesh.p[o + 1]!; f[a + 2] = mesh.p[o + 2]!
            s[b + 6] = mesh.n[o]! * 32767; s[b + 7] = mesh.n[o + 1]! * 32767; s[b + 8] = mesh.n[o + 2]! * 32767
            f[a + 5] = mesh.uv[k * 2]!; f[a + 6] = mesh.uv[k * 2 + 1]!
            for (let c = 0; c < 3; c++) h[b + 14 + c] = mesh.c ? Math.min(65535, Math.max(0, mesh.c[o + c]! * 65535)) : 65535
        }
        const buffer = gl.createBuffer()!
        gl.bindVertexArray(null)
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
        gl.bufferData(gl.ARRAY_BUFFER, out, gl.STATIC_DRAW)
        return buffer
    }, mesh.p.length / 3 * POINT, (buffer) => gl.deleteBuffer(buffer))
}

/** Bind many things of a mesh: its points, and the places of the things from one number on. */
function bindMany(gpu: Gpu, vao: WebGLVertexArrayObject, mesh: MeshData, many: NonNullable<PartData['many']>, from: number): void {
    const { gl } = gpu, points = copyPoints(gpu, mesh), index = gpu.buffer(mesh.i, 'index'), rows = many.places.map((list) => gpu.buffer(list)), tint = gpu.buffer(many.color)
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, points)
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, POINT, 0)
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.SHORT, true, POINT, 12)
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, POINT, 20)
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_SHORT, true, POINT, 28)
    const row = (buffer: WebGLBuffer, first: number) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
        for (let k = 0; k < 3; k++) { gl.enableVertexAttribArray(first + k); gl.vertexAttribPointer(first + k, 4, gl.FLOAT, false, 48, from * 48 + k * 16); gl.vertexAttribDivisor(first + k, 1) }
    }
    const last = rows.length - 1
    row(rows[last >> 1]!, 4)
    gl.bindBuffer(gl.ARRAY_BUFFER, tint)
    gl.enableVertexAttribArray(7); gl.vertexAttribPointer(7, 4, gl.FLOAT, false, 16, from * 16); gl.vertexAttribDivisor(7, 1)
    row(rows[0]!, 8)
    row(rows[last]!, 11)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index)
}

// ── Skins ───────────────────────────────────────────────────────────────────

/** The tiles of textures in one large texture. */
class Atlas {
    readonly texture: WebGLTexture
    private readonly slots = new Map<Uint16Array, number>()
    private readonly owner: (Uint16Array | null)[] = Array.from({ length: ACROSS * ACROSS }, () => null)
    private readonly used = new Int32Array(ACROSS * ACROSS)
    private turn = 0
    private next = 0
    constructor(private readonly gl: WebGL2RenderingContext) {
        this.texture = texture(gl, gl.TEXTURE_2D, gl.RGBA16F, ACROSS * SLOT, ACROSS * SLOT, 1, gl.LINEAR)
    }
    /** The slot of each tile, with what is not there put there. */
    place(tiles: readonly SkinTile[]): Int32Array {
        const { gl } = this
        this.turn++
        const out = new Int32Array(tiles.length)
        for (const tile of tiles) { const slot = this.slots.get(tile.data); if (slot !== undefined) this.used[slot] = this.turn }
        tiles.forEach((tile, n) => {
            let slot = this.slots.get(tile.data)
            if (slot === undefined) {
                // The next slot that no tile of this frame has.
                for (let tries = 0; tries < this.owner.length && this.used[this.next] === this.turn; tries++) this.next = (this.next + 1) % this.owner.length
                slot = this.next
                this.next = (this.next + 1) % this.owner.length
                const old = this.owner[slot]
                if (old) this.slots.delete(old)
                this.owner[slot] = tile.data
                this.slots.set(tile.data, slot)
                gl.bindTexture(gl.TEXTURE_2D, this.texture)
                gl.texSubImage2D(gl.TEXTURE_2D, 0, slot % ACROSS * SLOT + tile.x, Math.floor(slot / ACROSS) * SLOT + tile.y, tile.w, tile.h, gl.RGBA, gl.HALF_FLOAT, tile.data)
                this.used[slot] = this.turn
            }
            out[n] = slot
        })
        return out
    }
}

// ── The painter ─────────────────────────────────────────────────────────────

/** What all samples of a picture share. */
interface Shared {
    geometry: Geometry; merged: Merged; places: WebGLTexture; materials: WebGLTexture; lamps: WebGLTexture; pages: WebGLTexture; atlas: WebGLTexture
    vao: WebGLVertexArrayObject; sun: Map2D | null; lampMaps: Map2D; shadowMoment: number; lampStep: number; casting: number
}
const shared = new WeakMap<SolidData, Shared>()

/** A table of numbers as a texture with four of them for each texel, as wide as 1536. */
function table(gpu: Gpu, name: string, data: Float32Array, width: number): WebGLTexture {
    const { gl } = gpu, height = Math.max(1, Math.ceil(data.length / 4 / width))
    const made = gpu.keep('solids tables', `${name} ${width} ${height}`, () => texture(gl, gl.TEXTURE_2D, gl.RGBA32F, width, height, 1, gl.NEAREST), width * height * 16, (t) => gl.deleteTexture(t))
    const whole = data.length === width * height * 4 ? data : new Float32Array(width * height * 4)
    if (whole !== data) whole.set(data)
    gl.bindTexture(gl.TEXTURE_2D, made)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.FLOAT, whole)
    return made
}

export const solidsPainter: GpuPainter<SolidData> = {
    draw(gpu: Gpu, target: GpuTarget, view: GpuView, data: SolidData): void {
        // The noise that a field reads is made before something is bound.
        if (data.fields.some(({ glsl, paint }) => /\btile(Fbm)?\b/.test(`${glsl} ${paint}`))) tileTexture(gpu)
        const sample = new Sample(gpu, target, view, data)
        try { sample.draw() } finally { sample.close() }
    },
}

/** What an eye sees: that of the camera, or the one behind a mirror. */
interface Eye { targets: Targets; values: Values; mirrored: boolean; finer: readonly [number, number] }

class Sample {
    private readonly gl: WebGL2RenderingContext
    private readonly moment: number
    private readonly eye: Eye
    private readonly clip: Able['clip']
    private share!: Shared

    constructor(private readonly gpu: Gpu, private readonly target: GpuTarget, private readonly view: GpuView, private readonly data: SolidData) {
        this.gl = gpu.gl
        this.clip = ableOf(gpu).clip
        this.moment = Math.min(data.moments - 1, Math.floor(view.shutter * data.moments))
        this.eye = { targets: targetsOf(gpu, 'main', view.width, view.height), values: this.values(), mirrored: false, finer: [1, 1] }
    }

    /** The camera at three moments: this one, and the ones before it and after it. */
    private values(): Values {
        const { data, view, moment } = this, at = [moment, Math.max(0, moment - 1), Math.min(data.moments - 1, moment + 1)], lens = lensAt(data.part[0] + view.index * data.part[1], view.count * data.part[1]).map((v) => v * data.open)
        const eyes: number[] = [], rights: number[] = [], ups: number[] = [], forwards: number[] = [], lenses: number[] = []
        for (const k of at) {
            const c = data.cameras.subarray(k * CAM, k * CAM + CAM), far = c[16]!
            for (let j = 0; j < 3; j++) eyes.push(c[j]! + c[3 + j]! * lens[0]! + c[6 + j]! * lens[1]!)
            rights.push(c[3]!, c[4]!, c[5]!); ups.push(c[6]!, c[7]!, c[8]!); forwards.push(c[9]!, c[10]!, c[11]!)
            // The middle moves with the place on the lens, so that the sharp plane stays where it is.
            lenses.push(c[12]!, c[13]! + lens[0]! * c[12]! / far, c[14]! - lens[1]! * c[12]! / far, c[15]!)
        }
        const middle: Mat = [1, 0, 0, 1, -data.middle[0], -data.middle[1]], m = mulMat(view.toPixels, middle), back = mulMat([1, 0, 0, 1, data.middle[0], data.middle[1]], view.matrix), w = view.width, h = view.height, near = lenses[3]!
        const passed = at[2]! - at[1]!, way = passed > 0 ? data.moments / view.count / passed : 0
        return {
            eyes, rights, ups, forwards, lenses, moment: at, shares: at.map((k) => (k + 0.5) / data.moments), momentsOf: [data.moments, data.parts.length],
            clipX: [2 * m[0] / w, 2 * m[2] / w, 2 * m[4] / w - 1], clipY: [-2 * m[1] / h, -2 * m[3] / h, 1 - 2 * m[5] / h], clipZ: this.clip ? [0, near] : [-1, 2 * near],
            pictureX: [back[0], back[2], back[4]], pictureY: [back[1], back[3], back[5]], tall: h, grid: [1, 1], toPixel: [m[0], -m[1], m[2], -m[3]], wayShare: way,
            grainAt: view.noise, random: view.random, pixels: lenses[0]! * view.scale,
        }
    }

    draw(): void {
        const { gl, view, data, gpu } = this
        this.share = this.begin()
        this.shadows()
        if (this.clip) this.clip.clipControlEXT(this.clip.LOWER_LEFT_EXT, this.clip.ZERO_TO_ONE_EXT)
        gl.depthFunc(gl.GREATER)
        gl.clearDepth(0)
        const mirror = data.mirror ? this.mirror(data.mirror) : null
        this.surfaces(this.eye)
        gl.disable(gl.DEPTH_TEST)
        this.openness()
        this.light(this.eye, mirror)
        this.behind()
        this.around()
        this.backs()
        this.clear(this.eye)
        this.air(this.eye)
        if (this.clip) this.clip.clipControlEXT(this.clip.LOWER_LEFT_EXT, this.clip.NEGATIVE_ONE_TO_ONE_EXT)
        gl.disable(gl.DEPTH_TEST)
        gl.disable(gl.CULL_FACE)
        this.add()
        if (view.index === view.count - 1) {
            const { sums } = this.eye.targets
            this.target.begin()
            gpu.program(MEAN_FRAGMENT).use().set({ count: view.count, exposure: data.exposure, film: data.film, hasDiscs: data.open > 0 }).textures({ sums: sums.textures[0]!, covers: sums.textures[1]!, discs: data.open > 0 ? this.discs().textures[0]! : sums.textures[1]! })
            gpu.fill(view.width, view.height, true)
            shared.delete(data)
        }
    }

    /** The state that the other painters expect. */
    close(): void {
        const { gl, clip } = this
        if (clip) clip.clipControlEXT(clip.LOWER_LEFT_EXT, clip.NEGATIVE_ONE_TO_ONE_EXT)
        gl.depthFunc(gl.LESS)
        gl.clearDepth(1)
        gl.cullFace(gl.BACK)
    }

    /** What is for all samples, made by the first one. */
    private begin(): Shared {
        const { gpu, gl, data } = this
        // A picture can start again, also in another context, after the GPU stopped in the middle of it.
        if (this.view.index === 0) shared.delete(data)
        const known = shared.get(data)
        if (known) return known
        const geometry = gpu.keep('solids geometry', String(data.scene), () => new Geometry(gl), 4e6, (one) => one.free())
        const merged = geometry.update(data)
        const atlas = gpu.keep('solids', 'atlas', () => new Atlas(gl), (ACROSS * SLOT) ** 2 * 8, (one) => gl.deleteTexture(one.texture))
        // The materials, with where the tiles of each are.
        const materials = new Float32Array(Math.max(1, data.parts.length + data.fields.length) * 24)
        data.fields.forEach((body, k) => materials.set(body.material, (data.parts.length + k) * 24))
        for (let k = 0; k < data.parts.length; k++) {
            materials.set(data.materials.subarray(k * 16, k * 16 + 16), k * 24)
            const page = data.skinOf[k]! >= 0 ? data.skins?.pages[data.skinOf[k]!] : undefined
            if (page) materials.set([page.x, page.y, page.across, page.down, page.u, page.v, page.ku, page.kv], k * 24 + 16)
        }
        let pages = new Float32Array(PAGE * 4)
        if (data.skins && data.skins.tiles.length > 0) {
            const slots = atlas.place(data.skins.tiles)
            pages = data.skins.page.slice()
            for (let k = 0; k < pages.length; k += 4) if (pages[k]! >= 0) pages[k] = slots[pages[k]!]!
        }
        const made: Shared = {
            geometry, merged, places: table(gpu, 'places', data.places, 1536), materials: table(gpu, 'materials', materials, 1536), lamps: table(gpu, 'lamps', data.lamps, 8), pages: table(gpu, 'pages', pages, PAGE), atlas: atlas.texture,
            vao: gpu.keep('solids', 'vao', () => gl.createVertexArray()!, 0, (one) => gl.deleteVertexArray(one)), sun: data.sun ? shadowMap(gpu, 'sun', data.sun.side, 0) : null, lampMaps: shadowMap(gpu, 'lamps', data.layers > 0 ? LAMP : 1, Math.max(1, data.layers)), shadowMoment: -1, lampStep: -1,
            casting: data.parts.reduce((sum, part) => sum + (!part.lampCasts ? 0 : part.many ? part.many.casts.reduce((all, run) => all + run.count * data.meshes[run.mesh]!.i.length / 3, 0) : data.meshes[part.mesh]!.i.length / 3), 0),
        }
        shared.set(data, made)
        this.into(this.eye.targets.sums)
        gl.clearColor(0, 0, 0, 0)
        gl.clear(gl.COLOR_BUFFER_BIT)
        if (data.open > 0) {
            gpu.into(this.discs())
            gl.clear(gl.COLOR_BUFFER_BIT)
        }
        return made
    }

    private into({ framebuffer, width, height }: Surface): void {
        this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, framebuffer)
        this.gl.viewport(0, 0, width, height)
    }

    private tables(program: GpuProgram, eye: Eye): GpuProgram {
        const { share } = this
        return program.use().set(eye.values).textures({ places: share.places, materials: share.materials, skinPages: share.pages, skinAtlas: share.atlas, grainTile: this.gpu.noise })
    }

    /** Draw all parts that are asked for, as one mesh and as many. `one` and `many` are the programs for them. */
    private parts(eye: Eye, one: GpuProgram, many: GpuProgram, has: (run: { casts: boolean; lampCasts: boolean; mirrors: boolean; catcher: boolean }) => boolean, options: { cull: boolean; casts?: boolean; glass?: boolean; backs?: boolean; only?: Uint8Array; set?: Values }): void {
        const { gl, gpu, data, share } = this
        let used: GpuProgram | null = null
        const use = (program: GpuProgram) => { if (used === program) return; used = program; this.tables(program, eye); if (options.set) program.set(options.set) }
        const cull = (way: number) => {
            if (!options.cull || way === 0) { gl.disable(gl.CULL_FACE); return }
            gl.enable(gl.CULL_FACE)
            gl.cullFace(options.backs ? gl.FRONT : gl.BACK)
            gl.frontFace((way > 0) !== eye.mirrored ? gl.CCW : gl.CW)
        }
        const runs = share.merged.runs.filter((run) => run.glass === (options.glass ?? false) && has(run))
        if (runs.length > 0) {
            use(one)
            gl.bindVertexArray(share.merged.vao)
            for (const run of runs) {
                cull(run.cull)
                if (!options.only) { gl.drawElements(gl.TRIANGLES, run.count, gl.UNSIGNED_INT, run.from * 4); continue }
                // Parts that are one after the other are one draw.
                let from = 0, count = 0
                const flush = () => { if (count > 0) gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, from * 4); count = 0 }
                for (const one of run.parts) {
                    if (options.only[one.part] === 0) { flush(); continue }
                    if (count === 0) from = one.from
                    count += one.count
                }
                flush()
            }
        }
        if (!options.glass) data.parts.forEach((part, index) => {
            if (!part.many || part.clear || options.only?.[index] === 0 || !has({ casts: part.casts, lampCasts: part.lampCasts, mirrors: part.mirror, catcher: part.catcher })) return
            use(many)
            many.set({ onePart: index })
            for (const run of options.casts ? part.many.casts : part.many.levels) {
                const mesh = data.meshes[run.mesh]!
                bindMany(gpu, share.vao, mesh, part.many, run.from)
                many.set({ ball: ballOf(mesh) })
                cull(0)
                gl.drawElementsInstanced(gl.TRIANGLES, mesh.i.length, gl.UNSIGNED_INT, 0, run.count)
            }
        })
        gl.bindVertexArray(null)
    }

    /**
     * Draw the fields: their surfaces for an eye, or their depths for a map of shadows. `clip` is the matrix of the map,
     * and `light` is where its light comes from: a place, or a direction.
     */
    private fields(eye: Eye, map: { clip: number[]; light: readonly number[]; far: boolean; zero: boolean; pixel: number; lamp: boolean } | null): void {
        const { gl, gpu, data, moment } = this
        for (const [k, body] of data.fields.entries()) {
            if (map && !(body.casts && (!map.lamp || !(body.material[3]! > 0)))) continue
            const moving = !map && this.moving, { fragment, author } = fieldFragment(body, map ? 'shadow' : 'surface', moving)
            const program = gpu.program(fragment, FIELD_VERTEX, (log) => authorError('field3d', log, author, { uniforms: body.names })), v = eye.values as Record<string, number[]>
            const placeAt = (at: number) => { const o = body.places.length > 12 ? at * 12 : 0; return body.places.subarray(o, o + 12) }, m = placeAt(moment), [near, after] = [(v.moment as number[])[1]!, (v.moment as number[])[2]!]
            program.use().set(map ? { vf_clip: map.clip, vf_eye: map.light, vf_way: map.light, vf_far: map.far, vf_zero: map.zero, vf_pixel: map.pixel, vf_near: 0 } : {
                vf_clip: cameraMatrix(v), vf_eye: v.eyes!.slice(0, 3), vf_forward: v.forwards!.slice(0, 3), vf_far: false, vf_zero: this.clip !== null, vf_pixel: 1 / (v.pixels as unknown as number) * (v.grid![0]!), vf_near: v.lenses![3]!,
                vf_toPixel: v.toPixel!, vf_share: v.wayShare as unknown as number, vf_before: columns(placeAt(near)), vf_after: columns(placeAt(after)),
                vf_cameras: [1, 2].flatMap((c) => [...v.eyes!.slice(c * 3, c * 3 + 3), v.lenses![c * 4]!, ...v.rights!.slice(c * 3, c * 3 + 3), v.lenses![c * 4 + 1]!, ...v.ups!.slice(c * 3, c * 3 + 3), v.lenses![c * 4 + 2]!, ...v.forwards!.slice(c * 3, c * 3 + 3), 0]),
            })
            program.set({ vf_low: body.low, vf_high: body.high, vf_place: columns(m), vf_back: columns(inverse(m)), vf_steps: body.steps, vf_step: body.step, vf_part: data.parts.length + k, vf_paint: body.material.slice(0, 4), vf_look: body.material.slice(4, 8), vf_side: eye.mirrored && !map ? [...data.mirror!.n, data.mirror!.d] : [0, 0, 0, 0] })
            // What the library asks for.
            program.set({ vz_time: body.times[Math.min(moment, body.times.length - 1)]!, vz_tall: this.view.height, vz_scale: this.view.scale, vz_lens: 1, vz_many: 0, vz_random: this.view.random, vz_start: this.view.noise }).textures({ vz_grain: gpu.noise })
            if (program.has('vz_volume')) program.textures({ vz_volume: tileTexture(gpu) }, gl.TEXTURE_3D)
            const size = body.names.reduce((sum, one) => sum + one.size, 0)
            let at = body.values.length > size ? moment * size : 0
            for (const { name, size: count } of body.names) { program.set({ [name]: count === 1 ? body.values[at]! : body.values.subarray(at, at + count) }); at += count }
            gl.enable(gl.CULL_FACE)
            gl.cullFace(gl.FRONT)
            gl.frontFace(flipped(m) !== eye.mirrored && !map ? gl.CW : flipped(m) && map ? gl.CW : gl.CCW)
            gpu.empty(() => gl.drawArrays(gl.TRIANGLES, 0, 36))
            gl.cullFace(gl.BACK)
        }
    }

    private get moving(): boolean { return this.data.moments > 1 }
    private get lives(): boolean { return this.data.moments > 1 && this.data.parts.some((part) => part.live) }
    /** The places of many things that move are in other lists, so the shader must know it for all of them. */
    private get manyMoves(): boolean { return this.data.parts.some((part) => part.many !== null && part.many.places.length > 1) }

    private shadows(): void {
        const { gl, gpu, data, share, eye } = this
        const moment = data.shadowMoves ? this.moment : 0
        // A large lamp is many points, and the map of each sample looks from one of them. With many triangles, it is a few points.
        const { count, index } = this.view, steps = data.shadows.length === 0 ? 1 : Math.max(1, Math.min(count, Math.floor(WORK / Math.max(1, share.casting * data.layers)))), step = Math.floor(index * steps / count)
        if (share.shadowMoment === moment && share.lampStep === step) return
        const again = share.shadowMoment !== moment
        share.shadowMoment = moment
        share.lampStep = step
        if (again && this.lives) share.geometry.live(data, this.eye.values.shares as number[], share.merged)
        const z = 1 - 2 * (step + 0.5) / steps, turn = step * 2.399963, far = steps > 1 ? Math.cbrt((step * 0.618034 + 0.5) % 1) * Math.sqrt(1 - 1 / steps) : 0, way = [Math.sqrt(1 - z * z) * Math.cos(turn) * far, Math.sqrt(1 - z * z) * Math.sin(turn) * far, z * far]
        const lamps = data.lamps.slice(), shifts = data.shadows.map(({ lamp }) => { const size = lamps[lamp * 32 + 8]!, own = way.map((v) => v * size); lamps.set([...own, steps > 1 ? Math.min(1, 1.25 / Math.sqrt(steps)) : 1], lamp * 32 + 28); return own })
        share.lamps = table(gpu, 'lamps', lamps, 8)
        const one = gpu.program(SHADOW_FRAGMENT, VERTEX('#define SHADOW\n')), many = gpu.program(SHADOW_FRAGMENT, VERTEX(`#define MANY\n${this.manyMoves ? '#define MOVING\n' : ''}#define SHADOW\n`))
        gl.enable(gl.DEPTH_TEST)
        gl.depthMask(true)
        gl.disable(gl.CULL_FACE)
        if (again && data.sun && share.sun) {
            const { right, up, to, x, y, size, side, low, high } = data.sun, deep = high - low
            gl.bindFramebuffer(gl.FRAMEBUFFER, share.sun.buffers[0]!)
            gl.viewport(0, 0, side, side)
            gl.depthFunc(gl.LESS)
            gl.clearDepth(1)
            gl.clear(gl.DEPTH_BUFFER_BIT)
            const k = 2 / size
            // The columns of the matrix: what one step in x, y and z is on the map, and its depth.
            const shadow = [0, 1, 2].flatMap((j) => [right[j]! * k, up[j]! * k, -to[j]! * 2 / deep, 0]).concat([-x * k - 1, -y * k - 1, 1 + 2 * low / deep, 1])
            this.parts(eye, one, many, (run) => run.casts, { cull: false, casts: true, set: { shadow } })
            this.fields(eye, { clip: shadow, light: to.map((v) => -v), far: true, zero: false, pixel: size / side, lamp: false })
        }
        if (data.shadows.length > 0) {
            gl.depthFunc(gl.GREATER)
            gl.clearDepth(0)
            if (this.clip) this.clip.clipControlEXT(this.clip.LOWER_LEFT_EXT, this.clip.ZERO_TO_ONE_EXT)
            for (const [k, lamp] of data.shadows.entries()) for (let f = 0; f < lamp.faces; f++) {
                gl.bindFramebuffer(gl.FRAMEBUFFER, share.lampMaps.buffers[lamp.first + f]!)
                gl.viewport(0, 0, LAMP, LAMP)
                gl.clear(gl.DEPTH_BUFFER_BIT)
                const w = lamp.faces === 1 ? lamp.axis : [0, 1, 2].map((j) => (j === f >> 1 ? (f & 1 ? -1 : 1) : 0)), [u, v] = across(w as [number, number, number]), n = lamp.nearest, s = 1 / lamp.span
                const at = lamp.at.map((v, j) => v + shifts[k]![j]!), off = (a: readonly number[]) => -(a[0]! * at[0]! + a[1]! * at[1]! + a[2]! * at[2]!)
                // The depth is the nearest distance over the distance along the axis.
                const zed: [number, number] = this.clip ? [0, n] : [-1, 2 * n]
                const shadow = [0, 1, 2].flatMap((j) => [u[j]! * s, v[j]! * s, w[j]! * zed[0], w[j]!]).concat([off(u) * s, off(v) * s, off(w) * zed[0] + zed[1], off(w)])
                this.parts(eye, one, many, (run) => run.lampCasts, { cull: false, casts: true, set: { shadow }, only: this.inFace(lamp, w, u, v) })
                this.fields(eye, { clip: shadow, light: at, far: false, zero: this.clip !== null, pixel: 2 * lamp.span / LAMP, lamp: true })
            }
            if (this.clip) this.clip.clipControlEXT(this.clip.LOWER_LEFT_EXT, this.clip.NEGATIVE_ONE_TO_ONE_EXT)
        }
    }

    /** For each part: 1 when a face of the map of a lamp can have it. Many things count as one part that is everywhere. */
    private inFace(lamp: LampData, w: readonly number[], u: readonly number[], v: readonly number[]): Uint8Array {
        const { data, moment } = this, { lamps } = data, size = lamps[lamp.lamp * 32 + 8]!, reach = Math.sqrt(lamps[lamp.lamp * 32 + 3]!), wide = Math.sqrt(1 + lamp.span * lamp.span)
        return Uint8Array.from(data.parts, (part, index) => {
            if (part.many || part.live) return 1
            const [x, y, z, r0] = ballOf(data.meshes[part.mesh]!), o = (moment * data.parts.length + index) * 12, m = data.places
            const px = m[o]! * x + m[o + 1]! * y + m[o + 2]! * z + m[o + 3]! - lamp.at[0]!, py = m[o + 4]! * x + m[o + 5]! * y + m[o + 6]! * z + m[o + 7]! - lamp.at[1]!, pz = m[o + 8]! * x + m[o + 9]! * y + m[o + 10]! * z + m[o + 11]! - lamp.at[2]!
            const r = r0 * Math.sqrt(Math.max(m[o]! ** 2 + m[o + 4]! ** 2 + m[o + 8]! ** 2, m[o + 1]! ** 2 + m[o + 5]! ** 2 + m[o + 9]! ** 2, m[o + 2]! ** 2 + m[o + 6]! ** 2 + m[o + 10]! ** 2)) * 1.01 + size, on = (a: readonly number[]) => px * a[0]! + py * a[1]! + pz * a[2]!, far = on(w)
            return far + r > 0 && Math.abs(on(u)) - far * lamp.span <= r * wide && Math.abs(on(v)) - far * lamp.span <= r * wide && px * px + py * py + pz * pz < (reach + r) * (reach + r) ? 1 : 0
        })
    }

    private surfaces(eye: Eye): void {
        const { gl, gpu, data, share } = this, { targets, mirrored } = eye
        if (this.lives) share.geometry.live(data, eye.values.shares as number[], share.merged)
        this.into(targets.surface)
        gl.enable(gl.DEPTH_TEST)
        gl.depthMask(true)
        for (let k = 0; k < 4; k++) gl.clearBufferfv(gl.COLOR, k, ZERO)
        gl.clear(gl.DEPTH_BUFFER_BIT)
        const defines = `${this.moving ? '#define MOVING\n' : ''}${mirrored ? '#define SIDE\n' : ''}`
        const one = gpu.program(SURFACE_FRAGMENT(defines), VERTEX(`${defines}${this.lives && this.moving ? '#define LIVE\n' : ''}`)), many = gpu.program(SURFACE_FRAGMENT(defines), VERTEX(`#define MANY\n${defines}`))
        this.parts(eye, one, many, (run) => !mirrored || (!run.mirrors && !run.catcher), { cull: true, set: mirrored ? { side: [...data.mirror!.n, data.mirror!.d] } : {} })
        this.fields(eye, null)
    }

    private openness(): void {
        const { gl, gpu, data, view } = this, { targets, values } = this.eye, [strength, reach] = data.corners
        if (!(strength > 0)) return
        this.into(targets.open)
        gpu.program(OPEN_FRAGMENT).use().set(values).set({ cornersAt: [strength, reach, view.scale, 0] })
            .textures({ gWhere: targets.surface.textures[3]!, grainTile: gpu.noise })
        gpu.fill(targets.width, targets.height, true)
        const smooth = gpu.program(SMOOTH_FRAGMENT).use()
        for (const [into, from, step] of [[targets.soft, targets.open, [1, 0]], [targets.open, targets.soft, [0, 1]]] as const) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, into.framebuffer)
            smooth.set({ stepTo: step }).textures({ openness: from.textures[0]!, gWhere: targets.surface.textures[3]! })
            gpu.fill(targets.width, targets.height, true)
        }
    }

    private lit(program: GpuProgram, eye: Eye): GpuProgram {
        const { data, share, gl } = this, { light, sun } = data
        this.tables(program, eye)
        program.set({
            sunTo: light.to, sunColor: light.sun, skyTop: light.top, skyHorizon: light.horizon, skyGround: light.ground, fogColor: light.fog ? [...light.fog, 1] : [0, 0, 0, 0], fogRange: light.fogRange,
            lampCount: data.lamps.length / 32, looks: this.view.count >= 12 ? 16 : this.view.count >= 4 ? 20 : 32, lampSide: LAMP,
            sunRight: sun?.right ?? [1, 0, 0], sunUp: sun?.up ?? [0, 1, 0], sunAt: sun ? [sun.x, sun.y, sun.side / sun.size, sun.side] : [0, 0, 1, 1], sunDepth: sun ? [sun.low, sun.high, data.soft, 1] : [0, 1, 0, 0],
        })
        program.textures({ lamps: share.lamps, sunMap: share.sun?.texture ?? share.pages })
        program.textures({ lampMaps: share.lampMaps.texture }, gl.TEXTURE_2D_ARRAY)
        return program
    }

    private light(eye: Eye, mirror: WebGLTexture | null): void {
        const { gl, gpu, data } = this, { targets, mirrored } = eye, program = this.lit(gpu.program(LIGHT_FRAGMENT), eye)
        this.into(targets.lit)
        program.set({ hasOpen: !mirrored && data.corners[0] > 0, mirrorTo: [1 / targets.width, 1 / targets.height, mirror ? 1 : 0] })
            .textures({ gColor: targets.surface.textures[0]!, gNormal: targets.surface.textures[1]!, gSurface: targets.surface.textures[2]!, gWhere: targets.surface.textures[3]!, openness: targets.open.textures[0]!, mirrorPicture: mirror ?? targets.open.textures[0]! })
        gl.depthMask(false)
        gl.disable(gl.DEPTH_TEST)
        gl.disable(gl.CULL_FACE)
        gpu.fill(targets.width, targets.height)
    }

    /** Something on the picture mirrors what is around it, or is glass. */
    private get shines(): boolean { return this.data.parts.some((part, k) => !part.clear && !part.mirror && !part.catcher && this.data.materials[k * 16 + 4]! < 0.62 && (this.data.materials[k * 16 + 5]! > 0 || this.data.materials[k * 16 + 4]! < 0.5)) || this.data.fields.some((body) => body.material[4]! < 0.62) }
    private get lenses(): boolean { return this.share.merged.runs.some((run) => run.glass) }

    /** A copy of the light of what is solid, also in smaller sizes, for glass and for what mirrors. */
    private behind(): void {
        const { gl, gpu } = this, { targets } = this.eye
        if (!this.shines && !this.lenses) return
        const copy = this.behindPicture()
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, targets.lit.framebuffer)
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, copy.framebuffer)
        gl.blitFramebuffer(0, 0, targets.width, targets.height, 0, 0, targets.width, targets.height, gl.COLOR_BUFFER_BIT, gl.NEAREST)
        gl.bindTexture(gl.TEXTURE_2D, copy.textures[0]!)
        gl.generateMipmap(gl.TEXTURE_2D)
        void gpu
    }
    private behindPicture(): Surface { const { width, height } = this.eye.targets; return this.gpu.surface('solids behind', width, height, ['rgba16f'], { filter: 'far' }) }

    /** What mirrors shows what is around it. */
    private around(): void {
        const { gl, gpu, data } = this, { targets, values } = this.eye, { light } = data
        if (!this.shines) return
        const around = gpu.surface('solids around', targets.width, targets.height, ['rgba16f']), gNormal = targets.surface.textures[1]!, gWhere = targets.surface.textures[3]!
        gpu.into(around)
        gl.disable(gl.DEPTH_TEST)
        gl.disable(gl.BLEND)
        this.tables(gpu.program(AROUND_FRAGMENT), this.eye).set(values).set({ skyTop: light.top, skyHorizon: light.horizon, skyGround: light.ground, hasOpen: data.corners[0] > 0, rays: this.view.count >= 12 ? 2 : 4 })
            .textures({ gColor: targets.surface.textures[0]!, gNormal, gSurface: targets.surface.textures[2]!, gWhere, openness: targets.open.textures[0]!, behindPicture: this.behindPicture().textures[0]! })
        gpu.fill(targets.width, targets.height, true)
        this.into(targets.lit)
        gl.enable(gl.BLEND)
        gl.blendFunc(gl.ONE, gl.ONE)
        gpu.program(CALM_FRAGMENT).use().textures({ around: around.textures[0]!, gNormal, gWhere })
        gpu.fill(targets.width, targets.height, true)
        gl.disable(gl.BLEND)
    }

    /** The backs of closed glass. */
    private backs(): void {
        const { gl, gpu } = this, { targets } = this.eye
        if (!this.lenses) return
        gpu.into(gpu.surface('solids glass', targets.width, targets.height, ['rgba32f'], { depth: true }))
        gl.clearColor(0, 0, 0, 0)
        gl.enable(gl.DEPTH_TEST)
        gl.depthMask(true)
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
        const program = gpu.program(BACK_OF_GLASS, VERTEX(''))
        this.parts(this.eye, program, program, () => true, { cull: true, glass: true, backs: true })
        gl.disable(gl.CULL_FACE)
        gl.cullFace(gl.BACK)
    }

    private clear(eye: Eye): void {
        const { gl, gpu, data, share } = this, { targets, mirrored } = eye, clear = share.merged.clear[mirrored ? 1 : 0], order = mirrored ? data.mirror!.order : data.order
        if (order.draws.length === 0) return
        this.into(targets.lit)
        gl.enable(gl.DEPTH_TEST)
        gl.depthMask(false)
        gl.disable(gl.CULL_FACE)
        gl.enable(gl.BLEND)
        gl.blendFuncSeparate(gl.ONE, gl.SRC_ALPHA, gl.ZERO, gl.SRC_ALPHA)
        const bends = !mirrored && this.lenses, glass: Record<string, WebGLTexture> = bends ? { behindPicture: this.behindPicture().textures[0]!, backOfGlass: gpu.surface('solids glass', targets.width, targets.height, ['rgba32f'], { depth: true }).textures[0]! } : { behindPicture: share.pages, backOfGlass: share.pages }
        glass.gWhere = targets.surface.textures[3]!
        const defines = mirrored ? '#define SIDE\n' : '', set: Values = mirrored ? { side: [...data.mirror!.n, data.mirror!.d] } : {}
        const manyDefines = `#define MANY\n${this.manyMoves ? '#define MOVING\n' : ''}${defines}`
        let used: boolean | null = null
        const use = (many: boolean): GpuProgram => {
            const program = gpu.program(CLEAR_FRAGMENT(defines), VERTEX(many ? manyDefines : defines))
            if (used === many) return program
            used = many
            return this.lit(program, eye).set(set).set({ bends: many ? false : bends }).textures(glass)
        }
        for (const draw of order.draws) {
            if (draw.part < 0) {
                use(false)
                gl.disable(gl.CULL_FACE)
                gl.bindVertexArray(clear!.vao)
                gl.drawElements(gl.TRIANGLES, draw.count * 3, gl.UNSIGNED_INT, draw.from * 12)
                continue
            }
            const mesh = data.meshes[draw.mesh]!
            use(true).set({ onePart: draw.part })
            bindMany(gpu, share.vao, mesh, data.parts[draw.part]!.many!, draw.from)
            // The back of a closed thing is hidden by its front.
            if (mesh.closed) { gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.frontFace(mirrored ? gl.CW : gl.CCW) } else gl.disable(gl.CULL_FACE)
            gl.drawElementsInstanced(gl.TRIANGLES, mesh.i.length, gl.UNSIGNED_INT, 0, draw.count)
        }
        gl.disable(gl.CULL_FACE)
        gl.bindVertexArray(null)
        gl.disable(gl.BLEND)
    }

    /** The light in the air between the eye and what it sees. */
    private air(eye: Eye): void {
        const { gl, gpu, data } = this, { air } = data, { targets } = eye
        if (!air) return
        this.into(targets.lit)
        gl.disable(gl.DEPTH_TEST)
        gl.disable(gl.CULL_FACE)
        gl.enable(gl.BLEND)
        gl.blendFuncSeparate(gl.ONE, gl.SRC_ALPHA, gl.ZERO, gl.SRC_ALPHA)
        this.lit(gpu.program(AIR_FRAGMENT), eye).set({ airColor: [...air.color, air.take], airLook: [air.strength, air.height, air.ahead, air.uneven], airFar: air.far, airTime: air.time }).textures({ gWhere: targets.surface.textures[3]! })
        gpu.fill(targets.width, targets.height)
        gl.disable(gl.BLEND)
    }

    // ── The mirror ──────────────────────────────────────────────────────────

    /** The picture of the mirror of this sample. */
    private mirror({ n, d, rough }: NonNullable<SolidData['mirror']>): WebGLTexture {
        const { gl, gpu, view } = this, half = rough >= 0.1, w = half ? Math.ceil(view.width / 2) : view.width, h = half ? Math.ceil(view.height / 2) : view.height, values = this.eye.values
        const turn = (list: ArrayLike<number>) => { const out: number[] = []; for (let k = 0; k < 9; k += 3) { const s = 2 * (list[k]! * n[0]! + list[k + 1]! * n[1]! + list[k + 2]! * n[2]!); for (let j = 0; j < 3; j++) out.push(list[k + j]! - s * n[j]!) } return out }
        const eyes = turn(values.eyes as number[]).map((v, k) => v + 2 * d * n[k % 3]!), forwards = turn(values.forwards as number[]), rights = turn(values.rights as number[]), ups = turn(values.ups as number[])
        const grid = [view.width / w, view.height / h], eye: Eye = { targets: targetsOf(gpu, 'mirror', w, h, false), mirrored: true, finer: [1, 1], values: { ...values, eyes, forwards, rights, ups, grid } }
        this.surfaces(eye)
        this.light(eye, null)
        this.clear(eye)
        this.air(eye)
        gl.disable(gl.DEPTH_TEST)
        gl.disable(gl.CULL_FACE)
        const high = d - (n[0]! * eyes[0]! + n[1]! * eyes[1]! + n[2]! * eyes[2]!), plane = [...n, d], first = this.level(w, h, 0), alpha = rough * rough
        this.into(first)
        gpu.program(SPREAD_FRAGMENT).use().set(eye.values).set({ mirrorPlane: plane, mirrorHigh: high, rough, pixels: (values.pixels as number) / grid[0]! }).textures({ lit: eye.targets.lit.textures[0]!, gWhere: eye.targets.surface.textures[3]! })
        gpu.fill(w, h, true)
        if (alpha < 0.004) return first.textures[0]!
        const levels = [first]
        while (levels.length < 8 && Math.min(levels[levels.length - 1]!.width, levels[levels.length - 1]!.height) > 8) {
            const from = levels[levels.length - 1]!, next = this.level(Math.ceil(from.width / 2), Math.ceil(from.height / 2), levels.length)
            this.into(next)
            gpu.program(HALF_FRAGMENT).use().set({ level: levels.length - 1 }).textures({ colors: from.textures[0]!, spreads: from.textures[1]! })
            gpu.fill(next.width, next.height, true)
            levels.push(next)
        }
        const right = rights.slice(0, 3), up = ups.slice(0, 3), on = (v: number[]) => n[0]! * v[0]! + n[1]! * v[1]! + n[2]! * v[2]!, long = Math.hypot(on(right), on(up)) || 1
        let below: Surface | null = null
        for (let k = levels.length - 1; k >= 0; k--) {
            const one = levels[k]!, last = k === levels.length - 1, stay = gpu.surface(`solids stay ${k}`, one.width, one.height, ['rgba16f']), back = gpu.surface(`solids back ${k}`, one.width, one.height, ['rgba16f'], { filter: 'smooth' })
            if (!last) {
                gpu.into(stay)
                gpu.program(STAY_FRAGMENT).use().set({ level: k }).textures({ colors: one.textures[0]!, spreads: one.textures[1]! })
                gpu.fill(one.width, one.height, true)
            }
            gpu.into(back)
            gpu.program(BACK_FRAGMENT).use().set(eye.values).set({ mirrorPlane: plane, along: [on(right) / long, on(up) / long], finer: [w / one.width, h / one.height], longer: k > 0, has: below !== null })
                .textures({ stay: last ? one.textures[0]! : stay.textures[0]!, below: below ? below.textures[0]! : stay.textures[0]! })
            gpu.fill(one.width, one.height, true)
            below = back
        }
        return below!.textures[0]!
    }

    private level(width: number, height: number, k: number): Surface {
        return this.gpu.surface(`solids mirror ${k}`, width, height, ['rgba16f', 'r16f'], { filter: 'smooth' })
    }

    private add(): void {
        const { gl, gpu, data, view } = this, { targets, values } = this.eye, c = data.cameras, o = this.moment * CAM, far = c[o + 16]!, spreads = this.moving || data.open > 0
        // A sample of the lens stands for a part of it, and its blur is as wide as that part.
        const count = view.count * data.part[1], part = count > 1 ? 1.5 / Math.sqrt(count) : 1, full = data.open * c[o + 12]! * view.scale
        let lit = targets.lit.textures[0]!
        if (spreads) {
            const parted = this.parted(), discs = data.open > 0, most = Math.max(2, 160 * view.scale)
            gpu.into(parted)
            gl.disable(gl.BLEND)
            gpu.program(PART_FRAGMENT).use().set({ exposure: data.exposure, whole: view.count, lens: discs, blur: [full, 1 / far, most] }).textures({ lit, gWhere: targets.surface.textures[3]!, gColor: targets.surface.textures[0]! })
            gpu.fill(targets.width, targets.height, true)
            lit = parted.textures[0]!
            // The discs of some samples are enough.
            const every = Math.max(1, Math.floor(view.count / 8))
            if (discs && view.index % every === 0) {
                const place = lensAt(data.part[0] + view.index * data.part[1], count), [a, b, d, e] = values.toPixel as number[], x = place[0] * data.open * c[o + 12]!, y = -place[1] * data.open * c[o + 12]!, blocks = [Math.ceil(targets.width / 2), Math.ceil(targets.height / 2)]
                gpu.into(this.discs())
                gl.enable(gl.BLEND)
                gl.blendEquation(gl.FUNC_ADD)
                gl.blendFunc(gl.ONE, gl.ONE)
                gpu.program(DISC_FRAGMENT, DISC_VERTEX).use().set({ blur: [full, 1 / far, most], blocks, shift: [a! * x + d! * y, b! * x + e! * y], share: view.count / Math.ceil(view.count / every) }).textures({ extra: parted.textures[1]!, gWhere: targets.surface.textures[3]! })
                gpu.empty(() => gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, blocks[0]! * blocks[1]!))
            }
        }
        this.into(targets.sums)
        gl.enable(gl.BLEND)
        gl.blendEquation(gl.FUNC_ADD)
        gl.blendFunc(gl.ONE, gl.ONE)
        gpu.program(ADD_FRAGMENT).use().set(values).set({ exposure: data.exposure, blur: [full * part, 1 / far, Math.max(2, 256 * view.scale * part)], spreads, whole: view.count, lensPart: part }).textures({ lit, gWhere: targets.surface.textures[3]!, grainTile: gpu.noise })
        gpu.fill(targets.width, targets.height, true)
        gl.disable(gl.BLEND)
    }

    private parted(): Surface & GpuSurface { const { width, height } = this.eye.targets; return this.gpu.surface('solids parted', width, height, ['rgba16f', 'rgba16f']) }
    /** The sum of the discs of small lights that are out of focus. */
    private discs(): Surface & GpuSurface { const { width, height } = this.eye.targets; return this.gpu.surface('solids discs', width, height, ['rgba16f']) }
}

/** The place of a sample on the lens. Some of them are on the edge, so that the blur of a light is round. The others fill it. */
export function lensAt(n: number, count: number): [number, number] {
    if (count < 2) return [0, 0]
    const edge = Math.round(2 * Math.sqrt(count)), before = Math.floor(n * edge / count), room = 1 - 0.75 / Math.sqrt(count)
    let r = room, turn: number
    if (Math.floor((n + 1) * edge / count) > before) {
        // The places on the edge are as far from each other as they can be, and one after the other is on another side.
        let step = Math.max(1, Math.round(edge * 0.382))
        while (common(step, edge) > 1) step++
        turn = (before * step + 0.5) / edge * Math.PI * 2
    } else {
        const k = n - before
        r *= Math.sqrt((k + 0.5) / (count - edge)) * (1 - 0.6 / Math.sqrt(count))
        turn = k * 2.399963229728653
    }
    return [Math.cos(turn) * r, Math.sin(turn) * r]
}
const common = (a: number, b: number): number => (b === 0 ? a : common(b, a % b))

const ZERO = new Float32Array(4)

function across(w: readonly [number, number, number]): [number[], number[]] {
    const c = Math.abs(w[2]) > 0.9 ? [0, -w[2], w[1]] : [-w[1], w[0], 0], l = Math.hypot(c[0]!, c[1]!, c[2]!), u = [c[0]! / l, c[1]! / l, c[2]! / l]
    return [u, [w[1] * u[2]! - w[2] * u[1]!, w[2] * u[0]! - w[0] * u[2]!, w[0] * u[1]! - w[1] * u[0]!]]
}

/** A place of twelve numbers in rows, as a matrix in columns. */
const columns = (m: ArrayLike<number>): number[] => [m[0]!, m[4]!, m[8]!, 0, m[1]!, m[5]!, m[9]!, 0, m[2]!, m[6]!, m[10]!, 0, m[3]!, m[7]!, m[11]!, 1]
const flipped = (m: ArrayLike<number>): boolean => m[0]! * (m[5]! * m[10]! - m[6]! * m[9]!) - m[1]! * (m[4]! * m[10]! - m[6]! * m[8]!) + m[2]! * (m[4]! * m[9]! - m[5]! * m[8]!) < 0
/** What undoes a place. */
function inverse(m: ArrayLike<number>): number[] {
    const [a, b, c, x, d, e, f, y, g, h, i, z] = m as unknown as number[], A = e! * i! - f! * h!, B = f! * g! - d! * i!, C = d! * h! - e! * g!, k = 1 / (a! * A + b! * B + c! * C || 1e-30)
    const r = [A * k, (c! * h! - b! * i!) * k, (b! * f! - c! * e!) * k, B * k, (a! * i! - c! * g!) * k, (c! * d! - a! * f!) * k, C * k, (b! * g! - a! * h!) * k, (a! * e! - b! * d!) * k]
    return [r[0]!, r[1]!, r[2]!, -(r[0]! * x! + r[1]! * y! + r[2]! * z!), r[3]!, r[4]!, r[5]!, -(r[3]! * x! + r[4]! * y! + r[5]! * z!), r[6]!, r[7]!, r[8]!, -(r[6]! * x! + r[7]! * y! + r[8]! * z!)]
}

/** What a place of the scene is on the picture of an eye, as a matrix in columns. */
function cameraMatrix(v: Record<string, number[]>): number[] {
    const [lens, cx, cy] = v.lenses as unknown as [number, number, number], eye = v.eyes!, f = v.forwards!, r = v.rights!, u = v.ups!, z = v.clipZ!
    const rows = [v.clipX!, v.clipY!].map((k) => [0, 1, 2].map((j) => k[0]! * (cx * f[j]! + lens * r[j]!) + k[1]! * (cy * f[j]! - lens * u[j]!) + k[2]! * f[j]!)), third = [0, 1, 2].map((j) => z[0]! * f[j]!), fourth = f.slice(0, 3)
    const last = (row: number[], more = 0) => -(row[0]! * eye[0]! + row[1]! * eye[1]! + row[2]! * eye[2]!) + more
    return [...[0, 1, 2].flatMap((j) => [rows[0]![j]!, rows[1]![j]!, third[j]!, fourth[j]!]), last(rows[0]!), last(rows[1]!), last(third, z[1]!), last(fourth)]
}
