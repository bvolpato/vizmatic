import { Node, objectName, rebindCloneParts, type BlendMode, type NodeProps, type PropName } from '../node'
import { apply, IDENTITY, invert, mul, type Bounds, type Mat, type Ring, type Vec } from '../geometry'
import { mixColor, type ColorInput, type Paint, type Rgba } from '../color'
import type { DrawOp, PathOp } from '../display'
import type { Anim, AnimOptions } from '../anim'
import { noise, scatter } from '../noise'
import { dotRing } from '../marks'
import { darkPicture, frameSize, groundToken, lightColor, lightPicture, onGround, sampled, shadeOf, SoftLight, solidOf, stageImage, stageMatrix, whiteShare } from '../soft-light'
import type { LookToken } from '../look'
import { clock } from '../track'
import { reveal, said } from './util'

/**
 * Particles as a function of time.
 *
 * A mark has a number. The number, the seed and the time give its place, its size, its color and its age. So a frame
 * needs no frame before it: the film can seek, and the workers of an export can draw frames in any order. The marks
 * of one color and one opacity are one path, so thousands of marks are a few paths and no nodes.
 */

const TAU = Math.PI * 2

export type ParticleName = 'dust' | 'embers' | 'sparks' | 'snow' | 'rain' | 'smoke' | 'mist' | 'confetti' | 'stars' | 'speed'

export interface ParticleOptions {
    /** Another number gives another scatter. Defaults to 0. */
    seed?: number
    /** How many marks there are at one time, or in one burst. */
    count?: number
    /**
     * Where they are, as the width and the height of a box around the origin, in pixels. Without it, dust, embers,
     * snow, rain, mist and stars fill the picture, also when the camera moves. Speed lines without it stay on the
     * screen, around its middle, as a HUD does. The rest start at the origin. Mist is as wide as the picture, and its
     * area sets its height.
     */
    area?: readonly [width: number, height: number]
    /** How long a mark lives, in seconds: the longest, or the shortest and the longest. */
    life?: number | readonly [number, number]
    /** In pixels per second: the fastest, or the slowest and the fastest. */
    speed?: number | readonly [number, number]
    /** Where they go, in radians, with 0 to the right and a quarter turn down. `'out'` is away from the origin. */
    direction?: number | 'out'
    /** How far a mark can be off the direction, in radians, to both sides together. */
    spread?: number
    /** Down, in pixels per second per second. A negative number makes the marks rise. */
    gravity?: number
    /** The air that carries them to the right, in pixels per second. A negative number carries them to the left. */
    wind?: number
    /** The size of a mark in pixels, across: the largest, or the smallest and the largest. */
    size?: number | readonly [number, number]
    /** One color, or a list. Embers and sparks go through the list as they cool. Other marks take one of it each. */
    color?: ColorInput | readonly ColorInput[]
    /** How much they blink, from 0 to 1. */
    twinkle?: number
    /**
     * A light on the stage, such as a beam or a halo. The marks are in the air of the stage, and each one is as bright
     * as the light at its place now, so a lamp that turns or fades shows other dust.
     */
    lit?: SoftLight
    /** A node that the marks leave, or the place to leave at a time of the film: `(time) => [x, y]`. */
    follow?: Node | ((time: number) => Vec)
    /** Times of the film at which they burst, in seconds. `.fire()` does this on the timeline. */
    fire?: number | readonly number[]
    /** The times of the film between which they stream, in seconds. `.start()` and `.stop()` do this on the timeline. */
    stream?: readonly [from: number, to: number]
}

type Range = readonly [number, number]
type Mark = 'mote' | 'flake' | 'drop' | 'ember' | 'spark' | 'paper' | 'puff' | 'star' | 'line' | 'mist'

/** What a kind of particles does when the film gives no option. */
interface Kind {
    mark: Mark
    /** Always there over an area, born and gone in a stream, or all at one moment. */
    flow: 'field' | 'stream' | 'burst'
    /** For a frame of 1920 by 1080. A field has more in a larger area. */
    count: number
    life: Range
    speed: Range
    direction: number | 'out'
    spread: number
    gravity: number
    wind: number
    /** How fast air stops a mark: after 1 / drag seconds, a third of its speed is left. */
    drag: number
    size: Range
    /** Over 1, most marks are small. */
    power: number
    twinkle: number
    /** Pixels that a mark wanders to a side. */
    sway: number
    opacity: number
    colors: (dark: boolean) => Rgba[]
}

const token = (name: LookToken): Rgba => groundToken(name)
const toward = (a: LookToken | Rgba, b: LookToken | Rgba, t: number): Rgba => mixColor(typeof a === 'string' ? token(a) : a, typeof b === 'string' ? token(b) : b, t)
const WHITE: Rgba = [255, 255, 255, 1]

const KINDS: Record<ParticleName, Kind> = {
    dust: {
        mark: 'mote', flow: 'field', count: 230, life: [6, 11], speed: [6, 34], direction: -0.95, spread: 1.6, gravity: 0, wind: 0, drag: 0, size: [2, 40], power: 1, twinkle: 0.6, sway: 24, opacity: 1,
        colors: (dark) => (dark ? [toward('ink', 'gold', 0.4), toward('ink', 'gold', 0.18), toward('ink', 'orange', 0.35)] : [toward('gold', 'ink', 0.2), toward('dim', 'gold', 0.5)]),
    },
    embers: {
        mark: 'ember', flow: 'stream', count: 170, life: [1.6, 3.8], speed: [90, 330], direction: -Math.PI / 2, spread: 1.15, gravity: -60, wind: 0, drag: 0.7, size: [2.4, 8], power: 2.2, twinkle: 0.5, sway: 56, opacity: 1,
        colors: (dark) => (dark ? [toward('gold', WHITE, 0.75), toward('gold', 'yellow', 0.5), toward('orange', 'gold', 0.35), toward('orange', 'red', 0.45), toward('red', 'orange', 0.2)] : [toward('gold', 'orange', 0.4), token('orange'), toward('orange', 'red', 0.6), toward('red', 'ink', 0.3)]),
    },
    sparks: {
        mark: 'spark', flow: 'burst', count: 120, life: [0.4, 1.35], speed: [140, 1900], direction: 0, spread: TAU, gravity: 560, wind: 0, drag: 2.1, size: [1.8, 5], power: 1.8, twinkle: 0.4, sway: 0, opacity: 1,
        colors: (dark) => (dark ? [toward('gold', WHITE, 0.85), toward('gold', WHITE, 0.4), token('gold'), toward('gold', 'orange', 0.7), toward('orange', 'red', 0.6)] : [token('gold'), toward('gold', 'orange', 0.5), token('orange'), toward('orange', 'red', 0.7)]),
    },
    snow: {
        mark: 'flake', flow: 'field', count: 420, life: [8, 8], speed: [44, 210], direction: Math.PI / 2, spread: 0.2, gravity: 0, wind: 22, drag: 0, size: [2, 26], power: 3.9, twinkle: 0, sway: 30, opacity: 1,
        colors: (dark) => (dark ? [toward(WHITE, 'blue', 0.06), toward('ink', 'blue', 0.2)] : [toward('faint', 'blue', 0.35), toward('gridStrong', 'blue', 0.25)]),
    },
    rain: {
        mark: 'drop', flow: 'field', count: 620, life: [1, 1], speed: [1100, 2700], direction: Math.PI / 2, spread: 0.02, gravity: 0, wind: 260, drag: 0, size: [1.3, 3.6], power: 2.2, twinkle: 0, sway: 0, opacity: 0.62,
        colors: (dark) => (dark ? [toward('ink', 'blue', 0.35)] : [toward('blue', 'dim', 0.5)]),
    },
    smoke: {
        mark: 'puff', flow: 'stream', count: 40, life: [2.6, 5.2], speed: [80, 210], direction: -Math.PI / 2, spread: 0.36, gravity: -18, wind: 36, drag: 0.4, size: [150, 460], power: 1.4, twinkle: 0, sway: 60, opacity: 0.36,
        colors: (dark) => (dark ? [toward('dim', 'bg', 0.2), toward('dim', 'bg', 0.45), toward('dim', 'bg', 0.65)] : [toward('faint', 'dim', 0.5), toward('faint', 'dim', 0.2)]),
    },
    mist: {
        mark: 'mist', flow: 'field', count: 2, life: [1, 1], speed: [12, 38], direction: 0, spread: 0, gravity: 0, wind: 0, drag: 0, size: [760, 760], power: 1, twinkle: 0, sway: 0, opacity: 0.3,
        colors: (dark) => (dark ? [toward('ink', 'blue', 0.3)] : [toward('faint', 'blue', 0.1)]),
    },
    confetti: {
        mark: 'paper', flow: 'burst', count: 150, life: [2.2, 4.2], speed: [380, 1800], direction: -Math.PI / 2, spread: 1.9, gravity: 640, wind: 0, drag: 1.7, size: [13, 26], power: 1, twinkle: 0, sway: 26, opacity: 1,
        colors: () => (['blue', 'yellow', 'pink', 'teal', 'orange', 'purple', 'green'] as const).map(token),
    },
    stars: {
        mark: 'star', flow: 'field', count: 800, life: [1, 1], speed: [0, 0], direction: 0, spread: 0, gravity: 0, wind: 0, drag: 0, size: [1.8, 5.2], power: 12, twinkle: 0.55, sway: 0, opacity: 1,
        colors: (dark) => (dark ? [toward('ink', 'blue', 0.16), toward(WHITE, 'ink', 0.4), toward('ink', 'gold', 0.28), toward('ink', 'blue', 0.36)] : [token('dim'), toward('dim', 'blue', 0.5)]),
    },
    speed: {
        mark: 'line', flow: 'field', count: 130, life: [0.3, 0.75], speed: [1500, 4200], direction: 'out', spread: 0, gravity: 0, wind: 0, drag: 0, size: [1.4, 5], power: 2, twinkle: 0, sway: 0, opacity: 0.6,
        colors: (dark) => (dark ? [toward('ink', 'blue', 0.18), token('ink')] : [token('dim'), token('faint')]),
    },
}

