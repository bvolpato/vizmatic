/** Props for films about computing: chips, cards, machines, screens and robots. Sizes are in meters. */
import { circlePath, rectPath, reverseRing } from '../../geometry'
import { clamp, lerp } from '../../numbers'
import { hash } from '../../noise'
import type { ColorInput } from '../../color'
import { unit3 } from '../field'
import { Prop3D, TAU, amount, ball, box, brushed, checked, copper, disc, extrude, gold, lathe, lit, loft, merge, moved, oneOf, once, part3d, painted, plastic, pose3d, read, rig3d, ringOf, rubber, sheet, shown, slab, spun, steel, tile, tube, way, whole, type Material3D, type Mesh3D, type Moving, type Pose3D, type PropOptions, type Vec3 } from './kit'
import { screenPart, type ScreenContent } from './screen'

type Piece = readonly [Mesh3D, Pose3D]
const grid = (n: number, m: number, f: (i: number, j: number) => Piece): Piece[] => Array.from({ length: n * m }, (_, k) => f(k % n, Math.floor(k / n)))

// ── A chip ──────────────────────────────────────────────────────────────────

export interface ChipOptions extends PropOptions {
    /** How many stacks of memory it has, at the two sides of the die. An even number from 0 to 8. Defaults to 6. */
    stacks?: number
    /** How much it works, from 0 to 1: lights run over its die. */
    work?: Moving<number>
    /** The color of the lights. */
    light?: ColorInput
}
const SILICON: Material3D = { color: '#8f93b4', metal: 1, rough: 0.2, texture: (u, v) => {
    // Blocks of circuits, in a mirror that is a little blue here and a little red there.
    const x = u * 4, y = v * 6, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, street = a < 0.035 || a > 0.965 || b < 0.03 || b > 0.97 || Math.abs(v - 0.5) < 0.012 ? 1.5 : 1, fine = ((Math.floor(a * 7) + Math.floor(b * 5)) & 1 ? 1 : 0.86) * (0.9 + 0.2 * hash(i * 7 + j * 31 + Math.floor(a * 7) * 3 + Math.floor(b * 5) * 11)), hue = Math.sin(u * 5 + v * 3.4)
    return [street * fine * (0.78 + 0.1 * hue), street * fine * 0.74, street * fine * (0.95 - 0.16 * hue)]
} }
/** A chip package: a die and stacks of memory on a board, in a frame of metal. It lies flat. */
export function chip(options?: ChipOptions): Prop3D {
    const o = checked('chip', options, ['stacks', 'work', 'light']), stacks = whole('chip', 'stacks', o.stacks, 6, 0, 8), work = amount('chip', 'work', o.work, 0, 0, 1, 'a number from 0 to 1, or a function of the time that gives one')
    if (stacks % 2) throw new Error(`prop3d.chip: stacks is ${stacks}. Give an even number, because each side of the die has the same count`)
    const W = 0.06, D = 0.055, H = 0.0016, FOOT = 0.0011, per = stacks / 2, dieW = 0.0235, dieD = 0.0325, memW = 0.0082, memD = per > 0 ? Math.min(0.0102, 0.036 / per - 0.0012) : 0
    const meshes = once(`chip ${stacks}`, () => {
        const board = slab(W, D, H, 0.0012, 0.0003), frame = extrude([...rectPath(-W / 2 + 0.0012, -D / 2 + 0.0012, W - 0.0024, D - 0.0024, 0.002), reverseRing(rectPath(-0.0232, -0.0205, 0.0464, 0.041, 0.0012)[0]!)], 0.0011)
        const caps = merge(...grid(22, 2, (i, j) => moved(box(0.0011, 0.0006, 0.0006, 0.0001), [(i - 10.5) * 0.0019, (j - 0.5) * 0.0386, H + 0.0003])), ...grid(2, 16, (i, j) => moved(box(0.0006, 0.0011, 0.0006, 0.0001), [(i - 0.5) * 0.0446, (j - 7.5) * 0.0022, H + 0.0003])))
        const inter = slab(0.0438, 0.0366, 0.0004, 0.0004, 0.0001), die = slab(dieW, dieD, 0.0009, 0.0003, 0.0001), mem = slab(memW, memD, 0.0009, 0.0002, 0.0001)
        const mems = per ? merge(...[-1, 1].flatMap((s) => Array.from({ length: per }, (_, k) => moved(mem, [s * (dieW / 2 + 0.0012 + memW / 2), (k - (per - 1) / 2) * (memD + 0.0012), H + 0.0004])))) : null
        const face = sheet((u, v): Vec3 => [(u - 0.5) * (dieW - 0.0004), (v - 0.5) * (dieD - 0.0004), H + 0.00132], 4, 6), balls = merge(...grid(18, 16, (i, j) => moved(ball(0.0009, { sides: 8, rings: 4 }), [(i - 8.5) * 0.0031, (j - 7.5) * 0.0032, -0.0002])).filter((_, k) => k % 18 < 2 || k % 18 > 15 || k < 36 || k >= 252))
        const memFace = per ? merge(...[-1, 1].flatMap((s) => Array.from({ length: per }, (_, k) => moved(sheet((u, v): Vec3 => [(u - 0.5) * (memW - 0.0006), (v - 0.5) * (memD - 0.0006), 0], 2, 2), [s * (dieW / 2 + 0.0012 + memW / 2), (k - (per - 1) / 2) * (memD + 0.0012), H + 0.00132])))) : null
        return { board, frame, caps, inter, die, mems, face, balls, memFace }
    })
    const color = o.light ?? '#ffb45a', cell = (u: number, v: number, t: number) => { const i = Math.floor(u * 16), j = Math.floor(v * 24), a = u * 16 - i, b = v * 24 - j; return a < 0.16 || b < 0.16 ? 0 : hash(i * 13 + j * 57 + Math.floor(t * 5 + hash(i + j * 19) * 5) * 101) }
    const lights = part3d(meshes.face, { color, rough: 1, metal: 1, glow: 2.4, shadow: false, clear: (u, v, t) => { const w = work(t); return w <= 0 ? 0 : clamp((cell(u, v, t) - 1 + w * 0.75) * 4) * 0.9 * Math.min(1, w * 3) } }, pose3d({ at: [0, 0, 0.00005] }))
    lights.visible = (t) => work(t) > 0.005
    // It stands on its balls.
    return new Prop3D('chip', [W, D, H + FOOT + 0.0013], [rig3d([
        part3d(meshes.board, { color: '#1d4a3a', rough: 0.45, texture: (u, v) => 0.92 + 0.14 * tile(u * 3, v * 3) }), part3d(meshes.frame, brushed('#b9bcc2', 0.36, 30), pose3d({ at: [0, 0, H] })), part3d(meshes.caps, { color: '#c8a27a', metal: 0.5, rough: 0.5 }),
        part3d(meshes.inter, { color: '#4b5060', rough: 0.35 }, pose3d({ at: [0, 0, H] })), part3d(meshes.die, { color: '#5b5f78', metal: 1, rough: 0.25 }, pose3d({ at: [0, 0, H + 0.0004] })), part3d(meshes.face, SILICON), lights, part3d(meshes.balls, steel(0.35, '#c9ccd0')),
        ...(meshes.mems ? [part3d(meshes.mems, { color: '#4a4f5c', rough: 0.4, metal: 0.3 }), part3d(meshes.memFace!, { color: '#858b9b', metal: 0.7, rough: 0.32, texture: (u, v) => 0.75 + 0.35 * tile(u * 0.7, v * 0.9) })] : []),
    ], pose3d({ at: [0, 0, FOOT] }))], o, { die: [0, 0, H + FOOT + 0.0014] })
}

