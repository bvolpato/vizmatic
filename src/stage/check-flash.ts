/**
 * `film.flash`: a thing that is on the screen for a few frames only.
 *
 * A thing that lives longer than the border of its scene is the usual cause: the scene pans away, and then the thing stands
 * for two frames over the next one. Nobody can read it, and each viewer sees it. This file follows each thing from frame to
 * frame, and finds the short lives that belong to a long one, at a border: the thing comes back after it left and other
 * things came, or it shows before it comes and other things leave. It also finds a thing that stays for some frames after a
 * cut, a picture that is there for some frames only, and a cut that shows the bare stage. A thing that comes and goes where
 * nothing else changes is a spark, a lamp or a cursor, and it is meant.
 *
 * A thing is one of these:
 * - A node of the stage, by the node.
 * - A mark of a dynamic drawing, which makes new nodes on every frame: by its words or its shape, and its place. So a mark
 *   that moves is another one in each frame, and has no long life.
 * - A row of a table that the GLSL of a shader reads: by its numbers.
 */
import { isGradient } from './color'
import { imageOpBounds, type ImageOp, type PathOp } from './display'
import { encloses } from './enclose'
import { pathBounds, type Bounds } from './geometry'
import type { Node } from './node'
import { tablesOf, type ShaderTable } from './shader'
import type { ShaderData } from './gpu-shader'

type Mark = PathOp | ImageOp

/** What a message and a rule need of a thing. Paths and frames are not kept. */
export interface FlashThing {
    /** The node, or the node of the stage that drew the mark. */
    node: Node | null
    words: string
    image: boolean
    box: Bounds | null
}

/** What was on the screen for some frames. */
interface Life extends FlashThing {
    from: number
    to: number
    /** The last frame of its life before this one. */
    before: number
    /** The least alpha that it had, and the last one. */
    least: number
    last: number
    /** What it is, whatever its place. */
    kind: number
    /** When it came, there was one more thing of its kind. */
    added: boolean
    /** The last frame in which it was seen. */
    seen: number
}

/** Things that flash in the same frames. */
export interface Flash {
    from: number
    to: number
    /**
     * It comes back after it left, or it shows before it comes. `late`: it stays for some frames after a cut. `only`: it is
     * not there at another time. `bare`: nothing is there.
     */
    how: 'back' | 'early' | 'late' | 'only' | 'bare'
    /** The frames between the flash and the long life of the things. */
    apart: number
    things: FlashThing[]
    /** The rows of a table that flash. */
    table?: { name: string; rows: number }
}

/** A life of this many seconds or more is one that a viewer sees. */
const LONG = 0.265
/** A flash is this near to the long life of the thing, and on its other side the thing is gone for a second. In seconds. */
const NEAR = 1.5, GONE = 1
/** A mark under this opacity is not there. One over the second value can be seen at once. */
const THERE = 0.08, CLEAR = 0.25
/** What stands over a cut does not fade there: it has this alpha. */
const STANDS = 0.5
/** A fill of this alpha hides what is behind it. */
const HIDES = 0.98
/** What a verb changes when it shows or hides a node. */
const SHOWS = ['opacity', 'fillOpacity', 'strokeOpacity', 'trimFrom', 'trimTo', 'sx', 'sy'] as const
/** One mark of a dynamic drawing can come to its place again on its way, and one number of a table too. So many do not, at one time. */
const MARKS = 6, ROWS = 8
/** A dynamic drawing with more marks than this is a cloud of particles, or data. It is not followed. */
const CLOUD = 1500
/** A thing that came this often blinks. */
const BLINKS = 3
/** A picture that is not there at another time is a flash from this part of the frame on. */
const PICTURE = 0.05

/** The frames of a rule at the rate of a film. */
interface Frames { readonly most: number; readonly long: number; readonly near: number; readonly gone: number }

