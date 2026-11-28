import { isGradient, toPaint, type ColorInput, type Rgba } from '../color'
import { IDENTITY, mul, pathBounds, rectPath, reverseRing, transformPath, type Mat, type Path, type Vec } from '../geometry'
import { mountTree, Node, objectName, rebindCloneParts, type BlendMode } from '../node'
import type { DrawOp } from '../display'
import { clock } from '../track'
import { text, TextNode, type TextOptions } from '../text'
import { said } from '../objects/util'
import { brickCut, brickPlaces, brickSurface, type BrickBond, type BrickPlace, type BrickPlan } from './brick'
import { chalkLayer, edgeLayer, engraveLayer, inkLayer, paintLayer, raiseLayer, type LetterPlan } from './layers'
import { clamp, hash } from './noise'
import { cutOut, imageOf, once, partOn, Piece, type Placed } from './picture'
import { softShadow } from './shadow'
import { develop, type FarLight, type Layer, type NearLight, type Part, type Surface } from './surface'
import { brushedSurface, concreteSurface, fabricSurface, leatherSurface, paperSurface, plasterSurface, sandSurface, slateSurface, woodSurface, type Rgb, type SurfacePlan } from './surfaces'

export type { BrickBond } from './brick'

export type MaterialKind = 'brick' | 'concrete' | 'plaster' | 'paper' | 'newsprint' | 'old-paper' | 'wood' | 'brushed-metal' | 'slate' | 'leather' | 'fabric' | 'sand'

const SIDES: Readonly<Record<string, Vec>> = {
    'top': [0, -1], 'top-right': [0.70710678, -0.70710678], 'right': [1, 0], 'bottom-right': [0.70710678, 0.70710678],
    'bottom': [0, 1], 'bottom-left': [-0.70710678, 0.70710678], 'left': [-1, 0], 'top-left': [-0.70710678, -0.70710678],
}
export type LightSide = 'top' | 'top-right' | 'right' | 'bottom-right' | 'bottom' | 'bottom-left' | 'left' | 'top-left'
const TINTS: Readonly<Record<string, Rgb>> = { neutral: [1.02, 1, 0.97], warm: [1.13, 1, 0.8], cold: [0.88, 0.99, 1.16] }

/** The light from far that a material is in. */
export interface MaterialLight {
    /** The side that the light comes from, or an angle in degrees: 0 is the top, and 90 is the right. Defaults to top-left. */
    from?: LightSide | number
    /** How high the light is over the surface, in degrees from 5 to 90. A low light shows the relief. Defaults to 32. */
    height?: number
    /** How bright the light is. 1 shows the color of the material as it is. Defaults to 1, and to 0.12 with a lamp. */
    strength?: number
    /** `warm`, `cold`, `neutral`, or a color. Defaults to neutral, and to cold with a lamp. */
    color?: 'warm' | 'cold' | 'neutral' | ColorInput
    /** The part of the light that comes from all sides, from 0 to 1: the light in the shadows. Defaults to 0.32. */
    ambient?: number
}

/** A lamp near the surface, which a film can move. */
export interface LampOptions {
    /** Where the lamp is, in the coordinates of the material, where (0, 0) is its middle. Defaults to the middle. */
    at?: Vec
    /** How far the lamp is over the surface, in stage pixels. A low lamp shows the relief. Defaults to 190. */
    height?: number
    /** How far its light goes: a quarter of it is left there, in stage pixels. Defaults to 620. */
    reach?: number
    /** How bright the lamp is. Defaults to 1.8. */
    strength?: number
    /** `warm`, `cold`, `neutral`, or a color. Defaults to warm. */
    color?: 'warm' | 'cold' | 'neutral' | ColorInput
}

export interface MaterialOptions {
    /** In stage pixels. Defaults to 1920, and to 820 for a sheet of paper. */
    width?: number
    /** In stage pixels. Defaults to 1080, and to 1060 for a sheet of paper. */
    height?: number
    /** A whole number. Each seed is another piece of the material. Defaults to 1. */
    seed?: number
    /** The color of the material with no light on it. The bricks, the fibers and the grain vary around it. */
    color?: ColorInput
    light?: MaterialLight
    /** How far the relief goes up and down, as a part of the natural one, from 0 to 4. Defaults to 1. */
    relief?: number
    /** What the years and the use did to it: chips, stains, cracks, dust. From 0 to 1. Defaults to 0.35. */
    age?: number
    /** The size of the grain, as a part of the natural one, from 0.4 to 4. Defaults to 1. */
    grain?: number
    /**
     * Texels for each stage pixel. The default of 2 is sharp in a film of 3840 by 2160. A picture has 16 megapixels at
     * the most, so a surface of more than 4 megapixels gets less by default. The time and the memory grow with its square.
     */
    detail?: number
    /** Cut the material to a shape: a path, or the outline of a node, such as a text. */
    shape?: Path | Node
    /** The width of the edge around the shape that catches the light, in stage pixels. 0 for none. Defaults to 3 with a shape. */
    edge?: number
    /** A lamp that the film can move, as `material.lamp`. True for a lamp with its defaults. */
    lamp?: boolean | LampOptions
    /** Bricks: how the courses lie. Defaults to running. */
    bond?: BrickBond
    /** Bricks: the width and the height of the face of a brick. Defaults to 232 by 70. */
    brick?: readonly [number, number]
    /** Bricks: the width of the joint. Defaults to 12. */
    joint?: number
    /** Bricks: the color of the mortar. */
    mortar?: ColorInput
}

export type LetteringStyle = 'paint' | 'ink' | 'chalk' | 'engrave' | 'raise' | 'press'

