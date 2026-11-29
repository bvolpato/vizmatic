import { describe, expect, it } from 'vitest'
import { blendPoses, figure3d, mesh3d, part3d, poses3d, pose3d, walk3d, type Figure3D, type Figure3DOptions, type Part3D, type Pose3D, type PoseLike, type Vec3 } from '../src/stage'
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
        const head = (who: Figure3D) => (who.height - who.point('eyes', 0)[2]) / who.height
        expect(child.height).toBeLessThan(1.35)
        expect(head(child)).toBeGreaterThan(head(grown) * 1.1)
        const wide = (who: Figure3D) => Math.max(...points(who).filter((p) => p[2] > 1 && p[2] < 1.2 && Math.abs(p[0]) < 0.2).map((p) => -p[1]))
        expect(wide(figure3d({ ...DRAFT, build: 1, height: 1.78 }))).toBeGreaterThan(wide(figure3d({ ...DRAFT, build: -1, height: 1.78 })) + 0.02)
    }, 90_000)

    it('has its hands and its feet where they are told to be, wherever the person is', () => {
        const left: Vec3 = [2.35, 0.6, 1.1], right: Vec3 = [1.8, 0.45, 1.3], foot: Vec3 = [2.1, 0.75, 0.12]
        for (const height of [1.5, 1.9]) {
            const who = figure3d({ ...DRAFT, height, at: [2, 1, 0], turn: 0.4, hands: { left, right: () => ({ at: right, fingers: [0, -1, 0], palm: [0, 0, -1], shape: 'open' }) }, feet: { left: foot } })
            expect(far(who.point('left hand', 0), left)).toBeLessThan(0.006)
            expect(far(who.point('right hand', 0), right)).toBeLessThan(0.006)
            expect(far(who.point('left foot', 0), foot)).toBeLessThan(0.01)
        }
        // Half of the way to a target.
        const at = (weight: number) => figure3d({ ...DRAFT, hands: { left: { at: [0.3, -0.4, 1.2], weight } } }).point('left hand', 0)
        expect(far(at(0.5), [0, 1, 2].map((k) => (at(0)[k]! + at(1)[k]!) / 2) as unknown as Vec3)).toBeLessThan(0.03)
    })

    it('keeps the length of its limbs, and its skin, in each pose', () => {
        const who = figure3d({ ...DRAFT, pose: (t) => POSES[Math.round(t)]! }), long = (t: number) => [far(who.point('left shoulder', t), who.point('left elbow', t)), far(who.point('right shoulder', t), who.point('right elbow', t))]
        const rest = long(0)
        POSES.forEach((name, t) => {
            long(t).forEach((l, k) => expect(Math.abs(l - rest[k]!), name).toBeLessThan(0.002))
            const all = points(who, t)
            expect(all.flat().every(Number.isFinite), name).toBe(true)
            // No point leaves the body: each one is near a joint.
            const middle = who.point('hips', t)
            expect(Math.max(...all.map((p) => far(p, middle))), name).toBeLessThan(1.5)
            expect(Math.min(...all.map((p) => p[2])), name).toBeGreaterThan(-0.06)
        })
    })

    it('is the same at a time, in any order of the times', () => {
        const pose = poses3d([[0, 'stand'], [1, 'point'], [2, (t) => ({ base: 'talk', phase: t })]]), make = () => figure3d({ detail: 0.3, pose, look: (t) => [t, -3, 1.5] })
        const a = make(), b = make(), first = points(a, 1.3)
        points(b, 0.2)
        points(b, 5)
        expect(points(b, 1.3)).toEqual(first)
        points(a, 0.4)
        expect(points(a, 1.3)).toEqual(first)
    })

    it('goes from pose to pose, and holds a pose', () => {
        const hand = (pose: PoseLike | ((t: number) => PoseLike), t = 0) => figure3d({ ...DRAFT, pose }).point('right hand', t)
        const keys = poses3d([[1, 'stand'], [2, 'point'], [3, 'point'], [4, 'stand']])
        expect(far(hand(keys, 0), hand('stand'))).toBeLessThan(1e-6)
        expect(far(hand(keys, 2), hand('point'))).toBeLessThan(1e-6)
        expect(far(hand(keys, 2.6), hand('point'))).toBeLessThan(1e-6)
        expect(far(hand(keys, 9), hand('stand'))).toBeLessThan(1e-6)
        expect(far(hand(keys, 1.5), hand(blendPoses('stand', 'point', 0.5)))).toBeLessThan(1e-6)
        // No frame jumps.
        for (let t = 0.9; t < 4.1; t += 0.02) expect(far(hand(keys, t), hand(keys, t + 0.02))).toBeLessThan(0.05)
        // One part of a pose is different.
        const bent = figure3d({ ...DRAFT, pose: { base: 'sit', head: [0.4, 0, 0] } }), sits = figure3d({ ...DRAFT, pose: 'sit' })
        expect(far(bent.point('left hand', 0), sits.point('left hand', 0))).toBeLessThan(1e-6)
        expect(bent.point('eyes', 0)[2]).toBeLessThan(sits.point('eyes', 0)[2] - 0.005)
        // A seat is as high as it says, for a child and for a grown person.
        const low = (age: number, seat: number) => figure3d({ ...DRAFT, age, pose: { base: 'sit', seat } }).point('hips', 0)[2]
        expect(low(35, 0.6) - low(35, 0.4)).toBeCloseTo(0.2, 2)
        expect(low(9, 0.45)).toBeLessThan(low(35, 0.45) + 0.01)
    })

    it('looks at a point', () => {
        for (const target of [[1.5, -2, 1.9], [-1, -1.5, 0.8]] as Vec3[]) {
            const who = figure3d({ ...DRAFT, turn: 0.3, look: target }), m = who.head()(0), eyes = who.point('eyes', 0), way: Vec3 = [-m[1], -m[5], -m[9]], d: Vec3 = [target[0] - eyes[0], target[1] - eyes[1], target[2] - eyes[2]]
            expect((way[0] * d[0] + way[1] * d[1] + way[2] * d[2]) / Math.hypot(...d)).toBeGreaterThan(0.99)
        }
    })

    it('holds a thing that keeps its own size', () => {
        const who = figure3d({ ...DRAFT, height: 1.4, at: [1, 0, 0], pose: 'carry' }), thing = part3d(mesh3d.box(0.2, 0.2, 0.2), { color: '#fff' })
        const held = who.hold('both', thing, pose3d({ at: [0, -0.02, 0] })), chain = [who, held, held.parts[0]!]
        const size = (v: Vec3, w: Vec3) => far(v, w), at = (p: Vec3) => chain.map((part) => placeAt(part, 0)).reduceRight((q, m) => put(m, ...q), p)
        expect(size(at([0, 0, 0]), at([1, 0, 0]))).toBeCloseTo(1, 6)
        const a = who.point('left hand', 0), b = who.point('right hand', 0)
        expect(far(at([0, 0, 0]), [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2])).toBeLessThan(0.06)
        const grip = who.grip('left')(0)
        expect(far([grip[3], grip[7], grip[11]], a)).toBeLessThan(0.03)
    })

    it('says what to give', () => {
        expect(() => figure3d({ wear: 'toga' as never })).toThrow('figure3d: wear is "toga". Give one of suit, vest')
        expect(() => figure3d({ colour: 'red' } as never)).toThrow('figure3d: there is no option "colour". Give one of wear, colors')
        expect(() => figure3d({ build: 3 })).toThrow('figure3d: build is 3. Give a number from -1, slim, to 1, heavy')
        expect(() => figure3d({ pose: 'jump' as never }).point('head', 0)).toThrow('figure3d: there is no pose "jump". Give one of stand, walk')
        expect(() => figure3d({ pose: { arms: 1 } as never }).point('head', 0)).toThrow('a pose has no part "arms". Give one of base')
        expect(() => figure3d({ pose: { left: { shape: 'claw' as never } } }).point('head', 0)).toThrow('Give one of rest, open, fist')
        expect(() => figure3d({ hands: { left: [1, 2] as never } }).point('head', 0)).toThrow('figure3d: hands.left is [1,2]')
        expect(() => figure3d().point('tail' as never, 0)).toThrow('there is no point "tail"')
        expect(() => figure3d().grip('middle' as never)).toThrow("Give 'left' or 'right'")
        expect(() => poses3d([[1, 'stand'], [0, 'sit']])).toThrow('Give the times in rising order')
        expect(() => walk3d([[0, 0, 0]])).toThrow('walk3d: the path is [[0,0,0]]. Give two or more points')
    })
})