/** The lives of things by their names. `born` and `died` come in the order of the frames. */
class Lives<K> {
    readonly alive = new Map<K, Life>()
    /** The last long life of a thing, and the last frame in which it was there. */
    private readonly longs = new Map<K, { life: Life; last: number }>()
    /** The last frame of a thing that had no long life yet. */
    private readonly ended = new Map<K, number>()
    /** Short lives that can be a flash: after a long one, and before one. */
    private readonly after = new Map<K, Life>()
    private readonly ahead = new Map<K, Life>()
    /** How often a thing came, and when it was there the last time. */
    readonly came = new Map<K, { count: number; last: number }>()

    /** `adds` says if a short life adds a thing to the picture. A thing that moves through a place adds none. */
    constructor(private readonly frames: Frames, private readonly adds: (life: Life) => boolean, private readonly found: (how: Flash['how'], life: Life, apart: number, long?: Life) => void) {}

    born(key: K, index: number, alpha: number, kind: number, thing: FlashThing): Life {
        // What comes again in a second flickers.
        const known = this.after.get(key)
        if (known && index - known.to <= this.frames.gone) this.after.delete(key)
        const life: Life = { node: thing.node, words: thing.words, image: thing.image, box: thing.box, from: index, to: index, before: this.longs.get(key)?.last ?? this.ended.get(key) ?? -Infinity, least: alpha, last: alpha, kind, added: true, seen: index }
        this.alive.set(key, life)
        return life
    }

    died(key: K, to: number): Life {
        const { most, long, near, gone } = this.frames, life = this.alive.get(key)!, length = to - life.from + 1, known = this.longs.get(key)
        life.to = to
        this.alive.delete(key)
        // A mark that moves is at each place for one frame, and no other thing comes there.
        if (length > 1 || life.added) {
            const came = this.came.get(key)
            if (came) { came.count++; came.last = to } else this.came.set(key, { count: 1, last: to })
            if (known) known.last = to
            else this.ended.set(key, to)
        }
        if (length >= long) {
            this.comes(key, life)
            this.longs.set(key, { life, last: to })
            return life
        }
        // What fades in or out is a part of a motion.
        if (length >= most || life.least < CLEAR || life.from <= 0 || !this.adds(life)) return life
        if (known && known.life.to === life.before && life.from - known.life.to - 1 <= near) this.after.set(key, life)
        else if (life.from - life.before > gone) this.ahead.set(key, life)
        return life
    }

    /** A thing that is there for long now can have shown before. */
    private comes(key: K, life: Life): void {
        const ahead = this.ahead.get(key)
        this.ahead.delete(key)
        if (ahead && life.before === ahead.to && life.from - ahead.to - 1 <= this.frames.near) this.found('early', ahead, life.from - ahead.to - 1, life)
    }

    /** Report what did not come again, and forget what is too long ago. */
    prune(index: number): void {
        const { near, gone, long } = this.frames, old = near + gone + 4 * long
        for (const key of this.ahead.keys()) {
            const life = this.alive.get(key)
            if (life && life.seen - life.from + 1 >= long) this.comes(key, life)
        }
        for (const [key, life] of this.after) if (index - life.to > gone + long) {
            this.after.delete(key)
            this.found('back', life, life.from - life.before - 1, this.longs.get(key)?.life)
        }
        for (const [key, life] of this.ahead) if (!this.alive.has(key) && index - life.to > near) {
            this.ahead.delete(key)
            this.found('only', life, 0)
        }
        for (const [key, { last }] of this.longs) if (index - last > old) this.longs.delete(key)
        for (const [key, to] of this.ended) if (index - to > old) this.ended.delete(key)
    }

    /** Forget the things that are there, for a frame that is not followed. */
    lose(): void {
        this.alive.clear()
    }
}

const boxOf = (op: Mark): Bounds | null => (op.kind === 'image' ? imageOpBounds(op) : pathBounds(op.path) ?? pathBounds(op.strokePath))

/** Two things are at one place, or two texts in one line. The box of a text is that of its first letter. */
function meets(a: Life, b: Life): boolean {
    const p = a.box, q = b.box
    if (!p || !q || p.y >= q.y + q.height || q.y >= p.y + p.height) return false
    return a.words !== '' && b.words !== '' || p.x < q.x + q.width && q.x < p.x + p.width
}

