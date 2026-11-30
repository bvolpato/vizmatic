/** What a viewer cannot see or read, found in the state of a table. `vizmatic check` asks for it. */
import type { Type } from './measure'
import type { TableLook } from './looks'
import { shapesOf } from './pack'
import { PX, seenBy } from './project'
import type { Pictures, State } from './state'
import type { TableKind } from './things'

export interface Guarded { pictures: Pictures; look: TableLook; type: Type; cap: number; from: number; to: number; safe: { side: number; top: number; bottom: number }; /** The times in which the table is on the screen before and after them, so that a text can be longer there than the table sees. */ open: readonly [before: boolean, after: boolean] }
/** A finding, with its box in stage pixels from the middle of the frame. */
export interface TableFinding { severity: 'error' | 'warning'; message: string; time: number; until: number; x: number; y: number; width: number; height: number; text?: string; other?: string }

const FPS = 30
/** A thing that is there for fewer frames than this is a flash, and so is a gap. */
const LEAST_FRAMES = 4
const LEAST_SIZE = 44, LEAST_DATA = 30, MOST_WORDS = 12, MOST_MEANS = 14, LEAST_SECONDS = 2
/** Seconds that a fault must last, so that what passes on its way is none. */
const LASTS = 0.4, WORDS_LAST = 0.6
/** A text that covers this part of another one, or is covered by a body. */
const COVERS = 0.12
/** What a viewer reads as text. The words of blocks, rows and bars are the data. */
const READ: readonly TableKind[] = ['label', 'heading', 'card', 'bracket', 'paper']
/** A text that is more out of focus than this, in pixels, or faster than this, in pixels a second, cannot be read. */
const MOST_BLUR = 3, MOST_SPEED = 260

interface Rect { x0: number; y0: number; x1: number; y1: number }
interface Read { key: string; of: string; kind: TableKind; text: string; size: number; a: number; rect: Rect; blur: number; label: boolean; means: boolean; order: number; over: boolean; socket: boolean; /** How near it is to the camera. */ near: number }
const area = (r: Rect): number => Math.max(0, r.x1 - r.x0) * Math.max(0, r.y1 - r.y0)
const common = (a: Rect, b: Rect): number => area({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) })
const two = (v: number): string => String(Math.round(v * 100) / 100)
const quoted = (text: string): string => JSON.stringify(text.length > 48 ? `${text.slice(0, 45)}...` : text)
const wordsIn = (text: string): number => text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length
const plain = (text: string): string => text.replace(/[-+−]?\d+(?:[.,]\d+)*/g, '#')

/** The texts of a state with their places on the picture as the camera sees them, and the bodies that can cover them. */
function readsOf(state: State, { look, type, cap }: Pick<Guarded, 'look' | 'type' | 'cap'>): { texts: Read[]; bodies: { of: string; rect: Rect; near: number; a: number; kind: TableKind; order: number }[] } {
    const shift = (v: readonly number[]): [number, number, number] => [v[0]! - state.pan / PX, v[1]!, v[2]!], pose = { ...state.pose, eye: shift(state.pose.eye), target: shift(state.pose.target), focus: shift(state.pose.focus as readonly number[]) }, seen = seenBy(pose), texts: Read[] = [], bodies: { of: string; rect: Rect; near: number; a: number; kind: TableKind; order: number }[] = [], counts = new Map<string, number>()
    shapesOf(state, look, cap, (text, size, weight) => type.wide(text, size, weight)).forEach(({ of, atom, text, corners, a = atom.a }, order) => {
        const points = corners.flatMap((corner) => { const p = seen(corner); return p ? [p] : [] })
        if (points.length < corners.length) return
        const rect: Rect = { x0: Math.min(...points.map((p) => p.x)), y0: Math.min(...points.map((p) => p.y)), x1: Math.max(...points.map((p) => p.x)), y1: Math.max(...points.map((p) => p.y)) }, near = Math.min(...corners.map(([x, y, z]) => Math.hypot(x - pose.eye[0], y - pose.eye[1], z - pose.eye[2])))
        if (text === '') { bodies.push({ of, rect, near, a: atom.a, kind: atom.kind, order }); return }
        const words = atom.atom === 'words' ? atom : null, k = `${atom.id}`, n = (counts.get(k) ?? 0) + 1
        counts.set(k, n)
        texts.push({ key: `${atom.id}/${n}|${words?.live ? '' : plain(text)}`, of, kind: atom.kind, text, size: words ? words.size * Math.min(1.3, (rect.y1 - rect.y0) / (words.size * cap)) : (rect.y1 - rect.y0) / cap, a, rect, blur: Math.min(...points.map((p) => p.blur)), label: READ.includes(atom.kind), means: words?.means ?? false, order, over: false, socket: atom.kind === 'socket', near })
    })
    for (const atom of state.atoms) if (atom.atom === 'words' && atom.over) { const high = atom.size * 0.78; texts.push({ key: `${atom.id}|${plain(atom.text)}`, of: atom.of, kind: atom.kind, text: atom.text, size: atom.size, a: atom.a, rect: { x0: atom.x - atom.w / 2, y0: atom.y - high / 2, x1: atom.x + atom.w / 2, y1: atom.y + high / 2 }, blur: 0, label: true, means: atom.means ?? false, order: 1e6, over: true, socket: false, near: 0 }) }
    return { texts, bodies }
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
        return [...this.done, ...this.open.values()].filter(({ from, to }) => (to - from) / FPS >= this.seconds).sort((a, b) => a.from - b.from).flatMap(({ from, to, first }) => { const key = first.message; if (seen.has(key)) return []; seen.add(key); return [{ ...first, time: from / FPS, until: to / FPS }] })
    }
}

