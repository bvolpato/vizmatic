/** What is on the table at a time: the pictures with their borders and the camera, and each thing as the atoms that both views draw. */
import { snap } from '../stage'
import type { CameraView } from '../stage'
import { cameraOf, mixPose, type CameraOf, type TableShot, type View } from './camera'
import { linear, type FullLight, type TableInks, type TableLook } from './looks'
import type { TablePlace } from './places'
import { blockSize, clamp01, go, lerp, NUM, plateSize, kitAt, there, type TableKit, type Type, type Weight } from './measure'
import { C, onTable, PX } from './project'
import { checked, idOf, type TableInk, type TableKind, type TableSpot, type TableThing } from './things'

/** From one place of the table to the next one, in stage pixels. */
export const PLACE = 1960
/** When the light goes to things, and to which: their ids, or null for all. */
export type TableSpotlight = readonly [at: number, on: string | readonly string[] | null]
export type TableThings = readonly TableThing[] | ((t: number, kit: TableKit) => readonly TableThing[])
export interface TablePicture {
    things: TableThings
    /** A shot, or shots with their times. Defaults to 'wide'. */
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

// ── Atoms ───────────────────────────────────────────────────────────────────

interface Atom { id: string; of: string; kind: TableKind; /** How much of it is there. */ a: number; /** The place on the picture of the line that it stands on, and how: as a wall, or on other slabs. */ foot?: number; pose?: 'stand' | 'stack' }
/** A text on a slab. The place is from the middle of the face, or of the front edge. */
export interface Print { text: string; size: number; weight: Weight; dx: number; dy: number; ink: string; on: 'face' | 'edge'; /** How much of it there is. */ a: number; relief?: boolean }
export type Skin = 'body' | 'paint' | 'model' | 'dark' | 'share' | 'paper'
/** A body with a face and a front: a block, a plate, a row, a card, a bar, a model. The rectangle is all of it, with the front. */
export interface Slab extends Atom {
    atom: 'slab'; x: number; y: number; w: number; h: number; front: number; slope: boolean; round: number; skin: Skin; color?: string; lit: number; lift: number; joinLeft: number; joinRight: number
    prints: Print[]; painted: number; /** The part at the left that is painted, in pixels from the left side. */ split: number; pit: number; warm: number; floor: boolean; /** It carries things, and stays flat. */ floor_?: boolean; dim: number; /** A dot on the face: how far from the middle, and how large. */ dot?: readonly [number, number]
}
export interface Words extends Atom { atom: 'words'; text: string; size: number; weight: Weight; x: number; y: number; w: number; ink: string; raised: number; stand: boolean; over: boolean; base: TableInk | string; means?: boolean; live?: boolean; lift: number; /** How far it is over the lowest line of its label, in pixels. */ lines?: number }
export interface Line extends Atom { atom: 'line'; x: number; y: number; tx: number; ty: number; width: number; ink: string }
export interface Ring extends Atom { atom: 'ring'; x: number; y: number; w: number; h: number; round: number; width: number; ink: string; drawn: number }
export interface Slot extends Atom { atom: 'slot'; x: number; y: number; w: number; h: number; round: number }
export interface Tiles extends Atom { atom: 'tiles'; x: number; y: number; n: number; cols: number; pitch: readonly [number, number]; size: readonly [number, number]; front: number; tones: number[]; drops: number[] }
/** The cells of a vector, with values from -1 to 1. */
export interface Cells extends Atom { atom: 'cells'; x: number; y: number; n: number; cols: number; pitch: readonly [number, number]; size: readonly [number, number]; front: number; values: number[]; lift: number }
/** Rows into the depth. */
export interface Many extends Atom { atom: 'many'; x: number; y: number; w: number; h: number; row: boolean; cols: number; pitch: readonly [number, number]; size: number; front: number; keyWidth: number; at: number; speed: number; from: number; to: number; cells: { key: string; text: string; tx: number }[]; find: number; found: number }
/** A beam of light from a place to a place, over a third one. */
export interface Beam extends Atom { atom: 'beam'; x: number; y: number; mx: number; my: number; tx: number; ty: number; width: number; ink: string; /** How far its middle and its end are over the table because it bends up, and how high its start is, in stage pixels. */ rises: readonly [middle: number, end: number]; high: readonly [start: number, end: number] }
/** A store of glass. */
export interface Glass extends Atom { atom: 'glass'; x: number; y: number; w: number; h: number; high: number; lit: number }
export interface Solid extends Atom { atom: 'solid'; name: string; x: number; y: number; w: number; h: number; size: number; turn: number; lift: number }
export type TableAtom = Slab | Words | Line | Ring | Slot | Tiles | Cells | Beam | Glass | Many | Solid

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
}
/** The box of some boxes. */
const around = (all: readonly Box[]): Box => {
    const x0 = Math.min(...all.map((b) => b.x - b.w / 2)), x1 = Math.max(...all.map((b) => b.x + b.w / 2)), y0 = Math.min(...all.map((b) => b.y - b.h / 2)), y1 = Math.max(...all.map((b) => b.y + b.h / 2)), feet = all.flatMap(({ foot }) => (foot === undefined ? [] : [foot]))
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0, ...(feet.length > 0 ? { foot: Math.max(...feet) } : {}) }
}
export interface Box { x: number; y: number; w: number; h: number; /** The line that it stands on, for a camera that looks at what stands. */ foot?: number }
export const TONES = ['none', 'off', 'body', 'word', 'number', 'share', 'accent'] as const

/** A thing with what the clock makes of it. */
interface Shown { thing: TableThing; id: string; a: number; /** How far it is drawn or grown. */ u: number; dy: number }
/** The kinds that can stand upright. */
const STANDS: readonly TableKind[] = ['plate', 'card', 'paper', 'row', 'table', 'tiles', 'vector', 'socket']
const COMES: Record<TableKind, 'land' | 'fade' | 'grow' | 'cut'> = { block: 'land', plate: 'land', label: 'fade', heading: 'fade', card: 'land', bracket: 'grow', arrow: 'grow', ring: 'grow', mark: 'grow', row: 'land', table: 'land', bars: 'grow', model: 'land', tiles: 'land', tower: 'land', many: 'fade', socket: 'fade', solid: 'land', vector: 'land', beam: 'grow', layer: 'land', store: 'fade', counter: 'land', paper: 'land' }

function shownOf(things: readonly unknown[], t: number): Shown[] {
    const out: Shown[] = [], ids = new Set<string>()
    for (const one of things) {
        const thing = checked(one, t), first = idOf(thing), come = thing.come ?? COMES[thing.kind], { on, off = Infinity, show = 1 } = thing
        let id = first
        if (on !== undefined && t < on || t > off + 0.3) continue
        if (ids.has(id) && thing.id !== undefined) throw new Error(`tabletop: two things have the id ${JSON.stringify(id)} at ${t.toFixed(2)} s. Give one of them another id`)
        for (let k = 2; ids.has(id); k++) if (!ids.has(`${first}#${k}`)) id = `${first}#${k}`
        ids.add(id)
        const a = show * (on === undefined || come === 'cut' ? there(t, -1e9, off) : there(t, on, off, come === 'land' ? 0.1 : come === 'grow' ? 0.06 : 0.22))
        if (a <= 0.004) continue
        const since = on === undefined ? Infinity : on
        out.push({ thing, id, a, u: since === Infinity || come !== 'grow' ? 1 : go(t, since, thing.kind === 'bars' ? 0.9 + 0.12 * 8 : 0.5), dy: since === Infinity || come === 'cut' || come === 'grow' ? 0 : come === 'land' ? 90 * (1 - snap(t, since, { life: 0.5, over: 0.08 })) : -14 * (1 - go(t, since, 0.4)) })
    }
    return out.map((one, i) => [one, i] as const).sort(([a, i], [b, j]) => (a.thing.layer ?? 0) - (b.thing.layer ?? 0) || i - j).map(([one]) => one)
}

