/** What is known for each pixel of a picture of solids: its triangles, how open it is, the shadow of a lamp on it, and what is clear over it. */
import type { Geometry, Pool } from './solid-geometry'
import type { Shader, Surface } from './solid-light'

/** The triangles of a pixel, and how many samples each has, as `kindsAt` finds them. */
export let kindOf = new Int32Array(16), kindCount = new Int32Array(16)
/** The triangles of the samples of a pixel, each one time, and how many samples each has. */
export function kindsAt(id: Int32Array, W: number, x: number, y: number, smooth: number): number {
    if (kindOf.length < smooth * smooth) { kindOf = new Int32Array(smooth * smooth); kindCount = new Int32Array(smooth * smooth) }
    let o = y * smooth * W + x * smooth, kinds = 0
    if (smooth === 2) {
        const t = id[o]!
        if (t === id[o + 1]! && t === id[o + W]! && t === id[o + W + 1]!) { kindOf[0] = t; kindCount[0] = 4; return t < 0 ? 0 : 1 }
    }
    for (let j = 0; j < smooth; j++, o += W) for (let i = 0; i < smooth; i++) {
        const t = id[o + i]!
        if (t < 0) continue
        let at = 0
        while (at < kinds && kindOf[at] !== t) at++
        if (at === kinds) { kindOf[kinds] = t; kindCount[kinds++] = 1 } else kindCount[at]!++
    }
    return kinds
}

/** Light that lies over the picture. */
export function over(layer: Float32Array, flat: Float32Array, pixels: number): void {
    for (let o = 0; o < pixels * 4; o += 4) {
        const a = layer[o + 3]!
        if (a <= 0) continue
        const free = Math.max(0, 1 - a)
        for (let c = 0; c < 4; c++) flat[o + c] = layer[o + c]! + flat[o + c]! * free
    }
}

/** How much of each pixel has something that moves over it, and one over its distance, for what is clear and in front of it or behind it. */
export interface Front { sum: Float32Array; near: Float32Array; clear: Float32Array | null }

/** The corners of a block are nearer to each other than the edge of a shadow is wide. */
function within(place: Float32Array, q: number, r: number, s: number, t: number): boolean {
    const edge = Math.min(place[q * 4 + 3]!, place[r * 4 + 3]!, place[s * 4 + 3]!, place[t * 4 + 3]!), far = (a: number, b: number) => { a *= 4; b *= 4; return (place[a]! - place[b]!) ** 2 + (place[a + 1]! - place[b + 1]!) ** 2 + (place[a + 2]! - place[b + 2]!) ** 2 }
    return edge === Infinity || Math.max(far(q, r), far(q, s), far(q, t), far(r, s)) <= edge * edge
}

/**
 * A light that is known at one pixel of each 4 by 4. Where the four around a pixel are on one part and all of them are
 * in the light, or all out of it, so is the pixel. This is right where the edge of a shadow is wider than the block:
 * each shadow is then seen from a corner of it. The light gives its place and the width of that edge in `spot`.
 */
