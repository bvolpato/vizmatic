/** The shadow of the sun: how far the first thing is that the sun meets, for each place of a map. */
import { cross, unit, type Many, type Pool } from './solid-geometry'
import { copyOf, Levels, pointsOf, radiusOf } from './solid-many'
import type { Lamp } from './solid-light'
import type { Mesh3D } from './mesh'
import type { Vec3 } from './index'

/** The most texels of a side of a map, and the side of a tile of it. */
const SHADOW = 2048
const TILE = 8

/**
 * A map. `tiles` has five numbers for each tile: the depth in its middle and how it changes to the right and down, and
 * the least and the most that a texel of it is over that plane.
 */
export interface Shade { right: Vec3; up: Vec3; to: Vec3; x: number; y: number; scale: number; size: number; depth: Float32Array; tiles: Float32Array; across: number; texel: number }

/**
 * What throws a shadow: points of the scene from a number on, with a turn of their own, and the triangles of a mesh. The
 * points are those of a filled list, because a mesh can have others since.
 */
export interface Caster { points: Float32Array; at: number; turn: ArrayLike<number> | null; mesh: Mesh3D; many: Many | null; glow: number }

/** The points of one of many, for the next one. */
let one = new Float32Array(0)

/**
 * Maps that look from the sun, one for each set of things, on the same texels. They cover what is seen and can have a
 * shadow. `seen` is points of the surfaces on the picture. Maps of things that move have names of their own, and not more
 * than `most` texels on a side.
 */
export function shadowMaps(pool: Pool, sets: readonly (readonly Caster[])[], to: Vec3, seen: Float32Array, seenCount: number, soft: number, name = '', most = SHADOW): Shade[] | null {
    const right = unit(Math.abs(to[2]) > 0.95 ? cross([1, 0, 0], to) : cross([0, 0, 1], to)), up = cross(to, right)
    const map = pool.float('shadow points', sets.reduce((all, set) => all + set.reduce((sum, part) => sum + (part.many ? 0 : part.mesh.p.length), 0), 0))
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, at = 0
    for (const set of sets) for (const caster of set) {
        const { mesh, many } = caster
        if (many) {
            const whole = copyOf(mesh), { count, m } = many
            for (let i = 0, o = 0; i < count; i++, o += 12) {
                const r = radiusOf(m, o) * whole.r
                if (r === 0) continue
                const x = m[o]! * whole.x + m[o + 1]! * whole.y + m[o + 2]! * whole.z + m[o + 3]!, y = m[o + 4]! * whole.x + m[o + 5]! * whole.y + m[o + 6]! * whole.z + m[o + 7]!, z = m[o + 8]! * whole.x + m[o + 9]! * whole.y + m[o + 10]! * whole.z + m[o + 11]!
                const a = x * right[0] + y * right[1] + z * right[2], b = x * up[0] + y * up[1] + z * up[2]
                if (a - r < x0) x0 = a - r; if (a + r > x1) x1 = a + r; if (b - r < y0) y0 = b - r; if (b + r > y1) y1 = b + r
            }
            continue
        }
        toMap(caster, right, up, to, map, at)
        for (const end = at + mesh.p.length; at < end; at += 3) { const a = map[at]!, b = map[at + 1]!; if (a < x0) x0 = a; if (a > x1) x1 = a; if (b < y0) y0 = b; if (b > y1) y1 = b }
    }
    let sx0 = Infinity, sx1 = -Infinity, sy0 = Infinity, sy1 = -Infinity
    for (let k = 0; k < seenCount; k++) {
        const x = seen[k * 3]!, y = seen[k * 3 + 1]!, z = seen[k * 3 + 2]!, a = x * right[0] + y * right[1] + z * right[2], b = x * up[0] + y * up[1] + z * up[2]
        if (a < sx0) sx0 = a; if (a > sx1) sx1 = a; if (b < sy0) sy0 = b; if (b > sy1) sy1 = b
    }
    const pad = soft * 2
    x0 = Math.max(x0, sx0 - pad); x1 = Math.min(x1, sx1 + pad); y0 = Math.max(y0, sy0 - pad); y1 = Math.min(y1, sy1 + pad)
    if (!(x1 > x0) || !(y1 > y0)) return null
    // The size of the map has steps, and its corner is on a texel, so that a shadow does not crawl when the camera moves.
    const wanted = Math.max(x1 - x0, y1 - y0) * 1.03, size = Math.pow(1.15, Math.ceil(Math.log(wanted) / Math.log(1.15)))
    // A soft shadow needs a coarse map: the looks around a place are then near to each other.
    const side = Math.max(64, Math.min(most, Math.ceil(size / Math.max(soft, 1e-6) * 5)))
    const texel = size / side, scale = 1 / texel
    const cx = Math.floor((x0 + x1 - size) / 2 / texel) * texel, cy = Math.floor((y0 + y1 - size) / 2 / texel) * texel
    at = 0
    return sets.map((set, index): Shade => {
        const depth = pool.float(`shadow${name} ${index}`, side * side).fill(-Infinity, 0, side * side)
        for (const { mesh, many } of set) {
            if (!many) {
                const base = at / 3, { i } = mesh
                for (let t = 0; t < i.length; t += 3) shadowTriangle(map, depth, side, base + i[t]!, base + i[t + 1]!, base + i[t + 2]!, cx, cy, scale)
                at += mesh.p.length
                continue
            }
            const { count, m } = many, levels = new Levels(mesh)
            for (let i = 0, o = 0; i < count; i++, o += 12) {
                const large = radiusOf(m, o)
                if (large === 0) continue
                const { mesh, planes } = levels.at(large * scale), n = mesh.p.length
                if (one.length < n) one = new Float32Array(n)
                pointsOf(mesh, m, o, one)
                let left = Infinity, far = -Infinity, low = Infinity, high = -Infinity
                for (let k = 0; k < n; k += 3) {
                    const x = one[k]!, y = one[k + 1]!, z = one[k + 2]!, a = x * right[0] + y * right[1] + z * right[2], b = x * up[0] + y * up[1] + z * up[2]
                    one[k] = a; one[k + 1] = b; one[k + 2] = x * to[0] + y * to[1] + z * to[2]
                    if (a < left) left = a; if (a > far) far = a; if (b < low) low = b; if (b > high) high = b
                }
                if (far < cx || high < cy || left > cx + size || low > cy + size) continue
                // The sun from the mesh. Only what looks to it counts.
                const e = m[o + 5]! * m[o + 10]! - m[o + 6]! * m[o + 9]!, f = m[o + 6]! * m[o + 8]! - m[o + 4]! * m[o + 10]!, h = m[o + 4]! * m[o + 9]! - m[o + 5]! * m[o + 8]!, det = m[o]! * e + m[o + 1]! * f + m[o + 2]! * h
                const lx = (e * to[0] + (m[o + 2]! * m[o + 9]! - m[o + 1]! * m[o + 10]!) * to[1] + (m[o + 1]! * m[o + 6]! - m[o + 2]! * m[o + 5]!) * to[2]) / det
                const ly = (f * to[0] + (m[o]! * m[o + 10]! - m[o + 2]! * m[o + 8]!) * to[1] + (m[o + 2]! * m[o + 4]! - m[o]! * m[o + 6]!) * to[2]) / det
                const lz = (h * to[0] + (m[o + 1]! * m[o + 8]! - m[o]! * m[o + 9]!) * to[1] + (m[o]! * m[o + 5]! - m[o + 1]! * m[o + 4]!) * to[2]) / det
                for (let t = 0; t < mesh.i.length; t += 3) {
                    if (planes && planes[t / 3 * 4]! * lx + planes[t / 3 * 4 + 1]! * ly + planes[t / 3 * 4 + 2]! * lz <= 0) continue
                    shadowTriangle(one, depth, side, mesh.i[t]!, mesh.i[t + 1]!, mesh.i[t + 2]!, cx, cy, scale)
                }
            }
        }
        return { right, up, to, x: cx, y: cy, scale, size: side, depth, tiles: tilesOf(pool, `shadow tiles${name} ${index}`, depth, side, texel), across: Math.ceil(side / TILE), texel }
    })
}

