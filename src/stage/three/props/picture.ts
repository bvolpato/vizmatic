/** A drawing of the stage as pixels, made with no browser, for a screen in a scene. */
import { isGradient, sampleStops, type Paint, type Rgba } from '../../color'
import { BLUR_REACH, drawingOps, glowOf, glowProfile, marksBounds, type DrawOp, type LayerOp, type PathOp } from '../../display'
import { pathBounds, type Path } from '../../geometry'
import { coverage } from '../../materials/mask'
import type { BlendMode, Node } from '../../node'
import { clock } from '../../track'
import { dashed, penShape } from '../sight'

interface Box { x: number; y: number; width: number; height: number }
/** A part of the picture, in whole texels: red, green, blue and alpha, with the colors times the alpha. */
interface Sheet { x: number; y: number; w: number; h: number; data: Float32Array }
interface Texels { x: number; y: number; w: number; h: number; cover: Float32Array }

const same = (a: unknown, b: unknown): boolean => a === b || (!!a && !!b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b) && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((key) => same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])))
const sameList = (a: readonly unknown[] | null | undefined, b: readonly unknown[] | null | undefined): boolean => a === b || (!!a && !!b && a.length === b.length && a.every((v, k) => v === b[k]))
/** Are two lists of marks the same picture? A path that did not change is the same object. */
function sameOps(a: readonly DrawOp[], b: readonly DrawOp[]): boolean {
    return a.length === b.length && a.every((p, k) => {
        const q = b[k]!
        if (p.kind === 'layer' || q.kind === 'layer') return p.kind === 'layer' && q.kind === 'layer' && p.alpha === q.alpha && p.blend === q.blend && p.blur === q.blur && p.under === q.under && sameList(p.clips, q.clips) && sameOps(p.ops, q.ops) && (p.matte === q.matte || (!!p.matte && !!q.matte && p.matte.invert === q.matte.invert && sameOps(p.matte.ops, q.matte.ops)))
        if (p.kind === 'image' || q.kind === 'image') return false
        return p.path === q.path && p.strokePath === q.strokePath && sameList(p.clips, q.clips) && p.fillAlpha === q.fillAlpha && p.strokeAlpha === q.strokeAlpha && p.strokeWidth === q.strokeWidth && p.cap === q.cap && p.join === q.join && p.dashOffset === q.dashOffset && p.glow === q.glow && p.blend === q.blend && same(p.fill, q.fill) && same(p.stroke, q.stroke) && same(p.dash, q.dash) && same(p.glowColor, q.glowColor)
    })
}

const BLENDS: Readonly<Record<Exclude<BlendMode, 'normal'>, (under: number, over: number) => number>> = { screen: (b, s) => b + s - b * s, multiply: (b, s) => b * s, overlay: (b, s) => (b <= 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s)) }

