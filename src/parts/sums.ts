/** Arithmetic that one sees: what is drawn has the size of its number at each time, and numbers that do not add up stop the film. */
import type { GlassPiece } from './glass'
import { colorOf, isVec, known, within, type Vec3 } from './options'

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
    /** Set to true where the numbers are rounded, so that what is written does not add up: 33.3 % three times. They are at most half of their last digit wrong, and one in the last digit together. */
    rounded?: boolean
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
/** `text` is its number as it is written, and `mark` what stands behind it. `scale` is how much is written for one of its value. `values` and `says` are over the time. */
interface Item extends Sum { value: number; start: State; steps: Step[]; ready: number; gone: number; used: number; color: string; edge: boolean; name: string; text: string; mark: string; scale: number; values: { from: number; value: number }[]; says: { from: number; word: string }[] }

const clamp = (v: number) => Math.min(1, Math.max(0, v)), ease = (u: number) => { const c = clamp(u); return c * c * (3 - 2 * c) }
/** A number in digits, with no exponent. All of an integer, and as many of another one as a machine has right. */
function digits(v: number): string {
    if (Number.isInteger(v)) return String(BigInt(v))
    const n = Number(v.toPrecision(12)), text = String(n)
    return text.includes('e') ? n.toFixed(Math.min(20, 11 - Math.floor(Math.log10(Math.abs(n))))).replace(/\.?0+$/, '') : text
}
const places = (text: string): number => text.split('.')[1]?.length ?? 0
/** A number that is written, as a whole number of its last digits. */
const inLast = (text: string, to: number): bigint => BigInt(text.replace('.', '') + '0'.repeat(to - places(text)))
/** What a machine makes of 0.3 - 0.1 - 0.2 is 0. */
const clean = (v: number, of: number): number => (Math.abs(v) <= 1e-12 * Math.abs(of) ? 0 : v)
const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b))

/**
 * Arithmetic as events whose size is the number: `const m = sums({ unit: 0.1 })`, `const a = m.product(1.3, 6.6, { time: 1, is: 8.6 })`, and `glass({ words: m.words, at: m.pieces })`.
 * A product is an area, a sum is lengths that join, a share is a part of one flood, a percent is a glass that fills, and a comparison is two things laid on each other.
 */
