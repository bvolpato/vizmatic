/**
 * Noise for the materials. Each value comes from integer hashes and from plain arithmetic, so a texture has the
 * same bytes on each machine and in each version of Node: the engines do not agree on the last digit of
 * `Math.sin`, `Math.pow` and `Math.exp`, and a hash of such a value is a different texture.
 */

/** A number from 0 to 1 from two whole numbers and a seed. */
export function hash(x: number, y: number, seed: number): number {
    let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1)
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

export const clamp = (value: number, low = 0, high = 1): number => (value < low ? low : value > high ? high : value)
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t

/** 0 up to `from`, 1 from `to`, and a smooth change between the two. */
export function rise(from: number, to: number, value: number): number {
    const t = clamp((value - from) / (to - from))
    return t * t * (3 - 2 * t)
}

// Eight directions and the eight between them, as constants.
const GX = [1, 0.9239, 0.7071, 0.3827, 0, -0.3827, -0.7071, -0.9239, -1, -0.9239, -0.7071, -0.3827, 0, 0.3827, 0.7071, 0.9239]
const GY = [0, 0.3827, 0.7071, 0.9239, 1, 0.9239, 0.7071, 0.3827, 0, -0.3827, -0.7071, -0.9239, -1, -0.9239, -0.7071, -0.3827]

let permutation: Uint8Array | undefined
function order(): Uint8Array {
    if (permutation) return permutation
    const p = new Uint8Array(512)
    for (let i = 0; i < 256; i++) p[i] = i
    for (let i = 255; i > 0; i--) {
        const j = Math.floor(hash(i, 17, 4021) * (i + 1)), kept = p[i]!
        p[i] = p[j]!
        p[j] = kept
    }
    p.copyWithin(256, 0, 256)
    return permutation = p
}

/** Smooth noise from -1 to 1 with one feature for each unit. `wrap` repeats it, and it is a power of two up to 256. */
export function smooth(x: number, y: number, seed = 0, wrap = 256): number {
    const p = order(), mask = wrap - 1
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy
    const x0 = ix & mask, x1 = (ix + 1) & mask, y0 = iy & mask, y1 = (iy + 1) & mask, s = seed & 255
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
    const row0 = p[y0 + s]!, row1 = p[y1 + s]!
    const a = p[x0 + row0]! & 15, b = p[x1 + row0]! & 15, c = p[x0 + row1]! & 15, d = p[x1 + row1]! & 15
    const n0 = GX[a]! * fx + GY[a]! * fy, n1 = GX[b]! * (fx - 1) + GY[b]! * fy
    const n2 = GX[c]! * fx + GY[c]! * (fy - 1), n3 = GX[d]! * (fx - 1) + GY[d]! * (fy - 1)
    const top = n0 + (n1 - n0) * u
    return (top + (n2 + (n3 - n2) * u - top) * v) * 1.5
}

/** A square of noise of 512 by 512 texels that repeats with no seam. A material samples it many times for each pixel. */
export interface Tile {
    readonly data: Float32Array
}

const tiles = new Map<string, Tile>()
function tile(name: string, build: (data: Float32Array, size: number) => void): Tile {
    let found = tiles.get(name)
    if (!found) {
        const data = new Float32Array(512 * 512)
        build(data, 512)
        tiles.set(name, found = { data })
    }
    return found
}

/** Put the values of a tile between -1 and 1 with a mean of 0, so that the strength of a layer is its amplitude. */
function normalize(data: Float32Array): void {
    let sum = 0
    for (let i = 0; i < data.length; i++) sum += data[i]!
    const mean = sum / data.length
    let square = 0
    for (let i = 0; i < data.length; i++) square += (data[i]! - mean) * (data[i]! - mean)
    // One standard deviation is 0.4, so most values are between -1 and 1.
    const scale = 0.4 / Math.sqrt(square / data.length)
    for (let i = 0; i < data.length; i++) data[i] = (data[i]! - mean) * scale
}

function soften(data: Float32Array, size: number, passes: number): void {
    const mask = size - 1, line = new Float32Array(size)
    for (let pass = 0; pass < passes; pass++) {
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) line[x] = data[y * size + x]!
            for (let x = 0; x < size; x++) data[y * size + x] = (line[(x - 1) & mask]! + 2 * line[x]! + line[(x + 1) & mask]!) / 4
        }
        for (let x = 0; x < size; x++) {
            for (let y = 0; y < size; y++) line[y] = data[y * size + x]!
            for (let y = 0; y < size; y++) data[y * size + x] = (line[(y - 1) & mask]! + 2 * line[y]! + line[(y + 1) & mask]!) / 4
        }
    }
}

/** Grains that are about two texels wide, with no feature that is larger. */
export const grainTile = (): Tile => tile('grain', (data, size) => {
    for (let i = 0; i < data.length; i++) data[i] = hash(i, 3, 911) * 2 - 1
    soften(data, size, 1)
    // Take the large features out, so that the grain is even and does not look like clouds.
    const low = data.slice()
    soften(low, size, 9)
    for (let i = 0; i < data.length; i++) data[i] = data[i]! - low[i]!
    normalize(data)
})

/** Clouds from eight octaves: the largest feature is an eighth of the tile. */
export const cloudTile = (): Tile => tile('cloud', (data, size) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        let sum = 0, gain = 1
        for (let octave = 0, cells = 8; octave < 6; octave++, cells *= 2) {
            sum += smooth(x * cells / size, y * cells / size, octave * 7 + 3, cells) * gain
            gain *= 0.52
        }
        data[y * size + x] = sum
    }
    normalize(data)
})

