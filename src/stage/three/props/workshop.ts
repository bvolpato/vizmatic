/** Props that work: gears, levers, dials, gauges, locks, a vault, a balance, a funnel and a belt. Sizes are in meters. */
import { clamp, lerp } from '../../numbers'
import type { ColorInput } from '../../color'
import { Prop3D, TAU, amount, ball, box, brass, brushed, checked, disc, inMeters, lathe, lit, merge, moved, once, oneOf, painted, part3d, plastic, plate, pose3d, rig3d, ringOf, rounded, sheet, shown, slab, spun, steel, tile, tube, way, whole, wood, type Material3D, type Mesh3D, type Moving, type Pose3D, type PropOptions, type Vec3 } from './kit'

type Piece = readonly [Mesh3D, Pose3D]
/** A mesh that was made around z, so that it looks to the front, which is -y. */
const toFront = (mesh: Mesh3D, at: Vec3 = [0, 0, 0]): Piece => [mesh, pose3d({ at, turn: [Math.PI / 2, 0, 0] })]
const meters = (name: string, key: string, value: number | undefined, start: number, low: number, high: number): number => {
    const v = value ?? start
    if (!(Number.isFinite(v) && v >= low && v <= high)) throw new Error(`prop3d.${name}: ${key} is ${shown(v)}. Give a length in meters from ${low} to ${high}`)
    return v
}

export interface GearOptions extends PropOptions {
    /** How many teeth it has, from 6 to 80. Defaults to 18. */
    teeth?: number
    /** The size of a tooth: the diameter of the gear over its count of teeth. Gears of one module fit each other. Defaults to 0.02. */
    module?: number
    /** How far it has turned, in turns. A neighbor turns back by its share: `spin: (t) => -t * 18 / 12`. */
    spin?: Moving<number>
    thickness?: number
    /** Spokes, from 0 for a full plate to 8. Without it, a large gear has five. */
    spokes?: number
    material?: 'steel' | 'brass' | 'iron' | 'plastic'
    color?: ColorInput
}
/**
 * A gear that stands on the ground and looks to the front. Two gears fit when their middles are `(teeth + teeth) * module / 2`
 * apart, at one height: `at: [(18 + 12) * 0.02 / 2, 0, (18 - 12) * 0.02 / 2]` for a gear with 12 teeth beside one with 18.
 */
export function gear(options?: GearOptions): Prop3D {
    const o = checked('gear', options, ['teeth', 'module', 'spin', 'thickness', 'spokes', 'material', 'color']), n = whole('gear', 'teeth', o.teeth, 18, 6, 80), size = meters('gear', 'module', o.module, 0.02, 0.0005, 1), spin = amount('gear', 'spin', o.spin, 0, -1e7, 1e7, 'a count of turns'), T = meters('gear', 'thickness', o.thickness, size * 2.6, 0.0002, 10), kind = oneOf('gear', 'material', o.material, 'steel', ['steel', 'brass', 'iron', 'plastic'])
    const R = n * size / 2, outer = R + size, root = R - 1.2 * size, spokes = whole('gear', 'spokes', o.spokes, n >= 14 ? 5 : 0, 0, 8)
    const mesh = once(`gear ${n} ${size} ${T} ${spokes}`, () => {
        // The side of a tooth is an involute, as of a real gear.
        const base = R * Math.cos(20 / 180 * Math.PI), inv = (r: number) => { const a = Math.acos(clamp(base / r, -1, 1)); return Math.tan(a) - a }, half = Math.PI / (2 * n) + inv(R), outline: [number, number][] = []
        for (let k = 0; k < n; k++) {
            const a = k / n * TAU, flank = Array.from({ length: 6 }, (_, j) => { const r = lerp(Math.max(base, root), outer, j / 5); return [r, half - inv(r)] as const }), low = Math.max(flank[0]![1], 0.001)
            outline.push([Math.cos(a - Math.PI / n) * root, Math.sin(a - Math.PI / n) * root], [Math.cos(a - low - 0.1 / n) * root, Math.sin(a - low - 0.1 / n) * root])
            for (const [r, w] of flank) outline.push([Math.cos(a - w) * r, Math.sin(a - w) * r])
            for (const [r, w] of [...flank].reverse()) outline.push([Math.cos(a + w) * r, Math.sin(a + w) * r])
            outline.push([Math.cos(a + low + 0.1 / n) * root, Math.sin(a + low + 0.1 / n) * root])
        }
        const rimIn = root - 1.6 * size, hub = Math.max(size * 1.6, R * 0.2), e = size * 0.12
        const boss = Math.min(hub * 1.5, root * 0.78), dish = Math.min(hub * 0.6, boss * 0.5)
        if (spokes === 0) return merge([plate(outline, T, e), pose3d({ at: [0, 0, -T / 2] })], ...[1, -1].map((s) => [spun([[boss, T / 2 - 0.0001], [boss, T / 2 + size * 0.25], [dish, T / 2 + size * 0.25], [dish, T / 2 + size * 0.05], [0, T / 2 + size * 0.05]], size * 0.1, 40), pose3d({ turn: [s < 0 ? Math.PI : 0, 0, 0] })] as const))
        // A rim with teeth, a hub, and arms between them.
        const web = T * 0.34, rim = flip(lathe(rounded([[rimIn + size * 0.4, -T / 2 - 0.0002], [rimIn, -T / 2], [rimIn - size * 0.3, -T / 2 + size * 0.4], [rimIn - size * 0.3, T / 2 - size * 0.4], [rimIn, T / 2], [rimIn + size * 0.4, T / 2 + 0.0002]], size * 0.1), { sides: 96 }))
        const center = spun([[hub * 0.55, -T * 0.62], [hub, -T * 0.62], [hub, T * 0.62], [hub * 0.55, T * 0.62]], size * 0.15, 48), bore = flip(lathe([[hub * 0.55, -T * 0.62], [hub * 0.55, T * 0.62]], { sides: 40 })), long = rimIn - hub * 0.9, mid = (rimIn + hub) / 2 - hub * 0.05
        const arms = Array.from({ length: spokes }, (_, k) => moved(merge([box(long, size * 1.3, web, size * 0.12), pose3d({ at: [mid, 0, 0] })], [box(long, size * 0.4, T * 0.7, size * 0.1), pose3d({ at: [mid, 0, 0] })]), [0, 0, 0], [0, 0, k / spokes * TAU]))
        return merge([plate(outline, T, e, rimIn), pose3d({ at: [0, 0, -T / 2] })], rim, center, bore, ...arms)
    })
    const look: Material3D = kind === 'steel' ? { ...brushed(o.color ?? '#a9b0b8', 0.36, 20) } : kind === 'brass' ? { ...brass(0.32), ...(o.color ? { color: o.color } : {}) } : kind === 'iron' ? painted(o.color ?? '#5c6168', 0.5) : plastic(o.color ?? '#d9763d', 0.4)
    return new Prop3D('gear', [outer * 2, spokes === 0 ? T + size * 0.5 : T * 1.24, outer * 2], [rig3d([part3d(mesh, look)], (t) => pose3d({ at: [0, 0, outer], turn: [Math.PI / 2, 0, 0] }, { turn: [0, 0, spin(t) * TAU] }))], o, { middle: [0, 0, outer] })
}
/** A mesh that looks to its other side. */
const flip = (mesh: Mesh3D): Mesh3D => ({ ...mesh, n: mesh.n.map((v) => -v) })

