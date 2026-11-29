import { describe, expect, it } from 'vitest'
import { clock } from '../src/stage/track'
import { compileFilm, film, floor3d, instances3d, mesh3d, part3d, pose3d, rig3d, solid3d, studio3d, Value, type Frame, type ImageOp, type Part3D, type Solid3DOptions, type Stage, type Vec3 } from '../src/stage'
import { motionOf } from '../src/stage/three/solid-blur'
import { drawSolids } from '../src/stage/three/solid-picture'

const { ball, box, lathe, merge, paint: paintMesh, sheet } = mesh3d

const DARK: Solid3DOptions = { eye: [0, -10, 0], target: [0, 0, 0], lens: 1000, detail: 1, corners: 0, sun: null, sky: { strength: 0 } }
const draw = (parts: Part3D[], options: Solid3DOptions = DARK, time = 0) => {
    const picture = drawSolids(parts, options, 400, 300, time)
    return (x: number, y: number): number[] => {
        if (!picture) return [0, 0, 0, 0]
        const px = Math.floor(x - picture.x), py = Math.floor(y - picture.y), { width, height, data } = picture.pixels
        return px < 0 || py < 0 || px >= width || py >= height ? [0, 0, 0, 0] : [...data.subarray((py * width + px) * 4, (py * width + px) * 4 + 4)]
    }
}
const chalk = (color: string, more: object = {}) => ({ color, rough: 1, ...more })
/** A wall of 4 by 3 units that looks to the eye, at 100 pixels for each unit. */
const wall = (more: object = {}, y = 0) => part3d(sheet((u, v): Vec3 => [u * 4 - 2, y, v * 3 - 1.5], 4, 4), chalk('#ffffff', more))
const lit = (at: Vec3, more: object = {}): Solid3DOptions => ({ ...DARK, lights: [{ at, reach: 3, color: '#ffffff', bounce: 0, ...more }] })
/** All of the frame. A picture can be a part of it. */
const pixels = (parts: Part3D[], options: Solid3DOptions = DARK, time = 0) => {
    const picture = drawSolids(parts, options, 400, 300, time)!, out = new Uint8ClampedArray(400 * 300 * 4), { width, height, data } = picture.pixels
    for (let y = 0; y < height; y++) out.set(data.subarray(y * width * 4, (y + 1) * width * 4), ((y + picture.y + 150) * 400 + picture.x + 200) * 4)
    return out
}
/** How far two pictures are from each other: the mean of the difference of a byte. */
const apart = (a: Uint8ClampedArray, b: Uint8ClampedArray) => a.reduce((sum, value, k) => sum + Math.abs(value - b[k]!), 0) / a.length

