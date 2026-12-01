/** From things to atoms: the one layout that both views draw. */
import { clamp, lerp, snap } from '../stage'
import { around, TONES, type Box, type Maker, type ManyCell, type Print, type Slab, type TableAtom, type Words } from './atoms'
import { blend, type TableInks } from './looks'
import { blockSize, go, NUM, plateSize, there, type Weight } from './measure'
import { C, PX } from './project'
import { checked, idOf, said, type TableInk, type TableKind, type TableSpot, type TableThing } from './things'

/** A thing with what the clock makes of it. */
export interface Shown { thing: TableThing; id: string; a: number; dy: number; /** How far it is drawn or grown. */ u: number }
type Thing<K extends TableKind> = Extract<TableThing, { kind: K }>

const COMES: Record<TableKind, 'land' | 'fade' | 'grow'> = {
    block: 'land', plate: 'land', label: 'fade', heading: 'fade', card: 'land', bracket: 'grow', arrow: 'grow', ring: 'grow', mark: 'grow', row: 'land', table: 'land', bars: 'grow', model: 'land',
    tiles: 'land', tower: 'land', many: 'fade', socket: 'fade', solid: 'land', vector: 'land', beam: 'grow', layer: 'land', store: 'fade', counter: 'land', paper: 'land',
}

export function shownOf(things: unknown, t: number): Shown[] {
    if (!Array.isArray(things)) throw new Error(`tabletop: things gives ${said(things)} at ${t.toFixed(2)} s. Give a list of things: things: (t, kit) => [{ kind: 'label', text: 'token' }]`)
    const out: Shown[] = [], ids = new Set<string>()
    for (const one of things) {
        const thing = checked(one, t), first = idOf(thing), come = thing.come ?? COMES[thing.kind], { on, off = Infinity, show = 1 } = thing
        let id = first
        if (on !== undefined && t < on) continue
        if (ids.has(id) && thing.id !== undefined) throw new Error(`tabletop: two things have the id ${said(id)} at ${t.toFixed(2)} s. Give one of them another id`)
        for (let k = 2; ids.has(id); k++) if (!ids.has(`${first}#${k}`)) id = `${first}#${k}`
        ids.add(id)
        const a = show * (on === undefined || come === 'cut' ? there(t, -1e9, off) : there(t, on, off, come === 'land' ? 0.1 : come === 'grow' ? 0.06 : 0.22))
        if (a <= 0.004) continue
        const lands = on !== undefined && come === 'land', fades = on !== undefined && come === 'fade'
        out.push({
            thing, id, a, u: on === undefined || come !== 'grow' ? 1 : go(t, on, thing.kind === 'bars' ? 1.86 : 0.5),
            dy: lands ? fall(90, snap(t, on, { life: 0.5, over: 0.08 })) : fades ? -14 * (1 - go(t, on, 0.4)) : 0,
        })
    }
    return out.map((one, i) => [one, i] as const).sort(([a, i], [b, j]) => (a.thing.layer ?? 0) - (b.thing.layer ?? 0) || i - j).map(([one]) => one)
}

/** How high a thing is on its way down. The spring goes past its end, and the table is there. */
const fall = (high: number, come: number): number => high * Math.max(0, 1 - come)
/** How much of the picture the front of a body takes that is so high, in units. */
const frontOf = (high: number): number => high * C * PX
interface WordsAt { x: number; y: number; size: number; weight?: Weight; ink?: TableInk; align?: 'left' | 'center' | 'right'; a?: number; raised?: boolean; stand?: boolean; over?: boolean; means?: boolean; live?: boolean; color?: string; room?: readonly [number,
    number] }
interface End { x: number; y: number; foot?: number | undefined }

/** The atoms of a list of things, and the box of each thing and of its parts. */
export class Layout {
    readonly atoms: TableAtom[] = []
    readonly boxes = new Map<string, Box>()
    private readonly dark: number

    constructor(list: readonly Shown[], private readonly t: number, private readonly maker: Maker) {
        this.dark = maker.light(t).dark
        for (const one of list) {
            const from = this.atoms.length
            ;(this[one.thing.kind] as (one: Shown, thing: TableThing, x: number, y: number) => void)(one, one.thing, one.thing.x ?? 0, one.thing.y ?? 0)
            this.stands(one, from)
        }
    }

    /** What stands is over a line of the table: a wall, bars, and the levels of a tower. What points at it goes to it there. */
    private stands({ thing, id, dy }: Shown, from: number): void {
        const own = this.atoms.slice(from), b = this.boxes.get(id)
        if (thing.stand && thing.kind !== 'label' && b) for (const atom of own) { atom.foot = b.y + b.h / 2 + (thing.lift ?? 0) + dy; atom.pose = 'stand'; if (atom.atom === 'words') atom.raised = 0 }
        if (thing.kind === 'bracket') return
        const feet = own.flatMap(({ foot, pose }) => (pose && foot !== undefined ? [foot] : []))
        if (feet.length > 0) for (const [key, box] of this.boxes) if (key === id || key.startsWith(`${id}.`)) box.foot = Math.max(...feet)
    }

    // ── What a kind is made of ──

