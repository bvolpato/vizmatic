/**
 * 3D on the stage: a camera, meshes, curves, and points, all projected to paths
 * on every frame and drawn back to front. There is no GPU dependency, so the
 * browser and the video exporter produce the same picture. Camera angles and
 * every object's opacity and reveal live on the timeline like anything else.
 */
import { Node, ownLabels, rebindCloneParts, type BlendMode } from '../node'
import { oneNode } from '../layout'
import { parseColor, sampleStops, toPaint, type ColorInput, type Paint, type Rgba } from '../color'
import { Value, type Anim, type AnimOptions } from '../anim'
import { clock } from '../track'
import { text, type TextOptions } from '../text'
import { tex } from '../tex'
import { solidColor, stepsBetween, tweenValue } from '../objects/util'
import { marksBounds, type DrawOp, type LayerOp, type PathOp, type Surroundings } from '../display'
import { cameraPose, checkLens, LastKnown, LENS, NEAR, place3, type Pose } from './film-camera'
import { mul, pathBounds, rectPath, type Bounds, type Mat, type Path, type Ring, type Vec } from '../geometry'

export type Vec3 = readonly [number, number, number]
type Reactive3 = Vec3 | (() => Vec3)
type OverTime<T> = T | ((time: number) => T)

const read3 = (value: Reactive3): Vec3 => typeof value === 'function' ? value() : value

const normalize = (v: Vec3): Vec3 => {
    const length = Math.hypot(v[0], v[1], v[2]) || 1
    return [v[0] / length, v[1] / length, v[2] / length]
}

export interface Scene3DOptions {
    /** Angle down from straight overhead, in radians. 0 looks straight down. */
    phi?: number
    /** Rotation around the vertical axis, in radians. */
    theta?: number
    /** Camera distance in math units. Smaller exaggerates perspective. */
    distance?: number
    /** Stage pixels per math unit. */
    unit?: number
    focus?: Vec3
    /** The place of the camera, for a scene that is seen as a film camera sees it. It sets phi, theta, distance and unit. A function of the time moves it. */
    eye?: OverTime<Vec3>
    /** The point that the camera looks at, with `eye`. Defaults to the middle of the scene. */
    target?: OverTime<Vec3>
    /** How long the lens is, in stage pixels, with `eye`. 1680 is a normal view, 1000 is wide, and 3500 is a long lens. Defaults to 1680. */
    lens?: OverTime<number>
    /** Set to false for an orthographic view. */
    perspective?: boolean
    /** Direction toward the light, in world space. */
    light?: Vec3
    /** Share of light that reaches every face, from 0 to 1. */
    ambient?: number
    /** Size of the bright highlight. 0 turns it off. */
    shine?: number
    /**
     * How much distant marks sink toward the background, from 0 to 1. Defaults to 0.6, from the focus on. With `eye` it
     * is off by default, and it starts as far from the camera as the first target is.
     */
    fog?: number
    fogColor?: ColorInput
    /** Multiplies lit surface color. Defaults to 0.8 on dark looks, where large areas also bloom. */
    brightness?: number
}

/** Everything an object needs to project itself for one frame. */
export class View3D {
    readonly ops: PathOp[] = []
    readonly depths: number[] = []
    // Camera basis: right, up, and the direction from the focus toward the camera.
    rx = 0
    ry = 0
    ux = 0
    uy = 0
    uz = 0
    dx = 0
    dy = 0
    dz = 0
    fx = 0
    fy = 0
    fz = 0
    distance = 12
    unit = 100
    perspective = true
    matrix: Mat = [1, 0, 0, 1, 0, 0]
    alpha = 1
    scale = 1
    light: Vec3 = [0, 0, 1]
    fillLight: Vec3 = [0, 0, -1]
    half: Vec3 = [0, 0, 1]
    ambient = 0.4
    shine = 0.2
    fog = 0
    fogColor: Rgba = [0, 0, 0, 1]
    /** Where the fog starts, as a depth, and how far it goes. */
    fogStart = 0
    depthRange = 1
    brightness = 1
    around: Surroundings = { backdrop: [0, 0, 0, 1], marks: null, dim: 1, mostBlur: Infinity }
    measuring = false
    layered = false
    // The last projected point.
    px = 0
    py = 0
    pz = 0
    ps = 1

    /** Project a world point. Returns false when it falls behind the camera. */
    project(x: number, y: number, z: number): boolean {
        const vx = x - this.fx, vy = y - this.fy, vz = z - this.fz
        const cx = vx * this.rx + vy * this.ry
        const cy = vx * this.ux + vy * this.uy + vz * this.uz
        const cz = vx * this.dx + vy * this.dy + vz * this.dz
        let s = 1
        if (this.perspective) {
            const gap = this.distance - cz
            if (gap <= NEAR) return false
            s = this.distance / gap
        }
        const sx = cx * this.unit * s, sy = -cy * this.unit * s
        const m = this.matrix
        this.px = m[0] * sx + m[2] * sy + m[4]
        this.py = m[1] * sx + m[3] * sy + m[5]
        this.pz = cz
        this.ps = s
        return true
    }

    /** Local stage point before the scene's own transform, for placing labels. */
    screen(x: number, y: number, z: number): [number, number] | null {
        const vx = x - this.fx, vy = y - this.fy, vz = z - this.fz
        const cx = vx * this.rx + vy * this.ry
        const cy = vx * this.ux + vy * this.uy + vz * this.uz
        const cz = vx * this.dx + vy * this.dy + vz * this.dz
        let s = 1
        if (this.perspective) {
            const gap = this.distance - cz
            if (gap <= NEAR) return null
            s = this.distance / gap
        }
        return [cx * this.unit * s, -cy * this.unit * s]
    }

    /**
     * A world point before the division by how far it is: its place in the frame is [x / w, y / w]. It is linear, also
     * behind the camera. w is the distance from the camera, as a part of the distance of the focus.
     */
    homogeneous(x: number, y: number, z: number): Vec3 {
        const vx = x - this.fx, vy = y - this.fy, vz = z - this.fz
        const sx = (vx * this.rx + vy * this.ry) * this.unit
        const sy = -(vx * this.ux + vy * this.uy + vz * this.uz) * this.unit
        const w = this.perspective ? 1 - (vx * this.dx + vy * this.dy + vz * this.dz) / this.distance : 1
        const m = this.matrix
        return [m[0] * sx + m[2] * sy + m[4] * w, m[1] * sx + m[3] * sy + m[5] * w, w]
    }

    /** Mix a color toward the background for marks further from the camera. */
    fogged(r: number, g: number, b: number, depth: number): Rgba {
        if (this.fog <= 0) return [r, g, b, 1]
        // Marks at or in front of the place where the fog starts stay clean. Only those behind it sink away.
        const t = Math.max(0, Math.min(1, ((this.fogStart - depth) / this.depthRange) * this.fog))
        return [
            r + (this.fogColor[0] - r) * t,
            g + (this.fogColor[1] - g) * t,
            b + (this.fogColor[2] - b) * t,
            1,
        ]
    }

    /** Light a unit, camera-facing surface normal using this scene's lighting. */
    shaded(normal: Vec3, color: Rgba): Rgba {
        const [nx, ny, nz] = normal
        const { light, fillLight, half, ambient, shine, brightness, dx, dy, dz } = this
        const wrap = 0.5 + 0.5 * (nx * light[0] + ny * light[1] + nz * light[2])
        const key = (ambient + (1 - ambient) * wrap * wrap) * brightness
        const fillDot = Math.max(0, nx * fillLight[0] + ny * fillLight[1] + nz * fillLight[2])
        const fill = 0.18 * fillDot * fillDot * brightness
        const rim = 1 - Math.abs(nx * dx + ny * dy + nz * dz)
        const rimLift = 0.08 * rim * rim * fillDot * brightness
        const spec = shine > 0 ? shine * Math.pow(Math.max(0, nx * half[0] + ny * half[1] + nz * half[2]), 42) * 255 : 0
        return [
            Math.min(255, color[0] * (key + fill * 0.78) + rimLift * 150 + spec),
            Math.min(255, color[1] * (key + fill * 0.92) + rimLift * 195 + spec),
            Math.min(255, color[2] * (key + fill * 1.12) + rimLift * 245 + spec),
            color[3],
        ]
    }

    push(op: PathOp, depth: number): void {
        this.ops.push(op)
        this.depths.push(depth)
    }

    /** A picture of several marks. In the order of the scene it is one mark, of the size of the picture. */
    pushLayer(op: LayerOp, depth: number): void {
        const box = marksBounds([op])
        if (!box) return
        const mark = strokeOp(rectPath(box.x, box.y, box.width, box.height), this.fogColor, 0, 0)
        layers.set(mark, op)
        this.layered = true
        this.push(mark, depth)
    }
}

function strokeOp(path: Path, color: Paint, alpha: number, width: number, glow = 0, cap: PathOp['cap'] = 'round', blend: BlendMode = 'normal'): PathOp {
    return {
        kind: 'path', path, strokePath: path, fill: null, fillAlpha: 0, stroke: color, strokeAlpha: alpha, strokeWidth: width,
        cap, join: 'round', dash: null, dashOffset: 0, glow, glowColor: null, blend,
    }
}

/** The layer that a mark stands for in the order of a scene. */
const layers = new WeakMap<PathOp, LayerOp>()

// Keep tessellation boundaries out of the rasterizer. Metadata is private to
// these 3D strokes; filled mesh edges and unrelated paths must never join.
const strokePieces = new WeakMap<PathOp, { owner: Object3D; part: number; halo: boolean }>()

function strokePiece(owner: Object3D, part: number, halo: boolean, op: PathOp): PathOp {
    strokePieces.set(op, { owner, part, halo })
    return op
}