export interface LeverOptions extends PropOptions {
    /** Where the lever is, from 0, back, to 1, forward. */
    pull?: Moving<number>
    color?: ColorInput
}
/** A lever on a base of iron, which goes from the back to the front. */
export function lever(options?: LeverOptions): Prop3D {
    const o = checked('lever', options, ['pull', 'color']), pull = amount('lever', 'pull', o.pull, 0, 0, 1, 'a number from 0, back, to 1, forward'), L = 0.62, hub: Vec3 = [0, 0, 0.13], angle = (t: number) => lerp(-0.62, 0.62, pull(t))
    const m = once('lever', () => {
        // Two cheeks with an arc of teeth, and the lever between them.
        const arc = Array.from({ length: 25 }, (_, k): [number, number] => { const a = lerp(Math.PI * 0.2, Math.PI * 0.8, k / 24); return [Math.cos(a) * 0.17, Math.sin(a) * 0.17] }), cheek = plate([[-0.15, 0], [0.15, 0], ...arc], 0.012, 0.002), side = (x: number): Piece => [cheek, pose3d({ at: [x - 0.006, 0, 0.03], turn: [Math.PI / 2, 0, Math.PI / 2] })]
        const teeth = merge(...Array.from({ length: 17 }, (_, k) => { const a = lerp(Math.PI * 0.24, Math.PI * 0.76, k / 16); return moved(box(0.05, 0.008, 0.014, 0.002), [0, Math.cos(a) * 0.168, 0.03 + Math.sin(a) * 0.168], [a - Math.PI / 2, 0, 0]) }))
        const bolts = merge(...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => moved(spun([[0, 0], [0.012, 0], [0.012, 0.007], [0.009, 0.01], [0, 0.01]], 0.001, 6), [sx * 0.085, sy * 0.17, 0.03]))))
        const rod = tube([[0, 0, -0.03], [0, 0, 0.1], [0, 0, 0.3], [0, 0, L - 0.1]], (u) => 0.0165 - 0.005 * u, { sides: 20 }), grip = spun([[0, L - 0.15], [0.015, L - 0.15], [0.0205, L - 0.13], [0.0235, L - 0.08], [0.0215, L - 0.04], [0.0245, L - 0.02], [0.023, L - 0.004], [0.014, L], [0, L]], 0.005, 32, 4), collar = spun([[0.012, L - 0.17], [0.02, L - 0.168], [0.02, L - 0.152], [0.014, L - 0.15]], 0.002, 28)
        const latch = merge(tube(way([[0, -0.018, L - 0.03], [0, -0.042, L - 0.06], [0, -0.044, L - 0.12], [0, -0.024, L - 0.17]], 6), 0.005, { sides: 10 }), tube([[0, -0.021, L - 0.17], [0, -0.021, 0.16]], 0.0032, { sides: 8 }), moved(box(0.014, 0.014, 0.03, 0.003), [0, -0.02, 0.16]))
        const pin = merge([spun([[0, -0.052], [0.02, -0.052], [0.024, -0.048], [0.024, 0.048], [0.02, 0.052], [0, 0.052]], 0.003, 32), pose3d({ at: hub, turn: [0, Math.PI / 2, 0] })], [spun([[0.012, -0.056], [0.012, 0.056]], 0.001, 24), pose3d({ at: hub, turn: [0, Math.PI / 2, 0] })])
        return { base: merge(moved(slab(0.22, 0.4, 0.03, 0.02, 0.006), [0, 0, 0])), cheeks: merge(side(0.03), side(-0.03)), teeth, bolts, rod, grip, collar, latch, pin }
    })
    const iron = painted('#59616c', 0.5), at = (t: number): Pose3D => pose3d({ at: hub, turn: [angle(t), 0, 0] }), tip = (far: number) => (t: number): Vec3 => [0, hub[1] - Math.sin(angle(t)) * far, hub[2] + Math.cos(angle(t)) * far]
    return new Prop3D('lever', [0.22, 0.58, 0.65], [part3d(m.base, iron), part3d(m.cheeks, iron), part3d(m.teeth, brushed('#9aa0a7', 0.36)), part3d(m.bolts, steel(0.35)), part3d(m.pin, brass()), rig3d([part3d(m.rod, steel(0.26, '#c2c7cc')), part3d(m.grip, { color: o.color ?? '#b5352b', rough: 0.3 }), part3d(m.collar, brass()), part3d(m.latch, steel(0.28, '#c2c7cc'))], at)], o, { grip: tip(L - 0.075), top: tip(L) })
}
export interface DialOptions extends PropOptions {
    /** Where the knob is, from 0 to 1. */
    value?: Moving<number>
    /** How many marks are around it. Defaults to 11. */
    marks?: number
    /** Marks of this color light up to the value. */
    light?: ColorInput | null
    color?: ColorInput
}
/** A knob on a panel, with marks around it. It stands and looks to the front. */
export function dial(options?: DialOptions): Prop3D {
    const o = checked('dial', options, ['value', 'marks', 'light', 'color']), value = amount('dial', 'value', o.value, 0.35, 0, 1, 'a number from 0 to 1'), marks = whole('dial', 'marks', o.marks, 11, 2, 61), R = 0.03, S = 0.12, from = Math.PI * 1.25, sweep = Math.PI * 1.5
    const m = once(`dial ${marks}`, () => {
        // The grip of the knob has ribs.
        const knob = merge(spun([[R + 0.006, 0], [R + 0.007, 0.003], [R + 0.003, 0.006]], 0.0012, 48), ...[sheet((u, v): Vec3 => { const a = u * TAU, r = (R - 0.001 * v * 2) * (1 + 0.035 * Math.pow(Math.abs(Math.cos(a * 11)), 1.6)); return [Math.cos(a) * r, Math.sin(a) * r, 0.005 + v * 0.019] }, 176, 3)]), top = spun([[R * 1.005, 0.0235], [R * 0.985, 0.026], [R * 0.86, 0.0272], [0, 0.0262]], 0.0012, 56), line = merge(moved(slab(0.0026, 0.016, 0.0007, 0.0012, 0.0003), [0, R * 0.62, 0.0268]))
        const angle = (k: number) => from - sweep * k / (marks - 1), tick = (k: number, long: number): Piece => moved(box(0.0018, long, 0.0008, 0.0003), [Math.cos(angle(k)) * (R + 0.012 + long / 2), Math.sin(angle(k)) * (R + 0.012 + long / 2), 0.0004], [0, 0, angle(k) - Math.PI / 2]), ticks = merge(...Array.from({ length: marks }, (_, k) => tick(k, k % 5 === 0 ? 0.009 : 0.006)))
        const lamp = slab(0.0036, 0.0036, 0.0012, 0.0017, 0.0005, 4), lamps = Array.from({ length: marks }, (_, k) => merge(moved(lamp, [Math.cos(angle(k)) * (R + 0.0245), Math.sin(angle(k)) * (R + 0.0245), 0])))
        const screws = merge(...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => merge(moved(spun([[0.0042, 0], [0.004, 0.0012], [0.002, 0.0018], [0, 0.0019]], 0.0004, 20), [sx * (S / 2 - 0.009), sy * (S / 2 - 0.009), 0])))))
        return { face: slab(S, S, 0.006, 0.008, 0.0016, 5), knob, top, line, ticks, lamps, screws }
    })
    const front = (z: number, at: (t: number) => number = () => 0) => (t: number): Pose3D => pose3d({ at: [0, 0.003 - z, S / 2], turn: [Math.PI / 2, 0, 0] }, { turn: [0, 0, at(t)] }), still = (z: number) => front(z)(0), turn = front(0.006, (t) => from - Math.PI / 2 - sweep * value(t)), light = o.light === undefined ? '#ffb347' : o.light
    const lamps = light === null ? [] : m.lamps.map((mesh, k) => part3d(mesh, { color: light, rough: 1, metal: 1, glow: 2.4, shadow: false, texture: (_u, _v, t) => 0.06 + clamp((value(t) * (marks - 1) - k) * 4 + 1) }, still(0.006)))
    return new Prop3D('dial', [S, 0.033, S], [part3d(m.face, brushed(o.color ?? '#8d96a4', 0.42, 50), still(0)), part3d(m.screws, steel(0.3), still(0.006)), part3d(m.ticks, plastic('#ece9e2', 0.5), still(0.006)), ...lamps, rig3d([part3d(m.knob, plastic('#2f343b', 0.42)), part3d(m.top, brushed('#b9bec4', 0.32, 24)), part3d(m.line, lit('#ff6a3d', 0.7))], turn)], o, { knob: [0, -0.03, S / 2] })
}
export interface GaugeOptions extends PropOptions {
    /** Where the needle is, from 0 to 1. */
    value?: Moving<number>
    /** Where the red part starts, from 0 to 1, or 1 for none. Defaults to 0.78. */
    red?: number
    color?: ColorInput
}
/** A round gauge with a needle, as on a boiler. It stands and looks to the front, with its pipe at the bottom. */
export function gauge(options?: GaugeOptions): Prop3D {
    const o = checked('gauge', options, ['value', 'red', 'color']), value = amount('gauge', 'value', o.value, 0.3, 0, 1, 'a number from 0 to 1'), red = amount('gauge', 'red', o.red, 0.78, 0, 1, 'a number from 0 to 1')(0), R = 0.075, Z = 0.14, from = Math.PI * 1.25, sweep = Math.PI * 1.5
    const m = once('gauge', () => {
        const angle = (u: number) => from - sweep * u, tick = (u: number, long: number, wide: number): Piece => moved(box(wide, long, 0.0004), [Math.cos(angle(u)) * (R * 0.84 - long / 2), Math.sin(angle(u)) * (R * 0.84 - long / 2), 0], [0, 0, angle(u) - Math.PI / 2])
        const needle = merge(plate([[-0.0026, -0.018], [0.0026, -0.018], [0.0016, 0.02], [0.0005, R * 0.74], [-0.0005, R * 0.74], [-0.0016, 0.02]], 0.0012, 0.0003), [disc(0.0055, 24), pose3d({ at: [0, -0.018, 0.0006] })])
        return { body: merge(spun([[0, -0.034], [R * 0.9, -0.034], [R * 0.97, -0.026], [R, 0.0], [R, 0.006]], 0.004, 72)), ring: spun([[R * 0.985, 0.0], [R * 1.07, 0.0], [R * 1.085, 0.005], [R * 1.07, 0.0125], [R * 0.97, 0.0145], [R * 0.93, 0.009], [R * 0.93, 0.002]], 0.003, 80, 4), face: disc(R * 0.94, 72), ticks: merge(...Array.from({ length: 51 }, (_, k) => tick(k / 50, k % 10 === 0 ? 0.011 : k % 5 === 0 ? 0.008 : 0.005, k % 10 === 0 ? 0.0018 : 0.0009))), needle, cap: spun([[0, 0], [0.008, 0], [0.008, 0.003], [0.005, 0.0055], [0, 0.006]], 0.001, 32), glass: lathe(Array.from({ length: 7 }, (_, k) => [R * 0.94 * Math.cos(k / 6 * Math.PI / 2), 0.0045 * Math.sin(k / 6 * Math.PI / 2)] as const), { sides: 56 }), pipe: merge(spun([[0.011, 0.0], [0.011, 0.034], [0.017, 0.035], [0.017, 0.052], [0.012, 0.054], [0.012, 0.066]], 0.0015, 6), spun([[0.014, 0], [0.014, 0.012], [0.011, 0.014]], 0.001, 28)) }
    })
    const at = (z: number): Pose3D => pose3d({ at: [0, -z, Z], turn: [Math.PI / 2, 0, 0] }), white: readonly [number, number, number] = [1, 1, 1], band: readonly [number, number, number] = [0.72, 0.07, 0.04]
    const face: Material3D = { color: '#f1ece0', rough: 0.6, texture: (u, v) => { const r = 1 - v, a = u, pos = ((from / TAU - a) % 1 + 1) % 1 * TAU / sweep; return r > 0.9 && r < 0.965 && pos >= red && pos <= 1 ? band : white } }
    return new Prop3D('gauge', [R * 2.17, 0.049, Z + R * 1.085], [part3d(m.body, { color: o.color ?? '#dcae5e', metal: 1, rough: 0.34 }, at(0)), part3d(m.ring, { color: o.color ?? '#eabd69', metal: 1, rough: 0.24 }, at(0)), part3d(m.face, face, at(0.0022)), part3d(m.ticks, plastic('#26231f', 0.6), at(0.0026)), rig3d([part3d(m.needle, { color: '#b3261c', rough: 0.4 }), part3d(m.cap, brass(), pose3d({ at: [0, 0, 0.001] }))], (t) => pose3d({ at: [0, -0.0045, Z], turn: [Math.PI / 2, 0, 0] }, { turn: [0, 0, from - Math.PI / 2 - sweep * value(t)] })), part3d(m.pipe, brass(0.36)), part3d(m.glass, { color: '#f6fbff', rough: 0.04, shadow: false, clear: (_u, v) => 0.05 + 0.16 * (1 - v) ** 3 }, at(0.0085))], o, { middle: [0, 0, Z] })
}