/** The tiles of a map. They say at once that a place is in the light, or out of it. */
function tilesOf(pool: Pool, name: string, depth: Float32Array, side: number, texel: number): Float32Array {
    const across = Math.ceil(side / TILE), tiles = pool.float(name, across * across * 5), half = (TILE - 1) / 2, slack = texel * 1e-3, slope = 1 / (2 * TILE - 2)
    for (let j = 0, o = 0; j < across; j++) for (let i = 0; i < across; i++, o += 5) {
        const left = i * TILE, top = j * TILE, w = Math.min(TILE, side - left), h = Math.min(TILE, side - top)
        // A plane by the four corners of the tile. Where one has nothing, the plane is flat.
        const a = depth[top * side + left]!, b = depth[top * side + left + w - 1]!, c = depth[(top + h - 1) * side + left]!, d = depth[(top + h - 1) * side + left + w - 1]!
        let gx = 0, gy = 0, middle = 0
        if (a + b + c + d > -Infinity && w === TILE && h === TILE) { gx = Math.fround((b - a + d - c) * slope); gy = Math.fround((c - a + d - b) * slope); middle = Math.fround((a + b + c + d) / 4) }
        let low = Infinity, high = -Infinity
        for (let y = 0; y < h; y++) {
            const row = middle + (y - half) * gy, at = (top + y) * side + left
            for (let x = 0; x < w; x++) { const over = depth[at + x]! - row - (x - half) * gx; if (over < low) low = over; if (over > high) high = over }
        }
        tiles[o] = middle; tiles[o + 1] = gx; tiles[o + 2] = gy; tiles[o + 3] = low - slack; tiles[o + 4] = high + slack
    }
    return tiles
}

/**
 * The shadow of what moves, at each moment that the shutter is open. `cover` is how much of that time something is over
 * each texel, for a place that is behind all of it, and `least` is how near to the sun the farthest of it is, for each tile.
 */
