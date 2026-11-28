/**
 * The lines through the middle of a filled shape. A letter of a font is an outline, and a pen does not draw an
 * outline: it draws a line through the middle, as wide as the letter is there. This finds those lines. It draws
 * the shape on a grid of cells, makes it thin, and follows what is left. The order and the direction in which a
 * hand writes the lines is in `penmanship.ts`.
 */
import { contourPaths } from './contours'
import type { Path, Vec } from './geometry'

/** Where lines end or meet, in cells, with the half width of the shape there. */
export interface Spot { x: number; y: number; r: number }

/** A line through the middle of the shape, in cells, from one spot to another. A ring and a dot have one spot for both. */
export interface Line {
    a: number
    b: number
    points: Vec[]
    length: number
    /** A short branch can be a serif or a corner of the outline. A hand can write it, or leave it to the width of its stroke. */
    needed: boolean
}

export interface Skeleton {
    spots: Spot[]
    lines: Line[]
    polygons: readonly number[][]
    grid: Uint8Array
    /** The distance from each filled cell to the edge, in cells. */
    room: Float64Array
    width: number
    height: number
    /** The size of a cell, and the middle of the first one, in the units of the shape. */
    cell: number
    x: number
    y: number
}

const STEPS = 10

/** The contours of a path as polygons. */
function flatten(path: Path): number[][] {
    return path.map(({ p }) => {
        const out = [p[0]!, p[1]!]
        for (let i = 2; i + 5 < p.length; i += 6) {
            const x0 = p[i - 2]!, y0 = p[i - 1]!, x1 = p[i]!, y1 = p[i + 1]!, x2 = p[i + 2]!, y2 = p[i + 3]!, x3 = p[i + 4]!, y3 = p[i + 5]!
            for (let k = 1; k <= STEPS; k++) {
                const t = k / STEPS, u = 1 - t
                out.push(u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3)
            }
        }
        return out
    })
}

/** Fill polygons on a grid with the nonzero rule, which the fonts use. */
function rasterize(polygons: readonly number[][], x0: number, y0: number, cell: number, width: number, height: number): Uint8Array {
    const grid = new Uint8Array(width * height)
    for (let row = 0; row < height; row++) {
        const y = y0 + (row + 0.5) * cell
        const hits: [number, number][] = []
        for (const polygon of polygons) {
            for (let i = 0; i < polygon.length; i += 2) {
                const j = (i + 2) % polygon.length, ya = polygon[i + 1]!, yb = polygon[j + 1]!
                if ((ya <= y) === (yb <= y)) continue
                const xa = polygon[i]!, xb = polygon[j]!
                hits.push([xa + (y - ya) / (yb - ya) * (xb - xa), yb > ya ? 1 : -1])
            }
        }
        hits.sort((a, b) => a[0] - b[0])
        let winding = 0
        for (let k = 0; k + 1 < hits.length; k++) {
            winding += hits[k]![1]
            if (winding === 0) continue
            const from = Math.max(0, Math.ceil((hits[k]![0] - x0) / cell - 0.5)), to = Math.min(width - 1, Math.floor((hits[k + 1]![0] - x0) / cell - 0.5))
            for (let x = from; x <= to; x++) grid[row * width + x] = 1
        }
    }
    return grid
}

/** The distance from each filled pixel to the nearest empty one, in pixels. */
function distances(grid: Uint8Array, width: number, height: number): Float64Array {
    const far = 1e12, d = new Float64Array(width * height)
    for (let i = 0; i < d.length; i++) d[i] = grid[i] ? far : 0
    const pass = (n: number, at: (i: number) => number) => {
        const f = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1)
        for (let i = 0; i < n; i++) f[i] = d[at(i)]!
        let k = 0
        v[0] = 0; z[0] = -Infinity; z[1] = Infinity
        for (let q = 1; q < n; q++) {
            let s = ((f[q]! + q * q) - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!)
            while (s <= z[k]!) { k--; s = ((f[q]! + q * q) - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!) }
            k++
            v[k] = q; z[k] = s; z[k + 1] = Infinity
        }
        k = 0
        for (let q = 0; q < n; q++) {
            while (z[k + 1]! < q) k++
            d[at(q)] = (q - v[k]!) * (q - v[k]!) + f[v[k]!]!
        }
    }
    for (let x = 0; x < width; x++) pass(height, (i) => i * width + x)
    for (let y = 0; y < height; y++) pass(width, (i) => y * width + i)
    for (let i = 0; i < d.length; i++) d[i] = Math.sqrt(d[i]!)
    return d
}