export function findingsOf({ pictures, look, type, cap, from, to, safe, open }: Guarded): TableFinding[] {
    const out: TableFinding[] = [], born = new Map<string, number>(), gone = new Map<string, number>(), lives = new Map<string, { first: number; last: number; read: number; text: string; rect: Rect; kind: TableKind; of: string }>(), ended: { first: number; last: number; read: number; text: string; rect: Rect; of: string; kind: TableKind }[] = [], sizes = new Map<string, { size: number; text: string; first: number; last: number; rect: Rect; label: boolean; kind: TableKind }>(), definitions = new Map<string, { text: string; first: number; last: number; rect: Rect }>()
    const outside = new Runs(LASTS), covered = new Runs(LASTS), crowded = new Runs(WORDS_LAST)
    let last = new Set<string>()
    const n0 = Math.ceil(from * FPS - 1e-6), n1 = Math.floor(to * FPS + 1e-6), box = (r: Rect) => ({ x: r.x0, y: r.y0, width: r.x1 - r.x0, height: r.y1 - r.y0 })
    for (let n = n0; n <= n1; n++) {
        const state = pictures.at(Math.max(from, n / FPS)), { texts, bodies } = readsOf(state, { look, type, cap }), ids = new Set(state.atoms.filter((atom) => atom.a > 0.15).map((atom) => atom.of))
        // What flashes.
        for (const id of ids) if (!last.has(id)) { const g = gone.get(id); if (g !== undefined && n - g < LEAST_FRAMES) out.push({ severity: 'error', message: `${quoted(id)} is gone for ${n - g} ${n - g === 1 ? 'frame' : 'frames'}, and then it is back. A viewer sees a flash. Let it stay, or leave it away for longer.`, time: g / FPS, until: n / FPS, x: 0, y: 0, width: 0, height: 0 }); born.set(id, n) }
        for (const id of last) if (!ids.has(id)) { const b = born.get(id)!; if (b > n0 && n - b < LEAST_FRAMES) out.push({ severity: 'error', message: `${quoted(id)} is there for ${n - b} ${n - b === 1 ? 'frame' : 'frames'}. A viewer sees a flash. Give it ${LEAST_FRAMES} frames or more at 30 frames a second, or leave it out.`, time: b / FPS, until: n / FPS, x: 0, y: 0, width: 0, height: 0 }); gone.set(id, n) }
        last = ids
        // How long a text stands, and how large it gets.
        const shown = texts.filter(({ a }) => a > 0.5), now = new Set<string>()
        for (const one of shown) {
            const name = `${one.of}|${plain(one.text)}`
            if (one.label) {
                now.add(name)
                const life = lives.get(name)
                const cx = (one.rect.x0 + one.rect.x1) / 2, cy = (one.rect.y0 + one.rect.y1) / 2, fast = life ? Math.hypot(cx - (life.rect.x0 + life.rect.x1) / 2, cy - (life.rect.y0 + life.rect.y1) / 2) * FPS : 0, read = one.blur < MOST_BLUR && fast < MOST_SPEED && Math.abs(cx) < 960 && Math.abs(cy) < 540 ? 1 : 0
                if (life) { life.last = n; life.read += read; life.rect = one.rect }
                else lives.set(name, { first: n, last: n, read, text: one.text, rect: one.rect, kind: one.kind, of: one.of })
                if (one.means) { const key = `${one.of}`, d = definitions.get(key); if (!d) definitions.set(key, { text: one.text, first: n, last: n, rect: one.rect }) }
            }
            const known = sizes.get(name)
            if (!known) sizes.set(name, { size: one.size, text: one.text, first: n, last: n, rect: one.rect, label: one.kind !== 'block' && one.kind !== 'row' && one.kind !== 'table' && one.kind !== 'plate' && one.kind !== 'socket', kind: one.kind })
            else { known.size = Math.max(known.size, one.size); known.last = n }
        }
        for (const [name, life] of lives) if (!now.has(name)) { ended.push(life); lives.delete(name) }
        if (state.moving) continue
        // Too many words at one time.
        const said = shown.filter((one) => one.label && !one.means), many = said.reduce((sum, { text }) => sum + wordsIn(text), 0)
        if (many > MOST_WORDS) crowded.see('words', n, () => ({ severity: 'warning', message: `${many} words of text are on the picture at one time: ${said.map(({ text }) => quoted(text)).join(', ')}. Show ${MOST_WORDS} or fewer: take one away before the next one comes.`, x: -960, y: -540, width: 1920, height: 1080 }))
        if ((n - n0) % 3 !== 0) continue
        for (const one of texts) {
            if (one.a < 0.6) continue
            const { x0, y0, x1, y1 } = one.rect, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, near = state.view.zoom > 1.05
            // In a near picture, what is beside it is cut by the frame.
            const away = Math.abs(cx) > 960 || Math.abs(cy) > 540
            if (!(near && (away || !one.label)) && (x0 < -safe.side || x1 > safe.side || y0 < -safe.top || y1 > safe.bottom)) {
                const side = x0 < -safe.side ? `${Math.round(-safe.side - x0)} px to the left` : x1 > safe.side ? `${Math.round(x1 - safe.side)} px to the right` : y0 < -safe.top ? `${Math.round(-safe.top - y0)} px up` : `${Math.round(y1 - safe.bottom)} px down`
                outside.see(one.key, n, () => ({ severity: 'error', message: `The text ${quoted(one.text)} of ${quoted(one.of)} goes out of the part of the frame that can be read, ${side}. Move it, make it smaller, or give the table another safe area.`, ...box(one.rect), text: one.text }), 3)
            }
            if (one.socket) continue
            for (const other of texts) {
                if (other.order <= one.order && !(other.order === one.order && other.key > one.key) || other.of === one.of || other.a < 0.6 || other.socket) continue
                const cover = common(one.rect, other.rect)
                if (cover > COVERS * Math.min(area(one.rect), area(other.rect))) covered.see(`${one.key}~${other.key}`, n, () => ({ severity: 'error', message: `The texts ${quoted(one.text)} and ${quoted(other.text)} are on each other. Move one of them, or take one away before the other comes.`, ...box(one.rect), text: one.text, other: other.text }), 3)
            }
            for (const body of bodies) if (!one.over && body.of !== one.of && body.a > 0.6 && body.near < one.near - 0.05) {
                const cover = common(one.rect, body.rect)
                if (cover > (one.label ? 0.08 : 0.18) * area(one.rect)) covered.see(`${one.key}#${body.of}`, n, () => ({ severity: 'error', message: `${quoted(body.of)} covers the text ${quoted(one.text)} of ${quoted(one.of)}. Move one of them, or give the text a layer that is over it.`, ...box(one.rect), text: one.text }), 3)
            }
        }
    }
    for (const life of lives.values()) if (!(open[1] && life.last >= n1)) ended.push(life)
    const brief = new Set<string>()
    for (const { first, last: until, read, text, rect, of, kind } of ended) {
        const seconds = read / FPS, key = `${of}|${text}`
        if (seconds >= LEAST_SECONDS - 0.02 || open[0] && first <= n0 || [...text].length < 2 || !/\p{L}{2}/u.test(text) || brief.has(key)) continue
        brief.add(key)
        out.push({ severity: 'error', message: `The ${kind} ${quoted(text)} can be read for ${two(seconds)} s${(until - first + 1) / FPS - seconds > 0.3 ? `, and it is there for ${two((until - first + 1) / FPS)} s: in the rest of the time the camera moves fast, or it is out of focus or of the frame` : ''}. A viewer needs ${LEAST_SECONDS} s or more to read it two times. Let it come before, or go later.`, time: first / FPS, until: until / FPS, ...box(rect), text })
    }
    for (const { size, text, first, last: until, rect, label, kind } of sizes.values()) {
        const least = label ? LEAST_SIZE : LEAST_DATA
        if (size >= least - 0.5 || !/[\p{L}\p{N}]/u.test(text)) continue
        out.push({ severity: 'error', message: `The text ${quoted(text)} of a ${kind} is ${Math.round(size)} px at the most, and ${least} px is the least that a viewer can read on a phone. Give it a larger size.`, time: first / FPS, until: until / FPS, ...box(rect), text })
    }
    // A definition is what its thing says, in all its lines.
    for (const [id, d] of definitions) {
        const lines = pictures.at(d.first / FPS).atoms.flatMap((atom) => (atom.atom === 'words' && atom.of === id && atom.means ? [atom.text] : [])), count = wordsIn(lines.join(' '))
        if (count > MOST_MEANS) out.push({ severity: 'error', message: `The definition ${quoted(lines.join(' '))} has ${count} words. Say it in ${MOST_MEANS} words or fewer.`, time: d.first / FPS, until: d.last / FPS, ...box(d.rect), text: lines.join(' ') })
    }
    return [...out, ...outside.found(), ...covered.found(), ...crowded.found()].sort((a, b) => a.time - b.time)
}

