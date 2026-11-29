/**
 * People for a scene of solids. A person is dressed and posed in a few lines: its clothes, its head and its hands are
 * made one time around a skeleton, and a pose bends them, so a knee or an elbow is cloth that bends.
 */
import { toPaint, type ColorInput, type Rgba } from '../color'
import { clamp } from '../numbers'
import { noise } from '../noise'
import { add3, cross3, mix3, ramp, sub3, unit3 } from './field'
import { mulPose, pose3d, type Mesh3D, type Pose3D } from './mesh'
import { atTime, inScene, isPose3D } from './place'
import { Part3D, part3d, rig3d, type Material3D } from './solid'
import type { Vec3 } from './index'
import { BEARDS, FACES, HAIRS, HATS, eyeColor, type BeardName, type FaceName, type HairName, type HatName } from './figure/head'
import { WEARS, dress, type Look, type Mend, type Piece, type Slot, type WearName } from './figure/wardrobe'
import { handChange, isVec, known, makeWalk, mixPoses, resolvePose, shown, withHand, type FigureHand, type Person, type PoseBlend, type PoseLike, type Walk3D, type WalkOptions } from './figure/poses'
import { BONES, CHEST, CLAVICLE, EACH, FOOT, FORE, HAND, HEAD, LEFT, NECK, PALM, PELVIS, REST, SHIN, SPINE, THIGH, THUMB, TOE, TWIST, UPPER, bend, frameOf, mirror, placed, poseOfTurn, sideBone, turned, unplaced, unplacedWay, type Bent, type BodyPose, type BoneShape, type Frame3D, type HandPose } from './figure/skeleton'

type Moving<T> = T | ((time: number) => T)
const read = <T>(value: Moving<T>, time: number): T => (typeof value === 'function' ? (value as (time: number) => T)(time) : value)

/** Where a hand is, as a point of the scene. */
export interface HandTarget extends Omit<FigureHand, 'at'> {
    at: Vec3
    /** How much the hand goes there: 0 is where the pose has it, and 1, the default, is at the point. */
    weight?: number
}
export interface FigureColors { top?: ColorInput; bottom?: ColorInput; shirt?: ColorInput; tie?: ColorInput; shoes?: ColorInput; belt?: ColorInput; hat?: ColorInput; band?: ColorInput }

export interface Figure3DOptions {
    /** What the person wears. Defaults to 'shirt'. */
    wear?: WearName
    /** The colors of the clothes. Each wear has its own. */
    colors?: FigureColors
    /** A tie, for a suit, a vest, a shirt or a lab coat. Defaults to true for a suit. */
    tie?: boolean
    /** The shape of the body. Defaults to 'woman' for a dress, and to 'man' for the rest. */
    body?: 'man' | 'woman'
    hair?: HairName
    hairColor?: ColorInput
    beard?: BeardName
    hat?: HatName
    glasses?: 'none' | 'round' | 'square'
    skin?: ColorInput
    /** 'soft' is a calm, sculpted face with no drawn eyes, brows and lips: its head says where it looks. 'drawn' has them. Defaults to 'soft'. */
    face?: FaceName
    /** In meters. Defaults to 1.78 for a man, 1.66 for a woman, and to the height of a child of that age. */
    height?: number
    /** From -1, slim, to 1, heavy. Defaults to 0. */
    build?: number
    /** In years. A child has the proportions of a child, and an old person has gray hair and stands less straight. Defaults to 35. */
    age?: number
    /** Where the person stands, in meters of the scene: the middle between its feet, on the floor. For a person that sits, it is the floor under the hips. */
    at?: Moving<Vec3>
    /** How far the person is turned to its left, in radians. With 0 it looks to -y, which is to the camera of most scenes. */
    turn?: Moving<number>
    /** A pose by name, by its joints, or a function of the time that gives one. `figurePoses` goes from pose to pose. Defaults to 'stand'. */
    pose?: PoseLike | ((time: number) => PoseLike)
    /** A walk along a path, from `walk3d`. It says where the person is, and how the legs move. Before and after it, the person is in its pose. */
    walk?: Walk3D | Walk3DOptions
    /** Points of the scene for the palms of the hands, in place of where the pose has them. */
    hands?: { left?: Moving<Vec3 | HandTarget | null>; right?: Moving<Vec3 | HandTarget | null> }
    /** Points of the scene for the soles of the feet, under the ankle. */
    feet?: { left?: Moving<Vec3 | null>; right?: Moving<Vec3 | null> }
    /** A point of the scene that the person looks at. */
    look?: Moving<Vec3 | null>
    /** Set to false for a person that does not breathe. */
    alive?: boolean
    /** How many triangles: 1, the default, is for a person near the camera, 0.4 is for one in a crowd, and 2 is for a close shot of a hand or a face. */
    detail?: number
    /** Materials in place of the ones of a part, such as { top: { color: '#333', rough: 0.4 } }. */
    materials?: Partial<Record<Slot, Material3D>>
}
export interface Walk3DOptions extends WalkOptions { path: readonly Vec3[] }

// ── The people ──────────────────────────────────────────────────────────────