/** A drawing in the shape of a screen. All of it shows. */
export class Drawn {
    readonly width: number
    readonly height: number
    private readonly box: Box
    private readonly step: number
    private readonly made = new Map<number, Uint8ClampedArray>()
    private last: { ops: readonly DrawOp[]; data: Uint8ClampedArray } | null = null
    constructor(private readonly node: Node, aspect: number, private readonly what: string) {
        const b = node.bounds()
        if (!(b.width > 0 && b.height > 0)) throw new Error(`${what}: the drawing for the screen has no size. Give one with a width and a height, such as a group with a rect behind its texts`)
        const w = Math.max(b.width, b.height * aspect), h = w / aspect
        this.box = { x: b.x + b.width / 2 - w / 2, y: b.y + b.height / 2 - h / 2, width: w, height: h }
        this.width = Math.max(64, Math.min(1400, Math.round(w)))
        this.height = Math.max(64, Math.floor(this.width / aspect))
        this.step = w / this.width
    }
    /** Its red, green and blue at a time. A drawing that does not change is painted one time. */
    at(time: number): Uint8ClampedArray {
        let data = this.made.get(time)
        if (!data) {
            const saved = clock.now
            clock.now = time
            try {
                const ops = drawingOps(this.node, { backdrop: [0, 0, 0, 1], marks: null, dim: 1, mostBlur: Infinity }, () => undefined)
                if (this.last && sameOps(this.last.ops, ops)) data = this.last.data
                else this.last = { ops, data: data = this.paint(ops) }
            } finally { clock.now = saved }
            // Frames are painted after they are prepared, so the last few pictures stay.
            if (this.made.size > 3) this.made.delete(this.made.keys().next().value!)
            this.made.set(time, data)
        }
        return data
    }
    private paint(ops: readonly DrawOp[]): Uint8ClampedArray {
        const { width: w, height: h } = this, sheet: Sheet = { x: 0, y: 0, w, h, data: new Float32Array(w * h * 4) }, out = new Uint8ClampedArray(w * h * 3)
        for (let k = 3; k < sheet.data.length; k += 4) sheet.data[k] = 1
        this.draw(ops, sheet)
        for (let k = 0; k < w * h; k++) for (let j = 0; j < 3; j++) out[k * 3 + j] = sheet.data[k * 4 + j]! * 255
        return out
    }
    /** The texels of a box that are on a sheet. */
    private texels(b: Box | null, pad: number, sheet: Sheet): Omit<Texels, 'cover'> | null {
        if (!b) return null
        const x0 = Math.max(sheet.x, Math.floor((b.x - pad - this.box.x) / this.step)), y0 = Math.max(sheet.y, Math.floor((b.y - pad - this.box.y) / this.step)), x1 = Math.min(sheet.x + sheet.w, Math.ceil((b.x + b.width + pad - this.box.x) / this.step)), y1 = Math.min(sheet.y + sheet.h, Math.ceil((b.y + b.height + pad - this.box.y) / this.step))
        return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null
    }
    private cover(path: Path, q: Omit<Texels, 'cover'>): Texels {
        const { step, box } = this
        return { ...q, cover: coverage(path, { width: q.w, height: q.h, x: box.x + (q.x + 0.5) * step, y: box.y + (q.y + 0.5) * step, step }) }
    }
    /** What a path covers, in its clips. */
    private shape(path: Path, clips: readonly Path[] | undefined, sheet: Sheet): Texels | null {
        const q = this.texels(pathBounds(path), 0, sheet), made = q && this.cover(path, q)
        if (made && clips) for (const clip of clips) { const held = this.cover(clip, made); for (let k = 0; k < made.cover.length; k++) made.cover[k]! *= held.cover[k]! }
        return made
    }
    /** Lay a paint on a sheet, where a shape covers it. */
    private lay(shape: Texels | null, paint: Paint, alpha: number, blend: BlendMode, sheet: Sheet): void {
        if (!shape || alpha <= 0) return
        const { box, step } = this, flat = isGradient(paint) ? null : paint
        for (let j = 0; j < shape.h; j++) for (let i = 0; i < shape.w; i++) {
            const c = shape.cover[j * shape.w + i]!
            if (c <= 0.002) continue
            const color = flat ?? gradientAt(paint as Exclude<Paint, Rgba>, box.x + (shape.x + i + 0.5) * step, box.y + (shape.y + j + 0.5) * step), a = Math.min(1, c) * alpha * color[3]
            put(sheet.data, ((shape.y + j - sheet.y) * sheet.w + shape.x + i - sheet.x) * 4, color[0] / 255 * a, color[1] / 255 * a, color[2] / 255 * a, a, blend)
        }
    }
    private draw(ops: readonly DrawOp[], sheet: Sheet): void {
        for (const op of ops) {
            if (op.kind === 'image') throw new Error(`${this.what}: the drawing for the screen has an image, and a screen shows shapes and texts. For a picture, give screen a function of the place that gives its colors`)
            if (op.kind === 'layer') { this.layer(op, sheet); continue }
            if (op.blend !== 'normal' && op.fill && op.fillAlpha > 0 && op.stroke && op.strokeAlpha > 0) {
                // A fill and its line are one mark, so they blend one time with what is behind them.
                this.layer({ kind: 'layer', ops: [{ ...op, blend: 'normal' }], alpha: 1, blend: op.blend, blur: 0, matte: null }, sheet)
                continue
            }
            if (op.glow > 0) this.glow(op, sheet)
            if (op.fill && op.fillAlpha > 0) this.lay(this.shape(op.path, op.clips, sheet), op.fill, op.fillAlpha, op.blend, sheet)
            if (op.stroke && op.strokeAlpha > 0 && op.strokeWidth > 0 && op.strokePath.length > 0) this.lay(this.shape(this.line(op), op.clips, sheet), op.stroke, op.strokeAlpha, op.blend, sheet)
        }
    }
    private line(op: PathOp): Path { return penShape(op.dash?.length ? dashed(op.strokePath, op.dash, op.dashOffset) : op.strokePath, { width: op.strokeWidth, cap: op.cap, join: op.join }, 1 / this.step) }
    private glow(op: PathOp, sheet: Sheet): void {
        const color = glowOf(op), { width, sigma, alpha } = glowProfile(op), path = op.strokePath.length ? op.strokePath : op.path, q = this.texels(pathBounds(path), width / 2 + 3 * sigma, sheet)
        if (!color || !q) return
        const made = this.cover(penShape(path, { width, cap: 'round', join: 'round' }, 1 / this.step), q)
        soften(made.cover, q.w, q.h, 1, sigma / this.step)
        if (op.clips) for (const clip of op.clips) { const held = this.cover(clip, q); for (let k = 0; k < made.cover.length; k++) made.cover[k]! *= held.cover[k]! }
        this.lay(made, [color[0], color[1], color[2], 1], alpha * Math.max(op.fillAlpha, op.strokeAlpha) * color[3], 'screen', sheet)
    }
    /** Marks that are one picture: they are drawn on a sheet of their own, blurred, cut by the matte, and laid down. */
    private layer(op: LayerOp, sheet: Sheet): void {
        const tail = BLUR_REACH * op.blur, q = op.under === undefined ? this.texels(marksBounds(op.ops), tail, sheet) : { x: sheet.x, y: sheet.y, w: sheet.w, h: sheet.h }
        if (!q || op.alpha <= 0) return
        const own: Sheet = { ...q, data: new Float32Array(q.w * q.h * 4) }
        if (op.under !== undefined) for (let k = 3; k < own.data.length; k += 4) own.data[k] = 1
        this.draw(op.ops, own)
        if (op.blur > 0) soften(own.data, q.w, q.h, 4, op.blur / this.step)
        if (op.matte) {
            const cut: Sheet = { ...q, data: new Float32Array(q.w * q.h * 4) }
            this.draw(op.matte.ops, cut)
            for (let k = 0; k < own.data.length; k += 4) { const keep = op.matte.invert ? 1 - cut.data[k + 3]! : cut.data[k + 3]!; for (let j = 0; j < 4; j++) own.data[k + j]! *= keep }
        }
        const held = (op.clips ?? []).map((clip) => this.cover(clip, q).cover)
        for (let k = 0; k < q.w * q.h; k++) {
            const a = held.reduce((v, cover) => v * cover[k]!, op.alpha), o = k * 4
            if (a > 0 && own.data[o + 3]! > 0) put(sheet.data, ((q.y - sheet.y + Math.floor(k / q.w)) * sheet.w + q.x - sheet.x + k % q.w) * 4, own.data[o]! * a, own.data[o + 1]! * a, own.data[o + 2]! * a, own.data[o + 3]! * a, op.blend)
        }
    }
}
/** Put a color, which is times its alpha, over another one. */
function put(data: Float32Array, o: number, r: number, g: number, b: number, a: number, blend: BlendMode): void {
    const under = data[o + 3]!, keep = 1 - a
    if (blend === 'normal') { data[o] = r + data[o]! * keep; data[o + 1] = g + data[o + 1]! * keep; data[o + 2] = b + data[o + 2]! * keep }
    else if (a > 0) {
        const mix = BLENDS[blend], over = [r, g, b]
        for (let j = 0; j < 3; j++) { const d = data[o + j]!; data[o + j] = over[j]! * (1 - under) + d * keep + (under > 0 ? a * under * mix(d / under, over[j]! / a) : 0) }
    }
    data[o + 3] = a + under * keep
}
/** A blur with a standard deviation of `sigma` texels: three means of a row and of a column are near to it. */
function soften(data: Float32Array, w: number, h: number, each: number, sigma: number): void {
    const wide = Math.floor((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2 + 0.5)
    if (wide < 1) return
    const line = new Float64Array(Math.max(w, h) + 2 * wide + 1)
    const pass = (from: number, step: number, n: number): void => {
        let sum = 0
        line[0] = 0
        for (let k = 0; k < n; k++) line[k + 1] = sum += data[from + k * step]!
        for (let k = 0; k < n; k++) data[from + k * step] = (line[Math.min(n, k + wide + 1)]! - line[Math.max(0, k - wide)]!) / (2 * wide + 1)
    }
    for (let times = 0; times < 3; times++) for (let j = 0; j < each; j++) {
        for (let y = 0; y < h; y++) pass(y * w * each + j, each, w)
        for (let x = 0; x < w; x++) pass(x * each + j, w * each, h)
    }
}
function gradientAt(g: Exclude<Paint, Rgba>, x: number, y: number): Rgba {
    if (g.type === 'linear') { const dx = g.to[0] - g.from[0], dy = g.to[1] - g.from[1]; return sampleStops(g.stops, Math.max(0, Math.min(1, ((x - g.from[0]) * dx + (y - g.from[1]) * dy) / (dx * dx + dy * dy || 1)))) }
    if (g.type === 'radial') return sampleStops(g.stops, Math.max(0, Math.min(1, Math.hypot(x - g.center[0], y - g.center[1]) / (g.radius || 1))))
    return sampleStops(g.stops, 0)
}
