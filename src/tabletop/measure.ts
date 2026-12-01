/** The type of a table, measured, and what `things` gets to lay out with. */
import { clamp, lerp, snap, textWidth, type FontFamily, type SnapOptions } from '../stage'
import { idOf, said, type TableBlock, type TablePlate } from './things'

/** A capital is this high, as a part of the size of its text. */
export const CAP = 0.715
/** The letters of a raised word stand this much apart, as a part of the size. */
export const TRACK = 0.035
export type Weight = 600 | 700 | 800
/** The front edge of a block, the number on it, and the whole block, as parts of the size of its word. */
export const EDGE = 0.77, NUM = 0.79, HIGH = 2.2

const smooth = (u: number): number => u * u * u * (u * (u * 6 - 15) + 10)
/** The share of a move that starts at `at`: rest at both ends. */
export const go = (t: number, at: number, seconds = 0.6): number => smooth(clamp((t - at) / Math.max(seconds, 1e-6)))
/** There from `on` to `off`. */
export const there = (t: number, on: number, off: number, fadeIn = 0.22, fadeOut = 0.3): number => Math.min(go(t, on, fadeIn), 1 - go(t, off, fadeOut))

/** The parts of a text: all of it, its digits and the rest, or its letters. */
export const partsOf = (text: string, how?: 'digits' | 'letters'): string[] => (how === 'digits' ? text.match(/[\d.,%+\-−×]|[^\d.,%+\-−×]+/g) ?? [text] : how === 'letters' ? text.match(/\s*\S/gu) ?? [text] : [text])

/** The boldest letters of a font: the bundled serif has 600. */
export const boldOf = (font: FontFamily): 600 | 700 => (font === 'text-serif' ? 600 : 700)
/** The weight of the font for a weight of a table. */
export const weightOf = (font: FontFamily, weight: Weight): 600 | 700 => (weight === 600 ? 600 : boldOf(font))

/** Widths of texts. A heading has weight 800: the letters of 700, with more room between them. */
export class Type {
    private readonly widths = new Map<string, number>()
    constructor(readonly font: FontFamily) {}
    wide(value: string, size: number, weight: Weight = 700): number {
        const key = `${weight}/${value}`
        let w = this.widths.get(key)
        if (w === undefined) this.widths.set(key,
            w = value === '' ? 0 : textWidth(value, 100, { font: this.font, weight: weightOf(this.font, weight), ...(weight === 800 ? { tracking: TRACK } : {}) }))
        return w * size / 100
    }
    /** The lines of a text that starts a new line at a width, and where it has `\n`. */
    lines(value: string, size: number, weight: Weight, width = Infinity): string[] {
        const out: string[] = []
        for (const part of value.split('\n')) {
            let line = ''
            for (const word of part.split(' ')) {
                const more = line === '' ? word : `${line} ${word}`
                if (line !== '' && this.wide(more, size, weight) > width) { out.push(line); line = word } else line = more
            }
            out.push(line)
        }
        return out
    }
}

/** A block with all its sizes. */
export interface Sized { w: number; h: number; edge: number; size: number }
export function blockSize(type: Type, { text = '', num, size = 96, w, h, edge, dot, scale = 1 }: TableBlock): Sized {
    text = text.trim()
    const own = edge ?? size * EDGE, least = Math.max(size * 0.62, num !== undefined ? type.wide(num, own * NUM, 600) + own * 0.62 : 0)
    return { w: (w ?? Math.max(least, type.wide(text, size) + size * (dot ? 0.8 : 0.46))) * scale, h: (h ?? size * HIGH) * scale, edge: own * scale, size: size * scale }
}
export function plateSize(type: Type, { text, size = 62, w, h, scale = 1 }: TablePlate): { w: number; h: number; size: number } {
    return { w: (w ?? Math.max(size * 1.2, type.wide(text.trim(), size, 600) + size * 0.9)) * scale, h: (h ?? size * 1.55) * scale, size: size * scale }
}

/** A cell of a row: a word, or a block or a plate with no place. */
export type TableCell = string | Partial<Omit<TableBlock, 'kind'>> | TableBlock | TablePlate
export interface TableRowOptions {
    /** The middle of the row. Both default to 0. */
    x?: number
    y?: number
    /** Between two cells. Defaults to 0.17 of the size. */
    gap?: number
    /** The size of the words. Defaults to 96. */
    size?: number
    /** The row gets smaller, and not wider than this. Defaults to 1760. */
    most?: number
    /** When the first one comes, and the seconds to the next one. */
    on?: number
    each?: number
    off?: number
}

/** What `things` gets beside the time: places and moves, at this time. */
export interface TableKit {
    readonly t: number
    /** The share of a move that starts at `at`, from 0 to 1, with rest at both ends. `seconds` defaults to 0.6. */
    go(at: number, seconds?: number): number
    /** 1 from `on` to `off`, with a soft start and end. */
    there(on: number, off: number): number
    /** A thing with weight comes to its place: `snap` of the stage, at this time. */
    snap(at: number, options?: SnapOptions): number
    /** A value that goes from one to the next: `keys(0, [2, 300], [5, -200, 1.2])` starts with 0, goes to 300 at 2 s, and to -200 at 5 s in 1.2 seconds. */
    keys(first: number, ...next: readonly (readonly [at: number, value: number, seconds?: number])[]): number
    /** Cells side by side, as blocks or plates with their places. */
    row(cells: readonly TableCell[], options?: TableRowOptions): (TableBlock | TablePlate)[]
    /** A row that is one body, and is cut: `open` says how far each cut is open, from 0 to 1. Cut 0 is after cell 0. */
    cut(cells: readonly (TableBlock | TablePlate)[], open: (cut: number) => number): TableBlock[]
    /** How wide a text is. Weight 700 is the default, and 800 is a heading. */
    wide(text: string, size: number, weight?: 600 | 700 | 800): number
    mix(a: number, b: number, share: number): number
}

