/** What is on the table at a time: the pictures with their borders, the camera, and where the light is. */
import { lerp, type CameraView } from '../stage'
import { around, type Box, type Maker, type TableAtom } from './atoms'
import { cameraOf, mixPose, type CameraOf, type TableShot, type View } from './camera'
import { Layout, shownOf, type Shown } from './layout'
import type { FullLight } from './looks'
import { go, kitAt, type TableKit } from './measure'
import { onTable, PX } from './project'
import { listed, said, type TableSpot, type TableThing } from './things'

/** From one place of the table to the next one, in stage pixels. */
export const PLACE = 1960
/** When the light goes to things, and to which: their ids, or null for all. */
export type TableSpotlight = readonly [at: number, of: string | readonly string[] | null]
export type TableThings = readonly TableThing[] | ((t: number, kit: TableKit) => readonly TableThing[])
export interface TablePicture {
    things: TableThings
    /** A shot, or shots with their times. Defaults to 'table'. */
    camera?: TableShot | readonly TableShot[]
    /** When it starts. The first picture is there from the start. */
    at?: number
    /** How the camera comes to it: on along the table, in to a thing, out of it, or with a cut. Defaults to 'along'. */
    by?: 'along' | 'in' | 'out' | 'cut'
    /** Seconds of the way. Defaults to 0.95. */
    seconds?: number
    /** For in and out: what the camera goes to in the picture before, and where it comes from in this one. */
    from?: TableSpot
    to?: TableSpot
}
const PICTURE_KEYS: readonly (keyof TablePicture)[] = ['things', 'camera', 'at', 'by', 'seconds', 'from', 'to']

export interface State {
    t: number
    /** What the flat view shows, and the camera of the solid one. */
    view: View
    pose: CameraView
    atoms: TableAtom[]
    /** Where the things are, with what stands out of them, in pixels of the table. */
    boxes: Map<string, Box>
    /** What the light is on, with the way of the camera taken away, and how much it is. */
    spot: { box: Box; amount: number }
    /** How far the camera is on its way to the next place, in pixels, and the place where it started. */
    pan: number
    place: number
    /** The camera is between two pictures, or between two shots. */
    moving: boolean
    /** The picture. */
    i: number
}

// ── Pictures ────────────────────────────────────────────────────────────────

const ZOOM = Math.log(2.1), WAY = 0.95, WAYS: readonly string[] = ['along', 'in', 'out', 'cut']
interface Known extends TablePicture { at: number; by: 'along' | 'in' | 'out' | 'cut'; seconds: number }

/** The state of a film of pictures. */
export class Pictures {
    readonly list: readonly Known[]
    private last: { t: number; state: State } | null = null
    private readonly cameras = new Map<number, CameraOf>()
    private readonly borders = new Map<string, readonly [number, number]>()
    /** The end of the last picture, for a camera that goes on to it. */
    end = Infinity

    constructor(pictures: readonly TablePicture[], from: number, private readonly maker: Maker, private readonly spots: readonly TableSpotlight[] = []) {
        this.list = pictures.map((picture, i): Known => {
            if (!picture || typeof picture !== 'object') throw new Error(`tabletop: picture ${i} is ${said(picture)}. Give what is on it: { at: 8, things: [...] }`)
            for (const key in picture) if (!PICTURE_KEYS.includes(key as keyof TablePicture)) throw new Error(`tabletop: picture ${i} has no ${key}. It has ${PICTURE_KEYS.join(', ')}`)
            const { at, by = i === 0 ? 'cut' : 'along', seconds = WAY } = picture
            if (i > 0 && typeof at !== 'number') throw new Error(`tabletop: picture ${i} has no time. Give when it starts, in seconds of the film: { at: 8, things: [...] }`)
            if (!WAYS.includes(by)) throw new Error(`tabletop: by of picture ${i} is ${said(by)}. Give ${listed(WAYS)}`)
            if (typeof picture.things !== 'function' && !Array.isArray(picture.things)) throw new Error(`tabletop: things of picture ${i} is ${said(picture.things)}. Give a list of things, or a function (t, kit) => [...]`)
            if (!(seconds >= 0)) throw new Error(`tabletop: seconds of picture ${i} is ${String(seconds)}. Give how long the way of the camera takes, such as 0.95`)
            for (const key of ['from',
                'to'] as const) if (picture[key] !== undefined && by !== 'in' && by !== 'out') throw new Error(`tabletop: picture ${i} has ${key}, and it comes by ${said(by)}, which goes to no thing. Give by: 'in' or by: 'out', or leave ${key} out`)
            return { ...picture, at: i === 0 ? Math.min(at ?? from, from) : at!, by, seconds: by === 'cut' ? 0 : seconds }
        })
        this.list.forEach((picture, i) => {
            const before = this.list[i - 1]
            if (!before) return
            if (picture.at < 0) throw new Error(`tabletop: picture ${i} starts at ${picture.at} s, which is before the film. Give a time of the film`)
            if (i > 1 && picture.at < before.at + before.seconds) throw new Error(`tabletop: picture ${i} starts at ${picture.at} s, and the camera comes to the one before until ${(before.at + before.seconds).toFixed(2)} s. Give a later time`)
        })
    }