function sameStroke(a: PathOp, b: PathOp): boolean {
    return a.strokeAlpha === b.strokeAlpha && Math.abs(a.strokeWidth - b.strokeWidth) < 1e-8
        && a.glow === b.glow && a.cap === b.cap && a.blend === b.blend
        && Array.isArray(a.stroke) && Array.isArray(b.stroke)
        && a.stroke.every((v, i) => i === 3 ? v === (b.stroke as Rgba)[i] : Math.round(v) === Math.round((b.stroke as Rgba)[i]!))
}

function joinedStrokes(run: PathOp[]): PathOp[] {
    // Depth order can reverse the parameter direction, or interleave both
    // halves of a loop. Within an uninterrupted owner run, restore connectivity.
    run.sort((a, b) => strokePieces.get(a)!.part - strokePieces.get(b)!.part)
    const result: PathOp[] = []
    let first = 0
    while (first < run.length) {
        const op = run[first]!
        let end = first + 1
        let length = op.path[0]!.p.length
        while (end < run.length) {
            const previous = run[end - 1]!, next = run[end]!
            const a = previous.path[0]!.p, b = next.path[0]!.p
            if (!sameStroke(op, next) || Math.abs(a[a.length - 2]! - b[0]!) > 1e-7 || Math.abs(a[a.length - 1]! - b[1]!) > 1e-7) break
            length += b.length - 2
            end++
        }
        if (end === first + 1) result.push(op)
        else {
            const p = new Float64Array(length)
            p.set(op.path[0]!.p)
            let offset = op.path[0]!.p.length
            for (let i = first + 1; i < end; i++) {
                const part = run[i]!.path[0]!.p.subarray(2)
                p.set(part, offset)
                offset += part.length
            }
            const closed = Math.abs(p[0]! - p[length - 2]!) < 1e-7 && Math.abs(p[1]! - p[length - 1]!) < 1e-7
            const path: Path = [{ p, closed, straight: true }]
            const joined = { ...op, path, strokePath: path }
            strokePieces.set(joined, strokePieces.get(op)!)
            result.push(joined)
        }
        first = end
    }
    return result
}

function joinUnobstructed(ordered: PathOp[]): PathOp[] {
    let hasPieces = false
    for (let i = 0; i < ordered.length; i++) {
        if (strokePieces.has(ordered[i]!)) { hasPieces = true; break }
    }
    if (!hasPieces) return ordered
    const result: PathOp[] = []
    // Flat [minX, minY, maxX, maxY] cache indexed by result position (NaN marks empty bounds, -Infinity uncomputed).
    let boxCap = Math.max(64, ordered.length)
    let boxes = new Float64Array(boxCap * 4)
    const ensureCap = (idx: number) => {
        if (idx < boxCap) return
        const next = new Float64Array(boxCap * 8)
        next.set(boxes)
        boxes = next
        boxCap *= 2
    }
    const computeBox = (op: PathOp): [number, number, number, number] | null => {
        const b = pathBounds(op.path)
        if (!b) return null
        const pad = op.strokeWidth / 2 + op.glow * 1.4
        return [b.x - pad, b.y - pad, b.x + b.width + pad, b.y + b.height + pad]
    }
    const pushResult = (op: PathOp) => {
        const idx = result.length
        ensureCap(idx)
        boxes[idx * 4] = -Infinity
        result.push(op)
    }
    const boxAt = (idx: number): number => {
        const o = idx * 4
        if (boxes[o] === -Infinity) {
            const box = computeBox(result[idx]!)
            if (box) {
                boxes[o] = box[0]; boxes[o + 1] = box[1]; boxes[o + 2] = box[2]; boxes[o + 3] = box[3]
            } else {
                boxes[o] = NaN
            }
        }
        return o
    }
    const previous = new Map<Object3D, { core?: number; halo?: number }>()
    for (const op of ordered) {
        const piece = strokePieces.get(op)
        if (!piece) { pushResult(op); continue }
        const entries = previous.get(piece.owner) ?? {}
        const key = piece.halo ? 'halo' : 'core'
        const index = entries[key]
        if (index !== undefined && sameStroke(result[index]!, op)) {
            const joined = joinedStrokes([result[index]!, op])
            if (joined.length === 1) {
                const box = computeBox(op)
                // Moving this fragment back is safe only when it cannot paint
                // over any intervening mark, including its stroke and glow.
                let blocked = false
                if (!box) {
                    blocked = index + 1 < result.length
                } else {
                    const [ax0, ay0, ax1, ay1] = box
                    for (let i = index + 1; i < result.length; i++) {
                        const o = boxAt(i)
                        const bx0 = boxes[o]!
                        if (Number.isNaN(bx0) || (ax0 <= boxes[o + 2]! && bx0 <= ax1 && ay0 <= boxes[o + 3]! && boxes[o + 1]! <= ay1)) {
                            blocked = true
                            break
                        }
                    }
                }
                if (!blocked) {
                    result[index] = joined[0]!
                    boxes[index * 4] = -Infinity
                    continue
                }
            }
        }
        entries[key] = result.length
        previous.set(piece.owner, entries)
        pushResult(op)
    }
    return result
}

function fillOp(path: Path, color: Paint, alpha: number, stroke: Paint | null, strokeAlpha: number, strokeWidth: number, glow = 0, blend: BlendMode = 'normal'): PathOp {
    return {
        kind: 'path', path, strokePath: path, fill: color, fillAlpha: alpha, stroke, strokeAlpha, strokeWidth,
        cap: 'round', join: 'round', dash: null, dashOffset: 0, glow, glowColor: null, blend,
    }
}

function lineRing(x0: number, y0: number, x1: number, y1: number): Ring {
    const dx = x1 - x0, dy = y1 - y0
    const p = new Float64Array(8)
    p[0] = x0
    p[1] = y0
    p[2] = x0 + dx / 3
    p[3] = y0 + dy / 3
    p[4] = x0 + dx * 2 / 3
    p[5] = y0 + dy * 2 / 3
    p[6] = x1
    p[7] = y1
    return { p, closed: false, straight: true }
}

function polygonRing(points: readonly number[]): Ring {
    const count = points.length / 2
    const p = new Float64Array(2 + count * 6)
    p[0] = points[0]!
    p[1] = points[1]!
    let o = 2
    for (let i = 0; i < count; i++) {
        const ax = points[i * 2]!, ay = points[i * 2 + 1]!
        const bx = points[((i + 1) % count) * 2]!, by = points[((i + 1) % count) * 2 + 1]!
        p[o++] = ax + (bx - ax) / 3
        p[o++] = ay + (by - ay) / 3
        p[o++] = ax + (bx - ax) * 2 / 3
        p[o++] = ay + (by - ay) * 2 / 3
        p[o++] = bx
        p[o++] = by
    }
    return { p, closed: true, straight: true }
}

const KAPPA = 0.5522847498307936

function circleRing(cx: number, cy: number, r: number): Ring {
    const k = r * KAPPA
    return {
        closed: true,
        p: Float64Array.of(
            cx + r, cy,
            cx + r, cy + k, cx + k, cy + r, cx, cy + r,
            cx - k, cy + r, cx - r, cy + k, cx - r, cy,
            cx - r, cy - k, cx - k, cy - r, cx, cy - r,
            cx + k, cy - r, cx + r, cy - k, cx + r, cy,
        ),
    }
}

/**
 * A thing in a 3D scene. It is a regular node with an empty 2D path, so verbs
 * work on it: fadeIn sets opacity, and draw animates its reveal through trimTo.
 */
export abstract class Object3D extends Node {
    constructor() {
        super([])
    }

    abstract emit(view: View3D, time: number): void

    /** Screen-facing labels, drawn on top. */
    labelsNow(_view: View3D): Node[] {
        return []
    }

    protected objectAlpha(view: View3D): number {
        return view.measuring ? 1 : view.alpha * this.get('opacity')
    }
}

export class Scene3D extends Node {
    readonly phi: Value
    readonly theta: Value
    readonly distance: Value
    readonly unit: Value
    readonly focusX: Value
    readonly focusY: Value
    readonly focusZ: Value
    private readonly orthographic: boolean
    private readonly settings: Scene3DOptions
    private readonly spins: { from: number; to: number; rate: number }[] = []
    private openSpin: { from: number; to: number; rate: number } | null = null
    /** The camera is one of a film, so its lens keeps its length. */
    private filmed: boolean

    constructor(options: Scene3DOptions = {}) {
        super()
        this.settings = options
        this.filmed = Boolean(options.eye)
        const moves = [options.eye, options.target, options.lens].some((value) => typeof value === 'function')
        const camera = options.eye && !moves ? this.cameraOf(options)() : null
        if (options.eye) {
            const both = (['phi', 'theta', 'distance', 'unit', 'focus'] as const).filter((name) => options[name] !== undefined)
            if (both.length > 0) throw new Error(`scene3d: ${both.join(' and ')} and eye set the same camera. Give eye, target and lens, or the other ones`)
            if (options.perspective === false) throw new Error('scene3d: eye is the place of a camera with perspective. Remove perspective: false, or give phi and theta')
        } else if (options.target !== undefined || options.lens !== undefined) throw new Error('scene3d: target and lens need eye, the place of the camera. Without eye, the point in the middle is focus, and unit is the size')
        this.phi = new Value(camera?.phi ?? options.phi ?? 1.15)
        this.theta = new Value(camera?.theta ?? options.theta ?? -1.0)
        this.distance = new Value(camera?.distance ?? options.distance ?? 14)
        this.unit = new Value(camera?.unit ?? options.unit ?? 120)
        const focus = camera?.target ?? options.focus ?? [0, 0, 0]
        this.focusX = new Value(focus[0])
        this.focusY = new Value(focus[1])
        this.focusZ = new Value(focus[2])
        this.orthographic = options.perspective === false
        if (options.eye && moves) {
            const now = this.cameraOf(options)
            // A key with no length and an ease that does not end: its value is made again at each time.
            const follow = (value: Value, read: () => number) => value.track.add({ t0: 0, t1: 0, ease: () => 0, to: 0, at: read })
            follow(this.phi, () => now().phi)
            follow(this.theta, () => now().theta)
            follow(this.distance, () => now().distance)
            follow(this.unit, () => now().unit)
            follow(this.focusX, () => now().target[0])
            follow(this.focusY, () => now().target[1])
            follow(this.focusZ, () => now().target[2])
        }
        this.bindView()
    }

