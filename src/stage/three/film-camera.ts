import { said } from '../objects/util'
import { clock } from '../track'
import type { Vec3 } from './index'

/** How near to the camera, in units of the scene, a thing is when the camera does not see it. */
export const NEAR = 0.05

/** The length of a normal lens, in stage pixels: a view of 60 degrees across a stage of 1920. */
export const LENS = 1680

const short = (value: unknown): string => said(value).replace(/^the (list|value) /, '')

/** A place in a scene, checked. `what` names the option in the message. */
export function place3(what: string, value: unknown): Vec3 {
    if (!Array.isArray(value) || value.length !== 3 || !value.every((n) => Number.isFinite(n))) throw new Error(`${what} is ${short(value)}. Give a place with three numbers, such as [0, -9, 1.6]`)
    return value as unknown as Vec3
}

export function checkLens(what: string, lens: unknown): void {
    if (!(typeof lens === 'number' && Number.isFinite(lens) && lens > 0)) throw new Error(`${what}: lens is ${short(lens)}. Give a length over 0 in pixels, such as 1680`)
}

/** The camera of a scene, as its angles. */
export interface Pose {
    phi: number
    /** Null straight over the target or under it, where the camera has no heading. */
    theta: number | null
    distance: number
    unit: number
    target: Vec3
}

/** The camera of a scene from the place of an eye and the point that it looks at. */
export function cameraPose(what: string, eye: Vec3, target: Vec3, lens: number): Pose {
    place3(`${what}: eye`, eye)
    place3(`${what}: target`, target)
    checkLens(what, lens)
    const x = eye[0] - target[0], y = eye[1] - target[1], z = eye[2] - target[2], distance = Math.hypot(x, y, z)
    if (!(distance > 1e-6)) throw new Error(`${what}: the eye and the target are at one place, [${eye.map((n) => Math.round(n * 1000) / 1000 || 0).join(', ')}], so the camera looks nowhere. Move one of them`)
    return { phi: Math.acos(z / distance), theta: Math.hypot(x, y) > 1e-9 * distance ? Math.atan2(y, x) : null, distance, unit: lens / distance, target }
}

const STEP = 1 / 60

/**
 * A value of the timeline that is not known at each time, such as the heading of a camera that looks straight down.
 * Where it is not known, it is the last value that was known. It is the same for each order of the frames.
 */
export class LastKnown<T> {
    private found: { from: number; to: number; value: T | null } | null = null
    constructor(private readonly read: () => T | null) {}

    now(): T | null {
        const value = this.read()
        if (value !== null) return value
        const { now } = clock, render = clock.mode === 'render', found = render ? this.found : null
        if (found && now >= found.from && now <= found.to) return found.value
        // A frame that is later than the last one looks back to that one only.
        const back = found && now > found.to ? found : { from: 0, to: 0, value: null }
        let { from, value: last } = back
        const at = (time: number): T | null => {
            clock.now = time
            return this.read()
        }
        try {
            for (let time = now - STEP; time > back.to - STEP; time -= STEP) {
                let low = Math.max(back.to, time), known = at(low)
                if (known === null) continue
                // The moment from which it is not known. A step is too long: a thing that turns fast turns far in it.
                let high = low + STEP
                for (let i = 0; i < 16; i++) {
                    const middle = (low + high) / 2, there = at(middle)
                    if (there === null) high = middle
                    else {
                        low = middle
                        known = there
                    }
                }
                from = high
                last = known
                break
            }
        } finally {
            clock.now = now
        }
        if (render) this.found = { from, to: now, value: last }
        return last
    }
}