const KEYS = ['wear', 'colors', 'tie', 'body', 'hair', 'hairColor', 'beard', 'hat', 'glasses', 'skin', 'face', 'height', 'build', 'age', 'at', 'turn', 'pose', 'walk', 'hands', 'feet', 'look', 'alive', 'detail', 'materials']
const oneOf = (name: string, value: unknown, list: readonly string[]): void => { if (!list.includes(value as string)) throw new Error(`figure3d: ${name} is ${shown(value)}. Give one of ${list.join(', ')}`) }
const say = (name: string, value: unknown, give: string): never => { throw new Error(`figure3d: ${name} is ${shown(value)}. Give ${give}`) }
const inRange = (name: string, value: number, low: number, high: number, give: string): void => { if (!(Number.isFinite(value) && value >= low && value <= high)) say(name, value, give) }
/** Check a value that can be a function of the time, where it is not one. */
const checkNow = (name: string, value: unknown, good: (v: unknown) => boolean, give: string): void => { if (value !== undefined && typeof value !== 'function' && !good(value)) say(name, value, give) }
const POINT = 'a point of the scene [x, y, z], or a function of the time that gives one'
const COLORS = ['top', 'bottom', 'shirt', 'tie', 'shoes', 'belt', 'hat', 'band'], SLOTS: readonly Slot[] = ['top', 'lining', 'shirt', 'tie', 'bottom', 'belt', 'shoes', 'sole', 'skin', 'eyes', 'hair', 'brows', 'hat', 'band', 'button', 'metal', 'glasses']

/** The bones of a body: how a woman, a child, and a slim or a heavy person differ from a man of 1.75 m. */
function shapeOf(woman: boolean, build: number, age: number): (bone: number) => BoneShape {
    const child = clamp((15 - age) / 11), heavy = Math.max(0, build), w = woman ? 1 : 0, teen = 1 - 0.14 * clamp((19 - age) / 8), girth = (1 + 0.13 * build) * (1 - 0.1 * child), trunk = 1 + 0.1 * build
    const middle: BoneShape[] = []
    middle[PELVIS] = { wide: trunk * (1 + 0.02 * w) * (1 - 0.06 * child), deep: (1 + 0.14 * build) * (1 - 0.04 * child) }
    middle[SPINE] = { wide: trunk * (1 - 0.04 * w), deep: 1 + 0.14 * build + 0.2 * heavy * heavy, long: 1 - 0.03 * w - 0.06 * child }
    middle[CHEST] = { wide: (1 + 0.08 * build) * (1 - 0.085 * w) * (1 - 0.1 * child) * teen, deep: (1 + 0.13 * build) * (1 - 0.08 * w) * (1 - 0.06 * child), long: 1 - 0.03 * w - 0.06 * child }
    middle[NECK] = { wide: (1 + 0.1 * build) * (1 - 0.07 * w) * (1 - 0.12 * child), long: 1 + 0.02 * w - 0.2 * child }
    middle[HEAD] = { wide: (1.05 - 0.035 * w) * (1 + 0.28 * child), long: (1.045 - 0.035 * w) * (1 + 0.25 * child) }
    const hand: BoneShape = { long: 0.94 - 0.06 * w, wide: 0.93 - 0.08 * w + 0.03 * build }, foot: BoneShape = { long: 1 - 0.06 * w, wide: 1 - 0.08 * w }, side: BoneShape[] = []
    side[CLAVICLE] = { long: (1 - 0.13 * w) * (1 - 0.14 * child) * teen * (1 + 0.04 * build), wide: (1 + 0.08 * build) * (1 - 0.1 * w) * (1 - 0.08 * child) }
    side[UPPER] = { long: 1 - 0.03 * w - 0.09 * child, wide: girth * (1 - 0.13 * w) }
    side[FORE] = { long: 1 - 0.03 * w - 0.07 * child, wide: girth * (1 - 0.12 * w) }
    side[TWIST] = { long: 1 - 0.03 * w - 0.07 * child, wide: (1 + 0.06 * build) * (1 - 0.1 * w) * (1 - 0.06 * child) }
    side[THIGH] = { long: 1.04 + 0.01 * w - 0.12 * child, wide: girth }
    side[SHIN] = { long: 1.04 - 0.12 * child, wide: girth * (1 - 0.06 * w) }
    side[FOOT] = side[TOE] = foot
    return (bone) => (bone < LEFT ? middle[bone]! : side[(bone - LEFT) % EACH] ?? hand)
}
/** How tall a child is, in meters. */
function heightOf(age: number, woman: boolean): number {
    const grown = woman ? 1.66 : 1.78
    if (age >= 18) return grown - 0.0011 * Math.max(0, age - 45)
    const list: readonly (readonly [number, number])[] = [[1, 0.76], [4, 1.02], [8, 1.28], [12, 1.5], [15, woman ? 1.61 : 1.69], [18, grown]], k = Math.max(1, list.findIndex(([a]) => age <= a)), [a, b] = [list[k - 1]!, list[k]!]
    return a[1] + (b[1] - a[1]) * clamp((age - a[0]) / (b[0] - a[0]))
}

/** The pieces of a look, at rest. People with the same look share them. */
const wardrobes = new Map<string, Piece[]>()
function piecesOf(look: Look): Piece[] {
    const key = JSON.stringify(look)
    let made = wardrobes.get(key)
    if (!made) {
        // A film has few looks. A long run that makes many does not keep all of them.
        if (wardrobes.size >= 24) wardrobes.delete(wardrobes.keys().next().value!)
        wardrobes.set(key, made = dress(look))
    }
    return made
}
/** A piece in the shape of a person. */
function shaped(piece: Piece, f: Frame3D): { p: Float32Array; n: Float32Array } {
    const { p, n } = piece.mesh, P = new Float32Array(p.length)
    for (let k = 0, o = 0; o < p.length; k++, o += 3) for (let i = 0; i < 4; i++) {
        const w = piece.weights[k * 4 + i]!
        if (w <= 0) continue
        const bone = piece.bones[k * 4 + i]!, from = REST[bone]!, to = f.joints[bone]!, m = f.scales[bone]!, x = p[o]! - from[0], y = p[o + 1]! - from[1], z = p[o + 2]! - from[2]
        P[o]! += w * (m[0] * x + m[1] * y + m[2] * z + to[0]); P[o + 1]! += w * (m[3] * x + m[4] * y + m[5] * z + to[1]); P[o + 2]! += w * (m[6] * x + m[7] * y + m[8] * z + to[2])
    }
    return { p: P, n }
}