/** Make a filled grid thin, down to lines of one pixel (Zhang and Suen, 1984). */
function thin(grid: Uint8Array, width: number, height: number): Uint8Array {
    const out = Uint8Array.from(grid)
    const ring = [-width, -width + 1, 1, width + 1, width, width - 1, -1, -width - 1]
    for (let changed = true; changed;) {
        changed = false
        for (const second of [false, true]) {
            const gone: number[] = []
            for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
                const i = y * width + x
                if (!out[i]) continue
                let count = 0, turns = 0
                for (let k = 0; k < 8; k++) {
                    const here = out[i + ring[k]!]!
                    count += here
                    if (!here && out[i + ring[(k + 1) % 8]!]) turns++
                }
                if (count < 2 || count > 6 || turns !== 1) continue
                const n = out[i + ring[0]!]!, e = out[i + ring[2]!]!, s = out[i + ring[4]!]!, w = out[i + ring[6]!]!
                if (second ? n * e * w === 0 && n * s * w === 0 : n * e * s === 0 && e * s * w === 0) gone.push(i)
            }
            for (const i of gone) out[i] = 0
            if (gone.length > 0) changed = true
        }
    }
    return out
}

/** A round dot can lose all of its pixels when it gets thin. Give each such part its middle back. */
function keepParts(line: Uint8Array, grid: Uint8Array, room: Float64Array, width: number): void {
    const seen = new Uint8Array(grid.length)
    for (let start = 0; start < grid.length; start++) {
        if (!grid[start] || seen[start]) continue
        const stack = [start]
        let middle = start, kept = false
        seen[start] = 1
        while (stack.length > 0) {
            const i = stack.pop()!
            if (line[i]) kept = true
            if (room[i]! > room[middle]!) middle = i
            for (const step of [-width - 1, -width, -width + 1, -1, 1, width - 1, width, width + 1]) if (grid[i + step] && !seen[i + step]) { seen[i + step] = 1; stack.push(i + step) }
        }
        if (!kept) line[middle] = 1
    }
}

export const lengthOf = (points: readonly Vec[]): number => points.reduce((sum, p, i) => (i === 0 ? 0 : sum + Math.hypot(p[0] - points[i - 1]![0], p[1] - points[i - 1]![1])), 0)

/** A chain of cells, from one end or crossing to the next. `a` and `b` are the cells of the two ends. */
interface Chain { a: number; b: number; cells: number[] }

/** Follow the thin lines. A ring with no end and no crossing, and a cell that is alone, start and end at one cell. */
function chains(line: Uint8Array, width: number): Chain[] {
    const around = [-width - 1, -width, -width + 1, -1, 1, width - 1, width, width + 1]
    const beside = new Set([-width, -1, 1, width])
    const cells: number[] = []
    for (let i = 0; i < line.length; i++) if (line[i]) cells.push(i)
    // A diagonal step counts only when no straight step goes the same way, so a corner is not a crossing.
    const near = (i: number): number[] => around.filter((step) => {
        if (!line[i + step]) return false
        if (beside.has(step)) return true
        const dx = step === -width - 1 || step === width - 1 ? -1 : 1, dy = step < 0 ? -width : width
        return !line[i + dx] && !line[i + dy]
    }).map((step) => i + step)
    const neighbors = new Map(cells.map((i) => [i, near(i)]))
    const isEnd = (i: number) => neighbors.get(i)!.length !== 2
    const out: Chain[] = [], seen = new Set<string>(), done = new Set<number>()
    const follow = (start: number, next: number) => {
        const path = [start, next]
        let before = start, here = next
        while (!isEnd(here) && here !== start) {
            const onward: number = neighbors.get(here)!.find((i) => i !== before)!
            before = here; here = onward
            path.push(here)
        }
        if (seen.has(`${here}>${before}`)) return
        seen.add(`${start}>${next}`); seen.add(`${here}>${before}`)
        for (const i of path) done.add(i)
        out.push({ a: start, b: here, cells: path })
    }
    for (const i of cells) if (isEnd(i)) {
        if (neighbors.get(i)!.length === 0) { out.push({ a: i, b: i, cells: [i] }); done.add(i) }
        for (const next of neighbors.get(i)!) follow(i, next)
    }
    for (const i of cells) if (!done.has(i)) follow(i, neighbors.get(i)![0]!)
    return out
}

