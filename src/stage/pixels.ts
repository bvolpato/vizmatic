import { encode } from 'fast-png'

/** Immutable after a frame is returned. Each sampled field owns its pixel buffer. */
export interface PixelImage {
    readonly width: number
    readonly height: number
    readonly data: Uint8ClampedArray
    /**
     * The same picture at half of the size, for a painter that shows it smaller than it is. A picture that has one
     * is a texture: its pixels can be made when a painter first reads them, they do not change, and a painter
     * resamples it with its best filter. `pixelLevel` picks the size.
     */
    readonly half?: PixelImage
    /** The texture is for one frame, such as one under a lamp that moves. A painter takes the smallest size that is sharp. */
    readonly brief?: boolean
    /** A texture with no clear texel. */
    readonly opaque?: boolean
    /** Many nodes and many frames draw this picture, so the painter keeps one copy of it and not one for each node. */
    readonly shared?: boolean
    /** A wide picture with no detail. The CPU painter takes the nearest pixel, which is much faster than a smooth scale. */
    readonly coarse?: boolean
}

const encoded = new WeakMap<PixelImage, string>()
const canvases = new WeakMap<PixelImage, CanvasImageSource>()
// Reuse one scratch canvas + ImageData per owning node so animated scalarFields do not allocate 60 GPU textures/sec.
const nodeCanvases = new WeakMap<object, { width: number; height: number; canvas: CanvasImageSource; ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D; image: ImageData; last: PixelImage | null }>()

export function validatePixels(pixels: PixelImage): void {
    const { width, height, data } = pixels
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1
        || width * height > 16_777_216 || !(data instanceof Uint8ClampedArray) || data.length !== width * height * 4) {
        throw new Error('Generated image needs positive integer dimensions and one RGBA byte quadruple per pixel (at most 16 megapixels).')
    }
}

// The texels of a texture for each pixel of the output from which its half comes in, and where the half is all that
// shows. A texture that has a little more than one texel for each pixel stays sharp and does not shimmer while it moves.
const DENSE = [2.2, 3.2] as const
const DENSE_BRIEF = [1.3, 1.7] as const
/** The steps of a mix of two sizes in one picture. */
const MIX_STEPS = 8

/** One size of a texture, and the alpha that it is drawn with. */
export interface TextureLayer {
    readonly pixels: PixelImage
    readonly alpha: number
}

/** The size of a texture to paint, where `scale` is the pixels of the output for each texel, and how much of its half shows. */
export function textureLevel(pixels: PixelImage, scale: number): { level: PixelImage; share: number } {
    let level = pixels, density = scale > 0 ? 1 / scale : 1
    for (;;) {
        const half = level.half, [from, to] = level.brief ? DENSE_BRIEF : DENSE
        // The last size of a texture has no half, or it is its own half.
        if (!half || half === level || density <= from) return { level, share: 0 }
        if (density < to) {
            const t = (density - from) / (to - from)
            return { level, share: t * t * (3 - 2 * t) }
        }
        level = half
        density /= 2
    }
}

/**
 * The pictures that show a texture with an alpha. Between two sizes, both show, so that a zoom does not switch from one
 * to the other in one frame. A texture with no clear texel is two pictures, one over the other, and the alpha of the
 * first is such that the two cover what one would. Any other texture is one picture that mixes the two, because its
 * clear texels would be more covered, and so is one with a blend.
 */
export function textureLayers(pixels: PixelImage, scale: number, alpha: number, plain: boolean): readonly TextureLayer[] {
    const { level, share } = textureLevel(pixels, scale)
    if (share < 0.004) return [{ pixels: level, alpha }]
    if (plain && level.opaque) return [{ pixels: level, alpha: alpha * (1 - share) / (1 - alpha * share) }, { pixels: level.half!, alpha: alpha * share }]
    const step = Math.round(share * MIX_STEPS)
    return [{ pixels: step === 0 ? level : step === MIX_STEPS ? level.half! : mixedLevel(level, step), alpha }]
}