export interface LetteringOptions extends Pick<TextOptions, 'size' | 'font' | 'weight' | 'italic' | 'align' | 'maxWidth' | 'leading' | 'tracking' | 'uppercase'> {
    /** Where the middle of the text is, in the coordinates of the material. Defaults to [0, 0]. */
    at?: Vec
    /**
     * `paint` lies over the relief and wears off, `ink` is pressed into the fibers, `chalk` stays on the high grains,
     * `engrave` is a cut, `raise` stands out, and `press` is a soft hollow. The default is the one of the material.
     */
    style?: LetteringStyle
    /** The color of the paint, the ink or the chalk. For `engrave`, `raise` and `press` it fills the letters, and the default is the material. */
    color?: ColorInput
    /** How much of the marks the years took, from 0 to 1. Defaults to 0.3. */
    wear?: number
    /** How deep or how high the letters are, in stage pixels. */
    depth?: number
}

interface KindTraits {
    readonly color: string
    readonly style: LetteringStyle
    readonly ink: string
    readonly depth: number
    readonly sheet?: number
    readonly make: (plan: SurfacePlan) => Surface
}

const KINDS: Readonly<Record<Exclude<MaterialKind, 'brick'>, KindTraits>> = {
    'concrete': { color: '#9e9b94', style: 'paint', ink: '#23262b', depth: 5, make: concreteSurface },
    'plaster': { color: '#dcd4c5', style: 'paint', ink: '#2f3f57', depth: 5, make: plasterSurface },
    'paper': { color: '#f3efe6', style: 'ink', ink: '#1a1714', depth: 0.45, sheet: 0.5, make: (plan) => paperSurface(plan, 'paper') },
    'newsprint': { color: '#dbd3c2', style: 'ink', ink: '#1f1b16', depth: 0.3, sheet: 1.3, make: (plan) => paperSurface(plan, 'newsprint') },
    'old-paper': { color: '#e6d3ac', style: 'ink', ink: '#2a1f14', depth: 0.4, sheet: 3, make: (plan) => paperSurface(plan, 'old-paper') },
    'wood': { color: '#9e6c40', style: 'paint', ink: '#efe6d3', depth: 5, make: woodSurface },
    'brushed-metal': { color: '#94979c', style: 'engrave', ink: '#1b1d20', depth: 4, make: brushedSurface },
    'slate': { color: '#2d3633', style: 'chalk', ink: '#f1efe8', depth: 4, make: slateSurface },
    'leather': { color: '#683c24', style: 'press', ink: '#d9b36a', depth: 5, make: leatherSurface },
    'fabric': { color: '#b6ac98', style: 'ink', ink: '#23355e', depth: 0.3, make: fabricSurface },
    'sand': { color: '#d6b88a', style: 'press', ink: '#6b4f2e', depth: 12, make: sandSurface },
}
const BRICK: Omit<KindTraits, 'make'> = { color: '#8b5240', style: 'paint', ink: '#ece3cf', depth: 5 }

export const MATERIAL_KINDS: readonly MaterialKind[] = ['brick', ...Object.keys(KINDS) as Exclude<MaterialKind, 'brick'>[]]

const MAX_PIXELS = 16_777_216
/** What a wall is in one frame. */
interface WallState {
    readonly frame: number
    readonly time: number
    readonly mortar: number
    readonly loose: readonly Brick[]
    readonly broken: boolean
}
const WHOLE: WallState = { frame: 0, time: 0, mortar: 1, loose: [], broken: false }

const isPath = (value: unknown): value is Path => Array.isArray(value) && value.every((ring) => ring && typeof ring === 'object' && (ring as { p?: unknown }).p instanceof Float64Array)

function rgbOf(owner: string, name: string, input: ColorInput): Rgb {
    const paint = toPaint(input)
    if (isGradient(paint)) throw new Error(`${owner}: ${name} is a gradient. Give one color. The light gives the change over the surface`)
    const [r, g, b] = paint as Rgba
    return [r, g, b]
}

function number(owner: string, name: string, value: unknown, low: number, high: number, what: string): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < low || value > high) throw new Error(`${owner}: ${name} is ${said(value)}. Give ${what}, from ${low} to ${high}`)
    return value
}

function oneOf<T extends string>(owner: string, name: string, value: unknown, list: readonly T[]): T {
    if (!list.includes(value as T)) throw new Error(`${owner}: ${name} is ${said(value)}. Use one of: ${list.join(', ')}`)
    return value as T
}

function known(owner: string, options: object, names: readonly string[]): void {
    for (const key of Object.keys(options)) if (!names.includes(key)) throw new Error(`${owner}: there is no option ${JSON.stringify(key)}. The options are ${names.join(', ')}`)
}

/** Steps of a light, so that the last digit of a sine does not change a byte. */
const step = (value: number): number => Math.round(value * 4096) / 4096
const sine = (degrees: number): number => step(Math.sin(degrees * Math.PI / 180))

function tint(owner: string, name: string, color: MaterialLight['color']): Rgb {
    if (typeof color === 'string' && TINTS[color]) return TINTS[color]!
    const [r, g, b] = rgbOf(owner, name, color!)
    // The color of a light says its hue. Its strength is another option.
    const [lr, lg, lb] = [r * r + 64, g * g + 64, b * b + 64], mean = (lr * 0.3 + lg * 0.59 + lb * 0.11)
    return [step(lr / mean), step(lg / mean), step(lb / mean)]
}