    /** The camera of the options at a time. A frame asks for it many times. */
    private cameraOf(options: Scene3DOptions): () => Pose & { theta: number } {
        const at = <T>(value: OverTime<T> | undefined, rest: T): T => (typeof value === 'function' ? (value as (time: number) => T)(clock.now) : value ?? rest)
        const pose = () => cameraPose('scene3d', at<Vec3>(options.eye, [0, -10, 0]), at<Vec3>(options.target, [0, 0, 0]), at(options.lens, LENS))
        const heading = new LastKnown(() => pose().theta)
        let time = NaN, frame = NaN, last: (Pose & { theta: number }) | null = null
        return () => {
            if (!last || clock.mode !== 'render' || time !== clock.now || frame !== clock.frame) last = { ...pose(), theta: heading.now() ?? -Math.PI / 2 }
            time = clock.now
            frame = clock.frame
            return last
        }
    }

    /** How far the first target is from the eye. */
    private firstDistance(): number {
        const now = clock.now
        clock.now = 0
        try { return this.distance.value } finally { clock.now = now }
    }

    /** The camera as it is now, for a thing that measures where the stage shows it. */
    cameraNow(matrix: Mat): View3D {
        return this.view(matrix, 1, clock.now)
    }

    private bindView(): void {
        this.rawOps = (matrix, alpha, ops, blend, around) => this.render(matrix, alpha, ops, blend, around)
        this.draw = (time) => {
            const view = this.view(this.worldless, 1, time)
            const labels = this.children.flatMap((child) => child instanceof Object3D && child.get('visible') ? child.labelsNow(view) : [])
            // The scene puts each label at the place of its point on the screen, which changes with the camera.
            // So the film check does not judge a label against the marks of the scene.
            ownLabels(this, { name: '3D scene', labels, plot: true })
            return labels
        }
    }

    protected override [rebindCloneParts](copy: this, _parts: ReadonlyMap<Node, Node>): void | (() => void) {
        Object.assign(copy, {
            phi: new Value(this.phi.value), theta: new Value(this.thetaAt(clock.now)),
            distance: new Value(this.distance.value), unit: new Value(this.unit.value),
            focusX: new Value(this.focusX.value), focusY: new Value(this.focusY.value), focusZ: new Value(this.focusZ.value),
            spins: [], openSpin: null,
        })
        copy.bindView()
    }

    private readonly worldless: Mat = [1, 0, 0, 1, 0, 0]

    private thetaAt(time: number): number {
        let theta = this.theta.value
        for (const spin of this.spins) {
            if (time > spin.from && spin.to > spin.from) theta += (Math.min(time, spin.to) - spin.from) * spin.rate
        }
        return theta
    }

    private view(matrix: Mat, alpha: number, time: number): View3D {
        const view = new View3D()
        const phi = this.phi.value, theta = this.thetaAt(time)
        const sinP = Math.sin(phi), cosP = Math.cos(phi), sinT = Math.sin(theta), cosT = Math.cos(theta)
        view.rx = -sinT
        view.ry = cosT
        view.ux = -cosP * cosT
        view.uy = -cosP * sinT
        view.uz = sinP
        view.dx = sinP * cosT
        view.dy = sinP * sinT
        view.dz = cosP
        view.fx = this.focusX.value
        view.fy = this.focusY.value
        view.fz = this.focusZ.value
        view.distance = this.distance.value
        view.unit = this.unit.value
        view.perspective = !this.orthographic
        view.matrix = matrix
        view.alpha = alpha
        view.scale = Math.sqrt(Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]))
        const light = normalize(this.settings.light ?? [-0.45, -0.55, 0.85])
        view.light = light
        view.fillLight = normalize([-light[0], -light[1], -light[2] * 0.35])
        view.half = normalize([light[0] + view.dx, light[1] + view.dy, light[2] + view.dz])
        view.ambient = this.settings.ambient ?? 0.26
        view.shine = this.settings.shine ?? 0.2
        view.fog = this.settings.fog ?? (this.settings.eye ? 0 : 0.6)
        const background = parseColor('bg')
        view.fogColor = this.settings.fogColor ? solidColor(this.settings.fogColor) : background
        view.depthRange = Math.max(3, view.distance * 0.5)
        if (this.settings.eye && view.fog > 0) {
            // The camera of a film moves its target too, and a wall does not get brighter because the camera looks past it.
            const first = this.firstDistance()
            view.fogStart = view.distance - first
            view.depthRange = Math.max(3, first * 0.5)
        }
        // Large lit areas pick up bloom on dark looks, so they start a little lower to keep their color.
        view.brightness = this.settings.brightness ?? (background[0] + background[1] + background[2] < 200 ? 0.8 : 1)
        return view
    }

    private render(matrix: Mat, alpha: number, ops: DrawOp[], blend: BlendMode = 'normal', around?: Surroundings): void {
        const time = clock.now
        const view = this.view(matrix, alpha, time)
        if (around) view.around = around
        for (const child of this.children) {
            if (child instanceof Object3D && child.get('visible')) child.emit(view, time)
        }
        const count = view.ops.length
        const order = new Uint32Array(count)
        for (let i = 0; i < count; i++) order[i] = i
        const depths = view.depths
        order.sort((a, b) => depths[a]! - depths[b]!)
        const ordered: PathOp[] = []
        for (let i = 0; i < count;) {
            const op = view.ops[order[i]!]!
            const piece = strokePieces.get(op)
            if (!piece) { ordered.push(op); i++; continue }
            const run = [op]
            let end = i + 1
            while (end < count) {
                const next = view.ops[order[end]!]!
                const other = strokePieces.get(next)
                if (!other || other.owner !== piece.owner || other.halo !== piece.halo || !sameStroke(op, next)) break
                run.push(next)
                end++
            }
            ordered.push(...joinedStrokes(run))
            i = end
        }
        const joined = joinUnobstructed(ordered)
        const final: DrawOp[] = view.layered ? joined.map((op) => layers.get(op) ?? op) : joined
        if (blend === 'normal') {
            ops.push(...final)
        } else {
            for (const op of final) ops.push(op.blend === 'normal' ? { ...op, blend } : op)
        }
    }

    protected override boundsFrom(parent: Mat): Bounds | null {
        const base = super.boundsFrom(parent)
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
        if (base && (base.width > 0 || base.height > 0)) {
            minX = base.x
            minY = base.y
            maxX = base.x + base.width
            maxY = base.y + base.height
        }
        const time = clock.now
        const view = this.view(mul(parent, this.localMatrix()), 1, time)
        view.measuring = true
        for (const child of this.children) {
            if (child instanceof Object3D && child.get('visible')) child.emit(view, time)
        }
        for (const op of view.ops) {
            for (const r of op.path) {
                if (r.straight) {
                    const p = r.p
                    if (p.length >= 2) {
                        const x0 = p[0]!, y0 = p[1]!
                        if (x0 < minX) minX = x0
                        if (x0 > maxX) maxX = x0
                        if (y0 < minY) minY = y0
                        if (y0 > maxY) maxY = y0
                        for (let o = 6; o < p.length; o += 6) {
                            const x = p[o]!, y = p[o + 1]!
                            if (x < minX) minX = x
                            if (x > maxX) maxX = x
                            if (y < minY) minY = y
                            if (y > maxY) maxY = y
                        }
                    }
                } else {
                    const b = pathBounds([r])
                    if (b) {
                        if (b.x < minX) minX = b.x
                        if (b.y < minY) minY = b.y
                        if (b.x + b.width > maxX) maxX = b.x + b.width
                        if (b.y + b.height > maxY) maxY = b.y + b.height
                    }
                }
            }
        }
        if (!Number.isFinite(minX)) return base
        return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
    }

    /** Move the camera over time. Any subset of phi, theta, distance, unit, and focus. */
    orbit(target: { phi?: number; theta?: number; distance?: number; unit?: number; focus?: Vec3 }, options: AnimOptions = {}): Anim {
        return {
            label: 'camera3d', duration: options.duration ?? 2, ease: options.ease,
            schedule: (ctx) => {
                if (target.phi !== undefined) tweenValue(this.phi, target.phi, ctx.t0, ctx.t1, ctx.ease)
                if (target.theta !== undefined) tweenValue(this.theta, target.theta, ctx.t0, ctx.t1, ctx.ease)
                if (target.distance !== undefined) {
                    const { filmed, distance, unit } = this, from = distance.track.sample(ctx.t0), to = target.distance, lens = unit.track.sample(ctx.t0) * from
                    tweenValue(distance, to, ctx.t0, ctx.t1, ctx.ease)
                    if (filmed && target.unit === undefined) unit.track.add({ t0: ctx.t0, t1: ctx.t1, ease: ctx.ease, to: lens / to, at: (a) => lens / (from + (to - from) * a) })
                }
                if (target.unit !== undefined) tweenValue(this.unit, target.unit, ctx.t0, ctx.t1, ctx.ease)
                if (target.focus) {
                    tweenValue(this.focusX, target.focus[0], ctx.t0, ctx.t1, ctx.ease)
                    tweenValue(this.focusY, target.focus[1], ctx.t0, ctx.t1, ctx.ease)
                    tweenValue(this.focusZ, target.focus[2], ctx.t0, ctx.t1, ctx.ease)
                }
            },
        }
    }

    /**
     * Fly the camera, as a film camera moves: the eye and the target go on straight lines, and the lens keeps its
     * length. An eye as a function of the progress, from 0 to 1, is a curved way. It ends a spin that is on.
     */
    fly(to: { eye?: Vec3 | ((progress: number) => Vec3); target?: Vec3 | ((progress: number) => Vec3); lens?: number }, options: AnimOptions = {}): Anim {
        if (this.orthographic) throw new Error('scene3d: fly moves a camera with perspective, and this scene has perspective: false. Use orbit')
        const keys = Object.keys(to), wrong = keys.find((key) => !['eye', 'target', 'lens'].includes(key))
        if (wrong !== undefined) throw new Error(`fly: ${wrong} is not a part of a camera. Give eye, target or lens, and the options of the motion after them: fly({ eye: [0, -5, 1.6] }, { duration: 2 })`)
        if (keys.every((key) => to[key as keyof typeof to] === undefined)) throw new Error('fly: there is nothing to fly to. Give eye, target or lens, such as fly({ eye: [0, -5, 1.6] })')
        if (typeof to.eye !== 'function' && to.eye !== undefined) place3('fly: eye', to.eye)
        if (typeof to.target !== 'function' && to.target !== undefined) place3('fly: target', to.target)
        if (to.lens !== undefined) checkLens('fly', to.lens)
        return {
            label: 'fly', duration: options.duration ?? 3, ease: options.ease,
            schedule: (ctx) => {
                // A spin that goes on would turn the eye away from its way.
                if (this.openSpin && this.openSpin.from <= ctx.t0) {
                    this.openSpin.to = ctx.t0
                    this.openSpin = null
                }
                this.filmed = true
                const first = (value: Value) => value.track.sample(ctx.t0)
                const spun = this.thetaAt(ctx.t0) - this.theta.value
                const phi = first(this.phi), theta = first(this.theta) + spun, distance = first(this.distance)
                const target: Vec3 = [first(this.focusX), first(this.focusY), first(this.focusZ)]
                const eye: Vec3 = [target[0] + Math.sin(phi) * Math.cos(theta) * distance, target[1] + Math.sin(phi) * Math.sin(theta) * distance, target[2] + Math.cos(phi) * distance]
                const lens = first(this.unit) * distance, shortest = Math.min(lens, to.lens ?? lens) / 10
                const way = (from: Vec3, end: Vec3 | ((progress: number) => Vec3) | undefined) => (a: number): Vec3 => typeof end === 'function' ? end(a) : end ? [from[0] + (end[0] - from[0]) * a, from[1] + (end[1] - from[1]) * a, from[2] + (end[2] - from[2]) * a] : from
                const eyeAt = way(eye, to.eye), targetAt = way(target, to.target)
                // An ease that goes past its end does not take the lens to nothing.
                const pose = (a: number) => cameraPose('fly', eyeAt(a), targetAt(a), Math.max(shortest, lens + ((to.lens ?? lens) - lens) * a))
                // A turn past the back of the scene goes on: the angle does not jump by a full turn. Straight over the
                // target the camera has no heading, and it keeps the one that it came with.
                const steps = 96, turns: number[] = []
                for (let i = 0, last = theta; i <= steps; i++) turns.push(last = near(pose(i / steps).theta ?? last, last))
                // A camera that starts there turns to the heading of its way as it goes.
                const still = pose(0).theta === null
                const turn = (a: number) => {
                    const part = Math.max(0, Math.min(1, a)), known = turns[Math.round(part * steps)]!
                    const heading = near(pose(a).theta ?? pose(Math.max(0, a - 1e-4)).theta ?? known, known)
                    return (still ? theta + (heading - theta) * part * part * (3 - 2 * part) : heading) - spun
                }
                const key = (value: Value, at: (a: number) => number) => value.track.add({ t0: ctx.t0, t1: ctx.t1, ease: ctx.ease, to: at(1), at })
                key(this.phi, (a) => pose(a).phi)
                key(this.theta, turn)
                key(this.distance, (a) => pose(a).distance)
                key(this.unit, (a) => pose(a).unit)
                key(this.focusX, (a) => targetAt(a)[0])
                key(this.focusY, (a) => targetAt(a)[1])
                key(this.focusZ, (a) => targetAt(a)[2])
            },
        }
    }

    /** Start a slow ambient rotation here on the timeline, in radians per second. */
    spin(rate = 0.12): this {
        this.stopSpin()
        this.openSpin = { from: clock.now, to: Infinity, rate }
        this.spins.push(this.openSpin)
        return this
    }

    stopSpin(): this {
        if (this.openSpin) this.openSpin.to = Math.max(this.openSpin.from, clock.now)
        this.openSpin = null
        return this
    }

    /** Stage point of a world position at this moment, for placing 2D notes. */
    stagePoint(point: Vec3): [number, number] {
        const view = this.view(this.worldMatrix(), 1, clock.now)
        return view.project(point[0], point[1], point[2]) ? [view.px, view.py] : [0, 0]
    }
}

