import { describe, expect, it } from 'vitest'
import {
    circle, compileFilm, film, flatOps, group, linear, linearGradient, panel3d, parametricSurface, curve3d, rect, scene3d, text, to, write,
    type CompiledFilm, type PathOp, type Scene3D, type Scene3DOptions, type Stage, type TextNode, type Vec3,
} from '../src/stage'
import { pathBounds } from '../src/stage/geometry'

const FRONT: Scene3DOptions = { eye: [0, -10, 0], target: [0, 0, 0], lens: 1000, fog: 0 }

async function make(build: (view: Scene3D) => void, camera: Scene3DOptions = FRONT, play?: (s: Stage, view: Scene3D) => void): Promise<CompiledFilm> {
    return compileFilm(film({ width: 1000, height: 800, fps: 10, bloom: 0, background: '#000000' }, (s) => {
        const view = s.add(scene3d(camera)) as Scene3D
        build(view)
        play?.(s, view)
        s.wait(1)
    }))
}
const marks = (compiled: CompiledFilm, time = 0) => flatOps(compiled.frame(time).ops).filter((op): op is PathOp => op.kind === 'path')
const boxOf = (op: PathOp) => { const b = pathBounds(op.path)!; return [b.x, b.y, b.width, b.height].map((value) => Math.round(value * 10) / 10) }
const sheet = () => rect(200, 100, { fill: '#ff0000', stroke: '#00ff00', width: 4 })

