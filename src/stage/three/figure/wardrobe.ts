/**
 * The clothes of a person. Cloth is a field over the body with folds in it, and what lies on the cloth, such as a lapel,
 * a pocket or a tie, is a sheet that is laid down on it.
 */
import { clamp, lerp } from '../../numbers'
import { add3, along, cross3, dot3, egg, fieldMesh, hill, join, limb, meet, noise3, ramp, slope, unit3, type Field } from '../field'
import { lathe, loft, merge, pose3d, sheet, tube, type Mesh3D } from '../mesh'
import type { Vec3 } from '../index'
import { ARM, CHEST, EACH, FINGERS, FOOT, FORE_LONG, HEAD, J, LEFT, NECK, RIGHT, TOE, UPPER, UPPER_LONG, mirror } from './skeleton'
import { ARM_WIDE, LEG_WIDE, LEG_X, LEG_Y, TRUNK, armField, between, follow, legField, onArm, onLeg, trunkField, weighLegs, weighTop, type Trunk, type Weigh } from './body'
import { beardMesh, browsMesh, eyesMesh, glassesMesh, hairMesh, hatMeshes, headMesh, lidsMesh, type BeardName, type Face, type FaceName, type HairName, type HatName } from './head'
import { handMeshes } from './hand'

/** The parts of a person that have a color. */
export type Slot = 'top' | 'lining' | 'shirt' | 'tie' | 'bottom' | 'belt' | 'shoes' | 'sole' | 'skin' | 'eyes' | 'hair' | 'brows' | 'hat' | 'band' | 'button' | 'metal' | 'glasses'
export type WearName = 'suit' | 'vest' | 'shirt' | 't-shirt' | 'sweater' | 'hoodie' | 'coat' | 'lab coat' | 'dress'
export const WEARS: readonly WearName[] = ['suit', 'vest', 'shirt', 't-shirt', 'sweater', 'hoodie', 'coat', 'lab coat', 'dress']
export interface Look { wear: WearName; woman: boolean; child: boolean; hair: HairName; beard: BeardName; hat: HatName; glasses: 'none' | 'round' | 'square'; tie: boolean; face: FaceName; detail: number }

/** How far a fold of a joint lifts each point of a piece, and how it leans the normal there. */
export interface Crease { readonly joint: number; readonly points: Int32Array; readonly lift: Float32Array; readonly lean: Float32Array }
/** The points between an arm and the trunk, where a bend folds the cloth so far that its light must come from its triangles: the points, how much of it, the triangles around them, and which of the points each corner is, or -1. */
export interface Mend { readonly points: Int32Array; readonly amount: Float32Array; readonly triangles: Int32Array; readonly corners: Int32Array }
export interface Piece { slot: Slot; mesh: Mesh3D; bones: Int32Array; weights: Float32Array; creases: Crease[]; mend: Mend | null }

type Fold = (x: number, y: number, z: number) => number
/** Folds that a joint makes: the joint of the left side, of elbow, knee, hip and arm. */
interface JointFold { joint: 0 | 1 | 2 | 3; fold: Fold }

function bind(slot: Slot, mesh: Mesh3D, weigh: Weigh, folds: readonly JointFold[] = []): Piece {
    const count = mesh.p.length / 3, bones = new Int32Array(count * 4), weights = new Float32Array(count * 4)
    for (let k = 0; k < count; k++) {
        const list = weigh(mesh.p[k * 3]!, mesh.p[k * 3 + 1]!, mesh.p[k * 3 + 2]!).filter(([, w]) => w > 0.002).sort((a, b) => b[1] - a[1])
        // Four bones count. The weight of the fifth one goes off all of them, so that nothing jumps where a bone takes the place of another one.
        const fifth = list[4]?.[1] ?? 0, four = list.slice(0, 4), sum = four.reduce((t, [, w]) => t + w - fifth, 0) || 1
        four.forEach(([bone, w], i) => { bones[k * 4 + i] = bone; weights[k * 4 + i] = (w - fifth) / sum })
    }
    const creases: Crease[] = []
    for (const { joint, fold } of folds) for (const side of [0, 1] as const) {
        const points: number[] = [], lift: number[] = [], lean: number[] = [], e = 0.004
        for (let k = 0; k < count; k++) {
            const x = mesh.p[k * 3]!, y = mesh.p[k * 3 + 1]!, z = mesh.p[k * 3 + 2]!
            if (x >= 0 !== (side === 0)) continue
            const h = fold(x, y, z), g: Vec3 = [(fold(x + e, y, z) - fold(x - e, y, z)) / (2 * e), (fold(x, y + e, z) - fold(x, y - e, z)) / (2 * e), (fold(x, y, z + e) - fold(x, y, z - e)) / (2 * e)]
            if (Math.abs(h) < 2e-5 && Math.abs(g[0]) + Math.abs(g[1]) + Math.abs(g[2]) < 0.01) continue
            const n: Vec3 = [mesh.n[k * 3]!, mesh.n[k * 3 + 1]!, mesh.n[k * 3 + 2]!], flat = add3(g, n, -dot3(g, n))
            points.push(k); lift.push(h); lean.push(...flat)
        }
        if (points.length > 0) creases.push({ joint: joint + side * 4, points: Int32Array.from(points), lift: Float32Array.from(lift), lean: Float32Array.from(lean) })
    }
    return { slot, mesh, bones, weights, creases, mend: null }
}
function mendOf({ mesh, bones, weights }: Piece): Mend | null {
    const points: number[] = [], amount: number[] = [], triangles: number[] = [], mixed = new Int32Array(mesh.p.length / 3).fill(-1), arm = (bone: number) => bone >= LEFT && (bone - LEFT) % EACH >= UPPER && (bone - LEFT) % EACH < FINGERS
    for (let k = 0; k < mixed.length; k++) {
        let sum = 0
        for (let i = 0; i < 4; i++) if (arm(bones[k * 4 + i]!)) sum += weights[k * 4 + i]!
        const a = ramp(sum * (1 - sum), 0.01, 0.12)
        if (a > 0.01) { mixed[k] = points.length; points.push(k); amount.push(a) }
    }
    for (let t = 0; t < mesh.i.length; t += 3) if (mixed[mesh.i[t]!]! >= 0 || mixed[mesh.i[t + 1]!]! >= 0 || mixed[mesh.i[t + 2]!]! >= 0) triangles.push(mesh.i[t]!, mesh.i[t + 1]!, mesh.i[t + 2]!)
    return points.length === 0 ? null : { points: Int32Array.from(points), amount: Float32Array.from(amount), triangles: Int32Array.from(triangles), corners: Int32Array.from(triangles, (k) => mixed[k]!) }
}

// ── Folds ───────────────────────────────────────────────────────────────────

