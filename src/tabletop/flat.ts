/** The flat view: the state of a table as marks of the stage. And what lies over the picture in both views: the strip, and labels that the camera does not move. */
import { circle, clamp, lerp, Node, linearGradient, parseSvgPath, polyPath, radialGradient, rect, rectPath, text, type FontFamily, type Path, type TextNode, type Vec } from '../stage'
import { cellColor, readOn, TONES, type Maker, type Slab, type TableAtom, type Words } from './atoms'
import { blend, type TableLook } from './looks'
import type { TablePlace } from './places'
import { there, TRACK, weightOf, type Weight } from './measure'
import type { State } from './state'
import type { TableInk } from './things'

/** Text marks that are made one time. */
export class Prints {
    private readonly made = new Map<string, TextNode>()
    private readonly shifts = new Map<Weight, number>()
    constructor(private readonly font: FontFamily) {}
    at(value: string, size: number, color: string, weight: Weight, x: number, y: number, a = 1): Node {
        const px = Math.round(size * 10) / 10, key = `${value}|${px}|${color}|${weight}`
        let node = this.made.get(key)
        if (!node) {
            if (this.made.size > 4000) this.made.clear()
            this.made.set(key,
                node = text(value, { size: px, font: this.font, weight: weightOf(this.font, weight), color, anchor: 'center', align: 'center', ...(weight === 800 ? { tracking: TRACK } : {}) }))
        }
        // The middle of a capital is at y, as on the sheets of the solid view.
        let shift = this.shifts.get(weight)
        if (shift === undefined) { const b = text('H',
            { size: 1000, font: this.font, weight: weightOf(this.font, weight), anchor: 'center', align: 'center' }).bounds(); this.shifts.set(weight,
            shift = -(b.y + b.height / 2) / 1000) }
        return node.clone().at(x, y + shift * px).opacity(a)
    }
}

/** A box with other corners at the left and at the right, top and bottom. */
function box(x: number, y: number, w: number, h: number, tl: number, tr: number, br: number, bl: number): Path {
    const c = (r: number) => Math.max(0.01, Math.min(r, w / 2, h / 2)), k = 0.5523, X = x + w, Y = y + h
    tl = c(tl); tr = c(tr); br = c(br); bl = c(bl)
    return parseSvgPath(`M${x + tl} ${y}L${X - tr} ${y}C${X - tr + tr * k} ${y} ${X} ${y + tr - tr * k} ${X} ${y + tr}L${X} ${Y - br}C${X} ${Y - br + br * k} ${X - br + br * k} ${Y} ${X - br} ${Y}L${x + bl} ${Y}C${x + bl - bl * k} ${Y} ${x} ${Y - bl + bl * k} ${x} ${Y - bl}L${x} ${y + tl}C${x} ${y + tl - tl * k} ${x + tl - tl * k} ${y} ${x + tl} ${y}Z`)
}

function shadow(x: number, y: number, w: number, h: number, r: number, up: number, a: number, color: string): Node[] {
    return Array.from({ length: 4 },
        (_,
            i) => { const g = (i + 0.5) / 4 * (14 + up * 0.5); return rect(w + g * 2 - 10, h + g * 2 - 10,
                { radius: r + g, fill: color, stroke: null }).at(x + 4 + up * 0.35, y + 12 + up * 0.7).opacity(a * 0.06 * (1 - Math.min(up, 160) / 220)) })
}

const DARK = '#0b0d11'
const shade = (color: string, u: number): string => blend(color, '#000000', u), light = (color: string, u: number): string => blend(color, '#ffffff', u)
/** The two colors of the face and of the front of each skin. */
function skinOf(look: TableLook, one: Slab): readonly [string, string] {
    if (one.color) return [light(one.color, 0.06), shade(one.color, 0.22)]
    const { body, paint, model, share } = look
    switch (one.skin) {
        case 'body': return [light(body.color, 0.5), blend(body.color, '#8a8378', 0.16)]
        case 'paper': return ['#fbf8f0', '#e3dccb']
        case 'paint': return [light(paint.color, 0.08), shade(paint.color, 0.24)]
        case 'share': return [light(share.color, 0.1), shade(share.color, 0.22)]
        case 'model': return [light(model.color, 0.08), shade(model.color, 0.34)]
        case 'dark': return [shade(model.color, 0.4), shade(model.color, 0.6)]
    }
}

