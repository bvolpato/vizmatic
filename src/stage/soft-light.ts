import { luminance, mixColor, sampleStops, isGradient, toPaint, parseColor, type ColorInput, type Paint, type Rgba } from './color'
import { mul, pathBounds, rectPath, transformPath, unionBounds, invert, apply, type Bounds, type Mat } from './geometry'
import { Node, objectName, type BlendMode, type StageImage } from './node'
import { grain, Kept, type Field, type LightPicture } from './light-picture'
import { midnight, paper, type LookToken } from './look'
import { clock } from './track'

/** Lights as nodes: what each one looks like, and what it does to the picture that it falls on. `light-picture` draws them. */

const frame = (): number | null => (clock.mode === 'render' ? clock.frame : null)
const fields = new Kept<Float32Array>(10_000_000, (made) => made.length, frame)
const lights = new Kept<LightPicture>(10_000_000, (made) => made.field.length, frame)

/** The light of a field at each sample. A light that fades, or that changes its color, has the same field. */
export function sampled(key: string, width: number, height: number, field: Field): Float32Array {
    return fields.get(`${key} ${width} ${height}`, () => {
        const out = new Float32Array(width * height)
        for (let j = 0, o = 0; j < height; j++) {
            const y = (j + 0.5) / height * 2 - 1
            for (let i = 0; i < width; i++, o++) out[o] = field((i + 0.5) / width * 2 - 1, y)
        }
        return out
    })
}

/** The same light at the same samples is the same object, so a painter has one picture of it. */
export function lightPicture(key: string, make: () => Omit<LightPicture, 'key'>): LightPicture {
    return lights.get(key, () => ({ key, ...make() }))
}

/** The colors of a sky for each of its rows. A color turns into the next with no line where it starts. */
export function skyPicture(stops: readonly (readonly [number, Rgba])[]): LightPicture {
    return lightPicture(`sky ${stops.map(([at, c]) => `${at} ${c.join(' ')}`).join(' ')}`, () => {
        // The mean of the colors around a row takes the corner off each stop.
        const rows = 256, reach = 14
        const line = Array.from({ length: rows + reach * 2 }, (_, i) => sampleStops(stops, (i - reach + 0.5) / rows))
        const field = new Float32Array(rows * 3)
        for (let i = 0; i < rows; i++) {
            let weight = 0
            for (let k = -reach; k <= reach; k++) {
                const w = 1 + Math.cos(Math.PI * k / (reach + 1)), c = line[i + k + reach]!
                weight += w
                for (let n = 0; n < 3; n++) field[i * 3 + n]! += w * c[n]!
            }
            for (let n = 0; n < 3; n++) field[i * 3 + n]! /= weight
        }
        return { width: 1, height: rows, field, sky: true, color: [1, 1, 1], adds: true, gain: 1 }
    })
}

const stageImages = new WeakMap<LightPicture, StageImage>()

/** A light at a size. The same light at the same size is the same object, so a frame that repeats is seen as one. */
export function stageImage(light: LightPicture, width: number, height: number): StageImage {
    const known = stageImages.get(light)
    if (known && known.width === width && known.height === height) return known
    const made: StageImage = { src: '', width, height, light }
    stageImages.set(light, made)
    return made
}

// ── The picture that a light falls on ───────────────────────────────────────

/** The frame of the film that is built or drawn now. */
export function frameSize(): { width: number; height: number } {
    return clock.canvas ?? { width: 1920, height: 1080 }
}

/** The node above a node: its parent, or the node whose `draw` built it. */
const above = (node: Node): Node | null => node.parent ?? node.drawer

/** How much of a node the frame shows now: its opacity, and that of all that it is in. A node that is not on the stage has none. */
function shownOf(node: Node): number {
    let shown = 1, top = node
    for (let up: Node | null = node; up; up = above(up)) {
        shown *= (up.get('visible') ? up.get('opacity') : 0) * (up.pictureOf?.get('opacity') ?? 1)
        top = up
    }
    return top.mounted ? shown : 0
}

/** The matrix of a node on the stage, also in a drawing that a function makes again on each frame. */
export function stageMatrix(node: Node): Mat {
    let m = node.localMatrix()
    for (let up = above(node); up; up = above(up)) m = mul(up.localMatrix(), m)
    return m
}

