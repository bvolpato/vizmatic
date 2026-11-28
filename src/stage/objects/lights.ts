import { Node, objectName, onStageOnly } from '../node'
import { circlePath, transformPath, type Vec } from '../geometry'
import { linearGradient, mixColor, parseColor, type ColorInput, type Rgba } from '../color'
import { easeOutCubic, linear } from '../ease'
import type { Anim, AnimOptions } from '../anim'
import { nodeOrPoint } from '../layout'
import { noise, periodicNoise } from '../noise'
import { darkPicture, frameSize, groundToken, onGround, radial, setGround, skyPicture, SoftLight, solidOf, stageImage, whiteShare, type Layer } from '../soft-light'
import { clock } from '../track'
import { reveal, said, stepAt } from './util'
import { particles } from './particles'

const TAU = Math.PI * 2

function positive(object: string, option: string, value: unknown, what: string): number {
    if (!(typeof value === 'number' && Number.isFinite(value) && value > 0)) throw new Error(`${object}: ${option} is ${said(value)}. Give ${what}, more than 0`)
    return value
}

/** How bright a light is. A light with no strength draws nothing. */
function brightness(object: string, value: unknown, example: number): number {
    if (!(typeof value === 'number' && Number.isFinite(value) && value >= 0)) throw new Error(`${object}: strength is ${said(value)}. Give a number such as ${example}, 0 or more`)
    return value
}

function finite(object: string, option: string, value: unknown, what: string): number {
    if (!(typeof value === 'number' && Number.isFinite(value))) throw new Error(`${object}: ${option} is ${said(value)}. Give ${what}`)
    return value
}

const ramp = (from: number, to: number, value: number): number => {
    const u = Math.min(1, Math.max(0, (value - from) / (to - from)))
    return u * u * (3 - 2 * u)
}

// ── Light around a point ────────────────────────────────────────────────────

/** A lamp in air: bright in the middle, with a long tail that comes to nothing at the edge. */
const LAMP = radial((u) => {
    const inner = 1 / (1 + (u / 0.2) ** 2), rest = 1 / (1 + 25)
    return (0.62 * (1 - u) ** 2.4 + 0.38 * Math.max(0, (inner - rest) / (1 - rest))) * (1 - u ** 4)
})

/** A bright core with a close glow. */
const CORE = radial((u) => 7 * Math.exp(-((u / 0.115) ** 2)) + 0.85 * (1 - u) ** 5 + 0.25 * (1 - u) ** 2.6)

export interface HaloOptions {
    /** How far the light reaches, in pixels. Defaults to 420. */
    radius?: number
    /** Defaults to gold. */
    color?: ColorInput
    /** How bright the middle is, from 0 to 1. Over 1, the middle burns white. Defaults to 0.55. */
    strength?: number
}

/**
 * Soft light around a point, with no edge and no bands: the air around a lamp, a sun behind a title, the warm side of
 * a room. `.scale([1, 0.4])` makes it a pool of light on a floor. `glow` is for the light around one shape.
 */
export function halo(options: HaloOptions = {}): SoftLight {
    const radius = positive('halo', 'radius', options.radius ?? 420, 'the reach of the light in pixels')
    const strength = brightness('halo', options.strength ?? 0.55, 0.55)
    return new SoftLight('halo', options.color ?? 'gold', [around('halo', LAMP, radius, strength)])
}

const around = (key: string, field: Layer['field'], radius: number, strength: Layer['strength'], more: Partial<Layer> = {}): Layer =>
    ({ key, field, left: -radius, top: -radius, width: radius * 2, height: radius * 2, strength, ...more })

export interface SparkOptions {
    /** The radius of the bright core, in pixels. Defaults to 14. */
    size?: number
    /** Defaults to gold. */
    color?: ColorInput
    /** How bright it is, from 0 to 1. Defaults to 1. */
    strength?: number
    /** The long thin flare across the core, as a share of its usual length. 0 gives none. Defaults to 1. */
    flare?: number
    /** How much the light trembles, from 0 to 1. Defaults to 0.5. */
    twinkle?: number
}

/** How high the picture of a flare is, as a share of its length. */
const THIN = 0.07

