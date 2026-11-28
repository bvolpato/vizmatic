import { texelScale, type Frame, type ImageOp } from './display'
import { frameDone, textureLevel, type PixelImage } from './pixels'

/** Private transport: keep path coordinates and generated images in binary, not JSON number arrays. */
export interface GpuFrameJob {
    frames: readonly Frame[]
    width: number
    height: number
    dither: boolean
}

export interface GpuFilmJob extends Omit<GpuFrameJob, 'frames'> { times: readonly number[] }
export type GpuJob = GpuFrameJob | GpuFilmJob

const WIRE = { f64: Float64Array, f32: Float32Array, u8: Uint8ClampedArray } as const

/** The textures that the page has. A texture can be larger than all the rest of a frame, so it goes to the page one time. */
export class TextureLedger {
    private readonly ids = new WeakMap<PixelImage, number>()
    private count = 0
    private held = new Set<number>()
    private used = new Set<number>()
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
    }
}

const align = (size: number) => Math.ceil(size / 8) * 8

export function encodeGpuJob(job: GpuJob, ledger: TextureLedger = new TextureLedger()): Uint8Array {
    const arrays: ArrayBufferView[] = []
    const ids = new Map<ArrayBufferView, number>()
    const scale = 'frames' in job && job.frames[0] ? job.width / job.frames[0].width : 1
    const json = new TextEncoder().encode(JSON.stringify(job, function (key, value) {
        if (key === 'node') return undefined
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
        if (!(value instanceof Float64Array) && !(value instanceof Float32Array) && !(value instanceof Uint8ClampedArray)) return value
        let id = ids.get(value)
        if (id === undefined) { id = arrays.length; ids.set(value, id); arrays.push(value) }
        return { $array: id, type: value instanceof Float64Array ? 'f64' : value instanceof Float32Array ? 'f32' : 'u8', length: value.length }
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
export function decodeGpuJob(buffer: ArrayBuffer, textures: Map<number, PixelImage> = new Map()): GpuJob {
    if (buffer.byteLength < 8) throw new Error('Truncated GPU frame packet')
    const view = new DataView(buffer)
    const jsonLength = view.getUint32(0, true), count = view.getUint32(4, true)
    let at = align(8 + jsonLength)
    if (at > buffer.byteLength) throw new Error('Truncated GPU frame metadata')
    const arrays: (Float64Array | Float32Array | Uint8ClampedArray)[] = [], used = new Set<number>()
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
    if (arrays.length !== count || at !== buffer.byteLength) throw new Error('Invalid GPU frame packet length')
    return result
}