    private things(i: number, t: number): Shown[] { const { things } = this.list[i]!; return shownOf(typeof things === 'function' ? things(t, kitAt(this.maker.type, t)) : things, t) }
    /** Where a thing of a picture is at a time. */
    private boxOf(i: number, spot: TableSpot | readonly string[], t: number, who: string): Box {
        if (typeof spot !== 'string' && typeof spot[0] === 'number') return { x: spot[0], y: spot[1] as number, w: 0, h: 0 }
        const { boxes } = new Layout(this.things(i, t), t, this.maker), names = (typeof spot === 'string' ? [spot] : spot) as readonly string[],
            all = names.map((name) => { const b = boxes.get(name); if (!b) throw new Error(`tabletop: ${who} goes to ${said(name)}, and no such thing is in its picture at ${t.toFixed(2)} s. The things are ${[...boxes.keys()].slice(0, 12).join(', ')}`); return b })
        return around(all)
    }
    private camera(i: number): CameraOf {
        let one = this.cameras.get(i)
        if (!one) { const picture = this.list[i]!,
            until = Math.min(this.list[i + 1]?.at ?? this.end, picture.at + 600); this.cameras.set(i,
                one = cameraOf(`picture ${i}`, picture.camera, picture.at, until, (spot, t) => this.boxOf(i, spot, Math.max(t, picture.at), `the camera of picture ${i}`))) }
        return one
    }
    /** Where the camera goes to in the picture before a border, or comes from in the one after. */
    private border(i: number, first: boolean): readonly [number, number] {
        const picture = this.list[i]!, spot = first ? picture.from : picture.to, key = `${i}${first}`
        let known = this.borders.get(key)
        if (!known) { const box = spot === undefined ? { x: 0, y: 0 } : this.boxOf(first ? i - 1 : i, spot, first ? picture.at : picture.at + picture.seconds,
            `picture ${i}`); this.borders.set(key, known = [box.x, box.y]) }
        return known
    }