describe('lamps', () => {
    it('light what is near them, less with the distance, and nothing past their reach', () => {
        const at = draw([wall()], lit([-1, -0.5, 0]))
        const levels = [-100, -50, 0, 60, 120].map((x) => at(x, 0)[0]!)
        levels.slice(1).forEach((level, k) => expect(level).toBeLessThan(levels[k]!))
        expect(at(-100, 0)[0]).toBeGreaterThan(230)
        expect(draw([wall()], lit([-1, -0.5, 0], { reach: 1 }))(80, 0)[0]).toBe(0)
        // It goes out softly before that.
        const ends = draw([wall()], lit([0, -0.5, 0], { reach: 1 }))(80, 0)[0]!, goes = draw([wall()], lit([0, -0.5, 0], { reach: 2 }))(80, 0)[0]!
        expect(goes).toBeGreaterThan(80)
        expect(ends).toBeLessThan(goes * 0.2)
        // A surface at a third of the reach, that looks to the lamp, has its own color.
        const own = draw([part3d(sheet((u, v): Vec3 => [u - 0.5, 0, v - 0.5], 2, 2), chalk('#808080'))], { ...lit([0, -1, 0]) })(0, 0)
        expect(Math.abs(own[0]! - 128)).toBeLessThan(16)
        // The back of a thing is in the dark, but for what comes back from around.
        const behind = (bounce: number) => draw([part3d(ball(0.5), chalk('#ffffff'))], lit([0, 1.2, 0], { bounce, size: 0.01 }))(0, 0)[0]!
        expect(behind(0)).toBeLessThan(3)
        expect(behind(0.5)).toBeGreaterThan(behind(0) + 30)
    })

    it('have a color and move with the time, each of them and all of them', () => {
        const red = draw([wall()], lit([0, -1, 0], { color: '#ff0000', reach: 2 }))(0, 0)
        expect(red[0]! - red[1]!).toBeGreaterThan(60)
        const lights: Solid3DOptions['lights'] = [(t) => ({ at: [t - 1, -0.4, 0], reach: 1.5, color: '#ffffff', bounce: 0 })]
        for (const option of [lights, () => [{ at: [clock.now - 1, -0.4, 0] as Vec3, reach: 1.5, color: '#ffffff', bounce: 0 }]]) {
            const level = (time: number) => {
                const { now } = clock
                clock.now = time
                try { return draw([wall()], { ...DARK, lights: option }, time) } finally { clock.now = now }
            }
            expect(level(0)(-100, 0)[0]).toBeGreaterThan(level(0)(100, 0)[0]! + 60)
            expect(level(2)(100, 0)[0]).toBeGreaterThan(level(2)(-100, 0)[0]! + 60)
        }
    })

    it('stay in a box, and in the cone of a lamp with a shade', () => {
        // Two rooms with a thin wall between them, and a lamp in the left one.
        const free = draw([wall()], lit([-0.5, -0.5, 0])), kept = draw([wall()], lit([-0.5, -0.5, 0], { within: [[-2, -2, -2], [0, 2, 2]] }))
        expect(free(40, 0)[0]).toBeGreaterThan(80)
        expect(kept(40, 0)[0]).toBe(0)
        expect(kept(-40, 0)[0]).toBe(free(-40, 0)[0])
        const cone = draw([wall()], lit([0, -1, 0], { aim: [0, 0, 0], cone: 0.6, reach: 4 }))
        expect(cone(0, 0)[0]).toBeGreaterThan(150)
        // The cone is 0.3 to each side, so it ends at 31 pixels.
        expect(cone(45, 0)[0]).toBe(0)
        expect(draw([wall()], lit([0, -1, 0], { reach: 4 }))(45, 0)[0]).toBeGreaterThan(100)
    })

    it('throw one soft shadow, sharp next to the thing and soft far from it, and none of what glows', () => {
        const screen = (y: number, more: object = {}) => part3d(box(0.4, 0.02, 0.4), chalk('#ffffff', more), pose3d({ at: [0.5, y, 0] }))
        const shadow = { shadow: true, reach: 6, strength: 1, size: 0.03 }
        const dark = draw([wall(), screen(-1)], lit([0.5, -2, 0], shadow))
        // The eye sees the shadow beside the screen: it is two times as wide, 0.8 units.
        expect(dark(50 + 33, 0)[0]).toBeLessThan(20)
        expect(draw([wall(), screen(-1)], lit([0.5, -2, 0], { ...shadow, shadow: false }))(83, 0)[0]).toBeGreaterThan(80)
        expect(draw([wall(), screen(-1, { glow: 1 })], lit([0.5, -2, 0], shadow))(83, 0)[0]).toBeGreaterThan(80)
        expect(draw([wall(), screen(-1, { shadow: false })], lit([0.5, -2, 0], shadow))(83, 0)[0]).toBeGreaterThan(80)
        // How many pixels the edge of the shadow has that are not all light or all dark.
        const edge = (y: number, size: number) => {
            const at = draw([wall(), screen(y)], lit([-0.6, -2, 0.0], { ...shadow, size })), row = Array.from({ length: 150 }, (_, i) => at(50 + i, 10)[0]!)
            const most = Math.max(...row.slice(-30))
            return row.filter((level) => level > most * 0.35 && level < most * 0.9).length
        }
        expect(edge(-0.8, 0.3)).toBeGreaterThan(edge(-0.15, 0.3) + 6)
        expect(edge(-0.8, 0.3)).toBeGreaterThan(edge(-0.8, 0.02) + 6)
        // A thing in all the light has no shadow of its own.
        const alone = pixels([wall()], lit([0.3, -1, 0.2], shadow)), none = pixels([wall()], lit([0.3, -1, 0.2], { ...shadow, shadow: false }))
        expect(apart(alone, none)).toBeLessThan(0.2)
    })

    it('have no light where the six maps of their shadow meet', () => {
        // A wall behind a box that is around the lamp. At 45 degrees two maps meet, and a look from one goes off it.
        const around = part3d(box(0.5, 0.5, 0.5), chalk('#ffffff'), pose3d({ at: [0, -0.6, 0] })), dark = pixels([wall(), around], lit([0, -0.6, 0], { shadow: true, reach: 5, strength: 8, size: 0.2, bounce: 0.05 })), level = (x: number, y: number) => dark[((y + 150) * 400 + x + 200) * 4]!
        for (const [right, down] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) for (let d = 45; d < 130; d += 5) expect(Math.abs(level(right * d, down * d) - level(right * d, down * (d - 12)))).toBeLessThan(14)
    })

    it('shine through a cloth from behind, and show in a polished thing as large as they are', () => {
        const cloth = (through: number) => draw([wall({ through })], lit([0, 1, 0], { bounce: 0 }))(0, 0)[0]!
        expect(cloth(0)).toBeLessThan(3)
        expect(cloth(0.6)).toBeGreaterThan(100)
        // The bright spot of a small lamp and of a large one, on a black ball.
        const spot = (size: number) => {
            const at = draw([part3d(ball(1), { color: '#000000', rough: 0.15 })], lit([0, -4, 2], { reach: 12, size, strength: 3 }))
            let count = 0
            for (let y = -90; y < 0; y++) for (let x = -40; x < 40; x++) if (at(x, y)[0]! > 60) count++
            return count
        }
        expect(spot(0.8)).toBeGreaterThan(spot(0.05) * 1.7)
    })

    it('say what is wrong', () => {
        const make = (lights: unknown) => () => drawSolids([wall()], { ...DARK, lights: lights as never }, 100, 100, 0)
        expect(make({ at: [0, 0, 0], reach: 3 })).toThrow('solid3d: lights is')
        expect(make([null])).toThrow('solid3d: lights[0] is null. Give a lamp, such as')
        expect(make([{ reach: 3 }])).toThrow('solid3d: lights[0].at is undefined. Give the place of the lamp')
        expect(make([{ at: [0, 0, 0] }])).toThrow('lights[0].reach is undefined. Give how far its light goes')
        expect(make([{ at: [0, 0, 0], reach: 3, strength: -1 }])).toThrow('strength is -1')
        expect(make([{ at: [0, 0, 0], reach: 3, size: 0 }])).toThrow('size is 0')
        expect(make([{ at: [0, 0, 0], reach: 3, within: [0, 1] }])).toThrow('within is')
        expect(make([{ at: [0, 0, 0], reach: 3, aim: 1 }])).toThrow('aim is 1')
        expect(make([{ at: [0, 0, 0], reach: 3, cone: 9 }])).toThrow('cone is 9')
        expect(make([{ at: [0, 0, 0], reach: 3, bounce: 2 }])).toThrow('bounce is 2')
        expect(make([{ at: [0, 0, 0], reach: 3, cone: 0.5 }])).toThrow('lights[0].cone is 0.5, but the lamp has no aim')
        expect(make([{ at: [0, 0, 0], reach: 3, strenght: 2 }])).toThrow("solid3d: lights[0]: there is no option 'strenght'. Did you mean 'strength'?")
        expect(() => solid3d({ ...DARK, light: [] } as never)).toThrow("solid3d: there is no option 'light'. Did you mean 'lights'?")
        expect(() => mesh3d.tube([[0, 0, 0], [0, 0, 1]], undefined as never)).toThrow('mesh3d.tube: give a radius')
        expect(() => pixels([wall({ texture: () => undefined })])).toThrow('part3d: the texture gives undefined at')
        expect(make([{ at: [0, 0, 0], reach: 3, shadow: true }, { at: [1, 0, 0], reach: 3, shadow: true }])).toThrow('lights[1] is the second lamp with a shadow')
    })

    it('give a bright edge from behind', () => {
        const edge = (rim: Solid3DOptions['rim']) => { const at = draw([part3d(ball(1), { color: '#202020', rough: 0.4 })], { ...DARK, rim }); return Math.max(...Array.from({ length: 14 }, (_, k) => at(0, -99 + k)[0]!)) }
        expect(edge(true)).toBeGreaterThan(edge(null) + 40)
        expect(edge({ strength: 4 })).toBeGreaterThan(edge(true) + 40)
        expect(edge({ strength: 0 })).toBe(edge(null))
        // It is above and behind for each camera, and at its place with a direction.
        const side = (from: Vec3) => { const at = draw([part3d(ball(1), { color: '#202020', rough: 0.4 })], { ...DARK, rim: { from, strength: 3 } }); return [Math.max(...Array.from({ length: 30 }, (_, k) => at(-99 + k, 0)[0]!)), Math.max(...Array.from({ length: 30 }, (_, k) => at(98 - k, 0)[0]!))] }
        const [left, right] = side([-1, 1, 0])
        expect(left).toBeGreaterThan(right! + 40)
        expect(() => edge({ from: [0, 0, 0] })).toThrow('rim.from is [0,0,0]')
        expect(() => edge({ strength: -1 })).toThrow('rim.strength is -1')
    })
})

