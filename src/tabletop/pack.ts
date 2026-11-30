/**
 * The state of a table as solids for the GPU. A place of the state, in stage pixels, goes back through the camera to the table, so
 * the layout of the flat view is the layout of the solid one. Units: 100 stage pixels. x to the right, y away from us, z up.
 */
import { steepness, tallAt, tiltAt } from './camera'
import { linear, type FullLight, type TableLook, type TableVec } from './looks'
import { clamp01 } from './measure'
import { C, FAR, highAt, onTable, PX, S } from './project'
import { PLACE, type Print, type Slab, type State, type TableAtom } from './state'
import type { Weight } from './measure'

const U = 1 / PX
/** The slope of the face of a block. */
export const SLOPE = 0.35
/** The numbers of the GLSL. A kind under 10 is a body, from 10 on a solid of letters, and from 20 on it is print. */
export const KIND = { block: 0, plate: 1, model: 2, sheet: 3, socket: 4, row: 5, slot: 6, share: 7, paper: 8, raised: 10, letters: 11, tiles: 12, cells: 13, words: 20, line: 21, ring: 22 } as const
export const MOST = 512, TEXELS = 11, GRID_W = 112, GRID_H = 84, HERE = 15, MARGIN = 0.6, X0 = -11.2, Y0 = -8.4, CELL = 0.2, TONE_SIDE = 256, MOST_BEAMS = 48, MOST_GLASS = 8

/** The words of a table on its sheets, one sheet for each weight. */
export interface WordSheets { index(word: string, weight: Weight): number; readonly lists: Readonly<Record<Weight, readonly string[]>> }
const OFFSET = { 700: 0, 600: 256, 800: 512 } as const
export const WEIGHTS = [700, 600, 800] as const
/** The parts of a text that are on the sheet: the whole of it, or, where it counts, its digits and the rest. */
export const partsOf = (text: string, counts: boolean): string[] => (counts ? text.match(/[\d.,%+\-−×]|[^\d.,%+\-−×]+/g) ?? [text] : [text])

export class Sheets implements WordSheets {
    private readonly sets: Record<Weight, Map<string, number>> = { 700: new Map(), 600: new Map(), 800: new Map() }
    /** The atoms whose text counts, so that a sheet has no word for each of its values. */
    readonly counting = new Set<string>()
    private readonly says = new Map<string, Set<string>>()
    private closed = false
    get lists(): Record<Weight, string[]> { return { 700: [...this.sets[700].keys()], 600: [...this.sets[600].keys()], 800: [...this.sets[800].keys()] } }

    /** Look at a state, so that its words are on the sheets. */
    look(state: State): void {
        for (const atom of state.atoms) {
            if (atom.atom === 'words') this.says_(atom.id, atom.text, atom.weight)
            else if (atom.atom === 'many') for (const { key, text } of atom.cells) { this.says_(`${atom.id}/${key}`, key, 600); if (text) this.says_(`${atom.id}/${text}`, text, 700) }
            else if (atom.atom === 'slab') for (const [i, print] of atom.prints.entries()) this.says_(`${atom.id}/${print.on}${i}`, print.text, print.weight)
        }
    }
    private says_(id: string, text: string, weight: Weight): void {
        const key = `${weight}|${id}`
        let set = this.says.get(key)
        if (!set) this.says.set(key, set = new Set())
        set.add(text)
    }
    /** All words are known. A text with more than four values that has digits counts. */
    close(): void {
        for (const [key, set] of this.says) {
            const bar = key.indexOf('|'), weight = Number(key.slice(0, bar)) as Weight, id = key.slice(bar + 1), counts = set.size > 4 && [...set].every((text) => /\d/.test(text))
            if (counts) { this.counting.add(id); for (const digit of '0123456789.,%+-−×') this.put(digit, weight) }
            for (const text of set) for (const part of partsOf(text, counts)) this.put(part.trim(), weight)
        }
        this.says.clear()
        for (const weight of WEIGHTS) if (this.sets[weight].size > 256) throw new Error(`tabletop: ${this.sets[weight].size} texts of weight ${weight} come in this part of the film, and a sheet has room for 256. Draw it in two tables, with from and to`)
        this.closed = true
    }
    private put(word: string, weight: Weight): void { const set = this.sets[weight]; if (word !== '' && !set.has(word)) set.set(word, set.size) }
    index(word: string, weight: Weight): number {
        if (word.trim() === '') return -1
        const i = this.sets[weight].get(word)
        if (i === undefined) { if (!this.closed) return -1; throw new Error(`tabletop: the text ${JSON.stringify(word)} comes at a time that is not between from and to of its table. Give from and to of all the time that it shows`) }
        return i + OFFSET[weight]
    }
}

