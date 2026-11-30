/**
 * A film camera that goes through poses at times, for a picture in space. The eye, the target, the lens and the focus each
 * go on one smooth line through their poses, and none of them goes past a pose. A hand holds the camera: it breathes by a
 * part of the distance to the target, so a wide shot and a macro shot breathe the same on the screen.
 */
import type { Ease } from './ease'
import { secondsOf, type Moment } from './springs'
import type { Vec3 } from './three/index'

/** Where a camera is at one time, and what it sees. */
export interface CameraPose {
    /** Where the camera is, in units of the scene. z is up. */
    eye: Vec3
    /** Where it looks. */
    target: Vec3
    /** How long the lens is, in stage pixels. 1680 is a normal view. Defaults to the lens of the pose before, and to 1680. */
    lens?: number
    /** A turn around the line of sight, in radians. Defaults to the roll of the pose before, and to 0. */
    roll?: number
    /** Where on the picture the target is, in stage pixels from its middle. Defaults to the center of the pose before, and to the middle. */
    center?: readonly [number, number]
    /** What is sharp: a point of the scene, or a distance from the eye. Defaults to the target. */
    focus?: number | Vec3
    /** How wide the lens is open, as a radius in units of the scene. Defaults to the aperture of the pose before, and to 0, where all is sharp. */
    aperture?: number
}

export interface CameraPathOptions {
    /** How much the hand that holds the camera breathes, as a part of the distance to the target. Defaults to 0.0016. 0 is a tripod. */
    hand?: number
    /** How much the camera shakes at a time, as a part of the distance to the target: `(t) => hit(t, blow, { size: 0.01 })`. */
    shake?: (time: number) => number
    /** How the camera goes from each pose to the next one, and stops there. Without it, the camera goes through all poses on one line and stops at the last one. */
    ease?: Ease
}

/** A camera at a time, with all of its values. */
export type CameraView = Readonly<Required<CameraPose>>

/** A camera over time, for `shader({ camera })` and `solid3d({ camera })`. */
export type CameraPath = (time: number) => CameraView

const POSE_KEYS = ['eye', 'target', 'lens', 'roll', 'center', 'focus', 'aperture']
const OPTION_KEYS = ['hand', 'shake', 'ease']
const HAND = 0.0016
const LENS = 1680

const isPlace = (value: unknown): value is Vec3 => Array.isArray(value) && value.length === 3 && value.every((n) => Number.isFinite(n))
const shown = (value: unknown): string => (typeof value === 'function' ? 'a function' : typeof value === 'number' ? String(value) : JSON.stringify(value) ?? String(value))
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: Vec3): Vec3 => { const n = Math.hypot(a[0], a[1], a[2]); return [a[0] / n, a[1] / n, a[2] / n] }
const along = (from: Vec3, ...ways: readonly (readonly [Vec3, number])[]): Vec3 => [0, 1, 2].map((i) => ways.reduce((sum, [way, far]) => sum + way[i]! * far, from[i]!)) as unknown as Vec3