/** The thin light across a bright point that a lens makes. `x` is along it. */
const FLARE: Layer['field'] = (x, y) => {
    const along = Math.abs(x), off = Math.abs(y) * THIN
    return along >= 1 ? 0 : 1.4 * Math.exp(-((off / (0.005 + 0.011 * (1 - along))) ** 2)) * (1 - along) ** 2.2
}

/** The flare to the sides, and the shorter one up and down. */
function flares(radius: number, strength: Layer['strength'], more: Partial<Layer>): Layer[] {
    const tall = radius * 0.62
    return [
        { key: 'flare', field: FLARE, left: -radius, top: -radius * THIN, width: radius * 2, height: radius * 2 * THIN, strength, fine: true, smooth: true, ...more },
        { key: 'flare up', field: (x, y) => 0.75 * FLARE(y, x), left: -tall * THIN, top: -tall, width: tall * 2 * THIN, height: tall * 2, strength, fine: true, smooth: true, ...more },
    ]
}

/** A point of light with a white core, a glow around it, and the flare of a lens. It trembles a little, as a live light does. */
export function spark(options: SparkOptions = {}): SoftLight {
    const size = positive('spark', 'size', options.size ?? 14, 'the radius of the core in pixels')
    const strength = brightness('spark', options.strength ?? 1, 1)
    const flare = finite('spark', 'flare', options.flare ?? 1, 'a share of the usual length, such as 1. 0 gives no flare')
    const twinkle = finite('spark', 'twinkle', options.twinkle ?? 0.5, 'a share from 0 to 1')
    if (twinkle < 0 || twinkle > 1) throw new Error(`spark: twinkle is ${twinkle}. Give a share from 0 to 1`)
    const share = Math.min(1, strength), gain = Math.max(1, strength)
    const beat = (time: number, rate: number, seed: number) => 1 - twinkle * 0.5 * noise(time * rate, 0, seed)
    const layers: Layer[] = [
        around('halo', LAMP, size * 24, (time) => 0.34 * share * beat(time, 3.1, 1)),
        around('core', CORE, size * 9, (time) => share * beat(time, 4.3, 2), { gain, sharp: true }),
    ]
    if (flare > 0) layers.push(...flares(size * 19 * flare, (time) => share * beat(time, 5.7, 3), { gain, move: (time) => ({ scale: 1 - twinkle * 0.3 * noise(time * 6.3, 0, 4) }) }))
    return new SoftLight('spark', options.color ?? 'gold', layers)
}

export interface RaysOptions {
    /** How far the longest ray reaches, in pixels. Defaults to 900. */
    radius?: number
    /** About how many rays there are in a full turn. Defaults to 34. */
    count?: number
    /** Defaults to gold. */
    color?: ColorInput
    /** How bright the rays are, from 0 to 1. Defaults to 0.5. */
    strength?: number
    /** The first and the last angle of the rays, in radians, with 0 to the right and a quarter turn down. Defaults to a full turn. */
    from?: number
    to?: number
    seed?: number
}