const mixes = new WeakMap<PixelImage, Map<number, PixelImage>>()
function mixedLevel(level: PixelImage, step: number): PixelImage {
    let list = mixes.get(level)
    if (!list) mixes.set(level, list = new Map())
    let found = list.get(step)
    if (!found) {
        let made: Uint8ClampedArray | null = null
        list.set(step, found = {
            width: level.width, height: level.height, half: level.half, brief: level.brief, opaque: level.opaque,
            get data() {
                if (made) useBytes(this, 'texels')
                else {
                    made = mixTexels(level, step / MIX_STEPS)
                    holdBytes(this, 'texels', made.length, () => { made = null })
                }
                return made
            },
        })
    }
    return found
}

function mixTexels(level: PixelImage, share: number): Uint8ClampedArray {
    const { width, height, data } = level, half = level.half!, small = half.data, out = new Uint8ClampedArray(data.length)
    const at = [0, 0, 0, 0], weights = [9 / 16, 3 / 16, 3 / 16, 1 / 16]
    for (let y = 0; y < height; y++) {
        const hy = Math.min(half.height - 1, y >> 1), ny = Math.max(0, Math.min(half.height - 1, hy + (y & 1 ? 1 : -1)))
        for (let x = 0; x < width; x++) {
            const hx = Math.min(half.width - 1, x >> 1), nx = Math.max(0, Math.min(half.width - 1, hx + (x & 1 ? 1 : -1))), o = (y * width + x) * 4
            at[0] = (hy * half.width + hx) * 4
            at[1] = (hy * half.width + nx) * 4
            at[2] = (ny * half.width + hx) * 4
            at[3] = (ny * half.width + nx) * 4
            // The colors count by their alpha, so a clear texel gives no fringe.
            const own = data[o + 3]! * (1 - share)
            let r = data[o]! * own, g = data[o + 1]! * own, b = data[o + 2]! * own, sum = own
            for (let k = 0; k < 4; k++) {
                const s = at[k]!, w = small[s + 3]! * weights[k]! * share
                r += small[s]! * w
                g += small[s + 1]! * w
                b += small[s + 2]! * w
                sum += w
            }
            out[o] = sum > 0 ? r / sum : data[o]!
            out[o + 1] = sum > 0 ? g / sum : data[o + 1]!
            out[o + 2] = sum > 0 ? b / sum : data[o + 2]!
            out[o + 3] = sum
        }
    }
    return out
}

// ── The memory of textures ──────────────────────────────────────────────────

/** The bytes that textures may hold before the ones that no recent frame used go. A wall that fills the frame holds about 66 MB. */
const TEXTURE_BYTES = 512 * 1024 * 1024
interface Held { readonly owner: WeakRef<object>; readonly bytes: number; readonly drop: (owner: object) => void; used: number }
const heldBy = new WeakMap<object, Map<string, Held>>()
const heldAll = new Set<Held>()
let heldFrame = 0

/** Say that a texture holds bytes of a kind, and how to let them go. It makes them again when it needs them. */
export function holdBytes<T extends object>(owner: T, kind: string, bytes: number, drop: (owner: T) => void): void {
    let list = heldBy.get(owner)
    if (!list) heldBy.set(owner, list = new Map())
    const before = list.get(kind)
    if (before) heldAll.delete(before)
    const held: Held = { owner: new WeakRef(owner), bytes, drop: drop as (owner: object) => void, used: heldFrame }
    list.set(kind, held)
    heldAll.add(held)
}

/** Say that this frame used the bytes of a texture. */
export function useBytes(owner: object, kind: string): void {
    const held = heldBy.get(owner)?.get(kind)
    if (held) held.used = heldFrame
}

