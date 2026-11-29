/** What moves while the shutter is open, in the picture of a frame. */
import { seenPart, SLOW, smear, stillOf, turnsOf, wayOf, ways, type Motion, type Movers, type Patch } from './solid-blur'
import { Geometry, rasterize, type Pool, type Side } from './solid-geometry'
import { Shader, type Light, type Surface } from './solid-light'
import { drawMany, Hidden, spread } from './solid-many'
import type { Mirror } from './solid-mirror'
import type { Shot } from './solid-picture'
import { drawClear, kindCount, kindOf, kindsAt, over, type Front } from './solid-screen'

/** The list of what moves, for each moment in turn. */
const things = new Geometry()

/** What moves, at each moment that the shutter is open, over the picture of what is still. */
export function drawMoving({ parts, x0, y0, w, h, detail, smooth, time, exposure }: Shot, pool: Pool, side: Side | null, mirror: Mirror | null, group: Movers, motion: Motion, light: Light, mats: readonly Surface[], z: Float32Array, W: number, corner: Float32Array | null, coarse: number, cw: number, flat: Float32Array, depth: boolean, last: Front | null): Front {
    const count = group.middle.length, all = w * h, all4 = all * 4, sum = pool.float('moving', all4).fill(0, 0, all4), near = last?.near ?? pool.float('moving near', all).fill(0, 0, all)
    const still = stillOf(pool.float('still near', all), pool.float('still far', all), z, W, smooth, w, h), g = things, out = new Float32Array(8), hasClear = parts.some((part, index) => group.has[index] && part.surface.clear)
    // With many moments, each one has its samples at another place in a pixel, and together they have smooth edges.
    const few = count < 4, samples = few ? smooth : Math.min(2, smooth), layer = hasClear ? pool.float('clear moment', all * 4) : null, clear = last?.clear ?? (hasClear ? pool.float('clear', all4).fill(0, 0, all4) : null)
    g.blurs = true
    group.middle.forEach((middle, at) => {
        const before = group.edge[at]!, after = group.edge[at + 1]!, placed = parts.map((part, index) => ({ ...part, m: middle.m[index]!, many: middle.many[index]! }))
        g.fill(placed, middle.view, side, (index) => group.has[index]!)
        placed.forEach((part, index) => {
            if (!group.has[index] || part.many) return
            const from = g.start[index]!, next = placed.findIndex((other, k) => k > index && group.has[k] && !other.many)
            ways(g, from, next < 0 ? g.points : g.start[next]!, middle.m[index]!, 0, before.m[index]!, after.m[index]!, before.view, after.view)
        })
        // The part of the picture that they go over in this moment.
        let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
        for (let t = 0; t < g.triangles * 3; t++) {
            const p = g.tri[t]!, x = g.s[p * 4]!, y = g.s[p * 4 + 1]!, dx = Math.abs(g.v[p * 2]!) / 2, dy = Math.abs(g.v[p * 2 + 1]!) / 2
            if (x - dx < left) left = x - dx; if (x + dx > right) right = x + dx; if (y - dy < top) top = y - dy; if (y + dy > bottom) bottom = y + dy
        }
        placed.forEach((part, index) => {
            if (!group.has[index] || !part.many) return
            const [a, b, c, d] = spread(part, middle.view), far = motion.far[index]! / detail / count
            left = Math.min(left, a - far); top = Math.min(top, b - far); right = Math.max(right, c + far); bottom = Math.max(bottom, d + far)
        })
        const rx = Math.max(0, Math.floor((left - x0) * detail) - 1), ry = Math.max(0, Math.floor((top - y0) * detail) - 1), rw = Math.min(w, Math.ceil((right - x0) * detail) + 2) - rx, rh = Math.min(h, Math.ceil((bottom - y0) * detail) + 2) - ry
        if (rw <= 0 || rh <= 0) return
        const RW = rw * samples, RH = rh * samples, depths = pool.float('moving depth', RW * RH).fill(0, 0, RW * RH), ids = pool.int('moving id', RW * RH).fill(-1, 0, RW * RH), clearOnes: number[] = []
        const jx = few ? 0 : (spiral(at, 2) - 0.5) / detail, jy = few ? 0 : (spiral(at, 3) - 0.5) / detail, ox = x0 + rx / detail + jx, oy = y0 + ry / detail + jy
        for (let t = 0; t < g.triangles; t++) {
            if (mats[g.part[t]!]!.clear) clearOnes.push(t)
            else rasterize(g, t, ox, oy, detail * samples, RW, RH, depths, ids)
        }
        placed.forEach((part, index) => {
            if (!group.has[index] || !part.many) return
            const a = part.many.m, b = before.many[index]!.m, c = after.many[index]!.m
            drawMany(g, part, index, middle.view, { x0: ox, y0: oy, k: detail * samples, W: RW, H: RH, z: depths, id: ids, hidden: new Hidden(depths, RW, RH) }, clearOnes, (i, from, to) => ways(g, from, to, a, i * 12, b, c, before.view, after.view))
        })
        const shader = new Shader(g, middle.view, mats, light, ox, oy, 1 / detail), size = rw * rh, shot: Moved = { tint: pool.float('shot', size * 4).fill(0, 0, size * 4), way: pool.float('shot way', size * 2), near: pool.float('shot near', size) }
        shader.moment = at
        shader.moments = count
        shader.mirror = mirror
        // Pixels that go far have the light of one pixel in four: their way mixes them.
        const share = count >= 6, hw = (rw >> 1) + 1, tag = share ? pool.int('tag', hw * ((rh >> 1) + 1)).fill(-1, 0, hw * ((rh >> 1) + 1)) : null, tint = share ? pool.float('tint', hw * ((rh >> 1) + 1) * 6) : null
        const turns = turnsOf(middle, before, after, group.has.map((yes, index) => yes && !parts[index]!.many)), way = new Float64Array(2), whole = samples * samples
        for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
            const px = ox + (x + 0.5) / detail, py = oy + (y + 0.5) / detail, kinds = kindsAt(ids, RW, x, y, samples), p = y * rw + x
            let most = 0, shared = 0
            for (let n = 0; n < kinds; n++) {
                const t = kindOf[n]!, index = g.part[t]!, q = share ? (y >> 1) * hw + (x >> 1) : 0
                const known = share && tag![q] === t
                if (known) { for (let c = 0; c < 4; c++) out[c] = tint![q * 6 + c]! } else {
                    const fade = Math.max(0, 1 - motion.far[index]! / SLOW)
                    shader.open[0] = corner && fade > 0 ? 1 + (corner[(((y + ry) / coarse) | 0) * cw + (((x + rx) / coarse) | 0)]! - 1) * fade : 1
                    shader.turn = ((x + at) & 3) * 4 + (y & 3)
                    shader.at(t, x, y, false, out)
                    // A very bright edge that is thinner than a pixel comes and goes along it, and a smear shows that. So its light has a limit.
                    const peak = Math.max(out[0]!, out[1]!, out[2]!) * exposure
                    if (peak > 1.5) { const k = (1.5 + (peak - 1.5) / (1 + (peak - 1.5) * 0.6)) / peak; out[0]! *= k; out[1]! *= k; out[2]! *= k }
                    if (share) { tag![q] = t; for (let c = 0; c < 4; c++) tint![q * 6 + c] = out[c]! }
                }
                // As for a thing at rest, a very bright part of a pixel counts less.
                const a = out[3]! * kindCount[n]! / whole, k = kinds > 1 ? a / (1 + Math.max(out[0]!, out[1]!, out[2]!) * exposure) : a
                for (let c = 0; c < 3; c++) shot.tint[p * 4 + c]! += out[c]! * k
                shot.tint[p * 4 + 3]! += a
                shared += k
                if (kindCount[n]! <= most) continue
                // The pixel goes the way of the thing that it has most of.
                most = kindCount[n]!
                shot.near[p] = depthAt(g, t, px, py)
                if (known) { way[0] = tint![q * 6 + 4]!; way[1] = tint![q * 6 + 5]! } else if (parts[index]!.many) wayAt(g, t, px, py, way)
                else wayOf(turns, index, middle.view, before.view, after.view, px, py, shot.near[p]!, way)
                if (share && !known) { tint![q * 6 + 4] = way[0]!; tint![q * 6 + 5] = way[1]! }
                shot.way[p * 2] = way[0]! * detail; shot.way[p * 2 + 1] = way[1]! * detail
            }
            if (kinds > 1 && shared > 0) { const k = shot.tint[p * 4 + 3]! / shared; for (let c = 0; c < 3; c++) shot.tint[p * 4 + c]! *= k }
        }
        const inner = pool.int('moving inner', size).fill(0, 0, size), means = pool.float('moving mean', size * 3), patch: Patch = { n: pool.float('patch', size * 4).fill(0, 0, size * 4), near: depth ? pool.float('patch near', size).fill(0, 0, size) : null, x: rx, y: ry, w: rw, h: rh }
        const rough = roughTiles(pool, shot.tint, rw, rh), solid = (p: number) => shot.tint[p * 4 + 3]! > 0.999
        for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
            const p = y * rw + x, o = p * 4, a = shot.tint[o + 3]!
            if (a <= 0 || inner[p] === 2) continue
            // In the middle of a thing, a pixel takes the mean of the light along its way. Near its side, pixels spread along their way, and cover a part of what is around.
            const place = solid(p) ? inside(shot, rough, rw, rh, rx, ry, w, h, x, y, mean) : 0
            if (place < 2) smear(patch, still, x + rx, y + ry, shot.way[p * 2]!, shot.way[p * 2 + 1]!, shot.tint[o]!, shot.tint[o + 1]!, shot.tint[o + 2]!, a, shot.near[p]!)
            inner[p] = place
            if (place <= 0) continue
            // Four pixels with one light have one mean.
            for (let j = 0, side = place === 2 && share && (x & 1) === 0 && (y & 1) === 0 && x + 1 < rw && y + 1 < rh ? 2 : 1; j < side; j++) for (let i = 0; i < side; i++) {
                const n = p + j * rw + i
                if (n !== p && !solid(n)) continue
                inner[n] = place
                for (let c = 0; c < 3; c++) means[n * 3 + c] = mean[c]!
            }
        }
        for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
            const p = y * rw + x, o = p * 4, q = ((y + ry) * w + x + rx) * 4, a = patch.n[o + 3]!
            if (depth) near[q >> 2] = Math.max(near[q >> 2]!, shot.tint[o + 3]! > 0 ? shot.near[p]! : 0, patch.near![p]!)
            if (inner[p]! > 0) {
                // What else comes over it in the moment has its part. What is still can be in front of it.
                const part = seenPart(still, q >> 2, shot.near[p]!), k = part > 0 ? 1 / (part + a) / count * Math.max(part, Math.min(1, a)) : 0
                for (let c = 0; c < 3; c++) sum[q + c]! += (means[p * 3 + c]! * part + patch.n[o + c]!) * k
                sum[q + 3]! += (part + a) * k
                if (part > 0) continue
            }
            if (a <= 0) continue
            // Two ways that cross do not cover a pixel two times.
            const k = (inner[p] === -1 && a > 0.3 && shot.near[p]! >= still.near[q >> 2]! ? 1 / a : 1 / Math.max(1, a)) / count
            for (let c = 0; c < 4; c++) sum[q + c]! += patch.n[o + c]! * k
        }
        if (clearOnes.length > 0) {
            layer!.fill(0, 0, all * 4)
            drawClear(g, clearOnes, x0, y0, detail, smooth, w, h, W, z, mats, new Shader(g, middle.view, mats, light, x0, y0, 1 / detail), time, layer!, out, null)
            for (let o = 0; o < all * 4; o++) clear![o]! += layer![o]! / count
        }
    })
    over(sum, flat, all)
    // What is clear needs to know how much of the time something is in front of it.
    const part = depth ? (last?.sum ?? pool.float('moving part', all).fill(0, 0, all)) : sum
    if (depth) for (let q = 0; q < all; q++) part[q] = 1 - (1 - part[q]!) * (1 - Math.min(1, sum[q * 4 + 3]!))
    return { sum: part, near, clear }
}

