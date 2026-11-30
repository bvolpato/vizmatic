import { texelScale, type Frame, type ImageOp } from './display'
import type { GpuLayer, GpuPicture, GpuQuality, GpuShot } from './gpu-picture'
import { frameDone, textureLevel, type PixelImage } from './pixels'

/** Private transport: keep path coordinates and generated images in binary, not JSON number arrays. */
export interface GpuFrameJob {
    frames: readonly Frame[]
    width: number
    height: number
    dither: boolean
    /** The work that a GPU picture may be. Defaults to 'film'. */
    quality?: GpuQuality
    /** The colors of a GPU picture are rounded with no noise. */
    plain?: boolean
    /** The time in seconds that the shutter is open, over all samples of the frame. */
    open?: number
    /** The film has GPU pictures. */
    pictures?: boolean
    /** The GPU was started again, so the page forgets what it keeps there. */
    fresh?: boolean
    /** Measure what the job costs. */
    timed?: boolean
}

/** A job for the bytes of one GPU picture. */
export interface GpuPictureJob {
    picture: GpuPicture
    shot: GpuShot
    width: number
    height: number
    fresh?: boolean
    timed?: boolean
}

export interface GpuFilmJob extends Omit<GpuFrameJob, 'frames'> { times: readonly number[] }
export type GpuJob = GpuFrameJob | GpuFilmJob | GpuPictureJob

const WIRE = { f64: Float64Array, f32: Float32Array, u8: Uint8ClampedArray, b8: Uint8Array, u16: Uint16Array, u32: Uint32Array, i16: Int16Array, i32: Int32Array } as const
type WireArray = InstanceType<typeof WIRE[keyof typeof WIRE]>
const wireType = (value: unknown): keyof typeof WIRE | undefined => (Object.keys(WIRE) as (keyof typeof WIRE)[]).find((type) => value instanceof WIRE[type])
/** An array of a GPU picture with more bytes than this goes to the page one time. */
const LARGE = 8192
/** The page keeps such an array for this many jobs after the last one that used it. */
const KEEP_JOBS = 12

/** The textures that the page has. A texture can be larger than all the rest of a frame, so it goes to the page one time. */
export class TextureLedger {
    private readonly ids = new WeakMap<PixelImage, number>()
    private count = 0
    private held = new Set<number>()
    private used = new Set<number>()
    private readonly keptIds = new WeakMap<object, number>()
    private readonly kept = new Map<number, number>()
    private keptCount = 0
    private jobs = 0
    /** The number of what a GPU picture keeps, and if the page has it. */
    keep(value: object): { id: number; held: boolean } {
        let id = this.keptIds.get(value)
        if (id === undefined) this.keptIds.set(value, id = this.keptCount++)
        const held = this.kept.has(id)
        this.kept.set(id, this.jobs)
        return { id, held }
    }
    /** The number of a texture, and if the page has it. */
    take(pixels: PixelImage): { id: number; held: boolean } {
        let id = this.ids.get(pixels)
        if (id === undefined) this.ids.set(pixels, id = this.count++)
        const held = this.held.has(id) || this.used.has(id)
        this.used.add(id)
        return { id, held }
    }
    /** The job is complete. The page drops each texture that the job did not use. */
    close(): void {
        if (this.used.size > 0) frameDone()
        this.held = this.used
        this.used = new Set()
        for (const [id, job] of this.kept) if (job < this.jobs - KEEP_JOBS) this.kept.delete(id)
        this.jobs++
    }
}

/** What the page has from the jobs before. */
export class PageTextures extends Map<number, PixelImage> {
    readonly kept = new Map<number, { value: unknown; job: number }>()
    jobs = 0
    /** The job is complete. Drop what the last jobs did not use, as the ledger does. */
    close(): void {
        for (const [id, { job }] of this.kept) if (job < this.jobs - KEEP_JOBS) this.kept.delete(id)
        this.jobs++
    }
}

/** A GPU picture whose large arrays and drawings go to the page one time. */
function packPicture(picture: GpuPicture, ledger: TextureLedger, named: boolean): object {
    const keep = (value: object): object => {
        const { id, held } = ledger.keep(value)
        return held ? { $kept: id } : { $kept: id, value }
    }
    const pack = (value: unknown): unknown => {
        if (!value || typeof value !== 'object') return value
        if (ArrayBuffer.isView(value)) return value.byteLength > LARGE ? keep(value) : value
        if (Array.isArray(value)) return value.map(pack)
        return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, pack(one)]))
    }
    return { ...picture, ...(named ? {} : { key: '' }), data: pack(picture.data), ...(picture.layers ? { layers: picture.layers.map((layer: GpuLayer) => ({ ...layer, ops: keep(layer.ops) })) } : {}) }
}

const align = (size: number) => Math.ceil(size / 8) * 8

/**
 * The bytes of frames, to compare them with those of another process. All numbers of a GPU picture are in its data, and its
 * key has numbers that a process gives to arrays, so the key is left out.
 */
export const frameContent = (job: GpuFrameJob): Uint8Array => encodeGpuJob(job, new TextureLedger(), false)