    /** What is under a place: the table, or the last body there. */
    private under(x: number, y: number): 'table' | 'body' | 'dark' {
        let last: 'table' | 'body' | 'dark' = 'table'
        for (const one of this.atoms) if (one.atom === 'slab' && one.floor && Math.abs(x - one.x) < one.w / 2 && Math.abs(y - one.y) < one.h / 2) last = one.skin === 'body' || one.skin === 'paper' ? 'body' : 'dark'
        return last
    }
    private ink(ink: TableInk, where: 'table' | 'body' | 'dark'): string {
        const { look } = this.maker, role = ink as keyof TableInks
        if (look.ink.pale[role] === undefined) return ink
        return where === 'body' ? look.ink.body[role] : where === 'dark' ? look.ink.dark[role] : blend(look.ink.pale[role], look.ink.dark[role], this.dark)
    }
    private box(id: string, x: number, y: number, w: number, h: number): void {
        const b = this.boxes.get(id)
        this.boxes.set(id, b ? around([b, { x, y, w, h }]) : { x, y, w, h })
    }
    private slab(one: Shown, part: string, o: Partial<Slab> & { x: number; y: number; w: number; h: number; front: number }): Slab {
        const made: Slab = {
            atom: 'slab', id: `${one.id}${part}`, of: one.id, kind: one.thing.kind, a: one.a, slope: false, round: 12, skin: 'body', lit: 0, lift: (one.thing.lift ?? 0) + one.dy,
            joinLeft: 0, joinRight: 0, prints: [], painted: 0, split: 0, pit: 0, warm: 0, floor: false, flat: false, dim: 0, ...o,
        }
        this.atoms.push(made)
        this.box(one.id, made.x, made.y - made.lift, made.w, made.h)
        return made
    }
    private print(text: string, size: number, weight: Weight, ink: string, o: Partial<Print> = {}): Print { return { text: text.trim(), size, weight, dx: 0, dy: 0, ink, on: 'face', a: 1, ...o } }
    /** Words on the table, or on what is there. */
    private words(one: Shown, part: string, given: string, { weight = 600, ink = 'plain', stand = false, over = false, ...o }: WordsAt): Words | null {
        const text = given.trim()
        if (text === '') return null
        const w = this.maker.type.wide(text, o.size, weight), x = o.align === 'left' ? o.x + w / 2 : o.align === 'right' ? o.x - w / 2 : o.x, y = o.y - one.dy
        const made: Words = {
            atom: 'words', id: `${one.id}${part}`, of: one.id, kind: one.thing.kind, a: one.a * (o.a ?? 1), text, size: o.size, weight, x, y, w,
                ink: o.color ?? this.ink(ink, over ? 'table' : this.under(x, y)), base: ink,
            raised: o.raised ? 0.00085 * o.size * clamp((o.size - 60) / 30) : 0, stand, over, lift: one.thing.lift ?? 0, ...(o.means ? { means: true } : {}),
                ...(o.live ? { live: true } : {}), ...(o.room ? { room: o.room } : {}),
        }
        if (made.a > 0.004) { this.atoms.push(made); this.box(one.id, x, y, w, o.size * 0.95) }
        return made
    }
    private line(one: Shown, part: string, from: End, to: End, width: number, ink: string, a = 1, drawn: readonly [number, number] = [0, 1]): void {
        if (a <= 0.004 || drawn[1] <= drawn[0]) return
        const standing = from.foot !== undefined || to.foot !== undefined
        this.atoms.push({ atom: 'line', id: `${one.id}${part}`, of: one.id, kind: one.thing.kind, a: one.a * a, x: from.x, y: from.y, tx: to.x, ty: to.y, width, ink,
            ...(standing ? { feet: [from.foot, to.foot] as const } : {}), ...(drawn[0] > 0 || drawn[1] < 1 ? { part: drawn } : {}) })
        this.box(one.id, (from.x + to.x) / 2, (from.y + to.y) / 2, Math.abs(to.x - from.x) + width, Math.abs(to.y - from.y) + width)
    }
    private spot(name: TableSpot, who: string): Box {
        if (typeof name !== 'string') return { x: name[0], y: name[1], w: 0, h: 0 }
        const found = this.boxes.get(name)
        if (!found) throw new Error(`tabletop: ${who} goes to ${said(name)}, and no such thing is there at ${this.t.toFixed(2)} s. The things are ${[...this.boxes.keys()].slice(0, 12).join(', ')}. A thing that others go to comes before them in the list, and is there as long as they are`)
        return found
    }
    /** Both ends of a line. A bare place beside a thing that stands is in its plane. */
    private ends(from: TableSpot, to: TableSpot, who: string): [Box, Box] {
        const a = this.spot(from, who), b = this.spot(to, who),
            beside = (one: Box, other: Box, name: TableSpot): Box => (typeof name !== 'string' && other.foot !== undefined && one.y < other.foot ? { ...one, foot: other.foot } : one)
        return [beside(a, b, from), beside(b, a, to)]
    }
    /** The point on the edge of a box that looks to a place, and a little before it. */
    private edgeOf(b: Box, x: number, y: number, room: number): End {
        const dx = x - b.x, dy = y - b.y, l = Math.hypot(dx, dy) || 1
        if (b.w === 0) return { x: b.x + dx / l * room, y: b.y + dy / l * room, foot: b.foot }
        if (b.side && Math.abs(dx) > b.w / 2 + room) return { x: b.x + Math.sign(dx) * (b.w / 2 + room), y: b.y + Math.max(-b.h / 4, Math.min(b.h / 4, dy)), foot: b.foot }
        const k = Math.min((b.w / 2 + room) / Math.max(Math.abs(dx), 1e-6), (b.h / 2 + room) / Math.max(Math.abs(dy), 1e-6), 1)
        return { x: b.x + dx * k, y: b.y + dy * k, foot: b.foot }
    }
    /** How high a thing is at its far edge, or at its near one, in pixels of the picture. */
    private topOf(name: TableSpot, near: boolean): number {
        const body = typeof name === 'string' ? this.atoms.find((atom): atom is Slab => atom.atom === 'slab' && (atom.of === name || atom.id === name)) : undefined
        if (!body) return 14
        return near ? 8 : body.slope ? body.front + 0.35 * (body.h - body.front) * 0.62 / (0.783 + 0.35 * 0.62) : body.front
    }

    // ── The kinds ──

    private block(one: Shown, thing: Thing<'block'>, x: number, y: number): void {
        const { look, type } = this.maker, { w, h, edge, size } = blockSize(type, thing), painted = thing.num === undefined ? 0 : clamp(thing.painted ?? 1),
            prints: Print[] = [], dot = thing.dot ? size * 0.3 : 0, at = thing.textAt ?? 0, text = thing.text?.trim() ?? ''
        if (text) prints.push(this.print(text, size, 700, this.ink(thing.ink ?? 'word', 'body'), { dx: at + dot / 2, relief: true }))
        if (thing.num !== undefined && painted > 0.02) prints.push(this.print(thing.num, edge * NUM, 600, look.paint.ink, { on: 'edge', a: painted }))
        this.slab(one, '', {
            x, y, w, h, front: edge, slope: true, round: Math.min(0.16 * size, 18) + 2, lit: clamp(thing.lit ?? 0), joinLeft: clamp(thing.joinLeft ?? 0),
                joinRight: clamp(thing.joinRight ?? 0), painted, prints,
            ...(thing.dot ? { dot: [text ? -(type.wide(text, size) + dot) / 2 + size * 0.07 + at : 0, size * 0.1] as const } : {}), ...(thing.color ? { color: thing.color } : {}),
        })
    }