const LIGHT: Solid3DOptions = { ...DARK, sky: { top: '#ffffff', horizon: '#ffffff', ground: '#ffffff', strength: 1 } }

describe('colors of a mesh and of a time', () => {
    it('mix between the points, stay in a merge, and are multiplied by the material', () => {
        const half = paintMesh(sheet((u, v): Vec3 => [u * 2 - 1, 0, v * 2 - 1], 40, 2), ([x]) => (x < 0 ? '#ff0000' : '#0000ff'))
        const at = draw([part3d(half, chalk('#ffffff'))], LIGHT)
        expect(at(-60, 0)[0]! - at(-60, 0)[2]!).toBeGreaterThan(150)
        expect(at(60, 0)[2]! - at(60, 0)[0]!).toBeGreaterThan(150)
        const mixed = draw([part3d(paintMesh(sheet((u, v): Vec3 => [u * 2 - 1, 0, v * 2 - 1], 1, 1), ([x]) => (x < 0 ? '#ff0000' : '#0000ff')), chalk('#ffffff'))], LIGHT)(0, 0)
        expect(Math.abs(mixed[0]! - mixed[2]!)).toBeLessThan(12)
        // A mesh with no color keeps that of the material, next to one that has.
        const both = draw([part3d(merge([half, pose3d({ at: [-1, 0, 0], scale: 0.4 })], [box(0.4, 0.4, 0.4), pose3d({ at: [1, 0, 0] })]), chalk('#00ff00'))], LIGHT)
        expect(both(100, 0)[1]).toBeGreaterThan(200)
        expect(Math.max(...both(-120, 0).slice(0, 3))).toBeLessThan(20)
        expect(() => paintMesh(ball(1), (() => undefined) as never)).toThrow('the function gives undefined')
        expect(() => paintMesh(ball(1), '#fff' as never)).toThrow('mesh3d.paint: give a function of a place')
    })

    it('are functions of the time, and a picture keeps its own', async () => {
        const build = (s: Stage) => {
            const x = new Value(0)
            const material = { color: (t: number) => [255 * x.value, 255 * t, 255 - 255 * x.value, 1] as const, glow: (t: number) => t, rough: () => 1 - x.value / 2 }
            s.add(solid3d({ ...LIGHT, width: 400, height: 300, lights: () => [{ at: [x.value, -1, 0], reach: 3 }] }).add(part3d(box(1, 1, 1), material), instances3d(ball(0.2), { color: () => [0, 255 * x.value, 0, 1] as const }, 2, (i) => ({ at: [i * 2 - 1, -0.5, x.value] }))))
            s.play(x.to(1), { duration: 1 })
        }
        const size = { width: 400, height: 300, fps: 10, bloom: 0 }, pixelsOf = (frame: Frame) => (frame.ops[0] as ImageOp).image.pixels!
        const compiled = await compileFilm(film(size, build)), times = [0.1, 0.5, 0.9]
        const soon = times.map((time) => Array.from(pixelsOf(compiled.frame(time)).data)), later = times.map((time) => pixelsOf(compiled.frame(time)))
        expect(later.map((picture) => Array.from(picture.data))).toEqual(soon)
        expect(soon[0]).not.toEqual(soon[2])
        const red = (time: number) => draw([part3d(box(1, 1, 1), { color: (t) => [255 * t, 0, 0, 1], rough: 1 })], LIGHT, time)(0, 0)[0]!
        expect(red(0)).toBeLessThan(20)
        expect(red(1)).toBeGreaterThan(150)
        expect(() => drawSolids([part3d(box(1, 1, 1), { color: '#fff', glow: () => Number.NaN })], DARK, 100, 100, 0)).toThrow('glow is NaN')
    })
})

describe('the shadow of the sun', () => {
    it('is whole under a thing that is thinner than a few pixels', () => {
        // A wire over a floor, far off. Its shadow is as wide as a pixel, and goes over the picture at a slant.
        const floor = part3d(sheet((u, v): Vec3 => [u * 8 - 4, v * 8 - 4, 0], 2, 2), chalk('#ffffff', { shadow: false })), wire = part3d(mesh3d.tube([[-3, -0.4, 0.5], [3, 0.1, 0.52]], 0.008, { sides: 8 }), chalk('#000000'))
        const at = draw([floor, wire], { ...DARK, eye: [0, -5, 8], sun: { from: [0, 1, 1.2], color: '#ffffff', strength: 1 }, soft: 0.002, lens: 800 })
        // For each column, the darkest of the pixels that the shadow goes over. The wire itself is above them.
        const deep = Array.from({ length: 160 }, (_, i) => { const column = Array.from({ length: 60 }, (_, k) => at(i - 80, k + 8)[0]!); return Math.max(...column) - Math.min(...column) })
        expect(Math.max(...deep)).toBeGreaterThan(40)
        expect(Math.min(...deep)).toBeGreaterThan(Math.max(...deep) * 0.35)
    })

    it('has a smooth edge at a slant', () => {
        // The edge of the shadow of a board goes over 120 pixels, and one pixel to the side for each three.
        const floor = part3d(sheet((u, v): Vec3 => [u * 8 - 4, v * 8 - 4, 0], 2, 2), chalk('#ffffff', { shadow: false })), board = part3d(box(3, 1, 0.02), chalk('#000000'), pose3d({ at: [0, 1.4, 1], turn: [0, 0, 0.32] }))
        for (const [soft, part] of [[0.004, 0.5], [0.06, 0.97], [0.06, 0.03]] as const) {
            const at = draw([floor, board], { ...DARK, eye: [0, -0.001, 10], sun: { from: [0, 0.9, 1], color: '#ffffff', strength: 1 }, soft })
            const edge = Array.from({ length: 120 }, (_, i) => Array.from({ length: 200 }, (_, k) => at(i - 60, 100 - k)[0]!).findIndex((level) => level < at(0, 100)[0]! * part)), bends = edge.slice(1).map((y, k) => Math.abs(y - edge[k]!))
            expect(edge.every((y) => y > 2 && y < 198)).toBe(true)
            expect(Math.max(...bends)).toBeLessThan(3)
        }
    })
})

describe('the ground under the camera', () => {
    it('has no hole where it goes behind the camera, also when it is very large', () => {
        const size = 40000, ground = part3d(sheet((u, v): Vec3 => [(u - 0.5) * size, (v - 0.5) * size, 0], 1, 1), chalk('#70a060', { shadow: false }))
        for (let i = 20; i < 80; i++) {
            const a = i * 0.37, x = i * 0.731, y = i * 0.317, at = draw([ground], { ...LIGHT, eye: [x, y, 1.6], target: [x + Math.cos(a) * 5, y + Math.sin(a) * 5, 1.2], smooth: 1, lens: 400 })
            for (const down of [40, 80, 120, 148]) for (const side of [-150, 0, 150]) expect(at(side, down)[3], `frame ${i}`).toBe(255)
        }
    })
})

