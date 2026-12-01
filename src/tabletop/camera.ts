/** The camera of a table: shots as data. Each shot is a pose, and the camera goes from pose to pose on a path of the stage. */
import { cameraPath, clamp, lerp, type CameraPath, type CameraPose, type CameraView } from '../stage'
import type { Box } from './atoms'
import { go } from './measure'
import { C, FAR, highAt, onTable, S } from './project'
import { listed, said, type TableSpot } from './things'

/** How steep the camera looks down at the layout. */
export const E = 0.90
const PX = 100

export type TableShotName = 'table' | 'wide' | 'near' | 'macro' | 'low' | 'level' | 'over' | 'into'
/** A shot: what the camera looks at, from where, and how it comes there. */
export interface TableShot {
    /** When the camera starts to go there, in seconds of the film. The first shot is there from the start of its picture. */
    at?: number
    /** 'table' is the whole picture from a chair: the far edge and the room are behind the things. 'wide' is the whole picture from above, for much text: there the layout is exact. 'near' frames a thing. 'macro' is near with little depth. 'low' looks along the table. 'level' is as low as the things. 'over' looks straight down. 'into' is so near that the thing is larger than the frame. Defaults to 'near' with `of`, and to 'table'. */
    shot?: TableShotName
    /** What it looks at: a place, a thing, or things. */
    of?: TableSpot | readonly string[]
    /** The camera goes on from `of` to here, slowly, until the next shot or the end of its picture. */
    to?: TableSpot
    /** How long the way to this shot takes. 0 is a cut. Defaults to 1.4. */
    seconds?: number
    /** What is sharp. Defaults to what it looks at. */
    focus?: TableSpot
    /** How far the camera goes around what it looks at, in radians. More goes to the right. Defaults to 0. */
    turn?: number
    /** Nearer than the shot is by itself, as a factor. Defaults to 1. */
    zoom?: number
    /** How little depth is sharp, as a factor of that of the shot. 0 is all sharp. Defaults to 1. */
    open?: number
    /** A camera of the film, in place of a named shot. Units are hundreds of stage pixels, x goes to the right, y away from us, and z up. */
    pose?: CameraPose
}

/** What each shot is: how steep, how far, how much of the frame the thing has, the most zoom, and how many pixels a thing three units behind it is out of focus. */
const SHOTS: Record<TableShotName, { el: number; far: number; fills: number; most: number; soft: number }> = {
    table: { el: 0.54, far: 42, fills: 0, most: 1, soft: 0.85 },
    wide: { el: E, far: FAR, fills: 0, most: 1, soft: 0.8 },
    near: { el: 0.86, far: 60, fills: 0.58, most: 2.4, soft: 2.5 },
    macro: { el: 0.62, far: 26, fills: 0.72, most: 4.2, soft: 13 },
    low: { el: 0.36, far: 16, fills: 0.66, most: 3.2, soft: 5 },
    level: { el: 0.15, far: 17, fills: 0.56, most: 2.6, soft: 7 },
    over: { el: 1.40, far: 70, fills: 0.66, most: 2.2, soft: 1.5 },
    into: { el: 0.78, far: 24, fills: 1.25, most: 6, soft: 8 },
}
export const SHOT_NAMES = Object.keys(SHOTS) as TableShotName[]
const KEYS: readonly (keyof TableShot)[] = ['at', 'shot', 'of', 'to', 'seconds', 'focus', 'turn', 'zoom', 'open', 'pose']

/** What the flat view shows of a shot. */
export interface View { x: number; y: number; zoom: number }
/** A shot with its pose, its flat view, and its times. */
interface Placed { at: number; arrives: number; leaves: number; pose: CameraPose; view: View; end: { pose: CameraPose; view: View } | null }

export interface CameraOf { path(t: number): CameraView; view(t: number): View; /** True where the camera is on its way between two shots, or cuts. */ moving(t: number): boolean }