/** The light of the options as numbers. */
export function farLight(owner: string, light: MaterialLight = {}, lamp = false): FarLight {
    known(`${owner} light`, light, ['from', 'height', 'strength', 'color', 'ambient'])
    const from = light.from ?? 'top-left'
    let side: Vec
    if (typeof from === 'number') {
        if (!Number.isFinite(from)) throw new Error(`${owner}: the side of the light is ${said(from)}. Give a side, such as top-left, or an angle in degrees from the top`)
        side = [sine(from), -sine(from + 90)]
    } else side = SIDES[oneOf(owner, 'light.from', from, Object.keys(SIDES))]!
    const high = number(owner, 'light.height', light.height ?? 32, 5, 90, 'degrees over the surface')
    const z = sine(high), flat = sine(90 - high), color = tint(owner, 'light.color', light.color ?? (lamp ? 'cold' : 'neutral'))
    return {
        x: side[0] * flat, y: side[1] * flat, z,
        strength: number(owner, 'light.strength', light.strength ?? (lamp ? 0.12 : 1), 0, 4, 'a strength'),
        ambient: number(owner, 'light.ambient', light.ambient ?? (lamp ? 0.5 : 0.32), 0, 1, 'a part'),
        color,
        // The shade gets the light of the sky, which is a little cold beside a warm light.
        shade: [1 - (color[0] - 1) * 0.5, 1 - (color[1] - 1) * 0.5, 1 - (color[2] - 1) * 0.5],
        fall: lamp ? 0 : 0.18,
    }
}

/** A lamp of a material: a place that a film moves. Its opacity is the strength of its light, and its scale is the size of it. */
export class Lamp extends Node {
    constructor(readonly height0: number, readonly reach: number, readonly strength: number, readonly tint: Rgb) {
        super()
        this.label = 'lamp'
    }
    /** The light of the lamp now. Null when it is off. */
    light(): NearLight | null {
        const strength = this.get('visible') ? Math.round(this.get('opacity') * this.strength * 128) / 128 : 0
        if (strength <= 0) return null
        const scale = Math.max(0.05, Math.round(Math.abs(this.get('sx')) * 64) / 64)
        // A lamp that moves less than a pixel between two samples of a shutter gives one picture for both.
        return { x: Math.round(this.get('x')), y: Math.round(this.get('y')), z: this.height0 * scale, reach: this.reach * scale, strength, color: this.tint }
    }
}

/** Draw one piece where the matrix of a node puts the middle of its material. */
function pushPiece(ops: DrawOp[], node: Node, piece: Piece, lamp: NearLight | null, matrix: Mat, alpha: number, blend: BlendMode, clips?: readonly Path[], dx = 0, dy = 0): void {
    const [a, b, c, d, e, f] = matrix, x = piece.part.x - dx, y = piece.part.y - dy
    ops.push({ kind: 'image', image: imageOf(piece.under(lamp), piece.part), matrix: [a, b, c, d, e + a * x + c * y, f + b * x + d * y], alpha, blend, node, ...(clips ? { clips } : {}) })
}

const blendOf = (node: Node, inherited: BlendMode | undefined): BlendMode => {
    const own = node.get('blend')
    return own !== 'normal' ? own : inherited ?? 'normal'
}

/** One brick of a wall, with its own piece of the picture. While it is at its place, the wall draws it, so the wall has no seam. */
export class Brick extends Node {
    /** @internal */ wall!: Material
    /** The last picture of the brick, and what it was made from. @internal */
    cut: { from: readonly Placed[]; placed: Placed } | null = null
    constructor(readonly place: BrickPlace, readonly index: number, wide: number, tall: number) {
        // A brick at the edge of the wall is cut there.
        const left = Math.max(-place.width / 2, -wide / 2 - place.x), right = Math.min(place.width / 2, wide / 2 - place.x)
        const top = Math.max(-place.height / 2, -tall / 2 - place.y), bottom = Math.min(place.height / 2, tall / 2 - place.y)
        super(rectPath(left, top, right - left, bottom - top))
        this.at(place.x, place.y)
        // A loose brick is in front of the wall and of what is on it.
        this.base.z = 1
        this.data['decoration'] = true
        objectName(this, 'brick')
        this.rawOps = function (this: Brick, matrix, alpha, ops, blend) {
            if (this.wall.draws(this)) return
            const { pixels, part } = this.wall.cutBrick(this)
            const [a, b, c, d, e, f] = matrix, x = part.x - this.place.x, y = part.y - this.place.y
            ops.push({ kind: 'image', image: imageOf(pixels, part), matrix: [a, b, c, d, e + a * x + c * y, f + b * x + d * y], alpha, blend: blendOf(this, blend), node: this })
        }
    }
    /** True while the brick is where the mason laid it. */
    atRest(): boolean {
        return this.get('x') === this.place.x && this.get('y') === this.place.y && this.get('rotation') === 0 && this.get('sx') === 1 && this.get('sy') === 1
            && this.get('px') === 0 && this.get('py') === 0 && this.get('opacity') === 1 && this.get('visible') && this.get('blend') === 'normal' && this.get('dim') === 1
    }
    /** How far the brick is from its place, in stage pixels. */
    away(): number {
        const dx = this.get('x') - this.place.x, dy = this.get('y') - this.place.y
        return Math.sqrt(dx * dx + dy * dy) + Math.abs(this.get('rotation')) * this.place.width / 2 + Math.abs(this.get('sx') - 1) * this.place.width / 2
    }
}

/** The material that a node is on. A copy of a material has parts of its own, so the way to it is the tree. */
function wallOf(node: Node): Material | null {
    for (let up = node.parent; up; up = up.parent) if (up instanceof Material) return up
    return null
}

/** What a letter on a material says to the film check, which reads no pixels. */
export interface LetterMark {
    readonly leaf: Node
    /** From the coordinates of the leaf to those of the material. */
    readonly matrix: Mat
    readonly color: Rgba
}

