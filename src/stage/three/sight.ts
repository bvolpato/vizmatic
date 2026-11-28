import { isGradient, type Paint, type Rgba } from '../color'
import type { PathOp } from '../display'
import { polyPath, ringLength, trimRing, type Bounds, type Path, type Ring, type Vec } from '../geometry'
import type { Vec3 } from './index'

/** How far from the middle of the stage a point can be, in pixels. A shape that goes past this is cut there. */
const FAR = 20000
/** A curve that is this much nearer at one place than at another one is drawn in pieces. */
const RATIO = 1.2
/** How often a curve can be cut in two. */
const DEEP = 12
/** The most dashes of one line. */
const MOST_DASHES = 4000

/** Four points of a curve. Each point has three numbers, x and y times w, and w. */
interface Piece {
    readonly q: readonly number[]
    readonly line: boolean
}

/** How far inside of one side of the view a point is, from its three numbers. */
type Side = (x: number, y: number, w: number) => number

/**
 * A flat drawing in a 3D scene, as the camera sees it. The columns are what one step along x, one step along y, and the
 * origin of the drawing are: x and y in the frame times w, and w. `near` is the least w that the camera sees.
 */
export class Sight {
    private readonly sides: readonly Side[]
    /** True when the last path was cut, because a part of it is behind the camera or far from the frame. */
    cut = false

    constructor(private readonly x: Vec3, private readonly y: Vec3, private readonly o: Vec3, readonly near: number) {
        this.sides = [
            (_x, _y, w) => w - near,
            (x, _y, w) => FAR * w - x, (x, _y, w) => FAR * w + x,
            (_x, y, w) => FAR * w - y, (_x, y, w) => FAR * w + y,
        ]
    }

    w(x: number, y: number): number {
        return this.x[2] * x + this.y[2] * y + this.o[2]
    }

    /** The place of a point of the drawing in the frame, or null behind the camera. */
    point(x: number, y: number): Vec | null {
        const w = this.w(x, y)
        return w > this.near ? [(this.x[0] * x + this.y[0] * y + this.o[0]) / w, (this.x[1] * x + this.y[1] * y + this.o[1]) / w] : null
    }

    /** w in the middle of the part of a box that is in front of the camera. Null when no part of it is. */
    middle(box: Bounds): number | null {
        const w = this.w(box.x + box.width / 2, box.y + box.height / 2)
        const reach = (Math.abs(this.x[2]) * box.width + Math.abs(this.y[2]) * box.height) / 2
        if (w + reach <= this.near) return null
        return w - reach > this.near ? w : (this.near + w + reach) / 2
    }

    /**
     * How far from right a line in this box is, as a part of its width, when it has the same width everywhere and in each
     * direction. `zoom` is the pixels of the frame in one of the drawing, for a drawing that looks at the camera where w is 1.
     */
    bend(box: Bounds, zoom: number): number {
        const cx = box.x + box.width / 2, cy = box.y + box.height / 2, w = this.w(cx, cy)
        const reach = (Math.abs(this.x[2]) * box.width + Math.abs(this.y[2]) * box.height) / 2
        if (w - reach <= this.near) return Infinity
        const across = (i: 0 | 1, step: Vec3) => (step[i] - (this.x[i] * cx + this.y[i] * cy + this.o[i]) / w * step[2]) / zoom
        const a = across(0, this.x), b = across(0, this.y), c = across(1, this.x), d = across(1, this.y)
        const even = Math.hypot(a + d, c - b) / 2, odd = Math.hypot(a - d, c + b) / 2
        return Math.max(Math.abs(even + odd - 1), Math.abs(Math.abs(even - odd) - 1), (w + reach) / (w - reach) - 1)
    }

    /** The part of a path that the camera sees. An area stays closed where it is cut, and a line does not. */
    path(path: Path, area: boolean): Path {
        this.cut = false
        const out: Ring[] = []
        for (const ring of path) this.ring(ring, area, out)
        return out
    }