    private plate(one: Shown, thing: Thing<'plate'>, x: number, y: number): void {
        const { look, type } = this.maker, { w, h, size } = plateSize(type, thing)
        this.slab(one, '', { x, y, w, h, front: frontOf(0.16), round: Math.min(16, h * 0.2), skin: 'paint', dim: clamp(thing.dim ?? 0), prints: [this.print(thing.text, size, 600, look.paint.ink)] })
    }

    private label(one: Shown, thing: Thing<'label'>, x: number, y: number): void {
        const { t, atoms, boxes } = this, { type } = this.maker, { id } = one, size = thing.size ?? 56, over = thing.over ?? false, stand = thing.stand ?? false, align = thing.align ?? 'center'
        const weight: Weight = thing.weight ?? (thing.means !== undefined || size >= 72 ? 700 : 600), rows = type.lines(thing.text, size, weight === 700 && stand ? 800 : weight, thing.width)
        const small = Math.max(48, size * 0.72), means = thing.means === undefined ? [] : type.lines(thing.means, small, 600, thing.width ?? 840)
        const pitch = size * 1.16, high = pitch * (rows.length - 1), top = y - (high + (means.length ? size * 0.72 + small * 0.55 + small * 1.2 * (means.length - 1) : 0)) / 2, from = atoms.length
        rows.forEach((text, i) => this.words(one, i === 0 ? '' : `.${i}`, text,
            { x, y: top + i * pitch, size, weight: stand ? 800 : weight, ink: thing.ink ?? (thing.means !== undefined ? 'word' : 'plain'), align,
                raised: (weight === 700 && size >= 72 || thing.means !== undefined) && !over, stand, over, a: 1 - 0.35 * clamp(thing.strike ?? 0) }))
        means.forEach((text, i) => this.words(one, `.means${i}`, text, { x, y: top + high + size * 0.72 + small * 0.55 + i * small * 1.2, size: small, align, over, means: true }))
        const own = atoms.slice(from).filter((atom): atom is Words => atom.atom === 'words'), low = Math.max(...own.map((atom) => atom.y))
        for (const atom of own) if (low - atom.y > 1) atom.lines = low - atom.y
        const b = boxes.get(id)
        if (!b) return
        if ((thing.strike ?? 0) > 0.02) this.line(one, '.strike', { x: b.x - b.w / 2 - 10, y: top },
            { x: b.x - b.w / 2 - 10 + (b.w + 20) * clamp(thing.strike!), y: top }, 6, this.ink('plain', this.under(x, top)))
        if (thing.to === undefined) return
        const box = { ...boxes.get(id)! }, target = this.spot(thing.to, `the label ${said(thing.text)}`),
            end = this.edgeOf(target, box.x, box.y, target.w === 0 ? 0 : 10), start = this.edgeOf(box, end.x, end.y, 16)
        const g = thing.on === undefined ? 1 : go(t, thing.on + 0.1, 0.45), color = this.ink('quiet', this.under(start.x, start.y))
        this.line(one, '.to', start, end, 5, color, 1, [0, g])
        if (g > 0.9) this.line(one, '.dot', end, { ...end, x: end.x + 0.1 }, 15, color, (g - 0.9) * 10)
        boxes.set(id, box)
    }

    private heading(one: Shown, thing: Thing<'heading'>): void {
        const { look, place, type } = this.maker, size = thing.size ?? 76, x = thing.x ?? -872, y = thing.y ?? -352,
            before = thing.step === undefined ? 0 : size * 1.5, wide = type.wide(thing.text.trim(), size, 800) + before
        const at = thing.align === 'center' ? x - wide / 2 : thing.align === 'right' ? x - wide : x
        if (thing.step !== undefined) {
            const d = size * 1.12, dark = place.pale
            this.slab(one, '.disc',
                { x: at + d / 2, y, w: d, h: d, front: frontOf(0.12), round: d / 2, skin: dark ? 'model' : 'paint',
                    prints: [this.print(String(thing.step), size * 0.78, 700, dark ? look.model.ink : look.paint.ink)] })
        }
        this.words(one, '', thing.text, { x: at + before, y, size, weight: 800, ink: thing.ink ?? 'plain', align: 'left', raised: true })
    }

    private card(one: Shown, thing: Thing<'card'>, x: number, y: number): void {
        const { type } = this.maker, size = thing.size ?? 60, dark = thing.dark ?? false, { w, h } = thing, left = thing.align === 'left',
            rows = thing.text ? type.lines(thing.text, size, 600, w - size) : [], few = rows.length > 0 && rows.length <= 2
        const prints = few ? rows.map((text, i) => this.print(text, size, 600, this.ink(thing.ink ?? 'plain', dark ? 'dark' : 'body'),
            { dx: left ? -w / 2 + size * 0.55 + type.wide(text.trim(), size, 600) / 2 : 0, dy: (i - (rows.length - 1) / 2) * size * 1.18 })) : []
        const made = this.slab(one, '',
            { x, y, w, h, front: frontOf(0.12), round: thing.round ?? 26, skin: dark ? 'dark' : 'body', floor: !few, flat: !few, lit: clamp(thing.lit ?? 0), prints,
                ...(thing.color ? { color: thing.color } : {}) })
        if (few) return
        const middle = y - made.front / 2 - (rows.length - 1) * size * 0.59
        rows.forEach((text, i) => this.words(one, `.${i}`, text,
            { x: left ? x - w / 2 + size * 0.55 : x, y: middle + i * size * 1.18, size, align: thing.align ?? 'center', ink: thing.ink ?? 'plain', room: [x - w / 2, x + w / 2] }))
    }