const NAMES = Object.keys(KINDS) as ParticleName[]

// ── Options ─────────────────────────────────────────────────────────────────

function fail(option: string, value: unknown, give: string): never {
    throw new Error(`particles: ${option} is ${said(value)}. Give ${give}`)
}

function numberOf(option: string, value: unknown, give: string): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail(option, value, give)
    return value
}

/** A range from a number, which is the larger end: the smaller end keeps its share of it. */
function rangeOf(option: string, value: number | Range | undefined, own: Range, unit: string): Range {
    if (value === undefined) return own
    if (typeof value === 'number') {
        if (!Number.isFinite(value) || value < 0) fail(option, value, `a number of ${unit}, or the smallest and the largest, such as [${own[0]}, ${own[1]}]`)
        return [own[1] > 0 ? value * own[0] / own[1] : value * 0.4, value]
    }
    if (!Array.isArray(value) || value.length !== 2 || !value.every((n) => Number.isFinite(n) && n >= 0) || value[0]! > value[1]!) fail(option, value, `a number of ${unit}, or the smallest and the largest, such as [${own[0]}, ${own[1]}]`)
    return [value[0]!, value[1]!]
}

/** The time between which the marks stream, in seconds of the film. */
interface Window { from: number; to: number }

/** The steps of the opacity. The marks of one color and one step are one path. */
const LEVELS = 16

/** More marks than this are a crowd. */
const CROWD = 2500

const LEAVE = "'embers', 'sparks', 'smoke' or 'confetti'"

/**
 * Particles, as one node. A film fades it, moves it and puts it in a group as any node. The marks are not nodes, so
 * ten thousand of them are a few paths.
 */
export class Particles extends Node {
    readonly preset: ParticleName
    private readonly kind: Kind
    private readonly seed: number
    private readonly count: number
    private readonly area: readonly [number, number] | null
    private palette: { list: Rgba[] | null; first: Paint }
    private lit: SoftLight | null
    private follow: Node | ((time: number) => Vec) | null
    private bursts: number[]
    private windows: Window[]
    /** Where the middle of the node that they follow is, in the coordinates of that node. */
    private anchor: Vec | null = null

