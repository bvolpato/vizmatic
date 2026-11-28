import { scatter } from './noise'
import type { PixelImage } from './pixels'

/**
 * Soft light, as the painters draw it.
 *
 * A wide gradient has only a few of the 256 levels of a channel, so a painter that cuts it to whole levels draws
 * contour lines. So a light is a picture that the painter makes at the size of its output:
 * - A painter of bytes dithers it. Each pixel goes to the level below or above its value, and the mean of a few
 *   pixels is the value. The grain is one level of the frame.
 * - A canvas in half floats needs no grain, because the frame is rounded once, at its end. The picture is in half
 *   floats too, and it is stretched, because it has no detail of its own.
 *
 * A light that adds is drawn with `screen`, and a light that takes ink or shade is drawn with `multiply`.
 */

/** How much light there is at each place of a picture, with both coordinates from -1 to 1. Over 1 it burns toward white. */
export type Field = (x: number, y: number) => number

export interface LightPicture {
    /** The same name is the same picture. */
    readonly key: string
    /** The samples of the light, row by row. */
    readonly width: number
    readonly height: number
    /** The light at each sample. For a sky, three channels of each row, from 0 to 255. */
    readonly field: Float32Array
    readonly sky?: boolean
    /** From 0 to 1. For a light that takes, how much of each channel it takes. */
    readonly color: readonly [number, number, number]
    readonly adds: boolean
    readonly gain: number
    /** One level of the frame, in levels of this picture, for a shade over a dark background. */
    readonly shade?: number
    /** It has detail, so it needs a pixel for each of the output. */
    readonly fine?: boolean
    /** Its detail is in a small area, so the painter scales it with care. */
    readonly smooth?: boolean
    /** The most pixels, for a frame of 1920 by 1080. */
    readonly room?: number
    /** It is over in a moment, so one picture serves all of its brightness and all of its sizes. Its size in the frame at rest. */
    readonly steady?: readonly [width: number, height: number]
    /** Grain for what a shade is drawn over. Only a painter of bytes needs it. */
    readonly grain?: boolean
    /** Its samples are its pixels. */
    readonly fixed?: boolean
}

// ── Grain ───────────────────────────────────────────────────────────────────

const TILE = 64
let tile: Float32Array | null = null

/** Thresholds with the fine grain of blue noise: random numbers with their low frequencies taken away, put back in order. */
export function grain(): Float32Array {
    if (tile) return tile
    const size = TILE * TILE
    let values = Float32Array.from({ length: size }, (_, i) => scatter(7, i, 0))
    const kernel = [0.06, 0.12, 0.2, 0.24, 0.2, 0.12, 0.06]
    const order = Uint16Array.from({ length: size }, (_, i) => i)
    for (let pass = 0; pass < 4; pass++) {
        const rows = new Float32Array(size), blurred = new Float32Array(size)
        for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) for (let k = 0; k < 7; k++) rows[y * TILE + x]! += kernel[k]! * values[y * TILE + ((x + k - 3 + TILE) % TILE)]!
        for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) for (let k = 0; k < 7; k++) blurred[y * TILE + x]! += kernel[k]! * rows[((y + k - 3 + TILE) % TILE) * TILE + x]!
        const sharp = values.map((value, i) => value - blurred[i]!)
        const sorted = [...order].sort((a, b) => sharp[a]! - sharp[b]! || a - b)
        values = new Float32Array(size)
        sorted.forEach((at, rank) => { values[at] = (rank + 0.5) / size })
    }
    return tile = values
}

// ── Memory ──────────────────────────────────────────────────────────────────

/**
 * Keeps the last things that were made, as long as they fit, for the next frame that asks for them. `frame` is the
 * number of the frame now, or null between frames. What this frame and the one before it use stays, also when it
 * does not fit: else each of them would be made again for each frame.
 */
export class Kept<T> {
    private readonly items = new Map<string, { value: T; size: number; frame: number }>()
    private total = 0
    constructor(private readonly room: number, private readonly sizeOf: (value: T) => number, private readonly frame: () => number | null) {}

    get(key: string, make: () => T): T {
        const known = this.items.get(key), now = this.frame()
        if (known) {
            // The map is in the order of the last use.
            this.items.delete(key)
            this.items.set(key, known)
            known.frame = now ?? -1
            return known.value
        }
        const value = make(), size = this.sizeOf(value)
        this.items.set(key, { value, size, frame: now ?? -1 })
        this.total += size
        for (const [name, old] of this.items) {
            if (this.total <= this.room || name === key || (now !== null && old.frame >= now - 1)) break
            this.items.delete(name)
            this.total -= old.size
        }
        return value
    }
}

// ── Pictures in bytes ───────────────────────────────────────────────────────

let painted = 0
const pictures = new Kept<PixelImage>(24_000_000, (made) => made.width * made.height, () => painted)

/** A painter begins a frame. */
export function beginPainting(): void {
    painted++
}

const SIZES = [48, 96, 160, 256, 384, 512, 640, 832, 1024, 1280, 1664, 2048, 2560, 3328, 4096]
/** Under this many pixels of the output, for a frame of 1920 by 1080, a light is small. */
const SMALL = 420