    private bracket(one: Shown, thing: Thing<'bracket'>, x: number, y: number): void {
        const down = thing.down ?? false, gap = thing.gap ?? 26, d = down ? -1 : 1, size = thing.size ?? 64
        let bx = x, by = y, w = thing.w ?? 0, foot: number | undefined
        if (thing.of) {
            const all = thing.of.map((name) => this.spot(name, 'a bracket')), b = around(all)
            bx = b.x; w = b.w; by = down ? b.y + b.h / 2 + gap + 26 : b.y - b.h / 2 - gap - 26
            // Over things, it stands behind them, so that a low camera sees it over them.
            if (!down) foot = Math.min(...all.map((one_, i) => one_.foot ?? one_.y - one_.h / 2 + this.topOf(thing.of![i]!, false)))
        }
        const half = w / 2 * one.u, ink = this.ink(thing.ink ?? 'plain', this.under(bx, by)), l = { x: bx - half, y: by, foot }, r = { x: bx + half, y: by, foot }
        this.line(one, '', l, r, 8, ink)
        this.line(one, '.l', l, { ...l, y: by + d * 26 }, 8, ink)
        this.line(one, '.r', r, { ...r, y: by + d * 26 }, 8, ink)
        if (!thing.text) return
        const made = this.words(one, '.text', thing.text,
            { x: bx, y: by - d * size * 0.86, size, weight: 700, ink: thing.ink ?? 'plain', raised: size >= 80, a: thing.on === undefined ? 1 : go(this.t, thing.on + 0.15, 0.25) })
        if (made && foot !== undefined) { made.foot = foot; made.pose = 'stand'; made.raised = 0 }
    }

    private arrow(one: Shown, thing: Thing<'arrow'>): void {
        const [a, b] = this.ends(thing.from, thing.to, 'an arrow'), start = this.edgeOf(a, b.x, b.y, typeof thing.from === 'string' ? 14 : 0),
            end = this.edgeOf(b, a.x, a.y, typeof thing.to === 'string' ? 18 : 0)
        const width = thing.width ?? 8, g = one.u * clamp(thing.drawn ?? 1), ink = this.ink(thing.ink ?? 'plain', this.under(start.x, start.y)), long = Math.hypot(end.x - start.x, end.y - start.y)
        if (g <= 0.01) return
        if (thing.dash) { const n = Math.max(2, Math.round(long / 46)); for (let i = 0; i < n * g; i++) this.line(one, `.${i}`, start, end, width, ink, 1, [i / n, (i + 0.55) / n]) }
        else this.line(one, '', start, end, width, ink, 1, [0, g])
        if (!(thing.tip ?? true)) return
        // The tip is where the line is now. On its way it stands as its end does.
        const tip = { x: lerp(start.x, end.x, g), y: lerp(start.y, end.y, g),
            foot: g > 0.99 ? end.foot : start.foot === undefined && end.foot === undefined ? undefined : lerp(start.foot ?? start.y, end.foot ?? end.y, g) }
        const an = Math.atan2(end.y - start.y, end.x - start.x), q = Math.min(width * 2.6 + 8, long * 0.6)
        for (const [k, d] of [[0, 0.55], [1, -0.55]] as const) this.line(one, `.tip${k}`, { x: tip.x - Math.cos(an + d) * q, y: tip.y - Math.sin(an + d) * q, foot: tip.foot }, tip, width, ink)
    }

    private ring(one: Shown, thing: Thing<'ring'>, x: number, y: number): void {
        const { id } = one, of = thing.of, b: Box = of === undefined ? { x, y, w: thing.w!, h: thing.h! } : this.spot(of, 'a ring'),
            gap = of === undefined ? 0 : (thing.gap ?? 12) * 2, w = (thing.w ?? b.w) + gap, h = (thing.h ?? b.h) + gap
        this.atoms.push({ atom: 'ring', id, of: id, kind: 'ring', a: one.a, x: b.x, y: b.y, w, h, round: Math.min(thing.round ?? 28, w / 2, h / 2),
            width: thing.width ?? 7, ink: this.ink(thing.ink ?? 'plain', this.under(b.x, b.y - h / 2)), drawn: one.u, ...(b.foot === undefined ? {} : { foot: b.foot }) })
        this.box(id, b.x, b.y, w, h)
    }

    private mark(one: Shown, thing: Thing<'mark'>, x: number, y: number): void {
        const q = thing.size ?? 90, ink = this.ink(thing.ink ?? (thing.of === 'check' ? 'accent' : thing.of === 'cross' ? 'word' : 'plain'), this.under(x, y))
        const drawn = (part: string, ...points: [number, number][]) => points.slice(1).forEach(([px, py], i) => {
            const [ox, oy] = points[i]!, g = clamp(one.u * (points.length - 1) - i)
            if (g > 0.01) this.line(one, `${part}${i}`, { x: x + ox * q, y: y + oy * q }, { x: x + lerp(ox, px, g) * q, y: y + lerp(oy, py, g) * q }, q * 0.16, ink)
        })
        if (thing.of === 'check') drawn('', [-0.4, 0.02], [-0.1, 0.34], [0.46, -0.36])
        else if (thing.of === 'cross') { drawn('', [-0.34, -0.34], [0.34, 0.34]); drawn('b', [0.34, -0.34], [-0.34, 0.34]) }
        else if (thing.of === 'plus') { drawn('', [-0.36, 0], [0.36, 0]); drawn('b', [0, -0.36], [0, 0.36]) }
        else { drawn('', [-0.36, -0.16], [0.36, -0.16]); drawn('b', [-0.36, 0.16], [0.36, 0.16]) }
    }

    private row(one: Shown, thing: Thing<'row'>, x: number, y: number): void {
        const w = thing.w ?? 760, size = thing.size ?? 60, kw = thing.keyWidth ?? this.keyWidth([thing.row], size)
        this.oneRow(one, '', thing.row, { x, y, w, h: thing.h ?? 92, size, kw, cols: this.columns([thing.row], size, w, kw), lit: clamp(thing.lit ?? 0), out: clamp(thing.out ?? 0) })
    }