const ends = (list: readonly Chain[]): Map<number, Chain[]> => {
    const out = new Map<number, Chain[]>()
    const add = (cell: number, chain: Chain) => { const own = out.get(cell); if (own) own.push(chain); else out.set(cell, [chain]) }
    // A loop comes back to its end, so it meets its end two times.
    for (const chain of list) { add(chain.a, chain); add(chain.b, chain) }
    return out
}

/** Two chains that meet with no third one are one chain. */
function joined(list: Chain[]): Chain[] {
    for (;;) {
        const at = [...ends(list)].find(([, own]) => own.length === 2 && own[0] !== own[1])
        if (!at) return list
        const [cell, [first, second]] = at as [number, [Chain, Chain]]
        const head = first.b === cell ? first.cells : [...first.cells].reverse(), tail = second.a === cell ? second.cells : [...second.cells].reverse()
        const cells = [...head, ...tail.slice(1)]
        list = [...list.filter((chain) => chain !== first && chain !== second), { a: cells[0]!, b: cells[cells.length - 1]!, cells }]
    }
}

/** The grid is fine enough for a small letter, and a dot does not get more cells than it needs. */
const CELLS = 140, FINEST = 420, COARSEST = 150

/** The lines through the middle of a filled path, or null for a path that fills nothing. `size` is the size of the font that the path is from. */
export function skeletonOf(path: Path, size: number): Skeleton | null {
    const polygons = flatten(path).filter((polygon) => polygon.length >= 6)
    if (polygons.length === 0) return null
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const polygon of polygons) for (let i = 0; i < polygon.length; i += 2) {
        x0 = Math.min(x0, polygon[i]!); x1 = Math.max(x1, polygon[i]!); y0 = Math.min(y0, polygon[i + 1]!); y1 = Math.max(y1, polygon[i + 1]!)
    }
    const cell = Math.min(size / COARSEST, Math.max(size / FINEST, (x1 - x0) / CELLS, (y1 - y0) / CELLS))
    x0 -= cell * 2; y0 -= cell * 2
    const width = Math.ceil((x1 - x0) / cell) + 3, height = Math.ceil((y1 - y0) / cell) + 3
    const grid = rasterize(polygons, x0, y0, cell, width, height)
    const room = distances(grid, width, height)
    const thinned = thin(grid, width, height)
    keepParts(thinned, grid, room, width)
    /** The spot of each end of a chain: ends that a short link joins are one spot. Two strokes that cross at a small angle meet along a link, and not at one point. */
    const gather = (list: readonly Chain[]) => {
        const meets = ends(list), group = new Map([...meets.keys()].map((end) => [end, end]))
        const root = (end: number): number => { let here = end; while (group.get(here) !== here) here = group.get(here)!; return here }
        const links = new Set(list.filter((chain) => chain.a !== chain.b && meets.get(chain.a)!.length > 2 && meets.get(chain.b)!.length > 2
            && chain.cells.length < 2 + 1.5 * Math.max(room[chain.a]!, room[chain.b]!)))
        for (const link of links) group.set(root(link.a), root(link.b))
        const at = new Map<number, { x: number; y: number; r: number; chains: Chain[] }>(), members = new Map<number, number[]>()
        for (const end of meets.keys()) members.set(root(end), [...(members.get(root(end)) ?? []), end])
        for (const [top, own] of members) {
            at.set(top, {
                x: own.reduce((sum, i) => sum + i % width, 0) / own.length, y: own.reduce((sum, i) => sum + Math.floor(i / width), 0) / own.length,
                r: Math.max(...own.map((i) => room[i]!)), chains: own.flatMap((end) => meets.get(end)!.filter((chain) => !links.has(chain))),
            })
        }
        return { root, links, at }
    }
    /** The branches of a spot with a free end, and how far each one goes. */
    const branches = (top: number, { root, at }: ReturnType<typeof gather>) => at.get(top)!.chains.flatMap((chain) => {
        const tip = root(chain.a) === top ? chain.b : chain.a, spot = at.get(top)!
        if (chain.a === chain.b || at.get(root(tip))!.chains.length > 1) return []
        const dx = tip % width - spot.x, dy = Math.floor(tip / width) - spot.y
        // A branch that turns back ends near its joint, and it is not short.
        return [{ chain, dx, dy, far: Math.max(Math.hypot(dx, dy), chain.cells.length / 1.4), middle: room[chain.cells[chain.cells.length >> 1]!]! }]
    })

    const big = Math.max(width, height)
    let list = chains(thinned, width)
    for (let round = 0; round < 3; round++) {
        const spots = gather(list), gone = new Set<Chain>()
        for (const [top, { r, chains }] of spots.at) {
            if (chains.length < 3) continue
            // A loop that is not longer than the width of the letter is a hole in the ink.
            for (const chain of chains) if (spots.root(chain.a) === spots.root(chain.b) && chain.cells.length < r * 4) gone.add(chain)
            const free = branches(top, spots)
            // A short branch that does not leave the width of the letter is a corner of the outline, not a stroke.
            // A branch to a corner gets thin at an even rate. A stroke that leaves a crossing keeps its width.
            const corner = free.filter(({ far, middle }) => far < r * 0.9 + 2 || (far < r * 1.7 + 2 && middle < r * 0.66))
            // A dot is branches only. Its two longest stay.
            if (free.length === chains.length && corner.length === free.length) { for (const { chain } of [...free].sort((a, b) => b.far - a.far).slice(2)) gone.add(chain); continue }
            // A stem that ends in two short branches ends in a serif, or in the two corners of a flat end.
            if (free.length === 2 && chains.length === 3 && free.every(({ far }) => far < Math.min(0.2 * big, Math.max(0.15 * big, r * 2.8 + 3)))) for (const { chain } of free) gone.add(chain)
            // Two branches on opposite sides are one bar, so the short one stays with the long one.
            else for (const one of corner) if (!free.some((other) => !corner.includes(other) && one.far > r && (one.dx * other.dx + one.dy * other.dy) / (Math.hypot(one.dx, one.dy) * Math.hypot(other.dx, other.dy)) < -0.8)) gone.add(one.chain)
        }
        if (gone.size === 0) break
        list = joined(list.filter((chain) => !gone.has(chain)))
    }

    const last = gather(list), spotOf = new Map<number, number>(), spots: Spot[] = []
    for (const [top, { x, y, r }] of last.at) { spotOf.set(top, spots.length); spots.push({ x, y, r }) }
    const short = new Set([...last.at].flatMap(([top, { r, chains }]) => (chains.length < 3 ? [] : branches(top, last).filter(({ far }) => far < r * 3 + 3).map(({ chain }) => chain))))
    const lines = list.filter((chain) => !last.links.has(chain)).map((chain): Line => {
        const a = spotOf.get(last.root(chain.a))!, b = spotOf.get(last.root(chain.b))!
        const points = chain.cells.map((i): Vec => [i % width, Math.floor(i / width)])
        points[0] = [spots[a]!.x, spots[a]!.y]
        if (points.length > 1) points[points.length - 1] = [spots[b]!.x, spots[b]!.y]
        return { a, b, points, length: lengthOf(points), needed: !short.has(chain) }
    })
    // A hand does not have to go over a short link between two crossings, or around a small hole on both of its sides.
    lines.forEach((line, n) => {
        if (line.a === line.b || [line.a, line.b].some((end) => lines.filter((other) => other.a === end || other.b === end).length < 2)) return
        const r = Math.max(spots[line.a]!.r, spots[line.b]!.r)
        if (line.length < r * 3 + 3 || (line.length < Math.min(r * 7, big * 0.25) && lines.some((other, m) => m !== n && other.needed && other.length <= line.length * 1.5 && Math.min(other.a, other.b) === Math.min(line.a, line.b) && Math.max(other.a, other.b) === Math.max(line.a, line.b)))) line.needed = false
    })
    return { spots, lines, polygons, grid, room, width, height, cell, x: x0 + cell / 2, y: y0 + cell / 2 }
}