/** The turn of each bone as a quaternion, and its move as another one (Kavan, 2007). A limb that twists keeps its girth. */
function dualOf(bent: Bent, f: Frame3D, into: Float64Array): void {
    for (let bone = 0; bone < BONES; bone++) {
        const { m, to } = bent.bones[bone]!, from = f.joints[bone]!, o = bone * 8
        const t = m[0] + m[4] + m[8]
        let w: number, x: number, y: number, z: number
        if (t > 0) { const s = Math.sqrt(t + 1) * 2; w = s / 4; x = (m[7] - m[5]) / s; y = (m[2] - m[6]) / s; z = (m[3] - m[1]) / s }
        else if (m[0] > m[4] && m[0] > m[8]) { const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2; w = (m[7] - m[5]) / s; x = s / 4; y = (m[1] + m[3]) / s; z = (m[2] + m[6]) / s }
        else if (m[4] > m[8]) { const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2; w = (m[2] - m[6]) / s; x = (m[1] + m[3]) / s; y = s / 4; z = (m[5] + m[7]) / s }
        else { const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2; w = (m[3] - m[1]) / s; x = (m[2] + m[6]) / s; y = (m[5] + m[7]) / s; z = s / 4 }
        const at = turned(m, from), a = to[0] - at[0], b = to[1] - at[1], c = to[2] - at[2]
        into[o] = w; into[o + 1] = x; into[o + 2] = y; into[o + 3] = z
        into[o + 4] = -0.5 * (a * x + b * y + c * z)
        into[o + 5] = 0.5 * (a * w + b * z - c * y)
        into[o + 6] = 0.5 * (b * w + c * x - a * z)
        into[o + 7] = 0.5 * (c * w + a * y - b * x)
    }
}

/** The light of the cloth between an arm and the trunk: where it folds far, the mean of its bones does not look where its triangles look. */
function mend(P: Float32Array, N: Float32Array, { points, amount, triangles, corners }: Mend): void {
    const sum = new Float32Array(points.length * 3)
    for (let t = 0; t < triangles.length; t += 3) {
        const a = triangles[t]! * 3, b = triangles[t + 1]! * 3, c = triangles[t + 2]! * 3, ux = P[b]! - P[a]!, uy = P[b + 1]! - P[a + 1]!, uz = P[b + 2]! - P[a + 2]!, vx = P[c]! - P[a]!, vy = P[c + 1]! - P[a + 1]!, vz = P[c + 2]! - P[a + 2]!, x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx
        for (let j = 0; j < 3; j++) { const o = corners[t + j]! * 3; if (o >= 0) { sum[o]! += x; sum[o + 1]! += y; sum[o + 2]! += z } }
    }
    for (let k = 0; k < points.length; k++) {
        const o = points[k]! * 3, x = sum[k * 3]!, y = sum[k * 3 + 1]!, z = sum[k * 3 + 2]!, w = amount[k]!, l = w / (Math.sqrt(x * x + y * y + z * z) || 1), nx = N[o]! * (1 - w) + x * l, ny = N[o + 1]! * (1 - w) + y * l, nz = N[o + 2]! * (1 - w) + z * l, q = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1)
        N[o] = nx * q; N[o + 1] = ny * q; N[o + 2] = nz * q
    }
}

interface Skin { piece: Piece; p: Float32Array; n: Float32Array; mesh: Mesh3D }

/** A person in a scene of solids. `figure3d` makes one. */
export class Figure3D extends Part3D {
    /** The height in meters. */
    readonly height: number
    private readonly frame: Frame3D
    private readonly person: Person
    private readonly skins: Skin[]
    private readonly dual = new Float64Array(BONES * 8)
    private readonly walk: Walk3D | null
    private readonly seed: number
    private readonly held: { hand: 'left' | 'right' | 'both'; rig: Part3D; thing: Part3D; offset: Pose3D }[] = []
    private moved: Moving<Pose3D> | null = null
    private last = NaN
    private bent: Bent | null = null
    private fresh = false

    constructor(readonly options: Figure3DOptions = {}) {
        super(null, null)
        const o = options
        if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error(`figure3d: the options are ${shown(o)}. Give an object, such as { wear: 'suit', pose: 'walk', at: [0, 0, 0] }`)
        const unknown = Object.keys(o).find((key) => !KEYS.includes(key))
        if (unknown) throw new Error(`figure3d: there is no option ${shown(unknown)}. Give one of ${KEYS.join(', ')}`)
        const { wear = 'shirt', body = wear === 'dress' ? 'woman' : 'man', beard = 'none', hat = 'none', glasses = 'none', face = 'soft', build = 0, age = 35, detail = 1 } = o, woman = body === 'woman', hair = o.hair ?? (woman ? 'bob' : 'short')
        oneOf('wear', wear, WEARS); oneOf('body', body, ['man', 'woman']); oneOf('hair', hair, HAIRS); oneOf('beard', beard, BEARDS); oneOf('hat', hat, HATS); oneOf('face', face, FACES); oneOf('glasses', glasses, ['none', 'round', 'square'])
        inRange('build', build, -1, 1, 'a number from -1, slim, to 1, heavy'); inRange('age', age, 2, 110, 'an age in years, from 2 to 110'); inRange('detail', detail, 0.15, 2, 'a number from 0.15, for a crowd, to 2')
        this.height = o.height ?? heightOf(age, woman)
        inRange('height', this.height, 0.5, 3, 'a height in meters, such as 1.75')
        check(o)
        this.frame = frameOf(shapeOf(woman, build, age), this.height)
        this.person = { scale: this.frame.scale, rise: this.frame.hips - 0.97, stoop: 0.16 * clamp((age - 62) / 22), frame: this.frame }
        this.seed = Math.round(this.height * 1000) + WEARS.indexOf(wear) * 17 + HAIRS.indexOf(hair) * 5 + Math.round(age)
        this.walk = o.walk === undefined ? null : walkFor(o.walk, this.frame.scale)
        const pieces = piecesOf({ wear, woman, child: age < 13, hair, beard, hat, glasses, tie: o.tie ?? wear === 'suit', face, detail })
        this.skins = pieces.map((piece) => { const { p, n } = shaped(piece, this.frame); return { piece, p, n, mesh: { p: new Float32Array(p), n: new Float32Array(n), uv: piece.mesh.uv, i: piece.mesh.i, closed: piece.mesh.closed } } })
        const materials = materialsOf(o, wear, age)
        this.add(...this.skins.map((s) => part3d(s.mesh, o.materials?.[s.piece.slot] ?? materials[s.piece.slot])))
        // A person is bent at the time that asks where it is. A new place of it, as a copy can have, bends it too.
        const drawn = (t: number): Pose3D => { this.bend(t); return this.placeIn(t) }
        Object.defineProperty(this, 'pose', { configurable: true, enumerable: true, get: () => drawn, set: (pose: Moving<Pose3D>) => { this.moved = pose; this.last = NaN } })
    }