// ── A graphics card ─────────────────────────────────────────────────────────

export interface GpuOptions extends PropOptions {
    /** How many fans it has, 2 or 3. */
    fans?: number
    /** How far its fans have turned, in turns: `(t) => t * 8`. */
    spin?: Moving<number>
    /** How bright the light along its top is, from 0 to 1. */
    glow?: Moving<number>
    /** The color of the light. */
    light?: ColorInput
}
function fanMesh(radius: number): Mesh3D {
    const blades = 11
    return merge(
        spun([[0, 0.0055], [0.0155, 0.0055], [0.0175, 0.004], [0.0175, -0.004]], 0.0012, 32),
        ...Array.from({ length: blades }, (_, k) => {
            const a0 = k / blades * TAU
            // A blade sweeps back, and it is flatter at its tip.
            const at = (u: number, v: number, off: number): Vec3 => { const r = lerp(0.0165, radius, u), a = a0 - 0.55 * u * u + (v - 0.5) * lerp(0.42, 0.5, u), pitch = lerp(0.95, 0.5, u), z = (v - 0.5) * -0.0155 * pitch * (0.6 + 0.4 * (1 - u)) + off; return [Math.cos(a) * r, Math.sin(a) * r, z] }
            return merge(sheet((u, v) => at(u, v, 0.0006), 7, 4), sheet((u, v) => at(u, 1 - v, -0.0006), 7, 4))
        }),
        lathe([[radius, -0.004], [radius + 0.0012, -0.004], [radius + 0.0012, 0.0045], [radius, 0.0045], [radius, -0.004]], { sides: 64 }),
    )
}
/** A graphics card. It stands on its connector, and its fans look to the front. */
export function gpu(options?: GpuOptions): Prop3D {
    const o = checked('gpu', options, ['fans', 'spin', 'glow', 'light']), fans = whole('gpu', 'fans', o.fans, 2, 2, 3), glow = amount('gpu', 'glow', o.glow, 0.85, 0, 1, 'a number from 0, off, to 1'), turned = amount('gpu', 'spin', o.spin, 0, -1e6, 1e6, 'a count of turns')
    const L = fans === 3 ? 0.31 : 0.245, H = 0.112, T = 0.04, R = fans === 3 ? 0.0445 : 0.0465, z0 = 0.011, xs = Array.from({ length: fans }, (_, k) => (k - (fans - 1) / 2) * (L - 0.014) / fans), y = -T
    const m = once(`gpu ${fans}`, () => {
        const holes = xs.map((x) => reverseRing(circlePath(x, 0, R + 0.0022)[0]!))
        // The front plate stands: its own plane is the one of the fans.
        const up = (mesh: Mesh3D, at: Vec3): Piece => [mesh, pose3d({ at, turn: [Math.PI / 2, 0, 0] })], outline = rectPath(-L / 2, -H / 2, L, H, 0.007)
        const front = merge(up(extrude([...outline, ...holes], 0.009), [0, y + 0.009, z0 + H / 2]), ...xs.map((x) => up(lathe([[R + 0.006, 0.0], [R + 0.0052, 0.0016], [R + 0.0026, 0.002], [R + 0.0022, 0.0]], { sides: 72 }), [x, y, z0 + H / 2])))
        const shell = merge(moved(box(L, T - 0.013, 0.004, 0.0012), [0, y + 0.0055 + T / 2, z0 + H - 0.002]), moved(box(L, T - 0.013, 0.003, 0.001), [0, y + 0.0055 + T / 2, z0 + 0.0015]), moved(box(0.003, T - 0.013, H, 0.001), [L / 2 - 0.0015, y + 0.0055 + T / 2, z0 + H / 2]), moved(box(0.003, T - 0.013, H, 0.001), [-L / 2 + 0.0015, y + 0.0055 + T / 2, z0 + H / 2]))
        const n = Math.round(L / 0.0026), fins = merge(...Array.from({ length: n }, (_, k) => moved(box(0.0007, 0.02, H - 0.01), [(k - (n - 1) / 2) * (L - 0.012) / n, y + 0.024, z0 + H / 2])))
        const back = merge(up(slab(L, H, 0.0022, 0.006, 0.0008), [0, 0.0012, z0 + H / 2])), pipes = merge(...[0.25, 0.42, 0.58, 0.75].map((q) => tube([[-L / 2 + 0.012, y + 0.02, z0 + H * q], [L / 2 - 0.012, y + 0.02, z0 + H * q]], 0.0032, { sides: 10 })))
        const pins = merge(...Array.from({ length: 41 }, (_, k) => moved(box(0.0011, 0.0019, 0.0075), [-0.03 + k * 0.00205 + (k > 5 ? 0.002 : 0), -0.0012, 0.0045]))), slot = merge(moved(box(0.0885, 0.0015, 0.011, 0.0003), [0.0125, -0.0012, 0.0055]))
        const bracket = merge(moved(box(0.0012, 0.0365, H + 0.012, 0.0003), [-L / 2 - 0.0022, y + 0.0215, z0 + H / 2 - 0.004]), moved(box(0.011, 0.0365, 0.0012, 0.0003), [-L / 2 - 0.0075, y + 0.0215, z0 + H + 0.0024])), ports = merge(...[0.03, 0.053, 0.076].flatMap((z) => [moved(box(0.001, 0.0055, 0.0165, 0.0002), [-L / 2 - 0.0026, y + 0.012, z + z0])]))
        const line = merge(...xs.slice(1).map((x, k) => { const c = (x + xs[k]!) / 2; return moved(box(0.004, 0.0012, 0.03, 0.0004), [c, y - 0.0002, z0 + H - 0.02], [0, 0.4, 0]) }))
        return { front, shell, fins, back, pipes, pins, slot, bracket, ports, line, fan: fanMesh(R), hub: disc(0.0115, 28), top: slab(L * 0.62, 0.0045, 0.001, 0.0018, 0.0004) }
    })
    const dark: Material3D = { color: '#4b5059', rough: 0.4, texture: (u, v) => 0.95 + 0.1 * tile(u * 9, v * 9) }, color = o.light ?? '#7fd6ff', spin = (t: number) => turned(t) * TAU
    const turning = xs.map((x, k) => rig3d([part3d(m.fan, plastic('#5b616b', 0.5)), part3d(m.hub, brushed('#b7bcc4', 0.3, 12), pose3d({ at: [0, 0, 0.0058] }))], (t) => pose3d({ at: [x, y + 0.0062, z0 + H / 2], turn: [Math.PI / 2, 0, 0] }, { turn: [0, 0, (k % 2 ? -1 : 1) * spin(t) + k] })))
    const strip = part3d(m.top, { color, rough: 1, metal: 1, glow: 2.2, shadow: false, clear: (_u, _v, t) => 0.15 + 0.85 * glow(t) }, pose3d({ at: [0.02, y + 0.018, z0 + H] }))
    // It was made with its back at y = 0. Its connector is under the middle of it.
    return new Prop3D('gpu', [L + 0.013, T + 0.003, z0 + H + 0.003], [rig3d([
        part3d(m.front, dark), part3d(m.shell, dark), part3d(m.fins, steel(0.42, '#9aa0a8')), part3d(m.pipes, copper(0.3)), part3d(m.back, brushed('#6b717b', 0.42, 40)), part3d(m.slot, { color: '#1f4b3b', rough: 0.5 }), part3d(m.pins, gold(0.3)), part3d(m.bracket, steel(0.32, '#b4b9bf')), part3d(m.ports, plastic('#101215')), part3d(m.line, { color: '#9fb4c8', metal: 1, rough: 0.3 }), ...turning, strip,
    ], pose3d({ at: [0, T / 2, 0] }))], o, { front: [0, -T / 2, z0 + H / 2], connector: [0.0125, T / 2, 0], top: [0, 0, z0 + H] })
}