describe('instances', () => {
    const places = Array.from({ length: 60 }, (_, i) => ({ at: [(i % 10 - 4.5) * 0.35, (i % 3) * 0.3, (Math.floor(i / 10) - 2.5) * 0.35] as Vec3, turn: [i, i * 2, 0] as Vec3, scale: 0.5 + (i % 4) * 0.2 }))
    const sunny: Solid3DOptions = { ...DARK, eye: [2, -9, 4], sun: { from: [-0.5, -0.6, 0.8] }, sky: {} }

    it('are what as many parts are, with their shadows', () => {
        const ground = part3d(sheet((u, v): Vec3 => [u * 6 - 3, v * 6 - 3, -1.2], 2, 2), chalk('#cccccc'))
        for (const mesh of [box(0.3, 0.2, 0.3), box(0.3, 0.2, 0.3, 0.04), merge(ball(0.15, { sides: 16, rings: 10 }), [box(0.1, 0.1, 0.4), pose3d({ at: [0.1, 0, 0] })])]) {
            const many = pixels([ground, instances3d(mesh, chalk('#c06030'), places.length, (i) => places[i]!)], sunny), parts = pixels([ground, ...places.map((place) => part3d(mesh, chalk('#c06030'), pose3d(place)))], sunny)
            expect(apart(many, parts)).toBeLessThan(0.35)
        }
        // A rig moves all of them, and a pose in a place comes first.
        const rig = pose3d({ at: [0.3, 0, 0.2], turn: [0, 0.4, 0] })
        expect(apart(pixels([ground, rig3d([instances3d(box(0.3, 0.2, 0.3), chalk('#c06030'), places.length, (i) => ({ pose: pose3d({ at: places[i]!.at }), turn: places[i]!.turn }))], rig)], sunny), pixels([ground, rig3d(places.map(({ at, turn }) => part3d(box(0.3, 0.2, 0.3), chalk('#c06030'), pose3d({ at, turn }))), rig)], sunny))).toBeLessThan(0.35)
    })

    it('have a color and a glow each, move with the time, and can be missing', () => {
        const row = (more: object = {}) => instances3d(box(0.5, 0.5, 0.5), chalk('#ffffff'), 3, (i, t) => (i === 1 && t > 1 ? null : { at: [i - 1, 0, t * 0.5], color: ['#ff0000', '#00ff00', '#0000ff'][i]!, ...more }))
        const at = draw([row()], LIGHT), glowing = draw([row({ glow: 0.5 })], DARK)
        expect(at(-100, 0)[0]).toBeGreaterThan(at(-100, 0)[1]! + 150)
        expect(at(0, 0)[1]).toBeGreaterThan(at(0, 0)[0]! + 150)
        expect(glowing(100, 0)[2]).toBeGreaterThan(150)
        expect(draw([row()], DARK)(100, 0)[2]).toBe(0)
        expect(draw([row()], LIGHT, 2)(0, -100)[3]).toBe(0)
        expect(draw([row()], LIGHT, 2)(100, -100)[2]).toBeGreaterThan(150)
        // With no color, each has that of the material.
        expect(draw([instances3d(box(1, 1, 1), chalk('#00ff00'), 1, () => ({ at: [0, 0, 0] }))], LIGHT)(0, 0)[1]).toBeGreaterThan(200)
    })

    it('leave out what is not there, also in the middle of the scene', () => {
        expect(Math.max(...draw([part3d(box(0.1, 0.1, 0.1), chalk('#ffffff'), pose3d({ at: [1, 0, 1] })), instances3d(box(0.5, 0.5, 0.5), chalk('#ff0000'), 4, () => null)], LIGHT)(0, 0))).toBe(0)
    })

    it('leave out what does not show, and cut what goes behind the camera', () => {
        // A block of boxes: the ones inside it, and the ones far off the picture, change nothing.
        const side = 9, block = (hollow: boolean) => instances3d(box(0.2, 0.2, 0.2), chalk('#ffffff'), side ** 3, (i) => {
            const [x, y, z] = [i % side, Math.floor(i / side) % side, Math.floor(i / side / side)], outer = [x, y, z].some((n) => n === 0 || n === side - 1)
            return hollow && !outer ? null : { at: [(x - 4) * 0.2, (y - 4) * 0.2, (z - 4) * 0.2] as Vec3, color: outer ? '#ff8800' : '#00ff00' }
        })
        expect(apart(pixels([block(false)], sunny), pixels([block(true)], sunny))).toBe(0)
        const ground = (n: number) => instances3d(box(20 / n, 20 / n, 0.1), chalk('#c0c0c0', { shadow: false }), n * n, (i) => ({ at: [(i % n + 0.5) * 20 / n - 10, (Math.floor(i / n) + 0.5) * 20 / n - 12, 0] as Vec3 })), low: Solid3DOptions = { ...LIGHT, eye: [0, -6, 1], target: [0, 2, 0.2], lens: 300 }
        const one = drawSolids([ground(1)], low, 400, 300, 0)!, many = drawSolids([ground(20)], low, 400, 300, 0)!
        expect(draw([ground(1)], low)(0, 120)[3]).toBe(255)
        expect(draw([ground(20)], low)(0, 120)[3]).toBe(255)
        expect(Math.abs(one.y - many.y)).toBeLessThan(3)
    })

    it('say what is wrong', () => {
        expect(() => instances3d(box(1, 1, 1), chalk('#fff'), 1.5, () => null)).toThrow('instances3d: the count is 1.5')
        expect(() => instances3d(box(1, 1, 1), chalk('#fff'), 2, [] as never)).toThrow('instances3d: the place is []. Give a function of the index and the time')
        expect(() => pixels([instances3d(box(1, 1, 1), chalk('#fff'), 2, () => 3 as never)])).toThrow('the place of number 0 is 3')
        expect(() => pixels([instances3d(box(1, 1, 1), chalk('#fff'), 2, (i) => ({ at: [0, 0, 0], glow: i ? Number.NaN : 1 }))])).toThrow('number 1 has a place or a glow that is not a number')
        expect(() => instances3d(null as never, chalk('#fff'), 2, () => null)).toThrow('the mesh is null')
    })
})