    /** Where the person is in the scene at a time: the floor point that it stands on, and its turn. */
    place(time: number): Pose3D { return inScene(this, this.ground(time), time) }
    private ground(time: number): Pose3D {
        if (this.moved !== null) {
            const m = read(this.moved, time)
            if (!isPose3D(m)) say('pose of the part', m, "pose3d({ at: [x, y, z] }). For how the person stands, give pose to figure3d")
            return m
        }
        if (this.walk) return this.walk.place(time)
        const at = read(this.options.at ?? ([0, 0, 0] as Vec3), time), turn = read(this.options.turn ?? 0, time)
        if (!isVec(at)) say('at', at, 'a point of the floor [x, y, z]')
        if (!Number.isFinite(turn)) say('turn', turn, 'how far the person is turned to its left, in radians')
        return pose3d({ at, turn: [0, 0, turn] })
    }
    /** Its place in the rig that it is in, with its scale. */
    placeIn(time: number): Pose3D {
        const m = this.ground(time), k = this.frame.scale
        return [m[0] * k, m[1] * k, m[2] * k, m[3], m[4] * k, m[5] * k, m[6] * k, m[7], m[8] * k, m[9] * k, m[10] * k, m[11]]
    }
    private scaled(time: number): Pose3D { return this.rig ? inScene(this, this.placeIn(time), time) : this.placeIn(time) }

    /** All joints at a time. */
    private bodyAt(time: number): BodyPose {
        // Points of the scene need the place of the person in it. A person with none of them does not ask.
        let found: Pose3D | null = null
        const place = (): Pose3D => (found ??= this.scaled(time))
        const { options: o, person } = this, given = typeof o.pose === 'function' ? o.pose(time) : o.pose ?? 'stand'
        let body = resolvePose(given, person)
        if (this.walk) {
            // Into the walk and out of it, the person goes from its own pose and back to it.
            const { from, to } = this.walk, own = o.pose === undefined ? 1 : ramp(time, from - 0.5, from) * ramp(time, to + 0.5, to)
            body = own >= 1 ? this.walk.pose(time, person) : mixPoses(body, this.walk.pose(time, person), own, person)
        }
        if (o.alive !== false) {
            const s = this.seed, breath = Math.sin(time * 1.55 + s), sway = noise(time * 0.45, 0, s) - 0.5, slow = noise(time * 0.3, 4.5, s) - 0.5, steady = this.walk ? 0.3 : 1
            body = { ...body, hips: [body.hips[0] + 0.016 * sway * steady, body.hips[1], body.hips[2]], chest: [body.chest[0] - 0.007 * breath, body.chest[1] - 0.02 * sway * steady, body.chest[2] + 0.02 * slow * steady], head: [body.head[0] + 0.006 * breath + 0.03 * slow * steady, body.head[1] + 0.012 * sway, body.head[2] + 0.06 * (noise(time * 0.35, 9.5, s) - 0.5) * steady], hands: body.hands.map((h): HandPose => ({ ...h, at: [h.at[0], h.at[1], h.at[2] + 0.0022 * breath] })) as unknown as BodyPose['hands'] }
        }
        const hands = (['left', 'right'] as const).map((side, k): HandPose => {
            const value = o.hands?.[side] === undefined ? null : read(o.hands[side]!, time), own = body.hands[k]!
            if (value === null) return own
            const target: HandTarget = Array.isArray(value) ? { at: value as unknown as Vec3 } : (value as HandTarget)
            if (!target || typeof target !== 'object' || !isVec(target.at)) say(`hands.${side}`, value, "a point of the scene [x, y, z], or { at: [x, y, z], shape: 'hold' }")
            handChange(`hands.${side}`, target, ['weight'])
            const { weight = 1, at, ...rest } = target
            if (!Number.isFinite(weight)) say(`hands.${side}.weight`, weight, 'a number from 0, where the pose has the hand, to 1, at the point')
            const way = (v: Vec3 | undefined) => v && unplacedWay(place(), v), full = withHand(own, { ...rest, at: unplaced(place(), at), ...(rest.fingers ? { fingers: way(rest.fingers)! } : {}), ...(rest.palm ? { palm: way(rest.palm)! } : {}), ...(rest.elbow ? { elbow: way(rest.elbow)! } : {}) })
            return mixPoses(body, { ...body, hands: k === 0 ? [full, body.hands[1]] : [body.hands[0], full] }, clamp(weight), person).hands[k]!
        }) as unknown as BodyPose['hands']
        const feet = (['left', 'right'] as const).map((side, k) => {
            const value = o.feet?.[side] === undefined ? null : read(o.feet[side]!, time)
            if (value === null) return body.feet[k]!
            if (!isVec(value)) say(`feet.${side}`, value, POINT)
            return { ...body.feet[k]!, at: unplaced(place(), value) }
        }) as unknown as BodyPose['feet']
        body = { ...body, hands, feet }
        const look = o.look === undefined ? null : read(o.look, time)
        if (look !== null) {
            if (!isVec(look)) say('look', look, POINT)
            const eyes = this.headOf(bend(body, this.frame)), d = sub3(unplaced(place(), look), eyes), flat = Math.hypot(d[0], d[1])
            // A point behind the person is not seen, so its head comes back to the front before it goes to the other side.
            const chest = body.chest[2], yaw = flat < 1e-4 ? 0 : Math.atan2(d[0], -d[1]), raw = Math.atan2(Math.sin(yaw - chest), Math.cos(yaw - chest)), off = clamp(raw, -1.5, 1.5) * ramp(Math.abs(raw), Math.PI, 2.4), help = this.walk ? 0 : 0.3 * Math.sign(off) * Math.max(0, Math.abs(off) - 0.35)
            body = { ...body, chest: [body.chest[0], body.chest[1], chest + help], head: [clamp(-Math.atan2(d[2], flat), -0.85, 0.75), body.head[1] * 0.5, chest + help + clamp(off - help, -1.15, 1.15)] }
        }
        return body
    }
    private headOf(bent: Bent): Vec3 { const b = bent.bones[HEAD]!; return add3(b.to, turned(b.m, [0, -0.06, 0.085])) }