/** The angle that is the same direction as `angle`, and nearest to `to`. */
const near = (angle: number, to: number) => angle + Math.round((to - angle) / (Math.PI * 2)) * Math.PI * 2

export function scene3d(options: Scene3DOptions = {}): Scene3D {
    return new Scene3D(options)
}

// ── Surfaces ────────────────────────────────────────────────────────────────

export interface SurfaceOptions {
    /** Grid cells in each direction. A number applies to both. */
    resolution?: number | readonly [number, number]
    /** One color for the whole surface. */
    color?: ColorInput
    /** Color ramp by height. */
    colors?: readonly ColorInput[]
    /** Two colors in a checker pattern. */
    checker?: readonly [ColorInput, ColorInput]
    /** Any color per face. */
    colorAt?: (x: number, y: number, z: number, u: number, v: number) => Rgba
    opacity?: number
    /** Thin lines along the cells. */
    mesh?: ColorInput | false
    meshOpacity?: number
    meshWidth?: number
    /** Set to false for flat, unlit color. */
    shaded?: boolean
    /** Skip faces pointing away. Good for closed shapes such as spheres. */
    cull?: boolean
    /** Recompute the shape on every frame from time. */
    animate?: boolean
    /** Point normals away from this point. Closed shapes need it so `cull` keeps the near side. */
    outwardFrom?: Vec3
}

export type ParametricFn = (u: number, v: number, t: number) => Vec3

/** A shaded mesh. Faces sort with everything else in the scene, so objects can intersect. */
export class Surface3D extends Object3D {
    private readonly nu: number
    private readonly nv: number
    private readonly positions: Float64Array
    private readonly normals: Float64Array
    private readonly vertexNormals: Float64Array
    private readonly shadingNormals: Float64Array
    private readonly faceColors: Float32Array
    private computedFor = -Infinity
    private readonly screenX: Float64Array
    private readonly screenY: Float64Array
    private readonly screenZ: Float64Array
    private readonly valid: Uint8Array
    private readonly meshColor: Rgba | null
    private ramp: readonly (readonly [number, Rgba])[] | null = null
    private checkerColors: readonly [Rgba, Rgba] | null = null

    constructor(
        private readonly fn: ParametricFn,
        private readonly uRange: readonly [number, number],
        private readonly vRange: readonly [number, number],
        private readonly options: SurfaceOptions = {},
    ) {
        super()
        const res = options.resolution ?? 40
        this.nu = typeof res === 'number' ? res : res[0]
        this.nv = typeof res === 'number' ? res : res[1]
        const vertices = (this.nu + 1) * (this.nv + 1)
        this.positions = new Float64Array(vertices * 3)
        this.normals = new Float64Array(this.nu * this.nv * 3)
        this.vertexNormals = new Float64Array(vertices * 3)
        this.shadingNormals = new Float64Array(this.nu * this.nv * 3)
        this.faceColors = new Float32Array(this.nu * this.nv * 3)
        this.screenX = new Float64Array(vertices)
        this.screenY = new Float64Array(vertices)
        this.screenZ = new Float64Array(vertices)
        this.valid = new Uint8Array(vertices)
        this.meshColor = options.mesh ? solidColor(options.mesh) : null
        if (options.colors) {
            const palette = options.colors.map((c) => solidColor(c))
            this.ramp = palette.map((c, i) => [palette.length === 1 ? 0 : i / (palette.length - 1), c] as const)
        }
        if (options.checker) this.checkerColors = [solidColor(options.checker[0]), solidColor(options.checker[1])]
        if (options.color || (!options.colors && !options.checker && !options.colorAt)) {
            this.base.fill = toPaint(options.color ?? 'blue')
        }
    }

