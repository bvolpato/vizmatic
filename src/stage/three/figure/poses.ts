/** Poses of a person by name, what is between two poses, and how a person walks. */
import { clamp, lerp } from '../../numbers'
import { add3, len3, mix3, ramp, sub3, unit3 } from '../field'
import type { Pose3D } from '../mesh'
import type { Vec3 } from '../index'
import { HANDS, type HandName } from './hand'
import { FIRST, handsOf, kneeOf, leanTurn, mixHands, mixWay, turned, type BodyPose, type FootPose, type Frame3D, type HandPose, type HandShape } from './skeleton'

export type PoseName = 'stand' | 'walk' | 'run' | 'sit' | 'type' | 'write' | 'reach' | 'point' | 'present' | 'carry' | 'read' | 'phone' | 'think' | 'talk' | 'wave' | 'cheer' | 'look up' | 'push' | 'climb' | 'kneel' | 'lie'
export const POSES: readonly PoseName[] = ['stand', 'walk', 'run', 'sit', 'type', 'write', 'reach', 'point', 'present', 'carry', 'read', 'phone', 'think', 'talk', 'wave', 'cheer', 'look up', 'push', 'climb', 'kneel', 'lie']

export interface FigureHand {
    /** The place of the palm, in meters of a person of 1.75 m, from the middle between the feet. The person looks to -y, and its left side is +x. */
    at?: Vec3
    /** Which way the elbow goes. */
    elbow?: Vec3
    /** Which way the fingers point, and which way the palm looks. */
    fingers?: Vec3
    palm?: Vec3
    /** How the hand is held: 'rest', 'open', 'fist', 'hold', 'grip', 'point', 'pinch', 'type' or 'thumb'. */
    shape?: HandName | HandShape
}
export interface FigureFoot {
    /** The place of the sole under the ankle. */
    at?: Vec3
    /** How far it is turned to the left, in radians. */
    turn?: number
    /** How far the toes are down, in radians. */
    pitch?: number
    roll?: number
    /** How far the toes are bent up, in radians. */
    toes?: number
    /** Which way the knee goes. */
    knee?: Vec3
}
/** A pose by its joints: a pose by name, and what is different. */
export interface FigurePose {
    /** The pose that this one starts from. Defaults to 'stand'. */
    base?: PoseName
    /** Where a pose that moves is in its cycle, in cycles: a step of each foot of a walk, or a turn of the hands of 'talk'. */
    phase?: number
    /** How high a seat is, in meters of the scene, for 'sit', 'type' and 'write'. Defaults to 0.46. */
    seat?: number
    /** How high a desk is, in meters of the scene, for 'type' and 'write'. Defaults to 0.74. */
    desk?: number
    /** The place of the hips. [0, 0, 0.97] stands. */
    hips?: Vec3
    /** Lean forward, lean to the left, and turn to the left, in radians: of the hips, of the chest, and of the head. */
    pelvis?: Vec3
    chest?: Vec3
    head?: Vec3
    leftHand?: FigureHand
    rightHand?: FigureHand
    leftFoot?: FigureFoot
    rightFoot?: FigureFoot
}
/** What a pose needs to know of a person: the scale, how much longer its legs are than those of a person of 1.75 m, and its bones. */
export interface Person { readonly scale: number; readonly rise: number; readonly stoop: number; readonly frame: Frame3D }
export const ANYONE: Person = { scale: 1, rise: 0, stoop: 0, frame: FIRST }
/** Two poses and how far it is from the first to the second. `blendPoses` makes one. */
export interface PoseBlend { readonly from: PoseLike; readonly to: PoseLike; readonly u: number }
/** A pose by its name, by its joints, or between two poses. */
export type PoseLike = PoseName | FigurePose | PoseBlend | BodyPose

const TAU = Math.PI * 2
const hand = (at: Vec3, shape: HandName = 'rest', o: Omit<FigureHand, 'at' | 'shape'> = {}): HandPose => ({ at, ...o, shape: HANDS[shape] })
const foot = (at: Vec3, turn = 0, o: Omit<FigureFoot, 'at' | 'turn'> = {}): FootPose => ({ at, turn, pitch: 0, roll: 0, toes: 0, ...o })

