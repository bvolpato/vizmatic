/** Glass that breaks into pieces of itself, and comes back. */
import { definePart, numbers, type ShaderPart } from '../stage'
import { glassOf, PIECE_KEYS, SHARDS, times, turnOf, type GlassOptions, type GlassPiece, type Quat } from './glass'
import { rnd } from './grains'
import { isVec, known, placesOf, within, type Vec3 } from './options'

export interface SplintersOptions extends Omit<GlassOptions, 'at'> {
    /** The piece of glass that breaks, as in glass. Before it breaks and after it is back, it is that piece. A function gets the time: its pieces go on as it moves and turns at the blow. Defaults to the middle. */
    of?: Vec3 | GlassPiece | ((time: number) => Vec3 | GlassPiece)
    /** When it breaks, in seconds of the film. */
    at: number
    /** How long its cracks are seen before. Defaults to 0.3. */
    crack?: number
    /** When the pieces come back, and are whole again after `backSeconds`. Defaults to never. */
    back?: number
    /** Defaults to 1.4. */
    backSeconds?: number
    /** How many pieces there are, from 4 to 160. Defaults to 70. */
    many?: number
    /** Where the blow comes from. It is at the nearest place of the piece. Defaults to its middle. */
    from?: Vec3
    /** How fast the pieces fly, in units of the scene in a second. Defaults to twice the size of the piece. */
    power?: number
    /** How fast they fall. Defaults to 1.2 units in a second, each second, or to more where the piece falls faster. */
    gravity?: number
    /** How fast they turn, in turns in a second. Defaults to 0.6. */
    spin?: number
    /** Where a floor stops them. Defaults to none. */
    floor?: number
    /** How long they are seen, when they do not come back. Defaults to 3. */
    life?: number
    /** Another break. */
    seed?: number
}

const KEYS: readonly (keyof SplintersOptions)[] = ['of', 'at', 'crack', 'back', 'backSeconds', 'many', 'from', 'power', 'gravity', 'spin', 'floor', 'life', 'seed', 'shape', 'size', 'color', 'words', 'glow', 'caustics', 'dust', 'density', 'name']
/** The planes of a piece. */
const PLANES = 16
const said = (value: unknown): string => (typeof value === 'number' ? String(value) : JSON.stringify(value)?.slice(0, 80) ?? String(value))
const plus = (a: Vec3, b: Vec3, by = 1): Vec3 => [a[0] + by * b[0], a[1] + by * b[1], a[2] + by * b[2]], minus = (a: Vec3, b: Vec3): Vec3 => plus(a, b, -1), len = (v: Vec3): number => Math.max(Math.hypot(...v), 1e-6)
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const back_ = ([x, y, z, w]: Quat): Quat => [-x, -y, -z, w]
const about = (n: Vec3, angle: number): Quat => { const l = Math.max(Math.hypot(...n), 1e-9), s = Math.sin(angle / 2) / l; return [s * n[0], s * n[1], s * n[2], Math.cos(angle / 2)] }
/** A turn between two of them. */
const between = (a: Quat, b: Quat, u: number): Quat => { const by = a.reduce((sum, v, k) => sum + v * b[k]!, 0) < 0 ? -u : u, q = a.map((v, k) => v * (1 - u) + b[k]! * by), l = Math.hypot(...q); return q.map((v) => v / l) as unknown as Quat }
/** The nearest place on the piece, in it. */
const onPiece = (ring: boolean, half: Vec3, p: Vec3): Vec3 => {
    const inside = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v))
    if (!ring) return p.map((v, k) => inside(v, -half[k]!, half[k]!)) as unknown as Vec3
    const r = Math.hypot(p[0], p[1]), to = inside(r, half[1], half[0]), [x, y] = r > 1e-9 ? [p[0] / r, p[1] / r] : [1, 0]
    return [to * x, to * y, inside(p[2], -half[2], half[2])]
}
const ease = (u: number): number => { const c = Math.min(1, Math.max(0, u)); return c * c * (3 - 2 * c) }
const turned = ([x, y, z, w]: Quat, v: Vec3): Vec3 => {
    const t = [y * v[2] - z * v[1] + w * v[0], z * v[0] - x * v[2] + w * v[1], x * v[1] - y * v[0] + w * v[2]]
    return [v[0] + 2 * (y * t[2]! - z * t[1]!), v[1] + 2 * (z * t[0]! - x * t[2]!), v[2] + 2 * (x * t[1]! - y * t[0]!)]
}