    constructor(preset: ParticleName, options: ParticleOptions) {
        super()
        const base = KINDS[preset]
        this.preset = preset
        const give = 'a finite number'
        const direction = options.direction ?? base.direction
        if (direction !== 'out') numberOf('direction', direction, "an angle in radians, with 0 to the right and a quarter turn down, or 'out'")
        else if (base.flow === 'field' && base.mark !== 'line') throw new Error(`particles: direction 'out' is for marks that leave a point and for speed lines, and ${preset} fills an area. Give an angle in radians`)
        const twinkle = numberOf('twinkle', options.twinkle ?? base.twinkle, 'a number from 0 to 1')
        if (twinkle < 0 || twinkle > 1) fail('twinkle', twinkle, 'a number from 0 to 1')
        this.kind = {
            ...base, direction, twinkle,
            life: rangeOf('life', options.life, base.life, 'seconds'), speed: rangeOf('speed', options.speed, base.speed, 'pixels per second'), size: rangeOf('size', options.size, base.size, 'pixels'),
            spread: numberOf('spread', options.spread ?? base.spread, 'an angle in radians'), gravity: numberOf('gravity', options.gravity ?? base.gravity, give), wind: numberOf('wind', options.wind ?? base.wind, give),
        }
        if (!(this.kind.life[0] > 0)) fail('life', options.life, 'a number of seconds, more than 0')
        this.seed = Math.round(numberOf('seed', options.seed ?? 0, 'a whole number'))
        if (options.area !== undefined && (!Array.isArray(options.area) || options.area.length !== 2 || !options.area.every((n) => Number.isFinite(n) && n >= 0))) fail('area', options.area, 'the width and the height of a box around the origin, such as [600, 400]')
        if (base.flow === 'field' && options.area?.some((n, axis) => n === 0 && !(axis === 0 && base.mark === 'mist'))) throw new Error(`particles: area is ${said(options.area)}, and ${preset} fills an area. Give a width and a height of more than 0, such as [600, 400]`)
        if (options.lit !== undefined && !(options.lit instanceof SoftLight)) fail('lit', options.lit, 'a light, such as beam() or halo()')
        if (options.follow !== undefined && !(options.follow instanceof Node) && typeof options.follow !== 'function') fail('follow', options.follow, 'a node, or a function of time such as (time) => [time * 100, 0]')
        this.lit = options.lit ?? null
        this.follow = options.follow ?? null
        const { flow, mark } = this.kind
        if (this.follow && flow === 'field') throw new Error(`particles: follow is for marks that leave a point, and ${preset} fills an area. Use ${LEAVE}, or put the ${preset} in a group with the node`)
        if (flow === 'field' && options.gravity !== undefined) throw new Error(`particles: gravity is for marks that leave a point, and ${preset} fills an area. Give speed and direction`)
        if (flow === 'field' && mark !== 'line' && options.life !== undefined) throw new Error(`particles: life is for marks that are born and die, and ${preset} is always there. Use start() and stop()`)
        if (this.lit && (flow !== 'field' || mark === 'mist' || mark === 'line')) throw new Error(`particles: lit is for 'dust', 'snow', 'rain' or 'stars', and these are ${preset}. Put the ${preset} over the light instead`)
        this.area = options.area ?? null
        const frame = frameSize(), reach = this.lit?.reach
        const [w, h] = this.area ?? (reach ? [reach[2] - reach[0], reach[3] - reach[1]] : [frame.width, frame.height])
        // A field of a size of its own has the same number of marks in the same room. A light shows few of the marks that are in it, so it has more.
        const room = flow !== 'field' || mark === 'mist' || mark === 'line' ? 1 : Math.max(0.05, w * h / 2073600) * (this.lit ? 6 : 1)
        const count = options.count ?? Math.max(1, Math.round(this.kind.count * Math.min(this.lit ? 8 : Infinity, room)))
        if (!Number.isInteger(count) || count < 1 || count > 50000) fail('count', count, 'a whole number from 1 to 50000')
        this.count = count
        const given = options.color
        const list = Array.isArray(given) && typeof given[0] !== 'number' ? (given as readonly ColorInput[]).map(solidOf) : null
        if (list && (list.length === 0 || list.length > 32)) fail('color', given, 'a color, or a list of 1 to 32 colors')
        const first = list ? list[0]! : given === undefined ? null : solidOf(given as ColorInput)
        // A node with no shape draws no fill, so the fill is the color of the marks: `recolor` and `indicate` change it.
        this.base.fill = first ?? this.kind.colors(darkPicture())[0]!
        this.palette = { list: list ?? (first ? null : []), first: this.base.fill }
        const times = 'a time of the film in seconds, or a list of times'
        this.bursts = options.fire === undefined ? [] : Array.isArray(options.fire) ? options.fire.map((time) => numberOf('fire', time, times)) : [numberOf('fire', options.fire, times)]
        this.windows = []
        if (options.stream !== undefined) {
            if (!Array.isArray(options.stream) || options.stream.length !== 2 || !options.stream.every((time) => typeof time === 'number') || !(options.stream[1] > options.stream[0])) fail('stream', options.stream, 'the times of the film between which they stream, such as [2, 5]')
            this.windows.push({ from: options.stream[0], to: options.stream[1] })
        }
        if (this.bursts.length > 0 && flow === 'field') throw new Error(`particles: ${preset} fills an area, so it does not burst. Use start() and stop(), or a kind that leaves a point: ${LEAVE}`)
        // The marks are one picture, which blends with what is behind it. Mist and smoke are pictures already.
        this.isLayer = mark !== 'mist' && mark !== 'puff'
        // Lines that rush past the camera fill the picture wherever it is.
        if (mark === 'line' && !this.area) this.base.fixed = true
        this.data['atmosphere'] = 'mark'
        objectName(this, preset)
        // Not an arrow function: `this` is the node that draws, which is the copy in a copy.
        this.rawOps = function (this: Particles, matrix, alpha, ops, blend) { onGround(this, () => this.emit(matrix, alpha, ops, blend ?? 'normal')) } as Node['rawOps']
        if (clock.mode === 'compile' && clock.canvas && flow === 'burst') {
            clock.canvas.checks.push(() => {
                if (this.mounted && this.bursts.length === 0 && this.windows.length === 0) throw new Error(`particles: the ${preset} are on the stage and never show, because nothing makes them burst. Play fire() on them, or start() for a stream, or give fire: the time of the burst`)
            })
        }
    }

    protected override [rebindCloneParts](copy: this): void {
        Object.assign(copy, { bursts: [...this.bursts], windows: this.windows.map((window) => ({ ...window })), palette: { ...this.palette } })
    }

    /** On a dark picture, the marks add their light to it, unless the film gives another blend, or a color with no light in it. */
    override get<K extends PropName>(prop: K): NodeProps[K] {
        const value = super.get(prop)
        if (prop !== 'blend' || value !== 'normal' || !this.isLayer || this.kind.mark === 'paper' || onGround(this, () => !darkPicture() || this.takes(this.colorsNow(true)))) return value
        for (let up = this.parent; up; up = up.parent) if (up.get('blend') !== 'normal') return value
        return 'screen' as NodeProps[K]
    }

    /** Has the film given colors so dark that they add next to nothing, as those of ash or of a black smoke? */
    private takes(colors: readonly Rgba[]): boolean {
        return (this.get('fill') !== this.palette.first || this.palette.list?.length !== 0) && colors.every((color) => Math.max(color[0], color[1], color[2]) < 72)
    }

    // ── Verbs ─────────────────────────────────────────────────────────────

    /** Let them all go at once, now. Each call is one more burst. */
    fire(options: AnimOptions = {}): Anim {
        if (this.kind.flow === 'field') throw new Error(`particles: ${this.preset} fills an area, so it does not burst. Use start() and stop(), or a kind that leaves a point: ${LEAVE}`)
        return {
            label: 'fire', duration: options.duration ?? Math.min(1.2, this.kind.life[1] * 0.7),
            schedule: (ctx) => {
                reveal(this, ctx.t0, ctx.stage)
                this.bursts.push(ctx.t0)
            },
        }
    }

    /** Begin to stream, now. Without it, a kind that streams is there from the start. While they stream, it changes nothing. */
    start(): Anim {
        return {
            label: 'start', duration: 0,
            schedule: (ctx) => {
                reveal(this, ctx.t0, ctx.stage)
                if (!this.windows.some(({ from, to }) => from <= ctx.t0 && ctx.t0 < to)) this.windows.push({ from: ctx.t0, to: Infinity })
            },
        }
    }

    /** Stop the stream, now. The marks that are there live on to their end. While nothing streams, it changes nothing. */
    stop(): Anim {
        return {
            label: 'stop', duration: 0,
            schedule: (ctx) => {
                const open = this.windows.find(({ from, to }) => from <= ctx.t0 && ctx.t0 < to)
                if (open) open.to = ctx.t0
                else if (this.windows.length > 0) return
                else if (this.kind.flow === 'burst') throw new Error(`particles: stop() has nothing to stop, because the ${this.preset} do not stream at ${Math.round(ctx.t0 * 1000) / 1000} s. Play start() before it`)
                else this.windows.push({ from: -Infinity, to: ctx.t0 })
            },
        }
    }

