/**
 * A flat picture in a 3D scene: a poster on a wall, a page that turns, a card that flies. The content is any drawing
 * of the stage, and it keeps its own timeline. Each mark of it goes through the perspective of the camera.
 */
import { drawingOps, glowOf, marksBounds, type DrawOp, type LayerOp, type PathOp } from '../display'
import type { Rgba } from '../color'
import { apply, pathBounds, rectPath, transformPath, type Bounds, type Mat } from '../geometry'
import { oneNode } from '../layout'
import type { Node } from '../node'
import { clock } from '../track'
import { LastKnown, NEAR, place3 } from './film-camera'
import { Object3D, Scene3D, type Vec3, type View3D } from './index'
import { dashed, penShape, Sight } from './sight'

type Moving<T> = T | (() => T)
const now = <T>(value: Moving<T>): T => (typeof value === 'function' ? (value as () => T)() : value)

export interface Panel3DOptions {
    /** The place of the middle of the content, in units of the scene. Defaults to the middle of the scene. */
    at?: Moving<Vec3>
    /** The direction that the front of the panel looks to. Defaults to [0, -1, 0], a wall. A floor is [0, 0, 1]. */
    facing?: Moving<Vec3>
    /**
     * The direction of the top of the content. Defaults to [0, 0, 1], and to [0, 1, 0] for a panel that lies on a floor
     * or a ceiling. For a panel that turns, its first direction decides for the film.
     */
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

interface Axes { right: Vec3; top: Vec3; front: Vec3 }

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const length = (v: Vec3) => Math.hypot(v[0], v[1], v[2])
const unit = (v: Vec3): Vec3 => { const l = length(v); return [v[0] / l, v[1] / l, v[2] / l] }
const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const times = (v: Vec3, k: number): Vec3 => [v[0] * k, v[1] * k, v[2] * k]

function direction(what: string, v: Vec3): Vec3 {
    if (!Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite) || length(v) < 1e-9) throw new Error(`panel3d: ${what} is ${JSON.stringify(v)}. Give a direction with three numbers, such as [0, -1, 0]`)
    return unit(v)
}

/** Two directions on one line say nothing about the turn of a panel. */
const SAME_LINE = 1e-6
/** A panel that looks straight up or down lies flat. */
const lies = (facing: Vec3) => Math.hypot(facing[0], facing[1]) < SAME_LINE * length(facing)

/** The axes of a panel: the way to the right of the content, the way to its top, and the way that it looks to. Null when `up` is the way that it looks to. */
function axesOf(front: Vec3, up: Vec3): Axes | null {
    const right = cross(up, front)
    if (length(right) < SAME_LINE) return null
    const side = unit(right)
    return { right: side, top: cross(front, side), front }
}

export class Panel3D extends Object3D {
    readonly content: Node
    readonly backContent: Node | null
    private readonly options: Panel3DOptions
    /** The boxes of the two sides as they were made. A side that changes during the film keeps its place. */
    private readonly boxes: readonly [Bounds, Bounds | null]
    /** When the panel was made. A panel that turns has the top that it has then. */
    private readonly made = clock.now
    private readonly lastTop: LastKnown<Vec3>

    constructor(content: Node, options: Panel3DOptions = {}) {
        super()
        this.content = oneNode('panel3d', content, 'the content')
        this.backContent = options.back ? oneNode('panel3d', options.back, 'the option back') : null
        this.options = options
        if (options.width !== undefined && !(Number.isFinite(options.width) && options.width > 0)) throw new Error(`panel3d: width is ${String(options.width)}. Give a number of units over 0`)
        this.boxes = [boxOfSide(this.content, 'the content'), this.backContent && boxOfSide(this.backContent, 'the option back')]
        this.lastTop = new LastKnown(() => axesOf(this.front(), this.defaultUp())?.top ?? null)
        // Both sides are on the timeline as parts of the panel, and the panel draws them.
        this.drawnChildren = []
        this.add(this.content)
        if (this.backContent) this.add(this.backContent)
        if (clock.mode === 'compile') clock.canvas?.checks.push(() => {
            if (this.mounted && !(this.parent instanceof Scene3D)) throw new Error('panel3d: the panel is not in a 3D scene, so nothing shows it. Add it to the scene, and not to the stage or to a group: view.add(panel3d(drawing))')
        })
    }

    private front(): Vec3 {
        return direction('facing', now(this.options.facing ?? ([0, -1, 0] as Vec3)))
    }

    /** The top of a panel with no option `up`. It is one direction for the film, so that nothing jumps while the panel turns. */
    private defaultUp(): Vec3 {
        const time = clock.now
        clock.now = this.made
        try { return lies(now(this.options.facing ?? ([0, -1, 0] as Vec3))) ? [0, 1, 0] : [0, 0, 1] } finally { clock.now = time }
    }

