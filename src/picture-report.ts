/**
 * What a critic sees in the pictures of a film, and no rule of the marks does: `vizmatic check --picture-report`.
 *
 * It draws the film small, two pictures for each second of it and one in the middle of each shot. With three rules:
 *
 * - `film.still_picture`: the picture stays the same for seconds while the voice speaks.
 * - `film.flat_light`: much of the film has no dark side.
 * - `film.same_shots`: more than three shots have nearly the same picture.
 */
import type { CostShot } from './film-cost'
import type { FilmDiagnostic } from './stage/check'
import type { DrawOp, Frame } from './stage/display'
import { backgroundBytes, frameAt } from './stage/export-frame'
import { GpuPictures } from './stage/gpu-pictures'
import { RasterPool, framesToJob } from './stage/raster'
import type { CompiledFilm } from './stage/stage'

/** A moment of a film, small: the colors of its pixels from 0 to 1, and how bright each one is. */
export interface SmallPicture {
    time: number
    width: number
    height: number
    colors: Float32Array
    light: Float32Array
}

export interface PictureOptions {
    /** The seconds that a picture may stay the same while the voice speaks. 0 turns the rule off. */
    stillSeconds?: number
}

type PictureFinding = Pick<FilmDiagnostic, 'code' | 'message' | 'time' | 'until'>

/** The longer side of a small picture, in pixels. A side of a cell is this many of them. */
const SIDE = 96, CELL = 6
/** Two pictures for each second. */
const STEP = 0.5

// ── The pictures ────────────────────────────────────────────────────────────

/**
 * A frame whose GPU pictures have one noise for all times. With few samples, the noise of a small picture is larger than
 * what moves in it, and a picture at rest would change on every frame.
 */
export function quiet(frame: Frame): Frame {
    if (!frame.gpu) return frame
    const list = (ops: readonly DrawOp[]): DrawOp[] => ops.map((op) => (op.kind === 'layer' ? { ...op, ops: list(op.ops), matte: op.matte && { ...op.matte, ops: list(op.matte.ops) } }
        : op.kind === 'image' && op.image.gpu ? { ...op, image: { ...op.image, gpu: { ...op.image.gpu, key: `${op.image.gpu.key} quiet`, seed: 0 } } } : op))
    return { ...frame, ops: list(frame.ops) }
}

/** Draw moments of a film, small. */
export async function smallPictures(film: CompiledFilm, times: readonly number[]): Promise<SmallPicture[]> {
    const k = SIDE / Math.max(film.width, film.height), width = Math.max(1, Math.round(film.width * k)), height = Math.max(1, Math.round(film.height * k))
    const pool = new RasterPool(1), pictures = new GpuPictures(undefined, false), drawn: SmallPicture[] = []
    try {
        for (const time of times) {
            const frame = await pictures.frame(quiet(await frameAt(film, time)), width, 'live'), bytes = await pool.run(framesToJob([frame], width, backgroundBytes, height, false))
            drawn.push(smallPicture(time, width, height, bytes))
        }
        return drawn
    } finally {
        await pool.close()
        await pictures.close()
    }
}

/** A small picture of the RGBA bytes of a frame. */
export function smallPicture(time: number, width: number, height: number, bytes: ArrayLike<number>): SmallPicture {
    const colors = new Float32Array(width * height * 3), light = new Float32Array(width * height)
    for (let i = 0; i < light.length; i++) {
        for (let c = 0; c < 3; c++) colors[i * 3 + c] = bytes[i * 4 + c]! / 255
        light[i] = 0.2126 * colors[i * 3]! + 0.7152 * colors[i * 3 + 1]! + 0.0722 * colors[i * 3 + 2]!
    }
    return { time, width, height, colors, light }
}

// ── The picture stays the same ──────────────────────────────────────────────

/** A pixel changes when its brightness does by this part of the range, and a picture when this part of its pixels changes: at 1920 by 1080, a square of 64 pixels. */
const CHANGE = 0.06, CHANGED = 0.002
/** A voice that is silent for less than this speaks on. In seconds. */
const BREATH = 1

/** The part of the pixels that change between two pictures. */
function changed(a: SmallPicture, b: SmallPicture): number {
    let count = 0
    for (let i = 0; i < a.light.length; i++) if (Math.abs(a.light[i]! - b.light[i]!) > CHANGE) count++
    return count / a.light.length
}