    private bend(time: number): Bent {
        if (this.last !== time || !this.bent) {
            this.bent = bend(this.bodyAt(time), this.frame)
            this.last = time
            this.fresh = true
        }
        if (this.fresh) { this.fresh = false; this.skin(this.bent) }
        return this.bent
    }
    /** The bones of a time, with no work on the skin. */
    private bonesAt(time: number): Bent { return this.last === time && this.bent ? this.bent : bend(this.bodyAt(time), this.frame) }

    private skin(bent: Bent): void {
        const { dual: d } = this
        dualOf(bent, this.frame, d)
        for (const { piece, p, n, mesh } of this.skins) {
            const { bones, weights } = piece, P = mesh.p, N = mesh.n
            P.set(p); N.set(n)
            for (const c of piece.creases) {
                const k = bent.bends[c.joint]!
                if (k < 0.01) continue
                for (let j = 0; j < c.points.length; j++) {
                    const o = c.points[j]! * 3, lift = c.lift[j]! * k
                    P[o]! += n[o]! * lift; P[o + 1]! += n[o + 1]! * lift; P[o + 2]! += n[o + 2]! * lift
                    N[o]! -= c.lean[j * 3]! * k; N[o + 1]! -= c.lean[j * 3 + 1]! * k; N[o + 2]! -= c.lean[j * 3 + 2]! * k
                }
            }
            for (let k = 0, o = 0; o < P.length; k += 4, o += 3) {
                // The mean of the bones that the point follows.
                const first = bones[k]! * 8, w0 = weights[k]!
                let w = d[first]! * w0, x = d[first + 1]! * w0, y = d[first + 2]! * w0, z = d[first + 3]! * w0, e = d[first + 4]! * w0, a = d[first + 5]! * w0, b = d[first + 6]! * w0, c = d[first + 7]! * w0
                for (let i = 1; i < 4; i++) {
                    let q = weights[k + i]!
                    if (q <= 0) break
                    const at = bones[k + i]! * 8
                    // Two quaternions say the same turn. The one that is near counts.
                    if (d[at]! * d[first]! + d[at + 1]! * d[first + 1]! + d[at + 2]! * d[first + 2]! + d[at + 3]! * d[first + 3]! < 0) q = -q
                    w += d[at]! * q; x += d[at + 1]! * q; y += d[at + 2]! * q; z += d[at + 3]! * q; e += d[at + 4]! * q; a += d[at + 5]! * q; b += d[at + 6]! * q; c += d[at + 7]! * q
                }
                const l = 1 / (w * w + x * x + y * y + z * z), xx = 2 * x * x * l, yy = 2 * y * y * l, zz = 2 * z * z * l, xy = 2 * x * y * l, xz = 2 * x * z * l, yz = 2 * y * z * l, wx = 2 * w * x * l, wy = 2 * w * y * l, wz = 2 * w * z * l
                const px = P[o]!, py = P[o + 1]!, pz = P[o + 2]!, nx = N[o]!, ny = N[o + 1]!, nz = N[o + 2]!
                P[o] = (1 - yy - zz) * px + (xy - wz) * py + (xz + wy) * pz + 2 * l * (w * a - e * x + y * c - z * b)
                P[o + 1] = (xy + wz) * px + (1 - xx - zz) * py + (yz - wx) * pz + 2 * l * (w * b - e * y + z * a - x * c)
                P[o + 2] = (xz - wy) * px + (yz + wx) * py + (1 - xx - yy) * pz + 2 * l * (w * c - e * z + x * b - y * a)
                const mx = (1 - yy - zz) * nx + (xy - wz) * ny + (xz + wy) * nz, my = (xy + wz) * nx + (1 - xx - zz) * ny + (yz - wx) * nz, mz = (xz - wy) * nx + (yz + wx) * ny + (1 - xx - yy) * nz, q = 1 / (Math.sqrt(mx * mx + my * my + mz * mz) || 1)
                N[o] = mx * q; N[o + 1] = my * q; N[o + 2] = mz * q
            }
            if (piece.mend) mend(P, N, piece.mend)
        }
    }