/** One stroke of a pen: `x`, `y` and the half width at each of its points, in the units of the shape. */
export type PenStroke = readonly (readonly [x: number, y: number, r: number])[]

/** A part of the shape that the width of a stroke does not reach, such as a serif. The ink runs into it when the pen passes point `at` of stroke `stroke`. */
export interface PenFlare { stroke: number; at: number; points: Vec[] }

export interface PenWay { strokes: PenStroke[]; flares: PenFlare[] }

/** A point of a stroke while it is made, in cells. `corner` is a place where the pen turns, which stays sharp. */
interface Dot { x: number; y: number; corner: boolean }

/** The room between two points of a stroke, in cells. */
const STEP = 1.6

const between = (a: Vec, b: Vec, u: number): Vec => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]
const apart = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** The points of one stroke, from the lines that it goes over. It goes straight on through a crossing, where the thin lines have a bend. */
function trail({ lines, spots }: Skeleton, walk: readonly number[]): Dot[] {
    const out: Dot[] = []
    let points: Vec[] = []
    const flush = (corner: boolean) => { points.forEach(([x, y], i) => out.push({ x, y, corner: corner && i === 0 })); points = [] }
    walk.forEach((d, k) => {
        const line = lines[d >> 1]!, own = d & 1 ? [...line.points].reverse() : [...line.points]
        if (k === 0) { points = own; return }
        const { x, y, r } = spots[d & 1 ? line.b : line.a]!, spot: Vec = [x, y], reach = Math.max(4, r * 1.3)
        // A bend at a crossing is shorter than the letter is wide. A short line keeps its half.
        const leave = own.findIndex((p, i) => i >= own.length >> 1 || apart(p, spot) > reach)
        let arrive = points.length - 1
        while (arrive > points.length >> 1 && apart(points[arrive]!, spot) <= reach) arrive--
        const a = points[arrive]!, b = own[Math.max(0, leave)]!, a0 = points[Math.max(0, arrive - 5)]!, b1 = own[Math.min(own.length - 1, Math.max(0, leave) + 5)]!
        const ax = a[0] - a0[0], ay = a[1] - a0[1], bx = b1[0] - b[0], by = b1[1] - b[1], la = Math.hypot(ax, ay) || 1, lb = Math.hypot(bx, by) || 1
        if (walk[k - 1] !== (d ^ 1) && (ax * bx + ay * by) / (la * lb) > 0.45) {
            const far = apart(a, b), curve: Vec[] = [], steps = Math.max(2, Math.ceil(far / STEP))
            for (let i = 1; i < steps; i++) {
                const t = i / steps, h1 = t * t * (3 - 2 * t), h2 = t * (1 - t) * (1 - t), h3 = t * t * (t - 1)
                curve.push([a[0] + (b[0] - a[0]) * h1 + ax / la * far * h2 + bx / lb * far * h3, a[1] + (b[1] - a[1]) * h1 + ay / la * far * h2 + by / lb * far * h3])
            }
            points = [...points.slice(0, arrive + 1), ...curve, ...own.slice(Math.max(0, leave))]
        } else {
            flush(out.length > 0)
            points = own
        }
    })
    flush(out.length > 0)
    return out
}

