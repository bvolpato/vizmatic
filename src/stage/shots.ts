/**
 * Shots: cuts inside of a scene. Each shot is on the stage until the next one is, and its nodes are made when a frame needs
 * them, so a film of a hundred shots starts as fast as a film of one.
 */
import { getColorTokens, setColorTokens } from './color'
import type { FontFamily } from './font'
import { nodesFor, type LayoutItem } from './layout'
import { Node } from './node'
import type { Stage } from './stage'
import { clock } from './track'

/** What a shot shows: a function that makes its nodes, or the nodes. */
export type ShotPicture = LayoutItem | (() => LayoutItem)

/** A shot of a film: when it starts, in seconds of the film, what it shows, and its name. */
export type Shot = readonly [at: number, picture: ShotPicture, name?: string]

/** A shot of a compiled film, for a tool: a cost, a contact sheet, a check. */
export interface FilmShot {
    readonly name: string
    readonly start: number
    /** When it leaves the stage, or the end of the film. */
    readonly end: number
    /** The scene of a narrated film that it is in. */
    readonly scene?: string
}

/** The first frame at a time or after it. A cut is on a frame, so no frame with a blur has two shots. */
export const cutAt = (stage: Stage, time: number): number => Math.max(0, Math.ceil(time * stage.fps - 1e-4)) / stage.fps

/**
 * A cut is this much before its frame, in seconds. The frames of a part of a film start at a time of their own, so the sum
 * that gives the time of a frame can be a little under the time of the cut.
 */
const EARLY = 1e-6

/** The scenes of solids in a shot have numbers of their own, so that they are the same for each order of the frames. */
const NUMBERS = 1_000_000

/** One shot on the stage. */
export class ShotNode extends Node {
    private picture: (() => LayoutItem) | null = null
    private readonly number: number

    constructor(private readonly stage: Stage, private readonly where: string, readonly name: string, readonly start: number, private readonly until: number, readonly arrives: number, picture: ShotPicture, readonly scene?: string) {
        super()
        this.label = name
        this.number = stage.shotNodes.push(this) * NUMBERS
        if (typeof picture !== 'function') {
            this.add(...this.nodesOf(picture))
            return
        }
        this.picture = picture
        this.draw = () => {
            if (!this.stage.holdsShots) this.make()
            return null
        }
    }

    /** True when the nodes of the shot are there. */
    get made(): boolean {
        return this.picture === null
    }

    /** When the shot leaves the stage, by the timeline. */
    get end(): number {
        const gone = this.tracks?.get('visible')?.keys.find((key) => key.t0 > this.start && key.to === false)?.t0 ?? Infinity
        // A film can take it away before the next shot.
        return gone < this.until - 2 * EARLY ? gone : this.until
    }

    private nodesOf(picture: LayoutItem): Node[] {
        const nodes = nodesFor(`${this.where}: the shot "${this.name}"`, picture, 'what it shows')
        if (nodes.length === 0) throw new Error(`${this.where}: the shot "${this.name}" shows no node. Give a node, or a function that gives one`)
        const taken = nodes.find((node) => node.mounted)
        if (taken) throw new Error(`${this.where}: the shot "${this.name}" shows ${taken.label ? `the node "${taken.label}"` : 'a node'} that is on the stage already. A shot makes its own nodes: give a function that makes them`)
        return nodes
    }

    /** Make the nodes, as if the film were at the start of the shot. */
    make(): void {
        const { picture, stage } = this
        if (!picture) return
        const { solids, checks } = stage, scenes = solids.scenes.length, before = checks.length, time = stage.time
        const found = { mode: clock.mode, now: clock.now, font: clock.font as FontFamily | null, canvas: clock.canvas, capture: clock.capture, colors: getColorTokens() }
        setColorTokens(stage.look.colors)
        clock.mode = 'compile'
        clock.now = stage.time = this.start
        clock.font = stage.font
        clock.canvas = stage
        clock.capture = null
        clock.making = `${this.where}: the shot "${this.name}"`
        solids.shot = { first: scenes, number: this.number }
        try {
            const nodes = this.nodesOf(picture())
            clock.making = null
            clock.now = this.arrives
            this.add(...nodes)
            // The checks of the film ran before these nodes were there.
            if (stage.complete) for (const check of stage.checks) check()
            this.picture = this.draw = null
        } catch (error) {
            // A font that loads stops this, and the next call starts again.
            clock.making = null
            solids.scenes.length = scenes
            checks.length = before
            for (const child of [...this.children]) this.drop(child)
            if (error instanceof Error && !error.message.includes(`the shot "${this.name}"`)) error.message = `${this.where}: the shot "${this.name}": ${error.message}`
            throw error
        } finally {
            solids.shot = null
            clock.making = null
            stage.time = time
            setColorTokens(found.colors)
            clock.mode = found.mode
            clock.now = found.now
            clock.font = found.font
            clock.canvas = found.canvas
            clock.capture = found.capture
        }
    }

