/**
 * The bones of a person, and how a pose bends them. The person stands at the origin, looks to -y, and has its left side
 * at +x. All lengths are in meters of a person of 1.75 m.
 */
import { clamp } from '../../numbers'
import { add3, cross3, dot3, len3, mix3, ramp, sub3, unit3 } from '../field'
import type { Pose3D } from '../mesh'
import type { Vec3 } from '../index'

// ── Turns ───────────────────────────────────────────────────────────────────

/** Three rows of a turn. */
export type Turn = readonly [number, number, number, number, number, number, number, number, number]
export const NO_TURN: Turn = [1, 0, 0, 0, 1, 0, 0, 0, 1]
export const mulTurn = (a: Turn, b: Turn): Turn => {
    const o = new Array<number>(9)
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[c + 3]! + a[r * 3 + 2]! * b[c + 6]!
    return o as unknown as Turn
}
export const turned = (m: Turn, v: Vec3): Vec3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]]
const mulWay = (v: Vec3, k: number): Vec3 => [v[0] * k, v[1] * k, v[2] * k]
export const backTurn = (m: Turn): Turn => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]
const columns = (a: Vec3, b: Vec3, c: Vec3): Turn => [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]]
/** Lean forward, then to the left side, then turn to the left. */
export function leanTurn(lean = 0, side = 0, turn = 0): Turn {
    const cl = Math.cos(lean), sl = Math.sin(lean), cs = Math.cos(side), ss = Math.sin(side), ct = Math.cos(turn), st = Math.sin(turn)
    return mulTurn([ct, -st, 0, st, ct, 0, 0, 0, 1], mulTurn([cs, 0, ss, 0, 1, 0, -ss, 0, cs], [1, 0, 0, 0, cl, -sl, 0, sl, cl]))
}
/** A turn around an axis. */
export function around(axis: Vec3, angle: number): Turn {
    const [x, y, z] = axis, c = Math.cos(angle), s = Math.sin(angle), k = 1 - c
    return [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k]
}
/** The turn that takes one direction to another, with a second direction that goes to a second one as near as it can. */
export function aimTurn(from: Vec3, from2: Vec3, to: Vec3, to2: Vec3): Turn {
    return mulTurn(frame(to, to2), backTurn(frame(from, from2)))
}
function frame(dir: Vec3, pole: Vec3): Turn {
    let side = cross3(dir, pole)
    if (len3(side) < 1e-5) side = cross3(dir, Math.abs(dir[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])
    side = unit3(side)
    return columns(side, dir, unit3(cross3(side, dir)))
}
/** The turn that is a part of the way from one turn to another, the short way around and at one speed. */
export function mixTurn(a: Turn, b: Turn, u: number): Turn {
    const d = mulTurn(b, backTurn(a)), angle = Math.acos(clamp((d[0] + d[4] + d[8] - 1) / 2, -1, 1))
    if (angle < 1e-6) return a
    let axis: Vec3 = [d[7] - d[5], d[2] - d[6], d[3] - d[1]]
    // Half of a turn has no short way. Its axis is the direction that the turn does not move.
    if (len3(axis) < 1e-4) axis = d[0] >= d[4] && d[0] >= d[8] ? [d[0] + 1, d[3], d[6]] : d[4] >= d[8] ? [d[1], d[4] + 1, d[7]] : [d[2], d[5], d[8] + 1]
    return mulTurn(around(unit3(axis), angle * u), a)
}
export const poseOfTurn = (m: Turn, at: Vec3, scale = 1): Pose3D => [m[0] * scale, m[1] * scale, m[2] * scale, at[0], m[3] * scale, m[4] * scale, m[5] * scale, at[1], m[6] * scale, m[7] * scale, m[8] * scale, at[2]]
export const placed = (m: Pose3D, p: Vec3): Vec3 => [m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3], m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7], m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11]]
export const placedWay = (m: Pose3D, v: Vec3): Vec3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[4] * v[0] + m[5] * v[1] + m[6] * v[2], m[8] * v[0] + m[9] * v[1] + m[10] * v[2]]
/** A point of the scene in the space of a thing that is placed, turned and scaled in all directions alike. */
export function unplaced(m: Pose3D, p: Vec3): Vec3 {
    const k = 1 / (m[0] * m[0] + m[4] * m[4] + m[8] * m[8]), x = p[0] - m[3], y = p[1] - m[7], z = p[2] - m[11]
    return [(m[0] * x + m[4] * y + m[8] * z) * k, (m[1] * x + m[5] * y + m[9] * z) * k, (m[2] * x + m[6] * y + m[10] * z) * k]
}
export function unplacedWay(m: Pose3D, v: Vec3): Vec3 {
    const k = 1 / (m[0] * m[0] + m[4] * m[4] + m[8] * m[8])
    return [(m[0] * v[0] + m[4] * v[1] + m[8] * v[2]) * k, (m[1] * v[0] + m[5] * v[1] + m[9] * v[2]) * k, (m[2] * v[0] + m[6] * v[1] + m[10] * v[2]) * k]
}