/** A foot of a walk for its place in a cycle: how far it is in front of the hips, how high, and how it is turned. The cycle starts where its heel meets the floor. */
export interface Gait { /** The part of a cycle that a foot is on the floor. */ duty: number; /** The length of one step. */ step: number; run: number }
export const WALK: Gait = { duty: 0.61, step: 0.7, run: 0 }, RUN: Gait = { duty: 0.34, step: 1.15, run: 1 }
/** How a foot rolls over the floor and swings. `u` is from 0 to 1 over the stand, and from 1 to 2 over the swing. */
function rolls(u: number, run: number): { pitch: number; toes: number; lift: number; way: number } {
    if (u < 1) {
        const strike = (1 - ramp(u, 0, 0.16)) * lerp(0.32, 0.08, run), off = ramp(u, 0.62, 1) * lerp(0.72, 0.85, run)
        return { pitch: off - strike, toes: off, lift: 0, way: 0 }
    }
    const s = u - 1, e = s * s * (3 - 2 * s), up = lerp(0.085 * Math.sin(Math.PI * Math.pow(s, 0.8)) * (1 - 0.35 * s), 0.46 * Math.pow(Math.sin(Math.PI * Math.pow(s, 0.8)), 1.3), run)
    const pitch = lerp(lerp(0.72, 0.85, run), -lerp(0.32, 0.08, run), ramp(s, 0.05, 0.85)) + run * 0.5 * Math.sin(Math.PI * Math.pow(s, 0.7)) * (1 - s)
    return { pitch, toes: lerp(0.72, 0.85, run) * clamp(1 - s * 3), lift: up, way: lerp(e, e - 0.12 * Math.sin(Math.PI * s * 1.2) * (1 - s), run) }
}
const BALL = 0.137, HEEL = 0.07, TIP = 0.07
/** How high the sole under the ankle must be, so that no part of the foot is under the floor. */
const clear = (pitch: number, toes: number): number => (pitch > 0 ? BALL * Math.sin(pitch) + Math.max(0, TIP * Math.sin(pitch - toes)) : HEEL * Math.sin(-pitch))
/** Where the sole under the ankle is when the foot has rolled: it turns around the ball, or around the heel. */
const rolled = (pitch: number): readonly [forward: number, up: number] => (pitch > 0 ? [BALL * (1 - Math.cos(pitch)), BALL * Math.sin(pitch)] : [-HEEL * (1 - Math.cos(pitch)), HEEL * Math.sin(-pitch)])
/** The trunk and the arms of a walk at a place of its cycle, where the cycle starts when the heel of the right foot meets the floor. */
function gaitBody(phase: number, g: Gait, amount: number, p: Person): Pick<BodyPose, 'hips' | 'pelvis' | 'chest' | 'head' | 'hands'> {
    const a = phase * TAU, run = g.run, k = amount, swing = Math.cos(a), bob = Math.cos(2 * a)
    const hips: Vec3 = [-lerp(0.02, 0.01, run) * Math.sin(a + 0.5) * k, lerp(0, 0.02, run) * k, 0.968 + p.rise - lerp(0.016, 0.05, run) * k - lerp(0.018, 0.0, run) * bob * k + run * 0.045 * Math.cos(2 * a - 1.7) * k]
    // A shoulder goes forward with the other foot.
    const pelvis: Vec3 = [lerp(0.04, 0.16, run) * k, 0.03 * Math.sin(a + 0.5) * k, lerp(0.13, 0.18, run) * swing * k], chest: Vec3 = [(lerp(0.05, 0.2, run)) * k + p.stoop, -0.02 * Math.sin(a + 0.5) * k, -lerp(0.12, 0.26, run) * swing * k], head: Vec3 = [lerp(0.03, 0.06, run) * k - 0.3 * p.stoop, 0, -0.02 * swing * k]
    const arm = (s: number): HandPose => {
        const w = s * swing * k, trunk = leanTurn(...(chest as [number, number, number])), base: Vec3 = [hips[0], hips[1], hips[2] + 0.1]
        const walk: Vec3 = [s * (0.203 - 0.03 * Math.max(0, w)), -0.025 - 0.24 * w, -0.268 + 0.04 * w * w + 0.055 * Math.max(0, w)], running: Vec3 = [s * (0.2 - 0.09 * Math.max(0, w)), -0.2 - 0.2 * w, 0.02 + 0.17 * Math.max(0, w) + 0.02 * Math.max(0, -w)]
        return { at: add3(base, turned(trunk, mix3(walk, running, run))), elbow: turned(trunk, [0.35 * s, 1, -0.55]), shape: run > 0.5 ? HANDS.hold : HANDS.rest }
    }
    return { hips, pelvis, chest, head, hands: [arm(1), arm(-1)] }
}
/** A walk or a run that stays at its place. */
function gait(phase: number, g: Gait, p: Person): BodyPose {
    const legs = 1 + p.rise / 0.97, feet = ([0.5, 0] as const).map((off, i): FootPose => {
        const s = i === 0 ? 1 : -1, c = (((phase + off) % 1) + 1) % 1, u = c < g.duty ? c / g.duty : 1 + (c - g.duty) / (1 - g.duty), r = rolls(u, g.run), reach = g.step * g.duty * legs
        const [forward, up] = rolled(r.pitch), f = (u < 1 ? lerp(reach, -reach, u) : lerp(-reach, reach, r.way)) + (u < 1 ? forward : lerp(rolled(lerp(0.72, 0.85, g.run))[0], 0, u - 1)) - 0.02
        return foot([s * lerp(0.085, 0.06, g.run), -f, (u < 1 ? up : Math.max(r.lift, clear(r.pitch, r.toes))) * legs], s * 0.1, { pitch: r.pitch, toes: r.toes })
    })
    return { ...gaitBody(phase, g, 1, p), feet: feet as unknown as readonly [FootPose, FootPose] }
}

