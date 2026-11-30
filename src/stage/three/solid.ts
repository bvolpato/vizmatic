/**
 * Solids: meshes in space with a light, shadows and materials, drawn as a picture. Each pixel has its own depth, so
 * parts go through each other in the right order, and its own light, so a round thing is round. The GPU of a browser
 * draws the picture (see gpu/). Where there is none, it is made in plain numbers, and each machine draws the same one.
 */
import { Node, objectName } from '../node'
import type { Block } from '../layout'
import type { ColorInput } from '../color'
import { apply, matScale, rectPath, type Vec } from '../geometry'
import { clock, notInShot, spending, standsIn } from '../track'
import type { ShaderCamera } from '../shader'
import { isSharp } from '../camera-path'
import { sub } from './solid-geometry'
import { checkKeys, read, shown } from './solid-light'
import { isPart, type Moving, type Part3D } from './solid-part'
import { drawSolids, viewOf, type Picture3D } from './solid-picture'
import type { FilmSolids, SolidsBy, SolidsScene } from '../solids'
import { solidImage } from './gpu/data'
import { Field3D } from './gpu/field'
import { readSolids, type Gpu3DOptions } from './gpu/frame'
import type { Vec3 } from './index'

export { floor3d, instances3d, Instances3D, isUpright, Part3D, part3d, rig3d, type Floor3DOptions, type Instance3D, type Material3D } from './solid-part'
export { drawSolids, type Picture3D } from './solid-picture'

/** A lamp. Each lamp, or the list of them, can be a function of the time. */
export interface Light3D {
    /** Where it is, in units of the scene. */
    at: Vec3
    /** How far its light goes. At a third of this, and with a strength of 1, a surface that looks to the lamp has its own color. */
    reach: number
    /** Defaults to a warm white. */
    color?: ColorInput
    /** Defaults to 1. */
    strength?: number
    /** How large the thing is that gives the light, from its middle to its side. A large one is softer: on a surface, in a mirror, and at the edge of its shadow. Defaults to a thirtieth of the reach. */
    size?: number
    /** Two corners of a box that the light stays in, such as the walls of a room. */
    within?: readonly [Vec3, Vec3]
    /** The point that it looks at, for a lamp with a shade. Without it, its light goes to all sides. */
    aim?: Vec3
    /** How wide the light of a lamp with an aim is, from side to side, in radians. Defaults to 0.9. */
    cone?: number
    /** How much of its light comes back from the things around it, and is also where the lamp does not look. It has no shadow, so it goes through walls too: `within` keeps it. From 0 to 1. Defaults to 0.1. */
    bounce?: number
    /** It throws a soft shadow. Each lamp of a scene can on a GPU, and one of them on the CPU. */
    shadow?: boolean
}

