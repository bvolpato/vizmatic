/** The body of a person as fields, and which bones each place of it follows. It stands at rest, with its arms half down. */
import { along, dot3, join, limb, meet, ramp, sub3, unit3, cross3, type Field } from '../field'
import type { Vec3 } from '../index'
import { ARM, CHEST, CLAVICLE, FOOT, FORE, FORE_LONG, HAND, HEAD, J, LEFT, NECK, PELVIS, RIGHT, SHIN, SPINE, THIGH, TOE, TWIST, UPPER, UPPER_LONG, WRIST, mirror } from './skeleton'

// ── The trunk ───────────────────────────────────────────────────────────────

/** Half the width of the trunk, how far it goes forward, and how far back, for a height. */
export interface Trunk { wide: (z: number) => number; front: (z: number) => number; back: (z: number) => number }
export const TRUNK: Trunk = {
    wide: along([[0.8, 0.09], [0.83, 0.13], [0.87, 0.152], [0.92, 0.159], [1.0, 0.152], [1.09, 0.135], [1.16, 0.136], [1.26, 0.148], [1.34, 0.154], [1.4, 0.145], [1.435, 0.126], [1.46, 0.094], [1.485, 0.068], [1.52, 0.056]]),
    front: along([[0.8, 0.04], [0.83, 0.07], [0.87, 0.09], [0.92, 0.1], [1.0, 0.103], [1.09, 0.1], [1.16, 0.103], [1.26, 0.114], [1.34, 0.112], [1.4, 0.088], [1.435, 0.068], [1.46, 0.055], [1.485, 0.044], [1.52, 0.04]]),
    back: along([[0.8, 0.06], [0.83, 0.1], [0.87, 0.122], [0.92, 0.126], [1.0, 0.105], [1.09, 0.082], [1.16, 0.085], [1.26, 0.104], [1.34, 0.114], [1.4, 0.11], [1.435, 0.1], [1.46, 0.085], [1.485, 0.074], [1.52, 0.066]]),
}
/** A trunk from its widths. Each width grows by `more`. */
export function trunkField({ wide, front, back }: Trunk, more = 0, box = 2.35): Field {
    return (x, y, z) => {
        const a = wide(z) + more, b = (y < 0 ? front(z) : back(z)) + more, u = Math.abs(x) / a, v = Math.abs(y) / b
        const e = Math.pow(Math.pow(u, box) + Math.pow(v, box), 1 / box)
        return (e - 1) * Math.min(a, b) * 0.92
    }
}
/** A trunk that ends at two heights. */
export const between = (f: Field, low: number, high: number): Field => (x, y, z) => Math.max(f(x, y, z), low - z, z - high)

export const ARM_WIDE = along([[-0.02, 0.048], [0.03, 0.051], [0.12, 0.045], [0.2, 0.042], [UPPER_LONG, 0.038], [UPPER_LONG + 0.07, 0.041], [UPPER_LONG + 0.15, 0.0365], [UPPER_LONG + FORE_LONG - 0.035, 0.0278], [UPPER_LONG + FORE_LONG, 0.0215]])
/** The two arms, wider by `more` at the shoulder, the elbow and the wrist, and the shoulders. They end a part of the forearm before the wrist. */
export function armField(more: readonly [number, number, number], to = 1): Field {
    const grow = along([[0, more[0]], [UPPER_LONG, more[1]], [UPPER_LONG + FORE_LONG, more[2]]]), end = UPPER_LONG + FORE_LONG * to
    const shoulder = limb([0.035, 0.022, 1.43], [J.shoulder[0] - 0.014, 0.014, J.shoulder[2] - 0.008], 0.05 + more[0] * 0.7, 0.042 + more[0])
    return (x, y, z) => {
        const { t, r } = onArm(x, y, z), k = Math.max(0, Math.min(end, t)), past = Math.min(0, t)
        const arm = Math.sqrt(r * r + past * past) - ARM_WIDE(k) - grow(k)
        return join(t > end - 0.02 ? meet(arm, t - end, 0.008) : arm, shoulder(Math.abs(x), y, z), 0.035)
    }
}
export const LEG_X = along([[J.ankle[2], J.ankle[0]], [0.3, 0.103], [J.knee[2], J.knee[0]], [0.7, 0.094], [0.9, 0.086]])
export const LEG_Y = along([[J.ankle[2], J.ankle[1]], [0.22, 0.014], [0.37, 0.016], [J.knee[2], -0.004], [0.7, 0.0], [0.9, 0.004]])
export const LEG_WIDE = along([[0.05, 0.04], [0.12, 0.04], [0.22, 0.044], [0.36, 0.057], [J.knee[2], 0.054], [0.6, 0.0625], [0.74, 0.0755], [0.86, 0.08], [0.92, 0.076]])
/** The two legs, wider by `more` at the hip, the knee and the ankle. */
export function legField(more: readonly [number, number, number], web = 0): Field {
    const grow = along([[0.05, more[2]], [J.ankle[2] + 0.02, more[2]], [J.knee[2], more[1]], [0.86, more[0]]])
    const one = (x: number, y: number, z: number) => {
        const k = Math.min(0.92, z), dx = x - LEG_X(k), dy = y - LEG_Y(k), dz = z - k
        return (Math.sqrt(dx * dx + dy * dy + dz * dz) - LEG_WIDE(k) - grow(k)) * 0.97
    }
    // Cloth at the crotch goes from leg to leg.
    return (x, y, z) => join(one(x, y, z), one(-x, y, z), web > 0 ? 0.012 + web * ramp(z, 0.72, 0.9) : 0.014)
}

// ── Places on the limbs ─────────────────────────────────────────────────────

