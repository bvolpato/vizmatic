/** What each shader of a film has when it does not say. The film gives it one time, in place of a line in each shader. */
import type { ShaderOptions } from './shader'

export interface ShaderDefaults extends Pick<ShaderOptions, 'shutter' | 'samples' | 'glare' | 'vignette' | 'grain'> {}

const KEYS: readonly (keyof ShaderDefaults)[] = ['shutter', 'samples', 'glare', 'vignette', 'grain']

/** The samples of a shader, checked. `who` is the name in a message. */
export function samplesOf(who: string, given: ShaderOptions['samples'] = 16): { film: number; draft: number; least: number; most: number } {
    if (typeof given === 'object') for (const key of Object.keys(given)) if (!['film', 'draft', 'least', 'most'].includes(key)) throw new Error(`${who}: the samples have no ${key}. They have film, draft, least and most`)
    const film = typeof given === 'object' ? given.film : given, draft = (typeof given === 'object' ? given.draft : undefined) ?? Math.max(1, Math.ceil(film / 4))
    const least = (typeof given === 'object' ? given.least : undefined) ?? Math.min(4, film), most = (typeof given === 'object' ? given.most : undefined) ?? film
    for (const n of [film, draft, least, most]) if (!Number.isInteger(n) || n < 1 || n > 4096) throw new Error(`${who}: the samples are ${String(n)}. Give a whole number, such as 16, or { film: 64, draft: 8 }`)
    if (least > film || most < film) throw new Error(`${who}: the samples are from ${least} to ${most}, and film is ${film}. Give a least that is not over film, and a most that is not under it`)
    return { film, draft, least, most }
}

export function checkShutter(who: string, shutter: unknown): void {
    if (!(typeof shutter === 'number' && shutter >= 0) || !Number.isFinite(shutter)) throw new Error(`${who}: the shutter is ${String(shutter)}. Give the seconds that it is open, such as 1 / 96, or 0`)
}

export function checkShares(who: string, options: Pick<ShaderOptions, 'glare' | 'vignette' | 'grain'>): void {
    for (const key of ['glare', 'vignette', 'grain'] as const) {
        const value: unknown = options[key]
        if (value !== undefined && !(typeof value === 'number' && value >= 0 && value <= 1)) throw new Error(`${who}: ${key} is ${typeof value === 'string' ? JSON.stringify(value) : String(value)}. Give a number from 0 to 1`)
    }
}

/** The defaults that a film gives, checked when the film is built. A film is not type-checked when it runs. */
export function shaderDefaults(given: ShaderDefaults | undefined): ShaderDefaults {
    if (given === undefined) return {}
    if (typeof given !== 'object' || given === null || Array.isArray(given)) throw new Error(`film: shader is ${JSON.stringify(given)}. Give what each shader of the film has, such as { shutter: 1 / 60, grain: 0.06, vignette: 0.3 }`)
    for (const key of Object.keys(given)) if (!KEYS.includes(key as keyof ShaderDefaults)) throw new Error(`film: shader has no ${key}. It has ${KEYS.join(', ')}. The other options of a shader are its own`)
    if (given.shutter !== undefined) checkShutter('film: shader', given.shutter)
    if (given.samples !== undefined) samplesOf('film: shader', given.samples)
    checkShares('film: shader', given)
    return { ...given }
}
