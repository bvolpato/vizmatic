import { describe, expect, it } from 'vitest'
import { blendPoses, figure3d, figurePoses, mesh3d, part3d, pose3d, prop3d, rig3d, solid3d, walk3d, type Figure3D, type Figure3DOptions, type Part3D, type Pose3D, type PoseLike, type Vec3 } from '../src/stage'
import { WEARS } from '../src/stage/three/figure/wardrobe'
import { POSES } from '../src/stage/three/figure/poses'

const placeAt = (part: Part3D, time: number): Pose3D => (typeof part.pose === 'function' ? part.pose(time) : part.pose)
const put = (m: Pose3D, x: number, y: number, z: number): Vec3 => [m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]]
/** All points of a person in the scene. */
const points = (who: Figure3D, time = 0): Vec3[] => {
    const m = placeAt(who, time)
    return who.parts.flatMap((part) => Array.from({ length: part.mesh ? part.mesh.p.length / 3 : 0 }, (_, k) => put(m, part.mesh!.p[k * 3]!, part.mesh!.p[k * 3 + 1]!, part.mesh!.p[k * 3 + 2]!)))
}
const far = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const still = { alive: false } as const
const DRAFT: Figure3DOptions = { detail: 0.3, ...still }
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
/** Which way a palm looks. */
const palmOf = (who: Figure3D, side: 'left' | 'right', t = 0): Vec3 => { const m = who.grip(side)(t); return [-m[1], -m[5], -m[9]] }
/** How far the fastest point of the skin goes from one time to another. */
const jump = (who: Figure3D, t: number, u: number): number => { const a = points(who, t), b = points(who, u); return a.reduce((most, p, k) => Math.max(most, far(p, b[k]!)), 0) }