/** When the voice speaks: the captions, with no gap for a breath. */
function voiceOf(film: Pick<CompiledFilm, 'captions'>): { from: number; to: number }[] {
    const voice: { from: number; to: number }[] = []
    for (const { t0, t1 } of film.captions) {
        const last = voice[voice.length - 1]
        if (last && t0 - last.to <= BREATH) last.to = Math.max(last.to, t1)
        else voice.push({ from: t0, to: t1 })
    }
    return voice
}

/** The pictures are in the order of the film. */
export function stillFindings(film: Pick<CompiledFilm, 'captions'>, pictures: readonly SmallPicture[], seconds: number): PictureFinding[] {
    const found: PictureFinding[] = [], voice = voiceOf(film)
    for (let i = 0; i < pictures.length - 1;) {
        let j = i + 1
        // All of them are like the first one, so that a slow move adds up.
        while (j < pictures.length && changed(pictures[i]!, pictures[j]!) <= CHANGED) j++
        const from = pictures[i]!.time, to = pictures[j - 1]!.time
        // One picture can stay for two parts of the voice.
        for (const spoken of voice.map((part) => ({ from: Math.max(from, part.from), to: Math.min(to, part.to) }))) if (spoken.to - spoken.from > seconds - 1e-6) {
            const long = Math.round((spoken.to - spoken.from) * 10) / 10
            found.push({ code: 'film.still_picture', time: spoken.from, until: spoken.to, message: `The voice speaks for ${long} s, and the picture stays the same: less than ${CHANGED * 100}% of it changes. The limit is ${seconds} s. Let the thing that the voice names move, or cut to another picture.` })
        }
        i = to - from >= seconds ? Math.max(i + 1, j - 1) : i + 1
    }
    return found
}

// ── No dark side ────────────────────────────────────────────────────────────

/** A picture has a dark side when a twentieth of it is darker than this. A third of a film may have none. */
const DARK = 0.35, DARKEST = 0.05, MOST_FLAT = 1 / 3
/** A film of fewer seconds is a title or a sample, and has no light of its own. */
const LEAST_FILM = 2

/** How dark the dark side of a picture is. */
export function darkSide({ light }: SmallPicture): number {
    return Float32Array.from(light).sort()[Math.floor((light.length - 1) * DARKEST)]!
}

export function flatFindings(pictures: readonly SmallPicture[], clock: (time: number) => string): PictureFinding[] {
    const flat = pictures.map((picture) => darkSide(picture) > DARK), share = flat.filter(Boolean).length / Math.max(1, flat.length)
    if (share <= MOST_FLAT || pictures.length * STEP < LEAST_FILM) return []
    let best = { from: 0, to: -1 }
    for (let i = 0; i < flat.length; i++) if (flat[i]) {
        let j = i
        while (flat[j + 1]) j++
        if (j - i > best.to - best.from || best.to < 0) best = { from: i, to: j }
        i = j
    }
    const time = pictures[best.from]!.time, until = pictures[best.to]!.time
    return [{ code: 'film.flat_light', time, until, message: `${Math.round(share * 100)}% of the film has no dark side: no twentieth of the picture is darker than ${DARK * 100}% of white. The longest part is from ${clock(time)} to ${clock(until)}. Give such a picture a shadow, or one dark thing that is near.` }]
}

// ── The same picture again ──────────────────────────────────────────────────

/** This many shots may have nearly the same picture. */
const MOST_ALIKE = 3
/** Two pictures are alike when their cells differ by less than this in color, and their light is spread in one way. */
const NEAR_COLOR = 0.06, NEAR_LIGHT = 0.88
/** A shot that is shorter than this, in seconds, is a cut to nothing that a viewer knows again. */
const SHORT = 0.5

/** The mean color of each cell of a picture, and its light. */
function cellsOf({ width, height, colors, light }: SmallPicture): { colors: Float32Array; light: Float32Array } {
    const columns = Math.max(1, Math.floor(width / CELL)), rows = Math.max(1, Math.floor(height / CELL)), cells = { colors: new Float32Array(columns * rows * 3), light: new Float32Array(columns * rows) }, count = new Float32Array(columns * rows)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const cell = Math.min(rows - 1, Math.floor(y / CELL)) * columns + Math.min(columns - 1, Math.floor(x / CELL)), at = y * width + x
        count[cell]!++
        cells.light[cell]! += light[at]!
        for (let c = 0; c < 3; c++) cells.colors[cell * 3 + c]! += colors[at * 3 + c]!
    }
    for (let cell = 0; cell < count.length; cell++) {
        cells.light[cell]! /= count[cell]!
        for (let c = 0; c < 3; c++) cells.colors[cell * 3 + c]! /= count[cell]!
    }
    return cells
}