/** The mean of each value and its neighbors. The two ends stay. */
const blurred = (values: readonly number[], most: number): number[] => values.map((_, k) => {
    const reach = Math.min(most, k, values.length - 1 - k)
    let sum = 0, weight = 0
    for (let j = -reach; j <= reach; j++) { const w = reach + 1 - Math.abs(j); sum += values[k + j]! * w; weight += w }
    return sum / weight
})

/** Points at an even distance, with no stairs of cells. The corners and the two ends stay where they are. */
function smoothed(dots: readonly Dot[]): Dot[] {
    const runs: Vec[][] = [[]]
    for (const { x, y, corner } of dots) {
        runs[runs.length - 1]!.push([x, y])
        if (corner) runs.push([[x, y]])
    }
    const out: Dot[] = []
    runs.forEach((run, n) => {
        const reach = [0]
        for (let i = 1; i < run.length; i++) reach.push(reach[i - 1]! + apart(run[i]!, run[i - 1]!))
        const length = reach[reach.length - 1]!, count = Math.max(1, Math.round(length / STEP)), even: Vec[] = []
        for (let k = 0, i = 0; k <= (length > 0 ? count : 0); k++) {
            const at = length * k / count
            while (i < run.length - 2 && reach[i + 1]! < at) i++
            const room = (reach[i + 1] ?? 0) - reach[i]!
            even.push(room > 0 ? between(run[i]!, run[i + 1]!, Math.min(1, (at - reach[i]!) / room)) : run[i]!)
        }
        const xs = blurred(blurred(even.map((p) => p[0]), 4), 3), ys = blurred(blurred(even.map((p) => p[1]), 4), 3)
        xs.forEach((x, k) => { if (k > 0 || n === 0) out.push({ x, y: ys[k]!, corner: k === xs.length - 1 && n < runs.length - 1 }) })
    })
    return out
}