/** Rays from a point, for a sunrise, an arrival, or a thing that matters. They drift and change slowly on their own. */
export function rays(options: RaysOptions = {}): SoftLight {
    const radius = positive('rays', 'radius', options.radius ?? 900, 'the reach of the rays in pixels')
    const count = Math.round(positive('rays', 'count', options.count ?? 34, 'a number of rays, such as 34'))
    const strength = brightness('rays', options.strength ?? 0.5, 0.5)
    const seed = finite('rays', 'seed', options.seed ?? 0, 'a whole number')
    const from = finite('rays', 'from', options.from ?? 0, 'an angle in radians'), to = finite('rays', 'to', options.to ?? from + TAU, 'an angle in radians')
    if (!(to > from)) throw new Error(`rays: to is ${to}, and from is ${from}. Give a to that is larger than from`)
    const full = to - from > TAU - 1e-6
    const middle = (from + to) / 2, half = (to - from) / 2
    const layer = (which: number, cells: number, share: number, drift: number, phase: number): Layer => {
        const own = seed * 7 + which
        // What depends on the angle alone, for each of many angles. A ray is then two numbers of a table.
        const turns = 4096, bright = new Float32Array(turns + 1), reach = new Float32Array(turns + 1)
        for (let i = 0; i <= turns; i++) {
            const turn = i / turns, angle = turn * TAU
            const wide = periodicNoise(turn * cells, cells, own), thin = periodicNoise(turn * cells * 3, cells * 3, own + 50)
            const off = angle - middle - Math.round((angle - middle) / TAU) * TAU
            bright[i] = (full ? 1 : 1 - ramp(half * 0.6, half, Math.abs(off))) * (Math.max(0, wide * 0.66 + thin * 0.46 - 0.34) / 0.78) ** 2
            reach[i] = 0.5 + 0.5 * periodicNoise(turn * cells, cells, own + 90)
        }
        const field: Layer['field'] = (x, y) => {
            const r = Math.sqrt(x * x + y * y)
            if (r >= 1 || r < 0.004) return 0
            const turn = (Math.atan2(y, x) / TAU + 1) % 1 * turns, low = Math.floor(turn), share = turn - low
            const ray = bright[low]! + (bright[low + 1]! - bright[low]!) * share
            if (ray <= 0) return 0
            const along = Math.max(0, 1 - r / (reach[low]! + (reach[low + 1]! - reach[low]!) * share))
            return ray * (1.35 * along ** 2.1 * ramp(0.004, 0.05, r) + 0.5 * along ** 1.3 * Math.exp(-r * 5))
        }
        return around(`rays ${own} ${cells} ${from} ${to}`, field, radius, (time) => share * strength * (0.72 + 0.28 * Math.sin(time * 0.9 + phase)), {
            fine: true, ...(full ? { move: (time: number) => ({ turn: time * drift }) } : {}),
        })
    }
    return new SoftLight('rays', options.color ?? 'gold', [
        // Where the rays meet, they are one light.
        ...(full ? [around('halo', LAMP, radius * 0.42, () => Math.min(1, strength) * 0.62)] : []),
        layer(1, Math.max(3, Math.round(count * 0.6)), 1, 0.035, 0), layer(2, Math.max(4, count), 0.8, -0.028, 2.2),
        ...(full ? [] : [layer(3, Math.max(3, Math.round(count * 0.8)), 0.7, 0, 4.1)]),
    ])
}

export interface BeamOptions {
    /** The length of the beam, in pixels. Defaults to 900. */
    length?: number
    /** How wide the beam opens, in radians. Defaults to 0.55. */
    angle?: number
    /** Where the beam goes, in radians, with 0 to the right and a quarter turn down. Defaults to down. */
    direction?: number
    /** The width of the lamp, in pixels. Defaults to 26. */
    lamp?: number
    /** Defaults to a warm white. */
    color?: ColorInput
    /** How bright it is, from 0 to 1. Defaults to 0.8. */
    strength?: number
}

/**
 * A cone of light from a lamp at the origin, with soft sides. `particles('dust', { lit: lamp })` puts dust in it, and
 * the dust shows only where the light is.
 */
export function beam(options: BeamOptions = {}): SoftLight {
    const length = positive('beam', 'length', options.length ?? 900, 'the length of the beam in pixels')
    const angle = positive('beam', 'angle', options.angle ?? 0.55, 'how wide the beam opens, in radians')
    if (angle > 2.4) throw new Error(`beam: angle is ${angle}. Give an angle in radians up to 2.4. For light in each direction, use halo`)
    const direction = finite('beam', 'direction', options.direction ?? Math.PI / 2, 'an angle in radians')
    const lamp = positive('beam', 'lamp', options.lamp ?? 26, 'the width of the lamp in pixels')
    const strength = brightness('beam', options.strength ?? 0.8, 0.8)
    // The picture has the beam along x, and the light turns it.
    const open = Math.tan(angle / 2), half = open * length * 1.16 + lamp
    const cone: Layer['field'] = (x, y) => {
        const far = (x + 1) / 2, d = far * length, across = y * half / (lamp * 0.62 + d * open)
        const side = Math.exp(-((across / 0.66) ** 2)) * (1 - ramp(0.5, 1.14, Math.abs(across)))
        const shafts = 1 + 0.34 * (noise(across * 4.2 + 40, 0, 3) - 0.5) + 0.16 * (noise(across * 11 + 90, 0, 5) - 0.5)
        return 0.95 * side * shafts * (1 - far) ** 0.95 * (0.46 + 0.54 / (1 + (far / 0.28) ** 1.4)) * ramp(0, lamp, d)
    }
    const light = new SoftLight('beam', options.color ?? warmWhite(), [
        { key: `beam ${length} ${angle} ${lamp}`, field: cone, left: 0, top: -half, width: length, height: half * 2, strength, fine: true, move: () => ({ turn: direction }) },
        around('lamp', BULB, lamp * 4.4, () => Math.min(1, strength * 1.2), { gain: 1.25 }),
    ])
    // The light reaches where the turned picture is.
    const corners = ([[0, -half], [length, -half], [length, half], [0, half]] as const).map(([x, y]): Vec => [x * Math.cos(direction) - y * Math.sin(direction), x * Math.sin(direction) + y * Math.cos(direction)])
    const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1])
    return Object.assign(light, { reach: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] })
}

