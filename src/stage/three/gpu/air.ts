/** Air that light shows in: haze, dust, the beam of a lamp. */
import type { ColorInput } from '../../color'
import { linear } from '../solid-color'
import { checkKeys, read, shown } from '../solid-light'
import type { Moving } from '../solid-part'

export interface Air3D {
    /** How far one sees: at this distance, the air has taken two thirds of the light. Defaults to five times the way from the eye to the target. */
    sight?: number
    /** The color of the air. Defaults to a cold white. */
    color?: ColorInput
    /** How much light shows in it. 1 is as real air has it. Defaults to 1. */
    strength?: number
    /** How high it goes from z = 0, in units of the scene. It is thinner above. Without it, it is the same everywhere. */
    height?: number
    /** How much of the light goes on its way, and is bright when the eye looks to the lamp. From 0 to 0.9. Defaults to 0.35. */
    ahead?: number
    /** How uneven it is, as slow clouds of dust, from 0 to 1. Defaults to 0.25. */
    uneven?: number
}

/** Air at a time. */
export interface Air { color: readonly [number, number, number]; take: number; strength: number; height: number; ahead: number; uneven: number; far: number; time: number }

export function airOf(value: Moving<boolean | Air3D | null> | undefined, time: number, distance: number): Air | null {
    const air = read(value ?? null, time)
    if (!air) return null
    if (air !== true && typeof air !== 'object') throw new Error(`solid3d: air is ${shown(air)}. Give true, or { sight, color, strength, height, ahead, uneven }`)
    const own: Air3D = air === true ? {} : air
    checkKeys('solid3d: air', own, ['sight', 'color', 'strength', 'height', 'ahead', 'uneven'])
    const { sight = distance * 5, color = '#dbe4f2', strength = 1, height = 0, ahead = 0.35, uneven = 0.25 } = own
    for (const [name, n, low, high] of [['sight', sight, 1e-6, Infinity], ['strength', strength, 0, Infinity], ['height', height, 0, Infinity], ['ahead', ahead, 0, 0.9], ['uneven', uneven, 0, 1]] as const) if (!(Number.isFinite(n) && n >= low && n <= high)) throw new Error(`solid3d: air.${name} is ${shown(n)}. Give ${high === Infinity ? 'a number over 0' : `a number from ${low} to ${high}`}`)
    return { color: linear(color), take: 1 / sight, strength, height, ahead, uneven, far: sight * 4, time }
}
