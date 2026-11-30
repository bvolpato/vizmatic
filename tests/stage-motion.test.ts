import { describe, expect, it } from 'vitest'
import { assert, cameraPath, compileFilm, film, hit, mesh3d, overshoot, part3d, settle, shader, smoother, snap, solid3d, swing, type CameraPose, type CameraView, type ImageOp, type Solid3D, type Vec3 } from '../src/stage'
import type { GpuPicture } from '../src/stage/gpu-picture'
import type { ShaderData } from '../src/stage/gpu-shader'
import { viewOf } from '../src/stage/three/solid-picture'

const far = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const times = (from: number, to: number, count = 400) => Array.from({ length: count + 1 }, (_, i) => from + (to - from) * i / count)

describe('springs', () => {
    it('are at rest before their start and after their life, to the last bit', () => {
        for (const [spring, end] of [[snap, 3], [settle, 3], [swing, 0], [hit, 0]] as const) {
            for (const t of [-5, 1.999]) expect(spring(t, 2, { life: 0.8, size: 3 })).toBe(0)
            for (const t of [2.8 + 1e-9, 40]) expect(spring(t, 2, { life: 0.8, size: 3 })).toBe(end)
            // The last moment of the life is near the rest: nothing jumps.
            expect(spring(2.799, 2, { life: 0.8, size: 3 })).toBeCloseTo(end, 1)
        }
        // A time of the voice is a time.
        expect(hit(2.1, { start: 2 })).toBe(hit(2.1, 2))
    })

    it('go past their place or not, and swing as far as they say', () => {
        const most = (of: (t: number) => number, to: number) => Math.max(...times(0, to).map(of))
        expect(most((t) => snap(t, 0), 0.5)).toBeCloseTo(1.12, 1)
        expect(most((t) => snap(t, 0, { over: 0.4 }), 0.5)).toBeGreaterThan(1.3)
        expect(most((t) => settle(t, 0), 1)).toBeLessThanOrEqual(1)
        expect(most((t) => snap(t, 0, { over: 0 }), 0.5)).toBeLessThanOrEqual(1)
        expect(most((t) => swing(t, 0, { size: 0.3, rate: 1 }), 8)).toBeCloseTo(0.3, 2)
        expect(swing(0.25, 0, { size: -0.3, rate: 1 })).toBeLessThan(-0.25)
        // A hit is all there at once, and a heavy thing starts from rest.
        expect(hit(0, 0)).toBe(1)
        expect(snap(0.001, 0)).toBeLessThan(0.01)
        expect(() => hit(1, 0, { life: 0 })).toThrow('hit: life is 0. Give the seconds until it is at rest')
        expect(() => snap(1, 0, { over: 1 })).toThrow('snap: over is 1')
        expect(() => swing(1, Number.NaN)).toThrow('such as swing(t, 2.5)')
        // Films have helpers with a number in the third place.
        expect(() => snap(1, 0, 0.16 as never)).toThrow('snap: the third argument is 0.16. Give its options, such as snap(t, 2.5, { life: 0.5 }). They are life, size, over')
        expect(() => hit(1, 0, { decay: 3 } as never)).toThrow('hit: there is no option decay. The options are life, size')
        expect(() => settle(1, 0, null as never)).toThrow('settle: the third argument is null')
    })
})