    private ring(ring: Ring, area: boolean, out: Ring[]): void {
        const { p } = ring, { x: ax, y: ay, o, near } = this
        const seen = new Float64Array(p.length)
        let least = Infinity, most = -Infinity, inside = true
        for (let i = 0; i < p.length; i += 2) {
            const x = p[i]!, y = p[i + 1]!, w = ax[2] * x + ay[2] * y + o[2]
            if (w < least) least = w
            if (w > most) most = w
            const px = seen[i] = (ax[0] * x + ay[0] * y + o[0]) / w, py = seen[i + 1] = (ax[1] * x + ay[1] * y + o[1]) / w
            if (!(w > near && px < FAR && px > -FAR && py < FAR && py > -FAR)) inside = false
        }
        if (inside && (ring.straight || most < least * RATIO)) {
            out.push(ring.straight ? { p: seen, closed: ring.closed, straight: true } : { p: seen, closed: ring.closed })
            return
        }
        const pieces = this.pieces(ring)
        if (inside) {
            out.push(drawn(pieces, ring.closed))
            return
        }
        this.cut = true
        if (most <= near || pieces.length === 0) return
        let runs: (readonly Piece[])[] = [area || ring.closed ? loop(pieces) : pieces]
        for (const side of this.sides) {
            runs = runs.flatMap((run) => inFront(run, side))
            // The edge of an area goes along the side that cuts it, from where it leaves to where it comes back.
            if (area && runs.length > 0) runs = [loop(runs.reduce((all, run) => [...all, straight(end(all), start(run)), ...run]))]
        }
        for (const run of runs) out.push(drawn(run, area || (ring.closed && same(start(run), end(run)))))
    }

    /** The curves of a ring. */
    private pieces(ring: Ring): Piece[] {
        const { p } = ring, { x: ax, y: ay, o } = this, list: Piece[] = []
        const at = (i: number): [number, number, number] => {
            const x = p[i]!, y = p[i + 1]!
            return [ax[0] * x + ay[0] * y + o[0], ax[1] * x + ay[1] * y + o[1], ax[2] * x + ay[2] * y + o[2]]
        }
        for (let i = 0; i + 7 < p.length; i += 6) {
            const thirds = (k: number) => Math.abs(p[i + 2 + k]! - p[i + k]! - (p[i + 6 + k]! - p[i + k]!) / 3) + Math.abs(p[i + 4 + k]! - p[i + k]! - (p[i + 6 + k]! - p[i + k]!) * 2 / 3)
            list.push({ q: [...at(i), ...at(i + 2), ...at(i + 4), ...at(i + 6)], line: ring.straight === true || thirds(0) + thirds(1) < 1e-6 })
        }
        return list
    }

    /** A fill or a stroke of a mark in a box as the camera sees it. A gradient keeps its colors at their places on the drawing. */
    paint(value: Paint | null, color: (value: Rgba) => Rgba, box: Bounds): Paint | null {
        if (!value) return null
        if (!isGradient(value)) return color(value as Rgba)
        const stops = value.stops.map(([at, stop]) => [at, color(stop)] as const)
        if (value.type === 'linear') return this.linear(value.from, value.to, stops, box)
        if (value.type !== 'radial') return { ...value, stops }
        // The way that goes most away from the camera, and the way across it.
        const [cx, cy] = value.center, r = value.radius, steep = Math.hypot(this.x[2], this.y[2])
        const ax = steep > 1e-12 ? this.x[2] / steep : 0, ay = steep > 1e-12 ? this.y[2] / steep : 1
        const center = this.point(cx, cy), side = this.point(cx - ay * r, cy + ax * r), far = this.point(cx + ax * r, cy + ay * r)
        // What the camera sees of a light that is behind it is on one side of its middle. It changes on the way from there.
        if (!center || !side || !far) return this.linear([cx, cy], [cx + ax * r, cy + ay * r], stops, box)
        // A circle that is seen from the side is an ellipse, and a gradient is round. The mean of its two sides is near enough.
        return { ...value, center, radius: (Math.hypot(side[0] - center[0], side[1] - center[1]) + Math.hypot(far[0] - center[0], far[1] - center[1])) / 2, stops }
    }

