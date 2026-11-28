import type { PixelImage } from '../pixels'
import type { StageImage } from '../node'
import { develop, halveKept, lightNear, type FarLight, type Kept, type Layer, type NearLight, type Part, type Surface } from './surface'

/** A texture whose pixels are made when a painter first reads them. */
class Texture implements PixelImage {
    private made: Uint8ClampedArray | null = null
    private smaller: PixelImage | undefined
    constructor(readonly width: number, readonly height: number, private readonly make: () => Uint8ClampedArray, private readonly makeHalf?: (width: number, height: number) => PixelImage, readonly brief = false) {}
    get data(): Uint8ClampedArray {
        return this.made ??= this.make()
    }
    get half(): PixelImage | undefined {
        if (this.width < 2 || this.height < 2) return undefined
        const width = this.width >> 1, height = this.height >> 1
        return this.smaller ??= this.makeHalf?.(width, height) ?? new Texture(width, height, () => halve(this, width, height))
    }
}

/** Each texel is the mean of four, with the clear ones out of the color. */
function halve(from: PixelImage, width: number, height: number): Uint8ClampedArray {
    const out = new Uint8ClampedArray(width * height * 4), data = from.data, stride = from.width * 4
    for (let y = 0, o = 0; y < height; y++) {
        for (let x = 0, a = y * 2 * stride; x < width; x++, o += 4, a += 8) {
            const b = a + 4, c = a + stride, d = c + 4
            const wa = data[a + 3]!, wb = data[b + 3]!, wc = data[c + 3]!, wd = data[d + 3]!, sum = wa + wb + wc + wd
            if (sum === 0 || sum === 1020) {
                // All clear or all solid: the color stays also where it is clear, so that an edge has no fringe.
                for (let k = 0; k < 3; k++) out[o + k] = (data[a + k]! + data[b + k]! + data[c + k]! + data[d + k]!) / 4
            } else {
                for (let k = 0; k < 3; k++) out[o + k] = (data[a + k]! * wa + data[b + k]! * wb + data[c + k]! * wc + data[d + k]! * wd) / sum
            }
            out[o + 3] = sum / 4
        }
    }
    return out
}

/** Make a texture one time for each key, as long as a film has it. A film is built more than once, and its texture is the same. */
const shared = new Map<string, WeakRef<object>>()
export function once<T extends object>(key: string, make: () => T): T {
    const found = shared.get(key)?.deref() as T | undefined
    if (found) return found
    const made = make()
    shared.set(key, new WeakRef(made))
    // Keys of textures that are gone do not stay.
    if (shared.size % 256 === 0) for (const [old, ref] of shared) if (!ref.deref()) shared.delete(old)
    return made
}

const images = new WeakMap<PixelImage, StageImage>()

/** The picture of a piece as a node shows it. One texture has one, so that a frame with no change is the same frame. */
export function imageOf(pixels: PixelImage, part: Part): StageImage {
    let found = images.get(pixels)
    if (!found) images.set(pixels, found = Object.freeze({ src: '', width: part.width, height: part.height, pixels }))
    return found
}

/** A part of a material: how it looks under the light from far, and under a lamp. */
export class Piece {
    readonly still: PixelImage
    private readonly kept: Kept[] = []
    private last: { key: string; pixels: PixelImage } | null = null

    constructor(readonly surface: Surface, readonly far: FarLight, readonly part: Part, readonly scale: number, readonly layers: readonly Layer[] = []) {
        this.still = new Texture(Math.round(part.width * scale), Math.round(part.height * scale), () => this.kept[0]?.lit ?? develop(surface, far, part, scale, layers).pixels)
    }

    private keptAt(level: number): Kept {
        for (let k = this.kept.length; k <= level; k++) {
            this.kept.push(k === 0 ? develop(this.surface, this.far, this.part, this.scale, this.layers, true).kept! : halveKept(this.kept[k - 1]!))
        }
        return this.kept[level]!
    }