describe('a person', () => {
    it('stands on the floor, is as tall as it says, and has few triangles in each wear', () => {
        for (const wear of WEARS) {
            const who = figure3d({ wear, ...still, hair: 'bald', beard: 'beard', glasses: 'round', tie: true }), all = points(who), zs = all.map((p) => p[2]), count = (one: Figure3D) => one.parts.reduce((sum, part) => sum + (part.mesh ? part.mesh.i.length / 3 : 0), 0)
            // With hair, which has up to 1,800 triangles, and no beard.
            expect(count(who), wear).toBeLessThan(14_200)
            if (wear === 'vest') expect(count(figure3d({ wear, hair: 'short', tie: true, beard: 'beard', glasses: 'round' }))).toBeLessThan(15_000)
            expect(all.flat().every(Number.isFinite), wear).toBe(true)
            expect(Math.abs(Math.min(...zs)), wear).toBeLessThan(0.012)
            expect(Math.abs(Math.max(...zs) - who.height), wear).toBeLessThan(0.02)
        }
        // A child is small, and its head is a larger part of it.
        const child = figure3d({ ...DRAFT, age: 8 }), grown = figure3d(DRAFT)
        const head = (who: Figure3D) => (who.height - who.spot('eyes', 0)[2]) / who.height
        expect(child.height).toBeLessThan(1.35)
        expect(head(child)).toBeGreaterThan(head(grown) * 1.1)
        const wide = (who: Figure3D) => Math.max(...points(who).filter((p) => p[2] > 1 && p[2] < 1.2 && Math.abs(p[0]) < 0.2).map((p) => -p[1]))
        expect(wide(figure3d({ ...DRAFT, build: 1, height: 1.78 }))).toBeGreaterThan(wide(figure3d({ ...DRAFT, build: -1, height: 1.78 })) + 0.02)
    }, 90_000)

    it('has its hands and its feet where they are told to be, wherever the person is', () => {
        const left: Vec3 = [2.35, 0.6, 1.1], right: Vec3 = [1.8, 0.45, 1.3], foot: Vec3 = [2.1, 0.75, 0.12]
        for (const height of [1.5, 1.9]) {
            const who = figure3d({ ...DRAFT, height, at: [2, 1, 0], turn: 0.4, hands: { left, right: () => ({ at: right, fingers: [0, -1, 0], palm: [0, 0, -1], shape: 'open' }) }, feet: { left: foot } })
            expect(far(who.spot('left hand', 0), left)).toBeLessThan(0.006)
            expect(far(who.spot('right hand', 0), right)).toBeLessThan(0.006)
            expect(far(who.spot('left foot', 0), foot)).toBeLessThan(0.01)
        }
        // Half of the way to a target.
        const at = (weight: number) => figure3d({ ...DRAFT, hands: { left: { at: [0.3, -0.4, 1.2], weight } } }).spot('left hand', 0)
        expect(far(at(0.5), [0, 1, 2].map((k) => (at(0)[k]! + at(1)[k]!) / 2) as unknown as Vec3)).toBeLessThan(0.03)
    })

    it('keeps the length of its limbs, and its skin, in each pose', () => {
        const who = figure3d({ ...DRAFT, pose: (t) => POSES[Math.round(t)]! }), long = (t: number) => [far(who.spot('left shoulder', t), who.spot('left elbow', t)), far(who.spot('right shoulder', t), who.spot('right elbow', t))]
        const rest = long(0)
        POSES.forEach((name, t) => {
            long(t).forEach((l, k) => expect(Math.abs(l - rest[k]!), name).toBeLessThan(0.002))
            const all = points(who, t)
            expect(all.flat().every(Number.isFinite), name).toBe(true)
            // No point leaves the body: each one is near a joint.
            const middle = who.spot('hips', t)
            expect(Math.max(...all.map((p) => far(p, middle))), name).toBeLessThan(1.5)
            expect(Math.min(...all.map((p) => p[2])), name).toBeGreaterThan(-0.06)
        })
    })

    it('bends as a body does: elbows go back, fingers close to the palm, cloth folds at a joint, and the light turns with the skin', () => {
        // The elbow of an arm that hangs is behind the line from the shoulder to the hand.
        for (const side of ['left', 'right'] as const) {
            const who = figure3d({ ...DRAFT, pose: { leftHand: { at: [0.2, -0.3, 1.1] }, rightHand: { at: [-0.2, -0.3, 1.1] } } }), [a, b, c] = [who.spot(`${side} shoulder`, 0), who.spot(`${side} elbow`, 0), who.spot(`${side} hand`, 0)]
            expect(b[1]).toBeGreaterThan((a[1] + c[1]) / 2 + 0.05)
        }
        // A palm looks where it is told to, and a fist has its fingers on that side.
        for (const palm of [[0, 0, -1], [0, 0, 1], [1, 0, 0]] as Vec3[]) {
            const who = (shape: 'open' | 'fist') => figure3d({ ...DRAFT, hands: { left: { at: [0.25, -0.4, 1.2], fingers: [0, -1, 0], palm, shape } } })
            expect(dot(palmOf(who('open'), 'left'), palm)).toBeGreaterThan(0.95)
            const side = (one: Figure3D) => { const at = one.spot('left hand', 0), near = points(one).filter((p) => far(p, at) < 0.12); return near.reduce((sum, p) => sum + dot(minus(p, at), palm), 0) / near.length }
            expect(side(who('fist'))).toBeGreaterThan(side(who('open')) + 0.004)
        }
        // Over the elbow, a bent arm has folds that a straight one does not have. The bone alone does not move that cloth.
        const arm = (at: Vec3) => {
            const who = figure3d({ ...still, hands: { left: at } }), a = who.spot('left shoulder', 0), b = who.spot('left elbow', 0), long = far(a, b), way = [0, 1, 2].map((k) => (b[k]! - a[k]!) / long) as unknown as Vec3
            return who.parts.flatMap((part) => (part.mesh ? points({ ...who, parts: [part], pose: who.pose } as unknown as Figure3D) : [])).map((p) => { const d = minus(p, a), t = dot(d, way); return { t, r: Math.sqrt(Math.max(0, dot(d, d) - t * t)), long } })
        }
        const straight = arm([0.6, 0, 1.25]), bent = arm([0.25, -0.25, 1.42]), moved = straight.map((q, k) => (q.r < 0.06 && q.t > 0.2 && q.t < 0.225 && Math.abs(q.t - bent[k]!.t) < 0.003 ? Math.abs(q.r - bent[k]!.r) : 0))
        expect(Math.max(...moved)).toBeGreaterThan(0.00015)
        // The normals go with the faces.
        const lying = figure3d({ ...DRAFT, pose: { base: 'lie', pelvis: [-1.2, 0.4, 1.3], chest: [-1.2, 0.4, 1.3], head: [-1.2, 0.4, 1.3] } })
        placeAt(lying, 0)
        let sum = 0, n = 0
        for (const { mesh } of lying.parts) if (mesh) for (let k = 0; k < mesh.i.length; k += 3) {
            const [a, b, c] = [0, 1, 2].map((j) => { const o = mesh.i[k + j]! * 3; return [mesh.p[o]!, mesh.p[o + 1]!, mesh.p[o + 2]!] as Vec3 }), u = minus(b!, a!), v = minus(c!, a!), f: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...f), o = mesh.i[k]! * 3
            if (l > 1e-9) { sum += dot(f, [mesh.n[o]!, mesh.n[o + 1]!, mesh.n[o + 2]!]) / l; n++ }
        }
        expect(sum / n).toBeGreaterThan(0.75)
    })

    it('keeps its skin whole where two bones turn far, and its armpits', () => {
        const rest = figure3d(DRAFT)
        points(rest)
        for (const pose of ['type', 'talk', 'wave', 'cheer'] as const) {
            const who = figure3d({ ...DRAFT, pose })
            points(who)
            let most = 0
            // Trousers stretch between the legs, so the rest of the skin counts.
            who.parts.forEach((part, q) => { const { p, i } = part.mesh!, r = rest.parts[q]!.mesh!.p; for (let k = 0; k < i.length; k++) { const a = i[k]! * 3, b = i[k % 3 === 2 ? k - 2 : k + 1]! * 3; if (r[a + 2]! > 1 && r[b + 2]! > 1) most = Math.max(most, Math.hypot(p[a]! - p[b]!, p[a + 1]! - p[b + 1]!, p[a + 2]! - p[b + 2]!) - Math.hypot(r[a]! - r[b]!, r[a + 1]! - r[b + 1]!, r[a + 2]! - r[b + 2]!)) } })
            expect(most, pose).toBeLessThan(0.16)
        }
    })

    it('breathes, and is still when it is told to', () => {
        const moves = (alive: boolean) => Math.max(...[1, 2, 3].map((t) => jump(figure3d({ detail: 0.2, alive }), 0, t)))
        expect(moves(true)).toBeGreaterThan(0.004)
        expect(moves(false)).toBe(0)
    })

    it('is the same at a time, in any order of the times', () => {
        const pose = figurePoses([[0, 'stand'], [1, 'point'], [2, (t) => ({ base: 'talk', phase: t })]]), make = () => figure3d({ detail: 0.3, pose, look: (t) => [t, -3, 1.5] })
        const a = make(), b = make(), first = points(a, 1.3)
        points(b, 0.2)
        points(b, 5)
        expect(points(b, 1.3)).toEqual(first)
        points(a, 0.4)
        expect(points(a, 1.3)).toEqual(first)
    })

    it('goes from pose to pose, and holds a pose', () => {
        const hand = (pose: PoseLike | ((t: number) => PoseLike), t = 0) => figure3d({ ...DRAFT, pose }).spot('right hand', t)
        const keys = figurePoses([[1, 'stand'], [2, 'point'], [3, 'point'], [4, 'stand']])
        expect(far(hand(keys, 0), hand('stand'))).toBeLessThan(1e-6)
        expect(far(hand(keys, 2), hand('point'))).toBeLessThan(1e-6)
        expect(far(hand(keys, 2.6), hand('point'))).toBeLessThan(1e-6)
        expect(far(hand(keys, 9), hand('stand'))).toBeLessThan(1e-6)
        expect(far(hand(keys, 1.5), hand(blendPoses('stand', 'point', 0.5)))).toBeLessThan(1e-6)
        // No frame jumps.
        for (let t = 0.9; t < 4.1; t += 0.02) expect(far(hand(keys, t), hand(keys, t + 0.02))).toBeLessThan(0.05)
        // One part of a pose is different.
        const bent = figure3d({ ...DRAFT, pose: { base: 'sit', head: [0.4, 0, 0] } }), sits = figure3d({ ...DRAFT, pose: 'sit' })
        expect(far(bent.spot('left hand', 0), sits.spot('left hand', 0))).toBeLessThan(1e-6)
        expect(bent.spot('eyes', 0)[2]).toBeLessThan(sits.spot('eyes', 0)[2] - 0.005)
        // A seat is as high as it says, for a child and for a grown person.
        const low = (age: number, seat: number) => figure3d({ ...DRAFT, age, pose: { base: 'sit', seat } }).spot('hips', 0)[2]
        expect(low(35, 0.6) - low(35, 0.4)).toBeCloseTo(0.2, 2)
        expect(low(9, 0.45)).toBeLessThan(low(35, 0.45) + 0.01)
    })

    it('has no jump where a blend starts or ends, and where a hand comes to its target', () => {
        const pairs: readonly (readonly [PoseLike, PoseLike])[] = [['stand', 'sit'], ['type', 'stand'], ['walk', 'cheer'], ['climb', 'stand'], ['kneel', 'phone'], ['stand', 'wave']]
        for (const [a, b] of pairs) {
            const who = figure3d({ ...DRAFT, pose: (u) => blendPoses(a, b, u) })
            for (const u of [0, 0.999]) expect(jump(who, u, u + 0.001), `${a} ${b} ${u}`).toBeLessThan(0.006)
            for (let u = 0; u < 1; u += 0.05) expect(jump(who, u, u + 0.01), `${a} ${b} ${u}`).toBeLessThan(0.07)
        }
        for (const pose of ['sit', 'type', 'stand'] as const) {
            const who = figure3d({ ...DRAFT, pose, hands: { right: (t) => ({ at: [-0.3, -0.45, 1.2], weight: t }) } })
            for (const t of [0, 0.5, 0.99]) expect(jump(who, t, t + 0.01), pose).toBeLessThan(0.015)
        }
    })

    it('looks at a point', () => {
        for (const target of [[1.5, -2, 1.9], [-1, -1.5, 0.8]] as Vec3[]) {
            const who = figure3d({ ...DRAFT, turn: 0.3, look: target }), m = who.head()(0), eyes = who.spot('eyes', 0), way: Vec3 = [-m[1], -m[5], -m[9]], d: Vec3 = [target[0] - eyes[0], target[1] - eyes[1], target[2] - eyes[2]]
            expect((way[0] * d[0] + way[1] * d[1] + way[2] * d[2]) / Math.hypot(...d)).toBeGreaterThan(0.99)
        }
    })

    it('holds a thing that keeps its own size', () => {
        const who = figure3d({ ...DRAFT, height: 1.4, at: [1, 0, 0], pose: 'carry' }), thing = part3d(mesh3d.box(0.2, 0.2, 0.2), { color: '#fff' })
        const held = who.hold('both', thing, pose3d({ at: [0, -0.02, 0] })), chain = [who, held, held.parts[0]!]
        const size = (v: Vec3, w: Vec3) => far(v, w), at = (p: Vec3) => chain.map((part) => placeAt(part, 0)).reduceRight((q, m) => put(m, ...q), p)
        expect(size(at([0, 0, 0]), at([1, 0, 0]))).toBeCloseTo(1, 6)
        const a = who.spot('left hand', 0), b = who.spot('right hand', 0)
        expect(far(at([0, 0, 0]), [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2])).toBeLessThan(0.06)
        const grip = who.grip('left')(0)
        expect(far([grip[3], grip[7], grip[11]], a)).toBeLessThan(0.03)
    })

    it('has spots that are right in a rig, and a copy that moves', () => {
        const who = figure3d({ detail: 0.3, at: [1, 0, 0], pose: (t) => ({ base: 'wave', phase: t }) }), alone = who.spot('right hand', 0.3), phone = prop3d.phone()
        who.hold('left', phone)
        rig3d([who], (t) => pose3d({ at: [0, 5, t] }))
        expect(far(who.spot('right hand', 0.3), [alone[0], alone[1] + 5, alone[2] + 0.3])).toBeLessThan(1e-6)
        expect(far(phone.spot('middle', 0.3), who.spot('left hand', 0.3))).toBeLessThan(0.12)
        const copy = who.clone()
        copy.pose = pose3d({ at: [-2, 0, 0] })
        expect(far(copy.spot('right hand', 0.3), [alone[0] - 3, alone[1], alone[2]])).toBeLessThan(1e-6)
        expect(jump(copy, 0.3, 0.45)).toBeGreaterThan(0.05)
        expect(copy.parts.length).toBe(who.parts.length)
        expect(() => figure3d().hold('left', phone)).toThrow('in a hand or in a rig already')
        // A reflection and a laid shadow do not count, and the place that it was put in last does.
        const there = who.spot('right hand', 0.3)
        rig3d([who], pose3d({ scale: [1, 1, -1] }))
        rig3d([who], pose3d({ scale: [1, 1, 0] }))
        rig3d([who], () => pose3d({ scale: [1, 1, -1] }))
        expect(who.spot('right hand', 0.3)).toEqual(alone)
        rig3d([who], (t) => pose3d({ at: [0, 5, t] }))
        expect(who.spot('right hand', 0.3)).toEqual(there)
        solid3d({ eye: [0, -5, 1], target: [0, 0, 1] }).add(who)
        expect(who.spot('right hand', 0.3)).toEqual(alone)
    })

    it('has its hand at its target in the scene, also with a reflection and a laid shadow of it', () => {
        const target: Vec3 = [-0.3, -0.4, 1.25], make = () => figure3d({ ...DRAFT, hands: { right: target }, look: [2, -2, 1.4] }), plain = points(make())
        const who = make()
        rig3d([who], pose3d({ scale: [1, 1, -1] }))
        rig3d([who], pose3d({ scale: [1, 1, 0] }))
        expect(points(who)).toEqual(plain)
        expect(far(who.spot('right hand', 0), target)).toBeLessThan(0.006)
    })

    it('has a sculpted face, or a drawn one with eyes and brows', () => {
        const eyes = (who: Figure3D) => who.parts.filter((part) => part.material?.color === '#ffffff').length, count = (who: Figure3D) => who.parts.length
        const soft = figure3d({ ...DRAFT, hair: 'bald' }), drawn = figure3d({ ...DRAFT, hair: 'bald', face: 'drawn' })
        expect(eyes(soft)).toBe(0)
        expect(eyes(drawn)).toBe(1)
        expect(count(drawn)).toBe(count(soft) + 2)
        expect(() => figure3d({ face: 'sad' as never })).toThrow('figure3d: face is "sad". Give one of soft, drawn')
        // A close shot has more triangles, and a crowd has fewer.
        const triangles = (detail: number) => figure3d({ alive: false, hair: 'bald', detail }).parts.reduce((sum, part) => sum + (part.mesh ? part.mesh.i.length / 3 : 0), 0)
        expect(triangles(2)).toBeGreaterThan(triangles(1) * 1.5)
        expect(triangles(0.4)).toBeLessThan(triangles(1) * 0.65)
    }, 60_000)

    it('says what to give', () => {
        expect(() => figure3d({ wear: 'toga' as never })).toThrow('figure3d: wear is "toga". Give one of suit, vest')
        expect(() => figure3d({ colour: 'red' } as never)).toThrow('figure3d: there is no option "colour". Give one of wear, colors')
        expect(() => figure3d({ build: 3 })).toThrow('figure3d: build is 3. Give a number from -1, slim, to 1, heavy')
        expect(() => figure3d({ pose: 'jump' as never }).spot('head', 0)).toThrow('figure3d: there is no pose "jump". Give one of stand, walk')
        expect(() => figure3d({ pose: { arms: 1 } as never }).spot('head', 0)).toThrow('a pose has no part "arms". Give one of base')
        expect(() => figure3d({ pose: { leftHand: { shape: 'claw' as never } } }).spot('head', 0)).toThrow('Give one of rest, open, fist')
        expect(() => figure3d({ hands: { left: [1, 2] as never } }).spot('head', 0)).toThrow('figure3d: hands.left is [1,2]')
        expect(() => figure3d().spot('tail' as never, 0)).toThrow('there is no spot "tail"')
        expect(() => figure3d().grip('middle' as never)).toThrow("Give 'left' or 'right'")
        expect(() => figurePoses([[1, 'stand'], [0, 'sit']])).toThrow('Give the times in rising order')
        expect(() => walk3d([[0, 0, 0]])).toThrow('walk3d: the path is [[0,0,0]]. Give two or more points')
        expect(() => walk3d([[0, 0, 0], [0, 0, 0]])).toThrow('the path has no length')
        expect(() => figure3d({ walk: { path: [[0, 0, 0], [2, 0, 0]], scale: 0 } })).toThrow('walk3d: scale is 0')
        expect(() => figure3d({ walk: { path: [[0, 0, 0], [2, 0, 0]], speed: 2 } as never })).toThrow('walk3d: there is no option "speed"')
        expect(() => figure3d({ walk: [[0, 0, 0], [2, 0, 0]] as never })).toThrow('figure3d: walk is [[0,0,0],[2,0,0]]. Give walk3d(')
        expect(() => figure3d({ at: [0, 0, 0], walk: { path: [[0, 0, 0], [2, 0, 0]] } })).toThrow('walk and at say both where the person is')
        expect(() => figure3d({ look: 'camera' as never })).toThrow('figure3d: look is "camera". Give a point')
        expect(() => figure3d({ feet: { left: [Number.NaN, 0, 0] } })).toThrow('figure3d: feet.left is [NaN,0,0]')
        expect(() => figure3d({ colors: { jacket: 'red' } as never })).toThrow('colors has no part "jacket"')
        expect(() => figure3d({ skin: 'no such color' })).toThrow('figure3d: skin is "no such color". Give a color')
        expect(() => figure3d({ materials: { jacket: { color: 'red' } } as never })).toThrow('materials has no part "jacket"')
        const ask = (o: Figure3DOptions) => () => figure3d({ detail: 0.2, ...o }).spot('head', 0)
        expect(ask({ hands: { left: { at: [0, 0, 1], weight: Number.NaN } } })).toThrow('hands.left.weight is NaN')
        expect(ask({ hands: { left: { at: [0, 0, 1], fingers: [0, 0] as never } } })).toThrow('hands.left.fingers is [0,0]. Give a direction')
        expect(ask({ pose: { from: 'stand', to: 'sit', u: Number.NaN } })).toThrow('u of a blend is NaN')
        expect(ask({ pose: { base: 'walk', phase: Number.NaN } })).toThrow('phase of a pose is NaN')
        expect(ask({ pose: { leftHand: { at: [0, 0] as never } } })).toThrow('pose.leftHand.at is [0,0]. Give a place')
        expect(() => figure3d().spot('head', undefined as never)).toThrow('the time of spot("head") is missing')
    })
})

