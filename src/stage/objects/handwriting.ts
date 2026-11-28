import { Node, objectName, rebindCloneParts, writeBy } from '../node'
import { Value, appear, par, type Anim, type AnimOptions } from '../anim'
import { insideOf, type PenWay } from '../centerline'
import { penWay, slantOf } from '../penmanship'
import { apply, circlePath, mul, pathBounds, polyPath, reverseRing, signedArea, transformPath, type Bounds, type Mat, type Path, type Ring, type Vec } from '../geometry'
import { linearGradient, type ColorInput } from '../color'
import { filmFont, glyphOf, text, type TextOptions } from '../text'
import { glyphPath, type LoadedFont } from '../font'
import { linear } from '../ease'
import { oneNode } from '../layout'

export interface HandwritingOptions {
    /** A script font, such as one that the film brings with `registerFont`. Defaults to the font of the film, and to the italic of `serif` in a film that has none. */
    font?: TextOptions['font']
    weight?: TextOptions['weight']
    italic?: boolean
    size?: number
    color?: ColorInput
    align?: TextOptions['align']
    anchor?: TextOptions['anchor']
    /** Wrap to this width, in stage pixels. */
    maxWidth?: number
    /** Line height as a multiple of size. Defaults to 1.5. */
    leading?: number
    tracking?: number
    /** How much is written when the text comes to the stage, from 0 to 1. Defaults to 0. */
    written?: number
}

/** Where the pen is: its point, if it touches the paper, how high it is over the paper, and the way that it goes, as an angle. */
export interface PenPoint {
    x: number
    y: number
    down: boolean
    lift: number
    angle: number
}

/** Some words of the text, or the words at one of several places. The first place is occurrence 0. */
export type HandwritingWords = string | { words: string; occurrence?: number }

/** A part of the shape of a letter that the ink runs into when the pen passes: from one share of the time of the stroke to another, out of a point of the stroke. */
interface Flare { from: number; to: number; origin: Vec; points: readonly Vec[] }

interface Step {
    /** The glyph whose stroke this is, or the glyph to which the pen goes through the air. */
    glyph: number
    /** The points of the way with the half width of the ink, in the coordinates of the object. */
    points: readonly (readonly [x: number, y: number, r: number])[]
    /** The share of the time of the step at which the pen is at each point. */
    when: number[]
    /** The ink of the stroke, or null while the pen is in the air. */
    flares: readonly Flare[] | null
    /** How high the pen goes, and the base lines that it comes from and goes to. */
    lift: number
    lines: readonly [number, number]
    from: number
    to: number
}

// These are in the time that a pen needs for a straight line as long as the size of the text. A hand needs some time
// to put the pen down, and to move it through the air. It rests between words.
const DOWN = 0.07, AIR = 0.75, AIR_SPEED = 0.35, WORD_REST = 0.55, LINE_REST = 1.3
/** Seconds for a straight line as long as the size of the text, at an unhurried pace. */
const PACE = 0.17
/** The pen goes as fast as this in a curve with a radius of one size of the text, and this is the least and the most. A hand is slow in a tight curve (Lacquaniti, 1983). */
const BEND = 1.75, SLOWEST = 0.42, FASTEST = 1.25
/** The ink runs into a serif in this time. */
const RUN = 0.12
/** A pen that goes on into the next letter goes straight, goes back along it, or skips its start, as far as this, in sizes of the text. */
const STRAIGHT = 0.15, REACH = 0.95, SKIP = 0.35

/** The size at which the ways of a letter are found. They are then the same for each size of a text. */
const WAY_SIZE = 200
/** The way of a pen through one glyph, and how far a point is inside the glyph, for a size of 1, from the origin of the glyph. */
interface Letter extends PenWay { inside: (x: number, y: number) => number }
const letterCache = new WeakMap<LoadedFont, { slant: number; letters: Map<string, Letter> }>()