const floats = new Float32Array(1), bits = new Int32Array(floats.buffer)
let low = 0, high = 0
const start = () => { low = 0x811c9dc5 | 0; high = 0x9e3779b9 | 0 }
/** Add a number to the hash of a thing, by its bits as a float. */
function mix(value: number): void {
    floats[0] = value
    const b = bits[0]!
    low = Math.imul(low ^ b, 0x01000193)
    low ^= low >>> 15
    high = Math.imul(high ^ b, 0x85ebca6b)
    high ^= high >>> 13
}
const hash = () => (high >>> 11) * 2 ** 32 + (low >>> 0)

/** The hash of each row of a table. A row of zeros is an empty place, and has 0. */
function rowsOf({ values, channels }: ShaderTable): Float64Array {
    const count = Math.floor(values.length / channels), rows = new Float64Array(count)
    for (let row = 0; row < count; row++) {
        let some = false
        start()
        for (let c = row * channels; c < (row + 1) * channels; c++) {
            const value = values[c]!
            if (value !== 0) some = true
            mix(value)
        }
        rows[row] = some ? hash() : 0
    }
    return rows
}

/** The count of some things in each of the last frames. */
class Counts {
    private readonly last: number[] = []
    constructor(private readonly most: number) {}
    set(index: number, count: number): void { this.last[index % (this.most + 3)] = count }
    at(index: number): number { return this.last[index % (this.most + 3)] ?? 0 }
}

/** A table of a shader that is read in each frame for a while: what is in it, and who had which row. */
interface Table {
    readonly lives: Lives<number>
    readonly rows: Counts
    hashes: Float64Array
    readonly counts: Map<number, number>
    /** The last frame that was read, and the last one to read. */
    read: number
    until: number
}

/** A table as the looks see it: the rows of the last look, and those that were in the look before it too. */
interface Watched { hashes: Float64Array; held: ReadonlySet<number>; look: number }

/** A table in which rows left since the last look. */
export interface FlashAsk { readonly node: Node; readonly from: number }

/** What a scan has found of a thing, before the rules of a border. */
interface Found { how: Flash['how']; life: Life; apart: number; table?: string }

export class FlashScan {
    private readonly found: Found[] = []
    private readonly frames: Frames
    private readonly nodes: Lives<Node>
    private readonly marks: Lives<number>
    private readonly watched = new Map<Node, Map<string, Watched>>()
    private readonly fine = new Map<Node, Map<string, Table>>()
    /** How many marks of each kind the last frames have, and the alpha of the clearest mark. */
    private readonly kinds: Map<number, number>[] = []
    private readonly clearest: Counts
    private readonly bare: { from: number; to: number }[] = []
    /** The frames of the last cuts, the mark of the size of the frame, and the last frames that had one. */
    private readonly cuts: number[] = []
    private cover: Node | undefined
    private readonly covered: Counts
    /** Long lives that ended in the last seconds. A thing that came or left near a flash makes a border. */
    private readonly stays: { from: number; to: number; life: Life }[] = []
    private readonly wordsOf = new WeakMap<Node, number>()

    /** A flash lasts for this many seconds at the most. */
    constructor(private readonly width: number, private readonly height: number, private readonly fps: number, seconds: number) {
        const most = Math.floor(seconds * fps + 1e-6) + 1, frames = this.frames = { most, long: Math.max(most + 1, Math.round(LONG * fps)), near: NEAR * fps, gone: GONE * fps }
        const of = (index: number, kind: number) => this.kinds[index % (most + 3)]?.get(kind) ?? 0
        this.clearest = new Counts(most)
        this.covered = new Counts(most)
        this.nodes = new Lives(frames, (life) => !this.animated(life), (how, life, apart, long) => this.note(how, life, apart, long))
        this.marks = new Lives(frames, ({ from, to, kind }) => of(from, kind) > of(from - 1, kind) && of(to, kind) > of(to + 1, kind), (how, life, apart, long) => this.note(how, life, apart, long))
    }

