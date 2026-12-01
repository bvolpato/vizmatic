/** What a viewer cannot see or read, found in the state of a table and in its picture. `vizmatic check` asks for it. */
import { luminance, text as textNode, type CameraView, type FontFamily } from '../stage'
import type { TableAtom } from './atoms'
import { poseOf } from './camera'
import type { TableLook } from './looks'
import type { Type, Weight } from './measure'
import { PX, seenBy } from './project'
import { shapesOf, type BodyShape, type Shapes, type TextShape, type Vec3 } from './shapes'
import type { Pictures, State } from './state'
import type { TableKind } from './things'

export interface Guarded {
    pictures: Pictures
    look: TableLook
    type: Type
    cap: number
    /** The view that is drawn: its layout is judged. */
    view: 'solid' | 'flat'
    from: number
    to: number
    safe: { side: number; top: number; bottom: number }
    /** The table is on the screen after its first and its last moment too, so that a text can be there for longer. */
    open: readonly [before: boolean, after: boolean]
}
/** A finding, or a note, which says what cannot be judged well and stops nothing. The box is in stage pixels from the middle of the frame. */
export interface TableFinding { severity: 'error' | 'warning' | 'note'; message: string; time: number; until: number; x: number; y: number; width: number; height: number; text?: string; other?: string }

const FPS = 30
/** A thing that is there for fewer frames than this is a flash, and so is a gap. */
const LEAST_FRAMES = 4
/** The least size of a text and of data in stage pixels. What a shot shows smaller than that is a note, and what it shows smaller than data is an error. */
const LEAST_SIZE = 44, LEAST_DATA = 30
const MOST_WORDS = 12, MOST_MEANS = 14, LEAST_SECONDS = 2
/** Seconds that a fault must last, so that what passes on its way is none. */
const LASTS = 0.4, WORDS_LAST = 0.6
/** A text that has this part of another one under it, and the part of a text that can be hidden. */
const COVERS = 0.12, HIDES = 0.1
/** What a viewer reads as text. The words of blocks, rows and bars are the data. */
const READ: readonly TableKind[] = ['label', 'heading', 'card', 'bracket', 'paper'], DATA: readonly TableKind[] = ['block', 'row', 'table', 'plate', 'socket']
/** A text that is more out of focus than this, in pixels, or faster than this, in pixels a second, cannot be read. */
const MOST_BLUR = 3, MOST_SPEED = 260

interface Rect { x0: number; y0: number; x1: number; y1: number }
const area = (r: Rect): number => Math.max(0, r.x1 - r.x0) * Math.max(0, r.y1 - r.y0)
const common = (a: Rect, b: Rect): number => area({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) })
const boxOf = (r: Rect) => ({ x: r.x0, y: r.y0, width: r.x1 - r.x0, height: r.y1 - r.y0 })
const two = (v: number): string => String(Math.round(v * 100) / 100)
const quoted = (text: string): string => JSON.stringify(text.length > 48 ? `${text.slice(0, 45)}...` : text)
const wordsIn = (text: string): number => text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length
const plain = (text: string): string => text.replace(/[-+−]?\d+(?:[.,]\d+)*/g, '#')
const readable = (text: string): boolean => /[\p{L}\p{N}]/u.test(text)

/** A text as the camera sees it. */
interface Read { key: string; of: string; atom: TableAtom; kind: TableKind; text: string; size: number; own: number; a: number; rect: Rect; blur: number; over: boolean; means: boolean; order: number; corners: TextShape['corners'] | null; bright: number; /** Its place in the list of the state. */ rank: number }
interface Scene { eye: Vec3; seen: ReturnType<typeof seenBy>; texts: Read[]; bodies: { shape: BodyShape; rect: Rect | null }[]; strokes: Shapes['strokes'] }

