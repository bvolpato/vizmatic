/**
 * The moments of the picture that a narrated film names for its sound. A scene calls `c.mark('lands')` where
 * a die lands, and the mix puts the sound of it on that moment, and not on a word. The scenes hold no sound:
 * film.json says what a moment sounds like.
 */
import type { Block } from './layout'
import type { Node } from './node'

/** Where a moment is in the frame: a thing that is there, or a point. The sound comes from its side of the picture. */
export type MarkPlace = Node | Block | readonly [number, number]

export interface MarkOptions {
    /** Where it happens: a node, a block of the layout, or a point such as [-600, 0]. The sound comes from that side. */
    at?: MarkPlace
    /** For a thing that moves: how long it moves, in seconds. The sound is as long, and follows the thing across the picture. */
    seconds?: number
    /** Seconds after the time of the call. A negative offset is earlier. */
    offset?: number
}

/** One call of `c.mark`. */
export interface Mark {
    name: string
    scene: string
    time: number
    seconds?: number
    at?: MarkPlace
}

/** A moment as the mix reads it. `x` goes from -1 at the left edge of the picture to 1 at the right edge. */
export interface Moment {
    name: string
    scene: string
    time: number
    seconds?: number
    /** The place, or the places of a thing that moves, from the start to the end of its time. */
    x?: number | number[]
}
