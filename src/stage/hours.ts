/**
 * The light of a film over its time: hours with their times, and one function that all who need light ask. A world, the parts in
 * it, the table of a tabletop and the GLSL of a film then have the same light at the same time.
 */
import { css, mixColor, parseColor } from './color'
import { smoother, type Ease } from './ease'
import { secondsOf, type Moment } from './springs'

type Vec3 = readonly [number, number, number]
/** The light of one hour. A light is red, green and blue with no upper end. */
export interface HourLight {
    /** The way to the sun, or to the moon. */
    toSun: Vec3
    /** The light of the sun. */
    sun: Vec3
    /** The light of the sky above. */
    sky: Vec3
    /** The light of the sky at the horizon, which is also the color of the haze. */
    low: Vec3
    /** How thick the haze is, from 0, where the air is clear, to 3. */
    fog: number
    /** How much light the film takes, as a factor. A dark hour has more. */
    exposure: number
    /** How much the lamps and the windows are lit, from 0 to 1. */
    lamps: number
}

/** The same hours for all films: nothing can write into them. */
function frozen<T extends Record<string, object>>(hours: T): T {
    for (const hour of Object.values(hours)) { for (const value of Object.values(hour)) Object.freeze(value); Object.freeze(hour) }
    return Object.freeze(hours)
}
const DAY: HourLight = { toSun: [-0.52, -0.46, 0.72], sun: [2.15, 2.02, 1.80], sky: [0.40, 0.53, 0.78], low: [0.56, 0.63, 0.73], fog: 0.35, exposure: 1, lamps: 0 }
/** The hours of the library. */
export const HOURS = frozen({
    night: { toSun: [0.55, 0.45, 0.60], sun: [0.050, 0.068, 0.110], sky: [0.016, 0.028, 0.066], low: [0.040, 0.060, 0.112], fog: 0.6, exposure: 1.25, lamps: 1 },
    dawn: { toSun: [0.86, 0.36, 0.20], sun: [1.15, 0.62, 0.36], sky: [0.16, 0.22, 0.38], low: [0.62, 0.42, 0.36], fog: 1, exposure: 1.08, lamps: 0.55 },
    day: DAY,
    overcast: { ...DAY, sun: [0.14, 0.14, 0.145], sky: [0.62, 0.66, 0.72], low: [0.58, 0.61, 0.65], fog: 1 },
    gold: { toSun: [-0.84, 0.30, 0.30], sun: [2.60, 1.45, 0.62], sky: [0.20, 0.30, 0.48], low: [0.80, 0.58, 0.38], fog: 0.8, exposure: 1, lamps: 0.2 },
    dusk: { toSun: [-0.90, 0.36, 0.12], sun: [0.20, 0.115, 0.090], sky: [0.075, 0.115, 0.255], low: [0.30, 0.21, 0.26], fog: 0.8, exposure: 1.18, lamps: 0.85 },
} as const satisfies Record<string, HourLight>)
export type HourName = keyof typeof HOURS

/** What an hour can have: a number, some numbers, or a color. */
export type HourValue = number | readonly number[] | string
/** An hour of a film: one of the library by its name, with what is other in it and with values of the film. What it leaves out is that of the hour before. */
export type Hour = HourName | { readonly hour?: HourName; readonly name?: string; readonly [key: string]: HourValue | undefined }
export interface HoursOptions {
    /** How long one hour goes over into the next one, in seconds. The time of an hour is the middle of that. For all hours, it is shorter where there is no room. For one hour, it has to fit. Defaults to 2.4. */
    seconds?: number
    /** How it goes over. Defaults to smoother. */
    ease?: Ease
}
/** The light at a time: which two hours it is between, and how far it is from the first one to the second one. */
export interface HourMix { readonly from: number; readonly to: number; readonly u: number }
export interface Hours<T = HourLight & Readonly<Record<string, HourValue>>> {
    (time: number): T
    /** Each value as a function of the time, for `uniforms` and for `exposure`. */
    readonly uniforms: { readonly [K in keyof T]: (time: number) => T[K] }
    /** The names of the hours, in their order. */
    readonly names: readonly string[]
    /** The hours, each with all of its values. */
    readonly states: readonly T[]
    /** Which hours a time is between. */
    mix(time: number): HourMix
}