interface Prim {
    /** The thing that it is of, what it says, and the atom that it is a part of. */
    of: string; text: string; atom: TableAtom; means: boolean
    key: string; kind: number; x: number; y: number; z: number; hw: number; D: number; HF: number; slope: number; round: number; a: number; lit: number; k: number
    word: number; ws: number; wx: number; wy: number; num: number; ns: number; nx: number; ny: number
    color: TableVec; extra: number; ink: TableVec; paint: number; jl: number; jr: number; split: number; pit: number; ink2: TableVec; soft: number; inset: number; /** 0 lies, and 1 stands. */ pose: number; vs: number; /** The second word is on the front. */ front: number; tilt: number
    v: [number, number, number]
    /** The box on the table, for the grid, and how high it goes. */
    box: [number, number, number, number]; top: number
}

export interface Packed { prims: Float32Array; tones: Float32Array; grid: Float32Array; info: Float32Array; beams: Float32Array; glass: Float32Array; field: Float32Array; cells: Float32Array; count: number }

const GREY: TableVec = [0.5, 0.5, 0.5]
/** Between the base line and the lowest point of a letter with a tail, as a part of the height of a capital. */
const TAIL = 0.3
/** The solids of a state. The list is in the order of the state. */
function primsOf(state: State, sheets: WordSheets & { counting: ReadonlySet<string> }, look: TableLook, cap: number, tones: number[]): Prim[] {
    const list: Prim[] = [], floors: { x0: number; x1: number; y0: number; y1: number; z: number; pit: number; inset: number }[] = [], { pan } = state, tilt = tiltOf(state), low_ = clamp01(tilt / 1.5), tallness = tallAt(steepness(state.pose))
    /** How high it is at a place of the picture. At the side of a body it goes up softly, so that what comes onto it does not jump. */
    const under = (x: number, y: number): number => { let z = 0; for (const f of floors) { const d = Math.min(x - f.x0, f.x1 - x, y - f.y0, f.y1 - y), u = clamp01((d + 16) / 32); if (u > 0) { const in_ = clamp01((d - f.inset + 12) / 24); z = z + (f.z - f.pit * in_ - z) * u * u * (3 - 2 * u) } } return z }
    const base = (atom: TableAtom, kind: number): Omit<Prim, 'x' | 'y' | 'z' | 'hw' | 'D' | 'HF' | 'box' | 'top'> => ({ of: atom.of, text: '', atom, means: false, key: atom.id, kind, slope: 0, round: 0, a: atom.a, lit: 0, k: 1, word: -1, ws: 1, wx: 0, wy: 0, num: -1, ns: 1, nx: 0, ny: 0, color: GREY, extra: 0, ink: GREY, paint: 0, jl: 0, jr: 0, split: 0, pit: 0, ink2: GREY, soft: 0, inset: 0.22, pose: 0, vs: S, front: 0, tilt: 0, v: [0, 0, 0] })
    /** The words of a print that are on the sheet, with their middles, in pixels from the middle of the text. */
    const pieces = (text: string, weight: Weight, size: number, id: string): { word: number; dx: number; w: number; text: string }[] => {
        const parts = partsOf(text, sheets.counting.has(id)), wide = (one: string) => wideOf(one, size, weight)
        if (parts.length === 1) return [{ word: sheets.index(text, weight), dx: 0, w: wide(text), text }]
        let at = -parts.reduce((sum, part) => sum + wide(part), 0) / 2
        return parts.flatMap((part) => { const w = wide(part), lead = w - wide(part.trimStart()), own = wide(part.trim()), dx = at + lead + own / 2; at += w; const word = sheets.index(part.trim(), weight); return word < 0 ? [] : [{ word, dx, w: own, text: part }] })
    }
    /** Print and letters on what is there, or on a wall. */
    const words = (id: string, atom: TableAtom, text: string, o: { x: number; y: number; size: number; weight: Weight; z: number; ink: string; a: number; raised?: number; stand?: boolean; tilts?: boolean; /** How far it is over the lowest line of its label, in pixels. */ over?: number }) => {
        const tail = /[gjpqy,;()]/.test(text)
        for (const piece of pieces(text, o.weight, o.size, id)) {
            if (piece.word < 0 && text.trim() === '') continue
            const size = o.size * cap * U, color = linear(o.ink), key = `${id}${piece.dx}`, X = (o.x + piece.dx) * U
            if (atom.foot !== undefined) {
                // On a wall, or over a bar: upright letters at their height over the foot.
                const y0 = onTable(0, -atom.foot * U, 0).y, z = highAt(-(o.y + o.size * cap / 2) * U, y0) * tallness, top = highAt(-(o.y - o.size * cap / 2) * U, y0) * tallness, k = (FAR + y0 * C - z * S) / FAR, hw = (piece.w * U / 2 + 0.06) * k, high = top - z, wall = atom.atom === 'slab' || atom.kind !== 'bars'
                list.push({ ...base(atom, KIND.letters), text: piece.text, key, a: o.a, x: X * k, y: y0 - (wall ? 0.012 : 0), z: z - TAIL * high, hw, D: wall ? 0.03 : 0.07, HF: high * (1 + 2 * TAIL) + 0.1, k, word: piece.word, ws: size * k, wy: TAIL * high, wx: high, color, tilt: Math.PI / 2, box: [X * k - hw, y0 - 0.12, X * k + hw, y0 + 0.12], top: z + high * 1.5 })
            } else if (o.stand || o.tilts && tilt > 0.02) {
                // Letters that rise from the table as the camera goes down, and look to it.
                const angle = o.stand ? Math.max(tilt, 1.4) : tilt, u = clamp01(angle / 1.3), base_ = o.over ?? 0, low = onTable(X, -(o.y + o.size * cap / 2 + base_) * U, o.z), mid = onTable(X, -o.y * U, o.z), long = size * mid.k * ((1 - u) / S + u * (o.stand ? 1 / C : 1)), up = (tail || base_ > 0 ? TAIL * long * u : 0) + base_ * U * mid.k * ((1 - u) / S + u), hw = (piece.w * U / 2 + 0.06) * mid.k, thick = Math.max(o.raised ?? 0, 0.02 + 0.05 * u * Math.min(1, o.size / 90)), c = Math.cos(angle), s = Math.sin(angle)
                list.push({ ...base(atom, KIND.letters), text: piece.text, key, a: o.a, x: mid.x, y: low.y, z: o.z, hw, D: thick, HF: long * (1 + TAIL) + up + 0.1, k: mid.k, word: piece.word, ws: size * mid.k, wx: long, wy: up, color, tilt: angle, box: [mid.x - hw, low.y - TAIL * long * c - 0.1, mid.x + hw, low.y + (long * 1.3 + up) * c + thick * s + 0.1], top: o.z + (long * 1.3 + up) * s + thick })
            } else {
                const p = onTable(X, -o.y * U, o.z), hw = (piece.w * U / 2 + 0.06) * p.k, raised = (o.raised ?? 0) > 0.006
                list.push({ ...base(atom, raised ? KIND.raised : KIND.words), text: piece.text, key, a: o.a, x: p.x, y: p.y, z: o.z, hw, D: 0, HF: raised ? o.raised! : 0, k: p.k, word: piece.word, ws: size, color, box: [p.x - hw, p.y - size * 1.1 * p.k, p.x + hw, p.y + size * 1.1 * p.k], top: o.z + (raised ? o.raised! : 0) })
            }
        }
    }
    const slab = (atom: Slab) => {
        const ax = atom.x - pan, stands = atom.pose === 'stand', stacks = atom.pose === 'stack', kind = atom.kind === 'block' ? KIND.block : atom.kind === 'heading' && atom.skin === 'model' ? KIND.sheet : atom.skin === 'model' ? KIND.model : atom.split > 0 ? KIND.row : atom.skin === 'paint' ? KIND.plate : atom.skin === 'share' ? KIND.share : atom.skin === 'paper' ? KIND.paper : atom.kind === 'socket' ? KIND.socket : KIND.sheet
        const v0 = -(atom.y + atom.h / 2) * U, v1 = -(atom.y - atom.h / 2) * U, own = atom.color ?? (atom.skin === 'body' ? look.body.color : atom.skin === 'paint' ? look.paint.color : atom.skin === 'share' ? look.share.color : atom.skin === 'paper' ? '#f6f1e4' : look.model.color), color = atom.skin === 'dark' && !atom.color ? linear(own).map((c) => c * 0.4) as unknown as TableVec : linear(own)
        let prim: Prim, z: number, lift: number
        if (stands) {
            // A wall: its face is from v0 up, its upper side over it, and it stands on the line of its foot.
            const y0 = onTable(0, -atom.foot! * U, 0).y, deep = Math.max(0.02, atom.front * U / S), zs = Math.max(0, highAt(v0, y0)) * tallness, high = Math.max(0.02, highAt(v1 - deep * S, y0) * tallness - zs), k = (FAR + y0 * C - (zs + high / 2) * S) / FAR, x = ax * U * k, hw = atom.w * U / 2 * k
            z = zs; lift = atom.lift * U / C * k
            prim = { ...base(atom, kind), x, y: y0 + deep, z: zs + lift, hw, D: high, HF: deep, round: atom.round * U, lit: atom.lit, k, color, extra: atom.dim, paint: atom.painted, split: atom.split > 0 ? (-atom.w / 2 + atom.split) * U : -99, pit: atom.pit, soft: atom.warm, inset: atom.kind === 'socket' ? 0.09 : 0.22, pose: Math.PI / 2, vs: C + (1 - C) * low_, box: [x - hw - 0.1, y0 - 0.02, x + hw + 0.1, y0 + deep + 0.02], top: zs + lift + high + 0.06 }
        } else {
            const foot = stacks ? onTable(0, -atom.foot! * U, 0).y : 0, z1 = stacks ? Math.max(0, highAt(v0, foot)) : under(ax, atom.y), z0 = stacks ? z1 * tallness : z1, at0 = stacks ? { y: foot } : onTable(0, v0, z0), HF = Math.max(0.012, (highAt(v0 + atom.front * U, at0.y) - z1) * (stacks ? tallness : 1)), slope = atom.slope ? SLOPE : 0
            // How deep it is, so that its back edge is where the state has it.
            let depth = onTable(0, v1, stacks ? z1 + (HF / tallness) : z0 + HF).y - at0.y
            for (let i = 0; i < 4 && slope > 0; i++) depth = onTable(0, v1, z0 + HF + slope * depth).y - at0.y
            const k = (FAR + (at0.y + depth / 2) * C - (z0 + HF) * S) / FAR, x = ax * U * k, hw = atom.w * U / 2 * k
            z = z0 + HF; lift = atom.lift * U / C * k
            prim = { ...base(atom, kind), x, y: at0.y, z: z0 + lift, hw, D: depth, HF, slope, round: atom.round * U, lit: atom.lit, k, color, extra: atom.dim, paint: atom.painted, jl: atom.joinLeft, jr: atom.joinRight, split: atom.dot ? atom.dot[0] * U : atom.split > 0 ? (-atom.w / 2 + atom.split) * U : -99, pit: atom.dot ? atom.dot[1] * U : atom.pit, soft: atom.warm, inset: atom.kind === 'socket' ? 0.09 : 0.22, box: [x - hw - 0.1, at0.y, x + hw + 0.1, at0.y + depth], top: z0 + lift + HF + slope * depth + 0.06 + (atom.kind === 'block' ? 0.16 : 0) }
            z += lift
            // A card, a plate and the disc of a step rise with the letters, as a sign that looks to a camera that is low.
            if (tilt > 0.02 && z0 < 0.01 && ['card', 'plate', 'heading'].includes(atom.kind) && !atom.floor_) {
                const u = clamp01(tilt / 1.3), long = depth * (1 - u + u * S), c_ = Math.cos(tilt), s_ = Math.sin(tilt)
                prim.D = long; prim.pose = tilt; prim.vs = S + (1 - S) * u
                prim.y += HF * s_
                prim.box = [x - hw - 0.1, prim.y - HF * s_ - 0.05, x + hw + 0.1, prim.y + long * c_ + 0.05]
                prim.top = z0 + lift + long * s_ + HF + 0.06
            }
        }
        list.push(prim)
        const faces = atom.prints.map((print, i) => ({ print, i })).filter(({ print }) => print.on === 'face'), edges = atom.prints.map((print, i) => ({ print, i })).filter(({ print }) => print.on === 'edge'), taken = new Set<number>()
        const set = (one: { print: Print; i: number } | undefined, as: 'word' | 'num'): void => {
            if (!one) return
            const { print, i } = one, got = pieces(print.text, print.weight, print.size, `${atom.id}/${print.on}${i}`)
            if (got.length !== 1) { if (got.length === 0) taken.add(i); return }
            if (as === 'word') { prim.word = got[0]!.word; prim.ws = print.size * cap * U; prim.wx = print.dx * U; prim.wy = -print.dy * U; prim.ink = linear(print.ink) }
            else { prim.num = got[0]!.word; prim.ns = print.size * cap * U; prim.nx = print.dx * U; prim.ny = -print.dy * U; prim.ink2 = linear(print.ink); prim.front = print.on === 'edge' ? 1 : 0 }
            taken.add(i)
        }
        // A slab has room for a word and for a second one. More of them, and what counts, is print on it.
        set(faces[0], 'word')
        set(edges.length > 0 && atom.kind !== 'tower' ? edges[0] : edges.length === 0 ? faces[1] : undefined, 'num')
        for (const { print, i } of [...faces, ...edges]) {
            if (taken.has(i) || atom.slope) continue
            if (print.on === 'edge') {
                // On the front of a level of a tower.
                const y = atom.y + atom.h / 2 - atom.front / 2 - atom.lift + print.dy
                words(`${atom.id}/${print.on}${i}`, { ...atom, foot: atom.foot! }, print.text, { x: ax + print.dx, y, size: print.size, weight: print.weight, z: 0, ink: print.ink, a: atom.a * print.a })
            } else words(`${atom.id}/${print.on}${i}`, atom, print.text, { x: ax + print.dx, y: atom.y + (stands ? atom.front / 2 : -atom.front / 2) - atom.lift + print.dy, size: print.size, weight: print.weight, z, ink: print.ink, a: atom.a * print.a })
        }
        if (atom.floor) floors.push({ x0: ax - atom.w / 2, x1: ax + atom.w / 2, y0: atom.y - atom.lift - atom.h / 2, y1: atom.y - atom.lift + atom.h / 2 - atom.front, z, pit: atom.pit, inset: 22 })
    }
    /** Where a sheet of small things is: its upper left corner, and a step in each direction. */
    const sheetOf = (atom: { x: number; y: number; n: number; cols: number; pitch: readonly [number, number]; size: readonly [number, number]; front: number; foot?: number }, lift: number) => {
        const rows = Math.ceil(atom.n / atom.cols), [pw, ph] = atom.pitch, [w, h] = atom.size, ax = atom.x - pan
        if (atom.foot !== undefined) {
            const y0 = onTable(0, -atom.foot * U, 0).y, high = atom.front * U / C, zTop = highAt(-(atom.y - rows * ph / 2) * U, y0) * tallness, zLow = highAt(-(atom.y + rows * ph / 2) * U, y0) * tallness, k = (FAR + y0 * C - (zTop + zLow) / 2 * S) / FAR, X = pw * U * k, Y = (zTop - zLow) / rows, x = ax * U * k - atom.cols * X / 2
            return { rows, X, Y, x, y: y0 + high, z: zTop + lift, high, k, wx: w * U / 2 * k, wy: h / ph * Y / 2, pose: Math.PI / 2, vs: C + (1 - C) * low_, box: [x, y0 - 0.05, x + atom.cols * X, y0 + high + 0.05] as [number, number, number, number], top: zTop + lift + 0.05, zs: 0 }
        }
        const zs = under(ax, atom.y), high = atom.front * U / C, p = onTable(ax * U, -(atom.y - atom.front / 2) * U, zs + high), X = pw * U * p.k, Y = ph * U * p.k / S, x = p.x - atom.cols * X / 2, y = p.y + rows * Y / 2
        return { rows, X, Y, x, y, z: zs + lift, high, k: p.k, wx: w * U / 2 * p.k, wy: (h - atom.front) * U / 2 * p.k / S, pose: 0, vs: S, box: [x, y - rows * Y, x + atom.cols * X, y] as [number, number, number, number], top: zs + lift + high + 0.05, zs }
    }
    for (const atom of state.atoms) {
        switch (atom.atom) {
            case 'slab': slab(atom); break
            case 'words': if (!atom.over) { const z = under(atom.x - pan, atom.y - atom.lift); words(atom.id, atom, atom.text, { x: atom.x - pan, y: atom.y - atom.lift, size: atom.size, weight: atom.weight, z, ink: atom.ink, a: atom.a, raised: atom.raised, stand: atom.stand, tilts: z < 0.01, over: atom.lines ?? 0 }) } break
            case 'line': {
                const z = Math.max(under((atom.x + atom.tx) / 2 - pan, (atom.y + atom.ty) / 2), under(atom.tx - pan, atom.ty)), p = onTable((atom.x - pan) * U, -atom.y * U, z), q = onTable((atom.tx - pan) * U, -atom.ty * U, z), w = atom.width * U / 2
                list.push({ ...base(atom, KIND.line), x: p.x, y: p.y, z, hw: q.x, D: q.y, HF: 0, round: w, k: (p.k + q.k) / 2, color: linear(atom.ink), box: [Math.min(p.x, q.x) - w, Math.min(p.y, q.y) - w / S, Math.max(p.x, q.x) + w, Math.max(p.y, q.y) + w / S], top: z })
                break
            }
            case 'ring': {
                if (atom.drawn < 0.02) break
                const z = under(atom.x - pan, atom.y), p = onTable((atom.x - pan) * U, -atom.y * U, z), hw = atom.w * U / 2, hh = atom.h * U / 2, w = atom.width * U / 2
                list.push({ ...base(atom, KIND.ring), x: p.x, y: p.y, z, hw, D: hh, HF: 0, round: atom.round * U, k: p.k, ws: w, wx: atom.drawn, color: linear(atom.ink), box: [p.x - (hw + w) * p.k, p.y - (hh + w) * p.k / S, p.x + (hw + w) * p.k, p.y + (hh + w) * p.k / S], top: z })
                break
            }
            case 'slot': {
                const z = under(atom.x - pan, atom.y), p = onTable((atom.x - pan) * U, -atom.y * U, z), hw = atom.w * U / 2 * p.k, D = atom.h * U * p.k / S
                list.push({ ...base(atom, KIND.slot), x: p.x, y: p.y - D / 2, z, hw, D, HF: 0.012, round: atom.round * U, k: p.k, color: linear(look.model.color), box: [p.x - hw, p.y - D / 2, p.x + hw, p.y + D / 2], top: z + 0.03 })
                break
            }
            case 'tiles': {
                const from = tones.length, at = sheetOf(atom, 0)
                let most = 0
                atom.tones.forEach((tone, i) => { const up = atom.drops[i]! * U / (at.pose ? 1 : C); most = Math.max(most, up); tones.push(tone, up) })
                list.push({ ...base(atom, KIND.tiles), x: at.x, y: at.y, z: at.z, hw: at.X, D: at.Y, HF: at.high, slope: most, round: Math.min(0.06, atom.size[1] * U * 0.2), k: at.k, wx: at.wx, wy: at.wy, nx: atom.cols, ny: at.rows, num: from, ns: atom.n, pose: at.pose, vs: at.vs, box: at.box, top: at.top + most })
                break
            }
            case 'cells': {
                const from = tones.length, lift = atom.lift * U / C, at = sheetOf(atom, lift)
                tones.push(...atom.values)
                list.push({ ...base(atom, KIND.cells), x: at.x, y: at.y, z: at.z, hw: at.X, D: at.Y, HF: at.high, round: Math.min(0.06, atom.size[1] * U * 0.2), k: at.k, wx: at.wx, wy: at.wy, nx: atom.cols, ny: at.rows, num: from, ns: atom.n, pose: at.pose, vs: at.vs, box: at.box, top: at.top })
                if (atom.foot === undefined) { const ax = atom.x - pan; floors.push({ x0: ax - atom.cols * atom.pitch[0] / 2 - 20, x1: ax + atom.cols * atom.pitch[0] / 2 + 20, y0: atom.y - atom.lift - at.rows * atom.pitch[1] / 2 - 20, y1: atom.y - atom.lift + at.rows * atom.pitch[1] / 2 + 20, z: at.zs + lift + at.high, pit: 0, inset: 0 }) }
                break
            }
            default: break
        }
    }
    return list
}