export interface Solid3DOptions extends Gpu3DOptions {
    /** The place of the camera, in units of the scene. z is up. */
    eye: Moving<Vec3>
    target: Moving<Vec3>
    /** Give `camera` in the place of eye, target, roll, lens, center, focus and aperture: see `Solid3DCameraOptions`. */
    camera?: undefined
    /** Turn the camera around its own line of sight, in radians. */
    roll?: Moving<number>
    /** How long the lens is, in stage pixels. 1680 is a normal view. */
    lens?: Moving<number>
    /** Where on the stage the target is, from the place of the node. */
    center?: Moving<Vec>
    /** The size of the picture on the stage. Defaults to the frame. */
    width?: number
    height?: number
    /** Pixels of the picture for each pixel of the stage. 2 is sharp at 3840 by 2160. Defaults to 2. */
    detail?: number
    /** A light that is far away, with a shadow. Null is no sun. */
    sun?: Moving<{ from: Vec3; color?: ColorInput; strength?: number } | null>
    /** Lamps: lights that have a place, such as a lamp in a room or a window of light over a product. */
    lights?: Moving<readonly Moving<Light3D>[]>
    /** A light behind the things that gives them a bright edge: true, or its color, its strength and the direction that it comes from. With no direction, it is behind them for each camera. */
    rim?: Moving<boolean | { color?: ColorInput; strength?: number; from?: Vec3 } | null>
    /** The light from above, from the side and from below, and what a metal reflects. */
    sky?: Moving<{ top?: ColorInput; horizon?: ColorInput; ground?: ColorInput; strength?: number }>
    /** Distance in which the color of the air takes over, and that color. */
    fog?: Moving<{ color: ColorInput; from: number; to: number } | null>
    /** How light the picture is. At 1, a surface that looks to the sun has its own color. */
    exposure?: Moving<number>
    /** What becomes of the light on its way to the screen. 'plain' keeps the colors that you give. 'film' has the contrast of a film, and bright colors go to a warm white. Defaults to 'plain'. */
    tone?: 'plain' | 'film'
    /** How dark corners and folds are, from 0 to 1, and how far their dark reaches, in units of the scene. Defaults to 0.6 and 0.2. */
    corners?: number | { strength?: number; reach?: number }
    /** How soft the edge of a shadow is, in units of the scene. Defaults to 0.03. */
    soft?: number
    /** How long the shutter is open, in seconds, so that what moves has a blur, also when it is the camera that moves. 1 / 50 is a normal camera. Defaults to 0. A `rig3d` can have a shutter of its own. */
    shutter?: number
    /** Samples in each direction of a pixel, for edges. Defaults to 2. */
    smooth?: number
}

const CAMERA = ['eye', 'target', 'roll', 'lens', 'center', 'focus', 'aperture'] as const

/** The options of a scene with the camera of a shader. */
export interface Solid3DCameraOptions extends Omit<Solid3DOptions, typeof CAMERA[number] | 'camera'> {
    /** The camera as a shader has it, such as a `cameraPath`: an eye, a target, a lens and the rest, or a function of the time that gives them. */
    camera: Moving<ShaderCamera>
}

/** The options with the values of the camera in the place of the camera. */
function withCamera(given: Solid3DOptions | Solid3DCameraOptions): Solid3DOptions {
    if (given.camera === undefined) return given as Solid3DOptions
    const { camera, ...rest } = given
    for (const key of CAMERA) if (key in rest) throw new Error(`solid3d: there is a camera and also ${key}. The camera has its ${key}: leave ${key} out, or leave the camera out`)
    if (typeof camera !== 'function' && (typeof camera !== 'object' || camera === null)) throw new Error(`solid3d: the camera is ${shown(camera)}. Give { eye: [0, -6, 3], target: [0, 0, 1] }, a cameraPath, or a function of the time`)
    const at = (time: number): ShaderCamera => {
        const view = read(camera, time)
        for (const key of Object.keys(view)) if (!CAMERA.includes(key as typeof CAMERA[number])) throw new Error(`solid3d: the camera has no ${key}. It has ${CAMERA.join(', ')}`)
        return view
    }
    // A camera that is a function can open its lens at any time.
    const opens = typeof camera === 'function' ? !isSharp(camera) : camera.aperture !== undefined
    return {
        ...rest, eye: (time) => read(at(time).eye, time), target: (time) => read(at(time).target, time), roll: (time) => read(at(time).roll ?? 0, time), lens: (time) => read(at(time).lens ?? 1680, time),
        center: (time) => read(at(time).center ?? ([0, 0] as const), time),
        ...(opens ? { aperture: (time: number) => read(at(time).aperture ?? 0, time), focus: (time: number) => { const { focus, target } = at(time); return read<number | Vec3>(focus ?? target, time) } } : {}),
    }
}

/** What is known of a lens before a frame is drawn: what nothing blurs, the CPU can draw as well. A function says what it has now. */
function opensAtFirst({ aperture, camera }: Solid3DOptions | (Solid3DCameraOptions & { aperture?: undefined })): boolean {
    if (camera === undefined) return aperture !== undefined
    if (typeof camera !== 'function') return camera.aperture !== undefined
    if (isSharp(camera)) return false
    try { return camera(clock.now).aperture !== undefined } catch { return true }
}

