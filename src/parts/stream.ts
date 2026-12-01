/** Light that runs along a way: threads and drops, as wide as a number, in the colors of values, with a head and a tail. */
import { definePart, type ShaderPart, type ShaderPointsOptions, type Value } from '../stage'
import { airOf, clamp, grainsOf, isFlat, isPlace, lightsOf, mix, placeOf, placesIn, put, rnd, said, seconds, smooth, type Place, type Size } from './grains'
import { known, moves, moving, now, within, type Moving, type Vec3 } from './options'

export interface StreamOptions {
    /** Where it starts: a point, or a list of points. Many that come together have one `to`. A point [x, y] is a place of the stage, for `overlay`. Defaults to the left. */
    from?: Place | readonly Place[]
    /** Where it goes: a point, or a list of points. Defaults to the right. */
    to?: Place | readonly Place[]
    /** In place of `from` and `to`, the points that it goes through, as a smooth curve. */
    path?: readonly Place[]
    /** How much flows: 0.96 is 0.96 of the width, up to 20. A list is one for each of the ways, such as the shares of a whole. Defaults to 1. */
    amount?: Moving<number> | Value | readonly number[]
    /** How wide it is for an amount of 1, in units of the scene. Defaults to a part of the way. */
    width?: number
    /** The colors of the threads, from one side to the other. With `values`, the color under 0 and the color over 0. */
    colors?: string | readonly string[]
    /** Numbers: each is a band of threads, at least one for each of the ways. Its color says if it is over 0, and its light how large it is. */
    values?: readonly number[]
    /** When it starts, in seconds of the film. Defaults to 0. */
    at?: number
    /** When its head is there. Defaults to 1.2 s later. */
    arrive?: number
    /** When nothing more leaves. Its tail is there as much later as the head was. Defaults to never. */
    until?: number
    /** How far the way bends up, or to where, at its middle: a part of its length, or a way. Defaults to 0.2. */
    bow?: number | Place
    /** How often the threads turn around each other. 0 is a flat band. Defaults to 0.6. */
    weave?: number
    /** How bright it is, as a factor. Defaults to 1. */
    strength?: number
    /** How much it lights what it goes by, as a factor. Defaults to 1. */
    light?: number
    /** Another scatter. */
    seed?: number
}

const NAMES: readonly (keyof StreamOptions)[] = ['from', 'to', 'path', 'amount', 'width', 'colors', 'values', 'at', 'arrive', 'until', 'bow', 'weave', 'strength', 'light', 'seed']
/** The points of a way, and the pieces of a thread. */
const POINTS = 48
/** Threads of one way, and the most of all ways. */
const THREADS = 26, MOST = 6000

const add = (a: Vec3, b: Vec3, k: number): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: Vec3): Vec3 => { const n = Math.hypot(...a) || 1; return [a[0] / n, a[1] / n, a[2] / n] }

/** A smooth way with steps of one length, and two sides at each of its points. */
class Way {
    readonly at: Vec3[] = []
    readonly side: Vec3[] = []
    readonly deep: Vec3[] = []
    readonly length: number

