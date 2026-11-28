import { Resvg } from '@resvg/resvg-js'
import { describe, expect, it } from 'vitest'
import {
    along, beam, checkFilm, compileFilm, dots, film, frameToSvg, hash, halo, impact, linear, noise, paintFrame, particles, polygons, rays, recolor, rect, segments, shockwave, sky, spark, text, to, vignette,
    type FilmOptions, type Frame, type ImageOp, type ParticleName, type PathOp, type Stage,
} from '../src/stage/index'
import { flatOps } from '../src/stage/display'
import { decodeGpuJob, encodeGpuJob } from '../src/stage/gpu-wire'
import { compile, expectPure } from './helpers/stage-objects'

const pixelsOf = (frame: Frame) => new Resvg(frameToSvg(frame), { font: { loadSystemFonts: false } }).render().pixels
const images = (frame: Frame) => flatOps(frame.ops).filter((op): op is ImageOp => op.kind === 'image')
const marks = (frame: Frame) => flatOps(frame.ops).filter((op): op is PathOp => op.kind === 'path')
/** Every mark of a frame: the box of each ring that the frame draws. */
const rings = (frame: Frame) => marks(frame).flatMap((op) => op.path.map((ring) => {
    const xs = ring.p.filter((_, i) => i % 2 === 0), ys = ring.p.filter((_, i) => i % 2 === 1)
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }
}))
const small = (build: (s: Stage) => void, options: FilmOptions = {}) => compileFilm(film({ width: 320, height: 180, bloom: 0, background: '#000000', ...options }, build))
const mean = (frame: Frame) => {
    const pixels = pixelsOf(frame), sum = [0, 0, 0]
    for (let i = 0; i < pixels.length; i += 4) for (let c = 0; c < 3; c++) sum[c]! += pixels[i + c]!
    return sum.map((value) => value / (pixels.length / 4))
}

describe('noise and hash', () => {
    it('gives the same numbers on each machine, in any order', () => {
        // The exact values: another hash would change every film that uses it.
        expect([hash(0), hash(1), hash(0.37), hash(1, 1), hash(-5)].map((v) => v.toFixed(9))).toEqual(['0.228784175', '0.952574853', '0.856964726', '0.507558823', '0.325846430'])
        expect([noise(0.5), noise(2.25, 7.75), noise(2.25, 7.75, 3)].map((v) => v.toFixed(9))).toEqual(['0.496400016', '0.150063913', '0.505376642'])
        expect(hash(-0)).toBe(hash(0))
    })

    it('is spread over its range, and noise is smooth', () => {
        const values = Array.from({ length: 4000 }, (_, i) => hash(i))
        expect(Math.min(...values)).toBeGreaterThanOrEqual(0)
        expect(Math.max(...values)).toBeLessThan(1)
        for (let k = 0; k < 10; k++) expect(values.filter((v) => Math.floor(v * 10) === k).length).toBeGreaterThan(330)
        for (let i = 0; i < 400; i++) expect(Math.abs(noise(i * 0.01, i * 0.02) - noise(i * 0.01 + 0.001, i * 0.02))).toBeLessThan(0.004)
    })
})

describe('many marks in one node', () => {
    it('draws a thousand dots, lines or shapes as one path', async () => {
        const points = Array.from({ length: 1000 }, (_, i) => [hash(i) * 300 - 150, hash(i, 1) * 160 - 80] as const)
        const built = await small((s) => {
            s.add(dots(points, { radius: 2, fill: '#ff0000' }), segments(points.map(([x, y]) => [[x, y], [x + 5, y]]), { stroke: '#00ff00', width: 1 }), polygons(points.map(([x, y]) => [[x, y], [x + 4, y], [x, y + 4]])))
            s.wait(1)
        })
        const ops = marks(built.frame(0))
        expect(ops.map((op) => op.path.length)).toEqual([1000, 1000, 1000])
        expect(ops.map((op) => [op.fill !== null, op.stroke !== null])).toEqual([[true, false], [false, true], [true, false]])
    })

    it('takes a share of the radius for each dot, and stops for a point that is not one', () => {
        const node = dots([[0, 0], [100, 0, 0.5]], { radius: 10 })
        expect(node.bounds()).toEqual({ x: -10, y: -10, width: 115, height: 20 })
        expect(() => dots([[0, NaN]])).toThrow('dots: point 0 is [0,null]. Give a point [x, y] of finite numbers')
        expect(() => dots([[0, 0]], { radius: 0 })).toThrow('dots: radius is 0')
        expect(() => segments([[0, 0]] as never)).toThrow('segments: point 0 of item 0 is 0. Give a point [x, y] of finite numbers')
    })
})