const HEX = /^#[0-9a-f]{6}$/i
/** A color between two, as they are on the screen. */
export const mixHex = (a: string, b: string, u: number): string => (u <= 0 ? a : u >= 1 ? b : '#' + [1, 3, 5].map((i) => Math.round(lerp(parseInt(a.slice(i, i + 2), 16), parseInt(b.slice(i, i + 2), 16), u)).toString(16).padStart(2, '0')).join(''))
/** The color of a cell with a value from -1 to 1. */
export const cellColor = (look: TableLook, v: number): string => mixHex(look.vector.zero, v > 0 ? look.vector.plus : look.vector.minus, Math.min(1, Math.abs(v)) ** 0.8)
/** White or black, by what can be read on a color. In a dark place, enamel is darker. */
const readOn = (color: string, dark: number): string => { const [r, g, b] = linear(color); return 0.2126 * r + 0.7152 * g + 0.0722 * b > lerp(0.16, 0.3, dark) ? '#101216' : '#ffffff' }

/** How high each body is, in units, and how much of that its front takes on the picture, in pixels. */
const frontOf = (high: number): number => high * C * PX

export interface Maker { readonly look: TableLook; readonly place: TablePlace; readonly type: Type; readonly light: (t: number) => FullLight; readonly solids: Readonly<Record<string, { size: readonly [number, number]; unit: number }>> }