// ── The bones at rest ───────────────────────────────────────────────────────

/** Bones of the middle, and the first bone of each side. */
export const PELVIS = 0, SPINE = 1, CHEST = 2, NECK = 3, HEAD = 4, LEFT = 5, EACH = 24, RIGHT = LEFT + EACH, BONES = RIGHT + EACH
/** Bones of a side, from its first bone on. A finger has three bones, and the thumb is the first finger. */
export const CLAVICLE = 0, UPPER = 1, FORE = 2, TWIST = 3, HAND = 4, FINGERS = 5, THIGH = 20, SHIN = 21, FOOT = 22, TOE = 23
export const sideBone = (side: 0 | 1, bone: number): number => (side === 0 ? LEFT : RIGHT) + bone
/** A point of the left side, at the side that is asked for. */
export const mirror = (v: Vec3, side: 0 | 1): Vec3 => (side === 0 ? v : [-v[0], v[1], v[2]])

export const ARM: Vec3 = unit3([0.72, 0, -0.69])
/** Where the palm of the left hand looks to, and where its thumb is. */
export const PALM: Vec3 = unit3([-0.69, 0, -0.72]), THUMB: Vec3 = [0, -1, 0]
export const UPPER_LONG = 0.285, FORE_LONG = 0.255, THIGH_LONG = 0.432, SHIN_LONG = 0.41, GRIP = 0.088
export const J = {
    pelvis: [0, 0, 0.97] as Vec3, spine: [0, 0.015, 1.07] as Vec3, chest: [0, 0.02, 1.2] as Vec3, neck: [0, 0.022, 1.475] as Vec3, head: [0, 0.008, 1.56] as Vec3,
    clavicle: [0.026, 0.0, 1.43] as Vec3, shoulder: [0.15, 0.012, 1.398] as Vec3, hip: [0.092, 0, 0.926] as Vec3, knee: [0.1, -0.006, 0.494] as Vec3, ankle: [0.102, 0.012, 0.084] as Vec3, toe: [0.108, -0.125, 0.03] as Vec3,
} as const
export const ELBOW: Vec3 = add3(J.shoulder, ARM, UPPER_LONG), WRIST: Vec3 = add3(ELBOW, ARM, FORE_LONG)