    protected override boundsFrom(parent: Mat): Bounds | null {
        if (this.lit && !this.area) return this.lit.bounds()
        const m = mul(parent, this.localMatrix())
        const frame = frameSize()
        const [w, h] = this.area ?? (this.kind.flow === 'field' || this.preset === 'embers' ? [frame.width, frame.height] : [0, 0])
        const corners = ([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]] as const).map(([x, y]) => apply(m, x, y))
        const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1])
        const x = Math.min(...xs), y = Math.min(...ys)
        return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
    }

    // ── Colors ────────────────────────────────────────────────────────────

    /** The colors at the time of the frame: those of the film, or tones of one color, or those of the kind. */
    private colorsNow(dark: boolean): Rgba[] {
        const fill = this.get('fill') ?? this.palette.first
        if (fill === this.palette.first && this.palette.list) return this.palette.list.length > 0 ? this.palette.list : this.kind.colors(dark)
        const own = solidOf(fill)
        const deep: Rgba = dark ? token('bg') : token('ink')
        // A pigment of a light look is dark. The hot end of it is the same hue at its brightest.
        const top = Math.max(1, own[0], own[1], own[2]), bright: Rgba = [own[0] * 255 / top, own[1] * 255 / top, own[2] * 255 / top, own[3]]
        switch (this.kind.mark) {
            case 'ember': return dark ? [mixColor(own, WHITE, 0.75), mixColor(own, WHITE, 0.25), own, mixColor(own, deep, 0.35), mixColor(own, deep, 0.65)] : [mixColor(own, bright, 0.7), own, mixColor(own, deep, 0.25)]
            case 'spark': return dark ? [mixColor(own, WHITE, 0.88), mixColor(own, WHITE, 0.45), own, own, mixColor(own, deep, 0.4)] : [mixColor(own, bright, 0.8), mixColor(own, bright, 0.35), own]
            case 'paper': return [own, mixColor(own, WHITE, 0.35), mixColor(own, deep, 0.25)]
            case 'star': case 'mote': return [own, mixColor(own, dark ? WHITE : deep, 0.3)]
            default: return [own]
        }
    }

    // ── Marks ─────────────────────────────────────────────────────────────

    private emit(matrix: Mat, alpha: number, ops: DrawOp[], blend: BlendMode): void {
        // Scaled to nothing, they have no place in the frame.
        if (!(Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]) > 1e-9)) return
        const white = whiteShare(), dark = white < 0.5
        // Marks are light on a dark picture and ink on a light one. While one sky fades over another, they go out and come back as the other.
        if (blend === 'normal' && this.kind.mark !== 'paper') alpha *= Math.abs(1 - 2 * white)
        const colors = this.colorsNow(dark)
        const frame = frameSize()
        const time = clock.now
        // A picture of cloud adds its light, or takes what it covers.
        const adds = blend === 'normal' ? dark && !this.takes(colors) : blend !== 'multiply'
        const batch = new Batch(this, matrix, alpha, colors, blend, frame, dark, adds)
        if (this.kind.mark === 'mist') this.emitMist(matrix, alpha, ops, batch, time, dark)
        else if (this.kind.flow === 'field') this.emitField(batch, time)
        else this.emitBorn(batch, time)
        batch.flush(ops)
    }

    /** From 0 to 1, how much of a field shows: a mark comes in its own time after the start, and leaves after the stop. */
    private presence(index: number, time: number): number {
        if (this.windows.length === 0) return 1
        let most = 0
        const late = scatter(this.seed, index, 90) * 1.1
        for (const { from, to } of this.windows) {
            if (from === to) continue
            const come = from === -Infinity ? 1 : ease((time - from - late) / 0.45), gone = to === Infinity ? 0 : ease((time - to - late) / 0.45)
            most = Math.max(most, Math.min(come, 1 - gone))
        }
        return most
    }

    /** Marks that are always there, in an area that repeats on all sides of itself. */
    private emitField(batch: Batch, time: number): void {
        const { kind, seed } = this
        const frame = batch.frame
        if (kind.mark === 'line') return this.emitLines(batch, time)
        const { lit, area } = this, box = lit?.reach
        const [w, h] = area ?? (box ? [box[2] - box[0], box[3] - box[1]] : [frame.width * 1.12, frame.height * 1.16])
        // A field with no area of its own repeats, so the picture is full wherever the camera is. A field that is lit
        // repeats over the stage, and it needs only the part that the light reaches.
        const view = area ? null : lit ? lit.litBox() : batch.view(this.longest())
        const ofStage = lit ? (area ? stageMatrix(this) : invert(stageMatrix(this))) : IDENTITY
        const direction = kind.direction === 'out' ? 0 : kind.direction
        for (let i = 0; i < this.count; i++) {
            const shown = this.presence(i, time)
            if (shown <= 0) continue
            const a = scatter(seed, i, 1), b = scatter(seed, i, 2), c = scatter(seed, i, 3), d = scatter(seed, i, 4), e = scatter(seed, i, 5)
            const big = c ** kind.power
            // A near mark is large and fast, and a far mark is small and slow.
            const near = kind.mark === 'flake' || kind.mark === 'drop' ? 0.25 * d + 0.75 * big ** 0.6 : d
            // Most dust is a speck, some is near the lens and soft, and a little of it is out of focus.
            const tier = kind.mark !== 'mote' ? big : c < 0.68 ? c * 0.02 : c < 0.94 ? 0.03 + (c - 0.68) * 0.55 : 0.3 + (c - 0.94) * 11.6
            const size = kind.size[0] + (kind.size[1] - kind.size[0]) * tier
            const v = kind.speed[0] + (kind.speed[1] - kind.speed[0]) * near
            const angle = direction + (e - 0.5) * kind.spread
            const vx = Math.cos(angle) * v + kind.wind * (0.4 + 0.6 * near), vy = Math.sin(angle) * v
            const swing = kind.sway * (0.4 + 0.6 * d)
            const sx = swing > 0 ? swing * Math.sin(time * (0.35 + 0.5 * a) + b * TAU) + swing * 0.4 * Math.sin(time * (0.9 + 0.8 * b) + a * TAU) : 0
            const sy = swing > 0 && kind.mark === 'mote' ? swing * 0.7 * Math.cos(time * (0.3 + 0.4 * b) + c * TAU) : 0
            let x = wrap(a * w + vx * time, w) - w / 2, y = wrap(b * h + vy * time, h) - h / 2
            let light = shown
            if (kind.twinkle > 0) {
                const rate = kind.mark === 'star' ? 0.8 + 2.4 * e : 0.35 + 0.7 * e
                light *= 1 - kind.twinkle * (0.5 + 0.5 * Math.sin(time * rate * 2.2 + a * 40)) * (kind.mark === 'star' ? 0.6 + 0.4 * Math.sin(time * rate * 5.1 + b * 40) : 1)
            }
            if (view) {
                x += sx
                y += sy
                const [x0, x1] = tiles(view.x, view.x + view.width, x, w), [y0, y1] = tiles(view.y, view.y + view.height, y, h)
                for (let kx = x0; kx <= x1; kx++) for (let ky = y0; ky <= y1; ky++) {
                    const bright = lit ? light * shine(lit.lightAt(x + kx * w, y + ky * h)) : light
                    if (bright === 0) continue
                    const at = lit ? apply(ofStage, x + kx * w, y + ky * h) : [x + kx * w, y + ky * h] as const
                    this.mark(batch, i, at[0], at[1], vx, vy, size, bright, near)
                }
                continue
            }
            // In a box, a mark fades before it leaves one side and comes back on the other.
            const edge = Math.min(1, Math.min(x + w / 2, w / 2 - x, y + h / 2, h / 2 - y) / Math.max(1, Math.min(w, h) * 0.08))
            if (kind.mark !== 'star' || kind.speed[1] > 0) light *= Math.max(0, edge)
            x += sx
            y += sy
            if (lit) light *= shine(lit.lightAt(...apply(ofStage, x, y)))
            this.mark(batch, i, x, y, vx, vy, size, light, near)
        }
    }

    /** The longest way from the place of a mark to its end, in pixels. */
    private longest(): number {
        const { mark, speed, size } = this.kind
        return mark === 'drop' ? speed[1] * 0.05 + size[1] : mark === 'star' ? size[1] * 5 : size[1]
    }

    private mark(batch: Batch, i: number, x: number, y: number, vx: number, vy: number, size: number, light: number, near: number): void {
        const { kind, seed } = this
        const tint = Math.floor(scatter(seed, i, 6) * batch.colors.length)
        const r = size / 2
        switch (kind.mark) {
            case 'mote': {
                const own = 0.4 + 0.6 * scatter(seed, i, 7)
                if (size < 3.4) batch.dot(x, y, r, tint, light * kind.opacity * own)
                else batch.soft(x, y, r * 1.25, tint, light * kind.opacity * own * (size < 12 ? 0.62 : 0.22))
                return
            }
            case 'flake':
                if (size > 3.6) batch.soft(x, y, r * 1.15, tint, light * kind.opacity * (size > 14 ? 0.42 : 0.8))
                else batch.dot(x, y, r, tint, light * kind.opacity * (0.3 + 0.7 * near))
                return
            case 'drop': {
                const v = Math.hypot(vx, vy) || 1, long = v * (0.024 + 0.02 * scatter(seed, i, 8))
                batch.taper(x - vx / v * long, y - vy / v * long, x, y, r, tint, light * kind.opacity * (0.1 + 0.9 * near ** 1.5))
                return
            }
            case 'star': {
                const bright = Math.min(1, (size - kind.size[0]) / Math.max(0.01, kind.size[1] - kind.size[0]))
                batch.dot(x, y, r, tint, light * (0.22 + 0.78 * Math.max(bright, scatter(seed, i, 9) ** 2.4)))
                if (bright > 0.3) batch.soft(x, y, r * 4.4, tint, light * 0.4 * bright)
                if (bright > 0.82) {
                    const long = r * (4 + 6 * bright) * (0.7 + 0.3 * light)
                    for (const [u, v] of [[1, 0], [-1, 0], [0, 0.72], [0, -0.72]] as const) batch.streak(x, y, x + long * u, y + long * v, r * 0.36, 0.05, tint, light * 0.5)
                }
                return
            }
            default:
                batch.dot(x, y, r, tint, light * kind.opacity)
        }
    }

    /** Lines that rush past: away from the origin, or all in one direction. */
    private emitLines(batch: Batch, time: number): void {
        const { kind, seed } = this
        const frame = batch.frame
        const [w, h] = this.area ?? [frame.width, frame.height]
        for (let i = 0; i < this.count; i++) {
            const shown = this.presence(i, time)
            if (shown <= 0) continue
            const life = kind.life[0] + (kind.life[1] - kind.life[0]) * scatter(seed, i, 1)
            const beat = time / life + scatter(seed, i, 2), cycle = Math.floor(beat), u = beat - cycle
            const key = i + cycle * 7919
            const big = scatter(seed, key, 3) ** kind.power, d = scatter(seed, key, 4)
            const v = kind.speed[0] + (kind.speed[1] - kind.speed[0]) * d
            const tint = Math.floor(scatter(seed, key, 5) * batch.colors.length), width = kind.size[0] + (kind.size[1] - kind.size[0]) * big
            const light = shown * kind.opacity * Math.sin(Math.PI * u) ** 0.7 * (0.35 + 0.65 * d)
            if (kind.direction === 'out') {
                // Closer to the edge of the frame, the lines are longer and wider: that is what depth looks like.
                const angle = TAU * scatter(seed, key, 6), reach = Math.hypot(w, h) / 2
                const r0 = reach * (0.28 + 0.3 * scatter(seed, key, 7)) + v * life * u * u * 0.6
                const r1 = r0 + (40 + v * 0.11) * (0.4 + u * 1.2)
                const c = Math.cos(angle), s = Math.sin(angle)
                batch.taper(c * r0, s * r0, c * r1, s * r1, width / 2 * (0.6 + 0.8 * u), tint, light)
                continue
            }
            const angle = kind.direction + (scatter(seed, key, 8) - 0.5) * kind.spread, c = Math.cos(angle), s = Math.sin(angle)
            const long = 60 + v * 0.12 * (0.5 + d), across = Math.abs(s) * w + Math.abs(c) * h, run = Math.abs(c) * w + Math.abs(s) * h
            const off = (scatter(seed, key, 6) - 0.5) * across, at = (scatter(seed, key, 7) - 0.5) * run * 1.2 + v * life * (u - 0.5)
            const x = c * at - s * off, y = s * at + c * off
            batch.taper(x - c * long / 2, y - s * long / 2, x + c * long / 2, y + s * long / 2, width / 2, tint, light)
        }
    }

    /** Marks that are born at a place, live, and die. */
    private emitBorn(batch: Batch, time: number): void {
        const { kind, seed, count } = this
        const most = kind.life[1]
        const toLocal = this.follow ? invert(this.worldMatrix()) : null
        for (let k = 0; k < this.bursts.length; k++) {
            const at = this.bursts[k]!
            if (time < at || time > at + most * 1.05) continue
            const from = this.placeAt(at, toLocal)
            for (let i = 0; i < count; i++) this.born(batch, i + k * 100003, i, time - at - scatter(seed, i + k * 100003, 30) * 0.03, from, [0, 0], true)
        }
        if (kind.flow === 'burst' && this.windows.length === 0) return
        const windows = this.windows.length > 0 ? this.windows : this.bursts.length > 0 ? [] : [{ from: -Infinity, to: Infinity }]
        for (const { from, to } of windows) {
            if (from === to || time < from || time > to + most) continue
            // Each mark lives its life again and again, and the marks are spread over the period. So the count stays.
            for (let i = 0; i < count; i++) {
                const beat = time / most - (i + scatter(seed, i, 31)) / count
                const cycle = Math.floor(beat), birth = (cycle + (i + scatter(seed, i, 31)) / count) * most
                if (birth < from || birth > to) continue
                const key = i + cycle * 15485863
                let drift: Vec = [0, 0]
                let place: Vec = [0, 0]
                if (toLocal) {
                    place = this.placeAt(birth, toLocal)
                    const before = this.placeAt(birth - 1 / 60, toLocal)
                    drift = [(place[0] - before[0]) * 60 * 0.18, (place[1] - before[1]) * 60 * 0.18]
                }
                this.born(batch, key, i, time - birth, place, drift, false)
            }
        }
    }

    private born(batch: Batch, key: number, index: number, age: number, from: Vec, drift: Vec, burst: boolean): void {
        const { kind, seed } = this
        const life = kind.life[0] + (kind.life[1] - kind.life[0]) * scatter(seed, key, 11) ** 1.2
        if (age < 0 || age >= life) return
        const u = age / life
        const speed = kind.speed[0] + (kind.speed[1] - kind.speed[0]) * scatter(seed, key, 12) ** 1.25
        const ambient = this.area === null && this.preset === 'embers' && !this.follow && !burst
        const [w, h] = this.area ?? (ambient ? [batch.frame.width * 1.1, batch.frame.height * 0.75] : [0, 0])
        // Embers with no area of their own rise from the lower part of what the camera sees.
        const seen = ambient ? batch.shown : null
        const sx = (scatter(seed, key, 13) - 0.5) * w + (seen ? seen.x + seen.width / 2 : 0), sy = (scatter(seed, key, 14) - 0.5) * h + (seen ? seen.y + seen.height / 2 + batch.frame.height * 0.34 : 0)
        let angle = kind.direction === 'out' ? (w > 0 || h > 0 ? Math.atan2(sy, sx) : TAU * scatter(seed, key, 15)) : kind.direction
        angle += (scatter(seed, key, 16) - 0.5) * kind.spread
        const vx = Math.cos(angle) * speed + drift[0], vy = Math.sin(angle) * speed + drift[1]
        const place = (a: number): Vec => {
            const { drag } = kind
            // The way of a mark in air: its speed dies away, and the air and its weight take over.
            const run = drag > 0 ? (1 - Math.exp(-drag * a)) / drag : a, rest = drag > 0 ? (a - run) / drag : a * a / 2
            let x = from[0] + sx + vx * run + kind.wind * (a - (drag > 0 ? run : 0)), y = from[1] + sy + vy * run + kind.gravity * rest
            if (kind.sway > 0) {
                const grows = kind.sway * Math.min(1, a / 0.9)
                x += grows * 2 * (noise(a * 1.1 + scatter(seed, key, 17) * 90, 3, seed) - 0.5)
                y += grows * (noise(a * 1.1 + scatter(seed, key, 18) * 90, 9, seed) - 0.5)
            }
            return [x, y]
        }
        const size = kind.size[0] + (kind.size[1] - kind.size[0]) * scatter(seed, key, 19) ** kind.power
        const [x, y] = place(age)
        if (!Number.isFinite(x) || !Number.isFinite(y)) return
        const colors = batch.colors.length
        switch (kind.mark) {
            case 'ember': {
                const flick = 1 - kind.twinkle * noise(age * 9 + scatter(seed, key, 20) * 60, 0, seed)
                const light = ease(age / 0.12) * (1 - ease((u - 0.55) / 0.45)) * flick
                const r = size / 2 * (1 - 0.55 * u)
                const tint = Math.min(colors - 1, Math.floor(u * 1.05 * colors))
                const [bx, by] = place(Math.max(0, age - 0.03))
                // In a crowd, the small marks have no glow of their own: the crowd is the glow.
                if (this.count <= CROWD || size > kind.size[0] + (kind.size[1] - kind.size[0]) * 0.7) batch.soft(x, y, r * 6, Math.min(colors - 1, Math.max(tint, Math.min(2, colors - 1))), light * 0.5 * (1 - 0.4 * u))
                if (Math.hypot(x - bx, y - by) > r * 3) batch.taper(bx, by, x + (x - bx) * 0.25, y + (y - by) * 0.25, r * 0.8, tint, light)
                else batch.dot(x, y, r, tint, light)
                return
            }
            case 'spark': {
                const back = Math.max(0, age - (0.03 + 0.04 * scatter(seed, key, 21)))
                const [bx, by] = place(back)
                // The cooler a spark is, the more it blinks.
                const blink = 1 - kind.twinkle * u * noise(age * 24 + scatter(seed, key, 20) * 60, 0, seed)
                const light = (1 - ease((u - 0.45) / 0.55)) * blink
                const r = size / 2 * (1 - 0.6 * u)
                const tint = Math.min(colors - 1, Math.floor(u ** 0.8 * 1.05 * colors))
                batch.streak(bx, by, x, y, 0.12, r, tint, light)
                if (size > kind.size[0] + (kind.size[1] - kind.size[0]) * (this.count <= CROWD ? 0.25 : 0.75)) batch.soft(x, y, r * 4.6, Math.min(2, colors - 1), light * 0.4 * (1 - 0.6 * u))
                return
            }
            case 'paper': {
                const spin = scatter(seed, key, 22) * TAU + age * (3 + 6 * scatter(seed, key, 23)) * (scatter(seed, key, 24) < 0.5 ? -1 : 1)
                const flip = Math.cos(age * (5 + 8 * scatter(seed, key, 25)) + scatter(seed, key, 26) * TAU)
                const light = ease(age / 0.05) * (1 - ease((u - 0.8) / 0.2))
                batch.paper(x, y, size, size * (0.5 + 0.25 * scatter(seed, key, 27)), spin, flip, index % colors, light, scatter(seed, key, 28) < 0.22)
                return
            }
            default: {
                const grow = 0.22 + 0.78 * u ** 0.6
                const light = ease(age / (life * 0.25)) * (1 - ease((u - 0.35) / 0.65))
                const turn = scatter(seed, key, 30) * TAU + (scatter(seed, key, 32) - 0.5) * age * 0.7
                batch.puff(x, y, size / 2 * grow, Math.floor(scatter(seed, key, 29) * colors), light * kind.opacity, turn, Math.floor(scatter(seed, key, 33) * 4))
            }
        }
    }

    /** Where the marks leave at a time, in the coordinates of this node. */
    private placeAt(time: number, toLocal: Mat | null): Vec {
        if (!this.follow || !toLocal) return [0, 0]
        if (typeof this.follow === 'function') {
            const at = this.follow(time)
            if (!Array.isArray(at) || at.length !== 2 || !at.every(Number.isFinite)) throw new Error(`particles: follow gives ${said(at)} at ${Math.round(time * 1000) / 1000} s. Give a point [x, y] of the stage for each time of the film, also for a time before 0`)
            return apply(toLocal, at[0], at[1])
        }
        const node = this.follow
        for (let up: Node | null = node; up; up = up.parent) {
            if (up.overlay && up.overlay.size > 0 && up.overlayFrame === clock.frame && clock.mode === 'render') throw new Error('particles: follow is a node that s.update moves, so its place at an earlier time is not on the timeline. Give follow the function of time that moves it: (time) => [x, y]')
        }
        const saved = clock.now
        try {
            if (!this.anchor) {
                // Always at the start of the film, so that no frame depends on which frame was first.
                clock.now = 0
                const box = node.bounds()
                this.anchor = box.width > 0 || box.height > 0 ? apply(invert(node.worldMatrix()), box.x + box.width / 2, box.y + box.height / 2) : [node.get('px'), node.get('py')]
            }
            clock.now = Math.max(0, time)
            const at = apply(node.worldMatrix(), this.anchor[0], this.anchor[1])
            return apply(toLocal, at[0], at[1])
        } finally {
            clock.now = saved
        }
    }

    /** Mist: pictures of cloud that slide over each other. Each repeats from left to right, so it has no end. */
    private emitMist(matrix: Mat, alpha: number, ops: DrawOp[], batch: Batch, time: number, dark: boolean): void {
        const { kind } = this
        const height = this.area ? this.area[1] : kind.size[1]
        const shown = this.presence(0, time)
        if (shown <= 0) return
        const look = batch.look(0), { adds } = batch
        const low = this.area ? 0 : batch.frame.height * 0.31
        const view = batch.shown
        for (let i = 0; i < this.count; i++) {
            const tile = 1520 + 440 * i, v = (kind.speed[0] + (kind.speed[1] - kind.speed[0]) * (this.count > 1 ? i / (this.count - 1) : 1)) * (kind.direction === 'out' ? 1 : Math.cos(kind.direction) || 1) + kind.wind
            const level = Math.min(1, alpha * shown * kind.opacity * look.peak * (1 - 0.18 * i) * (dark ? 0.8 : 0.9))
            const key = `mist ${this.seed} ${i}`
            const light = lightPicture(`${key} ${look.color.join(' ')} ${adds}`, () => ({ width: 416, height: 184, field: sampled(key, 416, 184, cloud(this.seed * 31 + i, 5 + i * 2)), color: look.color, adds, gain: 1, room: 160_000 }))
            const start = wrap(v * time + i * 611, tile) - tile
            for (let x = start + Math.floor((view.x - start) / tile) * tile - tile * LAP, k = 0; x < view.x + view.width && k <= MOST_TILES; x += tile, k++) {
                const [px, py] = apply(matrix, x, low - height / 2 + (i - 1) * height * 0.05)
                ops.push({ kind: 'image', image: stageImage(light, tile * (1 + LAP), height), matrix: [matrix[0], matrix[1], matrix[2], matrix[3], px, py], alpha: level, blend: batch.pictureBlend, node: this })
            }
        }
    }
}

