/** The head of a person, its hair and its hats. The head looks to -y, its top is at 1.75, and its chin is at 1.53. */
import { clamp, lerp } from '../../numbers'
import { add3, egg, fieldMesh, hill, join, limb, meet, noise3, ramp, union, type Field } from '../field'
import { lathe, loft, merge, pose3d, sheet, tube, type Mesh3D } from '../mesh'
import type { Vec3 } from '../index'

export interface Face { /** How round the jaw is: 0 is the jaw of a man, and 1 of a woman or a child. */ soft: number; /** How large the eyes are. */ child: number }

/** How far the corners of the mouth are up. */
const SMILE = 4.5
const both = (f: Field): Field => (x, y, z) => f(Math.abs(x), y, z)
export const EYE: Vec3 = [0.0318, -0.0742, 1.6405]

/** The head with its neck. */
export function headField({ soft, child }: Face): Field {
    const skull = egg([0, 0.016, 1.67], [0.0765, 0.094, 0.0815]), front = egg([0, -0.022, 1.66], [0.0665, 0.074, 0.083])
    const jaw = both(limb([0.046 - 0.004 * soft, 0.002, 1.588], [0.014, -0.07, 1.547 + 0.003 * soft], 0.031 - 0.003 * soft, 0.0225 - 0.002 * soft)), mid = egg([0, -0.032, 1.602], [0.058 - 0.001 * soft, 0.051, 0.068])
    const chin = egg([0, -0.0815, 1.5455 + 0.004 * soft], [0.02 - 0.004 * soft, 0.015, 0.0155]), cheek = both(egg([0.041 - 0.001 * soft, -0.061, 1.617 - 0.006 * child], [0.0235, 0.0235, 0.022 + 0.004 * soft]))
    const brow = both(limb([0.014, -0.0895 + 0.004 * soft, 1.6585 + 0.002 * soft], [0.05, -0.069 + 0.002 * soft, 1.661 + 0.002 * soft], 0.0115 - 0.004 * soft, 0.009)), nose = limb([0, -0.0905 + 0.002 * soft, 1.649], [0, -0.1135 + 0.004 * soft + 0.007 * child, 1.611 + 0.001 * soft], 0.0075 - 0.0014 * soft, 0.0115 - 0.0026 * soft)
    const wing = both(egg([0.0098, -0.0985 + 0.004 * child, 1.6055], [0.0082 - 0.001 * soft, 0.01, 0.0078])), socket = both(egg([EYE[0] + 0.001, EYE[1] - 0.021, EYE[2] + 0.0015], [0.0185, 0.0125, 0.0115]))
    const muzzle = egg([0, -0.0605 + 0.003 * soft, 1.583], [0.033, 0.028, 0.032]), lips = egg([0, -0.0828 + 0.001 * soft, 1.578], [0.0245, 0.0098, 0.0078 + 0.0014 * soft]), under = egg([0, -0.0935, 1.5625], [0.015, 0.006, 0.0045])
    const ear = both((x, y, z) => {
        const b = y - 0.014 - (z - 1.64) * 0.22, rim = Math.hypot(b / 0.0185, (z - 1.637) / 0.032), flat = x - 0.0745 - b * 0.35
        return meet((rim - 1) * 0.017, Math.abs(flat) - 0.0062 - 0.002 * hill(rim - 0.86, 0.35) + 0.0045 * hill(rim - 0.35, 0.4) * ramp(flat, -0.002, 0.004), 0.006)
    })
    const neck = limb([0, 0.026, 1.43], [0, 0.012, 1.6], 0.058 - 0.008 * soft, 0.053 - 0.007 * soft)
    return (x, y, z) => {
        let d = join(skull(x, y, z), front(x, y, z), 0.05)
        if (z < 1.7) {
            d = join(d, join(mid(x, y, z), jaw(x, y, z), 0.03), 0.034)
            d = join(d, neck(x, y, z), 0.022)
            if (y < -0.02 && z > 1.52) {
                d = join(d, cheek(x, y, z), 0.03)
                d = join(d, chin(x, y, z), 0.02)
                d = join(d, brow(x, y, z), 0.02)
                d = meet(d, -socket(x, y, z), 0.014)
                d = join(d, nose(x, y, z), 0.014)
                d = join(d, wing(x, y, z), 0.007)
                d = join(d, muzzle(x, y, z), 0.022)
                d = join(d, lips(x, y, z - SMILE * x * x), 0.008)
                d = meet(d, -under(x, y, z), 0.014)
            }
            if (Math.abs(x) > 0.05 && z > 1.58) d = join(d, ear(x, y, z), 0.008)
        }
        return d
    }
}
/** The head as a mesh. The skin that is under the hair is left out. */
export function headMesh(face: Face, hidden?: Field): Mesh3D {
    const f = headField(face), { soft } = face
    // A place of the color: how red the skin is there, and how dark a fold is.
    const uv = (p: Vec3): readonly [number, number] => {
        const [x, y, z] = [Math.abs(p[0]), p[1], p[2]]
        const lip = y < -0.075 ? (0.7 + 0.3 * soft) * hill(x, 0.0255) * hill(z - 1.5775 - SMILE * x * x, 0.0115) : 0, cheek = y < -0.02 ? hill(Math.hypot((x - 0.043) / 0.03, (z - 1.612) / 0.026), 1) : 0, nose = y < -0.1 ? hill(Math.hypot(x, z - 1.609), 0.018) : 0, ear = x > 0.07 ? 0.5 : 0
        const dark = (y < -0.06 ? 0.28 * hill(Math.hypot((x - EYE[0]) / 0.022, (z - EYE[2] - 0.004) / 0.013), 1) : 0) + (y < -0.085 ? 0.75 * hill(x, 0.024) * hill(z - 1.5776 - SMILE * x * x, 0.0045) + 0.5 * hill(Math.hypot((x - 0.008) / 0.006, (z - 1.6005) / 0.005), 1) : 0) + (z < 1.555 && y > -0.07 ? 0.06 * ramp(z, 1.555, 1.5) * ramp(y, -0.07, -0.03) * ramp(y, 0.04, 0) : 0)
        return [lip + 0.45 * cheek + 0.4 * nose + ear, clamp(dark)]
    }
    return fieldMesh(f, {
        low: [-0.11, -0.14, 1.43], high: [0.11, 0.135, 1.77], cell: 0.0068, triangles: 1720, uv, ...(hidden ? { hidden } : {}),
        worth: (x, y, z) => (y < -0.05 && z > 1.54 && z < 1.67 ? (Math.abs(x) < 0.03 && z > 1.57 ? 5 : 3) : Math.abs(x) > 0.068 ? 2 : 1),
    })
}
/** The white of the eyes, with the iris. The texture place is how far a point is from the middle of the look. */
export function eyesMesh(): Mesh3D {
    const one = lathe(Array.from({ length: 7 }, (_, k) => { const t = k / 6 * Math.PI / 2; return [Math.cos(t), Math.sin(t)] as const }), { sides: 14 })
    return merge(...[1, -1].map((s) => [one, pose3d({ at: [EYE[0] * s, EYE[1], EYE[2]] }, { turn: [0, 0, s * 0.06] }, { turn: [Math.PI / 2 + 0.04, 0, 0], scale: EYE_BALL })] as const))
}
const EYE_BALL = 0.0122
/** The color of an eye, for a place from its edge to its middle. */
export const eyeColor = (_u: number, v: number): readonly [number, number, number] => (v > 0.8 ? [0.02, 0.02, 0.02] : v > 0.6 ? [0.17, 0.1, 0.065] : v > 0.565 ? [0.07, 0.045, 0.035] : [0.72, 0.68, 0.65])
/** The lids over the eyes. `open` is 1 for a look that is awake. */
export function lidsMesh({ soft, child }: Face, open = 0.72): Mesh3D {
    const R = EYE_BALL + 0.0011, half = 1.0
    const lid = (s: number, up: boolean) => sheet((u, v): Vec3 => {
        // The edge of a lid goes from one corner of the eye to the other.
        const a = lerp(-half, half, u), arc = Math.pow(Math.max(0, Math.cos(a / half * Math.PI / 2)), 0.75), edge = up ? lerp(-0.06, 0.42 + 0.2 * soft + 0.1 * child, open) * arc + 0.06 * a * s : -0.3 * arc - 0.02, e = lerp(up ? 1.25 : -1.1, edge, v), r = R + (v > 0.85 ? 0.0004 : 0)
        return [EYE[0] * s + Math.sin(a) * Math.cos(e) * r * 1.04, EYE[1] - Math.cos(a) * Math.cos(e) * r, EYE[2] + Math.sin(e) * r]
    }, 8, 3)
    const lash = (s: number) => tube(Array.from({ length: 9 }, (_, k) => {
        const a = lerp(-half, half, k / 8), arc = Math.pow(Math.max(0, Math.cos(a / half * Math.PI / 2)), 0.75), e = lerp(-0.06, 0.42 + 0.2 * soft + 0.1 * child, open) * arc + 0.06 * a * s, r = R + 0.0005
        return [EYE[0] * s + Math.sin(a) * Math.cos(e) * r * 1.04, EYE[1] - Math.cos(a) * Math.cos(e) * r, EYE[2] + Math.sin(e) * r] as Vec3
    }), (u) => 0.0005 + (0.0004 + 0.0004 * soft) * Math.sin(u * Math.PI), { sides: 4 })
    const skin = merge(...[1, -1].flatMap((s) => [lid(s, true), lid(s, false)])), dark = merge(...[1, -1].map(lash))
    skin.uv.fill(0); dark.uv.fill(0)
    // The edge of the lid is dark: it has the darkest place of the color of the skin.
    for (let k = 1; k < skin.uv.length; k += 2) skin.uv[k] = 0.12
    for (let k = 1; k < dark.uv.length; k += 2) dark.uv[k] = 1.9
    return merge(skin, dark)
}
export function browsMesh({ soft }: Face): Mesh3D {
    return merge(...[1, -1].map((s) => tube(Array.from({ length: 7 }, (_, k) => { const u = k / 6; return [s * lerp(0.0135, 0.0515, u), lerp(-0.1035, -0.0755, u ** 1.5), 1.6655 + 0.002 * soft + 0.0032 * Math.sin(u * 2.5) - 0.0035 * u] as Vec3 }), (u) => (0.0052 - 0.0014 * soft) * (0.75 + 0.5 * Math.sin(Math.min(1, u * 1.3) * 2.2)) * (1 - 0.75 * u * u), { sides: 6, flat: 0.6 })))
}