/** The letter of a glyph. Each font finds it one time. */
function letterOf(font: LoadedFont, glyph: number, char: string): Letter {
    let own = letterCache.get(font)
    if (!own) {
        const stems = [...'hlbdkHIL'].map((stem) => font.glyphFor(stem.codePointAt(0)!)).filter((stem) => stem !== 0)
        letterCache.set(font, own = { slant: slantOf(stems.map((stem) => glyphPath(font, stem, WAY_SIZE)), WAY_SIZE), letters: new Map() })
    }
    const key = `${glyph} ${char}`
    let letter = own.letters.get(key)
    if (!letter) {
        const path = glyphPath(font, glyph, WAY_SIZE), { strokes, flares } = penWay(path, WAY_SIZE, char, own.slant), inside = insideOf(path)
        letter = {
            inside: (x, y) => inside(x * WAY_SIZE, y * WAY_SIZE) / WAY_SIZE,
            strokes: strokes.map((stroke) => stroke.map(([x, y, r]) => [x / WAY_SIZE, y / WAY_SIZE, r / WAY_SIZE] as const)),
            flares: flares.map((flare) => ({ ...flare, points: flare.points.map(([x, y]): Vec => [x / WAY_SIZE, y / WAY_SIZE]) })),
        }
        own.letters.set(key, letter)
    }
    return letter
}

/** The time at which a pen is at each point of a stroke of a text of size 1. It is slow in the curves, and at the ends where it comes down and goes up. */
function timesOf(points: Step['points'], size: number, starts: boolean, stops: boolean): number[] {
    const n = points.length, reach = [0]
    // A dot has one point. The pen rests on it.
    if (points.every(([x, y]) => x === points[0]![0] && y === points[0]![1])) return points.map((_, i) => (i + 1) * DOWN)
    for (let i = 1; i < n; i++) reach.push(reach[i - 1]! + Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]) / size)
    const length = reach[n - 1]!
    const speeds = points.map(([x, y], i) => {
        // The turn of the way over a short distance, which is the inverse of the radius of the curve.
        let a = i, b = i
        while (a > 0 && reach[i]! - reach[a]! < 0.035) a--
        while (b < n - 1 && reach[b]! - reach[i]! < 0.035) b++
        const [ax, ay] = points[a]!, [bx, by] = points[b]!, la = reach[i]! - reach[a]!, lb = reach[b]! - reach[i]!
        const turn = la > 0 && lb > 0 ? Math.abs(Math.atan2((x - ax) * (by - y) - (y - ay) * (bx - x), (x - ax) * (bx - x) + (y - ay) * (by - y))) / ((la + lb) / 2) : 0
        const free = Math.min(FASTEST, Math.max(SLOWEST, BEND * Math.cbrt(1 / Math.max(turn, 1e-3))))
        // A pen that goes on into another letter turns there.
        const start = (starts ? 0.35 : 0.65) + reach[i]! / 0.07, stop = (stops ? 0.35 : 0.65) + (length - reach[i]!) / 0.07
        return free * Math.min(1, start, stop)
    })
    // A hand does not change its speed at once.
    const even = speeds.map((_, i) => { let sum = 0, count = 0; for (let k = Math.max(0, i - 3); k <= Math.min(n - 1, i + 3); k++) { sum += speeds[k]!; count++ } return sum / count })
    const out = [starts ? DOWN : 0]
    for (let i = 1; i < n; i++) out.push(out[i - 1]! + (reach[i]! - reach[i - 1]!) * 2 / (even[i]! + even[i - 1]!))
    return out
}

const inWord = (char: string | undefined) => char !== undefined && /[\p{L}\p{N}_]/u.test(char)
const shown = (value: unknown) => (typeof value === 'string' ? JSON.stringify(value) : String(value))

/**
 * How a pen goes on from the end of a letter into the next letter with no lift, when the two touch. It goes back along
 * the first stroke of the next letter to its start, as a hand goes up to the top of a "t" or over the top of an "a".
 * When the letter before has the start in its ink, the pen skips the start. Null when the letters do not touch.
 */