/** On a color that is nearly white, light does not show, so a light takes ink there, as a wash on paper does. A blue sky at noon is not white. */
const nearlyWhite = (color: Rgba): boolean => luminance(color) > 0.6

const backdrop = (): Rgba => (clock.canvas as { backdrop?: Rgba } | null)?.backdrop ?? parseColor('bg')

/** What is behind the lights: its color, and from 0 to 1 how much of it is nearly white. */
interface Ground { readonly color: Rgba; readonly white: number }

/** The skies of the frame that is drawn now, in their order. A sky that is cut by a matte or a clip is only behind what is in there with it. */
let skies: (Ground & { readonly inside: Node | null })[] = [], skiesOf = -1

/** The node that is drawn now. */
let viewer: Node | null = null

/** Draw a node on the ground that is behind it. */
export function onGround<T>(node: Node, draw: () => T): T {
    const before = viewer
    viewer = node
    try { return draw() } finally { viewer = before }
}

function groundNow(): Ground {
    if (clock.mode === 'render' && skiesOf === clock.frame) for (let i = skies.length - 1; i >= 0; i--) {
        const sky = skies[i]!
        let up = viewer
        while (up && up !== sky.inside) up = above(up)
        if (up === sky.inside) return sky
    }
    const color = backdrop()
    return { color, white: nearlyWhite(color) ? 1 : 0 }
}

/** A sky of this frame, for the lights that are drawn after it. */
export function setGround(node: Node, stops: readonly (readonly [number, Rgba])[]): void {
    if (clock.mode !== 'render') return
    let inside: Node | null = node
    while (inside && !inside.matteNode && !inside.clipPath) inside = above(inside)
    const behind = onGround(node, groundNow), own = sampleStops(stops, 0.5), shown = Math.min(1, shownOf(node))
    // At rest, one that is half clear is what it looks like over what is behind it.
    const rest = (share: number): number => (share <= 0 ? behind.white : share >= 1 ? +nearlyWhite(own) : +nearlyWhite(mixColor(behind.color, own, share)))
    let white = rest(shown)
    // While it fades, the ground goes from what it was to what it will be, so nothing in front of it jumps.
    const now = clock.now, fade = fadeOf(node)
    if (fade) {
        const [from, to] = fade.map((time) => {
            clock.now = time
            try { return Math.min(1, shownOf(node)) } finally { clock.now = now }
        }) as [number, number]
        if (from !== to) white = rest(from) + (rest(to) - rest(from)) * Math.min(1, Math.max(0, (shown - from) / (to - from)))
    }
    if (skiesOf !== clock.frame) skies = []
    skiesOf = clock.frame
    skies.push({ color: mixColor(behind.color, own, shown), white, inside })
}

/** The times of the fade of a node, or of what it is in, that is on now. */
function fadeOf(node: Node): [from: number, to: number] | null {
    for (let up: Node | null = node; up; up = above(up)) for (const one of [up, up.pictureOf]) {
        const key = one?.tracks?.get('opacity')?.keys.find(({ t0, t1, at }) => at && t0 <= clock.now && clock.now < t1)
        if (key) return [key.t0, key.t1]
    }
    return null
}

/** From 0 to 1, how much of what is behind the lights is nearly white. Between the two, one sky fades over another. */
export const whiteShare = (): number => groundNow().white

/** True when a light adds to what is behind it. */
export const darkPicture = (): boolean => whiteShare() < 0.5

/** The brightest channel of what is behind everything. */
function backdropPeak(): number {
    const { color } = groundNow()
    return Math.max(color[0], color[1], color[2])
}

/** A color of the look by its name. Under a dark sky in a light look, and the other way around, it is the color of a look that fits. */
export function groundToken(name: LookToken): Rgba {
    const white = whiteShare(), own = nearlyWhite(parseColor('bg')) ? 1 : 0
    return mixColor(parseColor(name), parseColor((own ? midnight : paper).colors[name]), Math.abs(white - own))
}

export function solidOf(input: ColorInput | Paint): Rgba {
    const paint = toPaint(input as ColorInput)
    return isGradient(paint) ? sampleStops(paint.stops, 0.5) : paint as Rgba
}