const said = (value: unknown): string => (typeof value === 'function' ? 'a function' : typeof value === 'number' ? String(value) : JSON.stringify(value)?.slice(0, 70) ?? String(value))
const isList = (value: unknown): value is readonly number[] => Array.isArray(value) && value.length > 0 && value.every((v) => typeof v === 'number' && Number.isFinite(v))
const isLight = (v: unknown): boolean => isList(v) && v.length === 3 && v.every((x) => x >= 0), from = (low: number, high: number) => (v: unknown): boolean => typeof v === 'number' && v >= low && v <= high
/** What each value of the library can be, and one that is right. */
const RULES: Readonly<Record<string, readonly [is: (value: unknown) => boolean, say: string]>> = {
    toSun: [(v) => isList(v) && v.length === 3 && Math.hypot(...v) > 0, 'the way to the sun, such as [-0.5, -0.4, 0.7]'],
    sun: [isLight, 'the light of the sun as three numbers from 0, such as [2.1, 2, 1.8]'], sky: [isLight, 'the light of the sky as three numbers from 0, such as [0.4, 0.53, 0.78]'], low: [isLight, 'the light at the horizon as three numbers from 0, such as [0.56, 0.63, 0.73]'],
    fog: [from(0, 3), 'a number from 0 to 3, such as 0.35'], exposure: [from(0.01, 100), 'a factor from 0.01 to 100, such as 1.2'], lamps: [from(0, 1), 'a number from 0 to 1, such as 0.4'],
}
const unit = (v: readonly number[]): number[] => { const n = Math.hypot(...v); return v.map((x) => x / n) }
type Whole = Record<string, HourValue>

/** Check an hour, with all that it has from the one before. */
function whole(k: number, hour: Hour, before: Whole | null): Whole {
    const where = `hours: hour ${k}`, of = typeof hour === 'string' ? hour : hour?.hour
    if (typeof hour !== 'string' && (!hour || typeof hour !== 'object' || Array.isArray(hour))) throw new Error(`${where} is ${said(hour)}. Give a name, such as 'night', or a record, such as { hour: 'night', lamps: 0.4 }`)
    if (of !== undefined && !Object.hasOwn(HOURS, of)) throw new Error(`${where}: there is no hour ${said(of)}. The hours are ${Object.keys(HOURS).map((one) => `'${one}'`).join(', ')}. One of your own is a record, such as { hour: 'day', name: 'noon', exposure: 0.9 }`)
    const { hour: _, name: __, ...own } = typeof hour === 'string' ? ({} as Record<string, HourValue>) : hour, next: Whole = { ...before, ...(of ? HOURS[of] : {}), ...(own as Whole) }
    for (const key of ['seconds', 'ease']) if (key in own) throw new Error(`${where} has ${key} in its record. Give it beside the hour: [${k === 0 ? 0 : 10}, { hour: 'gold' }, { ${key}${key === 'ease' ? '' : ': 4'} }]`)
    for (const [key, value] of Object.entries(next)) {
        const rule = RULES[key]
        if (rule && !rule[0](value)) throw new Error(`${where}: ${key} is ${said(value)}. Give ${rule[1]}`)
        if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(key)) throw new Error(`${where}: ${said(key)} is no name for a value. Give one with letters and digits`)
        if (typeof value === 'string') try { parseColor(value) } catch { throw new Error(`${where}: ${key} is ${said(value)}, which is no color. Give a number, some numbers, or a color such as '#d9a441'`) }
        else if (!isList(value) && !(typeof value === 'number' && Number.isFinite(value))) throw new Error(`${where}: ${key} is ${said(value)}. Give a number, some numbers, or a color such as '#d9a441'`)
        const old = before?.[key], kind = (v: HourValue) => (typeof v === 'number' ? 'a number' : typeof v === 'string' ? 'a color' : `${v.length} numbers`)
        if (before && old === undefined) throw new Error(`${where} has ${key}, and hour 0 does not. Give the first hour a ${key} too`)
        if (old !== undefined && kind(old) !== kind(value)) throw new Error(`${where}: ${key} is ${kind(value)}, and in the hour before it is ${kind(old)}. Give ${kind(old)}`)
        if (key === 'toSun') {
            const way = unit(value as readonly number[])
            next[key] = way
            if (before && Math.hypot(...way.map((v, i) => v + (old as readonly number[])[i]!)) < 0.3) throw new Error(`${where}: the sun goes from one side of the sky to the other one, and no way there is the short one. Put an hour between them`)
        }
    }
    for (const [key, value] of Object.entries(next)) if (isList(value)) next[key] = Object.freeze([...value])
    return Object.freeze(next)
}

/** One value between two. An ease can go past both, and no light is less than none. */
function between(key: string, a: HourValue, b: HourValue, u: number): HourValue {
    const least = !(key in RULES) || key === 'toSun' ? -Infinity : key === 'exposure' ? 0.01 : 0, most = key === 'lamps' ? 1 : key === 'fog' ? 3 : Infinity, held = (v: number) => Math.min(most, Math.max(least, v))
    if (typeof a === 'number') return held(a + ((b as number) - a) * u)
    if (typeof a === 'string') return css(mixColor(parseColor(a), parseColor(b as string), Math.min(1, Math.max(0, u))))
    const list = a.map((v, i) => held(v + ((b as readonly number[])[i]! - v) * u))
    return key === 'toSun' ? unit(list) : list
}