    private linear(start: Vec, stop: Vec, stops: readonly (readonly [number, Rgba])[], box: Bounds): Paint {
        // The way of the colors goes through the middle of what the camera sees of the mark. There the colors are right.
        const way: Vec = [stop[0] - start[0], stop[1] - start[1]], long = way[0] ** 2 + way[1] ** 2 || 1
        const steep = this.x[2] ** 2 + this.y[2] ** 2, cx = box.x + box.width / 2, cy = box.y + box.height / 2
        const nearer = steep > 0 ? ((this.middle(box) ?? this.near) - this.w(cx, cy)) / steep : 0, mx = cx + this.x[2] * nearer, my = cy + this.y[2] * nearer
        const along = ((mx - start[0]) * way[0] + (my - start[1]) * way[1]) / long, dx = mx - start[0] - way[0] * along, dy = my - start[1] - way[1] * along
        const from: Vec = [start[0] + dx, start[1] + dy], to: Vec = [stop[0] + dx, stop[1] + dy]
        /** The end of the way, so that the line of one color is across it in the frame, as it is on the drawing. */
        const across = (a: Vec, b: Vec): Vec => {
            const w = this.w(mx, my), step = (i: 0 | 1) => {
                const there = this.x[i] * mx + this.y[i] * my + this.o[i]
                return this.y[i] * way[0] - this.x[i] * way[1] - there / w * (this.y[2] * way[0] - this.x[2] * way[1])
            }
            const x = -step(1), y = step(0), size = x * x + y * y, far = size > 0 ? ((b[0] - a[0]) * x + (b[1] - a[1]) * y) / size : 0
            return Math.abs(far) * Math.sqrt(size) > 1e-6 ? [a[0] + x * far, a[1] + y * far] : b
        }
        const w0 = this.w(from[0], from[1]), w1 = this.w(to[0], to[1]), most = Math.max(w0, w1)
        const place = (u: number): Vec => this.point(from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u) ?? [0, 0]
        if (Math.abs(w1 - w0) < 1e-9 * Math.abs(most) && most > this.near) return { type: 'linear', from: place(0), to: across(place(0), place(1)), stops }
        if (most <= this.near) return stops[w1 > w0 ? stops.length - 1 : 0]![1]
        // The part of it that is in front of the camera, and not so near that its other colors have no room.
        const least = Math.max(this.near * 1.001, most / 50), meets = (least - w0) / (w1 - w0)
        const a = w0 < least ? meets : 0, b = w1 < least ? meets : 1
        if (!(b > a)) return colorAt(stops, a)
        // A step that is far is shorter in the frame, so the colors between the stops need places of their own.
        const wa = w0 + (w1 - w0) * a, wb = w0 + (w1 - w0) * b, count = Math.max(wa, wb) > Math.min(wa, wb) * 1.02 ? 8 : 1
        const steps = Array.from({ length: count + 1 }, (_, i) => a + (b - a) * i / count).filter((u) => !stops.some(([at]) => at === u))
        const all = [...stops.filter(([u]) => u >= a && u <= b), ...steps.map((u) => [u, colorAt(stops, u)] as const)].sort((m, n) => m[0] - n[0])
        return { type: 'linear', from: place(a), to: across(place(a), place(b)), stops: all.map(([u, stop]) => [Math.max(0, Math.min(1, (u - a) * wb / ((b - u) * wa + (u - a) * wb))), stop] as const) }
    }
}

/** The color of a gradient at a place, as the painters mix it. */
function colorAt(stops: readonly (readonly [number, Rgba])[], u: number): Rgba {
    const next = stops.findIndex(([at]) => at > u)
    if (next <= 0) return stops[next === 0 ? 0 : stops.length - 1]![1]
    const [a, low] = stops[next - 1]!, [b, high] = stops[next]!
    return between(low, high, (u - a) / (b - a)) as unknown as Rgba
}

const start = (run: readonly Piece[]): readonly number[] => run[0]!.q.slice(0, 3)
const end = (run: readonly Piece[]): readonly number[] => run[run.length - 1]!.q.slice(9)
const same = (a: readonly number[], b: readonly number[]): boolean => a[0] === b[0] && a[1] === b[1] && a[2] === b[2]
const between = (a: readonly number[], b: readonly number[], t: number): number[] => a.map((value, i) => value + (b[i]! - value) * t)

const straight = (a: readonly number[], b: readonly number[]): Piece => ({ q: [...a, ...between(a, b, 1 / 3), ...between(a, b, 2 / 3), ...b], line: true })

function halves({ q, line }: Piece): [Piece, Piece] {
    const at = (i: number) => q.slice(i * 3, i * 3 + 3)
    const a = between(at(0), at(1), 0.5), m = between(at(1), at(2), 0.5), c = between(at(2), at(3), 0.5)
    const left = between(a, m, 0.5), right = between(m, c, 0.5), middle = between(left, right, 0.5)
    return [{ q: [...at(0), ...a, ...left, ...middle], line }, { q: [...middle, ...right, ...c, ...at(3)], line }]
}