/** The color of a light with its largest channel at 1, and how much is left of it. */
function emission(color: Rgba): { color: [number, number, number]; peak: number } {
    const peak = Math.max(1, color[0], color[1], color[2])
    return { color: [color[0] / peak, color[1] / peak, color[2] / peak], peak: peak / 255 * color[3] }
}

/**
 * What a light takes from paper. A pigment of a light look is dark, so that a thin line is easy to read. As a wash
 * it would be a stain, so a light takes the hue of the pigment at its brightest.
 */
function absorption(color: Rgba): { color: [number, number, number]; peak: number } {
    const top = Math.max(1, color[0], color[1], color[2]), low = Math.min(color[0], color[1], color[2])
    const bright: Rgba = [color[0] * 255 / top, color[1] * 255 / top, color[2] * 255 / top, 1]
    const tint = mixColor(bright, [255, 255, 255, 1], 0.12)
    // A gray has no hue to take, and a little of one would be a stain. It takes all channels alike. A white takes a little.
    const hue = Math.min(1, (top - low) / top / 0.4), gray = Math.max(0.22, 1 - (color[0] + color[1] + color[2]) / 765)
    const lost = [0, 1, 2].map((i) => (1 - tint[i]! / 255) * hue + gray * (1 - hue))
    const peak = Math.max(0.05, ...lost)
    return { color: lost.map((value) => value / peak) as [number, number, number], peak: peak * color[3] }
}

// ── Nodes ───────────────────────────────────────────────────────────────────

/** The color of a picture that adds light, or that takes it, and how much of the picture is left. */
export function lightColor(color: Rgba, adds: boolean): { color: [number, number, number]; peak: number } {
    const look = adds ? emission(color) : absorption(color)
    // 64 levels of a channel, so that a light that changes its color has a picture for each step and not for each frame.
    return { peak: look.peak, color: look.color.map((value) => Math.round(value * 63) / 63) as [number, number, number] }
}

/** One picture of a light: what it looks like, and where it is in the light. */
export interface Layer {
    /** Names the field. Two layers with one key have one picture. */
    readonly key: string
    readonly field: Field
    readonly left: number
    readonly top: number
    readonly width: number
    readonly height: number
    /** How bright it is. As a number over 1, the middle burns toward white. A function of time gives a share from 0 to 1. */
    readonly strength: number | ((time: number) => number)
    /** How far over white the field goes, for a layer whose strength is a function of time. */
    readonly gain?: number
    /** The field has fine detail, so the picture is drawn with care and not with the nearest pixel. */
    readonly fine?: boolean
    /** A bright core, whose edge is as sharp as a mark. */
    readonly sharp?: boolean
    /** Detail in a small area, which the painter scales with care. */
    readonly smooth?: boolean
    /** The most pixels of its picture, when fewer than usual are enough. */
    readonly room?: number
    /** It is over in a moment, so one picture serves all of its brightness. */
    readonly steady?: boolean
    /** A turn and a scale around the origin of the light, at the time of the frame. */
    readonly move?: (time: number) => { turn?: number; scale?: number }
    /** Takes light away, in the color of the layer, also on a dark picture. */
    readonly shade?: boolean
    /** Its own color, in place of the color of the light. */
    readonly color?: (own: Rgba) => Rgba
}

const SAMPLES = [32, 64, 128, 192, 256, 384, 512, 768, 1024]

/** How many samples a layer has. `longest` is how long it is in the frame: a light with detail has more when it is large. */
function samplesOf(layer: Layer, longest: number): [width: number, height: number] {
    // Where a light burns white, its edge is as sharp as a mark.
    const hot = (layer.gain ?? (typeof layer.strength === 'number' ? layer.strength : 1)) > 1 || layer.sharp
    const want = hot ? Math.min(768, longest * (layer.steady ? 0.5 : 1.2)) : layer.fine ? longest * (layer.steady ? 0.3 : 0.6) : 96 + longest * 0.12
    const size = SAMPLES.find((n) => n >= want) ?? SAMPLES[SAMPLES.length - 1]!
    return [Math.max(8, Math.round(size * Math.min(1, layer.width / layer.height))), Math.max(8, Math.round(size * Math.min(1, layer.height / layer.width)))]
}