    /** The nodes whose tables the next frame needs. */
    get asks(): ReadonlySet<Node> | null {
        return this.fine.size > 0 ? new Set(this.fine.keys()) : null
    }

    /** Keep a flash at a border: things came between the long life and the flash and stay, or long ones left between the flash and the life. */
    private note(how: Flash['how'], life: Life, apart: number, long?: Life): void {
        if (how === 'back' && long && !this.newcomer(long.to, life)) return
        if (how === 'early' && long && !this.stays.some(({ from, to }) => to >= life.to && to < long.from && from <= life.from - this.frames.long)) return
        this.found.push({ how, life, apart })
    }

    /**
     * Did another thing come that stays? The next picture can come while the old one leaves, as in a crossfade, and a flash in
     * place of it can end it. A like mark of a drawing is one that moved, or a lamp that is off.
     */
    private newcomer(after: number, { from, kind }: Life): boolean {
        const { long, gone } = this.frames, comes = (other: Life, end: number) => other.from > after - gone && other.from <= from && end >= from - 1 && end - other.from + 1 >= long && (kind === 0 || other.kind !== kind)
        for (const lives of [this.nodes, this.marks] as Lives<unknown>[]) for (const other of lives.alive.values()) if (comes(other, other.seen)) return true
        return this.stays.some(({ life, to: end }) => comes(life, end))
    }

    /**
     * The marks of a frame, from back to front. `fresh` says that the pictures of its shaders are those of this frame. Gives
     * the tables that the caller must read in the frames since the last look.
     */
    look(ops: readonly Mark[], index: number, fresh: boolean): FlashAsk[] {
        const { nodes, marks, frames: { most, long } } = this, kinds = this.kinds[index % (most + 3)] = new Map<number, number>(), asks: FlashAsk[] = []
        const cover = this.coverOf(ops), first = Math.max(0, cover), before = this.kinds[(index + most + 2) % (most + 3)]
        let clearest = 0, drawn = 0
        for (let k = first; k < ops.length; k++) if (ops[k]!.node && !ops[k]!.node!.mounted && ops[k]!.node!.data['key'] === undefined) drawn++
        const cloud = drawn > CLOUD, texts = new Set<Node>(), shaders = new Set<Node>()
        if (cloud) marks.lose()
        for (let k = first; k < ops.length; k++) {
            const op = ops[k]!, { node } = op
            const alpha = op.kind === 'image' ? op.alpha : Math.max(op.fill ? op.fillAlpha : 0, op.stroke && op.strokeWidth > 0 ? op.strokeAlpha : 0)
            if (alpha > clearest) clearest = alpha
            if (alpha < THERE || !node) continue
            if (op.kind === 'image' && op.image.gpu) {
                shaders.add(node)
                this.tables(node, op, index, fresh, asks)
            }
            const block = node.data['key'] !== undefined ? node.parent : null, thing = block ?? node
            if (thing.mounted || node.mounted) {
                const life = nodes.alive.get(thing)
                if (!life) nodes.born(thing, index, alpha, 0, { node: thing, words: block ? sourceOf(block) : '', image: op.kind === 'image', box: boxOf(op) })
                else if (life.seen < index) this.see(life, index, alpha)
                continue
            }
            // The first letter of a text has the place of the text.
            if (cloud || block && texts.has(block)) continue
            if (block) texts.add(block)
            const kind = this.kindOf(op, block), box = boxOf(op)
            kinds.set(kind, (kinds.get(kind) ?? 0) + 1)
            if (box) { mix(Math.round(box.x)); mix(Math.round(box.y)); mix(Math.round(box.width)); mix(Math.round(box.height)) }
            const key = hash(), life = marks.alive.get(key)
            if (!life) marks.born(key, index, alpha, kind, { node: ownerOf(node), words: block ? sourceOf(block) : '', image: op.kind === 'image', box }).added = false
            else if (life.seen < index) this.see(life, index, alpha)
        }
        this.cutAt(index, cover < 0 ? undefined : ops[cover]!.node)
        for (const life of marks.alive.values()) if (life.from === index) life.added = kinds.get(life.kind)! > (before?.get(life.kind) ?? 0)
        const left: Life[] = []
        for (const lives of [nodes, marks] as Lives<unknown>[]) for (const [key, life] of lives.alive) if (life.seen < index) {
            lives.died(key, index - 1)
            if (index - life.from >= long) this.stays.push({ from: life.from, to: index - 1, life })
            if (this.cuts.length > 0 && (lives.came.get(key)?.count ?? 0) < BLINKS) left.push(life)
        }
        for (const life of left) this.staysLate(life, index)
        while (this.cuts.length > 0 && index - this.cuts[0]! >= 2 * long + most) this.cuts.shift()
        for (const own of [this.watched, this.fine]) for (const node of own.keys()) if (!shaders.has(node)) {
            // Its picture left, and the node of the picture says when.
            for (const table of this.fine.get(node)?.values() ?? []) table.lives.prune(Infinity)
            own.delete(node)
        }
        this.clearest.set(index, clearest)
        this.covered.set(index, cover >= 0 ? 1 : 0)
        if (cover >= 0) this.ends(index)
        if (index % Math.ceil(this.fps) === 0) this.prune(index)
        return asks
    }