export interface MovingShadow { maps: readonly Shade[]; cover: Float32Array; least: Float32Array }
/**
 * `times` has the things at many more times than there are maps, so that the shadow of a fast wheel is a smear and not
 * spokes. Without them, the maps say how much there is.
 */
export function movingShadow(pool: Pool, maps: readonly Shade[], times: readonly (readonly Caster[])[] | null): MovingShadow {
    const { size, right, up, to, x, y, scale } = maps[0]!, cover = pool.float('shadow cover', size * size).fill(0, 0, size * size)
    const tiles = maps[0]!.across, least = pool.float('shadow least', tiles * tiles).fill(Infinity, 0, tiles * tiles)
    if (times) {
        const seen = pool.int('shadow cover at', size * size).fill(-1, 0, size * size), map = pool.float('shadow points', Math.max(...times.map((set) => set.reduce((sum, { mesh }) => sum + mesh.p.length, 0))))
        times.forEach((set, time) => {
            let at = 0
            for (const caster of set) {
                const { i, p } = caster.mesh, base = at / 3
                toMap(caster, right, up, to, map, at)
                for (let t = 0; t < i.length; t += 3) coverTriangle(map, cover, seen, least, tiles, time, 1 / times.length, size, base + i[t]!, base + i[t + 1]!, base + i[t + 2]!, x, y, scale)
                at += p.length
            }
        })
    } else for (const { depth } of maps) for (let o = 0; o < size * size; o++) {
        const d = depth[o]!
        if (d === -Infinity) continue
        cover[o]! += 1 / maps.length
        const q = ((o / size | 0) / TILE | 0) * tiles + ((o % size) / TILE | 0)
        if (d < least[q]!) least[q] = d
    }
    return { maps, cover, least }
}

/** The points of a thing on the map of the sun. */
function toMap({ points, at, turn, mesh }: Caster, right: Vec3, up: Vec3, to: Vec3, map: Float32Array, into: number): void {
    const n = mesh.p.length
    for (let k = 0; k < n; k += 3) {
        let x = points[at + k]!, y = points[at + k + 1]!, z = points[at + k + 2]!
        if (turn) { const a = x, b = y, c = z; x = turn[0]! * a + turn[1]! * b + turn[2]! * c + turn[3]!; y = turn[4]! * a + turn[5]! * b + turn[6]! * c + turn[7]!; z = turn[8]! * a + turn[9]! * b + turn[10]! * c + turn[11]! }
        map[into + k] = x * right[0] + y * right[1] + z * right[2]; map[into + k + 1] = x * up[0] + y * up[1] + z * up[2]; map[into + k + 2] = x * to[0] + y * to[1] + z * to[2]
    }
}

/** Where something is at a time: each texel of it one time. */
function coverTriangle(map: Float32Array, cover: Float32Array, seen: Int32Array, least: Float32Array, tiles: number, time: number, share: number, side: number, a: number, b: number, c: number, cx: number, cy: number, scale: number): void {
    const ax = (map[a * 3]! - cx) * scale, ay = (map[a * 3 + 1]! - cy) * scale, bx = (map[b * 3]! - cx) * scale, by = (map[b * 3 + 1]! - cy) * scale, dx = (map[c * 3]! - cx) * scale, dy = (map[c * 3 + 1]! - cy) * scale
    const area = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax)
    if (Math.abs(area) < 1e-9) return
    const left = Math.max(0, Math.floor(Math.min(ax, bx, dx) - 0.5)), right = Math.min(side - 1, Math.ceil(Math.max(ax, bx, dx) + 0.5)), top = Math.max(0, Math.floor(Math.min(ay, by, dy) - 0.5)), bottom = Math.min(side - 1, Math.ceil(Math.max(ay, by, dy) + 0.5)), inv = 1 / area, low = Math.min(map[a * 3 + 2]!, map[b * 3 + 2]!, map[c * 3 + 2]!), high = Math.max(map[a * 3 + 2]!, map[b * 3 + 2]!, map[c * 3 + 2]!)
    const thick = -0.5 * Math.abs(inv), lu = Math.max(-1, thick * (Math.abs(dx - bx) + Math.abs(dy - by))), lv = Math.max(-1, thick * (Math.abs(ax - dx) + Math.abs(ay - dy))), lw = Math.max(-1, thick * (Math.abs(bx - ax) + Math.abs(by - ay)))
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
        const px = x + 0.5, py = y + 0.5, u = ((dx - bx) * (py - by) - (dy - by) * (px - bx)) * inv, v = ((ax - dx) * (py - dy) - (ay - dy) * (px - dx)) * inv, o = y * side + x
        if (u < lu || v < lv || 1 - u - v < lw) continue
        const z = Math.max(low, Math.min(high, map[a * 3 + 2]! * u + map[b * 3 + 2]! * v + map[c * 3 + 2]! * (1 - u - v))), q = (y / TILE | 0) * tiles + (x / TILE | 0)
        if (z < least[q]!) least[q] = z
        if (seen[o] === time) continue
        seen[o] = time
        cover[o]! += share
    }
}