// ── Racks ───────────────────────────────────────────────────────────────────

export interface ServerRackOptions extends PropOptions {
    /** How many machines it holds, from 4 to 20. Defaults to 16. */
    servers?: number
    /** How much they work, from 0 to 1: how many of the lights are on, and how often they blink. */
    load?: Moving<number>
    /** A red light on one machine that is bad: its number from the top, which is 1, or null for none. */
    alarm?: Moving<number | null>
    /** The color of its lights. */
    light?: ColorInput
    seed?: number
}
/** A rack of servers with lights that blink. */
export function serverRack(options?: ServerRackOptions): Prop3D {
    const o = checked('serverRack', options, ['servers', 'load', 'alarm', 'light', 'seed']), count = whole('serverRack', 'servers', o.servers, 16, 4, 20), load = amount('serverRack', 'load', o.load, 0.6, 0, 1, 'a number from 0 to 1'), seed = o.seed ?? 1
    const W = 0.6, D = 1.0, H = 2.0, inner = 0.45, foot = 0.06, room = H - 0.08 - foot - 0.06, unit = Math.min(0.0889, room / count), top = H - 0.08
    const zOf = (k: number) => top - (k + 0.5) * unit
    const m = once(`rack ${count}`, () => {
        const post = box(0.05, 0.05, H - 0.06, 0.004), posts = merge(...[-1, 1].flatMap((s) => [moved(post, [s * (W / 2 - 0.025), -D / 2 + 0.025, H / 2 + 0.01]), moved(post, [s * (W / 2 - 0.025), D / 2 - 0.025, H / 2 + 0.01])]))
        const body = merge(moved(box(W, D, 0.05, 0.006), [0, 0, H - 0.025]), moved(box(W, D, 0.06, 0.006), [0, 0, foot - 0.005]), moved(box(0.012, D - 0.06, H - 0.1, 0.002), [W / 2 - 0.006, 0, H / 2]), moved(box(0.012, D - 0.06, H - 0.1, 0.002), [-W / 2 + 0.006, 0, H / 2]), moved(box(W - 0.02, 0.012, H - 0.1, 0.002), [0, D / 2 - 0.006, H / 2]))
        const rails = merge(...[-1, 1].map((s) => moved(box(0.022, 0.012, H - 0.12, 0.002), [s * (inner / 2 + 0.0165), -D / 2 + 0.056, H / 2])))
        const feet = merge(...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => moved(spun([[0, 0], [0.026, 0], [0.026, 0.008], [0.01, 0.012], [0.01, 0.034], [0, 0.034]], 0.002, 20), [sx * 0.25, sy * 0.44, 0]))))
        const y = -D / 2 + 0.05, cases: Piece[] = [], trays: Piece[] = [], bays: Piece[] = [], ears: Piece[] = [], vents: Piece[] = []
        for (let k = 0; k < count; k++) {
            const z = zOf(k), kind = Math.floor(hash(k * 3.3 + 2) * 3), h = unit - 0.005
            cases.push(moved(box(inner, D - 0.14, h, 0.002), [0, 0.03, z]))
            ears.push(...[-1, 1].map((s) => moved(box(0.016, 0.018, h * 0.8, 0.002), [s * (inner / 2 + 0.002), y - 0.006, z])))
            if (kind === 0 || kind === 1) {
                // Drives in trays, with a handle each.
                const n = kind === 0 ? 12 : 8, w = (inner - 0.075) / n
                for (let i = 0; i < n; i++) { const x = -inner / 2 + 0.018 + (i + 0.5) * w; bays.push(moved(box(w * 0.94, 0.006, h * 0.86), [x, y + 0.004, z])); trays.push(moved(box(w * 0.82, 0.01, h * 0.74, 0.0012), [x, y - 0.003, z]), moved(box(w * 0.3, 0.005, h * 0.46), [x - w * 0.18, y - 0.0095, z - h * 0.06])) }
            } else {
                for (let i = 0; i < 46; i++) vents.push(moved(box(0.0042, 0.006, h * 0.62), [-inner / 2 + 0.018 + i * 0.0079, y - 0.001, z]))
                trays.push(moved(box(0.052, 0.008, h * 0.62, 0.0015), [inner / 2 - 0.04, y - 0.003, z]))
            }
        }
        // The lights: the number of each one is in its texture place.
        const dots: Mesh3D[] = [], rest = room - unit * count, blanks = Math.max(0, Math.floor(rest / 0.0445))
        for (let k = 0; k < blanks; k++) cases.push(moved(box(inner + 0.02, 0.012, 0.0415, 0.002), [0, y + 0.002, top - unit * count - (k + 0.5) * rest / Math.max(1, blanks)]))
        for (let k = 0; k < count; k++) for (let i = 0; i < 6; i++) {
            const x = inner / 2 - 0.03 + (i % 3) * 0.0095, z = zOf(k) + (i < 3 ? 0.008 : -0.008), dot = merge(moved(box(0.0046, 0.002, 0.0046), [x, y - 0.0072, z])), uv = dot.uv
            for (let q = 0; q < uv.length; q += 2) { uv[q] = k; uv[q + 1] = i }
            dots.push(dot)
        }
        return { posts, body, rails, feet, cases: merge(...cases), trays: merge(...trays), bays: merge(...bays), ears: merge(...ears), vents: merge(...vents), dots: merge(...dots) }
    })
    const alarmNow = (v: number | null): number | null => { if (v !== null && !(Number.isInteger(v) && v >= 1 && v <= count)) throw new Error(`prop3d.serverRack: alarm is ${shown(v)}. Give the number of a machine from 1, at the top, to ${count}, or null`); return v }
    if (o.alarm !== undefined && typeof o.alarm !== 'function') alarmNow(o.alarm)
    const alarm = (t: number) => (o.alarm === undefined ? null : alarmNow(read(o.alarm, t))), on: readonly [number, number, number] = [1, 1, 1], off: readonly [number, number, number] = [0.03, 0.03, 0.03], red: readonly [number, number, number] = [9, 0.18, 0.12], amber: readonly [number, number, number] = [5, 0.9, 0.15]
    const lights = part3d(m.dots, { color: o.light ?? '#3dff9a', rough: 1, metal: 1, glow: 2.6, shadow: false, texture: (u, v, t) => {
        const k = Math.round(u), i = Math.round(v), bad = alarm(t)
        if (bad !== null && bad === k + 1) return (t * 2.4) % 1 < 0.6 ? red : off
        if (i === 0) return on
        const speed = 2 + 6 * hash(k * 7 + i * 3 + seed), busy = hash(k * 17 + i * 5 + Math.floor(t * speed + hash(k + i * 9) * 8) * 31 + seed * 3) < load(t)
        return busy ? (i === 4 ? amber : on) : off
    } })
    return new Prop3D('serverRack', [W, D, H], [
        part3d(m.body, painted('#444a54', 0.5)), part3d(m.posts, painted('#4d545f', 0.45)), part3d(m.rails, brushed('#8b9097', 0.42, 80)), part3d(m.feet, steel(0.5, '#7d8288')), part3d(m.cases, painted('#5d646f', 0.5)), part3d(m.bays, { color: '#0c0d10', rough: 0.9 }), part3d(m.trays, plastic('#858d99', 0.45)), part3d(m.vents, { color: '#0e0f12', rough: 0.9 }), part3d(m.ears, steel(0.36, '#a3a8ae')), lights,
    ], o, { front: [0, -D / 2, H / 2], top: [0, 0, H], ...Object.fromEntries(Array.from({ length: count }, (_, k) => [`server ${k + 1}`, [0, -D / 2 + 0.04, zOf(k)] as Vec3])) })
}