/** The atoms of a list of things, and the box of each thing. */
function atomsOf(list: readonly Shown[], t: number, { look, place, type, light, solids }: Maker): { atoms: TableAtom[]; boxes: Map<string, Box> } {
    const atoms: TableAtom[] = [], boxes = new Map<string, Box>(), dark = light(t).dark
    /** What is under a place: the table, or the last body there. */
    const under = (x: number, y: number): 'table' | 'body' | 'dark' => { let last: 'table' | 'body' | 'dark' = 'table'; for (const one of atoms) if (one.atom === 'slab' && one.floor && Math.abs(x - one.x) < one.w / 2 && Math.abs(y - one.y) < one.h / 2) last = one.skin === 'body' || one.skin === 'paper' ? 'body' : 'dark'; return last }
    const inkOf = (ink: TableInk, where: 'table' | 'body' | 'dark'): string => {
        if (HEX.test(ink)) return ink
        const role = ink as keyof TableInks
        if (look.ink.pale[role] === undefined) throw new Error(`tabletop: ink is ${JSON.stringify(ink)}. Give 'plain', 'quiet', 'word', 'number' or 'accent', or a color such as '#c0392b'`)
        return where === 'body' ? look.ink.body[role] : where === 'dark' ? look.ink.dark[role] : mixHex(look.ink.pale[role], look.ink.dark[role], dark)
    }
    const box = (id: string, x: number, y: number, w: number, h: number) => { const b = boxes.get(id); if (!b) { boxes.set(id, { x, y, w, h }); return } const x0 = Math.min(b.x - b.w / 2, x - w / 2), x1 = Math.max(b.x + b.w / 2, x + w / 2), y0 = Math.min(b.y - b.h / 2, y - h / 2), y1 = Math.max(b.y + b.h / 2, y + h / 2); boxes.set(id, { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 }) }
    const slab = (one: Shown, part: string, o: Partial<Slab> & { x: number; y: number; w: number; h: number; front: number }): Slab => {
        const made: Slab = { atom: 'slab', id: `${one.id}${part}`, of: one.id, kind: one.thing.kind, a: one.a, slope: false, round: 12, skin: 'body', lit: 0, lift: (one.thing.lift ?? 0) + one.dy, joinLeft: 0, joinRight: 0, prints: [], painted: 0, split: 0, pit: 0, warm: 0, floor: false, dim: 0, ...o }
        atoms.push(made)
        box(one.id, made.x, made.y - made.lift, made.w, made.h)
        return made
    }
    const print = (text: string, size: number, weight: Weight, ink: string, o: Partial<Print> = {}): Print => ({ text, size, weight, dx: 0, dy: 0, ink, on: 'face', a: 1, ...o })
    /** Words on the table, or on what is there. */
    const words = (one: Shown, part: string, text: string, o: { x: number; y: number; size: number; weight?: Weight; ink?: TableInk; align?: 'left' | 'center' | 'right'; a?: number; raised?: boolean; stand?: boolean; over?: boolean; means?: boolean; live?: boolean; color?: string; counts?: boolean }): Words | null => {
        if (text.trim() === '') return null
        const weight = o.weight ?? 600, w = type.wide(text, o.size, weight), x = o.align === 'left' ? o.x + w / 2 : o.align === 'right' ? o.x - w / 2 : o.x, y = o.y - one.dy
        const made: Words = { atom: 'words', id: `${one.id}${part}`, of: one.id, kind: one.thing.kind, a: one.a * (o.a ?? 1), text, size: o.size, weight, x, y, w, ink: o.color ?? inkOf(o.ink ?? 'plain', o.over ? 'table' : under(x, y)), raised: o.raised ? 0.00085 * o.size * clamp01((o.size - 60) / 30) : 0, stand: o.stand ?? false, over: o.over ?? false, base: o.ink ?? 'plain', lift: one.thing.lift ?? 0, ...(o.means ? { means: true } : {}), ...(o.live ? { live: true } : {}) }
        if (made.a > 0.004) { atoms.push(made); box(one.id, x, y, w, o.size * 0.95) }
        return made
    }
    const line = (one: Shown, part: string, x: number, y: number, tx: number, ty: number, width: number, ink: string, a = 1) => { if (a > 0.004) { atoms.push({ atom: 'line', id: `${one.id}${part}`, of: one.id, kind: one.thing.kind, a: one.a * a, x, y, tx, ty, width, ink }); box(one.id, (x + tx) / 2, (y + ty) / 2, Math.abs(tx - x) + width, Math.abs(ty - y) + width) } }
    const spot = (name: TableSpot, who: string): Box => {
        if (typeof name !== 'string') return { x: name[0], y: name[1], w: 0, h: 0 }
        const found = boxes.get(name)
        if (!found) throw new Error(`tabletop: ${who} goes to ${JSON.stringify(name)}, and no such thing is there at ${t.toFixed(2)} s. The things are ${[...boxes.keys()].slice(0, 12).join(', ')}. A thing that others go to comes before them in the list, and is there as long as they are`)
        return found
    }
    /** The point on the edge of a box that looks to a place, and a little before it. */
    const edgeOf = (b: Box, x: number, y: number, room: number): [number, number] => { const dx = x - b.x, dy = y - b.y, l = Math.hypot(dx, dy) || 1, k = b.w === 0 ? 0 : Math.min((b.w / 2 + room) / Math.max(Math.abs(dx), 1e-6), (b.h / 2 + room) / Math.max(Math.abs(dy), 1e-6)); return b.w === 0 ? [b.x + dx / l * room, b.y + dy / l * room] : [b.x + dx * Math.min(k, 1), b.y + dy * Math.min(k, 1)] }

    /** How high a thing is at its far edge, or at its near one, in pixels of the picture. */
    const topOf = (name: TableSpot, near: boolean): number => { const body = typeof name === 'string' ? atoms.find((atom): atom is Slab => atom.atom === 'slab' && (atom.of === name || atom.id === name)) : undefined; if (!body) return 14; const front = body.front, face = body.h - front; return near ? 8 : body.slope ? front + 0.35 * face * 0.62 / (0.783 + 0.35 * 0.62) : front }
    for (const one of list) {
        const { thing, id, u } = one, x = thing.x ?? 0, y = thing.y ?? 0
        switch (thing.kind) {
            case 'block': {
                const { w, h, edge, size } = blockSize(type, thing), painted = thing.num === undefined ? 0 : clamp01(thing.painted ?? 1), prints: Print[] = [], ink = thing.ink ?? 'word'
                const dot = thing.dot ? size * 0.3 : 0
                if (thing.text) prints.push(print(thing.text, size, 700, inkOf(ink, 'body'), { dx: (thing.textAt ?? 0) + dot / 2, relief: true }))
                if (thing.num !== undefined && painted > 0.02) prints.push(print(thing.num, edge * NUM, 600, look.paint.ink, { on: 'edge', a: painted }))
                slab(one, '', { x, y, w, h, front: edge, slope: true, round: Math.min(0.16 * size, 18) + 2, lit: clamp01(thing.lit ?? 0), joinLeft: clamp01(thing.joinLeft ?? 0), joinRight: clamp01(thing.joinRight ?? 0), painted, prints, ...(thing.dot ? { dot: [thing.text ? -(type.wide(thing.text, size) + dot) / 2 + size * 0.07 + (thing.textAt ?? 0) : 0, size * 0.1] as const } : {}), ...(thing.color ? { color: thing.color } : {}) })
                break
            }
            case 'plate': {
                const { w, h, size } = plateSize(type, thing)
                slab(one, '', { x, y, w, h, front: frontOf(0.16), round: Math.min(16, h * 0.2), skin: 'paint', dim: clamp01(thing.dim ?? 0), prints: [print(thing.text, size, 600, look.paint.ink)] })
                break
            }
            case 'label': {
                const size = thing.size ?? 56, weight: Weight = thing.weight ?? (thing.means !== undefined || size >= 72 ? 700 : 600), rows = type.lines(thing.text, size, weight === 700 && thing.stand ? 800 : weight, thing.width), small = Math.max(48, size * 0.72), means = thing.means === undefined ? [] : type.lines(thing.means, small, 600, thing.width ?? 840), align = thing.align ?? 'center'
                const pitch = size * 1.16, high = pitch * (rows.length - 1), top = y - (high + (means.length ? size * 0.72 + small * 0.55 + small * 1.2 * (means.length - 1) : 0)) / 2
                rows.forEach((text, i) => words(one, i === 0 ? '' : `.${i}`, text, { x, y: top + i * pitch, size, weight: thing.stand ? 800 : weight, ink: thing.ink ?? (thing.means !== undefined ? 'word' : 'plain'), align, raised: (weight === 700 && size >= 72 || thing.means !== undefined) && !thing.over, stand: thing.stand ?? false, over: thing.over ?? false, a: 1 - 0.35 * (thing.strike ?? 0) }))
                means.forEach((text, i) => words(one, `.means${i}`, text, { x, y: top + high + size * 0.72 + small * 0.55 + i * small * 1.2, size: small, ink: 'plain', align, over: thing.over ?? false, means: true }))
                { const own = atoms.filter((atom): atom is Words => atom.atom === 'words' && atom.of === id), low = Math.max(...own.map((atom) => atom.y)); for (const atom of own) if (low - atom.y > 1) atom.lines = low - atom.y }
                if ((thing.strike ?? 0) > 0.02) { const b = boxes.get(id)!; line(one, '.strike', b.x - b.w / 2 - 10, top, b.x - b.w / 2 - 10 + (b.w + 20) * clamp01(thing.strike!), top, 6, inkOf('plain', under(x, top))) }
                if (thing.to !== undefined) {
                    const own = { ...boxes.get(id)! }, target = spot(thing.to, `the label ${JSON.stringify(thing.text)}`), [ex, ey] = edgeOf(target, own.x, own.y, target.w === 0 ? 0 : 10), [sx, sy] = edgeOf(own, ex, ey, 16), g = thing.on === undefined ? 1 : go(t, thing.on + 0.1, 0.45), color = inkOf('quiet', under(sx, sy))
                    if (g > 0.01) { line(one, '.to', sx, sy, lerp(sx, ex, g), lerp(sy, ey, g), 5, color); if (g > 0.9) line(one, '.dot', ex, ey, ex + 0.1, ey, 15, color, (g - 0.9) * 10) }
                    boxes.set(id, own)
                }
                break
            }
            case 'heading': {
                const size = thing.size ?? 76, hx = thing.x ?? -872, hy = thing.y ?? -352, text = thing.text
                let at = thing.align === 'center' ? hx - (type.wide(text, size, 800) + (thing.step === undefined ? 0 : size * 1.5)) / 2 : thing.align === 'right' ? hx - type.wide(text, size, 800) - (thing.step === undefined ? 0 : size * 1.5) : hx
                if (thing.step !== undefined) {
                    const d = size * 1.12, label = String(thing.step)
                    slab(one, '.disc', { x: at + d / 2, y: hy, w: d, h: d, front: frontOf(0.12), round: d / 2, skin: place.pale ? 'model' : 'paint', prints: [print(label, size * 0.78, 700, place.pale ? look.model.ink : look.paint.ink)] })
                    at += size * 1.5
                }
                words(one, '', text, { x: at, y: hy, size, weight: 800, ink: thing.ink ?? 'plain', align: 'left', raised: true })
                break
            }
            case 'card': {
                const size = thing.size ?? 60, dark_ = thing.dark ?? false, rows = thing.text ? type.lines(thing.text, size, 600, thing.w - size) : [], few = rows.length > 0 && rows.length <= 2, front = frontOf(0.12)
                const prints = few ? rows.map((text, i) => print(text, size, 600, inkOf(thing.ink ?? 'plain', dark_ ? 'dark' : 'body'), { dx: thing.align === 'left' ? -thing.w / 2 + size * 0.55 + type.wide(text, size, 600) / 2 : 0, dy: (i - (rows.length - 1) / 2) * size * 1.18 })) : []
                const made = slab(one, '', { x, y, w: thing.w, h: thing.h, front, round: thing.round ?? 26, skin: dark_ ? 'dark' : 'body', floor: !few, floor_: !few, lit: clamp01(thing.lit ?? 0), prints, ...(thing.color ? { color: thing.color } : {}) })
                if (!few && rows.length > 0) {
                    const middle = y - made.front / 2 - (rows.length - 1) * size * 0.59
                    rows.forEach((text, i) => words(one, `.${i}`, text, { x: thing.align === 'left' ? x - thing.w / 2 + size * 0.55 : x, y: middle + i * size * 1.18, size, align: thing.align ?? 'center', ink: thing.ink ?? 'plain' }))
                }
                break
            }
            case 'bracket': {
                const down = thing.down ?? false, gap = thing.gap ?? 26, d = down ? -1 : 1
                let bx = x, by = y, w = thing.w ?? 0
                if (thing.of) {
                    const all = thing.of.map((name) => spot(name, 'a bracket')), x0 = Math.min(...all.map((b) => b.x - b.w / 2)), x1 = Math.max(...all.map((b) => b.x + b.w / 2))
                    bx = (x0 + x1) / 2; w = x1 - x0; by = down ? Math.max(...all.map((b) => b.y + b.h / 2)) + gap + 26 : Math.min(...all.map((b) => b.y - b.h / 2)) - gap - 26
                }
                const half = w / 2 * u, ink = inkOf(thing.ink ?? 'plain', under(bx, by))
                line(one, '', bx - half, by, bx + half, by, 8, ink); line(one, '.l', bx - half, by, bx - half, by + d * 26, 8, ink); line(one, '.r', bx + half, by, bx + half, by + d * 26, 8, ink)
                if (thing.text) words(one, '.text', thing.text, { x: bx, y: by - d * (thing.size ?? 64) * 0.86, size: thing.size ?? 64, weight: 700, ink: thing.ink ?? 'plain', raised: (thing.size ?? 64) >= 80, a: thing.on === undefined ? 1 : go(t, thing.on + 0.15, 0.25) })
                break
            }
            case 'arrow': {
                const a = spot(thing.from, 'an arrow'), b = spot(thing.to, 'an arrow'), [sx, sy] = edgeOf(a, b.x, b.y, typeof thing.from === 'string' ? 14 : 0), [ex, ey] = edgeOf(b, a.x, a.y, typeof thing.to === 'string' ? 18 : 0), width = thing.width ?? 8, g = u * clamp01(thing.drawn ?? 1), ink = inkOf(thing.ink ?? 'plain', under(sx, sy))
                if (g <= 0.01) break
                const tx = lerp(sx, ex, g), ty = lerp(sy, ey, g), long = Math.hypot(ex - sx, ey - sy)
                if (thing.dash) { const n = Math.max(2, Math.round(long / 46)); for (let i = 0; i < n * g; i++) line(one, `.${i}`, lerp(sx, ex, i / n), lerp(sy, ey, i / n), lerp(sx, ex, (i + 0.55) / n), lerp(sy, ey, (i + 0.55) / n), width, ink) }
                else line(one, '', sx, sy, tx, ty, width, ink)
                if (thing.tip ?? true) { const an = Math.atan2(ty - sy, tx - sx), q = Math.min(width * 2.6 + 8, long * 0.6); for (const [k, d] of [[0, 0.55], [1, -0.55]] as const) line(one, `.tip${k}`, tx - Math.cos(an + d) * q, ty - Math.sin(an + d) * q, tx, ty, width, ink) }
                break
            }
            case 'ring': {
                const b = thing.of === undefined ? { x, y, w: thing.w!, h: thing.h! } : spot(thing.of, 'a ring'), gap = thing.of === undefined ? 0 : thing.gap ?? 12, w = (thing.of === undefined ? thing.w! : thing.w ?? b.w) + gap * 2, h = (thing.of === undefined ? thing.h! : thing.h ?? b.h) + gap * 2
                atoms.push({ atom: 'ring', id, of: id, kind: 'ring', a: one.a, x: b.x, y: b.y, w, h, round: Math.min(thing.round ?? 28, w / 2, h / 2), width: thing.width ?? 7, ink: inkOf(thing.ink ?? 'plain', under(b.x, b.y - h / 2)), drawn: u })
                box(id, b.x, b.y, w, h)
                break
            }
            case 'mark': {
                const q = thing.size ?? 90, ink = inkOf(thing.ink ?? (thing.of === 'check' ? 'accent' : thing.of === 'cross' ? 'word' : 'plain'), under(x, y)), drawn = (points: [number, number][], part: string, w = q * 0.16) => points.slice(1).forEach(([px, py], i) => { const [ox, oy] = points[i]!, g = clamp01(u * (points.length - 1) - i); if (g > 0.01) line(one, `${part}${i}`, x + ox * q, y + oy * q, x + lerp(ox, px, g) * q, y + lerp(oy, py, g) * q, w, ink) })
                if (thing.of === 'check') drawn([[-0.4, 0.02], [-0.1, 0.34], [0.46, -0.36]], '')
                else if (thing.of === 'cross') { drawn([[-0.34, -0.34], [0.34, 0.34]], ''); drawn([[0.34, -0.34], [-0.34, 0.34]], 'b') }
                else if (thing.of === 'plus') { drawn([[-0.36, 0], [0.36, 0]], ''); drawn([[0, -0.36], [0, 0.36]], 'b') }
                else if (thing.of === 'equals') { drawn([[-0.36, -0.16], [0.36, -0.16]], ''); drawn([[-0.36, 0.16], [0.36, 0.16]], 'b') }
                else throw new Error(`tabletop: of of a mark is ${JSON.stringify(thing.of)}. Give 'check', 'cross', 'plus' or 'equals'`)
                break
            }
            case 'row': { row(one, '', thing.row, x, y, thing.w ?? 760, thing.h ?? 92, thing.size ?? 60, thing.keyWidth ?? keyWidth([thing.row], thing.size ?? 60), columns([thing.row], thing.size ?? 60, thing.w ?? 760, thing.keyWidth ?? keyWidth([thing.row], thing.size ?? 60)), clamp01(thing.lit ?? 0), clamp01(thing.out ?? 0)); break }
            case 'table': {
                const size = thing.size ?? 60, w = thing.w ?? 760, pitch = thing.pitch ?? 104, kw = thing.keyWidth ?? keyWidth(thing.rows, size, thing.head?.[0]), cols = columns(thing.rows, size, w, kw), n = thing.rows.length, found = clamp01(thing.found ?? 0)
                if (thing.find !== undefined && !(thing.find in thing.rows)) throw new Error(`tabletop: find of the table ${JSON.stringify(id)} is ${thing.find}, and it has ${n} rows. Give a number from 0 to ${n - 1}`)
                // The row that is found comes last, because it lies over the others.
                const order = thing.rows.map((_, i) => i).sort((a, b) => (a === thing.find ? 1 : 0) - (b === thing.find ? 1 : 0) || a - b)
                for (const i of order) {
                    const come = thing.on === undefined ? 1 : thing.come === undefined || thing.come === 'land' ? snap(t, thing.on + i * 0.07, { life: 0.45, over: 0.08 }) : 1, shown = thing.on === undefined ? 1 : go(t, thing.on + i * 0.07, 0.08)
                    if (shown <= 0.004) continue
                    const made = row({ ...one, a: one.a * shown, dy: 70 * (1 - come) }, `.${i}`, thing.rows[i]!, x, y + (i - (n - 1) / 2) * pitch, w, pitch - 12, size, kw, cols, i === thing.find ? found : thing.lit ? clamp01(thing.lit(i)) : 0, i === thing.find ? found : 0)
                    boxes.set(`${id}.${i}`, { x: made.x, y: made.y - made.lift, w: made.w, h: made.h })
                }
                thing.head?.forEach((text, i) => words(one, `.head${i}`, text, { x: x - w / 2 + (i === 0 ? kw / 2 : cols.at[i - 1]!), y: y - n / 2 * pitch - 40, size: Math.max(44, size * 0.8), ink: 'quiet', align: i > 0 && cols.align === 'left' ? 'left' : 'center' }))
                break
            }
            case 'bars': bars(one, thing, x, y, u); break
            case 'model': {
                const w = thing.w ?? 900, h = thing.h ?? 280, high = thing.high ?? Math.min(0.8, 0.10 + h * 0.0026), size = thing.size ?? 72, [nx, ny] = thing.textAt ?? [0, 0], pit = clamp01(thing.open ?? 0)
                const made = slab(one, '', { x, y, w, h, front: frontOf(high), round: Math.min(26, h * 0.16), skin: 'model', floor: true, pit: pit * (high - 0.1), warm: clamp01(thing.warm ?? 0) })
                thing.slots?.forEach((slot, i) => atoms.push({ atom: 'slot', id: `${id}.slot${i}`, of: id, kind: 'model', a: one.a, x: x + slot.x, y: y + slot.y - made.lift, w: slot.w, h: slot.h, round: 14 }))
                if (thing.text) words(one, '.text', thing.text, { x: x + nx, y: y + ny - made.front / 2 - made.lift + one.dy, size, weight: 700, color: look.model.ink })
                break
            }
            case 'tiles': {
                const pitch = thing.pitch ?? [46, 46], size = thing.size ?? [pitch[0] * 0.8, pitch[1] * 0.8], rows = Math.ceil(thing.n / thing.cols), high = Math.min(0.2, size[1] / PX * 0.5)
                const tones = Array.from({ length: thing.n }, (_, i) => { const tone = thing.tone(i), k = TONES.indexOf(tone); if (k < 0) throw new Error(`tabletop: tone of tile ${i} is ${JSON.stringify(tone) ?? String(tone)}. Give ${TONES.map((one) => `'${one}'`).join(', ')}`); return k }), dy = one.dy + (thing.lift ?? 0)
                atoms.push({ atom: 'tiles', id, of: id, kind: 'tiles', a: one.a, x, y, n: thing.n, cols: thing.cols, pitch, size, front: frontOf(high), tones, drops: tones.map((_, i) => (thing.drop?.(i) ?? 0) + dy) })
                box(id, x, y, (thing.cols - 1) * pitch[0] + size[0], (rows - 1) * pitch[1] + size[1])
                break
            }
            case 'socket': {
                const w = thing.w ?? 120, h = thing.h ?? w * 1.12, pale = place.pale && under(x, y) === 'table' && dark < 0.5
                slab(one, '', { x, y, w, h, front: frontOf(0.1), round: Math.min(w, h) * 0.18, skin: 'dark', pit: 0.085, color: pale ? mixHex(place.ground.color, look.body.color, 0.35) : mixHex(look.model.color, '#000000', 0.55), lit: clamp01(thing.lit ?? 0), lift: one.thing.lift ?? 0, prints: thing.text ? [print(thing.text, thing.size ?? Math.min(h * 0.62, 90), 700, inkOf(thing.ink ?? 'quiet', pale ? 'body' : 'dark'))] : [] })
                break
            }
            case 'vector': {
                const { values, way = 'right' } = thing, n = values.length, cols = thing.cols ?? (way === 'right' ? n : 1), lines = Math.ceil(n / cols), one_ = thing.digits === undefined ? [64, 64] as const : [150, 84] as const, w = thing.w ?? Math.min(1500, cols * one_[0]), h = thing.h ?? lines * one_[1], pitch = [w / cols, h / lines] as const, gap = Math.min(8, Math.min(...pitch) * 0.12), size = [pitch[0] - gap, pitch[1] - gap] as const, known = values.map((v) => v ?? 0), most = thing.max ?? Math.max(...known.map(Math.abs), 1e-9), cell = (i: number) => [x + (i % cols - (cols - 1) / 2) * pitch[0], y + (Math.floor(i / cols) - (lines - 1) / 2) * pitch[1]] as const
                const shares = known.map((v, i) => Math.max(-1, Math.min(1, v / most)) * clamp01(typeof thing.filled === 'function' ? thing.filled(i) : thing.filled ?? 1)), lift = (thing.lift ?? 0) + one.dy, front = frontOf(0.1)
                atoms.push({ atom: 'cells', id, of: id, kind: 'vector', a: one.a, x, y, n, cols, pitch, size, front, values: shares, lift })
                box(id, x, y - lift, w - gap, h - gap)
                if (thing.digits !== undefined) values.forEach((v, i) => { if (v === null) return; const own = thing.size ?? Math.min(54, size[1] * 0.56), [cx, cy] = cell(i); words(one, `.${i}`, v.toFixed(thing.digits).replace('-', '−'), { x: cx, y: cy - front / 2 - (thing.lift ?? 0), size: own, weight: 700, color: readOn(cellColor(look, shares[i]!), dark), live: true, a: clamp01(typeof thing.filled === 'function' ? thing.filled(i) * 2 - 1 : 1) }) })
                if (n <= 256) for (let i = 0; i < n; i++) { const [cx, cy] = cell(i); boxes.set(`${id}.${i}`, { x: cx, y: cy - lift, w: size[0], h: size[1] }) }
                break
            }
            case 'beam': {
                const a = spot(thing.from, 'a beam'), b = spot(thing.to, 'a beam'), value = clamp01(thing.value ?? 1), width = (thing.width ?? 44) * value, g = u * clamp01(thing.drawn ?? 1)
                if (width < 0.5 || g < 0.01) break
                // Between two things of one row the beam goes out of their upper sides, and bends up.
                const level = Math.abs(a.y - b.y) < Math.max(a.h, b.h, 40) * 0.5, long = Math.abs(a.x - b.x), bend = thing.bend ?? (level ? Math.min(220, 40 + long * 0.2) : 0), [sx, sy] = level ? [a.x, a.y - a.h / 2] : edgeOf(a, b.x, b.y, 0), [ex, ey] = level ? [b.x, b.y - b.h / 2] : edgeOf(b, a.x, a.y, 0), mx = (sx + ex) / 2, my = (sy + ey) / 2 - 2 * bend
                // A beam that grows is the first part of its curve.
                const cx = lerp(sx, mx, g), cy = lerp(sy, my, g), qx = lerp(cx, lerp(mx, ex, g), g), qy = lerp(cy, lerp(my, ey, g), g)
                atoms.push({ atom: 'beam', id, of: id, kind: 'beam', a: one.a, x: sx, y: sy, mx: cx, my: cy, tx: qx, ty: qy, width, ink: thing.ink === undefined ? look.share.color : inkOf(thing.ink, 'dark'), rises: [2 * bend * g, 4 * bend * g * (1 - g)], high: [topOf(thing.from, sy > a.y), topOf(thing.to, ey > b.y)] })
                box(id, (sx + ex) / 2, (sy + ey) / 2 - bend / 2, Math.abs(ex - sx) + width, Math.abs(ey - sy) + bend + width)
                break
            }
            case 'layer': {
                const w = thing.w ?? 900, h = thing.h ?? 120, size = thing.size ?? 60, made = slab(one, '', { x, y, w, h, front: frontOf(0.22), round: 18, skin: 'model', floor: true, lit: clamp01(thing.lit ?? 0), warm: clamp01(thing.warm ?? 0), lift: (thing.lift ?? 0) + one.dy })
                if (thing.text) words(one, '.text', thing.text, { x: thing.align === 'left' ? x - w / 2 + size * 0.6 : x, y: y - made.front / 2 - (thing.lift ?? 0), size, weight: 700, color: look.model.ink, align: thing.align ?? 'center' })
                break
            }
            case 'store': {
                atoms.push({ atom: 'glass', id, of: id, kind: 'store', a: one.a, x, y, w: thing.w, h: thing.h, high: thing.high ?? Math.max(60, thing.h - 44), lit: clamp01(thing.lit ?? 0) })
                box(id, x, y, thing.w, thing.h)
                if (thing.text) words(one, '.text', thing.text, { x: x - thing.w / 2, y: y - thing.h / 2 - (thing.size ?? 56) * 0.72, size: thing.size ?? 56, weight: 700, align: 'left' })
                boxes.set(id, { x, y, w: thing.w, h: thing.h })
                break
            }
            case 'counter': {
                const size = thing.size ?? 110, whole = Math.abs(thing.value).toFixed(thing.digits ?? 0), [left, after] = whole.split('.') as [string, string | undefined], padded = left.padStart(thing.places ?? 0, '0').replace(/\B(?=(\d{3})+$)/g, ','), said = `${thing.value < 0 ? '−' : ''}${padded}${after === undefined ? '' : `.${after}`}`, unit = thing.unit ?? '', digit = type.wide('0', size, 700) * 1.36, small = type.wide(',', size, 700) * 1.5, h = size * 1.5
                const widths = [...said].map((c) => (/\d/.test(c) ? digit : c === '−' ? digit * 0.8 : small)), all = widths.reduce((sum, v) => sum + v, 0), uw = unit ? type.wide(unit, size * 0.6, 700) + size * 0.3 : 0
                let at = x - (all + uw) / 2
                ;[...said].forEach((c, i) => {
                    const w = widths[i]!, k = said.length - i
                    if (/\d/.test(c)) slab(one, `.d${k}`, { x: at + w / 2, y, w: w - 6, h, front: frontOf(0.14), round: 10, skin: 'dark', prints: [print(c, size, 700, look.model.ink)] })
                    else words(one, `.s${k}`, c, { x: at + w / 2, y: y + (c === '−' ? 0 : size * 0.02), size, weight: 700 })
                    at += w
                })
                if (unit) words(one, '.unit', unit, { x: at + size * 0.3, y: y + size * 0.1, size: size * 0.6, weight: 700, align: 'left', live: true })
                if (thing.text) words(one, '.text', thing.text, { x, y: y + h / 2 + Math.max(44, size * 0.46) * 0.86, size: Math.max(44, size * 0.46) })
                break
            }
            case 'paper': {
                const size = thing.size ?? 48, made = slab(one, '', { x, y, w: thing.w, h: thing.h, front: frontOf(0.03), round: 4, skin: 'paper', floor: true, lit: clamp01(thing.lit ?? 0) })
                if (thing.text) {
                    const rows = type.lines(thing.text, size, 600, thing.w - size * 1.4), middle = y - made.front / 2 - (thing.lift ?? 0) - (rows.length - 1) * size * 0.64
                    rows.forEach((text, i) => words(one, `.${i}`, text, { x: thing.align === 'center' ? x : x - thing.w / 2 + size * 0.7, y: middle + i * size * 1.28, size, align: thing.align ?? 'left', ink: thing.ink ?? 'plain' }))
                } else for (let i = 0, n = thing.lines ?? 0; i < n; i++) { const ly = y - thing.h / 2 + thing.h * (i + 1) / (n + 1) - (thing.lift ?? 0) - one.dy, half = thing.w * 0.38, end = i === n - 1 ? -half + half * 1.1 : half * (0.82 + 0.18 * Math.sin(i * 12.9 + 4.1)); line(one, `.l${i}`, x - half, ly, x + end, ly, Math.min(10, thing.h / (n + 1) * 0.28), look.ink.body.quiet, 0.55) }
                break
            }
            case 'tower': {
                const levels = thing.levels.map((level) => (typeof level === 'string' ? { text: level } as { text: string; num?: string; lit?: number; warm?: number; color?: string } : level)), n = levels.length, high = thing.high ?? 92, gap = (thing.gap ?? 12) * (thing.open ?? 1), deep = thing.deep ?? 130, w = thing.w ?? 760, size = thing.size ?? Math.min(58, high * 0.62), all = n * high + (n - 1) * gap + deep, bottom = y + all / 2
                levels.forEach((level, i) => {
                    const low = bottom - i * (high + gap), come = thing.on === undefined || thing.come === 'cut' ? 1 : snap(t, thing.on + i * 0.12, { life: 0.5, over: 0.08 }), shown = thing.on === undefined ? 1 : go(t, thing.on + i * 0.12, 0.08)
                    if (shown <= 0.004) return
                    const long = level.num === undefined ? 0 : type.wide(level.num, size * 0.9, 600), middle = thing.align === 'left' ? -w / 2 + size * 0.7 + type.wide(level.text, size, 700) / 2 : 0
                    slab({ ...one, a: one.a * shown, dy: 0 }, `.${i}`, { x, y: low - (high + deep) / 2, w, h: high + deep, front: high, round: 16, skin: 'model', lit: clamp01(level.lit ?? 0), warm: clamp01(level.warm ?? 0), lift: (thing.lift ?? 0) + 120 * (1 - come), pose: 'stack', foot: bottom, prints: [print(level.text, size, 700, look.model.ink, { on: 'edge', dx: middle }), ...(level.num === undefined ? [] : [print(level.num, size * 0.9, 600, look.model.line, { on: 'edge', dx: w / 2 - size * 0.7 - long / 2 })])], ...(level.color ? { color: level.color } : {}) })
                    boxes.set(`${id}.${i}`, { x, y: low - high / 2, w, h: high })
                })
                break
            }
            case 'many': {
                const row_ = (thing.of ?? 'row') === 'row', size = thing.size ?? 60, w = thing.w ?? (row_ ? 760 : 276), h = thing.h ?? size * 1.55, pitch = thing.pitch ?? [w + 20, h + 14] as const, cells = thing.cells.map((cell) => (typeof cell === 'string' ? { key: cell, text: '' } : { key: cell[0], text: cell[1] ?? '' })), kw = thing.keyWidth ?? keyWidth(cells.map(({ key }) => [key]), size)
                atoms.push({ atom: 'many', id, of: id, kind: 'many', a: one.a, x, y, w, h, row: row_, cols: thing.cols ?? 1, pitch, size, front: frontOf(0.18), keyWidth: kw, at: thing.at ?? 0, speed: thing.speed ?? 0, from: thing.from ?? (thing.rows === undefined ? -1e6 : 0), to: thing.to ?? (thing.rows === undefined ? 1e6 : thing.rows - 1), cells: cells.map(({ key, text }) => ({ key, text, tx: -w / 2 + kw + size * 0.5 + type.wide(text, size, 700) / 2 })), find: thing.find ?? -1e7, found: clamp01(thing.found ?? 0) })
                box(id, x, y, w + (pitch[0] * ((thing.cols ?? 1) - 1)), h)
                break
            }
            case 'solid': {
                const known = solids[thing.of]
                if (!known) throw new Error(`tabletop: there is no solid ${JSON.stringify(thing.of)}. Give it in solids: { ${thing.of}: { size: [240, 300], part: (at) => castBell({ at }) } }`)
                const k = (thing.size ?? known.unit) / known.unit, w = known.size[0] * k, h = known.size[1] * k, lift = (thing.lift ?? 0) + one.dy
                atoms.push({ atom: 'solid', id, of: id, kind: 'solid', a: one.a, name: thing.of, x, y, w, h, size: thing.size ?? known.unit, turn: thing.turn ?? 0, lift })
                box(id, x, y - lift, w, h)
                break
            }
        }
        if (thing.stand && thing.kind !== 'label') {
            if (!STANDS.includes(thing.kind)) throw new Error(`tabletop: a ${thing.kind} cannot stand. ${STANDS.join(', ')} and label can. Write a tower for layers, or a solid for a thing of your own`)
            const b = boxes.get(id)
            if (b) for (const atom of atoms) if (atom.of === id) { atom.foot = b.y + b.h / 2 + (thing.lift ?? 0) + one.dy; atom.pose = 'stand'; if (atom.atom === 'words') atom.raised = 0 }
        }
    }
    for (const { of, foot, pose } of atoms) { const b = pose && foot !== undefined ? boxes.get(of) : undefined; if (b) b.foot = Math.max(b.foot ?? -1e9, foot!) }
    return { atoms, boxes }

    function keyWidth(rows: readonly (readonly (string | null)[])[], size: number, head?: string): number { return Math.max(...rows.map((cells) => type.wide(cells[0] ?? '', size * 0.9, 600)), head ? type.wide(head, Math.max(44, size * 0.8), 600) - 20 : 0) + size * 0.95 }
    function columns(rows: readonly (readonly (string | null)[])[], size: number, w: number, kw: number): { at: number[]; align: 'left' | 'center' } {
        const n = Math.max(...rows.map((cells) => cells.length)) - 1
        void size
        return n === 1 ? { at: [kw + size * 0.5], align: 'left' } : { at: Array.from({ length: n }, (_, i) => kw + (w - kw) * (i + 0.5) / n), align: 'center' }
    }
    function row(one: Shown, part: string, cells: readonly (string | null)[], x: number, y: number, w: number, h: number, size: number, kw: number, cols: { at: number[]; align: 'left' | 'center' }, lit: number, out: number): Slab {
        const rx = x - out * 70, half = w / 2, prints = [print(cells[0] ?? '', size * 0.9, 600, look.paint.ink, { dx: -half + kw / 2 })]
        cells.slice(1).forEach((text, i) => { if (text === null || text.trim() === '') return; const at = -half + cols.at[i]!; prints.push(print(text, size, cols.align === 'left' ? 700 : 600, inkOf(cols.align === 'left' && /\p{L}/u.test(text) ? 'word' : 'plain', 'body'), { dx: cols.align === 'left' ? at + type.wide(text, size, 700) / 2 : at })) })
        return slab(one, part, { x: rx, y, w, h, front: frontOf(0.18), round: 11, lit, lift: (one.thing.lift ?? 0) + one.dy + out * 26, split: kw, painted: 0.72 + 0.28 * lit, prints })
    }
    function bars(one: Shown, thing: Extract<TableThing, { kind: 'bars' }>, x: number, y: number, u: number): void {
        const { values, way = 'up', unit = '' } = thing, n = values.length, w = thing.w ?? 720, h = thing.h ?? 420, most = thing.max ?? Math.max(...values.map(({ value }) => value), 1e-9), size = thing.size ?? 56, up = way === 'up', ink = thing.ink ?? 'share'
        const digits = thing.digits ?? Math.min(3, Math.max(0, ...values.map(({ value }) => { const [, after = ''] = String(Math.round(value * 1000) / 1000).split('.'); return after.length })))
        const share = (i: number): number => { const own = typeof thing.grown === 'function' ? thing.grown(i) : thing.grown; if (own !== undefined) return clamp01(own); return thing.on === undefined || thing.come === 'cut' ? 1 : go(t, thing.on + i * 0.14, 0.8) }
        void u
        const pitch = (up ? w : h) / n, thick = Math.min(pitch * 0.62, up ? 190 : 110), front = frontOf(0.16), base = inkOf('quiet', under(x, y))
        if (up) line(one, '.base', x - w / 2, y, x + w / 2, y, 6, base)
        else line(one, '.base', x, y - h / 2, x, y + h / 2, 6, base)
        values.forEach((bar, i) => {
            const g = share(i), value = bar.value * g, long = (up ? h : w) * value / most, said = bar.text !== undefined ? bar.text : `${value.toFixed(digits)}${unit}`, at = (i + 0.5) * pitch, lit = clamp01(bar.lit ?? 0), role = bar.ink ?? ink, skin: Partial<Slab> = role === 'share' ? { skin: 'share' } : role === 'number' ? { skin: 'paint' } : { skin: 'share', color: inkOf(role, 'body') }
            if (up) {
                const bx = x - w / 2 + at
                if (long > 3) slab(one, `.${i}`, { x: bx, y: y - 4 - long / 2, w: thick, h: long, front: Math.min(48, long * 0.5), round: 8, lit, lift: 0, pose: 'stand', foot: y - 4, ...skin })
                words(one, `.name${i}`, bar.name, { x: bx, y: y + size * 0.86, size, ink: 'plain' })
                { const said_ = words(one, `.value${i}`, said, { x: bx, y: y - long - size * 0.72, size, weight: 700, ink: role, live: g < 1 || bar.text !== undefined, a: clamp01(g * 8) }); if (said_) { said_.pose = 'stand'; said_.foot = y - 4; said_.raised = 0 } }
            } else {
                const by = y - h / 2 + at
                if (long > 3) slab(one, `.${i}`, { x: x + 4 + long / 2, y: by, w: long, h: thick, front: Math.min(front, thick * 0.4), round: 8, lit, lift: 0, ...skin })
                words(one, `.name${i}`, bar.name, { x: x - 22, y: by, size, ink: 'plain', align: 'right' })
                words(one, `.value${i}`, said, { x: x + long + 26, y: by, size, weight: 700, ink: role, align: 'left', live: g < 1 || bar.text !== undefined, a: clamp01(g * 8) })
            }
            boxes.set(`${one.id}.${i}`, up ? { x: x - w / 2 + at, y: y - 4 - long / 2, w: thick, h: long } : { x: x + 4 + long / 2, y: y - h / 2 + at, w: long, h: thick })
        })
    }
}