/** A finger at rest: where its three joints are and which way it goes. The plane of the palm has ARM and THUMB in it. */
export interface Finger { readonly joints: readonly [Vec3, Vec3, Vec3]; readonly way: Vec3; readonly hinge: Vec3; readonly lengths: readonly [number, number, number]; readonly radius: number }
const inHand = (a: number, t: number, p: number): Vec3 => add3(add3(add3(WRIST, ARM, a), THUMB, t), PALM, p)
function finger(a: number, t: number, p: number, spread: number, lengths: readonly [number, number, number], radius: number): Finger {
    const way = unit3(add3(add3(ARM, THUMB, spread), PALM, 0.07)), first = inHand(a, t, p), second = add3(first, way, lengths[0])
    return { joints: [first, second, add3(second, way, lengths[1])], way, hinge: unit3(cross3(way, PALM)), lengths, radius }
}
const thumb: Finger = (() => {
    const way = unit3(add3(add3(add3([0, 0, 0], ARM, 0.8), THUMB, 0.58), PALM, 0.34)), first = inHand(0.022, 0.025, 0.012), lengths = [0.042, 0.031, 0.025] as const, second = add3(first, way, lengths[0])
    // The thumb closes across the palm.
    return { joints: [first, second, add3(second, way, lengths[1])], way, hinge: unit3(cross3(way, unit3(add3(add3(PALM, THUMB, -0.9), ARM, 0.15)))), lengths, radius: 0.0108 }
})()
/** Thumb, index, middle, ring and little finger of the left hand. */
export const FINGER: readonly Finger[] = [
    thumb,
    finger(0.09, 0.029, 0, 0.07, [0.04, 0.024, 0.02], 0.0094), finger(0.094, 0.0095, 0, 0.012, [0.043, 0.027, 0.021], 0.0097),
    finger(0.09, -0.0105, 0, -0.045, [0.04, 0.025, 0.02], 0.0092), finger(0.083, -0.029, 0, -0.11, [0.031, 0.019, 0.018], 0.008),
]

/** The joint that each bone turns around at rest, for both sides. */
export const REST: readonly Vec3[] = (() => {
    const out: Vec3[] = [J.pelvis, J.spine, J.chest, J.neck, J.head]
    for (const side of [0, 1] as const) {
        out.push(...[J.clavicle, J.shoulder, ELBOW, ELBOW, WRIST].map((v) => mirror(v, side)))
        for (const f of FINGER) out.push(...f.joints.map((v) => mirror(v, side)))
        out.push(...[J.hip, J.knee, J.ankle, J.toe].map((v) => mirror(v, side)))
    }
    return out
})()
export const PARENT: readonly number[] = (() => {
    const out = [-1, PELVIS, SPINE, CHEST, NECK]
    for (const first of [LEFT, RIGHT]) {
        out.push(CHEST, first + CLAVICLE, first + UPPER, first + FORE, first + FORE)
        for (let f = 0; f < 5; f++) out.push(first + HAND, first + FINGERS + f * 3, first + FINGERS + f * 3 + 1)
        out.push(PELVIS, first + THIGH, first + SHIN, first + FOOT)
    }
    return out
})()

// ── The shape of a person ───────────────────────────────────────────────────

/** How a bone of a person differs from the bone of the first person: how long it is, and how wide it is across and deep. */
export interface BoneShape { long?: number; wide?: number; deep?: number }
export interface Frame3D {
    /** The joints of the person at rest. */
    readonly joints: readonly Vec3[]
    /** The scale of each bone, as rows of a matrix. */
    readonly scales: readonly Turn[]
    /** From a person of 1.75 m to this one. */
    readonly scale: number
    readonly upper: number
    readonly fore: number
    readonly thigh: number
    readonly shin: number
    readonly grip: number
    readonly ankle: number
    /** How high the hips are over the floor. */
    readonly hips: number
}
/** Which way a bone is long. */
export const boneWay = (bone: number): Vec3 => {
    if (bone < LEFT) return [0, 0, 1]
    const side = bone < RIGHT ? 0 : 1, k = (bone - LEFT) % EACH
    if (k === CLAVICLE) return [1, 0, 0]
    if (k < FINGERS) return mirror(ARM, side)
    if (k < THIGH) return mirror(FINGER[Math.floor((k - FINGERS) / 3)]!.way, side)
    return k === FOOT || k === TOE ? [0, 1, 0] : [0, 0, 1]
}
export function frameOf(shape: (bone: number) => BoneShape, height: number): Frame3D {
    const scales = REST.map((_, bone): Turn => {
        const { long = 1, wide = 1, deep = wide } = shape(bone), w = boneWay(bone)
        if (bone < LEFT) return [wide, 0, 0, 0, deep, 0, 0, 0, long]
        const o = (r: number, c: number) => (r === c ? wide : 0) + (long - wide) * w[r]! * w[c]!
        return [o(0, 0), o(0, 1), o(0, 2), o(1, 0), o(1, 1), o(1, 2), o(2, 0), o(2, 1), o(2, 2)]
    })
    const joints: Vec3[] = []
    REST.forEach((at, bone) => { const p = PARENT[bone]!; joints[bone] = p < 0 ? at : add3(joints[p]!, turned(scales[p]!, sub3(at, REST[p]!))) })
    // The soles are on the floor.
    const drop = joints[LEFT + FOOT]![2] + (0 - J.ankle[2]) * scales[LEFT + FOOT]![8]
    for (let b = 0; b < joints.length; b++) joints[b] = [joints[b]![0], joints[b]![1], joints[b]![2] - drop]
    const top = joints[HEAD]![2] + (1.75 - J.head[2]) * scales[HEAD]![8], long = (a: number, b: number) => len3(sub3(joints[LEFT + a]!, joints[LEFT + b]!))
    return { joints, scales, scale: height / top, upper: long(UPPER, FORE), fore: long(FORE, HAND), thigh: long(THIGH, SHIN), shin: long(SHIN, FOOT), grip: GRIP * (shape(LEFT + HAND).long ?? 1), ankle: joints[LEFT + FOOT]![2], hips: joints[PELVIS]![2] }
}