    /** The picture with a lamp. Two frames with the lamp at one place have one picture. */
    under(lamp: NearLight | null): PixelImage {
        if (!lamp) return this.still
        const key = [lamp.x, lamp.y, lamp.z, lamp.reach, lamp.strength, ...lamp.color].join(' ')
        if (this.last?.key === key) return this.last.pixels
        const at = (level: number, width: number, height: number): PixelImage => new Texture(width, height,
            () => lightNear(this.keptAt(level), this.surface, lamp, this.part.x, this.part.y, 2 ** level / this.scale),
            (w, h) => at(level + 1, w, h), true)
        const pixels = at(0, this.still.width, this.still.height)
        this.last = { key, pixels }
        return pixels
    }
}

/** The size of a texture that is `level` times halved. */
function levelOf(pixels: PixelImage, level: number): PixelImage {
    let out = pixels
    for (let k = 0; k < level; k++) out = out.half ?? out
    return out
}

/** A picture and its place. */
export interface Placed {
    readonly pixels: PixelImage
    readonly part: Part
    readonly alpha: number
}

/**
 * A piece that is cut out of a picture, with the pictures that lie on it: a brick of a wall, with its paint. All parts
 * are on one lattice, so each texel is the texel of the picture, and the piece has no seam with it. `mask` gives the
 * alpha of the cut.
 */
export function cutOut(from: Placed, part: Part, scale: number, mask: Layer, over: readonly Placed[]): PixelImage {
    const at = (level: number, width: number, height: number): PixelImage => new Texture(width, height, () => {
        const step = 2 ** level / scale, data = new Uint8ClampedArray(width * height * 4), alpha = new Float32Array(width * height)
        mask.apply(null as never, { width, height, x: part.x + step / 2, y: part.y + step / 2, step }, alpha)
        const shown = new Uint8Array(width * height)
        for (const [index, layer] of [from, ...over].entries()) {
            const source = levelOf(layer.pixels, level), dx = Math.round((part.x - layer.part.x) / step), dy = Math.round((part.y - layer.part.y) / step), list = source.data
            for (let y = Math.max(0, -dy); y < Math.min(height, source.height - dy); y++) {
                for (let x = Math.max(0, -dx); x < Math.min(width, source.width - dx); x++) {
                    const o = (y * width + x) * 4, s = ((y + dy) * source.width + x + dx) * 4
                    const a = index === 0 ? 1 : list[s + 3]! / 255 * layer.alpha
                    if (index === 0) shown[y * width + x] = 1
                    if (a === 0) continue
                    for (let c = 0; c < 3; c++) data[o + c] = data[o + c]! + (list[s + c]! - data[o + c]!) * a
                }
            }
        }
        for (let i = 0; i < alpha.length; i++) data[i * 4 + 3] = alpha[i]! * shown[i]! * 255
        return data
    }, (w, h) => at(level + 1, w, h), from.pixels.brief ?? false)
    return at(0, Math.round(part.width * scale), Math.round(part.height * scale))
}

/**
 * A part of a surface on the lattice of its texels, so that two parts of one surface have the same texels where
 * they meet. Its size in texels is a multiple of 16, so that its smaller sizes have whole texels.
 */
export function partOn(surface: { width: number; height: number }, scale: number, left: number, top: number, right: number, bottom: number): Part {
    const step = 16 / scale, ox = -surface.width / 2, oy = -surface.height / 2
    const x0 = Math.floor((left - ox) / step + 1e-6), y0 = Math.floor((top - oy) / step + 1e-6)
    const x1 = Math.max(x0 + 1, Math.ceil((right - ox) / step - 1e-6)), y1 = Math.max(y0 + 1, Math.ceil((bottom - oy) / step - 1e-6))
    return { x: ox + x0 * step, y: oy + y0 * step, width: (x1 - x0) * step, height: (y1 - y0) * step }
}