/** Where the middle of the layout is on the picture of a shot from a chair, so that the room is over the things, and how many pixels one unit is there. */
const CHAIR = { down: 150, scale: 84 }
/** How far letters and walls rise to a camera that is as steep as this. */
export function tiltAt(steep: number): number { const u = clamp((0.85 - steep) / 0.17); return u * u * (3 - 2 * u) * (Math.PI / 2 - 0.03) }
/** A part of the height of what stands: a low camera sees all of it, and one from above sees less. */
export const tallAt = (steep: number): number => 1 - (1 - C) * clamp(tiltAt(steep) / 1.5)
/** The middle of a box in space. What stands is over the line of its foot. */
export function middleOf({ x, y, foot }: Pick<Box, 'x' | 'y' | 'foot'>, up: number, steep: number): [number, number, number] {
    if (foot === undefined) { const p = onTable(x / PX, -y / PX, up); return [p.x, p.y, up] }
    const at = onTable(0, -foot / PX, 0).y, z = Math.max(0, highAt(-y / PX, at)) * tallAt(steep)
    return [x / PX * (FAR + at * C - z * S) / FAR, at, z]
}
/** A pose of a shot that looks at a box of the picture. */
export function poseOf(name: TableShotName, box: Box | null, { turn = 0, zoom = 1, open = 1 }: TableShot, focus: Box | null): { pose: CameraPose; view: View } {
    const shot = SHOTS[name], whole = name === 'wide' || name === 'table', at = box ?? { x: 0, y: 0, w: 1920, h: 1080 }
    const near = whole ? zoom : Math.max(0.5, Math.min(shot.most, 1920 * shot.fills / Math.max(at.w, 60), 1080 * shot.fills / Math.max(at.h, 60))) * zoom
    const [x, y] = whole && !box ? [0, 0] : [at.x, at.y],
        [px, py, up] = middleOf(whole ? { x, y } : at, whole ? 0 : name === 'level' ? 0.7 : 0.5 * clamp((E - shot.el) / 0.4), shot.el),
        f = focus ? middleOf(focus, 0.3, shot.el) : null, far = name === 'wide' ? FAR / Math.sqrt(near) : shot.far
    const view = { x, y, zoom: near },
        sharp: [number, number, number] = f ? [f[0], f[1], focus!.foot === undefined ? 0.4 : f[2]] : at.foot !== undefined && !whole ? [px, py, up] : [px, py - (whole ? 0 : 0.3), 0.4]
    if (!SHIFTED.includes(name)) {
        const lens = far * PX * near
        return { view,
            pose: { eye: [px + far * Math.sin(turn) * Math.cos(shot.el), py - far * Math.cos(turn) * Math.cos(shot.el), up + far * Math.sin(shot.el)],
                target: [px, py, up], lens, center: [0, 0], focus: sharp, aperture: shot.soft * open * far * (far + 3) / (3 * lens) } }
    }
    // A lens that shifts: the camera looks straight ahead from its height, and the picture is moved down, so that what stands is upright in the picture.
    const back = far * Math.cos(shot.el), high = far * Math.sin(shot.el), lens = back * (name === 'table' ? CHAIR.scale * near : PX * near),
        down = name === 'table' ? CHAIR.down * Math.min(1, near) : name === 'level' ? 90 : 60
    return { view,
        pose: { eye: [px + back * Math.sin(turn), py - back * Math.cos(turn), up + high], target: [px, py, up + high], lens, center: [0, down - lens * high / back],
            focus: sharp, aperture: shot.soft * open * back * (back + 3) / (3 * lens) } }
}
/** The shots whose verticals stand. */
const SHIFTED: readonly TableShotName[] = ['table', 'low', 'level']
/** How steep a camera looks down at what is sharp. */
export function steepness(pose: CameraView): number { const f = pose.focus as readonly number[]; return Math.atan2(pose.eye[2] - f[2]!, Math.hypot(pose.eye[0] - f[0]!, pose.eye[1] - f[1]!)) }