/** One letter on a material: its own piece of the picture, with the mark in it. */
class Letter extends Node {
    constructor(path: Path, readonly piece: Piece) {
        super(path)
        this.data['decoration'] = true
        this.data['part'] = [piece.part.x, piece.part.y]
        this.rawOps = function (this: Letter, matrix, alpha, ops, blend) {
            const how = blendOf(this, blend), wall = wallOf(this), around = wall?.around(matrix, this) ?? null
            if (around !== 'none') pushPiece(ops, this, this.piece, wall?.lamp?.light() ?? null, matrix, alpha * (wall?.mortarShows() ?? 1), how, around ? [around] : undefined)
        }
    }
}

/** Text or a shape on a material. It has the relief of the surface under it, so its place on the material is fixed. */
export class Lettering extends Node {
    readonly chars: Node[] = []
    source = ''
    constructor(readonly style: LetteringStyle) {
        super()
        objectName(this, 'lettering')
    }
    /** The letters whose characters match, such as every "x". */
    find(fragment: string): Node[] {
        const needle = Array.from(fragment.replace(/\s/g, '')), keys = this.chars.map((char) => char.data['char'])
        const out: Node[] = []
        for (let at = 0; needle.length > 0 && at <= keys.length - needle.length; at++) {
            if (needle.every((key, j) => keys[at + j] === key)) out.push(...this.chars.slice(at, at + needle.length))
        }
        return out
    }
}

/** The shape of a node, or of each thing that it holds, in the coordinates of its parent. */
export function outlineOf(node: Node): { leaf: Node; path: Path; matrix: Mat }[] {
    const out: { leaf: Node; path: Path; matrix: Mat }[] = []
    const visit = (current: Node, parent: Mat): void => {
        const matrix = mul(parent, current.localMatrix()), image = current.get('image')
        const path = current instanceof Material ? current.outline : current.get('path') ?? (image ? rectPath(0, 0, image.width, image.height) : null)
        if (path && path.length > 0) out.push({ leaf: current, path: transformPath(path, matrix), matrix })
        if (current instanceof Material) return
        for (const child of current.children) visit(child, matrix)
    }
    visit(node, IDENTITY)
    return out
}

const pathKey = (path: Path): string => {
    // A short key of a long path: two hashes of its numbers, in steps that are finer than a texel.
    let a = 17, b = 91, n = 0
    for (const ring of path) for (let i = 0; i < ring.p.length; i++, n++) {
        const v = Math.round(ring.p[i]! * 64)
        a = Math.imul(a ^ v, 0x9e3779b1) ^ (a >>> 13)
        b = Math.imul(b + v, 0x85ebca6b) ^ (b >>> 11)
    }
    return `${n}:${a >>> 0}:${b >>> 0}`
}

/** The edge of a sheet: no knife cuts it as a line, and the years take pieces of it. */
function sheetPath(width: number, height: number, rough: number, seed: number): Path {
    const points: [number, number][] = [], hw = width / 2, hh = height / 2
    const wander = (side: number, at: number): number => {
        const slow = at / 60, k = Math.floor(slow), t = slow - k, s = t * t * (3 - 2 * t)
        const a = hash(k, side, seed + 41), b = hash(k + 1, side, seed + 41)
        const nick = rough > 2 && hash(Math.floor(at / 24), side, seed + 47) > 0.93 ? hash(Math.floor(at / 24), side, seed + 48) * 4 : 0
        return ((a + (b - a) * s - 0.5) * 1.7 + (hash(Math.floor(at / 5), side, seed + 43) - 0.5) * 0.55) * rough - nick * hash(Math.floor(at / 3), side, seed + 49)
    }
    const walk = (length: number, put: (at: number) => [number, number]): void => { for (let at = 0.8; at < length - 2; at += 5) points.push(put(at)) }
    walk(width, (at) => [-hw + at, -hh - wander(0, at)])
    walk(height, (at) => [hw + wander(1, at), -hh + at])
    walk(width, (at) => [hw - at, hh + wander(2, at)])
    walk(height, (at) => [-hw - wander(3, at), hh - at])
    const out: number[] = [points[0]![0], points[0]![1]]
    for (let i = 1; i <= points.length; i++) {
        const [x0, y0] = points[i - 1]!, [x1, y1] = points[i % points.length]!
        out.push(x0 + (x1 - x0) / 3, y0 + (y1 - y0) / 3, x0 + (x1 - x0) * 2 / 3, y0 + (y1 - y0) * 2 / 3, x1, y1)
    }
    return [{ p: Float64Array.from(out), closed: true, straight: true }]
}

/**
 * A surface that looks real: bricks, paper, wood. It is a picture that the library makes one time from its options,
 * with a color and a height for each texel and a light on it. `(0, 0)` is its middle.
 */
export class Material extends Node {
    readonly lamp: Lamp | null
    /** The outline of the material, in its own coordinates. */
    readonly outline: Path
    private readonly plan: SurfacePlan
    private readonly bricksPlan: BrickPlan | null
    private readonly surface: Surface
    private readonly far: FarLight
    private readonly texels: number
    private readonly key: string
    private readonly piece: Piece
    private readonly clip: Path | null
    private clipped: { matrix: Mat; path: Path } | null = null
    private list: Brick[] | null = null
    private bed: Node | null = null
    private readonly beds = new Map<string, Piece>()
    private allBeds: Piece | null = null
    private readonly faces = new Map<string, Path>()
    /** @internal */ state: WallState | null = null
    private bedded: Surface | null = null
    private toneMap: { width: number; height: number; step: number; luminance: Float32Array } | null = null