/** True when two pictures are nearly the same. A picture with one brightness is like no other. */
export function alike(a: SmallPicture, b: SmallPicture): boolean {
    const p = cellsOf(a), q = cellsOf(b), mean = (list: Float32Array) => list.reduce((sum, v) => sum + v, 0) / list.length
    let far = 0, both = 0, one = 0, two = 0
    for (let i = 0; i < p.colors.length; i++) far += Math.abs(p.colors[i]! - q.colors[i]!) / p.colors.length
    if (far >= NEAR_COLOR) return false
    const m = mean(p.light), n = mean(q.light)
    for (let i = 0; i < p.light.length; i++) {
        both += (p.light[i]! - m) * (q.light[i]! - n)
        one += (p.light[i]! - m) ** 2
        two += (q.light[i]! - n) ** 2
    }
    return both > NEAR_LIGHT * Math.sqrt(one * two) && Math.min(one, two) / p.light.length > 1e-5
}

/** `shots` are parts of the film, and `pictures` has one for each of them. */
export function repeatFindings(shots: readonly Pick<CostShot, 'name' | 'from'>[], pictures: readonly SmallPicture[], clock: (time: number) => string): PictureFinding[] {
    const near = pictures.map((a) => pictures.map((b) => a === b || alike(a, b))), left = new Set(pictures.keys()), found: PictureFinding[] = []
    for (;;) {
        let group: number[] = []
        for (const i of left) {
            const own = [...left].filter((j) => near[i]![j])
            if (own.length > group.length) group = own
        }
        if (group.length <= MOST_ALIKE) return found
        for (const i of group) left.delete(i)
        const names = group.map((i) => `${clock(shots[i]!.from)}${shots[i]!.name === undefined ? '' : ` ${JSON.stringify(shots[i]!.name)}`}`)
        found.push({ code: 'film.same_shots', time: pictures[group[0]!]!.time, until: pictures[group[group.length - 1]!]!.time, message: `${group.length} shots have nearly the same picture: ${names.slice(0, 8).join(', ')}${names.length > 8 ? ` and ${names.length - 8} more` : ''}. ${MOST_ALIKE} may. Give the others another place, distance or light.` })
    }
}

// ── The report ──────────────────────────────────────────────────────────────

/** A time of a film, such as 1:02.5. */
const clock = (time: number): string => `${Math.floor(Math.round(time * 10) / 600)}:${((Math.round(time * 10) % 600) / 10).toFixed(1).padStart(4, '0')}`

/** Draw a film small, and look at its pictures. */
export async function pictureReport(film: CompiledFilm, { stillSeconds = 4 }: PictureOptions = {}): Promise<FilmDiagnostic[]> {
    if (!(Number.isFinite(stillSeconds) && stillSeconds >= 0)) throw new Error('pictureReport: stillSeconds is the seconds that a picture may stay the same while the voice speaks, such as 4. 0 turns the rule off')
    const { costShots } = await import('./film-cost')
    const { duration, width, height } = film, even = Array.from({ length: Math.max(1, Math.floor(duration / STEP)) }, (_, k) => (k + 0.5) * STEP)
    const shots = costShots(film, 0, duration).filter(({ from, to }) => to - from >= SHORT), middles = shots.map(({ from, to }) => (from + to) / 2)
    const times = [...new Set([...even, ...middles])].sort((a, b) => a - b), drawn = new Map((await smallPictures(film, times)).map((picture) => [picture.time, picture]))
    const pick = (list: readonly number[]) => list.map((time) => drawn.get(time)!), pictures = pick(even)
    const found = [...stillSeconds > 0 ? stillFindings(film, pictures, stillSeconds) : [], ...flatFindings(pictures, clock), ...repeatFindings(shots, pick(middles), clock)]
    const shotAt = (time: number) => (film.shots ?? []).find(({ start, end }) => start <= time && time < end)?.name
    return found.map((one) => ({
        ...one, severity: 'warning', time: Math.round(one.time * 1000) / 1000, until: Math.round(one.until * 1000) / 1000,
        box: { x: 0, y: 0, width, height }, stage: { x: 0, y: 0 }, ...(one.code === 'film.still_picture' && shotAt(one.time) !== undefined ? { shot: shotAt(one.time)! } : {}),
    }))
}