// ── Locks ───────────────────────────────────────────────────────────────────

export interface KeyOptions extends PropOptions { material?: 'brass' | 'steel' | 'gold'; color?: ColorInput }
/** Where the end of the bit of a key is, from the middle of the key. */
const KEY_MIDDLE = 0.0622
/** An old key. It lies on its side along x, with its bow at the left and its bit at the right. */
export function key(options?: KeyOptions): Prop3D {
    const o = checked('key', options, ['material', 'color']), kind = oneOf('key', 'material', o.material, 'brass', ['brass', 'steel', 'gold']), L = 0.085
    const m = once('key', () => {
        const up = (mesh: Mesh3D, x: number): Piece => [mesh, pose3d({ at: [x, 0, 0], turn: [0, -Math.PI / 2, 0] })], petal = (a: number): Piece => [ringOf(0.0115, 0.0032, 32, 10), pose3d({ at: [-L - 0.0205 + Math.cos(a) * 0.0115, Math.sin(a) * 0.0115, 0] })]
        const bit = plate([[0, 0.002], [-0.019, 0.002], [-0.019, -0.021], [-0.0145, -0.021], [-0.0145, -0.0135], [-0.0115, -0.0135], [-0.0115, -0.021], [-0.0045, -0.021], [-0.0045, -0.016], [0, -0.016]], 0.0042, 0.0005)
        return merge(up(spun([[0, -0.005], [0.0038, -0.005], [0.0044, 0], [0.0044, 0.028], [0.0062, 0.03], [0.0062, 0.034], [0.0044, 0.036], [0.0044, L - 0.016], [0.0068, L - 0.014], [0.0082, L - 0.01], [0.0068, L - 0.006], [0.005, L - 0.003], [0.005, L + 0.003], [0, L + 0.003]], 0.0012, 28), 0), petal(Math.PI / 2), petal(Math.PI * 7 / 6), petal(-Math.PI / 6), [ringOf(0.0062, 0.0022, 24, 8), pose3d({ at: [-L - 0.0205, 0, 0] })], [bit, pose3d({ at: [-0.0045, -0.002, -0.0021] })])
    })
    const look: Material3D = kind === 'brass' ? { color: o.color ?? '#e0b062', metal: 1, rough: 0.34 } : kind === 'gold' ? { color: o.color ?? '#f2c35c', metal: 1, rough: 0.24 } : steel(0.32, o.color ?? '#a9afb6')
    return new Prop3D('key', [0.135, 0.049, 0.0164], [part3d(m, look, pose3d({ at: [KEY_MIDDLE, -0.002, 0.0082] }))], o, { bow: [KEY_MIDDLE - L - 0.02, -0.002, 0.0082], bit: [KEY_MIDDLE, -0.002, 0.0082] })
}
export interface LockOptions extends PropOptions {
    /** How far it is open, from 0 to 1: its bow comes up and turns. */
    open?: Moving<number>
    /** How far the key in it has turned, in turns, or null for no key. */
    key?: Moving<number> | null
    color?: ColorInput
}
/** A padlock that opens. It stands and looks to the front. */
export function lock(options?: LockOptions): Prop3D {
    const o = checked('lock', options, ['open', 'key', 'color']), open = amount('lock', 'open', o.open, 0, 0, 1, 'a number from 0, shut, to 1, open'), W = 0.056, H = 0.05, D = 0.026, r = 0.0165
    const m = once('lock', () => {
        const bow = tube([[-r, 0, -0.016], ...Array.from({ length: 17 }, (_, k): Vec3 => { const a = Math.PI - k / 16 * Math.PI; return [Math.cos(a) * r, 0, 0.027 + Math.sin(a) * r] }), [r, 0, 0.004]], 0.0048, { sides: 18 }), hole = plate([...Array.from({ length: 15 }, (_, k): [number, number] => { const a = lerp(-0.33, Math.PI + 0.33, k / 14); return [Math.cos(a) * 0.0034, Math.sin(a) * 0.0034] }), [-0.0018, -0.0095], [0.0018, -0.0095]], 0.0006)
        const rivets = merge(...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => merge(toFront(spun([[0.0028, 0], [0.0024, 0.001], [0, 0.0014]], 0.0004, 18), [sx * (W / 2 - 0.0065), -D / 2 + 0.0002, H / 2 + sz * (H / 2 - 0.0065)])))))
        return { body: merge(toFront(slab(W, H, D, 0.011, 0.0045, 6), [0, D / 2, H / 2])), band: merge(toFront(slab(W - 0.0135, H - 0.0135, 0.0008, 0.005, 0.0003, 5), [0, -D / 2 + 0.0002, H / 2])), bow, plate: merge(toFront(spun([[0.0115, 0], [0.0112, 0.0012], [0.0085, 0.0016], [0, 0.0016]], 0.0005, 40), [0, -D / 2 - 0.0004, H * 0.46])), hole: merge(toFront(hole, [0, -D / 2 - 0.0016, H * 0.47])), rivets }
    })
    const body: Material3D = { color: o.color ?? '#dfae5c', metal: 1, rough: 0.36, texture: (u, v) => 0.92 + 0.12 * tile(u * 0.8, v * 1.4) }
    const keyTurn = amount('lock', 'key', o.key ?? 0, 0, -1e6, 1e6, 'how far the key in it has turned, in turns, or null for no key'), turned = o.key === undefined || o.key === null ? [] : [key({ material: 'steel', place: (t) => pose3d({ at: [0, -D / 2 - 0.024, H * 0.47], turn: [0, 0, Math.PI / 2] }, { turn: [keyTurn(t) * TAU - Math.PI / 2, 0, 0] }, { at: [0.036 - KEY_MIDDLE * 0.5, 0.001, -0.0041], scale: 0.5 }) })]
    return new Prop3D('lock', [W, D, H + 0.0393], [part3d(m.body, body), part3d(m.band, { color: o.color ?? '#d09f4c', metal: 1, rough: 0.48 }), part3d(m.rivets, brass(0.3)), part3d(m.plate, steel(0.3, '#b7bcc2')), part3d(m.hole, { color: '#14120f', rough: 0.9 }), part3d(m.bow, steel(0.2, '#d2d6da'), (t) => { const q = open(t); return pose3d({ at: [-r, 0, H - 0.009 + 0.0155 * clamp(q * 2)], turn: [0, 0, -clamp(q * 2 - 1) * 0.9] }, { at: [r, 0, 0] }) }), ...turned], o, { keyhole: [0, -D / 2, H * 0.47], bow: (t) => [0, 0, H + 0.0345 + 0.0155 * clamp(open(t) * 2)] })
}
export interface VaultOptions extends PropOptions {
    /** How far its door is open, from 0 to 1. */
    open?: Moving<number>
    /** How far the wheel has turned, in turns. */
    wheel?: Moving<number>
    /** How far its bolts are out, from 0 to 1. Without it, they go in when the door opens. */
    bolts?: Moving<number>
    /** The light in it. */
    light?: ColorInput | null
}
/** A door of a vault: a round door with bolts in a thick frame. */
export function vault(options?: VaultOptions): Prop3D {
    const o = checked('vault', options, ['open', 'wheel', 'bolts', 'light']), open = amount('vault', 'open', o.open, 0, 0, 1, 'a number from 0, closed, to 1, open'), wheel = amount('vault', 'wheel', o.wheel, 0, -1e6, 1e6, 'a count of turns'), R = 0.8, Z = 1.02, hinge: Vec3 = [R + 0.12, -0.1, Z]
    const bolts = o.bolts === undefined ? (t: number) => 1 - clamp(open(t) * 8) : amount('vault', 'bolts', o.bolts, 1, 0, 1, 'a number from 0, in, to 1, out')
    const m = once('vault', () => {
        const at = (r: number, a: number): Vec3 => [Math.cos(a) * r, 0, Math.sin(a) * r], bolt = (r: number, n: number, size: number, y: number, off = 0) => merge(...Array.from({ length: n }, (_, k) => { const p = at(r, (k + off) / n * TAU); return toFront(spun([[0, 0], [size, 0], [size, size * 0.5], [size * 0.75, size * 0.75], [0, size * 0.75]], size * 0.12, 12, 1), [p[0], y, p[2]]) }))
        const wall = merge(toFront(plate([[-1.15, -1.0], [1.15, -1.0], [1.15, 1.15], [-1.15, 1.15]], 0.3, 0.012, R + 0.03), [0, 0.3, 0])), frame = merge(toFront(lathe(rounded([[R + 0.01, -0.3], [R + 0.01, -0.02], [R + 0.05, 0.03], [R + 0.05, 0.07], [R + 0.19, 0.07], [R + 0.22, 0.04], [R + 0.22, -0.01]], 0.008), { sides: 80 }))), inner = flip(merge(toFront(lathe([[R + 0.008, -0.32], [R + 0.008, -0.02]], { sides: 96 }))))
        const plug = merge(toFront(spun([[0, -0.2], [R - 0.07, -0.2], [R - 0.06, -0.19], [R - 0.06, -0.12], [R - 0.03, -0.11], [R - 0.03, -0.03], [R, -0.02], [R, 0.05], [R - 0.015, 0.065], [R - 0.16, 0.065], [R - 0.17, 0.05], [R - 0.3, 0.05], [R - 0.31, 0.065], [0.3, 0.065], [0.29, 0.08], [0, 0.08]], 0.006, 80)))
        const groove = merge(toFront(ringOf(R - 0.235, 0.006, 96, 8), [0, -0.052, 0])), hub = merge(toFront(spun([[0.2, 0.075], [0.2, 0.1], [0.17, 0.115], [0.09, 0.12], [0.085, 0.17], [0.05, 0.175], [0, 0.175]], 0.006, 56)))
        const spokes = merge(...Array.from({ length: 5 }, (_, k) => { const a = k / 5 * TAU, p = at(0.06, a), q = at(0.3, a), e = at(0.36, a); return merge(tube([[p[0], -0.16, p[2]], [q[0], -0.18, q[2]], [e[0], -0.2, e[2]]], 0.0155, { sides: 14 }), moved(ball(0.026, { sides: 20, rings: 12 }), [e[0] * 1.02, -0.2, e[2] * 1.02])) }), toFront(ringOf(0.275, 0.017, 72, 12), [0, -0.176, 0]), toFront(spun([[0.07, 0.15], [0.07, 0.19], [0.05, 0.2], [0, 0.2]], 0.006, 36)))
        const rod = spun([[0, 0], [0.032, 0], [0.032, 0.15], [0.026, 0.162], [0, 0.162]], 0.004, 20, 1), arms = merge(moved(box(0.34, 0.09, 0.14, 0.016), [R - 0.12, -0.11, 0.34]), moved(box(0.34, 0.09, 0.14, 0.016), [R - 0.12, -0.11, -0.34])), posts = merge(...[0.34, -0.34].map((z) => moved(spun([[0, -0.13], [0.058, -0.13], [0.062, -0.12], [0.062, 0.12], [0.058, 0.13], [0, 0.13]], 0.005, 36), [0, 0, z]))), lugs = merge(...[0.56, -0.56, 0].map((z) => moved(box(0.16, 0.12, 0.17, 0.014), [0.03, 0.05, z])), moved(spun([[0.03, -0.68], [0.03, 0.68]], 0.002, 24), [0, 0, 0]))
        return { wall, frame, inner, plug, groove, hub, spokes, rod, arms, posts, lugs, rivets: bolt(R + 0.125, 24, 0.026, -0.068), rivets2: bolt(R - 0.08, 18, 0.018, -0.063, 0.5), glow: merge(toFront(disc(R + 0.02, 64), [0, 0.28, 0])) }
    })
    const wallLook = brushed('#8b9199', 0.5, 14), metal = brushed('#b3b9c0', 0.34, 30), leaf = (t: number): Pose3D => pose3d({ at: hinge, turn: [0, 0, open(t) * 1.75] }, { at: [-hinge[0], -hinge[1], 0] })
    const rods = Array.from({ length: 12 }, (_, k) => part3d(m.rod, steel(0.2, '#d4d8dc'), (t) => { const a = (k + 0.5) / 12 * TAU; return pose3d({ turn: [0, -a, 0] }, { at: [R - 0.22 + 0.2 * bolts(t), 0.11, 0], turn: [0, Math.PI / 2, 0] }) }))
    const glow = part3d(m.glow, { color: o.light ?? '#ffcf7a', rough: 1, metal: 1, glow: 1.5, shadow: false }, pose3d({ at: [0, 0, Z] }))
    glow.visible = (t) => o.light !== null && open(t) > 0.002
    return new Prop3D('vault', [2.3, 0.546, 2.17], [part3d(m.wall, wallLook, pose3d({ at: [0, 0, Z] })), part3d(m.frame, metal, pose3d({ at: [0, 0, Z] })), part3d(m.inner, brushed('#8f959c', 0.42), pose3d({ at: [0, 0, Z] })), part3d(m.rivets, steel(0.3), pose3d({ at: [0, 0, Z] })), part3d(m.lugs, metal, pose3d({ at: hinge })), glow, rig3d([part3d(m.plug, metal), part3d(m.groove, brass(0.3)), part3d(m.rivets2, steel(0.3)), part3d(m.hub, brushed('#9aa0a8', 0.32, 30)), part3d(m.arms, metal), ...rods, part3d(m.spokes, steel(0.18, '#d7dadd'), (t) => pose3d({ turn: [0, wheel(t) * TAU, 0] }))], leaf), part3d(m.posts, steel(0.3), pose3d({ at: hinge }))], o, { wheel: (t) => { const p = leaf(t); return [p[1] * -0.2 + p[3], p[5] * -0.2 + p[7], Z] }, middle: [0, 0, Z] })
}

