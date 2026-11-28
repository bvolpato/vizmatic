/**
 * The check of a picture in half floats needs the picture of the CPU without its rounding. resvg rounds each layer of
 * soft light to bytes, and the errors of many layers add up to some levels. So the check composes a frame a second
 * time, in floats: each translucent mark is drawn opaque, and gets its alpha and its blend here, where nothing rounds.
 * The difference from the picture in bytes is what the CPU rounds.
 */
import { isGradient, parseColor, type Gradient, type Paint, type Rgba } from './color'
import { BLUR_REACH, glowOf, glowProfile, marksBounds, type DrawOp, type Frame, type ImageOp, type LayerOp, type PathOp } from './display'
import { rectPath } from './geometry'
import type { BlendMode } from './node'

/** Draw a part of a frame, in pixels of the frame, in a picture of this width and height. */
export type DrawPart = (frame: Frame, part: Box, width: number, height: number) => Promise<Uint8Array>

/** A composed picture has one value for each square of this many pixels. The marks are drawn at full size, so thin marks stay thin. */
const STEP = 4
/** A blur of fewer pixels needs more than one value for each square. */
const FINE_BLUR = 3
/** The blur of a canvas is a Gaussian that can be this much of its size wider or narrower, and this much of it away. */
const BLUR_ERROR = 0.05

