/** Small things that fly: sparks, embers, spray, crumbs, snow, and dust that hangs in the light. */
import { definePart, type ShaderPart } from '../stage'
import { airOf, clamp, grainsOf, inSpace, isFlat, lightsOf, mix, placeOf, placesIn, put, rnd, smooth, type Place } from './grains'
import { known, oneOf, within, type Vec3 } from './options'

export interface FlyingDropsOptions {
    /** What flies. 'sparks' and 'spray' fly off in a blow, 'crumbs' fall, 'embers' rise, 'snow' falls and 'motes' hang, all over a place. Defaults to 'embers'. */
    kind?: 'embers' | 'sparks' | 'spray' | 'crumbs' | 'snow' | 'motes'
    /** Where they come from: a point, points, or a function of one of them and the time that it leaves. For snow and motes, the middle of the place that they fill. Defaults to 0, 0, 0. */
    from?: Place | readonly Place[] | ((index: number, time: number) => Place)
    /** How wide the place is around each point, as a half of its sides. */
    wide?: number | Place
    /** When they start, in seconds of the film. A list is many blows. Defaults to 0. */
    at?: number | readonly number[]
    /** When the last one leaves. Defaults to a blow for sparks and spray, to 1 s for crumbs, and to never for the other ones. */
    until?: number
    /** How many there are. Defaults to the kind. */
    count?: number
    /** How large they are, as a factor. 1 is 2 to 4 pixels of the stage at the distance that is sharp. */
    size?: number
    /** Their color, or colors. Defaults to the kind. */
    color?: string | readonly string[]
    /** How bright they are, as a factor. Defaults to 1. */
    strength?: number
    /** How far they fly, in units of the scene. Defaults to 0.5, and to 260 over the stage. */
    reach?: number
    /** How many seconds one of them lives, or takes through the place. Defaults to the kind. */
    life?: number
    /** Which way a blow goes. Defaults to up. */
    way?: Place
    /** The wind, in units of the scene in a second. */
    wind?: Place
    /** The height of a floor. Sparks, spray and crumbs jump on it, and lie. Defaults to none. */
    floor?: number
    /** The time of the things in the air, for snow that stands still: `(t) => Math.min(t, 4)`. */
    clock?: (time: number) => number
    /** Another scatter. */
    seed?: number
}

const NAMES: readonly (keyof FlyingDropsOptions)[] = ['kind', 'from', 'wide', 'at', 'until', 'count', 'size', 'color', 'strength', 'reach', 'life', 'way', 'wind', 'floor', 'clock', 'seed']
/** What each kind is: how many, how large, its colors and light, how much it hides, its life, the streak in seconds, the speed, the weight, and how wide the cone of a blow is. */
const KINDS = {
    embers: { count: 120, size: 2.1, color: ['#ffb457', '#ff8a2b', '#ff5a14'], light: 5, cover: 0.5, life: 2.6, streak: 1 / 50, speed: 0.9, weight: 0, cone: 0.5, loose: 0.04 },
    sparks: { count: 190, size: 1.45, color: ['#ffe9b8', '#ffb648', '#ff8f24'], light: 7, cover: 0.7, life: 1.1, streak: 1 / 15, speed: 2.4, weight: 2.6, cone: 1.25, loose: 0.01 },
    spray: { count: 420, size: 1.7, color: ['#eef5fa', '#cfe0ea', '#ffffff'], light: 1.05, cover: 0.75, life: 0.9, streak: 1 / 48, speed: 1.9, weight: 4.6, cone: 0.75, loose: 0.02 },
    crumbs: { count: 120, size: 2.6, color: ['#cfc8ba', '#b4ab9b', '#8f8678'], light: 0.8, cover: 1, life: 1.3, streak: 1 / 60, speed: 0.55, weight: 4.5, cone: 1.4, loose: 0.02 },
    snow: { count: 1100, size: 2.9, color: ['#f6f9ff', '#e6eef9'], light: 0.98, cover: 0.8, life: 8, streak: 1 / 60, speed: 0, weight: 0, cone: 0, loose: 1 },
    motes: { count: 260, size: 1.5, color: ['#fff1d6', '#ffe2b8'], light: 1.1, cover: 0.4, life: 30, streak: 1 / 60, speed: 0, weight: 0, cone: 0, loose: 1 },
} as const

/**
 * Small things that fly, as points with depth: `flyingDrops({ kind: 'sparks', from: [0, 0, 0.1], at: 2 })`. They are a function of the
 * time alone, they are hidden by the things of the picture, and a fast one is a streak.
 */
