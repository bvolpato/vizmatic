/** Arithmetic that one sees: what is drawn has the size of its number at each time, and numbers that do not add up stop the film. */
import type { GlassPiece } from './glass'
import { known, within, type Vec3 } from './options'

export interface SumsOptions {
    /** How long one is, in units of the scene. Defaults to 0.1. */
    unit?: number
    /** Where the places of the sums start: the left end, the front and the floor. Defaults to [0, 0, 0]. */
    at?: Vec3
    /** How deep the pieces are. Defaults to 0.12. */
    deep?: number
    /** The color of a piece that has none. Defaults to a light blue. */
    color?: string
    /** How long a move takes. Defaults to 0.8. */
    seconds?: number
    /** Set to false for pieces with no number in them. Defaults to true. */
    write?: boolean
}
export interface SumMove {
    /** When it starts, in seconds of the film. */
    time: number
    /** How long it takes. Defaults to the seconds of the sums. */
    seconds?: number
    /** What the number is. It is written in the piece. It can be rounded, such as 8.6 for 8.58, and it has to be true. */
    is?: number
}
/** Where a thing stands: its left end and its floor, from the place of the sums, in units of the scene. */
export interface SumPlace { at?: readonly [x: number, z: number]; color?: string }
/** A number that is drawn: an area, a length, or a glass that fills. */
export interface Sum { readonly kind: 'area' | 'length' | 'glass'; readonly value: number }
/** A number that stands beside a piece, such as a side of a product. Its place is its middle. */
export interface SumLabel { readonly word: string; readonly x: number; readonly z: number; readonly w: number; readonly h: number; readonly show: number }
/** What is drawn of a number at a time. Its width and height are in units of the scene. */
export interface SumBox { readonly x: number; readonly z: number; readonly w: number; readonly h: number; readonly y: number; readonly lit: number; readonly fill: number; readonly show: number; readonly color: string; readonly edge: boolean; readonly value: number; readonly flows: boolean; readonly word?: string }

interface State { x: number; z: number; w: number; h: number; y: number; lit: number; fill: number; show: number }
/** A move to another state. `area` keeps the area while the width changes. */
interface Step { from: number; to: number; state: Partial<State>; area: boolean }
interface Item extends Sum { start: State; steps: Step[]; ready: number; gone: number; color: string; edge: boolean; name: string; shown: number; says: { from: number; word: string }[]; used: number }

const clamp = (v: number) => Math.min(1, Math.max(0, v)), ease = (u: number) => { const c = clamp(u); return c * c * (3 - 2 * c) }
const short = (v: number): string => String(Number(v.toPrecision(6)))
/** Half of the last digit of a number, as it is written. */
const half = (v: number): number => 0.5 * 10 ** -(/\.(\d+)$/.exec(String(v))?.[1]!.length ?? 0) * (1 + 1e-9)

/**
 * Arithmetic as events whose size is the number: `const m = sums({ unit: 0.1 })`, `const a = m.product(1.3, 6.6, { time: 1, is: 8.6 })`, and `glass({ words: m.words, at: m.pieces })`.
 * A product is an area, a sum is lengths that join, a share is a part of one flood, a percent is a glass that fills, and a comparison is two things laid on each other.
 */