describe('lights', () => {
    it('has grain of one level in place of contour lines, with the right mean', async () => {
        // A dim and wide light: a gradient in whole levels would have rings that are many pixels wide.
        const built = await small((s) => { s.add(halo({ radius: 500, strength: 0.06, color: '#ffffff' })); s.wait(1) })
        const pixels = pixelsOf(built.frame(0))
        const block = (x: number, y: number) => {
            const values: number[] = []
            for (let j = y; j < y + 16; j++) for (let i = x; i < x + 16; i++) values.push(pixels[(j * 320 + i) * 4]!)
            return values
        }
        const blocks = Array.from({ length: 9 }, (_, k) => block(160 + k * 16, 82))
        // Each block has more than one level, and no more than three, and the light goes down evenly on its way out.
        for (const values of blocks) {
            expect(new Set(values).size).toBeGreaterThan(1)
            expect(Math.max(...values) - Math.min(...values)).toBeLessThanOrEqual(3)
        }
        // In grain, neighbors differ often. In contour lines, they differ only at a line.
        let changes = 0
        for (const values of blocks) for (let i = 0; i < values.length; i++) if (i % 16 > 0 && values[i] !== values[i - 1]) changes++
        expect(changes).toBeGreaterThan(400)
        const means = blocks.map((values) => values.reduce((a, b) => a + b, 0) / values.length)
        for (let k = 1; k < means.length; k++) {
            expect(means[k - 1]! - means[k]!).toBeGreaterThan(0.1)
            expect(means[k - 1]! - means[k]!).toBeLessThan(1.8)
        }
    })

    it('keeps the same mean while it fades', async () => {
        const built = await small((s) => { s.add(halo({ radius: 120, strength: 0.8, color: '#ffffff' })); s.wait(1) })
        const faded = await small((s) => { s.add(halo({ radius: 120, strength: 0.8, color: '#ffffff' }).opacity(0.1)); s.wait(1) })
        expect(mean(faded.frame(0))[0]! / mean(built.frame(0))[0]!).toBeCloseTo(0.1, 1)
    })

    it('adds on a dark background and takes ink on a light one, and never hides a text', async () => {
        const build = (s: Stage) => {
            s.add(rect(40, 40, { fill: s.look.dark ? '#ffffff' : '#000000', stroke: null }), halo({ radius: 150, strength: 0.9, color: '#e08020' }))
            s.wait(1)
        }
        const dark = pixelsOf((await small(build)).frame(0)), light = pixelsOf((await small(build, { look: 'paper', background: '#ffffff' })).frame(0))
        const at = (pixels: Uint8Array, x: number, y: number) => [...pixels.slice((y * 320 + x) * 4, (y * 320 + x) * 4 + 3)]
        // The mark in the middle keeps its color.
        expect(at(dark, 160, 90)).toEqual([255, 255, 255])
        expect(at(light, 160, 90)).toEqual([0, 0, 0])
        // Beside it, the light shows: up from black, and down from white with the hue of the color.
        expect(at(dark, 190, 90)[0]).toBeGreaterThan(60)
        const ink = at(light, 190, 90)
        expect(ink[0]! - ink[2]!).toBeGreaterThan(60)
        expect(ink[0]).toBeGreaterThan(225)
    })

    it('has no contour lines in a vignette over a flat dark background', async () => {
        const built = await compile((s) => { s.add(vignette()); s.wait(1) }, { bloom: 0 })
        const pixels = pixelsOf(built.frame(0))
        // From the middle to a corner, each step to a darker level is a wide mix of the two levels, and the steps only go down.
        let last = Infinity, changes = 0
        for (let k = 0; k < 24; k++) {
            const x0 = 960 + k * 36, y0 = 540 + k * 20, values: number[] = []
            for (let y = y0; y < y0 + 24; y++) for (let x = x0; x < x0 + 24; x++) values.push(pixels[(y * 1920 + x) * 4 + 2]!)
            const mean = values.reduce((a, b) => a + b, 0) / values.length
            expect(mean).toBeLessThan(last + 0.3)
            last = Math.min(last, mean)
            for (let i = 1; i < values.length; i++) if (i % 24 > 0 && values[i] !== values[i - 1]) changes++
        }
        expect(changes).toBeGreaterThan(1400)
        expect(last).toBeLessThan(9)
    })

    it('adds under a dark sky in a light look', async () => {
        const lit = await small((s) => { s.add(sky('night'), halo({ color: '#ffffff' })); s.wait(1) }, { look: 'paper', background: '#ffffff' })
        const plain = await small((s) => { s.add(sky('night')); s.wait(1) }, { look: 'paper', background: '#ffffff' })
        expect(mean(lit.frame(0))[0]! - mean(plain.frame(0))[0]!).toBeGreaterThan(20)
    })

    it('is light and not a black square on a clear background', async () => {
        const built = await small((s) => { s.add(halo({ radius: 60, color: '#ffffff', strength: 0.5 })); s.wait(1) }, { background: null })
        const pixels = pixelsOf(built.frame(0))
        expect(pixels[3]).toBe(0)
        expect(pixels[(90 * 320 + 160) * 4 + 3]).toBeGreaterThan(60)
        expect(pixels[(90 * 320 + 160) * 4 + 3]).toBeLessThan(160)
    })

    it('draws no line where a sky has a stop, and fills the frame under a camera that moves', async () => {
        const built = await small((s) => {
            s.add(sky(['#000000', '#404040', '#404040']))
            s.play(to(s.camera, (c) => c.shift(900, 0).scale(3)), { duration: 1 })
        })
        for (const time of [0, 1]) {
            const pixels = pixelsOf(built.frame(time))
            const row = (y: number) => { let sum = 0; for (let x = 0; x < 320; x++) sum += pixels[(y * 320 + x) * 4]!; return sum / 320 }
            // The slope before the stop, which is at row 90, goes on for some rows after it.
            expect(row(80) - row(70)).toBeGreaterThan(3)
            expect(row(97) - row(91)).toBeGreaterThan(0.3)
            expect(row(150) - row(120)).toBeLessThan(0.2)
            expect(row(0)).toBeLessThan(3)
            expect(row(179)).toBeGreaterThan(62)
        }
    })

    it('is a node: it fades, moves, takes a color, and gives the same picture on each frame that repeats', async () => {
        const built = await small((s) => {
            const light = s.add(spark({ size: 4, twinkle: 0 }))
            s.play(recolor(light, '#3060ff'), { duration: 1 })
            s.play(to(light, (n) => n.shift(80, 0)), { duration: 1 })
            s.wait(1)
        })
        const gold = mean(built.frame(0)), blue = mean(built.frame(1))
        expect(gold[0]).toBeGreaterThan(gold[2]!)
        expect(blue[2]).toBeGreaterThan(blue[0]!)
        expect(images(built.frame(2))[0]!.matrix[4] - images(built.frame(1))[0]!.matrix[4]).toBeCloseTo(80)
        expect(images(built.frame(2.2)).map((op) => op.image)).toEqual(images(built.frame(2.8)).map((op) => op.image))
        expect(images(built.frame(2.2))[0]!.image).toBe(images(built.frame(2.8))[0]!.image)
        expectPure(built, [0, 0.3, 0.9, 1.5, 2.4])
        const light = halo({ radius: 50 }).at(30, 20)
        expect(light.bounds()).toEqual({ x: -20, y: -30, width: 100, height: 100 })
        expect(light.clone().bounds()).toEqual(light.bounds())
    })

    it('says which option is wrong', () => {
        expect(() => halo({ radius: -4 })).toThrow('halo: radius is the value -4. Give the reach of the light in pixels, more than 0')
        expect(() => beam({ angle: 3 })).toThrow('beam: angle is 3. Give an angle in radians up to 2.4')
        expect(() => rays({ from: 2, to: 1 })).toThrow('rays: to is 1, and from is 2')
        expect(() => sky('noon' as never)).toThrow(`sky: "noon" is not a sky. Give 'night', 'dusk', 'dawn', 'day'`)
        expect(() => vignette({ strength: 2 })).toThrow('vignette: strength is 2. Give a number from 0 to 1')
    })
})