    private see(life: Life, index: number, alpha: number): void {
        life.seen = index
        if (alpha < life.least) life.least = alpha
        life.last = alpha
    }

    private prune(index: number): void {
        const { near, gone, long } = this.frames, old = near + gone + 4 * long
        this.nodes.prune(index)
        this.marks.prune(index)
        for (const [node, own] of this.fine) for (const [name, table] of own) {
            table.lives.prune(index)
            if (index <= table.until) continue
            table.lives.prune(Infinity)
            own.delete(name)
            if (own.size === 0) this.fine.delete(node)
        }
        while (this.stays.length > 0 && index - this.stays[0]!.to > old) this.stays.shift()
        for (const [key, { last }] of this.marks.came) if (index - last > 4 * old && !this.marks.alive.has(key)) this.marks.came.delete(key)
    }

    /** The frame is the one before it. */
    same(index: number): void {
        const { most } = this.frames
        this.kinds[index % (most + 3)] = this.kinds[(index - 1) % (most + 3)] ?? new Map()
        this.clearest.set(index, this.clearest.at(index - 1))
        this.covered.set(index, this.covered.at(index - 1))
        for (const lives of [this.nodes, this.marks] as Lives<unknown>[]) for (const life of lives.alive.values()) life.seen = index
    }

    /** A cut: one mark of the size of the frame left, and another one came. Two pictures that fade into each other are no cut. */
    private cutAt(index: number, cover: Node | undefined): void {
        const { nodes } = this, old = this.cover
        if (index > 0 && cover && old && cover !== old && nodes.alive.get(cover)?.from === index && nodes.alive.get(old)?.seen !== index) this.cuts.push(index)
        this.cover = cover
    }

    /** A thing that stays for some frames after a cut. It left now. */
    private staysLate(life: Life, index: number): void {
        const { from, to, kind } = life, { most, long } = this.frames, cut = this.cuts.find((frame) => frame <= to && to - frame + 1 < most)
        if (cut === undefined || from > cut - long || life.last < STANDS || this.animated({ ...life, from: cut })) return
        // A row of pictures, each there for some frames, has no cuts.
        if (this.cuts.some((other) => other !== cut && Math.abs(other - cut) < long)) return
        const of = (frame: number) => this.kinds[frame % (most + 3)]?.get(kind) ?? 0
        // A mark of a dynamic drawing that starts to move ends its life there, and it is on the screen.
        if (kind !== 0 && of(to + 1) >= of(to)) return
        for (const lives of [this.nodes, this.marks] as Lives<unknown>[]) for (const other of lives.alive.values()) {
            if (other === life || other.node === this.cover) continue
            // A subtitle that another one takes the place of goes on.
            if (other.from === index && meets(other, life)) return
            // A word of a line, a light of a row and a child of a group go one by one, where the others stay over the cut.
            if (other.from < cut && this.together(other, life)) return
        }
        this.found.push({ how: 'late', life: { ...life, from: cut }, apart: 0 })
    }