    private table(one: Shown, thing: Thing<'table'>, x: number, y: number): void {
        const { t, boxes } = this, { id } = one, { rows } = thing, size = thing.size ?? 60, w = thing.w ?? 760, pitch = thing.pitch ?? 104,
            kw = thing.keyWidth ?? this.keyWidth(rows, size, thing.head?.[0]), cols = this.columns(rows, size, w, kw), n = rows.length, found = clamp(thing.found ?? 0)
        if (thing.find !== undefined && thing.find >= n) throw new Error(`tabletop: find of the table ${said(id)} is ${thing.find}, and it has ${n} rows. Give a whole number from 0 to ${n - 1}`)
        // The row that is found comes last, because it lies over the others.
        const order = rows.map((_, i) => i).sort((a, b) => (a === thing.find ? 1 : 0) - (b === thing.find ? 1 : 0) || a - b), on = thing.on
        for (const i of order) {
            const lands = on !== undefined && (thing.come ?? 'land') === 'land', come = lands ? snap(t, on + i * 0.07, { life: 0.45, over: 0.08 }) : 1,
                shown = on === undefined ? 1 : go(t, on + i * 0.07, 0.08), lit = i === thing.find ? found : 0
            if (shown <= 0.004) continue
            const made = this.oneRow({ ...one, a: one.a * shown, dy: fall(70, come) }, `.${i}`, rows[i]!,
                { x, y: y + (i - (n - 1) / 2) * pitch, w, h: pitch - 12, size, kw, cols, lit: Math.max(lit, thing.lit ? clamp(thing.lit(i)) : 0), out: lit })
            boxes.set(`${id}.${i}`, { x: made.x, y: made.y - made.lift, w: made.w, h: made.h, side: true })
        }
        thing.head?.forEach((text, i) => this.words(one, `.head${i}`, text,
            { x: x - w / 2 + (i === 0 ? kw / 2 : cols.at[i - 1]!), y: y - n / 2 * pitch - 40, size: Math.max(44, size * 0.8), ink: 'quiet',
                align: i > 0 && cols.align === 'left' ? 'left' : 'center' }))
    }

    private bars(one: Shown, thing: Thing<'bars'>, x: number, y: number): void {
        const { t, boxes } = this, { type } = this.maker, { values, way = 'up', unit = '' } = thing, n = values.length, w = thing.w ?? 720, h = thing.h ?? 420,
            most = thing.max ?? Math.max(...values.map(({ value }) => value), 1e-9), size = thing.size ?? 56, up = way === 'up', ink = thing.ink ?? 'share'
        const after = (value: number) => (String(Math.round(value * 1000) / 1000).split('.')[1] ?? '').length,
            digits = thing.digits ?? Math.min(3, Math.max(0, ...values.map(({ value }) => after(value))))
        const grown = (i: number): number => { const own = typeof thing.grown === 'function' ? thing.grown(i) : thing.grown; return own !== undefined ? clamp(own) : thing.on === undefined || thing.come === 'cut' ? 1 : go(t,
            thing.on + i * 0.14, 0.8) }
        const pitch = (up ? w : h) / n, thick = Math.min(pitch * 0.62, up ? 190 : 110), base = this.ink('quiet', this.under(x, y))
        this.line(one, '.base', up ? { x: x - w / 2, y } : { x, y: y - h / 2 }, up ? { x: x + w / 2, y } : { x, y: y + h / 2 }, 6, base)
        values.forEach((bar, i) => {
            const g = grown(i), value = bar.value * g, long = (up ? h : w) * value / most, text = bar.text ?? `${value.toFixed(digits)}${unit}`, at = (i + 0.5) * pitch,
                lit = clamp(bar.lit ?? 0), role = bar.ink ?? ink, live = g < 1 || bar.text !== undefined, a = clamp(g * 8)
            const skin: Partial<Slab> = role === 'share' ? { skin: 'share' } : role === 'number' ? { skin: 'paint' } : { skin: 'share', color: this.ink(role, 'body') },
                bx = x - w / 2 + at, by = y - h / 2 + at, part = { lit, round: 8, lift: 0, ...skin }
            if (up) {
                if (long > 3) this.slab(one, `.${i}`, { x: bx, y: y - 4 - long / 2, w: thick, h: long, front: Math.min(48, long * 0.5), pose: 'stand', foot: y - 4, ...part })
                this.words(one, `.name${i}`, bar.name, { x: bx, y: y + size * 0.86, size })
                const made = this.words(one, `.value${i}`, text, { x: bx, y: y - long - size * 0.72, size, weight: 700, ink: role, live, a })
                if (made) { made.pose = 'stand'; made.foot = y - 4; made.raised = 0 }
            } else {
                if (long > 3) this.slab(one, `.${i}`, { x: x + 4 + long / 2, y: by, w: long, h: thick, front: Math.min(frontOf(0.16), thick * 0.4), ...part })
                this.words(one, `.name${i}`, bar.name, { x: x - 22, y: by, size, align: 'right' })
                this.words(one, `.value${i}`, text, { x: x + long + 26, y: by, size, weight: 700, ink: role, align: 'left', live, a })
            }
            // What points at a bar points at it with its value.
            const value_ = up ? size * 1.15 : 34 + type.wide(text, size, 700)
            boxes.set(`${one.id}.${i}`, up ? { x: bx, y: y - 4 - (long + value_) / 2, w: thick, h: long + value_ } : { x: x + 4 + (long + value_) / 2, y: by, w: long + value_, h: thick })
        })
    }

    private model(one: Shown, thing: Thing<'model'>, x: number, y: number): void {
        const { look } = this.maker, w = thing.w ?? 900, h = thing.h ?? 280, high = thing.high ?? Math.min(0.8, 0.10 + h * 0.0026), [nx, ny] = thing.textAt ?? [0, 0]
        const made = this.slab(one, '',
            { x, y, w, h, front: frontOf(high), round: Math.min(26, h * 0.16), skin: 'model', floor: true, pit: clamp(thing.open ?? 0) * (high - 0.1), warm: clamp(thing.warm ?? 0) })
        thing.slots?.forEach((slot,
            i) => this.atoms.push({ atom: 'slot', id: `${one.id}.slot${i}`, of: one.id, kind: 'model', a: one.a, x: x + slot.x, y: y + slot.y - made.lift, w: slot.w, h: slot.h, round: 14 }))
        if (thing.text) this.words(one, '.text', thing.text,
            { x: x + nx, y: y + ny - made.front / 2 - made.lift + one.dy, size: thing.size ?? 72, weight: 700, color: look.model.ink, room: [x - w / 2, x + w / 2] })
    }