/** The part of a cloud in which it comes in over the one before it, so that no edge shows where the two meet. */
const LAP = 0.22

/** A cloud that repeats from left to right and is thin at the top and the bottom. Its two ends fade into the next one. */
function cloud(seed: number, cells: number): (x: number, y: number) => number {
    return (across, down) => {
        const x = (across + 1) / 2 * (1 + LAP), y = (down + 1) / 2
        // The noise is on a grid. A bend of the two axes hides the grid, and it repeats with the cloud.
        const bx = x + 0.03 * Math.sin(TAU * y * 1.3 + seed), by = y + 0.05 * Math.sin(TAU * x + seed * 1.3) + 0.018 * Math.sin(TAU * x * 3 + seed)
        let sum = 0, weight = 0.5, n = cells
        for (let octave = 0; octave < 5; octave++) {
            const gx = (bx + 1) * n, gy = by * n * 1.1, xi = Math.floor(gx), yi = Math.floor(gy), s = seed + octave * 17
            const u = ease(gx - xi), v = ease(gy - yi), at = (k: number, l: number) => scatter(s, k % n, l)
            const low = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * u, high = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * u
            sum += weight * (low + (high - low) * v)
            weight *= 0.52
            n *= 2
        }
        // Dense low down, and thin on the way up.
        const edge = ease(y / 0.62) * (1 - ease((y - 0.72) / 0.28))
        const ends = ease(x / LAP) * (1 - ease((x - 1) / LAP))
        return (0.3 + 0.85 * ease((sum - 0.3) / 0.45)) * edge * ends * 0.8
    }
}