    constructor(knots: readonly Vec3[]) {
        const fine: Vec3[] = [], many = (knots.length - 1) * 40, long = [0]
        for (let i = 0; i <= many; i++) {
            const v = i / 40, k = Math.min(knots.length - 2, Math.floor(v)), u = v - k, q = (j: number): Vec3 => knots[Math.max(0, Math.min(knots.length - 1, k + j))]!, [a, b, c, d] = [q(-1), q(0), q(1), q(2)]
            fine.push([0, 1, 2].map((n) => 0.5 * (2 * b[n]! + (c[n]! - a[n]!) * u + (2 * a[n]! - 5 * b[n]! + 4 * c[n]! - d[n]!) * u * u + (3 * b[n]! - a[n]! - 3 * c[n]! + d[n]!) * u * u * u)) as unknown as Vec3)
            if (i > 0) long.push(long[i - 1]! + Math.hypot(...minus(fine[i]!, fine[i - 1]!)))
        }
        this.length = long[many]!
        for (let i = 0, k = 1; i <= POINTS; i++) {
            const far = this.length * i / POINTS
            while (k < many && long[k]! < far) k++
            this.at.push(add(fine[k - 1]!, minus(fine[k]!, fine[k - 1]!), clamp((far - long[k - 1]!) / Math.max(1e-9, long[k]! - long[k - 1]!))))
        }
        // The band lies across the view along y, which is that of most pictures. A way that goes into the depth has its sides at the left and the right.
        const whole = unit(minus(this.at[POINTS]!, this.at[0]!)), view: Vec3 = Math.abs(whole[1]) < 0.85 ? [0, 1, 0] : [0, 0, 1]
        for (let i = 0; i <= POINTS; i++) {
            const along = unit(minus(this.at[Math.min(POINTS, i + 1)]!, this.at[Math.max(0, i - 1)]!)), one = unit(cross(along, view)), before = this.side[i - 1], side = before && one[0] * before[0] + one[1] * before[1] + one[2] * before[2] < 0 ? [-one[0], -one[1], -one[2]] as const : one
            this.side.push(side)
            this.deep.push(cross(along, side))
        }
    }

    /** A point of the way, and how far to each side. */
    spot(u: number, across: number, deep: number): Vec3 {
        const v = clamp(u) * POINTS, k = Math.min(POINTS - 1, Math.floor(v)), f = v - k, of = (list: readonly Vec3[]): Vec3 => add(list[k]!, minus(list[k + 1]!, list[k]!), f)
        return add(add(of(this.at), of(this.side), across), of(this.deep), deep)
    }
}

/**
 * Light that runs from one place to another one: `stream({ from: [-1, 0, 0.2], to: [1, 0, 0.2], amount: 0.96, at: 2, arrive: 3 })`. It has threads,
 * drops that run along them, a head that arrives at a time, and a tail that leaves. Many points can come together in one, or one can go to many.
 */
export function stream(options: StreamOptions = {}): ShaderPart {
    return make(options, null)
}