export class Blocks {
    private readonly across: number
    private readonly down: number
    private readonly value: Float32Array
    private readonly part: Int32Array
    private readonly low: Float32Array
    private readonly high: Float32Array
    constructor(private readonly pool: Pool, private readonly name: string, private readonly w: number, private readonly h: number) {
        this.across = (w >> 2) + 2; this.down = (h >> 2) + 2
        const size = this.across * this.down
        this.value = pool.float(`${name} value`, size); this.part = pool.int(`${name} part`, size); this.low = pool.float(`${name} low`, size); this.high = pool.float(`${name} high`, size)
    }
    fill(g: Geometry, z: Float32Array, id: Int32Array, W: number, smooth: number, spot: Float64Array, light: (t: number, x: number, y: number) => number): this {
        const { across, down, w, h, value, part, low, high } = this, place = this.pool.float(`${this.name} place`, across * down * 4), at = this.pool.float(`${this.name} at`, across * down), of = this.pool.int(`${this.name} of`, across * down), far = this.pool.float(`${this.name} far`, across * down)
        for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) {
            const x = Math.min(w - 1, i * 4), y = Math.min(h - 1, j * 4), o = y * smooth * W + x * smooth, t = id[o]!, q = j * across + i
            of[q] = t < 0 ? -1 : g.part[t]!
            far[q] = z[o]!
            at[q] = t < 0 ? -1 : light(t, x, y)
            for (let k = 0; k < 3; k++) place[q * 4 + k] = spot[k]!
            place[q * 4 + 3] = spot[6]!
        }
        for (let j = 0; j + 1 < down; j++) for (let i = 0; i + 1 < across; i++) {
            const q = j * across + i, r = q + 1, s = q + across, t = s + 1, v = at[q]!
            part[q] = of[q]!
            value[q] = (v === 0 || v === 1) && at[r] === v && at[s] === v && at[t] === v && of[r] === of[q] && of[s] === of[q] && of[t] === of[q] && within(place, q, r, s, t) ? v : -1
            low[q] = Math.min(far[q]!, far[r]!, far[s]!, far[t]!) * 0.995
            high[q] = Math.max(far[q]!, far[r]!, far[s]!, far[t]!) * 1.005
        }
        return this
    }
    /** What is known of a pixel of a part, or -1. All samples of the pixel must be as far as the block is. */
    at(x: number, y: number, part: number, z: Float32Array, W: number, smooth: number): number {
        const q = (y >> 2) * this.across + (x >> 2), value = this.value[q]!
        if (value < 0 || this.part[q] !== part) return -1
        const low = this.low[q]!, high = this.high[q]!
        for (let j = 0, o = y * smooth * W + x * smooth; j < smooth; j++, o += W) for (let i = 0; i < smooth; i++) { const inv = z[o + i]!; if (inv < low || inv > high) return -1 }
        return value
    }
}

/**
 * How much of the lamp with a shadow reaches each pixel. Each pixel has few looks, and a mean of it and its neighbors on
 * the same surface has all of them, so a soft edge is smooth. A block that is all in the light, or all out of it, has none.
 */
export function lampPicture(pool: Pool, shader: Shader, g: Geometry, z: Float32Array, id: Int32Array, W: number, w: number, h: number, smooth: number): Float32Array {
    const lit = pool.float('lamp lit', w * h), soft = pool.float('lamp soft', w * h), d = pool.float('lamp depth', w * h), bw = (w + 3) >> 2, bh = (h + 3) >> 2, mixed = pool.int('lamp mixed', bw * bh)
    const blocks = new Blocks(pool, 'lamp', w, h).fill(g, z, id, W, smooth, shader.p, (t, x, y) => shader.lampLit(t, x, y, (x & 12) + ((y >> 2) & 3)))
    for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) {
        let found = 0
        for (let y = j * 4, ye = Math.min(h, y + 4); y < ye; y++) for (let x = i * 4, xe = Math.min(w, x + 4); x < xe; x++) {
            // The first thing of the pixel, as the light of the pixel takes it.
            let t = -1, o = y * smooth * W + x * smooth
            for (let b = 0; b < smooth && t < 0; b++) for (let a = 0; a < smooth && t < 0; a++) if (id[(y * smooth + b) * W + x * smooth + a]! >= 0) { o = (y * smooth + b) * W + x * smooth + a; t = id[o]! }
            const known = t < 0 ? -1 : blocks.at(x, y, g.part[t]!, z, W, smooth)
            d[y * w + x] = t < 0 ? 0 : z[o]!
            lit[y * w + x] = t < 0 ? -1 : known >= 0 ? known : shader.lampLit(t, x, y, (x & 3) * 4 + (y & 3))
            if (t >= 0 && known < 0) found = 1
        }
        mixed[j * bw + i] = found
    }
    for (let pass = 0; pass < 2; pass++) {
        const from = pass === 0 ? lit : soft, into = pass === 0 ? soft : lit, step = pass === 0 ? 1 : w, most = pass === 0 ? w : h
        for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) {
            const x1 = Math.min(w, i * 4 + 4), y1 = Math.min(h, j * 4 + 4)
            let any = 0
            for (let q = Math.max(0, j - 1); q <= Math.min(bh - 1, j + 1); q++) for (let p = Math.max(0, i - 1); p <= Math.min(bw - 1, i + 1); p++) any |= mixed[q * bw + p]!
            if (any === 0) {
                for (let y = j * 4; y < y1; y++) for (let o = y * w + i * 4; o < y * w + x1; o++) into[o] = from[o]!
                continue
            }
            for (let y = j * 4; y < y1; y++) for (let x = i * 4; x < x1; x++) {
                const o = y * w + x, inv = d[o]!
                if (from[o]! < 0) { into[o] = -1; continue }
                const at = pass === 0 ? x : y
                // A surface that leans goes away from the eye, and its neighbors are as far as they lean.
                const slope = at > 0 && at + 1 < most ? Math.min(Math.abs(d[o + step]! - inv), Math.abs(inv - d[o - step]!)) : 0
                let sum = 0, weight = 0
                for (let k = -2; k <= 2; k++) {
                    if (at + k < 0 || at + k >= most) continue
                    const q = o + k * step
                    if (from[q]! < 0 || Math.abs(d[q]! - inv) > inv * 0.006 + slope * 3) continue
                    const share = k === -2 || k === 2 ? 0.5 : 1
                    sum += from[q]! * share; weight += share
                }
                into[o] = weight > 0 ? sum / weight : from[o]!
            }
        }
    }
    return lit
}