function shadowTriangle(map: Float32Array, depth: Float32Array, side: number, a: number, b: number, c: number, cx: number, cy: number, scale: number): void {
    const ax = (map[a * 3]! - cx) * scale, ay = (map[a * 3 + 1]! - cy) * scale, bx = (map[b * 3]! - cx) * scale, by = (map[b * 3 + 1]! - cy) * scale, dx = (map[c * 3]! - cx) * scale, dy = (map[c * 3 + 1]! - cy) * scale
    const area = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax)
    if (Math.abs(area) < 1e-9) return
    const left = Math.max(0, Math.floor(Math.min(ax, bx, dx) - 0.5)), right = Math.min(side - 1, Math.ceil(Math.max(ax, bx, dx) + 0.5))
    const top = Math.max(0, Math.floor(Math.min(ay, by, dy) - 0.5)), bottom = Math.min(side - 1, Math.ceil(Math.max(ay, by, dy) + 0.5))
    if (right < left || bottom < top) return
    const az = map[a * 3 + 2]!, bz = map[b * 3 + 2]!, dz = map[c * 3 + 2]!, inv = 1 / area
    // A thin wire is thinner than a texel. A texel that is half a texel from a triangle counts, so its shadow has no gaps.
    const edge = (x0: number, y0: number, x1: number, y1: number) => -0.5 * (Math.abs(x1 - x0) + Math.abs(y1 - y0)) * Math.abs(inv)
    const lu = Math.max(-1, edge(bx, by, dx, dy)), lv = Math.max(-1, edge(dx, dy, ax, ay)), lw = Math.max(-1, edge(ax, ay, bx, by))
    const long = Math.max((bx - ax) ** 2 + (by - ay) ** 2, (dx - bx) ** 2 + (dy - by) ** 2, (ax - dx) ** 2 + (ay - dy) ** 2), thin = long > Math.abs(area) * 4, low = Math.min(az, bz, dz), high = Math.max(az, bz, dz)
    const ux = -(dy - by) * inv, vx = -(ay - dy) * inv, px = left + 0.5
    for (let y = top; y <= bottom; y++) {
        const py = y + 0.5, u0 = ((dx - bx) * (py - by) - (dy - by) * (px - bx)) * inv, v0 = ((ax - dx) * (py - dy) - (ay - dy) * (px - dx)) * inv
        for (let x = left, o = y * side + left, i = 0; x <= right; x++, o++, i++) {
            let u = u0 + ux * i, v = v0 + vx * i
            const w = 1 - u - v
            if (u < lu || v < lv || w < lw) continue
            // In a long and thin triangle, a place that is held to its edge is far along it. There the plane of the triangle counts.
            let z: number
            if (thin) z = Math.max(low, Math.min(high, az * u + bz * v + dz * w))
            else {
                u = u < 0 ? 0 : u > 1 ? 1 : u; v = v < 0 ? 0 : v > 1 - u ? 1 - u : v
                z = az * u + bz * v + dz * (1 - u - v)
            }
            if (z > depth[o]!) depth[o] = z
        }
    }
}

