/**
 * A surface is a color and a height for each texel, and how much it shines. The light comes after: the same maps
 * can be lit from any side. Lengths are in pixels of the stage, with the origin in the middle of the material.
 */
import type { Grid } from './mask'
import { clamp } from './noise'

/** A piece of a surface. `depth` is the height in stage pixels: up is toward the viewer. */
export interface Maps {
    readonly width: number
    readonly height: number
    readonly depth: Float32Array
    /** Red, green and blue from 0 to 255 for each texel, with no light in them. */
    readonly color: Float32Array
    /** 0 for a dull texel, 1 for one that shines as a mirror does. Null for a surface with no shine. */
    readonly shine: Float32Array | null
}

export interface Surface {
    readonly width: number
    readonly height: number
    /** The longest way from the lowest to the highest point, in stage pixels. Shadows are no longer than it needs. */
    readonly relief: number
    /** How wide the dark places in the corners are, in stage pixels. */
    readonly crease: number
    readonly shiny: boolean
    /** How sharp the shine is: the number of times that its cosine is squared. */
    readonly polish: number
    /** The shine is a band across fine lines from side to side, as on brushed metal. */
    readonly brushed: boolean
    /** The part of each texel that its two neighbors on a line get, for a surface of fine hard edges: it would pulse in a slow pan. */
    readonly soft: number
    /** Fill the maps of a piece. The middle of texel (i, j) is at `x + i * step`, `y + j * step`. */
    paint(maps: Maps, x: number, y: number, step: number): void
}

export function newMaps(width: number, height: number, shiny: boolean): Maps {
    const n = width * height
    return { width, height, depth: new Float32Array(n), color: new Float32Array(n * 3), shine: shiny ? new Float32Array(n) : null }
}

/** A light from a far place, such as the sun: one direction for the whole surface. */
export interface FarLight {
    /** The direction to the light: right, down, and toward the viewer. Its length is 1. */
    readonly x: number
    readonly y: number
    readonly z: number
    readonly strength: number
    /** The part of the light that comes from everywhere. */
    readonly ambient: number
    /** The color of the light, with a mean of 1. */
    readonly color: readonly [number, number, number]
    /** The color of the shade. */
    readonly shade: readonly [number, number, number]
    /** How much the light falls off from the side that it comes from to the other side: from 0 to 1. */
    readonly fall: number
}

/** The mean of a square around each texel, with running sums. `line` and `out` have the size of the map. */
export function blur(from: Float32Array, to: Float32Array, width: number, height: number, radius: number, work: Float32Array): void {
    const r = Math.max(1, Math.round(radius)), span = 1 / (2 * r + 1)
    for (let y = 0; y < height; y++) {
        const row = y * width
        let sum = from[row]! * (r + 1)
        for (let i = 1; i <= r; i++) sum += from[row + Math.min(i, width - 1)]!
        for (let x = 0; x < width; x++) {
            work[row + x] = sum * span
            sum += from[row + Math.min(x + r + 1, width - 1)]! - from[row + Math.max(x - r, 0)]!
        }
    }
    const sums = new Float64Array(width)
    for (let x = 0; x < width; x++) sums[x] = work[x]! * (r + 1)
    for (let i = 1; i <= r; i++) {
        const row = Math.min(i, height - 1) * width
        for (let x = 0; x < width; x++) sums[x] = sums[x]! + work[row + x]!
    }
    for (let y = 0; y < height; y++) {
        const row = y * width, add = Math.min(y + r + 1, height - 1) * width, drop = Math.max(y - r, 0) * width
        for (let x = 0; x < width; x++) {
            to[row + x] = sums[x]! * span
            sums[x] = sums[x]! + work[add + x]! - work[drop + x]!
        }
    }
}

/**
 * How high a light from one side does not reach, for each texel: the height of the shadow. It goes over the map
 * one time from the side of the light, so a long shadow costs the same as a short one.
 */