/**
 * The picture of a light for a painter of bytes. `wide` and `tall` are its size in pixels of the output, `scale` is
 * the pixels of the output in one of the frame, and `shown` is the part of its strength that the frame gives it.
 */
export function lightPixels(light: LightPicture, wide: number, tall: number, scale: number, shown: number): PixelImage {
    if (light.steady) [wide, tall] = [light.steady[0] * scale, light.steady[1] * scale]
    const longest = Math.max(wide, tall), small = longest < SMALL * scale, coarse = !small && !light.smooth && !light.fixed
    let columns = light.width, rows = light.height
    if (!light.fixed) {
        // A pixel of a wide soft picture is two of the output: no eye sees it, and it is four times less work.
        const want = longest * (small || light.fine ? 0.86 : 0.5), size = SIZES.find((n) => n >= want) ?? SIZES[SIZES.length - 1]!
        // A large picture has fewer pixels than it would like. Its light changes slowly.
        const room = (light.room ?? (light.sky ? 520_000 : light.fine ? 1_050_000 : 420_000)) * Math.min(2, Math.max(1, scale * scale))
        const fit = Math.sqrt(Math.min(1, room / (size * size * Math.min(wide / tall, tall / wide))))
        columns = Math.max(2, Math.round(size * fit * Math.min(1, wide / tall)))
        rows = Math.max(2, Math.round(size * fit * Math.min(1, tall / wide)))
    }
    // A light that fades in has a new picture each time the step doubles.
    const step = light.steady ? 2 : 2 ** Math.max(0, Math.min(6, Math.round(Math.log2(1 / Math.min(1, Math.max(shown, 0.004)))))) * (light.shade ?? 1)
    return pictures.get(`${light.key} ${columns} ${rows} ${light.sky ? 0 : step} ${coarse}`, () => (light.sky ? skyPixels(light, columns, rows) : light.grain ? grainPixels(light, columns, rows) : fieldPixels(light, columns, rows, step, coarse)))
}

/** The sample before each pixel of a line, and how far the pixel is on the way to the next. */
function taps(pixels: number, samples: number): { at: Int32Array; share: Float32Array } {
    const at = new Int32Array(pixels), share = new Float32Array(pixels)
    for (let i = 0; i < pixels; i++) {
        const place = Math.min(samples - 1, Math.max(0, (i + 0.5) / pixels * samples - 0.5)), low = Math.min(Math.max(0, samples - 2), Math.floor(place))
        at[i] = low
        share[i] = samples > 1 ? place - low : 0
    }
    return { at, share }
}

/**
 * `step` is one level of the frame, in levels of this picture: a light at half its strength has a step of 2. The
 * noise of the dither is as large as that step, so it still works after the frame makes the picture dim, and it goes
 * to nothing with the light, so the picture has no edge. A shade has the same noise in its three channels, so its
 * grain has no color.
 */
function fieldPixels(light: LightPicture, width: number, height: number, step: number, coarse: boolean): PixelImage {
    const noise = grain(), mask = TILE - 1, { field, adds, gain } = light, samples = light.width, gray = light.shade !== undefined
    const data = new Uint8ClampedArray(width * height * 4)
    const [cr, cg, cb] = light.color
    const across = taps(width, samples), down = taps(height, light.height), below = light.height > 1 ? samples : 0, beside = samples > 1 ? 1 : 0
    for (let j = 0, o = 0; j < height; j++) {
        const row = (j & mask) * TILE, lower = gray ? row : ((j + 29) & mask) * TILE, last = gray ? row : ((j + 43) & mask) * TILE, second = gray ? 0 : 13, third = gray ? 0 : 51
        const line = down.at[j]! * samples, v = down.share[j]!
        for (let i = 0; i < width; i++, o += 4) {
            const n = line + across.at[i]!, u = across.share[i]!
            const top = field[n]! + (field[n + beside]! - field[n]!) * u, low = field[n + below]! + (field[n + below + beside]! - field[n + below]!) * u
            const value = (top + (low - top) * v) * gain
            if (!(value > 0.0004)) continue
            // Over 1, a light burns toward white, as a lamp does in a photograph.
            const part = value < 1 ? 255 * value : 255, hot = adds && value > 1 ? 1 - 1 / value : 0
            const r = level((cr + (1 - cr) * hot) * part, noise[row + (i & mask)]! - 0.5, step)
            const g = level((cg + (1 - cg) * hot) * part, noise[lower + ((i + second) & mask)]! - 0.5, step)
            const b = level((cb + (1 - cb) * hot) * part, noise[last + ((i + third) & mask)]! - 0.5, step)
            // The least alpha that holds the color, so that a light on a clear picture is light and not a black square.
            const most = r > g ? (r > b ? r : b) : g > b ? g : b
            if (most === 0) continue
            const k = 255 / most
            data[o] = (adds ? r : most - r) * k
            data[o + 1] = (adds ? g : most - g) * k
            data[o + 2] = (adds ? b : most - b) * k
            data[o + 3] = most
        }
    }
    return { width, height, data, shared: true, ...(coarse ? { coarse: true as const } : {}) }
}

