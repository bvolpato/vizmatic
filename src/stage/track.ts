import type { Ease } from './ease'
import type { FontFamily } from './font'
import type { ShaderDefaults } from './shader-defaults'
import type { FilmSolids } from './solids'

/** The font of a text that names none, outside a film and in a film that names no font. */
export const LIBRARY_FONT: FontFamily = 'sans'

/**
 * The clock every read and write goes through.
 *
 * Compile mode runs the author's function once and records keys. Render mode
 * samples those keys at any time, in any order, so a frame is a pure function of t.
 */
export const clock = {
    now: 0,
    mode: 'free' as 'free' | 'compile' | 'render',
    /** Increments once per rendered frame and invalidates per-frame overlays. */
    frame: 0,
    /** While set, writes to mounted nodes collect here instead of creating keys. */
    capture: null as null | Set<Overlayable>,
    /**
     * The font that the film names for its texts, or null: outside a film, and in a film that names none.
     * A text measures its glyphs when it is made, so the font must be known then. The font of a film lives on
     * its stage. The stage puts it here when the callback of the film starts, at each call that the callback
     * makes on the stage, and while one of its frames is drawn.
     */
    font: null as FontFamily | null,
    /**
     * The stage of the film whose callback runs now, or null outside a film. The stage puts itself here where
     * it puts its font. The layout reads the frame from it, and adds a check for the end of the build: a node
     * that it put off the frame stops the build.
     */
    canvas: null as { readonly width: number; readonly height: number; readonly checks: (() => void)[]; readonly network: boolean; readonly solids?: FilmSolids; readonly shader?: ShaderDefaults } | null,
    /**
     * One of several frames of one moment, whose mean is the motion blur of an export, or null. A picture that blurs
     * motion itself takes only its part of the samples and of the time.
     */
    part: null as { readonly index: number; readonly of: number; readonly open: number } | null,
    /** The shot whose nodes are made now, as a message names it, or null. Its function makes nodes and changes nothing else. */
    making: null as string | null,
    /** The seconds that the picture of a shader or of solids may be late, for one who looks at what is drawn over it. */
    late: 0,
    /** The shaders whose tables a check asks for. */
    tables: null as ReadonlySet<object> | null,
    /** What the JavaScript of a frame takes, for `vizmatic film --cost`, or null when nobody asks. */
    spent: null as null | Spent[],
}

/** The time that one part of a frame takes in JavaScript. */
export interface Spent {
    /** Whose it is, such as `shader 'night'`, and what it is, such as `uniform cells`. */
    readonly who: string
    readonly what: string
    /** Milliseconds. */
    readonly ms: number
}

/** Run a part of a frame, and note its time when somebody asks. */
export function spending<T>(who: string, what: string, run: () => T): T {
    const { spent } = clock
    if (!spent) return run()
    const started = performance.now()
    try {
        return run()
    } finally {
        spent.push({ who, what, ms: performance.now() - started })
    }
}

/** True when a picture of a time before can stand for the picture of this time. */
export const standsIn = (time: number): boolean => time < clock.now && clock.now - time <= clock.late


/** Stop when the function of a shot changes what is on the stage: then a frame would not be the same for each order of the frames. */
export function notInShot(what: () => string): void {
    if (clock.making !== null) throw new Error(`${clock.making} changes ${what()} while its nodes are made. The nodes of a shot are made when a frame needs them, so its function changes nothing that is on the stage. Make the thing in the function, or change it beside the list of shots, with s.at(time, () => ...)`)
}

export interface Overlayable {
    overlay: Map<string, unknown> | null
}

export interface Key<T> {
    t0: number
    t1: number
    ease: Ease | null
    to: T
    /** Value at eased progress. Absent for a step key. */
    at: ((alpha: number) => T) | null
}

/** A key with a duration: the value moves from the start of the key to its end. Every other key is a step, which sets a value at one time. */
const moves = <T>(key: Key<T>): boolean => key.at !== null && key.t1 > key.t0

/** One property over time. Keys sort by start time, and a later key wins from its start. */
export class Track<T> {
    readonly keys: Key<T>[] = []
    constructor(public initial: T) {}

    sample(t: number): T {
        const keys = this.keys
        let lo = 0, hi = keys.length - 1, index = -1
        while (lo <= hi) {
            const mid = (lo + hi) >> 1
            if (keys[mid]!.t0 <= t) {
                index = mid
                lo = mid + 1
            } else {
                hi = mid - 1
            }
        }
        if (index < 0) return this.initial
        const key = keys[index]!
        if (!key.at) return key.to
        if (t >= key.t1) {
            if (!key.ease) return key.to
            const end = key.ease(1)
            return end === 1 ? key.to : key.at(end)
        }
        const span = key.t1 - key.t0
        const raw = span > 0 ? (t - key.t0) / span : 1
        return key.at(key.ease ? key.ease(raw) : raw)
    }

    add(key: Key<T>): void {
        const keys = this.keys
        let index = keys.length
        while (index > 0 && keys[index - 1]!.t0 > key.t0) index--
        keys.splice(index, 0, key)
    }

    step(t: number, value: T): void {
        this.add({ t0: t, t1: t, ease: null, to: value, at: null })
    }

    /**
     * A step that does not take the place of a motion. It sets the value at a time, and a motion that starts
     * at that time stays in effect, whatever the order in which the two were written. A change of the pivot
     * of a node writes the place of the node this way: it keeps the node where it is, and it is not a move.
     * So the order of two animations of one play does not decide if a node moves.
     */
    stepUnder(t: number, value: T): void {
        const keys = this.keys
        let index = keys.length
        while (index > 0 && (keys[index - 1]!.t0 > t || (keys[index - 1]!.t0 === t && moves(keys[index - 1]!)))) index--
        keys.splice(index, 0, { t0: t, t1: t, ease: null, to: value, at: null })
    }

    /** Last time this track changes. */
    get end(): number {
        let end = 0
        for (const key of this.keys) if (key.t1 > end) end = key.t1
        return end
    }
}