describe('a walk', () => {
    const path: Vec3[] = [[0, 0, 0], [2, 0.4, 0], [3.4, -0.6, 0]]
    /** Where the ball of a foot is in the scene, and how high: the place that a foot rolls over. */
    const ball = (who: Figure3D, side: 'left' | 'right', t: number): Vec3 => {
        const m = placeAt(who, t), shoes = who.parts.filter((part) => part.mesh)
        let best: Vec3 = [0, 0, 9]
        // The lowest point of the shoe of that side.
        const foot = who.point(`${side} foot`, t)
        for (const part of shoes) for (let k = 0; k < part.mesh!.p.length; k += 3) { const p = put(m, part.mesh!.p[k]!, part.mesh!.p[k + 1]!, part.mesh!.p[k + 2]!); if (p[2] < best[2] && far([p[0], p[1], 0], [foot[0], foot[1], 0]) < 0.24) best = p }
        return best
    }

    it('starts and ends with the two feet together, where the path starts and ends', () => {
        const walk = walk3d(path, { from: 1 }), who = figure3d({ ...DRAFT, walk })
        expect(walk.length).toBeGreaterThan(far(path[0]!, path[2]!))
        for (const [t, at] of [[0, path[0]!], [1, path[0]!], [walk.to, path[2]!], [walk.to + 3, path[2]!]] as const) {
            const m = walk.place(t)
            expect(far([m[3], m[7], m[11]], at)).toBeLessThan(1e-6)
            const l = who.point('left foot', t), r = who.point('right foot', t)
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
                    const a = who.point(`${side} foot`, t), b = who.point(`${side} foot`, t + 0.004), flat = ball(who, side, t)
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

    it('has arms that swing against the legs, or that carry', () => {
        const at = (who: Figure3D, side: 'left' | 'right', what: 'hand' | 'foot', t: number) => { const m = who.place(t), p = who.point(`${side} ${what}`, t); return (p[0] - m[3]) * -m[1] + (p[1] - m[7]) * -m[5] }
        const walk = walk3d([[0, 0, 0], [5, 0, 0]]), who = figure3d({ ...DRAFT, walk })
        let against = 0, n = 0
        for (let t = 1.2; t < walk.to - 1.2; t += 0.05) { against += (at(who, 'left', 'hand', t) - at(who, 'right', 'hand', t)) * (at(who, 'left', 'foot', t) - at(who, 'right', 'foot', t)); n++ }
        expect(against / n).toBeLessThan(-0.02)
        const carries = figure3d({ ...DRAFT, walk: { path: [[0, 0, 0], [5, 0, 0]], arms: 'carry' } })
        for (let t = 1.2; t < 3; t += 0.1) expect(Math.abs(at(carries, 'left', 'hand', t) - at(carries, 'right', 'hand', t))).toBeLessThan(0.12)
    })
})