function level(value: number, threshold: number, step: number): number {
    // An eye sees a line of one level in the dark, and it does not see it in the light. So the light has less grain.
    const size = value * 0.004 / step
    let noise = threshold * 1.4 * step * (size < 0.2 ? 1 : size < 0.6 ? 1 - (size - 0.2) * 1.5 : 0.4)
    // The noise is never larger than the value, so the mean stays, and a value of 0 stays 0.
    if (noise > value) noise = value
    else if (noise < -value) noise = -value
    const out = (value + noise + 0.5) | 0
    return out > 255 ? 255 : out
}

/** From 0 to 2 levels of gray at random, where the light is. */
function grainPixels(light: LightPicture, width: number, height: number): PixelImage {
    const noise = grain(), mask = TILE - 1, data = new Uint8ClampedArray(width * height * 4), across = taps(width, light.width), down = taps(height, light.height)
    for (let j = 0, o = 0; j < height; j++) for (let i = 0; i < width; i++, o += 4) {
        // It comes in slower than the shade, so the sum of the two only gets darker.
        const share = Math.min(1, light.field[down.at[j]! * light.width + across.at[i]!]! * 3)
        const gray = Math.floor(noise[(j & mask) * TILE + (i & mask)]! * (1 + 1.6 * share))
        if (gray <= 0) continue
        data[o] = data[o + 1] = data[o + 2] = 255
        data[o + 3] = gray
    }
    return { width, height, data, shared: true, coarse: true }
}

function skyPixels(light: LightPicture, width: number, height: number): PixelImage {
    const noise = grain(), mask = TILE - 1, { field } = light
    const data = new Uint8ClampedArray(width * height * 4), down = taps(height, light.height)
    for (let j = 0, o = 0; j < height; j++) {
        const n = down.at[j]! * 3, v = down.share[j]!
        const [r, g, b] = [0, 1, 2].map((c) => field[n + c]! + (field[n + 3 + c]! - field[n + c]!) * v) as [number, number, number]
        for (let i = 0; i < width; i++, o += 4) {
            data[o] = r + (noise[(j & mask) * TILE + (i & mask)]! - 0.5) * 1.2
            data[o + 1] = g + (noise[((j + 29) & mask) * TILE + ((i + 13) & mask)]! - 0.5) * 1.2
            data[o + 2] = b + (noise[((j + 43) & mask) * TILE + ((i + 51) & mask)]! - 0.5) * 1.2
            data[o + 3] = 255
        }
    }
    return { width, height, data, shared: true, coarse: true }
}

// ── Pictures in half floats ─────────────────────────────────────────────────

const floats = new WeakMap<LightPicture, CanvasImageSource | null>()

/**
 * The samples of a light as a canvas in half floats, or null where the browser has none. A row of a sky is 2 pixels
 * wide. The painter stretches both: the values between the samples are exact.
 */
export function lightCanvas(light: LightPicture): CanvasImageSource | null {
    const known = floats.get(light)
    if (known !== undefined) return known
    const made = floatCanvas(light)
    floats.set(light, made)
    return made
}

function floatCanvas(light: LightPicture): CanvasImageSource | null {
    const Half = (globalThis as unknown as { Float16Array?: new (length: number) => Float32Array }).Float16Array
    if (!Half || typeof OffscreenCanvas === 'undefined') return null
    const width = light.sky ? 2 : light.width, height = light.height
    const context = new OffscreenCanvas(width, height).getContext('2d', { colorType: 'float16' } as CanvasRenderingContext2DSettings)
    if (!context || (context as unknown as { getContextAttributes(): { colorType?: string } }).getContextAttributes().colorType !== 'float16') return null
    const data = new Half(width * height * 4), { field, adds, gain } = light, [cr, cg, cb] = light.color
    if (light.sky) {
        for (let j = 0, o = 0; j < height; j++) for (let i = 0; i < width; i++, o += 4) {
            for (let c = 0; c < 3; c++) data[o + c] = field[j * 3 + c]! / 255
            data[o + 3] = 1
        }
    } else {
        for (let n = 0, o = 0; n < field.length; n++, o += 4) {
            const value = field[n]! * gain
            if (!(value > 0)) continue
            const part = value < 1 ? value : 1, hot = adds && value > 1 ? 1 - 1 / value : 0
            const r = (cr + (1 - cr) * hot) * part, g = (cg + (1 - cg) * hot) * part, b = (cb + (1 - cb) * hot) * part
            const most = Math.max(r, g, b)
            if (most <= 0) continue
            data[o] = (adds ? r : most - r) / most
            data[o + 1] = (adds ? g : most - g) / most
            data[o + 2] = (adds ? b : most - b) / most
            data[o + 3] = most
        }
    }
    const Data = ImageData as unknown as new (data: Float32Array, width: number, height: number, settings: { pixelFormat: string }) => ImageData
    context.putImageData(new Data(data, width, height, { pixelFormat: 'rgba-float16' }), 0, 0)
    return context.canvas
}
