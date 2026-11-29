/** Props of places: a tree, a house, a train and a traffic light. Sizes are in meters. */
import { clamp, lerp } from '../../numbers'
import { hash } from '../../noise'
import type { ColorInput } from '../../color'
import { add3, cross3, len3, mix3, unit3 } from '../field'
import { Prop3D, TAU, amount, ball, box, brass, checked, lathe, loft, merge, moved, oneOf, once, painted, part3d, plastic, plate, pose3d, read, rig3d, ringOf, sheet, shown, slab, spun, steel, tile, tube, whole, wood, type Material3D, type Mesh3D, type Moving, type Part3D, type Pose3D, type PropOptions, type Vec3 } from './kit'

type Piece = readonly [Mesh3D, Pose3D]

// ── A tree ──────────────────────────────────────────────────────────────────

export interface TreeOptions extends PropOptions {
    kind?: 'leaf' | 'pine' | 'bare'
    /** How high it is, in meters. Defaults to 5. */
    height?: number
    /** The color of its leaves. */
    color?: ColorInput
    /** How much the wind moves it, from 0 to 1. */
    wind?: Moving<number>
    seed?: number
}
/** A tree with leaves, a pine, or a bare tree of the winter. */
export function tree(options?: TreeOptions): Prop3D {
    const o = checked('tree', options, ['kind', 'height', 'color', 'wind', 'seed']), kind = oneOf('tree', 'kind', o.kind, 'leaf', ['leaf', 'pine', 'bare']), seed = o.seed ?? 1, wind = amount('tree', 'wind', o.wind, 0, 0, 1, 'a number from 0 to 1'), H = o.height ?? 5
    if (!(Number.isFinite(H) && H >= 0.2 && H <= 60)) throw new Error(`prop3d.tree: height is ${shown(H)}. Give a height in meters from 0.2 to 60`)
    // The tree is made five meters high.
    const m = once(`tree ${kind} ${seed}`, () => {
        let n = seed * 1000
        const next = () => hash(n++), wood2: Mesh3D[] = [], tips: { at: Vec3; size: number }[] = []
        if (kind === 'pine') {
            wood2.push(tube([[0, 0, 0], [0.02, 0, 1.5], [0, 0.01, 4.8]], (u) => 0.17 * (1 - 0.92 * u), { sides: 12 }))
            const p: number[] = [], nn: number[] = [], uv: number[] = [], i: number[] = []
            // Branches in rings, each with needles at its two sides.
            for (let ring = 0; ring < 17; ring++) {
                const u = ring / 16, z = lerp(0.75, 4.72, u), long = lerp(1.35, 0.14, Math.pow(u, 0.85)), count = Math.round(lerp(15, 6, u))
                for (let k = 0; k < count; k++) {
                    const a = (k + next() * 0.7) / count * TAU + ring, l = long * (0.8 + 0.35 * next()), drop = lerp(0.42, 0.1, u) * l, c = Math.cos(a), s = Math.sin(a), rows = 11, wide = 0.15 * l + 0.1
                    const spine = (q: number): Vec3 => [c * l * q, s * l * q, z - drop * q * q * 1.2 + 0.13 * l * q * (1 - q)], side: Vec3 = [-s, c, 0]
                    for (let r = 0; r < rows; r++) for (const d of [-1, 1]) {
                        const q0 = 0.06 + r / rows * 0.94, q1 = q0 + 0.16, w = wide * (1 - 0.72 * q0) * (0.75 + 0.5 * next()), a0 = spine(q0), b0 = spine(Math.min(1.04, q1)), tip = add3(add3(spine(Math.min(1.1, q1 + 0.08)), side, d * w), [0, 0, -1], w * 0.55), base = p.length / 3, up = unit3(add3(add3([c * 0.5, s * 0.5, 1.0], side, d * 0.35), [0, 0, 0]))
                        for (const [v, shade] of [[a0, 0.55], [b0, 0.85], [tip, 1.12]] as const) { p.push(...v); nn.push(...up); uv.push(shade * (0.82 + 0.3 * next()), q0) }
                        i.push(base, base + 1, base + 2)
                    }
                }
            }
            return { wood: merge(...wood2), leaves: { p: Float32Array.from(p), n: Float32Array.from(nn), uv: Float32Array.from(uv), i: Uint32Array.from(i), closed: false } as Mesh3D }
        }
        const grow = (from: Vec3, way: Vec3, long: number, r: number, depth: number): void => {
            const points: Vec3[] = [from], pieces = depth === 0 ? 7 : 4
            let d = way, p = from
            for (let k = 0; k < pieces; k++) { d = unit3(add3(d, [next() - 0.5, next() - 0.5, (next() - 0.35) * 0.5 + (depth > 1 ? 0.12 : 0)], 0.32)); p = add3(p, d, long / pieces); points.push(p) }
            const end = r * (depth === 0 ? 0.42 : 0.5)
            // A limb ends thinner than the branch that goes on from it, so that it has no stub.
            wood2.push(tube(points, (u) => lerp(r, end, u) * (depth === 0 ? 1 + 0.6 * Math.exp(-u * 14) : 1) * (1 - 0.55 * clamp((u - 0.8) / 0.2)), { sides: depth === 0 ? 14 : depth === 1 ? 8 : depth === 2 ? 5 : 4, caps: depth === 0 }))
            if (depth >= (kind === 'bare' ? 4 : 3)) { tips.push({ at: p, size: 1 }); return }
            const many = depth === 0 ? 6 : 3
            for (let k = 0; k < many; k++) {
                const along2 = depth === 0 ? lerp(0.5, 1, k / (many - 1)) : lerp(0.45, 1, k / (many - 1)), q = along2 * pieces, j = Math.min(pieces - 1, Math.floor(q)), at = mix3(points[j]!, points[j + 1]!, q - j), turn = k * 2.4 + next() * 0.9, side = unit3(cross3(d, Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), other = cross3(d, side), open = k === many - 1 ? 0.22 : 0.85 + 0.25 * next()
                const out = unit3(add3(add3(d, side, Math.cos(turn) * open), other, Math.sin(turn) * open))
                grow(at, unit3(add3(out, [0, 0, 1], 0.12)), long * (depth === 0 ? 0.52 : 0.62) * (0.8 + 0.4 * next()) * (depth === 0 ? lerp(1.15, 0.85, along2) : 1), lerp(r, end, along2) * (k === many - 1 ? 0.9 : 0.62), depth + 1)
            }
            if (depth >= 1) tips.push({ at: mix3(points[pieces - 1]!, p, 0.5), size: 0.8 })
        }
        grow([0, 0, 0], [0.03, 0.02, 1], 2.5, 0.2, 0)
        if (kind === 'bare') return { wood: merge(...wood2), leaves: null }
        // Leaves around the ends of the branches. Their light is the one of a round crown.
        const p: number[] = [], nn: number[] = [], uv: number[] = [], i: number[] = [], middle: Vec3 = [0, 0, 3.3]
        for (const tip of tips) {
            const count = Math.round(64 * tip.size), R = 0.5 * tip.size
            for (let k = 0; k < count; k++) {
                const v = unit3([next() - 0.5, next() - 0.5, next() - 0.5]), far = R * Math.pow(next(), 0.45), at = add3(tip.at, [v[0] * far, v[1] * far, v[2] * far * 0.85]), face = unit3(add3(v, [next() - 0.5, next() - 0.5, next() - 0.2], 1.1)), s = unit3(cross3(face, [0.3, 0.2, 1])), u = cross3(face, s), size = 0.085 * (0.7 + 0.6 * next()), base = p.length / 3
                const own = unit3(add3(v, unit3([at[0] - middle[0], at[1] - middle[1], at[2] - middle[2]]), 0.9)), deep = clamp(0.45 + 0.4 * len3([at[0], at[1], at[2] - 3.3]) + 0.25 * far / R, 0.4, 1.15) * (0.8 + 0.4 * next()), warm = next()
                const q: readonly (readonly [number, number])[] = [[0, -1], [0.5, -0.1], [0, 1.1], [-0.5, -0.1]]
                for (const [a, b] of q) { p.push(at[0] + (s[0] * a + u[0] * b) * size, at[1] + (s[1] * a + u[1] * b) * size, at[2] + (s[2] * a + u[2] * b) * size); nn.push(...own); uv.push(deep, warm) }
                i.push(base, base + 1, base + 2, base, base + 2, base + 3)
            }
        }
        return { wood: merge(...wood2), leaves: { p: Float32Array.from(p), n: Float32Array.from(nn), uv: Float32Array.from(uv), i: Uint32Array.from(i), closed: false } as Mesh3D }
    })
    const bark: Material3D = { color: kind === 'pine' ? '#6b4a35' : '#6d5743', rough: 0.95, texture: (u, v) => 0.6 + 0.6 * tile(u * 2.2, v * 1.1) }, leaf: Material3D = kind === 'pine' ? { color: o.color ?? '#3f6b4a', rough: 0.9, texture: (u) => u } : { color: o.color ?? '#6f9a42', rough: 0.85, through: 0.4, texture: (u, v) => [u * (0.86 + 0.3 * v), u * (0.95 + 0.1 * v), u * 0.9] }
    const k = H / 5, sway = (t: number, q: number): Vec3 => { const w = wind(t); return [w * 0.02 * Math.sin(t * 1.7 + q + seed), w * (0.028 * Math.sin(t * 1.3 + q * 2) + 0.012 * Math.sin(t * 3.7 + q)), 0] }
    return new Prop3D('tree', [k * 3.2, k * 3.3, H], [rig3d([part3d(m.wood, bark, (t) => pose3d({ turn: sway(t, 0).map((v) => v * 0.4) as unknown as Vec3 })), ...(m.leaves ? [part3d(m.leaves, leaf, (t) => pose3d({ at: [0, 0, 0.8], turn: sway(t, 0.3) }, { at: [0, 0, -0.8] }))] : [])], pose3d({ scale: k }))], o, { top: [0, 0, H] })
}

// ── A house ─────────────────────────────────────────────────────────────────

export interface HouseOptions extends PropOptions {
    /** How bright its windows are, from 0 to 1. */
    glow?: Moving<number>
    /** The color of the light in it. */
    light?: ColorInput
    /** How far its door is open, from 0 to 1. */
    door?: Moving<number>
    /** The color of its walls, of its roof and of its door. */
    color?: ColorInput
    roof?: ColorInput
    doorColor?: ColorInput
}
/** A house of boards with a roof of shingles, windows and a chimney. Its door is at the front. */
export function house(options?: HouseOptions): Prop3D {
    const o = checked('house', options, ['glow', 'light', 'door', 'color', 'roof', 'doorColor']), lights = amount('house', 'glow', o.glow, 0.5, 0, 1, 'a number from 0, dark, to 1'), door = amount('house', 'door', o.door, 0, 0, 1, 'a number from 0, closed, to 1, open'), W = 7, D = 6, H = 3, R = 2.7, F = 0.3, over = 0.4
    const windows: readonly (readonly [x: number, z: number, w: number, h: number])[] = [[-2.15, F + 1.6, 1.1, 1.35], [2.15, F + 1.6, 1.1, 1.35]], gable: readonly [number, number, number, number] = [0, F + H + 0.95, 0.9, 1.0]
    const m = once('house', () => {
        // Boards that lap over each other. The gable gets narrower to the ridge.
        const front: Piece[] = [], step = 0.16
        for (const s of [-1, 1]) for (let z = 0; z < H + R - 0.05; z += step) {
            const half = z < H ? W / 2 : W / 2 * (1 - (z + step * 0.5 - H) / R)
            if (half > 0.06) front.push(moved(box(half * 2, 0.02, step + 0.015, 0.003), [0, s * (D / 2 + 0.004), F + z + step / 2], [s * -0.07, 0, 0]))
        }
        for (const s of [-1, 1]) for (let z = 0; z < H - 0.02; z += step) front.push(moved(box(0.02, D, step + 0.015, 0.003), [s * (W / 2 + 0.004), 0, F + z + step / 2], [0, s * 0.07, 0]))
        const core = merge(moved(box(W - 0.02, D - 0.02, H), [0, 0, F + H / 2]), [merge(plateOf([[-W / 2 + 0.01, 0], [W / 2 - 0.01, 0], [0, R - 0.01]], D - 0.02)), pose3d({ at: [0, (D - 0.02) / 2, F + H], turn: [Math.PI / 2, 0, 0] })])
        // Shingles in rows, each one a little different.
        const slope = Math.hypot(W / 2, R), lean = Math.atan2(R, W / 2), long = slope + 0.5, rows = 19, lists: Piece[][] = [[], [], []]
        for (const s of [-1, 1]) for (let r = 0; r < rows; r++) {
            const each = long / rows, at = long - (r + 0.5) * each
            for (let y = -D / 2 - over, k = 0; y < D / 2 + over; k++) { const w = 0.2 + 0.16 * hash(r * 31 + k * 7 + s * 5), width = Math.min(w, D / 2 + over - y), c = Math.floor(hash(r * 17 + k * 3 + s) * 3); if (width > 0.03) lists[c]!.push([box(each * 1.35, width - 0.012, 0.028), pose3d({ at: [0, 0, F + H + R + 0.07], turn: [0, s > 0 ? lean : -lean, 0] }, { at: [s * (at - 0.02), y + width / 2, 0.012 * hash(r + k * 5)], turn: [0, s > 0 ? 0.055 : -0.055, 0] })]); y += w }
        }
        const boards = merge(...[-1, 1].map((s) => [box(long, D + 2 * over - 0.06, 0.05), pose3d({ at: [0, 0, F + H + R + 0.02], turn: [0, s > 0 ? lean : -lean, 0] }, { at: [s * long / 2, 0, 0] })] as const)), ridge = merge(moved(box(0.22, D + 2 * over, 0.04, 0.012), [0, 0, F + H + R + 0.1]))
        const trim = merge(...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => moved(box(0.16, 0.16, H, 0.01), [sx * (W / 2 - 0.02), sy * (D / 2 - 0.02), F + H / 2]))), ...[-1, 1].flatMap((sy) => [-1, 1].map((s) => [box(long - 0.02, 0.05, 0.2, 0.01), pose3d({ at: [0, sy * (D / 2 + over - 0.04), F + H + R - 0.02], turn: [0, s > 0 ? lean : -lean, 0] }, { at: [s * long / 2, 0, -0.06] })] as const)), moved(box(W + 0.12, D + 0.12, 0.12, 0.01), [0, 0, F - 0.02]))
        const glassOf = ([x, z, w, h]: readonly [number, number, number, number]): Piece => moved(box(w, 0.02, h), [x, -D / 2 - 0.02, z]), frameOf = ([x, z, w, h]: readonly [number, number, number, number]): Piece[] => [moved(box(w + 0.24, 0.07, 0.12, 0.01), [x, -D / 2 - 0.045, z + h / 2 + 0.06]), moved(box(w + 0.32, 0.13, 0.08, 0.01), [x, -D / 2 - 0.07, z - h / 2 - 0.04]), ...[-1, 1].map((s) => moved(box(0.11, 0.06, h, 0.008), [x + s * (w / 2 + 0.055), -D / 2 - 0.04, z])), moved(box(0.04, 0.045, h), [x, -D / 2 - 0.035, z]), moved(box(w, 0.05, 0.05), [x, -D / 2 - 0.035, z])]
        const shutters = merge(...windows.flatMap(([x, z, w, h]) => [-1, 1].flatMap((s) => { const cx = x + s * (w / 2 + 0.33); return [moved(box(0.4, 0.04, h + 0.1, 0.008), [cx, -D / 2 - 0.03, z]), ...Array.from({ length: 11 }, (_, k) => moved(box(0.3, 0.03, 0.07, 0.004), [cx, -D / 2 - 0.055, z - h / 2 + 0.1 + k * (h - 0.16) / 10], [0.5, 0, 0]))] })))
        const doorFrame = merge(moved(box(0.14, 0.1, 2.15, 0.01), [-0.58, -D / 2 - 0.05, F + 1.07]), moved(box(0.14, 0.1, 2.15, 0.01), [0.58, -D / 2 - 0.05, F + 1.07]), moved(box(1.4, 0.12, 0.16, 0.01), [0, -D / 2 - 0.06, F + 2.2])), steps = merge(...[0, 1].map((k) => moved(slab(1.9 - k * 0.2, 0.75 - k * 0.32, F / 2, 0.02, 0.012), [0, -D / 2 - 0.36 + k * 0.16, k * F / 2])))
        const leaf = merge(moved(box(1.0, 0.05, 2.05, 0.006), [0.5, 0, 1.03]), ...[0.45, 1.35].flatMap((z, k) => [0.27, 0.73].map((x) => moved(box(0.34, 0.02, k ? 0.95 : 0.6, 0.012), [x, -0.025, z + (k ? 0.1 : 0)])))), knob = merge([ball(0.035, { sides: 18, rings: 10 }), pose3d({ at: [0.9, -0.07, 1.0] })])
        const brick = merge(...Array.from({ length: 13 }, (_, r) => Array.from({ length: 3 }, (_, k) => [-1, 1].map((s) => moved(box(0.22, 0.3, 0.085, 0.006), [1.75 + (k - 1) * 0.228, 1.2 + s * 0.16 + (r % 2 ? 0.004 : 0), F + H + 0.95 + r * 0.095]))).flat()).flat()), cap = merge(moved(box(0.84, 0.78, 0.08, 0.012), [1.75, 1.2, F + H + 0.95 + 13 * 0.095])), pot = merge(moved(spun([[0.1, 0], [0.12, 0.02], [0.1, 0.26], [0.12, 0.28], [0.08, 0.28], [0.08, 0.2]], 0.01, 24), [1.75, 1.2, F + H + 1.0 + 13 * 0.095]))
        return { boards: merge(...front), core, tiles: lists.map((list) => merge(...list)), under: boards, ridge, trim, glass: merge(...windows.map(glassOf), glassOf(gable)), frames: merge(...[...windows, gable].flatMap(frameOf)), shutters, doorFrame, steps, leaf, knob, brick, cap, pot, hall: merge(moved(box(0.98, 0.02, 2.05), [0, -D / 2 - 0.012, F + 1.03])), base: merge(moved(box(W + 0.02, D + 0.02, F), [0, 0, F / 2])) }
    })
    const wall: Material3D = { color: o.color ?? '#d9d3c4', rough: 0.75, texture: (u, v) => 0.94 + 0.08 * tile(u * 1.1, v * 0.7) }, white: Material3D = { color: '#f1eee6', rough: 0.6 }, roof = ['', '', ''].map((_, k): Material3D => ({ color: o.roof ?? '#6b5d5a', rough: 0.9, texture: (u, v) => [0.86, 1, 1.14][k]! * (0.9 + 0.2 * tile(u, v + k * 0.3)) })), accent = o.doorColor ?? '#9c3f34'
    return new Prop3D('house', [W + 2 * over + 0.05, D + 2 * over + 0.33, F + H + R + 0.14], [
        part3d(m.base, { color: '#8b857c', rough: 0.95, texture: (u, v) => 0.8 + 0.3 * tile(u * 3, v) }), part3d(m.core, wall), part3d(m.boards, wall), ...m.tiles.map((mesh, k) => part3d(mesh, roof[k]!)), part3d(m.under, wood('#8a7458', 0.8)), part3d(m.ridge, roof[1]!), part3d(m.trim, white), part3d(m.frames, white), part3d(m.doorFrame, white),
        part3d(m.glass, { color: o.light ?? '#ffd58a', rough: 0.15, glow: 1.25, texture: (_u, _v, t) => { const q = lights(t); return [0.05 + 0.95 * q, 0.07 + 0.9 * q, 0.11 + 0.8 * q] } }), part3d(m.shutters, painted(o.doorColor ?? '#4d6b5f', 0.6)), part3d(m.steps, { color: '#a49c90', rough: 0.9 }), part3d(m.brick, { color: '#a35f49', rough: 0.95, texture: (u, v) => 0.8 + 0.3 * tile(u, v) }), part3d(m.cap, { color: '#9c958a', rough: 0.9 }), part3d(m.pot, { color: '#b06a4a', rough: 0.85 }),
        part3d(m.hall, { color: o.light ?? '#ffcf86', rough: 1, glow: 1.1, texture: (_u, _v, t) => 0.04 + lights(t) }), rig3d([part3d(m.leaf, painted(accent, 0.4)), part3d(m.knob, brass())], (t) => pose3d({ at: [-0.5, -D / 2 - 0.045, F], turn: [0, 0, -door(t) * 1.5] }))], o, { door: [0, -D / 2 - 0.6, F], chimney: [1.75, 1.2, F + H + 2.5], window: [2.15, -D / 2, F + 1.6] })
}
const plateOf = (outline: readonly (readonly [number, number])[], deep: number): Mesh3D => plate(outline, deep, 0)