/** Check a pose, and give all of its values. What it leaves out is that of the pose before. */
function whole(where: string, pose: CameraPose, before: CameraView | null): CameraView {
    if (typeof pose !== 'object' || pose === null) throw new Error(`${where} is ${shown(pose)}. Give { eye: [0, -6, 2], target: [0, 0, 1] }`)
    for (const key of Object.keys(pose)) if (!POSE_KEYS.includes(key)) throw new Error(`${where} has no ${key}. A pose has ${POSE_KEYS.join(', ')}`)
    for (const key of ['eye', 'target'] as const) if (!isPlace(pose[key])) throw new Error(`${where}: ${key} is ${shown(pose[key])}. Give a point [x, y, z] of the scene. A camera that follows a thing needs no path: give shader and solid3d a function of the time`)
    const { eye, target, lens = before?.lens ?? LENS, roll = before?.roll ?? 0, center = before?.center ?? ([0, 0] as const), aperture = before?.aperture ?? 0, focus = target } = pose
    if (Math.hypot(...sub(target, eye)) < 1e-9) throw new Error(`${where}: the eye and the target are at one place, [${eye.join(', ')}], so the camera looks nowhere. Move one of them`)
    if (!(lens > 0) || !Number.isFinite(lens)) throw new Error(`${where}: lens is ${shown(lens)}. Give its length in stage pixels, such as 1680`)
    if (!Number.isFinite(roll)) throw new Error(`${where}: roll is ${shown(roll)}. Give a turn in radians, such as 0.1`)
    if (!Array.isArray(center) || center.length !== 2 || !center.every((n) => Number.isFinite(n))) throw new Error(`${where}: center is ${shown(center)}. Give the place of the target on the picture, in stage pixels from its middle, such as [300, 0]`)
    if (!(aperture >= 0) || !Number.isFinite(aperture)) throw new Error(`${where}: aperture is ${shown(aperture)}. Give how wide the lens is open, as a radius in units of the scene, such as 0.02`)
    const way = unit(sub(target, eye))
    if (!(isPlace(focus) ? dot(sub(focus, eye), way) > 0 : typeof focus === 'number' && focus > 0 && Number.isFinite(focus))) throw new Error(`${where}: focus is ${shown(focus)}, which is not in front of the camera. Give a point that the camera sees, or a distance from the eye`)
    return { eye, target, lens, roll, center: [center[0]!, center[1]!], focus, aperture }
}

/** The slopes at the poses of each value, so that no value goes past a pose: 0 where it turns around, and at both ends. */
function slopesOf(times: readonly number[], rows: readonly (readonly number[])[]): number[][] {
    const way = (k: number, c: number): number => (rows[k + 1]![c]! - rows[k]![c]!) / (times[k + 1]! - times[k]!)
    return rows.map((row, k) => row.map((_, c) => {
        if (k === 0 || k === rows.length - 1) return 0
        const a = way(k - 1, c), b = way(k, c)
        return a * b <= 0 ? 0 : 2 * a * b / (a + b)
    }))
}

/**
 * A camera that goes through poses at times: `cameraPath([[0, wide], [c.cue('the bell'), near]])`. It starts and ends at
 * rest, and no value goes past a pose. Before the first time it is at the first pose, and after the last time at the last
 * one, and the hand still breathes. One pose is a shot that does not move.
 */