describe('moments of light', () => {
    it('shows from its time to its end and leaves nothing', async () => {
        const built = await small((s) => {
            s.wait(1)
            s.play(shockwave([0, 0], { radius: 60 }))
            s.play(impact([0, 0], { size: 50 }))
            s.wait(3)
        })
        expect(built.frame(0.99).ops).toEqual([])
        expect(built.frame(1.3).ops.length).toBeGreaterThan(1)
        // The ring grows.
        const width = (t: number) => { const op = marks(built.frame(t)).find((each) => each.stroke)!; return Math.max(...op.path[0]!.p) - Math.min(...op.path[0]!.p) }
        expect(width(1.5)).toBeGreaterThan(width(1.1))
        expect(marks(built.frame(2.1)).length).toBeGreaterThan(3)
        expect(built.frame(5.5).ops).toEqual([])
        expectPure(built, [1.1, 1.9, 1.95, 2.4])
    })
})

describe('particles', () => {
    const many = (preset: ParticleName, options = {}, more: (s: Stage) => void = (s) => s.wait(6)) => compile((s) => { s.add(particles(preset, options)); more(s) }, { bloom: 0 })

    it.each(['dust', 'embers', 'snow', 'rain', 'smoke', 'mist', 'stars', 'speed'] as const)('shows %s with no option, the same in any order of frames', async (preset) => {
        const built = await many(preset)
        expect(built.frame(0).ops.length).toBeGreaterThan(0)
        expect(built.frame(3).ops.length).toBeGreaterThan(0)
        if (preset !== 'stars' && preset !== 'mist') expect(frameToSvg(built.frame(3))).not.toBe(frameToSvg(built.frame(3.1)))
        expectPure(built, [0, 1.7, 3, 5.9])
    })

    it('draws thousands of marks as a few paths on one layer', async () => {
        const built = await many('rain', { count: 8000 })
        const frame = built.frame(2)
        expect(frame.ops.map((op) => [op.kind, op.blend])).toEqual([['layer', 'screen']])
        expect(marks(frame).length).toBeLessThan(400)
        expect(rings(frame).length).toBeGreaterThan(5000)
        expect(frameToSvg(frame).match(/mix-blend-mode/g)).toHaveLength(1)
    })

    it('has another scatter for another seed', async () => {
        const at = async (seed: number) => frameToSvg((await many('dust', { seed })).frame(1))
        expect(await at(1)).toBe(await at(1))
        expect(await at(1)).not.toBe(await at(2))
    })

    it('fills the picture wherever the camera is', async () => {
        const built = await many('snow', {}, (s) => { s.play(to(s.camera, (c) => c.shift(5000, -3000)), { duration: 1 }); s.wait(1) })
        const inside = (time: number) => rings(built.frame(time)).filter(({ x, y }) => x > 0 && x < 1920 && y > 0 && y < 1080).length
        expect(inside(2) / inside(0)).toBeGreaterThan(0.8)
        expect(inside(2) / inside(0)).toBeLessThan(1.25)
    })

    it('stays in its area', async () => {
        const built = await many('dust', { area: [300, 200] })
        for (const time of [0, 2, 5]) for (const { x, y } of rings(built.frame(time))) {
            expect(Math.abs(x - 960)).toBeLessThan(190)
            expect(Math.abs(y - 540)).toBeLessThan(140)
        }
    })

    it('bursts when it is told to, from where it is, and dies', async () => {
        const built = await compile((s) => {
            const sparks = particles('sparks', { gravity: 0 }).at(200, 100)
            s.wait(1)
            s.play(sparks.fire())
            s.wait(2)
            s.play(sparks.fire())
            s.wait(2)
        }, { bloom: 0 })
        expect(built.frame(0.99).ops).toEqual([])
        const early = rings(built.frame(1.08)), later = rings(built.frame(1.3))
        const spread = (list: { x: number; y: number }[]) => Math.max(...list.map(({ x, y }) => Math.hypot(x - 1160, y - 640)))
        expect(early.length).toBeGreaterThan(60)
        expect(spread(later)).toBeGreaterThan(spread(early) * 1.5)
        expect(built.frame(2.9).ops).toEqual([])
        expect(built.frame(4.1).ops.length).toBeGreaterThan(0)
    })

    it('streams between two times', async () => {
        const built = await compile((s) => {
            const embers = particles('embers', { area: [0, 0], life: 1 })
            s.wait(1)
            s.play(embers.start())
            s.wait(2)
            s.play(embers.stop())
            s.wait(3)
        }, { bloom: 0 })
        expect(built.frame(0.9).ops).toEqual([])
        const steady = rings(built.frame(2.5)).length
        expect(steady).toBeGreaterThan(40)
        // It fills and it empties in the life of a mark.
        expect(rings(built.frame(1.1)).length).toBeLessThan(steady * 0.4)
        expect(rings(built.frame(3.3)).length).toBeGreaterThan(0)
        expect(rings(built.frame(3.8)).length).toBeLessThan(steady * 0.4)
        expect(built.frame(4.1).ops).toEqual([])
        const same = await compile((s) => { s.add(particles('embers', { area: [0, 0], life: 1, stream: [1, 3] })); s.wait(6) }, { bloom: 0 })
        expect(frameToSvg(same.frame(2.5))).toBe(frameToSvg(built.frame(2.5)))
    })

    it('leaves a trail behind the node that it follows', async () => {
        const built = await compile((s) => {
            const light = s.add(spark({ twinkle: 0 }).at(-800, 0))
            s.add(particles('embers', { follow: light, life: [1, 1], speed: 0, gravity: 0, size: 2 }))
            s.wait(1)
            s.play(along(light, [{ p: Float64Array.of(-800, 0, -300, 0, 300, 0, 800, 0), closed: false }]), { duration: 2, ease: linear })
        }, { bloom: 0 })
        // At 2 s the light is in the middle. Every mark that it left in the last second is behind it, also the new ones.
        const left = rings(built.frame(2)).map(({ x }) => x - 960)
        expect(Math.max(...left)).toBeLessThan(60)
        expect(Math.min(...left)).toBeLessThan(-500)
        expectPure(built, [1.2, 2, 2.9])
    })

    it('stops for a node that s.update moves, and takes the function that moves it', async () => {
        await expect(compile((s) => {
            const light = s.add(spark())
            s.update(light, (node, time) => node.at(time * 100, 0))
            s.add(particles('embers', { follow: light }))
            s.wait(2)
        })).rejects.toThrow('follow is a node that s.update moves')
        const built = await compile((s) => { s.add(particles('embers', { follow: (time) => [time * 100, 0] })); s.wait(2) })
        expect(built.frame(1.5).ops.length).toBeGreaterThan(0)
    })

    it('is as bright as the light at its place', async () => {
        const built = await compile((s) => {
            const lamp = s.add(beam({ length: 800, angle: 0.4 }).at(0, -400))
            s.add(particles('dust', { lit: lamp, count: 400 }))
            s.wait(1)
        }, { bloom: 0 })
        const found = rings(built.frame(0.5))
        expect(found.length).toBeGreaterThan(60)
        // The beam goes down: the dust is in the cone, and not beside it near the lamp.
        for (const { x, y } of found) expect(Math.abs(x - 960)).toBeLessThan(60 + Math.max(0, y - 140) * 0.3)
        expect(Math.min(...found.map(({ y }) => y))).toBeGreaterThan(80)
    })

    it('copies its own bursts', async () => {
        const built = await compile((s) => {
            const sparks = s.add(particles('sparks', { fire: 0.2, gravity: 0 }))
            const copy = sparks.clone().at(700, 0)
            s.wait(2)
            s.play(copy.fire())
        }, { bloom: 0 })
        const found = rings(built.frame(2.05))
        expect(found.length).toBeGreaterThan(40)
        expect(Math.min(...found.map(({ x }) => x))).toBeGreaterThan(1400)
    })

    it('bursts from where the node that it follows is at that time', async () => {
        const built = await compile((s) => {
            const light = s.add(spark().at(-500, 0))
            const sparks = particles('sparks', { follow: light, gravity: 0 })
            s.play(to(light, (n) => n.at(500, 0)), { duration: 1 })
            s.play(sparks.fire())
        }, { bloom: 0 })
        const found = rings(built.frame(1.06)).map(({ x }) => x)
        expect(found.length).toBeGreaterThan(40)
        expect(Math.min(...found)).toBeGreaterThan(1300)
    })

    it('does not build when a burst is on the stage and never shows', async () => {
        await expect(compile((s) => { s.add(particles('confetti')); s.wait(1) })).rejects.toThrow('particles: the confetti are on the stage and never show, because nothing makes them burst. Play fire() on them')
    })

    it.each([
        [() => particles('lava' as never), `particles: the string "lava" is not a kind of particles. Give 'dust', 'embers'`],
        [() => particles('dust', { count: 0 }), 'particles: count is the value 0. Give a whole number from 1 to 50000'],
        [() => particles('dust', { twinkle: 2 }), 'particles: twinkle is the value 2. Give a number from 0 to 1'],
        [() => particles('snow', { speed: [9, 3] }), 'particles: speed is the list [9, 3]. Give a number of pixels per second, or the smallest and the largest'],
        [() => particles('rain', { area: [3] as never }), 'particles: area is the list [3]. Give the width and the height of a box'],
        [() => particles('rain').fire(), 'particles: rain fills an area, so it does not burst. Use start() and stop()'],
        [() => particles('snow', { follow: () => [0, 0] }), 'particles: follow is for marks that leave a point, and snow fills an area'],
        [() => particles('snow', { gravity: 9 }), 'particles: gravity is for marks that leave a point'],
        [() => particles('smoke', { lit: halo() }), `particles: lit is for 'dust', 'snow', 'rain' or 'stars', and these are smoke`],
        [() => particles('embers', { stream: [4, 2] }), 'particles: stream is the list [4, 2]. Give the times of the film between which they stream'],
    ])('says which option is wrong: %#', (make, message) => {
        expect(make).toThrow(message)
    })
})