/** A row of folds: round at the top, and narrow between them. */
const fold = (phase: number): number => { const s = Math.sin(phase); return s * 0.75 + 0.25 * (2 * s * s - 1) * -0.4 + 0.06 }
const TAU = Math.PI * 2
/** Folds of a sleeve: around the elbow, at the cuff, and down from the shoulder. */
const sleeveFolds = (deep: number, cuff = 1, seed = 1, end = UPPER_LONG + FORE_LONG): Fold => (x, y, z) => {
    const { t, a, r } = onArm(x, y, z)
    if (t < -0.02 || r > 0.16) return 0
    const s = x > 0 ? 0 : 9, wander = 2.4 * noise3(t * 9 + s, Math.cos(a) * 1.3, Math.sin(a) * 1.3, seed), many = 0.55 + 0.9 * noise3(t * 16 + s, Math.cos(a) * 1.6, Math.sin(a) * 1.6, seed + 4)
    const front = 0.5 + 0.5 * Math.cos(a), under = 0.5 - 0.5 * Math.sin(a)
    const elbow = hill(t - UPPER_LONG, 0.13) * (0.35 + 0.65 * front) * fold(t * TAU / 0.047 + a * 1.1 + wander)
    const low = cuff * ramp(t, end - 0.15, end - 0.06) * (1 - 0.85 * ramp(t, end - 0.05, end - 0.02)) * (0.45 + 0.55 * under) * fold(t * TAU / 0.04 - a * 0.7 + wander * 1.3)
    const high = ramp(t, 0.0, 0.07) * (1 - ramp(t, 0.12, 0.24)) * (0.25 + 0.75 * under) * fold(t * 34 + a * 2.6 + wander)
    const long = ramp(t, 0.02, 0.08) * (1 - ramp(t, end - 0.12, end)) * 0.5 * fold(a * 3 + t * 21 + wander * 1.6)
    return deep * many * (0.95 * elbow + 0.8 * low + 0.75 * high + 0.35 * long)
}
/** What the elbow adds when it bends. */
const elbowFold = (deep: number): JointFold => ({ joint: 0, fold: (x, y, z) => {
    const { t, a, r } = onArm(x, y, z)
    if (r > 0.15) return 0
    const front = 0.5 + 0.5 * Math.cos(a)
    return deep * hill(t - UPPER_LONG, 0.1) * (front * front * fold(t * TAU / 0.04 + Math.sin(a) * 1.4 + 0.6) * 1.1 + 0.35 * (1 - front) * fold(t * TAU / 0.06 + a * 2))
} })
const armUpFold = (deep: number): JointFold => ({ joint: 3, fold: (x, y, z) => {
    const { t, up } = onArm(x, y, z), side = hill(Math.abs(x) - 0.15, 0.09) * ramp(z, 1.08, 1.2) * (1 - ramp(z, 1.36, 1.43))
    return -deep * ramp(up, -0.02, -0.06) * side * fold(z * 62 + Math.abs(y) * 24 + t * 8)
} })
/** Folds of trousers: from the crotch, at the knee, and where the cloth rests on the shoe. */
const legFolds = (deep: number, rest = 1): Fold => (x, y, z) => {
    const { a, r } = onLeg(x, y, z)
    if (r > 0.2 || z > 1.02) return 0
    const s = x > 0 ? 0 : 7, wander = 2.6 * noise3(z * 7 + s, Math.cos(a) * 1.2, Math.sin(a) * 1.2, 11), many = 0.5 + noise3(z * 12 + s, Math.cos(a) * 1.5, Math.sin(a) * 1.5, 12), back = 0.5 - 0.5 * Math.cos(a), inner = 0.5 - 0.5 * Math.sin(a)
    const knee = hill(z - J.knee[2] + 0.01, 0.15) * (0.3 + 0.7 * back) * fold(z * TAU / 0.056 + Math.abs(a) * 1.4 + wander)
    const low = rest * (1 - ramp(z, 0.11, 0.26)) * ramp(z, 0.052, 0.085) * (0.45 + 0.55 * (1 - back)) * fold(z * TAU / 0.046 + a * 0.8 + wander * 1.2)
    const high = ramp(z, 0.62, 0.74) * (1 - ramp(z, 0.8, 0.9)) * inner * fold(z * 30 - Math.abs(x) * 40 + wander)
    const long = ramp(z, 0.12, 0.3) * (1 - ramp(z, 0.75, 0.9)) * fold(a * 2 + z * 15 + wander * 1.4)
    // The line that an iron leaves, at the front and at the back.
    const line = ramp(z, 0.1, 0.2) * (1 - ramp(z, 0.78, 0.9)) * Math.max(hill(a, 0.4), 0.7 * hill(Math.PI - Math.abs(a), 0.4))
    return deep * (many * (0.85 * knee + 0.95 * low + 0.4 * high + 0.3 * long) + 0.45 * line)
}
const kneeFold = (deep: number): JointFold => ({ joint: 1, fold: (x, y, z) => {
    const { a, r } = onLeg(x, y, z)
    if (r > 0.18) return 0
    const back = 0.5 - 0.5 * Math.cos(a)
    return deep * hill(z - J.knee[2], 0.12) * (back * back * fold(z * TAU / 0.044 + Math.sin(a) * 1.5) + 0.3 * (1 - back) * fold(z * TAU / 0.07 + a * 2 + 1))
} })
const hipFold = (deep: number): JointFold => ({ joint: 2, fold: (x, y, z) => deep * ramp(-y, -0.02, 0.06) * hill(z - 0.9, 0.11) * ramp(Math.abs(x), 0.0, 0.05) * fold(z * TAU / 0.05 - Math.abs(x) * 34) })

// ── Cloth ───────────────────────────────────────────────────────────────────

interface Cloth { low: Vec3; high: Vec3; triangles: number; cell?: number; fold?: Fold; /** Where the cloth ends: at a hem, and at the neck. No fold moves this edge. */ cut?: Field; /** How far a fold looks for what hides the light. */ reach?: readonly number[]; weigh: Weigh; folds?: readonly JointFold[]; hidden?: Field; worth?: (x: number, y: number, z: number) => number; stripe?: (p: Vec3) => number; detail: number }
/** A piece of cloth. The texture place is the way across the cloth, and how open the place is, so that a fold is dark in its depth. */
function cloth(slot: Slot, f: Field, o: Cloth): Piece {
    const g: Field = (x, y, z) => { let d = f(x, y, z); if (o.fold && Math.abs(d) < 0.07) d -= o.fold(x, y, z); return o.cut ? meet(d, o.cut(x, y, z), 0.006) : d }, reach = o.reach ?? [0.009, 0.02, 0.042]
    const open = (p: Vec3, n: Vec3): number => { let sum = 0; for (const far of reach) sum += clamp(g(p[0] + n[0] * far, p[1] + n[1] * far, p[2] + n[2] * far) / far, 0, 1.15); return sum / reach.length }
    const mesh = fieldMesh(g, { low: o.low, high: o.high, cell: (o.cell ?? 0.0115) / Math.pow(o.detail, o.detail > 1 ? 0.35 : 0.5), even: 2.5, triangles: Math.round(o.triangles * o.detail), uv: (p, n) => [o.stripe ? o.stripe(p) : p[0] + p[2], open(p, n)], ...(o.hidden ? { hidden: o.hidden } : {}), ...(o.worth ? { worth: o.worth } : o.cut ? { worth: (x, y, z) => 1 + 2.4 * hill(o.cut!(x, y, z), 0.016) + (z > 1.3 ? 1.1 * ramp(Math.abs(x), 0.06, 0.12) : 0) } : {}) })
    const made = bind(slot, mesh, o.weigh, o.folds)
    return { ...made, mend: mendOf(made) }
}

