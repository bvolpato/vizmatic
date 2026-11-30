/** What the options of the parts share: checks with a message that says what to give. */

export type Vec3 = readonly [number, number, number]
/** A value, or a function of the time of the film in seconds. */
export type Moving<T> = T | ((time: number) => T)

const said = (value: unknown): string => (typeof value === 'function' ? 'a function' : JSON.stringify(value)?.slice(0, 80) ?? String(value))

/** Stop at an option that a part does not have. */
export function known(part: string, options: object, keys: readonly string[]): void {
    if (!options || typeof options !== 'object' || Array.isArray(options)) throw new Error(`${part}: the options are ${said(options)}. Give an object, such as ${part}({})`)
    for (const key of Object.keys(options)) if (!keys.includes(key)) throw new Error(`${part}: there is no option ${key}. The options are ${keys.join(', ')}`)
}

/** A number in a range. */
export function within(part: string, key: string, value: unknown, low: number, high: number): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < low || value > high) throw new Error(`${part}: ${key} is ${said(value)}. Give a number from ${low} to ${high}`)
    return value
}

/** A number in a range, or a function of the time that gives one. */
export function moving(part: string, key: string, value: Moving<number>, low: number, high: number): Moving<number> {
    if (typeof value !== 'function') return within(part, key, value, low, high)
    return (time) => within(part, `${key} at ${time.toFixed(2)} s`, value(time), low, high)
}

/** One word of a list. */
export function oneOf<T extends string>(part: string, key: string, value: unknown, list: readonly T[]): T {
    if (!list.includes(value as T)) throw new Error(`${part}: ${key} is ${said(value)}. Give ${list.map((one) => `'${one}'`).join(', ').replace(/, ([^,]*)$/, ' or $1')}`)
    return value as T
}

/** A value for the GLSL, which has a point. */
export const glsl = (value: number): string => { const text = String(value); return /[.e]/.test(text) ? text : `${text}.0` }