// ── A train ─────────────────────────────────────────────────────────────────

export interface TrainOptions extends PropOptions {
    /** How far it has rolled, in meters. It turns the wheels: move the train itself with `at`. */
    roll?: Moving<number>
    /** How many cars it pulls, from 0 to 6. Defaults to 1. */
    cars?: number
    /** How bright its lamp and its windows are, from 0 to 1. */
    glow?: Moving<number>
    color?: ColorInput
}
/** A steam train that goes to the front, to -y. The middle of all of it is at its place: `turn: -Math.PI / 2` has it go to the left of the picture. */
export function train(options?: TrainOptions): Prop3D {
    const o = checked('train', options, ['roll', 'cars', 'glow', 'color']), roll = amount('train', 'roll', o.roll, 0, -1e7, 1e7, 'a length in meters'), cars = whole('train', 'cars', o.cars, 1, 0, 6), lights = amount('train', 'glow', o.glow, 0.6, 0, 1, 'a number from 0 to 1'), BIG = 0.72, SMALL = 0.36, Z = 1.62
    const wheelOf = (r: number, spokes: number): { tire: Mesh3D; body: Mesh3D } => once(`train wheel ${r}`, () => { const turn = (mesh: Mesh3D): Piece => [mesh, pose3d({ turn: [Math.PI / 2, 0, 0] })]; return { tire: merge(turn(spun([[r - 0.05, -0.06], [r, -0.06], [r, 0.045], [r + 0.035, 0.05], [r + 0.035, 0.075], [r - 0.05, 0.075], [r - 0.06, 0.0], [r - 0.05, -0.06]], 0.008, 36, 1))), body: merge(turn(spun([[0, -0.09], [0.09, -0.09], [0.1, -0.07], [0.1, 0.06], [0, 0.06]], 0.01, 20, 1)), turn(ringOf(r - 0.07, 0.034, 32, 5)), ...Array.from({ length: spokes }, (_, k) => { const a = k / spokes * TAU; return tube([[Math.cos(a) * 0.08, 0, Math.sin(a) * 0.08], [Math.cos(a) * (r - 0.06), 0, Math.sin(a) * (r - 0.06)]], (u) => 0.032 - 0.008 * u, { sides: 5 }) }), ...(r > 0.5 ? [moved(box(0.2, 0.07, 0.15, 0.03), [0.16, -0.06, 0]), [loft([[-0.04], [0.04]].map(([y]) => Array.from({ length: 12 }, (_, k): Vec3 => { const q = k < 6 ? k / 5 : (11 - k) / 5, a = Math.PI + lerp(-0.75, 0.75, q), rr = k < 6 ? r - 0.06 : r - 0.24; return [Math.cos(a) * rr, y!, Math.sin(a) * rr] }))), pose3d()] as const] : [])) } })
    const m = once('train engine', () => {
        const x = (mesh: Mesh3D, at: Vec3 = [0, 0, 0]): Piece => [mesh, pose3d({ at, turn: [0, Math.PI / 2, 0] })]
        // The boiler lies along x. Its front is at the left.
        const boiler = merge(x(spun([[0, -3.1], [0.5, -3.1], [0.62, -3.06], [0.66, -2.98], [0.66, -2.2], [0.69, -2.19], [0.69, 1.2], [0, 1.2]], 0.015, 56), [0, 0, Z])), bands = merge(...[-2.15, -1.3, -0.45, 0.4, 1.1].map((q) => x(spun([[0.69, q], [0.705, q + 0.01], [0.705, q + 0.07], [0.69, q + 0.08]], 0.006, 56), [0, 0, Z]))), front = merge(x(spun([[0, -3.16], [0.2, -3.17], [0.48, -3.125], [0.5, -3.1]], 0.02, 48), [0, 0, Z]), x(spun([[0, -3.22], [0.05, -3.22], [0.06, -3.2], [0.06, -3.15]], 0.01, 20), [0, 0, Z]), ...[-0.2, 0.2].map((z) => moved(box(0.03, 0.4, 0.06, 0.008), [-3.15, 0.2, Z + z])))
        const stack = merge(moved(spun([[0.24, 0.5], [0.2, 0.62], [0.17, 0.75], [0.19, 1.15], [0.26, 1.24], [0.29, 1.27], [0.29, 1.33], [0.24, 1.34], [0.2, 1.3], [0.15, 1.1]], 0.02, 44), [-2.6, 0, Z])), domes = merge(...[-1.6, 0.0].map((q, k) => moved(spun([[0.34, 0.5], [0.27, 0.64], [0.255, 0.7], [0.255, 0.86], [0.22, 0.98], [0.1, 1.04], [0, 1.05]], 0.03, 40, 4), [q, 0, Z - 0.02 * k]))), bell = merge(moved(spun([[0.13, 0], [0.12, 0.03], [0.08, 0.1], [0.06, 0.17], [0.02, 0.2], [0, 0.2]], 0.01, 28), [-0.8, 0, Z + 0.86]), tube([[-0.8, -0.14, Z + 0.68], [-0.8, -0.14, Z + 1.08], [-0.8, 0.14, Z + 1.08], [-0.8, 0.14, Z + 0.68]], 0.016, { sides: 8 }))
        const lamp = merge(x(spun([[0.2, -0.16], [0.21, -0.14], [0.21, 0.12], [0.15, 0.18], [0, 0.18]], 0.012, 32), [-2.98, 0, Z + 0.86]), moved(box(0.3, 0.34, 0.04, 0.01), [-2.94, 0, Z + 0.64])), glass = merge(x(lathe([[0.19, -0.15], [0, -0.17]], { sides: 32 }), [-2.98, 0, Z + 0.86]))
        const frame = merge(moved(box(5.4, 1.1, 0.14, 0.02), [-0.35, 0, 0.98]), moved(box(0.16, 2.1, 0.34, 0.02), [-3.1, 0, 0.82]), ...[-1, 1].map((s) => moved(box(4.0, 0.36, 0.05, 0.01), [-0.6, s * 0.86, 1.16]))), rods2 = merge(...[-1, 1].map((s) => tube([[-2.9, s * 0.76, Z + 0.36], [1.1, s * 0.76, Z + 0.36]], 0.018, { sides: 8 })))
        // Bars that run from the beam to a point near the rails.
        const catcher = merge(...Array.from({ length: 13 }, (_, k) => { const y = (k - 6) * 0.15; return tube([[-3.16, y, 0.84], [-3.9 + Math.abs(k - 6) * 0.09, y * 0.92, 0.12]], 0.032, { sides: 8 }) }), tube([[-3.36, 0.86, 0.12], [-3.9, 0, 0.12], [-3.36, -0.86, 0.12]], 0.035, { sides: 8 }))
        const cylinders = merge(...[-1, 1].flatMap((s) => [x(spun([[0, -0.46], [0.26, -0.46], [0.28, -0.44], [0.28, 0.44], [0.26, 0.46], [0, 0.46]], 0.012, 36), [-2.3, s * 0.86, 0.8]), moved(box(0.7, 0.3, 0.3, 0.03), [-2.3, s * 0.84, 1.1])])), cylinderCaps = merge(...[-1, 1].map((s) => x(spun([[0, -0.5], [0.12, -0.5], [0.2, -0.47], [0.24, -0.46]], 0.01, 32), [-2.3, s * 0.86, 0.8])))
        const cab = merge(...[-1, 1].flatMap((s) => [moved(box(1.6, 0.05, 1.0, 0.01), [2.0, s * 0.95, 1.62]), moved(box(0.3, 0.05, 0.8, 0.01), [1.35, s * 0.95, 2.5]), moved(box(0.3, 0.05, 0.8, 0.01), [2.65, s * 0.95, 2.5]), moved(box(0.12, 0.05, 0.8, 0.01), [2.0, s * 0.95, 2.5])]), moved(box(0.05, 1.9, 1.8, 0.01), [1.22, 0, 2.0]), moved(box(1.7, 1.95, 0.1, 0.02), [2.0, 0, 1.1])), roof = loft(Array.from({ length: 2 }, (_, k) => Array.from({ length: 26 }, (_, j): Vec3 => { const inner = j > 12, u = (inner ? 25 - j : j) / 12, a = lerp(-1, 1, u); return [k ? 1.0 : 3.0, a * 1.12, 2.92 + 0.2 * (1 - a * a) - (inner ? 0.06 : 0)] })))
        const stays = merge(...[-1, 1].map((s) => tube([[-3.1, s * 0.5, 1.0], [-2.75, s * 0.4, Z - 0.3]], 0.03, { sides: 8 })))
        return { boiler, bands, front, stack, domes, bell, lamp, glass, frame, rods2, catcher, cylinders, cylinderCaps, cab, roof, stays, side: box(1, 0.04, 0.1, 0.012), main: merge(tube([[0, 0, 0], [1, 0, 0]], 0.045, { sides: 8, flat: 0.6 })) }
    })
    const car = once('train car', () => {
        const L = 5.6, W = 2.0, body = merge(...[-1, 1].flatMap((s) => [moved(box(L, 0.06, 0.95, 0.012), [0, s * W / 2, 1.5]), moved(box(L, 0.06, 0.2, 0.012), [0, s * W / 2, 2.78]), ...Array.from({ length: 8 }, (_, k) => moved(box(0.2, 0.06, 0.75, 0.012), [(k - 3.5) * (L - 0.2) / 7, s * W / 2, 2.32]))]), ...[-1, 1].flatMap((s) => [moved(box(0.06, W, 1.85, 0.012), [s * L / 2, 0, 1.95])])), roof = loft([-1, -0.97, 0.97, 1].map((e) => Array.from({ length: 26 }, (_, j): Vec3 => { const inner = j > 12, u = (inner ? 25 - j : j) / 12, a = lerp(-1, 1, u), k = Math.abs(e) === 1 ? 0.96 : 1; return [e * (L / 2 + 0.2), a * 1.1 * k, 2.86 + 0.36 * (1 - Math.pow(Math.abs(a), 2.4)) * k - (inner ? 0.05 : 0)] }))), top = merge(moved(box(L - 0.6, 0.7, 0.2, 0.03), [0, 0, 3.24]))
        const under = merge(moved(box(L + 0.2, 1.5, 0.16, 0.02), [0, 0, 0.94]), ...[-1, 1].map((s) => moved(box(1.6, 1.2, 0.22, 0.03), [s * 1.8, 0, 0.62]))), panes = merge(...[-1, 1].flatMap((s) => Array.from({ length: 7 }, (_, k) => moved(box((L - 0.2) / 7 - 0.2, 0.02, 0.75), [(k - 3) * (L - 0.2) / 7, s * (W / 2 - 0.005), 2.32])))), stripe = merge(...[-1, 1].flatMap((s) => [moved(box(L - 0.1, 0.012, 0.035), [0, s * (W / 2 + 0.034), 1.9]), moved(box(L - 0.1, 0.012, 0.035), [0, s * (W / 2 + 0.034), 1.12])]))
        const tender = merge(...[-1, 1].map((s) => moved(box(2.6, 0.06, 1.1, 0.012), [0, s * 0.95, 1.55])), ...[-1, 1].map((s) => moved(box(0.06, 1.9, 1.1, 0.012), [s * 1.3, 0, 1.55])), moved(box(2.7, 1.5, 0.16, 0.02), [0, 0, 0.94])), coal = sheet((u, v): Vec3 => [(u - 0.5) * 2.5, (v - 0.5) * 1.8, 2.0 + 0.32 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI) + 0.12 * hash(Math.floor(u * 22) * 7.7 + Math.floor(v * 18) * 3.1)], 44, 36)
        return { body, roof, top, under, panes, stripe, tender, coal, L }
    })
    const black = painted('#4a4e55', 0.4), main: Material3D = { color: o.color ?? '#33694f', rough: 0.34 }, red: Material3D = { color: '#b03a30', rough: 0.4 }, xs = [-1.45, 0.05, 1.55], bite = (t: number) => roll(t) / BIG, drivers = [-1, 1].flatMap((s) => xs.map((x) => { const w = wheelOf(BIG, 14); return rig3d([part3d(w.tire, steel(0.36, '#9aa0a6')), part3d(w.body, red)], (t) => pose3d({ at: [x, s * 0.74, BIG + 0.04], turn: [0, 0, s > 0 ? Math.PI : 0] }, { turn: [0, (s > 0 ? 1 : -1) * (bite(t) + (s > 0 ? Math.PI / 2 : 0)), 0] })) }))
    // The rods: one joins the wheels, and one comes from the cylinder.
    const crank = (t: number, s: number): readonly [number, number] => { const a = bite(t) + (s > 0 ? -Math.PI / 2 : 0); return [Math.cos(-a) * 0.3, -Math.sin(-a) * 0.3] }
    const rods = [-1, 1].flatMap((s) => [
        part3d(m.side, steel(0.22, '#d2d6da'), (t) => { const [cx, cz] = crank(t, s); return pose3d({ at: [(xs[0]! + xs[2]!) / 2 + cx, s * 0.9, BIG + 0.04 + cz], scale: [xs[2]! - xs[0]! + 0.2, 1, 1] }) }),
        part3d(m.main, steel(0.22, '#d2d6da'), (t) => { const [cx, cz] = crank(t, s), px = xs[1]! + cx, pz = BIG + 0.04 + cz, long = 1.7, dz = pz - 0.8, hx = px - Math.sqrt(Math.max(0.01, long * long - dz * dz)); return pose3d({ at: [hx, s * 0.96, 0.8], turn: [0, -Math.atan2(dz, px - hx), 0], scale: [long, 1, 1] }) }),
        part3d(m.main, steel(0.22, '#d2d6da'), (t) => { const [cx, cz] = crank(t, s), px = xs[1]! + cx, dz = BIG + 0.04 + cz - 0.8, hx = px - Math.sqrt(Math.max(0.01, 1.7 * 1.7 - dz * dz)); return pose3d({ at: [-2.1, s * 0.96, 0.8], scale: [Math.max(0.05, hx + 2.1), 0.7, 0.7] }) }),
    ])
    const small = (x: number, y: number) => { const w = wheelOf(SMALL, 8); return rig3d([part3d(w.tire, steel(0.36, '#9aa0a6')), part3d(w.body, black)], (t) => pose3d({ at: [x, y, SMALL + 0.04], turn: [0, 0, y > 0 ? Math.PI : 0] }, { turn: [0, (y > 0 ? 1 : -1) * roll(t) / SMALL, 0] })) }
    const glow = (color: ColorInput): Material3D => ({ color, rough: 0.2, glow: 1.6, texture: (_u, _v, t) => 0.14 + 0.9 * lights(t) })
    const engine = [part3d(m.boiler, main), part3d(m.bands, brass(0.28)), part3d(m.front, black), part3d(m.stack, black), part3d(m.domes, brass(0.26)), part3d(m.bell, brass(0.22)), part3d(m.lamp, black), part3d(m.glass, glow('#ffe9b0')), part3d(m.frame, red), part3d(m.rods2, brass(0.3)), part3d(m.catcher, red), part3d(m.cylinders, black), part3d(m.cylinderCaps, brass(0.28)), part3d(m.cab, main), part3d(m.roof, black), part3d(m.stays, black), ...drivers, ...rods, ...[-1, 1].flatMap((s) => [small(-2.85, s * 0.74), small(-2.05, s * 0.74)])]
    const tenderAt = 4.5, tender = rig3d([part3d(car.tender, main), part3d(car.coal, { color: '#3a3a3d', rough: 0.6, texture: (u, v) => 0.5 + 0.8 * hash(Math.floor(u * 44) * 3.3 + Math.floor(v * 36) * 7.1) }), ...[-1, 1].flatMap((s) => [-0.8, 0.8].map((x) => small(x, s * 0.74)))], pose3d({ at: [tenderAt, 0, 0] }))
    const wagons = Array.from({ length: cars }, (_, k) => rig3d([part3d(car.body, { color: '#8e3b34', rough: 0.4 }), part3d(car.stripe, brass(0.3)), part3d(car.roof, painted('#8d8577', 0.6)), part3d(car.top, painted('#8d8577', 0.6)), part3d(car.under, black), part3d(car.panes, glow('#ffd591')), ...[-1, 1].flatMap((s) => [-2.2, -1.4, 1.4, 2.2].map((x) => small(x, s * 0.74)))], pose3d({ at: [tenderAt + 1.5 + 3.1 + k * 6.1, 0, 0] })))
    // It was made along x, with its front at -x. The whole of it is in the middle, and its front looks to -y.
    const front = -3.9, end = cars > 0 ? tenderAt + 1.5 + 3.1 + (cars - 1) * 6.1 + 3 : tenderAt + 1.4, middle = (front + end) / 2, ahead = (x: number, z: number): Vec3 => [0, x - middle, z]
    return new Prop3D('train', [2.3, end - front, 3.4], [rig3d([...engine, tender, ...wagons] as Part3D[], pose3d({ turn: [0, 0, Math.PI / 2] }, { at: [-middle, 0, 0] }))], o, { stack: ahead(-2.6, Z + 1.34), lamp: ahead(-3.15, Z + 0.86), cab: ahead(2, 1.15) })
}