/** The camera that the view has. The flat view is that of the whole picture from above, so its layout is that of the film. */
function cameraOf({ pose, pan, view }: State, flat: boolean): CameraView {
    if (flat) { const home = poseOf('wide', null, {}, null).pose as CameraView; return { ...home, lens: home.lens * view.zoom, center: [-view.x * view.zoom, -view.y * view.zoom] } }
    const move = (v: readonly number[]): [number, number, number] => [v[0]! - pan / PX, v[1]!, v[2]!]
    return { ...pose, eye: move(pose.eye), target: move(pose.target), focus: typeof pose.focus === 'number' ? pose.focus : move(pose.focus) }
}

function sceneOf(state: State, { look, type, cap, view }: Pick<Guarded, 'look' | 'type' | 'cap' | 'view'>): Scene {
    const pose = cameraOf(state, view === 'flat'), seen = seenBy(pose), texts: Read[] = [], counts = new Map<string, number>()
    const { texts: shapes, bodies, strokes } = shapesOf(view === 'flat' ? { ...state, pose } : state, look, cap, (text, size, weight) => type.wide(text, size, weight))
    const rectOf = (corners: readonly Vec3[]): { rect: Rect; blur: number } | null => {
        const points = corners.flatMap((corner) => { const p = seen(corner); return p ? [p] : [] })
        if (points.length < corners.length) return null
        return { rect: { x0: Math.min(...points.map((p) => p.x)), y0: Math.min(...points.map((p) => p.y)), x1: Math.max(...points.map((p) => p.x)), y1: Math.max(...points.map((p) => p.y)) },
            blur: view === 'flat' ? 0 : Math.min(...points.map((p) => p.blur)) }
    }
    shapes.forEach(({ of, atom, text, corners, a, size, bright, order: rank }, order) => {
        const at = rectOf(corners)
        if (!at) return
        const n = (counts.get(atom.id) ?? 0) + 1, live = atom.atom === 'words' && atom.live, mid = (u: Vec3, v: Vec3): Vec3 => [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2, (u[2] + v[2]) / 2]
        counts.set(atom.id, n)
        // How high it is in its middle: the box of a text that is turned is higher.
        const low = seen(mid(corners[0], corners[1])), high = seen(mid(corners[2], corners[3])), tall = low && high ? Math.hypot(high.x - low.x, high.y - low.y) : at.rect.y1 - at.rect.y0
        texts.push({ key: `${atom.id}/${n}|${live ? '' : plain(text)}`, of, atom, kind: atom.kind, text, size: tall / cap, own: size, a, ...at, over: false,
            means: atom.atom === 'words' && (atom.means ?? false), order, corners, bright, rank })
    })
    for (const atom of state.atoms) if (atom.atom === 'words' && atom.over) {
        const high = atom.size * 0.78
        texts.push({ key: `${atom.id}|${plain(atom.text)}`, of: atom.of, atom, kind: atom.kind, text: atom.text, size: atom.size, own: atom.size, a: atom.a,
            rect: { x0: atom.x - atom.w / 2, y0: atom.y - high / 2, x1: atom.x + atom.w / 2, y1: atom.y + high / 2 }, blur: 0, over: true, means: atom.means ?? false,
            order: 1e6, corners: null, bright: 0, rank: 1e6 })
    }
    return { eye: pose.eye as Vec3, seen, texts, strokes, bodies: bodies.map((shape) => ({ shape, rect: rectOf(shape.corners)?.rect ?? null })) }
}

/** The part of a text that a body is before. */
function hiddenBy({ shape, rect }: Scene['bodies'][number], one: Read, eye: Vec3): number {
    const { corners } = one
    if (!corners || shape.of === one.of || shape.a < 0.6 || !rect || common(rect, one.rect) <= 0) return 0
    const [a, b, c, d] = corners, places = 21
    let n = 0
    for (let i = 0; i < 7; i++) for (let j = 0; j < 3; j++) {
        const u = (i + 0.5) / 7, v = (j + 0.5) / 3, at = [0, 1, 2].map((k) => (a[k]! * (1 - u) + b[k]! * u) * (1 - v) + (c[k]! * (1 - u) + d[k]! * u) * v) as unknown as Vec3
        if (shape.hides(eye, at) || shape.order > one.rank && shape.holds(at)) n++
    }
    return n / places
}