export interface LimbPlace { /** Along the limb, in meters from its first joint. */ t: number; /** From its axis. */ r: number; /** Around it: 0 is the front, a quarter turn is the outside. */ a: number; /** Over the axis, to the outside and up. */ up: number }
const OUT: Vec3 = unit3(cross3(ARM, [0, 1, 0]))
const place: LimbPlace = { t: 0, r: 0, a: 0, up: 0 }
/** Where a place is on the arm of its side. The result is one object that each call fills. */
export function onArm(x: number, y: number, z: number): LimbPlace {
    const vx = Math.abs(x) - J.shoulder[0], vy = y - J.shoulder[1], vz = z - J.shoulder[2], t = vx * ARM[0] + vz * ARM[2], up = vx * OUT[0] + vz * OUT[2]
    place.t = t; place.up = up; place.r = Math.sqrt(up * up + vy * vy); place.a = Math.atan2(up, -vy)
    return place
}
/** Where a place is on the leg of its side. */
export function onLeg(x: number, y: number, z: number): LimbPlace {
    const vx = Math.abs(x) - LEG_X(z), vy = y - LEG_Y(z)
    place.t = J.hip[2] - z; place.up = vx; place.r = Math.sqrt(vx * vx + vy * vy); place.a = Math.atan2(vx, -vy)
    return place
}

// ── Which bones a place follows ─────────────────────────────────────────────

export type Weigh = (x: number, y: number, z: number) => readonly (readonly [bone: number, weight: number])[]
export const follow = (bone: number): Weigh => () => [[bone, 1]]

const TRUNK_AT = trunkField(TRUNK)
/** The trunk and the arms. `skirt` is how far the cloth below the hips goes with the legs, and `knee` how far it goes with the shins. */
export function weighTop(skirt = 0, knee = 0): Weigh {
    return (x, y, z) => {
        const out: [number, number][] = [], side = x >= 0 ? LEFT : RIGHT, { t, r } = onArm(x, y, z)
        // Under the shoulder, cloth goes with what it is nearer to: the arm or the trunk.
        const arm = ramp(t, -0.05, 0.085) * ramp(TRUNK_AT(x, y, z) - (r - ARM_WIDE(Math.max(0, t))), -0.05, 0.04), elbow = ramp(t, UPPER_LONG - 0.05, UPPER_LONG + 0.05), roll = ramp(t, UPPER_LONG + 0.05, UPPER_LONG + FORE_LONG - 0.03), wrist = ramp(t, UPPER_LONG + FORE_LONG - 0.012, UPPER_LONG + FORE_LONG + 0.02)
        if (arm > 0) out.push([side + UPPER, arm * (1 - elbow)], [side + FORE, arm * elbow * (1 - roll) * (1 - wrist)], [side + TWIST, arm * elbow * roll * (1 - wrist)], [side + HAND, arm * wrist])
        const rest = 1 - arm
        if (rest > 0) {
            const clavicle = 0.8 * ramp(Math.abs(x), 0.04, 0.14) * ramp(z, 1.3, 1.41), spine = ramp(z, 0.98, 1.09), chest = ramp(z, 1.1, 1.26), neck = ramp(z, 1.455, 1.53), head = ramp(z, 1.545, 1.605)
            out.push([side + CLAVICLE, rest * clavicle], [HEAD, rest * (1 - clavicle) * head], [NECK, rest * (1 - clavicle) * (1 - head) * neck], [CHEST, rest * (1 - clavicle) * (1 - neck) * chest], [SPINE, rest * (1 - clavicle) * (1 - chest) * spine])
            const below = rest * (1 - clavicle) * (1 - chest) * (1 - spine), leg = (skirt + (1 - skirt) * knee * 2 * ramp(z, 0.68, 0.5)) * (1 - ramp(z, 0.76, 0.99)), left = ramp(x, -0.075 - 0.07 * knee, 0.075 + 0.07 * knee), shin = knee * (1 - ramp(z, 0.4, 0.58))
            if (below > 0) out.push([PELVIS, below * (1 - leg)], [LEFT + THIGH, below * leg * left * (1 - shin)], [RIGHT + THIGH, below * leg * (1 - left) * (1 - shin)], [LEFT + SHIN, below * leg * left * shin], [RIGHT + SHIN, below * leg * (1 - left) * shin])
        }
        return out
    }
}
/** The hips and the legs. */
export const weighLegs: Weigh = (x, y, z) => {
    const side = x >= 0 ? LEFT : RIGHT, up = ramp(z, 0.79, 0.985), spine = ramp(z, 0.98, 1.09), shin = 1 - ramp(z, J.knee[2] - 0.065, J.knee[2] + 0.065), foot = 1 - ramp(z, J.ankle[2] - 0.01, J.ankle[2] + 0.06), toe = foot * ramp(-y, 0.08, 0.15)
    const middle = (1 - up) * (1 - ramp(Math.abs(x), 0, 0.05)) * ramp(z, 0.7, 0.9) * 0.5, leg = 1 - up
    const other = side === LEFT ? RIGHT : LEFT
    return [[SPINE, up * spine], [PELVIS, up * (1 - spine)], [side + THIGH, leg * (1 - shin) * (1 - middle)], [other + THIGH, leg * (1 - shin) * middle], [side + SHIN, leg * shin * (1 - foot)], [side + FOOT, leg * foot * (1 - toe)], [side + TOE, leg * toe]]
}
/** A hand with its fingers follows the hand. */
export const palmWeigh = (side: 0 | 1): Weigh => (x, y, z) => {
    const w = mirror(WRIST, side), t = dot3(sub3([x, y, z], w), mirror(ARM, side)), hand = ramp(t, -0.02, 0.02), first = side === 0 ? LEFT : RIGHT
    return [[first + TWIST, 1 - hand], [first + HAND, hand]]
}