/** The outline in cells, as segments: x, y, x, y for each. */
function segmentsOf({ polygons, x, y, cell }: Pick<Skeleton, 'polygons' | 'x' | 'y' | 'cell'>): Float64Array {
    const out: number[] = []
    for (const polygon of polygons) for (let i = 0; i < polygon.length; i += 2) {
        const j = (i + 2) % polygon.length
        out.push((polygon[i]! - x) / cell, (polygon[i + 1]! - y) / cell, (polygon[j]! - x) / cell, (polygon[j + 1]! - y) / cell)
    }
    return Float64Array.from(out)
}

/** How far the outline is from a point. */
function edgeFrom(segments: Float64Array, x: number, y: number): number {
    let least = Infinity
    for (let i = 0; i < segments.length; i += 4) {
        const ax = segments[i]!, ay = segments[i + 1]!, dx = segments[i + 2]! - ax, dy = segments[i + 3]! - ay, dd = dx * dx + dy * dy
        const u = dd > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / dd)) : 0, ex = ax + dx * u - x, ey = ay + dy * u - y
        least = Math.min(least, ex * ex + ey * ey)
    }
    return Math.sqrt(least)
}

/** How far the outline is from a point in one direction. */
function edgeAlong(segments: Float64Array, x: number, y: number, ux: number, uy: number): number {
    let least = Infinity
    for (let i = 0; i < segments.length; i += 4) {
        const ax = segments[i]! - x, ay = segments[i + 1]! - y, bx = segments[i + 2]! - x, by = segments[i + 3]! - y
        const p = ax * uy - ay * ux, q = bx * uy - by * ux
        if ((p <= 0) === (q <= 0)) continue
        const u = p / (p - q), far = (ax + (bx - ax) * u) * ux + (ay + (by - ay) * u) * uy
        if (far > 0 && far < least) least = far
    }
    return least
}

/** How far a point is inside a shape. It is under 0 outside. */
export function insideOf(shape: Path): (x: number, y: number) => number {
    const segments = segmentsOf({ polygons: flatten(shape), x: 0, y: 0, cell: 1 })
    return (x, y) => {
        let winding = 0
        for (let i = 0; i < segments.length; i += 4) {
            const ya = segments[i + 1]!, yb = segments[i + 3]!
            if ((ya <= y) !== (yb <= y) && segments[i]! + (y - ya) / (yb - ya) * (segments[i + 2]! - segments[i]!) > x) winding += yb > ya ? 1 : -1
        }
        return edgeFrom(segments, x, y) * (winding !== 0 ? 1 : -1)
    }
}

/** Put the points of a stroke in the middle of the shape, where no other stroke is near, and measure the half width. */
function centered(skeleton: Skeleton, dots: readonly Dot[], segments: Float64Array): { x: number; y: number; r: number; corner: boolean }[] {
    const { spots, lines, room, width } = skeleton
    const meets = spots.map((_, n) => lines.reduce((sum, line) => sum + (line.a === n ? 1 : 0) + (line.b === n ? 1 : 0), 0))
    const joints = spots.filter((_, n) => meets[n]! > 2)
    const off = dots.map(({ x, y, corner }, k) => {
        if (corner || k === 0 || k === dots.length - 1 || joints.some((spot) => Math.hypot(spot.x - x, spot.y - y) < spot.r * 1.5 + 2)) return 0
        const a = dots[k - 1]!, b = dots[k + 1]!, d = Math.hypot(b.x - a.x, b.y - a.y)
        if (d < 1e-6) return 0
        const nx = -(b.y - a.y) / d, ny = (b.x - a.x) / d, near = room[Math.round(y) * width + Math.round(x)] ?? 1, left = edgeAlong(segments, x, y, nx, ny), right = edgeAlong(segments, x, y, -nx, -ny)
        return left + right < near * 3.2 + 2 ? Math.max(-near * 0.5, Math.min(near * 0.5, (left - right) / 2)) : 0
    })
    const shift = blurred(off, 3)
    return dots.map(({ x, y, corner }, k) => {
        const a = dots[Math.max(0, k - 1)]!, b = dots[Math.min(dots.length - 1, k + 1)]!, d = Math.hypot(b.x - a.x, b.y - a.y) || 1
        const px = x - (b.y - a.y) / d * shift[k]!, py = y + (b.x - a.x) / d * shift[k]!
        return { x: px, y: py, r: edgeFrom(segments, px, py), corner }
    })
}