    private tiles(one: Shown, thing: Thing<'tiles'>, x: number, y: number): void {
        const { id } = one, { n, cols } = thing, pitch = thing.pitch ?? [46, 46], size = thing.size ?? [pitch[0] * 0.8, pitch[1] * 0.8], rows = Math.ceil(n / cols), up = one.dy + (thing.lift ?? 0)
        const tones = Array.from({ length: n }, (_, i) => {
            const tone = thing.tone(i), k = TONES.indexOf(tone)
            if (k < 0) throw new Error(`tabletop: tone of tile ${i} is ${said(tone)}. Give ${TONES.map((name) => `'${name}'`).join(', ')}`)
            return k
        })
        this.atoms.push({ atom: 'tiles', id, of: id, kind: 'tiles', a: one.a, x, y, n, cols, pitch, size, front: frontOf(Math.min(0.2, size[1] / PX * 0.5)), tones,
            drops: tones.map((_, i) => (thing.drop?.(i) ?? 0) + up) })
        this.box(id, x, y, (cols - 1) * pitch[0] + size[0], (rows - 1) * pitch[1] + size[1])
    }

    private socket(one: Shown, thing: Thing<'socket'>, x: number, y: number): void {
        const { look, place } = this.maker, w = thing.w ?? 120, h = thing.h ?? w * 1.12, pale = place.pale && this.under(x, y) === 'table' && this.dark < 0.5
        this.slab(one, '', {
            x, y, w, h, front: frontOf(0.1), round: Math.min(w, h) * 0.18, skin: 'dark', pit: 0.085,
                color: pale ? blend(place.ground.color, look.body.color, 0.35) : blend(look.model.color, '#000000', 0.55), lit: clamp(thing.lit ?? 0),
                lift: one.thing.lift ?? 0,
            prints: thing.text ? [this.print(thing.text, thing.size ?? Math.min(h * 0.62, 90), 700, this.ink(thing.ink ?? 'quiet', pale ? 'body' : 'dark'))] : [],
        })
    }

    private vector(one: Shown, thing: Thing<'vector'>, x: number, y: number): void {
        const { id } = one, { values, way = 'right', digits } = thing, n = values.length, cols = thing.cols ?? (way === 'right' ? n : 1), lines = Math.ceil(n / cols),
            w = thing.w ?? Math.min(1500, cols * (digits === undefined ? 64 : 150)), h = thing.h ?? lines * (digits === undefined ? 64 : 88)
        const pitch = [w / cols, h / lines] as const, gap = Math.min(8, Math.min(...pitch) * 0.12), size = [pitch[0] - gap, pitch[1] - gap] as const,
            known = values.map((v) => v ?? 0), most = thing.max ?? Math.max(...known.map(Math.abs), 1e-9)
        const filled = (i: number): number => (typeof thing.filled === 'function' ? thing.filled(i) : thing.filled ?? 1),
            cell = (i: number) => [x + (i % cols - (cols - 1) / 2) * pitch[0], y + (Math.floor(i / cols) - (lines - 1) / 2) * pitch[1]] as const
        const shares = known.map((v, i) => Math.max(-1, Math.min(1, v / most)) * clamp(filled(i))), lift = (thing.lift ?? 0) + one.dy, front = frontOf(0.1)
        this.atoms.push({ atom: 'cells', id, of: id, kind: 'vector', a: one.a, x, y, n, cols, pitch, size, front, values: shares, lift, printed: digits !== undefined })
        this.box(id, x, y - lift, w - gap, h - gap)
        if (digits !== undefined) values.forEach((v, i) => {
            if (v === null) return
            const [cx, cy] = cell(i)
            this.words(one, `.${i}`, v.toFixed(digits).replace('-', '−'),
                { x: cx, y: cy - front / 2 - (thing.lift ?? 0), size: thing.size ?? Math.min(54, size[1] * 0.66), weight: 700, color: '#ffffff', live: true,
                    a: clamp(filled(i) * 2 - 1), room: [cx - pitch[0] / 2, cx + pitch[0] / 2] })
        })
        if (n <= 256) for (let i = 0; i < n; i++) { const [cx, cy] = cell(i); this.boxes.set(`${id}.${i}`, { x: cx, y: cy - lift, w: size[0], h: size[1] }) }
    }

    private beam(one: Shown, thing: Thing<'beam'>): void {
        const { look } = this.maker, { id } = one, [a, b] = this.ends(thing.from, thing.to, 'a beam'), width = (thing.width ?? 44) * clamp(thing.value ?? 1), g = one.u * clamp(thing.drawn ?? 1)
        if (width < 0.5 || g < 0.01) return
        // Between two things of one row the beam goes out of their upper sides, and bends up.
        const level = Math.abs(a.y - b.y) < Math.max(a.h, b.h, 40) * 0.5, bend = thing.bend ?? (level ? Math.min(220, 40 + Math.abs(a.x - b.x) * 0.2) : 0)
        const s = level ? { x: a.x, y: a.y - a.h / 2 } : this.edgeOf(a, b.x, b.y, 0), e = level ? { x: b.x, y: b.y - b.h / 2 } : this.edgeOf(b, a.x, a.y, 0),
            m = { x: (s.x + e.x) / 2, y: (s.y + e.y) / 2 - 2 * bend }
        // A beam that grows is the first part of its curve.
        const c = { x: lerp(s.x, m.x, g), y: lerp(s.y, m.y, g) }, q = { x: lerp(c.x, lerp(m.x, e.x, g), g), y: lerp(c.y, lerp(m.y, e.y, g), g) },
            standing = a.foot !== undefined || b.foot !== undefined
        this.atoms.push({
            atom: 'beam', id, of: id, kind: 'beam', a: one.a, x: s.x, y: s.y, mx: c.x, my: c.y, tx: q.x, ty: q.y, width, ink: thing.ink === undefined ? look.share.color : this.ink(thing.ink, 'dark'),
            rises: [2 * bend * g, 4 * bend * g * (1 - g)], high: [this.topOf(thing.from, s.y > a.y), this.topOf(thing.to, e.y > b.y)],
                ...(standing ? { feet: [a.foot, g > 0.99 ? b.foot : lerp(a.foot ?? s.y, b.foot ?? e.y, g)] as const } : {}),
        })
        this.box(id, (s.x + e.x) / 2, (s.y + e.y) / 2 - bend / 2, Math.abs(e.x - s.x) + width, Math.abs(e.y - s.y) + bend + width)
    }