/** A run that ends where it starts. */
const loop = (run: readonly Piece[]): readonly Piece[] => (same(start(run), end(run)) ? run : [...run, straight(end(run), start(run))])

/** The parts of a run that are inside of a side. */
function inFront(run: readonly Piece[], side: Side): Piece[][] {
    const runs: Piece[][] = []
    const keep = (piece: Piece): void => {
        const last = runs[runs.length - 1]
        if (last && same(end(last), start([piece]))) last.push(piece)
        else runs.push([piece])
    }
    const visit = (piece: Piece, depth: number): void => {
        const { q } = piece, d = [0, 3, 6, 9].map((i) => side(q[i]!, q[i + 1]!, q[i + 2]!))
        if (d.every((value) => value > 0)) return keep(piece)
        if (d.every((value) => value <= 0)) return
        if (!piece.line && depth > 0) {
            for (const half of halves(piece)) visit(half, depth - 1)
            return
        }
        const first = d[0]!, last = d[3]!
        if (first <= 0 && last <= 0) return
        const a = start([piece]), b = end([piece]), meets = between(a, b, first / (first - last))
        keep(straight(first > 0 ? a : meets, last > 0 ? b : meets))
    }
    for (const piece of run) visit(piece, DEEP)
    // A loop goes on past its start.
    if (runs.length > 1 && same(start(runs[0]!), end(runs[runs.length - 1]!))) runs[0] = [...runs.pop()!, ...runs[0]!]
    return runs
}

/** A run of curves in the frame. */
function drawn(run: readonly Piece[], closed: boolean): Ring {
    const first = run[0]!.q, out: number[] = [first[0]! / first[2]!, first[1]! / first[2]!]
    const visit = (piece: Piece, depth: number): void => {
        const { q } = piece, w = [q[2]!, q[5]!, q[8]!, q[11]!]
        if (!piece.line && depth > 0 && Math.max(...w) > Math.min(...w) * RATIO) {
            for (const half of halves(piece)) visit(half, depth - 1)
            return
        }
        for (let i = 3; i < 12; i += 3) out.push(q[i]! / q[i + 2]!, q[i + 1]! / q[i + 2]!)
    }
    for (const piece of run) visit(piece, DEEP)
    return { p: Float64Array.from(out), closed, ...(run.every((piece) => piece.line) ? { straight: true } : {}) }
}

/** The least turn of a line that is a corner. A curve turns less than this from one of its pieces to the next. */
const CORNER = 0.35
const ARC = Math.PI / 12

/** The shape of a line: what a pen of this width leaves on the drawing. `zoom` is the most pixels of the frame in one of the drawing. */
export function penShape(path: Path, pen: { width: number; cap: PathOp['cap']; join: PathOp['join'] }, zoom: number): Path {
    const half = pen.width / 2, out: Ring[] = []
    for (const ring of path) {
        const points = flat(ring, zoom), n = points.length
        if (n === 1) {
            if (pen.cap === 'round') out.push(polygon(arc(points[0]!, half, 0, Math.PI * 2)))
            continue
        }
        const back = [...points].reverse()
        if (ring.closed && n > 2) out.push(polygon(sideOf(points, half, pen.join, true)), polygon(sideOf(back, half, pen.join, true)))
        else out.push(polygon([...sideOf(points, half, pen.join, false), ...capOf(points, half, pen.cap), ...sideOf(back, half, pen.join, false), ...capOf(back, half, pen.cap)]))
    }
    return out
}

/** The points of a ring with straight lines between them. A closed ring does not name its first point again. */
function flat(ring: Ring, zoom: number): Vec[] {
    const { p } = ring, points: Vec[] = [[p[0]!, p[1]!]]
    const add = (x: number, y: number): void => {
        const [lx, ly] = points[points.length - 1]!
        if (Math.hypot(x - lx, y - ly) > 1e-6) points.push([x, y])
    }
    for (let i = 0; i + 7 < p.length; i += 6) {
        const bent = ring.straight ? 0 : Math.max(Math.hypot(p[i]! - 2 * p[i + 2]! + p[i + 4]!, p[i + 1]! - 2 * p[i + 3]! + p[i + 5]!), Math.hypot(p[i + 2]! - 2 * p[i + 4]! + p[i + 6]!, p[i + 3]! - 2 * p[i + 5]! + p[i + 7]!))
        const count = Math.max(1, Math.min(48, Math.ceil(Math.sqrt(6 * bent * zoom))))
        for (let k = 1; k <= count; k++) {
            const t = k / count, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t
            add(a * p[i]! + b * p[i + 2]! + c * p[i + 4]! + d * p[i + 6]!, a * p[i + 1]! + b * p[i + 3]! + c * p[i + 5]! + d * p[i + 7]!)
        }
    }
    const [fx, fy] = points[0]!, [lx, ly] = points[points.length - 1]!
    if (ring.closed && points.length > 1 && Math.hypot(fx - lx, fy - ly) < 1e-6) points.pop()
    return points
}