    /** The names of its places. */
    get spotNames(): readonly FigureSpot[] { return SPOTS }
    /** A place of the person in the scene at a time: 'head', 'eyes', 'chest', 'hips', or the 'hand', 'foot', 'knee', 'elbow' or 'shoulder' of a side, such as 'left hand'. */
    spot(name: FigureSpot, time: number): Vec3 {
        if (!SPOTS.includes(name)) throw new Error(`figure3d: there is no spot ${shown(name)}. Give one of ${SPOTS.join(', ')}`)
        atTime('figure3d', name, time)
        const bent = this.bonesAt(time), j = bent.joints, sideOf = name.startsWith('left ') ? 0 : 1, bone = (b: number, off: Vec3): Vec3 => add3(bent.bones[b]!.to, turned(bent.bones[b]!.m, off))
        const p = name === 'head' ? bone(HEAD, [0, -0.01, 0.1]) : name === 'eyes' ? this.headOf(bent) : name === 'chest' ? bone(CHEST, [0, -0.12, 0.1]) : name === 'hips' ? bone(PELVIS, [0, 0, 0])
            : name.endsWith(' hand') ? j.palms[sideOf]! : name.endsWith(' foot') ? bone(sideBone(sideOf, FOOT), [0, 0, -this.frame.ankle]) : name.endsWith(' knee') ? j.knees[sideOf]! : name.endsWith(' elbow') ? j.elbows[sideOf]! : j.shoulders[sideOf]!
        return placed(this.scaled(time), p)
    }
    /** The palm of a hand in the person's own space: its z goes to the thumb, and its front, -y, looks away from the palm. */
    private palm(side: 'left' | 'right', time: number): { m: BodyPose['hips']; at: Vec3; rows: Pose3D } {
        const k = side === 'left' ? 0 : 1, bent = this.bonesAt(time), m = bent.bones[sideBone(k, HAND)]!.m, z = turned(m, THUMB), y = turned(m, mirror(PALM, k)), front: Vec3 = [-y[0], -y[1], -y[2]], x = unit3(cross3(front, z)), at = add3(bent.joints.palms[k]!, y, 0.022)
        return { m: at, at, rows: [x[0], front[0], z[0], at[0], x[1], front[1], z[1], at[1], x[2], front[2], z[2], at[2]] }
    }
    /** The place of a hand, for a thing that it holds: the thing goes up, +z, on the side of the thumb, and looks, -y, away from the palm. */
    grip(side: 'left' | 'right'): (time: number) => Pose3D {
        if (side !== 'left' && side !== 'right') throw new Error(`figure3d: grip is ${shown(side)}. Give 'left' or 'right'`)
        return (time) => unscaled(mulPose(this.scaled(time), this.palm(side, time).rows))
    }
    private both(time: number): Pose3D {
        const a = this.palm('right', time).at, b = this.palm('left', time).at, bent = this.bonesAt(time), chest = bent.bones[CHEST]!.m, x = unit3(sub3(b, a)), up = turned(chest, [0, 0, 1]), y = unit3(cross3(up, x)), z = cross3(x, y), at = mix3(a, b, 0.5)
        return [x[0], y[0], z[0], at[0], x[1], y[1], z[1], at[1], x[2], y[2], z[2], at[2]]
    }
    /** The place between the two palms, for a thing that both hands hold: its x goes from the right palm to the left one, and it looks, -y, away from the person. */
    between(): (time: number) => Pose3D {
        return (time) => unscaled(mulPose(this.scaled(time), this.both(time)))
    }
    /** The place of the head, for a thing that it wears. Its origin is the middle of the head. */
    head(): (time: number) => Pose3D {
        return (time) => { const b = this.bonesAt(time).bones[HEAD]!; return unscaled(mulPose(this.scaled(time), poseOfTurn(b.m, add3(b.to, turned(b.m, [0, -0.01, 0.1]))))) }
    }
    /** Put a thing in a hand, or in both. `offset` moves and turns it in the hand. The result is the part, and the person has it. */
    hold(hand: 'left' | 'right' | 'both', thing: Part3D, offset: Pose3D = pose3d()): Part3D {
        if (hand !== 'both' && hand !== 'left' && hand !== 'right') throw new Error(`figure3d: the hand of hold is ${shown(hand)}. Give 'left', 'right' or 'both'`)
        if (!(thing instanceof Part3D)) throw new Error(`figure3d: the thing of hold is ${shown(thing)}. Give a part, such as prop3d.phone()`)
        if (!isPose3D(offset)) throw new Error(`figure3d: the offset of hold is ${shown(offset)}. Give pose3d({ at: [0, 0, -0.06] })`)
        if (thing.rig) throw new Error('figure3d: the thing of hold is in a hand or in a rig already. Give one of its own, such as a clone()')
        const at = (time: number): Pose3D => (hand === 'both' ? this.both(time) : this.palm(hand, time).rows), inner = rig3d([thing], offset)
        // The parts of a person have its scale. The thing keeps its own size.
        const held = rig3d([inner], (t) => { const m = this.placeIn(t); return mulPose(inverseOf(m), unscaled(mulPose(m, at(t)))) })
        this.add(held)
        this.held.push({ hand, rig: held, thing, offset })
        return held
    }
    /** A copy with a body of its own, which has copies of the things that this one holds. */
    override clone(): Figure3D {
        const copy = new Figure3D(this.options), own = this.held.map(({ rig }) => rig)
        copy.visible = this.visible
        if (this.moved !== null) copy.pose = this.moved
        for (const { hand, thing, offset } of this.held) copy.hold(hand, thing.clone(), offset)
        return copy.add(...this.parts.slice(this.skins.length).filter((part) => !own.includes(part)).map((part) => part.clone()))
    }
}
export type FigureSpot = 'head' | 'eyes' | 'chest' | 'hips' | `${'left' | 'right'} ${'hand' | 'foot' | 'knee' | 'elbow' | 'shoulder'}`
const SPOTS: readonly FigureSpot[] = ['head', 'eyes', 'chest', 'hips', ...(['left', 'right'] as const).flatMap((side) => (['hand', 'foot', 'knee', 'elbow', 'shoulder'] as const).map((name) => `${side} ${name}` as const))]
function walkFor(walk: Walk3D | Walk3DOptions, scale: number): Walk3D {
    if (!walk || typeof walk !== 'object' || Array.isArray(walk)) say('walk', walk, 'walk3d([[0, 0, 0], [3, 0, 0]]), or { path: [[0, 0, 0], [3, 0, 0]] }')
    // Steps are as long as the person is large, so that its feet do not slide.
    if ('sized' in walk) return walk.sized(scale)
    const { path, ...rest } = walk
    return makeWalk(path, { ...rest, scale: rest.scale ?? scale })
}
/** Check what the numbers and the names of a person do not say. */
function check(o: Figure3DOptions): void {
    if (o.walk !== undefined && (o.at !== undefined || o.turn !== undefined)) throw new Error(`figure3d: walk and ${o.at !== undefined ? 'at' : 'turn'} say both where the person is. Give one of them`)
    checkNow('at', o.at, isVec, 'a point of the floor [x, y, z], or a function of the time that gives one')
    checkNow('turn', o.turn, (v) => Number.isFinite(v), 'how far the person is turned to its left, in radians')
    checkNow('look', o.look, (v) => v === null || isVec(v), POINT)
    for (const key of ['hands', 'feet'] as const) {
        const list = o[key]
        if (list === undefined) continue
        if (!list || typeof list !== 'object' || Array.isArray(list)) say(key, list, `points for the ${key}, such as { right: [0.3, -0.4, 1.1] }`)
        known(key, list, ['left', 'right'])
    }
    for (const side of ['left', 'right'] as const) {
        checkNow(`feet.${side}`, o.feet?.[side], (v) => v === null || isVec(v), POINT)
        checkNow(`hands.${side}`, o.hands?.[side], (v) => v === null || isVec(v) || (!!v && typeof v === 'object' && isVec((v as HandTarget).at)), "a point of the scene [x, y, z], or { at: [x, y, z], shape: 'hold' }")
    }
    if (o.colors !== undefined) {
        if (!o.colors || typeof o.colors !== 'object') say('colors', o.colors, "colors of the clothes, such as { top: '#334' }")
        known('colors', o.colors, COLORS)
    }
    for (const [name, color] of [...Object.entries(o.colors ?? {}).map(([key, c]) => [`colors.${key}`, c] as const), ['skin', o.skin] as const, ['hairColor', o.hairColor] as const]) if (color !== undefined) try { paintOf(color) } catch { say(name, color, "a color, such as '#c99273'") }
    if (o.materials !== undefined) {
        if (!o.materials || typeof o.materials !== 'object') say('materials', o.materials, "materials of parts, such as { top: { color: '#333' } }")
        known('materials', o.materials, SLOTS)
        for (const [name, m] of Object.entries(o.materials)) if (m !== undefined && (!m || typeof m !== 'object' || m.color === undefined)) say(`materials.${name}`, m, "a material with a color, such as { color: '#333', rough: 0.4 }")
    }
}
const paintOf = (c: ColorInput): Rgba => {
    const paint = toPaint(c)
    if (!Array.isArray(paint)) throw new Error('a color of a person is one color')
    return paint as unknown as Rgba
}
function unscaled(m: Pose3D): Pose3D {
    const k = 1 / Math.hypot(m[0], m[4], m[8])
    return [m[0] * k, m[1] * k, m[2] * k, m[3], m[4] * k, m[5] * k, m[6] * k, m[7], m[8] * k, m[9] * k, m[10] * k, m[11]]
}
function inverseOf(m: Pose3D): Pose3D {
    const k = 1 / (m[0] * m[0] + m[4] * m[4] + m[8] * m[8]), o = unplaced(m, [0, 0, 0])
    return [m[0] * k, m[4] * k, m[8] * k, o[0], m[1] * k, m[5] * k, m[9] * k, o[1], m[2] * k, m[6] * k, m[10] * k, o[2]]
}

