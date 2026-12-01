/** What the parts of many small things share: their places, which are functions of the time alone, and their points. */
import { hash, linearColor, type ShaderPart, type ShaderPointsOptions } from '../stage'
import { colorOf, isVec, type Vec3 } from './options'

/** A place of the scene, [x, y, z], or a place of the stage in pixels, [x, y], for a picture over the stage. */
export type Place = Vec3 | readonly [number, number]

/** The many of one time. A size of 0 is one that is not there. */
export interface Grains { readonly at: Float32Array; readonly tail: Float32Array; readonly light: Float32Array; readonly size: Float32Array }

/** A random number from 0 to 1 of thing `i`. */
export const rnd = (seed: number, i: number, k: number): number => hash(i + 0.5, seed * 101 + k)
export const mix = (a: number, b: number, u: number): number => a + (b - a) * u
export const clamp = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)
export const smooth = (a: number, b: number, v: number): number => { const u = clamp((v - a) / (b - a)); return u * u * (3 - 2 * u) }
export const isFlat = (value: unknown): value is readonly [number, number] => Array.isArray(value) && value.length === 2 && value.every((v) => typeof v === 'number' && Number.isFinite(v))
export const isPlace = (value: unknown): value is Place => isVec(value) || isFlat(value)
/** A place of the stage is in the plane y = 0 of the picture over it, where z goes up. */
export const inSpace = (place: Place): Vec3 => (place.length === 2 ? [place[0], 0, -place[1]] : place)

