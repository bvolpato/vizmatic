/** A frame of solids as a picture that the GPU draws. */
import { getColorTokens, setColorTokens } from '../../color'
import type { GpuPart, GpuPicture } from '../../gpu-picture'
import type { StageImage } from '../../node'
import type { PixelImage } from '../../pixels'
import { clock } from '../../track'
import { drawSolids } from '../solid-picture'
import { STILL } from '../mesh'
import { describe, MATERIAL, type Gpu3DOptions, type GpuFrame } from './frame'
import type { LampData, MeshData, PartData, RunData, SolidData } from './paint'
import type { Part3D } from '../solid-part'
import type { Solid3DOptions } from '../solid'
import type { GpuMany, GpuMesh } from './frame'

/** The samples of a pixel. */
const SAMPLES = 16
/** The moments of a shutter that is open, and the pixels that a thing goes from one sample to the next. */
const MOMENTS = 48
const STRIDE = 8
/** The pixels of the blur of the lens for each sample, over pi. */
const SPOT = 9

const meshes = new WeakMap<GpuMesh, MeshData>()
const meshData = (mesh: GpuMesh): MeshData => {
    let made = meshes.get(mesh)
    if (!made) meshes.set(mesh, made = { closed: mesh.closed, p: mesh.p, n: mesh.n, uv: mesh.uv, c: mesh.c, i: mesh.i })
    return made
}

/** Lists of the last frame, so that one that is the same stays one thing. */
const before = new Map<string, Float32Array>()
function sameAs(key: string, list: Float32Array): Float32Array {
    const old = before.get(key)
    if (old && old.length === list.length) {
        let k = 0
        while (k < list.length && old[k] === list[k]) k++
        if (k === list.length) return old
    }
    before.delete(key)
    before.set(key, list)
    if (before.size > 512) for (const name of before.keys()) { before.delete(name); if (before.size <= 384) break }
    return list
}

const flips = (m: Float32Array) => m[0]! * (m[5]! * m[10]! - m[6]! * m[9]!) - m[1]! * (m[4]! * m[10]! - m[6]! * m[8]!) + m[2]! * (m[4]! * m[9]! - m[5]! * m[8]!) < 0

