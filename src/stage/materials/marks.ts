import { hash } from './noise'

/** One pass of a tool, such as a trowel or a felt: a wide stroke that bends. */
export interface Stroke {
    readonly x: number
    readonly y: number
    readonly dx: number
    readonly dy: number
    /** Half of its length and half of its width. */
    readonly long: number
    readonly wide: number
    /** How far it bends off its line, for each square of the way along it. */
    readonly bend: number
    readonly id: number
}

const BIN = 64

/** A grid over a surface, so that a texel looks only at the marks that are near. */
class Bins<T> {
    private readonly columns: number
    private readonly rows: number
    private readonly lists: T[][]
    private readonly none: readonly T[] = []
    constructor(private readonly width: number, private readonly height: number) {
        this.columns = Math.ceil(width / BIN) + 2
        this.rows = Math.ceil(height / BIN) + 2
        this.lists = Array.from({ length: this.columns * this.rows }, () => [])
    }
    add(item: T, x0: number, y0: number, x1: number, y1: number): void {
        const at = (value: number, size: number) => Math.floor((value + size / 2) / BIN) + 1
        for (let row = Math.max(0, at(y0, this.height)); row <= Math.min(this.rows - 1, at(y1, this.height)); row++) {
            for (let column = Math.max(0, at(x0, this.width)); column <= Math.min(this.columns - 1, at(x1, this.width)); column++) this.lists[row * this.columns + column]!.push(item)
        }
    }
    near(x: number, y: number): readonly T[] {
        const column = Math.floor((x + this.width / 2) / BIN) + 1, row = Math.floor((y + this.height / 2) / BIN) + 1
        return column < 0 || row < 0 || column >= this.columns || row >= this.rows ? this.none : this.lists[row * this.columns + column]!
    }
}

/** A direction that is near to level or near to plumb, as `lean` says: 0 is level, and 1 is any direction. */
function direction(a: number, b: number, lean: number): [number, number] {
    const x = 1, y = (a * 2 - 1) * lean * 1.6, flip = b < 0.5 ? -1 : 1, scale = flip / Math.sqrt(x * x + y * y)
    return [x * scale, y * scale]
}

export interface StrokePlan {
    readonly count: number
    readonly long: readonly [number, number]
    readonly wide: readonly [number, number]
    readonly lean: number
    readonly bend: number
}

/** The strokes of a tool over a surface, the oldest first. `near` gives the strokes that can be at a place. */
export function strokesOver(width: number, height: number, seed: number, plan: StrokePlan): (x: number, y: number) => readonly Stroke[] {
    const bins = new Bins<Stroke>(width, height)
    for (let id = 0; id < plan.count; id++) {
        const h = (k: number) => hash(id, k, seed + 1301)
        const [dx, dy] = direction(h(0), h(1), plan.lean)
        const long = (plan.long[0] + (plan.long[1] - plan.long[0]) * h(2)) / 2, wide = (plan.wide[0] + (plan.wide[1] - plan.wide[0]) * h(3)) / 2
        const stroke: Stroke = { x: (h(4) - 0.5) * (width + long), y: (h(5) - 0.5) * (height + wide * 2), dx, dy, long, wide, bend: (h(6) - 0.5) * plan.bend / (long * long), id }
        const reach = wide * 1.4 + Math.abs(stroke.bend) * long * long
        const ax = Math.abs(dx) * long + Math.abs(dy) * reach, ay = Math.abs(dy) * long + Math.abs(dx) * reach
        bins.add(stroke, stroke.x - ax, stroke.y - ay, stroke.x + ax, stroke.y + ay)
    }
    return (x, y) => bins.near(x, y)
}

interface Crack { x0: number; y0: number; x1: number; y1: number; w0: number; w1: number }

/**
 * Cracks over a surface: each one wanders, branches, and gets thin. The result is how near a place is to a crack,
 * as 0 for no crack and 1 for its middle.
 */
export function cracksOver(width: number, height: number, seed: number, count: number, wide: number): (x: number, y: number) => number {
    const bins = new Bins<Crack>(width, height)
    const walk = (x: number, y: number, dx: number, dy: number, steps: number, w: number, id: number, depth: number): void => {
        let turn = 0
        for (let k = 0; k < steps; k++) {
            const h = (n: number) => hash(id * 97 + k, n, seed + 1777)
            turn = turn * 0.6 + (h(0) - 0.5) * 0.75
            // A small angle of the crack to its own line, and to the line of the steps before.
            const nx = dx - dy * turn, ny = dy + dx * turn, s = 1 / Math.sqrt(nx * nx + ny * ny)
            const length = 5 + 13 * h(1), x1 = x + nx * s * length, y1 = y + ny * s * length
            const w0 = w * (1 - k / steps) * (0.65 + 0.7 * h(2)), w1 = w * (1 - (k + 1) / steps) * (0.65 + 0.7 * hash(id * 97 + k + 1, 2, seed + 1777))
            bins.add({ x0: x, y0: y, x1, y1, w0, w1 }, Math.min(x, x1) - 4, Math.min(y, y1) - 4, Math.max(x, x1) + 4, Math.max(y, y1) + 4)
            if (depth < 2 && h(3) < 0.055) {
                const side = h(4) < 0.5 ? -1 : 1, bx = dx - dy * side * (0.7 + h(5)), by = dy + dx * side * (0.7 + h(5)), b = 1 / Math.sqrt(bx * bx + by * by)
                walk(x1, y1, bx * b, by * b, Math.ceil((steps - k) * (0.25 + 0.45 * h(6))), w0 * 0.75, id * 31 + k + 7, depth + 1)
            }
            x = x1
            y = y1
            dx = dx * 0.8 + nx * s * 0.2
            dy = dy * 0.8 + ny * s * 0.2
        }
    }
    for (let id = 0; id < count; id++) {
        const h = (k: number) => hash(id, k, seed + 1651)
        const dx = h(0) - 0.5, dy = h(1) - 0.5, s = 1 / Math.sqrt(dx * dx + dy * dy + 1e-9)
        walk((h(2) - 0.5) * width, (h(3) - 0.5) * height, dx * s, dy * s, 12 + Math.floor(h(4) * 44), wide * (0.5 + 0.8 * h(5)), id + 1, 0)
    }
    return (x, y) => {
        let most = 0
        for (const c of bins.near(x, y)) {
            const ex = c.x1 - c.x0, ey = c.y1 - c.y0, px = x - c.x0, py = y - c.y0
            const t = Math.max(0, Math.min(1, (px * ex + py * ey) / (ex * ex + ey * ey)))
            // A crack that is thinner than a texel is faint, so that it does not break into dots.
            const own = c.w0 + (c.w1 - c.w0) * t, w = own > 0.8 ? own : 0.8, ox = px - ex * t, oy = py - ey * t, d2 = ox * ox + oy * oy
            if (d2 > w * w || own <= 0) continue
            const v = (1 - Math.sqrt(d2) / w) * (own > 0.8 ? 1 : own / 0.8)
            if (v > most) most = v
        }
        return most
    }
}