/** A frame is painted. Over the limit, the bytes that the last frames did not use go, the oldest first. */
export function frameDone(limit = TEXTURE_BYTES): void {
    heldFrame++
    let total = 0
    for (const held of heldAll) {
        if (held.owner.deref()) total += held.bytes
        else heldAll.delete(held)
    }
    if (total <= limit) return
    for (const held of [...heldAll].sort((a, b) => a.used - b.used)) {
        if (total <= limit || held.used >= heldFrame - 3) return
        const owner = held.owner.deref()
        if (owner) held.drop(owner)
        heldAll.delete(held)
        for (const [kind, entry] of owner ? heldBy.get(owner) ?? [] : []) if (entry === held) heldBy.get(owner!)!.delete(kind)
        total -= held.bytes
    }
}

const CRC = /* four tables, for four bytes at a time */ ((): Uint32Array => {
    const t = new Uint32Array(1024)
    for (let i = 0; i < 256; i++) {
        let c = i
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
        t[i] = c
    }
    for (let i = 0; i < 256; i++) for (let k = 1; k < 4; k++) t[k * 256 + i] = t[t[(k - 1) * 256 + i]! & 255]! ^ (t[(k - 1) * 256 + i]! >>> 8)
    return t
})()

function crc32(bytes: Uint8Array, from: number, to: number): number {
    let c = 0xffffffff, i = from
    for (; i + 4 <= to; i += 4) {
        const v = c ^ (bytes[i]! | bytes[i + 1]! << 8 | bytes[i + 2]! << 16 | bytes[i + 3]! << 24)
        c = CRC[768 + (v & 255)]! ^ CRC[512 + ((v >>> 8) & 255)]! ^ CRC[256 + ((v >>> 16) & 255)]! ^ CRC[v >>> 24]!
    }
    for (; i < to; i++) c = CRC[(c ^ bytes[i]!) & 255]! ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
}

/**
 * A PNG with no compression, for a texture. The grain of a texture does not compress, so a search for repeats costs
 * time and saves little. A texture with no clear pixel has three bytes for each pixel. `make` gives the memory.
 */
export function storedPng(pixels: PixelImage, make: (size: number) => Uint8Array = (size) => new Uint8Array(size)): Uint8Array {
    validatePixels(pixels)
    const { width, height, data } = pixels
    let opaque = true
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) { opaque = false; break }
    const channels = opaque ? 3 : 4, line = width * channels + 1, raw = line * height
    // A block has whole rows, or a piece of one row that is longer than a block.
    const blockSize = line > 65535 ? 65535 : Math.floor(65535 / line) * line, blocks = Math.ceil(raw / blockSize)
    const idat = 2 + raw + blocks * 5 + 4
    const out = make(8 + 25 + 12 + idat + 12), view = new DataView(out.buffer, out.byteOffset, out.byteLength)
    out.set([137, 80, 78, 71, 13, 10, 26, 10])
    const chunk = (at: number, type: string, size: number): number => {
        view.setUint32(at, size)
        for (let i = 0; i < 4; i++) out[at + 4 + i] = type.charCodeAt(i)
        return at + 8
    }
    const close = (at: number, size: number): number => {
        view.setUint32(at + 8 + size, crc32(out, at + 4, at + 8 + size))
        return at + 12 + size
    }
    let body = chunk(8, 'IHDR', 13)
    view.setUint32(body, width)
    view.setUint32(body + 4, height)
    out.set([8, opaque ? 2 : 6, 0, 0, 0], body + 8)
    const start = close(8, 13)
    body = chunk(start, 'IDAT', idat)
    out[body] = 0x78
    out[body + 1] = 1
    let at = body + 2, a = 1, b = 0, i = 0
    for (let from = 0; from < raw; from += blockSize) {
        const size = Math.min(blockSize, raw - from)
        out[at] = from + size >= raw ? 1 : 0
        out[at + 1] = size & 255
        out[at + 2] = size >>> 8
        out[at + 3] = ~size & 255
        out[at + 4] = (~size >>> 8) & 255
        at += 5
        const first = at
        // The byte before each row says that the row has no filter. The memory has a 0 there.
        for (let n = 0; n < size;) {
            const column = (from + n) % line
            if (column === 0) { at++; n++; continue }
            const run = Math.min(line - column, size - n)
            if (opaque && column === 1 && run === line - 1) for (const end = i + width * 4; i < end; i += 4, at += 3) {
                out[at] = data[i]!
                out[at + 1] = data[i + 1]!
                out[at + 2] = data[i + 2]!
            }
            else for (let k = 0; k < run; k++) {
                out[at++] = data[i]!
                i += opaque && (column + k) % 3 === 0 ? 2 : 1
            }
            n += run
        }
        // The two sums stay under 2^31 for 2000 bytes.
        for (let k = first; k < at;) {
            for (const end = Math.min(at, k + 2000); k < end; k++) {
                a = (a + out[k]!) | 0
                b = (b + a) | 0
            }
            a %= 65521
            b %= 65521
        }
    }
    view.setUint32(at, ((b << 16) | a) >>> 0)
    const end = close(start, idat)
    chunk(end, 'IEND', 0)
    close(end, 0)
    return out
}