    private compute(time: number): void {
        const { nu, nv, positions, normals, faceColors, fn, uRange, vRange, options } = this
        let o = 0
        let zMin = Infinity, zMax = -Infinity
        for (let i = 0; i <= nu; i++) {
            const u = uRange[0] + (uRange[1] - uRange[0]) * i / nu
            for (let j = 0; j <= nv; j++) {
                const v = vRange[0] + (vRange[1] - vRange[0]) * j / nv
                const p = fn(u, v, time)
                positions[o++] = p[0]
                positions[o++] = p[1]
                positions[o++] = p[2]
                if (p[2] < zMin) zMin = p[2]
                if (p[2] > zMax) zMax = p[2]
            }
        }
        const stride = nv + 1
        const vertexNormals = this.vertexNormals
        vertexNormals.fill(0)
        for (let i = 0; i < nu; i++) {
            for (let j = 0; j < nv; j++) {
                const a = (i * stride + j) * 3, b = ((i + 1) * stride + j) * 3
                const c = ((i + 1) * stride + j + 1) * 3, d = (i * stride + j + 1) * 3
                const ex = positions[c]! - positions[a]!, ey = positions[c + 1]! - positions[a + 1]!, ez = positions[c + 2]! - positions[a + 2]!
                const fx = positions[d]! - positions[b]!, fy = positions[d + 1]! - positions[b + 1]!, fz = positions[d + 2]! - positions[b + 2]!
                let nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx
                const length = Math.hypot(nx, ny, nz) || 1
                nx /= length
                ny /= length
                nz /= length
                if (options.outwardFrom) {
                    const [ox, oy, oz] = options.outwardFrom
                    const mx = (positions[a]! + positions[c]!) / 2 - ox, my = (positions[a + 1]! + positions[c + 1]!) / 2 - oy, mz = (positions[a + 2]! + positions[c + 2]!) / 2 - oz
                    if (nx * mx + ny * my + nz * mz < 0) {
                        nx = -nx
                        ny = -ny
                        nz = -nz
                    }
                }
                const f = (i * nv + j) * 3
                normals[f] = nx
                normals[f + 1] = ny
                normals[f + 2] = nz
                for (const vertex of [a / 3, b / 3, c / 3, d / 3]) {
                    vertexNormals[vertex * 3]! += nx
                    vertexNormals[vertex * 3 + 1]! += ny
                    vertexNormals[vertex * 3 + 2]! += nz
                }
                if (this.ramp || this.checkerColors || options.colorAt) {
                    let color: Rgba
                    if (options.colorAt) {
                        const mx = (positions[a]! + positions[c]!) / 2, my = (positions[a + 1]! + positions[c + 1]!) / 2, mz = (positions[a + 2]! + positions[c + 2]!) / 2
                        color = options.colorAt(mx, my, mz, (i + 0.5) / nu, (j + 0.5) / nv)
                    } else if (this.checkerColors) {
                        color = this.checkerColors[(i + j) % 2]!
                    } else {
                        const mz = (positions[a + 2]! + positions[c + 2]! + positions[b + 2]! + positions[d + 2]!) / 4
                        color = sampleStops(this.ramp!, zMax > zMin ? (mz - zMin) / (zMax - zMin) : 0)
                    }
                    faceColors[f] = color[0]
                    faceColors[f + 1] = color[1]
                    faceColors[f + 2] = color[2]
                }
            }
        }
        // Shade with normals averaged across neighbors, so curved surfaces read as smooth.
        const shading = this.shadingNormals
        for (let i = 0; i < nu; i++) {
            for (let j = 0; j < nv; j++) {
                const a = (i * stride + j) * 3, b = ((i + 1) * stride + j) * 3
                const c = ((i + 1) * stride + j + 1) * 3, d = (i * stride + j + 1) * 3
                let sx = 0, sy = 0, sz = 0
                for (const v of [a, b, c, d]) {
                    sx += vertexNormals[v]!
                    sy += vertexNormals[v + 1]!
                    sz += vertexNormals[v + 2]!
                }
                const length = Math.hypot(sx, sy, sz) || 1
                const f = (i * nv + j) * 3
                shading[f] = sx / length
                shading[f + 1] = sy / length
                shading[f + 2] = sz / length
            }
        }
    }

    emit(view: View3D, time = clock.now): void {
        const { options, nu, nv, normals, shadingNormals, faceColors, screenX, screenY, screenZ, valid } = this
        const alpha = this.objectAlpha(view) * (options.opacity ?? 1) * this.get('fillOpacity')
        if (alpha <= 0.002) return
        if (options.animate ? this.computedFor !== time : this.computedFor === -Infinity) {
            this.compute(options.animate ? time : 0)
            this.computedFor = time
        }
        const positions = this.positions
        const stride = nv + 1
        const count = (nu + 1) * (nv + 1)
        for (let i = 0; i < count; i++) {
            const k = i * 3
            if (view.project(positions[k]!, positions[k + 1]!, positions[k + 2]!)) {
                screenX[i] = view.px
                screenY[i] = view.py
                screenZ[i] = view.pz
                valid[i] = 1
            } else {
                valid[i] = 0
            }
        }
        const solid = this.ramp || this.checkerColors || options.colorAt ? null : solidOf(this.get('fill'))
        const shaded = options.shaded ?? true
        const opaque = alpha >= 0.995
        const reveal = view.measuring ? 1 : this.get('trimTo')
        const rows = Math.ceil(reveal * nu)
        const { dx, dy, dz, fx, fy, fz, distance, perspective } = view
        const camX = fx + dx * distance, camY = fy + dy * distance, camZ = fz + dz * distance
        const cull = options.cull ?? false
        const meshColor = this.meshColor
        const meshAlpha = (options.meshOpacity ?? 0.35) * alpha
        const meshWidth = (options.meshWidth ?? 1) * view.scale
        const seam = 0.55 * view.scale
        for (let i = 0; i < rows; i++) {
            for (let j = 0; j < nv; j++) {
                const a = i * stride + j, b = (i + 1) * stride + j, c = (i + 1) * stride + j + 1, d = i * stride + j + 1
                if (!valid[a] || !valid[b] || !valid[c] || !valid[d]) continue
                const f = (i * nv + j) * 3
                let facing: number
                if (perspective) {
                    const ka = a * 3, kb = b * 3, kc = c * 3, kd = d * 3
                    const mx = (positions[ka]! + positions[kb]! + positions[kc]! + positions[kd]!) * 0.25
                    const my = (positions[ka + 1]! + positions[kb + 1]! + positions[kc + 1]! + positions[kd + 1]!) * 0.25
                    const mz = (positions[ka + 2]! + positions[kb + 2]! + positions[kc + 2]! + positions[kd + 2]!) * 0.25
                    facing = normals[f]! * (camX - mx) + normals[f + 1]! * (camY - my) + normals[f + 2]! * (camZ - mz)
                } else {
                    facing = normals[f]! * dx + normals[f + 1]! * dy + normals[f + 2]! * dz
                }
                if (facing < 0 && cull) continue
                const flip = facing < 0 ? -1 : 1
                const nx = shadingNormals[f]! * flip, ny = shadingNormals[f + 1]! * flip, nz = shadingNormals[f + 2]! * flip
                let r: number, g: number, bl: number
                if (solid) {
                    r = solid[0]
                    g = solid[1]
                    bl = solid[2]
                } else {
                    r = faceColors[f]!
                    g = faceColors[f + 1]!
                    bl = faceColors[f + 2]!
                }
                if (shaded) {
                    const lit = view.shaded([nx, ny, nz], [r, g, bl, 1])
                    r = lit[0]
                    g = lit[1]
                    bl = lit[2]
                }
                const depth = (screenZ[a]! + screenZ[b]! + screenZ[c]! + screenZ[d]!) / 4
                const color = view.fogged(r, g, bl, depth)
                let ax = screenX[a]!, ay = screenY[a]!, bx = screenX[b]!, by = screenY[b]!
                let cx = screenX[c]!, cy = screenY[c]!, ex = screenX[d]!, ey = screenY[d]!
                if (opaque && !meshColor) {
                    // Growing each opaque face a little hides the seams between neighbors.
                    // Stroking every face would hide them too, at several times the cost.
                    const mx = (ax + bx + cx + ex) / 4, my = (ay + by + cy + ey) / 4
                    const grow = (x: number, y: number): number => seam / (Math.hypot(x - mx, y - my) || 1)
                    const ka = grow(ax, ay), kb = grow(bx, by), kc = grow(cx, cy), ke = grow(ex, ey)
                    ax += (ax - mx) * ka
                    ay += (ay - my) * ka
                    bx += (bx - mx) * kb
                    by += (by - my) * kb
                    cx += (cx - mx) * kc
                    cy += (cy - my) * kc
                    ex += (ex - mx) * ke
                    ey += (ey - my) * ke
                }
                const ring = polygonRing([ax, ay, bx, by, cx, cy, ex, ey])
                view.push(meshColor
                    ? fillOp([ring], color, alpha, meshColor, meshAlpha, meshWidth)
                    : fillOp([ring], color, alpha, null, 0, 0), depth)
            }
        }
    }
}

function solidOf(paint: Paint | null): Rgba {
    if (!paint) return [90, 180, 240, 1]
    return Array.isArray(paint) ? paint as unknown as Rgba : solidColor(paint as never)
}

/** A surface over any two parameters. */
export function parametricSurface(fn: ParametricFn, u: readonly [number, number], v: readonly [number, number], options: SurfaceOptions = {}): Surface3D {
    return new Surface3D(fn, u, v, options)
}

/** A height field z = f(x, y). `f` also receives time when `animate` is on. */
export function surface(f: (x: number, y: number, t: number) => number, options: SurfaceOptions & { x?: readonly [number, number]; y?: readonly [number, number] } = {}): Surface3D {
    const x = options.x ?? [-4, 4], y = options.y ?? [-4, 4]
    return new Surface3D((u, v, t) => [u, v, f(u, v, t)], x, y, { colors: options.color || options.checker || options.colorAt ? undefined : ['blue', 'teal', 'yellow'], ...options })
}

export function sphere(radius = 1, options: SurfaceOptions & { center?: Vec3 } = {}): Surface3D {
    const [cx, cy, cz] = options.center ?? [0, 0, 0]
    return new Surface3D(
        (u, v) => [cx + radius * Math.sin(v) * Math.cos(u), cy + radius * Math.sin(v) * Math.sin(u), cz + radius * Math.cos(v)],
        [0, Math.PI * 2], [0, Math.PI],
        { cull: true, resolution: [64, 40], outwardFrom: [cx, cy, cz], ...options },
    )
}

// ── Lines and points ────────────────────────────────────────────────────────