/** The frame of a person of 1.75 m. */
export const FIRST: Frame3D = frameOf(() => ({}), 1.75)

// ── A pose ──────────────────────────────────────────────────────────────────

/** How much each joint of a hand is bent: for the thumb how far it is over the palm and its two joints, and for a finger how far it is spread and its three joints. */
export type HandShape = readonly [readonly [number, number, number], readonly [number, number, number, number], readonly [number, number, number, number], readonly [number, number, number, number], readonly [number, number, number, number]]
export interface HandPose {
    /** The middle of the palm. */
    at: Vec3
    /** Which way the elbow goes. */
    elbow?: Vec3
    /** Which way the fingers point, and which way the palm looks. Without them, the hand goes on from the arm. */
    fingers?: Vec3
    palm?: Vec3
    shape: HandShape
    /** The hand as the bones of its arm had it, in place of `fingers` and `palm`: its turn to the forearm, the hinge of the elbow there, and the place that the shoulder goes to. */
    arm?: { readonly wrist: Turn; readonly hinge: Vec3; readonly goal: Vec3 }
}
export interface FootPose {
    /** The place of the sole under the ankle. */
    at: Vec3
    /** How far it is turned to the left. */
    turn: number
    /** How far the toes are down. */
    pitch: number
    roll: number
    /** How far the toes are bent up. */
    toes: number
    knee?: Vec3
}
/** All joints of a person, in meters of a person of 1.75 m. */
export interface BodyPose {
    hips: Vec3
    /** Lean forward, lean to the left, and turn to the left, of each part of the trunk. */
    pelvis: Vec3
    chest: Vec3
    head: Vec3
    hands: readonly [HandPose, HandPose]
    feet: readonly [FootPose, FootPose]
}
export interface Bone { m: Turn; to: Vec3 }
export interface Bent {
    readonly bones: readonly Bone[]
    /** How much each joint is bent, from 0 to 1, for the folds of the cloth: elbows, knees, hips, and arms that are up. */
    readonly bends: readonly number[]
    readonly joints: { readonly elbows: readonly Vec3[]; readonly wrists: readonly Vec3[]; readonly palms: readonly Vec3[]; readonly knees: readonly Vec3[]; readonly ankles: readonly Vec3[]; readonly shoulders: readonly Vec3[] }
}

