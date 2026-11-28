import { pathBounds, transformPath, type Path } from '../geometry'
import type { StageImage } from '../node'
import type { PixelImage } from '../pixels'
import { coverage } from './mask'
import { blur } from './surface'

interface Soft {
    readonly image: StageImage
    /** The place of the first texel of the picture, in the coordinates of the path. */
    readonly x: number
    readonly y: number
}

class Shade implements PixelImage {
    private made: Uint8ClampedArray | null = null
    constructor(readonly width: number, readonly height: number, private readonly make: () => Uint8ClampedArray) {}
    get data(): Uint8ClampedArray {
        return this.made ??= this.make()
    }
    /** A shade is soft, so it has no smaller size: its half is itself. A painter reads it as a texture. */
    get half(): PixelImage {
        return this
    }
}

const kept = new WeakMap<Path & object, Map<string, Soft>>()

/**
 * The shape of a path as a soft dark picture. A soft picture needs few texels: a fifth of the width of its edge. With
 * `inside`, it is the shade that the edge of a hole throws on its floor, from the side `(dx, dy)`.
 */
export function softShadow(path: Path, soft: number, inside?: { dx: number; dy: number }): Soft {
    let list = kept.get(path as Path & object)
    if (!list) kept.set(path as Path & object, list = new Map())
    const key = `${soft} ${inside?.dx ?? ''} ${inside?.dy ?? ''}`
    const found = list.get(key)
    if (found) return found
    const b = pathBounds(path) ?? { x: 0, y: 0, width: 1, height: 1 }
    const step = Math.max(0.5, soft / 5), room = inside ? 2 : soft * 2
    const x = b.x - room, y = b.y - room, width = Math.max(1, Math.ceil((b.width + room * 2) / step)), height = Math.max(1, Math.ceil((b.height + room * 2) / step))
    const pixels = new Shade(width, height, () => {
        const grid = { width, height, x: x + step / 2, y: y + step / 2, step }, n = width * height
        const cover = coverage(inside ? transformPath(path, [1, 0, 0, 1, inside.dx, inside.dy]) : path, grid), work = new Float32Array(n)
        const radius = soft * 0.5 / step
        // Three boxes are near to a Gaussian.
        for (let pass = 0; pass < 3; pass++) blur(cover, cover, width, height, radius, work)
        const own = inside ? coverage(path, grid) : null, data = new Uint8ClampedArray(n * 4)
        for (let i = 0; i < n; i++) data[i * 4 + 3] = 255 * (own ? own[i]! * (1 - cover[i]!) : cover[i]!)
        return data
    })
    const made: Soft = { image: Object.freeze({ src: '', width: width * step, height: height * step, pixels }), x, y }
    list.set(key, made)
    return made
}