function slab(one: Slab, { look, place }: Maker, prints: Prints): Node[] {
    if (one.pose === 'stand') {
        // A wall: its upper side is a light strip over its face.
        const strip = Math.min(one.h * 0.4, one.front * 1.25), [top_, low_] = skinOf(look, one), own = new Node().at(one.x, one.y - one.lift), sx = -one.w / 2,
            sy = -one.h / 2, soft_ = place.pale ? '#6b5d48' : '#000000', pale_ = one.skin === 'body' || one.skin === 'paper',
            lit_ = (c: string) => blend(c, look.lit, (pale_ ? 0.6 : 0.3) * one.lit), rr_ = one.round, paint_ = skinOf(look, { ...one, skin: 'paint', color: undefined })
        own.add(...shadow(8, one.h * 0.1, one.w, one.h, rr_, 10, one.a * 0.8, soft_),
            new Node(box(sx, sy, one.w, one.h, rr_, rr_, rr_, rr_)).fill(light(lit_(top_), 0.3), one.a),
            new Node(box(sx, sy + strip, one.w, one.h - strip, rr_ * 0.7, rr_ * 0.7, rr_, rr_)).fill(linearGradient([0, sy], [0, sy + one.h], [[0, lit_(top_)], [1, lit_(blend(top_, low_, 0.4))]]),
                one.a).stroke(shade(low_, 0.2), 2, one.a))
        if (one.split > 0) own.add(new Node(box(sx, sy + strip, one.split, one.h - strip, rr_ * 0.7, 0, 0, rr_)).fill(paint_[0], one.a))
        for (const p of one.prints) own.add(prints.at(p.text, p.size, p.ink, p.weight, p.dx, strip / 2 + p.dy, one.a * p.a))
        return [own]
    }
    const { w, h, front, round: r, a } = one, g = new Node().at(one.x, one.y - one.lift), L = one.joinLeft, R = one.joinRight, joined = L + R >= 0.5,
        face = h - front, soft = place.pale ? '#6b5d48' : '#000000', edge = blend(look.body.color, '#6b5d48', 0.22)
    const x = -w / 2, y = -h / 2, wide = w + (R > 0.5 ? 1.5 : 0), rl = r * (1 - L), rr = r * (1 - R), out: Node[] = [], skin = skinOf(look, one),
        paint = skinOf(look, { ...one, skin: 'paint', color: undefined }), pale = one.skin === 'body' || one.skin === 'paper'
    if (!joined) out.push(...shadow(0, one.lift * 0.4, w, h, r, Math.max(0, one.lift), a, soft))
    const lit = pale ? (c: string) => blend(c, look.lit, 0.6 * one.lit) : (c: string) => light(c, 0.3 * one.lit), dim = (c: string) => blend(c, '#8b909a', one.dim * 0.7)
    const side = one.slope ? [blend(lit(skin[1]), blend(paint[0], look.lit, 0.3 * one.lit), one.painted),
        blend(lit(blend(skin[1], edge, 0.5)), paint[1], one.painted)] as const : [dim(lit(skin[1])), dim(lit(shade(skin[1], 0.12)))] as const,
        low = one.slope ? 0 : r * 0.8
    // The front is under the face, with its own round corners.
    out.push(new Node(box(x, y, wide, h, rl, rr, rr, rl)).fill(linearGradient([0, y + face], [0, y + h], [[0, side[0]], [1, side[1]]]), a))
    if (one.split > 0) out.push(new Node(box(x, y + face * 0.5, one.split, h - face * 0.5, 0, 0, 0, rl)).fill(paint[1], a))
    out.push(new Node(box(x, y, wide, face + (one.slope ? 1 : 0), rl, rr, Math.min(low, rr), Math.min(low, rl))).fill(linearGradient([0, y], [0, y + face],
        [[0, dim(lit(skin[0]))], [1, dim(lit(blend(skin[0], skin[1], pale ? 0.35 : 0.5)))]]),
        a))
    if (one.split > 0) out.push(new Node(box(x, y, one.split, face, rl, 0, 0, Math.min(low, rl))).fill(blend(blend(paint[0], look.body.color, 0.25), paint[0], one.painted), a))
    if (one.pit > 0.01) { const m = one.skin === 'model' ? 44 : 18; out.push(rect(w - m, face - m * 0.9,
        { radius: Math.max(4, r - 8), fill: shade(skin[0], clamp(one.pit * 1.6) * 0.6), stroke: null }).at(0, -front / 2).opacity(a)) }
    if (one.skin === 'model' && one.kind !== 'heading') out.push(rect(w - 22, face - 20,
        { radius: Math.max(4, r - 5), fill: null, stroke: look.model.line, width: 3 + one.warm * 2 }).at(0, -front / 2).opacity(a * (0.7 + 0.3 * one.warm)))
    if (!joined) { const ring = new Node(box(x, y, w, h, rl, rr, rr, rl)); ring.stroke(pale ? blend(edge, look.ink.body.plain, one.lit) : shade(skin[1], 0.3),
        pale ? 2 + one.lit * 4 : 2, a); out.push(ring) }
    if (one.dot) out.push(circle(one.dot[1], { fill: one.prints[0]?.ink ?? look.ink.body.word, stroke: null }).at(one.dot[0], -front / 2).opacity(a))
    for (const p of one.prints) out.push(prints.at(p.text, p.size, p.ink, p.weight, p.dx, (p.on === 'edge' ? y + face + front / 2 : -front / 2) + p.dy, a * p.a))
    g.add(...out)
    return [g]
}