// ── Hair ────────────────────────────────────────────────────────────────────

export type HairName = 'short' | 'crop' | 'side' | 'curly' | 'bob' | 'long' | 'bun' | 'ponytail' | 'bald'
export const HAIRS: readonly HairName[] = ['short', 'crop', 'side', 'curly', 'bob', 'long', 'bun', 'ponytail', 'bald']

interface HairCut { field: Field; low: Vec3; high: Vec3; triangles: number }
/** Where the hair of a head starts: less than 0 is in the hair. The face, the ears and the nape are free. */
function hairline(x: number, y: number, z: number, forehead: number, ears: number, nape: number): number {
    const a = Math.abs(x)
    // Over the forehead it goes back at the temples, before the ears it comes down, and behind them it ends at the nape.
    const front = forehead - 0.2 * ramp(a, 0.02, 0.065) * 0.06 + 0.4 * Math.max(0, a - 0.052)
    const line = y < -0.02 ? lerp(front, ears, ramp(y, -0.062, -0.02)) : lerp(ears, nape, ramp(y, 0.016, 0.06))
    return (line - z) * 0.8
}
/** Strands along the hair: they go back from the forehead, or down. */
const strands = (a: number, b: number, deep: number, seed: number) => deep * (Math.sin(a + 2.5 * noise3(a * 0.15, b * 5, 1, seed)) * 0.6 + (noise3(a * 0.9, b * 8, 2, seed) - 0.5) * 1.2)