export function flyingDrops(options: FlyingDropsOptions = {}): ShaderPart {
    known('flyingDrops', options, NAMES)
    const kind = oneOf('flyingDrops', 'kind', options.kind ?? 'embers', ['embers', 'sparks', 'spray', 'crumbs', 'snow', 'motes']), K = KINDS[kind], fills = kind === 'snow' || kind === 'motes', blow = kind === 'sparks' || kind === 'spray'
    const { from = [0, 0, 0] as Vec3, seed = 1 } = options, first = typeof from === 'function' ? from(0, 0) : from, flat = isFlat(first) || Array.isArray(first) && isFlat(first[0]), unit = flat ? 520 : 1
    const number = (key: 'count' | 'size' | 'strength' | 'reach' | 'life', value: number, low: number, high: number) => within('flyingDrops', key, options[key] ?? value, low, high)
    const size = number('size', 1, 0.05, 50) * K.size, light = number('strength', 1, 0, 100) * K.light, reach = number('reach', 0.5 * unit, 1e-6, 1e6), life = number('life', K.life, 0.05, 1000)
    const each = number('count', K.count, 1, 200_000), colors = lightsOf('flyingDrops', 'color', options.color ?? K.color), wind = placeOf('flyingDrops', 'wind', options.wind ?? [0, 0, 0]), up = placeOf('flyingDrops', 'way', options.way ?? [0, 0, 1])
    const wide: Vec3 = options.wide === undefined ? (fills ? (flat ? [1000, 300, 600] : [2.4, 2.4, 1.6]) : [0, 0, 0]) : typeof options.wide === 'number' ? [options.wide, options.wide, options.wide] : placeOf('flyingDrops', 'wide', options.wide).map(Math.abs) as unknown as Vec3
    if (!Number.isInteger(each)) throw new Error(`flyingDrops: count is ${each}. Give a whole number, such as ${K.count}`)
    const times = (Array.isArray(options.at) ? options.at : [options.at ?? 0]) as readonly number[]
    if (times.length === 0) throw new Error('flyingDrops: at is an empty list. Give at least one time')
    for (const at of times) within('flyingDrops', 'at', at, -1e6, 1e6)
    const until = options.until === undefined ? (blow ? -1 : kind === 'crumbs' ? 1 + times[0]! : Infinity) : within('flyingDrops', 'until', options.until, times[0]!, Infinity), floor = options.floor === undefined ? -Infinity : within('flyingDrops', 'floor', options.floor, -1e6, 1e6)
    const places = typeof from === 'function' ? null : placesIn('flyingDrops', 'from', from), start = (i: number, time: number): Vec3 => { const p = places ? places[Math.floor(rnd(seed, i, 20) * places.length)]! : placeOf('flyingDrops', 'from', inSpace((from as (index: number, time: number) => Place)(i, time))); return [0, 1, 2].map((c) => p[c]! + wide[c]! * (2 * rnd(seed, i, 21 + c) - 1)) as unknown as Vec3 }
    const n = Math.hypot(...up)
    if (!(n > 0)) throw new Error('flyingDrops: way is 0, 0, 0. Give a way, such as [0, 0, 1]')
    const w = up.map((v) => v / n) as unknown as Vec3, side: Vec3 = Math.abs(w[2]) < 0.9 ? [w[1], -w[0], 0] : [0, w[2], -w[1]], l = Math.hypot(...side), a = side.map((v) => v / l) as unknown as Vec3, b: Vec3 = [w[1] * a[2] - w[2] * a[1], w[2] * a[0] - w[0] * a[2], w[0] * a[1] - w[1] * a[0]]
    const speed = K.speed * reach / life, weight = K.weight * reach / (life * life), drag = 1.7 / life, count = each * (blow ? times.length : 1)
    /** Where one is that left from a place some seconds ago. */
    const flown = (i: number, p: Vec3, age: number): Vec3 => {
        const turn = 6.2832 * rnd(seed, i, 3), off = K.cone * Math.sqrt(rnd(seed, i, 4)), v = speed * (kind === 'embers' ? 0.5 + 0.8 * rnd(seed, i, 5) : 0.2 + 1.1 * rnd(seed, i, 5) ** 1.6), run = kind === 'embers' ? age : (1 - Math.exp(-drag * age)) / drag, s = Math.sin(off), c = Math.cos(off)
        const go = [0, 1, 2].map((k) => v * (w[k]! * c + (a[k]! * Math.cos(turn) + b[k]! * Math.sin(turn)) * s)), sway = kind === 'embers' ? 0.10 * reach * smooth(0, 1.2, age) : 0
        const x = p[0] + go[0]! * run + wind[0] * age + sway * Math.sin(age * 2.3 + i), y = p[1] + go[1]! * run + wind[1] * age + sway * Math.cos(age * 1.9 + 2 * i)
        if (weight === 0) return [x, y, p[2] + go[2]! * run + wind[2] * age + 0.4 * sway * Math.sin(age * 4.1 + i)]
        // With a floor, it jumps one time, and lies.
        const vz = go[2]! + wind[2], fall = vz * age - 0.5 * weight * age * age
        if (p[2] + fall > floor || p[2] <= floor - 1e-9) return [x, y, p[2] + fall]
        const hits = (vz + Math.sqrt(vz * vz + 2 * weight * (p[2] - floor))) / weight, jump = 0.32 * (weight * hits - vz), late = age - hits, rest = Math.min(age, hits + 2 * jump / weight), slow = (1 - Math.exp(-drag * rest)) / drag
        return [p[0] + go[0]! * slow + wind[0] * rest, p[1] + go[1]! * slow + wind[1] * rest, floor + Math.max(0, jump * late - 0.5 * weight * late * late)]
    }
    const points = grainsOf(count, (real, g) => {
        const time = options.clock ? options.clock(real) : real
        if (!Number.isFinite(time)) throw new Error(`flyingDrops: clock gives ${String(time)} at ${real.toFixed(2)} s. Give seconds`)
        for (let i = 0; i < count; i++) {
            const big = 0.5 + 1.1 * rnd(seed, i, 6) ** 3, color = colors[Math.floor(rnd(seed, i, 7) * colors.length)]!
            if (fills) {
                const t0 = times[0]!, mid = places ? places[Math.floor(rnd(seed, i, 20) * places.length)]! : start(i, 0), on = smooth(t0 - 0.01, t0, time) * (until === Infinity ? 1 : 1 - smooth(until, until + 1.5, time))
                const where = (t: number): Vec3 => {
                    const down = kind === 'snow' ? 2 * wide[2] / life * (0.7 + 0.6 * rnd(seed, i, 8)) : 0, sway = (kind === 'snow' ? 0.04 : 0.03) * wide[0], f = kind === 'snow' ? 0.9 : 0.25, hung = rnd(seed, i, 10) * 6.28
                    return [0, 1, 2].map((c) => { const all = 2 * wide[c]!, v = rnd(seed, i, 21 + c) * all + (wind[c]! * (0.7 + 0.6 * rnd(seed, i, 9)) - (c === 2 ? down : 0)) * t; return mid[c]! - wide[c]! + (((v % all) + all) % all || 0) + (c < 2 ? sway : 0.4 * sway) * Math.sin(t * f * (0.6 + rnd(seed, i, 11 + c)) + hung * (c + 1)) }) as unknown as Vec3
                }
                const at = where(time), tail = where(time - K.streak), jumps = Math.hypot(at[0] - tail[0], at[1] - tail[1], at[2] - tail[2]) > 0.3 * Math.max(...wide)
                // At the edge of the place one is not seen, because it comes in at the other side.
                const edge = [0, 1, 2].reduce((v, c) => (wide[c]! > 0 ? v * smooth(1.02, 0.86, Math.abs(at[c]! - mid[c]!) / wide[c]!) : v), 1), glint = kind === 'motes' ? 0.25 + 0.75 * Math.sin(time * (0.5 + 0.9 * rnd(seed, i, 12)) + 6.28 * rnd(seed, i, 13)) ** 2 : 1
                put(g, i, at, jumps ? at : tail, color, on * edge * glint * light, size * big * mix(0.6, 1, edge))
                continue
            }
            let born: number, own = life * (0.45 + 0.55 * rnd(seed, i, 1)), who = i
            if (blow && until < 0) born = times[Math.floor(i / each)]! + 0.03 * rnd(seed, i, 2)
            else if (kind === 'crumbs' || blow) born = mix(times[0]!, until, rnd(seed, i, 2))
            else {
                // One ember after the other, from the same place in the list.
                own = life * (0.6 + 0.7 * rnd(seed, i, 1))
                const turn = Math.floor((time - times[0]!) / own - rnd(seed, i, 2))
                born = times[0]! + (turn + rnd(seed, i, 2)) * own
                if (turn < 0 || born > until) born = Infinity
                who = i + turn * 977
            }
            const age = time - born, lies = kind === 'crumbs' && floor > -Infinity ? own + 4 : own
            if (!(age >= 0) || age > lies) continue
            const p = start(who, born), at = flown(who, p, age), tail = flown(who, p, Math.max(0, age - K.streak)), gone = age / lies
            const bright = K.cover >= 0.7 ? 1 - smooth(0.8, 1, gone) : kind === 'embers' ? clamp(age * 8) * (1 - gone) ** 1.1 * (0.55 + 0.75 * rnd(seed, who, 14)) * (0.75 + 0.25 * Math.sin(age * 17 + i)) : (1 - gone) ** 1.4 * (0.5 + 0.8 * rnd(seed, i, 14))
            put(g, i, at, tail, color, bright * light, size * big * (kind === 'embers' ? mix(1, 0.6, gone) : 1))
        }
    }, { pixels: true, cover: K.cover, taper: kind === 'sparks' ? 0.8 : 0 })
    return definePart(airOf('flyingDrops', { drops: points }))
}
