/** Where GPU pictures are in a frame: the pixels of the output that each of them covers. */
import { BLUR_REACH, imageOpBounds, type DrawOp, type Frame, type ImageOp } from './display'
import { mul, type Mat } from './geometry'
import type { GpuPicture, GpuQuality, GpuShot } from './gpu-picture'
import type { PixelImage } from './pixels'

/** The part of a picture that the output has. `x` and `y` are its first pixel, from the corner of the frame. */
export interface GpuPlace {
    readonly x: number
    readonly y: number
    readonly shot: GpuShot
}

/** `scale` is the pixels of the output for each of the frame, and `room` is how far outside the frame a mark still counts. */
export function placeOf(op: ImageOp, picture: GpuPicture, frame: { readonly width: number; readonly height: number }, scale: number, room: number, quality: GpuQuality, dither = true): GpuPlace | null {
    const box = imageOpBounds(op)
    // A picture that ends at a whole pixel, but for the error of the numbers, does not reach into the next one.
    const x0 = Math.floor(Math.max(box.x, -room) * scale + 1e-4), y0 = Math.floor(Math.max(box.y, -room) * scale + 1e-4)
    const x1 = Math.ceil(Math.min(box.x + box.width, frame.width + room) * scale - 1e-4), y1 = Math.ceil(Math.min(box.y + box.height, frame.height + room) * scale - 1e-4)
    if (!(x1 > x0) || !(y1 > y0)) return null
    const fit: Mat = [op.image.width / picture.width, 0, 0, op.image.height / picture.height, op.image.width / 2, op.image.height / 2]
    const matrix = mul([scale, 0, 0, scale, -x0, -y0], mul(op.matrix, fit))
    const dims = op.dim !== undefined && op.dim < 1 && op.backdrop
    return { x: x0, y: y0, shot: { width: x1 - x0, height: y1 - y0, matrix, quality, ...(dims ? { dim: op.dim, backdrop: op.backdrop } : {}), ...(dither ? {} : { dither }) } }
}

/** One picture of a frame to draw. */
export interface GpuAsk {
    readonly picture: GpuPicture
    readonly shot: GpuShot
    /** The image has pixels of its own, which are drawn where there is no GPU. */
    readonly fallback: boolean
}

/**
 * A frame whose GPU pictures are pictures from pixels, which any painter can draw. `draw` gives the bytes of a picture.
 * With null, there is no GPU: the image is then drawn from its own pixels.
 */
export async function withPixels(frame: Frame, scale: number, quality: GpuQuality, draw: (ask: GpuAsk) => Promise<PixelImage | null>, dither = true): Promise<Frame> {
    if (!frame.gpu) return frame
    const list = async (ops: readonly DrawOp[], room: number): Promise<DrawOp[]> => {
        const out: DrawOp[] = []
        for (const op of ops) {
            if (op.kind === 'layer') {
                const matte = op.matte && { ...op.matte, ops: await list(op.matte.ops, room) }
                out.push({ ...op, ops: await list(op.ops, room + BLUR_REACH * op.blur), matte })
                continue
            }
            const picture = op.kind === 'image' ? op.image.gpu : undefined
            if (op.kind !== 'image' || !picture) {
                out.push(op)
                continue
            }
            const place = placeOf(op, picture, frame, scale, room, quality, dither)
            // A picture that is not in the frame stays as a mark, so that a layer counts its marks as before.
            const pixels = place && await draw({ picture, shot: place.shot, fallback: op.image.pixels !== undefined })
            if (pixels) out.push(drawnOp(op, place, scale, pixels))
            else if (place && op.image.pixels) out.push({ ...op, image: { ...op.image, gpu: undefined } })
            else out.push({ ...op, alpha: 0, image: { src: '', width: op.image.width, height: op.image.height, pixels: CLEAR } })
        }
        return out
    }
    const { gpu: _, ...rest } = frame
    return { ...rest, ops: await list(frame.ops, 0) }
}

const CLEAR: PixelImage = { width: 1, height: 1, data: new Uint8ClampedArray(4) }

/** The mark of a drawn picture: each of its pixels on a pixel of the output. The dim is in its pixels. */
function drawnOp(op: ImageOp, place: GpuPlace, scale: number, pixels: PixelImage): ImageOp {
    const { dim: _, backdrop: __, ...rest } = op
    return { ...rest, image: { src: '', width: pixels.width, height: pixels.height, pixels }, matrix: [1 / scale, 0, 0, 1 / scale, place.x / scale, place.y / scale] }
}

/** A picture whose pixels are those of the output, so nothing mixes them. */
export function exactPixels(width: number, height: number, bytes: Uint8Array): PixelImage {
    const pixels: { -readonly [K in keyof PixelImage]: PixelImage[K] } = { width, height, data: new Uint8ClampedArray(bytes.buffer, bytes.byteOffset, bytes.byteLength), coarse: true }
    // Its half is itself, so it is a texture: its bytes go to a worker in memory that all threads share.
    pixels.half = pixels
    return pixels
}