    /** Two things of one line of texts, of one row of like things, or of one group. */
    private together(a: Life, b: Life): boolean {
        if (a.node && b.node && a.node !== b.node && a.node.parent?.parent && a.node.parent === b.node.parent) return true
        const p = a.box, q = b.box
        if (!p || !q) return false
        const like = a.words !== '' && b.words !== '' || a.words === '' && b.words === '' && Math.abs(p.width - q.width) <= 2 && Math.abs(p.height - q.height) <= 2
        return like && Math.min(p.y + p.height, q.y + q.height) - Math.max(p.y, q.y) > Math.min(p.height, q.height) / 2
    }

    /** A picture of the size of the frame is there. A cut with a hole in it shows the bare stage before it, between two such pictures. */
    private ends(index: number): void {
        const { most } = this.frames
        let from = index
        while (from > 1 && index - from < most && this.clearest.at(from - 1) < THERE) from--
        if (from < index && index - from < most && this.covered.at(from - 1) > 0) this.bare.push({ from, to: index - 1 })
    }

    /** The last mark that has the size of the frame and hides what is behind it, or -1. */
    private coverOf(ops: readonly Mark[]): number {
        const { width, height } = this
        for (let k = ops.length - 1; k >= 0; k--) {
            const op = ops[k]!
            if (op.clips && op.clips.length > 0 || op.blend !== undefined && op.blend !== 'normal') continue
            let box: Bounds | null
            if (op.kind === 'image') {
                // A picture of a shader that returns an alpha can be clear. The data of solids is made when it is read, so it is not.
                if (op.alpha < HIDES || op.image.gpu?.painter === 'shader' && (op.image.gpu.data as ShaderData).returns === 'vec4') continue
                box = imageOpBounds(op)
            } else {
                if (!op.fill || op.fillAlpha < HIDES || op.path.length !== 1 || op.path[0]!.p.length > 80) continue
                if (isGradient(op.fill) ? op.fill.stops.some(([, color]) => color[3] < HIDES) : op.fill[3] < HIDES) continue
                box = pathBounds(op.path)
            }
            if (!box || box.x > 1 || box.y > 1 || box.x + box.width < width - 1 || box.y + box.height < height - 1) continue
            if (op.kind === 'image' || [[2, 2], [width - 2, 2], [width - 2, height - 2], [2, height - 2]].every(([x, y]) => encloses(op.path, x!, y!))) return k
        }
        return -1
    }

    /**
     * What a mark of a dynamic drawing is: its words or its shape. The hash goes on with its place. The color is no part of
     * it: a mark in a light that breathes has another one in each frame.
     */
    private kindOf(op: Mark, block: Node | null): number {
        if (block) {
            let words = this.wordsOf.get(block)
            if (words === undefined) {
                start()
                // A number that counts is one text.
                const source = sourceOf(block).replace(/\d+/g, '0')
                for (let k = 0; k < source.length; k++) mix(source.charCodeAt(k))
                this.wordsOf.set(block, words = hash())
            }
            start()
            mix(words % 2 ** 24)
            mix(Math.floor(words / 2 ** 24) % 2 ** 24)
        } else {
            start()
            mix(op.kind === 'image' ? -1 : op.path.length)
            // Some rings say what a shape is, also where it has thousands.
            if (op.kind === 'path') for (let k = 0; k < op.path.length && k < 8; k++) mix(op.path[k]!.p.length)
        }
        return hash()
    }