/** The lamp of a beam: small and bright, with a glow. */
const BULB = radial((u) => 0.72 * Math.exp(-((u / 0.15) ** 2)) + 0.28 * (1 - u) ** 4)

const warmWhite = (): Rgba => (darkPicture() ? mixColor(parseColor('ink'), parseColor('gold'), 0.6) : parseColor('gold'))

// ── The frame ───────────────────────────────────────────────────────────────

/** A backdrop that fills the frame, behind everything. */
class Backdrop extends Node {
    constructor(readonly stops: readonly (readonly [number, Rgba])[]) {
        super()
        this.base.fixed = true
        this.base.z = -1000
        this.data['atmosphere'] = 'backdrop'
        objectName(this, 'sky')
        this.rawOps = function (this: Backdrop, matrix, alpha, ops, blend) {
            const { width, height } = frameSize()
            setGround(this, this.stops)
            ops.push({ kind: 'image', image: stageImage(skyPicture(this.stops), width, height), matrix: [matrix[0], matrix[1], matrix[2], matrix[3], matrix[4] - (matrix[0] * width + matrix[2] * height) / 2, matrix[5] - (matrix[1] * width + matrix[3] * height) / 2], alpha, blend: blend ?? 'normal', node: this })
        } as Node['rawOps']
    }

    protected override boundsFrom(): { x: number; y: number; width: number; height: number } {
        const { width, height } = frameSize()
        return { x: -width / 2, y: -height / 2, width, height }
    }
}

const SKIES = {
    night: ['#03050c', '#070d22', '#101b40', '#1b2a58'],
    dusk: ['#0c1030', '#33265c', '#8f4568', '#e8794f', '#ffbf73'],
    dawn: ['#22356f', '#6a5fa3', '#d88a86', '#f6b98a', '#ffe0ae'],
    day: ['#2f6fc8', '#6fabe6', '#b9dcf6', '#e9f4fb'],
} as const

export type SkyName = keyof typeof SKIES

/**
 * A backdrop for the whole frame, from top to bottom, with no bands. With no argument it is the background of the look
 * with a little depth. A name gives a sky: 'night', 'dusk', 'dawn' or 'day'. A list gives its colors from top to
 * bottom, and `[0.6, color]` puts a color at a share of the height. It is behind everything and the camera does not move it.
 */
export function sky(colors?: SkyName | readonly ColorInput[] | readonly (readonly [number, ColorInput])[]): Node {
    let list: readonly ColorInput[] | readonly (readonly [number, ColorInput])[]
    if (colors === undefined) {
        const bg = parseColor('bg')
        list = darkPicture()
            ? [mixColor(bg, [0, 0, 0, 1], 0.4), bg, mixColor(bg, parseColor('blue'), 0.12)]
            : [mixColor(bg, [255, 255, 255, 1], 0.6), bg, mixColor(bg, parseColor('gold'), 0.1)]
    } else if (typeof colors === 'string') {
        const known = (SKIES as Record<string, readonly string[]>)[colors]
        if (!known) throw new Error(`sky: ${JSON.stringify(colors)} is not a sky. Give ${Object.keys(SKIES).map((name) => `'${name}'`).join(', ')}, or a list of colors from top to bottom`)
        list = known
    } else list = colors
    if (!Array.isArray(list) || list.length < 2) throw new Error(`sky: the colors are ${said(colors)}. Give two colors or more, from top to bottom`)
    const { stops } = linearGradient([0, 0], [0, 1], list)
    stops.forEach(([at], i) => {
        if (!(at >= 0 && at <= 1) || (i > 0 && at < stops[i - 1]![0])) throw new Error(`sky: the place of color ${i} is ${said(at)}. Give shares of the height from 0 to 1, from top to bottom, such as [[0, '#03050c'], [0.6, '#101b40'], [1, '#1b2a58']]`)
    })
    return new Backdrop(stops)
}