// ── Screens ─────────────────────────────────────────────────────────────────

const KEYS = (() => {
    // Rows of keys: how wide each one is, in keys.
    const rows = [[1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2], [1.5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.5], [1.75, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.25], [2.25, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.75], [1.25, 1.25, 1.25, 6.25, 1.25, 1.25, 1.25, 1.25]]
    const out: { x: number; row: number; wide: number; index: number }[] = []
    rows.forEach((row, r) => { let x = 0; for (const w of row) { out.push({ x: x + w / 2 - 7.5, row: r, wide: w, index: out.length }); x += w } })
    return out
})()
/** How many keys a keyboard has. */
export const KEY_COUNT = KEYS.length

export interface LaptopOptions extends PropOptions {
    /** How far it is open: 0 is closed, and 1 is open at 110 degrees. Defaults to 1. */
    open?: Moving<number>
    /** What its screen shows. Defaults to 'code'. */
    screen?: ScreenContent
    /** The color of the case. */
    color?: ColorInput
}
/** A laptop. */
export function laptop(options?: LaptopOptions): Prop3D {
    const o = checked('laptop', options, ['open', 'screen', 'color']), open = amount('laptop', 'open', o.open, 1, 0, 1, 'a number from 0, closed, to 1, open')
    const W = 0.31, D = 0.22, B = 0.0095, L = 0.0048, hinge: Vec3 = [0, D / 2 - 0.006, B + L / 2]
    const m = once('laptop', () => {
        const base = merge(moved(slab(W, D, B, 0.012, 0.0032, 6), [0, 0, 0.0012])), pitch = 0.0186, keys = merge(...KEYS.map((k) => moved(box(k.wide * pitch - 0.0026, pitch - 0.0026, 0.0016, 0.0006), [k.x * pitch, 0.058 - k.row * pitch, B + 0.0014])), ...Array.from({ length: 14 }, (_, i) => moved(box(pitch * 1.07 - 0.0026, 0.0078, 0.0016, 0.0006), [(i - 6.5) * pitch * 1.07, 0.0716, B + 0.0014])))
        const well = merge(moved(slab(15 * pitch + 0.004, 0.108, 0.0004, 0.003, 0.0001, 3), [0, 0.0255, B + 0.001])), pad = merge(moved(slab(0.122, 0.074, 0.0004, 0.006, 0.0001, 4), [0, -0.0665, B + 0.00105]))
        const feet = merge(...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => moved(slab(0.016, 0.016, 0.0014, 0.007, 0.0003), [sx * 0.128, sy * 0.088, 0]))))
        const lid = merge([slab(W, D - 0.008, L, 0.012, 0.0018, 6), pose3d({ at: [0, 0, -L / 2] })]), bezel = merge([slab(W - 0.008, D - 0.016, 0.0003, 0.008, 0.0001, 5), pose3d({ at: [0, 0, 0] })]), bar = tube([[-0.105, 0, 0], [0.105, 0, 0]], 0.0052, { sides: 14 }), eye = disc(0.0018, 14), mark = merge([ringOf(0.0105, 0.0011, 32, 6), pose3d({ scale: [1, 1, 0.2] })])
        return { base, keys, well, pad, feet, lid, bezel, bar, eye, mark }
    })
    const aluminum: Material3D = { color: o.color ?? '#b5b9bf', metal: 0.85, rough: 0.42, texture: (u, v) => 0.97 + 0.05 * tile(u * 5, v * 5) }, sw = W - 0.016, sh = D - 0.034
    // The lid lies on the base when it is closed. Its inner side is then under it.
    const lid = rig3d([
        part3d(m.lid, aluminum), part3d(m.bezel, { color: '#0c0d10', rough: 0.25 }, pose3d({ at: [0, 0, -L / 2 - 0.0002] })), screenPart('laptop', o.screen, 'code', sw, sh, pose3d({ at: [0, -0.001, -L / 2 - 0.0008], turn: [Math.PI / 2, 0, 0] })),
        part3d(m.eye, { color: '#2b3038', rough: 0.1 }, pose3d({ at: [0, -D / 2 + 0.009, -L / 2 - 0.0008], turn: [Math.PI, 0, 0] })), part3d(m.mark, { color: '#e9ebee', metal: 1, rough: 0.2 }, pose3d({ at: [0, 0, L / 2 + 0.0001] })),
    ], (t) => pose3d({ at: hinge, turn: [-open(t) * 110 / 180 * Math.PI, 0, 0] }, { at: [0, -(D - 0.008) / 2, 0] }))
    return new Prop3D('laptop', [W, 0.29, 0.211], [part3d(m.base, aluminum), part3d(m.well, { color: '#16181c', rough: 0.6 }), part3d(m.keys, plastic('#3a3e46', 0.6)), part3d(m.pad, { color: '#a4a8ae', metal: 0.7, rough: 0.35 }), part3d(m.feet, rubber), part3d(m.bar, plastic('#1c1e22', 0.4), pose3d({ at: hinge })), lid], o, {
        keys: [0, 0.026, B + 0.003], 'left hand': [-0.075, 0.015, B + 0.055], 'right hand': [0.075, 0.015, B + 0.055], screen: (t) => { const a = open(t) * 110 / 180 * Math.PI; return [0, hinge[1] - Math.cos(a) * D / 2, hinge[2] + Math.sin(a) * D / 2] },
    })
}
export interface MonitorOptions extends PropOptions {
    /** What it shows. Defaults to 'code'. */
    screen?: ScreenContent
    /** The width of the panel in meters. Defaults to 0.61. */
    width?: number
}
/** A monitor on its stand. */
export function monitor(options?: MonitorOptions): Prop3D {
    const o = checked('monitor', options, ['screen', 'width']), W = o.width ?? 0.61
    if (!(Number.isFinite(W) && W >= 0.3 && W <= 3)) throw new Error(`prop3d.monitor: width is ${shown(W)}. Give a width in meters from 0.3 to 3`)
    const H = W * 9 / 16 + 0.014, z0 = 0.12, mid = z0 + H / 2, m = once(`monitor ${W}`, () => {
        const up = (mesh: Mesh3D, at: Vec3): Piece => [mesh, pose3d({ at, turn: [Math.PI / 2, 0, 0] })]
        return {
            panel: merge(up(slab(W, H, 0.014, 0.006, 0.003), [0, 0.007, mid])), bulge: merge(up(slab(W * 0.6, H * 0.55, 0.024, 0.03, 0.012), [0, 0.028, mid])), chin: merge(moved(box(W - 0.01, 0.002, 0.0035, 0.0008), [0, -0.0072, z0 + 0.0065])),
            neck: merge(loft([[0.0, 0.05, 0.012], [0.1, 0.034, 0.012], [0.27, 0.03, 0.012]].map(([z, w, d]) => Array.from({ length: 20 }, (_, k) => { const a = k / 20 * TAU, c = Math.cos(a), s = Math.sin(a), q = Math.pow(Math.pow(Math.abs(c), 4) + Math.pow(Math.abs(s), 4), -0.25); return [c * q * w!, s * q * d! + 0.06 - z! * 0.12, z! + 0.01] as Vec3 })))), foot: merge(moved(slab(0.24, 0.17, 0.009, 0.03, 0.003, 8), [0, 0.045, 0])), led: merge(moved(slab(0.012, 0.0016, 0.001, 0.0008, 0.0003), [W / 2 - 0.04, -0.008, z0 + 0.004], [Math.PI / 2, 0, 0])),
        }
    })
    return new Prop3D('monitor', [W, 0.17, z0 + H], [part3d(m.panel, plastic('#2e3238', 0.4)), part3d(m.bulge, plastic('#3a3e46', 0.5)), part3d(m.chin, steel(0.4, '#6f757d')), screenPart('monitor', o.screen, 'code', W - 0.014, H - 0.02, pose3d({ at: [0, -0.0075, mid + 0.002] })), part3d(m.neck, brushed('#a0a5ac', 0.38, 30)), part3d(m.foot, brushed('#a0a5ac', 0.4, 60)), part3d(m.led, lit('#7fffd0', 1.5))], o, { screen: [0, -0.01, mid] })
}
export interface KeyboardOptions extends PropOptions {
    /** How far a key is down, from 0 to 1, for the number of the key and the time. The keys count from the top left, from 0 to 60. */
    press?: (key: number, time: number) => number
    color?: ColorInput
    /** The color of the keys at the edges. */
    accent?: ColorInput
    /** A cable at its back. Defaults to false. */
    cable?: boolean
}
/** A keyboard with keys that go down. */
export function keyboard(options?: KeyboardOptions): Prop3D {
    const o = checked('keyboard', options, ['press', 'color', 'accent', 'cable']), pitch = 0.01905, W = 15 * pitch + 0.014, D = 5 * pitch + 0.014
    const cap = (wide: number, row: number): Mesh3D => once(`key ${wide} ${row}`, () => {
        // A cap is wider at its foot, and its top is a dish that leans to the hand.
        const foot = [wide * pitch - 0.0012, pitch - 0.0012], top = [wide * pitch - 0.0064, pitch - 0.0056], lean = [0.12, 0.05, -0.02, -0.07, -0.07][row]!, high = [0.0092, 0.0082, 0.0078, 0.0082, 0.008][row]!
        const ring = (k: number, z: number): Vec3[] => { const w = lerp(foot[0]!, top[0]!, k) / 2, d = lerp(foot[1]!, top[1]!, k) / 2, r = lerp(0.0012, 0.0024, k), out: Vec3[] = []; for (const [sx, sy, from] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]] as const) for (let j = 0; j <= 3; j++) { const a = (from + j / 3) * Math.PI / 2, y = sy * (d - r) + Math.sin(a) * r; out.push([sx * (w - r) + Math.cos(a) * r, y + k * 0.0006, z - (k > 0.5 ? y * lean : 0)]) } return out }
        const inner = ring(1, high).map(([x, y, z]): Vec3 => [x * (1 - 0.0012 / Math.max(0.004, foot[0]! / 2)), y * 0.86, z + 0.0004])
        return loft([ring(0, 0), ring(0.06, 0.0014), ring(0.86, high - 0.0012), ring(1, high), inner])
    })
    const z = 0.0135, at = (k: (typeof KEYS)[number], down: number): Pose3D => pose3d({ at: [k.x * pitch, (2 - k.row) * pitch, z + (2 - Math.abs(k.row - 2)) * -0.0003 - down * 0.0036] }), edge = (k: (typeof KEYS)[number]) => k.wide > 1.1 && k.wide < 6, body = o.color ?? '#e6e3dc', accent = o.accent ?? '#5e6b7d'
    const { press } = o, down = (key: number, t: number): number => { const v = press!(key, t); if (!Number.isFinite(v)) throw new Error(`prop3d.keyboard: press gives ${shown(v)} for the key ${key}. Give how far it is down, from 0 to 1`); return clamp(v) }
    if (press !== undefined && typeof press !== 'function') throw new Error(`prop3d.keyboard: press is ${shown(press)}. Give a function of the key and the time that says how far it is down, such as (key, t) => (key === 30 ? 1 : 0)`)
    const capOf = (k: (typeof KEYS)[number]) => plastic(edge(k) ? accent : body, 0.55)
    const keys = press ? KEYS.map((k) => part3d(cap(k.wide, k.row), capOf(k), (t) => at(k, down(k.index, t)))) : [true, false].map((side) => part3d(once(`keys ${side}`, () => merge(...KEYS.filter((k) => edge(k) === side).map((k) => [cap(k.wide, k.row), at(k, 0)] as const))), plastic(side ? accent : body, 0.55)))
    const m = once('keyboard', () => ({ base: merge(moved(slab(W, D, 0.0155, 0.008, 0.0028, 6), [0, 0, 0.003])), plate: merge(moved(slab(W - 0.01, D - 0.01, 0.0005, 0.004, 0.0001), [0, 0, 0.0184])), feet: merge(...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => moved(slab(0.018, 0.01, 0.0035, 0.003, 0.0006), [sx * (W / 2 - 0.025), sy * (D / 2 - 0.014), 0])))), cable: tube(way([[0.06, D / 2 - 0.002, 0.011], [0.06, D / 2 + 0.03, 0.006], [0.075, D / 2 + 0.08, 0.0026], [0.06, D / 2 + 0.14, 0.0026], [0.09, D / 2 + 0.22, 0.0026]], 8), 0.0024, { sides: 8 }) }))
    return new Prop3D('keyboard', [W, o.cable ? D + 0.22 : D, 0.0245], [part3d(m.base, plastic('#4a4f58', 0.5)), part3d(m.plate, plastic('#17191d', 0.6)), part3d(m.feet, rubber), ...(o.cable ? [part3d(m.cable, rubber)] : []), ...keys], o, { keys: [0, 0, 0.026], 'left hand': [-0.08, -0.02, 0.07], 'right hand': [0.08, -0.02, 0.07] })
}
export interface PhoneOptions extends PropOptions {
    /** What it shows. Defaults to 'chat'. */
    screen?: ScreenContent
    color?: ColorInput
}
/** A phone that stands, with its screen to the front. Its foot is at the origin. */
export function phone(options?: PhoneOptions): Prop3D {
    const o = checked('phone', options, ['screen', 'color']), W = 0.0715, H = 0.1475, T = 0.008, up = (mesh: Mesh3D, at: Vec3): Piece => [mesh, pose3d({ at, turn: [Math.PI / 2, 0, 0] })]
    const m = once('phone', () => ({
        body: merge(up(slab(W, H, T, 0.0125, 0.0024, 8), [0, T / 2, H / 2])), front: merge(up(slab(W - 0.0026, H - 0.0026, 0.0003, 0.0112, 0.0001, 8), [0, -T / 2 + 0.0002, H / 2])), bump: merge(up(slab(0.034, 0.036, 0.0022, 0.009, 0.0008, 6), [-0.0145, T / 2 + 0.0018, H - 0.027])), lens: merge(...[[-0.0215, H - 0.0195], [-0.0215, H - 0.0345], [-0.0075, H - 0.027]].map(([x, z]) => [spun([[0.0062, 0], [0.0062, 0.0012], [0.0052, 0.0017], [0.0048, 0.0011], [0, 0.0011]], 0.0003, 24), pose3d({ at: [x!, T / 2 + 0.0017, z!], turn: [-Math.PI / 2, 0, 0] })] as const)), side: merge(moved(box(0.0012, 0.0026, 0.016, 0.0004), [W / 2 + 0.0002, 0, 0.1]), moved(box(0.0012, 0.0026, 0.01, 0.0004), [-W / 2 - 0.0002, 0, 0.108]), moved(box(0.0012, 0.0026, 0.01, 0.0004), [-W / 2 - 0.0002, 0, 0.095])), eye: merge(up(slab(0.0155, 0.0046, 0.0003, 0.0022, 0.0001, 6), [0, -T / 2 - 0.0005, H - 0.0105])),
    }))
    return new Prop3D('phone', [0.0735, 0.0117, H], [part3d(m.body, { color: o.color ?? '#5d6675', metal: 0.6, rough: 0.35 }), part3d(m.side, steel(0.35, '#8b929c')), part3d(m.front, { color: '#08090b', rough: 0.12 }), part3d(m.bump, { color: o.color ?? '#5d6675', metal: 0.5, rough: 0.25 }), part3d(m.lens, { color: '#14161b', rough: 0.12, metal: 0.3 }), screenPart('phone', o.screen, 'chat', W - 0.0062, H - 0.0062, pose3d({ at: [0, -T / 2 - 0.0003, H / 2] }), 0.0092), part3d(m.eye, { color: '#050506', rough: 0.2 })], o, { screen: [0, -T / 2, H / 2], middle: [0, 0, H * 0.4] })
}