function leadFrom(end: Step['points'][number], next: Step['points'], before: Letter['inside'], after: Letter['inside'], size: number): { points: Step['points']; skip: number } | null {
    let near = 0, least = Infinity, way = 0
    for (let i = 0, reach = 0; i < next.length; i++) {
        if (i > 0) reach += Math.hypot(next[i]![0] - next[i - 1]![0], next[i]![1] - next[i - 1]![1])
        if (reach > size * REACH) break
        const far = Math.hypot(next[i]![0] - end[0], next[i]![1] - end[1])
        if (far < least - 1e-9) { least = far; near = i; way = reach }
    }
    const touch = next[near]!, start = next[0]!, both = (x: number, y: number) => Math.max(before(x, y), after(x, y)), thin = Math.min(end[2], start[2])
    // The start can be a short way along the ink, such as along the stem of an "h".
    const far = Math.hypot(start[0] - end[0], start[1] - end[1])
    if (Math.min(far, least) > size * STRAIGHT) return null
    const steps = Math.max(1, Math.ceil(far / (size * 0.012)))
    const straight = Array.from({ length: steps }, (_, i) => {
        const u = i / steps, x = end[0] + (start[0] - end[0]) * u, y = end[1] + (start[1] - end[1]) * u
        return [x, y, Math.min(end[2] + (start[2] - end[2]) * u, Math.max(thin * 0.6, both(x, y)))] as const
    })
    if (far < size * STRAIGHT && straight.every(([x, y]) => both(x, y) > -thin * 0.6)) return { points: straight, skip: 0 }
    if (least > (end[2] + touch[2]) * 1.15 || both((end[0] + touch[0]) / 2, (end[1] + touch[1]) / 2) < -thin * 0.6) return null
    if (way < size * SKIP && next.slice(0, near).every(([x, y, r]) => before(x, y) > -r * 1.6)) return { points: [], skip: near }
    return { points: next.slice(0, near + 1).reverse(), skip: 1 }
}

/** A layer of a handwriting that is drawn on each frame. It measures as the whole text, or as nothing, whatever is written. */
class Layer extends Node {
    constructor(private readonly extent: Path, build: () => readonly Node[]) {
        super()
        this.draw = build
    }

    protected override boundsFrom(parent: Mat): Bounds | null {
        return pathBounds(transformPath(this.extent, mul(parent, this.localMatrix())))
    }
}

/** The part of the text that is written. A motion of it brings the text to the stage. */
class Progress extends Value {
    constructor(initial: number, private readonly note: Node) {
        super(initial)
    }

    override to(value: number, options: AnimOptions = {}): Anim {
        return par(appear(this.note), super.to(value, options))
    }
}

/**
 * A text that a pen writes. Each letter of the font gives the way of a pen through its middle, so the ink
 * appears where the pen is, and not as an outline. `write()` writes it, `progress` is the part that is
 * written, and `range('some words')` is the part of the writing that these words are, to follow a voice.
 */
export class Handwriting extends Node {
    /** The part of the text that is written, from 0 to 1. */
    readonly progress: Value
    /** The seconds that an unhurried hand needs for the text. */
    readonly seconds: number
    /** The font size of the text. */
    readonly size: number
    private readonly steps: Step[] = []
    private readonly rings: Ring[] = []
    /** The rings of each glyph, as the first and the one after the last. */
    private readonly ringsOf: [number, number][] = []
    /** The first and the last step of each glyph. A dot or a bar of a joined letter comes after the letters that it joins. */
    private readonly firstStep: number[] = []
    private readonly lastStep: number[] = []
    /** The characters of the text that are not spaces, with the word and the glyph of each. A character that draws nothing has no glyph. */
    private readonly chars: { char: string; word: number; glyph: number }[] = []
    private readonly inkLayer: Layer
    private readonly penLayer: Layer
    private pen: Node | null = null
    /** The ink of the last frame. A text that does not change is one node, so the caches of the painter know it. */
    private last: { part: number; node: Node } | null = null