export interface HorizonOptions {
    /** The width of the light, in pixels. Defaults to 1.3 of the frame. */
    width?: number
    /** How far the light rises, in pixels. Defaults to 360. */
    height?: number
    /** Defaults to orange. */
    color?: ColorInput
    /** How bright it is, from 0 to 1. Defaults to 0.7. */
    strength?: number
}

/** The light along a horizon, before the sun comes up or after it is down. The origin is the middle of the line. */
export function horizon(options: HorizonOptions = {}): SoftLight {
    const width = positive('horizon', 'width', options.width ?? frameSize().width * 1.3, 'the width of the light in pixels')
    const height = positive('horizon', 'height', options.height ?? 360, 'how far the light rises, in pixels')
    const strength = brightness('horizon', options.strength ?? 0.7, 0.7)
    // The sky is the lit side of a horizon. The light is as wide as its picture, high up it is a little narrower, and
    // under the line there is nothing.
    const glow = (fall: number, narrow: number): Layer['field'] => (x, y) => {
        const up = (1 - y) / 2, side = Math.max(0, 1 - x * x)
        return side ** (1.2 + narrow * up) * Math.max(0, Math.exp(-up * fall) - Math.exp(-fall)) / (1 - Math.exp(-fall)) * (0.45 + 0.55 * Math.exp(-((x / 0.55) ** 2)))
    }
    const line: Layer['field'] = (x, y) => Math.max(0, 1 - x * x) ** 2 * (0.35 + 0.65 * Math.exp(-((x / 0.34) ** 2))) * Math.exp(-((1 - y) / 0.5)) * (1 - ((1 - y) / 2) ** 4)
    const band = (name: string, share: number, fall: number, narrow: number, more: Partial<Layer> & Pick<Layer, 'strength'>): Layer =>
        ({ key: `horizon ${name}`, field: glow(fall, narrow), left: -width / 2, top: -height * share, width, height: height * share, room: 180_000, ...more })
    return new SoftLight('horizon', options.color ?? 'orange', [
        // High up, the light is cooler.
        band('high', 1, 2.6, 1.6, { strength: strength * 0.5, color: (own) => mixColor(own, groundToken('purple'), 0.4) }),
        band('low', 0.55, 3.2, 1, { strength: strength * 0.95 }),
        { key: 'horizon line', field: line, left: -width * 0.5, top: -height * 0.06, width, height: height * 0.06, strength: strength * 0.9, fine: true, color: (own) => mixColor(own, [255, 255, 255, 1], 0.4) },
    ])
}

export interface VignetteOptions {
    /** How dark the corners are, from 0 to 1. Defaults to 0.6, and to 0.12 on a light background. */
    strength?: number
    /** Defaults to a deep shade of the background. */
    color?: ColorInput
}

/** A soft shade at the edges of the frame, so that the eye stays in the middle. The camera does not move it, and it is over everything. */
export function vignette(options: VignetteOptions = {}): SoftLight {
    const dark = darkPicture()
    const strength = brightness('vignette', options.strength ?? (dark ? 0.6 : 0.12), 0.6)
    if (strength > 1) throw new Error(`vignette: strength is ${strength}. Give a number from 0 to 1`)
    const color = options.color ?? (dark ? mixColor(parseColor('bg'), [0, 0, 0, 1], 0.6) : mixColor(parseColor('ink'), parseColor('gold'), 0.2))
    const { width, height } = frameSize()
    const field: Layer['field'] = (x, y) => {
        const u = Math.sqrt(x * x * 0.86 + y * y * 0.86)
        return ramp(0.36, 1.32, u) ** 1.25
    }
    const light = new SoftLight('vignette', color, [{ key: 'vignette', field, left: -width / 2, top: -height / 2, width, height, strength, shade: true, room: 300_000 }])
    light.base.fixed = true
    light.base.z = 1000
    return light
}