/** A fault that lasts: the frames in a row in which it is there. */
class Runs {
    private readonly open = new Map<string, { from: number; to: number; first: Omit<TableFinding, 'time' | 'until'> }>()
    private readonly done: { from: number; to: number; first: Omit<TableFinding, 'time' | 'until'> }[] = []
    constructor(private readonly seconds: number) {}
    see(key: string, frame: number, make: () => Omit<TableFinding, 'time' | 'until'>, step = 1): void {
        const run = this.open.get(key)
        if (run && frame - run.to <= step) { run.to = frame; return }
        if (run) this.done.push(run)
        this.open.set(key, { from: frame, to: frame, first: make() })
    }
    /** One finding for each fault: its first stretch that is long enough. */
    found(): TableFinding[] {
        const seen = new Set<string>()
        return [...this.done, ...this.open.values()].filter(({ from, to }) => (to - from) / FPS >= this.seconds).sort((a, b) => a.from - b.from).flatMap(({ from, to, first }) => {
            if (seen.has(first.message)) return []
            seen.add(first.message)
            return [{ ...first, time: from / FPS, until: to / FPS }]
        })
    }
}

/** The characters of a text that the font does not have. */
const missing = new Map<string, string>()
function notIn(text: string, font: FontFamily): string {
    return [...new Set(text.replace(/\s/g, ''))].filter((char) => {
        const key = `${font}|${char}`
        let known = missing.get(key)
        if (known === undefined) missing.set(key, known = textNode(char, { font }).chars.some((leaf) => leaf.data['missingGlyph']) ? 'no' : 'yes')
        return known === 'no'
    }).join('')
}

/** How much wider a text is than what it is on, or 0. In the layout, so no camera changes it. */
function tooWide(atom: TableAtom, type: Type): { text: string; by: number }[] {
    const wide = (text: string, size: number, weight: Weight) => type.wide(text, size, weight)
    if (atom.atom === 'words') return atom.room ? [{ text: atom.text, by: Math.max(atom.room[0] - (atom.x - atom.w / 2), atom.x + atom.w / 2 - atom.room[1]) }] : []
    if (atom.atom !== 'slab') return []
    return atom.prints.filter(({ a }) => a > 0.9).map(({ text, size, weight, dx, room }) => { const half = wide(text, size, weight) / 2; return { text,
        by: room === undefined ? Math.abs(dx) + half - atom.w / 2 : half - room } })
}

interface Life { first: number; last: number; read: number; text: string; rect: Rect; kind: TableKind; of: string }