export function dataOf(scene: number, frame: GpuFrame, part?: GpuPart): SolidData {
    const { parts, cameras, light, moments } = frame, at = new Map<GpuMesh, number>(), list: MeshData[] = [], meshAt = (mesh: GpuMesh) => { let k = at.get(mesh); if (k === undefined) { at.set(mesh, k = list.length); list.push(meshData(mesh)) } return k }
    const camera = new Float32Array(moments * 18)
    for (let s = 0; s < moments; s++) {
        const { eye, right, up, forward, lens, cx, cy, near } = cameras[Math.min(cameras.length - 1, s)]!
        camera.set([...eye, ...right, ...up, ...forward, lens, cx, cy, near, frame.focus ? frame.focus.far[Math.min(frame.focus.far.length - 1, s)]! : 1, 0], s * 18)
    }
    const places = new Float32Array(Math.max(1, moments * parts.length) * 12), materials = new Float32Array(parts.length * MATERIAL), skinOf = new Int32Array(parts.length)
    const runs = (of: GpuMany['levels']): RunData[] => of.map(({ mesh, from, count }) => ({ mesh: meshAt(mesh), from, count }))
    const out = parts.map((part, index): PartData => {
        for (let s = 0; s < moments; s++) places.set(part.many ? STILL : part.places.length > 12 ? part.places.subarray(s * 12, s * 12 + 12) : part.places, (s * parts.length + index) * 12)
        materials.set(part.material, index * MATERIAL)
        skinOf[index] = part.skin ? part.skin.index : -1
        return {
            key: part.key, mesh: meshAt(part.mesh), live: part.live, clear: part.clear, glass: part.glass, casts: part.casts, lampCasts: part.lampCasts, mirror: part.mirror, catcher: part.material[9]! >= 0, moves: part.moves, flipped: !part.many && flips(part.places),
            many: part.many && { places: part.many.places.map((one, k) => sameAs(`${scene} ${part.key} ${k}`, one)), color: sameAs(`${scene} ${part.key} color`, part.many.color), levels: runs(part.many.levels), casts: runs(part.many.casts) },
        }
    })
    const shadows: LampData[] = [], lamps = new Float32Array(light.lamps.length * 32)
    let layers = 0
    light.lamps.forEach((lamp, i) => {
        const aimed = lamp.outer > 0.5, casts = frame.shadows.includes(i), span = aimed ? Math.tan(Math.acos(lamp.outer) + 0.3) : 1, nearest = lamp.reach * 0.004
        lamps.set([
            lamp.x, lamp.y, lamp.z, lamp.far === Infinity ? -1 : lamp.far, lamp.r, lamp.g, lamp.b, lamp.k, lamp.size, lamp.soft, lamp.bounce, lamp.edge, lamp.ax, lamp.ay, lamp.az, lamp.outer,
            lamp.inner, casts ? layers : -1, aimed ? 1 : 6, casts ? nearest : 1, lamp.box?.[0] ?? 0, lamp.box?.[1] ?? 0, lamp.box?.[2] ?? 0, lamp.box ? 1 : 0, lamp.box?.[3] ?? 0, lamp.box?.[4] ?? 0, lamp.box?.[5] ?? 0, span, 0, 0, 0, 0,
        ], i * 32)
        if (!casts) return
        shadows.push({ lamp: i, at: [lamp.x, lamp.y, lamp.z], axis: [lamp.ax, lamp.ay, lamp.az], nearest, span, faces: aimed ? 1 : 6, first: layers })
        layers += aimed ? 1 : 6
    })
    const skins = parts.some((part) => part.skin) ? frame.skins.data() : null
    return {
        scene, middle: [frame.x0 + frame.w / frame.detail / 2, frame.y0 + frame.h / frame.detail / 2], moments, cameras: camera, open: frame.focus?.open ?? 0, part: [part?.index ?? 0, part?.of ?? 1], meshes: list, parts: out, fields: frame.fields, places, materials, skins, skinOf, lamps, shadows, layers,
        light: { to: light.to, sun: light.sun, top: light.top, horizon: light.horizon, ground: light.ground, fog: light.fog?.color ?? null, fogRange: light.fog ? [light.fog.from, light.fog.to] : [0, 1] },
        sun: frame.sun, air: frame.air, soft: frame.soft, corners: [frame.corners.strength, frame.corners.reach], exposure: frame.exposure, film: frame.film, order: frame.order,
        mirror: frame.mirror && { n: frame.mirror.n, d: frame.mirror.d, rough: Math.max(...parts.filter((part) => part.mirror).map((part) => part.material[4]!)), order: frame.mirrorOrder }, shadowMoves: parts.some((part) => part.casts && part.moves) || frame.fields.some((body) => body.casts && (body.places.length > 12 || body.values.length > body.names.reduce((sum, one) => sum + one.size, 0))),
    }
}

interface GpuSolids { picture: GpuPicture<SolidData>; x: number; y: number; width: number; height: number; fields: number }

/** A picture of parts at a time, or null when nothing of them is on it. `x` and `y` are its corner, in stage pixels from the node. */
export function gpuSolids(scene: number, list: readonly Part3D[], options: Solid3DOptions & Gpu3DOptions, width: number, height: number, time: number, part?: GpuPart): GpuSolids | null {
    const detail = options.detail ?? 2, frame = describe(list, options, width, height, time, detail, Math.max(MOMENTS, options.samples ?? 0))
    if (!frame) return null
    // What goes far has more samples, so that each of them has a short way to spread.
    const w = frame.w / detail, h = frame.h / detail, film = options.samples ?? Math.max(SAMPLES, Math.min(MOMENTS, Math.ceil(Math.max(frame.far / STRIDE, frame.blur * frame.blur / SPOT))))
    let made: SolidData | null = null
    const picture: GpuPicture<SolidData> = {
        painter: 'solids', name: 'solid3d', key: keyOf(scene, frame), width: w, height: h, get data() { return made ??= dataOf(scene, frame, part) },
        develop: { tone: 'plain' }, samples: { film, draft: Math.max(1, Math.round(Math.min(film, SAMPLES) / 4)) }, seed: Math.round(time * 240), ...(part && { part }),
    }
    return { x: frame.x0, y: frame.y0, width: w, height: h, picture, fields: frame.fields.length }
}