/** How far letters rise from the table for the camera of a state: from 0, where they lie, to what looks to a camera that is low. */
/** A text or a body in space, as the camera sees it: its corners. */
export interface Shape3D { of: string; atom: TableAtom; text: string; size: number; /** How much of a print is there. It defaults to that of its thing. */ a?: number; corners: [number, number, number][] }
/** The texts and the bodies of a state in space, for the guards. */
export function shapesOf(state: State, look: TableLook, cap: number, wide: typeof wideOf): Shape3D[] {
    wideOf = wide
    const known = { index: () => 0, lists: { 600: [], 700: [], 800: [] }, counting: new Set<string>() }, out: Shape3D[] = []
    for (const p of primsOf(state, known, look, cap, [])) {
        const c = Math.cos(p.pose), s = Math.sin(p.pose), box = (x0: number, x1: number, a: (u: number, v: number) => [number, number], us: readonly number[], vs: readonly number[]): [number, number, number][] => us.flatMap((u) => vs.flatMap((v) => { const [y, z] = a(u, v); return [[x0, y, z], [x1, y, z]] as [number, number, number][] }))
        if (p.kind === KIND.letters) { const ct = Math.cos(p.tilt), st = Math.sin(p.tilt); out.push({ of: p.of, atom: p.atom, text: p.text, size: p.wx, corners: box(p.x - p.hw + 0.06, p.x + p.hw - 0.06, (u) => [p.y + u * ct, p.z + u * st], [p.wy, p.wy + p.wx], [0]) }) }
        else if (p.kind === KIND.words || p.kind === KIND.raised) { const h = p.ws * p.k / S / 2; out.push({ of: p.of, atom: p.atom, text: p.text, size: p.ws, corners: box(p.x - p.hw + 0.06, p.x + p.hw - 0.06, (u) => [p.y + u, p.z + p.HF], [-h, h], [0]) }) }
        else if (p.kind < 10 && p.kind !== KIND.slot) {
            // L.y goes up the face, and L.z out of it.
            const at = (y: number, z: number): [number, number] => [p.y + y * c - z * s, p.z + y * s + z * c]
            out.push({ of: p.of, atom: p.atom, text: '', size: 0, corners: [...box(p.x - p.hw, p.x + p.hw, at, [0, p.D], [0]), ...box(p.x - p.hw, p.x + p.hw, (y) => at(y, p.HF + p.slope * y), [0, p.D], [0])] })
            const slab = p.atom
            if (slab.atom !== 'slab') continue
            const face = (print: Print, own: 'word' | 'num') => {
                const w = wide(print.text, print.size, print.weight) * U / 2 * p.k, h = print.size * cap * U / 2 * p.k, cx = p.x + print.dx * U * p.k, first = own === 'num' && print.on === 'edge'
                if (first) out.push({ of: p.of, atom: p.atom, text: print.text, size: print.size * cap * U, a: p.atom.a * (print.a ?? 1), corners: box(cx - w, cx + w, (u) => at(0, p.HF / 2 + u), [-h / C, h / C], [0]) })
                else { const vs = p.vs + p.slope * C, y = p.D / 2 - print.dy * U * p.k / vs; out.push({ of: p.of, atom: p.atom, text: print.text, size: print.size * cap * U, a: p.atom.a * (print.a ?? 1), corners: box(cx - w, cx + w, (u) => at(y + u, p.HF + p.slope * (y + u)), [-h / vs, h / vs], [0]) }) }
            }
            const faces = slab.prints.filter((print) => print.on === 'face'), edges = slab.prints.filter((print) => print.on === 'edge')
            if (p.word >= 0 && faces[0]) face(faces[0], 'word')
            if (p.num >= 0) { const second = edges[0] ?? faces[1]; if (second) face(second, 'num') }
        }
    }
    return out
}