export function pixelDataUri(pixels: PixelImage): string {
    const cached = encoded.get(pixels)
    if (cached) {
        useBytes(pixels, 'uri')
        return cached
    }
    validatePixels(pixels)
    // Level 1 deflate avoids slow level-6 search on ephemeral per-frame scalar fields while keeping compact payloads.
    const bytes = encode({ width: pixels.width, height: pixels.height, data: pixels.data, channels: 4, depth: 8 }, { zlib: { level: 1 } })
    let base64: string
    if (typeof Buffer !== 'undefined') {
        base64 = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')
    } else {
        const chunks: string[] = []
        for (let i = 0; i < bytes.length; i += 8192) chunks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)))
        base64 = btoa(chunks.join(''))
    }
    const uri = `data:image/png;base64,${base64}`
    encoded.set(pixels, uri)
    if (pixels.half) holdBytes(pixels, 'uri', uri.length, (owner) => encoded.delete(owner))
    return uri
}

/** The canvas of a picture. A picture that changes from frame to frame writes to the one canvas of its owner. */
export function pixelCanvas(pixels: PixelImage, owner?: object): CanvasImageSource {
    if (owner && !pixels.shared) {
        validatePixels(pixels)
        let entry = nodeCanvases.get(owner)
        if (!entry || entry.width !== pixels.width || entry.height !== pixels.height) {
            const canvas = typeof OffscreenCanvas === 'undefined'
                ? Object.assign(document.createElement('canvas'), { width: pixels.width, height: pixels.height })
                : new OffscreenCanvas(pixels.width, pixels.height)
            const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
            const image = ctx.createImageData(pixels.width, pixels.height)
            entry = { width: pixels.width, height: pixels.height, canvas, ctx, image, last: null }
            nodeCanvases.set(owner, entry)
        }
        if (entry.last !== pixels) {
            entry.image.data.set(pixels.data)
            entry.ctx.putImageData(entry.image, 0, 0)
            entry.last = pixels
        }
        return entry.canvas
    }
    const cached = canvases.get(pixels)
    if (cached) {
        useBytes(pixels, 'canvas')
        return cached
    }
    validatePixels(pixels)
    const canvas = typeof OffscreenCanvas === 'undefined'
        ? Object.assign(document.createElement('canvas'), { width: pixels.width, height: pixels.height })
        : new OffscreenCanvas(pixels.width, pixels.height)
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
    const image = ctx.createImageData(pixels.width, pixels.height)
    image.data.set(pixels.data)
    ctx.putImageData(image, 0, 0)
    canvases.set(pixels, canvas)
    if (pixels.half) holdBytes(pixels, 'canvas', pixels.data.length, (owner) => canvases.delete(owner))
    return canvas
}
