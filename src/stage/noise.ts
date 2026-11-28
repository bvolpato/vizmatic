/** Random numbers that repeat: the same arguments give the same number on each machine, and in any order. */

const bits = new DataView(new ArrayBuffer(8))

/** A number from 0 up to 1 for three whole numbers. The marks of an emitter take their random numbers here. */
export function scatter(seed: number, index: number, which: number): number {
    let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(index + 0x165667b1, 0xc2b2ae35) ^ Math.imul(which + 0x3c6ef372, 0x27d4eb2f)
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
    h = Math.imul(h ^ (h >>> 12), 0x297a2d39)
    return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}

/**
 * A random number from 0 up to 1 that belongs to a number: `hash(i)` is the same on each frame, so a drawing that
 * is made again on each frame keeps its scatter. Give `seed` for a second number of the same `n`, as in
 * `hash(i, 1)`. `seededRandom` gives a row of random numbers. This gives one number at a time, in any order.
 */
export function hash(n: number, seed = 0): number {
    // The bits of the number, so that a fraction has its own random number and no function of the machine is in the way.
    bits.setFloat64(0, n + 0)
    return scatter(bits.getInt32(0), bits.getInt32(4), seed)
}

/**
 * Smooth noise from 0 to 1, for a thing that wanders: `noise(time * 2)` for a flame, `noise(x / 80, y / 80)` for the
 * shape of a cloud. A change of 1 in `x` or `y` is a new random value, and the noise is smooth between the two.
 */
export function noise(x: number, y = 0, seed = 0): number {
    const xi = Math.floor(x), yi = Math.floor(y)
    const u = fade(x - xi), v = fade(y - yi)
    const low = mix(scatter(seed, xi, yi), scatter(seed, xi + 1, yi), u)
    return v === 0 ? low : mix(low, mix(scatter(seed, xi, yi + 1), scatter(seed, xi + 1, yi + 1), u), v)
}

/** Noise of `scatter` with a period, for an angle or for a picture that repeats. */
export function periodicNoise(x: number, period: number, seed: number): number {
    const xi = Math.floor(x), at = (k: number) => ((k % period) + period) % period
    return mix(scatter(seed, at(xi), 0), scatter(seed, at(xi + 1), 0), fade(x - xi))
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t
const fade = (t: number): number => t * t * (3 - 2 * t)