export function sums(options: SumsOptions = {}) {
    known('sums', options, ['unit', 'at', 'deep', 'color', 'seconds', 'write'])
    const unit = within('sums', 'unit', options.unit ?? 0.1, 1e-6, 1e6), deep = within('sums', 'deep', options.deep ?? 0.12, 1e-6, 1e6), [X, Y, Z] = options.at ?? [0, 0, 0], pace = within('sums', 'seconds', options.seconds ?? 0.8, 0.01, 60), tint = options.color ?? '#5aa8ff'
    const items: Item[] = [], words: string[] = [], beside: (Omit<SumLabel, 'show'> & { of: Item; from: number })[] = []
    const stop = (text: string): never => { throw new Error(`sums: ${text}`) }
    const number = (what: string, v: unknown, low = 1e-9): number => (typeof v === 'number' && Number.isFinite(v) && v >= low && v <= 1e9 ? v : stop(`${what} is ${typeof v === 'number' ? String(v) : JSON.stringify(v)}. Give a number${low > 0 ? ' over 0' : ''}`))
    const when = (what: string, move: SumMove, after: readonly Item[]): [from: number, to: number] => {
        const from = within('sums', `the time of ${what}`, move?.time, 0, 1e5), to = from + within('sums', `seconds of ${what}`, move.seconds ?? pace, 0.01, 600)
        for (const one of after) {
            if (!items.includes(one)) stop(`${what} has something that is no number of these sums. Give what product, bar or another one of them gave`)
            if (one.gone <= from) stop(`${what} is at ${short(from)} s, and ${one.name} is gone at ${short(one.gone)} s`)
            one.used = Math.min(one.used, from)
            if (one.ready > from + 1e-9) stop(`${what} is at ${short(from)} s, and ${one.name} is whole at ${short(one.ready)} s. Give a later time`)
        }
        return [from, to]
    }
    /** Stop where a film says another number than it draws. */
    const same = (what: string, value: number, is: number | undefined): void => { if (is !== undefined && !(Math.abs(number(`is of ${what}`, is, -1e9) - value) <= half(is))) stop(`${what} is ${short(value)}, and not ${short(is)}. What is drawn is ${short(value)}`) }
    /** What is written in it from a time on. */
    const say = (one: Item, from: number, word: string): void => { if (options.write === false) return; one.says.push({ from, word }); if (word && !words.includes(word)) words.push(word) }
    /** Stop where what is written does not add up, such as 17.2 − 2 = 15.16. */
    const adds = (what: string, written: number, says: number): void => { if (options.write !== false && Math.abs(written - says) > half(Number(short(says)))) stop(`${what} is written as ${short(written)} with the numbers that are in the pieces, and ${short(says)} would stand beside them. Give all of them with the same digits`) }
    const make = (kind: Sum['kind'], value: number, name: string, start: State, ready: number, place: SumPlace & { is?: number } = {}, word: string | null = short(place.is ?? value)): Item => {
        const one: Item = { kind, value, name, start, steps: [], ready, gone: Infinity, color: place.color ?? tint, edge: word === null, shown: place.is ?? value, says: [], used: Infinity }
        items.push(one)
        if (word !== null) say(one, ready, word)
        return one
    }
    const step = (one: Item, from: number, to: number, state: Partial<State>, area = false): void => { one.steps.push({ from, to, state, area }); one.ready = Math.max(one.ready, to) }
    const at = (one: Item, t: number): State => {
        const s = { ...one.start }
        for (const { from, to, state, area } of one.steps) {
            if (t <= from) continue
            const u = ease((t - from) / Math.max(to - from, 1e-6)), size = s.w * s.h
            for (const key of Object.keys(state) as (keyof State)[]) s[key] = area && key === 'w' ? s.w * (state.w! / s.w) ** u : s[key] + (state[key]! - s[key]) * u
            if (area) s.h = size / s.w
        }
        return s
    }
    /** Things that are no longer there: another one is in their place. */
    const leave = (one: Item, time: number): void => { one.gone = time }
    const rest = (x: number, z: number, w: number, h: number): State => ({ x, z, w, h, y: 0, lit: 0.9, fill: 1, show: 1 })
    const ends = (what: string, list: readonly Item[]): number => list.reduce((sum, one) => one.kind === list[0]!.kind && Math.abs(at(one, 1e9).h - at(list[0]!, 1e9).h) < 1e-9 ? sum + one.value : stop(`${what} joins ${list[0]!.name} and ${one.name}, which are not equally high. Give lengths, or areas with one side in common`), 0)
    const api = {
        /** All words, for `glass({ words })`. */
        words: words as readonly string[],
        /** A number times a number: the first one is the height, the second one the width, and the light that fills them is the product. `time` is when the two sides come. */
        product(high: number, wide: number, move: SumMove & SumPlace): Sum {
            const value = number('the first number of product', high) * number('the second number of product', wide), name = `${short(high)} × ${short(wide)}`, [from, to] = when(name, move, []), [x, z] = move.at ?? [0, 0], w = wide * unit, h = high * unit, line = 0.06 * Math.min(w, h, 4 * deep)
            same(name, value, move.is)
            const one = make('area', value, name, { ...rest(x, z, 0, h), show: 0 }, to, move), mid = from + 0.45 * (to - from)
            step(one, mid - 1e-3, mid, { show: 1 })
            step(one, mid, to, { w })
            for (const [sw, sh, s] of [[line, h, 0], [w, line, 0.2]] as const) { const side = make('length', sw > sh ? wide : high, `a side of ${name}`, { ...rest(x - (sw > sh ? 0 : line), z - (sw > sh ? line : 0), sw > sh ? 0 : line, sw > sh ? line : 0), lit: 1.4 }, mid, { color: '#fff4dc' }, null); step(side, from + s * (mid - from), mid, sw > sh ? { w } : { h }); step(side, to, to + 0.5, { show: 0 }) }
            // Each side has its number, as long as it is a side.
            if (options.write !== false) for (const [word, from_, lx, lz] of [[short(high), from, -1, 0], [short(wide), from + 0.2 * (mid - from), 0, -1]] as const) { const cap = Math.max(0.24 * h, 1.1 * deep), long = cap * (0.45 * word.length + 0.4); if (!words.includes(word)) words.push(word); beside.push({ of: one, word, from: from_, w: long, h: cap, x: lx ? x - 2 * line - 0.5 * long : x + w / 2, z: lz ? z - 2 * line - 0.6 * cap : z + h / 2 }) }
            return one
        },
        /** A number as a length. */
        bar(value: number, move: SumMove & SumPlace & { high?: number }): Sum {
            const name = short(number('the number of bar', value)), [from, to] = when(name, move, []), [x, z] = move.at ?? [0, 0], one = make('length', value, name, rest(x, z, 0, number('high', move.high ?? 0.3)), to, move)
            same(name, value, move.is)
            step(one, from, to, { w: value * unit })
            return one
        },
        /** A sum: lengths, or areas with one side in common, come end to end and are one. */
        join(list: readonly Sum[], move: SumMove & SumPlace): Sum {
            const all = list as readonly Item[], name = Array.isArray(list) && list.length > 1 ? all.map(({ value }) => short(value)).join(' + ') : stop('join needs two numbers or more'), [from, to] = when(name, move, all), value = ends(name, all), first = at(all[0]!, from), [x, z] = move.at ?? [first.x, first.z]
            same(name, value, move.is)
            adds(name, all.reduce((sum, { shown }) => sum + shown, 0), move.is ?? value)
            let end = x
            // One after the other, and they are one number when the last one has landed.
            all.forEach((one, i) => { step(one, from + (to - from) * i / all.length, from + (to - from) * (i + 1) / all.length, { x: end, z }); end += at(one, from).w; leave(one, to) })
            const sum = make(all[0]!.kind, value, name, { ...rest(x, z, end - x, first.h), lit: 1.6 }, to, move)
            sum.start.show = 0
            step(sum, to - 1e-3, to, { show: 1 })
            step(sum, to, to + 0.6, { lit: 0.9 })
            sum.ready = to
            return sum
        },
        /** A difference: what is taken away is laid on the end of it, and both are gone. */
        take(whole: Sum, part: Sum, move: SumMove): Sum {
            const a = whole as Item, b = part as Item, name = `${a?.value === undefined ? '' : short(a.value)} − ${b?.value === undefined ? '' : short(b.value)}`, [from, to] = when(name, move, [a, b]), s = at(a, from), left = a.value - b.value
            if (a.kind !== b.kind) stop(`${name} takes a ${b.kind} from a ${a.kind}. Give two of one kind`)
            if (!(left > 0)) stop(`${name} is ${short(left)}, and less than nothing cannot be drawn. Take the smaller one from the larger one`)
            same(name, left, move.is)
            adds(name, a.shown - b.shown, move.is ?? left)
            const w = s.w * left / a.value, mid = from + 0.55 * (to - from)
            // It gets the form of the end that goes, with the same area.
            step(b, from, mid, { x: s.x + w, z: s.z, w: s.w - w, y: -1.1 * deep, lit: 0.1 }, a.kind === 'area')
            step(b, mid, to, { z: s.z - 0.8 * s.h, show: 0 })
            leave(b, to)
            a.steps.push({ from: mid, to: mid + 1e-3, state: { w }, area: false })
            say(a, mid, short(move.is ?? left))
            Object.assign(a, { value: left, shown: move.is ?? left, name: `${name} = ${short(left)}`, ready: to })
            return a
        },
        /** The same area with another width. */
        pour(one: Sum, move: SumMove & { wide: number; to?: readonly [x: number, z: number] }): Sum {
            const a = one as Item, [from, to] = when('pour', move, [a]), s = at(a, from), [x, z] = move.to ?? [s.x, s.z]
            if (a.kind !== 'area') stop(`pour has ${a.name}, which is a ${a.kind}. Give an area`)
            step(a, from, to, { x, z, w: number('wide', move.wide) }, true)
            same('what is poured', a.value, move.is)
            if (move.is !== undefined) { say(a, to, short(move.is)); a.shown = move.is }
            return a
        },
        /** Shares of one flood: the parts are the whole, and they go apart. With `of: 100`, they are percents of it. */
        share(one: Sum, parts: readonly number[], move: SumMove & { of?: number; gap?: number; colors?: readonly string[] }): Sum[] {
            const a = one as Item, name = Array.isArray(parts) && parts.length > 1 ? parts.map((v) => short(number('a part of share', v))).join(' + ') : stop('share needs two parts or more'), [from, to] = when(`share ${name}`, move, [a]), s = at(a, from), whole = number('of', move.of ?? a.value), total = parts.reduce((x, v) => x + v, 0)
            if (Math.abs(total - whole) > parts.reduce((x, v) => x + half(v), 0)) stop(`${name} is ${short(total)}, and the whole is ${short(whole)}. Give parts that are the whole${move.of === undefined ? ', or of: 100 for percents' : ''}`)
            const gap = within('sums', 'gap', move.gap ?? 0.5 * deep, 0, 1e6)
            let end = s.x
            leave(a, from)
            return parts.map((v, i) => {
                const w = s.w * v / total, part = make(a.kind, a.value * v / total, short(v), { ...s, x: end, w, show: 1 }, to, { color: move.colors?.[i] ?? a.color }, `${short(v)}${move.of === 100 ? ' %' : ''}`)
                step(part, from, to, { x: end + gap * (i - (parts.length - 1) / 2) })
                part.start.show = 0
                part.steps.unshift({ from: from - 1e-3, to: from, state: { show: 1 }, area: false })
                end += w
                return part
            })
        },
        /** A glass that fills as high as the share is: `percent(99.1, ...)`, or `percent(3, { of: 4, ... })`. */
        percent(part: number, move: SumMove & SumPlace & { of?: number; size?: readonly [wide: number, high: number] }): Sum {
            const of = number('of', move.of ?? 100), v = number('the part of percent', part, 0), name = `${short(v)} of ${short(of)}`, [from, to] = when(name, move, []), [w, h] = move.size ?? [0.5, 0.8], [x, z] = move.at ?? [0, 0]
            if (v > of) stop(`${name} is more than all of it. Give a part that is not over ${short(of)}`)
            same(name, v, move.is)
            const one = make('glass', v, name, { ...rest(x, z, w, h), fill: 0 }, to, move, of === 100 ? `${short(v)} %` : `${short(v)} / ${short(of)}`)
            step(one, from, to, { fill: v / of })
            return one
        },
        /** A comparison: the second one is laid on the first one, and what is left over lights up. */
        compare(one: Sum, other: Sum, move: SumMove): Sum {
            const a = one as Item, b = other as Item, [from, to] = when('compare', move, [a, b]), s = at(a, from), o = at(b, from), long = a.value >= b.value ? s : o, w = Math.abs(s.w - o.w)
            if (a.kind !== b.kind || Math.abs(s.h - o.h) > 1e-9) stop(`compare has ${a.name} and ${b.name}, which are not equally high. Give two lengths, or two areas with one side in common`)
            const name = `${short(Math.max(a.value, b.value))} − ${short(Math.min(a.value, b.value))}`
            same(name, Math.abs(a.value - b.value), move.is)
            adds(name, Math.abs(a.shown - b.shown), move.is ?? Math.abs(a.value - b.value))
            step(b, from, to, { x: s.x, z: s.z, y: -1.05 * deep })
            // The number of what is behind would be seen through it.
            say(a, from, '')
            const over = make(a.kind, Math.abs(a.value - b.value), name, { ...rest(s.x + long.w - w, s.z, w, s.h), y: (a.value >= b.value ? 0 : -1.05 * deep) - 0.35 * deep, lit: 1.2, show: 0 }, to + 0.4, { color: '#ffd27a', ...(move.is === undefined ? {} : { is: move.is }) })
            if (w > 0) step(over, to, to + 0.4, { show: 1 })
            return over
        },
        /** What is drawn at a time. */
        boxes(t: number): SumBox[] {
            return items.flatMap((one) => { const s = at(one, t), word = one.says.filter(({ from }) => from <= t).at(-1)?.word; return t >= one.gone || s.show < 0.004 || s.w < 1e-6 || s.h < 1e-6 ? [] : [{ ...s, color: one.color, edge: one.edge, value: one.value, flows: one.steps.some(({ from, to, state, area }) => t > from && t < to && !area && (state.w ?? s.w) > s.w + 1e-9), ...(word ? { word } : {}) }] })
        },
        /** The numbers that stand beside the pieces at a time. They are in `pieces` too. */
        labels(t: number): SumLabel[] {
            return beside.flatMap(({ of, from, ...label }) => { const show = ease((t - from) / 0.3) * (1 - ease((t - of.used) / 0.3)); return show < 0.004 ? [] : [{ ...label, show }] })
        },
        /** What is drawn at a time as pieces of glass: `glass({ words: m.words, at: m.pieces })`. */
        pieces(t: number): GlassPiece[] {
            const list = api.boxes(t).map(({ x, z, w, h, y, lit, fill, show, color, word, flows }): GlassPiece => ({ at: [X + x + w / 2, Y + y, Z + z + h / 2], size: [w, deep, h], color, lit, fill, show, ...(flows ? { run: 1 } : {}), ...(word ? { word } : {}) }))
            for (const { x, z, w, h, show, word } of api.labels(t)) list.push({ at: [X + x, Y - deep / 2, Z + z], size: [w, 0.2 * deep, h], word, bare: true, show })
            return list.length > 0 ? list : [{ at: [X, Y, Z], scale: 0 }]
        },
    }
    return api
}