export interface Line3DStyle {
    color?: ColorInput
    /** Color ramp along the line. */
    colors?: readonly ColorInput[]
    width?: number
    opacity?: number
    glow?: number
    /** Compositing mode for the stroke and its glow. */
    blend?: BlendMode
    /** Draw over everything else in the scene. */
    onTop?: boolean
    /** Nudge toward the camera so a line lying on a surface stays visible. */
    bias?: number
    /** Background-colored occlusion understroke (`true` adds 4 px, or pass pixel padding). */
    halo?: boolean | number
}

export interface Curve3DOptions extends Line3DStyle {
    samples?: number
    /** Recompute the curve on every frame from time. */
    animate?: boolean
    /** Background-colored occlusion understroke (`true` adds 4 px, or pass pixel padding). Defaults to false. */
    halo?: boolean | number
}

export interface Vector3DOptions extends Line3DStyle {
    tip?: number
    /** Background-colored occlusion understroke (`true` adds 4 px, or pass pixel padding). Defaults to true. */
    halo?: boolean | number
}

function haloPad(halo: boolean | number | undefined, fallback: number): number {
    if (halo === false) return 0
    if (halo === true) return 4
    if (typeof halo === 'number') return halo > 0 && Number.isFinite(halo) ? halo : 0
    return fallback
}

const ON_TOP = 1e6

/** A curve in space, cut into pieces so it passes correctly in front of and behind other marks. */
export class Curve3D extends Object3D {
    private readonly samples: number
    private readonly points: Float64Array
    private readonly stops: readonly (readonly [number, Rgba])[] | null
    private computedFor = -Infinity

    constructor(private readonly f: (t: number, time: number) => Vec3, private readonly from: number, private readonly to: number, private readonly style: Curve3DOptions = {}) {
        super()
        this.samples = style.samples ?? 240
        this.points = new Float64Array((this.samples + 1) * 3)
        if (!style.animate) {
            this.compute(0)
            this.computedFor = 0
        }
        this.base.stroke = toPaint(style.color ?? 'yellow')
        this.base.strokeWidth = style.width ?? 3
        if (style.colors) {
            const palette = style.colors.map((c) => solidColor(c))
            this.stops = palette.map((c, i) => [palette.length === 1 ? 0 : i / (palette.length - 1), c] as const)
        } else {
            this.stops = null
        }
    }

    private compute(time: number): void {
        const { f, from, to, samples, points } = this
        for (let i = 0; i <= samples; i++) {
            const [x, y, z] = f(from + (to - from) * i / samples, time)
            points[i * 3] = x
            points[i * 3 + 1] = y
            points[i * 3 + 2] = z
        }
    }

    emit(view: View3D, time = clock.now): void {
        const alpha = view.measuring ? 1 : this.objectAlpha(view) * (this.style.opacity ?? 1) * this.get('strokeOpacity')
        if (alpha <= 0.002) return
        if (this.style.animate ? this.computedFor !== time : this.computedFor === -Infinity) {
            this.compute(this.style.animate ? time : 0)
            this.computedFor = time
        }
        const trim = view.measuring ? 1 : this.get('trimTo')
        const count = this.points.length / 3 - 1
        const last = Math.floor(trim * count)
        if (last < 1) return
        const firstDepth = this.points[0]! * view.dx + this.points[1]! * view.dy + this.points[2]! * view.dz
        let constantDepth = true
        for (let i = 1; i <= last; i++) {
            const depth = this.points[i * 3]! * view.dx + this.points[i * 3 + 1]! * view.dy + this.points[i * 3 + 2]! * view.dz
            if (Math.abs(depth - firstDepth) > 1e-10) { constantDepth = false; break }
        }
        // A camera-plane curve has no internal depth ordering. Emit it once so
        // coplanar marks and roundoff cannot split its stroke or glow into caps.
        const piece = constantDepth && !this.stops ? last : Math.max(2, Math.ceil(count / 72))
        const base = this.get('stroke') ?? toPaint('yellow')
        const width = this.get('strokeWidth') * view.scale
        const pad = haloPad(this.style.halo, 0) * view.scale
        const bias = this.style.onTop ? ON_TOP : this.style.bias ?? 0.12
        const glow = (this.style.glow ?? 0) * view.scale
        const blend = this.style.blend ?? 'normal'
        const glowPath: Ring[] = []
        let glowDepth = Infinity, glowScale = 0, glowCount = 0, glowColorDepth = 0
        for (let start = 0; start < last; start += piece) {
            const end = Math.min(last, start + piece)
            const coords: Vec[] = []
            let depth = 0
            let scale = 0
            let drawn = 0
            for (let i = start; i <= end; i++) {
                if (!view.project(this.points[i * 3]!, this.points[i * 3 + 1]!, this.points[i * 3 + 2]!)) continue
                coords.push([view.px, view.py])
                depth += view.pz
                scale += view.ps
                drawn++
            }
            if (drawn < 2) continue
            depth /= drawn
            scale /= drawn
            const rgb = this.stops ? sampleStops(this.stops, (start + end) / 2 / count) : solidOf(base)
            const color = view.fogged(rgb[0], rgb[1], rgb[2], depth)
            const seg: Path = [chain(coords)]
            if (!view.measuring && glow > 0 && !this.stops) {
                glowPath.push(seg[0]!)
                glowDepth = Math.min(glowDepth, depth)
                glowColorDepth += depth
                glowScale += scale
                glowCount++
            }
            if (!view.measuring && pad > 0) {
                view.push(strokePiece(this, start, true, strokeOp(seg, view.fogColor, alpha, (width + pad) * scale, 0, 'round')), depth + bias - 0.002)
            }
            // Palette curves retain local glow colors. A single solid blur
            // would flatten the ramp to its midpoint color.
            view.push(strokePiece(this, start, false, strokeOp(seg, color, alpha, width * scale, this.stops ? glow : 0, 'round', blend)), depth + bias)
        }
        if (glowCount > 0) {
            // One blurred mask avoids bright caps at every tessellation joint.
            // Keep this decorative understroke behind the deepest core fragment:
            // occluders can suppress glow, but cannot expose a hidden curve.
            const rgb = solidOf(base)
            const color = view.fogged(rgb[0], rgb[1], rgb[2], glowColorDepth / glowCount)
            const op = strokeOp(glowPath, color, 0, width * glowScale / glowCount, glow, 'round', blend)
            // The renderer takes glow strength from max(fillAlpha, strokeAlpha).
            // There is no fill and the core stroke is transparent in this pass.
            view.push({ ...op, fillAlpha: alpha }, glowDepth + bias - 0.004)
        }
    }
}

function chain(points: readonly Vec[]): Ring {
    const p = new Float64Array(2 + (points.length - 1) * 6)
    p[0] = points[0]![0]
    p[1] = points[0]![1]
    let o = 2
    for (let i = 1; i < points.length; i++) {
        const a = points[i - 1]!, b = points[i]!
        p[o++] = a[0] + (b[0] - a[0]) / 3
        p[o++] = a[1] + (b[1] - a[1]) / 3
        p[o++] = a[0] + (b[0] - a[0]) * 2 / 3
        p[o++] = a[1] + (b[1] - a[1]) * 2 / 3
        p[o++] = b[0]
        p[o++] = b[1]
    }
    return { p, closed: false, straight: true }
}

export function curve3d(f: (t: number, time: number) => Vec3, from: number, to: number, style: Curve3DOptions = {}): Curve3D {
    return new Curve3D(f, from, to, style)
}

/** A straight line in space. Ends can be functions, so it can follow moving points. */
export class Line3D extends Object3D {
    constructor(
        private readonly a: Reactive3,
        private readonly b: Reactive3,
        private readonly style: Line3DStyle & { pieces?: number } = {},
    ) {
        super()
        this.base.stroke = toPaint(style.color ?? 'ink')
        this.base.strokeWidth = style.width ?? 2.5
    }

    emit(view: View3D): void {
        const alpha = view.measuring ? 1 : this.objectAlpha(view) * (this.style.opacity ?? 1) * this.get('strokeOpacity')
        if (alpha <= 0.002) return
        const a = read3(this.a), b = read3(this.b)
        const depthSpan = (b[0] - a[0]) * view.dx + (b[1] - a[1]) * view.dy + (b[2] - a[2]) * view.dz
        const pieces = Math.abs(depthSpan) < 1e-10 ? 1 : this.style.pieces ?? 14
        const trim = view.measuring ? 1 : this.get('trimTo')
        const base = solidOf(this.get('stroke'))
        const width = this.get('strokeWidth') * view.scale
        const pad = haloPad(this.style.halo, 0) * view.scale
        const bias = this.style.onTop ? ON_TOP : this.style.bias ?? 0
        const glow = (this.style.glow ?? 0) * view.scale
        const blend = this.style.blend ?? 'normal'
        const glowPath: Ring[] = []
        let glowDepth = Infinity, glowScale = 0, glowCount = 0, glowColorDepth = 0
        for (let i = 0; i < pieces; i++) {
            const t0 = (i / pieces) * trim, t1 = ((i + 1) / pieces) * trim
            if (!view.project(a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0, a[2] + (b[2] - a[2]) * t0)) continue
            const x0 = view.px, y0 = view.py, z0 = view.pz, s0 = view.ps
            if (!view.project(a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1, a[2] + (b[2] - a[2]) * t1)) continue
            const depth = (z0 + view.pz) / 2
            const sMid = (s0 + view.ps) / 2
            const color = view.fogged(base[0], base[1], base[2], depth)
            const seg: Path = [lineRing(x0, y0, view.px, view.py)]
            if (!view.measuring && glow > 0) {
                glowPath.push(seg[0]!)
                glowDepth = Math.min(glowDepth, depth)
                glowColorDepth += depth
                glowScale += sMid
                glowCount++
            }
            if (!view.measuring && pad > 0) {
                view.push(strokePiece(this, i, true, strokeOp(seg, view.fogColor, alpha, (width + pad) * sMid, 0, 'round')), depth + bias - 0.002)
            }
            // Opaque caps can overlap without changing intensity. This also
            // closes raster cracks where fog or an occluder prevents joining.
            view.push(strokePiece(this, i, false, strokeOp(seg, color, alpha, width * sMid, 0, alpha >= 1 ? 'round' : 'butt', blend)), depth + bias)
        }
        if (glowCount > 0) {
            const color = view.fogged(base[0], base[1], base[2], glowColorDepth / glowCount)
            const op = strokeOp(glowPath, color, 0, width * glowScale / glowCount, glow, 'round', blend)
            view.push({ ...op, fillAlpha: alpha }, glowDepth + bias - 0.004)
        }
    }
}