export function encodeGpuJob(job: GpuJob, ledger: TextureLedger = new TextureLedger(), named = true): Uint8Array {
    const arrays: ArrayBufferView[] = []
    const ids = new Map<ArrayBufferView, number>()
    const scale = 'frames' in job && job.frames[0] ? job.width / job.frames[0].width : 1
    const json = new TextEncoder().encode(JSON.stringify(job, function (key, value) {
        if (key === 'node') return undefined
        // A GPU picture in a mark, or in a job of its own.
        if ((key === 'gpu' || key === 'picture') && value && typeof value === 'object' && typeof value.painter === 'string') return packPicture(value as GpuPicture, ledger, named)
        // The page draws the GPU picture, so it does not need the pixels that stand for it.
        if (key === 'image' && value?.gpu && value.pixels) return { ...value, pixels: undefined }
        // Send the size of a texture that the page paints, and its half when both show.
        if (key === 'image' && value?.pixels?.half && this?.kind === 'image') {
            const { level, share } = textureLevel(value.pixels, texelScale(this as ImageOp, value.pixels, scale))
            const sent = (pixels: PixelImage, half: boolean): object => {
                const { id, held } = ledger.take(pixels)
                return {
                    $texture: id, ...(held ? {} : { width: pixels.width, height: pixels.height, brief: pixels.brief, opaque: pixels.opaque, data: pixels.data }),
                    ...(half ? { half: sent(pixels.half!, false) } : {}),
                }
            }
            return { ...value, pixels: sent(level, share > 0) }
        }
        // Avoid duplicating multi-MB base64 data URIs on both image.src and image.asset.src.
        if (key === 'asset' && value && typeof value === 'object' && typeof value.src === 'string' && this?.src === value.src) {
            return { ...value, src: { $sameSrc: true } }
        }
        const type = ArrayBuffer.isView(value) ? wireType(value) : undefined
        if (!type) return value
        const array = value as WireArray
        let id = ids.get(array)
        if (id === undefined) { id = arrays.length; ids.set(array, id); arrays.push(array) }
        return { $array: id, type, length: array.length }
    }))
    ledger.close()
    const header = align(8 + json.length)
    const bytes = new Uint8Array(header + arrays.reduce((sum, array) => sum + align(array.byteLength), 0))
    const view = new DataView(bytes.buffer)
    view.setUint32(0, json.length, true)
    view.setUint32(4, arrays.length, true)
    bytes.set(json, 8)
    let at = header
    for (const array of arrays) {
        bytes.set(new Uint8Array(array.buffer, array.byteOffset, array.byteLength), at)
        at += align(array.byteLength)
    }
    return bytes
}

/** `textures` are those of the job before. The page keeps the ones that this job uses. */
export function decodeGpuJob(buffer: ArrayBuffer, textures: Map<number, PixelImage> = new PageTextures()): GpuJob {
    if (buffer.byteLength < 8) throw new Error('Truncated GPU frame packet')
    const view = new DataView(buffer)
    const jsonLength = view.getUint32(0, true), count = view.getUint32(4, true)
    let at = align(8 + jsonLength)
    if (at > buffer.byteLength) throw new Error('Truncated GPU frame metadata')
    const arrays: WireArray[] = [], used = new Set<number>(), page = textures instanceof PageTextures ? textures : new PageTextures()
    const result = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, jsonLength)), (_key, value) => {
        if (value && typeof value === 'object' && value.asset && typeof value.asset === 'object'
            && value.asset.src && typeof value.asset.src === 'object' && value.asset.src.$sameSrc === true && typeof value.src === 'string') {
            value.asset.src = value.src
        }
        if (value && typeof value === 'object' && Object.hasOwn(value, '$texture')) {
            const { $texture: id, data, half, ...traits } = value as { $texture: number; width: number; height: number; data?: Uint8ClampedArray; half?: PixelImage }
            used.add(id)
            if (data) textures.set(id, { ...traits, data })
            const texture = textures.get(id) as { half?: PixelImage } | undefined
            if (!texture) throw new Error('A GPU frame refers to a texture that the page does not have')
            // Its half says that it is a texture. With no half in the packet, the page has the one size that it paints.
            if (half) texture.half = half
            else texture.half ??= texture as PixelImage
            return texture
        }
        if (value && typeof value === 'object' && Object.hasOwn(value, '$kept')) {
            const { $kept: id } = value as { $kept: number }
            // An array of its own, because the one in the packet would keep the whole packet.
            if (Object.hasOwn(value, 'value')) page.kept.set(id, { value: ArrayBuffer.isView(value.value) ? (value.value as WireArray).slice() : value.value, job: page.jobs })
            const kept = page.kept.get(id)
            if (!kept) throw new Error('A GPU picture refers to an array that the page does not have')
            kept.job = page.jobs
            return kept.value
        }
        if (!value || typeof value !== 'object' || !Object.hasOwn(value, '$array')) return value
        const { $array: id, type, length } = value
        if (!Number.isSafeInteger(id) || id < 0 || id >= count || !Number.isSafeInteger(length) || length < 0
            || !Object.hasOwn(WIRE, type)) throw new Error('Invalid GPU frame array')
        const existing = arrays[id]
        if (existing) {
            if (existing.length !== length || !(existing instanceof WIRE[type as keyof typeof WIRE]))
                throw new Error('Invalid GPU frame array')
            return existing
        }
        const kind = WIRE[type as keyof typeof WIRE], size = length * kind.BYTES_PER_ELEMENT
        if (id !== arrays.length || at + size > buffer.byteLength) throw new Error('Truncated GPU frame array')
        const array = new kind(buffer, at, length)
        arrays.push(array)
        at += align(size)
        return array
    }) as GpuJob
    for (const id of textures.keys()) if (!used.has(id)) textures.delete(id)
    page.close()
    if (arrays.length !== count || at !== buffer.byteLength) throw new Error('Invalid GPU frame packet length')
    return result
}