/** Where a line along y, from the front or from the back, meets a field. */
function meets(f: Field, x: number, z: number, front: boolean): number {
    let far = front ? -0.42 : 0.42, step = front ? 0.012 : -0.012
    for (let k = 0; k < 40 && f(x, far, z) > 0; k++) far += step
    let a = far - step, b = far
    for (let k = 0; k < 12; k++) { const m = (a + b) / 2; if (f(x, m, z) > 0) a = m; else b = m }
    return (a + b) / 2
}
/** A thin thing that lies on a field: its place across and up for each u and v, and how high it lies. Its edges are closed. */
function laid(f: Field, at: (u: number, v: number) => readonly [x: number, z: number], lift: number | ((u: number, v: number) => number), nu: number, nv: number, front = true): Mesh3D {
    const spot = (u: number, v: number): Vec3 => {
        const [x, z] = at(clamp(u), clamp(v)), y = meets(f, x, z, front), n = slope(f, x, y, z, 0.006), edge = u < 0 || u > 1 || v < 0 || v > 1
        return add3([x, y, z], n, edge ? -0.003 : typeof lift === 'number' ? lift : lift(u, v))
    }
    // One more row around it goes down to the cloth.
    const su = (k: number, n: number) => (k === 0 ? -1 : k === n + 2 ? 2 : (k - 1) / n)
    return closedSheet((i, j) => spot(su(i, nu), su(j, nv)), nu + 2, nv + 2, front)
}
/** A sheet from a grid of points, with the normals of its faces. */
function closedSheet(at: (i: number, j: number) => Vec3, nu: number, nv: number, front: boolean): Mesh3D {
    const grid = Array.from({ length: (nu + 1) * (nv + 1) }, (_, k) => at(k % (nu + 1), Math.floor(k / (nu + 1))))
    return sheetOf(grid, nu, nv, front ? [0, -1, 0] : [0, 1, 0])
}
function sheetOf(grid: readonly Vec3[], nu: number, nv: number, toward?: Vec3): Mesh3D {
    const g = (i: number, j: number) => grid[clamp(j, 0, nv) * (nu + 1) + clamp(i, 0, nu)]!
    const mesh = sheet((u, v) => g(Math.round(u * nu), Math.round(v * nv)), nu, nv), n = mesh.n
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
        const a = g(i + 1, j), b = g(i - 1, j), c = g(i, j + 1), d = g(i, j - 1)
        let q = unit3(cross3([a[0] - b[0], a[1] - b[1], a[2] - b[2]], [c[0] - d[0], c[1] - d[1], c[2] - d[2]]))
        if (toward && dot3(q, toward) < 0) q = [-q[0], -q[1], -q[2]]
        n.set(q, (j * (nu + 1) + i) * 3)
    }
    // Cloth that lies on cloth is open to the light.
    for (let k = 0; k < mesh.uv.length; k += 2) { const u = mesh.uv[k]!, v = mesh.uv[k + 1]!; mesh.uv[k] = u * 0.3 + v * 0.1; mesh.uv[k + 1] = u < 0.5 / nu || u > 1 - 0.5 / nu || v < 0.5 / nv || v > 1 - 0.5 / nv ? 0.55 : 1 }
    return mesh
}
const plain = (mesh: Mesh3D, open = 1): Mesh3D => { for (let k = 1; k < mesh.uv.length; k += 2) mesh.uv[k] = open; return mesh }
/** A button on a field. */
function button(f: Field, x: number, z: number, r = 0.0075, front = true): Mesh3D {
    const y = meets(f, x, z, front), n = slope(f, x, y, z, 0.006)
    return merge([lathe([[r, -0.002], [r, 0.0028], [r * 0.82, 0.0042], [r * 0.6, 0.003], [0, 0.003]], { sides: 8 }), lookAt([x, y, z], n)] as const)
}
function lookAt(at: Vec3, n: Vec3): readonly [number, number, number, number, number, number, number, number, number, number, number, number] {
    const s = unit3(cross3([0, 0, 1], n)), u = cross3(n, s)
    return [s[0], u[0], n[0], at[0], s[1], u[1], n[1], at[1], s[2], u[2], n[2], at[2]]
}
/** A shape that turns around an arm, from a profile of [radius, place along the arm]. */
function aroundArm(profile: readonly (readonly [number, number])[], side: 0 | 1, sides = 20): Mesh3D {
    const d = mirror(ARM, side), at = mirror(J.shoulder, side), s = unit3(cross3([0, 1, 0], d)), u = cross3(d, s)
    return plain(merge([lathe(profile, { sides }), [s[0], u[0], d[0], at[0], s[1], u[1], d[1], at[1], s[2], u[2], d[2], at[2]]]))
}
const END = UPPER_LONG + FORE_LONG
/** The end of a sleeve: a band around it, so that its edge is round. */
const sleeveEnd = (slot: Slot, more: number, at: number, wide = 0.02): Piece[] => ([0, 1] as const).map((side) => { const r = ARM_WIDE(at) + more, q = ARM_WIDE(at - wide) + more; return bind(slot, aroundArm([[q - 0.004, at - wide], [q + 0.0014, at - wide + 0.001], [r + 0.0022, at - 0.004], [r + 0.0012, at + 0.0008], [r - 0.003, at + 0.0008], [r - 0.0055, at - 0.004]], side, 22), weighTop()) })

const neckMiddle = (z: number) => 0.022 - (z - 1.47) * 0.1
/** How high the cloth is at a distance from the middle of the neck, for an angle from the front. */
function highAt(f: Field, a: number, r: number): number {
    let lo = 1.3, hi = 1.6
    for (let k = 0; k < 14; k++) { const z = (lo + hi) / 2; if (f(Math.sin(a) * r, neckMiddle(z) - Math.cos(a) * r * 1.04, z) < 0) lo = z; else hi = z }
    return lo
}
/** A ring around the neck: how far it is from the middle of the neck for an angle from the front, and its height. */
const collarSheet = (from: number, nu: number, rows: readonly ((a: number) => readonly [r: number, z: number])[]): Mesh3D => {
    const grid: Vec3[] = [], nv = rows.length - 1
    for (const row of rows) for (let i = 0; i <= nu; i++) {
        const a = lerp(from, TAU - from, i / nu), [r, z] = row(a)
        grid.push([Math.sin(a) * r, neckMiddle(z) - Math.cos(a) * r * 1.04, z])
    }
    return plain(sheetOf(grid, nu, nv))
}
const low = (a: number) => -0.5 - 0.5 * Math.cos(a)
const frontOf = (a: number) => Math.min(a, TAU - a)
/** A collar that stands, and whose leaf falls over to the outside and lies on the cloth. `from` is how far its two ends are apart, `wide` how far the leaf goes from the neck, and `point` how much farther it goes at the front. */
function collar(cloth: Field, o: { from: number; stand: number; high: number; wide: number; point: number; lift?: number; nu?: number }): Mesh3D {
    const { from, stand, high, wide, point, lift = 0.006, nu = 36 } = o, z0 = (a: number) => high + 0.03 * low(a)
    // Where the leaf ends. Behind, where the back is steep, it is as long as it is wide, and it lies on the cloth there.
    const ends = Array.from({ length: nu + 1 }, (_, k): readonly [r: number, z: number] => {
        const a = lerp(from, TAU - from, k / nu), far = stand + wide + point * hill(frontOf(a) - from, 0.8), z = highAt(cloth, a, far), least = z0(a) - wide * 1.2 - 0.012
        if (z >= least) return [far, Math.min(z + lift, z0(a) - 0.016)]
        let lo = stand, hi = far
        for (let q = 0; q < 14; q++) { const r = (lo + hi) / 2; if (cloth(Math.sin(a) * r, neckMiddle(least) - Math.cos(a) * r * 1.04, least) < 0) lo = r; else hi = r }
        return [lo + lift, Math.min(least + lift, z0(a) - 0.016)]
    }), end = (a: number) => ends[Math.round((a - from) / (TAU - 2 * from) * nu)]!, r3 = (a: number) => end(a)[0], z3 = (a: number) => end(a)[1]
    return collarSheet(from, nu, [
        (a) => [stand, z0(a) - 0.04], (a) => [stand + 0.0005, z0(a) - 0.003], (a) => [stand + 0.0035, z0(a)], (a) => [stand + 0.009, z0(a) - 0.004],
        (a) => { const r = lerp(stand + 0.009, r3(a), 0.55); return [r, Math.min(z0(a) - 0.005, Math.max(lerp(z0(a) - 0.004, z3(a), 0.5), highAt(cloth, a, r) + lift))] }, (a) => [r3(a), z3(a)], (a) => [r3(a) + 0.0005, z3(a) - lift],
    ])
}
/** The collar of a shirt. Under the collar of a coat, only its points are wide. */
const shirtCollar = (cloth: Field, under = false): Mesh3D => collar(cloth, { from: 0.15, stand: 0.0605, high: 1.519, wide: under ? 0.0105 : 0.03, point: under ? 0.03 : 0.016 })
const NECKTIE = (f: Field): Mesh3D => {
    const wide = along([[0, 0.026], [0.06, 0.0215], [0.08, 0.02], [0.14, 0.026], [0.8, 0.045], [0.94, 0.046], [1, 0.0]])
    const blade = laid(f, (u, v) => [(u - 0.5) * 2 * 0.72 * wide(0.075 + v * 0.925), lerp(1.45, 1.1, v)], (u, v) => 0.003 + 0.009 * Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2)) * (1 - 0.3 * v), 4, 14)
    const knot = merge([loft([[1.462, 0.0125, 0.009], [1.47, 0.0165, 0.0125], [1.484, 0.0205, 0.0145], [1.494, 0.0215, 0.0135], [1.498, 0.018, 0.009]].map(([z, rx, ry]) => Array.from({ length: 12 }, (_, k) => { const a = k / 12 * TAU; return [Math.cos(a) * rx!, Math.sin(a) * ry!, z! - 1.48] as Vec3 }))), pose3d({ at: [0, meets(f, 0, 1.458, true) + 0.004, 1.459], turn: [-0.25, 0, 0], scale: 1.1 })])
    return plain(merge(blade, knot))
}

// ── Shoes ───────────────────────────────────────────────────────────────────