export function shadowHeight(depth: Float32Array, out: Float32Array, width: number, height: number, light: { x: number; y: number; z: number }, step: number): void {
    const flat = Math.sqrt(light.x * light.x + light.y * light.y)
    if (flat < 0.02) { out.set(depth); return }
    const down = light.z / flat * step
    const across = Math.abs(light.x) > Math.abs(light.y)
    const major = across ? light.x : light.y, minor = across ? light.y : light.x
    // One step to the light along the longer axis, and the fraction of a texel along the other one.
    const slant = minor / Math.abs(major), fall = down * Math.sqrt(1 + slant * slant)
    const whole = Math.floor(slant), part = slant - whole
    const toward = major > 0 ? 1 : -1
    if (across) {
        for (let n = 0; n < width; n++) {
            const x = toward > 0 ? width - 1 - n : n, from = x + toward
            for (let y = 0; y < height; y++) {
                const i = y * width + x
                let h = depth[i]!
                if (n > 0) {
                    const a = clamp(y + whole, 0, height - 1) * width + from, b = clamp(y + whole + 1, 0, height - 1) * width + from
                    const s = out[a]! + (out[b]! - out[a]!) * part - fall
                    if (s > h) h = s
                }
                out[i] = h
            }
        }
        return
    }
    for (let n = 0; n < height; n++) {
        const y = toward > 0 ? height - 1 - n : n, row = y * width, from = (y + toward) * width
        for (let x = 0; x < width; x++) {
            let h = depth[row + x]!
            if (n > 0) {
                const a = clamp(x + whole, 0, width - 1), b = clamp(x + whole + 1, 0, width - 1)
                const s = out[from + a]! + (out[from + b]! - out[from + a]!) * part - fall
                if (s > h) h = s
            }
            out[row + x] = h
        }
    }
}

/** Light over 1 does not cut off: it comes near to white, as on film. */
export function shoulder(value: number): number {
    if (value <= 0.82) return value < 0 ? 0 : value
    const over = value - 0.82
    return 0.82 + 0.18 * (over / (over + 0.18))
}

/** What a lamp needs to light a picture again: the color, the slope and the shine of each texel, as bytes. */
export interface Kept {
    readonly width: number
    readonly height: number
    /** The picture with the light from far, and its alpha. */
    readonly lit: Uint8ClampedArray
    readonly color: Uint8Array
    /** The direction that a texel faces, right and down, from -127 to 127. */
    readonly facing: Int8Array
    /** How open a texel is to light from all sides, from 0 to 255 for 1.2. */
    readonly open: Uint8Array
    readonly shine: Uint8Array | null
    /** How steep the light must be to get to a texel from the left, the right, the top and the bottom: see `steepness`. */
    readonly horizon: Uint8Array
}

/** The tangent of an angle as a byte: fine for the low angles, where a small change moves a shadow far. */
const steepness = (tangent: number): number => 255 * tangent / (tangent + 0.5)

/**
 * A change that a layer makes to a piece of a surface, such as paint on it or an edge around it. A layer that cuts
 * gives an alpha for each texel.
 */
export interface Layer {
    readonly cuts: boolean
    /** The width of the shadow and of the light that the layer makes outside its own marks, in stage pixels. */
    readonly reach: number
    /** How far the layer goes up or down, in stage pixels. */
    readonly relief: number
    apply(maps: Maps, grid: Grid, alpha: Float32Array | null): void
}

export interface Part {
    readonly x: number
    readonly y: number
    readonly width: number
    readonly height: number
}

/** Where a lamp looks for what is in its way, in stage pixels: near steps that are close, and far steps that are wide. */
const LOOKS = [1, 2.2, 4, 7, 11, 16] as const

/** The margin that the shadows and the dark corners of a tile need from the tiles around it, in texels. */
function marginOf(surface: Surface, light: FarLight, step: number, layers: readonly Layer[], keep: boolean): number {
    const flat = Math.sqrt(light.x * light.x + light.y * light.y)
    const relief = surface.relief + layers.reduce((most, layer) => Math.max(most, layer.relief), 0)
    const shadow = relief * Math.min(8, flat / Math.max(0.05, light.z))
    return Math.ceil(Math.max(surface.crease, Math.min(shadow, 60), keep ? LOOKS[LOOKS.length - 1]! : 0, ...layers.map((layer) => layer.reach)) / step) + 2
}