// ── Materials ───────────────────────────────────────────────────────────────

const WARDROBE: Readonly<Record<WearName, Record<'top' | 'bottom' | 'shirt' | 'tie' | 'shoes', string>>> = {
    suit: { top: '#343d52', bottom: '#343d52', shirt: '#e8e5df', tie: '#8c2f3c', shoes: '#33231a' },
    vest: { top: '#4a4640', bottom: '#5a5246', shirt: '#ece5d8', tie: '#6b2a2e', shoes: '#2e2019' },
    shirt: { top: '#bccbe0', bottom: '#464c5c', shirt: '#bccbe0', tie: '#7a2f3b', shoes: '#3a281d' },
    't-shirt': { top: '#4b8482', bottom: '#3d4c6b', shirt: '#4b8482', tie: '#333333', shoes: '#d9d6cf' },
    sweater: { top: '#a3533f', bottom: '#4a4a50', shirt: '#e8e5df', tie: '#333333', shoes: '#4a3424' },
    hoodie: { top: '#66748c', bottom: '#333b4c', shirt: '#e8e5df', tie: '#333333', shoes: '#e2dfd8' },
    coat: { top: '#a37d52', bottom: '#383840', shirt: '#e8e5df', tie: '#8e3b36', shoes: '#31221a' },
    'lab coat': { top: '#e4e6e8', bottom: '#474d5c', shirt: '#9fb8d6', tie: '#35577f', shoes: '#2e2420' },
    dress: { top: '#a33c53', bottom: '#a33c53', shirt: '#e8e5df', tie: '#333333', shoes: '#5c2231' },
}
/** Cloth: its color is darker in the depth of a fold. */
const cloth = (color: ColorInput, rough = 0.93, deep = 0.62): Material3D => ({ color, rough, texture: (_u, v) => { const k = v < 1 ? v : 1; return 1 - deep * (1 - k) * (1 - 0.3 * k) } })
/** Knitted cloth has fine ribs. */
const knit = (color: ColorInput): Material3D => ({ color, rough: 0.97, texture: (u, v) => { const k = v < 1 ? v : 1; return (1 - 0.6 * (1 - k)) * (0.985 + 0.02 * Math.sin(u * 900)) } })
const mixed = (a: ColorInput, b: ColorInput, t: number): string => { const [p, q] = [a, b].map(paintOf), c = [0, 1, 2].map((k) => Math.round(p![k]! + (q![k]! - p![k]!) * t)); return `rgb(${c.join(',')})` }