/** The copies of a mark at `at` that are between two ends, when the mark repeats. A camera that is far out sees a part of them. */
function tiles(from: number, to: number, at: number, size: number): [number, number] {
    const first = Math.ceil((from - at) / size), last = Math.floor((to - at) / size)
    if (last - first <= MOST_TILES) return [first, last]
    const middle = Math.round((first + last) / 2)
    return [middle - MOST_TILES / 2, middle + MOST_TILES / 2]
}

const MOST_TILES = 6

/** How much a mark in a light shows. A mark is small, so it needs less light to show than the air does. */
const shine = (light: number): number => Math.min(1, light * 3.2)

const wrap = (value: number, size: number): number => value - Math.floor(value / size) * size
const ease = (value: number): number => {
    const u = value < 0 ? 0 : value > 1 ? 1 : value
    return u * u * (3 - 2 * u)
}

// ── Paths ───────────────────────────────────────────────────────────────────

/** The marks of one frame, by color and by opacity. Every point is in pixels of the frame. */
class Batch {
    private readonly groups = new Map<number, Ring[]>()
    /** The marks that are behind the sharp ones: soft marks, and puffs. */
    private readonly behind: DrawOp[] = []
    private readonly scale: number
    /** How a picture of cloud goes on what is behind it. */
    readonly pictureBlend: BlendMode
    private seen: Bounds | null = null

