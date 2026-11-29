/** Screens: a color, a picture that is made of functions, or any drawing of the stage. */
import { isGradient, parseColor, sampleStops, toPaint, type ColorInput, type Paint, type Rgba } from '../../color'
import { drawingOps, type DrawOp } from '../../display'
import { hash } from '../../noise'
import { coverage, type Grid } from '../../materials/mask'
import { Node } from '../../node'
import { clock } from '../../track'
import { penShape } from '../sight'
import { merge, part3d, pose3d, sheet, shown, type Material3D, type Part3D, type Pose3D, type Vec3 } from './kit'

type Tint = readonly [number, number, number]
/** What a screen shows: a color, 'code', 'terminal', 'chart', 'chat' or 'off', a drawing of the stage, or a function of the place, from the left and from the top, that gives red, green and blue from 0 to 1. */
export type ScreenContent = ColorInput | 'off' | 'code' | 'terminal' | 'chart' | 'chat' | Node | ((x: number, y: number, time: number) => Tint)

const line = (v: number) => Math.pow(Math.max(0, v), 2.2)
const tint = (color: string): Tint => { const c = toPaint(parseColor(color)) as Rgba; return [line(c[0] / 255), line(c[1] / 255), line(c[2] / 255)] }

/** Rows of words as bars: code, or the output of a program. */
function rows(colors: readonly string[], back: string, o: { rows: number; gutter: number; words: number; indent: boolean; seed: number; grow?: number }): (x: number, y: number, time: number, wide: number) => Tint {
    const paints = colors.map(tint), ground = tint(back), dim = tint('#3a4356')
    return (x, y, time, wide) => {
        const top = 0.05, r = (y - top) / (1 - 2 * top) * o.rows, i = Math.floor(r), v = r - i
        if (i < 0 || i >= o.rows) return ground
        const s = o.seed + i * 13.7, px = x * wide
        if (v < 0.24 || v > 0.76) return ground
        if (o.gutter > 0 && px < o.gutter) return px > o.gutter * 0.35 && px < o.gutter * 0.62 ? dim : ground
        // A part of the rows is empty, and the rest has words.
        if (hash(s) < 0.1) return ground
        let at = o.gutter + 0.03 + (o.indent ? [0, 0.06, 0.12, 0.12, 0.18, 0.06][Math.floor(hash(s + 1) * 6)]! : 0)
        const words = 2 + Math.floor(hash(s + 2) * o.words), last = i === o.rows - 2
        for (let w = 0; w < words; w++) {
            const long = 0.03 + 0.11 * hash(s + w * 3.1 + 4)
            if (px >= at && px < at + long) return at + long < wide - 0.05 ? paints[Math.floor(hash(s + w * 1.7 + 9) * paints.length)]! : ground
            at += long + 0.02
        }
        // The cursor blinks at the end of the last row.
        if (last && px >= at && px < at + 0.018 && (time * 1.6) % 1 < 0.55) return paints[0]!
        return ground
    }
}
function chart(): (x: number, y: number, time: number, wide: number) => Tint {
    const ground = tint('#10151f'), grid = tint('#1f2a3d'), one = tint('#4fb3ff'), two = tint('#ffb347'), fill = tint('#1b3350')
    const curve = (x: number, time: number, k: number) => 0.5 + 0.2 * Math.sin(x * 5 + k * 2 + time * 0.3) + 0.11 * Math.sin(x * 13 + k * 5 - time * 0.5) + (k === 0 ? 0.16 * x : -0.1 * x) - 0.05
    return (x, y, time) => {
        const u = (x - 0.07) / 0.87, v = (0.92 - y) / 0.84
        if (u < 0 || u > 1 || v < 0 || v > 1) return ground
        const a = curve(u, time, 0), b = curve(u, time, 1), steep = 0.0065
        if (Math.abs(v - a) < steep * 1.4) return one
        if (Math.abs(v - b) < steep * 1.2) return two
        if ((v * 5) % 1 < 0.032 || (u * 8) % 1 < 0.022) return grid
        return v < a ? fill : ground
    }
}
function chat(): (x: number, y: number, time: number, wide: number) => Tint {
    const ground = tint('#f4f5f7'), mine = tint('#3f7bf2'), other = tint('#dfe3ea'), ink = tint('#8d95a3'), light = tint('#b9d0ff'), boxes = [[0.06, 0.07, 0.62, 2, 0], [0.34, 0.26, 0.6, 1, 1], [0.06, 0.39, 0.7, 3, 0], [0.42, 0.63, 0.52, 2, 1], [0.06, 0.82, 0.3, 1, 0]] as const
    return (x, y, _t, wide) => {
        for (const [bx, by, bw, lines, own] of boxes) {
            const h = 0.035 + lines * 0.045, dx = Math.max(Math.abs(x - bx - bw / 2) - bw / 2 + 0.035, 0) * wide, dy = Math.max(Math.abs(y - by - h / 2) - h / 2 + 0.035, 0)
            if (dx * dx + dy * dy > 0.035 * 0.035) continue
            const r = (y - by - 0.018) / 0.045, i = Math.floor(r), v = r - i, end = bx + bw - 0.05 - (i === lines - 1 ? bw * 0.3 : 0)
            if (i >= 0 && i < lines && v > 0.28 && v < 0.68 && x > bx + 0.04 && x < end) return own ? light : ink
            return own ? mine : other
        }
        return ground
    }
}