function twoBones(a: Vec3, b: Vec3, l1: number, l2: number, pole: Vec3): { mid: Vec3; end: Vec3 } {
    const way = sub3(b, a), far = Math.min(Math.max(len3(way), Math.abs(l1 - l2) + 0.02), (l1 + l2) * 0.9985), dir = unit3(way)
    let out = add3(pole, dir, -dot3(pole, dir))
    if (len3(out) < 1e-4) out = cross3(dir, [1, 0, 0])
    out = unit3(out)
    const c = (l1 * l1 + far * far - l2 * l2) / (2 * l1 * far), s = Math.sqrt(Math.max(0, 1 - c * c))
    return { mid: add3(add3(a, dir, l1 * c), out, l1 * s), end: add3(a, dir, far) }
}
const bendOf = (a: Vec3, b: Vec3, c: Vec3): number => Math.acos(clamp(dot3(unit3(sub3(b, a)), unit3(sub3(c, b))), -1, 1))

/** Which way a knee goes that has no direction of its own: where the foot and the hips look. */
export const kneeOf = (foot: FootPose, pelvis: Vec3, side: 0 | 1): Vec3 => add3(add3([Math.sin(foot.turn), -Math.cos(foot.turn), 0], [side === 0 ? 0.12 : -0.12, 0, 0.12]), turned(leanTurn(...(pelvis as [number, number, number])), [0, -1, 0]), 0.4)