export function sums(options: SumsOptions = {}) {
    known('sums', options, ['unit', 'at', 'deep', 'color', 'seconds', 'write'])
    const unit = within('sums', 'unit', options.unit ?? 0.1, 1e-6, 1e6), deep = within('sums', 'deep', options.deep ?? 0.12, 1e-6, 1e6), pace = within('sums', 'seconds', options.seconds ?? 0.8, 0.01, 60), tint = colorOf('sums', 'color', options.color ?? '#5aa8ff'), writes = options.write !== false
    const items: Item[] = [], words: string[] = [], beside: (Omit<SumLabel, 'show'> & { of: Item; from: number })[] = []
    const stop = (text: string): never => { throw new Error(`sums: ${text}`) }
    if (options.at !== undefined && !isVec(options.at)) stop(`at is ${JSON.stringify(options.at)}. Give three numbers: the left end, the front and the floor`)
    const [X, Y, Z] = options.at ?? [0, 0, 0]
    const number = (what: string, v: unknown, low = 1e-9): number => (typeof v === 'number' && Number.isFinite(v) && v >= low && v <= 1e15 ? v : stop(`${what} is ${typeof v === 'number' ? String(v) : JSON.stringify(v)}. Give a number ${typeof v === 'number' && v > 0 ? 'from 1e-9 to 1e15, in other units' : low > 0 ? 'over 0' : 'that is not under 0'}`))
    const spot = (what: string, at: unknown, or: readonly [number, number]): readonly [number, number] => (at === undefined ? or : Array.isArray(at) && at.length === 2 && at.every((v) => Number.isFinite(v)) ? at as unknown as [number, number] : stop(`${what} is ${JSON.stringify(at)}. Give two numbers: the left end and the floor`))
    /** The time of a step, and what takes part in it. Nothing changes before all of it is right. */
    const when = (what: string, move: SumMove, keys: readonly string[], after: readonly unknown[] = []): [from: number, to: number] => {
        known(`sums, ${what}`, move, ['time', 'seconds', 'is', ...keys])
        const from = within('sums', `the time of ${what}`, move.time, 0, 1e5), to = from + within('sums', `seconds of ${what}`, move.seconds ?? pace, 0.01, 600)
        for (const one of after as readonly Item[]) {
            if (!items.includes(one)) stop(`${what} has something that is no number of these sums. Give what product, bar or another one of them gave`)
            if (one.gone <= from) stop(`${what} is at ${digits(from)} s, and ${one.name} is gone at ${digits(one.gone)} s`)
            if (one.ready > from + 1e-9) stop(`${what} is at ${digits(from)} s, and ${one.name} is whole at ${digits(one.ready)} s. Give a later time`)
        }
        if (new Set(after).size < after.length) stop(`${what} has the same one two times, and there is only one of it`)
        return [from, to]
    }
    const use = (from: number, ...all: Item[]): void => { for (const one of all) one.used = Math.min(one.used, from) }
    /** Things that take part in one step: no glass that fills, and numbers of one kind. */
    const alike = (what: string, all: readonly Item[]): void => {
        for (const one of all) {
            if (one.kind === 'glass') stop(`${what} has ${one.name}, which is a glass that fills. Give lengths or areas`)
            if (one.kind !== all[0]!.kind) stop(`${what} has ${all[0]!.name}, which is ${all[0]!.kind === 'area' ? 'an area' : 'a length'}, and ${one.name}, which is ${one.kind === 'area' ? 'an area' : 'a length'}. Give two of one kind`)
            if (one.mark !== all[0]!.mark || !near(one.scale, all[0]!.scale)) stop(`${what} has ${all[0]!.text}${all[0]!.mark} and ${one.text}${one.mark}, which are numbers of two things. Give shares of one whole, or none`)
        }
    }
    const high = (one: Item): number => at(one, 1e9).h
    const asHigh = (what: string, all: readonly Item[]): void => { for (const one of all) if (!near(high(one), high(all[0]!))) stop(`${what} has ${all[0]!.name} and ${one.name}, which are not equally high. Give lengths, or areas with one side in common`) }
    /** How a number is written. Stop where a film says another one than it draws, and where nobody could read it. */
    const text = (what: string, value: number, is?: number, how = 'Give is, with the digits that are written'): string => {
        if (is === undefined) {
            const said = digits(value)
            if (writes && !Number.isInteger(value) && said.replace(/\D/g, '').replace(/^0+/, '').length > 7) stop(`${what} is ${said}, which is too long to read. ${how}`)
            return said
        }
        const said = digits(number(`is of ${what}`, is, 0))
        if (!(Math.abs(is - value) <= 0.5 * 10 ** -places(said) * (1 + 1e-9)) || (is === 0) !== (value === 0)) stop(`${what} is ${digits(value)}, and not ${said}. What is drawn is ${digits(value)}`)
        return said
    }
    /** Stop where what is written does not add up, such as 17.2 − 2 = 15.16. */
    const adds = (what: string, parts: readonly string[], result: string, rounded: boolean | undefined, sign = 1n): void => {
        if (!writes && !rounded) return
        const last = Math.max(...[...parts, result].map(places)), sum = parts.reduce((all, part, i) => all + (i === 0 ? 1n : sign) * inLast(part, last), 0n), off = sum - inLast(result, last), size = (part: string): bigint => 10n ** BigInt(last - places(part)), units = parts.map(size), all = units.reduce((a, b) => a + b), most = units.reduce((a, b) => (b > a ? b : a), size(result))
        if (off === 0n) return
        const said = digits(Number(sum) / 10 ** last)
        if (!rounded) stop(`${what} is ${said} with the numbers that are written, and ${result} would stand beside them. Give all of them with the same digits, or rounded: true`)
        if ((off < 0n ? -off : off) * 2n > (all < 2n * most ? all : 2n * most)) stop(`${what} is ${said} with the numbers that are written, and ${result} is more than rounding away from it`)
    }
    /** What is written in it from a time on. */
    const say = (one: Item, from: number, word: string): void => { if (!writes) return; one.says.push({ from, word }); if (word && !words.includes(word)) words.push(word) }
    const make = (kind: Sum['kind'], value: number, name: string, start: State, ready: number, color: string | undefined, said: string | null, mark = '', scale = 1): Item => {
        const one: Item = { kind, value, name, start, steps: [], ready, gone: Infinity, used: Infinity, color: color === undefined ? tint : colorOf('sums', `the color of ${name}`, color), edge: said === null, text: said ?? '', mark, scale, values: [{ from: 0, value }], says: [] }
        items.push(one)
        if (said !== null) say(one, ready, said + mark)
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
    const rest = (x: number, z: number, w: number, h: number): State => ({ x, z, w, h, y: 0, lit: 0.9, fill: 1, show: 1 })
    const api = {
        /** All words, for `glass({ words })`. */
        words: words as readonly string[],
        /** A number times a number: the first one is the height, the second one the width, and the light that fills them is the product. `time` is when the two sides come. */
        product(tall: number, wide: number, move: SumMove & SumPlace): Sum {
            const value = Number((number('the first number of product', tall) * number('the second number of product', wide)).toPrecision(15)), name = `${digits(tall)} × ${digits(wide)}`, [from, to] = when(name, move, ['at', 'color']), [x, z] = spot(`at of ${name}`, move.at, [0, 0]), w = wide * unit, h = tall * unit, line = 0.06 * Math.min(w, h, 4 * deep)
            const round = (v: number): string => `Give it as it is written, such as ${digits(Number(v.toPrecision(3)))}`, sides = [[text(`a side of ${name}`, tall, undefined, round(tall)), from, -1, 0], [text(`a side of ${name}`, wide, undefined, round(wide)), 0, 0, -1]] as const, one = make('area', value, name, { ...rest(x, z, 0, h), show: 0 }, to, move.color, text(name, value, move.is)), mid = from + 0.45 * (to - from)
            step(one, mid - 1e-3, mid, { show: 1 })
            step(one, mid, to, { w })
            for (const [sw, sh, s] of [[line, h, 0], [w, line, 0.2]] as const) { const side = make('length', sw > sh ? wide : tall, `a side of ${name}`, { ...rest(x - (sw > sh ? 0 : line), z - (sw > sh ? line : 0), sw > sh ? 0 : line, sw > sh ? line : 0), lit: 1.4 }, mid, '#fff4dc', null); step(side, from + s * (mid - from), mid, sw > sh ? { w } : { h }); step(side, to, to + 0.5, { show: 0 }) }
            // Each side has its number, as long as it is a side.
            if (writes) for (const [word, first, lx, lz] of sides) { const cap = Math.max(0.24 * h, 1.1 * deep), long = cap * (0.45 * word.length + 0.4); if (!words.includes(word)) words.push(word); beside.push({ of: one, word, from: first || from + 0.2 * (mid - from), w: long, h: cap, x: lx ? x - 2 * line - 0.5 * long : x + w / 2, z: lz ? z - 2 * line - 0.6 * cap : z + h / 2 }) }
            return one
        },
        /** A number as a length. */
        bar(value: number, move: SumMove & SumPlace & { high?: number }): Sum {
            const name = digits(number('the number of bar', value)), [from, to] = when(name, move, ['at', 'color', 'high']), [x, z] = spot(`at of ${name}`, move.at, [0, 0]), one = make('length', value, name, rest(x, z, 0, number('high', move.high ?? 0.3)), to, move.color, text(name, value, move.is))
            step(one, from, to, { w: value * unit })
            return one
        },
        /** A sum: lengths, or areas with one side in common, come end to end and are one. */
        join(list: readonly Sum[], move: SumMove & SumPlace): Sum {
            const all = list as readonly Item[], name = Array.isArray(list) && list.length > 1 ? all.map((one) => one?.text ?? '?').join(' + ') : stop('join needs two numbers or more'), [from, to] = when(name, move, ['at', 'color', 'rounded'], all)
            alike(name, all)
            asHigh(name, all)
            const value = Number(all.reduce((sum, one) => sum + one.value, 0).toPrecision(15)), { scale, mark, kind } = all[0]!, said = text(name, value * scale, move.is), first = at(all[0]!, from), [x, z] = spot(`at of ${name}`, move.at, [first.x, first.z])
            adds(name, all.map((one) => one.text), said, move.rounded)
            let end = x
            use(from, ...all)
            // One after the other, and they are one number when the last one has landed.
            all.forEach((one, i) => { step(one, from + (to - from) * i / all.length, from + (to - from) * (i + 1) / all.length, { x: end, z }); end += at(one, from).w; one.gone = to })
            const sum = make(kind, value, name, { ...rest(x, z, end - x, first.h), lit: 1.6, show: 0 }, to, move.color, said, mark, scale)
            step(sum, to - 1e-3, to, { show: 1 })
            step(sum, to, to + 0.6, { lit: 0.9 })
            sum.ready = to
            return sum
        },
        /** A difference: what is taken away is laid on the end of it, and both are gone. */
        take(whole: Sum, part: Sum, move: SumMove): Sum {
            const a = whole as Item, b = part as Item, name = `${a?.text ?? '?'} − ${b?.text ?? '?'}`, [from, to] = when(name, move, ['rounded'], [a, b]), s = at(a, from)
            alike(name, [a, b])
            if (a.kind === 'length') asHigh(name, [a, b])
            const left = Number(clean(a.value - b.value, a.value).toPrecision(15))
            if (left < 0) stop(`${name} is ${digits(left * a.scale)}, and less than nothing cannot be drawn. Take the smaller one from the larger one`)
            const said = text(name, clean(left * a.scale, a.value), move.is), w = s.w * left / a.value, mid = from + 0.55 * (to - from)
            adds(name, [a.text, b.text], said, move.rounded, -1n)
            use(from, a, b)
            // It gets the form of the end that goes, with the same area.
            step(b, from, mid, { x: s.x + w, z: s.z, w: s.w - w, y: -1.1 * deep, lit: 0.1 }, a.kind === 'area')
            step(b, mid, to, { z: s.z - 0.8 * s.h, show: 0 })
            b.gone = to
            a.steps.push({ from: mid, to: mid + 1e-3, state: { w }, area: false })
            a.values.push({ from: mid, value: left })
            say(a, mid, said + a.mark)
            Object.assign(a, { value: left, text: said, name: `${name} = ${said}`, ready: to })
            return a
        },
        /** The same area with another width. */
        pour(one: Sum, move: SumMove & { wide: number; to?: readonly [x: number, z: number] }): Sum {
            const a = one as Item, [from, to] = when('pour', move, ['wide', 'to'], [a]), s = at(a, from), [x, z] = spot('to of pour', move.to, [s.x, s.z])
            if (a.kind !== 'area') stop(`pour has ${a.name}, which is no area. Give an area`)
            if (a.value === 0) stop(`pour has ${a.name}, and there is nothing to pour`)
            const w = number('wide', move.wide), said = move.is === undefined ? a.text : text('what is poured', a.value * a.scale, move.is)
            use(from, a)
            step(a, from, to, { x, z, w }, true)
            if (said !== a.text) { say(a, to, said + a.mark); a.text = said }
            return a
        },
        /** Shares of one flood: the parts are the whole, and they go apart. With `of: 100`, they are percents of it. */
        share(one: Sum, parts: readonly number[], move: Omit<SumMove, 'is'> & { of?: number; gap?: number; colors?: readonly string[] }): Sum[] {
            const a = one as Item, name = Array.isArray(parts) && parts.length > 1 ? parts.map((v) => digits(number('a part of share', v))).join(' + ') : stop('share needs two parts or more')
            if ((move as SumMove)?.is !== undefined) stop('share has no is, because each part is its own number. Leave it out')
            const [from, to] = when(name, move, ['rounded', 'of', 'gap', 'colors'], [a])
            alike(name, [a])
            const s = at(a, from), percents = move.of !== undefined, whole = number('of', move.of ?? a.value * a.scale), total = parts.reduce((x, v) => x + v, 0), gap = within('sums', 'gap', move.gap ?? 0.5 * deep, 0, 1e6), texts = parts.map((v) => text('a part of share', v, undefined, `Give all parts as they are written, such as ${digits(Number(v.toPrecision(3)))}, with rounded: true`))
            if (!near(total, whole) && !move.rounded) stop(`${name} is ${digits(total)}, and the whole is ${digits(whole)}. Give parts that are the whole${percents ? '' : ', or of: 100 for percents'}, or rounded: true`)
            adds(name, texts, percents ? digits(whole) : a.text, move.rounded)
            // What is rounded away goes to all of them, so that each part is right up to half of its last digit.
            const units = texts.map((said) => 10 ** -places(said)), all = units.reduce((x, v) => x + v, 0), exact = parts.map((v, i) => v - (total - whole) * units[i]! / all)
            let end = s.x
            use(from, a)
            a.gone = from
            return exact.map((v, i) => {
                const w = s.w * v / whole, part = make(a.kind, a.value * v / whole, texts[i]!, { ...s, x: end, w, show: 0 }, to, move.colors?.[i] ?? a.color, texts[i]!, move.of === 100 ? ' %' : percents ? '' : a.mark, whole / a.value)
                step(part, from - 1e-3, from, { show: 1 })
                step(part, from, to, { x: end + gap * (i - (parts.length - 1) / 2) })
                end += w
                return part
            })
        },
        /** A glass that fills as high as the share is: `percent(99.1, ...)`, or `percent(3, { of: 4, ... })`. */
        percent(part: number, move: SumMove & SumPlace & { of?: number; size?: readonly [wide: number, high: number] }): Sum {
            const v = number('the part of percent', part, 0), of = number('of', move?.of ?? 100), name = `${digits(v)} of ${digits(of)}`, [from, to] = when(name, move, ['at', 'color', 'of', 'size']), [w, h] = spot('size of percent', move.size, [0.5, 0.8]), [x, z] = spot(`at of ${name}`, move.at, [0, 0])
            if (v > of) stop(`${name} is more than all of it. Give a part that is not over ${digits(of)}`)
            const all = text('the whole of percent', of, undefined, 'Give it as it is written'), said = text(name, v, move.is), one = make('glass', v, name, { ...rest(x, z, number('the width of percent', w), number('the height of percent', h)), fill: 0, show: 0 }, to, move.color, said, of === 100 ? ' %' : ` / ${all}`)
            step(one, from, from + Math.min(0.3, to - from), { show: 1 })
            step(one, from, to, { fill: v / of })
            return one
        },
        /** A comparison: the second one is laid on the first one, and what is left over lights up. */
        compare(one: Sum, other: Sum, move: SumMove): Sum {
            const a = one as Item, b = other as Item, [from, to] = when('compare', move, ['rounded'], [a, b])
            alike('compare', [a, b])
            asHigh('compare', [a, b])
            const s = at(a, from), o = at(b, from), [more, less] = a.value >= b.value ? [a, b] : [b, a], long = more === a ? s : o, w = Math.abs(s.w - o.w), name = `${more.text} − ${less.text}`, value = Number(clean(more.value - less.value, more.value).toPrecision(15)), said = text(name, clean(value * a.scale, more.value), move.is)
            adds(name, [more.text, less.text], said, move.rounded, -1n)
            use(from, a, b)
            step(b, from, to, { x: s.x, z: s.z, y: -1.05 * deep })
            // The number of what is behind would be seen through it.
            say(a, from, '')
            const over = make(a.kind, value, name, { ...rest(s.x + long.w - w, s.z, w, s.h), y: (more === a ? 0 : -1.05 * deep) - 0.35 * deep, lit: 1.2, show: 0 }, to + 0.4, '#ffd27a', said, a.mark, a.scale)
            if (value > 0) step(over, to, to + 0.4, { show: 1 })
            a.ready = b.ready = to + 0.4
            return over
        },
        /** What is drawn at a time. */
        boxes(t: number): SumBox[] {
            return items.flatMap((one) => { const s = at(one, t), word = one.says.filter(({ from }) => from <= t).at(-1)?.word, value = one.values.filter(({ from }) => from <= t).at(-1)?.value ?? one.value; return t >= one.gone || s.show < 0.004 || s.w < 1e-9 || s.h < 1e-9 ? [] : [{ ...s, color: one.color, edge: one.edge, value, flows: one.steps.some(({ from, to, state, area }) => t > from && t < to && !area && (state.w ?? s.w) > s.w + 1e-9), ...(word ? { word } : {}) }] })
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