// ── Robots ──────────────────────────────────────────────────────────────────

export interface RobotArmOptions extends PropOptions {
    /** A point of the scene that its hand goes to. */
    reach?: Moving<Vec3>
    /** The turns of its joints in radians, in place of `reach`: the base, the shoulder, the elbow and the wrist. */
    joints?: Moving<readonly [number, number, number, number]>
    /** How far its hand is open, from 0 to 1. */
    open?: Moving<number>
    color?: ColorInput
}
/** An arm of a factory that reaches a point. */
export function robotArm(options?: RobotArmOptions): Prop3D {
    const o = checked('robotArm', options, ['reach', 'joints', 'open', 'color']), open = amount('robotArm', 'open', o.open, 0.6, 0, 1, 'a number from 0, closed, to 1, open')
    const S = 0.34, A = 0.44, F = 0.4, HANDLONG = 0.2
    const m = once('robot arm', () => {
        const joint = (r: number, w: number): Mesh3D => merge([spun([[0, -w / 2], [r * 0.86, -w / 2], [r, -w / 2 + r * 0.16], [r, w / 2 - r * 0.16], [r * 0.86, w / 2], [0, w / 2]], r * 0.12, 40), pose3d({ turn: [0, Math.PI / 2, 0] })])
        const cap = (r: number, x: number): Piece => [spun([[r, 0], [r, 0.006], [r * 0.8, 0.012], [r * 0.4, 0.012], [r * 0.34, 0.016], [0, 0.016]], 0.002, 32), pose3d({ at: [x, 0, 0], turn: [0, Math.sign(x) * Math.PI / 2, 0] })]
        const link = (long: number, w0: number, w1: number, d0: number, d1: number): Mesh3D => loft([0, 0.12, 0.3, 0.6, 0.88, 1].map((u) => Array.from({ length: 24 }, (_, k) => { const a = k / 24 * TAU, c = Math.cos(a), s = Math.sin(a), q = Math.pow(Math.pow(Math.abs(c), 3.4) + Math.pow(Math.abs(s), 3.4), -1 / 3.4), waist = 1 - 0.14 * Math.sin(Math.PI * u); return [c * q * lerp(w0, w1, u) * waist, s * q * lerp(d0, d1, u) * waist, u * long] as Vec3 })))
        const finger = merge(moved(box(0.018, 0.022, 0.05, 0.003), [0, 0, 0.025]), moved(box(0.013, 0.026, 0.055, 0.003), [0.005, 0, 0.072], [0, -0.16, 0]))
        return {
            foot: spun([[0, 0], [0.17, 0], [0.17, 0.022], [0.13, 0.03], [0.115, 0.045], [0.115, 0.11], [0.1, 0.12], [0, 0.12]], 0.006, 56), bolts: merge(...Array.from({ length: 8 }, (_, k) => { const a = k / 8 * TAU; return moved(spun([[0, 0], [0.011, 0], [0.011, 0.007], [0.008, 0.01], [0, 0.01]], 0.001, 12), [Math.cos(a) * 0.15, Math.sin(a) * 0.15, 0.024]) })),
            turret: merge(spun([[0, 0.12], [0.105, 0.12], [0.108, 0.13], [0.108, 0.17], [0.095, 0.185], [0, 0.185]], 0.004, 48), [link(0.2, 0.075, 0.062, 0.085, 0.07), pose3d({ at: [0, 0.01, 0.17] })]), shoulder: joint(0.085, 0.2), caps1: merge(cap(0.06, 0.1), cap(0.06, -0.1)), upper: merge([link(A, 0.06, 0.05, 0.07, 0.052), pose3d({})]), elbow: joint(0.066, 0.17), caps2: merge(cap(0.047, 0.085), cap(0.047, -0.085)), fore: link(F * 0.82, 0.05, 0.036, 0.055, 0.038), wrist: joint(0.044, 0.12), caps3: merge(cap(0.03, 0.06), cap(0.03, -0.06)),
            neck: spun([[0, -0.05], [0.04, -0.05], [0.04, 0.03], [0.032, 0.045], [0, 0.045]], 0.004, 32), tool: merge(spun([[0, 0.02], [0.034, 0.02], [0.034, 0.062], [0.03, 0.068], [0, 0.068]], 0.003, 32), moved(box(0.115, 0.04, 0.022, 0.004), [0, 0, 0.08])), finger,
            hose: tube(way([[0.03, 0.06, 0.04], [0.045, 0.085, 0.1], [0.045, 0.08, 0.24], [0.04, 0.075, 0.36], [0.03, 0.05, 0.41]], 8), 0.0095, { sides: 10 }), ring: ringOf(0.11, 0.004, 48, 6),
        }
    })
    // The three turns that bring the hand to a point: the wrist keeps it upright.
    let prop: Prop3D | null = null
    const solve = (t: number): readonly [number, number, number, number] => {
        if (o.joints !== undefined) { const j = read(o.joints, t); if (!Array.isArray(j) || j.length !== 4 || !j.every(Number.isFinite)) throw new Error(`prop3d.robotArm: joints are ${shown(j)}. Give four turns in radians: the base, the shoulder, the elbow and the wrist`); return j as unknown as readonly [number, number, number, number] }
        if (o.reach === undefined) return [-0.5, 0.2, 1.3, 1.5]
        const goal = read(o.reach, t)
        if (!Array.isArray(goal) || goal.length !== 3 || !goal.every(Number.isFinite)) throw new Error(`prop3d.robotArm: reach is ${shown(goal)}. Give a point of the scene [x, y, z]`)
        const p = prop!.place(t), k = 1 / (p[0] * p[0] + p[4] * p[4] + p[8] * p[8]), q = [goal[0]! - p[3], goal[1]! - p[7], goal[2]! - p[11]], x = (p[0] * q[0]! + p[4] * q[1]! + p[8] * q[2]!) * k, y = (p[1] * q[0]! + p[5] * q[1]! + p[9] * q[2]!) * k, z = (p[2] * q[0]! + p[6] * q[1]! + p[10] * q[2]!) * k
        const base = Math.atan2(x, -y), flat = Math.hypot(x, y), w = [flat, z + HANDLONG - S], far = clamp(Math.hypot(w[0]!, w[1]!), Math.abs(A - F) + 0.02, (A + F) * 0.999), up = Math.atan2(w[0]!, w[1]!), a = Math.acos(clamp((A * A + far * far - F * F) / (2 * A * far), -1, 1)), e = Math.PI - Math.acos(clamp((A * A + F * F - far * far) / (2 * A * F), -1, 1))
        return [base, up - a, e, Math.PI - (up - a) - e]
    }
    const paint: Material3D = { color: o.color ?? '#e8862e', rough: 0.4 }, dark = plastic('#565d68', 0.5), metal = steel(0.32, '#b9bec4')
    const fingers = [1, -1].map((s) => part3d(m.finger, dark, (t) => pose3d({ at: [s * (0.012 + 0.032 * open(t)), 0, 0.088], turn: [0, 0, s > 0 ? Math.PI : 0] })))
    const hand = rig3d([part3d(m.wrist, dark), part3d(m.caps3, metal), part3d(m.tool, metal), ...fingers], (t) => pose3d({ at: [0, 0, F], turn: [solve(t)[3], 0, 0] }))
    const fore = rig3d([part3d(m.elbow, dark), part3d(m.caps2, metal), part3d(m.fore, paint), part3d(m.neck, dark, pose3d({ at: [0, 0, F * 0.86] })), hand], (t) => pose3d({ at: [0, 0, A], turn: [solve(t)[2], 0, 0] }))
    const upper = rig3d([part3d(m.shoulder, dark), part3d(m.caps1, metal), part3d(m.upper, paint), part3d(m.hose, rubber), fore], (t) => pose3d({ at: [0, 0, S], turn: [solve(t)[1], 0, 0] }))
    const tip = (t: number): Vec3 => { const [b, s, e, w] = solve(t), a1 = s, a2 = s + e, a3 = a2 + w, r = A * Math.sin(a1) + F * Math.sin(a2) + HANDLONG * Math.sin(a3), z = S + A * Math.cos(a1) + F * Math.cos(a2) + HANDLONG * Math.cos(a3); return [Math.sin(b) * r, -Math.cos(b) * r, z] }
    prop = new Prop3D('robotArm', [0.48, 0.66, 0.85], [part3d(m.foot, painted('#666d78', 0.5)), part3d(m.bolts, metal), rig3d([part3d(m.turret, paint), part3d(m.ring, metal, pose3d({ at: [0, 0, 0.124] })), upper], (t) => pose3d({ turn: [0, 0, solve(t)[0]] }))], o, { hand: tip })
    prop.remake = () => robotArm(options)
    return prop
}
export interface RobotOptions extends PropOptions {
    /** How far its head is turned to its left, in radians. */
    head?: Moving<number>
    /** How high each arm is, from 0, down, to 1, up. One number, or the left and the right one. */
    arms?: Moving<number | readonly [number, number]>
    /** The color of its eyes. */
    eyes?: ColorInput
    /** How far its wheels have rolled, in meters. */
    roll?: Moving<number>
    /** 'happy' smiles with its eyes, and 'sleep' closes them. Defaults to 'open'. */
    mood?: Moving<'open' | 'happy' | 'sleep'>
    color?: ColorInput
}
/** A small robot with a face of light. It is 0.52 m high. */
export function robot(options?: RobotOptions): Prop3D {
    const o = checked('robot', options, ['head', 'arms', 'eyes', 'roll', 'mood', 'color']), headTurn = amount('robot', 'head', o.head, 0, -1e6, 1e6, 'a turn in radians'), rolled = amount('robot', 'roll', o.roll, 0, -1e7, 1e7, 'a length in meters'), roll = (t: number) => rolled(t) / 0.075
    const arms = (t: number, side: 0 | 1) => { const v = read(o.arms ?? 0.12, t), n = Array.isArray(v) ? v[side] : v; if (!Number.isFinite(n)) throw new Error(`prop3d.robot: arms is ${shown(v)}. Give a number from 0 to 1, or two of them for the left and the right arm`); return n as number }
    const soft = (w: number, d: number, p = 2.6) => Array.from({ length: 32 }, (_, k): [number, number] => { const a = k / 32 * TAU, c = Math.cos(a), s = Math.sin(a), q = Math.pow(Math.pow(Math.abs(c), p) + Math.pow(Math.abs(s), p), -1 / p); return [c * q * w, s * q * d] })
    const m = once('robot', () => {
        const egg = (rows: readonly (readonly [z: number, w: number, d: number])[], p?: number) => loft(rows.map(([z, w, d]) => soft(w, d, p).map(([x, y]): Vec3 => [x, y, z])))
        const dome = (low: number, high: number, w: number, d: number, n: number) => Array.from({ length: n + 1 }, (_, k) => { const u = k / n, a = -Math.PI / 2 + u * Math.PI, c = Math.pow(Math.max(0, Math.cos(a)), 0.62); return [lerp(low, high, 0.5 + 0.5 * Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), 0.8)), Math.max(0.0005, w * c), Math.max(0.0005, d * c)] as const })
        const wheel = spun([[0.02, -0.02], [0.062, -0.02], [0.073, -0.012], [0.075, 0], [0.073, 0.012], [0.062, 0.02], [0.02, 0.02]], 0.004, 40), treads = merge(...Array.from({ length: 22 }, (_, k) => { const a = k / 22 * TAU; return moved(box(0.006, 0.006, 0.034, 0.001), [Math.cos(a) * 0.0748, Math.sin(a) * 0.0748, 0], [0, 0, a]) }))
        const arm = merge(tube(way([[0, 0, 0], [0.014, -0.004, -0.04], [0.02, -0.014, -0.085]], 6), (u) => 0.0155 - 0.002 * u, { sides: 14 }), moved(ball(0.0165, { sides: 18, rings: 10 }), [0, 0, 0])), glove = merge(...[-1, 0, 1].map((k) => moved(tube([[0, 0, 0], [0.004 * k, -0.006, -0.018], [0.003 * k, -0.018, -0.03]], (u) => 0.0075 - 0.0015 * u, { sides: 12 }), [0.02 + 0.011 * k, -0.014, -0.094])), ...[-1, 0, 1].map((k) => moved(ball(0.006, { sides: 12, rings: 8 }), [0.02 + 0.014 * k, -0.032, -0.124])), moved(ball(0.02, { sides: 18, rings: 10 }), [0.02, -0.014, -0.09]))
        // The visor lies on the front of the head: from its middle to its rim, a little before the head.
        const visor = sheet((u, v): Vec3 => {
            const a = u * TAU, side = (q: number) => Math.sign(q) * Math.pow(Math.abs(q), 2 / 3), X = side(Math.cos(a)) * v * 0.096, Z = side(Math.sin(a)) * v * 0.054
            const up = Math.pow(Math.min(1, Math.abs(Z) / 0.085), 1 / 0.8), c = Math.pow(Math.max(0, 1 - up * up), 0.31), out = 0.095 * c * Math.pow(Math.max(0.02, 1 - Math.pow(Math.abs(X) / (0.13 * c), 2.6)), 1 / 2.6)
            return [X, -out - lerp(0.0045, 0.002, Math.pow(v, 6)), Z]
        }, 72, 14)
        for (let k = 0; k < visor.p.length / 3; k++) {
            visor.uv[k * 2] = visor.p[k * 3]! / 0.192 + 0.5; visor.uv[k * 2 + 1] = visor.p[k * 3 + 2]! / 0.108 + 0.5
            // Its inner points and its rim have no direction of their own in a sheet: they look to the front.
            const n = unit3([visor.p[k * 3]! * 5, -1, visor.p[k * 3 + 2]! * 6])
            visor.n[k * 3] = n[0]; visor.n[k * 3 + 1] = n[1]; visor.n[k * 3 + 2] = n[2]
        }
        return { body: egg(dome(0.085, 0.29, 0.105, 0.088, 14), 2.4), head: egg(dome(-0.085, 0.085, 0.13, 0.095, 16), 2.6), visor, neck: spun([[0.034, -0.02], [0.034, 0.02], [0.028, 0.03]], 0.003, 24), wheel, treads, hub: spun([[0.03, 0], [0.028, 0.005], [0.01, 0.008], [0, 0.008]], 0.002, 28), arm, glove, ears: merge(...[1, -1].map((s) => [spun([[0.027, 0], [0.027, 0.012], [0.02, 0.018], [0, 0.018]], 0.003, 28), pose3d({ at: [s * 0.126, 0, 0], turn: [0, s * Math.PI / 2, 0] })] as const)), mast: merge(tube([[0, 0.01, 0.082], [0, 0.01, 0.125]], 0.0035, { sides: 10 })), bulb: ball(0.0105, { sides: 18, rings: 10 }), panel: sheet((u, v): Vec3 => { const x = (u - 0.5) * 0.07, z = 0.185 + (v - 0.5) * 0.045; return [x, -0.0885 * Math.pow(1 - Math.pow(Math.abs(x) / 0.106, 2.4), 1 / 2.4) - 0.0012, z] }, 8, 4) }
    })
    const shell: Material3D = { color: o.color ?? '#e9e6df', rough: 0.36 }, dark = plastic('#555c66', 0.45), eyes = o.eyes ?? '#7fe9ff'
    const mood = (t: number) => { const v = read(o.mood ?? 'open', t); return oneOf('robot', 'mood', v, 'open', ['open', 'happy', 'sleep']) }
    const face: Material3D = { color: eyes, rough: 0.14, metal: 0.4, glow: 1.6, texture: (u, v, t) => {
        // Two eyes of light. They blink.
        const x = (Math.abs(u - 0.5) - 0.2) * 0.192, z = (v - 0.54) * 0.108, kind = mood(t), blink = kind === 'sleep' ? 0.1 : (t % 3.7 > 3.55 ? 0.12 : 1), on = kind === 'happy' ? (Math.abs(Math.hypot(x, z + 0.012) - 0.018) < 0.0045 && z > -0.008 ? 1 : 0) : Math.hypot(x / 0.0155, z / (0.02 * blink)) < 1 ? 1 : 0, glow = 0.18 * Math.exp(-(x * x + z * z) / 0.0007)
        return on ? 1 : [0.012 + glow * 0.2, 0.014 + glow * 0.2, 0.018 + glow * 0.25]
    } }
    const wheels = [1, -1].map((s) => rig3d([part3d(m.wheel, rubber), part3d(m.treads, rubber), part3d(m.hub, shell, pose3d({ at: [0, 0, 0.02] }))], (t) => pose3d({ at: [s * 0.107, 0.005, 0.0778], turn: [0, s * Math.PI / 2, 0] }, { turn: [0, 0, s * roll(t)] })))
    const limbs = ([0, 1] as const).map((side) => { const s = side === 0 ? 1 : -1; return rig3d([part3d(m.arm, dark), part3d(m.glove, shell)], (t) => pose3d({ at: [s * 0.104, -0.004, 0.245], turn: [-arms(t, side) * 2.5, s * -0.18, 0] }, { scale: [s, 1, 1] })) })
    const head = rig3d([part3d(m.head, shell), part3d(m.visor, face), part3d(m.ears, dark), part3d(m.mast, dark), part3d(m.bulb, lit(eyes, 1.5), pose3d({ at: [0, 0.01, 0.133] }))], (t) => pose3d({ at: [0, 0, 0.395], turn: [0, 0, headTurn(t)] }))
    return new Prop3D('robot', [0.326, 0.194, 0.54], [part3d(m.body, shell), part3d(m.panel, { color: '#2a2f37', rough: 0.4, texture: (u, v, t) => (v > 0.35 && v < 0.65 && Math.abs((u * 5) % 1 - 0.5) < 0.22 ? [1.5, 4 + 3 * (Math.floor(t * 2 + u * 5) % 5 === 0 ? 1 : 0), 5] : 1) }), part3d(m.neck, dark, pose3d({ at: [0, 0, 0.3] })), ...wheels, ...limbs, head], o, { head: [0, 0, 0.395], 'left hand': [0.125, -0.05, 0.15], 'right hand': [-0.125, -0.05, 0.15] })
}
export interface BatteryOptions extends PropOptions {
    /** How full it is, from 0 to 1. */
    charge?: Moving<number>
    /** The color of the charge. Without it, a low charge is red. */
    color?: ColorInput
}
/** A battery with a window that shows its charge. It is 0.2 m high. */
export function battery(options?: BatteryOptions): Prop3D {
    const o = checked('battery', options, ['charge', 'color']), charge = amount('battery', 'charge', o.charge, 0.75, 0, 1, 'a number from 0, empty, to 1, full'), R = 0.05, H = 0.2
    const m = once('battery', () => ({ can: spun([[0, 0], [R, 0], [R, 0.026], [R - 0.003, 0.03]], 0.004, 56), top: spun([[R - 0.003, H - 0.03], [R, H - 0.026], [R, H - 0.004], [R - 0.006, H], [0.022, H], [0.022, H + 0.012], [0.016, H + 0.014], [0, H + 0.014]], 0.004, 56), core: lathe(Array.from({ length: 25 }, (_, k) => [R - 0.011, lerp(0.03, H - 0.03, k / 24)] as const), { sides: 40 }), glass: lathe([[R - 0.002, 0.028], [R - 0.002, H - 0.028]], { sides: 56 }), ribs: merge(...Array.from({ length: 4 }, (_, k) => { const a = k / 4 * TAU + 0.4; return moved(box(0.006, 0.008, H - 0.06, 0.0015), [Math.cos(a) * (R - 0.0045), Math.sin(a) * (R - 0.0045), H / 2], [0, 0, a]) })), hoops: merge(...[0.03, H - 0.03].map((z) => moved(ringOf(R - 0.001, 0.0022, 56, 8), [0, 0, z]))) }))
    const bars = 5, fill = (v: number, t: number) => { const i = Math.floor(v * bars), b = (v * bars - i - 0.1) / 0.8; return b > 0 && b < 1 && i + b < charge(t) * bars ? 1 : 0 }
    const low: readonly [number, number, number] = [1, 0.12, 0.06], mid: readonly [number, number, number] = [1, 0.55, 0.08], full: readonly [number, number, number] = [0.16, 1, 0.34]
    return new Prop3D('battery', [R * 2, R * 2, H + 0.014], [
        part3d(m.can, { color: '#6b727d', metal: 0.8, rough: 0.35 }), part3d(m.top, { color: '#dcae5a', metal: 1, rough: 0.3 }), part3d(m.ribs, { color: '#6b727d', metal: 0.8, rough: 0.35 }), part3d(m.hoops, steel(0.3, '#b9bec4')),
        part3d(m.core, { color: o.color ?? '#ffffff', rough: 0.5, glow: 1.15, texture: (_u, v, t) => { const on = fill(v, t), c = charge(t), k = o.color ? ([1, 1, 1] as const) : c < 0.25 ? low : c < 0.5 ? mid : full; return on ? k : [0.018, 0.02, 0.024] } }), part3d(m.glass, { color: '#eef6fa', rough: 0.06, shadow: false, clear: () => 0.1 }),
    ], o, { top: [0, 0, H + 0.014] })
}