const ROWS = 384

/**
 * A lit picture of a part of a surface. It is made in bands, so that the maps of a large wall are never all in
 * memory. With `keep`, it also gives what a lamp needs.
 */
export function develop(surface: Surface, light: FarLight, part: Part, scale: number, layers: readonly Layer[] = [], keep = false): { pixels: Uint8ClampedArray; kept: Kept | null } {
    const step = 1 / scale, width = Math.round(part.width * scale), height = Math.round(part.height * scale)
    const margin = marginOf(surface, light, step, layers, keep), cuts = layers.some((layer) => layer.cuts)
    const pixels = new Uint8ClampedArray(width * height * 4)
    const kept: Kept | null = keep ? {
        width, height, lit: pixels, color: new Uint8Array(width * height * 3), facing: new Int8Array(width * height * 2),
        open: new Uint8Array(width * height), shine: surface.shiny ? new Uint8Array(width * height) : null, horizon: new Uint8Array(width * height * 4),
    } : null
    let maps: Maps | null = null, low = new Float32Array(0), work = low, shadow = low
    for (let top = 0; top < height; top += ROWS) {
        const tall = Math.min(ROWS, height - top), w = width + margin * 2, h = tall + margin * 2, n = w * h
        if (!maps || maps.height !== h) {
            maps = newMaps(w, h, surface.shiny)
            low = new Float32Array(n)
            work = new Float32Array(n)
            shadow = new Float32Array(n)
        }
        const x = part.x + (0.5 - margin) * step, y = part.y + (top + 0.5 - margin) * step
        surface.paint(maps, x, y, step)
        const alpha = cuts ? new Float32Array(n).fill(1) : null
        for (const layer of layers) layer.apply(maps, { width: w, height: h, x, y, step }, alpha)
        if (surface.soft > 0) soften(maps, surface.soft, work)
        blur(maps.depth, low, w, h, surface.crease / step, work)
        shadowHeight(maps.depth, shadow, w, h, light, step)
        lightBand({ maps, low, shadow, alpha, surface, light, x, y, step, margin, width, tall, top, pixels, kept })
    }
    return { pixels, kept }
}

/** A part of each texel goes to its neighbors, in the color and in the height. */
function soften(maps: Maps, part: number, work: Float32Array): void {
    const { width, height, depth, color } = maps, keep = 1 - 2 * part
    for (let y = 0; y < height; y++) {
        const row = y * width
        let before = depth[row]!
        for (let x = 1; x < width - 1; x++) {
            const own = depth[row + x]!
            depth[row + x] = own * keep + (before + depth[row + x + 1]!) * part
            before = own
        }
        let r = color[row * 3]!, g = color[row * 3 + 1]!, b = color[row * 3 + 2]!
        for (let x = 1, c = row * 3 + 3; x < width - 1; x++, c += 3) {
            const r1 = color[c]!, g1 = color[c + 1]!, b1 = color[c + 2]!
            color[c] = r1 * keep + (r + color[c + 3]!) * part
            color[c + 1] = g1 * keep + (g + color[c + 4]!) * part
            color[c + 2] = b1 * keep + (b + color[c + 5]!) * part
            r = r1
            g = g1
            b = b1
        }
    }
    // The line above, as it was.
    for (const [list, channels] of [[depth, 1], [color, 3]] as const) {
        const stride = width * channels, above = channels === 1 ? work.subarray(0, stride) : new Float32Array(stride)
        above.set(list.subarray(0, stride))
        for (let y = 1; y < height - 1; y++) {
            for (let x = 0, at = y * stride; x < stride; x++, at++) {
                const own = list[at]!
                list[at] = own * keep + (above[x]! + list[at + stride]!) * part
                above[x] = own
            }
        }
    }
}