/** A pose by name. */
function named(name: PoseName, o: FigurePose, p: Person): BodyPose {
    const phase = o.phase ?? 0, up = p.rise, seat = (o.seat ?? 0.46) / p.scale + 0.105, desk = (o.desk ?? 0.74) / p.scale, st = p.stoop
    const high = (v: Vec3, k = 1): Vec3 => [v[0], v[1], v[2] + up * k]
    const still: BodyPose = {
        hips: high([0.016, 0, 0.966]), pelvis: [0.0, 0.028, 0.03], chest: [0.015 + st, -0.02, -0.02], head: [0.03 - 0.4 * st, 0.012, 0.04],
        hands: [hand(high([0.212, -0.035, 0.8]), 'rest', { elbow: [0.35, 1, -0.2] }), hand(high([-0.203, -0.06, 0.806]), 'rest', { elbow: [-0.35, 1, -0.2] })],
        feet: [foot([0.098, -0.005, 0], 0.16), foot([-0.112, -0.03, 0], -0.3)],
    }
    const sitting: BodyPose = {
        hips: [0, 0, seat], pelvis: [-0.06, 0, 0], chest: [0.06 + st, 0, 0], head: [0.06 - 0.4 * st, 0, 0.05],
        hands: [hand([0.135, -0.34, seat + 0.065], 'rest', { fingers: [-0.2, -0.95, -0.2], palm: [0, -0.1, -1], elbow: [0.8, 0.5, -0.2] }), hand([-0.14, -0.31, seat + 0.07], 'rest', { fingers: [0.25, -0.95, -0.15], palm: [0, -0.1, -1], elbow: [-0.8, 0.5, -0.2] })],
        feet: [foot([0.115, -0.45 + 0.1 * Math.max(0, 0.5 - seat), 0], 0.12), foot([-0.12, -0.4 + 0.1 * Math.max(0, 0.5 - seat), 0], -0.14)],
    }
    switch (name) {
        case 'stand': return still
        case 'walk': return gait(phase, WALK, p)
        case 'run': return gait(phase, RUN, p)
        case 'sit': return sitting
        case 'type': {
            // Each hand has its own beat, so that the keys do not go down as one.
            const tap = (s: number) => 0.005 * Math.sin(phase * TAU * (s > 0 ? 2.3 : 2.9) + s) , drift = (s: number) => 0.02 * Math.sin(phase * TAU * 0.31 + s * 2)
            const typing = (s: number): HandShape => { const base = HANDS.type; return base.map((f, i) => f.map((v, j) => (i > 0 && j === 1 ? v + 0.22 * Math.max(0, Math.sin(phase * TAU * 2.6 + i * 2.1 + s)) : v))) as unknown as HandShape }
            return { ...sitting, hips: [0, 0.01, seat], pelvis: [0.02, 0, 0], chest: [0.12 + st, 0, 0], head: [0.2 - 0.4 * st, 0, 0.03], hands: ([1, -1] as const).map((s): HandPose => ({ at: [s * (0.105 + drift(s)), -0.392, desk + 0.058 + tap(s)], fingers: [-s * 0.22, -1, -0.12], palm: [0, 0.1, -1], elbow: [s * 0.7, 0.55, -0.8], shape: typing(s) })) as unknown as readonly [HandPose, HandPose] }
        }
        case 'write': return { ...sitting, hips: [0, 0.01, seat], pelvis: [0.06, 0, 0], chest: [0.2 + st, 0, 0.08], head: [0.42, 0.06, -0.05], hands: [hand([0.16, -0.36, desk + 0.035], 'open', { fingers: [-0.75, -0.65, 0], palm: [0, 0, -1], elbow: [0.9, 0.4, -0.4] }), { at: [-0.1 + 0.03 * Math.sin(phase * TAU * 0.23), -0.35, desk + 0.05 + 0.004 * Math.sin(phase * TAU * 2.1)], fingers: [0.35, -0.85, -0.35], palm: [0.75, 0, -0.65], elbow: [-0.9, 0.5, -0.4], shape: HANDS.pinch }] }
        case 'reach': return { ...still, hips: high([-0.01, -0.03, 0.962]), pelvis: [0.08, -0.03, 0.12], chest: [0.14, -0.04, 0.3], head: [-0.08, 0.02, 0.1], hands: [hand(high([0.25, 0.03, 0.86]), 'rest'), hand(high([-0.16, -0.6, 1.5]), 'hold', { fingers: [0.05, -1, 0.15], palm: [0.6, 0, -0.5], elbow: [-0.5, 0.3, -1] })], feet: [foot([0.1, 0.16, 0.028], 0.2, { pitch: 0.2, toes: 0.2 }), foot([-0.1, -0.13, 0], -0.06)] }
        case 'point': return { ...still, chest: [st, -0.02, 0.16], head: [0.0, 0.02, -0.12], hands: [hand(high([0.21, -0.02, 0.803]), 'rest'), hand(high([-0.33, -0.6, 1.4]), 'point', { fingers: [-0.18, -1, 0.02], palm: [0.45, 0, -1], elbow: [-0.7, 0.3, -1] })] }
        case 'present': return { ...still, chest: [-0.02 + st, 0.02, 0.05], head: [0.02, -0.03, 0.12], hands: [hand(high([0.44, -0.3, 1.16]), 'open', { fingers: [0.75, -0.7, 0.18], palm: [0.15, -0.35, 1], elbow: [0.5, 0.6, -1] }), hand(high([-0.203, -0.05, 0.806]), 'rest')] }
        case 'carry': return { ...still, hips: high([0, 0.02, 0.962]), pelvis: [-0.03, 0, 0], chest: [-0.09 + st, 0, 0], head: [0.08, 0, 0], hands: ([1, -1] as const).map((s) => hand(high([s * 0.2, -0.33, 1.03]), 'open', { fingers: [-s * 0.15, -1, 0], palm: [-s, -0.05, 0.25], elbow: [s * 0.5, 1, -0.6] })) as unknown as readonly [HandPose, HandPose], feet: [foot([0.115, -0.02, 0], 0.14), foot([-0.115, 0.01, 0], -0.16)] }
        case 'read': return { ...still, chest: [0.05 + st, 0, 0], head: [0.4, 0, 0.02], hands: ([1, -1] as const).map((s) => hand(high([s * 0.125, -0.3, 1.2]), 'hold', { fingers: [-s * 0.35, -0.75, 0.6], palm: [-s * 0.5, 0.45, 0.75], elbow: [s * 0.5, 0.7, -1] })) as unknown as readonly [HandPose, HandPose] }
        case 'phone': return { ...still, chest: [0.06 + st, 0, 0.04], head: [0.42, 0.02, -0.06], hands: [hand(high([0.21, -0.03, 0.803]), 'rest'), hand(high([-0.06, -0.27, 1.22]), 'hold', { fingers: [0.35, -0.35, 0.85], palm: [0.45, 0.75, 0.25], elbow: [-0.45, 0.6, -1] })] }
        case 'think': return { ...still, chest: [0.04 + st, 0.02, 0.02], head: [0.13, -0.06, 0.1], hands: [hand(high([-0.1, -0.21, 1.1]), 'rest', { fingers: [-1, -0.05, 0.1], palm: [0, 0.7, 0.6], elbow: [0.9, 0.2, -0.7] }), hand(high([-0.03, -0.135, 1.468]), 'fist', { fingers: [0.35, -0.2, 0.75], palm: [0.5, 0.75, 0.1], elbow: [-0.35, -0.35, -1] })] }
        case 'talk': {
            const beat = (s: number, q: number) => Math.sin(phase * TAU + q) * 0.5 + 0.5 * Math.sin(phase * TAU * 0.53 + q * 2 + s)
            return { ...still, chest: [0.02 + st, 0.01, 0.05 * beat(1, 0)], head: [0.03 + 0.03 * beat(1, 1), 0.02, 0.1 * beat(-1, 2)], hands: ([1, -1] as const).map((s) => hand(high([s * (0.19 + 0.05 * beat(s, s)), -0.33 - 0.04 * beat(s, 1 + s), 1.12 + 0.09 * beat(s, s * 2)]), 'open', { fingers: [-s * (0.25 - 0.2 * beat(s, 3)), -1, 0.25 + 0.2 * beat(s, s)], palm: [-s * 0.75, 0.1, 0.6 + 0.3 * beat(s, 2)], elbow: [s * 0.5, 0.8, -1] })) as unknown as readonly [HandPose, HandPose] }
        }
        case 'wave': { const w = Math.sin(phase * TAU); return { ...still, chest: [st, 0.03, 0], head: [0, 0.03, -0.05], hands: [hand(high([0.21, -0.03, 0.803]), 'rest'), hand(high([-0.43 - 0.09 * w, -0.16, 1.66 - 0.02 * Math.abs(w)]), 'open', { fingers: [-0.1 - 0.5 * w, -0.05, 1], palm: [0.1, -1, 0], elbow: [-1, 0.1, -0.7] })] } }
        case 'cheer': return { ...still, hips: high([0, 0, 0.97]), pelvis: [-0.02, 0, 0], chest: [-0.12, 0, 0], head: [-0.28, 0, 0], hands: ([1, -1] as const).map((s) => hand(high([s * (0.42 + 0.02 * Math.sin(phase * TAU)), -0.08, 1.84 + 0.04 * Math.sin(phase * TAU * 2)]), 'fist', { elbow: [s, -0.2, -0.3] })) as unknown as readonly [HandPose, HandPose] }
        case 'look up': return { ...still, pelvis: [-0.03, 0.02, 0], chest: [-0.13, -0.02, 0.02], head: [-0.62, 0.0, 0.08] }
        case 'push': {
            const s = Math.sin(phase * TAU) * 0.02
            return { hips: high([0, -0.05 + s, 0.85]), pelvis: [0.42, 0, 0], chest: [0.52, 0, 0], head: [0.1, 0, 0], hands: ([1, -1] as const).map((k) => hand([k * 0.2, -0.74, 1.24 + up], 'open', { fingers: [-k * 0.12, -0.25, 1], palm: [0, -1, -0.1], elbow: [k * 0.9, 0.3, -0.9] })) as unknown as readonly [HandPose, HandPose], feet: [foot([0.11, -0.22, 0], 0.08), foot([-0.11, 0.46, 0.075], -0.08, { pitch: 0.6, toes: 0.5 })] }
        }
        case 'climb': {
            // A ladder is 0.34 m before the person, and a rung is 0.3 m higher than the one below it.
            const c = ((phase % 1) + 1) % 1, go = (q: number) => { const u = ((q % 1) + 1) % 1; return u < 0.5 ? ramp(u, 0, 0.42) * 0.6 : 0.6 - 0.6 * (u - 0.5) * 2 }, drop = (q: number) => go(q) - 0.3
            const limb3 = (s: number, q: number): HandPose => hand([s * 0.2, -0.36, 1.62 + up + drop(q) * 0.9], 'grip', { fingers: [0, -1, 0.15], palm: [0, -0.25, -1], elbow: [s * 0.8, 0.2, -0.9] })
            const step = (s: number, q: number): FootPose => foot([s * 0.12, -0.27, 0.33 + drop(q) * 0.9], s * 0.06, { pitch: -0.05, knee: [s * 0.45, -1, 0.3] })
            return { hips: [0.02 * Math.sin(c * TAU), -0.03, 0.965 + up], pelvis: [0.06, 0.03 * Math.sin(c * TAU), 0], chest: [0.05, -0.02 * Math.sin(c * TAU), 0.05 * Math.cos(c * TAU)], head: [-0.3, 0, 0], hands: [limb3(1, c), limb3(-1, c + 0.5)], feet: [step(1, c + 0.5), step(-1, c)] }
        }
        case 'kneel': return { ...still, hips: [0, 0.04, 0.56 + up * 0.5], pelvis: [0.06, 0, 0], chest: [0.16 + st, 0, 0.04], head: [0.22, 0, 0], hands: [hand([0.13, -0.33, 0.66 + up * 0.5], 'rest', { fingers: [-0.3, -0.9, -0.3], palm: [0, -0.2, -1], elbow: [0.8, 0.5, 0] }), hand([-0.2, -0.22, 0.42 + up * 0.5], 'rest')], feet: [foot([0.11, -0.4, 0], 0.08), foot([-0.1, 0.42, 0.115], 0, { pitch: 1.15, toes: 1.0, knee: [-0.1, -1, -0.6] })] }
        case 'lie': return { hips: [0, 0, 0.125], pelvis: [-1.56, 0, 0], chest: [-1.53, 0, 0.0], head: [-1.36, 0.0, 0.12], hands: [hand([0.27, -0.06, 0.06], 'rest', { fingers: [0.1, -1, -0.02], palm: [-0.4, 0, -1], elbow: [1, 0.2, -0.1] }), hand([-0.14, 0.16, 0.265], 'rest', { fingers: [0.9, -0.2, 0.05], palm: [0, 0, -1], elbow: [-1, 0, -0.3] })], feet: [foot([0.13, -0.97 - up, 0.1], 0.0, { pitch: -1.42, roll: 0.3, knee: [0.3, 0, 1] }), foot([-0.12, -0.97 - up, 0.1], 0.0, { pitch: -1.45, roll: -0.35, knee: [-0.3, 0, 1] })] }
    }
}
const isBody = (value: object): value is BodyPose => 'hands' in value && 'feet' in value
export const shown = (value: unknown): string => { if (typeof value === 'number') return String(value); if (typeof value === 'function') return 'a function'; if (Array.isArray(value) && value.length > 0 && value.every((v) => typeof v === 'number')) return `[${value.join(',')}]`; try { return JSON.stringify(value)?.slice(0, 60) ?? String(value) } catch { return String(value) } }
export const isVec = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every((q) => Number.isFinite(q))
const PARTS = ['base', 'phase', 'seat', 'desk', 'hips', 'pelvis', 'chest', 'head', 'leftHand', 'rightHand', 'leftFoot', 'rightFoot'] as const
const HAND_PARTS = ['at', 'elbow', 'fingers', 'palm', 'shape'], FOOT_PARTS = ['at', 'turn', 'pitch', 'roll', 'toes', 'knee']
const say = (name: string, value: unknown, give: string): never => { throw new Error(`figure3d: ${name} is ${shown(value)}. Give ${give}`) }
/** Check the names of an object. */
export function known(what: string, value: object, names: readonly string[]): void {
    const unknown = Object.keys(value).find((key) => !names.includes(key))
    if (unknown) throw new Error(`figure3d: ${what} has no part ${shown(unknown)}. Give one of ${names.join(', ')}`)
}