export function findingsOf(guarded: Guarded): TableFinding[] {
    const { pictures, look, type, from, to, safe, open, view } = guarded, out: TableFinding[] = [], flat = view === 'flat'
    const born = new Map<string, number>(), gone = new Map<string, number>(), lives = new Map<string, Life>(), ended: Life[] = [], definitions = new Map<string,
        { text: string; first: number; last: number; rect: Rect }>()
    const sizes = new Map<string, { of: string; size: number; own: number; text: string; first: number; last: number; rect: Rect; kind: TableKind }>()
    const outside = new Runs(LASTS), covered = new Runs(LASTS), crowded = new Runs(WORDS_LAST), strange = new Map<string, TableFinding>()
    let last = new Set<string>()
    const n0 = Math.ceil(from * FPS - 1e-6), n1 = Math.ceil(to * FPS - 1e-6) - 1
    for (let n = n0; n <= n1; n++) {
        const time = Math.max(from, n / FPS), state = pictures.at(time), scene = sceneOf(state, guarded), { texts, eye } = scene,
            ids = new Set(state.atoms.filter((atom) => atom.a > 0.15).map((atom) => atom.of))
        // What flashes.
        const flash = { severity: 'error' as const, until: n / FPS, x: 0, y: 0, width: 0, height: 0 }
        for (const id of ids) if (!last.has(id)) {
            const g = gone.get(id)
            if (g !== undefined && n - g < LEAST_FRAMES) out.push({ ...flash,
                message: `${quoted(id)} is gone for ${n - g} ${n - g === 1 ? 'frame' : 'frames'}, and then it is back. A viewer sees a flash. Let it stay, or leave it away for longer.`,
                time: g / FPS })
            born.set(id, n)
        }
        for (const id of last) if (!ids.has(id)) {
            const b = born.get(id)!
            if (b > n0 && n - b < LEAST_FRAMES) out.push({ ...flash,
                message: `${quoted(id)} is there for ${n - b} ${n - b === 1 ? 'frame' : 'frames'}. A viewer sees a flash. Give it ${LEAST_FRAMES} frames or more at 30 frames a second, or leave it out.`,
                time: b / FPS })
            gone.set(id, n)
        }
        last = ids
        // How long a text stands, how large it gets, and if the font has it.
        const shown = texts.filter(({ a }) => a > 0.5), now = new Set<string>()
        for (const one of shown) {
            const place = `${one.of}|${one.key.slice(0, one.key.indexOf('|'))}`, name = `${place}|${plain(one.text)}`
            if (READ.includes(one.kind)) {
                // A text that is typed is one text: each is the start of the next.
                let life = lives.get(name), grown = false
                if (!life) for (const [key, other] of lives) if (key.startsWith(`${place}|`) && one.text.startsWith(other.text)) { lives.delete(key); lives.set(name,
                    life = other); other.text = one.text; grown = true; break }
                now.add(name)
                const cx = (one.rect.x0 + one.rect.x1) / 2, cy = (one.rect.y0 + one.rect.y1) / 2,
                    fast = life ? Math.hypot(cx - (life.rect.x0 + life.rect.x1) / 2, cy - (life.rect.y0 + life.rect.y1) / 2) * FPS : 0
                const read = one.blur < MOST_BLUR && (fast < MOST_SPEED || grown) && Math.abs(cx) < 960 && Math.abs(cy) < 540 ? 1 : 0
                if (life) { life.last = n; life.read += read; life.rect = one.rect }
                else lives.set(name, { first: n, last: n, read, text: one.text, rect: one.rect, kind: one.kind, of: one.of })
                if (one.means && !definitions.has(one.of)) definitions.set(one.of, { text: one.text, first: n, last: n, rect: one.rect })
            }
            const known = sizes.get(name)
            if (!known) sizes.set(name, { of: one.of, size: one.size, own: one.own, text: one.text, first: n, last: n, rect: one.rect, kind: one.kind })
            else { known.size = Math.max(known.size, one.size); known.own = Math.max(known.own, one.own); known.last = n }
            const bad = strange.has(`glyph ${one.of}`) ? '' : notIn(one.text, look.font)
            if (bad) strange.set(`glyph ${one.of}`,
                { severity: 'error',
                    message: `The text ${quoted(one.text)} of ${quoted(one.of)} has ${[...bad].map((char) => JSON.stringify(char)).join(', ')}, which the font ${look.font} does not have. It is drawn as an empty box. Write it in other words, or give the table another font.`,
                    time, until: time, ...boxOf(one.rect), text: one.text })
        }
        for (const atom of state.atoms) if (atom.a > 0.9) for (const { text, by } of tooWide(atom, type)) if (by > 3 && !strange.has(`wide ${atom.id}|${plain(text)}`)) {
            const rect = texts.find((one) => one.of === atom.of && one.text === text)?.rect ?? { x0: 0, y0: 0, x1: 0, y1: 0 }
            strange.set(`wide ${atom.id}|${plain(text)}`,
                { severity: 'error',
                    message: `The text ${quoted(text)} of ${quoted(atom.of)} is ${Math.ceil(by)} px wider than the room that it has. Make what it is on wider, give it a smaller size, or say it with less.`,
                    time, until: time, ...boxOf(rect), text })
        }
        for (const [name, life] of lives) if (!now.has(name)) { ended.push(life); lives.delete(name) }
        if (state.moving) continue
        // Too many words at one time.
        const said = shown.filter((one) => READ.includes(one.kind) && !one.means), many = said.reduce((sum, { text }) => sum + wordsIn(text), 0)
        if (many > MOST_WORDS) crowded.see('words', n,
            () => ({ severity: 'warning',
                message: `${many} words of text are on the picture at one time: ${said.map(({ text }) => quoted(text)).join(', ')}. Show ${MOST_WORDS} or fewer: take one away before the next one comes.`,
                x: -960, y: -540, width: 1920, height: 1080 }))
        if ((n - n0) % 3 !== 0) continue
        for (const one of texts) if (one.a >= 0.6) judge(one, scene, state, n, eye)
    }

    function judge(one: Read, { texts, bodies, strokes, seen }: Scene, state: State, n: number, eye: Vec3): void {
        const { x0, y0, x1, y1 } = one.rect, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, near = state.view.zoom > 1.05, socket = one.kind === 'socket'
        // In a near picture, what is beside it is cut by the frame. Is it the thing that we look at? A viewer knows.
        const away = Math.abs(cx) > 960 || Math.abs(cy) > 540
        if (!(near && (away || !READ.includes(one.kind))) && (x0 < -safe.side || x1 > safe.side || y0 < -safe.top || y1 > safe.bottom)) {
            const side = x0 < -safe.side ? `${Math.ceil(-safe.side - x0)} px to the left` : x1 > safe.side ? `${Math.ceil(x1 - safe.side)} px to the right` : y0 < -safe.top ? `${Math.ceil(-safe.top - y0)} px up` : `${Math.ceil(y1 - safe.bottom)} px down`
            outside.see(one.key, n,
                () => ({ severity: near ? 'note' : 'error',
                    message: `The text ${quoted(one.text)} of ${quoted(one.of)} goes out of the part of the frame that can be read, ${side}. Move it, make it smaller, or give the table another safe area.`,
                    ...boxOf(one.rect), text: one.text }),
                3)
        }
        if (socket || away) return
        let hidden = 0
        for (const body of one.over ? [] : bodies) {
            const part = hiddenBy(body, one, eye)
            hidden = Math.max(hidden, part)
            if (part > HIDES) covered.see(`${one.key}#${body.shape.of}`, n,
                () => ({ severity: 'error',
                    message: `${quoted(body.shape.of)} covers the text ${quoted(one.text)} of ${quoted(one.of)}. Move one of them, take one away before the other comes, or give the shot another camera.`,
                    ...boxOf(one.rect), text: one.text }),
                3)
        }
        if (hidden > 0.6) return
        for (const other of texts) {
            if (other.order <= one.order && !(other.order === one.order && other.key > one.key) || other === one || other.a < 0.6 || other.kind === 'socket') continue
            if (common(one.rect, other.rect) <= COVERS * Math.min(area(one.rect), area(other.rect)) || bodies.some((body) => hiddenBy(body, other, eye) > 0.6)) continue
            covered.see(`${one.key}~${other.key}`, n,
                () => ({ severity: 'error',
                    message: `The texts ${quoted(one.text)} and ${quoted(other.text)} are on each other. Move one of them, or take one away before the other comes.`,
                    ...boxOf(one.rect), text: one.text, other: other.text }),
                3)
        }
        // A line through a text, but for its own, and for one that is behind what the text is on.
        const inner: Rect = { x0: x0 + (x1 - x0) * 0.06, x1: x1 - (x1 - x0) * 0.06, y0: y0 + (y1 - y0) * 0.18, y1: y1 - (y1 - y0) * 0.18 }
        for (const stroke of strokes) {
            if (stroke.of === one.of || stroke.a < 0.5 || !['arrow', 'ring', 'label', 'beam'].includes(stroke.atom.kind)) continue
            const through = stroke.places.filter((place) => { const p = seen(place); return p !== null && p.x > inner.x0 && p.x < inner.x1 && p.y > inner.y0 && p.y < inner.y1 && !bodies.some(({ shape }) => shape.a > 0.6 && shape.hides(eye,
                place)) })
            if (through.length < 2) continue
            const beam = stroke.atom.kind === 'beam'
            covered.see(`${one.key}/${stroke.of}`, n,
                () => ({ severity: beam ? 'note' : 'error',
                    message: `${quoted(stroke.of)} goes through the text ${quoted(one.text)} of ${quoted(one.of)}. ${beam ? 'Look if it can be read.' : 'Let it go another way, or move the text.'}`,
                    ...boxOf(one.rect), text: one.text }),
                3)
        }
    }

    for (const life of lives.values()) if (!(open[1] && life.last >= n1)) ended.push(life)
    const brief = new Set<string>()
    for (const { first, last: until, read, text, rect, of, kind } of ended) {
        const seconds = read / FPS, there = (until - first + 1) / FPS
        if (seconds >= LEAST_SECONDS - 0.02 || open[0] && first <= n0 || [...text].length < 2 || !/\p{L}{2}/u.test(text) || brief.has(of)) continue
        brief.add(of)
        const others = ended.filter((life) => life.of === of && life.text !== text && life.read / FPS < LEAST_SECONDS - 0.02).length
        out.push({ severity: 'error',
            message: `The ${kind} ${quoted(text)} can be read for ${two(seconds)} s${others > 0 ? `, and so can ${others} other ${others === 1 ? 'text' : 'texts'} of it` : ''}${there - seconds > 0.3 ? `, and it is there for ${two(there)} s: in the rest of the time the camera moves fast, or it is out of focus or of the frame` : ''}. A viewer needs ${LEAST_SECONDS} s or more to read it two times. Let it come before, or go later.`,
            time: first / FPS, until: until / FPS, ...boxOf(rect), text })
    }
    const small = new Map<string, TableFinding>()
    for (const { of, size, own, text, first, last: until, rect, kind } of sizes.values()) {
        const least = DATA.includes(kind) ? LEAST_DATA : LEAST_SIZE, at = { time: first / FPS, until: until / FPS, ...boxOf(rect), text }, px = Math.round(size)
        if (!readable(text) || size >= least - 0.5) continue
        if (Math.max(own, size) < least - 0.5 || size < LEAST_DATA - 0.5) out.push({ severity: 'error',
            message: `The text ${quoted(text)} of a ${kind} is ${px} px at the most, and ${least} px is the least that a viewer can read on a phone. Give it a larger size${own >= least ? ', or a nearer shot' : ''}.`,
            ...at })
        else if (!flat && !small.has(of)) small.set(of,
            { severity: 'note',
                message: `The text ${quoted(text)} of a ${kind} has ${Math.round(own)} px, and this camera shows it with ${px} px. ${least} px is the least that a viewer can read on a phone. A nearer shot or a larger size helps.`,
                ...at })
    }
    // A definition is what its thing says, in all its lines.
    for (const [id, d] of definitions) {
        const lines = pictures.at(d.first / FPS).atoms.flatMap((atom) => (atom.atom === 'words' && atom.of === id && atom.means ? [atom.text] : [])).join(' '), count = wordsIn(lines)
        if (count > MOST_MEANS) out.push({ severity: 'error', message: `The definition ${quoted(lines)} has ${count} words. Say it in ${MOST_MEANS} words or fewer.`,
            time: d.first / FPS, until: d.last / FPS, ...boxOf(d.rect), text: lines })
    }
    return [...out, ...small.values(), ...strange.values(), ...outside.found(), ...covered.found(), ...crowded.found()].sort((a, b) => a.time - b.time)
}