/** Words over the picture, on a chip of their own. */
const overWords = (one: Words, look: TableLook, place: TablePlace,
    prints: Prints): Node[] => { const { ground, opacity } = stripColors(look,
        place); return [rect(one.w + one.size * 0.7, one.size * 1.5, { radius: one.size * 0.42, fill: ground, stroke: null }).at(one.x, one.y).opacity(one.a * opacity),
        prints.at(one.text, one.size, (place.pale ? look.ink.pale : look.ink.dark)[one.base as 'plain'] ?? one.ink, one.weight, one.x, one.y, one.a)] }


function draw(one: TableAtom, maker: Maker, prints: Prints): Node[] {
    const { look, place } = maker, soft = place.pale ? '#6b5d48' : '#000000'
    switch (one.atom) {
        case 'slab': return slab(one, maker, prints)
        case 'words': return one.over ? [] : [prints.at(one.text, one.size, one.ink, one.weight, one.x, one.y - one.lift, one.a)]
        case 'line': {
            const [u0, u1] = one.part ?? [0, 1], at = (u: number): Vec => [lerp(one.x, one.tx, u), lerp(one.y, one.ty, u)]
            return [new Node(polyPath([at(u0), at(u1)])).stroke(one.ink, one.width, one.a)]
        }
        case 'ring': { const n = rect(one.w, one.h, { radius: one.round, fill: null, stroke: one.ink, width: one.width }).at(one.x,
            one.y).opacity(one.a); n.set('trimTo', clamp(one.drawn)); return one.drawn > 0.01 ? [n] : [] }
        case 'slot': return [rect(one.w, one.h,
            { radius: one.round, fill: shade(look.model.color, 0.62), stroke: blend(look.model.color, look.model.line, 0.4), width: 2 }).at(one.x, one.y).opacity(one.a)]
        case 'solid': { const g = new Node().at(one.x, one.y - one.lift).opacity(one.a); g.add(...shadow(0, 0, one.w * 0.8, one.h * 0.8, 40, one.lift, 1, '#000000'),
            rect(one.w, one.h,
                { radius: Math.min(one.w, one.h) * 0.3, fill: blend(look.body.color, look.lit, 0.35), stroke: shade(look.body.color, 0.3), width: 3 })); if (one.w > 120) g.add(prints.at(one.name,
                Math.min(44, one.w * 0.16), look.ink.body.quiet, 600, 0, 0)); return [g] }
        case 'beam': return [0, 1,
            2].map((k) => new Node(parseSvgPath(`M${one.x} ${one.y}Q${one.mx} ${one.my} ${one.tx} ${one.ty}`)).stroke(k === 2 ? light(one.ink, 0.45) : one.ink,
                one.width * [1.7, 1, 0.45][k]!, one.a * [0.16, 0.5, 0.8][k]!))
        case 'many': {
            const out: Node[] = [], dir = one.row ? 1 : -1, print = { dy: 0, on: 'face' as const, a: 1 }
            for (let r = Math.max(one.first, Math.floor(one.at - 7)); r <= Math.min(one.last, one.at + 7); r++) for (let c = 0; c < one.cols; c++) {
                const px = one.x + (c - (one.cols - 1) / 2) * one.pitch[0], py = one.y + dir * (r - one.at) * one.pitch[1]
                if (Math.abs(py) > 640) continue
                const { key, text, tx } = one.cell(r * one.cols + c), lit = r === one.find ? one.found : 0
                const base = { id: '', of: one.of, kind: one.kind, a: one.a, atom: 'slab' as const, x: px, y: py, w: one.w, h: one.h, front: one.front, slope: false,
                    round: 11, lit, lift: 0, joinLeft: 0, joinRight: 0, painted: 1, pit: 0, warm: 0, floor: false, flat: false, dim: 0 }
                const left = { ...print, text: key, size: one.row ? one.size * 0.9 : one.size, weight: 600 as const, dx: one.row ? -one.w / 2 + one.keyWidth / 2 : 0, ink: look.paint.ink }
                out.push(...slab(one.row ? { ...base, skin: 'body', split: one.keyWidth,
                    prints: [left, { ...print, text, size: one.size, weight: 700, dx: tx, ink: look.ink.body.word }] } : { ...base, skin: 'paint', split: 0, prints: [left] },
                    maker, prints))
            }
            return out
        }
        case 'glass': return [rect(one.w, one.h, { radius: 16, fill: light(look.model.line, 0.4), stroke: null }).at(one.x, one.y).opacity(one.a * (0.12 + 0.12 * one.lit)),
            rect(one.w, one.h, { radius: 16, fill: null, stroke: blend(look.model.line, place.pale ? '#5d7794' : '#ffffff', 0.4), width: 5 }).at(one.x, one.y).opacity(one.a),
            rect(one.w - 14, one.h - 14, { radius: 11, fill: null, stroke: '#ffffff', width: 2 }).at(one.x, one.y).opacity(one.a * 0.7)]
        case 'cells': {
            const rows = Math.ceil(one.n / one.cols), [w, h] = one.size
            return one.values.flatMap((v, i) => { const px = one.x + (i % one.cols - (one.cols - 1) / 2) * one.pitch[0],
                py = one.y + (Math.floor(i / one.cols) - (rows - 1) / 2) * one.pitch[1] - one.lift, color = cellColor(look, v, one.printed),
                r = Math.min(8, h * 0.2); return [...(i === 0 || one.cols === 1 ? shadow(px, py, w, h, r, one.lift, one.a * 0.7, soft) : []),
                    rect(w, h, { radius: r, fill: shade(color, 0.35), stroke: null }).at(px, py).opacity(one.a),
                    rect(w, h - one.front, { radius: r, fill: color, stroke: shade(color, 0.25), width: 2 }).at(px, py - one.front / 2).opacity(one.a)] })
        }
        case 'tiles': {
            const groups = new Map<number, Path[]>(), rows = Math.ceil(one.n / one.cols)
            one.tones.forEach((tone, i) => {
                if (tone === 0) return
                const px = one.x + (i % one.cols - (one.cols - 1) / 2) * one.pitch[0], py = one.y + (Math.floor(i / one.cols) - (rows - 1) / 2) * one.pitch[1] - one.drops[i]!
                groups.set(tone, [...groups.get(tone) ?? [], rectPath(px - one.size[0] / 2, py - one.size[1] / 2, one.size[0], one.size[1], Math.min(8, one.size[1] * 0.2))])
            })
            return [...groups].map(([tone, paths]) => new Node(paths.flat() as unknown as Path).fill(toneColor(look, place, tone), one.a).stroke(shade(toneColor(look, place, tone), 0.22), 2, one.a))
        }
    }
}
/** The color of a small tile in a state. */
export function toneColor(look: TableLook, place: TablePlace, tone: number): string {
    const name = TONES[tone]!
    return name === 'off' ? blend(place.ground.color, look.body.color,
        0.22) : name === 'body' ? look.body.color : name === 'number' ? look.paint.color : name === 'share' ? look.share.color : look.ink.body[name as 'word' | 'accent']
}