const shapeOf = (shape: HandName | HandShape): HandShape => {
    if (Array.isArray(shape) && shape.length === 5 && shape.every((f, k) => Array.isArray(f) && f.length === (k === 0 ? 3 : 4) && f.every((v) => Number.isFinite(v)))) return shape as HandShape
    const found = typeof shape === 'string' && Object.hasOwn(HANDS, shape) ? HANDS[shape] : undefined
    return found ?? say('the shape of a hand', shape, `one of ${Object.keys(HANDS).join(', ')}`)
}
/** What changes of a hand, checked. `name` is where it was said. */
export function handChange(name: string, change: FigureHand, more: readonly string[] = []): FigureHand {
    if (!change || typeof change !== 'object' || Array.isArray(change)) say(name, change, "a place of the palm and more, such as { at: [0.2, -0.4, 1.1], shape: 'open' }")
    known(name, change, [...HAND_PARTS, ...more])
    for (const key of ['at', 'elbow', 'fingers', 'palm'] as const) { const v = change[key]; if (v !== undefined && !isVec(v)) say(`${name}.${key}`, v, key === 'at' ? 'a place [x, y, z]' : 'a direction [x, y, z]'); if (v !== undefined && key !== 'at' && len3(v) < 1e-9) say(`${name}.${key}`, v, 'a direction that is not zero') }
    return change
}
function footChange(name: string, change: FigureFoot | undefined): FigureFoot | undefined {
    if (change === undefined) return change
    if (!change || typeof change !== 'object' || Array.isArray(change)) say(name, change, 'a place of the sole and more, such as { at: [0.1, 0, 0], turn: 0.2 }')
    known(name, change, FOOT_PARTS)
    for (const key of ['at', 'knee'] as const) if (change[key] !== undefined && !isVec(change[key])) say(`${name}.${key}`, change[key], key === 'at' ? 'a place [x, y, z]' : 'a direction [x, y, z]')
    for (const key of ['turn', 'pitch', 'roll', 'toes'] as const) if (change[key] !== undefined && !Number.isFinite(change[key])) say(`${name}.${key}`, change[key], 'a turn in radians')
    return change
}
export function withHand(pose: HandPose, change: FigureHand | undefined): HandPose {
    if (!change) return pose
    const { shape, ...rest } = change, moved = change.at !== undefined
    // A hand at a new place does not keep the directions that fit the old place.
    return { ...(moved ? { at: change.at!, shape: pose.shape, elbow: pose.elbow } : pose), ...rest, ...(shape ? { shape: shapeOf(shape) } : {}) }
}
/** All joints of a pose, for a person. */
export function resolvePose(pose: PoseLike, p: Person = ANYONE): BodyPose {
    if (typeof pose === 'string') pose = { base: pose }
    if (!pose || typeof pose !== 'object' || Array.isArray(pose)) throw new Error(`figure3d: the pose is ${shown(pose)}. Give a name, such as 'stand', 'walk' or 'type', joints, such as { base: 'sit', head: [0.2, 0, 0] }, or a function of the time that gives one`)
    if (isBody(pose)) return pose
    if ('from' in pose) {
        if (!Number.isFinite(pose.u)) say('u of a blend', pose.u, 'how far it is from the first pose to the second, from 0 to 1')
        return mixPoses(resolvePose(pose.from, p), resolvePose(pose.to, p), pose.u, p)
    }
    known('a pose', pose, PARTS)
    const base = pose.base ?? 'stand'
    if (!POSES.includes(base)) throw new Error(`figure3d: there is no pose ${shown(base)}. Give one of ${POSES.join(', ')}`)
    for (const key of ['phase', 'seat', 'desk'] as const) if (pose[key] !== undefined && !Number.isFinite(pose[key])) say(`${key} of a pose`, pose[key], key === 'phase' ? 'a count of cycles' : 'a height in meters')
    for (const key of ['hips', 'pelvis', 'chest', 'head'] as const) if (pose[key] !== undefined && !isVec(pose[key])) say(`${key} of a pose`, pose[key], key === 'hips' ? 'a place [x, y, z]' : '[lean forward, lean to the left, turn to the left] in radians')
    const from = named(base, pose, p), hand = (key: 'leftHand' | 'rightHand') => (pose[key] === undefined ? undefined : handChange(`pose.${key}`, pose[key]!))
    return {
        hips: pose.hips ?? from.hips, pelvis: pose.pelvis ?? from.pelvis, chest: pose.chest ?? from.chest, head: pose.head ?? from.head,
        hands: [withHand(from.hands[0], hand('leftHand')), withHand(from.hands[1], hand('rightHand'))],
        feet: [{ ...from.feet[0], ...footChange('pose.leftFoot', pose.leftFoot) }, { ...from.feet[1], ...footChange('pose.rightFoot', pose.rightFoot) }],
    }
}
const mixFoot = (a: FootPose, b: FootPose, u: number, ka: Vec3, kb: Vec3): FootPose => ({ at: mix3(a.at, b.at, u), turn: lerp(a.turn, b.turn, u), pitch: lerp(a.pitch, b.pitch, u), roll: lerp(a.roll, b.roll, u), toes: lerp(a.toes, b.toes, u), ...(a.knee || b.knee ? { knee: mixWay(ka, kb, u) } : {}) })
export function mixPoses(a: BodyPose, b: BodyPose, u: number, p: Person): BodyPose {
    if (u <= 0) return a
    if (u >= 1) return b
    const from = handsOf(a, p.frame), to = handsOf(b, p.frame), foot = (k: 0 | 1) => mixFoot(a.feet[k], b.feet[k], u, a.feet[k].knee ?? kneeOf(a.feet[k], a.pelvis, k), b.feet[k].knee ?? kneeOf(b.feet[k], b.pelvis, k))
    return { hips: mix3(a.hips, b.hips, u), pelvis: mix3(a.pelvis, b.pelvis, u), chest: mix3(a.chest, b.chest, u), head: mix3(a.head, b.head, u), hands: [mixHands(from[0], to[0], u), mixHands(from[1], to[1], u)], feet: [foot(0), foot(1)] }
}