    private layer(one: Shown, thing: Thing<'layer'>, x: number, y: number): void {
        const { look } = this.maker, w = thing.w ?? 900, h = thing.h ?? 120, size = thing.size ?? 60
        const made = this.slab(one, '', { x, y, w, h, front: frontOf(0.22), round: 18, skin: 'model', floor: true, lit: clamp(thing.lit ?? 0), warm: clamp(thing.warm ?? 0) })
        if (thing.text) this.words(one, '.text', thing.text,
            { x: thing.align === 'left' ? x - w / 2 + size * 0.6 : x, y: y - made.front / 2 - (thing.lift ?? 0), size, weight: 700, color: look.model.ink,
                align: thing.align ?? 'center', room: [x - w / 2, x + w / 2] })
    }

    private store(one: Shown, thing: Thing<'store'>, x: number, y: number): void {
        const { id } = one, { w, h } = thing, size = thing.size ?? 56
        this.atoms.push({ atom: 'glass', id, of: id, kind: 'store', a: one.a, x, y, w, h, high: thing.high ?? Math.max(60, h - 44), lit: clamp(thing.lit ?? 0) })
        if (thing.text) this.words(one, '.text', thing.text, { x: x - w / 2, y: y - h / 2 - size * 0.72, size, weight: 700, align: 'left' })
        this.boxes.set(id, { x, y, w, h })
    }

    private counter(one: Shown, thing: Thing<'counter'>, x: number, y: number): void {
        const { look, type } = this.maker, size = thing.size ?? 110,
            [left, after] = Math.abs(thing.value).toFixed(thing.digits ?? 0).split('.') as [string, string | undefined], unit = thing.unit?.trim() ?? '', h = size * 1.5,
            below = Math.max(48, size * 0.46)
        const text = `${thing.value < 0 ? '−' : ''}${left.padStart(thing.places ?? 0, '0').replace(/\B(?=(\d{3})+$)/g, ',')}${after === undefined ? '' : `.${after}`}`
        const digit = type.wide('0', size, 700) * 1.36, small = type.wide(',', size, 700) * 1.5, widths = [...text].map((c) => (/\d/.test(c) ? digit : c === '−' ? digit * 0.8 : small)), all = widths.reduce((sum, v) => sum + v, 0), uw = unit ? type.wide(unit, size * 0.6, 700) + size * 0.3 : 0
        let at = x - (all + uw) / 2
        ;[...text].forEach((c, i) => {
            const w = widths[i]!, k = text.length - i
            if (/\d/.test(c)) this.slab(one, `.d${k}`, { x: at + w / 2, y, w: w - 6, h, front: frontOf(0.14), round: 10, skin: 'dark', prints: [this.print(c, size, 700, look.model.ink)] })
            else this.words(one, `.s${k}`, c, { x: at + w / 2, y: y + (c === '−' ? 0 : size * 0.02), size, weight: 700 })
            at += w
        })
        if (unit) this.words(one, '.unit', unit, { x: at + size * 0.3, y: y + size * 0.1, size: size * 0.6, weight: 700, align: 'left', live: true })
        if (thing.text) this.words(one, '.text', thing.text, { x, y: y + h / 2 + below * 0.86, size: below })
    }

    private paper(one: Shown, thing: Thing<'paper'>, x: number, y: number): void {
        const { look, type } = this.maker, { w, h } = thing, size = thing.size ?? 54, up = thing.lift ?? 0, centered = thing.align === 'center'
        const made = this.slab(one, '', { x, y, w, h, front: frontOf(0.03), round: 4, skin: 'paper', floor: true, lit: clamp(thing.lit ?? 0) })
        if (thing.text) {
            const rows = type.lines(thing.text, size, 600, w - size * 1.4), middle = y - made.front / 2 - up - (rows.length - 1) * size * 0.64
            rows.forEach((text, i) => this.words(one, `.${i}`, text,
                { x: centered ? x : x - w / 2 + size * 0.7, y: middle + i * size * 1.28, size, align: thing.align ?? 'left', ink: thing.ink ?? 'plain', room: [x - w / 2, x + w / 2] }))
        } else for (let i = 0, n = thing.lines ?? 0; i < n; i++) {
            const ly = y - h / 2 + h * (i + 1) / (n + 1) - up - one.dy, half = w * 0.38, end = i === n - 1 ? half * 0.1 : half * (0.82 + 0.18 * Math.sin(i * 12.9 + 4.1))
            this.line(one, `.l${i}`, { x: x - half, y: ly }, { x: x + end, y: ly }, Math.min(10, h / (n + 1) * 0.28), look.ink.body.quiet, 0.55)
        }
    }

