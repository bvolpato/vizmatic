/**
 * `film.flash`: a thing that is on the screen for a few frames only.
 *
 * A thing that lives longer than the border of its scene is the usual cause: the scene pans away, and then the thing stands
 * for two frames over the next one. Nobody can read it, and each viewer sees it. This file follows each thing from frame to
 * frame, and finds the short lives that belong to a long one: the thing comes back after it left, or it shows before it
 * comes. It also finds a thing that stands over a cut for some frames, a picture that is there for some frames only, and a
 * cut that shows the bare stage. A thing that has short lives only is a spark, a blink or a letter that is typed, and it is
 * meant.
 *
 * A thing is one of these:
 * - A node of the stage, by the node.
 * - A mark of a dynamic drawing, which makes new nodes on every frame: by its words or its shape, its color and its place.
 *   So a mark that moves is another one in each frame, and has no long life.
 * - A row of a table that the GLSL of a shader reads: by its numbers.
 */
import { isGradient, type Paint } from './color'
import { imageOpBounds, type ImageOp, type PathOp } from './display'
import { encloses } from './enclose'
import { pathBounds, type Bounds } from './geometry'
import type { Node } from './node'
import type { ShaderTable } from './shader'

type Mark = PathOp | ImageOp

/** What was on the screen for some frames, and the mark that drew it in the first one. */
interface Life {
    from: number
    to: number
    /** The last frame of its life before this one. */
    before: number
    op: Mark
    /** The least alpha that it had, the first one and the last one. */
    least: number
    first: number
    last: number
    /** What it is, whatever its place. */
    kind: number
    /** When it came, there was one more thing of its kind. */
    added?: boolean
}

/** Things that flash in the same frames. */
export interface Flash {
    from: number
    to: number
    /**
     * It comes back after it left, or it shows before it comes. `late` and `soon`: it stays for some frames after a cut, or it
     * comes some frames before one. `only`: it is not there at another time. `bare`: nothing is there.
     */
    how: 'back' | 'early' | 'late' | 'soon' | 'only' | 'bare'
    /** The frames between the flash and the long life of the things. */
    apart: number
    marks: Mark[]
    /** The rows of a table that flash. */
    table?: { name: string; rows: number }
}

/** A life of this many frames or more is one that a viewer sees. */
const LONG = 8
/** A flash is this near to the long life of the thing, and on its other side the thing is gone for a second. In seconds. */
const NEAR = 1.5, GONE = 1
/** A mark under this opacity is not there. One over the second value can be seen at once, and one over the third does not fade. */
const THERE = 0.08, CLEAR = 0.25, SOLID = 0.9
/** What stands over a cut does not fade there: it has this alpha. */
const STANDS = 0.5
/** A fill of this alpha hides what is behind it. */
const HIDES = 0.98
/** What a verb changes when it shows or hides a node. */
const SHOWS = ['opacity', 'fillOpacity', 'strokeOpacity', 'trimFrom', 'trimTo', 'sx', 'sy'] as const
/** One mark of a dynamic drawing can come to its place again on its way, and one number of a table too. So many do not, at one time. */
const MARKS = 6, ROWS = 8
/** A picture that is not there at another time is a flash from this part of the frame on. */
const PICTURE = 0.05

/** The lives of things by their names. `born` and `died` come in the order of the frames. */
class Lives<K> {
    readonly alive = new Map<K, Life & { seen: number }>()
    /** The last frame of each thing that left, and its last long life. */
    private readonly ended = new Map<K, number>()
    private readonly longs = new Map<K, Life>()
    /** Short lives that can be a flash: after a long one, and before one. */
    private readonly after = new Map<K, Life>()
    private readonly ahead = new Map<K, Life>()
    /** How often a thing came. */
    readonly came = new Map<K, number>()

    /** `adds` says if a short life adds a thing to the picture. A thing that moves through a place adds none. */
    constructor(private readonly most: number, private readonly fps: number, private readonly adds: (life: Life) => boolean, private readonly counts: boolean, private readonly found: (how: Flash['how'], life: Life, apart: number) => void) {}

    born(key: K, index: number, op: Mark, alpha: number, kind: number): void {
        // What comes again in a second flickers.
        const known = this.after.get(key)
        if (known && index - known.to <= GONE * this.fps) this.after.delete(key)
        if (this.counts) this.came.set(key, (this.came.get(key) ?? 0) + 1)
        this.alive.set(key, { from: index, to: index, before: this.ended.get(key) ?? -Infinity, op, least: alpha, first: alpha, last: alpha, kind, seen: index })
    }