type ShoeName = 'shoe' | 'sneaker' | 'boot' | 'flat'
const SOLE: readonly (readonly [y: number, half: number])[] = [[0.072, 0.0], [0.068, 0.017], [0.055, 0.029], [0.03, 0.034], [-0.02, 0.0335], [-0.07, 0.039], [-0.115, 0.0445], [-0.15, 0.0425], [-0.178, 0.033], [-0.195, 0.019], [-0.202, 0.0]]
function shoe(kind: ShoeName): Piece[] {
    const half = along([...SOLE].reverse().map(([y, w]) => [y, w] as const)), c = J.ankle, thick = kind === 'sneaker' ? 0.026 : kind === 'flat' ? 0.008 : 0.014, heel = kind === 'shoe' || kind === 'boot' ? 0.026 : thick
    // The outside of the foot is straighter than its inside.
    const bow = (y: number) => 0.004 - 0.16 * Math.max(0, -0.06 - y) * 0.35
    const upper: Field = (x, y, z) => {
        const px = x - c[0] - bow(y), py = y - c[1], top = lerp(0.1, 0.05, ramp(-py, 0.015, 0.12)) - 0.012 * ramp(-py, 0.12, 0.2), w = Math.max(0.004, half(clamp(py, -0.2, 0.071))) + 0.001, h = Math.max(0.01, top)
        const u = Math.abs(px) / w, v = clamp(z - thick * 0.6, -1, 9) / h, e = Math.pow(Math.pow(u, 2.6) + Math.pow(Math.max(0, v), 2.6), 1 / 2.6), side = (e - 1) * Math.min(w, h) * 0.9, along = Math.max(py - lerp(0.069, 0.056, ramp(z, 0.03, 0.095)), -0.203 - py)
        return Math.max(meet(side, along, 0.02), thick * 0.5 - z)
    }
    const leg: Field = limb([c[0], c[1] + 0.006, 0.07], [c[0], c[1] + 0.006, kind === 'boot' ? 0.24 : 0.12], 0.047, kind === 'boot' ? 0.055 : 0.044)
    const mouth: Field = kind === 'boot' ? (_x, _y, z) => 0.22 - z : kind === 'flat' ? (_x, y, z) => meet(0.034 + 0.03 * ramp(y - c[1], -0.02, 0.05) - z, Math.max(-0.118 - (y - c[1]), (y - c[1]) - 0.06), 0.012) : (_x, y, z) => lerp(0.084, 0.1, ramp(Math.abs(y - c[1]), 0.0, 0.07)) - z
    const body: Field = (x, y, z) => meet(kind === 'flat' ? upper(x, y, z) : join(upper(x, y, z), leg(x, y, z), 0.022), -mouth(x, y, z), 0.006)
    const lace = kind === 'flat' ? 0 : 0.0022
    const f: Field = (x, y, z) => { const py = y - c[1], px = x - c[0] - bow(y); return body(x, y, z) - lace * hill(px, 0.02) * ramp(-py, 0.02, 0.035) * (1 - ramp(-py, 0.1, 0.115)) * (z > 0.04 ? fold(py * 420) : 0) }
    const uv = (p: Vec3): readonly [number, number] => [p[1], kind === 'sneaker' && p[1] - c[1] < -0.135 ? 1.25 : 1]
    const leather = fieldMesh(f, { low: [c[0] - 0.075, c[1] - 0.22, -0.01], high: [c[0] + 0.075, c[1] + 0.09, 0.26], cell: 0.0072, triangles: kind === 'boot' ? 560 : 350, uv })
    // The sole: its outline one time low and one time high, and the heel.
    const outline = (grow: number, z: (y: number) => number, rise = 0): Vec3[] => {
        const ys = [0.07, 0.06, 0.04, 0.0, -0.05, -0.1, -0.14, -0.17, -0.188, -0.199], right = ys.map((y): Vec3 => [c[0] + bow(y + c[1]) + half(y) + grow, c[1] + y, z(y) + rise]), left = [...ys].reverse().map((y): Vec3 => [c[0] + bow(y + c[1]) - half(y) - grow, c[1] + y, z(y) + rise])
        return [...right, ...left].reverse()
    }
    const toe = (y: number) => 0.012 * ramp(-y, 0.15, 0.21), arch = (y: number) => toe(y) + (heel > thick ? 0.5 * (heel - thick) * hill(y + 0.005, 0.05) : 0)
    const sole = plain(merge(loft([outline(0.0015, arch), outline(0.0045, arch, 0.003), outline(0.0045, arch, thick - 0.003), outline(0.001, arch, thick + 0.004)])))
    const weigh: Weigh = (_x, y, z) => { const t = ramp(c[1] - y, 0.1, 0.16) * (1 - ramp(z, 0.1, 0.14)); return [[LEFT + FOOT, 1 - t], [LEFT + TOE, t]] }
    return ([0, 1] as const).flatMap((side) => {
        const flip = (w: Weigh): Weigh => (x, y, z) => w(Math.abs(x), y, z).map(([b, k]) => [side === 0 ? b : b - LEFT + RIGHT, k] as const)
        return [bind('shoes', mirrored(leather, side), flip(weigh)), bind('sole', mirrored(sole, side), flip(weigh))]
    })
}
/** The mesh of the left side, or its mirror. */
export function mirrored(mesh: Mesh3D, side: 0 | 1): Mesh3D {
    if (side === 0) return mesh
    const p = mesh.p.slice(), n = mesh.n.slice(), i = mesh.i.slice()
    for (let k = 0; k < p.length; k += 3) { p[k] = -p[k]!; n[k] = -n[k]! }
    for (let k = 0; k < i.length; k += 3) [i[k + 1], i[k + 2]] = [i[k + 2]!, i[k + 1]!]
    return { ...mesh, p, n, i }
}

// ── Outfits ─────────────────────────────────────────────────────────────────

const TRUNK_WOMAN: Trunk = {
    wide: (z) => TRUNK.wide(z) * (1 + 0.035 * hill(z - 0.9, 0.16) - 0.05 * hill(z - 1.1, 0.12)), front: TRUNK.front, back: (z) => TRUNK.back(z) * (1 + 0.05 * hill(z - 0.9, 0.12)),
}
function trunkOf(woman: boolean, more: number, box?: number): Field {
    const f = trunkField(woman ? TRUNK_WOMAN : TRUNK, more, box)
    if (!woman) return f
    const bust = egg([0.068, -0.083 - more * 0.6, 1.292], [0.07, 0.05, 0.066])
    return (x, y, z) => (y > 0.02 || z < 1.15 ? f(x, y, z) : join(f(x, y, z), bust(Math.abs(x), y, z), 0.06))
}

/** The cloth of the trunk and the sleeves. `open` is the V at the front that shows what is under it. */
interface Top { woman: boolean; more: number; sleeves: readonly [number, number, number] | null; to?: number; open?: { half: (z: number) => number; deep: number }; skirt?: (x: number, y: number, z: number) => number; box?: number }
function topField({ woman, more, sleeves, to = 1, open, skirt, box }: Top): Field {
    const trunk = between(trunkOf(woman, more, box), 0.8, 1.54), arms = sleeves && armField(sleeves, to)
    return (x, y, z) => {
        let d = trunk(x, y, z)
        if (skirt && z < 1.2) d = join(d, skirt(x, y, z), 0.05)
        if (open && y < 0.03) { const w = open.half(z); d += open.deep * (1 - ramp(Math.abs(x), w - 0.008, w + 0.006)) }
        return arms ? join(d, arms(x, y, z), 0.04) : d
    }
}
/** The ends of a top: its hem, which is not the hem of the sleeves, and its neck, which is lower at the front. */
const endsOf = (hem: number, neck = 1.492): Field => (x, y, z) => { const r = Math.hypot(x, y - 0.02); return Math.max(onArmIn(x, y, z) ? -9 : hem - z, -Math.max(neck - 0.16 * Math.max(0, 0.03 - y) - 0.3 * Math.max(0, r - 0.068) - z, r - 0.098)) }
/** A skirt that gets wider to its hem. */
const skirtField = (from: number, to: number, wide: number, deep: number, flare: number, power = 0.8): Field => (x, y, z) => {
    const u = clamp((from - z) / (from - to)), r = 1 + flare * Math.pow(u, power), a = x / (wide * r), b = (y - 0.004) / (deep * r), e = Math.pow(Math.pow(Math.abs(a), 2.2) + Math.pow(Math.abs(b), 2.2), 1 / 2.2)
    // It starts under the cloth of the trunk, so that no ring shows where it comes out.
    return Math.max((e - 1) * Math.min(wide, deep) * r * 0.8 + 0.022 * ramp(z, from - 0.13, from), z - from - 0.04, to - z)
}
const skinMesh = (f: Field, lowAt: Vec3, highAt: Vec3, triangles: number, weigh: Weigh, hidden?: Field): Piece => bind('skin', fieldMesh(f, { low: lowAt, high: highAt, cell: 0.0105, triangles, uv: () => [0.05, 0.03], ...(hidden ? { hidden } : {}) }), weigh)