describe('the film check', () => {
    it('does not take light and particles as marks, and still takes a line of the film as one', async () => {
        const build = (extra: (s: Stage) => void) => compile((s) => {
            s.add(text('A label in the air', { size: 60 }))
            extra(s)
            s.wait(1)
        })
        const air = await build((s) => {
            s.add(sky('night'), halo(), rays(), beam().at(0, -500), particles('rain'), particles('dust'), particles('speed'), vignette())
            s.play(impact([0, 0]), particles('sparks').fire())
        })
        expect((await checkFilm(air, { motion: true })).diagnostics).toEqual([])
        const line = await build((s) => { s.add(segments([[[-400, 0], [400, 0]]], { stroke: 'red', width: 4 })) })
        expect((await checkFilm(line)).diagnostics.map((entry) => entry.code)).toContain('film.text_crossed')
    })
})

describe('the painters', () => {
    /** A context that keeps what it is told. */
    function recorder(log: string[], format = {}): Record<string, unknown> {
        const state: Record<string, unknown> = { globalCompositeOperation: 'source-over', canvas: { width: 320, height: 180 }, imageSmoothingEnabled: true, getContextAttributes: () => format }
        for (const call of ['clearRect', 'fillRect', 'setTransform', 'save', 'transform', 'clip', 'setLineDash', 'stroke']) state[call] = () => {}
        state['restore'] = () => { state['imageSmoothingEnabled'] = true; state['globalCompositeOperation'] = 'source-over' }
        state['fill'] = () => log.push('fill')
        state['drawImage'] = (source: { width: number; height: number; float?: boolean }) => log.push(`${source.float ? 'floats' : 'bytes'} ${source.width}x${source.height} ${state['globalCompositeOperation']} ${state['imageSmoothingEnabled'] ? 'smooth' : 'nearest'}`)
        return state
    }
    class Canvas {
        float = false
        constructor(public width: number, public height: number) {}
        getContext(_kind: string, options: { colorType?: string } = {}) {
            this.float = options.colorType === 'float16'
            return { canvas: this, getContextAttributes: () => options, createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }), putImageData() {} }
        }
    }
    const scope = globalThis as { Path2D?: unknown; OffscreenCanvas?: unknown; ImageData?: unknown }
    const paint = (frame: Frame, scale: number, format = {}): string[] => {
        const saved = [scope.Path2D, scope.OffscreenCanvas, scope.ImageData], log: string[] = []
        scope.Path2D = class { moveTo() {} lineTo() {} bezierCurveTo() {} closePath() {} }
        scope.OffscreenCanvas = Canvas
        scope.ImageData = class { constructor(public data: unknown) {} }
        try {
            paintFrame(recorder(log, format) as never, frame, scale)
        } finally {
            [scope.Path2D, scope.OffscreenCanvas, scope.ImageData] = saved
        }
        return log
    }

    it('paints a path of hundreds of dots in parts', async () => {
        const built = await small((s) => { s.add(dots(Array.from({ length: 480 }, (_, i) => [i - 240, 0] as const))); s.wait(1) })
        expect(paint(built.frame(0), 1)).toEqual(Array.from({ length: 10 }, () => 'fill'))
    })

    it('gives a light the pixels of its output, and half floats where the canvas has them', async () => {
        const built = await compile((s) => { s.add(halo({ radius: 400 })); s.wait(1) })
        const frame = built.frame(0)
        const columns = (line: string) => Number(/(\d+)x/.exec(line)![1])
        const [small1] = paint(frame, 1), [large] = paint(frame, 2)
        expect(small1).toMatch(/^bytes .* screen nearest$/)
        expect(columns(large!)).toBeGreaterThan(columns(small1!) * 1.6)
        // The samples of the light, for any size of the output, with no grain.
        const floats = paint(frame, 2, { colorType: 'float16' })
        expect(floats).toEqual(paint(frame, 1, { colorType: 'float16' }))
        expect(floats[0]).toMatch(/^floats .* screen smooth$/)
        // The SVG of a still at 4K has the pixels of 4K.
        const size = (detail: number) => frameToSvg(frame, { detail }).length
        expect(size(2)).toBeGreaterThan(size(1) * 2)
    })

    it('sends a light to the browser and back as it is', async () => {
        const built = await compile((s) => { s.add(sky('night'), halo(), particles('mist')); s.wait(1) })
        const frame = built.frame(0)
        const sent = decodeGpuJob(encodeGpuJob({ frames: [frame], width: 1920, height: 1080, dither: false }).buffer as ArrayBuffer) as unknown as { frames: Frame[] }
        expect(frameToSvg(sent.frames[0]!)).toBe(frameToSvg(frame))
        expect(images(sent.frames[0]!)[0]!.image.light!.field).toEqual(images(frame)[0]!.image.light!.field)
    })
})