export function flatPicture(state: State, maker: Maker, prints: Prints, width: number, height: number, lit: { now: readonly string[] | null; before: readonly string[] | null; u: number }): Node[] {
    const { place } = maker, { view, pan } = state, dark = place.pale ? maker.light(state.t).dark : 1,
        world = new Node().set('sx', view.zoom).set('sy', view.zoom).at(-(view.x + pan) * view.zoom, -view.y * view.zoom)
    // Blocks that are still one body have one shadow, under all of them.
    const run = state.atoms.filter((one): one is Slab => one.atom === 'slab' && one.joinLeft + one.joinRight >= 0.5)
    for (let i = 0; i < run.length; i++) {
        const first = run[i]!
        let last = first
        while (last.joinRight >= 0.5 && run[i + 1] && Math.abs(run[i + 1]!.y - first.y) < 1) last = run[++i]!
        world.add(...shadow((first.x - first.w / 2 + last.x + last.w / 2) / 2, first.y, last.x + last.w / 2 - first.x + first.w / 2, first.h, 18, 0, first.a, place.pale ? '#6b5d48' : '#000000'))
    }
    // What the light is not on is weaker.
    const has = (ids: readonly string[] | null, id: string) => (ids === null ? 1 : ids.some((one) => id === one || one.startsWith(`${id}.`)) ? 1 : 0),
        weak = (id: string) => 0.36 + 0.64 * (has(lit.before, id) * (1 - lit.u) + has(lit.now, id) * lit.u)
    for (const one of state.atoms) { const k = lit.now === null && (lit.before === null || lit.u >= 1) ? 1 : weak(one.of); world.add(...draw(k < 1 ? { ...one, a: one.a * k } : one, maker, prints)) }
    // The guards of the table look at it, as they do in the solid view. They know what is on purpose.
    for (const node of world.all()) node.data['atmosphere'] = 'table'
    const c = place.ground.color,
        ground = place.pale ? ([light(c, 0.9), light(c, 0.82), light(c, 0.66)]).map((one, i) => blend(one, ['#2a3040', '#232838', '#181c28'][i]!, dark)) : [light(c, 0.06), c, blend(c, DARK, 0.45)]
    return [rect(width, height, { fill: radialGradient([-width * 0.26, -height * 0.65], width * 1.1, [[0, ground[0]!], [0.55, ground[1]!], [1, ground[2]!]]), stroke: null }), world]
}

