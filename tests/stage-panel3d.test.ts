import { describe, expect, it } from 'vitest'
import {
    beside, boxOf as layoutBox, braceLabel, callout, circle, circumscribe, compileFilm, connector, curve3d, dynamic, fadeIn, film, flatOps, focusOn, frameToSvg, group, grow, halo, image, impact, layer, line, linear, linearGradient, morph, panel3d, parametricSurface,
    particles, radialGradient, rect, scene3d, seq, spotlight, surroundingBox, text, to, write, Value,
    type CompiledFilm, type FilmOptions, type LayerOp, type Node, type Panel3D, type PathOp, type Rgba, type Scene3D, type Scene3DOptions, type Stage, type TextNode, type Vec3,
} from '../src/stage'
import type { LinearGradient, RadialGradient } from '../src/stage/color'
import { pathBounds, polyPath, type Path } from '../src/stage/geometry'
import { encloses } from '../src/stage/enclose'
import { penShape } from '../src/stage/three/sight'

const FRONT: Scene3DOptions = { eye: [0, -10, 0], target: [0, 0, 0], lens: 1000, fog: 0 }

async function make(build: (view: Scene3D) => void, camera: Scene3DOptions = FRONT, play?: (s: Stage, view: Scene3D) => void, options: FilmOptions = {}): Promise<CompiledFilm> {
    return compileFilm(film({ width: 1000, height: 800, fps: 10, bloom: 0, background: '#000000', ...options }, (s) => {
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

    it('moves gradients, clips and the parts of a line with the plane, and scales a glow and dashes', async () => {
        const art = rect(200, 100, { fill: linearGradient([-100, 0], [100, 0], ['#ff0000', '#0000ff']), stroke: null })
        const [op] = marks(await make((view) => { view.add(panel3d(art, { at: [1, 0, 0] })) }))
        expect(op!.fill).toMatchObject({ type: 'linear', from: [500, 400], to: [700, 400] })
        const sun = circle(100, { fill: radialGradient([20, 0], 80, ['#ff0000', '#0000ff']), stroke: null })
        // Twice as far as the target, all of it is half the size.
        const half = { at: [1, 10, 0] as Vec3 }
        const { type, center, radius } = marks(await make((view) => { view.add(panel3d(sun, half)) }))[0]!.fill as RadialGradient
        expect([type, ...center.map(Math.round), Math.round(radius)]).toEqual(['radial', 560, 400, 40])
        const cut = group(rect(200, 100, { fill: '#ff0000', stroke: null }))
        cut.clipPath = rect(100, 60).get('path')
        const clip = pathBounds(marks(await make((view) => { view.add(panel3d(cut, half)) }))[0]!.clips![0]!)!
        expect([clip.x, clip.y, clip.width, clip.height].map(Math.round)).toEqual([525, 385, 50, 30])
        const trimmed = line([-100, 0], [100, 0], { stroke: '#fff', width: 8, glow: 10, dash: [20, 10] })
        trimmed.set('trimTo', 0.25)
        const [mark] = marks(await make((view) => { view.add(panel3d(group(rect(200, 100, { fill: null, stroke: null }), trimmed), half)) }))
        expect(mark).toMatchObject({ strokeWidth: 4, glow: 5, dash: [10, 5] })
        expect(pathBounds(mark!.strokePath)!.width).toBeCloseTo(25, 6)
        expect(pathBounds(mark!.path)!.width).toBeCloseTo(100, 6)
    })

    it('draws a line on a floor as a shape: its near end is wider, and its near dashes are longer', async () => {
        const road = (dash?: number[]) => group(rect(200, 800, { fill: null, stroke: null }), line([0, 400], [0, -400], { stroke: '#fff', width: 20, ...(dash ? { dash } : {}) }))
        const camera: Scene3DOptions = { ...FRONT, eye: [0, -10, 2] }
        const [whole] = marks(await make((view) => { view.add(panel3d(road(), { facing: [0, 0, 1] })) }, camera))
        expect(whole!.stroke).toBeNull()
        const p = whole!.path[0]!.p, ends = Array.from({ length: p.length / 6 }, (_, i) => [p[i * 6]!, p[i * 6 + 1]!] as const).sort((a, b) => a[1] - b[1])
        const wide = (list: readonly (readonly [number, number])[]) => Math.max(...list.map(([x]) => x)) - Math.min(...list.map(([x]) => x))
        // 4 units nearer and 4 units farther than the target, so 14 to 6.
        expect(wide(ends.slice(-6)) / wide(ends.slice(0, 6))).toBeGreaterThan(1.9)
        const [cut] = marks(await make((view) => { view.add(panel3d(road([80, 40]), { facing: [0, 0, 1] })) }, camera))
        const tall = cut!.path.map((ring) => pathBounds([ring])!).sort((a, b) => a.y - b.y).map((box) => box.height)
        expect(tall.length).toBe(7)
        expect(tall.at(-2)! / tall[1]!).toBeGreaterThan(2)
        const moved = road([80, 40])
        moved.children[1]!.set('dashOffset', 60)
        expect(marks(await make((view) => { view.add(panel3d(moved, { facing: [0, 0, 1] })) }, camera))[0]!.path).toHaveLength(8)
        const near = pathBounds([marks(await make((view) => { view.add(panel3d(moved.clone(), { facing: [0, 0, 1] })) }, camera))[0]!.path[0]!])!
        // The first dash has 20 of its 80 left.
        expect(near.height).toBeLessThan(tall.at(-1)! / 2)
        // A small panel that is turned has thin sides.
        const [, frame] = marks(await make((view) => { view.add(panel3d(rect(200, 100, { fill: '#f00', stroke: '#0f0', width: 40 }), { facing: [-1, -1, 0], width: 0.2 })) }))
        expect(pathBounds(frame!.path)!.width).toBeCloseTo(24 * Math.SQRT1_2, 0)
    })

    it('cuts at the camera what is partly behind it, and leaves out the rest', async () => {
        // The middle of a floor under the camera is not in front of it, and the floor fills the lower part of the frame.
        const floor = () => panel3d(group(rect(1200, 1200, { fill: '#ff0000', stroke: '#00ff00', width: 6 }), circle(500, { fill: '#0000ff', stroke: null })), { facing: [0, 0, 1], width: 24 })
        const under = marks(await make((view) => { view.add(floor()) }, { ...FRONT, eye: [0, 0, 1.6], target: [0, 10, 1.6] }))
        const [ground, , disc] = under
        expect(ground!.fill).toEqual([255, 0, 0, 1])
        for (const [x, y, inside] of [[500, 790, true], [10, 790, true], [990, 790, true], [500, 560, true], [500, 500, false], [10, 10, false]] as const) expect(encloses(ground!.path, x, y)).toBe(inside)
        // The disc is 10 units around the camera, so its far edge is at 400 + 1000 * 1.6 / 10.
        expect(pathBounds(disc!.path)!.y).toBeCloseTo(560, 0)
        expect(encloses(disc!.path, 500, 790)).toBe(true)
        // It stays round where it is cut and where it comes near: each place of its edge is 10 units from the camera.
        const edge = disc!.path[0]!.p
        let seen = 0
        for (let o = 0; o + 7 < edge.length; o += 6) for (const t of [0.25, 0.5, 0.75, 1]) {
            const u = 1 - t, [x, y] = [0, 1].map((k) => u ** 3 * edge[o + k]! + 3 * u * u * t * edge[o + 2 + k]! + 3 * u * t * t * edge[o + 4 + k]! + t ** 3 * edge[o + 6 + k]!) as [number, number]
            if (x < -2000 || x > 3000 || y > 1000) continue
            const far = 1600 / (y - 400)
            seen++
            expect(Math.abs(Math.hypot((x - 500) * far / 1000, far) - 10)).toBeLessThan(0.02)
        }
        expect(seen).toBeGreaterThan(10)
        // A wall at the side of the camera, and nothing of a wall behind it.
        const wall = marks(await make((view) => { view.add(panel3d(rect(800, 800, { fill: '#ff0000', stroke: null }), { at: [-1.2, -10, 0], facing: [1, 0, 0] })) }))
        expect(encloses(wall[0]!.path, 5, 400)).toBe(true)
        expect(encloses(wall[0]!.path, 250, 400)).toBe(false)
        expect(marks(await make((view) => { view.add(panel3d(sheet(), { at: [0, -12, 0] })) }))).toHaveLength(0)
        // No place is so far out that a painter cannot hold it.
        for (const op of [...under, ...wall]) for (const ring of op.path) for (const n of ring.p) expect(Math.abs(n)).toBeLessThan(20001)
    })

    it('keeps a gradient that goes under the camera, and the order of a floor that does', async () => {
        const ground = () => rect(800, 3200, { fill: linearGradient([0, 1600], [0, -1600], ['#000000', '#ffffff']), stroke: null })
        const colors = async (y: number) => marks(await make((view) => { view.add(panel3d(ground(), { facing: [0, 0, 1] })) }, { ...FRONT, eye: [0, y, 1.6], target: [0, 20, 1.6] }))[0]!.fill as LinearGradient
        const at = (fill: LinearGradient, y: number) => {
            const u = (y - fill.from[1]) / (fill.to[1] - fill.from[1]), i = fill.stops.findIndex(([s]) => s >= u), [a, low] = fill.stops[i - 1]!, [b, high] = fill.stops[i]!
            return low[0] + (high[0] - low[0]) * (u - a) / (b - a)
        }
        // At 400 + 1000 * 1.6 / 8 the camera sees the floor 8 units away.
        expect(at(await colors(-20), 600)).toBeCloseTo(255 * 4 / 32, 0)
        expect(at(await colors(0), 600)).toBeCloseTo(255 * 24 / 32, 0)
        const order = marks(await make((view) => {
            view.add(panel3d(rect(200, 200, { fill: '#00ff00', stroke: null }), { at: [0, 6, 1] }))
            view.add(panel3d(rect(1600, 1600, { fill: '#ff0000', stroke: null }), { facing: [0, 0, 1], bias: -4 }))
        }, { ...FRONT, eye: [0, 0, 1.6], target: [0, 20, 1.6] }))
        expect(order.map((op) => (op.fill as Rgba)[0])).toEqual([255, 0])
    })

    it('keeps the marks of one panel together, also where two panels are at one depth', async () => {
        const art = (a: string, b: string) => group(rect(200, 100, { fill: a, stroke: null }), rect(100, 50, { fill: b, stroke: null }))
        const found = marks(await make((view) => { view.add(panel3d(art('#ff0000', '#800000')), panel3d(art('#0000ff', '#000080'), { at: [0.2, 0, 0] })) }))
        expect(found.map((op) => op.fill)).toEqual([[255, 0, 0, 1], [128, 0, 0, 1], [0, 0, 255, 1], [0, 0, 128, 1]])
    })

    it('turns a page with no jump, and lays a card down as it fell', async () => {
        const art = () => group(rect(200, 100, { fill: '#222', stroke: null }), circle(5, { fill: '#fff', stroke: null }).at(80, -40))
        const spot = (compiled: CompiledFilm, time: number) => { const b = boxOf(marks(compiled, time)[1]!); return [b[0]! + b[2]! / 2, b[1]! + b[3]! / 2] as const }
        const largest = async (facing: (a: number) => Vec3) => {
            const a = new Value(0)
            const compiled = await make((view) => { view.add(panel3d(art(), { facing: () => facing(a.value) })) }, { ...FRONT, eye: [1, -8, 6] }, (s) => { s.play(a.to(1), { duration: 2, ease: linear }) })
            let most = 0
            for (let t = 0.01; t <= 2.4; t += 0.01) { const [x0, y0] = spot(compiled, t - 0.01), [x1, y1] = spot(compiled, t); most = Math.max(most, Math.hypot(x1 - x0, y1 - y0)) }
            // A frame is the same whichever frame was before it.
            expect(spot(compiled, 2.9)).toEqual(spot(compiled, 2.1))
            return most
        }
        expect(await largest((a) => [-Math.sin(a * Math.PI), 0, Math.cos(a * Math.PI)])).toBeLessThan(6)
        expect(await largest((a) => [-Math.cos(a * Math.PI / 2), 0, Math.sin(a * Math.PI / 2)])).toBeLessThan(6)
        expect(await largest((a) => [0, -Math.cos(a * Math.PI / 2), Math.sin(a * Math.PI / 2)])).toBeLessThan(6)
        // It falls to one side, stands up, and falls to the other side.
        const fall = new Value(0)
        const twice = await make((view) => { view.add(panel3d(art(), { facing: () => [fall.value < 0.25 ? -Math.cos(fall.value * 2 * Math.PI) : 0, fall.value > 0.25 ? -Math.cos(fall.value * 2 * Math.PI) : 0, 1 - Math.abs(Math.cos(fall.value * 2 * Math.PI))] })) }, { ...FRONT, eye: [1, -8, 6] }, (s) => {
            s.play(fall.to(0.25), { duration: 1, ease: linear })
            s.wait(1)
            s.play(fall.to(0.75), { duration: 1, ease: linear })
        })
        const [late, early] = [spot(twice, 3.5), spot(twice, 1.5)]
        expect(Math.hypot(late[0] - early[0], late[1] - early[1])).toBeGreaterThan(20)
        expect([spot(twice, 3.5), spot(twice, 1.5), spot(twice, 3.2)]).toEqual([late, early, late])
    })

    it('draws the caps and the corners of a pen', () => {
        const box = (path: Path) => { const b = pathBounds(path)!; return [b.x, b.y, b.width, b.height].map((n) => Math.round(n * 100) / 100) }
        const stroke = (cap: PathOp['cap']) => box(penShape(polyPath([[0, 0], [100, 0]]), { width: 20, cap, join: 'round' }, 1))
        expect(stroke('butt')).toEqual([0, -10, 100, 20])
        expect(stroke('square')).toEqual([-10, -10, 120, 20])
        expect(stroke('round')).toEqual([-10, -10, 120, 20])
        const corner = (join: PathOp['join'], x = 100) => encloses(penShape(polyPath([[0, 0], [100, 0], [x, 100]]), { width: 20, cap: 'butt', join }, 1), 108.5, -8.5)
        expect([corner('miter'), corner('round'), corner('bevel')]).toEqual([true, false, false])
        // As in an SVG, a corner that is too sharp for a miter has none.
        expect(corner('miter', 98)).toBe(true)
        expect(box(penShape(polyPath([[0, 0], [100, 0], [0, 10]]), { width: 20, cap: 'butt', join: 'miter' }, 1))[2]!).toBeLessThan(125)
    })

    it('turns a gradient with the panel, so that one color goes along the drawing', async () => {
        const seen = async (x: number, camera: Scene3DOptions) => marks(await make((view) => { view.add(panel3d(rect(400, 560, { fill: linearGradient([x, -280], [x, 280], ['#ff0000', '#0000ff']), stroke: null }), { facing: [-1, -1, 0], width: 1.2 })) }, camera))[0]!
        const round = ({ from, to }: LinearGradient) => [...from, ...to].map((n) => Math.round(n * 1000) / 1000)
        for (const camera of [{ phi: 1.1, theta: -1.57, perspective: false, fog: 0 }, { eye: [0, -7, 5], target: [0, 0, 0] }] as Scene3DOptions[]) {
            const op = await seen(0, camera), { from, to } = op.fill as LinearGradient, p = op.path[0]!.p
            const u = [0, 6, 12, 18].map((o) => ((p[o]! - from[0]) * (to[0] - from[0]) + (p[o + 1]! - from[1]) * (to[1] - from[1])) / ((to[0] - from[0]) ** 2 + (to[1] - from[1]) ** 2))
            u.forEach((value, i) => expect(Math.abs(value - (i < 2 ? 0 : 1))).toBeLessThan(camera.eye ? 0.06 : 1e-6))
            // It is the same wherever the line that names it is.
            expect(round((await seen(150, camera)).fill as LinearGradient)).toEqual(round(op.fill as LinearGradient))
        }
    })

    it('takes the light of the scene and the fog, and an up of its own', async () => {
        const white = () => rect(200, 100, { fill: '#ffffff', stroke: null })
        const gray = async (options: Parameters<typeof panel3d>[1], camera: Scene3DOptions) => ((marks(await make((view) => { view.add(panel3d(white(), options)) }, camera))[0]!.fill) as Rgba)[0]
        expect(await gray({ lit: true }, { ...FRONT, light: [0, 1, 0] })).toBeLessThan(await gray({ lit: true }, { ...FRONT, light: [0, -1, 0] }) - 60)
        expect(await gray({}, { ...FRONT, light: [0, 1, 0] })).toBe(255)
        // Fog is off with an eye, and a bias changes the order and not the fog.
        expect(await gray({ at: [0, 8, 0] }, { eye: [0, -10, 0], lens: 1000 })).toBe(255)
        const foggy = { ...FRONT, fog: 0.5, fogColor: '#000000' }
        expect(await gray({ at: [0, 4, 0] }, foggy)).toBeCloseTo(255 * (1 - 0.5 * 4 / 5), 6)
        expect(await gray({ at: [0, 4, 0], bias: -3 }, foggy)).toBeCloseTo(255 * (1 - 0.5 * 4 / 5), 6)
        const side = marks(await make((view) => { view.add(panel3d(sheet(), { up: [1, 0, 0] })) }))
        expect(boxOf(side[0]!)).toEqual([450, 300, 100, 200])
    })

    it('makes a layer, a blur and a matte on the plane, and is out of focus as a whole', async () => {
        const art = layer(circle(40, { fill: '#ff0000', stroke: null }), circle(40, { fill: '#0000ff', stroke: null }).at(30, 0)).opacity(0.5).blur(8)
        const cut = rect(200, 100, { fill: '#00ff00', stroke: null }).matte(circle(30, { fill: '#fff', stroke: null }).at(10, 0))
        const compiled = await make((view) => { view.add(panel3d(group(art, cut), { at: [0, 10, 0] })) })
        const [soft, wiped] = compiled.frame(0).ops as LayerOp[]
        expect(soft).toMatchObject({ kind: 'layer', alpha: 0.5, blur: 4 })
        expect(boxOf(soft!.ops[1] as PathOp)).toEqual([495, 380, 40, 40])
        expect(boxOf(wiped!.matte!.ops[0] as PathOp)).toEqual([490, 385, 30, 30])
        const [focus] = (await make((view) => { view.add(panel3d(sheet(), { at: [0, 10, 0] }).blur(12)) })).frame(0).ops as LayerOp[]
        expect(focus).toMatchObject({ kind: 'layer', blur: 6 })
        // It is in its place in the order of the scene.
        const order = (await make((view) => { view.add(panel3d(sheet(), { at: [0, -1, 0] }), panel3d(sheet()).blur(12)) })).frame(0).ops
        expect(order.map((op) => op.kind)).toEqual(['layer', 'path'])
        const before = (await make((view) => { view.opacity(0.5).add(panel3d(sheet(), { at: [0, -1, 0] }), panel3d(sheet(), { bias: 2 }).blur(12)) })).frame(0).ops
        expect(before.map((op) => op.kind)).toEqual(['path', 'layer'])
        expect([(before[0] as PathOp).fillAlpha, (before[1] as LayerOp).alpha]).toEqual([0.5, 0.5])
        expect(frameToSvg((await make((view) => { view.add(panel3d(group(art.clone(), cut.clone()))) })).frame(0))).toContain('feGaussianBlur')
    })

    it('is dim where a light of the film is not, as a node on the stage is', async () => {
        const art = () => { const a = circle(40, { fill: '#cc0000', stroke: null }).at(-80, 0), b = circle(40, { fill: '#0000cc', stroke: null }).at(80, 0); return { a, b, all: group(rect(400, 300, { fill: '#ffffff', stroke: null }), a, layer(b).opacity(0.5)) } }
        const colors = async (inPanel: boolean, light: (parts: ReturnType<typeof art> & { whole: Panel3D | null }, s: Stage) => void) => {
            const parts = art(), other = rect(50, 50, { fill: '#00cc00', stroke: null }).at(400, 300)
            const compiled = await compileFilm(film({ width: 1000, height: 800, fps: 10, bloom: 0, look: 'paper' }, (s) => {
                const whole = inPanel ? panel3d(parts.all) : null
                if (whole) s.add(scene3d(FRONT)).add(whole)
                else s.add(parts.all)
                s.add(other)
                s.wait(0.2)
                light({ ...parts, whole }, s)
                s.play(spotlight(other))
                s.wait(1)
            }))
            return [0.2, 1.1, compiled.duration - 0.1].map((time) => marks(compiled, time).map((op) => (op.fill as Rgba).map((n) => Math.round(n))))
        }
        const lit = (parts: ReturnType<typeof art>, s: Stage) => { s.play(spotlight(parts.b, { within: parts.all }), { duration: 1 }) }
        expect(await colors(true, lit)).toEqual(await colors(false, lit))
        const [, , late] = await colors(true, (parts, s) => { s.play(spotlight(parts.whole!)) })
        expect(late![0]).not.toEqual([255, 255, 255, 1])
    })

    it('has a box on the stage, and grows and turns in its plane', async () => {
        let panel!: Panel3D
        const add = (view: Scene3D) => { panel = panel3d(sheet(), { at: [1, 10, 2] }); view.add(panel) }
        await make(add)
        const box = panel.bounds()
        expect([layoutBox(panel), layoutBox(panel.parent!)].map((b) => [b.left, b.top, b.right, b.bottom].map((n) => Math.round(n) + 0))).toEqual([[0, -125, 100, -75], [0, -125, 100, -75]])
        const compiled = await make(add, FRONT, (s) => { s.play(grow(panel), { duration: 1, ease: linear }) })
        expect([box.x, box.y, box.width, box.height].map(Math.round)).toEqual([0, -125, 100, 50])
        expect(boxOf(marks(compiled, 0.5)[0]!)).toEqual([525, 287.5, 50, 25])
        expect(boxOf(marks(compiled, 1.5)[0]!)).toEqual([500, 275, 100, 50])
        const turned = await make((view) => { view.add(panel3d(sheet(), { at: [1, 0, 0] }).rotate(Math.PI / 2)) })
        expect(boxOf(marks(turned)[0]!)).toEqual([550, 300, 100, 200])
        await make((view) => { panel = panel3d(sheet(), { at: [1, 0, 0] }).rotate(Math.PI / 2); view.add(panel) })
        expect(Math.round(panel.bounds().height)).toBe(200)
        const around = await make((view) => { panel = panel3d(sheet(), { at: [1, 0, 0] }); view.add(panel) }, FRONT, (s) => { s.play(circumscribe(panel, { pad: 10, radius: 0 }), { duration: 1 }) })
        expect(boxOf(marks(around, 0.5).at(-1)!)).toEqual([490, 340, 220, 120])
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
        await expect(make((view) => { view.add(panel3d(sheet(), { at: [NaN, 0, 0] })) })).rejects.toThrow('panel3d: at is [NaN, 0, 0]. Give a place with three numbers')
        await expect(make((view) => { view.add(group(panel3d(sheet()))) })).rejects.toThrow('panel3d: the panel is not in a 3D scene')
        await expect(make(() => {}, FRONT, (s) => { s.add(panel3d(sheet())) })).rejects.toThrow('panel3d: the panel is not in a 3D scene')
    })

    it('stops for a picture, for light and particles, and for a verb that works on the stage', async () => {
        const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
        await expect(make((view) => { view.add(panel3d(group(sheet(), image(png, { width: 40 })))) })).rejects.toThrow('panel3d: the content has an image')
        await expect(make((view) => { view.add(panel3d(group(sheet(), halo({ radius: 30 }).at(-60, -30)))) })).rejects.toThrow('panel3d: the content has a light or particles (halo)')
        await expect(make((view) => { view.add(panel3d(group(sheet(), dynamic(() => particles('snow', { area: [80, 80] }))))) })).rejects.toThrow('panel3d: the content has a light or particles (snow)')
        for (const verb of [circumscribe, impact, (word: TextNode) => morph(word, rect(10, 10))]) {
            let word!: TextNode
            await expect(make((view) => { word = text('here', { size: 40 }); view.add(panel3d(group(sheet(), word))) }, FRONT, (s) => { s.play(verb(word)) })).rejects.toThrow('the node is in a panel3d')
        }
        let word!: TextNode
        await expect(make((view) => { word = text('here', { size: 40 }); view.add(panel3d(group(sheet(), word))) }, FRONT, (s) => { s.play(focusOn(s, word)) })).rejects.toThrow('focusOn: the node is in a panel3d')
    })

    it('stops for a thing on the stage that takes its place from a node of a panel, and not for one in the panel', async () => {
        const things: Record<string, (word: TextNode) => Node> = {
            connector: (word) => connector([0, 0], word), callout: (word) => callout(word, 'note'), braceLabel: (word) => braceLabel(word, 'x', { plain: true }), surroundingBox: (word) => surroundingBox(word, { follow: true }),
            beside: (word) => beside(text('note'), word, 'right'), moveTo: (word) => text('note').moveTo(word), nextTo: (word) => text('note').nextTo(word), alignTo: (word) => text('note').alignTo(word, 'left'),
        }
        for (const [name, thing] of Object.entries(things)) {
            const build = (onStage: boolean) => make((view) => { const word = text('here', { size: 40 }), drawing = group(sheet(), word); view.add(panel3d(drawing)); (onStage ? view.parent! : drawing).add(thing(word)) })
            await expect(build(true)).rejects.toThrow(`${name}: one of its two nodes is in a panel3d, and the other one is not in that panel`)
            expect(marks(await build(false)).length).toBeGreaterThan(5)
        }
        // A panel itself has a place on the stage, and so has a word whose drawing is not in a panel.
        await make((view) => { const panel = panel3d(sheet()); view.add(panel); view.parent!.add(text('note').moveTo(panel), surroundingBox(text('free'))) })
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
        expect(scene.unit.track.sample(1.0001) * scene.distance.track.sample(1.0001)).toBeCloseTo(810, 1)
        expect(scene.theta.track.sample(1.0001)).toBeCloseTo(0.4, 2)
        const eye = (t: number) => scene.theta.track.sample(t) + 0.3
        expect(Math.tan(eye(2.5))).toBeCloseTo(-1, 2)
        // A spin that is on ends where the camera starts to fly.
        const open = await make((view) => { scene = view; view.add(panel3d(circle(10, { fill: '#fff', stroke: null }), { at: [4, 2, 3], facing: [-1, -1, 0] })) }, { eye: [0, -10, 3], target: [0, 0, 3], lens: 1000, fog: 0 }, (s, view) => {
            view.spin(0.3)
            s.wait(1)
            s.play(view.fly({ eye: [5, -5, 3], target: [5, 5, 3] }), { duration: 1 })
        })
        expect(boxOf(marks(open, 2.9)[0]!)).toEqual(boxOf(marks(open, 2.1)[0]!))
    })

    it('keeps its heading straight over the target, and starts from there with no jump', async () => {
        let scene!: Scene3D
        const heading = (time: number) => scene.theta.track.sample(time)
        await make((view) => { scene = view; dot(view) }, { eye: [-6, -6, 2], target: [0, 0, 0] }, (s, view) => {
            s.play(view.fly({ eye: [0, 0, 9] }), { duration: 1, ease: linear })
            s.wait(1)
            s.play(view.fly({ eye: [5, 5, 3] }), { duration: 1, ease: linear })
        })
        for (const time of [0, 0.5, 0.99, 1, 1.5, 2]) expect(heading(time)).toBeCloseTo(-Math.PI * 3 / 4, 6)
        let last = heading(2)
        for (let time = 2; time <= 3; time += 0.01) { expect(Math.abs(heading(time) - last)).toBeLessThan(0.1); last = heading(time) }
        expect(Math.tan(heading(3))).toBeCloseTo(1, 6)
        await make((view) => { scene = view; dot(view) }, { eye: [-6, -6, 2], target: [0, 0, 0] }, (s, view) => { s.play(view.fly({ eye: (u) => [-6 * Math.max(0, 1 - 2 * u), -6 * Math.max(0, 1 - 2 * u), 2 + u] }), { duration: 1, ease: linear }) })
        for (const time of [0.3, 0.5, 0.75, 1, 1.5]) expect(heading(time)).toBeCloseTo(-Math.PI * 3 / 4, 6)
        await make((view) => { scene = view; dot(view) }, { eye: [0, -5, 5], target: [0, 0, 0] }, (s, view) => { s.play(view.fly({ eye: [0, 5, 5] }), { duration: 1, ease: linear }) })
        for (const time of [0.499, 0.5, 0.501]) expect(Math.abs(Math.abs(heading(time)) - Math.PI / 2)).toBeLessThan(1e-9)
        expect(scene3d({ eye: [0, 0, 9] }).theta.value).toBe(-Math.PI / 2)
    })

    it('follows an eye, a target and a lens that are functions of the time, and flies on from there', async () => {
        const compiled = await make(dot, { eye: (time) => [0, -10 + 5 * Math.min(1, time), 0], target: () => [0, 0, 0], lens: (time) => 1000 + 500 * Math.min(1, time), fog: 0 }, (s, view) => {
            s.play(seq(fadeIn(rect(1, 1).at(900, 0), { duration: 1 }), view.fly({ eye: [0, -20, 0] }, { duration: 1, ease: linear })))
        })
        for (const [time, wanted] of [[0, 20], [0.5, 1250 / 7.5 * 0.2], [1, 60], [1.5, 1500 / 12.5 * 0.2], [2.5, 15]] as const) expect(size(compiled, time)).toBeCloseTo(wanted, 1)
        // Straight over the target it keeps the heading that it came with.
        const top = await make((view) => { view.add(panel3d(group(rect(200, 100, { fill: '#222', stroke: null }), circle(5, { fill: '#fff', stroke: null }).at(80, 0)), { facing: [0, 0, 1] })) }, { eye: (time) => [4 * Math.max(0, 1 - time), 0, 8], lens: 1000, fog: 0 }, (s) => { s.wait(2) })
        const place = (time: number) => { const b = boxOf(marks(top, time)[1]!); return [b[0]! + b[2]! / 2, b[1]! + b[3]! / 2] as const }
        for (const time of [2.5, 1.2, 1]) expect(Math.hypot(place(time)[0] - place(0.999)[0], place(time)[1] - place(0.999)[1])).toBeLessThan(1)
    })

    it('keeps its lens when it orbits nearer, and through an ease that goes past its end', async () => {
        let scene!: Scene3D
        const lens = (time: number) => scene.unit.track.sample(time) * scene.distance.track.sample(time)
        await make((view) => { scene = view; dot(view) }, FRONT, (s, view) => { s.play(view.orbit({ distance: 4 }), { duration: 1, ease: linear }) })
        for (const time of [0, 0.3, 0.8, 2]) expect(lens(time)).toBeCloseTo(1000, 6)
        await make((view) => { scene = view; dot(view) }, { phi: 1.2, distance: 10, unit: 100 }, (s, view) => { s.play(view.orbit({ distance: 4 }), { duration: 1, ease: linear }) })
        expect(lens(2)).toBeCloseTo(400, 6)
        await make((view) => { scene = view; dot(view) }, FRONT, (s, view) => { s.play(view.fly({ lens: 50 }), { duration: 1, ease: (t) => (t < 1 ? t * 1.5 : 1) }) })
        expect(Math.min(...[0.5, 0.7, 0.9].map(lens))).toBeGreaterThan(0)
        expect(lens(1.5)).toBeCloseTo(50, 6)
    })

    it('measures fog from the eye, so a camera that only turns does not change it', async () => {
        const wall = (view: Scene3D) => { view.add(panel3d(rect(200, 100, { fill: '#ffffff', stroke: null }), { at: [0, 8, 0] })) }
        const fog = { eye: [0, -10, 0] as Vec3, target: [0, -5, 0] as Vec3, lens: 1000, fog: 0.1, fogColor: '#000000' }
        const compiled = await make(wall, fog, (s, view) => { s.play(view.fly({ target: [0, 6, 0] }), { duration: 1 }) })
        const gray = (time: number) => (marks(compiled, time)[0]!.fill as Rgba)[0]
        expect(gray(0)).toBeCloseTo(255 * (1 - 0.1 * 13 / 3), 6)
        expect(gray(0.5)).toBeCloseTo(gray(0), 6)
        expect(gray(1.5)).toBeCloseTo(gray(0), 6)
    })

    it('says what to give', async () => {
        expect(() => scene3d({ eye: [0, 0, 0] })).toThrow('the eye and the target are at one place')
        expect(() => scene3d({ eye: [1, 0, 0], phi: 1 })).toThrow('phi and eye set the same camera')
        expect(() => scene3d({ target: [1, 0, 0] })).toThrow('target and lens need eye')
        expect(() => scene3d({ eye: [1, 0, 0], perspective: false })).toThrow('Remove perspective: false')
        expect(() => scene3d({ perspective: false }).fly({ eye: [1, 0, 0] })).toThrow('Use orbit')
        expect(() => scene3d({ eye: [1, 0, 0], lens: 0 })).toThrow('lens is 0')
        expect(() => scene3d({ eye: [0, NaN, 0] })).toThrow('scene3d: eye is [0, NaN, 0]. Give a place with three numbers')
        expect(() => scene3d({ eye: [1, 2] as never })).toThrow('scene3d: eye is [1, 2]')
        expect(() => scene3d({ eye: [1, 0, 0] }).fly({ target: [0, 0] as never })).toThrow('fly: target is [0, 0]')
        expect(() => scene3d({ eye: [1, 0, 0] }).fly({ lens: -1 })).toThrow('fly: lens is -1')
        expect(() => scene3d({ eye: [1, 0, 0] }).fly({})).toThrow('fly: there is nothing to fly to')
        expect(() => scene3d({ eye: [1, 0, 0] }).fly({ eye: undefined })).toThrow('fly: there is nothing to fly to')
        expect(() => scene3d({ eye: [1, 0, 0] }).fly({ eye: [2, 0, 0], duration: 2 } as never)).toThrow('fly: duration is not a part of a camera')
        await expect(make(() => {}, { eye: () => [NaN, 0, 0] })).rejects.toThrow('scene3d: eye is [NaN, 0, 0]')
    })
})