    /** The light of a time. */
    lightOf(t: number): FullLight { return this.maker.light(t) }
    /** The ids that the light is on at a time, and those before, and how far it is on its way. */
    litAt(t: number): { now: readonly string[] | null; before: readonly string[] | null; u: number } {
        let k = -1
        while (k + 1 < this.spots.length && t >= this.spots[k + 1]![0]) k++
        const ids = (i: number): readonly string[] | null => { const of = i < 0 ? null : this.spots[i]![1]; return typeof of === 'string' ? [of] : of }
        return { now: ids(k), before: ids(k - 1), u: k < 0 ? 1 : go(t, this.spots[k]![0] - 0.1, 0.5) }
    }
    /** A thing that the light goes to is there when the light comes, or soon after. */
    checkSpots(): void {
        this.spots.forEach(([at, of], k) => {
            const ids = of === null ? [] : typeof of === 'string' ? [of] : of, until = Math.min(this.spots[k + 1]?.[0] ?? this.end, at + 0.8, this.end),
                known = new Set([at, (at + until) / 2, until - 1e-3].filter((t) => t >= this.list[0]!.at).flatMap((t) => [...this.at(Math.max(0, t)).boxes.keys()]))
            const missing = at > this.end ? undefined : ids.find((id) => !known.has(id))
            if (missing !== undefined) throw new Error(`tabletop: the spotlight goes to ${said(missing)} at ${at.toFixed(2)} s, and no such thing is there. The things are ${[...known].slice(0, 12).join(', ')}`)
        })
    }
    private spotAt(t: number, boxes: Map<string, Box>, shift: number): State['spot'] {
        const { now, before, u } = this.litAt(t), lit = (ids: readonly string[] | null): Box | null => {
            const all = (ids ?? []).flatMap((id) => { const b = boxes.get(id); return b ? [b] : [] })
            if (all.length === 0) return null
            const box = around(all)
            return { ...box, x: box.x + shift }
        }
        const a = lit(before), b = lit(now)
        if (!a && !b) return { box: { x: 0, y: 0, w: 1920, h: 1080 }, amount: 0 }
        if (!a || !b) return { box: (b ?? a)!, amount: b ? u : 1 - u }
        return { box: { x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), w: lerp(a.w, b.w, u), h: lerp(a.h, b.h, u), foot: lerp(a.foot ?? a.y, b.foot ?? b.y, u) }, amount: 1 }
    }

    /** Where the camera is. */
    frame(t: number): Frame {
        const { list } = this
        let i = 0
        while (i + 1 < list.length && t >= list[i + 1]!.at) i++
        const picture = list[i]!, since = t - picture.at, place = list.slice(0, i + 1).filter((one, k) => k > 0 && one.by === 'along' && t >= one.at + one.seconds).length, camera = this.camera(i)
        if (i === 0 || since >= picture.seconds) return { i, view: camera.view(t), pose: camera.path(t), pan: 0, place, way: null, share: 1, moving: camera.moving(t) }
        const before = this.camera(i - 1)
        if (picture.by === 'along') { const u = go(t, picture.at, picture.seconds), a = before.view(picture.at),
            b = camera.view(t); return { i, view: { x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), zoom: lerp(a.zoom, b.zoom, u) },
                pose: mixPose(before.path(picture.at), camera.path(t), u, PLACE / PX), pan: u * PLACE, place, way: 'along', share: u, moving: true } }
        // Into the old picture faster and faster, and slower and slower to the new one. The change is at the fastest moment, between two frames of 30 a second.
        const half = (Math.floor((picture.at + picture.seconds / 2) * 30) + 0.5) / 30, first = t < half,
            share = first ? (t - picture.at) / (half - picture.at) : 1 - (t - half) / (picture.at + picture.seconds - half), sign = picture.by === 'in' ? 1 : -1
        const v = first ? before.view(picture.at) : camera.view(t), pose = first ? before.path(picture.at) : camera.path(t), spot = this.border(i, first),
            z = Math.exp(ZOOM * share * share * sign * (first ? 1 : -1)), pull = Math.min(1, (z > 1 ? 1 - 1 / z : 0) * 1.6)
        const p = onTable(lerp(v.x, spot[0], pull) / PX, -lerp(v.y, spot[1], pull) / PX, 0), q = onTable(v.x / PX, -v.y / PX, 0), d = [p.x - q.x, p.y - q.y] as const,
            move = (w: readonly number[]): [number, number, number] => [w[0]! + d[0], w[1]! + d[1], w[2]!]
        return { i, view: { zoom: v.zoom * z, x: lerp(v.x, spot[0], pull), y: lerp(v.y, spot[1], pull) },
            pose: { ...pose, eye: move(pose.eye), target: move(pose.target), focus: move(pose.focus as readonly number[]), lens: pose.lens * z }, pan: 0, place,
            way: first ? 'before' : 'after', share, moving: true }
    }

    at(t: number): State {
        if (this.last && this.last.t === t) return this.last.state
        const { maker } = this, { i, view, pose, pan, place, way, share, moving } = this.frame(t), base = { t, view, pose, pan, place, moving, i }, picture = this.list[i]!
        let state: State
        if (way === 'along') {
            const shown = this.things(i - 1, picture.at), now = this.things(i, t), ids = new Set(now.map(({ id }) => id)), was = new Set(shown.map(({ id }) => id))
            const left = new Layout(shown.filter(({ id }) => !ids.has(id)), picture.at, { ...maker, light: () => maker.light(t) }), next = new Layout(now, t, maker)
            for (const atom of left.atoms) if (atom.atom === 'words' && atom.over) atom.a *= 1 - share
            for (const atom of next.atoms) { const dx = was.has(atom.of) ? pan : PLACE; if (!(atom.atom === 'words' && atom.over)) { atom.x += dx; if (atom.atom === 'line' || atom.atom === 'beam') atom.tx += dx; if (atom.atom === 'beam') atom.mx += dx } else if (!was.has(atom.of)) atom.a *= share }
            const boxes = new Map([...next.boxes].map(([id, b]) => [id, { ...b, x: b.x + (was.has(id) || was.has(id.slice(0, id.lastIndexOf('.'))) ? pan : PLACE) }]))
            state = { ...base, atoms: [...left.atoms, ...next.atoms], boxes, spot: this.spotAt(t, next.boxes, PLACE - pan) }
        } else {
            const made = way === 'before' ? new Layout(this.things(i - 1, picture.at), picture.at, { ...maker, light: () => maker.light(t) }) : new Layout(this.things(i, t), t, maker)
            state = { ...base, atoms: made.atoms, boxes: made.boxes, spot: this.spotAt(t, made.boxes, 0) }
        }
        this.last = { t, state }
        return state
    }
}

/** The camera at a time, the picture, and how far it is on its way to it. */
export interface Frame { i: number; view: View; pose: CameraView; pan: number; place: number; way: 'along' | 'before' | 'after' | null; share: number; moving: boolean }