/** The bones of a person in a pose. */
export function bend(body: BodyPose, f: Frame3D): Bent {
    const bones: Bone[] = [], joint = f.joints
    const pelvis = leanTurn(...(body.pelvis as [number, number, number])), chest = leanTurn(...(body.chest as [number, number, number])), head = leanTurn(...(body.head as [number, number, number]))
    const half = (a: Vec3, b: Vec3, t: number) => leanTurn(...(mix3(a, b, t) as [number, number, number]))
    const reach = (from: Bone, parent: number, child: number): Vec3 => add3(from.to, turned(from.m, sub3(joint[child]!, joint[parent]!)))
    bones[PELVIS] = { m: pelvis, to: body.hips }
    bones[SPINE] = { m: half(body.pelvis, body.chest, 0.5), to: reach(bones[PELVIS]!, PELVIS, SPINE) }
    bones[CHEST] = { m: chest, to: reach(bones[SPINE]!, SPINE, CHEST) }
    bones[NECK] = { m: half(body.chest, body.head, 0.5), to: reach(bones[CHEST]!, CHEST, NECK) }
    bones[HEAD] = { m: head, to: reach(bones[NECK]!, NECK, HEAD) }
    const bends: number[] = [], elbows: Vec3[] = [], wrists: Vec3[] = [], palms: Vec3[] = [], knees: Vec3[] = [], ankles: Vec3[] = [], shoulders: Vec3[] = []
    for (const side of [0, 1] as const) {
        const at = side === 0 ? LEFT : RIGHT, s = side === 0 ? 1 : -1, arm = mirror(ARM, side), palm = mirror(PALM, side), hand = body.hands[side]
        // The shoulder goes up and forward with the arm.
        const clavicle = add3(bones[CHEST]!.to, turned(chest, sub3(joint[at + CLAVICLE]!, joint[CHEST]!))), still = add3(clavicle, turned(chest, sub3(joint[at + UPPER]!, joint[at + CLAVICLE]!)))
        const goal = hand.arm?.goal ?? hand.at, want = turned(backTurn(chest), unit3(sub3(goal, still))), far = clamp(len3(sub3(goal, still)) / (f.upper + f.fore + f.grip))
        const lift = 0.5 * ramp(want[2], -0.35, 1) * (0.4 + 0.6 * far) - 0.13 * ramp(want[2], -0.5, -1), forward = 0.3 * ramp(-want[1], 0.2, 1) * far * ramp(Math.abs(want[2]), 1, 0.3), across = 0.16 * ramp(-want[0] * s, 0, 1)
        const girdle = mulTurn(chest, mulTurn(around([0, 0, 1], -s * (forward + across)), around([0, 1, 0], -s * lift)))
        bones[at + CLAVICLE] = { m: girdle, to: clavicle }
        const shoulder = reach(bones[at + CLAVICLE]!, at + CLAVICLE, at + UPPER)
        // Where the wrist must be, so that the palm is at its place.
        const pole = hand.elbow ?? turned(chest, [0.55 * s, 1, -0.6]), held = hand.arm
        let mid: Vec3, d2: Vec3, fore: Turn, wrist: Vec3, handTurn: Turn
        if (held) {
            // The forearm and the hand are one piece, with a bend in it.
            const piece = add3(mulWay(arm, f.fore), turned(held.wrist, arm), f.grip), way = unit3(sub3(hand.at, shoulder))
            // Between two poses, the elbow can be told to go where the arm goes. Then it goes out, back and down.
            const aside = add3(add3(pole, way, -dot3(pole, way)), turned(chest, [0.5 * s, 0.75, -0.45]), ramp(Math.abs(dot3(pole, way)), 0.75, 1)), bent = twoBones(shoulder, hand.at, f.upper, len3(piece), aside), rest = sub3(bent.end, bent.mid)
            mid = bent.mid
            fore = aimTurn(unit3(piece), held.hinge, unit3(rest), unit3(cross3(sub3(mid, shoulder), rest)))
            d2 = turned(fore, arm)
            wrist = add3(mid, d2, f.fore)
            handTurn = mulTurn(fore, held.wrist)
        } else {
            const free = !hand.fingers, bent = twoBones(shoulder, free ? hand.at : add3(hand.at, unit3(hand.fingers!), -f.grip), f.upper, free ? f.fore + f.grip : f.fore, pole), out = sub3(bent.mid, mix3(shoulder, bent.end, 0.5))
            mid = bent.mid
            d2 = unit3(sub3(bent.end, mid))
            fore = aimTurn(arm, [0, 1, 0], d2, len3(out) < 1e-4 ? pole : unit3(out))
            wrist = add3(mid, d2, f.fore)
            handTurn = aimTurn(arm, palm, hand.fingers ? unit3(hand.fingers) : d2, hand.palm ?? turned(fore, palm))
        }
        const d1 = unit3(sub3(mid, shoulder)), out = sub3(mid, mix3(shoulder, wrist, 0.5)), upper = aimTurn(arm, [0, 1, 0], d1, len3(out) < 1e-4 ? pole : unit3(out)), own = turned(fore, palm)
        // The roll of the hand around the arm. The sleeve has half of it.
        const flat = (v: Vec3) => unit3(add3(v, d2, -dot3(v, d2))), seen = flat(turned(handTurn, palm)), base = flat(own), roll = Math.atan2(dot3(cross3(base, seen), d2), dot3(base, seen))
        bones[at + UPPER] = { m: upper, to: shoulder }
        bones[at + FORE] = { m: fore, to: mid }
        bones[at + TWIST] = { m: mulTurn(around(d2, roll * 0.7), fore), to: mid }
        bones[at + HAND] = { m: handTurn, to: wrist }
        FINGER.forEach((q, k) => {
            const bend3 = hand.shape[k]!, h = mirror(q.hinge, side), hingeAxis: Vec3 = [h[0] * s, h[1] * s, h[2] * s]
            const spread = k === 0 ? around(unit3(arm), s * bend3[0]!) : around(palm, s * bend3[0]!)
            let m = mulTurn(handTurn, spread), parent = at + HAND, from = bones[parent]!
            for (let j = 0; j < 3; j++) {
                const bone = at + FINGERS + k * 3 + j, to = reach(from, parent, bone)
                // The first joint of a thumb bends less than its other two.
                const angle = k === 0 ? (j === 0 ? 0.35 * bend3[1]! : bend3[j]!) : bend3[j + 1]!
                m = mulTurn(m, around(hingeAxis, angle))
                bones[bone] = from = { m, to }
                parent = bone
            }
        })
        // A leg. The knee goes where the foot points.
        const hip = add3(body.hips, turned(pelvis, sub3(joint[at + THIGH]!, joint[PELVIS]!))), foot = body.feet[side], footTurn = leanTurn(foot.pitch, foot.roll, foot.turn)
        const ankle = add3(foot.at, turned(footTurn, [0, 0, f.ankle])), front: Vec3 = [Math.sin(foot.turn), -Math.cos(foot.turn), 0]
        const leg = twoBones(hip, ankle, f.thigh, f.shin, foot.knee ?? kneeOf(foot, body.pelvis, side))
        const bow = unit3(add3(sub3(leg.mid, mix3(hip, leg.end, 0.5)), front, 0.015))
        // At rest the shin is not on one line with the thigh.
        const r1 = unit3(sub3(joint[at + SHIN]!, joint[at + THIGH]!)), r2 = unit3(sub3(joint[at + FOOT]!, joint[at + SHIN]!))
        bones[at + THIGH] = { m: aimTurn(r1, [0, -1, 0], unit3(sub3(leg.mid, hip)), bow), to: hip }
        bones[at + SHIN] = { m: aimTurn(r2, [0, -1, 0], unit3(sub3(leg.end, leg.mid)), bow), to: leg.mid }
        bones[at + FOOT] = { m: footTurn, to: leg.end }
        bones[at + TOE] = { m: mulTurn(footTurn, leanTurn(-foot.toes)), to: reach({ m: footTurn, to: leg.end }, at + FOOT, at + TOE) }
        elbows.push(mid); wrists.push(wrist); palms.push(add3(wrist, turned(handTurn, arm), f.grip)); knees.push(leg.mid); ankles.push(leg.end); shoulders.push(shoulder)
        const thighWay = turned(backTurn(pelvis), unit3(sub3(leg.mid, hip)))
        bends.push(ramp(bendOf(shoulder, mid, wrist), 0.15, 1.9), ramp(bendOf(hip, leg.mid, leg.end), 0.15, 1.8), ramp(Math.atan2(-thighWay[1], -thighWay[2]), 0.1, 1.5), ramp(want[2], -0.75, 0.7))
    }
    return { bones, bends, joints: { elbows, wrists, palms, knees, ankles, shoulders } }
}

