import { matScale, transformPath, type Mat, type Path } from '../geometry'
import type { DrawOp } from '../display'
import type { BlendMode, Node, StageImage } from '../node'
import type { PixelImage } from '../pixels'
import { coverOf, shapeBounds, type Shape } from './mask'
import { blur } from './surface'

export interface Soft {
    readonly image: StageImage
    /** The place of the first texel of the picture, in the coordinates of the shape. */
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

const kept = new WeakMap<Shape, Map<string, Soft>>()

/**
 * A shape as a soft dark picture. A soft picture needs few texels: a fifth of the width of its edge. With `inside`, it
 * is the shade that the edge of a hole throws on its floor, from the side `(dx, dy)`.
 */
export function softShadow(shape: Shape, soft: number, inside?: { dx: number; dy: number }): Soft {
    let list = kept.get(shape)
    if (!list) kept.set(shape, list = new Map())
    const key = `${soft} ${inside?.dx ?? ''} ${inside?.dy ?? ''}`
    const found = list.get(key)
    if (found) return found
    const b = shapeBounds(shape) ?? { x: 0, y: 0, width: 1, height: 1 }
    const step = Math.max(0.5, soft / 5), room = inside ? 2 : soft * 2
    const x = b.x - room, y = b.y - room, width = Math.max(1, Math.ceil((b.width + room * 2) / step)), height = Math.max(1, Math.ceil((b.height + room * 2) / step))
    const pixels = new Shade(width, height, () => {
        const grid = { width, height, x: x + step / 2, y: y + step / 2, step }, n = width * height
        const cover = coverOf(inside ? moved(shape, inside.dx, inside.dy) : shape, grid), work = new Float32Array(n)
        const radius = soft * 0.5 / step
        // Three boxes are near to a Gaussian.
        for (let pass = 0; pass < 3; pass++) blur(cover, cover, width, height, radius, work)
        const own = inside ? coverOf(shape, grid) : null, data = new Uint8ClampedArray(n * 4)
        for (let i = 0; i < n; i++) data[i * 4 + 3] = 255 * (own ? own[i]! * (1 - cover[i]!) : cover[i]!)
        return data
    })
    const made: Soft = { image: Object.freeze({ src: '', width: width * step, height: height * step, pixels }), x, y }
    list.set(key, made)
    return made
}

const moved = (shape: Shape, dx: number, dy: number): Shape => {
    const move = (path: Path): Path => transformPath(path, [1, 0, 0, 1, dx, dy])
    return { fills: shape.fills.map(move), strokes: shape.strokes.map((stroke) => ({ ...stroke, path: move(stroke.path) })) }
}

/** Draw a soft shadow where a matrix puts its shape. A shape of no size has no shadow. */
export function pushShadow(ops: DrawOp[], node: Node, shade: Soft, m: Mat, alpha: number, blend: BlendMode, clips?: readonly Path[]): void {
    if (alpha <= 0.002 || matScale(m) < 1e-6) return
    ops.push({ kind: 'image', image: shade.image, matrix: [m[0], m[1], m[2], m[3], m[4] + m[0] * shade.x + m[2] * shade.y, m[5] + m[1] * shade.x + m[3] * shade.y], alpha, blend, node, ...(clips ? { clips } : {}) })
}