export function line3d(a: Reactive3, b: Reactive3, style: Line3DStyle & { pieces?: number } = {}): Line3D {
    return new Line3D(a, b, style)
}

/** An arrow in space. The head always faces the camera, so it reads from any angle. */
export class Vector3D extends Line3D {
    private readonly from3: Reactive3
    private readonly to3: Reactive3
    private readonly tipSize: number
    private readonly tipBias: number
    private readonly tipOpacity: number | undefined
    private readonly tipGlow: number
    private readonly tipBlend: BlendMode
    private readonly haloSetting: boolean | number | undefined

    constructor(from: Reactive3, to: Reactive3, style: Vector3DOptions = {}) {
        super(from, () => {
            // The shaft stops a little short, so its end never pokes through the head.
            const a = read3(from), b = read3(to)
            const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1
            const pull = Math.min(0.9, 0.22 / length)
            return [b[0] - (b[0] - a[0]) * pull, b[1] - (b[1] - a[1]) * pull, b[2] - (b[2] - a[2]) * pull]
        }, { color: 'yellow', width: 4, halo: true, ...style })
        this.from3 = from
        this.to3 = to
        this.tipSize = style.tip ?? 24
        this.tipOpacity = style.opacity
        this.tipGlow = style.glow ?? 0
        this.tipBlend = style.blend ?? 'normal'
        this.haloSetting = style.halo
        // The head sorts with its shaft, so an arrow drawn on top keeps its head.
        this.tipBias = style.onTop ? ON_TOP : style.bias ?? 0
    }

    override emit(view: View3D): void {
        super.emit(view)
        const trim = view.measuring ? 1 : this.get('trimTo')
        if (trim < 0.98) return
        const a = read3(this.from3), b = read3(this.to3)
        const alpha = view.measuring ? 1 : this.objectAlpha(view) * (this.tipOpacity ?? 1) * this.get('strokeOpacity')
        if (alpha <= 0.002) return
        if (!view.project(a[0], a[1], a[2])) return
        const ax = view.px, ay = view.py
        if (!view.project(b[0], b[1], b[2])) return
        const bx = view.px, by = view.py, depth = view.pz, s = view.ps
        const length = Math.hypot(bx - ax, by - ay) || 1
        const ux = (bx - ax) / length, uy = (by - ay) / length
        const size = this.tipSize * view.scale * s
        const half = size * 0.42
        const rgb = solidOf(this.get('stroke'))
        const color = view.fogged(rgb[0], rgb[1], rgb[2], depth)
        const ring = polygonRing([bx, by, bx - ux * size - uy * half, by - uy * size + ux * half, bx - ux * size + uy * half, by - uy * size - ux * half])
        const tipHalo = haloPad(this.haloSetting, 4) * view.scale
        if (!view.measuring && tipHalo > 0) {
            view.push(strokeOp([ring], view.fogColor, alpha, tipHalo * s, 0, 'round'), depth + 0.008 + this.tipBias)
        }
        view.push(fillOp([ring], color, alpha, null, 0, 0, this.tipGlow * view.scale, this.tipBlend), depth + 0.01 + this.tipBias)
    }
}

export function vector3d(from: Reactive3, to: Reactive3, style: Vector3DOptions = {}): Vector3D {
    return new Vector3D(from, to, style)
}

export interface Points3DStyle {
    color?: ColorInput
    /** Per-point color. */
    colorAt?: (index: number, point: Vec3) => ColorInput
    /** Radius in stage pixels at the focus. */
    radius?: number
    opacity?: number
    /** Gaussian glow radius around each point, in stage pixels. */
    glow?: number
    /** Compositing mode for each point and its glow. */
    blend?: BlendMode
    onTop?: boolean
    /** Nudge toward the camera so a point resting on a surface is not cut by it. */
    bias?: number
    /** Soft ring around each point. */
    halo?: number
}

/** Points in space. Pass a function to move them. They shrink with distance and sort with everything else. */
export class Points3D extends Object3D {
    constructor(private readonly source: readonly Vec3[] | (() => readonly Vec3[]), private readonly style: Points3DStyle = {}) {
        super()
        this.base.fill = toPaint(style.color ?? 'yellow')
    }

    emit(view: View3D): void {
        const alpha = this.objectAlpha(view) * (this.style.opacity ?? 1) * this.get('fillOpacity')
        if (alpha <= 0.002) return
        const points = typeof this.source === 'function' ? this.source() : this.source
        const radius = (this.style.radius ?? 8) * view.scale
        const trim = view.measuring ? 1 : this.get('trimTo')
        const shown = Math.ceil(points.length * trim)
        const base = solidOf(this.get('fill'))
        const bias = this.style.onTop ? ON_TOP : this.style.bias ?? 0
        const glow = (this.style.glow ?? 0) * view.scale
        const blend = this.style.blend ?? 'normal'
        for (let i = 0; i < shown; i++) {
            const point = points[i]!
            if (!view.project(point[0], point[1], point[2])) continue
            const rgb = this.style.colorAt ? solidColor(this.style.colorAt(i, point)) : base
            const color = view.fogged(rgb[0], rgb[1], rgb[2], view.pz)
            const r = radius * view.ps
            if (this.style.halo) {
                view.push(fillOp([circleRing(view.px, view.py, r * (1 + this.style.halo))], color, alpha * 0.18, null, 0, 0, 0, blend), view.pz + bias - 0.001)
            }
            view.push(fillOp([circleRing(view.px, view.py, r)], color, alpha, null, 0, 0, glow, blend), view.pz + bias)
        }
    }
}

export function points3d(points: readonly Vec3[] | (() => readonly Vec3[]), style: Points3DStyle = {}): Points3D {
    return new Points3D(points, style)
}

/** One point in space, as a convenience over points3d. */
export function point3d(point: Reactive3, style: Points3DStyle = {}): Points3D {
    return new Points3D(() => [read3(point)], style)
}

/** The path a moving point has taken, with a fading tail. Scrubs correctly in both directions. */
export class Trail3D extends Object3D {
    private readonly cache = new Map<number, Vec3>()

    constructor(
        private readonly point: () => Vec3,
        private readonly from: number,
        private readonly to: number,
        private readonly style: Line3DStyle & { tail?: number; rate?: number; fade?: number } = {},
    ) {
        super()
        this.base.stroke = toPaint(style.color ?? 'yellow')
        this.base.strokeWidth = style.width ?? 3
    }

    private sample(index: number, rate: number): Vec3 {
        const cached = this.cache.get(index)
        if (cached) return cached
        const saved = clock.now
        clock.now = this.from + index / rate
        let value: Vec3
        try {
            value = this.point()
        } finally {
            clock.now = saved
        }
        if (clock.mode === 'render') this.cache.set(index, value)
        return value
    }

    emit(view: View3D, time = clock.now): void {
        if (time <= this.from) return
        const alpha = this.objectAlpha(view) * (this.style.opacity ?? 1)
        const rate = this.style.rate ?? 30
        const end = Math.min(time, this.to)
        const tail = this.style.tail
        const start = tail !== undefined ? Math.max(this.from, end - tail) : this.from
        const i0 = Math.ceil((start - this.from) * rate), i1 = Math.floor((end - this.from) * rate)
        if (i1 - i0 < 1) return
        const width = this.get('strokeWidth') * view.scale
        const base = solidOf(this.get('stroke'))
        const fade = this.style.fade ?? (tail !== undefined ? 0 : 1)
        const bias = this.style.onTop ? ON_TOP : this.style.bias ?? 0
        const glow = (this.style.glow ?? 0) * view.scale
        const blend = this.style.blend ?? 'normal'
        // Keep only the samples where the point moved. A point that waits and then travels
        // still gets every piece on the part it travelled, so each piece sorts by its own depth.
        const moved: Vec3[] = []
        let last: Vec3 | null = null
        for (let k = i0; k <= i1; k++) {
            const p = this.sample(k, rate)
            if (last && Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) + Math.abs(p[2] - last[2]) < 1e-9) continue
            moved.push(p)
            last = p
        }
        const span = moved.length - 1
        if (span < 1) return
        const piece = Math.max(1, Math.ceil(span / 48))
        for (let i = 0; i < span; i += piece) {
            const coords: Vec[] = []
            let depth = 0
            let scale = 0
            for (let k = i; k <= Math.min(span, i + piece); k++) {
                const p = moved[k]!
                if (!view.project(p[0], p[1], p[2])) continue
                coords.push([view.px, view.py])
                depth += view.pz
                scale += view.ps
            }
            if (coords.length < 2) continue
            depth /= coords.length
            scale /= coords.length
            const fraction = Math.min(1, (i + piece / 2) / span)
            const light = fade + (1 - fade) * Math.pow(fraction, 1.6)
            const color = view.fogged(base[0], base[1], base[2], depth)
            view.push(strokeOp([chain(coords)], color, alpha * light, width * scale, glow, 'butt', blend), depth + bias)
        }
    }
}

export function trail3d(point: () => Vec3, from: number, to: number, style: Line3DStyle & { tail?: number; rate?: number; fade?: number } = {}): Trail3D {
    return new Trail3D(point, from, to, style)
}

