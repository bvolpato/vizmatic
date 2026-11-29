/** The head of a person, its hair and its hats. The head looks to -y, its top is at 1.75, and its chin is at 1.53. */
import { clamp, lerp } from '../../numbers'
import { add3, egg, fieldMesh, hill, join, limb, meet, noise3, ramp, union, type Field } from '../field'
import { lathe, loft, merge, pose3d, sheet, tube, type Mesh3D } from '../mesh'
import type { Vec3 } from '../index'

/** How a face is made: 'soft' is sculpted and has no drawn eyes, brows and lips, and 'drawn' has them. */
export type FaceName = 'soft' | 'drawn'
export const FACES: readonly FaceName[] = ['soft', 'drawn']
export interface Face { readonly drawn: boolean; /** How round the jaw is: 0 is the jaw of a man, and 1 of a woman or a child. */ readonly round: number; /** 1 for the face of a child. */ readonly child: number }

/** How far the corners of a drawn mouth are up. */
const SMILE = 5
const both = (f: Field): Field => (x, y, z) => f(Math.abs(x), y, z)
export const EYE: Vec3 = [0.0318, -0.0742, 1.6405]

/** The head with its neck. */
export function headField({ drawn, round: w, child }: Face): Field {
    const skull = egg([0, 0.016, 1.67], [0.0765, 0.094, 0.0815]), front = egg([0, -0.022, 1.66], [0.0665 - 0.001 * w, 0.074, 0.083])
    // The jaw of a woman is narrower and higher at its corner, and its chin is small.
    const jaw = both(limb([0.0455 - 0.0065 * w, 0.003 - 0.004 * w, 1.588 + 0.006 * w], [0.013 - 0.003 * w, -0.069 + 0.001 * w, 1.548 + 0.004 * w], 0.03 - 0.0035 * w, 0.0215 - 0.0018 * w)), mid = egg([0, -0.031, 1.603], [0.0575 - 0.0005 * w, 0.051, 0.066]), chin = egg([0, -0.0795 + 0.001 * w, 1.546 + 0.005 * w], [0.0195 - 0.0055 * w, 0.0145 - 0.001 * w, 0.0155 - 0.001 * w])
    const cheek = both(egg([0.0395, -0.0595, 1.6145 + 0.002 * w - 0.008 * child], [0.0265 + 0.001 * w, 0.025, 0.0265 + 0.002 * w]))
    const ear = both((x, y, z) => {
        const b = y - 0.014 - (z - 1.64) * 0.22, rim = Math.sqrt((b / 0.0185) ** 2 + ((z - 1.637) / 0.032) ** 2), flat = x - 0.0745 - b * 0.35
        return meet((rim - 1) * 0.017, Math.abs(flat) - 0.0062 - 0.002 * hill(rim - 0.86, 0.35) + 0.0045 * hill(rim - 0.35, 0.4) * ramp(flat, -0.002, 0.004), 0.006)
    })
    const neck = limb([0, 0.026, 1.43], [0, 0.012, 1.6], 0.057 - 0.008 * w, 0.052 - 0.007 * w), features = drawn ? drawnFeatures(w, child) : softFeatures(w, child)
    return (x, y, z) => {
        let d = join(skull(x, y, z), front(x, y, z), 0.05)
        if (z < 1.72) {
            d = join(d, join(mid(x, y, z), jaw(x, y, z), 0.03), 0.034)
            d = join(d, neck(x, y, z), 0.022)
            if (y < 0.02 && z > 1.5) {
                d = join(d, cheek(x, y, z), 0.032)
                d = join(d, chin(x, y, z), 0.022)
                if (y < -0.03) d = features(d, x, y, z)
            }
            if (Math.abs(x) > 0.05 && z > 1.58) d = join(d, ear(x, y, z), 0.008)
        }
        return d
    }
}
type Features = (d: number, x: number, y: number, z: number) => number
/** The planes of a sculpted face: the brow, shallow hollows for the eyes, the nose, and a calm mouth that is only a form. */
function softFeatures(w: number, child: number): Features {
    const brow = both(egg([0.024, -0.0815 + 0.0025 * w, 1.6625 + 0.001 * w], [0.03, 0.0125 - 0.0015 * w, 0.0105])), hollow = both(egg([0.0315, -0.1015, 1.6395], [0.0235, 0.0225, 0.0155 + 0.001 * w])), lid = both(egg([0.0318, -0.0728, 1.6385], [0.0165, 0.0105, 0.0105]))
    const bridge = limb([0, -0.087 + 0.002 * w, 1.655], [0, -0.1125 + 0.004 * w + 0.007 * child, 1.613 + 0.001 * w], 0.0074 - 0.0014 * w, 0.0102 - 0.002 * w), base = egg([0, -0.0985 + 0.003 * w + 0.005 * child, 1.6065 + 0.001 * w], [0.0165 - 0.0025 * w, 0.0135, 0.0078])
    const muzzle = egg([0, -0.0595 + 0.002 * w, 1.582], [0.033, 0.0285, 0.027]), upper = egg([0, -0.0838 + 0.001 * w, 1.5825], [0.0185, 0.0056, 0.0056]), lower = egg([0, -0.0828 + 0.001 * w, 1.5725], [0.0165, 0.0062, 0.0062]), under = egg([0, -0.098, 1.5605 + 0.002 * w], [0.02, 0.012, 0.0062])
    return (d, x, y, z) => {
        d = join(d, brow(x, y, z), 0.022)
        d = meet(d, -hollow(x, y, z), 0.02)
        d = join(d, lid(x, y, z), 0.012)
        d = join(d, join(bridge(x, y, z), base(x, y, z), 0.009), 0.0145)
        d = join(d, muzzle(x, y, z), 0.026)
        d = join(d, join(upper(x, y, z), lower(x, y, z), 0.004), 0.013)
        return meet(d, -under(x, y, z), 0.02)
    }
}
/** A face with room for eyes, brows and lips. */
function drawnFeatures(w: number, child: number): Features {
    const brow = both(limb([0.014, -0.0885 + 0.0045 * w, 1.66 + 0.002 * w], [0.05, -0.069 + 0.002 * w, 1.662 + 0.002 * w], 0.011 - 0.004 * w, 0.0085)), nose = limb([0, -0.0905 + 0.0025 * w, 1.649], [0, -0.1125 + 0.005 * w + 0.007 * child, 1.6115 + 0.001 * w], 0.0073 - 0.0014 * w, 0.0108 - 0.0024 * w)
    const wing = both(egg([0.0092, -0.0975 + 0.003 * w + 0.004 * child, 1.606], [0.008 - 0.0012 * w, 0.0105, 0.0075])), socket = both(egg([EYE[0] + 0.001, EYE[1] - 0.0208, EYE[2] + 0.0012], [0.0188, 0.0125, 0.0118 + 0.0006 * w]))
    const muzzle = egg([0, -0.0595 + 0.003 * w, 1.583], [0.034, 0.0275, 0.032]), upper = egg([0, -0.0838 + 0.001 * w, 1.5822], [0.0205, 0.0068, 0.0052 + 0.0006 * w]), lower = egg([0, -0.0826 + 0.001 * w, 1.5735], [0.0185, 0.0076, 0.0058 + 0.001 * w]), under = egg([0, -0.0955, 1.5612 + 0.002 * w], [0.017, 0.009, 0.0048])
    return (d, x, y, z) => {
        d = join(d, brow(x, y, z), 0.022)
        d = meet(d, -socket(x, y, z), 0.014)
        d = join(d, nose(x, y, z), 0.015)
        d = join(d, wing(x, y, z), 0.008)
        d = join(d, muzzle(x, y, z), 0.026)
        const up = z - SMILE * x * x
        d = join(d, join(upper(x, y, up), lower(x, y, up), 0.0025), 0.009)
        return meet(d, -under(x, y, z), 0.016)
    }
}
/** The head as a mesh. The skin that is under the hair is left out. */
export function headMesh(face: Face, detail: number, hidden?: Field): Mesh3D {
    const f = headField(face), { drawn, round: w } = face
    // A place of the color: how red the skin is there, and how dark a fold is.
    const uv = (p: Vec3): readonly [number, number] => {
        const [x, y, z] = [Math.abs(p[0]), p[1], p[2]], up = z - SMILE * x * x
        const lip = y < -0.075 ? (0.62 + 0.38 * w) * hill(x, 0.0235) * Math.max(hill(up - 1.5826, 0.0068), hill(up - 1.5732, 0.0078)) : 0, cheek = y < -0.02 ? hill(Math.hypot((x - 0.043) / 0.03, (z - 1.612) / 0.026), 1) : 0, nose = y < -0.1 ? hill(Math.hypot(x, z - 1.609), 0.018) : 0, ear = x > 0.07 ? 0.5 : 0
        const eye = y < -0.06 ? hill(Math.hypot((x - EYE[0]) / 0.024, (z - EYE[2] - 0.004) / 0.015), 1) : 0, nostril = y < -0.085 ? hill(Math.hypot((x - 0.008) / 0.006, (z - 1.6005) / 0.005), 1) : 0
        return drawn ? [lip + 0.4 * cheek + 0.35 * nose + ear, clamp(0.22 * eye + 0.35 * nostril)] : [0.22 * cheek + 0.2 * nose + 0.35 * ear, 0.1 * eye]
    }
    return fieldMesh(f, {
        low: [-0.11, -0.14, 1.43], high: [0.11, 0.135, 1.77], cell: detail > 1.2 ? 0.005 : 0.0066, triangles: Math.round((drawn ? 1720 : 2050) * Math.max(0.35, detail)), even: 9, uv, ...(hidden ? { hidden } : {}),
        worth: (x, y, z) => (y < -0.05 && z > 1.54 && z < 1.67 ? (Math.abs(x) < 0.03 && z > 1.57 ? 5 : 3) : Math.abs(x) > 0.068 ? 2 : 1),
    })
}
const EYE_BALL = 0.0122
/** The white of the eyes, with the iris. The texture place is the way around the look, and how far it is from its edge to its middle. */
export function eyesMesh(): Mesh3D {
    const one = lathe(Array.from({ length: 7 }, (_, k) => { const t = k / 6 * Math.PI / 2; return [Math.cos(t), Math.sin(t)] as const }), { sides: 14 })
    return merge(...[1, -1].map((s) => [one, pose3d({ at: [EYE[0] * s, EYE[1], EYE[2]] }, { turn: [0, 0, s * 0.05] }, { turn: [Math.PI / 2 + 0.03, 0, 0], scale: EYE_BALL })] as const))
}
/** The color of an eye. A small light of a lamp is in it. */
export function eyeColor(u: number, v: number): readonly [number, number, number] {
    const r = 1 - v, a = u * Math.PI * 2, x = Math.cos(a) * r + 0.13, y = Math.sin(a) * r - 0.15
    if (x * x + y * y < 0.0042) return [2.6, 2.6, 2.6]
    // Soft edges: the pupil, the iris with its dark ring, and the white, which is dark under the lid.
    const iris = ramp(r, 0.42, 0.36), pupil = ramp(r, 0.2, 0.15), ring = ramp(r, 0.28, 0.4), shade = 0.62 + 0.3 * ramp(y, 0.5, -0.1)
    return [0, 1, 2].map((k) => lerp(lerp([0.72, 0.69, 0.67][k]! * shade, [0.22, 0.13, 0.08][k]! * (1 - 0.6 * ring), iris), 0.012, pupil)) as unknown as readonly [number, number, number]
}
/** The lids over the eyes. */
export function lidsMesh({ round: w, child }: Face): Mesh3D {
    const R = EYE_BALL + 0.0012, half = 1.02, high = 0.36 + 0.1 * w + 0.12 * child
    /** The edge of a lid goes from one corner of the eye to the other. */
    const edge = (a: number, s: number, up: boolean) => { const arc = Math.pow(Math.max(0, Math.cos(a / half * Math.PI / 2)), 0.7); return up ? high * arc + 0.05 * a * s - 0.02 : -0.27 * arc - 0.02 }
    const on = (s: number, a: number, e: number, r: number): Vec3 => [EYE[0] * s + Math.sin(a) * Math.cos(e) * r * 1.05, EYE[1] - Math.cos(a) * Math.cos(e) * r, EYE[2] + Math.sin(e) * r]
    const lid = (s: number, up: boolean) => sheet((u, v): Vec3 => { const a = lerp(-half, half, u); return on(s, a, lerp(up ? 1.3 : -1.15, edge(a, s, up), v), R + (v > 0.8 ? 0.0005 : 0)) }, 10, 4)
    const lash = (s: number) => tube(Array.from({ length: 9 }, (_, k) => { const a = lerp(-half * 0.97, half * 0.97, k / 8); return on(s, a, edge(a, s, true), R + 0.0005) }), (u) => 0.0003 + (0.00035 + 0.00035 * w) * Math.sin(u * Math.PI), { sides: 4 })
    const skin = merge(...[1, -1].flatMap((s) => [lid(s, true), lid(s, false)])), dark = merge(...[1, -1].map(lash))
    for (let k = 0; k < skin.uv.length; k += 2) { skin.uv[k] = 0.1; skin.uv[k + 1] = 0.1 }
    for (let k = 0; k < dark.uv.length; k += 2) { dark.uv[k] = 0; dark.uv[k + 1] = 1.6 }
    return merge(skin, dark)
}
/** The brows: single hairs along an arc, so that their edges are thin. */
export function browsMesh(face: Face): Mesh3D {
    const { round: w } = face, f = headField(face), hairs: Mesh3D[] = []
    for (const s of [1, -1]) for (let k = 0; k < 15; k++) {
        const u = k / 14, x0 = lerp(0.0125, 0.0485, u), z0 = 1.6635 + 0.0025 * w + 0.0035 * Math.sin(u * 2.4) - 0.0032 * u + (k % 3 - 1) * 0.0011 * (1 - u * 0.7), long = lerp(0.0075, 0.0052, u), rise = lerp(0.75, -0.18, Math.min(1, u * 1.7))
        const at = (q: number): Vec3 => { const x = x0 + long * q * Math.cos(rise), z = z0 + long * q * Math.sin(rise); let y = -0.115; for (let step = 0; step < 40 && f(x, y, z) > 0.0006; step++) y += 0.0011; return [s * x, y, z] }
        hairs.push(tube([at(0), at(0.5), at(1)], (q) => (0.00085 - 0.0002 * w) * (1 - 0.85 * q) + 0.0001, { sides: 3, caps: false }))
    }
    return merge(...hairs)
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
export function hairMesh(name: HairName, detail: number, band?: number): { mesh: Mesh3D; hidden: Field } | null {
    const cut = cutOf(name)
    if (!cut) return null
    const tilt = (y: number) => (band ?? 9) - 0.004 - (y - 0.01) * 0.09, field: Field = band === undefined ? cut.field : (x, y, z) => Math.max(cut.field(x, y, z), z - tilt(y))
    const mesh = fieldMesh(field, {
        low: cut.low, high: cut.high, cell: detail > 1.2 ? 0.006 : 0.0078, triangles: Math.round(cut.triangles * Math.max(0.35, detail)), even: 3,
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