/** One over the distance of what is seen, as a mean. */
export function meanOf(z: Float32Array, W: number, H: number): number {
    let sum = 0, count = 0
    for (let y = 8; y < H; y += 16) for (let x = y * W + 8, end = (y + 1) * W; x < end; x += 16) if (z[x]! > 0) { sum += z[x]!; count++ }
    return count > 0 ? sum / count : 0
}

/** How open a pixel is, from half as many pixels: a mean of those around it that are on its surface. */
export function openAt(open: Float32Array, d: Float32Array, w: number, h: number, x: number, y: number, inv: number): number {
    // The pixels that are known are the even ones.
    const i = x >> 1, j = y >> 1, right = (x & 1) && i + 1 < w ? 1 : 0, down = (y & 1) && j + 1 < h ? w : 0
    let sum = 0, weight = 0
    for (let a = 0; a <= down; a += w) {
        for (let b = 0; b <= right; b++) {
            const q = j * w + i + a + b, off = d[q]! * inv - 1, k = 1 / (1e-3 + off * off * 400)
            sum += open[q]! * k; weight += k
        }
    }
    return sum / weight
}

/** How open each place is to the light of the sky, from the depths around it. `more` can add to the depths. */
export function corners(pool: Pool, z: Float32Array, W: number, w: number, h: number, smooth: number, focal: number, strength: number, REACH: number, size: number, more: (d: Float32Array) => void): Float32Array {
    const open = pool.float('open', w * h), soft = pool.float('open soft', w * h), d = pool.float('near', w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * smooth * W + x * smooth; d[y * w + x] = o < size ? z[o]! : 0 }
    more(d)
    // The distance itself, so that the loops do not divide. A place with nothing is at 0.
    for (let o = 0, n = w * h; o < n; o++) d[o] = d[o]! > 0 ? 1 / d[o]! : 0
    const bw = (w + 3) >> 2, bh = (h + 3) >> 2, shut = pool.int('open blocks', bw * bh), low = REACH * 0.02, high = REACH * 2, soften = 1 / (REACH * 0.35), far = REACH * focal
    const look: Looks = { d, w, h, low, high, soften }
    for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) {
        const x1 = Math.min(w, i * 4 + 4), y1 = Math.min(h, j * 4 + 4)
        // A few looks from each pixel of a block. Where none of them meets a thing, the block is open.
        let found = 0
        for (let y = j * 4; y < y1; y++) for (let x = i * 4; x < x1; x++) {
            const o = y * w + x, depth = d[o]!
            if (depth > 0) found += open[o] = hiddenBy(look, x, y, depth, far, 0)
        }
        shut[j * bw + i] = found > 0 ? 1 : 0
        for (let y = j * 4; y < y1; y++) for (let x = i * 4; x < x1; x++) {
            const o = y * w + x, depth = d[o]!
            open[o] = found === 0 || depth === 0 ? 1 : 1 - Math.min(1, (open[o]! + hiddenBy(look, x, y, depth, far, 1) + hiddenBy(look, x, y, depth, far, 2) + hiddenBy(look, x, y, depth, far, 3)) / TAPS * 1.8) * strength
        }
    }
    // The turn of the samples repeats in 4 by 4 pixels, so a mean of that size takes it away. An open block with open blocks around it is open.
    const apart = REACH * 0.5
    for (let pass = 0; pass < 2; pass++) {
        const from = pass === 0 ? open : soft, into = pass === 0 ? soft : open, step = pass === 0 ? 1 : w
        for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) {
            const x1 = Math.min(w, i * 4 + 4), y1 = Math.min(h, j * 4 + 4)
            let any = 0
            for (let q = Math.max(0, j - 1); q <= Math.min(bh - 1, j + 1); q++) for (let p = Math.max(0, i - 1); p <= Math.min(bw - 1, i + 1); p++) any |= shut[q * bw + p]!
            if (any === 0) {
                for (let y = j * 4; y < y1; y++) into.fill(1, y * w + i * 4, y * w + x1)
                continue
            }
            for (let y = j * 4; y < y1; y++) for (let x = i * 4; x < x1; x++) {
                const o = y * w + x, depth = d[o]!
                if (depth === 0) { into[o] = 1; continue }
                const at = pass === 0 ? x : y, most = pass === 0 ? w : h
                let sum = 0, weight = 0
                for (let k = -2; k <= 2; k++) {
                    if (at + k < 0 || at + k >= most) continue
                    const q = o + k * step, other = d[q]!, gap = other - depth
                    if (other === 0 || gap > apart || gap < -apart) continue
                    sum += from[q]!; weight++
                }
                into[o] = weight > 0 ? sum / weight : from[o]!
            }
        }
    }
    return open
}