const TILE = 8
/** The tiles of a moment that have more in them than one slow change of light: a side of a thing, an edge, a pattern. */
function roughTiles(pool: Pool, tint: Float32Array, w: number, h: number): Int32Array {
    const across = Math.ceil(w / TILE), out = pool.int('moving rough', across * Math.ceil(h / TILE)).fill(0, 0, across * Math.ceil(h / TILE))
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4, right = x + 1 < w ? o + 4 : o, down = y + 1 < h ? o + w * 4 : o, sum = tint[o]! + tint[o + 1]! + tint[o + 2]!
        if (tint[o + 3]! < 0.999 || Math.abs(sum - tint[right]! - tint[right + 1]! - tint[right + 2]!) + Math.abs(sum - tint[down]! - tint[down + 1]! - tint[down + 2]!) > sum * 0.1 + 0.004) out[(y >> 3) * across + (x >> 3)] = 1
    }
    return out
}

const mean = new Float64Array(3)
/**
 * Where a pixel is in its thing: 1 for one that has the thing along its way, and 2 for one that has it two times as far.
 * It is -1 for one that has another thing on its way too, as where one blade is over another, and 0 next to a gap.
 * `out` gets the mean of the light along the way. A thing goes one way, so what goes another way is another thing. What is
 * off the picture goes on there.
 */