    constructor(readonly content: string, options: HandwritingOptions = {}) {
        super()
        if (typeof content !== 'string' || content.trim() === '') throw new Error('handwriting: give the words to write')
        const written = options.written ?? 0
        if (typeof written !== 'number' || !(written >= 0 && written <= 1)) throw new Error(`handwriting: written is ${JSON.stringify(options.written)}, and it is a part from 0 to 1`)
        if (options.size !== undefined && !(Number.isFinite(options.size) && options.size > 0)) throw new Error(`handwriting: size is ${shown(options.size)}, and it is a number of pixels over 0`)
        const { color, written: _written, ...look } = options
        void _written
        const font = options.font ?? filmFont() ?? undefined
        const node = text(content, { ...look, font: font ?? 'serif', italic: options.italic ?? font === undefined, leading: options.leading ?? 1.5 })
        const lost = node.chars.find((leaf) => leaf.data['missingGlyph'])
        if (lost) throw new Error(`handwriting: no font has a letter for ${JSON.stringify(String(lost.data['key']))}. Give the words in letters that the font ${JSON.stringify(node.font)} has`)
        this.size = node.size
        this.progress = new Progress(written, this)
        objectName(this, 'handwriting')
        // The paint is on the text, as on any node, so `color()`, `fill()` and `recolor()` change it.
        this.fill(color ?? 'ink')

        const [left, top] = [node.base.px, node.base.py]
        const placed = node.chars.map((leaf) => {
            const m = leaf.localMatrix()
            return { key: String(leaf.data['key']), path: leaf.base.path!, dx: m[4], dy: m[5], source: glyphOf(leaf)! }
        })
        for (const { path, dx, dy } of placed) {
            const rings = transformPath(path, [1, 0, 0, 1, dx - left, dy - top])
            const largest = rings.reduce((most, ring) => { const area = signedArea(ring); return Math.abs(area) > Math.abs(most) ? area : most }, 0)
            // Rings of two directions cancel where they overlap. Some letters of a font can run against the others,
            // so each letter is turned to run forward, and so is the ink of the pen.
            const first = this.rings.length
            this.rings.push(...(largest < 0 ? rings.map(reverseRing) : rings))
            this.ringsOf.push([first, this.rings.length])
        }

        let cursor = 0
        content.split(/\s+/).filter(Boolean).forEach((word, index) => {
            for (const char of word) this.chars.push({ char, word: index, glyph: placed[cursor]?.key === char ? cursor++ : -1 })
        })
        const firstOf = new Set(new Map([...this.chars].reverse().filter(({ glyph }) => glyph >= 0).map(({ word, glyph }) => [word, glyph])).values())

        // ── The ways ─────────────────────────────────────────────────────
        const letters = placed.map(({ key, source, dx, dy }, glyph) => {
            const ox = dx - left - source.x, oy = dy - top - source.y, { strokes, flares, inside } = letterOf(source.font, source.glyph, key)
            return {
                glyph, line: oy,
                inside: (x: number, y: number) => inside((x - ox) / this.size, (y - oy) / this.size) * this.size,
                strokes: strokes.map((stroke, index) => ({
                    // The ink of a dot runs out of the point of the pen.
                    points: (stroke.length > 1 ? stroke : [[stroke[0]![0], stroke[0]![1], stroke[0]![2] * 0.4] as const, stroke[0]!]).map(([x, y, r]) => [x * this.size + ox, y * this.size + oy, r * this.size] as const),
                    flares: flares.filter((flare) => flare.stroke === index).map(({ at, points }) => ({ at, points: points.map(([x, y]): Vec => [x * this.size + ox, y * this.size + oy]) })),
                })),
            }
        })
        // A hand writes the letters that it joins first, and then their dots and bars.
        interface Stroke { glyph: number; line: number; points: Step['points']; flares: readonly { at: number; points: readonly Vec[] }[]; joins: boolean }
        const order: Stroke[] = []
        const later: Stroke[] = []
        let lead: { points: Step['points']; skip: number } | null = null
        letters.forEach(({ glyph, line, strokes, inside }, index) => {
            const own = strokes.map(({ points, flares }, n): Stroke => {
                if (n > 0 || !lead) return { glyph, line, points, flares, joins: false }
                const { points: before, skip } = lead
                return { glyph, line, points: [...before, ...points.slice(skip)], flares: flares.map(({ at, points: shape }) => ({ at: before.length + Math.max(0, at - skip), points: shape })), joins: false }
            })
            lead = null
            const next = letters[index + 1], to = next?.strokes[0]?.points
            const join = (from: Stroke | undefined) => (from && next && to && !firstOf.has(glyph + 1) ? leadFrom(from.points[from.points.length - 1]!, to, inside, next.inside, this.size) : null)
            const early = join(own[0]), late = own.length > 1 && !early ? join(own[own.length - 1]) : null
            if (early) own[0]!.joins = true
            if (late) own[own.length - 1]!.joins = true
            if (late) order.push(...own)
            else {
                order.push(...own.slice(0, 1))
                later.push(...own.slice(1))
                if (!early) order.push(...later.splice(0))
            }
            lead = early ?? late
        })
        order.push(...later)

        let now = 0
        const step = (made: Omit<Step, 'from' | 'to' | 'when'>, times: readonly number[]) => {
            const length = times[times.length - 1]!
            this.firstStep[made.glyph] ??= this.steps.length
            this.lastStep[made.glyph] = this.steps.length
            this.steps.push({ ...made, when: times.map((time) => (length > 0 ? time / length : 0)), from: now, to: now += length })
        }
        order.forEach((stroke, index) => {
            const before = order[index - 1], { glyph, line, points } = stroke
            if (before && !before.joins) {
                const a = before.points[before.points.length - 1]!, b = points[0]!, far = Math.hypot(b[0] - a[0], b[1] - a[1]) / this.size
                const fresh = glyph !== before.glyph && firstOf.has(glyph), rest = !fresh ? 0 : Math.abs(line - before.line) > this.size * 0.7 ? LINE_REST : WORD_REST
                step({ glyph, points: [a, b], flares: null, lift: this.size * Math.min(0.2, 0.045 + far * 0.22 + (fresh ? 0.05 : 0)), lines: [before.line, line] }, [0, AIR + far * AIR_SPEED + rest])
            }
            const times = timesOf(points, this.size, !before?.joins, !stroke.joins), length = times[times.length - 1]!, run = Math.min(1, RUN / length)
            const flares = stroke.flares.map(({ at, points: shape }): Flare => {
                const from = Math.min(times[at]! / length, 1 - run)
                return { from, to: from + run, origin: [points[at]![0], points[at]![1]], points: shape }
            })
            step({ glyph, points, flares, lift: 0, lines: [line, line] }, times)
        })
        if (this.steps.length === 0) throw new Error(`handwriting: give the words to write. ${JSON.stringify(content)} has no letter that draws something`)
        this.seconds = now * PACE
        for (const made of this.steps) { made.from /= now; made.to /= now }

        this.layoutBox = node.layoutBox && [node.layoutBox[0] - left, node.layoutBox[1] - top, node.layoutBox[2] - left, node.layoutBox[3] - top]
        this.inkLayer = new Layer(this.rings, () => this.inked())
        this.penLayer = new Layer([], () => this.held())
        this.add(this.inkLayer, this.penLayer)
    }