export function kitAt(type: Type, t: number): TableKit {
    const row: TableKit['row'] = (cells, { x = 0, y = 0, gap, size, most = 1760, on, each = 0, off } = {}) => {
        if (!Array.isArray(cells) || cells.length === 0) throw new Error("tabletop: row needs cells, such as row(['The', 'cat', 'sat'])")
        const seen = new Map<string, number>()
        const made = cells.map((cell): TableBlock | TablePlate => {
            if (typeof cell !== 'string' && (typeof cell !== 'object' || cell === null)) throw new Error(`tabletop: a cell of a row is ${said(cell)}. Give a text, or a block or a plate with no place: { text: 'cat', num: '3797' }`)
            const kind = (cell as { kind?: string }).kind ?? 'block'
            if (kind !== 'block' && kind !== 'plate') throw new Error(`tabletop: a cell of a row is a ${kind}. A row has blocks and plates`)
            const one = typeof cell === 'string' ? { kind: 'block', text: cell } as TableBlock : { kind: 'block', ...cell } as TableBlock | TablePlate
            const id = one.id ?? one.text ?? one.kind, count = (seen.get(id) ?? 0) + 1
            seen.set(id, count)
            return { ...one, id: count === 1 ? id : `${id}#${count}`, ...(size !== undefined && one.size === undefined ? { size } : {}) }
        })
        const sizeOf = (one: TableBlock | TablePlate) => (one.kind === 'plate' ? plateSize(type, one) : blockSize(type, one))
        const between = gap ?? 0.17 * (made[0]!.kind === 'plate' ? made[0]!.size ?? 62 : (made[0] as TableBlock).size ?? 96)
        const all = made.reduce((sum, one) => sum + sizeOf(one).w, 0) + between * (made.length - 1), k = Math.min(1, most / all)
        let at = x - all * k / 2
        return made.map((one, i) => {
            const { w } = sizeOf(one), base = one.kind === 'plate' ? 62 : 96,
                shrunk = k < 1 ? { size: (one.size ?? base) * k, ...(one.w !== undefined ? { w: one.w * k } : {}), ...(one.h !== undefined ? { h: one.h * k } : {}) } : {}
            const place = at + w * k / 2
            at += (w + between) * k
            return { ...one, ...shrunk, x: place, y: one.y ?? y, ...(on !== undefined ? { on: on + i * each } : {}), ...(off !== undefined ? { off } : {}) }
        })
    }
    return {
        t, row, wide: (text, size, weight = 700) => type.wide(text, size, weight), mix: lerp,
        go: (at, seconds) => go(t, at, seconds), there: (on, off) => there(t, on, off), snap: (at, options) => snap(t, at, options),
        keys: (first, ...next) => { let v = first; for (const [at, value, seconds = 0.7] of next) { const u = go(t, at, seconds); if (u <= 0) break; v += (value - v) * u } return v },
        cut: (cells, open) => {
            const blocks = cells.filter((one): one is TableBlock => one.kind === 'block')
            if (blocks.length < 2 || blocks.length < cells.length) throw new Error('tabletop: cut needs two blocks or more and no plate, as row gives them')
            const sizes = blocks.map((one) => blockSize(type, one)), last = blocks.length - 1, u = blocks.slice(1).map((_, i) => Math.max(0, open(i)))
            const gap = (i: number) => blocks[i + 1]!.x! - blocks[i]!.x! - (sizes[i]!.w + sizes[i + 1]!.w) / 2
            // As one body, the words have the spaces of a sentence. A sign that ends a sentence has none before it.
            const space = (next: TableBlock | undefined) => (next === undefined ? 0.2 : /^[.,;:!?)]/.test(next.text ?? '') ? 0.02 : 0.15)
            const pads = blocks.map((one, i) => [i === 0 ? 0.2 : space(one), space(blocks[i + 1])].map((v) => v * sizes[i]!.size) as [number, number])
            const whole = blocks.map((one, i) => type.wide(one.text ?? '', sizes[i]!.size) + pads[i]![0] + pads[i]![1])
            const open_ = (i: number) => { const a = u[i - 1] ?? u[i]!, b = u[i] ?? u[i - 1]!; return i === 0 ? b : i === last ? a : (a + b) / 2 }
            const ws = blocks.map((_, i) => lerp(whole[i]!, sizes[i]!.w, open_(i)))
            const from = blocks[0]!.x! - sizes[0]!.w / 2, to = blocks[last]!.x! + sizes[last]!.w / 2, gaps = u.map((v, i) => v * gap(i))
            let x = (from + to) / 2 - (ws.reduce((a, b) => a + b, 0) + gaps.reduce((a, b) => a + b, 0)) / 2
            return blocks.map((one, i) => {
                const place = x + ws[i]! / 2
                x += ws[i]! + (gaps[i] ?? 0)
                return { ...one, id: idOf(one), x: place, w: ws[i]! / (one.scale ?? 1), textAt: (pads[i]![0] - pads[i]![1]) / 2 * Math.max(0, 1 - open_(i)),
                    joinLeft: i === 0 ? 0 : Math.max(0, 1 - u[i - 1]!), joinRight: i === last ? 0 : Math.max(0, 1 - u[i]!) }
            })
        },
    }
}