    private axes(): Axes {
        const front = this.front(), { up } = this.options
        if (up !== undefined) {
            const wanted = now(up), axes = axesOf(front, direction('up', wanted))
            if (!axes) throw new Error(`panel3d: up is ${JSON.stringify(wanted)}, which is the direction that the panel looks to. Give another one, such as ${lies(front) ? '[0, 1, 0]' : '[0, 0, 1]'}`)
            return axes
        }
        // A panel that comes to lie flat keeps the turn that it came with.
        return axesOf(front, this.defaultUp()) ?? axesOf(front, this.lastTop.now() ?? [0, 1, 0]) ?? axesOf(front, [0, 1, 0]) ?? axesOf(front, [1, 0, 0])!
    }

    /** The panel as the camera sees it: one of its sides, from the coordinates of the panel to the frame. */
    private sight(view: View3D, axes: Axes, at: Vec3, back: boolean): Sight {
        const [box, behind] = this.boxes, own = (back ? behind : null) ?? box
        const size = (this.options.width ?? box.width / 100) / box.width
        const o = view.homogeneous(...at)
        const to = (way: Vec3): Vec3 => minus(view.homogeneous(at[0] + way[0], at[1] + way[1], at[2] + way[2]), o)
        // The other drawing reads from its own side, so its right is the left of the front.
        const x = times(to(axes.right), back ? -size : size), y = times(to(axes.top), -size)
        return new Sight(x, y, minus(o, [0, 1, 2].map((i) => x[i]! * (own.x + own.width / 2) + y[i]! * (own.y + own.height / 2)) as unknown as Vec3), view.perspective ? NEAR / view.distance : 0)
    }

    private place(): Vec3 {
        return place3('panel3d: at', now(this.options.at ?? ([0, 0, 0] as Vec3)))
    }

    /** The box of the content on the stage. */
    protected override boundsFrom(parent: Mat): Bounds | null {
        if (!(this.parent instanceof Scene3D)) return null
        const sight = this.sight(this.parent.cameraNow(parent), this.axes(), this.place(), false), [box] = this.boxes
        return pathBounds(sight.path(transformPath(rectPath(box.x, box.y, box.width, box.height), this.localMatrix()), true))
    }

    /** A panel turns and grows in its own plane, around its middle. */
    override get pivot(): [number, number] {
        const [box] = this.boxes
        return apply(this.worldMatrix(), box.x + box.width / 2, box.y + box.height / 2)
    }

    emit(view: View3D): void {
        // Its bounds are the place of its box, also while it fades in.
        if (view.measuring) return
        const at = this.place(), axes = this.axes(), { front } = axes
        // The front looks at the camera when the way to the camera goes with it.
        const eye: Vec3 = view.perspective
            ? [view.fx + view.dx * view.distance - at[0], view.fy + view.dy * view.distance - at[1], view.fz + view.dz * view.distance - at[2]]
            : [view.dx, view.dy, view.dz]
        const facesCamera = front[0] * eye[0] + front[1] * eye[1] + front[2] * eye[2] >= 0
        if (!facesCamera && this.options.cull) return
        const back = !facesCamera && this.backContent !== null
        const sight = this.sight(view, axes, at, back), own = (back ? this.boxes[1] : null) ?? this.boxes[0]
        // The place of the panel in the order of the scene is the middle of what is in front of the camera.
        const middle = sight.middle(pathBounds(transformPath(rectPath(own.x, own.y, own.width, own.height), this.localMatrix()))!) ?? sight.near
        const depth = view.perspective ? view.distance * (1 - middle) : (at[0] - view.fx) * view.dx + (at[1] - view.fy) * view.dy + (at[2] - view.fz) * view.dz
        const light = this.options.lit ? view.shaded(facesCamera ? front : times(front, -1), [255, 255, 255, 1]) : null
        const color = (value: Rgba): Rgba => {
            const c: Rgba = light ? [value[0] * light[0] / 255, value[1] * light[1] / 255, value[2] * light[2] / 255, value[3]] : value
            const [r, g, b] = view.fogged(c[0], c[1], c[2], depth)
            return [r, g, b, c[3]]
        }
        // The stage draws no child of a panel, and here the panel draws one of its sides.
        this.drawnChildren = [back ? this.backContent! : this.content]
        let ops: DrawOp[]
        try { ops = drawingOps(this, view.around, flatOnly) } finally { this.drawnChildren = [] }
        const scale = (this.options.width ?? this.boxes[0].width / 100) / this.boxes[0].width * view.unit * view.scale
        for (const op of ops) {
            // The sort of a scene keeps the order of the marks at one depth.
            for (const placed of placedOps(op, sight, color, scale, view.alpha, view.around.mostBlur)) {
                if (placed.kind === 'layer') view.pushLayer(placed, depth + (this.options.bias ?? 0))
                else view.push(placed, depth + (this.options.bias ?? 0))
            }
        }
    }
}