// ── Axes, grid, and labels ──────────────────────────────────────────────────

export interface Axes3DOptions {
    x?: readonly [number, number]
    y?: readonly [number, number]
    z?: readonly [number, number]
    step?: number
    color?: ColorInput
    width?: number
    /** Labels at the axis tips. Pass false to leave them off. */
    labels?: boolean | readonly [string, string, string]
    labelSize?: number
    numbers?: boolean
    /** The font of the numbers. Defaults to the font of the film. The names of the axes are math. */
    font?: TextOptions['font']
    ticks?: boolean
    /** Pull toward the camera, so axes lying in a surface do not break into dashes. */
    bias?: number
    onTop?: boolean
}

/** Three axes with ticks and tips. */
export class Axes3D extends Object3D {
    private readonly ranges: readonly (readonly [number, number])[]
    private readonly step: number
    private readonly tags: readonly Node[]
    private readonly numberNodes: { node: Node; at: Vec3 }[] = []

    constructor(private readonly options: Axes3DOptions = {}) {
        super()
        this.ranges = [options.x ?? [-4, 4], options.y ?? [-4, 4], options.z ?? [-2.5, 2.5]]
        this.step = options.step ?? 1
        this.base.stroke = toPaint(options.color ?? 'dim')
        this.base.strokeWidth = options.width ?? 2
        const size = options.labelSize ?? 34
        const names = options.labels === false ? null : Array.isArray(options.labels) ? options.labels : ['x', 'y', 'z']
        this.tags = names ? names.map((name) => tex(name as string, { size, display: false, color: 'ink' })) : []
        if (options.numbers) {
            const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const
            this.ranges.forEach((range, axis) => {
                for (const value of stepsBetween(range[0], range[1], this.step)) {
                    if (value === 0) continue
                    const at: Vec3 = [axes[axis]![0] * value, axes[axis]![1] * value, axes[axis]![2] * value]
                    this.numberNodes.push({ node: text(String(value), { size: 18, font: options.font, color: 'dim' }), at })
                }
            })
        }
    }

    emit(view: View3D): void {
        const alpha = view.measuring ? 1 : this.objectAlpha(view) * this.get('strokeOpacity')
        if (alpha <= 0.002) return
        const trim = view.measuring ? 1 : this.get('trimTo')
        const rgb = solidOf(this.get('stroke'))
        const width = this.get('strokeWidth') * view.scale
        const unitVectors = [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const
        const bias = this.options.onTop ? ON_TOP : this.options.bias ?? 0.4
        this.ranges.forEach((range, axis) => {
            const u = unitVectors[axis]!
            const pieces = 16
            const low = range[0], high = low + (range[1] - low) * trim
            for (let i = 0; i < pieces; i++) {
                const a = low + (high - low) * i / pieces, b = low + (high - low) * (i + 1) / pieces
                if (!view.project(u[0] * a, u[1] * a, u[2] * a)) continue
                const x0 = view.px, y0 = view.py, z0 = view.pz
                if (!view.project(u[0] * b, u[1] * b, u[2] * b)) continue
                const depth = (z0 + view.pz) / 2
                view.push(strokeOp([lineRing(x0, y0, view.px, view.py)], view.fogged(rgb[0], rgb[1], rgb[2], depth), alpha, width, 0, 'butt'), depth + bias)
            }
            if (this.options.ticks ?? true) {
                for (const value of stepsBetween(range[0], high, this.step)) {
                    if (value === 0) continue
                    if (!view.project(u[0] * value, u[1] * value, u[2] * value)) continue
                    const cx = view.px, cy = view.py, depth = view.pz
                    const size = 5 * view.ps * view.scale
                    const ring: Ring = lineRing(cx - (axis === 2 ? size : 0), cy - (axis === 2 ? 0 : size), cx + (axis === 2 ? size : 0), cy + (axis === 2 ? 0 : size))
                    view.push(strokeOp([ring], view.fogged(rgb[0], rgb[1], rgb[2], depth), alpha, width * 0.8, 0, 'butt'), depth + bias)
                }
            }
            if (trim > 0.98 && view.project(u[0] * range[1], u[1] * range[1], u[2] * range[1])) {
                const tipX = view.px, tipY = view.py, depth = view.pz
                const back = range[1] - 0.2
                if (view.project(u[0] * back, u[1] * back, u[2] * back)) {
                    const length = Math.hypot(tipX - view.px, tipY - view.py) || 1
                    const ux = (tipX - view.px) / length, uy = (tipY - view.py) / length
                    const size = 14 * view.scale, half = size * 0.42
                    const ring = polygonRing([tipX, tipY, tipX - ux * size - uy * half, tipY - uy * size + ux * half, tipX - ux * size + uy * half, tipY - uy * size - ux * half])
                    view.push(fillOp([ring], view.fogged(rgb[0], rgb[1], rgb[2], depth), alpha, null, 0, 0), depth + bias)
                }
            }
        })
    }

    override labelsNow(view: View3D): Node[] {
        const alpha = this.get('opacity') * this.get('strokeOpacity')
        if (alpha <= 0.002 || this.get('trimTo') < 0.9) return []
        const out: Node[] = []
        const unitVectors = [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const
        this.tags.forEach((tag, axis) => {
            const u = unitVectors[axis]!
            const reach = this.ranges[axis]![1] + 0.35
            const at = view.screen(u[0] * reach, u[1] * reach, u[2] * reach)
            if (at) {
                tag.at(at)
                tag.set('opacity', alpha)
                out.push(tag)
            }
        })
        for (const { node, at } of this.numberNodes) {
            const screen = view.screen(at[0], at[1], at[2])
            if (screen) {
                node.at(screen[0] + 12, screen[1] + 14)
                node.set('opacity', alpha)
                out.push(node)
            }
        }
        return out
    }
}

export function axes3d(options: Axes3DOptions = {}): Axes3D {
    return new Axes3D(options)
}

export interface GridPlaneOptions {
    x?: readonly [number, number]
    y?: readonly [number, number]
    z?: number
    step?: number
    color?: ColorInput
    width?: number
    opacity?: number
}

/** A hairline grid on a horizontal plane, to ground a scene. */
export class GridPlane3D extends Object3D {
    constructor(private readonly options: GridPlaneOptions = {}) {
        super()
        this.base.stroke = toPaint(options.color ?? 'grid')
        this.base.strokeWidth = options.width ?? 1.2
    }

    emit(view: View3D): void {
        const alpha = this.objectAlpha(view) * (this.options.opacity ?? 1) * this.get('strokeOpacity')
        if (alpha <= 0.002) return
        const [x0, x1] = this.options.x ?? [-5, 5]
        const [y0, y1] = this.options.y ?? [-5, 5]
        const z = this.options.z ?? 0
        const step = this.options.step ?? 1
        const rgb = solidOf(this.get('stroke'))
        const width = this.get('strokeWidth') * view.scale
        const trim = view.measuring ? 1 : this.get('trimTo')
        const run = (ax: number, ay: number, bx: number, by: number) => {
            const pieces = 10
            for (let i = 0; i < pieces; i++) {
                const t0 = (i / pieces) * trim, t1 = ((i + 1) / pieces) * trim
                if (!view.project(ax + (bx - ax) * t0, ay + (by - ay) * t0, z)) continue
                const px = view.px, py = view.py, pz = view.pz
                if (!view.project(ax + (bx - ax) * t1, ay + (by - ay) * t1, z)) continue
                const depth = (pz + view.pz) / 2
                view.push(strokeOp([lineRing(px, py, view.px, view.py)], view.fogged(rgb[0], rgb[1], rgb[2], depth), alpha, width, 0, 'butt'), depth - 0.05)
            }
        }
        for (const x of stepsBetween(x0, x1, step)) run(x, y0, x, y1)
        for (const y of stepsBetween(y0, y1, step)) run(x0, y, x1, y)
    }
}

export function gridPlane3d(options: GridPlaneOptions = {}): GridPlane3D {
    return new GridPlane3D(options)
}

export interface Label3DOptions {
    size?: number
    color?: ColorInput
    /** A label is math by default. Pass false for plain text. */
    math?: boolean
    /** The font of a plain label. Defaults to the font of the film. */
    font?: TextOptions['font']
    offset?: Vec
}

/** A label pinned to a point in space. It always faces the camera. */
export class Label3D extends Object3D {
    private readonly content: Node

    constructor(content: string | Node, private readonly position: Reactive3, options: Label3DOptions = {}) {
        super()
        if (typeof content !== 'string') oneNode('label3d', content, 'the content')
        this.content = typeof content === 'string'
            ? options.math === false
                ? text(content, { size: options.size ?? 28, font: options.font, color: options.color ?? 'ink' })
                : tex(content, { size: options.size ?? 32, color: options.color ?? 'ink', display: false })
            : content
        this.offset = options.offset ?? [0, 0]
    }

    private readonly offset: Vec

    emit(): void {
        // Labels draw through labelsNow.
    }

    override labelsNow(view: View3D): Node[] {
        const alpha = this.get('opacity')
        if (alpha <= 0.002) return []
        const p = read3(this.position)
        const at = view.screen(p[0], p[1], p[2])
        if (!at) return []
        const node = this.content.mounted ? this.content.clone() : this.content
        const savedOpacity = node.base.opacity
        node.at(at[0] + this.offset[0], at[1] + this.offset[1])
        node.set('opacity', savedOpacity * alpha * this.get('trimTo'))
        if (!this.content.mounted && clock.mode !== 'render') node.base.opacity = savedOpacity
        return [node]
    }
}

export function label3d(content: string | Node, position: Reactive3, options: Label3DOptions = {}): Label3D {
    return new Label3D(content, position, options)
}
