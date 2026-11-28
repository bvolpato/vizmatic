import { polyPath, type Path, type Ring, type Vec } from './geometry'
import { Node, objectName } from './node'
import type { ColorInput } from './color'
import type { ShapeStyle } from './shapes'

/** The radius of a mark, as the third number of its point, is a share of `radius`. */
export type DotPoint = readonly [x: number, y: number, share?: number]

const KAPPA = 0.5522847498307936

/** A circle as one ring of four curves. */
export function dotRing(x: number, y: number, r: number): Ring {
    const k = KAPPA * r
    return { p: Float64Array.of(x + r, y, x + r, y + k, x + k, y + r, x, y + r, x - k, y + r, x - r, y + k, x - r, y, x - r, y - k, x - k, y - r, x, y - r, x + k, y - r, x + r, y - k, x + r, y), closed: true }
}

function list(name: string, what: string, example: string, value: unknown): void {
    if (!Array.isArray(value)) throw new Error(`${name}: the first argument is ${value === null ? 'null' : typeof value}. Give a list of ${what}, such as ${example}`)
}

function point(name: string, index: string, value: unknown): void {
    const at = value as DotPoint
    if (!Array.isArray(value) || value.length < 2 || !value.every((n) => Number.isFinite(n))) throw new Error(`${name}: ${index} is ${JSON.stringify(at) ?? String(at)}. Give a point [x, y] of finite numbers`)
}

function styled(node: Node, style: ShapeStyle, fill: ColorInput | null, stroke: ColorInput | null): Node {
    // Shapes that stand alone: a painter may paint them in parts.
    node.data['parts'] = true
    if (fill) node.fill(fill)
    if (stroke) node.stroke(stroke, style.width ?? 3)
    if (style.opacity !== undefined) node.opacity(style.opacity)
    if (style.glow) node.glow(style.glow)
    if (style.dash) node.dash(style.dash)
    if (style.z !== undefined) node.zIndex(style.z)
    return node
}

/**
 * Many points as one node: a thousand dots draw as one path. A third number makes a dot smaller or larger than
 * the rest, as in `[x, y, 0.5]`. Make it inside `dynamic` for dots that move. `dot` draws one point.
 */
export function dots(points: readonly DotPoint[], style: ShapeStyle & { radius?: number } = {}): Node {
    list('dots', 'points', '[[0, 0], [40, 10]]', points)
    const radius = style.radius ?? 4
    if (!(Number.isFinite(radius) && radius > 0)) throw new Error(`dots: radius is ${radius}. Give the radius of a dot in pixels, more than 0`)
    const path: Ring[] = points.map((at, index) => {
        point('dots', `point ${index}`, at)
        return dotRing(at[0], at[1], Math.max(0, radius * (at[2] ?? 1)))
    })
    return objectName(styled(new Node(path), style, style.fill === undefined ? (style.stroke ? null : 'ink') : style.fill, style.stroke ?? null), 'group of dots')
}

/** Many lines as one node. Each line is a list of two points or more. `line` and `polyline` draw one. */
export function segments(lines: readonly (readonly Vec[])[], style: ShapeStyle = {}): Node {
    list('segments', 'lines', '[[[0, 0], [40, 10]], [[0, 20], [40, 30]]]', lines)
    return objectName(styled(new Node(runs('segments', lines, false)), style, style.fill ?? null, style.stroke === undefined ? 'ink' : style.stroke), 'group of lines')
}

/** Many closed shapes as one node, such as the faces of a drawing in one color. `polygon` draws one. */
export function polygons(shapes: readonly (readonly Vec[])[], style: ShapeStyle = {}): Node {
    list('polygons', 'shapes', '[[[0, 0], [40, 0], [20, 30]]]', shapes)
    return objectName(styled(new Node(runs('polygons', shapes, true)), style, style.fill === undefined ? (style.stroke ? null : 'ink') : style.fill, style.stroke ?? null), 'group of shapes')
}

function runs(name: string, lines: readonly (readonly Vec[])[], closed: boolean): Path {
    return lines.flatMap((run, index) => {
        list(name, 'lists of points', '[[[0, 0], [40, 10]]]', run)
        run.forEach((at, k) => point(name, `point ${k} of item ${index}`, at))
        // All shapes go around in one direction. In one path, two that go around in opposite directions leave a hole where they overlap.
        return polyPath(closed && turns(run) < 0 ? [...run].reverse() : run, closed)
    })
}

/** More than 0 for a shape that goes around with the clock, and less than 0 for one that goes against it. */
const turns = (run: readonly Vec[]): number => run.reduce((sum, [x, y], i) => sum + x * run[(i + 1) % run.length]![1] - run[(i + 1) % run.length]![0] * y, 0)
