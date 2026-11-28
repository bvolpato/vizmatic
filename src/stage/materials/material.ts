import { contrast, isGradient, luminance, toPaint, type ColorInput, type Rgba } from '../color'
import { matScale, mul, pathBounds, rectPath, reverseRing, transformPath, type Mat, type Path, type Vec } from '../geometry'
import { mountTree, Node, objectName, rebindCloneParts, type BlendMode, type NodeProps, type PropName, type StageImage } from '../node'
import type { DrawOp } from '../display'
import { clock } from '../track'
import { text, TextNode, type TextOptions } from '../text'
import { said } from '../objects/util'
import { brickCut, brickPlaces, brickSurface, type BrickBond, type BrickPlace, type BrickPlan } from './brick'
import { chalkLayer, edgeLayer, engraveLayer, inkLayer, paintLayer, raiseLayer, type LetterPlan } from './layers'
import { filled, shapeBounds, type Shape } from './mask'
import { clamp, hash } from './noise'
import { joined, outlineKey, outlineOf } from './outline'
import { flatten, imageOf, once, partOn, Piece, type Placed } from './picture'
import { pushShadow, softShadow } from './shadow'
import type { PixelImage } from '../pixels'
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
    /** The side that the light comes from, or an angle in radians, as `rotation` has it: 0 is the right, and Math.PI / 2 is the bottom. Defaults to top-left. */
    from?: LightSide | number
    /** How high the light is over the surface, in radians from 0.09 to Math.PI / 2. A low light shows the relief. Defaults to 0.56. */
    elevation?: number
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
}
const WHOLE: WallState = { frame: 0, time: 0, mortar: 1, loose: [] }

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
const sine = (radians: number): number => step(Math.sin(radians))
const RIGHT_ANGLE = Math.PI / 2

function tint(owner: string, name: string, color: MaterialLight['color']): Rgb {
    if (typeof color === 'string' && TINTS[color]) return TINTS[color]!
    const [r, g, b] = rgbOf(owner, name, color!)
    // The color of a light says its hue. Its strength is another option.
    const [lr, lg, lb] = [r * r + 64, g * g + 64, b * b + 64], mean = (lr * 0.3 + lg * 0.59 + lb * 0.11)
    return [step(lr / mean), step(lg / mean), step(lb / mean)]
}