// ── Machines ────────────────────────────────────────────────────────────────

export interface BalanceOptions extends PropOptions {
    /** How far the beam leans: -1 is down on the left side of the picture, 1 is down on the right, and 0 is even. */
    lean?: Moving<number>
    color?: ColorInput
}
/** A balance with two pans that stay level. Put a thing on one with `pose: (t) => pose3d({ at: scale.spot('left pan', t) })`. Left and right are as the camera sees them. */
export function balance(options?: BalanceOptions): Prop3D {
    const o = checked('balance', options, ['lean', 'color']), lean = amount('balance', 'lean', o.lean, 0, -1, 1, 'a number from -1, down at the left, to 1, down at the right'), A = 0.19, Z = 0.42, DROP = 0.24, angle = (t: number) => lean(t) * 0.26
    const m = once('balance', () => {
        const beam = merge(tube(Array.from({ length: 25 }, (_, k): Vec3 => { const u = k / 12 - 1; return [u * A, 0, -0.012 * (1 - u * u) + 0.012 * Math.abs(u) ** 3] }), (u) => 0.0072 - 0.0036 * Math.abs(u * 2 - 1), { sides: 14 }), ...[-1, 1].map((s) => [ringOf(0.0075, 0.0018, 24, 8), pose3d({ at: [s * A, 0, 0.006], turn: [Math.PI / 2, 0, 0] })] as const), toFront(spun([[0, -0.014], [0.016, -0.014], [0.018, -0.01], [0.018, 0.01], [0.016, 0.014], [0, 0.014]], 0.002, 32), [0, 0, -0.008]), [plate([[-0.0026, 0], [0.0026, 0], [0.0004, -0.15], [-0.0004, -0.15]], 0.0016, 0.0004), pose3d({ at: [0, -0.02, -0.012], turn: [Math.PI / 2, 0, 0] })])
        const column = spun([[0, 0], [0.105, 0], [0.108, 0.006], [0.1, 0.018], [0.06, 0.026], [0.03, 0.034], [0.018, 0.05], [0.0125, 0.075], [0.0165, 0.09], [0.0125, 0.105], [0.0105, 0.2], [0.0125, 0.36], [0.018, 0.372], [0.0125, 0.385], [0.009, Z - 0.01], [0.014, Z + 0.006], [0.01, Z + 0.02], [0.006, Z + 0.03], [0.0095, Z + 0.042], [0.006, Z + 0.053], [0, Z + 0.056]], 0.004, 56), arc = merge([lathe([[0.052, 0], [0.066, 0]], { sides: 24, from: Math.PI * 1.22, to: Math.PI * 1.78 }), pose3d({ at: [0, -0.016, Z - 0.09], turn: [Math.PI / 2, 0, 0] })])
        const pan = lathe(rounded([[0, 0], [0.03, 0.0012], [0.058, 0.0085], [0.072, 0.0185], [0.0755, 0.0195], [0.0745, 0.021], [0.07, 0.0195], [0.056, 0.0105], [0.03, 0.0032], [0, 0.002]], 0.001), { sides: 56 }), chains = merge(...[0, 1, 2].map((k) => { const a = k / 3 * TAU + Math.PI / 2, n = 22; return merge(...Array.from({ length: n }, (_, j) => { const u = (j + 0.5) / n, r = 0.074 * (1 - u); return [ringOf(0.0044, 0.0009, 8, 4), pose3d({ at: [Math.cos(a) * r, Math.sin(a) * r, 0.02 + u * (DROP - 0.02)], turn: [0, 0, a] }, { turn: [0, -Math.atan2(0.074, DROP), 0] }, { turn: [j % 2 ? Math.PI / 2 : 0, Math.PI / 2, 0], scale: [1.35, 1, 1] })] as const })) }), [ringOf(0.006, 0.0014, 20, 6), pose3d({ at: [0, 0, DROP], turn: [Math.PI / 2, 0, 0] })])
        return { beam, column, arc, pan, chains }
    })
    const look: Material3D = { color: o.color ?? '#e2b368', metal: 1, rough: 0.27 }, end = (s: 1 | -1, t: number): Vec3 => { const a = angle(t); return [s * A * Math.cos(a), 0, Z - s * A * Math.sin(a) + 0.002] }
    const side = (s: 1 | -1) => rig3d([part3d(m.pan, look), part3d(m.chains, { color: '#cfa05a', metal: 1, rough: 0.36 })], (t) => { const p = end(s, t); return pose3d({ at: [p[0], p[1], p[2] - DROP] }) })
    const spot = (s: 1 | -1) => (t: number): Vec3 => { const p = end(s, t); return [p[0], p[1], p[2] - DROP + 0.002] }
    return new Prop3D('balance', [A * 2 + 0.15, 0.216, Z + 0.056], [part3d(m.column, look), part3d(m.arc, { color: '#efe6d2', rough: 0.5 }), part3d(m.beam, look, (t) => pose3d({ at: [0, 0, Z], turn: [0, angle(t), 0] })), side(1), side(-1)], o, { 'left pan': spot(-1), 'right pan': spot(1), top: [0, 0, Z + 0.056] })
}
export interface FunnelOptions extends PropOptions { color?: ColorInput; /** How high the fill is in it, from 0 to 1. */ fill?: Moving<number>; fillColor?: ColorInput }
/** A funnel on a ring stand. */
export function funnel(options?: FunnelOptions): Prop3D {
    const o = checked('funnel', options, ['color', 'fill', 'fillColor']), fill = amount('funnel', 'fill', o.fill, 0, 0, 1, 'a number from 0 to 1'), Z = 0.2
    const m = once('funnel', () => ({
        cone: spun([[0.011, -0.15], [0.0125, -0.15], [0.0155, -0.06], [0.0165, -0.02], [0.14, 0.135], [0.146, 0.138], [0.146, 0.147], [0.14, 0.148], [0.0145, -0.016], [0.0115, -0.06], [0.011, -0.15]], 0.004, 72, 4), stand: merge([ringOf(0.075, 0.0055, 56, 10), pose3d({ at: [0, 0, Z + 0.055] })], ...[0, 1, 2].map((k) => { const a = k / 3 * TAU + 0.5; return tube([[Math.cos(a) * 0.075, Math.sin(a) * 0.075, Z + 0.055], [Math.cos(a) * 0.105, Math.sin(a) * 0.105, 0.1], [Math.cos(a) * 0.125, Math.sin(a) * 0.125, 0.004]], 0.0048, { sides: 12 }) }), ...[0, 1, 2].map((k) => { const a = k / 3 * TAU + 0.5; return moved(ball(0.0085, { sides: 16, rings: 10 }), [Math.cos(a) * 0.126, Math.sin(a) * 0.126, 0.0085]) })), level: disc(1, 56),
    }))
    const level = part3d(m.level, { color: o.fillColor ?? '#e8b04a', rough: 0.5 }, (t) => { const u = fill(t), r = lerp(0.016, 0.128, u); return pose3d({ at: [0, 0, Z + lerp(-0.015, 0.128, u)], scale: [r, r, 1] }) })
    level.visible = (t) => fill(t) > 0.005
    return new Prop3D('funnel', [0.292, 0.292, Z + 0.148], [part3d(m.cone, o.color ? { color: o.color, metal: 0.9, rough: 0.3 } : { color: '#e29a72', metal: 1, rough: 0.28 }, pose3d({ at: [0, 0, Z] })), part3d(m.stand, steel(0.4, '#767d86')), level], o, { mouth: [0, 0, Z + 0.15], spout: [0, 0, Z - 0.15] })
}
export interface ConveyorOptions extends PropOptions {
    /** How far the belt has moved, in meters: `(t) => t * 0.4`. */
    move?: Moving<number>
    length?: number
    width?: number
    color?: ColorInput
}
/** A belt on rollers that goes to the right. Put a thing on it at `belt.spot('belt', t)`. */
export function conveyor(options?: ConveyorOptions): Prop3D {
    const o = checked('conveyor', options, ['move', 'length', 'width', 'color']), move = amount('conveyor', 'move', o.move, 0, -1e6, 1e6, 'a length in meters'), L = meters('conveyor', 'length', o.length, 2.4, 0.6, 20), W = meters('conveyor', 'width', o.width, 0.5, 0.2, 2), H = 0.78, r = 0.06
    const m = once(`conveyor ${L} ${W}`, () => {
        const half = L / 2 - r - 0.02, around = 2 * (2 * half) + TAU * r, ARC = 20
        // Where the belt is at a way along it. It has many points where it goes around a drum.
        const onBelt = (s: number): readonly [number, number] => { if (s < 2 * half) return [-half + s, H]; if (s < 2 * half + Math.PI * r) { const a = (s - 2 * half) / r; return [half + Math.sin(a) * r, H - r + Math.cos(a) * r] } if (s < 4 * half + Math.PI * r) return [half - (s - 2 * half - Math.PI * r), H - 2 * r]; const a = (s - 4 * half - Math.PI * r) / r; return [-half - Math.sin(a) * r, H - r - Math.cos(a) * r] }
        const straight = Math.ceil(L * 4), stops = [0, 2 * half + Math.PI * r].flatMap((from) => [...Array.from({ length: straight }, (_, k) => from + k / straight * 2 * half), ...Array.from({ length: ARC }, (_, k) => from + 2 * half + k / ARC * Math.PI * r)]).concat(around - 1e-9), last = stops.length - 1
        const belt = sheet((u, v): Vec3 => { const [x, z] = onBelt(stops[Math.round(clamp(u) * last)]!); return [x, (v - 0.5) * (W - 0.05), z] }, last, 1), at = (k: number) => k % (last + 1)
        for (let k = 0; k <= last; k++) for (const row of [0, 1]) {
            const o = row * (last + 1) + at(k), s = stops[k]!, [x, z] = onBelt(s), over = x > half ? half : x < -half ? -half : x, l = Math.hypot(x - over, z - (H - r)) || 1
            belt.uv[o * 2] = s / around
            belt.n[o * 3] = (x - over) / l; belt.n[o * 3 + 1] = 0; belt.n[o * 3 + 2] = (z - (H - r)) / l
        }
        const rails = merge(...[-1, 1].flatMap((s) => [moved(box(L, 0.022, 0.13, 0.006), [0, s * (W / 2), H - 0.065]), moved(box(L, 0.05, 0.012, 0.003), [0, s * (W / 2 + 0.012), H + 0.002])])), drum = merge([spun([[0, -W / 2 + 0.03], [r - 0.003, -W / 2 + 0.03], [r - 0.003, W / 2 - 0.03], [0, W / 2 - 0.03]], 0.003, 32), pose3d({ turn: [Math.PI / 2, 0, 0] })]), caps = merge(...[-1, 1].map((s) => [spun([[0, 0], [0.032, 0], [0.032, 0.012], [0.012, 0.016], [0, 0.016]], 0.003, 24), pose3d({ at: [0, s * (W / 2 + 0.011), 0], turn: [s < 0 ? Math.PI / 2 : -Math.PI / 2, 0, 0] })] as const))
        const n = Math.max(2, Math.round(L / 1.2)), legs = merge(...Array.from({ length: n + 1 }, (_, k) => { const x = lerp(-L / 2 + 0.2, L / 2 - 0.2, k / n); return merge(...[-1, 1].map((s) => merge(moved(box(0.05, 0.035, H - 0.1, 0.006), [x, s * (W / 2 - 0.004), (H - 0.1) / 2]), moved(spun([[0, 0], [0.034, 0], [0.034, 0.008], [0.014, 0.014], [0, 0.014]], 0.002, 20), [x, s * (W / 2 - 0.004), 0]))), moved(box(0.04, W - 0.03, 0.04, 0.006), [x, 0, 0.22])) })), bolts = merge(...Array.from({ length: Math.round(L / 0.16) }, (_, k) => [-1, 1].map((s) => [spun([[0, 0], [0.009, 0], [0.009, 0.005], [0.006, 0.007], [0, 0.007]], 0.001, 6), pose3d({ at: [-L / 2 + 0.08 + k * 0.16, s * (W / 2 + 0.011), H - 0.085], turn: [s < 0 ? Math.PI / 2 : -Math.PI / 2, 0, 0] })] as const)).flat())
        return { belt, rails, drum, caps, legs, bolts, half, around }
    })
    const cloth: Material3D = { color: '#4c5057', rough: 0.85, texture: (u, v, t) => { const s = u * m.around - move(t), k = s / 0.1; return (k - Math.floor(k) < 0.06 ? 0.55 : 1) * (0.92 + 0.14 * tile(s * 3, v * 4)) * (v < 0.03 || v > 0.97 ? 0.7 : 1) } }
    return new Prop3D('conveyor', [L, W + 0.074, H + 0.008], [part3d(m.belt, cloth), part3d(m.rails, painted(o.color ?? '#d8a63c', 0.42)), part3d(m.legs, painted('#69707a', 0.45)), part3d(m.bolts, steel(0.35)), ...[-1, 1].map((s) => rig3d([part3d(m.drum, steel(0.4)), part3d(m.caps, steel(0.32))], (t) => pose3d({ at: [s * m.half, 0, H - r], turn: [0, move(t) / r, 0] })))], o, { belt: (t) => [((move(t) % (2 * m.half)) + 2 * m.half) % (2 * m.half) - m.half, 0, H], start: [-m.half, 0, H], end: [m.half, 0, H] })
}
export interface CrateOptions extends PropOptions {
    width?: number
    depth?: number
    height?: number
    /** How far its lid is off, from 0 to 1. */
    open?: Moving<number>
    color?: ColorInput
}
/** A crate of planks with nails. */
export function crate(options?: CrateOptions): Prop3D {
    const o = checked('crate', options, ['width', 'depth', 'height', 'open', 'color']), W = meters('crate', 'width', o.width, 0.6, 0.1, 5), D = meters('crate', 'depth', o.depth, 0.6, 0.1, 5), H = meters('crate', 'height', o.height, 0.6, 0.1, 5), open = amount('crate', 'open', o.open, 0, 0, 1, 'a number from 0, shut, to 1, open')
    const m = once(`crate ${W} ${D} ${H}`, () => {
        const t = Math.min(W, D, H) * 0.035, rim = Math.min(W, D, H) * 0.14, boards: Mesh3D[] = [], frames: Mesh3D[] = [], nails: Piece[] = [], count = (size: number) => Math.max(3, Math.round(size / 0.13))
        // A side in its own plane: planks that stand, a frame on them, and a board across.
        const panel = (w: number, h: number, seed: number): { planks: Mesh3D; frame: Mesh3D; heads: Mesh3D } => {
            const n = count(w), each = w / n, planks = merge(...Array.from({ length: n }, (_, k) => [inMeters(box(each - 0.0035, t, h - 0.004, t * 0.12), seed + k * 1.7), pose3d({ at: [-w / 2 + (k + 0.5) * each, 0, 0] })] as const)), diagonal = Math.hypot(w - 2 * rim, h - 2 * rim), frame = merge(...([[0, h / 2 - rim / 2, w, rim], [0, -h / 2 + rim / 2, w, rim]] as const).map(([x, z, a, b], k) => [inMeters(box(a, t, b, t * 0.15), seed + 20 + k), pose3d({ at: [x, -t, z] })] as const), ...[-1, 1].map((s) => [inMeters(box(rim, t, h - 2 * rim - 0.002, t * 0.15), seed + 24 + s), pose3d({ at: [s * (w / 2 - rim / 2), -t, 0] })] as const), [inMeters(box(diagonal + rim * 0.2, t * 0.9, rim * 0.85, t * 0.15), seed + 30), pose3d({ at: [0, -t, 0], turn: [0, -Math.atan2(h - 2 * rim, w - 2 * rim), 0] })])
            const head = spun([[0, 0], [0.006, 0], [0.005, 0.0016], [0, 0.002]], 0.0005, 10), heads = merge(...[-1, 1].flatMap((sz) => Array.from({ length: n }, (_, k) => toFront(head, [-w / 2 + (k + 0.5) * each, -t * 1.5, sz * (h / 2 - rim / 2)]))), ...[-1, 1].flatMap((sx) => [-0.25, 0.25].map((q) => toFront(head, [sx * (w / 2 - rim / 2), -t * 1.5, q * h]))))
            return { planks, frame, heads }
        }
        const sides: readonly (readonly [number, number, Pose3D])[] = [[W, H, pose3d({ at: [0, -D / 2 + t * 1.5, H / 2] })], [W, H, pose3d({ at: [0, D / 2 - t * 1.5, H / 2], turn: [0, 0, Math.PI] })], [D, H, pose3d({ at: [W / 2 - t * 1.5, 0, H / 2], turn: [0, 0, Math.PI / 2] })], [D, H, pose3d({ at: [-W / 2 + t * 1.5, 0, H / 2], turn: [0, 0, -Math.PI / 2] })]]
        sides.forEach(([w, h, pose], k) => { const q = panel(w, h, k * 40 + 3); boards.push(keepUv(q.planks, pose)); frames.push(keepUv(q.frame, pose)); nails.push([q.heads, pose]) })
        const lid = panel(W, D, 190)
        return { boards: merge(...boards), frames: merge(...frames), nails: merge(...nails), lid, floor: merge(moved(box(W - 4 * t, D - 4 * t, t), [0, 0, t / 2])), t }
    })
    const dark = wood(o.color ?? '#9c7143', 0.72), light = wood(o.color ?? '#b68a57', 0.68)
    const lid = rig3d([part3d(m.lid.planks, dark), part3d(m.lid.frame, light), part3d(m.lid.heads, steel(0.45, '#8b8f94'))], (t) => { const q = open(t); return pose3d({ at: [q * W * 0.18, D / 2 - m.t * 1.5 + q * D * 0.1, H - m.t * 1.5 + q * 0.02], turn: [q * -1.1, 0, q * 0.12] }, { at: [0, -(D / 2 - m.t * 1.5), 0], turn: [-Math.PI / 2, 0, 0] }) })
    return new Prop3D('crate', [W, D, H], [part3d(m.boards, dark), part3d(m.frames, light), part3d(m.nails, steel(0.45, '#8b8f94')), part3d(m.floor, dark), lid], o, { top: [0, 0, H], left: [W / 2, 0, H / 2], right: [-W / 2, 0, H / 2] })
}
/** A mesh at a place, with the texture places that it has. */
const keepUv = (mesh: Mesh3D, pose: Pose3D): Mesh3D => merge([mesh, pose])