/** Lumps of one size: 64 of them along the tile, and their halves. */
export const lumpTile = (): Tile => tile('lump', (data, size) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        data[y * size + x] = smooth(x / 8, y / 8, 41, 64) + 0.55 * smooth(x / 4, y / 4, 67, 128)
    }
    normalize(data)
})

/** Fibers of paper pulp: thin curved lines, most of them pale and some of them dark, in all directions. */
export const fiberTile = (): Tile => tile('fiber', (data, size) => {
    const mask = size - 1
    for (let n = 0; n < 2600; n++) {
        const h = (k: number) => hash(n, k, 331)
        let x = h(0) * size, y = h(1) * size, dx = h(2) - 0.5, dy = h(3) - 0.5
        const scale = 1 / Math.sqrt(dx * dx + dy * dy + 1e-9)
        dx *= scale
        dy *= scale
        const steps = 18 + Math.floor(h(4) * h(4) * 90), turn = (h(5) - 0.5) * 0.07, weight = (h(6) < 0.72 ? 1 : -0.8) * (0.35 + 0.65 * h(7))
        for (let k = 0; k < steps; k++) {
            const bend = turn + (hash(n, 40 + (k >> 3), 332) - 0.5) * 0.12
            const nx = dx - dy * bend, ny = dy + dx * bend, s = 1 / Math.sqrt(nx * nx + ny * ny)
            dx = nx * s
            dy = ny * s
            x += dx * 0.8
            y += dy * 0.8
            const ends = Math.min(1, Math.min(k, steps - k) / 6) * weight
            const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy
            const x0 = ix & mask, x1 = (ix + 1) & mask, y0 = (iy & mask) * size, y1 = ((iy + 1) & mask) * size
            data[y0 + x0] = data[y0 + x0]! + ends * (1 - fx) * (1 - fy)
            data[y0 + x1] = data[y0 + x1]! + ends * fx * (1 - fy)
            data[y1 + x0] = data[y1 + x0]! + ends * (1 - fx) * fy
            data[y1 + x1] = data[y1 + x1]! + ends * fx * fy
        }
    }
    normalize(data)
})

/** Cells of random points, 32 along the tile: the distance to the nearest point, to the second one, and which cell it is. */
export interface Cells {
    readonly near: Tile
    readonly next: Tile
    readonly which: Tile
    /** The number of the tile that a cell is in, beside the tile of the texel: a cell can pass the edge of the tile. */
    readonly home: Tile
}

let cells: Cells | undefined
export function cellTiles(): Cells {
    if (cells) return cells
    const size = 512, count = 32, pitch = size / count
    const near = new Float32Array(size * size), next = new Float32Array(size * size), which = new Float32Array(size * size), home = new Float32Array(size * size)
    const px = new Float32Array(count * count), py = new Float32Array(count * count)
    for (let y = 0; y < count; y++) for (let x = 0; x < count; x++) {
        px[y * count + x] = x + 0.5 + (hash(x, y, 71) - 0.5) * 0.92
        py[y * count + x] = y + 0.5 + (hash(x, y, 72) - 0.5) * 0.92
    }
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const u = (x + 0.5) / pitch, v = (y + 0.5) / pitch, cx = Math.floor(u), cy = Math.floor(v)
        let first = 9, second = 9, id = 0, tileX = 0, tileY = 0
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
            const gx = cx + dx, gy = cy + dy, at = (gy & (count - 1)) * count + (gx & (count - 1))
            const ox = px[at]! - (gx & (count - 1)) + gx - u, oy = py[at]! - (gy & (count - 1)) + gy - v
            const d = ox * ox + oy * oy
            if (d < first) { second = first; first = d; id = at; tileX = gx < 0 ? -1 : gx >= count ? 1 : 0; tileY = gy < 0 ? -1 : gy >= count ? 1 : 0 } else if (d < second) second = d
        }
        const i = y * size + x
        near[i] = Math.sqrt(first)
        next[i] = Math.sqrt(second)
        which[i] = hash(id, 5, 73)
        home[i] = (tileX + 1) * 3 + tileY + 1
    }
    return cells = { near: { data: near }, next: { data: next }, which: { data: which }, home: { data: home } }
}

/** The value of a tile at a place in its texels, with a straight line between texels. */
export function sample(from: Tile, x: number, y: number): number {
    const data = from.data
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy
    const x0 = ix & 511, x1 = (ix + 1) & 511, y0 = (iy & 511) << 9, y1 = ((iy + 1) & 511) << 9
    const top = data[y0 + x0]! + (data[y0 + x1]! - data[y0 + x0]!) * fx
    return top + (data[y1 + x0]! + (data[y1 + x1]! - data[y1 + x0]!) * fx - top) * fy
}

/** The value of the nearest texel, for a number that must not mix, such as the number of a cell. */
export function pick(from: Tile, x: number, y: number): number {
    return from.data[((Math.floor(y) & 511) << 9) + (Math.floor(x) & 511)]!
}

/** A number from 0 to 1 for the cell at a place, which is another one in each repeat of the tile. */
export function cellAt(cells: Cells, x: number, y: number, seed: number): number {
    const ix = Math.floor(x), iy = Math.floor(y), at = ((iy & 511) << 9) + (ix & 511), home = cells.home.data[at]!
    return hash(Math.floor(cells.which.data[at]! * 65536), (Math.floor(ix / 512) + Math.floor(home / 3)) * 4099 + Math.floor(iy / 512) + home % 3, seed)
}