describe('the blur of a shutter', () => {
    const bar = (shutter: number, pose: (t: number) => ReturnType<typeof pose3d>) => rig3d([part3d(box(0.4, 0.4, 0.4), chalk('#ffffff', { glow: 1 }))], pose, { shutter })
    const cover = (at: (x: number, y: number) => number[], y = 0) => Array.from({ length: 400 }, (_, i) => at(i - 200, y)[3]! / 255)

    it('spreads a thing along its way, and covers as much as the thing does', () => {
        const slide = (shutter: number) => draw([bar(shutter, (t) => pose3d({ at: [(t - 1) * 60, 0, 0] }))], DARK, 1), still = cover(slide(0)), moved = cover(slide(1 / 60))
        const sum = (list: number[]) => list.reduce((a, b) => a + b, 0), wide = (list: number[]) => list.filter((a) => a > 0.02).length
        // One unit in the time of the shutter is 100 pixels.
        expect(wide(still)).toBeLessThan(50)
        expect(wide(moved)).toBeGreaterThan(120)
        expect(wide(moved)).toBeLessThan(150)
        expect(Math.abs(sum(moved) / sum(still) - 1)).toBeLessThan(0.04)
        // It is smooth, and not a row of copies.
        const middle = moved.slice(200 - 25, 200 + 25)
        expect(Math.max(...middle) - Math.min(...middle)).toBeLessThan(0.06)
    })

    it('keeps the color of a bright thing that starts to move, and holds a thin bright line still', () => {
        const orb = (speed: number) => draw([rig3d([part3d(ball(0.6), { color: '#ff8030', glow: 5 })], (t) => pose3d({ at: [(t - 1) * speed, 0, 0] }), { shutter: 1 / 50 })], { ...DARK, tone: 'film' }, 1)(0, 0)
        // One pixel of way, and a half.
        for (const speed of [0.5, 0.75]) orb(speed).slice(0, 3).forEach((value, c) => expect(Math.abs(value - orb(0)[c]!)).toBeLessThan(12))
        // A fast line that is thinner than a pixel: what changes in a ten-thousandth of a second. Without the limit it is 2,574 pixels.
        const line = (time: number) => pixels([rig3d([part3d(mesh3d.tube([[-6, 0, 0], [6, 0, 0.9]], 0.006, { sides: 8 }), { color: '#ffffff', glow: 3 })], (t) => pose3d({ at: [0, 0, (t - 0.7) * 30] }), { shutter: 1 / 50 }), part3d(sheet((u, v): Vec3 => [u * 400 - 200, 60, v * 400 - 200], 1, 1), chalk('#08090c', { shadow: false }))], { eye: [0, -6, 0], target: [0, 0, 0], lens: 900, corners: 0, detail: 1, tone: 'film' }, time)
        const [a, b] = [line(0.7), line(0.7001)]
        expect(Array.from({ length: a.length / 4 }, (_, k) => k * 4).filter((k) => Math.abs(a[k]! - b[k]!) > 12).length).toBeLessThan(1400)
    })

    it('leaves the light of a thing that turns where the light is', () => {
        // A drum that turns fast under a lamp from the left. It is the same at each angle, so the blur changes nothing.
        const drum = (shutter: number) => draw([rig3d([part3d(lathe([[0, -1], [0.8, -1], [0.8, 1], [0, 1]], { sides: 96 }), { color: '#c0c0c0', rough: 0.4 })], (t) => pose3d({ turn: [0, 0, t * 200] }), { shutter })], { ...DARK, eye: [0, -10, 3], lights: [{ at: [-4, -4, 3], reach: 14, color: '#ffffff' }] }, 1), [turning, still] = [drum(1 / 60), drum(0)]
        for (const y of [-60, 0, 60]) for (const x of [-60, -40, -20, 0, 20, 40, 60]) {
            expect(turning(x, y)[3]).toBe(255)
            expect(Math.abs(turning(x, y)[0]! - still(x, y)[0]!), `${x} ${y}`).toBeLessThan(9)
        }
        // A bar that turns is a disc: what it covers is the same all around.
        const spin = draw([rig3d([part3d(box(2, 0.1, 0.3), chalk('#ffffff', { glow: 1 }))], (t) => pose3d({ turn: [0, t * Math.PI * 60, 0] }), { shutter: 1 / 60 })], DARK, 1)
        const around = Array.from({ length: 24 }, (_, k) => spin(Math.round(Math.cos(k / 24 * Math.PI * 2 + 0.1) * 70), Math.round(Math.sin(k / 24 * Math.PI * 2 + 0.1) * 70))[3]!)
        expect(Math.max(...around) - Math.min(...around)).toBeLessThan(26)
        expect(Math.min(...around)).toBeGreaterThan(15)
    })

    it('goes behind what is in front, and its shadow is a smear too', () => {
        const post = part3d(box(0.3, 0.1, 3), chalk('#ff0000', { glow: 1 }), pose3d({ at: [0, -1, 0] })), pass = (shutter: number) => draw([post, bar(shutter, (t) => pose3d({ at: [(t - 1) * 60, 0, 0] }))], DARK, 1)
        expect(pass(1 / 60)(0, 0)).toEqual(pass(0)(0, 0))
        expect(pass(1 / 60)(40, 0)[3]).toBeGreaterThan(40)
        const floor = part3d(sheet((u, v): Vec3 => [u * 6 - 3, v * 6 - 3, -0.8], 2, 2), chalk('#ffffff', { shadow: false })), shade = (shutter: number) => {
            const at = draw([floor, bar(shutter, (t) => pose3d({ at: [(t - 1) * 60, 0, 0.6] }))], { ...DARK, eye: [0, -8, 6], sun: { from: [0, 0, 1], color: '#ffffff', strength: 1 } }, 1), [, y] = solid3d({ ...DARK, eye: [0, -8, 6], width: 400, height: 300 }).stagePoint([0, 0, -0.8], 0)!
            return Array.from({ length: 160 }, (_, i) => at(i - 80, Math.round(y))[0]!)
        }
        // What moves has its own shadow where it is, and a thing under a floor throws none on it.
        const roof = draw([rig3d([part3d(sheet((u, v): Vec3 => [u * 3 - 1.5, v * 2 - 1, 0], 2, 2), chalk('#ffffff')), part3d(box(1.4, 2, 0.05), chalk('#ffffff'), pose3d({ at: [-0.8, 0, 0.6] }))], (t) => pose3d({ at: [(t - 1) * 60, 0, 0] }), { shutter: 1 / 60 })], { ...DARK, eye: [0, -8, 3], sun: { from: [0, 0, 1], color: '#ffffff', strength: 1 } }, 1)
        expect(roof(-70, 8)[0]).toBeLessThan(20)
        expect(roof(70, 8)[0]).toBeGreaterThan(200)
        const slab = (shutter: number) => draw([part3d(sheet((u, v): Vec3 => [u * 4 - 2, v * 4 - 2, 0], 2, 2), chalk('#ffffff', { shadow: false })), rig3d([part3d(box(0.5, 0.5, 0.5), chalk('#ffffff'), pose3d({ at: [0, 0, -0.6] })), part3d(box(0.5, 0.5, 0.2), chalk('#ffffff'), pose3d({ at: [0, 1.4, 0.6] }))], (t) => pose3d({ at: [(t - 1) * 60, 0, 0] }), { shutter })], { ...DARK, eye: [0, -8, 6], sun: { from: [0, 0, 1], color: '#ffffff', strength: 1 } }, 1)(0, 0)[0]!
        expect(slab(1 / 60)).toBe(slab(0))
        const sharp = shade(0), soft = shade(1 / 60)
        expect(Math.min(...sharp)).toBeLessThan(10)
        expect(Math.min(...soft)).toBeGreaterThan(60)
        expect(Math.min(...soft)).toBeLessThan(230)
    })

    it('blurs all of it when the camera moves, and nothing when nothing moves', () => {
        const scene = () => [wall(), part3d(box(0.5, 0.5, 0.5), chalk('#ff0000'), pose3d({ at: [0, -1, 0] }))]
        const fixed: Solid3DOptions = { ...LIGHT, detail: 1 }
        expect(pixels(scene(), { ...fixed, shutter: 1 / 50 })).toEqual(pixels(scene(), fixed))
        const pan = (shutter: number) => draw(scene(), { ...fixed, shutter, eye: (t) => [(t - 1) * 30, -10, 0], target: (t) => [(t - 1) * 30, 0, 0] }, 1), edge = (at: (x: number, y: number) => number[]) => Array.from({ length: 90 }, (_, i) => at(i, 0)[1]!).filter((g) => g > 20 && g < 235).length
        expect(edge(pan(1 / 50))).toBeGreaterThan(edge(pan(0)) + 25)
        // A slow move leaves each pixel as it is.
        expect(apart(pixels(scene(), { ...fixed, shutter: 1 / 50, eye: (t) => [(t - 1) * 0.3, -10, 0] }, 1), pixels(scene(), { ...fixed, eye: (t) => [(t - 1) * 0.3, -10, 0] }, 1))).toBe(0)
    })

    it('is the mean of the pictures of the time that the shutter is open, also where things cross', () => {
        // Two things that move at other speeds, one behind the other, and a post that stands between them. The camera can move too.
        // The colors are not so dark or so bright that the tone bends them.
        const times = 64, shutter = 1 / 60
        const scene = (open: number) => [
            part3d(sheet((u, v): Vec3 => [u * 12 - 6, 3, v * 9 - 4.5], 8, 8), chalk('#707070', { glow: 1 })),
            part3d(box(0.2, 0.1, 3), chalk('#60a060', { glow: 1 }), pose3d({ at: [0.3, 0, 0] })),
            rig3d([part3d(box(0.5, 0.1, 0.6), chalk('#c07060', { glow: 1 }))], (t) => pose3d({ at: [(t - 1) * 9, -1, 0.1] }), { shutter: open }),
            rig3d([part3d(box(0.6, 0.1, 1.2), chalk('#6070c8', { glow: 1 }))], (t) => pose3d({ at: [(t - 1) * 60, 1, 0] }), { shutter: open }),
        ]
        const rows = () => [
            part3d(sheet((u, v): Vec3 => [u * 80 - 40, 30, v * 60 - 30], 8, 8), chalk('#6070c8', { glow: 1 })), part3d(sheet((u, v): Vec3 => [u * 8 - 4, v * 8 - 4, -0.8], 4, 4), chalk('#909090', { glow: 1 })),
            ...Array.from({ length: 9 }, (_, k) => part3d(box(0.4, 0.4, 0.8), chalk(k % 2 ? '#c07060' : '#60a060', { glow: 1 }), pose3d({ at: [(k % 3) * 1.4 - 1.4, Math.floor(k / 3) * 1.4 - 1.4, -0.4] }))),
        ]
        const low: Solid3DOptions = { ...DARK, eye: [0, -6, 1], lens: 500 }
        for (const [name, make, options, most] of [
            ['a camera that stands', scene, DARK, 100],
            ['a camera that turns', scene, { ...DARK, eye: (t) => [(t - 1) * 25, -10, 0], target: (t) => [(t - 1) * 15, 0, 0] }, 100],
            ['a camera that goes past', rows, { ...low, eye: (t) => [(t - 1) * 20, -6, 1], target: (t) => [(t - 1) * 20, 0, 0] }, 120],
            ['a camera that goes in', rows, { ...low, eye: (t) => [0, -6 + (t - 1) * 30, 1] }, 260],
        ] as [string, (open: number) => Part3D[], Solid3DOptions, number][]) {
            const blurred = pixels(make(shutter), { ...options, shutter: options === DARK ? 0 : shutter }, 1), sum = new Float64Array(blurred.length)
            for (let k = 0; k < times; k++) pixels(make(0), options, 1 + shutter * ((k + 0.5) / times - 0.5)).forEach((value, o) => { sum[o]! += Math.pow(value / 255, 2.2) / times })
            let off = 0
            for (let o = 0; o < sum.length; o += 4) if (Math.max(...[0, 1, 2].map((c) => Math.abs(Math.pow(sum[o + c]!, 1 / 2.2) * 255 - blurred[o + c]!))) > 16) off++
            expect(off, name).toBeLessThan(most)
        }
    })

    it('has clear things too, with what is in front of them at each time', () => {
        // A bubble that rises fast behind a board, and a board that comes past a still bubble.
        const bubble = (pose: (t: number) => ReturnType<typeof pose3d>) => rig3d([part3d(ball(0.15), chalk('#ffffff', { glow: 1, clear: () => 0.6 }))], pose), board = (pose: (t: number) => ReturnType<typeof pose3d>) => rig3d([part3d(box(1, 0.1, 1), chalk('#204080', { glow: 1 }))], pose)
        const both = (pose: (t: number) => ReturnType<typeof pose3d>) => draw([bubble((t) => pose3d({ at: [0, 0.5, (t - 1) * 60] })), board(pose)], { ...DARK, shutter: 1 / 50 }, 1)
        const still = both(() => pose3d({ at: [0.6, 0, 0] }))
        // It is a smear of 1.2 units, and it shows only where the board is not.
        expect(still(-12, -45)[3]).toBeGreaterThan(5)
        expect(still(-12, 45)[3]).toBeGreaterThan(5)
        expect(still(-12, 0)[3]).toBeLessThan(60)
        expect(still(13, 0)[0]).toBeLessThan(still(13, 70)[0]! + 60)
        expect(Math.abs(still(13, 0)[0]! - still(40, 0)[0]!)).toBeLessThan(6)
        // A board that moves with it hides it for all of the time.
        const hidden = both((t) => pose3d({ at: [0, 0, (t - 1) * 60] }))
        expect(Math.abs(hidden(0, 0)[0]! - hidden(35, 0)[0]!)).toBeLessThan(6)
    })

    it('stays on its side of a cut, of a jump, and of a thing that comes', () => {
        const ground = wall(), thing = () => part3d(box(0.5, 0.5, 0.5), chalk('#ff0000'), pose3d({ at: [0, -1, 0] }))
        const cut = (open: number, time: number) => pixels([ground, thing()], { ...LIGHT, shutter: open, eye: (t) => (t < 1 ? [-3, -9, 1] : [3, -9, 1]) }, time)
        const jump = (open: number, time: number) => pixels([ground, rig3d([thing()], (t) => pose3d({ at: [t < 1 ? -1 : 1, 0, 0] }), { shutter: open })], LIGHT, time)
        const come = (open: number, time: number) => pixels([ground, rig3d([instances3d(box(0.3, 0.3, 0.3), chalk('#ff0000'), 3, (i, t) => (i === 2 && t < 1 ? null : { at: [i - 1, t < 1 ? -1 : -1 - i * 0.5, 0] }))], pose3d(), { shutter: open })], LIGHT, time)
        for (const of of [cut, jump, come]) for (const time of [0.995, 1, 1.004]) expect(apart(of(1 / 50, time), of(0, time))).toBe(0)
        // A thing that moves and then jumps is a smear on its side.
        const both = (open: number) => cover(draw([bar(open, (t) => pose3d({ at: [t < 1.004 ? (t - 1) * 60 : 1.5, 0, 0] }))], DARK, 1))
        expect(both(1 / 60).slice(330).every((a) => a === 0)).toBe(true)
        expect(both(1 / 60).filter((a) => a > 0.02).length).toBeGreaterThan(90)
    })

    it('has the points of a mesh that changes at each moment, also when the film is at another time later', () => {
        const mesh = box(0.4, 0.4, 0.4), own = mesh.p.slice()
        const bend = rig3d([part3d(mesh, chalk('#ffffff', { glow: 1 }), (t) => { for (let k = 0; k < own.length; k += 3) mesh.p[k] = own[k]! + (t - 1) * 60 * (own[k + 2]! > 0 ? 1 : 0); return pose3d() })], pose3d(), { shutter: 1 / 60 })
        const now = drawSolids([bend], DARK, 400, 300, 1)!, later = drawSolids([bend], DARK, 400, 300, 1.2)!, first = drawSolids([bend], DARK, 400, 300, 1)!
        void later.pixels.data
        expect(Array.from(now.pixels.data)).toEqual(Array.from(first.pixels.data))
        const at = draw([bend], DARK, 1)
        // The top of it goes 100 pixels, and the bottom stays.
        expect(cover(at, -15).filter((a) => a > 0.02).length).toBeGreaterThan(90)
        expect(cover(at, 19).filter((a) => a > 0.2).length).toBeLessThan(50)
    })

    it('has few moments for a short way, and not more than 16 for a long one', () => {
        const moments = (speed: number, turn = 0) => {
            const rig = bar(1 / 50, (t) => pose3d({ at: [(t - 1) * speed, 0, 0], turn: [0, 0, (t - 1) * turn] })), at: ReturnType<typeof pose3d>[] = [pose3d()]
            const part = rig.parts[0]!, placed = { mesh: part.mesh!, surface: {} as never, casts: true, m: at[0]!, many: null, shutter: 1 / 50 }
            const view = { eye: [0, -10, 0] as Vec3, right: [1, 0, 0] as Vec3, up: [0, 0, 1] as Vec3, forward: [0, 1, 0] as Vec3, lens: 1000, cx: 0, cy: 0, near: 0.05 }
            return motionOf({ list: [rig], shutter: 0, time: 1, view, viewAt: () => view, parts: [placed], shown: [true, true], base: () => [1, 1, 1] }, 400, 300, 1)?.most ?? 0
        }
        expect(moments(0.1)).toBe(0)
        expect(moments(5)).toBe(1)
        expect(moments(40)).toBeGreaterThan(2)
        expect(moments(4000)).toBe(16)
        // The light of a small thing that turns changes, also where it goes only a few pixels.
        expect(moments(0, 60)).toBeGreaterThan(2)
    })

    it('reads values of the film at each moment, and keeps the time and the frame', async () => {
        let times = new Set<number>()
        const build = (s: Stage) => {
            const x = new Value(0)
            s.add(solid3d({ ...DARK, width: 400, height: 300 }).add(rig3d([part3d(box(0.4, 0.4, 0.4), chalk('#ffffff', { glow: 1 }))], () => { times.add(clock.now); return pose3d({ at: [x.value * 2 - 1, 0, 0] }) }, { shutter: 0.1 })))
            s.play(x.to(1), { duration: 0.5 })
        }
        const compiled = await compileFilm(film({ width: 400, height: 300, fps: 10, bloom: 0 }, build)), of = (time: number) => (compiled.frame(time).ops[0] as ImageOp).image.pixels!
        times = new Set()
        const first = of(0.25)
        expect(Math.min(...times)).toBeCloseTo(0.2, 6)
        expect(Math.max(...times)).toBeCloseTo(0.3, 6)
        expect(clock.now).not.toBeCloseTo(0.3, 6)
        const later = of(0.4)
        expect(Array.from(first.data)).toEqual(Array.from(of(0.25).data))
        expect(first.width).toBeGreaterThan(50)
        void later.data
        // Nothing is asked for a time before the film.
        times = new Set()
        void of(0.01)
        expect(Math.min(...times)).toBe(0)
    })

    it('says what is wrong', () => {
        expect(() => rig3d([], pose3d(), { shutter: -1 })).toThrow('rig3d: the shutter is -1. Give the seconds that it is open')
        expect(() => drawSolids([wall()], { ...DARK, shutter: 50 }, 100, 100, 0)).toThrow('solid3d: the shutter is 50')
        expect(() => rig3d([], pose3d(), { shutter: 0.5 })).toThrow('the shutter is 0.5')
        expect(() => rig3d([], pose3d(), { shutter: 0.1 })).not.toThrow()
        const rig = rig3d([part3d(box(1, 1, 1), chalk('#fff'))], pose3d(), { shutter: 0.02 })
        expect(rig.clone().shutter).toBe(0.02)
    })
})

