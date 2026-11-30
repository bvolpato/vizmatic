/**
 * Springs and hits: how a thing with weight comes to its place, swings, and takes a blow. Each one is a pure function of
 * the time, `(t, at, { life, size })`, for a camera, for a uniform of a shader, and for a pose. Before `at`, and from
 * `at + life` on, each one is at rest to the last bit, so a picture that it moves is at rest too.
 */

/** A time of the film in seconds, or what the voice says, such as `c.cue('it lands')`. */
export type Moment = number | { readonly start: number }

/** The seconds of a moment. */
export const secondsOf = (moment: Moment): number => (typeof moment === 'object' && moment !== null ? moment.start : moment)

export interface SpringOptions {
    /** The seconds until it is at rest. */
    life?: number
    /** How far it goes. Defaults to 1. */
    size?: number
}

export interface SnapOptions extends SpringOptions {
    /** How far it goes past its place, as a part of its way, from 0 to 0.8. Defaults to 0.12. */
    over?: number
}

export interface SwingOptions extends SpringOptions {
    /** The swings, there and back, of one second. Defaults to 0.5, as a lamp or a bell. */
    rate?: number
}

/** How fast the move dies: after a third of the life, a fifth is left. */
const DYING = 5
/** A spring with no overshoot needs more of it, so that it is in its place at the end of its life. */
const HEAVY = 9

const OPTIONS: Readonly<Record<string, readonly string[]>> = { snap: ['life', 'size', 'over'], settle: ['life', 'size'], swing: ['life', 'size', 'rate'], hit: ['life', 'size'] }

/** The share of the life that is over: under 0 before the start, and over 1 at rest. */
function age(what: string, t: number, at: Moment, options: object, life: number, size: number): number {
    if (typeof options !== 'object' || options === null) throw new Error(`${what}: the third argument is ${String(options)}. Give its options, such as ${what}(t, 2.5, { life: 0.5 }). They are ${OPTIONS[what]!.join(', ')}`)
    for (const key in options) if (!OPTIONS[what]!.includes(key)) throw new Error(`${what}: there is no option ${key}. The options are ${OPTIONS[what]!.join(', ')}`)
    if (!(life > 0) || !Number.isFinite(life)) throw new Error(`${what}: life is ${String(life)}. Give the seconds until it is at rest, such as 0.5`)
    if (!Number.isFinite(size)) throw new Error(`${what}: size is ${String(size)}. Give how far it goes, such as 1`)
    const from = secondsOf(at)
    if (!Number.isFinite(from)) throw new Error(`${what}: the second argument is ${String(from)}. Give the time at which it starts, in seconds of the film, such as ${what}(t, 2.5) or ${what}(t, c.cue('a phrase'))`)
    return (t - from) / life
}

/** What is left of a move at a share of its life: 1 at the start, and 0 at the end. */
const left = (u: number, rate: number): number => Math.exp(-rate * u) * (1 - u ** 4)

/** 0, and then 1: a thing with weight jumps into its place, goes a little past it, and comes back. */
export function snap(t: number, at: Moment, options: SnapOptions = {}): number {
    const { life = 0.5, size = 1, over = 0.12 } = options ?? {}, u = age('snap', t, at, options, life, size)
    if (!(over >= 0 && over <= 0.8)) throw new Error(`snap: over is ${String(over)}. Give how far it goes past its place, as a part of its way, from 0 to 0.8`)
    if (u <= 0) return 0
    if (u >= 1) return size
    if (over === 0) return size * heavy(u)
    // A spring that starts from rest. Its first peak is over by this much.
    const turn = Math.PI * DYING / -Math.log(over)
    return size * (1 - left(u, DYING) * (Math.cos(turn * u) + DYING / turn * Math.sin(turn * u)))
}

const heavy = (u: number): number => 1 - left(u, HEAVY) * (1 + HEAVY * u)

/** 0, and then 1: a heavy thing comes to its place, fast and then slow, and does not go past it. */
export function settle(t: number, at: Moment, options: SpringOptions = {}): number {
    const { life = 1, size = 1 } = options ?? {}, u = age('settle', t, at, options, life, size)
    return u <= 0 ? 0 : u >= 1 ? size : size * heavy(u)
}

/** A swing around 0 that starts with a blow and dies: a lamp, a bell, a sign, a body on a rope. A size under 0 goes to the other side first. */
export function swing(t: number, at: Moment, options: SwingOptions = {}): number {
    const { life = 8, size = 1, rate = 0.5 } = options ?? {}, u = age('swing', t, at, options, life, size)
    if (!(rate > 0) || !Number.isFinite(rate)) throw new Error(`swing: rate is ${String(rate)}. Give how many times it goes there and back in one second, such as 0.5`)
    if (u <= 0 || u >= 1) return 0
    // The first swing goes as far as the size.
    const turn = 2 * Math.PI * rate * life, far = Math.atan(turn / DYING), first = Math.exp(-DYING * far / turn) * Math.sin(far)
    return size * left(u, DYING) * Math.sin(turn * u) / first
}

/** A blow: all of it at once, and then it dies. For a flash, a shake of the camera, a glow, or a sound that rings. */
export function hit(t: number, at: Moment, options: SpringOptions = {}): number {
    const { life = 1, size = 1 } = options ?? {}, u = age('hit', t, at, options, life, size)
    return u < 0 || u >= 1 ? 0 : size * left(u, DYING)
}