interface Looks { d: Float32Array; w: number; h: number; low: number; high: number; soften: number }
/** How much the looks of a pixel, each fourth of them from one on, meet what is in front of its surface. */
function hiddenBy({ d, w, h, low, high, soften }: Looks, x: number, y: number, depth: number, far: number, from: number): number {
    const r = far / depth, radius = r < 2 ? 2 : r > 48 ? 48 : r, first = ((x & 3) * 4 + (y & 3)) * TAPS * 2, inside = x > 49 && y > 49 && x < w - 50 && y < h - 50, at = y * w + x
    let hidden = 0
    for (let k = first + from * 2, end = first + TAPS * 2; k < end; k += 8) {
        // The numbers are over -49, so this is a round.
        const ox = ((x + WAYS[k]! * radius + 64.5) | 0) - 64 - x, oy = ((y + WAYS[k + 1]! * radius + 64.5) | 0) - 64 - y
        if (!inside && (x + ox < 0 || y + oy < 0 || x + ox >= w || y + oy >= h || x - ox < 0 || y - oy < 0 || x - ox >= w || y - oy >= h)) continue
        const way = oy * w + ox, near = d[at + way]!, other = d[at - way]!
        if (near === 0 || other === 0) continue
        // A flat surface has its two neighbors as far over it as under it, so their mean is the surface.
        const over = depth - (near + other) * 0.5
        if (over > low && over < high) hidden += over * soften < 1 ? over * soften : 1
    }
    return hidden
}

const TAPS = 10
/** Looks around a pixel, in 16 turns. */
const WAYS = Float32Array.from({ length: 16 * TAPS * 2 }, (_, i) => { const k = (i >> 1) % TAPS, turn = Math.floor((i >> 1) / TAPS) / 16 * Math.PI * 2, a = turn + k * 2.399963, r = Math.sqrt((k + 0.5) / TAPS); return (i & 1) === 0 ? Math.cos(a) * r : Math.sin(a) * r })