export const tiltOf = (state: State): number => tiltAt(steepness(state.pose))

let wideOf: (text: string, size: number, weight: Weight) => number = () => 0

export interface PackInput { look: TableLook; light: FullLight; sheets: WordSheets & { counting: ReadonlySet<string> }; cap: number; wide: typeof wideOf; /** The states a moment before and after, for the motion blur, and how far apart they are in seconds. */ near?: readonly [State, State, number]; shutter: number }

const farOf = (state: State): number => (state.place * PLACE + state.pan) * U

export function pack(state: State, input: PackInput): Packed {
    const { look, light, sheets, cap, near, shutter } = input, tones: number[] = []
    wideOf = input.wide
    const list = primsOf(state, sheets, look, cap, tones)
    if (list.length > MOST) throw new Error(`tabletop: ${list.length} solids are on the table at ${state.t.toFixed(2)} s, and it has room for ${MOST}. Use one thing with many parts, such as tiles, or show fewer`)
    if (tones.length > TONE_SIDE * TONE_SIDE) throw new Error(`tabletop: the tiles and the cells on the table at ${state.t.toFixed(2)} s have ${tones.length} numbers, and there is room for ${TONE_SIDE * TONE_SIDE}. A tile takes two, and a cell of a vector one. Show fewer`)
    if (near) {
        // How fast each solid goes, as the camera sees the table: what comes along with the camera stands still before it.
        const [before, after] = [near[0], near[1]].map((one) => new Map(primsOf(one, sheets, look, cap, []).map((prim) => [prim.key, prim]))), dx = (farOf(near[1]) - farOf(near[0])) / near[2]
        for (const prim of list) {
            const a = before!.get(prim.key), b = after!.get(prim.key)
            if (a && b) prim.v = [(b.x - a.x) / near[2] + dx, (b.y - a.y) / near[2], (b.z - a.z) / near[2]]
            // A line is two ends, and it does not move as a body.
            if (prim.kind === KIND.line || Math.hypot(...prim.v) > 60) prim.v = [prim.kind === KIND.line ? dx : Math.max(-60, Math.min(60, prim.v[0])), 0, 0]
        }
    }
    const prims = new Float32Array(TEXELS * MOST * 4)
    let top = 0.1
    list.forEach((p, i) => {
        prims.set([p.x, p.y, p.z, p.kind, p.hw, p.D, p.HF, p.slope, p.round, p.a, p.lit, p.k, p.word, p.ws, p.wx, p.wy, p.num, p.ns, p.nx, p.ny, ...p.color, p.extra, ...p.ink, p.paint, p.jl, p.jr, p.split, p.pit, ...p.v, p.soft, ...p.ink2, p.inset, p.pose, p.vs, p.front, p.tilt], i * TEXELS * 4)
        top = Math.max(top, p.top)
    })
    // The grid: for each place of the table, which solids are near, and how far it is to the nearest one that is not in the list. Under 0, a shadow can be there.
    const grid = new Float32Array(GRID_W * 4 * GRID_H * 4).fill(-1), count = new Uint8Array(GRID_W * GRID_H), away = new Float32Array(GRID_W * GRID_H * HERE)
    for (let i = 0; i < GRID_W * GRID_H; i++) grid[i * 16] = MARGIN
    const shade = new Uint8Array(GRID_W * GRID_H), sun = light.light[0] + light.light[1] + light.light[2] > 0.05, lamp = light.lamp[0] + light.lamp[1] + light.lamp[2] > 0.05, cell = (v: number, from: number, most: number) => Math.max(0, Math.min(most - 1, Math.floor((v - from) / CELL)))
    const mark = (x0: number, y0: number, x1: number, y1: number) => { for (let cy = cell(y0, Y0, GRID_H); cy <= cell(y1, Y0, GRID_H); cy++) for (let cx = cell(x0, X0, GRID_W); cx <= cell(x1, X0, GRID_W); cx++) shade[cy * GRID_W + cx] = 1 }
    list.forEach((p, i) => {
        const sx = Math.abs(p.v[0]) * shutter / 2, sy = Math.abs(p.v[1]) * shutter / 2, b = [p.box[0] - sx, p.box[1] - sy, p.box[2] + sx, p.box[3] + sy] as const
        for (let cy = cell(b[1] - MARGIN, Y0, GRID_H); cy <= cell(b[3] + MARGIN, Y0, GRID_H); cy++) for (let cx = cell(b[0] - MARGIN, X0, GRID_W); cx <= cell(b[2] + MARGIN, X0, GRID_W); cx++) {
            const px = X0 + cx * CELL, py = Y0 + cy * CELL, d = Math.hypot(Math.max(0, b[0] - px - CELL, px - b[2]), Math.max(0, b[1] - py - CELL, py - b[3]))
            if (d > MARGIN) continue
            const c = cy * GRID_W + cx, o = c * 16, n = count[c]!
            if (n < HERE) { grid[o + 1 + n] = i; away[c * HERE + n] = d; count[c] = n + 1; continue }
            // No room: the one that is farthest is out, and a step does not go past it.
            let worst = 0
            for (let k = 1; k < HERE; k++) if (away[c * HERE + k]! > away[c * HERE + worst]!) worst = k
            const out = Math.max(d, away[c * HERE + worst]!)
            if (d < away[c * HERE + worst]!) { grid[o + 1 + worst] = i; away[c * HERE + worst] = d }
            grid[o] = Math.min(grid[o]!, Math.max(0.02, out))
        }
        // Where its shadow can be on the table.
        const high = p.top
        if (p.kind >= 20 || high < 0.02) return
        const soft = 0.2 + high * 0.12
        if (sun) { const l = Math.max(light.sun[2], 0.12), mx = -light.sun[0] / l * high, my = -light.sun[1] / l * high; mark(Math.min(b[0], b[0] + mx) - soft, Math.min(b[1], b[1] + my) - soft, Math.max(b[2], b[2] + mx) + soft, Math.max(b[3], b[3] + my) + soft) }
        if (lamp) { const q = high / Math.max(0.5, light.lampAt[2] - high), wide = soft + 0.6 * q; mark(Math.min(b[0], b[0] + (b[0] - light.lampAt[0]) * q) - wide, Math.min(b[1], b[1] + (b[1] - light.lampAt[1]) * q) - wide, Math.max(b[2], b[2] + (b[2] - light.lampAt[0]) * q) + wide, Math.max(b[3], b[3] + (b[3] - light.lampAt[1]) * q) + wide) }
    })
    for (let i = 0; i < GRID_W * GRID_H; i++) if (shade[i]) grid[i * 16] = -grid[i * 16]!
    const tone = new Float32Array(TONE_SIDE * TONE_SIDE)
    tone.set(tones)
    const beams = new Float32Array(MOST_BEAMS * 16), glass = new Float32Array(MOST_GLASS * 8)
    let beamCount = 0, glassCount = 0
    for (const atom of state.atoms) {
        if (atom.atom === 'beam') {
            if (beamCount === MOST_BEAMS) throw new Error(`tabletop: over ${MOST_BEAMS} beams are on the table at ${state.t.toFixed(2)} s. Show the strongest ones`)
            const at = (x: number, y: number, rise: number, px: number) => { const high = px * U / C; return { ...onTable((x - state.pan) * U, -(y + rise) * U, high), z: high + rise * U / C } }, a = at(atom.x, atom.y, 0, atom.high[0]), b = at(atom.mx, atom.my, atom.rises[0], (atom.high[0] + atom.high[1]) / 2), c = at(atom.tx, atom.ty, atom.rises[1], atom.high[1])
            beams.set([a.x, a.y, a.z, atom.width * U / 2, b.x, b.y, b.z, atom.a, c.x, c.y, c.z, 0, ...linear(atom.ink), 0], beamCount++ * 16)
        } else if (atom.atom === 'glass') {
            if (glassCount === MOST_GLASS) throw new Error(`tabletop: over ${MOST_GLASS} stores are on the table at ${state.t.toFixed(2)} s. Show fewer`)
            const high = atom.high * U / C, v0 = -(atom.y + atom.h / 2) * U, v1 = -(atom.y - atom.h / 2) * U, y0 = onTable(0, v0, 0).y, back = onTable(0, v1, high), k = onTable(0, (v0 + v1) / 2, 0).k, x = (atom.x - state.pan) * U * k
            glass.set([x, y0, atom.w * U / 2 * k, back.y, high, atom.a, atom.lit, 0], glassCount++ * 8)
            top = Math.max(top, 0)
        }
    }
    const field = new Float32Array(24).fill(-1), cellsOf = new Float32Array(256 * 2 * 4).fill(-1), many = state.atoms.find((atom) => atom.atom === 'many')
    if (many && many.atom === 'many') {
        // Rows of slabs into the depth: one thing for the GPU, however many rows.
        const high = many.front * U / C, dir = many.row ? 1 : -1, p = onTable((many.x - state.pan) * U, -(many.y - many.front / 2) * U, high), step = -dir * many.pitch[1] * U * p.k / S, hw = many.w * U / 2 * p.k, D = (many.h - many.front) * U * p.k / S
        field.set([p.x - (many.cols - 1) / 2 * many.pitch[0] * U * p.k, p.y - D / 2, step, many.pitch[0] * U * p.k, many.cols, many.at, hw, D, high, many.row ? 1 : 0, many.from, many.to, many.speed * step, (-many.w / 2 + many.keyWidth) * U * p.k, many.size * cap * U * p.k, many.size * 0.9 * cap * U * p.k, many.cells.length, many.a, many.find, many.found, (-many.w / 2 + many.keyWidth / 2) * U * p.k, 0, 0, 0])
        many.cells.forEach(({ key, text, tx }, i) => cellsOf.set([sheets.index(key, 600), text ? sheets.index(text, 700) : -1, tx * U * p.k, 0], i * 4))
        top = Math.max(top, high + 0.1)
    }
    const model = state.atoms.filter((one): one is Slab => one.atom === 'slab' && one.skin === 'model' && one.w > 400).sort((a, b) => b.w * b.h * b.a - a.w * a.h * a.a)[0], info = new Float32Array(20)
    info[0] = farOf(state)
    info[1] = state.pose.eye[0] - state.pan * U
    info[7] = state.t
    if (model) { const p = onTable((model.x - state.pan) * U, -model.y * U, 0); info.set([p.x, p.y, model.w * U / 2, model.h * U / 2 / S, model.a], 2) }
    info[8] = top + 0.05
    info[17] = C + (1 - C) * clamp01(tiltOf(state) / 1.5)
    { const { box: b, amount } = state.spot, p = onTable(b.x * U, -b.y * U, 0); info.set([p.x, p.y, b.w * U / 2 * p.k + 0.2, b.h * U / 2 * p.k / S + 0.3, amount], 9) }
    info[16] = many ? 1 : 0
    info[14] = beamCount
    info[15] = glassCount
    return { prims, tones: tone, grid, info, beams, glass, field, cells: cellsOf, count: list.length }
}
