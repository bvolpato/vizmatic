/** The hands of a person: a palm, and five fingers with three joints each. They stand at rest, with the fingers straight. */
import { lerp } from '../../numbers'
import { add3, block, cross3, egg, fieldMesh, join, limb, mix3, sub3, dot3, type Field } from '../field'
import { tube, type Mesh3D } from '../mesh'
import type { Vec3 } from '../index'
import { ARM, FINGER, FINGERS, HAND, PALM, THUMB, TWIST, WRIST, sideBone, type HandShape } from './skeleton'
import type { Weigh } from './body'

const inHand = (p: Vec3): Vec3 => { const v = sub3(p, WRIST); return [dot3(v, ARM), dot3(v, THUMB), dot3(v, PALM)] }
const out = (a: number, t: number, p: number): Vec3 => add3(add3(add3(WRIST, ARM, a), THUMB, t), PALM, p)

/** The left hand: the meshes of its palm and of its fingers, and which bones each follows. A `detail` over 1 is for a close shot. */
export function handMeshes(detail: number): { mesh: Mesh3D; weigh: Weigh }[] {
    // The palm in its own space: along the hand, to the thumb, and where the palm looks.
    const wrist = limb([-0.042, 0, 0], [0.012, 0, 0], 0.0272, 0.0268, 1), back = block([0.052, 0.0, -0.002], [0.044, 0.038, 0.0135], 0.0132), ball = limb([0.02, 0.022, 0.009], [0.056, 0.036, 0.013], 0.0175, 0.0125), heel = limb([0.018, -0.022, 0.008], [0.06, -0.028, 0.007], 0.0155, 0.0125)
    const knuckles = FINGER.slice(1).map((f) => { const q = inHand(f.joints[0]); return egg([q[0] - 0.004, q[1], q[2] - 0.003], [0.014, 0.0108, 0.0115]) })
    const palm: Field = (a, t, p) => {
        // The wrist is flat, and it is as deep as the hand.
        let d = wrist(a, t * 0.92, p * (1.02 + 0.2 * Math.min(1, Math.max(0, (a + 0.05) / 0.05))))
        d = join(d, back(a, t, p), 0.02)
        d = join(d, ball(a, t, p), 0.014)
        d = join(d, heel(a, t, p), 0.012)
        for (const k of knuckles) d = join(d, k(a, t, p), 0.007)
        return d
    }
    const body = fieldMesh(palm, { low: [-0.085, -0.06, -0.04], high: [0.125, 0.065, 0.045], cell: detail > 1.2 ? 0.0052 : 0.0075, triangles: Math.round(260 * Math.max(0.6, detail * (detail > 1.2 ? 1.6 : 1))), even: 4 })
    const p = new Float32Array(body.p.length), n = new Float32Array(body.p.length)
    for (let k = 0; k < p.length; k += 3) {
        p.set(out(body.p[k]!, body.p[k + 1]!, body.p[k + 2]!), k)
        n.set(sub3(out(body.n[k]!, body.n[k + 1]!, body.n[k + 2]!), WRIST), k)
    }
    // The three axes of a hand are a left one, so its triangles turn around.
    const i = body.i.slice()
    if (dot3(cross3(ARM, THUMB), PALM) < 0) for (let k = 0; k < i.length; k += 3) [i[k + 1], i[k + 2]] = [i[k + 2]!, i[k + 1]!]
    const uv = new Float32Array(p.length / 3 * 2)
    const list: { mesh: Mesh3D; weigh: Weigh }[] = [{ mesh: { p, n, uv, i, closed: true }, weigh: (x, y, z) => { const t = inHand([x, y, z])[0], k = Math.min(1, Math.max(0, (t + 0.025) / 0.04)); return [[sideBone(0, TWIST), 1 - k], [sideBone(0, HAND), k]] } }]
    FINGER.forEach((f, which) => {
        const a = f.joints[0], r = f.radius, start = add3(a, f.way, which === 0 ? -0.008 : -0.014)
        // Rings are near to each other at the joints.
        const total = f.lengths[0] + f.lengths[1] + f.lengths[2], l1 = f.lengths[0], l2 = l1 + f.lengths[1]
        const stops = [-0.012, l1 * 0.4, l1 - 0.005, l1 + 0.005, l2 - 0.004, l2 + 0.004, total - 0.009, total - 0.0025, total]
        const wide = (t: number) => { const u = t / total, bump = 0.06 * Math.exp(-(((t - l1) / 0.007) ** 2)) + 0.05 * Math.exp(-(((t - l2) / 0.006) ** 2)), end = total - t, cap = end < 0.011 ? Math.sqrt(Math.max(0.0025, 1 - (1 - end / 0.011) ** 2)) : 1; return r * (lerp(1.1, 0.88, Math.max(0, u)) + bump) * cap }
        const mesh = tube(stops.map((t) => (t < 0 ? mix3(a, start, -t / 0.014) : add3(a, f.way, t))), (u) => wide(stops[Math.round(u * (stops.length - 1))]!), { sides: detail > 1.2 ? 11 : detail < 0.5 ? 4 : 6, caps: false })
        const first = sideBone(0, FINGERS + which * 3)
        list.push({ mesh, weigh: (x, y, z) => {
            const t = dot3(sub3([x, y, z], a), f.way), s = (at: number) => { const u = Math.min(1, Math.max(0, (t - at + 0.005) / 0.01)); return u }, w0 = s(0), w1 = s(l1), w2 = s(l2)
            return [[sideBone(0, HAND), 1 - w0], [first, w0 * (1 - w1)], [first + 1, w1 * (1 - w2)], [first + 2, w2]]
        } })
    })
    return list
}