/** A name for all that a picture shows. */
function keyOf(scene: number, frame: GpuFrame): string {
    let a = 2166136261, b = 5381
    const float = new Float64Array(1), words = new Uint32Array(float.buffer), put = (n: number) => { float[0] = n; for (const w of words) { a = Math.imul(a ^ w, 16777619); b = Math.imul(b, 33) ^ w } }, all = (list: ArrayLike<number>) => { for (let k = 0; k < list.length; k++) put(list[k]!) }
    for (const { eye, right, up, forward, lens, cx, cy, near } of frame.cameras) all([...eye, ...right, ...up, ...forward, lens, cx, cy, near])
    for (const part of frame.parts) {
        all(part.material); all(part.places)
        put(part.mesh.id); put(part.mesh.version)
        for (const one of part.live ?? []) all(one.p)
        if (part.many) { for (const one of part.many.places) all(one); all(part.many.color) }
    }
    const { light, focus, corners } = frame
    all([...light.to, ...light.sun, ...light.top, ...light.horizon, ...light.ground, ...(light.fog ? [...light.fog.color, light.fog.from, light.fog.to] : [0]), ...frame.shadows, frame.soft, corners.strength, corners.reach, frame.exposure, frame.film ? 1 : 0, frame.moments, ...(focus ? [focus.open, ...focus.far] : [0]), ...(frame.air ? [...frame.air.color, frame.air.take, frame.air.strength, frame.air.height, frame.air.ahead, frame.air.uneven, frame.air.uneven > 0 ? frame.time : 0] : [0])])
    for (const lamp of light.lamps) all([lamp.x, lamp.y, lamp.z, lamp.r, lamp.g, lamp.b, lamp.k, lamp.reach, lamp.size, lamp.edge, lamp.ax, lamp.ay, lamp.az, lamp.inner, lamp.outer, lamp.bounce, ...(lamp.box ?? [0])])
    for (const name of frame.skins.names()) for (let k = 0; k < name.length; k++) put(name.charCodeAt(k))
    for (const text of frame.fields.map((body) => `${body.key} ${body.glsl} ${body.paint} ${body.steps} ${body.step}`)) for (let k = 0; k < text.length; k++) put(text.charCodeAt(k))
    for (const body of frame.fields) { all(body.places); all(body.material); all(body.values); all(body.low); all(body.high) }
    return `solids ${scene} ${(a >>> 0).toString(36)} ${(b >>> 0).toString(36)} ${frame.w} ${frame.h} ${frame.x0} ${frame.y0}`
}

/** The picture of a scene as an image of the stage: the GPU draws it, and its pixels are those of the CPU where there is none. */
export function solidImage(scene: number, list: readonly Part3D[], options: Solid3DOptions & Gpu3DOptions, width: number, height: number, time: number): { image: StageImage; x: number; y: number } | null {
    const made = gpuSolids(scene, list, options, width, height, time, clock.part ?? undefined)
    if (!made) return null
    const detail = options.detail ?? 2, w = Math.round(made.width * detail), h = Math.round(made.height * detail), { mode, font, canvas, frame } = clock, colors = getColorTokens()
    let data: Uint8ClampedArray | null = null
    const pixels: PixelImage = {
        width: w, height: h,
        get data() {
            if (data) return data
            if (made.fields > 0) throw new Error('field3d: a field needs a browser to draw it, and there is none. Install Google Chrome, Microsoft Edge or Chromium, or set VIZMATIC_BROWSER_EXECUTABLE_PATH to the program. Without one, use a mesh in its place')
            // The film can be at another time now, or have another look.
            const now = { mode: clock.mode, now: clock.now, font: clock.font, canvas: clock.canvas, frame: clock.frame, colors: getColorTokens() }
            setColorTokens(colors)
            Object.assign(clock, { mode, now: time, font, canvas, frame })
            try {
                const cpu = drawSolids(list, options, width, height, time), out = new Uint8ClampedArray(w * h * 4)
                if (cpu) {
                    const { width: cw, height: ch } = cpu.pixels, from = cpu.pixels.data, ox = Math.round((cpu.x - made.x) * detail), oy = Math.round((cpu.y - made.y) * detail)
                    for (let y = Math.max(0, -oy); y < ch && y + oy < h; y++) { const left = Math.max(0, -ox), right = Math.min(cw, w - ox); if (right > left) out.set(from.subarray((y * cw + left) * 4, (y * cw + right) * 4), ((y + oy) * w + left + ox) * 4) }
                }
                return data = out
            } finally {
                setColorTokens(now.colors)
                Object.assign(clock, { mode: now.mode, now: now.now, font: now.font, canvas: now.canvas, frame: now.frame })
            }
        },
    }
    return { image: { src: '', width: made.width, height: made.height, pixels, gpu: made.picture }, x: made.x, y: made.y }
}