    /** A copy has the part that is written now, and its own writing from there. */
    protected override [rebindCloneParts](copy: this): void {
        ;(copy as { progress: Value }).progress = new Progress(this.progress.value, copy)
        copy.last = null
        copy.inkLayer.draw = () => copy.inked()
        copy.penLayer.draw = () => copy.held()
    }

    private inked(): readonly Node[] {
        const part = Math.max(0, Math.min(1, this.progress.value))
        if (part <= 0) return []
        if (this.last?.part !== part) this.last = { part, node: new Node(this.ink(part)) }
        const { base } = this.last.node
        base.fill = this.get('fill')
        base.fillOpacity = this.get('fillOpacity')
        base.stroke = this.get('stroke')
        base.strokeOpacity = this.get('strokeOpacity')
        base.strokeWidth = this.get('strokeWidth')
        base.glow = this.get('glow')
        base.glowColor = this.get('glowColor')
        return [this.last.node]
    }

    private held(): readonly Node[] {
        const part = this.progress.value
        if (!this.pen || part <= 0 || part >= 1) return []
        const { step, share } = this.stepAt(part), tip = this.tip(part), [before, after] = step.lines
        // The point of the nib is the origin of the pen, however the film turned or scaled it. A hand leans with the height of its letters.
        const pen = this.pen.clone(), nib = apply(pen.localMatrix(), 0, 0), line = before + (after - before) * share * share * (3 - 2 * share)
        const holder = new Node().at(tip.x, tip.y - tip.lift)
        holder.add(pen.shift(-nib[0], -nib[1]))
        for (const part of pen.children) if (part.data['penShadow']) part.shift(tip.lift * 0.6 / (pen.base.sx || 1), tip.lift * 1.1 / (pen.base.sy || 1))
        holder.base.rotation = Math.max(-1.2, Math.min(0.6, (tip.y - line) / this.size)) * 0.06
        return [holder]
    }