/** How a hand can be held. */
export type HandName = 'rest' | 'open' | 'fist' | 'hold' | 'grip' | 'point' | 'pinch' | 'type' | 'thumb'
export const HANDS: Readonly<Record<HandName, HandShape>> = {
    rest: [[0.3, 0.2, 0.25], [0.0, 0.28, 0.42, 0.25], [0, 0.36, 0.5, 0.3], [0, 0.44, 0.54, 0.32], [0.02, 0.5, 0.56, 0.35]],
    open: [[-0.05, 0.05, 0.05], [0.04, 0.04, 0.06, 0.04], [0.01, 0.04, 0.06, 0.04], [-0.02, 0.05, 0.07, 0.04], [-0.06, 0.06, 0.08, 0.04]],
    fist: [[0.75, 0.9, 0.75], [0, 1.45, 1.65, 1.0], [0, 1.5, 1.65, 1.0], [0, 1.5, 1.65, 1.0], [0, 1.5, 1.65, 1.0]],
    hold: [[0.75, 0.55, 0.5], [0.03, 0.95, 1.05, 0.6], [0, 1.0, 1.1, 0.65], [0, 1.05, 1.1, 0.65], [-0.02, 1.1, 1.1, 0.65]],
    grip: [[0.85, 0.75, 0.6], [0.0, 1.25, 1.4, 0.85], [0, 1.3, 1.4, 0.85], [0, 1.3, 1.4, 0.85], [0, 1.35, 1.4, 0.85]],
    point: [[0.7, 0.75, 0.6], [0, 0.03, 0.04, 0.03], [0, 1.35, 1.5, 0.9], [0, 1.45, 1.55, 0.9], [0, 1.5, 1.55, 0.9]],
    pinch: [[0.7, 0.55, 0.35], [0.0, 0.85, 0.75, 0.35], [0, 0.8, 0.75, 0.4], [0, 0.65, 0.6, 0.35], [-0.02, 0.6, 0.55, 0.3]],
    type: [[0.45, 0.55, 0.45], [0.04, 0.35, 0.65, 0.35], [0.01, 0.38, 0.7, 0.35], [-0.02, 0.38, 0.68, 0.35], [-0.06, 0.36, 0.6, 0.3]],
    thumb: [[-0.35, 0.0, 0.0], [0, 1.45, 1.6, 1.0], [0, 1.5, 1.6, 1.0], [0, 1.5, 1.6, 1.0], [0, 1.5, 1.6, 1.0]],
}