// ── Moments ─────────────────────────────────────────────────────────────────

/** Put nodes on the stage for a part of the timeline, at a point or at the middle of a node. */
function moment(label: string, point: Vec | Node, duration: number, options: AnimOptions, build: (t0: number, span: number) => { node: Node; until: number }[]): Anim {
    nodeOrPoint(label, point, 'the first argument')
    if (options.duration !== undefined) positive(label, 'duration', options.duration, 'a number of seconds')
    return {
        label, duration: options.duration ?? duration, ease: options.ease ?? linear,
        schedule(ctx) {
            onStageOnly(label, point)
            const center: Vec = point instanceof Node ? point.center : point
            for (const { node, until } of build(ctx.t0, ctx.t1 - ctx.t0)) {
                node.at(center)
                // A mark of a moment is not a mark of the picture, so the film check does not judge a text against it.
                node.data['decoration'] = true
                if (point instanceof Node) ctx.stage.marks.set(node, point)
                reveal(node, ctx.t0, ctx.stage)
                if (!(point instanceof Node)) ctx.stage.arrivals.set(node, ctx.t0)
                stepAt(node, 'visible', false, until)
            }
        },
    }
}

const progress = (t0: number, span: number): number => Math.min(1, Math.max(0, (clock.now - t0) / (span || 1)))

export interface ShockwaveOptions extends AnimOptions {
    /** How far the ring goes, in pixels. Defaults to 420. */
    radius?: number
    /** Defaults to gold. */
    color?: ColorInput
    /** The width of the line at the start, in pixels. Defaults to a fiftieth of the radius. */
    width?: number
    /** The height of the ring as a share of its width. 0.35 is a ring on a floor. Defaults to 1. */
    flat?: number
}

/** Where the ring is in the picture of its glow, as a share of the radius of the picture. */
const FRONT = 0.82

/** The glow of a ring: short in front of it, and long behind it. */
const WAKE = radial((u) => (u > FRONT ? Math.exp(-(((u - FRONT) / 0.055) ** 2)) * (1 - ramp(0.94, 1, u)) : Math.exp(-(FRONT - u) / 0.1)) * ramp(0.1, 0.5, u))

function ringNode(t0: number, span: number, radius: number, width: number, color: ColorInput, flat: number, light = 1, wake = 0.62): Node {
    const out = new Node()
    const grown = () => easeOutCubic(progress(t0, span)) * 0.96 + 0.04
    const shows = () => (clock.now < t0 ? 0 : light * (1 - progress(t0, span)) ** 1.6)
    out.add(new SoftLight('shockwave', color, [around('wake', WAKE, radius / FRONT, () => wake * shows(), { fine: true, room: 140_000, steady: true, move: () => ({ scale: grown() }) })]).prepare())
    const base = solidOf(color)
    const edge = new Node()
    edge.data['atmosphere'] = 'mark'
    edge.rawOps = (matrix, alpha, ops, blend) => {
        const u = progress(t0, span), white = onGround(edge, whiteShare), dark = white < 0.5, fade = shows() * alpha * Math.abs(1 - 2 * white)
        if (fade <= 0.002) return
        const r = radius * grown()
        const path = transformPath(circlePath(0, 0, r), matrix)
        // The line is thin while the ring is small, and thin again at its end.
        const line = Math.min(width * (0.08 + 0.92 * (1 - u) ** 2.2), r * 0.09)
        // A ring that goes many times its own width in a frame is a blur in the eye. Its glow shows it then, and not its line.
        const way = radius * 2.9 * (1 - u) ** 2 / (span || 1) / 60 * 0.6
        ops.push({
            kind: 'path', path, strokePath: path, fill: null, fillAlpha: 0, stroke: dark ? mixColor(base, [255, 255, 255, 1], 0.72) : base,
            strokeAlpha: (dark ? fade : fade * 0.75) * Math.min(1, line / way), strokeWidth: line * Math.hypot(matrix[0], matrix[1]),
            cap: 'round', join: 'round', dash: null, dashOffset: 0, glow: 0, glowColor: null,
            blend: blend && blend !== 'normal' ? blend : dark ? 'screen' : 'normal', node: edge,
        })
    }
    out.add(edge)
    if (flat !== 1) out.base.sy = flat
    return objectName(out, 'shockwave')
}