/**
 * The light of a film, hour by hour: `hours([[0, 'night'], [8, 'dawn'], [c.cue('the sun'), { hour: 'day', roof: '#c8b49a' }]])`. It is
 * a function of the time. Give it to `studio({ light })`, `stillWater({ light })`, `farWorld({ light })` and `tabletop({ light })`, and its
 * values to `uniforms` and `exposure` of a picture.
 */
export function hours(plan: readonly (readonly [at: Moment, hour: Hour, options?: HoursOptions])[], options: HoursOptions = {}): Hours {
    if (!Array.isArray(plan) || plan.length === 0 || !plan.every((one) => Array.isArray(one) && (one.length === 2 || one.length === 3))) throw new Error(`hours: the hours are ${said(plan)}. Give a list of times and hours, such as [[0, 'night'], [8, 'dawn'], [20, { hour: 'day', fog: 0 }]]`)
    const checked = (where: string, given: HoursOptions): HoursOptions => {
        if (!given || typeof given !== 'object') throw new Error(`${where}: the options are ${said(given)}. Give { seconds: 4 }, or { ease }`)
        for (const key of Object.keys(given)) if (key !== 'seconds' && key !== 'ease') throw new Error(`${where}: there is no option ${key}. The options are seconds and ease`)
        if (given.seconds !== undefined && !(given.seconds >= 0 && Number.isFinite(given.seconds))) throw new Error(`${where}: seconds is ${said(given.seconds)}. Give how long it goes over, such as 4, and 0 for a cut`)
        if (given.ease !== undefined && typeof given.ease !== 'function') throw new Error(`${where}: ease is ${said(given.ease)}. Give an ease, such as smoother`)
        return given
    }
    checked('hours', options)
    const times = plan.map(([at], k) => { const time = secondsOf(at); if (!Number.isFinite(time)) throw new Error(`hours: the time of hour ${k} is ${said(at)}. Give seconds of the film, or what the voice says, such as c.cue('a phrase')`); return time })
    const states: Whole[] = [], names: string[] = []
    plan.forEach(([, hour], k) => {
        if (k > 0 && times[k]! <= times[k - 1]!) throw new Error(`hours: hour ${k} is at ${times[k]!.toFixed(2)} s, and hour ${k - 1} is at ${times[k - 1]!.toFixed(2)} s. Give times that rise`)
        states.push(whole(k, hour, states[k - 1] ?? null))
        const name = typeof hour === 'string' ? hour : hour.name ?? hour.hour ?? names[k - 1] ?? `hour ${k}`
        if (typeof name !== 'string' || name === '') throw new Error(`hours: the name of hour ${k} is ${said(name)}. Give a text, such as 'snow'`)
        names.push(name)
    })
    // The second of two hours has the time that it takes to come. No hour begins to come before the one before it is there, and the first one is there at its time.
    const own = plan.map((one, k) => (one[2] === undefined ? {} : checked(`hours: hour ${k}`, one[2])))
    const room = (k: number, other: number): number => { const gap = Math.abs((times[k] ?? Infinity) - (times[other] ?? Infinity)), long = own[other]?.seconds; return !own[other] ? Infinity : Math.min(k, other) === 0 ? gap : long === undefined ? gap / 2 : Math.max(0, gap - long / 2) }
    const turns = times.map((at, k) => {
        const { ease = smoother, seconds = 2.4 } = { ...options, ...own[k] }, half = k === 0 ? 0 : own[k]!.seconds === undefined ? Math.min(seconds / 2, room(k, k - 1), room(k, k + 1)) : seconds / 2
        return { from: at - half, to: at + half, long: 2 * half, ease }
    })
    for (let k = 1; k < turns.length; k++) if (turns[k]!.from < turns[k - 1]!.to - 1e-9) throw new Error(`hours: hour ${k} begins to come at ${turns[k]!.from.toFixed(2)} s, and hour ${k - 1} is there at ${turns[k - 1]!.to.toFixed(2)} s. Give one of them less seconds`)
    const mix = (time: number): HourMix => {
        let k = 0
        while (k + 1 < turns.length && time >= turns[k + 1]!.from) k++
        const { from, to, long, ease } = turns[k]!
        return k === 0 || time >= to ? { from: k, to: k, u: 1 } : { from: k - 1, to: k, u: ease(Math.min(1, Math.max(0, (time - from) / long))) }
    }
    let last: { time: number; state: Whole } | null = null
    const at = (time: number): Whole => {
        if (last?.time === time) return last.state
        const { from, to, u } = mix(time), a = states[from]!, b = states[to]!
        last = { time, state: from === to ? a : Object.fromEntries(Object.keys(a).map((key) => [key, between(key, a[key]!, b[key]!, u)])) }
        return last.state
    }
    return Object.assign((time: number) => at(time), { uniforms: Object.fromEntries(Object.keys(states[0]!).map((key) => [key, (time: number) => at(time)[key]!])), names, states, mix }) as unknown as Hours
}
