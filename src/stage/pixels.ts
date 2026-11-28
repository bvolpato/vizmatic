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

// A texture with more than this many texels for each pixel of the output goes to its half. A texture that has a
// little more than one texel for each pixel stays sharp and does not shimmer while it moves.
const DENSE = 2.5
const DENSE_BRIEF = 1.3

/** The size of a texture to paint, where `scale` is the pixels of the output for each texel. A picture with no half is as it is. */
export function pixelLevel(pixels: PixelImage, scale: number): PixelImage {
    let level = pixels
    for (let density = 1 / scale; density > (level.brief ? DENSE_BRIEF : DENSE) && level.half; density /= 2) level = level.half
    return level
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
    if (cached) return cached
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
    return uri
}

/** The canvas of a picture. A picture that changes from frame to frame writes to the one canvas of its owner. */
export function pixelCanvas(pixels: PixelImage, owner?: object): CanvasImageSource {
    if (owner) {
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
    if (cached) return cached
    validatePixels(pixels)
    const canvas = typeof OffscreenCanvas === 'undefined'
        ? Object.assign(document.createElement('canvas'), { width: pixels.width, height: pixels.height })
        : new OffscreenCanvas(pixels.width, pixels.height)
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
    const image = ctx.createImageData(pixels.width, pixels.height)
    image.data.set(pixels.data)
    ctx.putImageData(image, 0, 0)
    canvases.set(pixels, canvas)
    return canvas
}