    /** When the timeline is complete: a shot that no frame shows stops the film, and one that ends with the film stays in its last picture. */
    finish(): void {
        const { duration, fps } = this.stage, seconds = (time: number) => Math.round(time * 100) / 100
        // A film has one frame at least.
        if (this.start > Math.max(duration, 1 / fps) - 0.5 / fps) {
            throw new Error(`${this.where}: the shot "${this.name}" starts at ${seconds(this.start)} s, and the film ends at ${seconds(duration)} s, so no frame shows it. Say how long it stays: give the end of the last shot, such as { end: ${seconds(this.start + 3)} }, or wait after the list with s.wait(3)`)
        }
        if (this.until < duration - EARLY) return
        const keys = this.tracks?.get('visible')?.keys ?? [], hides = keys.findIndex((key) => key.t0 === this.until && key.to === false)
        if (hides >= 0) keys.splice(hides, 1)
    }

    override clone(): this {
        this.make()
        return super.clone()
    }
}

/** Check a list of shots, and put them on the stage. Each one leaves at the start of the next one, and the last one at `end`. */
export function placeShots(stage: Stage, where: string, list: readonly Shot[], end: number, scene?: string): ShotNode[] {
    if (!Array.isArray(list) || list.length === 0) throw new Error(`${where}: give a list of shots, each with its time and a function that makes its nodes, such as [[0, () => wide()], [4.2, () => near()]]`)
    const shots = list.map((shot, k) => {
        const given: unknown = shot
        if (!Array.isArray(given) || given.length < 2 || given.length > 3) throw new Error(`${where}: shot ${k} is not [time, function] or [time, function, name]. Give the time of the cut, and a function that makes the nodes of the shot`)
        const [at, picture, name = scene === undefined ? `shot ${k + 1}` : `${scene} ${k + 1}`] = shot
        if (typeof at !== 'number' || !Number.isFinite(at) || at < 0) throw new Error(`${where}: the time of shot ${k} is ${typeof at === 'string' ? JSON.stringify(at) : String(at)}. Give seconds of the film, 0 or more`)
        if (typeof name !== 'string' || name.trim() === '') throw new Error(`${where}: the name of shot ${k} is ${JSON.stringify(name)}. Give a short text, such as 'the bell'`)
        return { at: cutAt(stage, at), asked: at, picture, name }
    })
    const seconds = (time: number) => Math.round(time * 100) / 100
    for (const [k, { at, asked, name }] of shots.entries()) {
        const before = shots[k - 1]
        if (before && at <= before.at) throw new Error(`${where}: the shot "${name}" starts at ${seconds(asked)} s, and the shot before it, "${before.name}", at ${seconds(before.asked)} s. Give times that rise, at least one frame apart`)
    }
    const last = shots[shots.length - 1]!
    if (last.at >= end) throw new Error(`${where}: the shot "${last.name}" starts at ${seconds(last.asked)} s, and the last shot ends at ${seconds(end)} s. Give it an earlier time`)
    return shots.map(({ at, picture, name }, k) => {
        // Nodes that the film gave can have a play at the cut, so they come at its time and not before. So does what comes
        // after the last shot, which can be a picture of another kind.
        const arrival = (shot: { at: number; picture: ShotPicture }) => Math.max(0, typeof shot.picture === 'function' ? shot.at - EARLY : shot.at)
        const next = shots[k + 1], until = next?.at ?? end, node = new ShotNode(stage, where, name, at, until, arrival({ at, picture }), picture, scene)
        stage.at(node.arrives, () => stage.add(node))
        if (Number.isFinite(until)) stage.at(next ? arrival(next) : until, () => stage.remove(node))
        return node
    })
}

/**
 * Cuts in a film: `shots(s, [[0, () => wide()], [4.2, () => near()]], { end: 9 })`. Each shot is on the stage until the next
 * one, and the last one until `end`, or to the end of the film. The nodes of a shot are made when a frame needs them, so its
 * function makes nodes and calls nothing of the stage. In a narrated film, use `c.shots`.
 */
export function shots(stage: Stage, list: readonly Shot[], options: { end?: number } = {}): void {
    if (typeof (stage as Partial<Stage> | null)?.mountAt !== 'function') throw new Error('shots: the first argument is the stage, such as shots(s, [[0, () => wide()], [4.2, () => near()]])')
    for (const key of Object.keys(options)) if (key !== 'end') throw new Error(`shots: there is no option ${key}. The option is end, the time at which the last shot leaves`)
    const { end = Infinity } = options
    if (!(end > 0)) throw new Error(`shots: end is ${String(end)}. Give the time at which the last shot leaves, in seconds of the film`)
    placeShots(stage, 'shots', list, end === Infinity ? end : cutAt(stage, end))
}