    /** The tables of a shader in a frame: in a look, those of its picture, and else those that were asked for. */
    private tables(node: Node, op: ImageOp, index: number, fresh: boolean, asks: FlashAsk[]): void {
        const fine = this.fine.get(node), given = op.tables ?? (fresh && op.image.gpu!.painter === 'shader' ? tablesOf(op.image.gpu!.data as ShaderData) : null)
        if (!given) return
        for (const table of given) {
            const hashes = rowsOf(table), known = fine?.get(table.name)
            if (known) this.row(known, hashes, index, node)
            if (!fresh) continue
            let own = this.watched.get(node)
            if (!own) this.watched.set(node, own = new Map())
            const before = own.get(table.name), now = new Set<number>(hashes), held = new Set<number>()
            now.delete(0)
            if (before) for (const key of before.hashes) if (key !== 0 && now.has(key)) held.add(key)
            own.set(table.name, { hashes, held, look: index })
            let gone = 0
            if (before) for (const key of before.held) if (!now.has(key)) gone++
            if (gone < ROWS) continue
            if (known) known.until = index + this.frames.near + this.frames.gone
            else {
                const from = this.begin(node, table.name, before!, index), ask = asks.find((one) => one.node === node)
                if (!ask) asks.push({ node, from })
            }
        }
    }

    /** Read a table in each frame from its last look on. */
    private begin(node: Node, name: string, before: Watched, index: number): number {
        const { frames } = this, rows = new Counts(frames.most), counts = new Map<number, number>()
        const lives = new Lives<number>(frames, ({ from, to }) => rows.at(from) - rows.at(from - 1) >= ROWS || rows.at(to) - rows.at(to + 1) >= ROWS, (how, life, apart, long) => {
            if (how !== 'back' || !long) return
            // Rows of the next picture came before the flash, and they stay.
            let came = 0
            for (const other of lives.alive.values()) if (other.from > long.to && other.from <= life.from && other.seen - other.from + 1 >= frames.long) came++
            if (came >= ROWS / 2) this.found.push({ how, life, apart, table: name })
        })
        let full = 0
        for (const key of before.hashes) if (key !== 0) {
            full++
            counts.set(key, (counts.get(key) ?? 0) + 1)
            if (counts.get(key) === 1) lives.born(key, before.held.has(key) ? before.look - frames.long : before.look, 1, 0, NO_THING)
        }
        rows.set(before.look, full)
        let own = this.fine.get(node)
        if (!own) this.fine.set(node, own = new Map())
        own.set(name, { lives, rows, hashes: before.hashes, counts, read: before.look, until: index + frames.near + frames.gone })
        return before.look
    }

    /** A frame between the last look and this one, which the caller makes for the tables that left, and then that of the look. */
    fill(ops: readonly Mark[], index: number, node: Node): void {
        for (const op of ops) if (op.node === node && op.kind === 'image' && op.image.gpu) for (const table of op.tables ?? tablesOf(op.image.gpu.data as ShaderData)) {
            const known = this.fine.get(node)?.get(table.name)
            // A table that was read before this look has this frame.
            if (known && known.read < index) this.row(known, rowsOf(table), index, node)
        }
    }

    private row(table: Table, hashes: Float64Array, index: number, node: Node): void {
        const { lives, counts } = table, touched = new Map<number, boolean>(), was = table.hashes
        table.read = index
        let full = 0
        for (let row = 0; row < Math.max(hashes.length, was.length); row++) {
            const now = hashes[row] ?? 0, old = was[row] ?? 0
            if (now !== 0) full++
            if (now === old) continue
            for (const [key, by] of [[old, -1], [now, 1]] as const) if (key !== 0) {
                const had = counts.get(key) ?? 0
                if (!touched.has(key)) touched.set(key, had > 0)
                if (had + by > 0) counts.set(key, had + by)
                else counts.delete(key)
            }
        }
        table.hashes = hashes
        table.rows.set(index, full)
        for (const [key, had] of touched) {
            const is = counts.has(key)
            if (is && !had) lives.born(key, index, 1, 0, { node, words: '', image: true, box: null })
            else if (had && !is) lives.died(key, index - 1)
        }
        for (const life of lives.alive.values()) life.seen = index
    }