function inside({ tint, way }: Moved, rough: Int32Array, rw: number, rh: number, rx: number, ry: number, w: number, h: number, x: number, y: number, out: Float64Array): -1 | 0 | 1 | 2 {
    const o = (y * rw + x) * 4, vx = way[o >> 1]!, vy = way[(o >> 1) + 1]!, long = Math.max(Math.abs(vx), Math.abs(vy)), other = (Math.abs(vx) + Math.abs(vy)) * 0.5 + 0.5, across = Math.ceil(rw / TILE)
    // A thin bright line on the way needs each pixel of it. Where the light changes slowly, a few are enough.
    let half = Math.max(1, Math.min(10, Math.ceil(long / 10))), thin = false
    for (let i = -half; i <= half && !thin; i++) {
        const px = Math.round(x + vx * i * 0.5 / half), py = Math.round(y + vy * i * 0.5 / half)
        thin = px >= 0 && py >= 0 && px < rw && py < rh && rough[(py >> 3) * across + (px >> 3)] === 1
    }
    if (thin) half = Math.max(1, Math.ceil(long / 2))
    let count = 1, r = tint[o]!, g = tint[o + 1]!, b = tint[o + 2]!, both = false
    for (let side = -0.5; side <= 0.5; side += 1) for (let i = 1; i <= half; i++) {
        const px = Math.round(x + vx * i * side / half), py = Math.round(y + vy * i * side / half)
        if (px + rx < 0 || py + ry < 0 || px + rx >= w || py + ry >= h) break
        const q = (py * rw + px) * 4
        if (px < 0 || py < 0 || px >= rw || py >= rh || tint[q + 3]! < 0.5) return 0
        if (tint[q + 3]! < 0.999 || Math.abs(way[q >> 1]! - vx) + Math.abs(way[(q >> 1) + 1]! - vy) > other) both = true
        // The two ends of the way count half.
        const k = i === half ? 0.5 : 1
        r += tint[q]! * k; g += tint[q + 1]! * k; b += tint[q + 2]! * k; count += k
    }
    if (both) return -1
    out[0] = r / count; out[1] = g / count; out[2] = b / count
    for (let side = -0.5; side <= 0.5; side += 1) for (let i = half + 1; i <= half * 2; i += Math.max(1, half >> 2)) {
        const px = Math.round(x + vx * i * side / half), py = Math.round(y + vy * i * side / half)
        if (px + rx < 0 || py + ry < 0 || px + rx >= w || py + ry >= h) break
        const q = (py * rw + px) * 4
        if (px < 0 || py < 0 || px >= rw || py >= rh || tint[q + 3]! < 0.999 || Math.abs(way[q >> 1]! - vx) + Math.abs(way[(q >> 1) + 1]! - vy) > other) return 1
    }
    return 2
}