/** A drawing as pixels of plain light, made with no browser. */
class Drawn {
    private readonly made = new Map<number, Float32Array>()
    readonly width: number
    readonly height: number
    private readonly box: { x: number; y: number; width: number; height: number }
    constructor(private readonly node: Node, aspect: number, what: string) {
        const b = node.bounds()
        if (!(b.width > 0 && b.height > 0)) throw new Error(`${what}: the drawing for the screen has no size. Give one with a width and a height, such as a group with a rect behind its texts`)
        // The whole drawing shows, in the shape of the screen.
        const w = Math.max(b.width, b.height * aspect), h = w / aspect
        this.box = { x: b.x + b.width / 2 - w / 2, y: b.y + b.height / 2 - h / 2, width: w, height: h }
        this.width = Math.max(64, Math.min(1400, Math.round(w)))
        this.height = Math.max(64, Math.round(this.width / aspect))
    }
    at(time: number): Float32Array {
        let data = this.made.get(time)
        if (!data) {
            // Frames are painted after they are prepared, so the last few pictures stay.
            if (this.made.size > 5) this.made.delete(this.made.keys().next().value!)
            const saved = clock.now
            clock.now = time
            try { this.made.set(time, data = this.paint()) } finally { clock.now = saved }
        }
        return data
    }
    private paint(): Float32Array {
        const { width: W, height: H, box } = this, out = new Float32Array(W * H * 3), step = box.width / W, grid: Grid = { width: W, height: H, x: box.x + step / 2, y: box.y + step / 2, step }
        const lay = (cover: Float32Array, paint: Paint, alpha: number) => {
            for (let k = 0; k < W * H; k++) {
                const c = cover[k]!
                if (c <= 0.002) continue
                const color = isGradient(paint) ? gradientAt(paint, box.x + (k % W + 0.5) * step, box.y + (Math.floor(k / W) + 0.5) * step) : paint, a = Math.min(1, c) * alpha * color[3]
                for (let j = 0; j < 3; j++) out[k * 3 + j]! += (line(color[j as 0 | 1 | 2] / 255) - out[k * 3 + j]!) * a
            }
        }
        const draw = (ops: readonly DrawOp[], alpha: number): void => {
            for (const op of ops) {
                if (op.kind === 'layer') { draw(op.ops.slice(op.under ?? 0), alpha * op.alpha); continue }
                if (op.kind === 'image') throw new Error('prop3d: the drawing for a screen has an image, and a screen shows shapes and texts. For a picture, give screen a function of the place that gives its colors')
                if (op.fill) lay(coverage(op.path, grid), op.fill, op.fillAlpha * alpha)
                if (op.stroke && op.strokeWidth > 0 && op.strokePath.length > 0) lay(coverage(penShape(op.strokePath, { width: op.strokeWidth, cap: op.cap, join: op.join }, 1 / step), grid), op.stroke, op.strokeAlpha * alpha)
            }
        }
        draw(drawingOps(this.node, { backdrop: [0, 0, 0, 1], marks: null, dim: 1, mostBlur: Infinity }, () => undefined), 1)
        return out
    }
}
function gradientAt(g: Exclude<Paint, Rgba>, x: number, y: number): Rgba {
    if (g.type === 'linear') { const dx = g.to[0] - g.from[0], dy = g.to[1] - g.from[1]; return sampleStops(g.stops, Math.max(0, Math.min(1, ((x - g.from[0]) * dx + (y - g.from[1]) * dy) / (dx * dx + dy * dy || 1)))) }
    if (g.type === 'radial') return sampleStops(g.stops, Math.max(0, Math.min(1, Math.hypot(x - g.center[0], y - g.center[1]) / (g.radius || 1))))
    return sampleStops(g.stops, 0)
}