function materialsOf(o: Figure3DOptions, wear: WearName, age: number): Record<Slot, Material3D> {
    const own = WARDROBE[wear], c = { ...own, ...o.colors }, gray = clamp((age - 48) / 22), hairColor = o.hairColor ?? mixed('#3b271b', '#b9b5ae', gray), hair = strandsOf(hairColor), sneakers = wear === 'hoodie' || wear === 't-shirt', knitted = wear === 'sweater'
    const skin: Material3D = { color: o.skin ?? '#c99273', rough: 0.52, through: 0.06, texture: (u, v) => { const d = Math.max(0.12, 1 - 0.5 * v); return [d * (1 + 0.03 * u), d * (1 - 0.2 * u), d * (1 - 0.2 * u)] } }
    const top = knitted || wear === 'hoodie' ? { ...knit(c.top) } : cloth(c.top, wear === 'suit' || wear === 'vest' ? 0.86 : 0.93, wear === 'lab coat' || wear === 'shirt' ? 0.5 : 0.62)
    return {
        top, lining: cloth(wear === 'hoodie' ? '#e6e2da' : mixed(c.top, '#000000', 0.25)), shirt: cloth(c.shirt, 0.9, 0.42), tie: cloth(c.tie, wear === 'coat' ? 0.96 : 0.55), bottom: cloth(c.bottom, 0.92), belt: { color: c.belt ?? '#2c1d15', rough: 0.45 },
        shoes: { color: c.shoes, rough: sneakers ? 0.75 : 0.38, texture: (_u, v) => v }, sole: { color: sneakers ? '#f0ede6' : '#1d1714', rough: 0.8 }, skin, eyes: { color: '#ffffff', rough: 0.12, texture: eyeColor }, hair, brows: { ...hair },
        hat: cloth(c.hat ?? '#3c465a', 0.92), band: cloth(c.band ?? mixed(c.hat ?? '#3c465a', '#000000', 0.4), 0.8), button: { color: wear === 'shirt' || wear === 'lab coat' ? '#f2efe8' : mixed(c.top, '#000000', 0.45), rough: 0.4 }, metal: { color: '#cfc7b4', metal: 1, rough: 0.32 }, glasses: { color: '#2a2522', rough: 0.3 },
    }
}
const strandsOf = (color: ColorInput): Material3D => ({ color, rough: 0.58, texture: (u, v) => 0.86 + 0.15 * Math.sin(u * 3 + Math.sin(u * 1.27 + v * 0.4) * 2.1) + 0.09 * Math.sin(u * 9.1 + v) })

// ── The public names ────────────────────────────────────────────────────────

/** A person: `scene.add(figure3d({ wear: 'suit', pose: 'walk', at: [0, 0, 0] }))`. */
export function figure3d(options: Figure3DOptions = {}): Figure3D {
    return new Figure3D(options)
}
/** A walk along points of the floor, for `figure3d({ walk })`. */
export function walk3d(path: readonly Vec3[], options: WalkOptions = {}): Walk3D {
    return makeWalk(path, options)
}
/** From pose to pose: each entry is a time and the pose that the person has then. Two entries with one pose hold it. */
export function figurePoses(keys: readonly (readonly [time: number, pose: PoseLike | ((time: number) => PoseLike)])[], ease: (u: number) => number = (u) => u * u * u * (u * (u * 6 - 15) + 10)): (time: number) => PoseBlend {
    if (!Array.isArray(keys) || keys.length === 0 || !keys.every((k) => Array.isArray(k) && k.length === 2 && Number.isFinite(k[0]))) throw new Error(`figurePoses: the keys are ${shown(keys)}. Give a list of times and poses, such as [[0, 'stand'], [1, 'point'], [2, 'point'], [2.8, 'stand']]`)
    keys.forEach(([at], k) => { if (k > 0 && at < keys[k - 1]![0]) throw new Error(`figurePoses: the time ${at} is after ${keys[k - 1]![0]} in the list. Give the times in rising order`) })
    return (time) => {
        let k = 0
        while (k + 1 < keys.length && keys[k + 1]![0] <= time) k++
        const pose = (i: number): PoseLike => { const p = keys[i]![1]; return typeof p === 'function' ? p(time) : p }
        if (k + 1 >= keys.length || time <= keys[0]![0] || keys[k]![1] === keys[k + 1]![1]) return { from: pose(k), to: pose(k), u: 0 }
        return { from: pose(k), to: pose(k + 1), u: ease(clamp((time - keys[k]![0]) / (keys[k + 1]![0] - keys[k]![0]))) }
    }
}
/** A pose that is between two poses. */
export function blendPoses(from: PoseLike, to: PoseLike, u: number): PoseBlend {
    if (!Number.isFinite(u)) throw new Error(`blendPoses: u is ${shown(u)}. Give how far it is from the first pose to the second, from 0 to 1`)
    return { from, to, u: clamp(u) }
}
