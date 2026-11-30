/** What all skins share: their options, and the ground of their GLSL. */
import type { Value } from '../stage'
import { colorOf, glsl, known, moves, now, oneOf, within, type Moving } from './options'

export interface SkinOptions {
    /** How large its pattern is, as a factor. 1 is the real size, in meters. Defaults to 1. */
    size?: number
    /** Another piece of the same material, such as 2. Two things with one seed have the same piece, and the places of one thing have each their own. Defaults to 1. */
    seed?: number
    /** How much relief it has in the light, from 0 to 2. Defaults to 1. */
    bump?: number
}

export type Axis = 'x' | 'y' | 'z'
export const SKIN_KEYS = ['size', 'seed', 'bump'] as const

/** A place in a skin whose x goes along the grain, and the way back, which is the same. */
const ALONG: Record<Axis, string> = { x: 'v', y: 'v.yxz', z: 'v.zyx' }

/** Check the options that all skins have, and write the ground of their GLSL: a place in the pattern, how wide a pixel is there, and what is still seen. */
export function groundOf(part: string, options: SkinOptions & { along?: string }, keys: readonly string[], also: readonly string[] = []): string {
    known(part, options, keys)
    const size = within(part, 'size', options.size ?? 1, 1e-4, 1e4), seed = within(part, 'seed', options.seed ?? 1, 0, 1e6), bump = within(part, 'bump', options.bump ?? 1, 0, 2), along = oneOf(part, 'along', options.along ?? 'x', ['x', 'y', 'z', ...also]) as Axis
    // The numbers of a seed are whole texts, and far from each other in the noise.
    const of = (k: number): number => Math.round(((seed * k) % 1) * 1e4) / 1e3 * 2.9
    return `
        const float SIZE = ${glsl(size)}, BUMP = ${glsl(bump)};
        const vec3 SEED = vec3(${[0.754878, 0.569840, 0.618034].map((k) => glsl(of(k))).join(', ')});
        // Along the grain, and back.
        vec3 along(vec3 v) { return ${ALONG[along]}; }
        // Each place of a thing has a piece of its own. Also the thousandth one is near 0, where a float is fine.
        vec3 own() { return SEED + 7.1 * fract(float(nth) * vec3(0.754878, 0.569840, 0.618034)); }
        // How wide a sample is in the pattern: on a side that is seen from its edge, and out of focus, it is wider. The samples of a pixel share it. The lens is in the units of the world.
        float pixelOn(vec3 n) {
            return 0.6 * max(footprint(away), 0.5 * aperture * abs(vzAway / max(focus, 1e-6) - 1.0) * away / max(vzAway, 1e-6)) / SIZE * inversesqrt(clamp(dot(n, toEye), 0.12, 1.0));
        }
        // How much of a detail of this size is seen.
        float seen_(float d, float w) { return 1.0 - smoothstep(0.3, 1.1, w / d); }
        // Is a value past an edge? Where a spot of this size is not seen, a place has some of both sides, so that a far wall has the mean color.
        float past(float low, float high, float v, float d, float w) { float more = 0.45 * (1.0 - seen_(d, w)); return smoothstep(low - more, high + more, v); }
        float slopeOf(float a, float b, float e, float most) { return clamp((b - a) / e, -most, most); }`
}

/** A share from 0 to 1 that can move. What moves can go past the ends, as a spring and a thing that cools do, and stays there. */
export function share(part: string, key: string, value: Moving<number> | Value): Moving<number> {
    if (!moves(value)) return within(part, key, value, 0, 1)
    return (time) => Math.max(0, Math.min(1, within(part, `${key} at ${time.toFixed(2)} s`, now(value, time), -1e9, 1e9)))
}

export { colorOf, glsl, oneOf, within }