/** How much of the sun reaches a place, from 0 to 1. `at` has the place, and the side that the triangle there looks to. `reach` is how far the looks around it go, in texels, and `ring` is how many there are to each side. */
export function sunAt(m: Shade, reach: number, ring: number, at: Float64Array): number {
    const x = at[0]!, y = at[1]!, z = at[2]!, nx = at[3]!, ny = at[4]!, nz = at[5]!, { size, depth, tiles, across, right: r, up: u, to, texel } = m
    const a = ((x * r[0] + y * r[1] + z * r[2]) - m.x) * m.scale, b = ((x * u[0] + y * u[1] + z * u[2]) - m.y) * m.scale
    const left = a - reach, right = a + reach, top = b - reach, bottom = b + reach
    if (right < 0 || bottom < 0 || left >= size || top >= size) return 1
    // A surface that leans to the sun is deeper at one side of a look than at its place. Each look is at the depth of its plane.
    const facing = nx * to[0] + ny * to[1] + nz * to[2], k = -texel / (facing > 0 ? Math.max(facing, 1e-3) : Math.min(facing, -1e-3))
    let ga = (nx * r[0] + ny * r[1] + nz * r[2]) * k, gb = (nx * u[0] + ny * u[1] + nz * u[2]) * k
    let lean = Math.sqrt(ga * ga + gb * gb)
    if (lean > texel * 8) { ga *= texel * 8 / lean; gb *= texel * 8 / lean; lean = texel * 8 }
    const d = x * to[0] + y * to[1] + z * to[2] + texel * 1.5 + lean * 2
    // A tile is all under the plane of the surface, or all over it, or it has both.
    const whole = left >= 0 && top >= 0 && right < size && bottom < size, half = (TILE - 1) / 2
    const i0 = left > 0 ? (left / TILE) | 0 : 0, i1 = Math.min(across - 1, (right / TILE) | 0), j0 = top > 0 ? (top / TILE) | 0 : 0, j1 = Math.min(across - 1, (bottom / TILE) | 0)
    let light = true, dark = whole
    for (let j = j0; j <= j1 && (light || dark); j++) for (let i = i0; i <= i1; i++) {
        const o = (j * across + i) * 5, ta = tiles[o + 1]!, tb = tiles[o + 2]!
        const over = tiles[o]! - d - (i * TILE + half + 0.5 - a) * ga - (j * TILE + half + 0.5 - b) * gb, lean = (Math.abs(ta - ga) + Math.abs(tb - gb)) * half
        if (over + lean + tiles[o + 4]! > 0) light = false
        if (over - lean + tiles[o + 3]! <= 0) dark = false
    }
    if (light) return 1
    if (dark) return 0
    let lit = 0
    const each = reach / ring
    if (whole && ring === 3) {
        // The same looks, with the columns known once.
        const p0 = (a - 3 * each) | 0, p1 = (a - 2 * each) | 0, p2 = (a - each) | 0, p3 = a | 0, p4 = (a + each) | 0, p5 = (a + 2 * each) | 0, p6 = (a + 3 * each) | 0, f = 0.5 - a
        const l0 = (p0 + f) * ga, l1 = (p1 + f) * ga, l2 = (p2 + f) * ga, l3 = (p3 + f) * ga, l4 = (p4 + f) * ga, l5 = (p5 + f) * ga, l6 = (p6 + f) * ga
        for (let j = -3; j <= 3; j++) {
            const py = (b + j * each) | 0, o = py * size, row = d + (py + 0.5 - b) * gb
            if (depth[o + p0]! <= row + l0) lit++
            if (depth[o + p1]! <= row + l1) lit++
            if (depth[o + p2]! <= row + l2) lit++
            if (depth[o + p3]! <= row + l3) lit++
            if (depth[o + p4]! <= row + l4) lit++
            if (depth[o + p5]! <= row + l5) lit++
            if (depth[o + p6]! <= row + l6) lit++
        }
        return lit / 49
    }
    for (let j = -ring; j <= ring; j++) {
        const py = (b + j * each) | 0, row = d + (py + 0.5 - b) * gb
        for (let i = -ring; i <= ring; i++) {
            const px = (a + i * each) | 0
            if (px < 0 || py < 0 || px >= size || py >= size || depth[py * size + px]! <= row + (px + 0.5 - a) * ga) lit++
        }
    }
    return lit / ((ring * 2 + 1) * (ring * 2 + 1))
}

/**
 * How much of the sun comes by what moves, over all the moments. `moment` is the one of them to look at, or -1 for all.
 */
export function sunBy({ maps, cover, least }: MovingShadow, moment: number, reach: number, at: Float64Array): number {
    const m = maps[0]!, x = at[0]!, y = at[1]!, z = at[2]!, { size, right: r, up: u, to } = m, a = ((x * r[0] + y * r[1] + z * r[2]) - m.x) * m.scale, b = ((x * u[0] + y * u[1] + z * u[2]) - m.y) * m.scale
    if (a + reach < 0 || b + reach < 0 || a - reach >= size || b - reach >= size) return 1
    const tiles = m.across, i1 = Math.min(tiles - 1, (a + reach) / TILE | 0), j1 = Math.min(tiles - 1, (b + reach) / TILE | 0)
    let low = Infinity
    for (let j = Math.max(0, (b - reach) / TILE | 0); j <= j1; j++) for (let i = Math.max(0, (a - reach) / TILE | 0); i <= i1; i++) if (least[j * tiles + i]! < low) low = least[j * tiles + i]!
    if (low === Infinity) return 1
    if (moment >= 0) return sunAt(maps[moment]!, reach, 3, at)
    let sum = 0
    if (x * to[0] + y * to[1] + z * to[2] >= low - m.texel * 2) {
        // A place among what moves looks at each of the moments.
        for (let i = 0; i < maps.length; i++) sum += sunAt(maps[i]!, reach, maps.length > 4 ? 1 : 3, at)
        return sum / maps.length
    }
    // A place that is behind all of it needs only how much of the time something is there.
    const each = reach / 3
    for (let j = -3; j <= 3; j++) {
        const py = (b + j * each) | 0
        if (py < 0 || py >= size) continue
        for (let i = -3; i <= 3; i++) { const px = (a + i * each) | 0; if (px >= 0 && px < size) sum += cover[py * size + px]! }
    }
    return 1 - sum / 49
}

// ── The shadow of a lamp ────────────────────────────────────────────────────

/** The texels of a side of a map of a lamp, and the side of a tile of it. */
const LAMP = 448
const LAMP_TILE = 16
const LAMP_TILES = LAMP / LAMP_TILE
/** The widest soft edge that a lamp throws, in radians. A map is that much wider than what it looks at. */
const WIDEST = 0.165