/**
 * The cells of a break: each is the part of the piece that is nearest to its own point, so that all of them are the piece. Their points are on rings around the
 * blow that grow by a factor, so there are many small ones at the blow, and long ones that point away from it.
 */
export function cellsOf(ring: boolean, half: Vec3, blow: Vec3, many: number, seed: number): { point: Vec3; planes: number[][]; middle: Vec3; reach: number }[] {
    const thin = ring ? 1 : half.indexOf(Math.min(...half)), [k1, k2] = [0, 1, 2].filter((k) => k !== thin) as [number, number], mid = (half[0] + half[1]) / 2, U = ring ? Math.PI * mid : half[k1]!, V = ring ? half[2] : half[k2]!, deep = ring ? (half[0] - half[1]) / 2 : half[thin]!
    const u0 = ring ? Math.atan2(blow[1], blow[0]) * mid : Math.min(U, Math.max(-U, blow[k1]!)), v0 = Math.min(V, Math.max(-V, ring ? blow[2] : blow[k2]!)), first = 0.07 * Math.sqrt(U * V)
    /** A place on the piece that is laid flat, as a place in it. */
    const place = (u: number, v: number, d: number): Vec3 => { if (ring) return [(mid + d) * Math.cos(u / mid), (mid + d) * Math.sin(u / mid), v]; const p = [0, 0, 0]; p[k1] = u; p[k2] = v; p[thin] = d; return p as unknown as Vec3 }
    let points: Vec3[] = []
    for (let around = 4; around < 90 && points.length < many; around++) {
        points = [place(u0, v0, 0)]
        for (let r = first, n = 0; r < 2.4 * Math.max(U, V); r *= 1.8) for (let a = 0; a < around; a++, n++) {
            const angle = 2 * Math.PI * (a + 0.75 * rnd(seed, n, 1) + 0.37 * Math.round(Math.log(r / first) / Math.log(1.8))) / around, far = r * (0.72 + 0.6 * rnd(seed, n, 2)), u = far * Math.cos(angle), v = v0 + far * Math.sin(angle)
            if (Math.abs(v) < 0.97 * V && (ring ? Math.abs(u) < U : Math.abs(u0 + u) < 0.97 * U)) points.push(place(u0 + u, v, (rnd(seed, n, 3) - 0.5) * (deep < 0.35 * Math.min(U, V) ? 0.5 : 1.8) * deep))
        }
    }
    // As many as asked: some all over the rings, or more in between them.
    for (let n = 0; points.length < many; n++) points.push(place(0.97 * U * (2 * rnd(seed, n, 4) - 1), 0.97 * V * (2 * rnd(seed, n, 5) - 1), deep * (rnd(seed, n, 6) - 0.5)))
    const list = points.filter((_, i) => i === 0 || Math.floor((i - 1) * (many - 1) / (points.length - 1)) < Math.floor(i * (many - 1) / (points.length - 1))), far = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), nearest = (p: Vec3) => list.reduce((b, q, i) => (far(q, p) < far(list[b]!, p) ? i : b), 0)
    // Places in the piece, and near each point: of which cell each one is.
    const samples: { p: Vec3; of: number }[] = [], put = (u: number, v: number, d: number) => { if (Math.abs(v) <= V && Math.abs(d) <= deep && (ring || Math.abs(u) <= U)) { const p = place(u, v, d); samples.push({ p, of: nearest(p) }) } }
    for (let n = 0; n < 25 * list.length; n++) put(U * (2 * rnd(7, n, 1) - 1), V * (2 * rnd(7, n, 2) - 1), deep * (2 * rnd(7, n, 3) - 1))
    list.forEach((p, i) => {
        const gap = list.reduce((m, q, k) => (k === i ? m : Math.min(m, far(p, q))), 1e9), u = ring ? Math.atan2(p[1], p[0]) * mid : p[k1]!, v = ring ? p[2] : p[k2]!
        for (let n = 0; n < 30; n++) put(u + 1.3 * gap * (2 * rnd(8, 30 * i + n, 1) - 1), v + 1.3 * gap * (2 * rnd(8, 30 * i + n, 2) - 1), deep * (2 * rnd(8, 30 * i + n, 3) - 1))
    })
    return list.map((p, i) => {
        const mine = samples.filter(({ of }) => of === i).map((one) => one.p), middle = mine.length > 0 ? [0, 1, 2].map((k) => mine.reduce((sum, q) => sum + q[k]!, 0) / mine.length) as unknown as Vec3 : p
        // The planes that keep out the places of the other cells, the one that keeps out the most first.
        const planes: number[][] = []
        let out = samples.filter(({ of }) => of !== i)
        while (planes.length < PLANES && out.length > 0) {
            const count = new Map<number, number>()
            for (const { of } of out) count.set(of, (count.get(of) ?? 0) + 1)
            const q = list[[...count].reduce((a, b) => (b[1] > a[1] ? b : a))[0]]!, l = far(p, q), n = [0, 1, 2].map((k) => (q[k]! - p[k]!) / l), w = n.reduce((sum, v, k) => sum + v * (p[k]! + q[k]!) / 2, 0)
            planes.push([...n, w])
            out = out.filter((one) => n[0]! * one.p[0] + n[1]! * one.p[1] + n[2]! * one.p[2] < w)
        }
        return { point: p, planes, middle, reach: 1.12 * mine.reduce((m, q) => Math.max(m, far(middle, q)), 0) + 0.05 * deep }
    })
}