export function cameraPath(poses: readonly (readonly [at: Moment, pose: CameraPose])[], options: CameraPathOptions = {}): CameraPath {
    if (!Array.isArray(poses) || poses.length === 0 || !poses.every((one) => Array.isArray(one) && one.length === 2)) throw new Error('cameraPath: give a list of times and poses, such as [[0, { eye: [0, -8, 2], target: [0, 0, 1] }], [4, { eye: [0, -3, 1], target: [0, 0, 1] }]]')
    for (const key of Object.keys(options)) if (!OPTION_KEYS.includes(key)) throw new Error(`cameraPath: there is no option ${key}. The options are ${OPTION_KEYS.join(', ')}. A lens, a focus and an aperture are in the poses`)
    const { hand = HAND, shake, ease } = options
    if (!(hand >= 0) || !Number.isFinite(hand)) throw new Error(`cameraPath: hand is ${shown(hand)}. Give how much the hand breathes, as a part of the distance to the target, such as 0.002, or 0 for a tripod`)
    for (const [name, value] of [['shake', shake], ['ease', ease]] as const) if (value !== undefined && typeof value !== 'function') throw new Error(`cameraPath: ${name} is ${shown(value)}. Give a function, such as ${name === 'shake' ? '(t) => hit(t, 2, { size: 0.01 })' : 'the ease smoother'}`)
    const times = poses.map(([at], k) => {
        const time = secondsOf(at)
        if (!Number.isFinite(time)) throw new Error(`cameraPath: the time of pose ${k} is ${shown(at)}. Give seconds of the film, or what the voice says, such as c.cue('a phrase')`)
        return time
    })
    const wrong = times.findIndex((time, k) => k > 0 && time <= times[k - 1]!)
    if (wrong > 0) throw new Error(`cameraPath: pose ${wrong} is at ${times[wrong]!.toFixed(2)} s, and pose ${wrong - 1} is at ${times[wrong - 1]!.toFixed(2)} s. Give times that rise`)
    const views: CameraView[] = []
    for (const [k, [, pose]] of poses.entries()) views.push(whole(`cameraPath: pose ${k}`, pose, views[k - 1] ?? null))
    // A point that is sharp stays sharp while the camera moves. With a distance in one pose, all poses have a distance.
    const points = views.every(({ focus }) => typeof focus !== 'number')
    const focusOf = ({ focus, eye, target }: CameraView): number[] => (typeof focus === 'number' ? [focus] : points ? [...focus] : [dot(sub(focus, eye), unit(sub(target, eye)))])
    const rows = views.map((view) => [...view.eye, ...view.target, view.lens, view.roll, ...view.center, view.aperture, ...focusOf(view)])
    const slopes = slopesOf(times, rows), last = rows.length - 1
    // An ease that goes past a pose must not close the lens past zero, or turn it around.
    const leastLens = Math.min(...views.map(({ lens }) => lens)) * 0.1, leastFocus = points ? 0 : Math.min(...rows.map((row) => row[11]!)) * 0.1

    /** The values at a time, with no hand. */
    const valuesAt = (t: number): readonly number[] => {
        if (t <= times[0]!) return rows[0]!
        if (t >= times[last]!) return rows[last]!
        let k = 0
        while (t >= times[k + 1]!) k++
        const from = rows[k]!, to = rows[k + 1]!, d = times[k + 1]! - times[k]!, u = (t - times[k]!) / d
        if (ease) { const e = ease(u); return from.map((a, c) => a + (to[c]! - a) * e) }
        const s = u * u * (3 - 2 * u), p = (u * u * u - 2 * u * u + u) * d, q = (u * u * u - u * u) * d
        return from.map((a, c) => a + (to[c]! - a) * s + p * slopes[k]![c]! + q * slopes[k + 1]![c]!)
    }

    const path: CameraPath = (time) => {
        if (!Number.isFinite(time)) throw new Error(`cameraPath: the time is ${shown(time)}. Give seconds of the film: a picture calls the path with its time`)
        const v = valuesAt(time), at = (c: number): Vec3 => [v[c]!, v[c + 1]!, v[c + 2]!]
        let eye = at(0), target = at(3), roll = v[7]!
        const size = shake ? shake(time) : 0
        if (!Number.isFinite(size)) throw new Error(`cameraPath: the shake is ${shown(size)} at ${time.toFixed(2)} s. Give a number, such as hit(t, 2, { size: 0.01 })`)
        if (hand > 0 || size !== 0) {
            const way = sub(target, eye), far = Math.hypot(...way), forward = unit(way), side = cross(forward, [0, 0, 1]), right: Vec3 = Math.hypot(...side) < 1e-6 ? [1, 0, 0] : unit(side), up = cross(right, forward)
            const w = hand * far, k = size * far, sin = Math.sin
            eye = along(eye, [right, w * sin(time * 1.1) + 0.4 * k * sin(time * 61)], [forward, w * 0.5 * sin(time * 0.77)], [up, w * sin(time * 1.43 + 1) + 0.4 * k * sin(time * 73 + 1)])
            target = along(target, [right, w * 0.6 * sin(time * 0.9 + 2) + k * sin(time * 53 + 2)], [up, w * 0.6 * sin(time * 1.27) + k * sin(time * 67)])
            roll += 0.4 * size * sin(time * 47 + 0.5)
        }
        return { eye, target, lens: Math.max(leastLens, v[6]!), roll, center: [v[8]!, v[9]!], aperture: Math.max(0, v[10]!), focus: points ? at(11) : Math.max(leastFocus, v[11]!) }
    }
    if (views.every(({ aperture }) => aperture === 0)) sharp.add(path)
    return path
}

/** The paths whose lens is never open, so that no picture of them needs a blur of the lens. */
const sharp = new WeakSet<object>()
export const isSharp = (camera: object): boolean => sharp.has(camera)
