/** Glass that breaks into pieces of itself, and comes back. */
import { definePart, numbers, type ShaderPart } from '../stage'
import { glassOf, PIECE_KEYS, SHARDS, times, turnOf, type GlassOptions, type GlassPiece, type Quat } from './glass'
import { rnd } from './grains'
import { known, placesOf, within, type Vec3 } from './options'

export interface SplintersOptions extends Omit<GlassOptions, 'at'> {
    /** The piece of glass that breaks, as in glass. Before it breaks and after it is back, it is that piece. A function gets the time. Defaults to the middle. */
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
    /** Where the blow is. Defaults to the middle of the piece. */
    from?: Vec3
    /** How fast the pieces fly, in units of the scene in a second. Defaults to twice the size of the piece. */
    power?: number
    /** How fast they fall. Defaults to 1.2 units in a second, each second. */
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
    const list = points.slice(0, SHARDS), far = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), nearest = (p: Vec3) => list.reduce((b, q, i) => (far(q, p) < far(list[b]!, p) ? i : b), 0)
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
    const at = num('at', undefined, 0, 1e5), crack = num('crack', 0.3, 0, 60), back = options.back === undefined ? Infinity : num('back', undefined, at + 0.05, 1e5), coming = num('backSeconds', 1.4, 0.05, 60), many = num('many', 70, 4, SHARDS), gravity = num('gravity', 1.2, 0, 1e4), spin = num('spin', 0.6, 0, 60), life = num('life', 3, 0.1, 1e4), seed = num('seed', 1, -1e6, 1e6), floor = options.floor === undefined ? -Infinity : num('floor', undefined, -1e5, 1e5)
    const { write, radiusOf, tables, uniforms, textures, glsl, ring } = glassOf('splinters', options, SHARDS + 1), given = options.of ?? ([0, 0, 0.5] as Vec3), from = options.from
    const pieceAt = (time: number): GlassPiece => placesOf<GlassPiece>('splinters', typeof given === 'function' ? given(time) : given, PIECE_KEYS, time)[0]!
    // It breaks as it is at the time of the blow.
    const first = pieceAt(at), half = write(first, SHARDS), q0 = turnOf(first), blow = from ?? first.at as Vec3, local = turned([-q0[0], -q0[1], -q0[2], q0[3]], [0, 1, 2].map((k) => blow[k]! - (first.at as Vec3)[k]!) as unknown as Vec3), all = cellsOf(ring, half, local, many, seed), large = radiusOf(half), power = num('power', 2 * large, 0, 1e5), thick = ring ? half[0] - half[1] : 2 * Math.min(...half), usual = all.map(({ reach }) => reach).sort((a, b) => a - b)[all.length >> 1]!
    const wide = PLANES + 2, data = new Float32Array(wide * (SHARDS + 1) * 4), put = (row: number, k: number, ...v: number[]): void => data.set(v, (row * wide + k) * 4)
    all.forEach(({ point, planes, middle, reach }, i) => { planes.forEach((plane, k) => put(i, k, ...plane)); put(i, PLANES, ...middle, reach); put(i, PLANES + 1, ...point) })
    put(SHARDS, PLANES, 0, 0, 0, 2 * large)
    put(SHARDS, PLANES + 1, ...local, all.length)
    const cuts = numbers(data, { size: [wide, SHARDS + 1], channels: 4, smooth: false }), start = at - crack, end = back + coming
    /** The short side of a piece, as it stands before it breaks. */
    const flat: Vec3[] = all.map(({ middle }) => { if (ring) { const l = Math.hypot(middle[0], middle[1]); return turned(q0, [middle[0] / l, middle[1] / l, 0]) } const n = [0, 0, 0]; n[half.indexOf(Math.min(...half))] = 1; return turned(q0, n as unknown as Vec3) })
    const about = (n: Vec3, angle: number): Quat => { const l = Math.max(Math.hypot(...n), 1e-9), s = Math.sin(angle / 2) / l; return [s * n[0], s * n[1], s * n[2], Math.cos(angle / 2)] }
    /** How far a piece is from its place, and how it has turned. */
    const flight = (i: number, home: Vec3, time: number): { move: Vec3; turn: Quat; home: number } => {
        // Their time slows down before they come back.
        const stop = Math.min(0.35, (back - at) / 2), x = back === Infinity ? 0 : Math.min(1, Math.max(0, (time - back + stop) / stop)), s = Math.max(0, x > 0 ? back - at - stop + stop * (x - 0.5 * x * x) : time - at)
        const away = [0, 1, 2].map((k) => home[k]! - blow[k]!) as unknown as Vec3, l = Math.max(Math.hypot(...away), 1e-6), reach = all[i]!.reach, light = Math.min(2.2, Math.max(0.6, (usual / reach) ** 0.5)), v = power * light * (0.35 + 0.8 * rnd(seed, i, 11)) * Math.exp(-0.6 * l / large), way = [0, 1, 2].map((k) => away[k]! / l + 0.9 * (rnd(seed, i, 12 + k) - 0.5))
        // A small one turns faster.
        const low = floor + Math.min(0.5 * thick, 0.55 * reach) - home[2]!, u = v * way[2]!, hit = gravity > 0 && low < 0 ? (u + Math.sqrt(Math.max(u * u - 2 * gravity * low, 0))) / gravity : Infinity, flown = s < hit ? s : hit + 0.25 * (1 - Math.exp(-4 * (s - hit))), z = s < hit ? u * s - 0.5 * gravity * s * s : low
        const axis = [0, 1, 2].map((k) => rnd(seed, i, 20 + k) - 0.5) as unknown as Vec3, turns = 2 * Math.PI * spin * (0.3 + 1.4 * rnd(seed, i, 15)) * light * light * Math.min(s, hit), home_ = time > back ? 1 - ease((time - back - 0.25 * coming * rnd(seed, i, 16)) / (0.75 * coming)) : 1
        // On the floor it lies down on its wide side.
        const n = turned(about(axis, turns), flat[i]!), up = n[2] < 0 ? -1 : 1, lie = s < hit ? 0 : ease((s - hit) / 0.3) * Math.acos(Math.min(1, Math.abs(n[2])))
        const gap = 0.007 * large * Math.min(1, ease((time - at) / Math.min(0.1, Math.max(crack, 1e-6)) + 1)) * home_ / l
        return { move: [v * way[0]! * flown * home_ + away[0] * gap, v * way[1]! * flown * home_ + away[1] * gap, z * home_ + away[2] * gap], turn: times(about([n[1] * up, -n[0] * up, 0], lie * home_), about(axis, turns * home_)), home: home_ }
    }
    let last: { time: number; made: ReturnType<typeof tables> } | null = null
    const now = (time: number) => {
        if (last?.time === time) return last
        const one = pieceAt(time), show = one.show ?? 1, gone = back === Infinity ? 1 - ease((time - at - 0.6 * life) / (0.4 * life)) : 1
        // The box around the whole and all of its pieces.
        const radius = radiusOf(half), low = (one.at as Vec3).map((v) => v - radius), high = (one.at as Vec3).map((v) => v + radius)
        // It is whole before and after. Its cracks run before the blow, and they close when it is back. In the last tenth of a second before the blow, the cracks widen to gaps.
        const gaps = ease((time - at) / Math.min(0.1, Math.max(crack, 1e-6)) + 1)
        if (gaps <= 0 || time >= end) {
            write(one, SHARDS)
            return last = { time, made: tables(0, low, high, radius, [time < at ? ease((time - start) / Math.max(crack - 0.1, 0.5 * crack, 1e-6)) : 1 - ease((time - end) / 0.5), show, 0]) }
        }
        // The light of the whole on what is near fades while it is in pieces. In the end the pieces go over into the whole.
        const over = time < at ? 1 - gaps : ease((time - end) / 0.15 + 1)
        write({ ...one, show: show * Math.max(1 - ease((time - at) / 0.5), ease((time - back - 0.6 * coming) / (0.4 * coming))) }, SHARDS)
        all.forEach((cell, i) => {
            const out = turned(q0, cell.middle), { move, turn, home: home_ } = flight(i, [0, 1, 2].map((k) => (first.at as Vec3)[k]! + out[k]!) as unknown as Vec3, time), home = [0, 1, 2].map((k) => (first.at as Vec3)[k]! * home_ + (one.at as Vec3)[k]! * (1 - home_) + out[k]!) as unknown as Vec3, q = times(turn, q0), in_ = turned(q, cell.middle)
            home.forEach((v, k) => { low[k] = Math.min(low[k]!, v + move[k]! - cell.reach); high[k] = Math.max(high[k]!, v + move[k]! + cell.reach) })
            write({ ...one, show: show * gone * (1 - over) }, i, [0, 1, 2].map((k) => home[k]! + move[k]! - in_[k]!) as unknown as Vec3, q, [...home.map((v, k) => v + move[k]!), 0.8 * cell.reach])
        })
        return last = { time, made: tables(all.length, low, high, radius, [1, show * over, time < at ? gaps : 1 - over]) }
    }
    return definePart({
        name: options.name ?? 'splinters', kind: 'air', uniforms, textures: { ...textures, piece: (time) => now(time).made.piece, core_: (time) => now(time).made.core_, cuts }, glsl: glsl(true, true),
    })
}