/**
 * Glass that breaks into pieces of itself: `splinters({ of: { at: [0, 0, 0.5], size: [0.8, 0.1, 0.5], color: '#4fd6e0' }, at: 3.2, back: 6 })`. Before it breaks and after it is back,
 * it is that piece of `glass`, so it stands in its place in the list of parts.
 */
export function splinters(options: SplintersOptions): ShaderPart {
    known('splinters', options, KEYS)
    const num = (key: 'at' | 'crack' | 'back' | 'backSeconds' | 'many' | 'power' | 'gravity' | 'spin' | 'floor' | 'life' | 'seed', or: number | undefined, low: number, high: number): number => within('splinters', key, options[key] ?? or, low, high)
    const at = num('at', undefined, 0, 1e5), crack = num('crack', 0.3, 0, 60), back = options.back === undefined ? Infinity : num('back', undefined, at + 0.05, 1e5), coming = num('backSeconds', 1.4, 0.05, 60), many = Math.round(num('many', 70, 4, SHARDS)), spin = num('spin', 0.6, 0, 60), life = num('life', 3, 0.1, 1e4), seed = num('seed', 1, -1e6, 1e6), floor = options.floor === undefined ? -Infinity : num('floor', undefined, -1e5, 1e5)
    const { write, radiusOf, tables, uniforms, textures, glsl, ring } = glassOf('splinters', options, SHARDS + 1), given = options.of ?? ([0, 0, 0.5] as Vec3), { from } = options
    if (from !== undefined && !isVec(from)) throw new Error(`splinters: from is ${said(from)}. Give a point [x, y, z]`)
    const pieceAt = (time: number): GlassPiece => {
        const value: unknown = typeof given === 'function' ? given(time) : given
        if (!isVec(value) && !(value && typeof value === 'object' && isVec((value as GlassPiece).at))) throw new Error(`splinters: of ${typeof given === 'function' ? `at ${time.toFixed(2)} s ` : ''}is ${said(value)}. Give one point [x, y, z], or one piece { at: [0, 0, 0.5], size: [0.8, 0.1, 0.5] }`)
        return placesOf<GlassPiece>('splinters', value, PIECE_KEYS, time, 'the piece')[0]!
    }
    // It breaks as it is at the time of the blow.
    const first = pieceAt(at)
    if (first.scale === 0) throw new Error(`splinters: scale of the piece is 0 at the blow, at ${at.toFixed(2)} s, so there is nothing that breaks. Give a scale over 0 at that time`)
    const half = write(first, SHARDS), q0 = turnOf(first), c0 = first.at as Vec3, source = from ?? c0, local = onPiece(ring, half, turned(back_(q0), minus(source, c0))), blow = plus(c0, turned(q0, local)), all = cellsOf(ring, half, local, many, seed), large = radiusOf(half), power = num('power', 2 * large, 0, 1e5), thick = ring ? half[0] - half[1] : 2 * Math.min(...half), usual = all.map(({ reach }) => reach).sort((a, b) => a - b)[all.length >> 1]!
    const wide = PLANES + 2, data = new Float32Array(wide * (SHARDS + 1) * 4), put = (row: number, k: number, ...v: number[]): void => data.set(v, (row * wide + k) * 4)
    all.forEach(({ point, planes, middle, reach }, i) => { planes.forEach((plane, k) => put(i, k, ...plane)); put(i, PLANES, ...middle, reach); put(i, PLANES + 1, ...point) })
    put(SHARDS, PLANES, 0, 0, 0, 2 * large)
    put(SHARDS, PLANES + 1, ...local, all.length)
    const cuts = numbers(data, { size: [wide, SHARDS + 1], channels: 4, smooth: false }), start = at - crack, end = back + coming
    /** How wide the gaps are: they open in the last tenth of a second before the blow. */
    const gapsAt = (time: number): number => ease((time - at) / Math.min(0.1, Math.max(crack, 1e-6)) + 1)
    /** The short side of a piece, as it stands before it breaks. */
    const flat: Vec3[] = all.map(({ middle }) => { if (ring) { const l = Math.hypot(middle[0], middle[1]); return turned(q0, [middle[0] / l, middle[1] / l, 0]) } const n = [0, 0, 0]; n[half.indexOf(Math.min(...half))] = 1; return turned(q0, n as unknown as Vec3) })
    // How fast the piece moves and turns a moment before the blow. At the blow, it can be at another place. A floor that it falls on throws it back a little.
    const step = 1 / 240, [p0, p1, p2] = at > 3 * step && typeof given === 'function' ? [pieceAt(at - 3 * step), pieceAt(at - 2 * step), pieceAt(at - step)] : [first, first, first], lands = c0[2] - [0, 1, 2].reduce((sum, k) => sum + Math.abs(turned(q0, [0, 1, 2].map((n) => (n === k ? (ring && k === 1 ? half[0] : half[k]!) : 0)) as unknown as Vec3)[2]), 0) < floor + 0.1 * large, speed = minus(p2.at as Vec3, p1.at as Vec3).map((v, k) => (k === 2 && v < 0 && lands ? -0.3 : 1) * v / step) as unknown as Vec3, swing = times(turnOf(p2), back_(turnOf(p1))), sine = Math.hypot(swing[0], swing[1], swing[2]), rate = sine < 1e-9 ? 0 : 2 * Math.atan2(sine, Math.abs(swing[3])) / step, round: Vec3 = sine < 1e-9 ? [0, 0, 1] : [0, 1, 2].map((k) => swing[k]! * Math.sign(swing[3] || 1) / sine) as unknown as Vec3
    // Pieces of what falls fast fall as it did, and they do not stay in the air.
    const [z0, z1, z2] = [p0, p1, p2].map((one) => one.at[2]) as [number, number, number], gravity = num('gravity', Math.min(1e4, Math.max(1.2, (2 * z1 - z0 - z2) / step ** 2, lands ? (z1 - z2) / step : 0)), 0, 1e4)
    /** Where a piece is at a time from the start of the gaps to the end, and how it has turned. `one` is the whole, then. */
    const flight = (i: number, one: GlassPiece, whole: Quat, time: number): { middle: Vec3; turn: Quat } => {
        const { middle, reach } = all[i]!, out = turned(q0, middle), home = plus(c0, out)
        // Their time slows down before they come back.
        const stop = Math.min(0.35, (back - at) / 2), x = back === Infinity ? 0 : Math.min(1, Math.max(0, (time - back + stop) / stop)), s = Math.max(0, x > 0 ? back - at - stop + stop * (x - 0.5 * x * x) : time - at)
        // Away from where the blow comes from, the faster the nearer it is to the place where it hits.
        const far = minus(home, source), light = Math.min(2.2, Math.max(0.6, (usual / reach) ** 0.5)), v = power * light * (0.35 + 0.8 * rnd(seed, i, 11)) * Math.exp(-0.6 * len(minus(home, blow)) / large), way = plus(plus(speed, cross(round, out), rate), far.map((d, k) => d / len(far) + 0.9 * (rnd(seed, i, 12 + k) - 0.5)) as unknown as Vec3, v)
        // The floor stops it at its lower height, or at the one at which it was.
        const low = Math.min(0, floor + Math.min(0.5 * thick, 0.55 * reach) - home[2]), u = way[2], hit = floor === -Infinity ? Infinity : gravity > 0 ? (u + Math.sqrt(u * u - 2 * gravity * low)) / gravity : u < 0 ? low / u : Infinity, flown = s < hit ? s : hit + 0.25 * (1 - Math.exp(-4 * (s - hit))), z = s < hit ? u * s - 0.5 * gravity * s * s : low
        // A small one turns faster.
        const axis = [0, 1, 2].map((k) => rnd(seed, i, 20 + k) - 0.5) as unknown as Vec3, turns = 2 * Math.PI * spin * (0.3 + 1.4 * rnd(seed, i, 15)) * light * light * Math.min(s, hit), swung = rate * Math.min(s, hit), away = time < at ? 0 : time > back ? 1 - ease((time - back - 0.25 * coming * rnd(seed, i, 16)) / (0.75 * coming)) : 1
        // On the floor it lies down on its wide side.
        const n = turned(times(about(axis, turns), about(round, swung)), flat[i]!), up = n[2] < 0 ? -1 : 1, lie = s < hit ? 0 : ease((s - hit) / 0.3) * Math.acos(Math.min(1, Math.abs(n[2])))
        // With no flight left, it is in its place in the whole, with a gap around it.
        const base = between(whole, q0, away), there = plus(one.at as Vec3, turned(whole, middle)), off = turned(base, minus(middle, local)), gap = 0.007 * large * gapsAt(time) * (time < at ? 1 : away) / len(off)
        return { middle: plus(plus(there, minus(plus(home, [way[0] * flown, way[1] * flown, z]), there), away), off, gap), turn: times(times(about([n[1] * up, -n[0] * up, 0], lie * away), times(about(axis, turns * away), about(round, swung * away))), base) }
    }
    let last: { time: number; made: ReturnType<typeof tables> } | null = null
    const now = (time: number) => {
        if (last?.time === time) return last
        const one = pieceAt(time), show = one.show ?? 1, gone = back === Infinity ? 1 - ease((time - at - 0.6 * life) / (0.4 * life)) : 1
        // The box around the whole and all of its pieces.
        const radius = radiusOf(half), low = (one.at as Vec3).map((v) => v - radius), high = (one.at as Vec3).map((v) => v + radius)
        // It is whole before and after. Its cracks run before the blow, and they close when it is back. In the last tenth of a second before the blow, the cracks widen to gaps.
        const gaps = gapsAt(time)
        if (gaps <= 0 || time >= end) {
            write(one, SHARDS)
            return last = { time, made: tables(0, low, high, radius, [time < at ? ease((time - start) / Math.max(crack - 0.1, 0.5 * crack, 1e-6)) : 1 - ease((time - end) / 0.5), show, 0]) }
        }
        // The light of the whole on what is near fades while it is in pieces. In the end the pieces go over into the whole.
        const over = time < at ? 1 - gaps : ease((time - end) / 0.15 + 1)
        write({ ...one, show: show * Math.max(1 - ease((time - at) / 0.5), ease((time - back - 0.6 * coming) / (0.4 * coming))) }, SHARDS)
        const whole = turnOf(one)
        all.forEach((cell, i) => {
            const { middle, turn } = flight(i, one, whole, time)
            middle.forEach((v, k) => { low[k] = Math.min(low[k]!, v - cell.reach); high[k] = Math.max(high[k]!, v + cell.reach) })
            write({ ...one, show: show * gone * (1 - over) }, i, minus(middle, turned(turn, cell.middle)), turn, [...middle, 0.8 * cell.reach])
        })
        return last = { time, made: tables(all.length, low, high, radius, [1, show * over, time < at ? gaps : 1 - over]) }
    }
    return definePart({
        name: options.name ?? 'splinters', kind: 'air', uniforms, textures: { ...textures, piece: (time) => now(time).made.piece, core_: (time) => now(time).made.core_, cuts }, glsl: glsl(true, true),
    })
}
