/**
 * A flat picture in a 3D scene: a poster on a wall, a page that turns, a card that flies. The content is any drawing
 * of the stage, and it keeps its own timeline. Each mark of it goes through the perspective of the camera.
 */
import { buildOps, flatOps, type PathOp } from '../display'
import { isGradient, type Paint, type Rgba } from '../color'
import { warpPath, type Bounds, type Mat, type Path, type Vec } from '../geometry'
import { oneNode } from '../layout'
import type { Node } from '../node'
import { Object3D, type Vec3, type View3D } from './index'

type Moving<T> = T | (() => T)
const now = <T>(value: Moving<T>): T => (typeof value === 'function' ? (value as () => T)() : value)

export interface Panel3DOptions {
    /** The place of the middle of the content, in units of the scene. Defaults to the middle of the scene. */
    at?: Moving<Vec3>
    /** The direction that the front of the panel looks to. Defaults to [0, -1, 0], a wall. A floor is [0, 0, 1]. */
    facing?: Moving<Vec3>
    /** The direction of the top of the content. Defaults to [0, 0, 1], or to [0, 1, 0] for a floor or a ceiling. */
    up?: Moving<Vec3>
    /** The width of the content in units of the scene. Defaults to 1 unit for 100 pixels. */
    width?: number
    /** The drawing on the other side. Without it, the other side shows the content from behind. */
    back?: Node
    /** Leave the panel out when its back is toward the camera. */
    cull?: boolean
    /** Take the light of the scene, as a surface does. Off by default: the content keeps its colors. */
    lit?: boolean
    /** Move the panel toward the camera in the order of the scene, in units. A large floor needs a negative one. */
    bias?: number
}

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const length = (v: Vec3) => Math.hypot(v[0], v[1], v[2])
const unit = (v: Vec3): Vec3 => { const l = length(v); return [v[0] / l, v[1] / l, v[2] / l] }

function direction(what: string, v: Vec3): Vec3 {
    if (!Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite) || length(v) < 1e-9) throw new Error(`panel3d: ${what} is ${JSON.stringify(v)}. Give a direction with three numbers, such as [0, -1, 0]`)
    return unit(v)
}

/** The axes of a panel: the way to the right of the content, the way to its top, and the way that it looks to. */
function axesOf(facing: Vec3, up: Vec3 | undefined): { right: Vec3; top: Vec3; front: Vec3 } {
    const front = direction('facing', facing)
    const flat = Math.abs(front[2]) > 0.999
    const wanted = direction('up', up ?? (flat ? [0, 1, 0] : [0, 0, 1]))
    const right = cross(wanted, front)
    if (length(right) < 1e-6) throw new Error(`panel3d: up is ${JSON.stringify(up)}, which is the direction that the panel looks to. Give another one, such as ${flat ? '[0, 1, 0]' : '[0, 0, 1]'}`)
    const side = unit(right)
    return { right: side, top: cross(front, side), front }
}

const NO_CAMERA = { x: 0, y: 0, zoom: 1, rotation: 0 }
/** Points between two points of a curve, so that a curve stays smooth in perspective. */
const PIECES = 3

export class Panel3D extends Object3D {
    readonly content: Node
    readonly backContent: Node | null
    private readonly options: Panel3DOptions
    /** The boxes of the two sides as they were made. A side that changes during the film keeps its place. */
    private readonly boxes: readonly [Bounds, Bounds | null]

    constructor(content: Node, options: Panel3DOptions = {}) {
        super()
        this.content = oneNode('panel3d', content, 'the content')
        this.backContent = options.back ? oneNode('panel3d', options.back, 'the option back') : null
        this.options = options
        if (options.width !== undefined && !(Number.isFinite(options.width) && options.width > 0)) throw new Error(`panel3d: width is ${String(options.width)}. Give a number of units over 0`)
        this.boxes = [boxOfSide(this.content, 'the content'), this.backContent && boxOfSide(this.backContent, 'the option back')]
        // Both sides are on the timeline as parts of the panel, and the panel draws them.
        this.paintsChildren = true
        this.add(this.content)
        if (this.backContent) this.add(this.backContent)
    }

    /** The content has no place on the stage: the scene gives the panel its place. */
    protected override boundsFrom(_parent: Mat): Bounds | null {
        return null
    }