    /** The flashes of a film with this many frames. What is there in the last picture stays. */
    flashes(count: number): Flash[] {
        for (const lives of [this.nodes, this.marks] as Lives<unknown>[]) for (const [key, life] of lives.alive) if (count - life.from >= this.frames.long) {
            lives.died(key, count - 1)
            this.stays.push({ from: life.from, to: count - 1, life })
        }
        for (const lives of [this.nodes, this.marks, ...[...this.fine.values()].flatMap((own) => [...own.values()].map((table) => table.lives))] as Lives<unknown>[]) lives.prune(Infinity)
        const groups = new Map<string, Flash>()
        for (const { how, life, apart, table } of this.found) {
            const came = life.kind === 0 && table === undefined && life.node ? this.nodes.came.get(life.node)?.count ?? 1 : 1
            if (came >= BLINKS || how === 'only' && (came !== 1 || life.kind !== 0 || !this.isPicture(life))) continue
            const of = table !== undefined ? `${life.node?.id} ${table}` : life.kind === 0 || how === 'late' ? 'node' : `mark ${apart}`
            const key = `${life.from} ${life.to} ${how} ${of}`, group = groups.get(key), thing: FlashThing = { node: life.node, words: life.words, image: life.image, box: life.box }
            if (!group) groups.set(key, { from: life.from, to: life.to, how, apart, things: [thing], ...(table === undefined ? {} : { table: { name: table, rows: 1 } }) })
            else if (group.table) group.table.rows++
            else group.things.push(thing)
        }
        const flashes: Flash[] = this.bare.map(({ from, to }) => ({ from, to, how: 'bare', apart: 0, things: [] }))
        for (const [key, flash] of groups) {
            if (flash.table ? flash.table.rows < ROWS : !key.endsWith('node') && flash.things.length < MARKS) continue
            // Marks that flash together are one flash, also when they left one after the other.
            const known = flash.table ? undefined : flashes.find(({ from, to, how, table }) => from === flash.from && to === flash.to && how === flash.how && !table)
            if (known) known.things.push(...flash.things)
            else flashes.push(flash)
        }
        // Pictures and holes that follow each other, each for some frames, are one thing that moves.
        const short = flashes.filter(({ how }) => how === 'only' || how === 'bare'), { long } = this.frames
        const row = (flash: Flash) => short.includes(flash) && short.some((other) => other !== flash && other.from <= flash.to + long && other.to >= flash.from - long)
        return flashes.filter((flash) => !row(flash)).sort((a, b) => a.from - b.from)
    }

    /** A verb, such as `fadeIn` or `flash`, shows or hides the node in these frames. So it is meant. */
    private animated({ node: start, kind, from, to }: Life): boolean {
        if (kind !== 0) return false
        const first = (from - 1) / this.fps, end = (to + 1) / this.fps
        for (let node = start; node; node = node.parent) for (const name of SHOWS) {
            if (node.tracks?.get(name)?.keys.some((key) => key.at !== null && key.t1 > key.t0 && key.t0 < end && key.t1 > first)) return true
        }
        return false
    }

    private isPicture({ image, box }: Life): boolean {
        if (!image || !box) return false
        const wide = Math.min(this.width, box.x + box.width) - Math.max(0, box.x), high = Math.min(this.height, box.y + box.height) - Math.max(0, box.y)
        return wide > 0 && high > 0 && wide * high >= PICTURE * this.width * this.height
    }
}

const NO_THING: FlashThing = { node: null, words: '', image: true, box: null }

const sourceOf = (block: Node): string => {
    const { source } = block as Node & { source?: unknown }
    return typeof source === 'string' ? source : ''
}

/** The node of the stage that drew a mark of a dynamic drawing. */
function ownerOf(node: Node): Node | null {
    let current: Node | null = node
    while (current && !current.mounted) current = current.parent
    return current
}