    constructor(readonly kind: MaterialKind, readonly options: MaterialOptions = {}) {
        super()
        oneOf('material', 'the kind', kind, MATERIAL_KINDS)
        known('material', options, ['width', 'height', 'seed', 'color', 'light', 'relief', 'age', 'grain', 'detail', 'shape', 'edge', 'lamp', 'bond', 'brick', 'joint', 'mortar'])
        const traits = kind === 'brick' ? BRICK : KINDS[kind], sheet = traits.sheet
        if (kind !== 'brick') for (const name of ['bond', 'brick', 'joint', 'mortar'] as const) if (options[name] !== undefined) throw new Error(`material: ${name} is an option of bricks, and this is ${kind}. Leave it out`)
        const shape = options.shape === undefined ? null : shapeOf('material', options.shape)
        const box = shape ? pathBounds(shape) : null
        const width = number('material', 'width', options.width ?? (box ? 2 * Math.max(Math.abs(box.x), Math.abs(box.x + box.width)) : sheet ? 820 : 1920), 8, 8192, 'stage pixels')
        const height = number('material', 'height', options.height ?? (box ? 2 * Math.max(Math.abs(box.y), Math.abs(box.y + box.height)) : sheet ? 1060 : 1080), 8, 8192, 'stage pixels')
        const seed = options.seed ?? 1
        if (!Number.isInteger(seed)) throw new Error(`material: seed is ${said(seed)}. Give a whole number. Each one is another piece of the material`)
        const color = rgbOf('material', 'color', options.color ?? traits.color)
        const plan: SurfacePlan = this.plan = {
            width, height, seed, color,
            relief: number('material', 'relief', options.relief ?? 1, 0, 4, 'a part of the natural relief'),
            age: number('material', 'age', options.age ?? 0.35, 0, 1, 'an age'),
            grain: number('material', 'grain', options.grain ?? 1, 0.4, 4, 'a size of the grain'),
        }
        const most = Math.sqrt(MAX_PIXELS / ((width + 16) * (height + 16)))
        if (options.detail !== undefined && (typeof options.detail !== 'number' || !(options.detail >= 0.25 && options.detail <= most))) {
            throw new Error(`material: detail is ${said(options.detail)}. A picture has 16 megapixels at the most, so give 0.25 to ${Math.floor(most * 100) / 100} at ${width} by ${height}`)
        }
        this.texels = options.detail ?? Math.min(2, Math.floor(most * 8) / 8 || most)
        this.far = farLight('material', options.light, !!options.lamp)
        this.lamp = options.lamp ? this.addLamp(options.lamp === true ? {} : options.lamp) : null
        if (kind === 'brick') {
            const face = options.brick ?? [232, 70]
            if (!Array.isArray(face) || face.length !== 2 || !face.every((v) => typeof v === 'number' && v >= 16 && v <= 1000)) throw new Error(`material: brick is ${said(options.brick)}. Give the width and the height of a face, such as [232, 70]`)
            this.bricksPlan = {
                ...plan, mortar: rgbOf('material', 'mortar', options.mortar ?? '#9e9484'), bond: oneOf('material', 'bond', options.bond ?? 'running', ['running', 'third', 'stack', 'english', 'flemish']),
                brick: [face[0]!, face[1]!], joint: number('material', 'joint', options.joint ?? 12, 2, Math.min(60, face[1]!), 'the width of a joint'),
            }
            this.surface = brickSurface(this.bricksPlan)
        } else {
            this.bricksPlan = null
            this.surface = KINDS[kind].make(plan)
        }
        const outline = shape ?? (sheet ? sheetPath(width, height, sheet * (0.5 + plan.age), seed) : null)
        this.outline = outline ?? rectPath(-width / 2, -height / 2, width, height)
        const edge = number('material', 'edge', options.edge ?? (shape ? 3 : sheet ? 0.6 : 0), 0, 60, 'the width of the edge')
        const part = partOn(plan, this.texels, -width / 2, -height / 2, width / 2, height / 2)
        // A surface that is not a whole number of texels is cut at its own edge.
        this.clip = outline ?? (part.width !== width || part.height !== height ? this.outline : null)
        this.key = JSON.stringify([kind, plan, this.bricksPlan, this.far, this.texels])
        const layers: Layer[] = edge > 0 ? [edgeLayer(this.outline, edge)] : []
        this.piece = once(`${this.key} ${edge > 0 ? `${edge} ${pathKey(this.outline)}` : ''}`, () => new Piece(this.surface, this.far, part, this.texels, layers))
        this.base.path = this.outline
        this.layoutBox = [-width / 2, -height / 2, width / 2, height / 2]
        objectName(this, kind === 'brick' ? 'brick wall' : `${kind} surface`)
        this.data['part'] = [part.x, part.y]
        this.data['tone'] = (x0: number, y0: number, x1: number, y1: number) => this.tone(x0, y0, x1, y1)
        this.rawOps = function (this: Material, matrix, alpha, ops, blend) { this.paint(matrix, alpha, ops, blendOf(this, blend)) }
    }

    /** A copy has bricks, letters and a lamp of its own, so it must not use what the first one found in this frame. */
    protected override [rebindCloneParts](copy: this): void {
        copy.state = null
        copy.data['tone'] = (x0: number, y0: number, x1: number, y1: number) => copy.tone(x0, y0, x1, y1)
    }

    private addLamp(options: LampOptions): Lamp {
        known('material lamp', options, ['at', 'height', 'reach', 'strength', 'color'])
        const at = options.at ?? [0, 0]
        if (!Array.isArray(at) || at.length !== 2 || !at.every(Number.isFinite)) throw new Error(`material: lamp.at is ${said(options.at)}. Give a place on the material, such as [-600, -200]`)
        const lamp = new Lamp(
            number('material', 'lamp.height', options.height ?? 190, 8, 4000, 'stage pixels over the surface'),
            number('material', 'lamp.reach', options.reach ?? 620, 20, 8000, 'stage pixels'),
            number('material', 'lamp.strength', options.strength ?? 1.8, 0, 8, 'a strength'),
            tint('material', 'lamp.color', options.color ?? 'warm'),
        )
        lamp.at(at[0]!, at[1]!)
        this.add(lamp)
        return lamp
    }