// ── Pictures ────────────────────────────────────────────────────────────────

const ZOOM = Math.log(2.1), WAY = 0.95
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
            const { at, by = i === 0 ? 'cut' : 'along', seconds = WAY } = picture
            if (i > 0 && typeof at !== 'number') throw new Error(`tabletop: picture ${i} has no time. Give when it starts, in seconds of the film: { at: 8, things: [...] }`)
            if (!['along', 'in', 'out', 'cut'].includes(by)) throw new Error(`tabletop: by of picture ${i} is ${JSON.stringify(by)}. Give 'along', 'in', 'out' or 'cut'`)
            if (typeof picture.things !== 'function' && !Array.isArray(picture.things)) throw new Error(`tabletop: things of picture ${i} is ${JSON.stringify(picture.things)?.slice(0, 40) ?? String(picture.things)}. Give a list of things, or a function (t, kit) => [...]`)
            if (!(seconds >= 0)) throw new Error(`tabletop: seconds of picture ${i} is ${String(seconds)}. Give how long the way of the camera takes, such as 0.95`)
            return { ...picture, at: i === 0 ? Math.min(at ?? from, from) : at!, by, seconds: by === 'cut' ? 0 : seconds }
        })
        this.list.forEach((picture, i) => { const before = this.list[i - 1]; if (before && i > 1 && picture.at < before.at + before.seconds) throw new Error(`tabletop: picture ${i} starts at ${picture.at} s, and the camera comes to the one before until ${(before.at + before.seconds).toFixed(2)} s. Give a later time`) })
    }

    private things(i: number, t: number): Shown[] { const { things } = this.list[i]!; return shownOf(typeof things === 'function' ? things(t, kitAt(this.maker.type, t)) : things, t) }
    /** Where a thing of a picture is at a time. */
    private boxOf(i: number, spot: TableSpot | readonly string[], t: number, who: string): Box {
        if (typeof spot !== 'string' && typeof spot[0] === 'number') return { x: spot[0], y: spot[1] as number, w: 0, h: 0 }
        const { boxes } = atomsOf(this.things(i, t), t, this.maker), names = (typeof spot === 'string' ? [spot] : spot) as readonly string[], all = names.map((name) => { const b = boxes.get(name); if (!b) throw new Error(`tabletop: ${who} goes to ${JSON.stringify(name)}, and no such thing is in its picture at ${t.toFixed(2)} s. The things are ${[...boxes.keys()].slice(0, 12).join(', ')}`); return b })
        return around(all)
    }
    private camera(i: number): CameraOf {
        let one = this.cameras.get(i)
        if (!one) { const picture = this.list[i]!, until = Math.min(this.list[i + 1]?.at ?? this.end, picture.at + 600); this.cameras.set(i, one = cameraOf(`picture ${i}`, picture.camera, picture.at, until, (spot, t) => this.boxOf(i, spot, Math.max(t, picture.at), `the camera of picture ${i}`))) }
        return one
    }
    /** Where the camera goes to in the picture before a border, or comes from in the one after. */
    private border(i: number, first: boolean): readonly [number, number] {
        const picture = this.list[i]!, spot = first ? picture.from : picture.to, key = `${i}${first}`
        let known = this.borders.get(key)
        if (!known) { const box = spot === undefined ? { x: 0, y: 0 } : this.boxOf(first ? i - 1 : i, spot, first ? picture.at : picture.at + picture.seconds, `picture ${i}`); this.borders.set(key, known = [box.x, box.y]) }
        return known
    }

    /** The ids that the light is on at a time, and those before, and how far it is on its way. */
    litAt(t: number): { now: readonly string[] | null; before: readonly string[] | null; u: number } {
        let k = -1
        while (k + 1 < this.spots.length && t >= this.spots[k + 1]![0]) k++
        const ids = (i: number): readonly string[] | null => { const on = i < 0 ? null : this.spots[i]![1]; return typeof on === 'string' ? [on] : on }
        return { now: ids(k), before: ids(k - 1), u: k < 0 ? 1 : go(t, this.spots[k]![0] - 0.1, 0.5) }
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
        if (picture.by === 'along') { const u = go(t, picture.at, picture.seconds), a = before.view(picture.at), b = camera.view(t); return { i, view: { x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), zoom: lerp(a.zoom, b.zoom, u) }, pose: mixPose(before.path(picture.at), camera.path(t), u, PLACE / PX), pan: u * PLACE, place, way: 'along', share: u, moving: true } }
        // Into the old picture faster and faster, and slower and slower to the new one. The change is at the fastest moment, between two frames of 30 a second.
        const half = (Math.floor((picture.at + picture.seconds / 2) * 30) + 0.5) / 30, first = t < half, share = first ? (t - picture.at) / (half - picture.at) : 1 - (t - half) / (picture.at + picture.seconds - half), sign = picture.by === 'in' ? 1 : -1
        const v = first ? before.view(picture.at) : camera.view(t), pose = first ? before.path(picture.at) : camera.path(t), spot = this.border(i, first), z = Math.exp(ZOOM * share * share * sign * (first ? 1 : -1)), pull = Math.min(1, (z > 1 ? 1 - 1 / z : 0) * 1.6)
        const p = onTable(lerp(v.x, spot[0], pull) / PX, -lerp(v.y, spot[1], pull) / PX, 0), q = onTable(v.x / PX, -v.y / PX, 0), d = [p.x - q.x, p.y - q.y] as const, move = (w: readonly number[]): [number, number, number] => [w[0]! + d[0], w[1]! + d[1], w[2]!]
        return { i, view: { zoom: v.zoom * z, x: lerp(v.x, spot[0], pull), y: lerp(v.y, spot[1], pull) }, pose: { ...pose, eye: move(pose.eye), target: move(pose.target), focus: move(pose.focus as readonly number[]), lens: pose.lens * z }, pan: 0, place, way: first ? 'before' : 'after', share, moving: true }
    }

    at(t: number): State {
        if (this.last && this.last.t === t) return this.last.state
        const { maker } = this, { i, view, pose, pan, place, way, share, moving } = this.frame(t), base = { t, view, pose, pan, place, moving }, picture = this.list[i]!
        let state: State
        if (way === 'along') {
            const shown = this.things(i - 1, picture.at), now = this.things(i, t), ids = new Set(now.map(({ id }) => id)), was = new Set(shown.map(({ id }) => id))
            const left = atomsOf(shown.filter(({ id }) => !ids.has(id)), picture.at, { ...maker, light: () => maker.light(t) }), next = atomsOf(now, t, maker)
            for (const atom of left.atoms) if (atom.atom === 'words' && atom.over) atom.a *= 1 - share
            for (const atom of next.atoms) { const dx = was.has(atom.of) ? pan : PLACE; if (!(atom.atom === 'words' && atom.over)) { atom.x += dx; if (atom.atom === 'line' || atom.atom === 'beam') atom.tx += dx; if (atom.atom === 'beam') atom.mx += dx } else if (!was.has(atom.of)) atom.a *= share }
            state = { ...base, atoms: [...left.atoms, ...next.atoms], boxes: next.boxes, spot: this.spotAt(t, next.boxes, PLACE - pan) }
        } else {
            const made = way === 'before' ? atomsOf(this.things(i - 1, picture.at), picture.at, { ...maker, light: () => maker.light(t) }) : atomsOf(this.things(i, t), t, maker)
            state = { ...base, atoms: made.atoms, boxes: made.boxes, spot: this.spotAt(t, made.boxes, 0) }
        }
        this.last = { t, state }
        return state
    }
}

/** The camera at a time, the picture, and how far it is on its way to it. */
export interface Frame { i: number; view: View; pose: CameraView; pan: number; place: number; way: 'along' | 'before' | 'after' | null; share: number; moving: boolean }