describe('a walk', () => {
    const path: Vec3[] = [[0, 0, 0], [2, 0.4, 0], [3.4, -0.6, 0]]
    /** Where the ball of a foot is in the scene, and how high: the place that a foot rolls over. */
    const ball = (who: Figure3D, side: 'left' | 'right', t: number): Vec3 => {
        const m = placeAt(who, t), shoes = who.parts.filter((part) => part.mesh)
        let best: Vec3 = [0, 0, 9]
        // The lowest point of the shoe of that side.
        const foot = who.spot(`${side} foot`, t)
        for (const part of shoes) for (let k = 0; k < part.mesh!.p.length; k += 3) { const p = put(m, part.mesh!.p[k]!, part.mesh!.p[k + 1]!, part.mesh!.p[k + 2]!); if (p[2] < best[2] && far([p[0], p[1], 0], [foot[0], foot[1], 0]) < 0.24) best = p }
        return best
    }

    it('starts and ends with the two feet together, where the path starts and ends', () => {
        const walk = walk3d(path, { from: 1 }), who = figure3d({ ...DRAFT, walk })
        expect(walk.length).toBeGreaterThan(far(path[0]!, path[2]!))
        for (const [t, at] of [[0, path[0]!], [1, path[0]!], [walk.to, path[2]!], [walk.to + 3, path[2]!]] as const) {
            const m = walk.place(t)
            expect(far([m[3], m[7], m[11]], at)).toBeLessThan(1e-6)
            const l = who.spot('left foot', t), r = who.spot('right foot', t)
            expect(far(l, r)).toBeLessThan(0.26)
            expect(far([(l[0] + r[0]) / 2, (l[1] + r[1]) / 2, 0], at)).toBeLessThan(0.03)
        }
        // It turns with its path.
        const end = walk.place(walk.to), start = walk.place(1)
        expect(-end[5]).toBeLessThan(-0.3)
        expect(-start[5]).toBeGreaterThan(0)
        expect(-end[1]).toBeGreaterThan(0.5)
        expect(() => walk3d(path, { from: 2, to: 1 })).toThrow('Give an end after the start')
    })

    it('has feet that do not slide, and that do not go through the floor', () => {
        for (const run of [false, true]) {
            const walk = walk3d([[0, 0, 0], [4, 0, 0]], { run }), who = figure3d({ ...DRAFT, walk })
            let stands = 0, both = 0
            for (let t = 0; t < walk.to; t += 0.02) {
                const low: number[] = []
                for (const side of ['left', 'right'] as const) {
                    // The middle of the part of the foot that is on the floor: a step of the time does not move it.
                    const a = who.spot(`${side} foot`, t), b = who.spot(`${side} foot`, t + 0.004), flat = ball(who, side, t)
                    expect(flat[2]).toBeGreaterThan(-0.02)
                    low.push(flat[2])
                    if (a[2] < 0.004 && b[2] < 0.004) { stands++; expect(Math.hypot(a[0] - b[0], a[1] - b[1]), `${run} ${t}`).toBeLessThan(0.0025) }
                }
                if (Math.min(...low) > 0.02) both++
            }
            expect(stands, String(run)).toBeGreaterThan(run ? 8 : 25)
            // A walk has a foot on the floor at each time, and a run flies.
            if (run) expect(both).toBeGreaterThan(3)
            else expect(both).toBe(0)
        }
    })

    it('has steps as long as the person is large, also from a walk that was made before it', () => {
        for (const age of [8, 35]) for (const walk of [walk3d([[0, 0, 0], [4, 0, 0]], { to: 4 }), { path: [[0, 0, 0], [4, 0, 0]] as Vec3[], to: 4 }]) {
            const who = figure3d({ ...DRAFT, age, walk })
            let stands = 0
            for (let t = 0.6; t < 3.4; t += 0.04) for (const side of ['left', 'right'] as const) {
                // Where the whole sole is on the floor, the foot is at one place.
                const [a, b, c] = [0, 0.04, 0.08].map((d) => who.spot(`${side} foot`, t + d))
                if (a![2] > 0.002 || b![2] > 0.002 || c![2] > 0.002) continue
                stands++
                expect(Math.abs(c![0] - a![0]), `${age} ${t}`).toBeLessThan(0.004)
                expect(Math.abs(Math.abs(a![1]) - 0.1 * who.height / 1.75), `${age} ${t}`).toBeLessThan(0.025 * who.height / 1.75)
            }
            expect(stands, String(age)).toBeGreaterThan(6)
        }
    })

    it('stands on both feet before its first step and after its last one, and does not jump between two parts of a way', () => {
        for (const run of [false, true]) {
            const way = walk3d([[0, 0, 0], [4, 0, 0]], { from: 1, run }), alone = figure3d({ ...DRAFT, walk: way }), end = way.to
            for (const t of [0, 1, end, end + 1]) for (const side of ['left', 'right'] as const) {
                expect(Math.abs(alone.spot(`${side} foot`, t)[2]), `${run} ${t}`).toBeLessThan(0.002)
                // Its knee is not bent.
                expect(alone.spot(`${side} knee`, t)[2], `${run} ${t}`).toBeGreaterThan(0.48)
            }
            for (const t of [1, end]) expect(jump(alone, t - 1e-6, t + 1e-6), `${run} ${t}`).toBeLessThan(0.001)
            expect(jump(alone, 1, 1.004), String(run)).toBeLessThan(0.02)
            const walk = walk3d([[0, 0, 0], [2, 0, 0], [0, 0, 0]], { run }), who = figure3d({ ...DRAFT, height: 1.75, walk }), beat = run ? 0.36 : 0.52
            for (let k = 0; k * beat < walk.to; k++) expect(jump(who, k * beat - 1e-6, k * beat + 1e-6), `${run} beat ${k}`).toBeLessThan(0.002)
        }
    })

    it('turns on the spot at a sharp corner, and takes a point that comes two times as one', () => {
        for (const points3 of [[[0, 0, 0], [2, 0, 0], [0, 0, 0]], [[0, 0, 0], [2, 0, 0], [2, 0, 0], [4, 0, 0]], [[0, 0, 0], [2, 0, 0], [0.4, 0.5, 0], [2, 1, 0]]] as Vec3[][]) {
            const walk = walk3d(points3), who = figure3d({ ...DRAFT, walk }), end = walk.place(walk.to), last = points3[points3.length - 1]!
            expect(far([end[3], end[7], end[11]], last)).toBeLessThan(1e-6)
            for (let t = 0; t < walk.to; t += 1 / 60) expect(jump(who, t, t + 1 / 60), `${JSON.stringify(points3)} ${t}`).toBeLessThan(0.13)
        }
        // It turns slowly where the way is short, and a last piece with no room for a step is the end of the way.
        const walk = walk3d([[0, 0, 0], [2, 0, 0], [2, 0.3, 0], [0, 0.3, 0]]), angle = (t: number) => { const m = walk.place(t); return Math.atan2(m[4], m[0]) }
        for (let t = 0; t < walk.to; t += 0.02) { const d = angle(t + 0.02) - angle(t); expect(Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) / 0.02, String(t)).toBeLessThan(4.5) }
        const short = walk3d([[0, 0, 0], [2, 0, 0], [1.97, 0, 0]])
        expect(short.place(short.to)[3]).toBeCloseTo(1.97, 6)
        expect(short.to).toBe(walk3d([[0, 0, 0], [1.97, 0, 0]]).to)
        const there = walk3d([[0, 0, 0], [2, 0, 0], [0, 0, 0]]), straight = walk3d([[0, 0, 0], [2, 0, 0]])
        expect(there.length).toBeCloseTo(2 * straight.length, 6)
        expect(there.place(there.to)[1]).toBeCloseTo(1, 3)
        expect(walk3d([[0, 0, 0], [2, 0, 0], [2, 0, 0], [4, 0, 0]]).length).toBeCloseTo(4, 3)
    })

    it('has arms that swing against the legs, or that carry', () => {
        const at = (who: Figure3D, side: 'left' | 'right', what: 'hand' | 'foot', t: number) => { const m = who.place(t), p = who.spot(`${side} ${what}`, t); return (p[0] - m[3]) * -m[1] + (p[1] - m[7]) * -m[5] }
        const walk = walk3d([[0, 0, 0], [5, 0, 0]]), who = figure3d({ ...DRAFT, walk })
        let against = 0, n = 0
        for (let t = 1.2; t < walk.to - 1.2; t += 0.05) { against += (at(who, 'left', 'hand', t) - at(who, 'right', 'hand', t)) * (at(who, 'left', 'foot', t) - at(who, 'right', 'foot', t)); n++ }
        expect(against / n).toBeLessThan(-0.02)
        const carries = figure3d({ ...DRAFT, walk: { path: [[0, 0, 0], [5, 0, 0]], arms: 'carry' } })
        for (let t = 1.2; t < 3; t += 0.1) expect(Math.abs(at(carries, 'left', 'hand', t) - at(carries, 'right', 'hand', t))).toBeLessThan(0.12)
    })
})