/** The points to the left of a line, at half its width from it. */
function sideOf(points: readonly Vec[], half: number, join: PathOp['join'], closed: boolean): Vec[] {
    const n = points.length, count = closed ? n : n - 1, out: Vec[] = []
    const angle = (i: number): number => {
        const a = points[i % n]!, b = points[(i + 1) % n]!
        return Math.atan2(b[1] - a[1], b[0] - a[0])
    }
    const at = (v: Vec, way: number, far = half): Vec => [v[0] + Math.sin(way) * far, v[1] - Math.cos(way) * far]
    for (let i = 0; i < count; i++) {
        const way = angle(i)
        out.push(at(points[i]!, way))
        const v = points[(i + 1) % n]!
        out.push(at(v, way))
        if (!closed && i === count - 1) break
        const turn = near(angle(i + 1) - way)
        // On the inner side of a corner, the two edges cross. The corner itself keeps them one shape.
        if (turn < 0) out.push(v)
        else if (turn > CORNER && join === 'round') out.push(...arc(v, half, way - Math.PI / 2, way - Math.PI / 2 + turn))
        // A miter has a limit, as it has in an SVG.
        else if (turn > CORNER && join === 'miter' && Math.cos(turn / 2) > 1 / 4) out.push(at(v, way + turn / 2, half / Math.cos(turn / 2)))
    }
    return out
}

/** The end of a line. */
function capOf(points: readonly Vec[], half: number, cap: PathOp['cap']): Vec[] {
    const b = points[points.length - 1]!, a = points[points.length - 2]!, way = Math.atan2(b[1] - a[1], b[0] - a[0])
    if (cap === 'round') return arc(b, half, way - Math.PI / 2, way + Math.PI / 2)
    if (cap === 'butt') return []
    const x = Math.cos(way) * half, y = Math.sin(way) * half
    return [[b[0] + y + x, b[1] - x + y], [b[0] - y + x, b[1] + x + y]]
}

function arc([x, y]: Vec, radius: number, from: number, to: number): Vec[] {
    const count = Math.max(1, Math.ceil((to - from) / ARC))
    return Array.from({ length: count + 1 }, (_, i) => [x + Math.cos(from + (to - from) * i / count) * radius, y + Math.sin(from + (to - from) * i / count) * radius] as const)
}

const polygon = (points: readonly Vec[]): Ring => polyPath(points, true)[0]!
/** An angle from -π to π. */
const near = (angle: number): number => angle - Math.round(angle / (Math.PI * 2)) * Math.PI * 2

/** The dashes of a line, as lines. On a plane in a scene, a dash that is far is shorter. */
export function dashed(path: Path, pattern: readonly number[], offset: number): Path {
    const total = pattern.reduce((sum, value) => sum + value, 0)
    // As in an SVG, an odd list repeats with its gaps and its dashes changed over.
    const list = pattern.length % 2 === 1 ? [...pattern, ...pattern] : pattern, period = list.reduce((sum, value) => sum + value, 0)
    if (!(total > 0)) return path
    const out: Ring[] = []
    for (const ring of path) {
        const length = ringLength(ring)
        if (length / period * list.length / 2 > MOST_DASHES) { out.push(ring); continue }
        for (let from = -(((offset % period) + period) % period); from < length; from += period) {
            let at = from
            for (let i = 0; i < list.length; at += list[i]! + list[i + 1]!, i += 2) {
                // A dash of no length is a dot, where the cap is round.
                const dash = trimRing(ring, at / length, (at + Math.max(list[i]!, 0.01)) / length)
                if (dash) out.push({ ...dash, closed: false })
            }
        }
    }
    return out
}