/**
 * The light of a studio, for a picture of a product in a dark room: a soft key light, a light behind the thing, and a dark
 * sky. `size` is about how wide the thing is, in units of the scene. Add `floor3d()` and, for a lamp, `lights`.
 */
export function studio3d({ size = 4 }: { size?: number } = {}): Pick<Solid3DOptions, 'tone' | 'sun' | 'sky' | 'rim' | 'soft' | 'corners'> {
    if (!(Number.isFinite(size) && size > 0)) throw new Error(`studio3d: the size is ${shown(size)}. Give about how wide the thing is, in units of the scene, such as 4`)
    return {
        tone: 'film', sun: { from: [-0.5, 0.35, 0.9], color: '#cfe0ff', strength: 0.75 }, sky: { top: '#39465f', horizon: '#141922', ground: '#050608', strength: 0.5 }, rim: true,
        soft: size / 40, corners: { strength: 0.7, reach: size / 25 },
    }
}

const KEYS: readonly (keyof Solid3DOptions)[] = ['eye', 'target', 'roll', 'lens', 'center', 'camera', 'width', 'height', 'detail', 'sun', 'lights', 'rim', 'sky', 'fog', 'exposure', 'tone', 'corners', 'soft', 'shutter', 'smooth', 'focus', 'aperture', 'air', 'samples']

/** Put a scene that the callback of a film makes in the list of the film. Its number there is the same in each process. Null for another scene. */
function numberOf(scene: Solid3D): number | null {
    const solids = clock.mode === 'compile' ? clock.canvas?.solids : undefined
    if (!solids) return null
    const index = solids.scenes.push(scene) - 1
    return solids.shot ? solids.shot.number + index - solids.shot.first : index
}
/** Keep what a scene needs that is not in the list of its film. */
function noteSolids(solids: FilmSolids, { gpuOnly }: SolidsScene): void {
    const known = solids.others ??= { must: [], may: [] }
    for (const name of ['must', 'may'] as const) for (const one of gpuOnly[name]) if (!known[name].includes(one)) known[name].push(one)
}
let inFrame = 0, others = 0
/** A scene that is in no list, such as one that a drawing makes for each frame, has its place in the frame: -1, -2 and so on. */
function otherOf(): number {
    if (inFrame !== clock.frame) { inFrame = clock.frame; others = 0 }
    return --others
}

/** A scene of solids on the stage. */
export class Solid3D extends Node {
    readonly parts: Part3D[] = []
    readonly size: readonly [number, number]
    private last: { time: number; picture: Picture3D | null } | null = null
    private shown: { time: number; part: typeof clock.part; by: SolidsBy; made: ReturnType<typeof solidImage> } | null = null
    private shadows = 0
    /** The lens blurs what is out of focus, as far as it is known. */
    private opens: boolean
    private number: number | null

    readonly options: Solid3DOptions

    constructor(given: Solid3DOptions | Solid3DCameraOptions) {
        checkKeys('solid3d', given, KEYS)
        const options = withCamera(given)
        const width = options.width ?? clock.canvas?.width ?? 1920, height = options.height ?? clock.canvas?.height ?? 1080
        super(rectPath(-width / 2, -height / 2, width, height))
        this.options = options
        this.opens = opensAtFirst(given)
        this.size = [width, height]
        this.number = numberOf(this)
        objectName(this, 'solids')
        this.rawOps = function (this: Solid3D, matrix, alpha, ops, blend) {
            const { shown } = this, late = shown?.made && shown.part === clock.part && standsIn(shown.time) ? shown.made : null
            if (late) readSolids(this.parts, this.options, clock.now)
            const picture = late ?? this.imageAt(clock.now)
            if (!picture) return
            const [a, b, c, d, e, f] = matrix
            ops.push({
                kind: 'image', image: picture.image,
                matrix: [a, b, c, d, e + a * picture.x + c * picture.y, f + b * picture.x + d * picture.y],
                alpha, blend: this.get('blend') !== 'normal' ? this.get('blend') : (blend ?? 'normal'), node: this,
            })
        } as Node['rawOps']
    }