export const said = (value: unknown): string => (typeof value === 'function' ? 'a function' : JSON.stringify(value)?.slice(0, 80) ?? String(value))
/** A time of the film. */
export function seconds(part: string, key: string, value: unknown, least = -Infinity): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${part}: ${key} is ${typeof value === 'number' ? String(value) : said(value)}. Give a time of the film in seconds, such as 2`)
    if (value < least) throw new Error(`${part}: ${key} is ${value}, which is before ${Number(least.toPrecision(6))}. Give a time that is not before it`)
    return value
}
/** One place. */
export function placeOf(part: string, key: string, value: unknown): Vec3 {
    if (!isVec(value) && !isFlat(value)) throw new Error(`${part}: ${key} is ${said(value)}. Give a point [x, y, z], or [x, y] in pixels of the stage for overlay`)
    return inSpace(value)
}
/** A place, or a list of places. */
export function placesIn(part: string, key: string, value: unknown): Vec3[] {
    const list: readonly unknown[] = isVec(value) || isFlat(value) || !Array.isArray(value) ? [value] : value
    if (list.length === 0) throw new Error(`${part}: ${key} is an empty list. Give at least one point`)
    return list.map((one, i) => placeOf(part, list.length > 1 ? `point ${i} of ${key}` : key, one))
}

/** A color, or a list of colors, as light. */
export function lightsOf(part: string, key: string, value: unknown): Vec3[] {
    const list: readonly unknown[] = Array.isArray(value) ? value : [value]
    if (list.length === 0) throw new Error(`${part}: ${key} is an empty list. Give at least one color, such as ['#ffb04a']`)
    return list.map((one) => { colorOf(part, key, one); try { return linearColor(one as string) } catch { throw new Error(`${part}: ${key} has ${JSON.stringify(one)}, which is no color. Give one such as '#ffb04a'`) } })
}

/** Points that are made at once for a time. */
export function grainsOf(count: number, fill: (time: number, grains: Grains) => void, more: Omit<ShaderPointsOptions, 'at' | 'tail' | 'color' | 'size'>): ShaderPointsOptions {
    let last: { time: number; grains: Grains } | null = null, none: Grains | null = null
    const now = (time: number): Grains => {
        if (last?.time === time) return last.grains
        const grains = { at: new Float32Array(count * 3), tail: new Float32Array(count * 3), light: new Float32Array(count * 3), size: new Float32Array(count) }
        fill(time, grains)
        // Where nothing is there, it is the same nothing at each time, so a still picture is drawn one time.
        const some = grains.size.some((size) => size > 0), zeros = grains.light
        if (!some) none ??= { at: zeros.fill(0), tail: zeros, light: zeros, size: grains.size }
        last = { time, grains: some ? grains : none! }
        return last.grains
    }
    return { at: (t) => now(t).at, tail: (t) => now(t).tail, color: (t) => now(t).light, size: (t) => now(t).size, ...more }
}
/** Write one of the many. */
export function put(g: Grains, i: number, at: Vec3, tail: Vec3, light: Vec3, strength: number, size: number): void {
    g.at.set(at, i * 3)
    g.tail.set(tail, i * 3)
    for (let c = 0; c < 3; c++) g.light[i * 3 + c] = light[c]! * strength
    g.size[i] = strength > 0 ? size : 0
}
/** How wide and how high the stage is. */
export type Size = readonly [width: number, height: number]
/** How a part makes itself in pixels of the stage, for overlay. */
const STAGE = Symbol('on the stage')
/** Air, and how it is made over the stage. */
export const airOf = (part: ShaderPart, onStage: (size: Size) => ShaderPart): ShaderPart => ({ ...part, [STAGE]: { part, onStage } }) as ShaderPart
/** Half of the sides of a place: a number, all three, or two: x and y in a scene, and the two of the stage. */
export function halvesOf(part: string, value: unknown, flat: boolean): Vec3 {
    if (typeof value === 'number' && value >= 0 && Number.isFinite(value)) return [value, value, value]
    if (!isPlace(value)) throw new Error(`${part}: wide is ${said(value)}. Give half of a side, or half of each side, such as [0.2, 0.1, 0]`)
    return (value.length === 2 && !flat ? [value[0], value[1], 0] : inSpace(value)).map(Math.abs) as unknown as Vec3
}
/** One color. */
export function lightIn(part: string, key: string, value: unknown): Vec3 {
    const list = lightsOf(part, key, value)
    if (list.length > 1) throw new Error(`${part}: ${key} has ${list.length} colors, and it has one. Give one, such as '#ffdca8'`)
    return list[0]!
}
/** The times of a blow: one, or a list. */
export function atTimes(part: string, value: unknown): number[] {
    const list: readonly unknown[] = Array.isArray(value) ? value : [value]
    if (list.length === 0) throw new Error(`${part}: at is an empty list. Give at least one time`)
    const times = list.map((one) => seconds(part, 'at', one))
    if (Array.isArray(value) && times.some((time) => time < 0)) throw new Error(`${part}: at is ${said(value)}. Give times of the film that are not under 0, such as at: [1, 2.5]${times.length === 3 ? `. A place is from: ${said(value)}` : ''}`)
    return times
}
/** Each place with its time: as many of both, one time for all places, or many times at one place. */
export function pairsOf(part: string, places: readonly Vec3[], times: readonly number[]): { at: Vec3; time: number }[] {
    if (places.length !== times.length && places.length !== 1 && times.length !== 1) throw new Error(`${part}: from has ${places.length} points, and at has ${times.length} times. Give one time for each point, or one time, or one point${times.length === 3 ? `. A place is from: ${said(times)}` : ''}`)
    if (places.length === 1) for (let i = 1; i < times.length; i++) if (!(times[i]! > times[i - 1]!)) throw new Error(`${part}: at is ${said(times)}. Give times of the film that rise, such as at: [1, 2.5]${times.length === 3 ? `. A place is from: ${said(times)}` : ''}`)
    return Array.from({ length: Math.max(places.length, times.length) }, (_, i) => ({ at: places[i % places.length]!, time: times[i % times.length]! }))
}
/** A number, or a function of the time that gives one, now. */
export const now_ = (value: number | ((time: number) => number), time: number): number => (typeof value === 'function' ? value(time) : value)
/** The same part over the stage. A part of a film, and one with points that a film gave it, stays as it is. */
export function onStage(part: ShaderPart, size: Size): ShaderPart {
    const made = (part as { [STAGE]?: { part: ShaderPart; onStage: (size: Size) => ShaderPart } })[STAGE]
    if (!made || (['points', 'uniforms', 'glsl'] as const).some((key) => part[key] !== made.part[key])) return part
    const { glsl, points, uniforms } = made.onStage(size)
    return { ...part, glsl, ...(points ? { points } : {}), ...(uniforms ? { uniforms } : {}) }
}