function pictureOf(layer: Layer, longest: number, color: readonly [number, number, number], adds: boolean, gain: number, shade: number | undefined): LightPicture {
    const [width, height] = samplesOf(layer, longest)
    return lightPicture(`${layer.key} ${width} ${height} ${color.join(' ')} ${adds} ${gain.toFixed(2)} ${shade ?? ''} ${layer.room ?? ''} ${layer.steady ? `${layer.width} ${layer.height}` : ''}`, () => ({
        width, height, field: sampled(layer.key, width, height, layer.field), color, adds, gain, shade, fine: layer.fine, smooth: layer.smooth, room: layer.room, ...(layer.steady ? { steady: [layer.width, layer.height] as const } : {}),
    }))
}

/** A light: pictures that the frame paints behind and over the marks of the film. It is a node as any other. */
export class SoftLight extends Node {
    readonly layers: Layer[]
    /** The box that the light reaches, in the coordinates of the light. */
    readonly reach: readonly [left: number, top: number, right: number, bottom: number]

    constructor(name: string, color: ColorInput, layers: Layer[]) {
        super()
        this.layers = layers
        this.reach = [
            Math.min(...layers.map((layer) => layer.left)), Math.min(...layers.map((layer) => layer.top)),
            Math.max(...layers.map((layer) => layer.left + layer.width)), Math.max(...layers.map((layer) => layer.top + layer.height)),
        ]
        // A node with no shape draws no fill, so the fill is the color of the light: `recolor` and `indicate` change it.
        this.base.fill = toPaint(color)
        this.data['atmosphere'] = 'light'
        objectName(this, name)
        // Not an arrow function: `this` is the node that draws, which is the copy in a copy.
        this.rawOps = function (this: SoftLight, matrix, alpha, ops, blend) {
            onGround(this, () => { for (const layer of this.layers) this.emitLayer(layer, matrix, alpha, ops, blend ?? 'normal') })
        } as Node['rawOps']
    }

    private emitLayer(layer: Layer, matrix: Mat, alpha: number, ops: Parameters<NonNullable<Node['rawOps']>>[2], blend: BlendMode): void {
        const strength = typeof layer.strength === 'number' ? layer.strength : layer.strength(clock.now)
        if (!(strength > 0)) return
        const gain = layer.gain ?? (typeof layer.strength === 'number' ? Math.max(1, strength) : 1)
        const given = alpha * Math.min(1, strength), own = solidOf(this.get('fill') ?? 'ink')
        let m = matrix
        const moved = layer.move?.(clock.now)
        if (moved) {
            const turn = moved.turn ?? 0, scale = moved.scale ?? 1, cos = Math.cos(turn) * scale, sin = Math.sin(turn) * scale
            m = [m[0] * cos + m[2] * sin, m[1] * cos + m[3] * sin, m[2] * cos - m[0] * sin, m[3] * cos - m[1] * sin, m[4], m[5]]
        }
        const scaleX = Math.hypot(m[0], m[1]), scaleY = Math.hypot(m[2], m[3])
        const wide = layer.width * scaleX, tall = layer.height * scaleY
        if (wide < 0.5 || tall < 0.5) return
        const x = m[0] * layer.left + m[2] * layer.top + m[4], y = m[1] * layer.left + m[3] * layer.top + m[5]
        // A light that is not in the frame has no picture.
        const xs = [x, x + m[0] * layer.width, x + m[2] * layer.height, x + m[0] * layer.width + m[2] * layer.height]
        const ys = [y, y + m[1] * layer.width, y + m[3] * layer.height, y + m[1] * layer.width + m[3] * layer.height]
        const frame = frameSize()
        if (Math.max(...xs) < 0 || Math.min(...xs) > frame.width || Math.max(...ys) < 0 || Math.min(...ys) > frame.height) return
        // A shade multiplies. Over a dark background, one level of the frame is many levels of the shade.
        const shade = layer.shade ? Math.max(1, Math.min(6, Math.round(160 / Math.max(8, backdropPeak())))) : undefined
        if (shade && shade > 3 && given >= 0.002) {
            // A shade multiplies, and a dark color has too few levels to be rounded two ways. So the color gets its grain first.
            const [columns, rows] = samplesOf(layer, Math.max(layer.width, layer.height)), field = sampled(layer.key, columns, rows, layer.field)
            const dust = lightPicture(`${layer.key} grain`, () => ({ width: columns, height: rows, field, color: [1, 1, 1], adds: true, gain: 1, grain: true, room: 520_000 }))
            ops.push({ kind: 'image', image: stageImage(dust, layer.width, layer.height), matrix: [m[0], m[1], m[2], m[3], x, y], alpha, blend: 'screen', node: this })
        }
        // While one sky fades over another, a light can be on both: it comes off the one as it comes on the other.
        const white = layer.shade || blend === 'multiply' ? 1 : blend === 'normal' ? whiteShare() : 0
        for (const [adds, part] of [[true, 1 - white], [false, white]] as const) {
            if (part === 0) continue
            const look = layer.shade ? shadeOf(own) : lightColor(layer.color ? layer.color(own) : own, adds), shown = given * look.peak * part
            if (shown < 0.002) continue
            const light = pictureOf(layer, layer.steady ? Math.max(layer.width, layer.height) : Math.max(wide, tall), look.color, adds, gain, shade)
            ops.push({
                kind: 'image', image: stageImage(light, layer.width, layer.height), matrix: [m[0], m[1], m[2], m[3], x, y],
                alpha: Math.min(1, shown), blend: !adds ? 'multiply' : blend === 'normal' ? 'screen' : blend, node: this,
            })
        }
    }