    private tower(one: Shown, thing: Thing<'tower'>, x: number, y: number): void {
        const { look, type } = this.maker, { t } = this,
            levels = thing.levels.map((level) => (typeof level === 'string' ? { text: level, num: undefined, lit: 0, warm: 0, color: undefined } : level)),
            n = levels.length
        const high = thing.high ?? 92, gap = (thing.gap ?? 12) * (thing.spread ?? 1), deep = thing.deep ?? 130, w = thing.w ?? 760,
            size = thing.size ?? Math.min(58, high * 0.62), bottom = y + (n * high + (n - 1) * gap + deep) / 2, on = thing.on
        levels.forEach((level, i) => {
            const low = bottom - i * (high + gap), come = on === undefined || thing.come === 'cut' ? 1 : snap(t, on + i * 0.12, { life: 0.5, over: 0.08 }),
                shown = on === undefined ? 1 : go(t, on + i * 0.12, 0.08)
            if (shown <= 0.004) return
            const long = level.num === undefined ? 0 : type.wide(level.num, size * 0.9, 600), middle = thing.align === 'left' ? -w / 2 + size * 0.7 + type.wide(level.text.trim(), size, 700) / 2 : 0
            const prints = [this.print(level.text, size, 700, look.model.ink, { on: 'edge', dx: middle }),
                ...(level.num === undefined ? [] : [this.print(level.num, size * 0.9, 600, look.model.line, { on: 'edge', dx: w / 2 - size * 0.7 - long / 2 })])]
            this.slab({ ...one, a: one.a * shown, dy: 0 }, `.${i}`,
                { x, y: low - (high + deep) / 2, w, h: high + deep, front: high, round: 16, skin: 'model', lit: clamp(level.lit ?? 0), warm: clamp(level.warm ?? 0),
                    lift: (thing.lift ?? 0) + fall(120, come), pose: 'stack', foot: bottom, prints, ...(level.color ? { color: level.color } : {}) })
            this.boxes.set(`${one.id}.${i}`, { x, y: low - high / 2, w, h: high, side: true })
        })
    }

    private many(one: Shown, thing: Thing<'many'>, x: number, y: number): void {
        const { type } = this.maker, { id } = one, row = (thing.of ?? 'row') === 'row', size = thing.size ?? 60, w = thing.w ?? (row ? 760 : 276),
            h = thing.h ?? size * 1.55, pitch = thing.pitch ?? [w + 20, h + 14] as const, cols = thing.cols ?? 1
        const first = thing.first ?? 0, last = thing.last ?? (thing.rows === undefined ? 1e6 : thing.rows - 1), at = thing.at ?? 0
        const other = this.atoms.find((atom) => atom.atom === 'many')
        if (other) throw new Error(`tabletop: two things are many at ${this.t.toFixed(2)} s, ${said(other.of)} and ${said(id)}, and a picture has room for one. Show one of them, or give it more columns: cols: 2`)
        const what = (cell: number): { key: string; text: string } => {
            const given = thing.cell(cell), [key, text = ''] = typeof given === 'string' ? [given] : Array.isArray(given) ? given : [undefined]
            if (typeof key !== 'string' || typeof text !== 'string') throw new Error(`tabletop: cell ${cell} of ${said(id)} is ${said(given)}. Give a key, or a key and a text: cell: (row) => [String(row), words[row]]`)
            return { key: key.trim(), text: text.trim() }
        }
        const kw = thing.keyWidth ?? (row ? this.keyWidth([first, last < 1e6 ? last : first + 99, thing.find ?? first].map((r) => [what(r * cols).key]), size) : w)
        const cell = (i: number): ManyCell => { const { key, text } = what(i); return { key, text, tx: -w / 2 + kw + size * 0.5 + type.wide(text, size, 700) / 2 } }
        this.atoms.push({ atom: 'many', id, of: id, kind: 'many', a: one.a, x, y, w, h, row, cols, pitch, size, front: frontOf(0.18), keyWidth: kw, at, first, last,
            cell, find: thing.find ?? -1e7, found: clamp(thing.found ?? 0) })
        this.box(id, x, y, w + pitch[0] * (cols - 1), h)
    }

    private solid(one: Shown, thing: Thing<'solid'>, x: number, y: number): void {
        const { id } = one, known = this.maker.solids[thing.of]
        if (!known) throw new Error(`tabletop: there is no solid ${said(thing.of)}. Give it in solids: { ${thing.of}: { size: [240, 300], part: (at) => castBell({ at }) } }`)
        const unit = thing.unit ?? known.unit, w = known.size[0] * unit / known.unit, h = known.size[1] * unit / known.unit, lift = (thing.lift ?? 0) + one.dy
        this.atoms.push({ atom: 'solid', id, of: id, kind: 'solid', a: one.a, name: thing.of, x, y, w, h, unit, turn: thing.turn ?? 0, lift })
        this.box(id, x, y - lift, w, h)
    }

    // ── Rows ──

    private keyWidth(rows: readonly (readonly (string | null)[])[], size: number, head?: string): number {
        const { type } = this.maker, keys = rows.map(([key]) => type.wide((key ?? '').trim(), size * 0.9, 600))
        return Math.max(...keys, head ? type.wide(head, Math.max(44, size * 0.8), 600) - 20 : 0) + size * 0.95
    }
    private columns(rows: readonly (readonly (string | null)[])[], size: number, w: number, kw: number): { at: number[]; align: 'left' | 'center' } {
        const n = Math.max(...rows.map(({ length }) => length)) - 1
        return n === 1 ? { at: [kw + size * 0.5], align: 'left' } : { at: Array.from({ length: n }, (_, i) => kw + (w - kw) * (i + 0.5) / n), align: 'center' }
    }
    private oneRow(one: Shown, part: string, cells: readonly (string | null)[],
        { x, y, w, h, size, kw, cols, lit,
            out }: { x: number; y: number; w: number; h: number; size: number; kw: number; cols: { at: number[]; align: 'left' | 'center' }; lit: number; out: number }): Slab {
        const { look, type } = this.maker, half = w / 2, left = cols.align === 'left', prints = [this.print(cells[0] ?? '', size * 0.9, 600, look.paint.ink, { dx: -half + kw / 2, room: kw / 2 })]
        cells.slice(1).forEach((given, i) => {
            const text = given?.trim() ?? ''
            if (text === '') return
            const at = -half + cols.at[i]!, wide = type.wide(text, size, 700), words = left && /\p{L}/u.test(text)
            prints.push(this.print(text, size, left ? 700 : 600, this.ink(words ? 'word' : 'plain', 'body'),
                { dx: left ? at + wide / 2 : at, room: left ? (w - cols.at[0]!) - wide / 2 : (w - kw) / cols.at.length / 2 }))
        })
        return this.slab(one, part, { x: x - out * 70, y, w, h, front: frontOf(0.18), round: 11, lit, lift: (one.thing.lift ?? 0) + one.dy + out * 26, split: kw, painted: 0.72 + 0.28 * lit, prints })
    }
}