/**
 * A map that looks from a lamp along w. It has one over the distance along w of the first thing there. For each tile,
 * it has the most of that in all the tiles that an edge there can reach, and the least.
 */
interface LampFace { w: Vec3; u: Vec3; v: Vec3; span: number; depth: Float32Array; most: Float32Array; least: Float32Array }
/** One map for a lamp with a shade, or six around a lamp with none. A map that nothing seen needs is null. */
export interface LampShade { x: number; y: number; z: number; size: number; faces: (LampFace | null)[] }

const AROUND: readonly Vec3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
const corner = new Float64Array(4 * 3), clipped = new Float64Array(4 * 3)

/** Which of the six ways a direction goes. */
function faceOf(x: number, y: number, z: number): number {
    const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z)
    if (ax >= ay && ax >= az) return x < 0 ? 1 : 0
    return ay >= az ? (y < 0 ? 3 : 2) : z < 0 ? 5 : 4
}

/** The maps of a lamp, for the parts of the scene that are seen. */
export function lampMap(pool: Pool, casters: readonly Caster[], lamp: Lamp, seen: Float32Array, seenCount: number): LampShade {
    const { reach } = lamp, nearest = reach * 0.004, aim: Vec3 | null = lamp.outer > 0.5 ? [lamp.ax, lamp.ay, lamp.az] : null, need = AROUND.map(() => false)
    for (let k = 0; k < seenCount; k++) {
        const x = seen[k * 3]! - lamp.x, y = seen[k * 3 + 1]! - lamp.y, z = seen[k * 3 + 2]! - lamp.z, d2 = x * x + y * y + z * z
        if (d2 < reach * reach && x * lamp.ax + y * lamp.ay + z * lamp.az >= lamp.outer * Math.sqrt(d2)) need[aim ? 0 : faceOf(x, y, z)] = true
    }
    const faces = need.map((needed, f): LampFace | null => {
        if (!needed) return null
        const w = aim ?? AROUND[f]!, u = unit(Math.abs(w[2]) > 0.9 ? cross([1, 0, 0], w) : cross([0, 0, 1], w)), v = cross(w, u)
        const span = Math.tan((aim ? Math.acos(lamp.outer) : Math.PI / 4) + WIDEST), depth = pool.float(`lamp ${f}`, LAMP * LAMP).fill(0, 0, LAMP * LAMP)
        const cast = (X: Float32Array, list: Uint32Array) => {
            for (let t = 0; t < list.length; t += 3) {
                let outside = 15, behind = 0
                for (let j = 0; j < 3; j++) {
                    const o = list[t + j]! * 3, q = j * 3, x = X[o]! - lamp.x, y = X[o + 1]! - lamp.y, z = X[o + 2]! - lamp.z
                    const cu = x * u[0] + y * u[1] + z * u[2], cv = x * v[0] + y * v[1] + z * v[2], cw = x * w[0] + y * w[1] + z * w[2], edge = cw * span
                    corner[q] = cu; corner[q + 1] = cv; corner[q + 2] = cw
                    if (cw <= nearest) behind++
                    outside &= (cu > edge ? 1 : 0) | (cu < -edge ? 2 : 0) | (cv > edge ? 4 : 0) | (cv < -edge ? 8 : 0)
                }
                if (behind === 3 || outside !== 0) continue
                if (behind === 0) { lampTriangle(depth, span, corner, 0, 3, 6); continue }
                // Cut the triangle just in front of the lamp.
                let n = 0
                for (let j = 0; j < 3; j++) {
                    const p = j * 3, q = (j + 1) % 3 * 3, dp = corner[p + 2]! - nearest, dq = corner[q + 2]! - nearest
                    if (dp > 0) { for (let c = 0; c < 3; c++) clipped[n * 3 + c] = corner[p + c]!; n++ }
                    if (dp > 0 !== dq > 0) { const k = dp / (dp - dq); for (let c = 0; c < 3; c++) clipped[n * 3 + c] = corner[p + c]! + (corner[q + c]! - corner[p + c]!) * k; n++ }
                }
                for (let j = 1; j + 1 < n; j++) lampTriangle(depth, span, clipped, 0, j * 3, j * 3 + 3)
            }
        }
        for (const part of casters) {
            // The light comes out of a part that glows.
            if (part.glow > 0 && !part.many) continue
            if (one.length < part.mesh.p.length) one = new Float32Array(part.mesh.p.length)
            if (!part.many) { for (let k = 0; k < part.mesh.p.length; k++) one[k] = part.points[part.at + k]!; cast(one, part.mesh.i); continue }
            const { count, m, color } = part.many, levels = new Levels(part.mesh), whole = copyOf(part.mesh)
            for (let i = 0, o = 0; i < count; i++, o += 12) {
                const size = radiusOf(m, o), r = size * whole.r
                if (size === 0 || color[i * 4 + 3]! > 0) continue
                const x = m[o + 3]! - lamp.x, y = m[o + 7]! - lamp.y, z = m[o + 11]! - lamp.z, far = x * w[0] + y * w[1] + z * w[2]
                if (far + r < nearest || x * x + y * y + z * z > (reach + r * 2) * (reach + r * 2)) continue
                const { mesh } = levels.at(size * LAMP / (2 * span) / Math.max(far, r))
                pointsOf(mesh, m, o, one)
                cast(one, mesh.i)
            }
        }
        const high = pool.float('lamp tiles', LAMP_TILES * LAMP_TILES), most = pool.float(`lamp most ${f}`, LAMP_TILES * LAMP_TILES), least = pool.float(`lamp least ${f}`, LAMP_TILES * LAMP_TILES)
        for (let j = 0; j < LAMP_TILES; j++) for (let i = 0; i < LAMP_TILES; i++) {
            let l = Infinity, h = 0
            for (let y = j * LAMP_TILE; y < (j + 1) * LAMP_TILE; y++) for (let x = i * LAMP_TILE; x < (i + 1) * LAMP_TILE; x++) { const d = depth[y * LAMP + x]!; if (d < l) l = d; if (d > h) h = d }
            high[j * LAMP_TILES + i] = h
            least[j * LAMP_TILES + i] = l
        }
        const wide = Math.ceil(WIDEST * (1 + span * span) / (2 * span) * LAMP_TILES)
        for (let j = 0; j < LAMP_TILES; j++) for (let i = 0; i < LAMP_TILES; i++) {
            let h = 0
            for (let y = Math.max(0, j - wide); y <= Math.min(LAMP_TILES - 1, j + wide); y++) for (let x = Math.max(0, i - wide); x <= Math.min(LAMP_TILES - 1, i + wide); x++) { const d = high[y * LAMP_TILES + x]!; if (d > h) h = d }
            most[j * LAMP_TILES + i] = h
        }
        return { w, u, v, span, depth, most, least }
    })
    return { x: lamp.x, y: lamp.y, z: lamp.z, size: lamp.size, faces: aim ? [faces[0]!] : faces }
}