    /** Add a part that the material always had. A film can ask for it at any time, and it is there from the start. */
    private hold(part: Node): void {
        part.parent = this
        this.children.push(part)
        if (this.mounted) mountTree(part, 0)
    }

    /** The outline where the matrix puts it. Frames with no move have one path, so that a painter keeps what it made of it. */
    private clipsAt(matrix: Mat): readonly Path[] | undefined {
        if (!this.clip) return undefined
        if (!this.clipped || this.clipped.matrix.some((v, i) => v !== matrix[i])) this.clipped = { matrix, path: transformPath(this.clip, matrix) }
        return [this.clipped.path]
    }

    private paint(matrix: Mat, alpha: number, ops: DrawOp[], blend: BlendMode): void {
        const lamp = this.lamp?.light() ?? null, clips = this.clipsAt(matrix), { mortar, loose, broken } = this.now()
        const opening = (brick: Brick): number => (brick.get('visible') ? clamp(brick.away() / 3 + (1 - brick.get('opacity'))) : 1)
        // When most of the wall is loose, one picture of the beds takes the place of one for each brick.
        const beds = broken ? loose.reduce((sum, brick) => sum + opening(brick), 0) / loose.length : 0
        if (mortar > 0.002 && beds < 0.998) pushPiece(ops, this, this.piece, lamp, matrix, alpha * mortar, blend, clips)
        if (mortar > 0.002 && beds > 0.002) pushPiece(ops, this, this.bedPiece(null), lamp, matrix, alpha * mortar * beds, blend, clips)
        if (loose.length === 0 || mortar <= 0.002) return
        // The bed that each loose brick left, and then the shadows that the loose bricks throw on the wall.
        if (!broken) for (const brick of loose) {
            const open = opening(brick) * mortar
            if (open > 0.002) pushPiece(ops, brick, this.bedPiece(brick.place), lamp, matrix, alpha * open, blend, clips)
        }
        for (const brick of loose) {
            const away = brick.away(), strong = brick.get('visible') ? brick.get('opacity') * clamp(away / 14) * 0.6 * mortar : 0
            if (strong <= 0.01) continue
            const lift = Math.min(30, 5 + away * 0.1), { width, height } = brick.place
            const shade = softShadow(this.face(width, height), Math.max(8, Math.round(lift * 0.35) * 2))
            const m = mul(mul(matrix, [1, 0, 0, 1, -this.far.x * lift, -this.far.y * lift]), brick.localMatrix())
            ops.push({ kind: 'image', image: shade.image, matrix: [m[0], m[1], m[2], m[3], m[4] + m[0] * shade.x + m[2] * shade.y, m[5] + m[1] * shade.x + m[3] * shade.y], alpha: alpha * strong, blend: 'normal', node: brick, ...(clips ? { clips } : {}) })
        }
    }

    /** The face of a brick. Bricks of one size have one path, so that they have one soft shadow. */
    private face(width: number, height: number): Path {
        const key = `${width} ${height}`
        let found = this.faces.get(key)
        if (!found) this.faces.set(key, found = rectPath(-width / 2, -height / 2, width, height))
        return found
    }

    /** What the wall is in this frame: how much mortar shows, which bricks are loose, and if most of them are. */
    private now(): WallState {
        if (!this.list) return WHOLE
        if (this.state?.frame === clock.frame && this.state.time === clock.now && clock.mode === 'render') return this.state
        const mortar = this.bed ? (this.bed.get('visible') ? this.bed.get('opacity') : 0) : 1
        const loose = this.list.filter((brick) => !brick.atRest())
        return this.state = { frame: clock.frame, time: clock.now, mortar, loose, broken: loose.length > this.list.length * 0.3 }
    }

    /** True while the picture of the wall shows a brick. @internal */
    draws(brick: Brick): boolean {
        const { mortar, broken } = this.now()
        return mortar === 1 && !broken && brick.atRest()
    }

    /** How much of the mortar shows. @internal */
    mortarShows(): number {
        return this.now().mortar
    }

    /** The picture of a brick out of the picture of the wall, with the paint that is on it. @internal */
    cutBrick(brick: Brick): Placed {
        const lamp = this.lamp?.light() ?? null, { x, y, width, height } = brick.place, part = this.cell(brick.place, 3)
        const from: Placed[] = [{ pixels: this.piece.under(lamp), part: this.piece.part, alpha: 1 }]
        for (const child of this.children) {
            if (!(child instanceof Lettering) || !child.get('visible')) continue
            for (const letter of child.chars) {
                if (!(letter instanceof Letter) || !letter.get('visible')) continue
                const own = letter.piece.part, alpha = Math.round(clamp(child.get('opacity') * letter.get('opacity')) * 64) / 64
                if (alpha === 0 || own.x > x + width / 2 || own.y > y + height / 2 || own.x + own.width < x - width / 2 || own.y + own.height < y - height / 2) continue
                from.push({ pixels: letter.piece.under(lamp), part: own, alpha })
            }
        }
        const last = brick.cut
        if (last && last.from.length === from.length && last.from.every((item, i) => item.pixels === from[i]!.pixels && item.alpha === from[i]!.alpha)) return last.placed
        const pixels = cutOut(from[0]!, part, this.texels, brickCut(this.bricksPlan!, brick.place, 0), from.slice(1))
        brick.cut = { from, placed: { pixels, part, alpha: 1 } }
        return brick.cut.placed
    }