// ── In the picture ──────────────────────────────────────────────────────────

/** The least contrast of a text with what is behind it, as the guides for the web count it. The soft edges of small letters take a part of it. */
const LEAST_CONTRAST = 4.5, EDGES = 0.95
/** An ink that is brighter than this is pale. */
const PALE = 0.18
/** With fewer pixels than this, the contrast of a text is a guess. */
const FEW = 420
/** A text is looked at so often. */
const EACH = 0.5

/** The moments at which the picture of a table is looked at: each text of it at each half second, and in the middle of its time. What did not change is looked at one time. */
export function looksAt({ pictures, from, to }: Pick<Guarded, 'pictures' | 'from' | 'to'>): number[] {
    const out = new Set<number>(), lives = new Map<string, { first: number; last: number }>(), frame = (t: number) => Math.round(t * FPS) / FPS
    let before = ''
    for (let t = from + EACH / 2; t < to; t += EACH) {
        const time = frame(t), state = pictures.at(time)
        if (state.moving || time >= to) continue
        const now = JSON.stringify([state.i, state.view, state.spot.amount > 0.01 ? state.spot : 0, pictures.lightOf(time), state.atoms],
            (_, v: unknown) => (typeof v === 'number' ? Math.round(v * 50) / 50 : v))
        if (now !== before) out.add(time)
        before = now
    }
    // A text that is there for a short time can be between two of them.
    for (let n = Math.ceil(from * FPS); n < to * FPS; n += 3) {
        const state = pictures.at(n / FPS)
        for (const atom of state.atoms) if (!state.moving && (atom.atom === 'words' || atom.atom === 'slab') && atom.a > 0.95) { const key = atom.id,
            life = lives.get(key); if (life) life.last = n; else lives.set(key, { first: n, last: n }) }
        for (const [key, { first, last }] of lives) if (last < n - 3 || n + 3 >= to * FPS) { if (last - first < 2 * EACH * FPS) out.add(frame((first + last) / 2 / FPS)); lives.delete(key) }
    }
    return [...out].filter((t) => t >= from && t < to).sort((a, b) => a - b)
}