function hands(detail: number): Piece[] {
    return ([0, 1] as const).flatMap((side) => handMeshes(detail).map(({ mesh, weigh }) => {
        for (let k = 0; k < mesh.uv.length; k += 2) { mesh.uv[k] = 0.25; mesh.uv[k + 1] = 0 }
        return bind('skin', mirrored(mesh, side), (x, y, z) => weigh(Math.abs(x), y, z).map(([b, w]) => [side === 0 ? b : b - LEFT + RIGHT, w] as const))
    }))
}
/** The seat of trousers: its front is flat, down to where the legs part. */
const SEAT: Trunk = {
    wide: along([[0.77, 0.09], [0.82, 0.128], [0.88, 0.163], [0.94, 0.162], [1.0, 0.153], [1.07, 0.137], [1.14, 0.135]]),
    front: along([[0.76, 0.005], [0.8, 0.034], [0.84, 0.062], [0.88, 0.083], [0.93, 0.097], [0.98, 0.1], [1.05, 0.0995], [1.14, 0.1]]),
    back: along([[0.76, 0.01], [0.8, 0.07], [0.84, 0.108], [0.88, 0.12], [0.94, 0.12], [1.0, 0.104], [1.07, 0.085], [1.14, 0.083]]),
}
/** Trousers hang behind the heel of the shoe, and the leg in them does not. */
const hemBack = (z: number): number => ramp(z, 0.27, 0.1)
function trousers(look: Look, waist: number, o: { more?: readonly [number, number, number]; deep?: number; slot?: Slot } = {}): Piece {
    const more = o.more ?? [0.012, 0.016, 0.022], bare = legField(more, 0.05), legs: Field = (x, y, z) => { const q = hemBack(z); return bare(x, y - 0.013 * q, z) - 0.003 * q }, woman = look.woman && !look.child, seat = between(trunkField({ wide: (z) => SEAT.wide(z) * (woman ? 1.03 : 1), front: SEAT.front, back: (z) => SEAT.back(z) * (woman ? 1.05 : 1) }, 0.008), 0.765, 1.2), f: Field = (x, y, z) => join(legs(x, y, z), seat(x, y, z), 0.06)
    return cloth(o.slot ?? 'bottom', f, { low: [-0.28, -0.2, 0.03], high: [0.28, 0.22, waist + 0.02], triangles: waist < 0.9 ? 1300 : 1750, cut: (_x, _y, z) => Math.max(z - waist, 0.048 - z), reach: [0.009, 0.02], fold: legFolds(o.deep ?? 0.0105), weigh: weighLegs, folds: [kneeFold(0.0085), hipFold(0.0085)], stripe: (p) => Math.atan2(p[0] - Math.sign(p[0]) * 0.1, -p[1]) * 0.1, detail: look.detail })
}
/** The ends of trousers. */
function legEnds(slot: Slot, more: number, z0: number): Piece[] {
    const r = LEG_WIDE(z0) + more + 0.003, q = LEG_WIDE(z0 + 0.022) + more + 0.003
    const ring = plain(merge([lathe([[q - 0.004, 0.022], [q + 0.0012, 0.021], [r + 0.0022, 0.004], [r + 0.0012, 0], [r - 0.003, 0], [r - 0.0055, 0.005]].reverse() as [number, number][], { sides: 22 }), pose3d({ at: [LEG_X(z0), LEG_Y(z0) + 0.013, z0] })]))
    return ([0, 1] as const).map((side) => bind(slot, mirrored(ring, side), weighLegs))
}
function belt(look: Look, z0: number): Piece[] {
    const trunk = trunkOf(look.woman && !look.child, 0.0155), ring = (z: number, more: number): Vec3[] => Array.from({ length: 36 }, (_, k) => { const a = k / 36 * TAU, dx = Math.cos(a), dy = Math.sin(a); let lo = 0.02, hi = 0.3; for (let s = 0; s < 14; s++) { const m = (lo + hi) / 2; if (trunk(dx * m, dy * m, z) < 0) lo = m; else hi = m } return [dx * (lo + more), dy * (lo + more), z] })
    const strap = plain(loft([ring(z0, -0.004), ring(z0, 0.002), ring(z0 + 0.034, 0.002), ring(z0 + 0.034, -0.004)], { caps: false })), y = -(meets(trunk, 0, z0 + 0.017, true))
    const buckle = merge(...([[-0.021, 0, 0.003, 0.036], [0.021, 0, 0.003, 0.036], [0, 0.0165, 0.042, 0.004], [0, -0.0165, 0.042, 0.004]] as const).map(([x, z, w, h]) => [tube(w < h ? [[0, 0, -h / 2], [0, 0, h / 2]] : [[-w / 2, 0, 0], [w / 2, 0, 0]], 0.0024, { sides: 6 }), pose3d({ at: [x, -y - 0.004, z0 + 0.017 + z] })] as const))
    const weigh = weighLegs
    return [bind('belt', strap, weigh), bind('metal', buckle, weigh)]
}
const cuffs = (slot: Slot, r: number, from: number, to: number): Piece[] => ([0, 1] as const).map((side) => bind(slot, aroundArm([[r * 0.8, from], [r * 1.04, from], [r * 1.02, (from + to) / 2], [r, to - 0.002], [r * 0.94, to], [r * 0.8, to - 0.004]], side, 26), weighTop()))