/**
 * The hands of a pose as its bones have them. A hand that goes on from its arm and one with directions of its own are
 * then the same kind of thing, so one can go to the other with no jump at its start and at its end.
 */
export function handsOf(body: BodyPose, f: Frame3D): readonly [HandPose, HandPose] {
    if (body.hands.every((h) => h.arm)) return body.hands
    const { bones, joints } = bend(body, f)
    return ([0, 1] as const).map((side): HandPose => {
        const fore = backTurn(bones[sideBone(side, FORE)]!.m), elbow = joints.elbows[side]!, upper = sub3(elbow, joints.shoulders[side]!), hand = body.hands[side]
        const way = unit3(sub3(joints.palms[side]!, joints.shoulders[side]!))
        return hand.arm ? hand : { at: joints.palms[side]!, elbow: unit3(add3(upper, way, -dot3(upper, way))), shape: hand.shape, arm: { wrist: mulTurn(fore, bones[sideBone(side, HAND)]!.m), hinge: turned(fore, unit3(cross3(upper, sub3(joints.palms[side]!, elbow)))), goal: hand.at } }
    }) as unknown as readonly [HandPose, HandPose]
}
/** The hand that is a part of the way from one to another, where both are as the bones have them. */
export const mixHands = (a: HandPose, b: HandPose, u: number): HandPose => ({
    at: mix3(a.at, b.at, u), elbow: mixWay(a.elbow!, b.elbow!, u), shape: a.shape.map((f, i) => f.map((v, j) => v + (b.shape[i]![j]! - v) * u)) as unknown as HandShape,
    arm: { wrist: mixTurn(a.arm!.wrist, b.arm!.wrist, u), hinge: mixWay(a.arm!.hinge, b.arm!.hinge, u), goal: mix3(a.arm!.goal, b.arm!.goal, u) },
})
/** A direction between two directions. */
export function mixWay(a: Vec3, b: Vec3, u: number): Vec3 {
    const p = unit3(a), q = unit3(b), angle = Math.acos(clamp(dot3(p, q), -1, 1))
    let axis = cross3(p, q)
    if (len3(axis) < 1e-4) axis = cross3(p, Math.abs(p[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])
    return turned(around(unit3(axis), angle * u), p)
}