/** The texts of a moment that are too much like what is behind them, measured on its picture. */
export function darkTexts(guarded: Guarded, time: number, { width, height, data }: { readonly width: number; readonly height: number; readonly data: ArrayLike<number> }): TableFinding[] {
    if (time < guarded.from || time >= guarded.to) return []
    const { pictures } = guarded, state = pictures.at(time)
    if (state.moving) return []
    const scene = sceneOf(state, guarded), k = width / 1920, out: TableFinding[] = [], spot = state.spot.amount > 0.5, pale = pictures.lightOf(time).dark < 0.5
    for (const one of scene.texts) {
        const { x0, y0, x1, y1 } = one.rect
        if (one.over || one.kind === 'socket' || one.a < 0.95 || one.blur > MOST_BLUR || one.size < 24 || Math.abs((x0 + x1) / 2) > 900 || Math.abs((y0 + y1) / 2) > 500 || !readable(one.text)) continue
        // What the light is not on is dark on purpose, and what is behind a body is another finding.
        if (spot && !pictures.litAt(time).now?.some((id) => id === one.of || id.startsWith(`${one.of}.`))) continue
        if (scene.bodies.some((body) => hiddenBy(body, one, scene.eye) > 0)) continue
        const px0 = Math.max(0, Math.round((x0 + 960) * k)), px1 = Math.min(width - 1, Math.round((x1 + 960) * k)), py0 = Math.max(0, Math.round((y0 + 540) * k)),
            py1 = Math.min(height - 1, Math.round((y1 + 540) * k)), light: number[] = []
        for (let y = py0; y <= py1; y++) for (let x = px0; x <= px1; x++) { const o = (y * width + x) * 4; light.push(luminance([data[o]!, data[o + 1]!, data[o + 2]!, 1])) }
        if (light.length < 12) continue
        light.sort((a, b) => a - b)
        // The darkest pixels of a pale ink on a pale table are the sides and the shadows of its letters.
        const low = light[Math.floor(light.length * (pale && one.bright > PALE ? 0.1 : 0.02))]!, high = light[Math.floor(light.length * 0.98)]!, contrast = (high + 0.05) / (low + 0.05)
        // A letter that is some pixels wide has soft edges all over.
        if (contrast < LEAST_CONTRAST * EDGES) out.push({ severity: light.length < FEW ? 'note' : 'error',
            message: `The text ${quoted(one.text)} of ${quoted(one.of)} has too little contrast with what is behind it, measured on the picture: ${two(contrast)}, and ${LEAST_CONTRAST} is the least that can be read on a phone. Give it another ink, or the picture another light, or move what is over it.`,
            time, until: time, ...boxOf(one.rect), text: one.text })
    }
    return out
}