export function drawClear(g: Geometry, list: number[], x0: number, y0: number, detail: number, smooth: number, w: number, h: number, W: number, z: Float32Array, mats: readonly Surface[], shader: Shader, time: number, flat: Float32Array, out: Float32Array, front: Front | null): void {
    const depthOf = (t: number) => g.s[g.tri[t * 3]! * 4 + 3]! + g.s[g.tri[t * 3 + 1]! * 4 + 3]! + g.s[g.tri[t * 3 + 2]! * 4 + 3]!
    list.sort((a, b) => depthOf(b) - depthOf(a))
    const all = smooth * smooth
    shader.open[0] = 1
    for (const t of list) {
        const a = g.tri[t * 3]!, b = g.tri[t * 3 + 1]!, c = g.tri[t * 3 + 2]!, s = g.s, m = mats[g.part[t]!]!
        const ax = (s[a * 4]! - x0) * detail, ay = (s[a * 4 + 1]! - y0) * detail, bx = (s[b * 4]! - x0) * detail, by = (s[b * 4 + 1]! - y0) * detail, cx = (s[c * 4]! - x0) * detail, cy = (s[c * 4 + 1]! - y0) * detail
        const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
        if (Math.abs(area) < 1e-9) continue
        const left = Math.max(0, Math.floor(Math.min(ax, bx, cx))), right = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx))), top = Math.max(0, Math.floor(Math.min(ay, by, cy))), bottom = Math.min(h - 1, Math.floor(Math.max(ay, by, cy))), inv = 1 / area
        const az = s[a * 4 + 2]!, bz = s[b * 4 + 2]!, cz = s[c * 4 + 2]!
        for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
            // The samples of the pixel that it covers, and that nothing is in front of. A side of two triangles is in one of them.
            let hits = 0, mu = 0, mv = 0
            for (let j = 0; j < smooth; j++) for (let i = 0; i < smooth; i++) {
                const px = x + (i + 0.5) / smooth, py = y + (j + 0.5) / smooth
                const u = ((cx - bx) * (py - by) - (cy - by) * (px - bx)) * inv, v = ((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) * inv, q = 1 - u - v
                if (u < 0 || v < 0 || q <= 0 || (u === 0 && cy < by) || (v === 0 && ay < cy)) continue
                if (az * u + bz * v + cz * q <= z[(y * smooth + j) * W + x * smooth + i]!) continue
                hits++; mu += u; mv += v
            }
            if (hits === 0) continue
            const u = mu / hits, v = mv / hits, q = 1 - u - v, d = az * u + bz * v + cz * q, ua = u * az / d, vb = v * bz / d, wc = 1 - ua - vb
            let alpha = Math.max(0, Math.min(1, m.clear!(g.uv[a * 2]! * ua + g.uv[b * 2]! * vb + g.uv[c * 2]! * wc, g.uv[a * 2 + 1]! * ua + g.uv[b * 2 + 1]! * vb + g.uv[c * 2 + 1]! * wc, time))) * hits / all
            // What moves in front of it hides it for a part of the time.
            if (front && front.near[y * w + x]! > d) alpha *= 1 - front.sum[y * w + x]!
            if (alpha <= 0.002 && !m.glass) continue
            shader.at(t, x, y, false, out)
            const o = (y * w + x) * 4
            if (m.glass) {
                // The light of a lamp in it lies over what is behind, and what it mirrors does not come through.
                const part = hits / all, left = 1 - alpha, through = left * (1 - out[7]! * part), lies = left * part
                for (let c = 0; c < 3; c++) flat[o + c] = out[c]! * alpha + out[4 + c]! * lies + flat[o + c]! * through
                flat[o + 3] = Math.min(1, Math.max(1 - (1 - flat[o + 3]!) * through, Math.max(out[4]!, out[5]!, out[6]!) * lies))
                continue
            }
            flat[o] = out[0]! * alpha + flat[o]! * (1 - alpha)
            flat[o + 1] = out[1]! * alpha + flat[o + 1]! * (1 - alpha)
            flat[o + 2] = out[2]! * alpha + flat[o + 2]! * (1 - alpha)
            flat[o + 3] = alpha + flat[o + 3]! * (1 - alpha)
        }
    }
}