/** Where a drawing is in its own coordinates, before a panel holds it. */
function boxOfSide(side: Node, what: string): Bounds {
    const box = side.bounds()
    if (!(box.width > 0 && box.height > 0)) throw new Error(`panel3d: ${what} has no size. Give a drawing with a width and a height, such as a group with a rect behind its texts`)
    return box
}

/** A light, a sky or particles are pictures of the frame, and they do not go on a plane. */
function flatOnly(node: Node): void {
    if (node.data['atmosphere']) throw new Error(`panel3d: the content has ${node.data['object'] ? `a light or particles (${String(node.data['object'])})` : 'a light or particles'}, and a panel draws shapes and texts only. Put them on the stage, at view.stagePoint([0, 0, 1])`)
}

/** A line whose width is off by less than this many pixels looks right. */
const FINE = 0.25

/** A mark as the camera sees it. Nothing when the camera sees no part of it. */
function placedOps(op: DrawOp, sight: Sight, color: (value: Rgba) => Rgba, scale: number, alpha: number, mostBlur: number): (PathOp | LayerOp)[] {
    if (op.kind === 'image') throw new Error(`panel3d: the content has an image${op.node?.data['object'] ? ` (${String(op.node.data['object'])})` : ''}, and a panel draws shapes and texts only. Put the image on the stage`)
    const clips = op.clips?.map((clip) => sight.path(clip, true))
    if (clips?.some((clip) => clip.length === 0)) return []
    const held = clips ? { clips } : {}
    if (op.kind === 'layer') {
        const inside = (list: readonly DrawOp[]) => list.flatMap((one) => placedOps(one, sight, color, scale, 1, mostBlur))
        const ops = inside(op.ops.slice(op.under ?? 0)), box = marksBounds(op.ops), w = box && sight.middle(box)
        const matte = op.matte && { ...op.matte, ops: inside(op.matte.ops) }
        if (ops.length === 0 || (matte && !matte.invert && matte.ops.length === 0)) return []
        return [{ ...op, ...held, under: undefined, ops, matte: matte && matte.ops.length > 0 ? matte : null, alpha: op.alpha * alpha, blur: w ? Math.min(mostBlur, op.blur * scale / w) : 0 }]
    }
    const path = sight.path(op.path, op.fill !== null), uncut = !sight.cut, box = pathBounds(op.path), w = box && sight.middle(box)
    if (!w) return []
    const size = scale / w, strokePath = op.strokePath === op.path && uncut ? path : sight.path(op.strokePath, false)
    const mark = {
        ...op, ...held, path, strokePath, fill: sight.paint(op.fill, color, box), stroke: sight.paint(op.stroke, color, box), fillAlpha: op.fillAlpha * alpha, strokeAlpha: op.strokeAlpha * alpha,
        strokeWidth: op.strokeWidth * size, glow: op.glow * size, glowColor: op.glowColor && color(op.glowColor), dash: op.dash && op.dash.map((value) => value * size), dashOffset: op.dashOffset * size,
    }
    const shows = path.length > 0 || strokePath.length > 0
    if (!op.stroke || op.strokePath.length === 0 || op.strokeWidth * size * sight.bend(box, scale) < FINE) return shows ? [mark] : []
    // The near end of a line is wider than its far end, and its dashes are longer there. So it is drawn as a shape.
    const pen = penShape(op.dash ? dashed(op.strokePath, op.dash, op.dashOffset) : op.strokePath, { width: op.strokeWidth, cap: op.cap, join: op.join }, Math.min(50, 4 * size))
    const shape = sight.path(pen, true)
    return [
        ...(shows && (op.fill || op.glow > 0) ? [{ ...mark, stroke: null, strokeWidth: 0, dash: null, glowColor: mark.glowColor ?? (op.glow > 0 ? glowOf(mark) : null) }] : []),
        ...(shape.length > 0 ? [{ ...mark, path: shape, strokePath: shape, fill: mark.stroke, fillAlpha: mark.strokeAlpha, stroke: null, strokeAlpha: 0, strokeWidth: 0, dash: null, glow: 0, parts: undefined }] : []),
    ]
}

/**
 * Put a drawing on a plane in a 3D scene:
 * `scene.add(panel3d(group(sheet, text('WANTED')), { at: [0, 2, 1], facing: [0, -1, 0], width: 1.5 }))`.
 */
export function panel3d(content: Node, options: Panel3DOptions = {}): Panel3D {
    return new Panel3D(content, options)
}