    /** Find the light of each layer now, for a light that comes at one moment of the film. */
    prepare(): this {
        grain()
        for (const layer of this.layers) sampled(layer.key, ...samplesOf(layer, Math.max(layer.width, layer.height)), layer.field)
        return this
    }

    /**
     * How bright this light is at a point of the stage, now: 0 is none, and 1 is the middle of a light whose strength
     * is 1. A light that fades, or that is not on the stage, has that much less. Dust that is lit by it takes its light from here.
     */
    lightAt(x: number, y: number): number {
        const shown = shownOf(this)
        if (shown <= 0) return 0
        const [lx, ly] = apply(invert(stageMatrix(this)), x, y)
        let light = 0
        for (const layer of this.layers) {
            const { turn = 0, scale = 1 } = layer.move?.(clock.now) ?? {}
            const cos = Math.cos(turn) / scale, sin = Math.sin(turn) / scale, px = lx * cos + ly * sin, py = ly * cos - lx * sin
            const u = (px - layer.left) / layer.width * 2 - 1, v = (py - layer.top) / layer.height * 2 - 1
            if (!(u > -1 && u < 1 && v > -1 && v < 1)) continue
            light += Math.max(0, layer.field(u, v)) * (typeof layer.strength === 'number' ? layer.strength : Math.max(0, layer.strength(clock.now)))
        }
        return Math.min(1, light * shown)
    }

    /** The box of the stage that the light reaches now. */
    litBox(): Bounds {
        const [left, top, right, bottom] = this.reach
        return pathBounds(transformPath(rectPath(left, top, right - left, bottom - top), stageMatrix(this)))!
    }

    /** Where the light comes from, and not the middle of what it reaches: a lamp stays in its place as it turns or grows. */
    override get pivot(): [number, number] { return this.toWorld(0, 0) }

    protected override boundsFrom(parent: Mat): Bounds | null {
        const m = mul(parent, this.localMatrix())
        const [left, top, right, bottom] = this.reach
        return unionBounds(super.boundsFrom(parent), pathBounds(transformPath(rectPath(left, top, right - left, bottom - top), m)))
    }
}

/** A shade takes every channel but a little of its own color. */
export function shadeOf(color: Rgba): { color: [number, number, number]; peak: number } {
    const lost = [1 - color[0] / 255, 1 - color[1] / 255, 1 - color[2] / 255]
    const peak = Math.max(0.05, ...lost)
    return { color: lost.map((value) => value / peak) as [number, number, number], peak: peak * color[3] }
}

/** A field that is the same in each direction, from a curve over the distance from the middle: 0 there, and 1 at the edge. */
export function radial(curve: (u: number) => number): Field {
    const table = Float32Array.from({ length: 1026 }, (_, i) => (i >= 1024 ? 0 : curve(i / 1024)))
    return (x, y) => {
        const at = Math.sqrt(x * x + y * y) * 1024
        if (at >= 1024) return 0
        const low = at | 0
        return table[low]! + (table[low + 1]! - table[low]!) * (at - low)
    }
}