/** The light of what moves at a moment, and how far each pixel of it goes. */
interface Moved { tint: Float32Array; way: Float32Array; near: Float32Array }

/** Places in a pixel that are far from each other, one after the other. */
function spiral(n: number, base: number): number {
    let f = 1, r = 0
    for (let i = n + 1; i > 0; i = Math.floor(i / base)) { f /= base; r += f * (i % base) }
    return r
}

/** One over the distance of a triangle at a place of the picture. */
function depthAt(g: Geometry, t: number, px: number, py: number): number {
    const a = g.tri[t * 3]! * 4, b = g.tri[t * 3 + 1]! * 4, c = g.tri[t * 3 + 2]! * 4, s = g.s, ax = s[a]!, ay = s[a + 1]!, bx = s[b]!, by = s[b + 1]!, cx = s[c]!, cy = s[c + 1]!, inv = 1 / ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax))
    const u = Math.max(0, Math.min(1, ((cx - bx) * (py - by) - (cy - by) * (px - bx)) * inv)), v = Math.max(0, Math.min(1 - u, ((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) * inv))
    return s[a + 2]! * u + s[b + 2]! * v + s[c + 2]! * (1 - u - v)
}

/** How far a small thing at a place of the picture goes, from its points. */
function wayAt(g: Geometry, t: number, px: number, py: number, out: Float64Array): void {
    const a = g.tri[t * 3]!, b = g.tri[t * 3 + 1]!, c = g.tri[t * 3 + 2]!, { s, v: V } = g
    const ax = s[a * 4]!, ay = s[a * 4 + 1]!, bx = s[b * 4]!, by = s[b * 4 + 1]!, cx = s[c * 4]!, cy = s[c * 4 + 1]!, inv = 1 / ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax))
    let u = ((cx - bx) * (py - by) - (cy - by) * (px - bx)) * inv, v = ((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) * inv
    u = u < 0 ? 0 : u > 1 ? 1 : u; v = v < 0 ? 0 : v > 1 - u ? 1 - u : v
    const w = 1 - u - v
    out[0] = V[a * 2]! * u + V[b * 2]! * v + V[c * 2]! * w
    out[1] = V[a * 2 + 1]! * u + V[b * 2 + 1]! * v + V[c * 2 + 1]! * w
}