    died(key: K, to: number): Life {
        const life = this.alive.get(key)!, length = to - life.from + 1, near = NEAR * this.fps
        life.to = to
        this.alive.delete(key)
        this.ended.set(key, to)
        if (length >= LONG) {
            const ahead = this.ahead.get(key)
            this.ahead.delete(key)
            if (ahead && life.before === ahead.to && life.from - ahead.to - 1 <= near) this.found('early', ahead, life.from - ahead.to - 1)
            this.longs.set(key, life)
            return life
        }
        // What fades in or out is a part of a motion.
        if (length >= this.most || life.least < CLEAR || life.from <= 0 || !this.adds(life)) return life
        const long = this.longs.get(key)
        if (long && long.to === life.before && life.from - long.to - 1 <= near) this.after.set(key, life)
        else if (life.from - life.before > GONE * this.fps) this.ahead.set(key, life)
        return life
    }

    /** Report what did not come again, and forget what is too long ago. */
    prune(index: number): void {
        const old = (NEAR + GONE + 1) * this.fps
        for (const [key, life] of this.after) if (index - life.to > GONE * this.fps) {
            this.after.delete(key)
            this.found('back', life, life.from - life.before - 1)
        }
        for (const [key, life] of this.ahead) if (!this.alive.has(key) && index - life.to > NEAR * this.fps) {
            this.ahead.delete(key)
            if (this.counts) this.found('only', life, 0)
        }
        for (const [key, life] of this.longs) if (index - life.to > old) this.longs.delete(key)
        for (const [key, to] of this.ended) if (index - to > old) this.ended.delete(key)
    }
}

