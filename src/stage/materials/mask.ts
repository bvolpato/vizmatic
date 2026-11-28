import type { Path } from '../geometry'

/** A piece of the plane as texels: the middle of texel (i, j) is at `x + i * step`, `y + j * step`. */
export interface Grid {
    readonly width: number
    readonly height: number
    readonly x: number
    readonly y: number
    readonly step: number
}

/**
 * How much of each texel a path covers, from 0 to 1. Each edge adds its signed area to the texels that it passes,
 * and the sum along a row is the cover, so a curve has smooth edges at any angle.
 */
export function coverage(path: Path, grid: Grid): Float32Array {
    const { width, height } = grid, out = new Float32Array(width * height)
    // One more column takes what leaves the grid on the right.
    const stride = width + 2, sums = new Float32Array(stride * height)
    const left = grid.x - grid.step / 2, top = grid.y - grid.step / 2, scale = 1 / grid.step
    const edge = (ax: number, ay: number, bx: number, by: number): void => {
        if (ay === by) return
        const direction = ay < by ? 1 : -1
        let x0 = ax, y0 = ay, x1 = bx, y1 = by
        if (direction < 0) { x0 = bx; y0 = by; x1 = ax; y1 = ay }
        if (y1 <= 0 || y0 >= height) return
        const slope = (x1 - x0) / (y1 - y0)
        if (y0 < 0) { x0 -= y0 * slope; y0 = 0 }
        if (y1 > height) y1 = height
        let x = x0
        for (let row = Math.floor(y0); row < y1; row++) {
            const from = row * stride
            const dy = Math.min(row + 1, y1) - Math.max(row, y0), next = x + slope * dy, d = dy * direction
            let l = x < next ? x : next, r = x < next ? next : x
            x = next
            // What is left of the grid covers the whole row, and what is right of it covers none of it.
            if (l < 0) l = 0
            if (r < 0) r = 0
            if (l > width) l = width
            if (r > width) r = width
            const first = Math.floor(l), last = Math.ceil(r)
            if (last <= first + 1) {
                const middle = (l + r) / 2 - first
                sums[from + first] = sums[from + first]! + d * (1 - middle)
                sums[from + first + 1] = sums[from + first + 1]! + d * middle
                continue
            }
            const s = 1 / (r - l), x0f = l - first, a0 = 0.5 * s * (1 - x0f) * (1 - x0f), x1f = r - last + 1, am = 0.5 * s * x1f * x1f
            sums[from + first] = sums[from + first]! + d * a0
            if (last === first + 2) sums[from + first + 1] = sums[from + first + 1]! + d * (1 - a0 - am)
            else {
                const a1 = s * (1.5 - x0f)
                sums[from + first + 1] = sums[from + first + 1]! + d * (a1 - a0)
                for (let k = first + 2; k < last - 1; k++) sums[from + k] = sums[from + k]! + d * s
                const a2 = a1 + (last - first - 3) * s
                sums[from + last - 1] = sums[from + last - 1]! + d * (1 - a2 - am)
            }
            sums[from + last] = sums[from + last]! + d * am
        }
    }
    for (const ring of path) {
        const p = ring.p
        if (p.length < 8) continue
        const startX = (p[0]! - left) * scale, startY = (p[1]! - top) * scale
        let x = startX, y = startY
        for (let o = 0; o + 7 < p.length; o += 6) {
            const ax = (p[o + 2]! - left) * scale, ay = (p[o + 3]! - top) * scale, bx = (p[o + 4]! - left) * scale, by = (p[o + 5]! - top) * scale, cx = (p[o + 6]! - left) * scale, cy = (p[o + 7]! - top) * scale
            const x0 = x, y0 = y
            let pieces = 1
            if (!ring.straight) {
                const bend = Math.abs(x0 - 2 * ax + bx) + Math.abs(y0 - 2 * ay + by) + Math.abs(ax - 2 * bx + cx) + Math.abs(ay - 2 * by + cy)
                pieces = Math.max(1, Math.min(32, Math.ceil(Math.sqrt(bend * 8))))
            }
            for (let k = 1; k <= pieces; k++) {
                const t = k / pieces, u = 1 - t, w0 = u * u * u, w1 = 3 * u * u * t, w2 = 3 * u * t * t, w3 = t * t * t
                const nx = k === pieces ? cx : w0 * x0 + w1 * ax + w2 * bx + w3 * cx, ny = k === pieces ? cy : w0 * y0 + w1 * ay + w2 * by + w3 * cy
                edge(x, y, nx, ny)
                x = nx
                y = ny
            }
        }
        edge(x, y, startX, startY)
    }
    for (let row = 0; row < height; row++) {
        let sum = 0
        for (let x = 0; x < width; x++) {
            sum += sums[row * stride + x]!
            const cover = sum < 0 ? -sum : sum
            // The sum of a row is not exact, and a texel that is all inside must be 1 for the distances.
            out[row * width + x] = cover > 0.999 ? 1 : cover < 0.001 ? 0 : cover
        }
    }
    return out
}

const FAR = 1e12

/** The squared distance along one line to the nearest parabola: Felzenszwalb and Huttenlocher. */
function transform(f: Float64Array, d: Float64Array, v: Int32Array, z: Float64Array, n: number): void {
    let k = 0
    v[0] = 0
    z[0] = -FAR
    z[1] = FAR
    for (let q = 1; q < n; q++) {
        let s: number
        do {
            const r = v[k]!
            s = (f[q]! - f[r]! + q * q - r * r) / (q - r) / 2
        } while (s <= z[k]! && --k > -1)
        k++
        v[k] = q
        z[k] = s
        z[k + 1] = FAR
    }
    k = 0
    for (let q = 0; q < n; q++) {
        while (z[k + 1]! < q) k++
        const r = v[k]!
        d[q] = (q - r) * (q - r) + f[r]!
    }
}

/**
 * The distance of each texel to the edge of a cover, in texels: less than 0 inside, and more than 0 outside. The
 * cover of the texels on the edge gives the part of a texel.
 */
export function edgeDistance(cover: Float32Array, width: number, height: number): Float32Array {
    const n = width * height, longest = Math.max(width, height)
    const outer = new Float64Array(n), inner = new Float64Array(n)
    for (let i = 0; i < n; i++) {
        const a = cover[i]!
        outer[i] = a >= 1 ? 0 : a <= 0 ? FAR : Math.max(0, 0.5 - a) * Math.max(0, 0.5 - a)
        inner[i] = a >= 1 ? FAR : a <= 0 ? 0 : Math.max(0, a - 0.5) * Math.max(0, a - 0.5)
    }
    const f = new Float64Array(longest), d = new Float64Array(longest), v = new Int32Array(longest), z = new Float64Array(longest + 1)
    for (const field of [outer, inner]) {
        for (let x = 0; x < width; x++) {
            for (let y = 0; y < height; y++) f[y] = field[y * width + x]!
            transform(f, d, v, z, height)
            for (let y = 0; y < height; y++) field[y * width + x] = d[y]!
        }
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) f[x] = field[y * width + x]!
            transform(f, d, v, z, width)
            for (let x = 0; x < width; x++) field[y * width + x] = d[x]!
        }
    }
    const out = new Float32Array(n)
    for (let i = 0; i < n; i++) out[i] = Math.sqrt(outer[i]!) - Math.sqrt(inner[i]!)
    return out
}