/** The light of the options as numbers. */
export function farLight(owner: string, light: MaterialLight = {}, lamp = false): FarLight {
    known(`${owner} light`, light, ['from', 'elevation', 'strength', 'color', 'ambient'])
    const from = light.from ?? 'top-left'
    let side: Vec
    if (typeof from === 'number') {
        if (!Number.isFinite(from) || Math.abs(from) > 2 * Math.PI) throw new Error(`${owner}: the side of the light is ${said(from)}. Give a side, such as top-left, or an angle in radians: 0 is the right, and Math.PI / 2 is the bottom`)
        side = [sine(from + RIGHT_ANGLE), sine(from)]
    } else side = SIDES[oneOf(owner, 'light.from', from, Object.keys(SIDES))]!
    const high = light.elevation ?? 0.56
    if (typeof high !== 'number' || !(high >= 0.09 && high <= RIGHT_ANGLE + 1e-9)) throw new Error(`${owner}: light.elevation is ${said(high)}. Give radians over the surface, from 0.09 to Math.PI / 2. Degrees times Math.PI / 180 are radians`)
    const z = sine(high), flat = sine(RIGHT_ANGLE - high), color = tint(owner, 'light.color', light.color ?? (lamp ? 'cold' : 'neutral'))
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
function pushPiece(ops: DrawOp[], node: Node, piece: Piece, lamp: NearLight | null, matrix: Mat, alpha: number, blend: BlendMode, clips?: readonly Path[]): void {
    pushPicture(ops, node, imageOf(piece.under(lamp), piece.part), piece.part, matrix, alpha, blend, clips)
}

/** Draw a picture of a part of a material. A picture of no size is not made. */
function pushPicture(ops: DrawOp[], node: Node, image: StageImage, part: Part, matrix: Mat, alpha: number, blend: BlendMode, clips?: readonly Path[], x = part.x, y = part.y): void {
    if (alpha <= 0.002 || matScale(matrix) < 1e-6) return
    const [a, b, c, d, e, f] = matrix
    ops.push({ kind: 'image', image, matrix: [a, b, c, d, e + a * x + c * y, f + b * x + d * y], alpha, blend, node, ...(clips ? { clips } : {}) })
}

/** Draw marks as one picture. One picture needs no layer. */
function pushTogether(ops: DrawOp[], node: Node, marks: DrawOp[], alpha: number, blend: BlendMode, clips?: readonly Path[]): void {
    if (marks.length === 0 || alpha <= 0.002) return
    const [only] = marks
    if (alpha >= 1 && blend === 'normal' && !clips) ops.push(...marks)
    else if (marks.length === 1 && only!.kind !== 'path') ops.push({ ...only!, alpha: only!.alpha * alpha, blend, ...(clips ? { clips: [...clips, ...(only!.clips ?? [])] } : {}) })
    else ops.push({ kind: 'layer', ops: marks, alpha, blend, blur: 0, matte: null, node, ...(clips ? { clips } : {}) })
}

const blendOf = (node: Node, inherited: BlendMode | undefined): BlendMode => {
    const own = node.get('blend')
    return own !== 'normal' ? own : inherited ?? 'normal'
}

/** From this z to the next whole one, a brick takes its place among the bricks by how far it went. */
const LOOSE_Z = 1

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
        this.base.z = LOOSE_Z
        this.data['decoration'] = true
        this.data['picture'] = 'a brick of a wall'
        objectName(this, 'brick')
        this.rawOps = function (this: Brick, matrix, alpha, ops, blend) {
            if (this.atRest() || matScale(matrix) < 1e-6) return
            this.wall.shadeBrick(this, alpha, ops)
            const { pixels, part } = this.wall.cutBrick(this)
            pushPicture(ops, this, imageOf(pixels, part), part, matrix, alpha, blendOf(this, blend), undefined, part.x - this.place.x, part.y - this.place.y)
        }
    }
    /** A brick that went farther is in front, so a brick that flies stays in front of one that starts to move. */
    override get<K extends PropName>(prop: K): NodeProps[K] {
        const value = super.get(prop)
        if (prop !== 'z' || !((value as number) >= LOOSE_Z && (value as number) < LOOSE_Z + 1)) return value
        return LOOSE_Z + Math.min(this.away(), 9999) / 10000 as NodeProps[K]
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
        this.data['picture'] = 'a letter on a material'
        this.data['decoration'] = true
        this.data['part'] = [piece.part.x, piece.part.y]
        this.rawOps = function (this: Letter, matrix, alpha, ops, blend) {
            const how = blendOf(this, blend), wall = wallOf(this)
            if (!wall) return
            const flat = wall.flat(this)
            if (flat && wall.layered) return
            // A letter that a film moves is not on the bricks that were under it.
            const around = flat ? wall.around(matrix, this) : null
            if (around !== 'none') pushPiece(ops, this, this.piece, wall.lamp?.light() ?? null, matrix, alpha * wall.mortarShows(), how, around ? [...(wall.clips ?? []), around] : wall.clips)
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

const shapeKey = (shape: Shape): string => {
    // A short key of a long shape: two hashes of its numbers, in steps that are finer than a texel.
    let a = 17, b = 91, n = 0
    const add = (path: Path): void => {
        for (const ring of path) for (let i = 0; i < ring.p.length; i++, n++) {
            const v = Math.round(ring.p[i]! * 64)
            a = Math.imul(a ^ v, 0x9e3779b1) ^ (a >>> 13)
            b = Math.imul(b + v, 0x85ebca6b) ^ (b >>> 11)
        }
    }
    shape.fills.forEach(add)
    for (const { path } of shape.strokes) add(path)
    return `${n}:${a >>> 0}:${b >>> 0}:${shape.strokes.map(({ width, butt }) => `${Math.round(width * 64)}${butt ? 'b' : ''}`).join()}`
}

/** The edge of a sheet: no knife cuts it as a line, and the years take pieces of it. */
function sheetPath(width: number, height: number, rough: number, seed: number, beyond: { x: boolean; y: boolean }): Path {
    // A sheet that is as large as the frame has its edges outside the frame.
    const points: [number, number][] = [], hw = width / 2 + (beyond.x ? 8 : 0), hh = height / 2 + (beyond.y ? 8 : 0)
    const wander = (side: number, at: number): number => {
        const slow = at / 60, k = Math.floor(slow), t = slow - k, s = t * t * (3 - 2 * t)
        const a = hash(k, side, seed + 41), b = hash(k + 1, side, seed + 41)
        const nick = rough > 2 && hash(Math.floor(at / 24), side, seed + 47) > 0.93 ? hash(Math.floor(at / 24), side, seed + 48) * 4 : 0
        return ((a + (b - a) * s - 0.5) * 1.7 + (hash(Math.floor(at / 5), side, seed + 43) - 0.5) * 0.55) * rough - nick * hash(Math.floor(at / 3), side, seed + 49)
    }
    const walk = (length: number, put: (at: number) => [number, number]): void => { for (let at = 0.8; at < length - 2; at += 5) points.push(put(at)) }
    walk(hw * 2, (at) => [-hw + at, -hh - wander(0, at)])
    walk(hh * 2, (at) => [hw + wander(1, at), -hh + at])
    walk(hw * 2, (at) => [hw - at, hh + wander(2, at)])
    walk(hh * 2, (at) => [-hw - wander(3, at), hh - at])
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
    private readonly beds = new Map<Brick, { lit: PixelImage; image: StageImage; part: Part }>()
    private readonly faces = new Map<string, Shape>()
    /** @internal */ state: WallState | null = null
    /** What the frame that is drawn now has: where the wall is, its cut, and if the letters are in its layer. @internal */
    matrix: Mat | null = null
    /** @internal */ clips: readonly Path[] | undefined = undefined
    /** @internal */ layered = false
    private bedded: Surface | null = null
    private tones: { width: number; height: number; far: Float32Array; own: Float32Array } | null = null
    private readonly lamps = new WeakMap<StageImage, NearLight>()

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
        const outline = shape ?? (sheet ? sheetPath(width, height, sheet * (0.5 + plan.age), seed, { x: width >= (clock.canvas?.width ?? Infinity), y: height >= (clock.canvas?.height ?? Infinity) }) : null)
        this.outline = outline ?? rectPath(-width / 2, -height / 2, width, height)
        const edge = number('material', 'edge', options.edge ?? (shape ? 3 : sheet ? 0.6 : 0), 0, 60, 'the width of the edge')
        const part = partOn(plan, this.texels, -width / 2, -height / 2, width / 2, height / 2)
        // A surface that is not a whole number of texels is cut at its own edge.
        this.clip = outline ?? (part.width !== width || part.height !== height ? this.outline : null)
        this.key = JSON.stringify([kind, plan, this.bricksPlan, this.far, this.texels, !!this.lamp])
        const cut = filled(this.outline), layers: Layer[] = edge > 0 ? [edgeLayer(cut, edge)] : []
        this.piece = once(`${this.key} ${edge > 0 ? `${edge} ${shapeKey(cut)}` : ''}`, () => new Piece(this.surface, this.far, part, this.texels, layers, !!this.lamp))
        this.base.path = this.outline
        this.layoutBox = [-width / 2, -height / 2, width / 2, height / 2]
        objectName(this, kind === 'brick' ? 'brick wall' : `${kind} surface`)
        this.data['part'] = [part.x, part.y]
        this.data['picture'] = `a ${kind === 'brick' ? 'brick wall' : `${kind} surface`}`
        this.tell()
        this.rawOps = function (this: Material, matrix, alpha, ops, blend) { this.paint(matrix, alpha, ops, blendOf(this, blend)) }
    }

    /** A copy has bricks, letters and a lamp of its own, so it must not use what the first one found in this frame. */
    protected override [rebindCloneParts](copy: this): void {
        copy.state = null
        copy.tell()
    }

    /** What the film check asks: how bright a part is. */
    private tell(): void {
        this.data['tone'] = (image: StageImage, x0: number, y0: number, x1: number, y1: number) => this.tone(x0, y0, x1, y1, this.lamps.get(image) ?? null)
    }

    /** The outline of a material is not its path with a paint. */
    get [outlineKey](): Path {
        return this.outline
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
        const lamp = this.lamp?.light() ?? null, clips = this.clipsAt(matrix), { mortar, loose } = this.now()
        this.matrix = matrix
        this.clips = clips
        // A letter is a picture over the picture of the wall. Where the wall lets the film through, the two would cover
        // more than one of them does, so they are one layer then.
        this.layered = alpha < 0.999 || blend !== 'normal' || mortar < 1
        const image = imageOf(this.piece.under(lamp), this.piece.part)
        if (lamp) this.lamps.set(image, lamp)
        // The bed that each loose brick left.
        const beds = (to: DrawOp[], cut?: readonly Path[]): void => {
            for (const brick of loose) {
                const open = brick.get('visible') ? clamp(brick.away() / 3 + (1 - brick.get('opacity'))) : 1
                if (open <= 0.002) continue
                const bed = this.bedOf(brick, lamp)
                pushPicture(to, brick, bed.image, bed.part, matrix, open, 'normal', cut)
            }
        }
        if (!this.layered) {
            pushPicture(ops, this, image, this.piece.part, matrix, alpha, blend, clips)
            beds(ops, clips)
            return
        }
        const wall: DrawOp[] = [], whole: DrawOp[] = []
        if (mortar > 0.002) {
            pushPicture(wall, this, image, this.piece.part, matrix, 1, 'normal')
            for (const letter of this.letters()) pushPiece(wall, letter, letter.piece, lamp, matrix, shownOf(letter), 'normal')
            beds(wall)
        }
        pushTogether(whole, this, wall, mortar, 'normal', clips)
        // With the mortar gone in part, the wall draws the bricks that are at their place, under all that are loose.
        if (mortar < 1) {
            for (const brick of this.list ?? []) {
                if (!brick.atRest()) continue
                const { pixels, part } = this.cutBrick(brick)
                pushPicture(whole, brick, imageOf(pixels, part), part, matrix, 1, 'normal')
            }
        }
        pushTogether(ops, this, whole, alpha, blend)
    }

    /** The letters that lie on the wall as a film wrote them. A letter that a film moves, or blends in its own way, is not one of them. */
    private letters(): Letter[] {
        return this.children.flatMap((child) => (child instanceof Lettering && child.get('visible') ? child.chars : []))
            .filter((letter): letter is Letter => letter instanceof Letter && letter.get('visible') && shownOf(letter) > 0.002 && this.flat(letter))
    }

    /** True for a letter that is where it was written. @internal */
    flat(letter: Node): boolean {
        for (let up: Node | null = letter; up && up !== this; up = up.parent) {
            const [a, b, c, d, e, f] = up.localMatrix()
            if (a !== 1 || b !== 0 || c !== 0 || d !== 1 || e !== 0 || f !== 0 || up.get('blend') !== 'normal' || up.get('dim') !== 1) return false
        }
        return true
    }

    /** The shadow that a loose brick throws on the wall, on its paint, and on the bricks that are drawn before it. @internal */
    shadeBrick(brick: Brick, alpha: number, ops: DrawOp[]): void {
        const away = brick.away(), strong = clamp(away / 14) * 0.6 * this.mortarShows()
        if (strong <= 0.01 || !this.matrix) return
        const lift = Math.min(30, 5 + away * 0.1), { width, height } = brick.place
        const shade = softShadow(this.face(width, height), Math.max(8, Math.round(lift * 0.35) * 2))
        pushShadow(ops, brick, shade, mul(mul(this.matrix, [1, 0, 0, 1, -this.far.x * lift, -this.far.y * lift]), brick.localMatrix()), alpha * strong, 'normal', this.clips)
    }

    /** The face of a brick. Bricks of one size have one shape, so that they have one soft shadow. */
    private face(width: number, height: number): Shape {
        const key = `${width} ${height}`
        let found = this.faces.get(key)
        if (!found) this.faces.set(key, found = filled(rectPath(-width / 2, -height / 2, width, height)))
        return found
    }

    /** What the wall is in this frame: how much mortar shows, and which bricks are loose. */
    private now(): WallState {
        if (!this.list) return WHOLE
        if (this.state?.frame === clock.frame && this.state.time === clock.now && clock.mode === 'render') return this.state
        const mortar = this.bed ? (this.bed.get('visible') ? this.bed.get('opacity') : 0) : 1
        return this.state = { frame: clock.frame, time: clock.now, mortar, loose: this.list.filter((brick) => !brick.atRest()) }
    }

    /** How much of the mortar shows. @internal */
    mortarShows(): number {
        return this.now().mortar
    }

    /** The picture of a brick out of the picture of the wall, with the paint that is on it. @internal */
    cutBrick(brick: Brick): Placed {
        const lamp = this.lamp?.light() ?? null, { x, y, width, height } = brick.place, part = this.cell(brick.place, 3)
        const over = this.letters().map((letter): Placed => ({ pixels: letter.piece.under(lamp), part: letter.piece.part, alpha: Math.round(shownOf(letter) * 64) / 64 })).filter(({ part: own }) =>
            own.x <= x + width / 2 && own.y <= y + height / 2 && own.x + own.width >= x - width / 2 && own.y + own.height >= y - height / 2)
        const from: Placed[] = [{ pixels: this.piece.under(lamp), part: this.piece.part, alpha: 1 }, ...over]
        if (brick.cut && sameParts(brick.cut.from, from)) return brick.cut.placed
        const pixels = flatten(from[0]!, part, this.texels, brickCut(this.bricksPlan!, brick.place, 0), from.slice(1))
        brick.cut = { from, placed: { pixels, part, alpha: 1 } }
        return brick.cut.placed
    }

    /** The bed of a brick. The beds of one course are one piece, so a burst does not make the mortar around each brick again. */
    private bedOf(brick: Brick, lamp: NearLight | null): { image: StageImage; part: Part } {
        const { place } = brick, { width } = this.plan
        const course = once(`${this.key} beds ${place.row}`, () => new Piece(
            this.bedded ??= brickSurface(this.bricksPlan!, true), this.far,
            partOn(this.plan, this.texels, -width / 2, place.y - place.height / 2 - 5, width / 2, place.y + place.height / 2 + 5), this.texels, [], !!this.lamp))
        const lit = course.under(lamp), last = this.beds.get(brick)
        if (last?.lit === lit) return last
        const part = this.cell(place, 5)
        const made = { lit, course, part, image: imageOf(flatten({ pixels: lit, part: course.part, alpha: 1 }, part, this.texels, brickCut(this.bricksPlan!, place, 2.2), []), part) }
        this.beds.set(brick, made)
        return made
    }

    /** What a letter on the wall is cut to: all but the loose bricks under it. Null for no cut, and `none` when nothing of it is left. @internal */
    around(matrix: Mat, letter: { readonly piece: Piece }): Path | 'none' | null {
        if (!this.list) return null
        const { mortar, loose } = this.now()
        if (mortar <= 0.002) return 'none'
        if (mortar === 1 && loose.length === 0) return null
        const { part } = letter.piece
        const under = (mortar < 1 ? this.list : loose).filter((brick) => part.x <= brick.place.x + brick.place.width / 2 && part.x + part.width >= brick.place.x - brick.place.width / 2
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
        const shapes = outlineOf(node, typeof content === 'string' ? node.localMatrix() : mul([1, 0, 0, 1, at[0]!, at[1]!], node.localMatrix()))
        if (shapes.length === 0) throw new Error(`${owner}: the ${typeof content === 'string' ? `text ${JSON.stringify(content)} has no letters` : 'node has no fill and no line'}. Give something to put on the material`)
        const relief = style === 'engrave' || style === 'raise' || style === 'press'
        const ink = color === undefined ? readable(rgbOf(owner, 'color', traits.ink), this.plan.color) : rgbOf(owner, 'color', color)
        const tall = Math.max(...shapes.map(({ shape }) => shapeBounds(shape)?.height ?? 0))
        // A cut is not deeper than its letters can hold.
        const natural = relief ? Math.min(traits.depth >= 2 ? traits.depth : 4, tall * 0.055 + 0.5) : traits.depth < 2 ? traits.depth : 0.35
        const letters: Omit<LetterPlan, 'shape' | 'all'> = {
            color: ink, wear: number(owner, 'wear', wear ?? 0.3, 0, 1, 'a wear'), seed: this.plan.seed, filled: color !== undefined, soft: style === 'press',
            depth: number(owner, 'depth', depth ?? natural, 0, 60, 'a depth'), size: tall,
        }
        const all = joined(shapes), allKey = relief ? shapeKey(all) : ''
        const make = { paint: paintLayer, ink: inkLayer, chalk: chalkLayer, engrave: engraveLayer, raise: raiseLayer, press: engraveLayer }[style]
        const out = new Lettering(style)
        out.source = node instanceof TextNode ? node.source : ''
        out.label = out.source
        // The check reads a letter as text of this color. A letter with no color of its own is a light and a shade on the material.
        const [r, g, b] = relief && color === undefined ? this.plan.color.map((v) => v * (style === 'raise' ? 1.12 : 0.6)) as unknown as Rgb : ink
        if (node instanceof TextNode) node.drawer = out
        for (const { leaf, shape, matrix } of shapes) {
            const bounds = shapeBounds(shape)
            if (!bounds) continue
            const layer = make({ ...letters, shape, all }), room = layer.reach + 2
            const piece = once(`${this.key} ${style} ${JSON.stringify(letters)} ${shapeKey(shape)} ${allKey}`, () => new Piece(this.surface, this.far, partOn(this.plan, this.texels, bounds.x - room, bounds.y - room, bounds.x + bounds.width + room, bounds.y + bounds.height + room), this.texels, [layer], !!this.lamp))
            const char = new Letter(shape.fills[0] ?? rectPath(bounds.x, bounds.y, bounds.width, bounds.height), piece)
            char.data['char'] = leaf.data['key']
            leaf.data['written'] = true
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
     * texels, in the light from far and under a lamp. The film check compares text with it.
     */
    private tone(x0: number, y0: number, x1: number, y1: number, lamp: NearLight | null): { lit: Tones; bare: Tones } {
        // One texel for each six pixels gives the same mean and the same spread as the picture.
        const cell = 6
        if (!this.tones) {
            const width = Math.max(4, Math.round(this.plan.width / cell)), height = Math.max(4, Math.round(this.plan.height / cell))
            const { kept } = develop(this.surface, this.far, { x: -this.plan.width / 2, y: -this.plan.height / 2, width: width * cell, height: height * cell }, 1 / cell, [], true)
            const far = new Float32Array(width * height), own = new Float32Array(width * height)
            // Near to the curve of sRGB, with no power.
            const part = (v: number): number => v * v * (0.2 + 0.8 * v)
            const bright = (r: number, g: number, b: number): number => 0.2126 * part(r / 255) + 0.7152 * part(g / 255) + 0.0722 * part(b / 255)
            for (let i = 0; i < far.length; i++) {
                far[i] = bright(kept!.lit[i * 4]!, kept!.lit[i * 4 + 1]!, kept!.lit[i * 4 + 2]!)
                own[i] = bright(kept!.color[i * 3]!, kept!.color[i * 3 + 1]!, kept!.color[i * 3 + 2]!)
            }
            this.tones = { width, height, far, own }
        }
        const { width, height, far, own } = this.tones, ox = -this.plan.width / 2, oy = -this.plan.height / 2
        const left = clamp(Math.floor((x0 - ox) / cell), 0, width - 1), right = clamp(Math.ceil((x1 - ox) / cell), left + 1, width)
        const top = clamp(Math.floor((y0 - oy) / cell), 0, height - 1), bottom = clamp(Math.ceil((y1 - oy) / cell), top + 1, height)
        const lit = new Spread(), bare = new Spread()
        for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
            let v = far[y * width + x]!
            if (lamp) {
                const dx = lamp.x - ox - (x + 0.5) * cell, dy = lamp.y - oy - (y + 0.5) * cell, flat = dx * dx + dy * dy, fall = 1 + flat / (lamp.reach * lamp.reach)
                v = Math.min(1, v + own[y * width + x]! * lamp.strength / (fall * fall) * lamp.z / Math.sqrt(flat + lamp.z * lamp.z))
            }
            lit.add(v)
            bare.add(own[y * width + x]!)
        }
        return { lit: lit.tones(), bare: bare.tones() }
    }
}

interface Tones { readonly low: number; readonly mean: number; readonly high: number }

/** The mean of some values, and how far they are from it. */
class Spread {
    private sum = 0
    private square = 0
    private n = 0
    add(value: number): void {
        this.sum += value
        this.square += value * value
        this.n++
    }
    tones(): Tones {
        const mean = this.sum / this.n, spread = Math.sqrt(Math.max(0, this.square / this.n - mean * mean))
        return { low: Math.max(0, mean - spread * 0.6), mean, high: Math.min(1, mean + spread * 0.6) }
    }
}

const sameParts = (a: readonly Placed[], b: readonly Placed[]): boolean => a.length === b.length && a.every((item, i) => item.pixels === b[i]!.pixels && item.alpha === b[i]!.alpha)

/** How much of a letter shows on its material. */
const shownOf = (letter: Node): number => clamp(letter.get('opacity') * (letter.parent?.get('opacity') ?? 1))

/** The default color of a mark, or a light or a dark one where the default is too near to the color of the material. */
function readable(ink: Rgb, color: Rgb): Rgb {
    const on: Rgba = [...color, 1]
    if (contrast([...ink, 1], on) >= 3) return ink
    return luminance(on) > 0.2 ? [35, 38, 43] : [239, 230, 211]
}

/** The outlines that a node has, with a fill or not: a circle with no fill cuts a disk. */
function pathsOf(node: Node): Path {
    const visit = (current: Node, matrix: Mat): Path => [
        ...(current instanceof Material ? transformPath(current.outline, matrix) : transformPath(current.get('path') ?? [], matrix)),
        ...(current instanceof Material ? [] : current.children.flatMap((child) => visit(child, mul(matrix, child.localMatrix())))),
    ]
    return visit(node, node.localMatrix())
}

/** The path of a shape option: a path as it is, or the outlines of a node. */
export function shapeOf(owner: string, shape: Path | Node): Path {
    if (shape instanceof Node) {
        const path = pathsOf(shape)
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