    emit(view: View3D): void {
        const alpha = this.objectAlpha(view)
        if (alpha <= 0.002) return
        const at = now(this.options.at ?? ([0, 0, 0] as Vec3))
        const { right, top, front } = axesOf(now(this.options.facing ?? ([0, -1, 0] as Vec3)), this.options.up === undefined ? undefined : now(this.options.up))
        // The front looks at the camera when the way to the camera goes with it.
        const eye: Vec3 = view.perspective
            ? [view.fx + view.dx * view.distance - at[0], view.fy + view.dy * view.distance - at[1], view.fz + view.dz * view.distance - at[2]]
            : [view.dx, view.dy, view.dz]
        const facesCamera = front[0] * eye[0] + front[1] * eye[1] + front[2] * eye[2] >= 0
        if (!facesCamera && this.options.cull) return
        const other = !facesCamera && this.backContent
        const side = other || this.content
        if (!side.get('visible')) return
        const [box, behind] = this.boxes
        if (!view.project(at[0], at[1], at[2])) return
        const depth = view.pz + (this.options.bias ?? 0), scale = view.ps * view.unit * view.scale
        const size = (this.options.width ?? box.width / 100) / box.width
        const own = (other ? behind : null) ?? box
        const middle: Vec = [own.x + own.width / 2, own.y + own.height / 2]
        // The other drawing reads from its own side, so its right is the left of the front.
        const turn = other ? -1 : 1
        const place = (x: number, y: number): Vec | null => {
            const a = (x - middle[0]) * size * turn, b = -(y - middle[1]) * size
            return view.project(at[0] + right[0] * a + top[0] * b, at[1] + right[1] * a + top[1] * b, at[2] + right[2] * a + top[2] * b) ? [view.px, view.py] : null
        }
        const light = this.options.lit ? view.shaded(facesCamera ? front : [-front[0], -front[1], -front[2]], [255, 255, 255, 1]) : null
        const paint = (color: Rgba): Rgba => {
            const c: Rgba = light ? [color[0] * light[0] / 255, color[1] * light[1] / 255, color[2] * light[2] / 255, color[3]] : color
            const [r, g, b] = view.fogged(c[0], c[1], c[2], depth)
            return [r, g, b, c[3]]
        }
        const ops = flatOps(buildOps(side, NO_CAMERA, 0, 0))
        ops.forEach((op, i) => {
            if (op.kind === 'image') throw new Error('panel3d: the content has an image, and a panel draws shapes and texts only. Put the image on the stage')
            const placed = placedOp(op, place, paint, scale * size, alpha)
            // Each mark is a little nearer than the mark under it, so the marks of a panel keep their order.
            if (placed) view.push(placed, depth + i * 1e-7)
        })
    }
}

/** Where a drawing is in its own coordinates, before a panel holds it. */
function boxOfSide(side: Node, what: string): Bounds {
    const box = side.bounds()
    if (!(box.width > 0 && box.height > 0)) throw new Error(`panel3d: ${what} has no size. Give a drawing with a width and a height, such as a group with a rect behind its texts`)
    return box
}

/** Move each point of a mark. Null when a part of it is behind the camera. */
function placedOp(op: PathOp, place: (x: number, y: number) => Vec | null, paint: (color: Rgba) => Rgba, scale: number, alpha: number): PathOp | null {
    let lost = false
    const move = (path: Path): Path => warpPath(path, (x, y) => {
        const at = place(x, y)
        if (!at) lost = true
        return at ?? [0, 0]
    }, PIECES)
    const path = move(op.path)
    const strokePath = op.strokePath === op.path ? path : move(op.strokePath)
    const clips = op.clips?.map(move)
    if (lost) return null
    const color = (value: Paint | null): Paint | null => {
        if (!value) return null
        if (!isGradient(value)) return paint(value as Rgba)
        const stops = value.stops.map(([at, stop]) => [at, paint(stop)] as [number, Rgba])
        if (value.type === 'linear') {
            const from = place(value.from[0], value.from[1]), to = place(value.to[0], value.to[1])
            return from && to ? { ...value, from, to, stops } : stops[0]?.[1] ?? null
        }
        if (value.type === 'radial') {
            const center = place(value.center[0], value.center[1]), edge = place(value.center[0] + value.radius, value.center[1]), low = place(value.center[0], value.center[1] + value.radius)
            // A circle that is seen from the side is an ellipse, and a gradient is round. The mean of its two sides is near enough.
            return center && edge && low ? { ...value, center, radius: (Math.hypot(edge[0] - center[0], edge[1] - center[1]) + Math.hypot(low[0] - center[0], low[1] - center[1])) / 2, stops } : stops[0]?.[1] ?? null
        }
        return { ...value, stops }
    }
    return {
        ...op, path, strokePath, ...(clips ? { clips } : {}),
        fill: color(op.fill), stroke: color(op.stroke), fillAlpha: op.fillAlpha * alpha, strokeAlpha: op.strokeAlpha * alpha,
        strokeWidth: op.strokeWidth * scale, glow: op.glow * scale, glowColor: op.glowColor && paint(op.glowColor),
        dash: op.dash && op.dash.map((value) => value * scale), dashOffset: op.dashOffset * scale,
    }
}

/**
 * Put a drawing on a plane in a 3D scene:
 * `scene.add(panel3d(group(sheet, text('WANTED')), { at: [0, 2, 1], facing: [0, -1, 0], width: 1.5 }))`.
 */
export function panel3d(content: Node, options: Panel3DOptions = {}): Panel3D {
    return new Panel3D(content, options)
}