function outfit(look: Look): Piece[] {
    const { wear, detail } = look, woman = look.woman && !look.child, out: Piece[] = [], top = weighTop(), put = (...pieces: Piece[]) => { out.push(...pieces) }
    const box: [Vec3, Vec3] = [[-0.68, -0.24, 0.6], [0.68, 0.24, 1.56]]
    const elbows = [elbowFold(0.0085), armUpFold(0.006)]
    const V = (from: number, to: number, half: number) => (z: number) => half * clamp((z - to) / (from - to))
    const shirtFront = (half: number, to: number) => { const f = trunkOf(woman, 0.006); return plain(laid(f, (u, v) => { const z = lerp(1.485, to, v); return [(u - 0.5) * 2 * Math.max(0.012, half * clamp((z - to) / (1.485 - to)) + 0.012), z] }, 0.0005, woman ? 10 : 8, woman ? 16 : 10)) }
    const placket = (f: Field, from: number, to: number, wide = 0.015, lift = 0.003) => plain(laid(f, (u, v) => [(u - 0.5) * 2 * wide, lerp(from, to, v)], lift, 2, 14))
    const buttons = (f: Field, zs: readonly number[], x = 0, r = 0.006) => plain(merge(...zs.map((z) => button(f, x, z, r))))
    /** Lapels and the collar that they go on from, on a coat. */
    const lapels = (f: Field, from: number, to: number, half: number, wide: number, slot: Slot = 'top') => {
        const edge = V(from, to, half), width = along([[0, wide * 0.62], [0.16, wide * 0.9], [0.24, wide], [0.5, wide * 0.8], [0.8, wide * 0.42], [1, 0.006]])
        for (const s of [1, -1]) put(bind(slot, laid(f, (u, v) => { const t = lerp(0.14, 1, v), z = lerp(from, to, t); return [s * (edge(z) - 0.004 + width(t) * u), z + 0.018 * u * (1 - v)] }, (u) => 0.0045 + 0.0035 * Math.sin(u * Math.PI), 5, 14), top))
        put(bind(slot, collar(f, { from: 0.66, stand: 0.075, high: 1.513, wide: wide * 0.55, point: 0.012, lift: 0.008, nu: 30 }), top))
    }
    const pockets = (f: Field, z: number, x: number, w: number, h: number, weigh: Weigh, lift = 0.0045, slot: Slot = 'top') => { for (const s of [1, -1]) put(bind(slot, laid(f, (u, v) => [s * (x + (u - 0.5) * w), z + (v - 0.5) * h - 0.06 * (x + (u - 0.5) * w)], lift, 6, 4), weigh)) }
    switch (wear) {
        case 'shirt': case 'vest': {
            const shirtFold: Fold = (x, y, z) => {
                const a = Math.atan2(x, -y), waist = (1 - ramp(z, 1.07, 1.24)) * fold(a * 13 + 3 * noise3(a * 2, z * 4, 0, 21)) * 0.8, pull = hill(Math.abs(x) - 0.12, 0.1) * ramp(z, 1.12, 1.24) * (1 - ramp(z, 1.28, 1.37)) * fold(z * 44 - Math.abs(x) * 52 * (y < 0 ? 1 : 0.6) + noise3(x * 8, y * 8, z * 8, 22) * 3) * 0.7
                const back = y > 0 ? hill(x, 0.12) * ramp(z, 1.1, 1.2) * (1 - ramp(z, 1.35, 1.42)) * fold(x * 70 + noise3(x * 5, 0, z * 5, 23) * 3) * 0.4 : 0
                return 0.0062 * (waist + pull + back) + sleeveFolds(0.0088)(x, y, z)
            }
            const bulge = 0.008
            const f = topField({ woman, more: 0.011 + bulge * 0.2, sleeves: [0.0065, 0.0115, 0.0165], to: 0.97 }), hem = wear === 'vest' ? 1.28 : 1.02
            if (wear === 'shirt') {
                // The cloth is loose over the belt, and it goes into the trousers.
                const g: Field = (x, y, z) => f(x, y, z) - 0.008 * hill(z - 1.125, 0.07) * (z > 1.02 ? 1 : 0) + (Math.abs(x) < 0.2 ? 0.02 * ramp(z, 1.09, 1.062) : 0)
                put(cloth('top', g, { low: box[0], high: box[1], triangles: 3050, fold: shirtFold, cut: endsOf(hem), weigh: top, folds: elbows, detail }))
                const flat: Field = (x, y, z) => g(x, y, z) - 0.003
                put(bind('top', placket(flat, 1.452, 1.09), top), bind('button', buttons((x, y, z) => flat(x, y, z) - 0.003, [1.42, 1.345, 1.27, 1.195, 1.125], 0, 0.0052), top), ...belt(look, 1.03))
                put(bind('top', laid(flat, (u, v) => [0.082 + (u - 0.5) * 0.09, 1.315 + (v - 0.5) * 0.1 - 0.012 * (v < 0.3 ? (1 - Math.abs(2 * u - 1)) : 0)], 0.003, 4, 4), top))
                put(bind('top', shirtCollar(g), top), ...cuffs('top', 0.0405, END - 0.056, END - 0.002))
                if (look.tie) put(bind('tie', NECKTIE((x, y, z) => flat(x, y, z) - 0.002), top))
            } else {
                const half = V(1.475, 1.17, 0.06), trunk0 = trunkOf(woman, 0.02), trunk: Field = (x, y, z) => trunk0(x, y, z) - 0.009 * ramp(z, 1.07, 1.0) - 0.005 * ramp(Math.abs(x), 0.07, 0.13) * ramp(z, 1.14, 1.2), arm = (z: number) => lerp(0.21, 0.122, ramp(z, 1.18, 1.34))
                // Sleeves and shoulders of the shirt, and the vest over them.
                put(cloth('shirt', f, { low: [-0.68, -0.2, 0.95], high: [0.68, 0.22, 1.56], triangles: 1900, fold: shirtFold, cut: endsOf(hem), weigh: top, folds: elbows, hidden: (x, _y, z) => Math.max(Math.abs(x) - arm(z) + 0.004, z - 1.46), detail }))
                const whole: Field = trunk, vest: Field = (x, y, z) => meet(meet(trunk(x, y, z), -Math.max(Math.abs(x) - half(z), y, z - 1.5), 0.005), Math.abs(x) - arm(z), 0.006), vestEnds: Field = (x, y, z) => Math.max(0.985 - 0.04 * hill(Math.abs(x) - 0.04, 0.05) * (y < 0 ? 1 : 0) - z, z - 1.49)
                // A line of cloth along the edges.
                for (const s of [1, -1]) {
                    put(bind('top', laid(whole, (u, v) => { const z = lerp(1.478, 1.175, v); return [s * (half(z) - 0.003 + 0.011 * u), z] }, 0.003, 2, 14), top))
                    for (const front of [true, false]) put(bind('top', laid(whole, (u, v) => { const z = lerp(1.455, 1.3, v); return [s * (arm(z) - 0.011 + 0.012 * u), z] }, 0.003, 2, 12, front), top))
                }
                put(cloth('top', vest, { low: [-0.24, -0.22, 0.92], high: [0.24, 0.24, 1.54], triangles: 1180, fold: (x, y, z) => 0.0042 * (hill(z - 1.1, 0.14) * fold(z * 58 + Math.abs(x) * 22 + noise3(x * 8, y * 8, z * 8, 31) * 4) * (0.4 + ramp(Math.abs(x), 0.03, 0.12))), cut: vestEnds, weigh: top, folds: [hipFold(0.004)], detail }))
                put(bind('shirt', shirtFront(0.07, 1.16), top), bind('button', buttons(vest, [1.155, 1.105, 1.055, 1.01], 0.004, 0.0065), top), bind('shirt', shirtCollar(f), top), ...cuffs('shirt', 0.0405, END - 0.056, END - 0.002))
                for (const [z, w] of [[1.06, 0.075], [1.29, 0.07]] as const) for (const s of z > 1.2 ? [1] : [1, -1]) put(bind('lining', laid(vest, (u, v) => [s * (0.075 + (u - 0.5) * w), z + (v - 0.5) * 0.016 + (u - 0.5) * 0.012], 0.003, 4, 2), top))
                if (look.tie) put(bind('tie', NECKTIE(trunkOf(woman, 0.007)), top))
            }
            put(trousers(look, wear === 'vest' ? 1.04 : 1.06), ...legEnds('bottom', 0.022, 0.048), ...shoe('shoe'))
            break
        }
        case 't-shirt': {
            const f0 = topField({ woman, more: 0.014, sleeves: [0.011, 0.019, 0.025], to: 0 }), f: Field = (x, y, z) => f0(x, y, z) - (onArmIn(x, y, z) ? 0 : 0.011 * ramp(z, 1.05, 0.96))
            const ends = endsOf(0.93, 1.48), cut: Field = (x, y, z) => Math.max(ends(x, y, z), onArmIn(x, y, z) ? onArm(x, y, z).t - 0.19 : -9)
            put(cloth('top', f, { cut, low: [-0.42, -0.24, 0.9], high: [0.42, 0.24, 1.56], triangles: 3000, fold: (x, y, z) => 0.0065 * (hill(z - 1.1, 0.2) * fold(z * 34 + Math.abs(x) * 26 * (y < 0 ? 1 : -1) + noise3(x * 7, y * 7, z * 7, 41) * 4) * (0.4 + 0.6 * ramp(Math.abs(x), 0.02, 0.12)) + 0.7 * hill(Math.abs(x) - 0.13, 0.1) * ramp(z, 1.18, 1.26) * (1 - ramp(z, 1.37, 1.43)) * fold(z * 48 - Math.abs(x) * 50)) + sleeveFolds(0.006, 0)(x, y, z), weigh: weighTop(0.25), folds: [armUpFold(0.007)], detail }))
            put(bind('top', collar((x, y, z) => Math.max(f(x, y, z), ends(x, y, z)), { from: 0, stand: 0.066, high: 1.487, wide: 0.029, point: 0, lift: 0.004, nu: 44 }), top))
            const bare = armField([0, 0, 0])
            put(skinMesh(bare, [-0.68, -0.12, 0.96], [0.68, 0.12, 1.5], 1100, top, (x, y, z) => onArm(x, y, z).t - 0.14), trousers(look, 1.0), ...legEnds('bottom', 0.022, 0.048), ...sleeveEnd('top', 0.0168, 0.19, 0.016), ...shoe('sneaker'))
            break
        }
        case 'sweater': case 'hoodie': {
            const hood = wear === 'hoodie', more = hood ? 0.021 : 0.0165, f = topField({ woman, more, sleeves: [hood ? 0.015 : 0.0105, hood ? 0.0195 : 0.0145, hood ? 0.0225 : 0.0175], to: 0.9, box: 2.2 })
            const rib = trunkOf(woman, 0.0225), g: Field = (x, y, z) => join(f(x, y, z) - 0.014 * hill(z - 1.02, 0.07) * (hood ? 1 : 0.6), Math.max(rib(x, y, z), z - 0.99), 0.012)
            const folds2: Fold = (x, y, z) => { const a = Math.atan2(x, -y), n = noise3(x * 6, y * 6, z * 6, 51) * 3.5; return (hood ? 0.0085 : 0.006) * (hill(z - 1.06, 0.12) * fold(z * 46 + Math.sin(a * 3 + n) * 1.4 + n) * 0.8 + 0.8 * hill(Math.abs(x) - 0.13, 0.11) * ramp(z, 1.14, 1.24) * (1 - ramp(z, 1.38, 1.44)) * fold(z * 40 - Math.abs(x) * 46 + n)) * ramp(z, 0.985, 1.01) + (z < 0.99 && Math.abs(x) < 0.25 ? 0.0012 * Math.sin(a * 70) : 0) + sleeveFolds(hood ? 0.011 : 0.0085, 1.15, 1, UPPER_LONG + FORE_LONG * 0.9)(x, y, z) }
            put(cloth('top', g, { low: [-0.68, -0.26, 0.88], high: [0.68, 0.26, 1.56], triangles: 3300, fold: folds2, cut: endsOf(0.945, hood ? 1.52 : 1.495), weigh: weighTop(0.2), folds: [elbowFold(0.01), armUpFold(0.007)], detail }))
            put(...cuffs('top', hood ? 0.0395 : 0.0375, END - 0.048, END - 0.004))
            if (hood) {
                put(bind('top', laid(g, (u, v) => { const z = lerp(1.0, 1.17, v); return [(u - 0.5) * 2 * lerp(0.125, 0.075, ramp(v, 0.25, 1)), z] }, 0.006, 8, 6), weighTop(0.2)))
                // The hood lies on the back, around the neck.
                const roll: Field = (x, y, z) => { const a = Math.atan2(x, y - 0.02), behind = 0.5 + 0.5 * Math.cos(a), R = 0.083 + 0.026 * behind, q = Math.hypot(x, (y - 0.03) * 0.95) - R, h = z - (1.474 + 0.034 * behind - 0.028 * (1 - behind)), tall = 0.03 + 0.016 * behind; return (Math.hypot(q / (0.021 + 0.016 * behind), h / tall) - 1) * 0.022 - 0.004 * fold(a * 4 + 1) * behind - 0.0025 * fold(h * 120 + a * 3) * behind }
                const bag: Field = egg([0, 0.125, 1.44], [0.1, 0.045, 0.085])
                put(bind('top', fieldMesh((x, y, z) => Math.max(join(roll(x, y, z), bag(x, y, z), 0.05), -limb([0, 0.026, 1.4], [0, 0.0, 1.62], 0.064, 0.07)(x, y, z)), { low: [-0.17, -0.14, 1.33], high: [0.17, 0.21, 1.58], cell: 0.011, triangles: 900, uv: (p) => [p[0] + p[2], 1] }), (x, y, z) => top(x * 0.6, y, Math.min(z, 1.49))))
                for (const s of [1, -1]) { const y = meets(g, s * 0.035, 1.4, true); put(bind('lining', plain(tube([[s * 0.03, -0.072, 1.452], [s * 0.034, y - 0.008, 1.42], [s * 0.037, meets(g, s * 0.037, 1.36, true) - 0.005, 1.36], [s * 0.034, meets(g, s * 0.034, 1.31, true) - 0.005, 1.31]], 0.0032, { sides: 6 })), top)) }
            } else {
                put(bind('top', collar((x, y, z) => Math.max(g(x, y, z), z - 1.495), { from: 0, stand: 0.0625, high: 1.503, wide: 0.026, point: 0, lift: 0.005, nu: 44 }), top))
            }
            put(trousers(look, 1.0, hood ? { deep: 0.009 } : {}), ...legEnds('bottom', 0.022, 0.048), ...shoe(hood ? 'sneaker' : 'shoe'))
            break
        }
        case 'suit': case 'lab coat': case 'coat': {
            const lab = wear === 'lab coat', heavy = wear === 'coat', more = heavy ? 0.029 : lab ? 0.02 : 0.0175, end = heavy ? 0.56 : lab ? 0.6 : 0.835, from = 1.476, to = heavy ? 1.22 : lab ? 1.2 : 1.135
            const half = V(from, to, heavy ? 0.045 : 0.064)
            const skirt = skirtField(1.12, end - 0.1, heavy ? 0.163 : lab ? 0.158 : 0.152, heavy ? 0.132 : lab ? 0.128 : 0.117, heavy ? 0.55 : lab ? 0.5 : 0.42)
            // Below the last button the two fronts go apart.
            const apart = lab ? { z: 0.88, k: 0.17 } : heavy ? { z: 0.8, k: 0.12 } : { z: 1.02, k: 0.34 }
            const f0 = topField({ woman, more, sleeves: heavy ? [0.018, 0.023, 0.028] : lab ? [0.013, 0.018, 0.022] : [0.011, 0.0135, 0.0165], to: heavy ? 1 : 0.955, open: { half, deep: more + 0.004 }, skirt, box: 2.25 })
            const f: Field = (x, y, z) => { const d = f0(x, y, z); return y < 0.02 && z < apart.z + 0.02 ? meet(d, -Math.max(Math.abs(x + 0.004) - Math.max(0, apart.z - z) * apart.k, y + 0.04, z - apart.z), 0.008) : d }
            const pulls: Fold = (x, y, z) => {
                const n = noise3(x * 7, y * 7, z * 7, 61) * 3.2, a = Math.atan2(x, -y), hem = (1 - ramp(z, end, end + 0.45)) * fold(a * (heavy ? 5 : 6) + n * 0.8 + (y > 0 ? 1 : 0)) * (heavy ? 1.8 : lab ? 1.7 : 0.9)
                const at = to - 0.02, waist = hill(z - at, 0.2) * ramp(Math.abs(x), 0.0, 0.06) * fold((z - at) * 40 * (1 + Math.abs(x)) - Math.abs(x) * 50 * Math.sign(z - at) + n) * 0.6, pit = hill(Math.abs(x) - 0.14, 0.09) * ramp(z, 1.14, 1.24) * (1 - ramp(z, 1.28, 1.38)) * fold(z * 40 - Math.abs(x) * 44 + n) * 0.8
                return (heavy ? 0.009 : 0.008) * (hem + waist + pit) + sleeveFolds(heavy ? 0.0115 : lab ? 0.011 : 0.0095, heavy ? 1 : 0.85)(x, y, z)
            }
            const weigh = weighTop(0.86, 0.12)
            put(cloth('top', f, { low: [-0.7, -0.3, end - 0.03], high: [0.7, 0.32, 1.56], triangles: heavy || lab ? 2800 : 2650, fold: pulls, cut: endsOf(end), weigh, folds: [elbowFold(heavy ? 0.011 : 0.0085), armUpFold(0.006), hipFold(0.006)], detail }))
            lapels(f, from, to, heavy ? 0.045 : 0.064, heavy ? 0.095 : lab ? 0.072 : 0.078)
            put(bind('shirt', shirtFront(0.075, to - 0.01), top))
            if (!heavy) put(bind('shirt', shirtCollar(trunkOf(woman, 0.006), true), top), ...cuffs('shirt', 0.039, END - 0.03, END - 0.0))
            if (heavy) {
                // A scarf.
                const scarf: Field = (x, y, z) => { const r = Math.hypot(x, (y - 0.012) * 1.04), a = Math.atan2(x, y); return (Math.hypot((r - 0.078) / 0.023, (z - 1.5 - (y - 0.01) * 0.22) / 0.036) - 1) * 0.021 - 0.0035 * fold((z - y * 0.25) * 150 + a * 2 + noise3(x * 20, y * 20, z * 20, 71) * 3) }
                put(bind('tie', fieldMesh(scarf, { low: [-0.13, -0.12, 1.42], high: [0.13, 0.15, 1.58], cell: 0.009, triangles: 800, uv: (p) => [p[2] * 2, 1] }), (x, y, z) => top(x * 0.6, y, Math.min(z, 1.5))))
            } else if (look.tie) put(bind('tie', NECKTIE(trunkOf(woman, 0.007)), top))
            const face: Field = (x, y, z) => f(x, y, z) - 0.002
            if (lab) {
                pockets(face, 0.93, 0.115, 0.14, 0.16, weigh)
                put(bind('top', laid(face, (u, v) => [0.095 + (u - 0.5) * 0.095, 1.305 + (v - 0.5) * 0.11], 0.0045, 4, 4), top), bind('button', buttons(face, [1.17, 1.07, 0.97, 0.9], -0.006, 0.0075), weigh))
                for (const [x, slot] of [[0.078, 'tie'], [0.093, 'metal']] as const) put(bind(slot, plain(tube([[x, meets(face, x, 1.35, true) - 0.006, 1.335], [x, meets(face, x, 1.36, true) - 0.006, 1.388]], 0.0038, { sides: 8 })), top))
                put(bind('top', laid(face, (u, v) => [-0.004 + (u - 0.5) * 0.004, lerp(1.19, 0.86, v)], 0.003, 1, 12), weigh))
            } else if (heavy) {
                pockets(face, 0.92, 0.125, 0.15, 0.055, weigh, 0.006)
                put(bind('button', buttons(face, [1.2, 1.09, 0.98, 0.87], 0.004, 0.012), weigh))
            } else {
                pockets(face, 0.985, 0.108, 0.125, 0.044, weigh, 0.005)
                put(bind('top', laid(face, (u, v) => [0.098 + (u - 0.5) * 0.085, 1.318 + (v - 0.5) * 0.02 + (u - 0.5) * 0.012], 0.004, 4, 2), top), bind('button', buttons(face, [1.125, 1.03], -0.004, 0.0085), weigh))
            }
            put(...sleeveEnd('top', heavy ? 0.028 : lab ? 0.0215 : 0.0163, heavy ? END : UPPER_LONG + FORE_LONG * 0.955, heavy ? 0.03 : 0.022), trousers(look, heavy || lab ? 0.8 : 1.0), ...legEnds('bottom', 0.022, 0.048), ...shoe('shoe'))
            break
        }
        case 'dress': {
            const end = 0.44, skirt = skirtField(1.115, end - 0.02, 0.137, 0.105, 0.92, 0.75), f0 = topField({ woman, more: 0.01, sleeves: [0.012, 0.012, 0.01], to: 0, skirt }), ends = endsOf(end, 1.462)
            const cut: Field = (x, y, z) => Math.max(ends(x, y, z), onArmIn(x, y, z) ? onArm(x, y, z).t - 0.2 : -9, z - 1.395 - 0.75 * Math.max(0, Math.abs(x) - 0.055) - 1.4 * Math.max(0, y + 0.005))
            const drop: Fold = (x, y, z) => {
                const a = Math.atan2(x, -y), u = clamp((1.1 - z) / 0.66), n = noise3(Math.cos(a) * 1.6, Math.sin(a) * 1.6, z * 2, 81) * 2.6, long = ramp(z, 1.1, 1.02) * lerp(0.35, 2.6, u) * fold(a * 9 + n) * 0.0085, waist = hill(z - 1.1, 0.12) * fold(z * 60 + Math.abs(x) * 34 + n) * 0.0035
                return long + waist + sleeveFolds(0.0055, 0)(x, y, z)
            }
            put(cloth('top', f0, { cut, low: [-0.42, -0.36, end - 0.03], high: [0.42, 0.36, 1.56], triangles: 3800, fold: drop, weigh: weighTop(0.84, 0.5), folds: [armUpFold(0.004), hipFold(0.006)], detail }))
            const band = trunkOf(woman, 0.0155), ring = (z: number, m: number): Vec3[] => Array.from({ length: 36 }, (_, k) => { const a = k / 36 * TAU, dx = Math.cos(a), dy = Math.sin(a); let lo = 0.02, hi = 0.3; for (let s = 0; s < 14; s++) { const q = (lo + hi) / 2; if (band(dx * q, dy * q, z) < 0) lo = q; else hi = q } return [dx * (lo + m), dy * (lo + m), z] })
            put(...sleeveEnd('top', 0.0115, 0.2, 0.016), bind('belt', plain(loft([ring(1.085, -0.004), ring(1.085, 0.002), ring(1.118, 0.002), ring(1.118, -0.004)], { caps: false })), top))
            const bare = armField([0, 0, 0]), neck = between(trunkOf(woman, 0.002), 1.3, 1.472), throat = limb([0, 0.026, 1.43], [0, 0.0135, 1.58], 0.053, 0.0425), chest: Field = (x, y, z) => Math.max(join(join(neck(x, y, z), throat(x, y, z), 0.035), bare(x, y, z), 0.03), z - 1.53)
            put(skinMesh(chest, [-0.68, -0.16, 0.96], [0.68, 0.16, 1.55], 1500, top, (x, y, z) => (z > 1.385 && Math.abs(x) < 0.13 ? 1 : onArm(x, y, z).t - 0.15)))
            const legs = legField([0, 0, 0]), bareFoot = footField()
            put(skinMesh((x, y, z) => join(legs(x, y, z), bareFoot(Math.abs(x), y, z), 0.02), [-0.24, -0.2, 0.0], [0.24, 0.16, 0.95], 1300, weighLegs, (_x, _y, z) => 0.62 - z), ...shoe('flat'))
            break
        }
    }
    return out
}
/** Is a place on an arm, and not on the trunk? */
const onArmIn = (x: number, y: number, z: number): boolean => { const { t, up } = onArm(x, y, z); return t > 0.06 && up > -0.11 && Math.abs(x) > 0.155 }
/** A foot of the left side, for shoes that show it. */
function footField(): Field {
    const c = J.ankle, heel = limb([c[0], c[1], 0.12], [c[0], c[1] + 0.012, 0.055], 0.037, 0.034), sole = limb([c[0], c[1] + 0.02, 0.045], [c[0] + 0.004, c[1] - 0.1, 0.03], 0.033, 0.026), back = limb([c[0], c[1] - 0.01, 0.085], [c[0] + 0.003, c[1] - 0.1, 0.042], 0.028, 0.021)
    return (x, y, z) => join(join(heel(x, y, z), sole(x, y, z), 0.02), back(x, y, z), 0.03)
}