describe('a mirror', () => {
    const view: Solid3DOptions = { ...DARK, eye: [0, -8, 2], target: [0, 0, 0.2], lens: 500 }
    const lamp = (z = 1) => part3d(ball(0.3), { color: '#ff4000', glow: 2, rough: 1 }, pose3d({ at: [0, 0, z] }))
    const place = (x: number, y: number, z: number) => { const [px, py] = solid3d({ ...view, width: 400, height: 300 }).stagePoint([x, y, z], 0)!; return [Math.round(px), Math.round(py)] as const }

    it('shows the scene where it would be behind the mirror, and fades out at its side', () => {
        const at = draw([floor3d({ rough: 0, mirror: 1, radius: 6, fade: 0 }), lamp()], view)
        const [x, y] = place(0, 0, -1), [, high] = place(0, 0, 1)
        expect(at(x, high)[0]).toBeGreaterThan(200)
        expect(at(x, y)[0]).toBeGreaterThan(200)
        expect(at(x, y)[0]).toBeGreaterThan(at(x, y)[2]! + 100)
        expect(at(x + 60, y)[0]).toBeLessThan(20)
        // What is under the floor does not show in it. Its picture would be over the floor, where the floor goes far back.
        const under = draw([floor3d({ rough: 0, mirror: 1, radius: 40, fade: 0 }), part3d(box(0.5, 0.5, 0.5), chalk('#00ff00', { glow: 1 }), pose3d({ at: [1.2, 0, -1] }))], view)
        expect(under(...place(1.2, 0, 1))[3]).toBe(255)
        expect(under(...place(1.2, 0, 1))[1]).toBeLessThan(20)
        const faded = draw([floor3d({ radius: 2, fade: 0.8 })], view)
        expect(faded(...place(0, 0, 0))[3]).toBe(255)
        expect(faded(...place(1.2, 0, 0))[3]).toBeLessThan(230)
        expect(faded(...place(1.96, 0, 0))[3]).toBeLessThan(40)
    })

    it('is sharp next to a thing on it, and soft far from it, and keeps the light', () => {
        const rod = (z: number) => part3d(box(0.2, 0.2, 0.2), chalk('#ffffff', { glow: 2 }), pose3d({ at: [0, 0, z] }))
        const spread = (z: number, rough: number) => {
            const at = draw([floor3d({ rough, mirror: 1, radius: 8, fade: 0, color: '#000000' }), rod(z)], view), [x, y] = place(0, 0, -z)
            const row = Array.from({ length: 121 }, (_, i) => at(x - 60 + i, y)[0]!)
            return row.filter((level) => level > 12).length
        }
        expect(spread(1.5, 0.4)).toBeGreaterThan(spread(1.5, 0.02) + 8)
        expect(spread(1.5, 0.4)).toBeGreaterThan(spread(0.15, 0.4) + 4)
    })

    it('does not show a light that is behind a thing in it', () => {
        const spot = (hidden: boolean) => {
            const at = draw([floor3d({ rough: 0.06, mirror: 0.6, radius: 8, fade: 0, color: '#000000' }), ...(hidden ? [part3d(box(1.2, 0.1, 1.2), chalk('#000000'), pose3d({ at: [0, 1, 1.6] }))] : [])], { ...view, lights: [{ at: [0, 2, 2], reach: 20, strength: 3, size: 0.2, bounce: 0 }] }), [x, y] = place(0, 2, -2)
            return Math.max(...Array.from({ length: 21 }, (_, k) => at(x, y + k - 10)[0]!))
        }
        expect(spot(false)).toBeGreaterThan(150)
        expect(spot(true)).toBeLessThan(spot(false) * 0.5)
    })

    it('shows many things, and things in motion', () => {
        const many = draw([floor3d({ rough: 0, mirror: 1, radius: 6, fade: 0 }), instances3d(box(0.5, 0.5, 0.5), chalk('#00ff00', { glow: 1 }), 2, (i) => ({ at: [i ? 1 : -1, 0, 0.8] as Vec3 }))], view)
        expect(many(...place(1, 0, -0.8))[1]).toBeGreaterThan(150)
        const slide = (shutter: number) => draw([floor3d({ rough: 0, mirror: 1, radius: 6, fade: 0 }), rig3d([part3d(box(0.5, 0.5, 0.5), chalk('#00ff00', { glow: 1 }))], (t) => pose3d({ at: [(t - 1) * 80, 0, 0.8] }), { shutter: 1 / 50 * shutter })], view, 1)
        expect(slide(1)(...place(0.5, 0, -0.8))[1]).toBeGreaterThan(30)
        expect(slide(0)(...place(0.5, 0, -0.8))[1]).toBeLessThan(10)
    })

    it('is one plane, and flat', () => {
        expect(() => pixels([part3d(ball(1), { color: '#fff', mirror: 0.5 })], view)).toThrow('a part with a mirror is not flat')
        expect(() => pixels([floor3d(), part3d(sheet((u, v): Vec3 => [u, v, 1], 1, 1), { color: '#fff', mirror: 0.5 })], view)).toThrow('the mirrors of the scene are in two planes')
        expect(() => pixels([floor3d(), part3d(sheet((u, v): Vec3 => [u + 9, v, 0], 1, 1), { color: '#fff', mirror: 0.5 })], view)).not.toThrow()
        expect(() => floor3d({ radius: 0 })).toThrow('floor3d: the radius is 0')
        expect(() => floor3d({ fade: 2 })).toThrow('floor3d: fade is 2')
        // From below, a floor is not a mirror, and what is over it does not show.
        const below: Solid3DOptions = { ...view, eye: [0, -8, -2], target: [0, 0, -0.2] }, [x, y] = solid3d({ ...below, width: 400, height: 300 }).stagePoint([0, 0, -1], 0)!
        const under = draw([floor3d({ rough: 0, mirror: 1, radius: 20, fade: 0 }), lamp()], below)
        expect(under(Math.round(x), Math.round(y))[3]).toBe(255)
        expect(under(Math.round(x), Math.round(y))[0]).toBeLessThan(30)
    })
})