// ── A walk along a path ─────────────────────────────────────────────────────

export interface WalkOptions {
    /** When the walk starts, in seconds of the film. Defaults to 0. */
    from?: number
    /** When the walk ends. Without it, the steps take 0.52 seconds each, or 0.36 for a run. */
    to?: number
    /** Run, and not walk. */
    run?: boolean
    /** The size of the person that walks, where 1 is a person of 1.75 m. `figure3d` gives its own, so a film does not need it. */
    scale?: number
    /** What the arms do: a pose whose hands stay before the chest, such as 'carry' or 'phone'. Without it, they swing. */
    arms?: PoseLike
}
/** A walk: where the person is, and its pose, at each time. */
export interface Walk3D {
    readonly from: number
    readonly to: number
    /** The length of its way in meters, and its count of steps. */
    readonly length: number
    readonly steps: number
    readonly place: (time: number) => Pose3D
    readonly pose: (time: number, person?: Person) => BodyPose
    /** The walk on the same way in the same time, for a person of another size. */
    readonly sized: (scale: number) => Walk3D
}
const WALK_KEYS = ['from', 'to', 'run', 'scale', 'arms']

/** A part of a walk that has no sharp corner: beats of steps, with the two feet together at its start and at its end. */
interface Leg { readonly beats: number; readonly steps: number; readonly length: number; spot(b: number): { p: Vec3; turn: number }; feet(b: number, spot: { p: Vec3; turn: number }): readonly [FootPose, FootPose]; readonly still: boolean; /** The beat at each point of a path. */ readonly reaches: readonly number[] }