/** All pieces of a person. */
export function dress(look: Look): Piece[] {
    const face: Face = { drawn: look.face === 'drawn', round: look.woman || look.child ? 1 : 0, child: look.child ? 1 : 0 }, hat = hatMeshes(look.hat), hair = hairMesh(look.hair, look.detail, hat?.band), beard = beardMesh(look.beard, face)
    const headWeigh: Weigh = (_x, _y, z) => { const head = ramp(z, 1.515, 1.585), neck = ramp(z, 1.44, 1.5); return [[HEAD, head], [NECK, (1 - head) * neck], [CHEST, (1 - head) * (1 - neck)]] }
    const hairWeigh: Weigh = (_x, _y, z) => { const loose = look.hair === 'long' || look.hair === 'ponytail' ? 1 - ramp(z, 1.4, 1.58) : 0; return [[HEAD, 1 - loose], [NECK, loose * 0.7], [CHEST, loose * 0.3]] }
    const out = outfit(look)
    out.push(bind('skin', headMesh(face, look.detail, hair?.hidden), headWeigh), ...hands(look.detail))
    if (face.drawn) out.push(bind('skin', lidsMesh(face), follow(HEAD)), bind('eyes', eyesMesh(), follow(HEAD)), bind('brows', browsMesh(face), follow(HEAD)))
    if (hair) out.push(bind('hair', hair.mesh, hairWeigh))
    if (beard) out.push(bind('hair', beard, follow(HEAD)))
    if (hat) for (const [slot, mesh] of hat.parts) out.push(bind(slot, mesh, follow(HEAD)))
    if (look.glasses !== 'none') out.push(bind('glasses', glassesMesh(look.glasses === 'round'), follow(HEAD)))
    return joined(out)
}
/** Pieces of one color as one, so that a person has few parts. */
function joined(list: readonly Piece[]): Piece[] {
    const bySlot = new Map<Slot, Piece[]>()
    for (const piece of list) bySlot.set(piece.slot, [...(bySlot.get(piece.slot) ?? []), piece])
    return [...bySlot].map(([slot, pieces]) => {
        if (pieces.length === 1) return pieces[0]!
        const mesh = merge(...pieces.map((p) => p.mesh)), bones = new Int32Array(mesh.p.length / 3 * 4), weights = new Float32Array(bones.length), creases: Crease[] = []
        let at = 0, mend: Mend | null = null
        for (const p of pieces) {
            if (p.mend) { const shift = (list: Int32Array) => list.map((k) => k + at); mend = { ...p.mend, points: shift(p.mend.points), triangles: shift(p.mend.triangles) } }
            bones.set(p.bones, at * 4); weights.set(p.weights, at * 4)
            for (const c of p.creases) creases.push({ ...c, points: c.points.map((k) => k + at) })
            at += p.mesh.p.length / 3
        }
        return { slot, mesh, bones, weights, creases, mend }
    })
}