describe('a product shot', () => {
    it('has glass that mirrors lights and shows what is behind it', () => {
        const sun: Solid3DOptions = { ...DARK, sun: { from: [0, -1, 0.4], color: '#ffffff', strength: 1 } }, behind = part3d(box(4, 0.1, 4), chalk('#ff0000', { glow: 0.6 }), pose3d({ at: [0, 2, 0] }))
        const at = draw([behind, part3d(ball(1), { color: '#ffffff', glass: true })], sun), spot = Array.from({ length: 60 }, (_, k) => at(0, -60 + k)[1]!)
        // The mirror of the sun is white, and beside it the red wall shows.
        expect(Math.max(...spot)).toBeGreaterThan(120)
        expect(at(40, 30)[0]! - at(40, 30)[1]!).toBeGreaterThan(90)
        const veil = draw([behind, part3d(ball(1), { color: '#ffffff', rough: 0.06, clear: () => 0.02 })], sun)
        expect(Math.max(...Array.from({ length: 60 }, (_, k) => veil(0, -60 + k)[1]!))).toBeLessThan(Math.max(...spot) - 50)
    })

    it('has the light of a studio for a thing of any size', () => {
        expect(studio3d({ size: 8 }).soft).toBe(0.2)
        expect(studio3d()).toMatchObject({ tone: 'film', rim: true })
        expect(() => studio3d({ size: 0 })).toThrow('studio3d: the size is 0')
        expect(() => pixels([floor3d(), part3d(ball(1), { color: '#888', metal: 1, rough: 0.3 }, pose3d({ at: [0, 0, 1] }))], { eye: [0, -8, 2], target: [0, 0, 1], detail: 1, ...studio3d() })).not.toThrow()
    })
})