interface Band {
    maps: Maps; low: Float32Array; shadow: Float32Array; alpha: Float32Array | null; surface: Surface; light: FarLight
    x: number; y: number; step: number; margin: number; width: number; tall: number; top: number
    pixels: Uint8ClampedArray; kept: Kept | null
}

/** Light the part of a band that is inside its margin. */
function lightBand({ maps, low, shadow, alpha, surface, light, x, y, step, margin, width, tall, top, pixels: out, kept }: Band): void {
    const { depth, color, shine } = maps, w = maps.width
    const key = (1 - light.ambient) / Math.max(0.2, light.z) * light.strength
    const slope = 1 / (2 * step), soft = 1 / Math.max(0.35, surface.relief * 0.12), dark = 0.85 / surface.crease
    // The half way between the light and the viewer, for the shine.
    const hz = light.z + 1, half = 1 / Math.sqrt(light.x * light.x + light.y * light.y + hz * hz)
    const hx = light.x * half, hy = light.y * half, hh = hz * half
    const amb = light.ambient * light.strength, band = 0.9 / surface.width
    const [lr, lg, lb] = light.color, [sr, sg, sb] = light.shade
    const reach = 1 / (Math.abs(light.x) * surface.width / 2 + Math.abs(light.y) * surface.height / 2 + 1e-6)
    const looks = kept ? LOOKS.map((far) => Math.max(1, Math.round(far / step))).filter((far, k, list) => far < margin && far !== list[k - 1]) : []
    for (let j = 0; j < tall; j++) {
        const row = (j + margin) * w + margin
        let p = (top + j) * width
        const py = y + (j + margin) * step
        for (let i = 0; i < width; i++, p++) {
            const at = row + i, o = p * 4
            const gx = (depth[at - 1]! - depth[at + 1]!) * slope, gy = (depth[at - w]! - depth[at + w]!) * slope
            const n = 1 / Math.sqrt(1 + gx * gx + gy * gy)
            let lit = (gx * light.x + gy * light.y + light.z) * n
            if (lit < 0) lit = 0
            const hidden = (shadow[at]! - depth[at]!) * soft
            if (hidden > 0.02) lit *= hidden > 1 ? 0 : 1 - hidden
            const below = (low[at]! - depth[at]!) * dark
            const open = below > 0 ? 1 / (1 + below * 0.9) : 1 + (below > -0.6 ? -below : 0.6) * 0.1
            const fall = 1 + light.fall * ((x + (i + margin) * step) * light.x + py * light.y) * reach
            const e = key * lit * fall * (open < 1 ? 0.55 + 0.45 * open : open), a = amb * open * (1 - 0.22 * gy * n) * (0.5 + 0.5 * fall)
            let spark = 0
            if (shine) {
                // On brushed metal, the viewer is near: each place along the lines sends another part of the room back.
                const along = surface.brushed ? hx - (x + (i + margin) * step) * band + (shine[at]! - 0.6) * 0.05 : 0
                // A wall of a cut is not a part of the brushed face.
                let s = surface.brushed && gx * gx + gy * gy < 0.1 ? 1 - along * along : (gx * hx + gy * hy + hh) * n
                if (s > 0 && lit > 0) {
                    for (let k = 0; k < surface.polish; k++) s *= s
                    spark = s * shine[at]! * key * lit * fall
                }
            }
            const c = at * 3
            const r = color[c]! * 0.00392157, g = color[c + 1]! * 0.00392157, b = color[c + 2]! * 0.00392157
            // The shine of a metal has the color of the metal. Any other shine has the color of the light.
            const hue = surface.brushed ? 0.95 / (r + g + b + 0.01) : 0, plain = surface.brushed ? 0.3 : 1
            out[o] = 255 * shoulder(Math.sqrt(r * r * (a * sr + e * lr) + spark * lr * (plain + r * hue)))
            out[o + 1] = 255 * shoulder(Math.sqrt(g * g * (a * sg + e * lg) + spark * lg * (plain + g * hue)))
            out[o + 2] = 255 * shoulder(Math.sqrt(b * b * (a * sb + e * lb) + spark * lb * (plain + b * hue)))
            out[o + 3] = alpha ? alpha[at]! * 255 : 255
            if (kept) {
                kept.color[p * 3] = clamp(color[c]!, 0, 255)
                kept.color[p * 3 + 1] = clamp(color[c + 1]!, 0, 255)
                kept.color[p * 3 + 2] = clamp(color[c + 2]!, 0, 255)
                kept.facing[p * 2] = gx * n * 127
                kept.facing[p * 2 + 1] = gy * n * 127
                kept.open[p] = clamp(open / 1.2 * 255, 0, 255)
                if (kept.shine) kept.shine[p] = clamp(shine![at]! / 1.5 * 255, 0, 255)
                const own = depth[at]!
                let west = 0, east = 0, north = 0, south = 0
                for (let k = 0; k < looks.length; k++) {
                    const far = looks[k]!, per = 1 / (far * step)
                    const a = (depth[at - far]! - own) * per, b = (depth[at + far]! - own) * per, c = (depth[at - far * w]! - own) * per, d = (depth[at + far * w]! - own) * per
                    if (a > west) west = a
                    if (b > east) east = b
                    if (c > north) north = c
                    if (d > south) south = d
                }
                const q = p * 4
                kept.horizon[q] = steepness(west)
                kept.horizon[q + 1] = steepness(east)
                kept.horizon[q + 2] = steepness(north)
                kept.horizon[q + 3] = steepness(south)
            }
        }
    }
}