    /** The step that a part of the writing is in. */
    private stepAt(part: number): { step: Step; index: number; share: number } {
        let low = 0, high = this.steps.length - 1
        while (low < high) { const mid = (low + high) >> 1; if (this.steps[mid]!.to < part) low = mid + 1; else high = mid }
        const step = this.steps[low]!
        return { step, index: low, share: Math.max(0, Math.min(1, (part - step.from) / (step.to - step.from))) }
    }

    /** The ink of a part of the writing, as one path in the coordinates of the object. */
    ink(part: number): Path {
        if (part <= 0) return []
        if (part >= 1) return this.rings
        const { index, share } = this.stepAt(part), out: Ring[] = []
        let first = index
        // A letter that is done is its outline. The others are the strokes that they have.
        this.lastStep.forEach((last, glyph) => {
            if (last < index) out.push(...this.rings.slice(...this.ringsOf[glyph]!))
            else first = Math.min(first, this.firstStep[glyph]!)
        })
        for (let i = first; i <= index; i++) if (this.lastStep[this.steps[i]!.glyph]! >= index) this.drawStroke(out, this.steps[i]!, i === index ? share : 1)
        return out
    }

    /** The ink of one stroke: a disc at each point, the room between two discs, and the flares that the pen has passed. */
    private drawStroke(out: Ring[], { points, when, flares }: Step, share: number): void {
        if (!flares) return
        const add = (ring: Ring) => out.push(signedArea(ring) >= 0 ? ring : reverseRing(ring))
        let before: readonly [number, number, number] | null = null
        for (let i = 0; i < points.length; i++) {
            let point = points[i]!, last = false
            if (when[i]! > share) {
                // The ink runs out of the point of the pen when it comes down.
                if (i === 0) { add(circlePath(point[0], point[1], Math.max(0.05, point[2] * share / when[0]!))[0]!); break }
                const a = points[i - 1]!, u = (share - when[i - 1]!) / (when[i]! - when[i - 1]!)
                point = [a[0] + (point[0] - a[0]) * u, a[1] + (point[1] - a[1]) * u, a[2] + (point[2] - a[2]) * u]
                last = true
            }
            add(circlePath(point[0], point[1], point[2])[0]!)
            if (before) {
                const dx = point[0] - before[0], dy = point[1] - before[1], d = Math.hypot(dx, dy)
                if (d > 1e-6) {
                    const nx = -dy / d, ny = dx / d
                    add(polyPath([[before[0] + nx * before[2], before[1] + ny * before[2]], [point[0] + nx * point[2], point[1] + ny * point[2]], [point[0] - nx * point[2], point[1] - ny * point[2]], [before[0] - nx * before[2], before[1] - ny * before[2]]], true)[0]!)
                }
            }
            before = point
            if (last) break
        }
        for (const { from, to, origin: [ox, oy], points: shape } of flares) {
            const k = Math.min(1, (share - from) / (to - from))
            if (k > 0) add(polyPath(shape.map(([x, y]): Vec => [ox + (x - ox) * k, oy + (y - oy) * k]), true)[0]!)
        }
    }