// ── In the picture ──────────────────────────────────────────────────────────

/** The least contrast of a text with what is behind it, as the guides for the web count it. */
const LEAST_CONTRAST = 4.5
const linearOf = (v: number): number => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }

/** The moments at which the picture of a table is looked at: in each picture, some seconds after its start, and in its middle and near its end. */
export function looksAt({ pictures, from, to }: Pick<Guarded, 'pictures' | 'from' | 'to'>): number[] {
    const list = pictures.list, out: number[] = []
    list.forEach((picture, i) => {
        const a = Math.max(from, picture.at + picture.seconds), b = Math.min(to, list[i + 1]?.at ?? to)
        for (const u of [0.35, 0.65, 0.95]) { const t = a + (b - a) * u - 0.05; if (t >= from && t <= to && t < b) out.push(Math.round(t * 30) / 30) }
    })
    return out.slice(0, 60)
}

/** The texts of a moment that are too much like what is behind them, measured on its picture. */
export function darkTexts(guarded: Guarded, time: number, pixels: { readonly width: number; readonly height: number; readonly data: ArrayLike<number> }): TableFinding[] {
    const state = guarded.pictures.at(time)
    if (state.moving || time < guarded.from || time > guarded.to) return []
    const { texts, bodies } = readsOf(state, guarded), { width, height, data } = pixels, k = width / 1920, out: TableFinding[] = [], spots = state.spot.amount > 0.5 ? state.spot : null
    for (const one of texts) {
        const { x0, y0, x1, y1 } = one.rect
        if (one.over || one.socket || one.a < 0.95 || one.blur > MOST_BLUR || one.size < 24 || Math.abs((x0 + x1) / 2) > 900 || Math.abs((y0 + y1) / 2) > 500 || !/[\p{L}\p{N}]/u.test(one.text)) continue
        // What the light is not on is dark on purpose, and what stands before a text covers it, which is another finding.
        if (spots && !guarded.pictures.litAt(time).now?.some((id) => id === one.of || id.startsWith(`${one.of}.`))) continue
        if (bodies.some((body) => body.of !== one.of && body.near < one.near - 0.05 && common(one.rect, body.rect) > 0)) continue
        const px0 = Math.max(0, Math.round((x0 + 960) * k)), px1 = Math.min(width - 1, Math.round((x1 + 960) * k)), py0 = Math.max(0, Math.round((y0 + 540) * k)), py1 = Math.min(height - 1, Math.round((y1 + 540) * k)), light: number[] = []
        for (let y = py0; y <= py1; y++) for (let x = px0; x <= px1; x++) { const o = (y * width + x) * 4; light.push(0.2126 * linearOf(data[o]!) + 0.7152 * linearOf(data[o + 1]!) + 0.0722 * linearOf(data[o + 2]!)) }
        if (light.length < 12) continue
        light.sort((a, b) => a - b)
        const low = light[Math.floor(light.length * 0.02)]!, high = light[Math.floor(light.length * 0.98)]!, contrast = (high + 0.05) / (low + 0.05)
        // The soft edges of small letters take a part of it.
        if (contrast < LEAST_CONTRAST * 0.95) out.push({ severity: 'error', message: `The text ${quoted(one.text)} of ${quoted(one.of)} has too little contrast with what is behind it, measured on the picture: ${two(contrast)}, and ${LEAST_CONTRAST} is the least that can be read on a phone. Give it another ink, or the picture another light.`, time, until: time, x: x0, y: y0, width: x1 - x0, height: y1 - y0, text: one.text })
    }
    return out
}