    constructor(
        private readonly node: Node,
        private readonly m: Mat,
        private readonly alpha: number,
        readonly colors: readonly Rgba[],
        blend: BlendMode,
        readonly frame: { width: number; height: number },
        private readonly dark: boolean,
        readonly adds: boolean,
    ) {
        this.pictureBlend = blend !== 'normal' ? blend : adds ? 'screen' : 'multiply'
        this.scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))
    }

    /** The part of the plane of the node that the frame shows. */
    get shown(): Bounds { return this.seen ??= this.view(0) }

    /** The same, with room for a mark that is `long` around its place. */
    view(long: number): Bounds {
        const back = invert(this.m), { width, height } = this.frame, room = long * this.scale
        const corners = [apply(back, -room, -room), apply(back, width + room, -room), apply(back, width + room, height + room), apply(back, -room, height + room)]
        const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1])
        const x = Math.min(...xs), y = Math.min(...ys)
        return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
    }

    /** The color of a picture of cloud, and how much of the picture is left. */
    look(tint: number): { color: [number, number, number]; peak: number } {
        const color = this.colors[tint]!
        // A dark color on a dark picture is a shade: it takes all but itself.
        return !this.adds && this.dark ? shadeOf(color) : lightColor(color, this.adds)
    }

    /** The sharp marks of one tint and one level of light. */
    private group(tint: number, light: number): Ring[] | null {
        const level = Math.min(LEVELS, Math.round(Math.sqrt(Math.max(0, light)) * LEVELS))
        if (!(level > 0)) return null
        const key = tint * (LEVELS + 1) + level
        let rings = this.groups.get(key)
        if (!rings) this.groups.set(key, rings = [])
        return rings
    }

    private px(x: number, y: number): number { return this.m[0] * x + this.m[2] * y + this.m[4] }
    private py(x: number, y: number): number { return this.m[1] * x + this.m[3] * y + this.m[5] }

    private outside(x: number, y: number, r: number): boolean {
        return x + r < 0 || y + r < 0 || x - r > this.frame.width || y - r > this.frame.height
    }

    dot(x: number, y: number, r: number, tint: number, light: number): void {
        let radius = r * this.scale
        // A dot under a pixel is a pixel that is fainter, so that it does not blink as it moves between pixels.
        if (radius < 0.55) { light *= (radius / 0.55) ** 2; radius = 0.55 }
        const px = this.px(x, y), py = this.py(x, y)
        if (this.outside(px, py, radius)) return
        this.group(tint, light)?.push(round(px, py, radius))
    }

    /** A dot with a soft edge, or the glow around a mark. It is brightest in the middle, and it has no edge. */
    soft(x: number, y: number, r: number, tint: number, light: number): void {
        const radius = r * this.scale, px = this.px(x, y), py = this.py(x, y), shown = Math.min(1, light)
        if (radius < 0.8) return this.dot(x, y, r, tint, light)
        if (shown < 0.006 || this.outside(px, py, radius)) return
        const [red, green, blue, alpha] = this.colors[tint]!
        const stops = SOFT.map(([at, share]) => [at, [red, green, blue, alpha * share * shown]] as const)
        this.behind.push(op(this.node, [dotRing(px, py, radius)], { type: 'radial', center: [px, py], radius, stops }, this.alpha))
    }

    /** A drop: a round head at the second point, and a tail that comes to a point. */
    streak(x0: number, y0: number, x1: number, y1: number, r0: number, r1: number, tint: number, light: number): void {
        const ax = this.px(x0, y0), ay = this.py(x0, y0), bx = this.px(x1, y1), by = this.py(x1, y1)
        const dx = bx - ax, dy = by - ay, long = Math.hypot(dx, dy)
        let a = r0 * this.scale, b = r1 * this.scale
        if (Math.max(a, b) < 0.5) { const k = Math.max(a, b) / 0.5; light *= k; a /= k; b /= k }
        const wide = Math.max(a, b)
        if (Math.max(ax, bx) + wide < 0 || Math.max(ay, by) + wide < 0 || Math.min(ax, bx) - wide > this.frame.width || Math.min(ay, by) - wide > this.frame.height) return
        const rings = this.group(tint, light)
        if (!rings) return
        if (long < Math.max(a, b)) { rings.push(round(bx, by, b)); return }
        const ux = dx / long, uy = dy / long
        rings.push(straight([
            ax - uy * a, ay + ux * a, bx - uy * b, by + ux * b, bx + ux * b * 0.7 - uy * b * 0.7, by + uy * b * 0.7 + ux * b * 0.7, bx + ux * b, by + uy * b,
            bx + ux * b * 0.7 + uy * b * 0.7, by + uy * b * 0.7 - ux * b * 0.7, bx + uy * b, by - ux * b, ax + uy * a, ay - ux * a,
        ]))
    }

    /** A line that is thin at both ends. */
    taper(x0: number, y0: number, x1: number, y1: number, r: number, tint: number, light: number): void {
        const ax = this.px(x0, y0), ay = this.py(x0, y0), bx = this.px(x1, y1), by = this.py(x1, y1)
        const dx = bx - ax, dy = by - ay, long = Math.hypot(dx, dy)
        let w = r * this.scale
        if (long < 0.5) return
        if (w < 0.5) { light *= w / 0.5; w = 0.5 }
        if (Math.max(ax, bx) + w < 0 || Math.max(ay, by) + w < 0 || Math.min(ax, bx) - w > this.frame.width || Math.min(ay, by) - w > this.frame.height) return
        const nx = -dy / long * w, ny = dx / long * w
        this.group(tint, light)?.push(straight([
            ax, ay, ax + dx * 0.3 + nx * 0.7, ay + dy * 0.3 + ny * 0.7, ax + dx * 0.6 + nx, ay + dy * 0.6 + ny, ax + dx * 0.85 + nx * 0.6, ay + dy * 0.85 + ny * 0.6,
            bx, by, ax + dx * 0.85 - nx * 0.6, ay + dy * 0.85 - ny * 0.6, ax + dx * 0.6 - nx, ay + dy * 0.6 - ny, ax + dx * 0.3 - nx * 0.7, ay + dy * 0.3 - ny * 0.7,
        ]))
    }

    /** A piece of paper that turns in the air. Its back is darker, and its edge is thin. */
    paper(x: number, y: number, w: number, h: number, turn: number, flip: number, tint: number, light: number, disc: boolean): void {
        const px = this.px(x, y), py = this.py(x, y), s = this.scale
        if (this.outside(px, py, w * s)) return
        const across = h * s / 2 * Math.max(0.08, Math.abs(flip)), along = w * s / 2, c = Math.cos(turn), k = Math.sin(turn)
        const rings = this.group(flip > 0 ? tint : tint + this.colors.length, light)
        if (!rings) return
        const points: number[] = []
        if (disc) for (let i = 0; i < 12; i++) { const q = TAU * i / 12, u = Math.cos(q) * along * 0.72, v = Math.sin(q) * across * 1.3; points.push(px + c * u - k * v, py + k * u + c * v) }
        else for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) points.push(px + c * u * along - k * v * across, py + k * u * along + c * v * across)
        rings.push(straight(points))
    }

    /** A puff of smoke: a small picture of cloud that turns. */
    puff(x: number, y: number, r: number, tint: number, light: number, turn: number, shape: number): void {
        const px = this.px(x, y), py = this.py(x, y), radius = r * this.scale
        if (radius < 0.5 || this.outside(px, py, radius)) return
        const look = this.look(tint), { adds } = this, alpha = Math.min(1, light * this.alpha * look.peak)
        if (alpha < 0.004) return
        const key = `puff ${shape}`
        const picture = lightPicture(`${key} ${look.color.join(' ')} ${adds}`, () => ({ width: PUFF, height: PUFF, field: sampled(key, PUFF, PUFF, puff(shape)), color: look.color, adds, gain: 1, fixed: true, steady: [PUFF, PUFF] }))
        const c = Math.cos(turn) * radius * 2 / PUFF, k = Math.sin(turn) * radius * 2 / PUFF
        this.behind.push({
            kind: 'image', image: stageImage(picture, PUFF, PUFF), matrix: [c, k, -k, c, px - (c - k) * PUFF / 2, py - (k + c) * PUFF / 2], alpha,
            blend: this.pictureBlend, node: this.node,
        })
    }

    flush(ops: DrawOp[]): void {
        const back = this.colors.length
        for (const mark of this.behind) ops.push(mark)
        for (const key of [...this.groups.keys()].sort((a, b) => a - b)) {
            const level = key % (LEVELS + 1), tint = (key - level) / (LEVELS + 1)
            const color = tint >= back ? mixColor(this.colors[tint - back]!, this.dark ? [0, 0, 0, 1] : token('ink'), 0.34) : this.colors[tint]!
            const rings = this.groups.get(key)!
            // Many paths of a few marks are much faster on a GPU than one path of thousands.
            for (let from = 0; from < rings.length; from += PART) ops.push(op(this.node, rings.length <= PART ? rings : rings.slice(from, from + PART), color, this.alpha * (level / LEVELS) ** 2))
        }
    }
}