/** A walk along points of the floor. Each foot stays where it is put until it leaves the floor. */
export function makeWalk(points: readonly Vec3[], o: WalkOptions = {}): Walk3D {
    if (!Array.isArray(points) || points.length < 2 || !points.every(isVec)) throw new Error(`walk3d: the path is ${shown(points)}. Give two or more points of the floor, such as [[0, 0, 0], [3, 0, 0]]`)
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error(`walk3d: the options are ${shown(o)}. Give an object, such as { from: 1, to: 4 }`)
    const unknown = Object.keys(o).find((key) => !WALK_KEYS.includes(key))
    if (unknown) throw new Error(`walk3d: there is no option ${shown(unknown)}. Give one of ${WALK_KEYS.join(', ')}`)
    for (const key of ['from', 'to'] as const) if (o[key] !== undefined && !Number.isFinite(o[key])) throw new Error(`walk3d: ${key} is ${shown(o[key])}. Give a time in seconds of the film`)
    const size = o.scale ?? 1, g = o.run ? RUN : WALK
    if (!(Number.isFinite(size) && size >= 0.2 && size <= 3)) throw new Error(`walk3d: scale is ${shown(o.scale)}. Give the size of the person from 0.2 to 3, where 1 is a person of 1.75 m`)
    // A point that comes again is one point. At a sharp corner, the person stops and turns on the spot.
    const way = points.filter((q, k) => k === 0 || len3(sub3(q, points[k - 1]!)) > 1e-3), parts: Vec3[][] = [[way[0]!]]
    for (let k = 1; k < way.length; k++) {
        parts[parts.length - 1]!.push(way[k]!)
        if (k + 1 < way.length && sharp(way[k - 1]!, way[k]!, way[k + 1]!)) parts.push([way[k]!])
    }
    // A part that is too short for a step is the end of the part before it, or the start of the one after it.
    for (let k = parts.length - 1; k > 0; k--) if (lengthOf(parts[k]!) < LEAST) { const last = parts[k]![parts[k]!.length - 1]!; parts.splice(k, 1); parts[k - 1]!.splice(-1, 1, last); if (k < parts.length) parts[k]![0] = last }
    if (parts.length > 1 && lengthOf(parts[0]!) < LEAST) { parts[1]![0] = parts[0]![0]!; parts.shift() }
    if (way.length < 2 || lengthOf(parts[0]!) < LEAST) throw new Error('walk3d: the path has no length. Give points that are apart')
    const legs: Leg[] = []
    for (const leg of parts.flatMap((part) => legsOf(part, g, size))) {
        const before = legs[legs.length - 1], from = before?.spot(before.beats), turn = leg.spot(0).turn
        if (from && Math.abs(Math.sin((turn - from.turn) / 2)) > 0.01) legs.push(turnLeg(from.p, from.turn, turn))
        legs.push(leg)
    }
    const total = legs.reduce((sum, leg) => sum + leg.beats, 0), from = o.from ?? 0, beat = o.to !== undefined ? (o.to - from) / total : o.run ? 0.36 : 0.52, to = from + total * beat
    if (!(to > from)) throw new Error(`walk3d: to is ${shown(o.to)} and from is ${shown(from)}. Give an end after the start, in seconds of the film`)
    const at = (time: number): { leg: Leg; b: number } => {
        let b = clamp((time - from) / beat, 0, total), k = 0
        while (k + 1 < legs.length && b > legs[k]!.beats) { b -= legs[k]!.beats; k++ }
        return { leg: legs[k]!, b: Math.min(b, legs[k]!.beats) }
    }
    const place = (time: number): Pose3D => { const { leg, b } = at(time), { p, turn } = leg.spot(b), c = Math.cos(turn), s = Math.sin(turn); return [c, -s, 0, p[0], s, c, 0, p[1], 0, 0, 1, p[2]] }
    const pose = (time: number, person: Person = ANYONE): BodyPose => {
        const { leg, b } = at(time), still = resolvePose('stand', person)
        // The right foot lands at whole steps 1, 3, 5, so the cycle of the arms has its start there.
        const amount = leg.still ? 0 : ramp(b, 0, 0.9) * ramp(b, leg.beats, leg.beats - 0.9), body = gaitBody((b - 1) / 2, g, 1, person), calm = mixPoses(still, { ...body, feet: still.feet }, amount, person), feet = leg.feet(b, leg.spot(b))
        // On the spot, the weight goes from foot to foot.
        const bob = leg.still ? Math.sin(Math.PI * b) ** 2 * ramp(b, 0, 0.5) * ramp(b, leg.beats, leg.beats - 0.5) : 0, hips = add3(calm.hips, [0, 0, -0.02], bob)
        if (o.arms === undefined) return { ...calm, hips, feet }
        // The hands of the other pose, as it has them before its chest.
        const held = resolvePose(o.arms, person), back = leanTurn(...(held.chest as [number, number, number])), to2 = leanTurn(...(calm.chest as [number, number, number]))
        const move = (v: Vec3 | undefined): Vec3 | undefined => v && turned(to2, [back[0] * v[0] + back[3] * v[1] + back[6] * v[2], back[1] * v[0] + back[4] * v[1] + back[7] * v[2], back[2] * v[0] + back[5] * v[1] + back[8] * v[2]]), moved = (q: Vec3): Vec3 => add3(hips, move(sub3(q, held.hips))!)
        const hands = held.hands.map((h): HandPose => ({ ...h, at: moved(h.at), ...(h.fingers ? { fingers: move(h.fingers)! } : {}), ...(h.palm ? { palm: move(h.palm)! } : {}), ...(h.elbow ? { elbow: move(h.elbow)! } : {}), ...(h.arm ? { arm: { ...h.arm, goal: moved(h.arm.goal) } } : {}) })) as unknown as readonly [HandPose, HandPose]
        return { ...calm, hips, hands, feet }
    }
    const walk: Walk3D = { from, to, length: legs.reduce((sum, leg) => sum + leg.length, 0), steps: legs.reduce((sum, leg) => sum + leg.steps, 0), place, pose, sized: (scale) => (scale === size ? walk : makeWalk(points, { ...o, from, to, scale })) }
    return walk
}
/** Is a corner of a path so sharp that a person stops there and turns? */
function sharp(a: Vec3, b: Vec3, c: Vec3): boolean {
    const p = [b[0] - a[0], b[1] - a[1]], q = [c[0] - b[0], c[1] - b[1]]
    return p[0]! * q[0]! + p[1]! * q[1]! < -0.35 * Math.hypot(p[0]!, p[1]!) * Math.hypot(q[0]!, q[1]!)
}
/** The least length of a part of a path, in meters. */
const LEAST = 0.05
const lengthOf = (points: readonly Vec3[]): number => points.reduce((sum, q, k) => (k === 0 ? 0 : sum + len3(sub3(q, points[k - 1]!))), 0)
/** A part of a path as one leg. Where it bends faster than a person can turn, there is a stop. */
function legsOf(points: readonly Vec3[], g: Gait, size: number): Leg[] {
    const leg = straightLeg(points, g, size), limit = (g.run ? 360 : 250) / 180 * Math.PI * (g.run ? 0.36 : 0.52)
    let worst = limit, at = -1
    for (let k = 1; k + 1 < points.length; k++) {
        if (lengthOf(points.slice(0, k + 1)) < LEAST || lengthOf(points.slice(k)) < LEAST) continue
        for (let j = -20; j < 20; j++) { const b = leg.reaches[k]! + j * 0.05; if (b > 0 && b + 0.05 < leg.beats) { const d = leg.spot(b + 0.05).turn - leg.spot(b).turn, rate = Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) / 0.05; if (rate > worst * 1.0001) { worst = rate; at = k } } }
    }
    return at < 0 ? [leg] : [...legsOf(points.slice(0, at + 1), g, size), ...legsOf(points.slice(at), g, size)]
}
const heading = (way: Vec3) => Math.atan2(way[0], -way[1])
/** How far a foot stands from the middle, in meters of a person of 1.75 m, where the person stands still. */
const STAND = [0.098, 0.112] as const