    /** What a letter on the wall is cut to: all but the loose bricks under it. Null for no cut, and `none` when nothing of it is left. @internal */
    around(matrix: Mat, letter: { readonly piece: Piece }): Path | 'none' | null {
        if (!this.list) return null
        const { mortar, loose, broken } = this.now()
        if (mortar <= 0.002) return 'none'
        if (mortar === 1 && loose.length === 0) return null
        const { part } = letter.piece
        const under = (broken || mortar < 1 ? this.list : loose).filter((brick) => part.x <= brick.place.x + brick.place.width / 2 && part.x + part.width >= brick.place.x - brick.place.width / 2
            && part.y <= brick.place.y + brick.place.height / 2 && part.y + part.height >= brick.place.y - brick.place.height / 2)
        if (under.length === 0) return null
        // The holes run the other way around, so that they are out of the cut.
        const holes = under.flatMap(({ place }) => rectPath(place.x - place.width / 2, place.y - place.height / 2, place.width, place.height).map(reverseRing))
        return transformPath([...rectPath(part.x, part.y, part.width, part.height), ...holes], matrix)
    }

    /**
     * The mortar of a wall, for a film that bursts it: \`fadeOut(wall.mortar)\` takes the mortar and the beds away, and
     * the bricks stay.
     */
    get mortar(): Node {
        void this.bricks
        if (!this.bed) {
            this.bed = new Node()
            this.bed.label = 'mortar'
            this.hold(this.bed)
        }
        return this.bed
    }

    /**
     * The bricks of a wall from the top left, each one a node with its own piece of the picture. At its place, a brick
     * is a part of the wall. Move it, turn it or fade it, and its bed shows.
     */
    get bricks(): readonly Brick[] {
        if (!this.bricksPlan) throw new Error(`material: ${this.kind} has no bricks. Use material('brick')`)
        if (!this.list) {
            this.list = brickPlaces(this.bricksPlan).map((place, index) => {
                const brick = new Brick(place, index, this.plan.width, this.plan.height)
                brick.wall = this
                return brick
            })
            for (const brick of this.list) this.hold(brick)
        }
        return this.list
    }

    /** The brick at a place of the wall, in the coordinates of the wall. */
    brickAt(x: number, y: number): Brick {
        const bricks = this.bricks, reach = this.bricksPlan!.joint / 2
        const found = bricks.find(({ place }) => Math.abs(x - place.x) <= place.width / 2 + reach && Math.abs(y - place.y) <= place.height / 2 + reach)
        if (!found) throw new Error(`material: there is no brick at (${x}, ${y}). The wall goes from (${-this.plan.width / 2}, ${-this.plan.height / 2}) to (${this.plan.width / 2}, ${this.plan.height / 2})`)
        return found
    }

    private cell(place: BrickPlace, room: number): Part {
        return partOn(this.plan, this.texels, place.x - place.width / 2 - room, place.y - place.height / 2 - room, place.x + place.width / 2 + room, place.y + place.height / 2 + room)
    }

    /** The bed of one brick, or the beds of all bricks. */
    private bedPiece(place: BrickPlace | null): Piece {
        const bedded = this.bedded ??= brickSurface(this.bricksPlan!, true)
        if (!place) return this.allBeds ??= once(`${this.key} beds`, () => new Piece(bedded, this.far, this.piece.part, this.texels))
        const key = `${this.key} bed ${place.row} ${place.column}`
        let found = this.beds.get(key)
        if (!found) this.beds.set(key, found = once(key, () => new Piece(bedded, this.far, this.cell(place, 5), this.texels, [brickCut(this.bricksPlan!, place, 2.2)])))
        return found
    }