const PART = 64

/** The light of a soft mark, from its middle to its edge. */
const SOFT = [[0, 1], [0.12, 0.97], [0.24, 0.8], [0.36, 0.57], [0.5, 0.33], [0.64, 0.16], [0.8, 0.05], [1, 0]] as const

const PUFF = 128

/** A puff: cloud that is torn at its edge. */
function puff(shape: number): (x: number, y: number) => number {
    return (x, y) => {
        const r = Math.hypot(x, y)
        if (r >= 1) return 0
        let torn = 0
        for (let octave = 0, size = 2.1, weight = 0.52; octave < 4; octave++, size *= 2.1, weight *= 0.52) torn += weight * noise(x * size + shape * 19 + octave * 7, y * size + shape * 31, 11)
        // Near the edge, only the dense parts of the cloud are left.
        return ease((1 - r) * 1.5 + torn * 1.5 - 1.05) * (1 - r ** 3) * (0.45 + 0.75 * torn)
    }
}

function op(node: Node, path: Ring[], fill: Paint, alpha: number): PathOp {
    return {
        kind: 'path', path, strokePath: path, fill, fillAlpha: alpha, stroke: null, strokeAlpha: 0, strokeWidth: 0,
        cap: 'round', join: 'round', dash: null, dashOffset: 0, glow: 0, glowColor: null, blend: 'normal', node,
    }
}

/** A closed ring of straight lines. The control points are at the ends, so that the bounds are right. */
function straight(points: readonly number[]): Ring {
    const n = points.length / 2
    const p = new Float64Array(2 + n * 6)
    p[0] = points[0]!
    p[1] = points[1]!
    for (let i = 1, o = 2; i <= n; i++, o += 6) {
        const k = (i % n) * 2, b = (i - 1) * 2
        p[o] = points[b]!; p[o + 1] = points[b + 1]!
        p[o + 2] = p[o + 4] = points[k]!
        p[o + 3] = p[o + 5] = points[k + 1]!
    }
    return { p, closed: true, straight: true }
}

/** The sines and cosines of regular shapes, for dots that are too small for a curve. */
const CORNERS = new Map([4, 6, 8].map((n) => [n, Array.from({ length: n }, (_, i) => [Math.cos(TAU * i / n), Math.sin(TAU * i / n)] as const)]))

/** A dot of the least work that a viewer cannot tell from a circle. A shape of few corners is as large as the circle. */
function round(x: number, y: number, r: number): Ring {
    if (r > 3.2) return dotRing(x, y, r)
    const n = r < 0.9 ? 4 : r < 1.7 ? 6 : 8
    const k = r * (n === 4 ? 1.2533 : n === 6 ? 1.0996 : 1.0539)
    const points: number[] = []
    for (const [c, s] of CORNERS.get(n)!) points.push(x + c * k, y + s * k)
    return straight(points)
}

/**
 * Particles: dust in the air, embers of a fire, sparks of a hit, snow, rain, smoke, mist, confetti, stars, or lines of
 * speed. `particles('dust')` fills the picture and needs no option. Sparks and confetti wait for `fire()`:
 *
 *   const sparks = particles('sparks').at(300, 0)
 *   s.play(sparks.fire())
 */
export function particles(preset: ParticleName, options: ParticleOptions = {}): Particles {
    if (!NAMES.includes(preset)) throw new Error(`particles: ${said(preset)} is not a kind of particles. Give ${NAMES.map((name) => `'${name}'`).join(', ')}`)
    if (typeof options !== 'object' || options === null) throw new Error(`particles: the options are ${said(options)}. Give an object, such as { count: 200 }`)
    return new Particles(preset, options)
}