function cutOf(name: HairName): HairCut | null {
    const scalp = union(0.05, egg([0, 0.016, 1.67], [0.0765, 0.094, 0.0815]), egg([0, -0.022, 1.66], [0.0665, 0.074, 0.083])), near = (more: number): Field => (x, y, z) => scalp(x, y, z) - more
    const low: Vec3 = [-0.14, -0.15, 1.5], high: Vec3 = [0.14, 0.18, 1.83]
    switch (name) {
        case 'bald': return null
        case 'crop': return { field: (x, y, z) => meet(near(0.0055)(x, y, z), hairline(x, y, z, 1.704, 1.655, 1.6), 0.008), low, high, triangles: 1100 }
        case 'short': case 'side': {
            const part = name === 'side' ? 0.034 : 0
            return {
                field: (x, y, z) => {
                    const top = ramp(z, 1.66, 1.735), swept = name === 'side' ? 1 - 0.45 * hill(x - part, 0.012) + (x > part ? 0 : 0.35 * ramp(-x, -0.05, 0.05)) : 1
                    const thick = lerp(0.006, 0.0145, top) * swept + 0.01 * hill(y + 0.075, 0.06) * hill(z - 1.735, 0.06) * (name === 'side' ? 1 - ramp(x, 0.0, 0.07) : 1)
                    const around = Math.atan2(x - part * top, z - 1.62) * 24, back = y * 3
                    const s = strands(name === 'side' ? (y + 0.1) * 150 : around + y * 60, name === 'side' ? x * 3 : back, 0.0028, 5)
                    return meet(near(thick)(x, y, z) - s * ramp(z, 1.6, 1.68), hairline(x, y, z, 1.705 + 0.004 * Math.sin(x * 140), 1.645, 1.585), 0.011)
                }, low, high, triangles: 1200,
            }
        }
        case 'curly': return {
            field: (x, y, z) => {
                const c = 0.016 * (noise3(x * 46, y * 46, z * 46, 3) - 0.35) + 0.007 * (noise3(x * 95, y * 95, z * 95, 4) - 0.5)
                return meet(egg([0, 0.022, 1.685], [0.099, 0.112, 0.096])(x, y, z) - c, hairline(x, y, z, 1.7 + 0.01 * noise3(x * 60, 0, 0, 2), 1.635, 1.57), 0.02)
            }, low: [-0.17, -0.17, 1.5], high: [0.17, 0.2, 1.85], triangles: 1750,
        }
        case 'bob': case 'long': {
            const end = name === 'bob' ? 1.545 : 1.36
            // The hair falls from the top, over the ears, and in on the shoulders.
            const cap = near(0.017), curtain: Field = (x, y, z) => {
                const u = clamp((1.68 - z) / (1.68 - end)), wave = name === 'long' ? 0.005 * Math.sin(z * 34 + Math.abs(x) * 20) : 0, out = name === 'bob' ? 0.014 * Math.sin(u * 2.6) - 0.02 * u * u : 0.012 * u, cy = 0.018 + (name === 'long' ? 0.03 * u : 0.006 * u), rx = 0.0925 + out + wave, ry = (name === 'long' ? 0.104 - 0.022 * u : 0.1) + out * 0.5 + wave
                const a = Math.atan2(x, y - cy), e = (Math.sqrt(((x / rx) ** 2) + (((y - cy) / ry) ** 2)) - 1) * 0.088, thick = name === 'long' ? lerp(0.015, 0.011, u) : 0.0145, shell = Math.abs(e + thick) - thick - strands(a * 30, z * 2, 0.0028, 9)
                // Open at the face.
                const edge = (name === 'long' ? lerp(-0.05, 0.002, ramp(u, 0.1, 0.6)) : lerp(-0.045, -0.03, u)) + 0.006 * Math.sin(z * 30)
                return meet(meet(shell, end + 0.012 * noise3(a * 3, 0, 0, 5) - z, 0.01), meet(z - 1.7, edge - y, 0.01), 0.014)
            }
            return {
                field: (x, y, z) => {
                    const around = Math.atan2(x - 0.02, z - 1.6) * 30, line = hairline(x, y, z, 1.706 + 0.1 * Math.max(0, 0.03 - Math.abs(x - 0.02)), 1.6, 1.5)
                    const top = meet(cap(x, y, z) - strands(around, y * 3, 0.0022, 6) + 0.006 * hill(x - 0.02, 0.008) * ramp(z, 1.7, 1.75), line, 0.01)
                    return join(top, curtain(x, y, z), 0.02)
                }, low: [-0.15, -0.16, end - 0.02], high: [0.15, 0.2, 1.83], triangles: 1750,
            }
        }
        case 'bun': case 'ponytail': return {
            field: (x, y, z) => {
                // All strands go to the knot.
                const k: Vec3 = name === 'bun' ? [0, 0.105, 1.7] : [0, 0.112, 1.69], a = Math.atan2(x, z - 1.62) * 22
                let d = meet(near(0.0115)(x, y, z) - strands(a, y * 3, 0.0024, 7), hairline(x, y, z, 1.703, 1.652, 1.6), 0.009)
                if (name === 'bun') d = join(d, egg(add3(k, [0, 0.014, 0.004]), [0.043, 0.036, 0.04])(x, y, z) - 0.003 * Math.sin(Math.atan2(x, z - k[2]) * 2 + Math.hypot(x, z - k[2]) * 190), 0.012)
                else {
                    const t = clamp((1.7 - z) / 0.3), c = 0.115 + 0.055 * Math.sin(t * 2.2) - 0.02 * t, r = 0.016 + 0.022 * Math.sin(Math.min(1, t * 1.4) * 2) * (1 - 0.35 * t)
                    d = join(d, Math.max(Math.hypot(x, (y - c) * 1.2) - r - strands(Math.atan2(x, y - c) * 9, z * 5, 0.003, 8), z - 1.71, 1.415 + 0.1 * Math.hypot(x, y - c) - z), 0.01)
                }
                return d
            }, low: [-0.14, -0.15, name === 'bun' ? 1.5 : 1.4], high: [0.14, 0.24, 1.83], triangles: 1400,
        }
    }
}
/** The hair as a mesh, and the field that hides the skin under it. Under a hat, the hair ends at the band. */
export function hairMesh(name: HairName, band?: number): { mesh: Mesh3D; hidden: Field } | null {
    const cut = cutOf(name)
    if (!cut) return null
    const tilt = (y: number) => (band ?? 9) - 0.004 - (y - 0.01) * 0.09, field: Field = band === undefined ? cut.field : (x, y, z) => Math.max(cut.field(x, y, z), z - tilt(y))
    const mesh = fieldMesh(field, {
        low: cut.low, high: cut.high, cell: 0.0078, triangles: cut.triangles,
        // The texture goes along the strands: around the head, and how deep the place is.
        uv: ([x, y, z]) => (name === 'curly' ? [noise3(x * 70, y * 70, z * 70) * 3, 0] : name === 'side' ? [(y + 0.1) * 60, x * 8] : name === 'bob' || name === 'long' ? [z > 1.68 ? Math.atan2(x - 0.02, z - 1.6) * 12 : Math.atan2(x, y - 0.02) * 13, z * 4] : [Math.atan2(x, z - 1.62) * 11 + y * 14, y * 6]),
    })
    return { mesh, hidden: (x, y, z) => field(x, y, z) + 0.006 }
}
/** A beard or a moustache. */
export type BeardName = 'none' | 'beard' | 'moustache' | 'stubble'
export const BEARDS: readonly BeardName[] = ['none', 'beard', 'moustache', 'stubble']
export function beardMesh(name: BeardName, face: Face): Mesh3D | null {
    if (name === 'none' || name === 'stubble') return null
    const head = headField(face)
    const lip: Field = (x, y, z) => limb([0, -0.097, 1.5885], [x < 0 ? -0.026 : 0.026, -0.086, 1.5785], 0.0075, 0.0035)(x, y, z) - 0.001 * Math.sin(x * 900)
    const full: Field = (x, y, z) => {
        const a = Math.abs(x), thick = 0.004 + 0.016 * hill(z - 1.545, 0.05) * ramp(-y, 0.02, 0.07) + 0.0015 * Math.sin(x * 500 + noise3(x * 60, y * 60, z * 60) * 5), edge = Math.max(z - lerp(1.59, 1.645, ramp(a, 0.035, 0.07)), 1.515 - z, y - 0.012)
        const hole = Math.max(Math.hypot(x / 0.0245, (z - 1.577) / 0.0105) - 1, y + 0.07) * 0.012
        return meet(meet(head(x, y, z) - thick, edge, 0.01), -hole, 0.004)
    }
    const f: Field = name === 'moustache' ? lip : (x, y, z) => join(full(x, y, z), lip(x, y, z), 0.006)
    return fieldMesh(f, { low: [-0.1, -0.14, 1.49], high: [0.1, 0.05, 1.67], cell: 0.0062, triangles: name === 'moustache' ? 220 : 800, uv: ([x, y, z]) => [x * 160 + y * 60, z * 10] })
}