// ── Over the picture ────────────────────────────────────────────────────────

export interface TableStripPart { name: string; ink?: TableInk }
/** The path of the film, over the picture: 3 to 5 parts, with the step that is now. */
export interface TableStrip {
    parts: readonly (string | TableStripPart)[]
    /** When each part is the one that is now, in seconds of the film. */
    at?: readonly number[]
    /** The parts that are now, in place of `at`. */
    now?: (t: number) => number | readonly number[]
    /** When the strip comes and goes. Defaults to the time of the first part, and to the end. */
    on?: number
    off?: number
}
export const STRIP_Y = -484, STRIP_LOW = -430
const SIZE = 54
function stripColors(look: TableLook, place: TablePlace): { ground: string; opacity: number; ink: string; now: string } {
    const inks = place.pale ? look.ink.pale : look.ink.dark
    return { ground: place.pale ? '#ffffff' : '#14171a', opacity: place.pale ? 0.9 : 0.82, ink: inks.quiet, now: inks.plain }
}

export function stripAt(strip: TableStrip, t: number): { a: number; lit: number[] } {
    const on = strip.on ?? (strip.at?.[0] ?? -1e9) - 0.4, n = strip.parts.length, a = there(t, on, strip.off ?? Infinity, 0.4, 0.4)
    const lit = Array.from({ length: n }, (_, i) => {
        if (strip.now) { const now = strip.now(t); return (Array.isArray(now) ? now : [now]).includes(i) ? 1 : 0 }
        if (!strip.at) return 0
        return there(t, strip.at[i] ?? Infinity, strip.at[i + 1] ?? Infinity, 0.3, 0.3)
    })
    return { a, lit }
}

