/** What both views draw: the things of a table as atoms, in stage pixels. */
import { luminance, parseColor } from '../stage'
import { blend, type FullLight, type TableLook } from './looks'
import type { Type, Weight } from './measure'
import type { TablePlace } from './places'
import type { TableInk, TableKind } from './things'

interface Atom {
    id: string
    /** The thing that it is a part of. */
    of: string
    kind: TableKind
    /** How much of it is there. */
    a: number
    /** The place on the picture of the line that it stands on, and how: as a wall, or on other slabs. */
    foot?: number
    pose?: 'stand' | 'stack'
}
/** A text on a slab. The place is from the middle of the face, or of the front edge. */
export interface Print { text: string; size: number; weight: Weight; dx: number; dy: number; ink: string; on: 'face' | 'edge'; a: number; relief?: boolean; /** The room for it at each side of its middle. Defaults to the sides of the slab. */ room?: number }
export type Skin = 'body' | 'paint' | 'model' | 'dark' | 'share' | 'paper'
/** A body with a face and a front: a block, a plate, a row, a card, a bar, a model. The rectangle is all of it, with the front. */
export interface Slab extends Atom {
    atom: 'slab'
    x: number; y: number; w: number; h: number; front: number; slope: boolean; round: number; skin: Skin; color?: string; lit: number; lift: number
    joinLeft: number; joinRight: number; prints: Print[]; painted: number
    /** The part at the left that is painted, in pixels from the left side. */
    split: number
    pit: number; warm: number; dim: number
    /** Things lie on it. */
    floor: boolean
    /** It carries things, so it stays flat for a low camera. */
    flat: boolean
    /** A dot on the face: how far from the middle, and how large. */
    dot?: readonly [number, number]
}
export interface Words extends Atom {
    atom: 'words'
    text: string; size: number; weight: Weight; x: number; y: number; w: number; ink: string; base: TableInk; raised: number; stand: boolean; over: boolean; lift: number
    /** It is the definition of a label. */
    means?: boolean
    /** It changes as a number does. */
    live?: boolean
    /** How far it is over the lowest line of its label, in pixels. */
    lines?: number
    /** The room for it, from its left to its right end, where it lies on a body. */
    room?: readonly [number, number]
}
/** A line between two ends. An end has a foot where it is at a thing that stands. `part` is the part of it that is drawn. */
export interface Line extends Atom { atom: 'line'; x: number; y: number; tx: number; ty: number; width: number; ink: string; feet?: readonly [number | undefined,
    number | undefined]; part?: readonly [number, number] }
export interface Ring extends Atom { atom: 'ring'; x: number; y: number; w: number; h: number; round: number; width: number; ink: string; drawn: number }
export interface Slot extends Atom { atom: 'slot'; x: number; y: number; w: number; h: number; round: number }
/** Small things side by side: from one to the next, and the size of one. */
interface Sheet { x: number; y: number; n: number; cols: number; pitch: readonly [number, number]; size: readonly [number, number]; front: number }
export interface Tiles extends Atom, Sheet { atom: 'tiles'; tones: number[]; drops: number[] }
/** The cells of a vector, with values from -1 to 1. */
export interface Cells extends Atom, Sheet { atom: 'cells'; values: number[]; lift: number; /** Numbers are printed on it, in white. */ printed: boolean }
/** Rows into the depth. */
export interface Many extends Atom {
    atom: 'many'
    x: number; y: number; w: number; h: number; row: boolean; cols: number; pitch: readonly [number, number]; size: number; front: number; keyWidth: number
    at: number; first: number; last: number; find: number; found: number
    cell: (cell: number) => ManyCell
}
/** What a cell says, and where the middle of its text is. */
export interface ManyCell { key: string; text: string; tx: number }
/** A beam of light from a place to a place, over a third one. */
export interface Beam extends Atom {
    atom: 'beam'
    x: number; y: number; mx: number; my: number; tx: number; ty: number; width: number; ink: string
    /** How far its middle and its end are over the table because it bends up, and how high its ends are, in stage pixels. */
    rises: readonly [middle: number, end: number]
    high: readonly [start: number, end: number]
    feet?: readonly [number | undefined, number | undefined]
}
/** A store of glass. */
export interface Glass extends Atom { atom: 'glass'; x: number; y: number; w: number; h: number; high: number; lit: number }
export interface Solid extends Atom { atom: 'solid'; name: string; x: number; y: number; w: number; h: number; unit: number; turn: number; lift: number }
export type TableAtom = Slab | Words | Line | Ring | Slot | Tiles | Cells | Beam | Glass | Many | Solid

/** A box on the picture. `foot` is the line that it stands on, for what points at it and for a camera that looks at it. */
export interface Box { x: number; y: number; w: number; h: number; foot?: number; /** It has others over it and under it, so a line comes to its side. */ side?: boolean }
/** The box of some boxes. */
export function around(all: readonly Box[]): Box {
    const x0 = Math.min(...all.map((b) => b.x - b.w / 2)), x1 = Math.max(...all.map((b) => b.x + b.w / 2)), y0 = Math.min(...all.map((b) => b.y - b.h / 2)),
        y1 = Math.max(...all.map((b) => b.y + b.h / 2))
    const feet = all.flatMap(({ foot }) => (foot === undefined ? [] : [foot]))
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0, ...(feet.length > 0 ? { foot: Math.max(...feet) } : {}) }
}

export const TONES = ['none', 'off', 'body', 'word', 'number', 'share', 'accent'] as const
/** The color of a cell with a value from -1 to 1. */
export const cellColor = (look: TableLook, v: number,
    printed = false): string => blend(blend(look.vector.zero, v > 0 ? look.vector.plus : look.vector.minus, Math.min(1, Math.abs(v)) ** 0.8), '#000000',
    printed ? 0.36 : 0)
/** White or black, by what can be read on a color. */
export const readOn = (color: string): string => (luminance(parseColor(color)) > 0.18 ? '#101216' : '#ffffff')

/** What makes the atoms: the colors, the place, the type, and the light of a time. */
export interface Maker {
    readonly look: TableLook
    readonly place: TablePlace
    readonly type: Type
    readonly light: (t: number) => FullLight
    readonly solids: Readonly<Record<string, { size: readonly [number, number]; unit: number }>>
}