// ── Hats ────────────────────────────────────────────────────────────────────

export type HatName = 'none' | 'cap' | 'flat cap' | 'fedora' | 'top hat' | 'beanie' | 'hard hat' | 'mortarboard'
export const HATS: readonly HatName[] = ['none', 'cap', 'flat cap', 'fedora', 'top hat', 'beanie', 'hard hat', 'mortarboard']
/** A hat: its parts with the name of their color, and how high the hair goes under it. */
export function hatMeshes(name: HatName): { parts: readonly (readonly ['hat' | 'band', Mesh3D])[]; band: number } | null {
    if (name === 'none') return null
    const around = (n: number, f: (a: number) => Vec3): Vec3[] => Array.from({ length: n }, (_, k) => f(k / n * Math.PI * 2))
    // Rings of a hat: its height, its radii, and how the ring is shifted.
    const rings = (list: readonly (readonly [z: number, rx: number, ry: number, y?: number, lift?: number])[], bend: (a: number, z: number, k: number) => Vec3 = () => [0, 0, 0], caps = true) => loft(list.map(([z, rx, ry, y = 0.014, lift = 0], k) => around(30, (a) => { const b = bend(a, z, k); return [Math.cos(a) * rx + b[0], y + Math.sin(a) * ry + b[1], z + lift * Math.cos(2 * a) + b[2]] })), { caps })
    const tilted = (mesh: Mesh3D, lean = 0.1): Mesh3D => merge([mesh, pose3d({ at: [0, 0.012, 1.69] }, { turn: [-lean, 0, 0], scale: [1.04, 1.055, 1] }, { at: [0, -0.014, -1.69] })])
    switch (name) {
        case 'cap': {
            const dome = rings([[1.694, 0.0875, 0.105], [1.699, 0.0895, 0.107], [1.72, 0.0895, 0.1065], [1.745, 0.083, 0.1], [1.765, 0.07, 0.086], [1.78, 0.048, 0.06], [1.786, 0.02, 0.026], [1.787, 0.004, 0.005]])
            const brim = sheet((u, v): Vec3 => { const a = lerp(-Math.PI * 0.98, -Math.PI * 0.02, u), r = 1 + 0.62 * v * Math.pow(Math.abs(Math.sin(a)), 0.7); return [Math.cos(a) * 0.087, 0.014 + Math.sin(a) * 0.105 * r - 0.004, 1.7 - 0.018 * v - 0.035 * (Math.cos(a) ** 2) * v] }, 22, 4)
            return { parts: [['hat', tilted(merge(dome, lathe([[0.008, 1.785], [0.0075, 1.79], [0, 1.791]], { sides: 12 })))], ['band', tilted(merge(brim, [brim, pose3d({ at: [0, 0, -0.004] })]))]], band: 1.7 }
        }
        case 'beanie': {
            const rib = (a: number, z: number): Vec3 => { const w = z < 1.722 ? 0.0022 * Math.sin(a * 15) : 0.0012 * Math.sin(a * 15); return [Math.cos(a) * w, Math.sin(a) * w, 0] }
            const cuff = rings([[1.672, 0.087, 0.104], [1.676, 0.0915, 0.1085], [1.7, 0.0935, 0.1105], [1.721, 0.092, 0.109], [1.725, 0.088, 0.105]], rib), dome = rings([[1.71, 0.087, 0.104], [1.74, 0.087, 0.104], [1.77, 0.077, 0.093], [1.792, 0.056, 0.07], [1.804, 0.028, 0.036], [1.807, 0.004, 0.005]], rib)
            return { parts: [['hat', tilted(dome, 0.16)], ['band', tilted(cuff, 0.16)]], band: 1.69 }
        }
        case 'flat cap': {
            const top = rings([[1.69, 0.0885, 0.106], [1.703, 0.098, 0.12, 0.01], [1.722, 0.107, 0.13, 0.006], [1.744, 0.103, 0.127, 0.006], [1.764, 0.084, 0.104, 0.012], [1.774, 0.045, 0.056, 0.018], [1.776, 0.004, 0.005, 0.018]], (a, z) => [0, 0, 0.014 * Math.sin(a) * ramp(z, 1.69, 1.703) * ramp(z, 1.772, 1.76)])
            const brim = sheet((u, v): Vec3 => { const a = lerp(-Math.PI * 0.93, -Math.PI * 0.07, u), r = 1 + 0.34 * v * Math.pow(Math.abs(Math.sin(a)), 0.8); return [Math.cos(a) * 0.091, 0.012 + Math.sin(a) * 0.109 * r, 1.705 - 0.014 * v - 0.012 * (Math.cos(a) ** 2)] }, 20, 4)
            return { parts: [['hat', tilted(merge(top, brim, [brim, pose3d({ at: [0, 0, -0.007] })]), 0.08)]], band: 1.698 }
        }
        case 'fedora': {
            const crown = rings([[1.7, 0.089, 0.107], [1.75, 0.087, 0.104], [1.785, 0.081, 0.098], [1.8, 0.072, 0.09], [1.805, 0.05, 0.07], [1.8, 0.02, 0.04], [1.799, 0.003, 0.006]], (a, z) => { const pinch = z > 1.74 ? ramp(z, 1.74, 1.8) : 0, front = hill(a - Math.PI * 1.5, 1.1); return [-Math.cos(a) * 0.016 * pinch * front, 0, -0.013 * pinch * hill(Math.cos(a), 0.55) + 0.006 * pinch * front] })
            const brim = rings([[1.7, 0.089, 0.107], [1.699, 0.115, 0.135, 0.014, 0.004], [1.7, 0.15, 0.172, 0.014, 0.012], [1.704, 0.156, 0.178, 0.014, 0.014], [1.702, 0.15, 0.172, 0.014, 0.012], [1.694, 0.115, 0.135, 0.014, 0.004], [1.694, 0.088, 0.106]], undefined, false)
            const band = rings([[1.703, 0.0905, 0.1085], [1.727, 0.09, 0.1075]], undefined, false)
            return { parts: [['hat', tilted(merge(crown, brim))], ['band', tilted(band)]], band: 1.705 }
        }
        case 'top hat': {
            const crown = rings([[1.7, 0.088, 0.106], [1.76, 0.086, 0.103], [1.83, 0.09, 0.106], [1.846, 0.092, 0.108], [1.85, 0.088, 0.104], [1.85, 0.003, 0.004]]), brim = rings([[1.7, 0.088, 0.106], [1.699, 0.118, 0.136, 0.014, 0.004], [1.704, 0.14, 0.156, 0.014, 0.013], [1.7, 0.141, 0.157, 0.014, 0.013], [1.695, 0.118, 0.136, 0.014, 0.004], [1.695, 0.088, 0.106]], undefined, false)
            return { parts: [['hat', tilted(merge(crown, brim), 0.06)], ['band', tilted(rings([[1.703, 0.0895, 0.1075], [1.732, 0.089, 0.1065]], undefined, false), 0.06)]], band: 1.705 }
        }
        case 'hard hat': {
            const dome = rings([[1.7, 0.101, 0.122], [1.712, 0.1025, 0.1235], [1.74, 0.1, 0.12], [1.77, 0.088, 0.106], [1.793, 0.066, 0.08], [1.806, 0.036, 0.044], [1.809, 0.004, 0.005]]), brim = rings([[1.7, 0.1, 0.12], [1.697, 0.116, 0.138, 0.006], [1.7, 0.1165, 0.1385, 0.006], [1.706, 0.102, 0.123]], (a) => [0, Math.sin(a) < 0 ? Math.sin(a) * 0.014 * -Math.sin(a) : 0, 0], false)
            const ridge = tube(Array.from({ length: 15 }, (_, k) => { const t = lerp(0.35, Math.PI - 0.3, k / 14); return [0, 0.014 + Math.cos(t) * 0.119, 1.7 + Math.sin(t) * 0.11] as Vec3 }), (u) => 0.011 * Math.sin(Math.min(1, u * 4) * 1.57) * Math.sin(Math.min(1, (1 - u) * 4) * 1.57) + 0.001, { sides: 10 })
            return { parts: [['hat', tilted(merge(dome, brim, ridge), 0.06)]], band: 1.712 }
        }
        case 'mortarboard': {
            const cap = rings([[1.695, 0.0865, 0.104], [1.7, 0.0885, 0.106], [1.74, 0.087, 0.104], [1.765, 0.078, 0.094], [1.768, 0.01, 0.01]])
            const board = loft([[-0.0035, 1], [0.0035, 1]].map(([z, k]) => ([[0, -1], [1, 0], [0, 1], [-1, 0]] as const).flatMap(([x, y], q, all) => { const n = all[(q + 1) % 4]!; return [0, 0.25, 0.5, 0.75].map((t) => [lerp(x, n[0], t) * 0.165 * k!, 0.014 + lerp(y, n[1], t) * 0.165 * k!, 1.772 + z!] as Vec3) })))
            const cord = tube([[0, 0.014, 1.779], [0.07, -0.02, 1.7775], [0.113, -0.04, 1.776], [0.118, -0.043, 1.76], [0.1175, -0.043, 1.71]], 0.0022, { sides: 6 }), tassel = merge([lathe([[0.002, 0], [0.006, -0.004], [0.008, -0.05], [0, -0.052]], { sides: 12 }), pose3d({ at: [0.1175, -0.043, 1.712] })]), button = merge([lathe([[0.008, 0], [0.006, 0.004], [0, 0.005]], { sides: 14 }), pose3d({ at: [0, 0.014, 1.7755] })])
            return { parts: [['hat', tilted(merge(cap, board), 0.1)], ['band', tilted(merge(cord, tassel, button), 0.1)]], band: 1.704 }
        }
    }
}
/** Glasses. */
export function glassesMesh(round: boolean): Mesh3D {
    const ring = (s: number) => tube(Array.from({ length: 21 }, (_, k) => { const a = k / 20 * Math.PI * 2, c = Math.cos(a), q = Math.sin(a), p = round ? 2 : 3.4, r = Math.pow(Math.pow(Math.abs(c), p) + Math.pow(Math.abs(q), p), -1 / p); return [s * (0.0325 + c * r * 0.0225), -0.1065 + Math.max(0, c * r) * 0.007, 1.6405 + q * r * 0.0185] as Vec3 }), 0.0017, { sides: 4, caps: false })
    const bridge = tube([[-0.0105, -0.1075, 1.6435], [0, -0.1115, 1.6475], [0.0105, -0.1075, 1.6435]], 0.0016, { sides: 6 }), arm = (s: number) => tube([[s * 0.0545, -0.1, 1.645], [s * 0.0665, -0.085, 1.646], [s * 0.077, -0.02, 1.65], [s * 0.0805, 0.012, 1.6515], [s * 0.081, 0.03, 1.638]], 0.0016, { sides: 6 })
    return merge(ring(1), ring(-1), bridge, arm(1), arm(-1))
}