/**
 * A ring of light that leaves a point and dies, with a sharp front and a glow behind it. `flat: 0.35` puts it on a
 * floor. `ripple` is the quiet one, for a pulse in a diagram. `impact` has this ring in it.
 */
export function shockwave(point: Vec | Node, options: ShockwaveOptions = {}): Anim {
    const radius = positive('shockwave', 'radius', options.radius ?? 420, 'how far the ring goes, in pixels')
    const width = positive('shockwave', 'width', options.width ?? radius / 50, 'the width of the line in pixels')
    const flat = positive('shockwave', 'flat', options.flat ?? 1, 'a share of the width, such as 0.35')
    return moment('shockwave', point, 0.9, options, (t0, span) => [{ node: ringNode(t0, span, radius, width, options.color ?? 'gold', flat), until: t0 + span }])
}

export interface ImpactOptions extends AnimOptions {
    /** How far the ring goes, in pixels. The light and the sparks follow it. Defaults to 420. */
    radius?: number
    /** Defaults to gold. */
    color?: ColorInput
    /** How many sparks fly. 0 gives none. Defaults to 90. */
    sparks?: number
    /** The height of the ring as a share of its width, for an impact on a floor. Defaults to 1. */
    flat?: number
    seed?: number
}

/**
 * The moment of a hit or an arrival: a white flash, rays, a shockwave and sparks, in one call. `flash` is the small
 * one, for a mark in a diagram. Put the cut of the film or the sound of the hit at its start.
 */
export function impact(point: Vec | Node, options: ImpactOptions = {}): Anim {
    const radius = positive('impact', 'radius', options.radius ?? 420, 'how far the ring goes, in pixels')
    const count = finite('impact', 'sparks', options.sparks ?? 90, 'a number of sparks. 0 gives none')
    if (!Number.isInteger(count) || count < 0 || count > 50000) throw new Error(`impact: sparks is ${count}. Give a whole number from 0 to 50000. 0 gives no sparks`)
    const flat = positive('impact', 'flat', options.flat ?? 1, 'a share of the width, such as 0.35')
    const seed = finite('impact', 'seed', options.seed ?? 0, 'a whole number')
    const color = options.color ?? 'gold'
    return moment('impact', point, 1.1, options, (t0, span) => {
        const age = () => Math.max(0, clock.now - t0) * 1.1 / (span || 1.1)
        const decay = (life: number) => Math.exp(-age() / life)
        const burst = rays({ radius: radius * 2.1, count: 40, color, seed: seed + 11 })
        const shine = new SoftLight('impact', color, [
            around('halo', LAMP, radius * 3, () => 0.5 * decay(0.17), { room: 80_000, steady: true }),
            around('core', CORE, radius * 1.15, () => decay(0.13), { gain: 2.6, sharp: true, room: 140_000, steady: true, move: () => ({ scale: 0.55 + 0.5 * easeOutCubic(Math.min(1, age() / 0.3)) }) }),
            ...flares(radius * 2.2, () => decay(0.16), { gain: 1.8, steady: true, move: () => ({ scale: 0.5 + 0.6 * easeOutCubic(Math.min(1, age() / 0.25)) }) }),
            ...burst.layers.map((layer): Layer => ({ ...layer, room: layer.fine ? 240_000 : 80_000, steady: true, strength: () => 0.95 * Math.min(1, age() / 0.04) * decay(0.26), move: () => ({ turn: 0.4, scale: 0.6 + 0.5 * easeOutCubic(Math.min(1, age() / 0.7)) }) })),
        ])
        const parts: { node: Node; until: number }[] = [
            { node: shine.prepare(), until: t0 + span },
            { node: ringNode(t0, span * 0.95, radius, radius / 62, color, flat), until: t0 + span },
            { node: ringNode(t0 + span * 0.03, span * 0.8, radius * 1.55, radius / 160, color, flat, 0.45, 0.12), until: t0 + span },
        ]
        if (count > 0) parts.push({ node: particles('sparks', { count, color, speed: radius * 4.2, fire: t0, seed }), until: t0 + 2.2 })
        return parts
    })
}