/** The camera of one picture. `boxAt` says where a thing is at a time. */
export function cameraOf(who: string, given: TableShot | readonly TableShot[] | undefined, from: number, until: number, boxAt: (spot: TableSpot | readonly string[], t: number) => Box): CameraOf {
    const shots = given === undefined ? [{}] : Array.isArray(given) ? given as readonly TableShot[] : [given as TableShot]
    if (shots.length === 0) throw new Error(`tabletop: the camera of ${who} is an empty list. Give a shot: { shot: 'near', of: 'model' }`)
    const placed = shots.map((shot, i): Placed => {
        const what = `shot ${i} of ${who}`
        if (!shot || typeof shot !== 'object') throw new Error(`tabletop: ${what} is ${said(shot)}. Give { at: 4, shot: 'near', of: 'model' }`)
        for (const key in shot) if (!KEYS.includes(key as keyof TableShot)) throw new Error(`tabletop: ${what} has no ${key}. A shot has ${KEYS.join(', ')}`)
        const name = shot.shot ?? (shot.of === undefined ? 'table' : 'near'), seconds = i === 0 ? 0 : shot.seconds ?? 1.4, at = i === 0 ? from : shot.at, next = shots[i + 1]?.at
        if (!SHOT_NAMES.includes(name)) throw new Error(`tabletop: the shot ${i} of ${who} is ${said(shot.shot)}. Give ${listed(SHOT_NAMES)}`)
        if (i === 0 && shot.at !== undefined && shot.at > from + 1e-6) throw new Error(`tabletop: ${what} starts at ${said(shot.at)} s, and the first shot is there from the start of its picture, at ${from} s. Leave at out, or put a shot before it: [{}, { at: ${said(shot.at)}, ... }]`)
        if (typeof at !== 'number') throw new Error(`tabletop: ${what} has no time. Give when the camera starts to go there: at: 4`)
        if (!(seconds >= 0)) throw new Error(`tabletop: seconds of ${what} is ${String(seconds)}. Give how long the way takes, such as 1.4, and 0 for a cut`)
        if (next !== undefined && next < at + seconds) throw new Error(`tabletop: ${what} starts at ${at} s and takes ${seconds} s, and the next one starts at ${next} s. Give a later time, or a shorter way`)
        for (const [key, right, want] of [['zoom', (v: number) => v > 0, 'a factor over 0, such as 1.3'],
            ['open', (v: number) => v >= 0, 'a factor that is not under 0, such as 2'],
            ['turn', () => true,
                'an angle in radians, such as 0.3']] as const) { const v = shot[key]; if (v !== undefined && !(typeof v === 'number' && Number.isFinite(v) && right(v))) throw new Error(`tabletop: ${key} of ${what} is ${said(v)}. Give ${want}`) }
        if (Array.isArray(shot.of) && shot.of.length === 0) throw new Error(`tabletop: of of ${what} is an empty list. Give the ids of things, such as ['cat', 'sat'], or a place [x, y]`)
        if (shot.to !== undefined && shot.of === undefined) throw new Error(`tabletop: ${what} goes on to ${said(shot.to)} and starts at nothing. Give of: what it looks at first`)
        if (name !== 'wide' && name !== 'table' && shot.of === undefined && !shot.pose) throw new Error(`tabletop: ${what} is ${said(name)} and looks at nothing. Give of: the id of a thing, or a place [x, y]`)
        const arrives = at + seconds, box = shot.of === undefined ? null : boxAt(shot.of, arrives), focus = shot.focus === undefined ? null : boxAt(shot.focus, arrives), leaves = next ?? until
        const known = poseOf(name, box, shot, focus), made = shot.pose ? { view: known.view, pose: shot.pose } : known, to = shot.to === undefined ? null : boxAt(shot.to, leaves)
        return { at, arrives, leaves, ...made, end: to ? poseOf(name, { ...box!, x: to.x, y: to.y, ...(to.foot === undefined ? {} : { foot: to.foot }) }, shot, focus) : null }
    })
    // A cut is the end of a path, and the start of the next one.
    const parts: { from: number; path: CameraPath }[] = []
    let poses: [number, CameraPose][] = []
    const push = (t: number, pose: CameraPose) => { const last = poses[poses.length - 1]; if (last && t <= last[0] + 1e-6) poses.pop(); poses.push([t, pose]) }
    placed.forEach((one, i) => {
        const before = placed[i - 1]
        if (i > 0 && one.arrives === one.at) { parts.push({ from: poses[0]![0], path: cameraPath(poses, { hand: 0 }) }); poses = [] }
        else if (before) push(one.at, before.end?.pose ?? before.pose)
        push(one.arrives, one.pose)
        if (one.end) push(Math.max(one.leaves, one.arrives + 0.1), one.end.pose)
    })
    parts.push({ from: poses[0]![0], path: cameraPath(poses, { hand: 0 }) })
    const mix = (a: View, b: View, u: number): View => ({ x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), zoom: Math.exp(lerp(Math.log(a.zoom), Math.log(b.zoom), u)) })
    return {
        path: (t) => { let k = 0; while (k + 1 < parts.length && t >= parts[k + 1]!.from - 1e-6) k++; return parts[k]!.path(t) },
        view: (t) => {
            let i = 0
            while (i + 1 < placed.length && t >= placed[i + 1]!.at) i++
            const one = placed[i]!, before = placed[i - 1], here = one.end ? mix(one.view, one.end.view, clamp((t - one.arrives) / Math.max(0.1, one.leaves - one.arrives))) : one.view
            return before && t < one.arrives ? mix(before.end?.view ?? before.view, one.view, go(t, one.at, one.arrives - one.at)) : here
        },
        moving: (t) => placed.some((one, i) => i > 0 && t >= one.at && t < one.arrives),
    }
}

/** A camera between two. */
export function mixPose(a: CameraView, b: CameraView, u: number, dx: number): CameraView {
    const v = (p: readonly number[], q: readonly number[], k: number): [number, number, number] => [lerp(p[0]!, q[0]! + k, u), lerp(p[1]!, q[1]!, u), lerp(p[2]!, q[2]!, u)]
    return { eye: v(a.eye, b.eye, dx), target: v(a.target, b.target, dx), lens: lerp(a.lens, b.lens, u), roll: lerp(a.roll, b.roll, u),
        center: [lerp(a.center[0], b.center[0], u), lerp(a.center[1], b.center[1], u)], focus: v(a.focus as readonly number[], b.focus as readonly number[], dx),
        aperture: lerp(a.aperture, b.aperture, u) }
}