function make(options: StreamOptions, stage: Size | null): ShaderPart {
    known('stream', options, NAMES)
    const { seed = 1, path } = options
    if (path !== undefined && (options.from !== undefined || options.to !== undefined)) throw new Error('stream: there is a path, and from or to. Give one of the two')
    if (path !== undefined && (!Array.isArray(path) || path.length < 2 || !path.every(isPlace))) throw new Error(`stream: path is ${said(path)}. Give at least two points, such as [[-1, 0, 0.2], [0, 0, 0.8], [1, 0, 0.2]]`)
    const sample = (value: unknown): unknown => (isPlace(value) || !Array.isArray(value) ? value : value[0]), flat = stage !== null || [path, options.from, options.to].some((one) => isFlat(sample(one))), half = 0.25 * (stage?.[0] ?? 1920)
    const froms = path ? [] : placesIn('stream', 'from', options.from ?? (flat ? [-half, 0] : [-0.6, 0, 0.14])), tos = path ? [] : placesIn('stream', 'to', options.to ?? (flat ? [half, 0] : [0.6, 0, 0.14])), ways = path ? 1 : Math.max(froms.length, tos.length)
    if (!path && froms.length !== tos.length && froms.length !== 1 && tos.length !== 1) throw new Error(`stream: there are ${froms.length} points in from and ${tos.length} in to. Give one of them one point, or both as many`)
    const bowed = options.bow ?? 0.2, bend = typeof bowed === 'number' ? within('stream', 'bow', bowed, -10, 10) : placeOf('stream', 'bow', bowed)
    const all = Array.from({ length: ways }, (_, w) => {
        if (path) return new Way(placesIn('stream', 'path', path))
        const a = froms[w % froms.length]!, b = tos[w % tos.length]!, far = Math.hypot(...minus(b, a))
        if (!(far > 0)) throw new Error(`stream: way ${w} starts and ends at one point. Give two points`)
        const middle = add(a, minus(b, a), 0.5), over: Vec3 = typeof bend === 'number' ? add(middle, [0, 0, 1], bend * far) : add(middle, bend, 1)
        return new Way([a, ...[0.25, 0.5, 0.75].map((u): Vec3 => { const line = add(a, minus(b, a), u); return add(line, minus(over, middle), 4 * u * (1 - u)) }), b])
    })
    const long = all.reduce((sum, one) => sum + one.length, 0) / ways, scale = flat ? 1 : 0.0025 * long
    const width = within('stream', 'width', options.width ?? 0.09 * long, 0, 1e6), weave = within('stream', 'weave', options.weave ?? 0.6, 0, 50), strength = within('stream', 'strength', options.strength ?? 1, 0, 100), lit = within('stream', 'light', options.light ?? 1, 0, 100)
    const at = seconds('stream', 'at', options.at ?? 0), arrive = options.arrive === undefined ? at + 1.2 : seconds('stream', 'arrive', options.arrive, at + 1e-3), until = options.until === undefined || options.until === Infinity ? Infinity : seconds('stream', 'until', options.until, at), takes = arrive - at
    if (stage && long < 8) throw new Error(`stream: over the stage, it is ${Number(long.toPrecision(2))} pixels long. Give places of the stage, such as from: [-400, 0], to: [400, 0]`)
    const { amount = 1, values } = options, shares = Array.isArray(amount) ? (amount as readonly number[]).map((v, i) => within('stream', `amount ${i}`, v, 0, 20)) : null
    if (shares && shares.length !== ways) throw new Error(`stream: amount has ${shares.length} numbers, and there ${ways === 1 ? 'is 1 way' : `are ${ways} ways`}. Give one for each`)
    const much = shares ? null : moving('stream', 'amount', amount as Moving<number> | Value, 0, 20), least = shares ? Math.max(...shares) : moves(much) ? 1 : much as number
    if (values !== undefined && (!Array.isArray(values) || values.length === 0 || !values.every((v) => typeof v === 'number' && Number.isFinite(v)))) throw new Error(`stream: values is ${JSON.stringify(values) ?? String(values)}. Give a list of numbers, such as [-0.12, 0.22, 0.08]`)
    const colors = lightsOf('stream', 'colors', options.colors ?? (values ? ['#2f7dff', '#ff8a24'] : ['#ffc24a', '#ff8a1f', '#ffdc9a']))
    if (values && colors.length !== 2) throw new Error(`stream: with values, colors has ${colors.length}. Give two: the color under 0, and the color over 0`)
    const top = values ? Math.max(1e-9, ...values.map(Math.abs)) : 1
    /** The light at a place across the band, from 0 to 1. */
    const colorAt = (c: number): Vec3 => {
        if (!values) { const v = clamp(c) * (colors.length - 1), k = Math.min(Math.max(0, colors.length - 2), Math.floor(v)), f = v - k; return colors.length === 1 ? colors[0]! : add(colors[k]!, minus(colors[k + 1]!, colors[k]!), f) }
        const v = values[Math.min(values.length - 1, Math.floor(clamp(c) * values.length))]!
        return colors[v < 0 ? 0 : 1]!.map((one) => one * (0.18 + 0.95 * Math.abs(v) / top)) as unknown as Vec3
    }
    // Threads: one way has many, and many ways have a few each.
    const lanes = all.flatMap((way, w) => { const share = shares ? shares[w]! : least, some = Math.max(1, Math.round(THREADS * Math.min(1.6, Math.sqrt(share)) / Math.sqrt(ways))), bands = values?.length ?? 1, n = share === 0 ? 0 : values ? Math.ceil(some / bands) * bands : some; return Array.from({ length: n }, (_, k) => ({ way, w, c: (k + 0.5) / n, fine: mix(0.5, 1, Math.min(1, Math.sqrt(share))) })) })
    if (lanes.length > MOST) throw new Error(`stream: ${ways} ways${values ? ` with ${values.length} values` : ''} are ${lanes.length} threads, and ${MOST} are the most. Give fewer ways${values ? ' or fewer values' : ''}`)
    const pieces = ways > 24 ? 18 : ways > 4 ? 24 : 36, drops = Math.round(Math.max(lanes.length * 4, 170 * Math.min(1.5, least))), heads = all.length, splash = heads > 24 ? 2 : Math.max(14, Math.round(90 / heads)), thin = Math.min(1, Math.sqrt(40 / lanes.length))
    /** Many ways do not start at once. The last one is there at the time. */
    const spread = ways > 8 ? 0.45 * takes : 0, waits = (w: number) => spread * rnd(seed, w, 15), own_ = takes - spread
    /** How far the head, or the tail, is at a time. It starts fast, as what is thrown, and brakes a little. */
    const gone = (time: number): number => { const x = clamp(time / own_); return x * (1.35 - 0.35 * x) }
    const amountOf = (w: number, time: number): number => (shares ? shares[w]! : Math.max(0, now(much as Moving<number>, time)))
    /** Where a thread is: the band is narrow at both ends, and turns around itself. */
    const onThread = (lane: typeof lanes[number], id: number, u: number, time: number): Vec3 => {
        const e = mix(0.16, 1, smooth(0, 0.24, u) * smooth(1, 0.76, u)), turn = 6.2832 * weave * u - 0.5 * weave * (time - at), c = (2 * lane.c - 1) + 0.16 * (rnd(seed, id, 1) - 0.5), d = 0.34 * (2 * rnd(seed, id, 2) - 1), wave = 0.09 * Math.sin(u * 9 + 6.28 * rnd(seed, id, 3) - (time - at) * (1.6 + rnd(seed, id, 4))), w = 0.5 * width * amountOf(lane.w, time) * e
        return lane.way.spot(u, w * (c * Math.cos(turn) - d * Math.sin(turn) + wave), w * (c * Math.sin(turn) + d * Math.cos(turn) + 0.7 * wave))
    }
    const over = (time: number) => !(time >= at) || time > until + takes + 0.8
    const threads = grainsOf(Math.max(1, lanes.length * pieces), (time, g) => {
        let i = 0
        const none = over(time)
        lanes.forEach((lane, id) => {
            // Each thread has a head and a tail of its own, so the front is no wall.
            const late = waits(lane.w) + (ways > 24 ? 0 : 0.10 * takes * rnd(seed, id, 5)), thick = rnd(seed, id, 9) ** 3, head = gone(time - at - late), tail = time > until ? gone(time - until - late) : 0, color = colorAt(lane.c)
            for (let k = 0; k < pieces; k++, i++) {
                const a = Math.max(tail, k / pieces), b = Math.min(head, (k + 1) / pieces)
                if (none || b - a < 1e-5 || amountOf(lane.w, time) === 0) continue
                const m = 0.5 * (a + b), run = m * (2.2 + rnd(seed, id, 6)) - (time - at) / takes * (1.6 + 0.8 * rnd(seed, id, 7)) + rnd(seed, id, 8), pulse = (0.5 + 0.5 * Math.cos(6.2832 * run)) ** 8
                const front = head < 1 ? Math.exp(-(head - m) * 12) : 0, back = time > until ? smooth(0, 0.18, m - tail) : 1
                put(g, i, onThread(lane, id, b, time), onThread(lane, id, a, time), color, strength * back * (0.42 + 0.5 * thick + 1.6 * pulse + 2.8 * front) * mix(0.45, 1, thin) * lane.fine, (0.6 + 0.9 * thick) * mix(0.75, 1, thin) * lane.fine)
            }
        })
    }, { pixels: true, cover: 0.85 })
    const points = grainsOf(drops + heads * (1 + splash), (time, g) => {
        let i = 0
        const none = over(time)
        for (let k = 0; k < drops; k++, i++) {
            const id = k % Math.max(1, lanes.length), lane = lanes[id]
            if (none || !lane) continue
            const own = own_ * (0.7 + 0.5 * rnd(seed, k, 11)), starts = at + waits(lane.w), turn = Math.floor((time - starts) / own - rnd(seed, k, 12)), born = starts + (Math.max(0, turn) + (turn < 0 ? 0 : rnd(seed, k, 12))) * own, age = time - born
            // The first ones leave with the head.
            if (age < 0 || turn < 0 && rnd(seed, k, 13) > 0.35 || born > until || age > own || amountOf(lane.w, time) === 0) continue
            const x = age / own, u = x * (1.35 - 0.35 * x), back = Math.max(0, (age - own_ * 0.035) / own), v = back * (1.35 - 0.35 * back), big = rnd(seed, k, 14) ** 4
            put(g, i, onThread(lane, id, u, time), onThread(lane, id, v, time), colorAt(lane.c), strength * smooth(0, 0.05, x) * smooth(1, 0.95, x) * (2.6 + 3.2 * big) * lane.fine, (1.1 + 1.9 * big) * mix(0.7, 1, thin) * lane.fine)
        }
        all.forEach((way, w) => {
            const u = gone(time - at - waits(w)), share = Math.sqrt(Math.min(1, amountOf(w, time))), color = colorAt(0.5 + 0.2 * (rnd(seed, w, 16) - 0.5)), hot: Vec3 = [0.5 + 0.5 * color[0], 0.46 + 0.5 * color[1], 0.40 + 0.5 * color[2]], since = time - at - waits(w) - own_
            if (!none && share > 0) {
                const flash = since > 0 ? Math.exp(-since * 5) : smooth(0, 0.15, (time - at - waits(w)) / own_), p = way.spot(u, 0, 0)
                put(g, i, p, since > 0 ? p : way.spot(Math.max(0, u - 0.07), 0, 0), hot, strength * 6 * flash * share, (since > 0 ? 4 + 8 * flash : 4.2) * mix(0.35, 1, share / Math.sqrt(Math.min(heads, 30))))
            }
            i++
            // Where it arrives, some of it flies off.
            for (let k = 0; k < splash; k++, i++) {
                const id = w * 131 + k, s = since - 0.12 * rnd(seed, id, 17), life = 0.35 + 0.5 * rnd(seed, id, 18)
                if (none || !(s > 0) || s > life || share === 0) continue
                const z = 2 * rnd(seed, id, 19) - 1, turn = 6.2832 * rnd(seed, id, 20), q = Math.sqrt(1 - z * z), v = (0.10 * long * share / Math.sqrt(Math.min(heads, 9))) * (0.3 + rnd(seed, id, 21)), fly = (x: number): Vec3 => add(way.spot(1, 0, 0), [q * Math.cos(turn), 0.6 * q * Math.sin(turn), z], v * (1 - Math.exp(-4 * x)))
                put(g, i, fly(s), fly(Math.max(0, s - 0.02)), color, strength * 3.5 * (1 - s / life) ** 1.5, 1 + 0.9 * rnd(seed, id, 22))
            }
        })
    }, { pixels: true, cover: 0.6, taper: 0.85 })
    // A soft light around all of it, and lamps along it that light what it goes by.
    const few = Math.min(heads, 6), steps = Math.max(2, Math.round(14 / few)), glow = grainsOf(few * steps, (time, g) => {
        if (!(time >= at) || time > until + takes) return
        Array.from({ length: few }, (_, w) => {
            const of = Math.floor((w + 0.5) * heads / few), way = all[of]!, head = gone(time - at - waits(of)), tail = time > until ? gone(time - until) : 0, share = amountOf(of, time), color = colorAt(0.5)
            for (let k = 0; k < steps; k++) {
                const a = Math.max(tail, k / steps), b = Math.min(head, (k + 1) / steps)
                if (b - a > 1e-4) put(g, w * steps + k, way.spot(b, 0, 0), way.spot(a, 0, 0), color, strength * Math.min(1, share) * Math.min(1, (b - a) * steps), Math.max(0.26 * width * Math.sqrt(share), 4 * scale))
            }
        })
    }, { strength: 0.11 })
    // Around many ways, the soft light of some of them would be a stain.
    const lamps: Record<string, ShaderPointsOptions> = flat || lit === 0 ? {} : { lamps: { at: glow.at, color: glow.color!, size: glow.size!, strength: 0.5 * lit, reach: 0.4 * long, shown: false } }
    return definePart(airOf({ name: 'stream', kind: 'air', glsl: '', points: { ...lamps, ...(heads > few ? {} : { glow }), threads, drops: points } }, (size) => make(options, size)))
}