describe('panel3d', () => {
    it('puts a drawing on a wall in front of the camera at its size, and smaller when it is far', async () => {
        // 100 pixels are 1 unit, and at 10 units a lens of 1000 shows 100 pixels for a unit.
        const [near] = marks(await make((view) => { view.add(panel3d(sheet())) }))
        expect(boxOf(near!)).toEqual([400, 350, 200, 100])
        expect(near!.strokeWidth).toBeCloseTo(4, 6)
        const [far] = marks(await make((view) => { view.add(panel3d(sheet(), { at: [0, 10, 0], width: 4 })) }))
        expect(boxOf(far!)).toEqual([400, 350, 200, 100])
        const [high] = marks(await make((view) => { view.add(panel3d(sheet(), { at: [1, 0, 2] })) }))
        expect(boxOf(high!)).toEqual([500, 150, 200, 100])
    })

    it('draws in perspective: the near side is larger, and straight lines stay straight', async () => {
        const [op] = marks(await make((view) => { view.add(panel3d(sheet(), { facing: [-1, -1, 0] })) }))
        const p = op!.path[0]!.p, xs = Array.from(p).filter((_, i) => i % 2 === 0), ys = Array.from(p).filter((_, i) => i % 2 === 1)
        const left = Math.min(...xs), right = Math.max(...xs)
        const tall = (x: number) => { const at = ys.filter((_, i) => Math.abs(xs[i]! - x) < 0.01); return Math.max(...at) - Math.min(...at) }
        // The panel looks to the left of the camera, so its right side is the near one.
        expect(tall(right)).toBeGreaterThan(tall(left) + 5)
        // Each piece of an edge has its two handles on the line between its ends.
        for (let o = 0; o + 7 < p.length; o += 6) {
            const [x0, y0, x3, y3] = [p[o]!, p[o + 1]!, p[o + 6]!, p[o + 7]!]
            for (const k of [2, 4]) expect(Math.abs((x3 - x0) * (p[o + k + 1]! - y0) - (y3 - y0) * (p[o + k]! - x0))).toBeLessThan(1e-6)
        }
    })

    it('lies on a floor with its top away from the camera', async () => {
        const found = marks(await make((view) => { view.add(panel3d(group(rect(200, 100, { fill: '#f00', stroke: null }), circle(5, { fill: '#00f', stroke: null }).at(0, -40)), { facing: [0, 0, 1] })) }, { eye: [0, -10, 5], target: [0, 0, 0] }))
        expect(boxOf(found[1]!)[1]! + boxOf(found[1]!)[3]! / 2).toBeLessThan(400)
    })

    it('shows the content from behind, the other side, or nothing', async () => {
        const art = () => group(sheet(), circle(5, { fill: '#0000ff', stroke: null }).at(80, 0))
        const spot = (compiled: CompiledFilm) => { const b = boxOf(marks(compiled)[1]!); return b[0]! + b[2]! / 2 }
        expect(spot(await make((view) => { view.add(panel3d(art())) }))).toBeCloseTo(580, 0)
        expect(spot(await make((view) => { view.add(panel3d(art(), { facing: [0, 1, 0] })) }))).toBeCloseTo(420, 0)
        expect(spot(await make((view) => { view.add(panel3d(sheet(), { facing: [0, 1, 0], back: art() })) }))).toBeCloseTo(580, 0)
        expect(marks(await make((view) => { view.add(panel3d(art(), { facing: [0, 1, 0], cull: true })) }))).toHaveLength(0)
    })

    it('keeps the timeline of its content, its own opacity, and its place while the content changes', async () => {
        const dot = circle(20, { fill: '#fff', stroke: null }).at(0, 0)
        let word!: TextNode
        const compiled = await make((view) => { word = text('write me', { size: 60 }); view.add(panel3d(group(rect(400, 200, { fill: '#222', stroke: null }), word, dot)).opacity(0.5)) }, FRONT, (s) => {
            s.play(write(word), to(dot, (n) => n.at(150, 0)), { duration: 1 })
        })
        const last = (time: number) => marks(compiled, time).at(-1)!
        expect(boxOf(last(0))[0]).toBeCloseTo(480, 0)
        expect(boxOf(last(1.5))[0]).toBeCloseTo(630, 0)
        expect(boxOf(marks(compiled, 0)[0]!)).toEqual(boxOf(marks(compiled, 1.5)[0]!))
        expect(marks(compiled, 1.5)[0]!.fillAlpha).toBeCloseTo(0.5, 6)
        // The content is drawn one time, by the panel.
        expect(marks(compiled, 1.5)).toHaveLength(2 + word.chars.length)
    })

    it('sorts with the other things of the scene, so a ring passes in front of it and behind it', async () => {
        const compiled = await make((view) => {
            view.add(panel3d(rect(200, 200, { fill: '#ff0000', stroke: null })))
            view.add(curve3d((u) => [1.6 * Math.cos(u), 1.6 * Math.sin(u), 0], 0, Math.PI * 2, { color: '#00ff00', width: 6 }))
        }, { eye: [0, -10, 2], target: [0, 0, 0] })
        const found = marks(compiled), panel = found.findIndex((op) => JSON.stringify(op.fill).startsWith('[255,0,0'))
        expect(found.slice(0, panel).some((op) => op.stroke)).toBe(true)
        expect(found.slice(panel + 1).some((op) => op.stroke)).toBe(true)
        const behind = await make((view) => {
            view.add(parametricSurface((u, v) => [u, 2, v], [-1, 1], [-1, 1], { resolution: 2, color: '#00ff00' }))
            view.add(panel3d(sheet(), { bias: -5 }))
        })
        expect(JSON.stringify(marks(behind)[0]!.fill)).toBe('[255,0,0,1]')
    })

    it('moves gradients with the plane, and leaves out a panel that is behind the camera', async () => {
        const art = rect(200, 100, { fill: linearGradient([-100, 0], [100, 0], ['#ff0000', '#0000ff']), stroke: null })
        const [op] = marks(await make((view) => { view.add(panel3d(art, { at: [1, 0, 0] })) }))
        expect(op!.fill).toMatchObject({ type: 'linear', from: [500, 400], to: [700, 400] })
        expect(marks(await make((view) => { view.add(panel3d(sheet(), { at: [0, -12, 0] })) }))).toHaveLength(0)
    })

    it('has a copy with sides of its own', async () => {
        const panel = panel3d(group(sheet()), { back: group(sheet()) }), copy = panel.clone()
        expect(copy.content).not.toBe(panel.content)
        expect(copy.content.parent).toBe(copy)
        expect(copy.backContent).not.toBe(panel.backContent)
        expect(marks(await make((view) => { view.add(copy) }))).toHaveLength(1)
    })

    it('says what to give', async () => {
        expect(() => panel3d(group())).toThrow('panel3d: the content has no size')
        expect(() => panel3d('x' as never)).toThrow('panel3d')
        expect(() => panel3d(sheet(), { width: 0 })).toThrow('panel3d: width is 0')
        await expect(make((view) => { view.add(panel3d(sheet(), { facing: [0, 0, 0] })) })).rejects.toThrow('panel3d: facing is [0,0,0]')
        await expect(make((view) => { view.add(panel3d(sheet(), { facing: [0, 0, 1], up: [0, 0, 1] })) })).rejects.toThrow('Give another one, such as [0, 1, 0]')
    })
})

