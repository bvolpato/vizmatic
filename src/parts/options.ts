/** What the options of the parts share: checks with a message that says what to give. */
import type { HourLight, Hours, PartPlace, Value } from '../stage'

export type Vec3 = readonly [number, number, number]
/** A value, or a function of the time of the film in seconds. */
export type Moving<T> = T | ((time: number) => T)

const said = (value: unknown): string => (typeof value === 'function' ? 'a function' : typeof value === 'number' ? String(value) : JSON.stringify(value)?.slice(0, 80) ?? String(value))
export const isVec = (value: unknown): value is Vec3 => Array.isArray(value) && value.length === 3 && value.every((v) => typeof v === 'number' && Number.isFinite(v))

/** Stop at an option that a part does not have. */
export function known(part: string, options: object, keys: readonly string[]): void {
    if (!options || typeof options !== 'object' || Array.isArray(options)) throw new Error(`${part}: the options are ${said(options)}. Give an object with ${keys.slice(0, 3).join(', ')} or another one of them`)
    for (const key of Object.keys(options)) if (!keys.includes(key)) throw new Error(`${part}: there is no option ${key}. The options are ${keys.join(', ')}`)
}

/** A number in a range. */
export function within(part: string, key: string, value: unknown, low: number, high: number): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < low || value > high) throw new Error(`${part}: ${key} is ${said(value)}. Give a number from ${Number(low.toPrecision(4))} to ${Number(high.toPrecision(4))}`)
    return value
}

/** A number that can be a value of the timeline or a function of the time, now. */
export const now = (value: Moving<number> | Value, time: number): number => (typeof value === 'function' ? value(time) : typeof value === 'object' && value !== null ? value.value : value)
/** Can it be another number at another time? */
export const moves = (value: unknown): boolean => typeof value === 'function' || typeof value === 'object' && value !== null

/** A number in a range, or a function of the time that gives one. */
export function moving(part: string, key: string, value: Moving<number> | Value, low: number, high: number): Moving<number> {
    if (!moves(value)) return within(part, key, value, low, high)
    return (time) => within(part, `${key} at ${time.toFixed(2)} s`, now(value, time), low, high)
}

/** One word of a list. */
export function oneOf<T extends string>(part: string, key: string, value: unknown, list: readonly T[]): T {
    if (!list.includes(value as T)) throw new Error(`${part}: ${key} is ${said(value)}. Give ${list.map((one) => `'${one}'`).join(', ').replace(/, ([^,]*)$/, ' or $1')}`)
    return value as T
}

/** A color as a text. The stage says which colors there are. */
export function colorOf(part: string, key: string, value: unknown): string {
    if (typeof value !== 'string' || value.trim() === '') throw new Error(`${part}: ${key} is ${said(value)}. Give a color, such as '#c79a5e'`)
    return value
}

/** The places of a thing as a list: a point, a place, or a list of both. `single` is what messages call one that is not in a list. */
export function placesOf<P extends PartPlace>(part: string, value: unknown, keys: readonly string[], time: number, single = 'at'): P[] {
    const list: readonly unknown[] = isVec(value) || !Array.isArray(value) ? [value] : value
    if (list.length === 0) throw new Error(`${part}: at is an empty list at ${time.toFixed(2)} s. Give at least one place, with scale: 0 for one that is not there`)
    return list.map((one, i) => {
        const what = value === one || isVec(value) ? single : `place ${i}`
        if (isVec(one)) return { at: one } as unknown as P
        if (!one || typeof one !== 'object' || Array.isArray(one) || !isVec((one as PartPlace).at)) throw new Error(`${part}: ${what} is ${said(one)}. Give a point [x, y, z], a place { at: [0, 0, 0], turn: 0.4 }, or a list of them`)
        for (const key of Object.keys(one)) if (!keys.includes(key)) throw new Error(`${part}: ${what} has no ${key}. A place has ${keys.join(', ')}`)
        for (const key of ['turn', 'lean', 'roll', 'scale'] as const) { const number = (one as PartPlace)[key]; if (number !== undefined && !(typeof number === 'number' && Number.isFinite(number) && (key !== 'scale' || number >= 0))) throw new Error(`${part}: ${key} of ${what} is ${said(number)}. Give ${key === 'scale' ? 'a factor that is not under 0, such as 1' : 'an angle in radians, such as 0.4'}`) }
        return one as P
    })
}

/** A value for the GLSL, which has a point. */
export const glsl = (value: number): string => { const text = String(value); return /[.e]/.test(text) ? text : `${text}.0` }

const LIGHT_KEYS: readonly (keyof HourLight)[] = ['toSun', 'sun', 'sky', 'low', 'fog', 'exposure', 'lamps']
/** Hours with all that a world asks for, or null for a light by its name. */
export function hoursOf(part: string, value: unknown): Hours | null {
    const given = value as Hours | undefined
    if (typeof given !== 'function' || typeof given.mix !== 'function' || !given.uniforms) return null
    for (const key of LIGHT_KEYS) if (!(key in given.uniforms)) throw new Error(`${part}: light is hours with no ${key}. Begin them with one of the library, such as hours([[0, { hour: 'day', ... }]])`)
    return given
}
/** A light of the hours with less of its color, and as strong as `by` says. */
export const pale = (light: Vec3, by: number, color = 0.5): Vec3 => { const l = 0.2126 * light[0] + 0.7152 * light[1] + 0.0722 * light[2]; return light.map((v) => (l + (v - l) * color) * by) as unknown as Vec3 }
/** What a world reads from the hours: a value of its own at each time. */
export const fromHours = <T>(hours: Hours, make: (light: HourLight) => T) => (time: number): T => make(hours(time) as HourLight)