/** A turn on the spot: the feet go around one after the other. */
function turnLeg(p: Vec3, from: number, to: number): Leg {
    const angle = Math.atan2(Math.sin(to - from), Math.cos(to - from)), beats = 1 + Math.max(1, Math.ceil(Math.abs(angle) / (Math.PI / 3) - 1e-6))
    // The foot on the side of the turn goes first. The last two steps bring the two feet together.
    const landed = (side: 0 | 1, n: number): number => { let done = 0; for (let k = 0; k < n; k++) if (footOf(k) === side) done = Math.min(1, (k + 1) / (beats - 1)); return done }, footOf = (k: number): 0 | 1 => ((k + (angle > 0 ? 0 : 1)) % 2) as 0 | 1
    const spot = (b: number) => ({ p, turn: from + angle * smooth(b / beats) })
    return {
        beats, steps: beats, length: 0, still: true, spot, reaches: [],
        feet: (b, { turn }) => ([0, 1] as const).map((side): FootPose => {
            const k = Math.min(beats - 1, Math.floor(b)), u = footOf(k) === side ? smooth(clamp((b - k) / 0.85)) : 0, a = landed(side, k), z = footOf(k) === side ? landed(side, k + 1) : a, h = from + angle * lerp(a, z, u) - turn, sideways = side === 0 ? 1 : -1, wide = STAND[side] * sideways, up = Math.sin(Math.PI * u)
            return foot([Math.cos(h) * wide, Math.sin(h) * wide, Math.max(0.05 * up, clear(0.25 * up, 0.2 * up))], h + sideways * 0.1, { pitch: 0.25 * up, toes: 0.2 * up })
        }) as unknown as readonly [FootPose, FootPose],
    }
}
const smooth = (u: number): number => { const t = clamp(u); return t * t * (3 - 2 * t) }