    /** Where the pen is at a part of the writing, in the coordinates of the object. */
    tip(part: number): PenPoint {
        const { step, share } = this.stepAt(part), { points, when } = step
        // Through the air, a hand starts and stops softly.
        const at = step.flares ? share : share * share * (3 - 2 * share)
        let i = 1
        while (i < points.length - 1 && when[i]! < at) i++
        const a = points[Math.max(0, i - 1)]!, b = points[Math.min(points.length - 1, i)]!, room = (when[i] ?? 0) - (when[i - 1] ?? 0), u = room > 0 ? Math.max(0, Math.min(1, (at - when[i - 1]!) / room)) : 0
        return { x: a[0] + (b[0] - a[0]) * u, y: a[1] + (b[1] - a[1]) * u, down: step.flares !== null, lift: step.lift * 16 * share * share * (1 - share) * (1 - share), angle: Math.atan2(b[1] - a[1], b[0] - a[0]) }
    }

    /**
     * The part of the writing that some words are: `progress` when the pen starts them and when it has written
     * them. With it, a film moves `progress` as a voice says the words. The words are letter for letter in the
     * text, and they start and end at the borders of words. Words that the text has at several places need an
     * occurrence: `range({ words: 'the', occurrence: 1 })`.
     */
    range(which: HandwritingWords): { from: number; to: number } {
        const words = typeof which === 'string' ? which : which?.words, occurrence = typeof which === 'string' ? undefined : which?.occurrence
        if (typeof words !== 'string' || words.trim() === '') throw new Error(`handwriting: range: give words of the text, or { words, occurrence }, not ${shown(words ?? which)}`)
        const needle = [...words].filter((char) => !/\s/.test(char)), { chars } = this, whole: number[] = []
        let inside = false
        const border = (at: number) => at === 0 || at === chars.length || chars[at]!.word !== chars[at - 1]!.word || !(inWord(chars[at]!.char) && inWord(chars[at - 1]!.char))
        for (let at = 0; at + needle.length <= chars.length; at++) {
            if (!needle.every((char, k) => chars[at + k]!.char === char)) continue
            if (border(at) && border(at + needle.length)) whole.push(at)
            else inside = true
        }
        if (whole.length === 0) throw new Error(`handwriting: range: the words ${shown(words)} are ${inside ? 'in the text only as a part of a word. A range starts and ends at the borders of words' : 'not in the text. Give words of the text, letter for letter'}`)
        if (occurrence !== undefined && !(Number.isInteger(occurrence) && occurrence >= 0 && occurrence < whole.length)) throw new Error(`handwriting: range: the words ${shown(words)} are at ${whole.length} ${whole.length === 1 ? 'place' : 'places'} of the text, and the first is occurrence 0. There is no occurrence ${shown(occurrence)}`)
        if (occurrence === undefined && whole.length > 1) throw new Error(`handwriting: range: the words ${shown(words)} are at ${whole.length} places of the text. Give more of the words around the place, or { words: ${shown(words)}, occurrence: 0 } for the first place`)
        const first = whole[occurrence ?? 0]!, glyphs = new Set(chars.slice(first, first + needle.length).map(({ glyph }) => glyph))
        const own = this.steps.filter((step) => step.flares && glyphs.has(step.glyph))
        if (own.length === 0) throw new Error(`handwriting: range: the words ${shown(words)} have no letter that draws something`)
        return { from: own[0]!.from, to: own[own.length - 1]!.to }
    }

    /**
     * Write the rest of the text. The default length is the seconds that an unhurried hand needs for what is not
     * written at this point of the timeline. In a `seq` after a motion of `progress`, give the duration.
     */
    write(options: AnimOptions = {}): Anim {
        return this.progress.to(1, { ease: linear, ...options, duration: options.duration ?? Math.max(0.1, this.seconds * (1 - this.progress.value)) })
    }