/** A part of the shape that is smaller than this is not worth a flare, in cells. */
const FLARE = 6

/** The parts of the shape that the strokes do not reach. */
function flaresOf(skeleton: Skeleton, strokes: readonly (readonly { x: number; y: number; r: number }[])[]): PenFlare[] {
    const { grid, width, height, cell } = skeleton, bare = Uint8Array.from(grid)
    for (const stroke of strokes) for (const { x, y, r } of stroke) {
        const reach = r + 0.8
        for (let cy = Math.max(0, Math.ceil(y - reach)); cy <= Math.min(height - 1, y + reach); cy++) for (let cx = Math.max(0, Math.ceil(x - reach)); cx <= Math.min(width - 1, x + reach); cx++) {
            if ((cx - x) * (cx - x) + (cy - y) * (cy - y) <= reach * reach) bare[cy * width + cx] = 0
        }
    }
    const out: PenFlare[] = [], around = [-width - 1, -width, -width + 1, -1, 1, width - 1, width, width + 1]
    const seen = new Uint8Array(bare.length)
    for (let start = 0; start < bare.length; start++) {
        if (!bare[start] || seen[start]) continue
        const cells = [start]
        seen[start] = 1
        for (let k = 0; k < cells.length; k++) for (const step of around) { const i = cells[k]! + step; if (bare[i] && !seen[i]) { seen[i] = 1; cells.push(i) } }
        if (cells.length < FLARE) continue
        // The pen gives its ink to a flare when it passes nearest to it.
        const mx = cells.reduce((sum, i) => sum + i % width, 0) / cells.length, my = cells.reduce((sum, i) => sum + Math.floor(i / width), 0) / cells.length
        let stroke = 0, at = 0, least = Infinity
        strokes.forEach((points, n) => points.forEach((p, k) => { const d = Math.hypot(p.x - mx, p.y - my) - p.r; if (d < least - 1e-9) { least = d; stroke = n; at = k } }))
        // The shape of a flare goes a little into the stroke, so there is no seam.
        const own = new Set(cells)
        for (let round = 0; round < 2; round++) for (const i of [...own]) for (const step of around) if (grid[i + step]) own.add(i + step)
        let x0 = width, y0 = height, x1 = 0, y1 = 0
        for (const i of own) { const cx = i % width, cy = Math.floor(i / width); x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy) }
        const [level] = contourPaths((x, y) => (own.has(Math.round(y) * width + Math.round(x)) ? 1 : 0), { x: [x0 - 1, x1 + 1], y: [y0 - 1, y1 + 1], levels: [0.5], resolution: [x1 - x0 + 2, y1 - y0 + 2] })
        for (const points of level!.paths) if (points.length > 3) out.push({ stroke, at, points: points.slice(0, -1).map(([x, y]) => [skeleton.x + x * cell, skeleton.y + y * cell]) })
    }
    return out
}

/** The strokes of walks over the lines of skeletons of one shape, with the width of the shape at each point. */
export function inkOf(parts: readonly { skeleton: Skeleton; walk: readonly (readonly number[])[] }[]): PenWay {
    const { skeleton } = parts[0]!, { x, y, cell } = skeleton, segments = segmentsOf(skeleton)
    const made = parts.flatMap((part) => part.walk.map((stroke) => centered(part.skeleton, smoothed(trail(part.skeleton, stroke)), segments)))
    return {
        strokes: made.map((stroke) => stroke.map((p) => [x + p.x * cell, y + p.y * cell, p.r * cell] as const)),
        flares: flaresOf(skeleton, made),
    }
}