    /**
     * Put a text, or the shape of a node, on the material: paint on brick, ink on paper, chalk on slate, a cut in metal.
     * The result is a child of the material, and each letter of it is a node in `chars`. Its place stays where it is.
     */
    write(content: string | Node, options: LetteringOptions = {}): Lettering {
        const owner = 'material.write'
        known(owner, options, ['at', 'style', 'color', 'wear', 'depth', 'size', 'font', 'weight', 'italic', 'align', 'maxWidth', 'leading', 'tracking', 'uppercase'])
        if (typeof content !== 'string' && !(content instanceof Node)) throw new Error(`${owner}: the content is ${said(content)}. Give a text, or a node whose shape goes on the material`)
        const traits = this.kind === 'brick' ? BRICK : KINDS[this.kind]
        const style = oneOf(owner, 'style', options.style ?? traits.style, ['paint', 'ink', 'chalk', 'engrave', 'raise', 'press'])
        if (typeof content === 'string' && content.trim() === '') throw new Error(`${owner}: the text has no letters. Give something to put on the material`)
        const at = options.at ?? [0, 0]
        if (!Array.isArray(at) || at.length !== 2 || !at.every(Number.isFinite)) throw new Error(`${owner}: at is ${said(options.at)}. Give a place on the material, such as [0, -120]`)
        const { at: _at, style: _style, color, wear, depth, ...type } = options
        const node = typeof content === 'string' ? text(content, { size: 160, align: 'center', ...type }).at(at[0]!, at[1]!) : content
        const shapes = outlineOf(node).map((shape) => (typeof content === 'string' || (at[0] === 0 && at[1] === 0) ? shape : { ...shape, path: transformPath(shape.path, [1, 0, 0, 1, at[0]!, at[1]!]), matrix: mul([1, 0, 0, 1, at[0]!, at[1]!], shape.matrix) }))
        if (shapes.length === 0) throw new Error(`${owner}: the ${typeof content === 'string' ? `text ${JSON.stringify(content)} has no letters` : 'node has no shape'}. Give something to put on the material`)
        const relief = style === 'engrave' || style === 'raise' || style === 'press'
        const ink = rgbOf(owner, 'color', color ?? traits.ink)
        const heights = shapes.map(({ path }) => pathBounds(path)?.height ?? 0), tall = Math.max(...heights)
        // A cut is not deeper than its letters can hold.
        const natural = relief ? Math.min(traits.depth >= 2 ? traits.depth : 4, tall * 0.055 + 0.5) : traits.depth < 2 ? traits.depth : 0.35
        const letters: Omit<LetterPlan, 'path' | 'all'> = {
            color: ink, wear: number(owner, 'wear', wear ?? 0.3, 0, 1, 'a wear'), seed: this.plan.seed, filled: color !== undefined, soft: style === 'press',
            depth: number(owner, 'depth', depth ?? natural, 0, 60, 'a depth'), size: tall,
        }
        const all = shapes.flatMap(({ path }) => path), allKey = relief ? pathKey(all) : ''
        const make = { paint: paintLayer, ink: inkLayer, chalk: chalkLayer, engrave: engraveLayer, raise: raiseLayer, press: engraveLayer }[style]
        const out = new Lettering(style)
        out.source = node instanceof TextNode ? node.source : ''
        out.label = out.source
        // The check reads a letter as text of this color. A letter with no color of its own is a light and a shade on the material.
        const [r, g, b] = relief && color === undefined ? this.plan.color.map((v) => v * (style === 'raise' ? 1.12 : 0.6)) as unknown as Rgb : ink
        if (node instanceof TextNode) node.drawer = out
        for (const { leaf, path, matrix } of shapes) {
            const bounds = pathBounds(path)
            if (!bounds) continue
            const layer = make({ ...letters, path, all }), room = layer.reach + 2
            const piece = once(`${this.key} ${style} ${JSON.stringify(letters)} ${pathKey(path)} ${allKey}`, () => new Piece(this.surface, this.far, partOn(this.plan, this.texels, bounds.x - room, bounds.y - room, bounds.x + bounds.width + room, bounds.y + bounds.height + room), this.texels, [layer]))
            const char = new Letter(path, piece)
            char.data['char'] = leaf.data['key']
            if (relief && color === undefined) leaf.data['relief'] = true
            if (leaf.data['key'] !== undefined) char.data['letter'] = { leaf, matrix, color: [r, g, b, 1] } satisfies LetterMark
            out.chars.push(char)
            out.add(char)
        }
        this.add(out)
        return out
    }

    /**
     * How bright a part of the material is: its mean relative luminance, and that of its darker and its brighter
     * texels. The film check compares text with it.
     */
    tone(x0: number, y0: number, x1: number, y1: number): { low: number; mean: number; high: number } {
        if (!this.toneMap) {
            // One texel for each six pixels gives the same mean and the same spread as the picture.
            const scale = 1 / 6, width = Math.max(4, Math.round(this.plan.width * scale)), height = Math.max(4, Math.round(this.plan.height * scale))
            // A material with a lamp is judged in full light: the lamp can go to any place of it.
            const { pixels } = develop(this.surface, this.lamp ? farLight('material') : this.far, { x: -this.plan.width / 2, y: -this.plan.height / 2, width: width * 6, height: height * 6 }, scale)
            const luminance = new Float32Array(width * height)
            for (let i = 0; i < luminance.length; i++) {
                const r = pixels[i * 4]! / 255, g = pixels[i * 4 + 1]! / 255, b = pixels[i * 4 + 2]! / 255
                // Near to the curve of sRGB, with no power.
                luminance[i] = 0.2126 * r * r * (0.2 + 0.8 * r) + 0.7152 * g * g * (0.2 + 0.8 * g) + 0.0722 * b * b * (0.2 + 0.8 * b)
            }
            this.toneMap = { width, height, step: 6, luminance }
        }
        const { width, height, step: cell, luminance } = this.toneMap
        const left = clamp(Math.floor((x0 + this.plan.width / 2) / cell), 0, width - 1), right = clamp(Math.ceil((x1 + this.plan.width / 2) / cell), left + 1, width)
        const top = clamp(Math.floor((y0 + this.plan.height / 2) / cell), 0, height - 1), bottom = clamp(Math.ceil((y1 + this.plan.height / 2) / cell), top + 1, height)
        let sum = 0, square = 0, n = 0
        for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
            const v = luminance[y * width + x]!
            sum += v
            square += v * v
            n++
        }
        const mean = sum / n, spread = Math.sqrt(Math.max(0, square / n - mean * mean))
        return { low: Math.max(0, mean - spread * 0.6), mean, high: Math.min(1, mean + spread * 0.6) }
    }
}

/** The path of a shape option: a path as it is, or the outlines of a node. */
export function shapeOf(owner: string, shape: Path | Node): Path {
    if (shape instanceof Node) {
        const path = outlineOf(shape).flatMap((item) => item.path)
        if (path.length === 0) throw new Error(`${owner}: the node of the shape has no outline. Give a node with a path, such as a rect or a text`)
        return path
    }
    if (!isPath(shape) || shape.length === 0 || !pathBounds(shape)) throw new Error(`${owner}: shape is ${said(shape)}. Give a path, such as rectPath(-200, -100, 400, 200, 24), or a node`)
    return shape
}

/**
 * A surface that looks real, with no drawing: `material('brick')` fills the frame with a wall. It takes any color,
 * a light from any side, an age, and a shape. `write` puts text on it that has its relief.
 */
export function material(kind: MaterialKind, options: MaterialOptions = {}): Material {
    return new Material(kind, options)
}