    /** The verbs `write(note)` and `draw(note)` write the text as its method does. */
    override [writeBy](options: AnimOptions): Anim {
        return this.write(options)
    }

    /** Put a pen at the point of the writing while the text is written. The origin of the pen is the point of its nib, as in `dipPen()`. The pen can be turned and scaled first. */
    hold(pen: Node): this {
        this.pen = oneNode('hold', pen, 'the pen')
        return this
    }
}

/** A text that a pen writes, letter by letter, along the middle of each stroke. See `Handwriting`. */
export function handwriting(content: string, options: HandwritingOptions = {}): Handwriting {
    return new Handwriting(content, options)
}

export interface DipPenOptions {
    /** The length of the pen, from the point of its nib to the end of its holder. Defaults to 420. */
    length?: number
    /** The way that the pen leans, as the angle of its holder from the nib, in radians. Defaults to up and to the right. */
    angle?: number
    /** The color of the holder. */
    color?: string
    /** The color of the nib. */
    nib?: string
}

/** A pen with a steel nib and a wooden holder. Its origin is the point of the nib, so it can write. */
export function dipPen(options: DipPenOptions = {}): Node {
    const length = options.length ?? 420, angle = options.angle ?? -0.95, wood = options.color ?? '#5a3217', steel = options.nib ?? '#c9ccd6'
    const k = length / 420, c = Math.cos(angle), s = Math.sin(angle)
    const P = (along: number, side: number): [number, number] => [(along * c - side * s) * k, (along * s + side * c) * k]
    const across = (along: number, half: number, stops: readonly (readonly [number, string])[]) => linearGradient(P(along, -half), P(along, half), stops.map(([u, color]) => [u, color] as [number, string]))
    const shape = (points: readonly (readonly [number, number])[], paint: ReturnType<typeof linearGradient> | string) => {
        const node = new Node(polyPath(points.map(([a, b]) => P(a, b)), true))
        return node.fill(paint as ColorInput)
    }
    const taper = (from: number, to: number, half: (u: number) => number, n = 18): [number, number][] => [
        ...Array.from({ length: n + 1 }, (_, i) => { const u = i / n; return [from + (to - from) * u, half(u)] as [number, number] }),
        ...Array.from({ length: n + 1 }, (_, i) => { const u = 1 - i / n; return [from + (to - from) * u, -half(u)] as [number, number] }),
    ]
    const pen = new Node()
    // The shadow on the paper is under the pen and gives its height. It starts at the nib, and `hold()` moves it away when the pen is in the air.
    const shade = new Node(polyPath(taper(0, 400, (u) => 0.6 + u * 10).map(([a, b]) => { const [x, y] = P(a, b); return [x * 0.96 + a * 0.075 * k, y * 0.62 + a * 0.03 * k] as [number, number] }), true)).fill('#000000', 0.16)
    shade.data['penShadow'] = true
    pen.add(shade)
    pen.add(shape(taper(0, 64, (u) => 0.5 + 8.5 * Math.pow(Math.sin(Math.min(1, u * 1.02) * Math.PI / 2), 1.25)), across(40, 9, [[0, '#6d707c'], [0.3, '#ffffff'], [0.55, steel], [1, '#5b5e69']])))
    pen.add(new Node(polyPath([P(3, 0), P(36, 0)])).stroke('#3b3d46', 1.3 * k), new Node(circlePath(...P(38, 0), 2.6 * k)).fill('#2c2e36'))
    pen.add(shape(taper(58, 92, (u) => 9.6 + 1.2 * Math.sin(u * Math.PI)), across(74, 11, [[0, '#7a5a1e'], [0.28, '#f7dc94'], [0.6, '#c79a3f'], [1, '#6a4a14']])))
    pen.add(shape(taper(90, 420, (u) => 10.5 - 2.4 * Math.sin(u * 1.2) + (u > 0.94 ? -(u - 0.94) * 90 : 0)), across(240, 11, [[0, '#24130a'], [0.22, wood], [0.36, '#b98455'], [0.5, wood], [1, '#1b0e07']])))
    return objectName(pen, 'dip pen')
}