/** A lamp near the surface: a point of light over it. */
export interface NearLight {
    readonly x: number
    readonly y: number
    /** How far over the surface it is, in stage pixels. */
    readonly z: number
    /** How far its light goes: at this distance along the surface, a quarter of it is left. */
    readonly reach: number
    readonly strength: number
    readonly color: readonly [number, number, number]
}

const SQUARES = /* linear light of a byte */ ((): Float32Array => { const t = new Float32Array(256); for (let i = 0; i < 256; i++) t[i] = i / 255 * (i / 255); return t })()
let curve: Uint8Array | undefined
/** The byte of a linear light from 0 to 4, in steps that are fine enough for the dark. */
function curveOf(): Uint8Array {
    if (!curve) {
        curve = new Uint8Array(4 * 16384 + 1)
        for (let i = 0; i < curve.length; i++) curve[i] = Math.round(255 * shoulder(Math.sqrt(i / 16384)))
    }
    return curve
}

/** Add a lamp to a picture. `x` and `y` are the place of its first texel on the surface. */
export function lightNear(kept: Kept, surface: Surface, lamp: NearLight, x: number, y: number, step: number): Uint8ClampedArray {
    const { width, height, lit, color, facing, open, shine, horizon } = kept, to = curveOf(), last = to.length - 1
    const out = new Uint8ClampedArray(lit.length)
    const reach = 1 / (lamp.reach * lamp.reach), band = 0.9 / surface.width
    const [lr, lg, lb] = lamp.color
    const BLOCK = 8, SIX = 6, row = new Float32Array((Math.ceil(width / BLOCK) + 2) * SIX)
    for (let j = 0; j < height; j++) {
        const py = y + (j + 0.5) * step, dy = lamp.y - py
        // The light changes slowly, so eight texels share one step of it.
        for (let k = 0, at = 0; k * BLOCK <= width + BLOCK; k++, at += SIX) {
            const dx = lamp.x - (x + (k * BLOCK + 0.5) * step), flat = dx * dx + dy * dy, d = 1 / Math.sqrt(flat + lamp.z * lamp.z)
            const far = 1 + flat * reach, e = lamp.strength / (far * far)
            row[at] = dx * d
            row[at + 1] = dy * d
            row[at + 2] = lamp.z * d
            row[at + 3] = e
            const level = Math.sqrt(flat) + 1e-3, ax = dx < 0 ? -dx : dx, ay = dy < 0 ? -dy : dy
            row[at + 4] = steepness(lamp.z / level)
            row[at + 5] = ax / (ax + ay + 1e-3)
        }
        for (let i = 0, p = j * width; i < width; i++, p++) {
            const k = (i / BLOCK) | 0, t = (i - k * BLOCK) / BLOCK, at = k * SIX
            // The lamp does not get here.
            if (row[at + 3]! < 0.003) {
                const o = p * 4
                out[o] = lit[o]!
                out[o + 1] = lit[o + 1]!
                out[o + 2] = lit[o + 2]!
                out[o + 3] = lit[o + 3]!
                continue
            }
            const lx = row[at]! + (row[at + SIX]! - row[at]!) * t, ly = row[at + 1]! + (row[at + SIX + 1]! - row[at + 1]!) * t, lz = row[at + 2]! + (row[at + SIX + 2]! - row[at + 2]!) * t
            let e = row[at + 3]! + (row[at + SIX + 3]! - row[at + 3]!) * t
            const nx = facing[p * 2]! * 0.00787402, ny = facing[p * 2 + 1]! * 0.00787402, nz = Math.sqrt(1 - nx * nx - ny * ny)
            const o = p * 4, c = p * 3
            const face = nx * lx + ny * ly + nz * lz
            let spark = 0
            if (face > 0) {
                e *= open[p]! * 0.00470588
                // What stands between the texel and the lamp, from the two sides that the lamp is between.
                const q = p * 4, part = row[at + 5]!, over = horizon[lx < 0 ? q : q + 1]! * part + horizon[ly < 0 ? q + 2 : q + 3]! * (1 - part) - row[at + 4]!
                if (over > -14) e *= over > 30 ? 0.06 : 1 - (over + 14) * 0.0213636
                if (shine) {
                    const hz = lz + 1, h = 1 / Math.sqrt(lx * lx + ly * ly + hz * hz), shineAt = shine[p]! * 0.00588235
                    const along = surface.brushed ? lx * h - (x + (i + 0.5) * step) * band + (shineAt - 0.6) * 0.05 : 0
                    let s = surface.brushed && nz > 0.95 ? 1 - along * along : (nx * lx + ny * ly + nz * hz) * h
                    if (s > 0) {
                        for (let q = 0; q < surface.polish; q++) s *= s
                        spark = s * shineAt * e
                    }
                }
                e *= face
            } else e = 0
            const r = (SQUARES[lit[o]!]! + SQUARES[color[c]!]! * e * lr + spark * lr) * 16384
            const g = (SQUARES[lit[o + 1]!]! + SQUARES[color[c + 1]!]! * e * lg + spark * lg) * 16384
            const b = (SQUARES[lit[o + 2]!]! + SQUARES[color[c + 2]!]! * e * lb + spark * lb) * 16384
            out[o] = to[r > last ? last : r | 0]!
            out[o + 1] = to[g > last ? last : g | 0]!
            out[o + 2] = to[b > last ? last : b | 0]!
            out[o + 3] = lit[o + 3]!
        }
    }
    return out
}

/** Half of the size of what a lamp needs, for a picture that shows smaller than it is. */
export function halveKept(from: Kept): Kept {
    const width = from.width >> 1, height = from.height >> 1
    const mean = <T extends Uint8ClampedArray | Uint8Array | Int8Array>(list: T, channels: number, out: T): T => {
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let c = 0; c < channels; c++) {
            const a = (y * 2 * from.width + x * 2) * channels + c, b = a + from.width * channels
            out[(y * width + x) * channels + c] = (list[a]! + list[a + channels]! + list[b]! + list[b + channels]!) / 4
        }
        return out
    }
    const n = width * height
    return {
        width, height, lit: mean(from.lit, 4, new Uint8ClampedArray(n * 4)), color: mean(from.color, 3, new Uint8Array(n * 3)),
        facing: mean(from.facing, 2, new Int8Array(n * 2)), open: mean(from.open, 1, new Uint8Array(n)), horizon: mean(from.horizon, 4, new Uint8Array(n * 4)), shine: from.shine ? mean(from.shine, 1, new Uint8Array(n)) : null,
    }
}