function lampTriangle(depth: Float32Array, span: number, p: Float64Array, a: number, b: number, c: number): void {
    const half = LAMP / 2, az = 1 / p[a + 2]!, bz = 1 / p[b + 2]!, cz = 1 / p[c + 2]!, scale = half / span
    const ax = p[a]! * az * scale + half, ay = p[a + 1]! * az * scale + half, bx = p[b]! * bz * scale + half, by = p[b + 1]! * bz * scale + half, cx = p[c]! * cz * scale + half, cy = p[c + 1]! * cz * scale + half
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    if (Math.abs(area) < 1e-9) return
    const left = Math.max(0, Math.floor(Math.min(ax, bx, cx) - 0.5)), right = Math.min(LAMP - 1, Math.ceil(Math.max(ax, bx, cx) + 0.5))
    const top = Math.max(0, Math.floor(Math.min(ay, by, cy) - 0.5)), bottom = Math.min(LAMP - 1, Math.ceil(Math.max(ay, by, cy) + 0.5))
    if (right < left || bottom < top) return
    // As for the sun: a texel that is half a texel from a triangle counts.
    const inv = 1 / area, thick = -0.5 * Math.abs(inv)
    const lu = Math.max(-1, thick * (Math.abs(cx - bx) + Math.abs(cy - by))), lv = Math.max(-1, thick * (Math.abs(ax - cx) + Math.abs(ay - cy))), lw = Math.max(-1, thick * (Math.abs(bx - ax) + Math.abs(by - ay)))
    const long = Math.max((bx - ax) ** 2 + (by - ay) ** 2, (cx - bx) ** 2 + (cy - by) ** 2, (ax - cx) ** 2 + (ay - cy) ** 2), thin = long > Math.abs(area) * 4, low = Math.min(az, bz, cz), high = Math.max(az, bz, cz)
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
        const px = x + 0.5, py = y + 0.5
        let u = ((cx - bx) * (py - by) - (cy - by) * (px - bx)) * inv, v = ((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) * inv
        const w = 1 - u - v
        if (u < lu || v < lv || w < lw) continue
        let d: number
        if (thin) d = Math.max(low, Math.min(high, az * u + bz * v + cz * w))
        else {
            u = u < 0 ? 0 : u > 1 ? 1 : u; v = v < 0 ? 0 : v > 1 - u ? 1 - u : v
            d = az * u + bz * v + cz * (1 - u - v)
        }
        const o = y * LAMP + x
        if (d > depth[o]!) depth[o] = d
    }
}

// Looks around a place, on a spiral. Each of 16 neighbors turns it another way, and a mean of them has all the turns.
const LOOKS = 22
const TURNS = 16
const SPIRAL = Float32Array.from({ length: TURNS * LOOKS * 2 }, (_, i) => { const k = (i >> 1) % LOOKS, a = Math.floor((i >> 1) / LOOKS) / TURNS * 2.399963 + k * 2.399963, r = Math.sqrt((k + 0.5) / LOOKS); return (i & 1) === 0 ? Math.cos(a) * r : Math.sin(a) * r })