/** How long a foot takes to lie flat after it landed, in beats. */
const FLAT = 0.2
/** A way with no sharp corner. The path is smooth, and it has an even scale of its length. */
function straightLeg(points: readonly Vec3[], g: Gait, size: number): Leg {
    const line: Vec3[] = [], cut = 24
    for (let k = 0; k + 1 < points.length; k++) {
        const b = points[k]!, c = points[k + 1]!, a = points[k - 1], d = points[k + 2], t1 = Math.sqrt(len3(sub3(c, b))), t0 = a && Math.sqrt(len3(sub3(b, a))), t2 = d && Math.sqrt(len3(sub3(d, c)))
        // The speed at a point is the mean of the ways to it and from it, and the near point counts more. So a short piece between long ones has no loop.
        const at = (n: number): number => { const v = (c[n]! - b[n]!) / t1; return a ? (b[n]! - a[n]!) / t0! - (c[n]! - a[n]!) / (t0! + t1) + v : v }, end = (n: number): number => { const v = (c[n]! - b[n]!) / t1; return d ? v - (d[n]! - b[n]!) / (t1 + t2!) + (d[n]! - c[n]!) / t2! : v }
        for (let j = 0; j < cut; j++) { const t = j / cut, q = t * t, w = q * t; line.push([0, 1, 2].map((n) => (2 * w - 3 * q + 1) * b[n]! + (w - 2 * q + t) * at(n) * t1 + (3 * q - 2 * w) * c[n]! + (w - q) * end(n) * t1) as unknown as Vec3) }
    }
    line.push(points[points.length - 1]!)
    const at = [0]
    for (let k = 1; k < line.length; k++) at.push(at[k - 1]! + len3(sub3(line[k]!, line[k - 1]!)))
    const total = at[at.length - 1]!
    const onPath = (s: number): { p: Vec3; way: Vec3 } => {
        let k = 0, end = at.length - 2
        while (k < end) { const mid = (k + end + 1) >> 1; if (at[mid]! < s) k = mid; else end = mid - 1 }
        const u = (s - at[k]!) / (at[k + 1]! - at[k]! || 1), way = (j: number) => unit3(sub3(line[clamp(j + 1, 0, line.length - 1)]!, line[clamp(j - 1, 0, line.length - 1)]!))
        return { p: mix3(line[k]!, line[k + 1]!, u), way: unit3(mix3(way(k), way(k + 1), clamp(u))) }
    }
    // The first foot makes one step, each one after it passes the other, and the last one comes beside it.
    const steps = Math.max(1, Math.round(total / (g.step * size))), step = total / steps, beats = steps + 1
    if (steps > 20_000) throw new Error(`walk3d: the path is ${Math.round(total)} m long, which is ${steps} steps. Give its points in meters`)
    // A foot in the air: it leaves a place at one time, and it is on the next place at another time. Times are in steps.
    interface Swing { leave: number; land: number; from: number; to: number }
    const swings: [Swing[], Swing[]] = [[], []], air = 2 * (1 - g.duty), spots = [0, 0]
    for (let k = 0; k < beats; k++) {
        // A foot rolls before its first step, and after its last one it comes to lie flat.
        const side = k % 2 === 0 ? 1 : 0, next = k === beats - 1 ? total : (k + 1) * step, land = k === beats - 1 ? k + 1 - FLAT : k + 1, long = Math.min(air, g.run ? air : 0.92)
        swings[side]!.push({ leave: Math.max(0.34, land - long), land, from: spots[side]!, to: next })
        spots[side] = next
    }
    /** How far the body is after a count of steps: half a step in the first and in the last, with no corner between them. */
    const gone = (b: number): number => {
        const knot = (k: number) => (k <= 0 ? 0 : k >= beats ? total : (k - 0.5) * step), slopeAt = (k: number) => (k <= 0 || k >= beats ? 0 : (knot(k + 1) - knot(k - 1)) / 2)
        const k = Math.min(beats - 1, Math.floor(b)), t = b - k, t2 = t * t, t3 = t2 * t
        return (2 * t3 - 3 * t2 + 1) * knot(k) + (t3 - 2 * t2 + t) * slopeAt(k) + (3 * t2 - 2 * t3) * knot(k + 1) + (t3 - t2) * slopeAt(k + 1)
    }
    // The body looks a little ahead, along the mean of the way around it, so that it turns over more than one step in a tight bend.
    const spot = (b: number) => { const s = gone(b), q = clamp(s + 0.12 * size, 0, total), h = Math.min(0.3 * size, q, total - q), chord = h > 1e-3 ? sub3(onPath(q + h).p, onPath(q - h).p) : null; return { p: onPath(s).p, turn: heading(chord && len3(chord) > 1e-3 ? chord : onPath(q).way) } }
    return {
        beats, steps, length: total, still: false, spot, reaches: points.map((_, k) => at[Math.min(k * cut, at.length - 1)]! / step + 0.5),
        feet: (b, { p, turn }) => {
            const c = Math.cos(turn), s = Math.sin(turn), local = (q: Vec3): Vec3 => { const x = q[0] - p[0], y = q[1] - p[1]; return [(c * x + s * y) / size, (-s * x + c * y) / size, (q[2] - p[2]) / size] }
            return ([0, 1] as const).map((side): FootPose => {
                const list = swings[side]!, sideways = side === 0 ? 1 : -1
                let on = 0, swing: Swing | null = null, last: Swing | null = null, next: Swing | null = list[0] ?? null
                for (let k = Math.max(0, Math.floor(b / 2) - 2); k < list.length && k <= b / 2 + 2; k++) { const q = list[k]!; if (b >= q.leave && b < q.land) swing = q; if (b >= q.land) { on = q.to; last = q; next = list[k + 1] ?? null } }
                const stand = (d: number): { at: Vec3; turn: number } => { const { p: q, way } = onPath(d), wide = STAND[side] * size * (d <= 0 || d >= total ? 1 : 0.9), h = heading(way); return { at: [q[0] + Math.cos(h) * wide * sideways, q[1] + Math.sin(h) * wide * sideways, q[2]], turn: h } }
                const off = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a))
                if (swing) {
                    const u = (b - swing.leave) / (swing.land - swing.leave), r = rolls(1 + u, g.run), a = stand(swing.from), z = stand(swing.to), e = r.way, at2 = mix3(a.at, z.at, e), first = swing.from <= 0, final = swing.to >= total
                    const pitch = r.pitch * (r.pitch > 0 ? (first ? 0.55 : 1) : final ? 0.3 : 1), [f0] = rolled(pitch), way = onPath(lerp(swing.from, swing.to, e)).way, base = add3(at2, way, f0 * size * (pitch > 0 ? 1 - u : u))
                    const toes = r.toes * (first ? 0.55 : 1)
                    return foot(add3(local(base), [0, 0, Math.max(r.lift * (first || final ? lerp(0.75, 0.5, g.run) : 1), clear(pitch, toes))]), off(a.turn + off(z.turn - a.turn) * e - turn) + sideways * 0.1, { pitch, toes })
                }
                // On the floor: it rolls from the heel to the toes, around a point that does not move.
                const a = stand(on), since = last ? b - last.land : 9, until = next ? next.leave - b : 9, strike = last && last.to < total ? (1 - ramp(since, 0, FLAT)) * lerp(0.32, 0.08, g.run) : last ? (1 - ramp(since, 0, FLAT)) * 0.3 * lerp(0.32, 0.08, g.run) : 0, lifts = (1 - ramp(until, 0, Math.min(g.run ? 0.28 : 0.46, last || !next ? 9 : next.leave))) * lerp(0.72, 0.85, g.run) * (last ? 1 : 0.55), pitch = lifts - strike, [f, up] = rolled(pitch)
                return foot(add3(local(add3(a.at, onPath(on).way, f * size)), [0, 0, up]), off(a.turn - turn) + sideways * 0.1, { pitch, toes: lifts })
            }) as unknown as readonly [FootPose, FootPose]
        },
    }
}