/** The colors of a screen: for a place from the left and from the top. */
export function screenMaterial(name: string, content: ScreenContent | undefined, start: ScreenContent, wide: number, high: number): Material3D {
    const c = content ?? start, aspect = wide / high, base = { color: '#ffffff', rough: 0.22, metal: 0.94, shadow: false, glow: 1 }
    if (c === 'off') return { color: '#0b0d11', rough: 0.12 }
    if (c instanceof Node) {
        const drawn = new Drawn(c, aspect, `prop3d.${name}`)
        return { ...base, texture: (u, v, time) => {
            const data = drawn.at(time), { width: W, height: H } = drawn, x = Math.max(0, Math.min(W - 1.001, u * W - 0.5)), y = Math.max(0, Math.min(H - 1.001, (1 - v) * H - 0.5)), i = x | 0, j = y | 0, s = x - i, t = y - j, o = (j * W + i) * 3, i1 = i + 1 < W ? 3 : 0, j1 = j + 1 < H ? W * 3 : 0
            return [0, 1, 2].map((k) => (data[o + k]! * (1 - s) + data[o + i1 + k]! * s) * (1 - t) + (data[o + j1 + k]! * (1 - s) + data[o + j1 + i1 + k]! * s) * t) as unknown as Tint
        } }
    }
    if (typeof c === 'function') return { ...base, texture: (u, v, time) => { const q = c(u, 1 - v, time); return [line(q[0]), line(q[1]), line(q[2])] } }
    const made = c === 'code' ? rows(['#c792ea', '#82aaff', '#c3e88d', '#f0f2f7', '#f0f2f7', '#f78c6c', '#89ddff'], '#161b26', { rows: high > wide ? 30 : 22, gutter: 0.09, words: 6, indent: true, seed: 3 })
        : c === 'terminal' ? rows(['#7fe0a0', '#7fe0a0', '#d7dde8', '#d7dde8'], '#0c1015', { rows: high > wide ? 30 : 20, gutter: 0, words: 7, indent: false, seed: 41 }) : c === 'chart' ? chart() : c === 'chat' ? chat() : null
    if (made) return { ...base, texture: (u, v, time) => made(u, 1 - v, time, aspect) }
    if (typeof c === 'string' || Array.isArray(c)) {
        try { toPaint(c as ColorInput) } catch { throw new Error(`prop3d.${name}: screen is ${shown(c)}. Give a color, 'code', 'terminal', 'chart', 'chat' or 'off', a drawing, or a function of x and y that gives [red, green, blue] from 0 to 1`) }
    }
    return { ...base, color: c as ColorInput, texture: (u, v) => 1 - 0.16 * Math.hypot(u - 0.5, v - 0.5) }
}
/** A screen that stands and looks to -y, with its middle at the origin. */
const screenMesh = (wide: number, high: number, corner: number) => sheet((u, v): Vec3 => {
    const x = (u - 0.5) * wide, z = (v - 0.5) * high, cx = Math.max(Math.abs(x) - (wide / 2 - corner), 0), cz = Math.max(Math.abs(z) - (high / 2 - corner), 0), d = Math.hypot(cx, cz), k = d > corner ? corner / d : 1
    return [Math.sign(x) * (Math.min(Math.abs(x), wide / 2 - corner) + cx * k), 0, Math.sign(z) * (Math.min(Math.abs(z), high / 2 - corner) + cz * k)]
}, corner > 0 ? 24 : 6, corner > 0 ? 48 : 4)
export const screenPart = (name: string, content: ScreenContent | undefined, start: ScreenContent, wide: number, high: number, pose: Pose3D = pose3d(), corner = 0): Part3D => part3d(merge(screenMesh(wide, high, corner)), screenMaterial(name, content, start, wide, high), pose)