    /** Add parts and rigs to the scene. A node, such as a label, is drawn over the picture. */
    override add(...items: (Part3D | Node | Block)[]): this {
        if (this.mounted) notInShot(() => 'solids that are on the stage')
        for (const item of items) {
            if (item instanceof Node || (item && typeof item === 'object' && 'nodes' in item)) super.add(item)
            else {
                this.parts.push(isPart('solid3d', item))
                item.rig = null
            }
        }
        this.last = this.shown = null
        return this
    }

    /** A copy with parts of its own. Meshes and materials are shared. */
    override clone(): this {
        const copy = super.clone()
        ;(copy as { parts: Part3D[] }).parts = this.parts.map((part) => part.clone())
        copy.last = copy.shown = null
        copy.number = numberOf(copy)
        return copy
    }

    /** The picture at a time for the stage: one that a GPU draws, with the pixels of the CPU where nobody chose one of the two. */
    private imageAt(time: number): ReturnType<typeof solidImage> {
        const by = clock.canvas?.solids?.by ?? 'auto'
        if (this.shown?.time !== time || this.shown.part !== clock.part || this.shown.by !== by) {
            const { must, may } = this.gpuOnly, { number = null } = this
            this.shown = { time, part: clock.part, by, made: spending(this.label || 'solid3d', 'solids', () => solidImage(number ?? otherOf(), this.parts, this.options, this.size[0], this.size[1], time, by, must.length + may.length === 0)) }
            this.shadows = Math.max(this.shadows, this.shown.made?.shadows ?? 0)
            if (!this.opens && this.options.aperture !== undefined) this.opens = read(this.options.aperture, time) > 0
            if (number === null && clock.canvas?.solids && clock.canvas.solids.reason === null) noteSolids(clock.canvas.solids, this)
        }
        return this.shown.made
    }

    /** What only the GPU draws: what the CPU stops at, and what it leaves out. */
    get gpuOnly(): { must: readonly string[]; may: readonly string[] } {
        const fields = (parts: readonly Part3D[]): boolean => parts.some((part) => part instanceof Field3D || fields(part.parts))
        return {
            must: [...(fields(this.parts) ? ['field3d'] : []), ...(this.shadows > 1 ? ['two lamps with a shadow'] : [])],
            may: [...(this.opens ? ['aperture'] : []), ...(this.options.air ? ['air'] : [])],
        }
    }

    /** The picture of the CPU at a time. A time that is asked for again gives the same one. */
    pictureAt(time: number): Picture3D | null {
        if (this.last?.time !== time) this.last = { time, picture: drawSolids(this.parts, this.options, this.size[0], this.size[1], time) }
        return this.last.picture
    }

    /** Where a point of the scene is on the stage, and how many pixels one unit is there, for a label or a spark on the stage. Null behind the camera. */
    stagePoint(point: Vec3, time: number = clock.now): [x: number, y: number, scale: number] | null {
        const view = viewOf(this.options, time), q = sub(point, view.eye)
        const d = q[0] * view.forward[0] + q[1] * view.forward[1] + q[2] * view.forward[2]
        if (d <= view.near) return null
        const k = view.lens / d, m = this.worldMatrix()
        const [x, y] = apply(m, view.cx + (q[0] * view.right[0] + q[1] * view.right[1] + q[2] * view.right[2]) * k, view.cy - (q[0] * view.up[0] + q[1] * view.up[1] + q[2] * view.up[2]) * k)
        return [x, y, k * matScale(m)]
    }
}

/** A scene of solids: meshes with light, shadows and materials. `add` puts parts in it. */
export function solid3d(options: Solid3DOptions | Solid3DCameraOptions): Solid3D {
    return new Solid3D(options)
}