export interface Box { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

/**
 * Premultiplied color from 0 to 255 and alpha from 0 to 1, for the squares of a part of the output. A value is the first
 * pixel of its square, or the mean of it. The right value can be up to `less` under it and `more` over it.
 */
interface Picture {
    readonly left: number
    readonly top: number
    readonly width: number
    readonly height: number
    readonly mean: boolean
    readonly light: Float32Array
    readonly less: Float32Array
    readonly more: Float32Array
}

/** Marks that get one alpha and one blend together. */
interface Layer {
    readonly alpha: number
    readonly blend: BlendMode
    /** Where the marks are, in pixels of the output. */
    readonly box: Box
    /** The marks, each opaque. A second picture holds the alpha of a gradient as gray. */
    readonly pictures: readonly (readonly DrawOp[])[]
    /** In place of marks: a picture of its own. */
    readonly own?: () => Promise<Picture>
}

/** What each picture of a frame needs. `scale` is the pixels of the output in one of the frame. */
interface Composer { readonly frame: Frame; readonly scale: number; readonly draw: DrawPart }

const opaque = (color: Rgba): Rgba => [color[0], color[1], color[2], 1]
const translucent = (paint: Paint): boolean => isGradient(paint) ? paint.stops.some(([, color]) => color[3] < 1) : (paint as Rgba)[3] < 1
const soft = (paint: Paint | null, alpha: number): boolean => paint !== null && alpha > 0 && (alpha < 1 || translucent(paint))
/** A mark that hides all that is under it, except at its edges. */
const hides = (op: PathOp | ImageOp): boolean => (op.blend ?? 'normal') === 'normal' && (op.kind === 'image'
    ? op.alpha >= 1
    : !(op.glow > 0 && glowOf(op)) && !soft(op.fill, op.fillAlpha) && !soft(op.stroke, op.strokeAlpha))

const blank = (left: number, top: number, width: number, height: number, mean: boolean): Picture => {
    const size = width * height * 4
    return { left, top, width, height, mean, light: new Float32Array(size), less: new Float32Array(size), more: new Float32Array(size) }
}

function layersOf(ops: readonly DrawOp[], to: Picture, by: Composer): Layer[] {
    const { frame, scale } = by, layers: Layer[] = []
    /** The pixels around marks in the picture, in whole squares. Marks outside it have none. */
    const boxOf = (marks: readonly DrawOp[]): Box | null => {
        const ink = marks.some(op => op.kind === 'layer' && op.under !== undefined && frame.background) ? { x: 0, y: 0, width: frame.width, height: frame.height } : marksBounds(marks)
        if (!ink) return null
        const tail = marks.reduce((most, op) => op.kind === 'layer' && op.under !== undefined ? Math.max(most, BLUR_REACH * op.blur) : most, 0)
        const left = Math.max(to.left, Math.floor(((ink.x - tail) * scale - 1) / STEP)), top = Math.max(to.top, Math.floor(((ink.y - tail) * scale - 1) / STEP))
        const right = Math.min(to.left + to.width, Math.ceil(((ink.x + ink.width + tail) * scale + 1) / STEP)), bottom = Math.min(to.top + to.height, Math.ceil(((ink.y + ink.height + tail) * scale + 1) / STEP))
        return right > left && bottom > top ? { x: left * STEP, y: top * STEP, width: (right - left) * STEP, height: (bottom - top) * STEP } : null
    }
    const push = (alpha: number, blend: BlendMode, box: Box | null, ...pictures: (readonly DrawOp[])[]): void => {
        if (box && alpha > 0) layers.push({ alpha, blend, box, pictures })
    }
    const paint = (op: PathOp, key: 'fill' | 'stroke', blend: BlendMode, box: Box | null): void => {
        const of = op[key], alpha = key === 'fill' ? op.fillAlpha : op.strokeAlpha
        if (!of || (key === 'stroke' && !op.strokePath.length)) return
        const mark = (shade: Paint): DrawOp[] => [{ ...op, glow: 0, blend: 'normal', fill: null, stroke: null, fillAlpha: 1, strokeAlpha: 1, [key]: shade }]
        if (!isGradient(of)) return push(alpha * (of as Rgba)[3], blend, box, mark(opaque(of as Rgba)))
        const most = Math.max(...of.stops.map(([, color]) => color[3]))
        const stops = (change: (color: Rgba) => Rgba): Gradient => ({ ...of, stops: of.stops.map(([at, color]) => [at, change(color)] as const) })
        const gray = (color: Rgba): Rgba => { const level = 255 * color[3] / most; return [level, level, level, 1] }
        push(alpha * most, blend, box, mark(stops(opaque)), ...(translucent(of) ? [mark(stops(gray))] : []))
    }
    // Opaque marks next to each other round one time, at their edges, so they are one layer.
    let run: DrawOp[] = []
    const flush = (): void => {
        push(1, 'normal', boxOf(run), run)
        run = []
    }
    for (const op of ops) {
        // The grain of a shade is for painters of bytes.
        if (op.kind === 'image' && op.image.light?.grain) continue
        if (op.kind !== 'layer' && hides(op)) { run.push(op); continue }
        flush()
        const box = boxOf([op]), blend = op.blend ?? 'normal'
        if (!box) continue
        if (op.kind === 'layer') layers.push({ alpha: op.alpha, blend, box, pictures: [], own: () => layerPicture(op, box, to.mean, by) })
        else if (op.kind === 'image') {
            // A dim light is a light with less of it.
            const dim = op.image.light && !op.image.light.sky ? op.dim ?? 1 : 1
            push(op.alpha * dim, blend, box, [{ ...op, alpha: 1, blend: 'normal', ...(dim < 1 ? { dim: 1 } : {}) }])
        } else {
            const glow = op.glow > 0 ? glowOf(op) : null
            if (glow) {
                const alpha = glowProfile(op).alpha * Math.max(op.fillAlpha, op.strokeAlpha) * glow[3] * (frame.dark ? 1 : 0.22)
                // The SVG cuts an opacity at 1, so a large one draws the glow opaque. The stroke has no ink, and gives the glow its width.
                push(alpha, frame.dark ? 'screen' : 'normal', box, [{ ...op, blend: 'normal', fill: null, fillAlpha: 1e3, strokeAlpha: 0, glowColor: opaque(glow) }])
            }
            if (blend !== 'normal' && op.fill && op.stroke && op.path === op.strokePath) {
                // A fill and a stroke of one path with a blend are one picture. The SVG has them in one element.
                const one: LayerOp = { kind: 'layer', ops: [{ ...op, blend: 'normal', glow: 0 }], alpha: 1, blend, blur: 0, matte: null }
                layers.push({ alpha: 1, blend, box, pictures: [], own: () => layerPicture(one, box, to.mean, by) })
                continue
            }
            paint(op, 'fill', blend, box)
            paint(op, 'stroke', blend, box)
        }
    }
    flush()
    return layers
}

const drawIn = (ops: readonly DrawOp[], box: Box, { frame, scale, draw }: Composer): Promise<Uint8Array> =>
    draw({ ...frame, background: null, ops }, { x: box.x / scale, y: box.y / scale, width: box.width / scale, height: box.height / scale }, box.width, box.height)

/** The picture of a layer in a box: its marks, blurred, then cut by its matte and its clips. */
async function layerPicture(op: LayerOp, box: Box, mean: boolean, by: Composer): Promise<Picture> {
    const { frame, scale } = by, left = box.x / STEP, top = box.y / STEP, width = box.width / STEP, height = box.height / STEP
    const sheet = (x: number, y: number, wide: number, tall: number, fill: Rgba): PathOp => ({ kind: 'path', path: rectPath(x, y, wide, tall), strokePath: [], fill, fillAlpha: 1, stroke: null, strokeAlpha: 0, strokeWidth: 0, cap: 'butt', join: 'miter', dash: null, dashOffset: 0, glow: 0, glowColor: null, blend: 'normal' })
    const ops = op.under !== undefined && frame.background ? [sheet(0, 0, frame.width, frame.height, parseColor(frame.background)), ...op.ops] : op.ops, sigma = op.blur * scale
    let own: Picture
    if (sigma >= FINE_BLUR) {
        const reach = Math.ceil(BLUR_REACH * sigma / STEP) + 1
        own = blurred(await composed(ops, blank(left - reach, top - reach, width + 2 * reach, height + 2 * reach, true), by), sigma / STEP, reach, mean)
    } else {
        own = await composed(ops, blank(left, top, width, height, mean), by)
        if (sigma > 0) {
            // What the blur of resvg changes in its picture in bytes.
            const drawn = (blur: number) => drawIn([{ kind: 'layer', ops, alpha: 1, blend: 'normal', blur, matte: null }], box, by)
            const sharp = drawn(0), part = blank(left, top, width, height, mean)
            sharp.catch(() => {})
            const opaqueLayer: Layer = { alpha: 1, blend: 'normal', box, pictures: [] }
            add(part, await drawn(op.blur), undefined, opaqueLayer)
            const before = blank(left, top, width, height, mean)
            add(before, await sharp, undefined, opaqueLayer)
            for (let i = 0; i < own.light.length; i++) own.light[i]! += part.light[i]! - before.light[i]!
        }
    }
    const cut = async (marks: readonly DrawOp[], invert: boolean): Promise<void> => {
        const marked = await composed(marks, blank(left, top, width, height, mean), by)
        for (let i = 0; i < own.light.length; i++) {
            const kept = marked.light[i | 3]!, part = invert ? 1 - kept : kept
            own.light[i]! *= part
            own.less[i]! *= part
            own.more[i]! *= part
        }
    }
    if (op.matte) await cut(op.matte.ops, op.matte.invert)
    if (op.clips?.length) await cut([{ ...sheet(box.x / scale, box.y / scale, box.width / scale, box.height / scale, [255, 255, 255, 1]), clips: op.clips }], false)
    return own
}

/** A picture with a Gaussian blur, without the room around it. */
function blurred(from: Picture, sigma: number, reach: number, mean: boolean): Picture {
    // The mean of a square has its place in the middle of the square, and the spread of the square.
    const spread = Math.sqrt(sigma * sigma - (1 - 1 / (STEP * STEP)) / 12), at = mean ? 0 : 0.5 / STEP - 0.5
    const weights = Float32Array.from({ length: 2 * reach + 1 }, (_, k) => Math.exp(-((k - reach - at) ** 2) / (2 * spread * spread)))
    const total = weights.reduce((sum, weight) => sum + weight, 0)
    for (let k = 0; k < weights.length; k++) weights[k]! /= total
    const to = blank(from.left + reach, from.top + reach, from.width - 2 * reach, from.height - 2 * reach, mean)
    const rows = new Float32Array(to.width * from.height * 4)
    for (let y = 0; y < from.height; y++) for (let x = 0; x < to.width; x++) for (let c = 0; c < 4; c++) {
        let sum = 0
        for (let k = 0, i = (y * from.width + x) * 4 + c; k < weights.length; k++, i += 4) sum += from.light[i]! * weights[k]!
        rows[(y * to.width + x) * 4 + c] = sum
    }
    for (let y = 0; y < to.height; y++) for (let x = 0; x < to.width * 4; x++) {
        let sum = 0
        for (let k = 0, i = y * to.width * 4 + x; k < weights.length; k++, i += to.width * 4) sum += rows[i]! * weights[k]!
        to.light[y * to.width * 4 + x] = sum
    }
    // A wider blur changes a picture by its curvature, and one that is away by its slope.
    for (let y = 0; y < to.height; y++) for (let x = 0; x < to.width; x++) for (let c = 0; c < 3; c++) {
        const i = (y * to.width + x) * 4 + c, row = to.width * 4, here = to.light[i]!
        const west = x > 0 ? to.light[i - 4]! : here, east = x + 1 < to.width ? to.light[i + 4]! : here, north = y > 0 ? to.light[i - row]! : here, south = y + 1 < to.height ? to.light[i + row]! : here
        const off = BLUR_ERROR * (sigma * sigma * Math.abs(west + east + north + south - 4 * here) + sigma * Math.hypot(east - west, south - north) / 2)
        to.less[i] = off + from.less[((y + reach) * from.width + x + reach) * 4 + c]!
        to.more[i] = off
    }
    return to
}

/** Add a layer to a picture. `color` has the premultiplied bytes of the box, or is a picture of its own. */
function add(to: Picture, color: Uint8Array | Picture, gray: Uint8Array | undefined, { alpha, blend, box }: Layer): void {
    const { light, less, more } = to, own = 'light' in color ? color : null, bytes = own ? null : color as Uint8Array, span = to.mean ? STEP : 1, part = 1 / (span * span)
    const left = box.x / STEP, top = box.y / STEP
    for (let y = 0; y * STEP < box.height; y++) for (let x = 0; x * STEP < box.width; x++) {
        const i = ((top + y - to.top) * to.width + left + x - to.left) * 4, at = own ? ((top + y - own.top) * own.width + left + x - own.left) * 4 : 0
        let covered = 0, r = 0, g = 0, b = 0, shade = 0
        if (own) { r = own.light[at]!; g = own.light[at + 1]!; b = own.light[at + 2]!; covered = own.light[at + 3]! } else {
            for (let v = 0; v < span; v++) for (let u = 0; u < span; u++) {
                const n = ((y * STEP + v) * box.width + x * STEP + u) * 4
                r += bytes![n]!; g += bytes![n + 1]!; b += bytes![n + 2]!; covered += bytes![n + 3]!
                if (gray) shade += gray[n]!
            }
            r *= part; g *= part; b *= part; covered *= part / 255; shade *= part / 255
        }
        if (covered <= 0) continue
        const a = gray ? shade * alpha : covered * alpha, weight = a / covered, under = light[i + 3]!
        for (let c = 0; c < 3; c++) {
            const s = (c === 0 ? r : c === 1 ? g : b) * weight, d = light[i + c]!
            const result = blend === 'normal' ? s + d * (1 - a)
                : blend === 'screen' ? s + d - s * d / 255
                : s * (1 - under) + d * (1 - a) + (blend === 'multiply' ? s * d / 255
                    : 2 * d <= 255 * under ? 2 * s * d / 255 : 255 * a * under - 2 * (255 * under - d) * (255 * a - s) / 255)
            light[i + c] = result
            // A half float has 11 bits, and a GPU can cut the rest off, so each write can lose one part in 2048. A layer covers the losses below it.
            less[i + c] = less[i + c]! * (1 - a) + (own ? own.less[at + c]! * weight : 0) + result / 2048
            more[i + c] = more[i + c]! * (1 - a) + (own ? own.more[at + c]! * weight : 0)
        }
        light[i + 3] = a + under * (1 - a)
    }
}

/** Compose marks on a picture. Few are drawn ahead, because one can be as large as a frame. */
async function composed(ops: readonly DrawOp[], to: Picture, by: Composer): Promise<Picture> {
    const layers = layersOf(ops, to, by)
    const draw = ({ own, pictures, box }: Layer): Promise<(Uint8Array | Picture)[]> => Promise.all(own ? [own()] : pictures.map(marks => drawIn(marks, box, by)))
    const ahead: ReturnType<typeof draw>[] = []
    for (let i = 0, next = 0; i < layers.length; i++) {
        for (; next < Math.min(layers.length, i + 4); next++) {
            const drawn = draw(layers[next]!)
            // The loop awaits it later. A failure before that must not surface as an unhandled rejection.
            drawn.catch(() => {})
            ahead[next] = drawn
        }
        const [color, gray] = await ahead[i]!
        delete ahead[i]
        add(to, color!, gray as Uint8Array | undefined, layers[i]!)
    }
    return to
}

/** Compose a frame in floats, without its bloom. A value is the first pixel of its square. */
export function composeFrame(frame: Frame, width: number, height: number, draw: DrawPart): Promise<Picture> {
    const to = blank(0, 0, Math.ceil(width / STEP), Math.ceil(height / STEP), false)
    if (frame.background) {
        const [r, g, b, a] = parseColor(frame.background)
        for (let i = 0; i < to.light.length; i += 4) to.light.set([r * a, g * a, b * a, a], i)
    }
    return composed(frame.ops, to, { frame, scale: width / frame.width, draw })
}

/** What the CPU rounds away in a frame, in levels. An output larger than the film has the same layers, so the size of the film is enough. */
export async function measureRounding(frame: Frame, width: number, height: number, draw: DrawPart): Promise<Picture> {
    const w = Math.min(width, Math.round(frame.width)), h = Math.round(height * w / width), bytes = draw(frame, { x: 0, y: 0, width: frame.width, height: frame.height }, w, h)
    bytes.catch(() => {})
    const picture = await composeFrame(frame, w, h, draw), rounded = await bytes
    for (let y = 0; y < picture.height; y++) for (let x = 0; x < picture.width; x++) for (let c = 0; c < 3; c++) picture.light[(y * picture.width + x) * 4 + c]! -= rounded[(y * w + x) * STEP * 4 + c]!
    return picture
}

/**
 * The picture of the CPU without its rounding, or `half` where the two can be equal: a mark can end between the pixels
 * that the rounding was measured in, the writes of half floats make a picture darker, and a blur is not exact.
 */
export function withoutRounding(cpu: Uint8Array, half: Uint8Array, width: number, { width: columns, height: rows, light, less, more }: Picture): Uint8Array {
    // The least and the most rounding of the four pixels around each square.
    const least = new Float32Array(light.length), most = new Float32Array(light.length)
    for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) for (let c = 0; c < 3; c++) {
        const right = x + 1 < columns ? 4 : 0, below = y + 1 < rows ? columns * 4 : 0, i = (y * columns + x) * 4 + c
        least[i] = Math.min(light[i]! - less[i]!, light[i + right]! - less[i + right]!, light[i + below]! - less[i + below]!, light[i + below + right]! - less[i + below + right]!)
        most[i] = Math.max(light[i]! + more[i]!, light[i + right]! + more[i + right]!, light[i + below]! + more[i + below]!, light[i + below + right]! + more[i + below + right]!)
    }
    const out = new Uint8ClampedArray(cpu), height = cpu.length / 4 / width
    for (let y = 0; y < height; y++) {
        const row = Math.floor(y * rows / height) * columns
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4, at = (row + Math.floor(x * columns / width)) * 4
            for (let c = 0; c < 3; c++) out[i + c] = Math.max(cpu[i + c]! + least[at + c]!, Math.min(cpu[i + c]! + most[at + c]!, half[i + c]!))
        }
    }
    return new Uint8Array(out.buffer)
}