const boxOf = (op: Mark): Bounds | null => (op.kind === 'image' ? imageOpBounds(op) : pathBounds(op.path) ?? pathBounds(op.strokePath))
const isLetter = (op: Mark): boolean => op.node?.data['key'] !== undefined
/** Two marks are at one place, or two texts in one line. The mark of a text is its first letter. */
function meets(a: Mark, b: Mark): boolean {
    const p = boxOf(a), q = boxOf(b)
    if (!p || !q || p.y >= q.y + q.height || q.y >= p.y + p.height) return false
    return isLetter(a) && isLetter(b) || p.x < q.x + q.width && q.x < p.x + p.width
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

function mixPaint(paint: Paint | null): void {
    if (!paint) mix(-1)
    else if (!isGradient(paint)) for (const v of paint) mix(v)
    else for (const [at, color] of paint.stops) {
        mix(at)
        for (const v of color) mix(v)
    }
}

/** The count of some things in each of the last frames. */
class Counts {
    private readonly last: number[] = []
    constructor(private readonly most: number) {}
    set(index: number, count: number): void { this.last[index % (this.most + 3)] = count }
    at(index: number): number { return this.last[index % (this.most + 3)] ?? 0 }
}

/** A table of a shader, by the hash of each of its rows. */
interface Table {
    readonly lives: Lives<number>
    readonly rows: Counts
    readonly hashes: Float64Array
    readonly counts: Map<number, number>
    /** The last frame that had it. */
    seen: number
}

export class FlashScan {
    private readonly found: { how: Flash['how']; life: Life; apart: number; table?: string }[] = []
    private readonly nodes: Lives<Node>
    private readonly marks: Lives<number>
    private readonly tables = new Map<Node, Map<string, Table>>()
    /** How many marks of each kind the last frames have, and the alpha of the clearest mark. */
    private readonly kinds: Map<number, number>[] = []
    private readonly clearest: Counts
    private readonly bare: { from: number; to: number }[] = []
    /** The last cuts, as the frames in which another picture is there, and the picture of the last frame. */
    private readonly cuts: number[] = []
    private readonly unsettled = new Set<number>()
    private picture: Node | undefined
    /** What left in each of the last frames. */
    private readonly left: (readonly Life[])[] = []
    private readonly remembers: number
    private readonly words = new WeakMap<Node, number>()

    /** `shots` are the frames of the cuts that the film names. */
    constructor(private readonly width: number, private readonly height: number, private readonly fps: number, private readonly most: number, private readonly shots: ReadonlySet<number> = new Set()) {
        const of = (index: number, kind: number) => this.kinds[index % (most + 3)]?.get(kind) ?? 0
        this.clearest = new Counts(most)
        this.remembers = most + LONG + 3
        this.nodes = this.livesOf((life) => !this.animated(life), true)
        this.marks = this.livesOf(({ from, to, kind }) => of(from, kind) > of(from - 1, kind) && of(to, kind) > of(to + 1, kind))
    }

    private livesOf<K>(adds: (life: Life) => boolean, counts = false, table?: string): Lives<K> {
        return new Lives<K>(this.most, this.fps, adds, counts, (how, life, apart) => this.found.push({ how, life, apart, ...(table === undefined ? {} : { table }) }))
    }

    /** The marks of a frame, from back to front. */
    look(ops: readonly Mark[], index: number): void {
        this.settle(index)
        const { nodes, marks } = this, texts = new Set<Node>(), kinds = this.kinds[index % (this.most + 3)] = new Map<number, number>()
        const seen = <K>(lives: Lives<K>, key: K, op: Mark, alpha: number, kind: number) => {
            const life = lives.alive.get(key)
            if (!life) lives.born(key, index, op, alpha, kind)
            else if (life.seen < index) {
                life.seen = index
                life.least = Math.min(life.least, alpha)
                life.last = alpha
            }
        }
        const cover = this.coverOf(ops), before = this.kinds[(index + this.most + 2) % (this.most + 3)]
        let clearest = 0
        for (let k = Math.max(0, cover); k < ops.length; k++) {
            const op = ops[k]!, node = op.node
            const alpha = op.kind === 'image' ? op.alpha : Math.max(op.fill ? op.fillAlpha : 0, op.stroke && op.strokeWidth > 0 ? op.strokeAlpha : 0)
            clearest = Math.max(clearest, alpha)
            if (alpha < THERE || !node) continue
            if (op.kind === 'image' && op.tables) for (const table of op.tables) this.table(node, table, op, index)
            const block = node.data['key'] !== undefined ? node.parent : null, thing = block ?? node
            if (thing.mounted || node.mounted) {
                seen(nodes, thing, op, alpha, 0)
                continue
            }
            // The first letter of a text has the place of the text.
            if (block && texts.has(block)) continue
            if (block) texts.add(block)
            const kind = this.kindOf(op, block), box = boxOf(op)
            kinds.set(kind, (kinds.get(kind) ?? 0) + 1)
            if (box) for (const v of [box.x, box.y, box.width, box.height]) mix(Math.round(v))
            seen(marks, hash(), op, alpha, kind)
        }
        // One picture of the size of the frame left, and another one came. Two pictures that fade into each other are no cut.
        const picture = cover < 0 || ops[cover]!.kind !== 'image' ? undefined : ops[cover]!.node, old = this.picture
        if (index > 0 && (this.shots.has(index) || picture && old && picture !== old && nodes.alive.get(picture)?.from === index && nodes.alive.get(old)?.seen !== index)) {
            this.cuts.push(index)
            this.unsettled.add(index)
        }
        this.picture = picture
        const left: Life[] = [], came: Life[] = []
        this.left[index % this.remembers] = left
        for (const lives of [nodes, marks] as Lives<unknown>[]) for (const [key, life] of lives.alive) {
            if (life.seen < index) left.push(lives.died(key, index - 1))
            else if (life.from === index) {
                life.added = life.kind === 0 || kinds.get(life.kind)! > (before?.get(life.kind) ?? 0)
                came.push(life)
            }
        }
        for (const life of left) this.staysLate(life, came)
        while (this.cuts.length > 0 && index - this.cuts[0]! >= 2 * LONG + this.most) this.cuts.shift()
        for (const [node, own] of this.tables) for (const [name, table] of own) if (table.seen < index) {
            // Its picture left, and the node of the picture says when.
            table.lives.prune(Infinity)
            own.delete(name)
            if (own.size === 0) this.tables.delete(node)
        }
        this.clearest.set(index, clearest)
        if (clearest >= SOLID) this.ends(index)
        if (index % Math.ceil(this.fps) !== 0) return
        nodes.prune(index)
        marks.prune(index)
        for (const own of this.tables.values()) for (const table of own.values()) table.lives.prune(index)
    }

    /** A cut that is not one of a row of pictures, each there for some frames. */
    private isCut(cut: number): boolean {
        return !this.cuts.some((other) => other !== cut && Math.abs(other - cut) < LONG)
    }

    /** A thing that stays for some frames after a cut. It left now. */
    private staysLate(life: Life, came: readonly Life[]): void {
        const { from, to, kind } = life, { most } = this, cut = this.cuts.find((frame) => frame <= to && to - frame + 1 < most)
        if (cut === undefined || from > cut - LONG || life.last < STANDS || this.animated({ ...life, from: cut }) || !this.isCut(cut)) return
        const of = (index: number) => this.kinds[index % (most + 3)]?.get(kind) ?? 0
        // A mark of a dynamic drawing that starts to move ends its life there, and it is on the screen. A subtitle that another
        // one takes the place of goes on.
        if ((kind === 0 || of(to + 1) < of(to)) && !came.some(({ op }) => meets(op, life.op))) this.found.push({ how: 'late', life: { ...life, from: cut }, apart: 0 })
    }

    /** A thing that came some frames before a cut, and stays after it. */
    private comesSoon(life: Life, cut: number): void {
        if (life.from <= 0 || life.from >= cut || cut - life.from >= this.most || life.first < STANDS || !life.added) return
        const soon = { ...life, to: cut - 1 }, left = this.left[life.from % this.remembers] ?? []
        if (!this.animated(soon) && this.isCut(cut) && !left.some(({ op }) => meets(op, life.op))) this.found.push({ how: 'soon', life: soon, apart: 0 })
    }

    /** The frame is the one before it. */
    same(index: number): void {
        this.kinds[index % (this.most + 3)] = this.kinds[(index - 1) % (this.most + 3)] ?? new Map()
        this.clearest.set(index, this.clearest.at(index - 1))
        this.left[index % this.remembers] = []
        this.settle(index)
    }

    /** What is there some frames after a cut stays. */
    private settle(index: number): void {
        for (const cut of this.unsettled) if (index - cut > LONG) {
            for (const lives of [this.nodes, this.marks] as Lives<unknown>[]) for (const life of lives.alive.values()) this.comesSoon(life, cut)
            this.unsettled.delete(cut)
        }
    }

    /** A clear picture is there. A cut with a hole in it shows the bare stage before it, between two pictures that do not fade. */
    private ends(index: number): void {
        let from = index
        while (from > 1 && index - from < this.most && this.clearest.at(from - 1) < THERE) from--
        if (from < index && index - from < this.most && this.clearest.at(from - 1) >= SOLID) this.bare.push({ from, to: index - 1 })
    }

    /** The last mark that has the size of the frame and hides what is behind it, or -1. */
    private coverOf(ops: readonly Mark[]): number {
        const { width, height } = this
        for (let k = ops.length - 1; k >= 0; k--) {
            const op = ops[k]!
            if (op.clips && op.clips.length > 0 || op.blend !== undefined && op.blend !== 'normal') continue
            let box: Bounds | null
            if (op.kind === 'image') {
                // A picture of a shader that returns an alpha can be clear.
                if (op.alpha < HIDES || (op.image.gpu?.data as { returns?: string } | undefined)?.returns === 'vec4') continue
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

    /** What a mark of a dynamic drawing is: its words or its shape, and its colors. The hash goes on with its place. */
    private kindOf(op: Mark, block: Node | null): number {
        let words = 0
        if (block) {
            words = this.words.get(block) ?? 0
            if (words === 0) {
                const { source } = block as Node & { source?: unknown }
                start()
                // A number that counts is one text.
                for (const letter of typeof source === 'string' ? source.replace(/\d+/g, '0') : '') mix(letter.codePointAt(0)!)
                this.words.set(block, words = hash())
            }
        }
        start()
        if (block) {
            mix(words % 2 ** 24)
            mix(Math.floor(words / 2 ** 24) % 2 ** 24)
        } else if (op.kind === 'path') {
            mix(op.path.length)
            for (const ring of op.path) mix(ring.p.length)
            mix(op.strokeWidth)
        }
        if (op.kind === 'path') {
            mixPaint(op.fill)
            mixPaint(op.stroke)
        }
        return hash()
    }

    private table(node: Node, { name, values, channels }: ShaderTable, op: ImageOp, index: number): void {
        let own = this.tables.get(node)
        if (!own) this.tables.set(node, own = new Map())
        const count = Math.floor(values.length / channels), known = own.get(name), fresh = known?.hashes.length !== count
        let table = known!
        if (fresh) {
            const rows = new Counts(this.most), lives = this.livesOf<number>(({ from, to }) => rows.at(from) - rows.at(from - 1) >= ROWS || rows.at(to) - rows.at(to + 1) >= ROWS, false, name)
            own.set(name, table = { lives, rows, hashes: new Float64Array(count), counts: new Map(), seen: index })
        }
        const { lives, hashes, counts } = table, touched = new Map<number, boolean>()
        let full = 0
        table.seen = index
        for (let row = 0; row < count; row++) {
            let some = false
            start()
            for (let c = row * channels; c < (row + 1) * channels; c++) {
                const value = values[c]!
                if (value !== 0) some = true
                mix(value)
            }
            // A row of zeros is an empty place.
            const now = some ? hash() : 0, was = hashes[row]!
            if (some) full++
            if (now === was) continue
            hashes[row] = now
            for (const [key, by] of [[was, -1], [now, 1]] as const) if (key !== 0) {
                const had = counts.get(key) ?? 0
                if (!touched.has(key)) touched.set(key, had > 0)
                if (had + by > 0) counts.set(key, had + by)
                else counts.delete(key)
            }
        }
        table.rows.set(index, full)
        for (const [key, was] of touched) {
            const is = counts.has(key)
            // What a table has in its first frame can be there before it.
            if (is && !was) lives.born(key, fresh ? index - LONG : index, op, 1, 0)
            else if (was && !is) lives.died(key, index - 1)
        }
    }

    /** The flashes of a film with this many frames. What is there in the last picture stays. */
    flashes(count: number): Flash[] {
        const tables = [...this.tables.values()].flatMap((own) => [...own.values()].map(({ lives }) => lives))
        this.settle(count)
        for (const lives of [this.nodes, this.marks, ...tables] as Lives<unknown>[]) {
            for (const [key, life] of lives.alive) if (count - life.from >= LONG) lives.died(key, count - 1)
            lives.prune(Infinity)
        }
        const groups = new Map<string, Flash>()
        for (const { how, life, apart, table } of this.found) {
            // Its picture is there one time, and a small mark can be a part of an animation.
            if (how === 'only' && (this.nodes.came.get(life.op.node!) !== 1 || !this.isPicture(life.op))) continue
            const of = table !== undefined ? `${life.op.node!.id} ${table}` : life.kind === 0 || how === 'late' || how === 'soon' ? 'node' : `mark ${apart}`
            const key = `${life.from} ${life.to} ${how} ${of}`, group = groups.get(key)
            if (!group) groups.set(key, { from: life.from, to: life.to, how, apart, marks: [life.op], ...(table === undefined ? {} : { table: { name: table, rows: 1 } }) })
            else if (group.table) group.table.rows++
            else group.marks.push(life.op)
        }
        const flashes: Flash[] = this.bare.map(({ from, to }) => ({ from, to, how: 'bare', apart: 0, marks: [] }))
        for (const [key, flash] of groups) {
            if (flash.table ? flash.table.rows < ROWS : !key.endsWith('node') && flash.marks.length < MARKS) continue
            // Marks that flash together are one flash, also when they left one after the other.
            const known = flash.table ? undefined : flashes.find(({ from, to, how, table }) => from === flash.from && to === flash.to && how === flash.how && !table)
            if (known) known.marks.push(...flash.marks)
            else flashes.push(flash)
        }
        // Pictures that follow each other, each for some frames, are one thing that moves.
        const row = (flash: Flash) => flash.how === 'only' && flashes.some((other) => other.how === 'only' && (other.to === flash.from - 1 || other.from === flash.to + 1))
        return flashes.filter((flash) => !row(flash)).sort((a, b) => a.from - b.from)
    }

    /** A verb, such as `fadeIn` or `flash`, shows or hides the node in these frames. So it is meant. */
    private animated({ op, from, to }: Life): boolean {
        const start = (from - 1) / this.fps, end = (to + 1) / this.fps
        for (let node = op.node ?? null; node; node = node.parent) for (const name of SHOWS) {
            if (node.tracks?.get(name)?.keys.some((key) => key.at !== null && key.t1 > key.t0 && key.t0 < end && key.t1 > start)) return true
        }
        return false
    }

    private isPicture(op: Mark): boolean {
        if (op.kind !== 'image') return false
        const { x, y, width, height } = imageOpBounds(op), wide = Math.min(this.width, x + width) - Math.max(0, x), high = Math.min(this.height, y + height) - Math.max(0, y)
        return wide > 0 && high > 0 && wide * high >= PICTURE * this.width * this.height
    }
}
