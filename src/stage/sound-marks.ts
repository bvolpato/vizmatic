/**
 * The moments of the picture that a narrated film names for its sound. A scene calls `c.mark('lands')` where
 * a die lands, and the mix puts the sound of it on that moment, and not on a word. The scenes hold no sound:
 * film.json says what a mark sounds like.
 */
import type { Block } from './layout'
import type { Node } from './node'

/** A point of the stage. The third number of `stagePoint` of a solid scene has no use here. */
export type MarkPoint = readonly [x: number, y: number, scale?: number]

/**
 * Where a mark is in the frame: a thing that is there, a point, or a function of the time of the film that gives
 * one of them. A function is for a point of a 3D scene, such as `() => view.stagePoint([0, 0, 1])`.
 */
export type MarkPlace = Node | Block | MarkPoint | ((time: number) => Node | Block | MarkPoint | null)

export interface MarkOptions {
    /** Where it happens. The sound comes from that side of the picture, as the camera shows it. */
    at?: MarkPlace
    /** For a thing that moves: how long it moves, in seconds. The sound is as long, and follows the thing across the picture. */
    seconds?: number
    /** Seconds after the time of the call. A negative offset is earlier. */
    offset?: number
}

/** One call of `c.mark`, as a stage keeps it. */
export interface MarkCall {
    name: string
    scene: string
    time: number
    seconds?: number
    at?: MarkPlace
}

/** A mark as the mix reads it. `x` goes from -1 at the left edge of the picture to 1 at the right edge. */
export interface SoundMark {
    name: string
    scene: string
    time: number
    seconds?: number
    /** The place, or the places of a thing that moves, from the start to the end of its time. */
    x?: number | number[]
}

/** A list for a message. A list of nodes is their count: one node has thousands of numbers in it. */
export function listed(list: readonly unknown[]): string {
    const plain = list.length <= 8 && list.every((part) => part === null || typeof part !== 'object' && typeof part !== 'function')
    return plain ? JSON.stringify(list) : `a list of ${list.length} thing${list.length === 1 ? '' : 's'}, and a place is one thing`
}

/** What a place is when it is no point of the stage, for a message. */
export function notAPlace(at: unknown): string | null {
    if (at === null) return 'null, which stagePoint gives for a point behind the camera'
    if (typeof at !== 'object') return typeof at === 'function' ? null : JSON.stringify(at) ?? String(at)
    if ('stagePoint' in at) return 'a 3D scene, and that is the whole picture'
    if ('labelsNow' in at || ('mesh' in at && 'pose' in at)) return 'a part of a 3D scene, and its place on the stage changes with the camera of the scene'
    if (Array.isArray(at)) return (at.length === 2 || at.length === 3) && at.every((part) => Number.isFinite(part)) ? null : listed(at)
    return 'bounds' in at || 'nodes' in at ? null : 'an object'
}