export function stripMarks(strip: TableStrip, t: number, { look, place, type }: Maker, prints: Prints): Node[] {
    const { a, lit } = stripAt(strip, t)
    if (a < 0.01) return []
    const inks = place.pale ? look.ink.pale : look.ink.dark, parts = strip.parts.map((part) => (typeof part === 'string' ? { name: part } : part)), room = 46,
        pad = 56, widths = parts.map(({ name }) => type.wide(name, SIZE, 700) + pad), all = widths.reduce((sum, w) => sum + w, 0) + room * (parts.length - 1),
        k = Math.min(1, 1800 / all)
    const tile = place.pale ? '#fbfaf7' : blend(look.model.color, '#0c0e11', 0.45), under = place.pale ? '#cfcac1' : '#050607',
        rail = place.pale ? '#8f8a82' : blend(look.model.line, '#000000', 0.55), g = new Node().at(0, STRIP_Y).set('sx', k).set('sy', k), h = 84, front = 12
    // Small blocks on a rail. The one that is now gives light.
    g.add(rect(all + 40, 5, { radius: 2.5, fill: rail, stroke: null }).at(0, 8).opacity(a * 0.8))
    let x = -all / 2
    parts.forEach(({ name, ink: own }, i) => {
        const w = widths[i]!, u = lit[i]!, role = own ? inks[own as 'word'] ?? own : look.lit, cx = x + w / 2
        if (u > 0.01) for (let q = 3; q >= 1; q--) g.add(rect(w + q * 14, h + q * 8, { radius: 16 + q * 5, fill: role, stroke: null }).at(cx, 0).opacity(a * u * (place.pale ? 0.10 : 0.09)))
        g.add(rect(w, h, { radius: 16, fill: blend(under, blend(role, '#000000', 0.35), u), stroke: null }).at(cx, 2).opacity(a),
            rect(w, h - front, { radius: 15, fill: blend(tile, role, u * (own ? 0.9 : 1)), stroke: null }).at(cx, -front / 2 + 2).opacity(a * 0.98))
        g.add(prints.at(name, SIZE, blend(inks.quiet, u > 0.02 ? readOn(role) : inks.quiet, u), 700, cx, -front / 2 + 2, a))
        x += w
        if (i < parts.length - 1) { const mx = x + room / 2,
            color = blend(rail, inks.plain, lit[i + 1]!); g.add(new Node(polyPath([[mx - 8, -9], [mx + 8, 8], [mx - 8, 25]] as Vec[])).stroke(color, 6, a)); x += room }
    })
    return [g]
}

export function overMarks(state: State, { look, place }: Maker,
    prints: Prints): Node[] { return state.atoms.flatMap((one) => (one.atom === 'words' && one.over ? overWords(one, look, place, prints) : [])) }