describe('the film camera of a 3D scene', () => {
    const dot = (view: Scene3D) => { view.add(panel3d(circle(10, { fill: '#fff', stroke: null }), { facing: [0, -1, 0] })) }
    const size = (compiled: CompiledFilm, time: number) => boxOf(marks(compiled, time)[0]!)[2]!

    it('keeps the length of its lens while it flies on a straight line', async () => {
        const compiled = await make(dot, FRONT, (s, view) => { s.play(view.fly({ eye: [0, -5, 0] }), { duration: 2, ease: linear }) })
        expect(size(compiled, 0)).toBeCloseTo(20, 1)
        expect(size(compiled, 1)).toBeCloseTo(1000 / 7.5 * 0.2, 1)
        expect(size(compiled, 2.5)).toBeCloseTo(40, 1)
        const zoomed = await make(dot, FRONT, (s, view) => { s.play(view.fly({ lens: 2000 }), { duration: 1 }) })
        expect(size(zoomed, 1.5)).toBeCloseTo(40, 1)
    })

    it('looks at its target, goes on a curved way, and does not jump by a full turn', async () => {
        let scene!: Scene3D
        const at = (time: number) => { const t = scene.theta.track.sample(time), p = scene.phi.track.sample(time), d = scene.distance.track.sample(time); return [d * Math.sin(p) * Math.cos(t), d * Math.sin(p) * Math.sin(t), d * Math.cos(p)] as Vec3 }
        const compiled = await make((view) => { scene = view; dot(view) }, { eye: [-8, 0, 2], target: [0, 0, 0] }, (s, view) => {
            s.play(view.fly({ eye: (u) => [-8 * Math.cos(u * Math.PI * 1.5), -8 * Math.sin(u * Math.PI * 1.5), 2 + u] }), { duration: 3, ease: linear })
            s.play(view.orbit({ theta: scene.theta.value + 1 }), { duration: 1 })
        })
        expect(at(1)[0]).toBeCloseTo(0, 3)
        expect(at(1)[1]).toBeCloseTo(-8, 3)
        expect(at(1)[2]).toBeCloseTo(2 + 1 / 3, 3)
        let last = scene.theta.track.sample(0)
        for (let t = 0; t <= 4; t += 0.02) { const next = scene.theta.track.sample(t); expect(Math.abs(next - last)).toBeLessThan(0.2); last = next }
        for (const time of [0, 0.7, 1.9, 3]) { const b = boxOf(marks(compiled, time)[0]!); expect(b[0]! + b[2]! / 2).toBeCloseTo(500, 0); expect(b[1]! + b[3]! / 2).toBeCloseTo(400, 0) }
    })

    it('starts from a scene that orbits or spins, with no jump', async () => {
        let scene!: Scene3D
        await make((view) => { scene = view; dot(view) }, { phi: 1.2, theta: 0.4, distance: 9, unit: 90 }, (s, view) => {
            view.spin(0.3)
            s.wait(1)
            view.stopSpin()
            s.play(view.fly({ eye: [5, -5, 3] }), { duration: 1 })
        })
        const [a, b] = [scene.stagePoint, scene.unit.track.sample(1.0001) * scene.distance.track.sample(1.0001)] as const
        expect(a).toBeTypeOf('function')
        expect(b).toBeCloseTo(810, 1)
        expect(scene.theta.track.sample(1.0001)).toBeCloseTo(0.4, 2)
        const eye = (t: number) => scene.theta.track.sample(t) + 0.3
        expect(Math.tan(eye(2.5))).toBeCloseTo(-1, 2)
    })

    it('says what to give', async () => {
        expect(() => scene3d({ eye: [0, 0, 0] })).toThrow('the eye and the target are at one place')
        expect(() => scene3d({ eye: [1, 0, 0], phi: 1 })).toThrow('phi and eye set the same camera')
        expect(() => scene3d({ target: [1, 0, 0] })).toThrow('target and lens need eye')
        expect(() => scene3d({ eye: [1, 0, 0], perspective: false })).toThrow('Remove perspective: false')
        expect(() => scene3d({ perspective: false }).fly({ eye: [1, 0, 0] })).toThrow('Use orbit')
        expect(() => scene3d({ eye: [1, 0, 0], lens: 0 })).toThrow('lens is 0')
    })
})