// ── A traffic light ─────────────────────────────────────────────────────────

export interface TrafficLightOptions extends PropOptions {
    /** Which light is on: 'red', 'yellow', 'green' or 'off'. A function of the time changes it. */
    show?: Moving<'red' | 'yellow' | 'green' | 'off'>
    /** Its pole. Without it, the box of the lights stands on the ground. Defaults to true. */
    pole?: boolean
    color?: ColorInput
}
/** A traffic light on its pole. It looks to the front. */
export function trafficLight(options?: TrafficLightOptions): Prop3D {
    const o = checked('trafficLight', options, ['show', 'pole', 'color']), pole = o.pole !== false, base = pole ? 2.1 : 0, W = 0.3, H = 0.92, D = 0.2
    const state = (t: number) => oneOf('trafficLight', 'show', read(o.show ?? ('red' as const), t), 'red', ['red', 'yellow', 'green', 'off'])
    const m = once('traffic light', () => {
        const front = (mesh: Mesh3D, at: Vec3): Piece => [mesh, pose3d({ at, turn: [Math.PI / 2, 0, 0] })], zs = [0.76, 0.46, 0.16]
        const hood = (z: number): Mesh3D => { const out = sheet((u, v): Vec3 => { const a = lerp(Math.PI * 1.16, -Math.PI * 0.16, u), r = 0.118; return [Math.cos(a) * r, -D / 2 - v * (0.2 * Math.pow(Math.max(0, Math.sin(a) * 0.5 + 0.5), 0.8)), z + Math.sin(a) * r - v * 0.012] }, 36, 6); return out }
        return { box: merge(front(slab(W, H, D, 0.045, 0.02, 6), [0, D / 2, H / 2])), rims: merge(...zs.map((z) => front(spun([[0.108, 0], [0.122, 0], [0.122, 0.012], [0.114, 0.018], [0.106, 0.012]], 0.003, 48), [0, -D / 2, z]))), hoods: merge(...zs.map(hood)), lens: zs.map((z) => merge(front(lathe(Array.from({ length: 9 }, (_, k) => [0.107 * Math.cos(k / 8 * Math.PI / 2), 0.004 + 0.026 * Math.sin(k / 8 * Math.PI / 2)] as const), { sides: 48 }), [0, -D / 2, z]))), pole: merge(spun([[0, 0], [0.15, 0], [0.15, 0.02], [0.1, 0.035], [0.075, 0.06], [0.07, 0.2], [0.056, 0.26], [0.052, 2.1], [0.07, 2.1]], 0.008, 32), ...Array.from({ length: 4 }, (_, k) => moved(spun([[0, 0], [0.016, 0], [0.016, 0.012], [0.01, 0.018], [0, 0.018]], 0.002, 6), [Math.cos(k / 4 * TAU + 0.8) * 0.122, Math.sin(k / 4 * TAU + 0.8) * 0.122, 0.02]))), cap: merge(moved(slab(W + 0.03, D + 0.03, 0.025, 0.05, 0.008), [0, 0, H - 0.004])) }
    })
    const lens = (name: 'red' | 'yellow' | 'green', color: string, k: number) => part3d(m.lens[k]!, { color, rough: 0.2, glow: 1.9, texture: (u, v, t) => { const on = state(t) === name, dots = 0.86 + 0.14 * Math.sin(u * TAU * 22) * Math.sin(v * 40); return on ? (0.75 + 0.5 * v) * dots : 0.085 * dots } })
    return new Prop3D('trafficLight', [W + 0.03, 0.45, base + H + 0.03], [...(pole ? [part3d(m.pole, painted('#5f6771', 0.5))] : []), rig3d([part3d(m.box, painted(o.color ?? '#4c5259', 0.42)), part3d(m.cap, painted(o.color ?? '#4c5259', 0.42)), part3d(m.rims, plastic('#3d4147', 0.4)), part3d(m.hoods, plastic('#3d4147', 0.5)), lens('red', '#ff3322', 0), lens('yellow', '#ffb020', 1), lens('green', '#25e07a', 2)], pose3d({ at: [0, 0, base] }))], o, { red: [0, -0.15, base + 0.76], yellow: [0, -0.15, base + 0.46], green: [0, -0.15, base + 0.16] })
}