describe('a path of the camera', () => {
    const A: CameraPose = { eye: [0, -10, 2], target: [0, 0, 1], lens: 1500, aperture: 0.02 }, B: CameraPose = { eye: [4, -6, 2.5], target: [1, 0, 1] }, C: CameraPose = { eye: [5, -1, 1], target: [1, 2, 1], lens: 2400, roll: 0.2 }
    const calm = cameraPath([[1, A], [3, B], [7, C]], { hand: 0 })

    it('goes through its poses, and rests before the first one and after the last one', () => {
        for (const [t, pose] of [[-4, A], [1, A], [3, B], [7, C], [60, C]] as const) {
            expect(calm(t).eye).toEqual(pose.eye)
            expect(calm(t).target).toEqual(pose.target)
        }
        // What a pose leaves out is that of the pose before. What is sharp is the target.
        expect(calm(3)).toMatchObject({ lens: 1500, aperture: 0.02, roll: 0, center: [0, 0], focus: B.target })
        expect(calm(7)).toMatchObject({ lens: 2400, aperture: 0.02, roll: 0.2 })
        // Two poses are one smooth step.
        expect(cameraPath([[0, A], [4, B]], { hand: 0 })(1).eye[0]).toBe(4 * 0.25 * 0.25 * (3 - 2 * 0.25))
    })

    it('never goes past a pose, and does not stop or jump at one on its way', () => {
        const list = [[1, A], [3, B], [7, C]] as const
        for (let k = 0; k < 2; k++) {
            const [from, a] = list[k]!, [to, b] = list[k + 1]!
            for (const t of times(from, to)) for (const i of [0, 1, 2]) for (const key of ['eye', 'target'] as const) {
                const [low, high] = [Math.min(a[key][i]!, b[key][i]!), Math.max(a[key][i]!, b[key][i]!)]
                expect(calm(t)[key][i]!).toBeGreaterThanOrEqual(low - 1e-9)
                expect(calm(t)[key][i]!).toBeLessThanOrEqual(high + 1e-9)
            }
        }
        const speed = (t: number) => far(calm(t + 1e-4).eye, calm(t - 1e-4).eye) / 2e-4
        expect(speed(3)).toBeGreaterThan(1)
        expect(speed(3 - 0.002)).toBeCloseTo(speed(3 + 0.002), 1)
        // With an ease, the camera stops at each pose.
        // An ease that goes past a pose closes the lens, and no more.
        const past = cameraPath([[0, { ...A, focus: 6 }], [2, { ...C, aperture: 0, lens: 100, focus: 0.5 }]], { hand: 0, ease: overshoot(3) })
        for (const t of times(0, 2)) {
            expect(past(t).aperture).toBeGreaterThanOrEqual(0)
            expect(past(t).lens).toBeGreaterThanOrEqual(10)
            expect(past(t).focus).toBeGreaterThan(0)
        }
        const legs = cameraPath(list, { hand: 0, ease: smoother })
        expect(far(legs(3 + 1e-3).eye, legs(3 - 1e-3).eye)).toBeLessThan(1e-6)
        expect(legs(2).eye[0]).toBe(0 + 4 * smoother(0.5))
    })

    it('breathes and shakes by a part of the distance to the target, whatever the size of the scene', () => {
        const big = (pose: CameraPose, k: number): CameraPose => ({ ...pose, eye: pose.eye.map((v) => v * k) as unknown as Vec3, target: pose.target.map((v) => v * k) as unknown as Vec3 })
        const breath = (k: number, options = {}) => { const still = cameraPath([[0, big(A, k)]], { hand: 0 }), held = cameraPath([[0, big(A, k)]], options); return Math.max(...times(0, 12).map((t) => far(held(t).eye, still(t).eye))) / far(big(A, k).eye, big(A, k).target) }
        expect(breath(1)).toBeGreaterThan(0.001)
        expect(breath(1)).toBeLessThan(0.004)
        expect(breath(0.001)).toBeCloseTo(breath(1), 9)
        expect(breath(1, { hand: 0.016 })).toBeCloseTo(10 * breath(1), 6)
        const shaken = cameraPath([[0, A]], { hand: 0, shake: (t) => hit(t, 5, { size: 0.02 }) })
        expect(shaken(4.9).eye).toEqual(A.eye)
        expect(shaken(5.02).target).not.toEqual(A.target)
        expect(far(shaken(5.02).target, A.target)).toBeLessThan(0.04 * far(A.eye, A.target))
        expect(shaken(6.5).target).toEqual(A.target)
        const small = cameraPath([[0, big(A, 0.01)]], { hand: 0, shake: (t) => hit(t, 5, { size: 0.02 }) })
        expect(far(small(5.02).target, big(A, 0.01).target)).toBeCloseTo(0.01 * far(shaken(5.02).target, A.target), 9)
    })

    it('keeps a point sharp while it moves, and moves a distance when a pose gives one', () => {
        const points = cameraPath([[0, { ...A, focus: [0, 5, 1] }], [2, { ...B, focus: [0, 5, 1] }]], { hand: 0 })
        for (const t of [0, 0.7, 2]) expect(points(t).focus).toEqual([0, 5, 1])
        const mixed = cameraPath([[0, A], [2, { ...B, focus: 4 }]], { hand: 0 })
        expect(mixed(0).focus).toBeCloseTo(far(A.eye, A.target), 9)
        expect(mixed(2).focus).toBe(4)
        expect(() => cameraPath([[0, { ...A, focus: [0, -20, 1] }]])).toThrow('pose 0: focus is [0,-20,1], which is not in front of the camera')
    })

    it('says what is wrong with a pose, a time or an option', () => {
        expect(() => cameraPath([[0, A], [0, B]])).toThrow('cameraPath: pose 1 is at 0.00 s, and pose 0 is at 0.00 s. Give times that rise')
        expect(() => cameraPath([[0, { ...A, eye: [0, 1] as never }]])).toThrow('cameraPath: pose 0: eye is [0,1]. Give a point [x, y, z]')
        expect(() => cameraPath([[0, { ...A, zoom: 2 } as CameraPose]])).toThrow('pose 0 has no zoom. A pose has eye, target, lens')
        expect(() => cameraPath([[0, { eye: [0, 0, 1], target: [0, 0, 1] }]])).toThrow('the camera looks nowhere')
        expect(() => cameraPath([[0, A]], { hand: -1 })).toThrow('cameraPath: hand is -1')
        expect(() => cameraPath([[0, A]], { lens: 1 } as never)).toThrow('there is no option lens')
        expect(() => cameraPath([[0, A]])(Number.NaN)).toThrow('cameraPath: the time is NaN')
        expect(() => cameraPath([])).toThrow('cameraPath: give a list of times and poses')
        // The time of a spoken phrase is a time.
        expect(cameraPath([[{ start: 2 }, A], [{ start: 4, end: 5 } as { start: number }, B]], { hand: 0 })(4).eye).toEqual(B.eye)
    })

    it('is the camera of a shader and of solids, which see the same', async () => {
        const path = cameraPath([[0, A], [2, { ...C, center: [120, -40] }]], { shake: (t) => hit(t, 1, { size: 0.01 }) })
        let solids!: Solid3D
        const compiled = await compileFilm(film({ width: 400, height: 300, fps: 10 }, (s) => {
            s.add(shader({ glsl: 'vec3 light(Ray ray) { return vec3(1.0); }', camera: path, shutter: 0 }))
            solids = s.add(solid3d({ camera: path }).add(part3d(mesh3d.ball(1), { color: '#888' })))
            s.wait(3)
        }))
        const picture = (compiled.frame(1.3).ops.find((op): op is ImageOp => op.kind === 'image' && op.image.gpu?.painter === 'shader')!).image.gpu as GpuPicture<ShaderData>
        const [view, camera] = [viewOf(solids.options, 1.3), picture.data.camera!]
        const numbers = [...view.eye, ...view.right, ...view.up, ...view.forward, view.lens, view.cx, view.cy]
        numbers.forEach((n, i) => expect(camera[i]!).toBeCloseTo(n, 4))
        expect(solids.gpuOnly.may).toEqual(['aperture'])
        // A lens that is never open needs no GPU.
        expect(solid3d({ camera: cameraPath([[0, B]]) }).gpuOnly.may).toEqual([])
        expect(solid3d({ camera: (t): CameraPose => ({ eye: [t, -5, 1], target: [0, 0, 1] }) }).gpuOnly.may).toEqual([])
        expect(solid3d({ camera: A }).gpuOnly.may).toEqual(['aperture'])
        // A camera that opens its lens later has its blur then.
        let late!: Solid3D
        const opening = await compileFilm(film({ width: 400, height: 300, fps: 10 }, (s) => {
            late = s.add(solid3d({ camera: (t): CameraPose => (t < 2 ? B : { ...B, aperture: 0.05 }) }).add(part3d(mesh3d.ball(1), { color: '#888' })))
            s.wait(4)
        }))
        const open = (t: number) => ((opening.frame(t).ops[0] as ImageOp).image.gpu!.data as { open: number }).open
        expect([open(1), open(3)]).toEqual([0, 0.05])
        expect(late.gpuOnly.may).toEqual(['aperture'])
        expect(() => solid3d({ camera: A, lens: 3 } as never)).toThrow('solid3d: there is a camera and also lens')
        expect(() => viewOf(solid3d({ camera: () => ({ ...A, zoom: 1 }) as CameraView }).options, 0)).toThrow('solid3d: the camera has no zoom')
    })
})

describe('assert', () => {
    it('stops a film with the message', () => {
        expect(() => assert(1 + 1 === 3, 'the sum is not 3')).toThrow('the sum is not 3')
        expect(() => assert(true, '')).toThrow('assert: give a message')
        assert([1].length, 'there is one')
    })
})