/**
 * How much of a lamp reaches a place, from 0 to 1. A shadow is sharp next to the thing that throws it, and soft far
 * from it. `turn` is which of the 16 turns of the looks to use. `place` has the place, the side that the triangle there
 * looks to, and room for how far the looks went.
 */
export function lampAt(m: LampShade, turn: number, place: Float64Array): number {
    const px = place[0]! - m.x, py = place[1]! - m.y, pz = place[2]! - m.z, nx = place[3]!, ny = place[4]!, nz = place[5]!, face = m.faces.length === 1 ? m.faces[0]! : m.faces[faceOf(px, py, pz)]
    place[6] = Infinity
    if (!face) return 1
    const { w, u, v, span, depth } = face, pw = px * w[0] + py * w[1] + pz * w[2]
    if (pw <= 1e-9) return 1
    const inv = 1 / pw, pu = (px * u[0] + py * u[1] + pz * u[2]) * inv, pv = (px * v[0] + py * v[1] + pz * v[2]) * inv
    const scale = LAMP / (2 * span), a = pu * scale + LAMP / 2, b = pv * scale + LAMP / 2, texel = 1 / scale
    const i = Math.max(0, Math.min(LAMP_TILES - 1, (a / LAMP_TILE) | 0)), j = Math.max(0, Math.min(LAMP_TILES - 1, (b / LAMP_TILE) | 0))
    const high = face.most[j * LAMP_TILES + i]!
    // One over the distance is flat over the map for a flat surface, so each look is at the depth of the plane of the surface.
    const nw = nx * w[0] + ny * w[1] + nz * w[2], nu = nx * u[0] + ny * u[1] + nz * u[2], nv = nx * v[0] + ny * v[1] + nz * v[2]
    const at = pu * nu + pv * nv + nw, k = inv / (at < 0 ? Math.min(at, -0.02) : Math.max(at, 0.02))
    let ga = nu * k * texel, gb = nv * k * texel
    const steep = inv * texel * 10
    let lean = Math.sqrt(ga * ga + gb * gb)
    if (lean > steep) { ga *= steep / lean; gb *= steep / lean; lean = steep }
    const d = inv * (1 + texel * 2) + lean * 1.5
    if (high <= inv) return 1
    // The looks are around the way of the light, and not on the map, so that a shadow goes on from one map to the next.
    const bend = 1 / Math.sqrt(1 + pu * pu + pv * pv), own = inv * bend, flat = Math.sqrt(pu * pu + pv * pv)
    let reach = Math.min(WIDEST, m.size * (high * bend - own))
    const least = 1.2 * texel * bend
    if (reach < least) reach = least
    // How far the looks go, in units of the scene, so that a block of pixels knows what they have seen.
    place[6] = reach * Math.sqrt(px * px + py * py + pz * pz)
    // Two ways across the light: along a circle around the axis of the map, and away from it.
    const eu = flat > 1e-6 ? -pv / flat : 1, ev = flat > 1e-6 ? pu / flat : 0, fu = ev * bend, fv = -eu * bend, fw = -flat * bend
    const first = turn * LOOKS * 2, half = LAMP / 2, du = pu * bend, dv = pv * bend
    // The things between here and the lamp say how soft the edge is here.
    let sum = 0, found = 0
    for (let q = first, end = first + LOOKS * 2; q < end; q += 2) {
        const s = SPIRAL[q]! * reach, t = SPIRAL[q + 1]! * reach, over = 1 / (bend + t * fw), su = (du + s * eu + t * fu) * over, sv = (dv + s * ev + t * fv) * over
        const tx = (su * scale + half) | 0, ty = (sv * scale + half) | 0
        if (tx < 0 || ty < 0 || tx >= LAMP || ty >= LAMP) continue
        const there = depth[ty * LAMP + tx]!
        if (there > d + (tx + 0.5 - a) * ga + (ty + 0.5 - b) * gb) { sum += there / Math.sqrt(1 + su * su + sv * sv); found++ }
    }
    if (found === 0) return 1
    const near = Math.min(reach, Math.max(least, m.size * (sum / found - own)))
    if (found === LOOKS && near > reach * 0.8) return 0
    let lit = 0, off = 0
    for (let q = first, end = first + LOOKS * 2; q < end; q += 2) {
        const s = SPIRAL[q]! * near, t = SPIRAL[q + 1]! * near, over = 1 / (bend + t * fw)
        const tx = ((du + s * eu + t * fu) * over * scale + half) | 0, ty = ((dv + s * ev + t * fv) * over * scale + half) | 0
        // A look that is off the map knows nothing.
        if (tx < 0 || ty < 0 || tx >= LAMP || ty >= LAMP) { off++; continue }
        if (depth[ty * LAMP + tx]! <= d + (tx + 0.5 - a) * ga + (ty + 0.5 - b) * gb) lit++
    }
    const all = LOOKS - off
    // All light and no light are for a place where no look around it finds another thing, so that a block of pixels can take them.
    return all === 0 ? 1 : lit === all ? 0.9999 : lit === 0 && found < LOOKS ? 1e-4 : lit / all
}
