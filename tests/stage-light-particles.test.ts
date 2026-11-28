import { Resvg } from '@resvg/resvg-js'
import { describe, expect, it } from 'vitest'
import {
    along, beam, checkFilm, compileFilm, dots, dynamic, fadeIn, fadeOut, film, frameToSvg, group, hash, halo, horizon, impact, linear, noise, paintFrame, particles, polygons, rays, recolor, rect, segments, shockwave, sky, spark, spotlight, text, to, vignette,
    type CompiledFilm, type FilmOptions, type Frame, type ImageOp, type ParticleName, type ParticleOptions, type PathOp, type Rgba, type Stage,
} from '../src/stage/index'
import { flatOps } from '../src/stage/display'
import { Kept } from '../src/stage/light-picture'
import { framesToJob, sameRasterJob } from '../src/stage/raster'
import { decodeGpuJob, encodeGpuJob } from '../src/stage/gpu-wire'
import { at, compile, expectPure } from './helpers/stage-objects'

const pixelsOf = (frame: Frame) => new Resvg(frameToSvg(frame), { font: { loadSystemFonts: false } }).render().pixels
const images = (frame: Frame) => flatOps(frame.ops).filter((op): op is ImageOp => op.kind === 'image')
const marks = (frame: Frame) => flatOps(frame.ops).filter((op): op is PathOp => op.kind === 'path')
/** Every mark of a frame: the box of each ring that the frame draws. */
const rings = (frame: Frame) => marks(frame).flatMap((op) => op.path.map((ring) => {
    const xs = ring.p.filter((_, i) => i % 2 === 0), ys = ring.p.filter((_, i) => i % 2 === 1)
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, width: x1 - x0, height: y1 - y0, alpha: op.fillAlpha, soft: 'type' in (op.fill as object), corners: (ring.p.length - 2) / 6, turn: Math.atan2(ring.p[7]! - ring.p[1]!, ring.p[6]! - ring.p[0]!) }
}))
const average = (list: readonly number[]) => list.reduce((a, b) => a + b, 0) / list.length
/** The colors of the sharp marks of a frame. */
const colors = (frame: Frame) => [...new Set(marks(frame).filter((op) => !('type' in (op.fill as object))).map((op) => (op.fill as Rgba).slice(0, 3).map(Math.round).join(' ')))]
/** How many pixels of the red channel differ from the pixel to their left, in a block. Grain has many, and a contour line has few. */
const changes = (pixels: Uint8Array, width: number, x: number, y: number, size: number) => {
    let count = 0
    for (let j = y; j < y + size; j++) for (let i = x + 1; i < x + size; i++) if (pixels[(j * width + i) * 4] !== pixels[(j * width + i - 1) * 4]) count++
    return count
}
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

    it('fills shapes that overlap, whichever way they go around', async () => {
        const built = await small((s) => { s.add(polygons([[[-40, -40], [40, -40], [40, 40], [-40, 40]], [[-20, -20], [-20, 20], [20, 20], [20, -20]]], { fill: '#ffffff' })); s.wait(1) })
        expect(marks(built.frame(0))[0]!.path.map((ring) => ring.closed)).toEqual([true, true])
        expect(pixelsOf(built.frame(0))[(90 * 320 + 160) * 4]).toBe(255)
    })
})

/** A light, and a spotlight on something else. */
const underSpotlight = () => small((s) => {
    const title = s.add(text('A', { size: 20 }).at(120, 60))
    s.add(halo({ radius: 60, color: '#ffffff', strength: 1 }).at(-60, 0))
    s.play(spotlight(title))
    s.wait(1)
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

    it('has grain of one level of the frame also where it is faint, and in a sky', async () => {
        const faint = await small((s) => { s.add(halo({ radius: 500, strength: 0.8, color: '#ffffff' }).opacity(0.07)); s.wait(1) })
        expect(changes(pixelsOf(faint.frame(0)), 320, 180, 60, 60)).toBeGreaterThan(800)
        const air = await small((s) => { s.add(sky(['#101010', '#161616'])); s.wait(1) })
        expect(changes(pixelsOf(air.frame(0)), 320, 100, 60, 60)).toBeGreaterThan(800)
    })

    it('burns white where it is brightest', async () => {
        const pixels = pixelsOf((await small((s) => { s.add(spark({ size: 8, color: '#0030ff', twinkle: 0 })); s.wait(1) })).frame(0))
        expect(pixels[(90 * 320 + 160) * 4]).toBeGreaterThan(200)
        expect(pixels[(60 * 320 + 160) * 4]).toBeLessThan(80)
    })

    it('has one picture for two colors that are nearly the same, and another for a color, or a way to blend, that is not', async () => {
        const picture = async (color: string, options: FilmOptions = {}) => images((await small((s) => { s.add(halo({ color })); s.wait(1) }, options)).frame(0))[0]!.image.light!
        expect(await picture('#ff8000')).toBe(await picture('#ff8100'))
        expect((await picture('#ff8000')).color).not.toEqual((await picture('#ff4000')).color)
        // A white light on paper takes all channels alike, so its three numbers are those of a white light on black.
        expect([(await picture('#ffffff')).adds, (await picture('#ffffff', { look: 'paper', background: '#ffffff' })).adds]).toEqual([true, false])
    })

    it('is drawn where it is in the frame, and not where it is not', async () => {
        const count = async (x: number) => images((await small((s) => { s.add(halo({ radius: 30 }).at(x, 0)); s.wait(1) })).frame(0)).length
        expect([await count(-180), await count(120), await count(200)]).toEqual([1, 1, 0])
    })

    it('adds under a dark sky in a light look', async () => {
        const lit = await small((s) => { s.add(sky('night'), halo({ color: '#ffffff' })); s.wait(1) }, { look: 'paper', background: '#ffffff' })
        const plain = await small((s) => { s.add(sky('night')); s.wait(1) }, { look: 'paper', background: '#ffffff' })
        expect(mean(lit.frame(0))[0]! - mean(plain.frame(0))[0]!).toBeGreaterThan(20)
    })

    it.each([['midnight', '#000000'], ['paper', '#ffffff']] as const)('adds under a blue sky in %s, and takes ink under one that is nearly white', async (look, background) => {
        const kinds = async (colors: Parameters<typeof sky>[0]) => images((await small((s) => { s.add(sky(colors), halo()); s.wait(1) }, { look, background })).frame(0)).slice(1).map((op) => op.blend)
        expect(await kinds('day')).toEqual(['screen'])
        expect(await kinds('dusk')).toEqual(['screen'])
        expect(await kinds(['#f4f6fa', '#fffaf0'])).toEqual(['multiply'])
        expect(await kinds(['#e8dcc4', '#e8dcc4'])).toEqual(['multiply'])
    })

    it('takes ink on a cream background', async () => {
        for (const background of ['#e8dcc4', '#d8d8d8']) expect(images((await small((s) => { s.add(halo()); s.wait(1) }, { look: 'paper', background })).frame(0))[0]!.blend).toBe('multiply')
        expect(images((await small((s) => { s.add(halo()); s.wait(1) }, { look: 'paper', background: '#b0b0b0' })).frame(0))[0]!.blend).toBe('screen')
    })

    it('goes by what a sky looks like that is half clear for the whole film, and by the sky that it is cut out with', async () => {
        for (const [opacity, blend] of [[0.5, 'screen'], [0.1, 'multiply']] as const) {
            const half = await small((s) => { s.add(sky('night').opacity(opacity), halo(), particles('snow', { size: [3, 3], count: 300 })); s.wait(1) }, { look: 'paper', background: '#ffffff' })
            expect(images(half.frame(0.5))[1]!.blend).toBe(blend)
            expect(Math.max(...rings(half.frame(0.5)).map(({ alpha }) => alpha))).toBeGreaterThan(0.5)
        }
        const window = () => rect(100, 100, { fill: '#ffffff' })
        const cut = await small((s) => { s.add(sky(['#ffffff', '#f4f4f4']).matte(window()), halo()); s.wait(1) })
        expect(images(cut.frame(0))[1]!.blend).toBe('screen')
        const scene = await small((s) => { s.add(group(sky(['#ffffff', '#f4f4f4']), halo()).matte(window()), halo()); s.wait(1) })
        expect(images(scene.frame(0)).slice(1).map((op) => op.blend)).toEqual(['multiply', 'screen'])
    })

    it('does not jump while one sky fades over another, and neither do the particles', async () => {
        const built = await small((s) => {
            s.add(sky('night'), halo({ radius: 120 }), particles('snow', { count: 900, size: [3, 3] }).zIndex(1), particles('smoke', { count: 60, area: [300, 60] }).zIndex(2))
            s.play(fadeIn(sky(['#f4f6fa', '#fffaf0'])), { duration: 1, ease: linear })
        }, { look: 'paper', background: '#ffffff', width: 160, height: 90 })
        const frames = Array.from({ length: 62 }, (_, i) => i / 60).map((t) => mean(built.frame(t))[0]!)
        const steps = frames.slice(1).map((value, i) => value - frames[i]!)
        // The sky gets lighter by about 4 levels in each frame, and so does all that is in front of it.
        expect(Math.max(...steps)).toBeLessThan(6)
        expect(Math.min(...steps)).toBeGreaterThan(-1)
        // Half way, the snow is out: it was light before, and it is ink after.
        const alpha = (t: number) => Math.max(0, ...marks(built.frame(t)).map((op) => op.fillAlpha))
        expect(alpha(0)).toBeGreaterThan(0.5)
        expect(alpha(0.5)).toBeLessThan(0.05)
        expect(alpha(1)).toBeGreaterThan(0.5)
    })

    it('takes its colors from a look that fits the sky', async () => {
        const built = await small((s) => { s.add(sky('night'), particles('rain')); s.wait(1) }, { look: 'paper', background: '#ffffff' })
        for (const color of colors(built.frame(0.5))) expect(average(color.split(' ').map(Number))).toBeGreaterThan(170)
    })

    it('is behind or over the picture as a sky and a vignette, and the camera does not move them', async () => {
        const built = await small((s) => {
            s.add(vignette(), rect(40, 40, { fill: '#ff0000' }), sky('night'))
            s.play(to(s.camera, (c) => c.shift(900, 0).scale(3)), { duration: 1 })
        })
        for (const time of [0, 1]) {
            const ops = flatOps(built.frame(time).ops), place = (op: ImageOp) => [op.matrix[4], op.matrix[5], op.image.width * op.matrix[0]].map(Math.round)
            expect(place(ops[0] as ImageOp)).toEqual([0, 0, 320])
            expect((ops[0] as ImageOp).image.light!.sky).toBe(true)
            expect(place(ops.at(-1) as ImageOp)).toEqual([0, 0, 320])
            expect((ops.at(-1) as ImageOp).blend).toBe('multiply')
        }
        // Over a dark background, a shade has too few levels, so the background has grain under it.
        const flat = await small((s) => { s.add(vignette()); s.wait(1) }, { background: '#0b0c10' })
        expect(images(flat.frame(0)).map((op) => op.image.light!.grain ?? false)).toEqual([true, false])
    })

    it('is less under a spotlight that is not on it', async () => {
        const built = await underSpotlight()
        const shown = (time: number) => pixelsOf(built.frame(time))[(90 * 320 + 100) * 4]!
        expect(shown(1.9)).toBeLessThan(shown(0) * 0.6)
        expect(shown(1.9)).toBeGreaterThan(0)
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

    /** The first frame of one light: the pictures, with the size and the turn of each one. */
    const look = async (light: ReturnType<typeof halo>, time = 0) => images((await compile((s) => { s.add(light); s.wait(4) }, { bloom: 0, background: '#000000' })).frame(time)).map((op) => ({
        width: op.image.width * Math.hypot(op.matrix[0], op.matrix[1]), turn: Math.atan2(op.matrix[1], op.matrix[0]), bottom: op.matrix[5] + op.image.height * op.matrix[3], alpha: op.alpha, field: op.image.light!.field,
    }))

    it('does what its options say', async () => {
        expect((await look(halo({ radius: 130 })))[0]!.width).toBeCloseTo(260)
        expect((await look(halo({ strength: 0.2 })))[0]!.alpha / (await look(halo({ strength: 0.4 })))[0]!.alpha).toBeCloseTo(0.5)
        expect(await look(halo({ strength: 0 }))).toEqual([])
        // A beam goes in its direction, and it turns around its lamp.
        const [cone] = await look(beam({ direction: 0.4, strength: 0.3 })), [strong] = await look(beam({ strength: 0.6 }))
        expect([cone!.turn, strong!.turn]).toEqual([expect.closeTo(0.4), expect.closeTo(Math.PI / 2)])
        expect(cone!.alpha / strong!.alpha).toBeCloseTo(0.5)
        const lamp = beam().at(200, -300).rotate(0.7).scale(1.5)
        expect(lamp.toWorld(0, 0)).toEqual([expect.closeTo(200), expect.closeTo(-300)])
        expect((await look(lamp))[0]!.turn).toBeCloseTo(Math.PI / 2 + 0.7)
        // For the layout it is the box that it reaches.
        expect(beam({ length: 600, angle: 0.4 }).nextTo(rect(100, 100), 'down', 20).bounds().y).toBeCloseTo(70)
        // A spark has a flare, and it trembles.
        expect([(await look(spark())).length, (await look(spark({ flare: 0 }))).length]).toEqual([4, 2])
        const trembles = async (twinkle: number) => (await look(spark({ twinkle }), 0.2))[0]!.alpha - (await look(spark({ twinkle }), 0.5))[0]!.alpha
        expect(Math.abs(await trembles(1))).toBeGreaterThan(0.01)
        expect(await trembles(0)).toBe(0)
        // There is no light under a horizon, and there is a line on it.
        const lights = await look(horizon({ height: 300 }))
        expect(lights.map(({ bottom }) => Math.round(bottom))).toEqual([540, 540, 540])
    })

    it('has rays that drift, that have their own number and scatter, and that stay between two angles', async () => {
        const fields = async (options: Parameters<typeof rays>[0]) => (await look(rays(options))).map(({ field }) => field)
        const own = await fields({}), other = await fields({ seed: 1 }), more = await fields({ count: 70 })
        for (const layer of [1, 2]) {
            expect(own[layer]).not.toEqual(other[layer])
            expect(own[layer]).not.toEqual(more[layer])
        }
        expect((await look(rays(), 3))[1]!.turn).not.toBeCloseTo((await look(rays(), 0))[1]!.turn)
        for (const field of await fields({ from: -0.6, to: 0.6 })) {
            const size = Math.sqrt(field.length), side = (from: number) => average([...field].filter((_, i) => i % size >= from && i % size < from + size / 2))
            expect(side(0)).toBe(0)
            expect(side(size / 2)).toBeGreaterThan(0)
        }
    })

    it('keeps only the pictures that fit, and all that a frame and the one before it use', () => {
        let frame: number | null = null
        const kept = new Kept<{ size: number }>(10, ({ size }) => size, () => frame), make = (size: number) => () => ({ size })
        const first = kept.get('first', make(4)), second = kept.get('second', make(4))
        expect(kept.get('first', make(4))).toBe(first)
        kept.get('third', make(4))
        // The one that was not used for the longest time is gone.
        expect(kept.get('first', make(4))).toBe(first)
        expect(kept.get('second', make(4))).not.toBe(second)
        const use = (names: string[]) => names.map((name) => kept.get(name, make(4)))
        frame = 1
        const all = use(['a', 'b', 'c', 'd', 'e'])
        frame = 2
        kept.get('another', make(4))
        expect(use(['a', 'b', 'c', 'd', 'e']).map((value, i) => value === all[i])).toEqual([true, true, true, true, true])
        frame = 4
        kept.get('much later', make(4))
        expect(kept.get('a', make(4))).not.toBe(all[0])
    })

    it('has a limit for all of its pictures that does not grow with the film, and none for those of a frame', async () => {
        // Two pictures of these rays have more than two million samples.
        const changes = await compile((s) => { s.add(dynamic((time) => rays({ seed: Math.floor(time) }))); s.wait(7) }), light = (t: number) => images(changes.frame(t))[1]!.image.light
        const first = light(0)
        expect(light(0.5)).toBe(first)
        for (const t of [1, 2, 3, 4, 5]) light(t)
        expect(light(0)).not.toBe(first)
        const still = await compile((s) => { for (let seed = 0; seed < 6; seed++) s.add(rays({ seed })); s.wait(1) }), lights = (t: number) => images(still.frame(t)).map((op) => op.image.light)
        const before = lights(0), after = lights(0.5)
        expect(after.every((each, i) => each === before[i])).toBe(true)
    })

    it('says which option is wrong', () => {
        expect(() => halo({ strength: -1 })).toThrow('halo: strength is the value -1. Give a number such as 0.55, 0 or more')
        expect(() => spark({ twinkle: 5 })).toThrow('spark: twinkle is 5. Give a share from 0 to 1')
        expect(() => impact([0, 0], { sparks: 1e6 })).toThrow('impact: sparks is 1000000. Give a whole number from 0 to 50000')
        expect(() => sky([[0, '#000'], [60, '#fff']])).toThrow('sky: the place of color 1 is the value 60. Give shares of the height from 0 to 1, from top to bottom')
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
            s.play(impact([0, 0], { radius: 50 }))
            s.wait(3)
        })
        expect(built.frame(0.99).ops).toEqual([])
        expect(built.frame(1.3).ops.length).toBeGreaterThan(1)
        // The ring grows.
        const width = (t: number) => { const op = marks(built.frame(t)).find((each) => each.stroke)!; return Math.max(...op.path[0]!.p) - Math.min(...op.path[0]!.p) }
        expect(width(1.5)).toBeGreaterThan(width(1.1))
        expect(marks(built.frame(2.1)).length).toBeGreaterThan(3)
        expect(built.frame(5.5).ops).toEqual([])
        // What is over is not on the stage any more.
        expect(built.stage.root.children.map((node) => at(5.5, () => node.get('visible')))).toEqual(built.stage.root.children.map(() => false))
        expectPure(built, [1.1, 1.9, 1.95, 2.4])
    })

    it('is a flash with a core and rays, two rings and sparks, and a ring can be on a floor', async () => {
        const built = await small((s) => { s.play(impact([0, 0], { radius: 60, sparks: 70, flat: 0.35 })); s.wait(2) })
        const frame = built.frame(0.12), rings = marks(frame).filter((op) => op.stroke), lights = images(frame)
        expect(rings).toHaveLength(2)
        const box = (op: PathOp, from: number) => Math.max(...op.path[0]!.p.filter((_, i) => i % 2 === from)) - Math.min(...op.path[0]!.p.filter((_, i) => i % 2 === from))
        for (const ring of rings) expect(box(ring, 1) / box(ring, 0)).toBeCloseTo(0.35)
        // The light around it, the core, the flare in two directions, the three lights of the rays, and the glow of each ring.
        expect(lights).toHaveLength(9)
        expect(lights.filter((op) => op.image.light!.gain > 2 && op.alpha > 0.2)).toHaveLength(1)
        expect(marks(frame).filter((op) => op.fill).length).toBeGreaterThan(20)
        expect(marks((await small((s) => { s.play(impact([0, 0], { sparks: 0 })) })).frame(0.12)).filter((op) => op.fill)).toEqual([])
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

    it('keeps speed lines on the screen, and they go where they are told to', async () => {
        const built = await many('speed', {}, (s) => { s.play(to(s.camera, (c) => c.shift(4000, 0)), { duration: 1 }); s.wait(1) })
        const out = rings(built.frame(2))
        expect(out.length).toBeGreaterThan(50)
        expect(out.filter(({ x }) => x < 960).length / out.length).toBeGreaterThan(0.3)
        expect(out.filter(({ x }) => x > 960).length / out.length).toBeGreaterThan(0.3)
        for (const { width, height } of rings((await many('speed', { direction: 0 })).frame(1))) expect(width).toBeGreaterThan(height * 3)
    })

    it('has rain that is as dense at the edge of the frame as in the middle, also for a near camera', async () => {
        const built = await many('rain', { count: 4000 }, (s) => { s.camera.scale(3); s.wait(2) })
        const row = (from: number, to: number) => average([0.5, 1, 1.5].map((t) => rings(built.frame(t)).filter(({ y, height }) => y - height / 2 < to && y + height / 2 > from).length))
        expect(row(1040, 1070) / row(520, 550)).toBeGreaterThan(0.85)
        expect(row(1040, 1070) / row(520, 550)).toBeLessThan(1.15)
    })

    it.each<[string, ParticleName, ParticleOptions, ParticleOptions, (list: ReturnType<typeof rings>) => number, number]>([
        ['gravity', 'sparks', { fire: 0, gravity: 0 }, { fire: 0, gravity: 900 }, (list) => average(list.map(({ y }) => y)), 40],
        ['no gravity', 'sparks', { fire: 0, gravity: -900 }, { fire: 0, gravity: 0 }, (list) => average(list.map(({ y }) => y)), 40],
        ['wind', 'sparks', { fire: 0, wind: 0 }, { fire: 0, wind: 600 }, (list) => average(list.map(({ x }) => x)), 40],
        ['wind in a field', 'rain', { speed: 0, wind: 0 }, { speed: 0, wind: 1500 }, (list) => list.length, 100],
        ['spread', 'embers', { area: [0, 0], spread: 0 }, { area: [0, 0], spread: 3 }, (list) => Math.max(...list.map(({ x }) => x)) - Math.min(...list.map(({ x }) => x)), 150],
        ['size', 'embers', { size: 4 }, { size: [40, 40] }, (list) => Math.max(...list.filter(({ soft }) => !soft).map(({ width }) => width)), 20],
        ['size in a field', 'stars', { size: 2 }, { size: [30, 30] }, (list) => Math.min(...list.map(({ width }) => width)), 2],
        ['life', 'sparks', { fire: 0, life: [0.1, 1] }, { fire: 0, life: [1, 1] }, (list) => list.length, 30],
        ['count', 'snow', { count: 50 }, { count: 500 }, (list) => list.length, 300],
    ])('does what its options say: %s', async (_name, preset, less, more, measure, atLeast) => {
        const value = async (options: ParticleOptions) => measure(rings((await many(preset, options)).frame(0.6)))
        expect(await value(more) - await value(less)).toBeGreaterThan(atLeast)
    })

    it('moves at its speed, and air stops what flies', async () => {
        const stars = await many('stars', { speed: [100, 100], direction: 0, twinkle: 0 }), xs = (t: number) => rings(stars.frame(t)).filter(({ x, width }) => x > 100 && x < 1800 && width < 6).map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`)
        const later = new Set(xs(1.5)), moved = xs(1).map((place) => `${(Number(place.split(' ')[0]) + 50).toFixed(1)} ${place.split(' ')[1]}`).filter((place) => Number(place.split(' ')[0]) < 1800)
        expect(moved.filter((place) => later.has(place)).length / moved.length).toBeGreaterThan(0.9)
        const sparks = await many('sparks', { fire: 0, speed: [1000, 1000], gravity: 0, life: [3, 3] })
        const way = (t: number) => Math.max(...rings(sparks.frame(t)).map(({ x, y }) => Math.hypot(x - 960, y - 540)))
        expect(way(0.2)).toBeGreaterThan(120)
        expect(way(2)).toBeLessThan(500)
    })

    it('blinks as much as it is told to', async () => {
        const still = await many('stars', { twinkle: 0 }), blinks = await many('stars')
        expect(frameToSvg(still.frame(1))).toBe(frameToSvg(still.frame(1.4)))
        expect(frameToSvg(blinks.frame(1))).not.toBe(frameToSvg(blinks.frame(1.4)))
        // The bright ones have a flare.
        expect(rings(still.frame(1)).filter(({ width, height }) => width > height * 4).length).toBeGreaterThan(4)
    })

    it('has the colors that it is given, and cools through them', async () => {
        expect(colors((await many('snow', { color: ['#ff0000', '#00ff00'] })).frame(1)).sort()).toEqual(['0 255 0', '255 0 0'])
        expect(colors((await many('embers', { color: ['#ff0000', '#00ff00', '#0000ff'] })).frame(3))).toHaveLength(3)
        expect(colors((await many('confetti', { fire: 0 })).frame(0.5)).length).toBeGreaterThan(9)
        const built = await compile((s) => { const snow = s.add(particles('snow')); s.play(recolor(snow, '#00ff00')); s.wait(1) })
        expect(colors(built.frame(1.8))).toEqual(['0 255 0'])
    })

    it('has confetti that turn in the air and do not add their color to what is behind them', async () => {
        const built = await many('confetti', { fire: 0, count: 1, spread: 0, seed: 2 })
        const piece = (t: number) => rings(built.frame(t))[0]!
        expect(piece(0.3).corners).toBe(4)
        expect(new Set([0.3, 0.35, 0.4, 0.45].map((t) => piece(t).turn.toFixed(2))).size).toBe(4)
        expect((await many('confetti', { fire: 0 })).frame(0.5).ops.map((op) => op.blend)).not.toContain('screen')
    })

    it('has smoke and mist that show, that move, and that fill the width of the picture', async () => {
        const smoke = await small((s) => { s.add(particles('smoke')); s.wait(6) })
        expect(mean(smoke.frame(4))[0]).toBeGreaterThan(1)
        const mist = await many('mist'), boxes = (t: number) => images(mist.frame(t)).map((op) => [op.matrix[4], op.matrix[4] + op.image.width * op.matrix[0]] as const)
        expect(boxes(3)).not.toEqual(boxes(3.5))
        for (const t of [0, 2, 5]) {
            expect(Math.min(...boxes(t).map(([from]) => from))).toBeLessThanOrEqual(0)
            expect(Math.max(...boxes(t).map(([, to]) => to))).toBeGreaterThanOrEqual(1920)
        }
        const gone = await small((s) => { const cloud = s.add(particles('mist')); s.play(to(cloud, (n) => n.scale(0)), { duration: 1 }); s.wait(1) })
        expect(gone.frame(1.5).ops).toEqual([])
    })

    it('covers what is behind it when its color is nearly black or its blend takes away', async () => {
        const dusk = async (preset: ParticleName, options: ParticleOptions, blend: 'normal' | 'multiply' = 'normal') => mean((await small((s) => { s.add(sky(['#806040', '#806040']), particles(preset, { count: 200, ...options }).set('blend', blend)); s.wait(6) })).frame(3))[0]!
        const bare = 128
        expect(await dusk('smoke', { area: [300, 60] })).toBeGreaterThan(bare + 4)
        expect(await dusk('smoke', { area: [300, 60], color: '#111111' })).toBeLessThan(bare - 4)
        expect(await dusk('smoke', { area: [300, 60], color: '#888888' }, 'multiply')).toBeLessThan(bare - 4)
        expect(await dusk('mist', { count: 2, color: '#888888' }, 'multiply')).toBeLessThan(bare - 1)
        expect(await dusk('snow', { size: [6, 6], color: '#000000' })).toBeLessThan(bare - 1)
    })

    it('shows as much as its kind and its node say', async () => {
        const rain = await many('rain', { count: 3000 })
        expect(Math.max(...rings(rain.frame(1)).map(({ alpha }) => alpha))).toBeLessThan(0.67)
        // In a box, a mark fades before it leaves one side and comes back on the other.
        const box = await many('snow', { area: [600, 400], count: 4000, size: [2, 2] }), list = rings(box.frame(1)), edge = list.filter(({ y }) => Math.abs(y - 540) > 190), middle = list.filter(({ y }) => Math.abs(y - 540) < 60)
        expect(average(edge.map(({ alpha }) => alpha)) / average(middle.map(({ alpha }) => alpha))).toBeLessThan(0.6)
    })

    it('comes drop by drop and goes drop by drop', async () => {
        const built = await compile((s) => {
            const rain = particles('rain')
            s.wait(1)
            s.play(rain.start())
            s.wait(2)
            s.play(rain.stop())
            s.wait(3)
        })
        const count = (t: number) => rings(built.frame(t)).length
        expect(count(0.9)).toBe(0)
        expect(count(1.5)).toBeGreaterThan(50)
        expect(count(1.5)).toBeLessThan(count(2.9) * 0.75)
        expect(count(3.3)).toBeGreaterThan(50)
        expect(count(5)).toBe(0)
    })

    it('does not change at a second start or a second stop', async () => {
        const at = async (twice: boolean) => {
            const built = await compile((s) => {
                const embers = particles('embers', { area: [0, 0], life: 1 })
                s.play(embers.start())
                s.wait(1)
                if (twice) s.play(embers.start())
                s.wait(1)
                s.play(embers.stop())
                s.wait(1)
                if (twice) s.play(embers.stop())
                s.wait(1)
            })
            return [1.5, 2.5, 3.1, 3.9].map((t) => rings(built.frame(t)).length)
        }
        expect(await at(true)).toEqual(await at(false))
        const never = await compile((s) => {
            const embers = particles('embers', { area: [0, 0], life: 1 })
            s.play(embers.start())
            s.play(embers.stop())
            s.wait(3)
        })
        expect([0.5, 2].map((t) => rings(never.frame(t)).length)).toEqual([0, 0])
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
        // A second burst is another one.
        const twice = await many('sparks', { fire: [1, 3], gravity: 0 })
        expect(rings(twice.frame(3.25)).length).toBeGreaterThan(60)
        expect(rings(twice.frame(3.25)).map(({ x }) => x.toFixed(1))).not.toEqual(rings(twice.frame(1.25)).map(({ x }) => x.toFixed(1)))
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

    it('carries its marks on a little in the direction of the node that it follows', async () => {
        const built = await many('embers', { follow: (time: number) => [time * 5000 - 5000, 0] as const, life: [0.3, 0.3], speed: 0, gravity: 0, count: 400 }, (s) => s.wait(2))
        // With no drift, the last mark would be 1500 pixels behind.
        const behind = Math.max(...rings(built.frame(1.1)).map(({ x }) => 960 + 500 - x))
        expect(behind).toBeGreaterThan(900)
        expect(behind).toBeLessThan(1380)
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

    const lit = (lamp: ReturnType<typeof halo>, more: (s: Stage) => void = (s) => s.wait(1), add = true): Promise<CompiledFilm> => compile((s) => {
        if (add) s.add(lamp)
        s.add(particles('dust', { lit: lamp, count: 400, speed: [0, 0], twinkle: 0 }))
        more(s)
    }, { bloom: 0 })

    it('is as bright as the light at its place', async () => {
        const down = rings((await lit(beam({ length: 800, angle: 0.4 }).at(0, -400))).frame(0.5))
        expect(down.length).toBeGreaterThan(60)
        // The beam goes down: the dust is in the cone, and not beside it near the lamp.
        for (const { x, y } of down) expect(Math.abs(x - 960)).toBeLessThan(70 + Math.max(0, y - 140) * 0.3)
        expect(Math.min(...down.map(({ y }) => y))).toBeGreaterThan(80)
        const aside = rings((await lit(beam({ length: 800, angle: 0.4, direction: 0 }).at(-400, 0))).frame(0.5))
        expect(aside.length).toBeGreaterThan(60)
        for (const { x, y } of aside) expect(Math.abs(y - 540)).toBeLessThan(70 + Math.max(0, x - 560) * 0.3)
        // A light of a usual strength shows its brightest dust whole.
        const brightest = (list: typeof down) => Math.max(...list.filter(({ soft, y }) => !soft && y > 260).map(({ alpha }) => alpha))
        expect(brightest(down)).toBeGreaterThan(0.6)
        const faint = rings((await lit(beam({ length: 800, angle: 0.4, strength: 0.05 }).at(0, -400))).frame(0.5))
        expect(brightest(faint)).toBeLessThan(0.2)
    })

    it('goes dark with its light, and stays in the air while the light turns', async () => {
        const lamp = () => beam({ length: 800, angle: 0.4 }).at(0, -400)
        expect(rings((await lit(lamp(), undefined, false)).frame(0.5))).toEqual([])
        const fades = await lit(lamp(), (s) => { s.wait(0.5); s.play(fadeOut(s.root.children[0]!), { duration: 1, ease: linear }); s.wait(1) })
        const sum = (t: number) => rings(fades.frame(t)).reduce((all, { alpha }) => all + alpha, 0)
        expect(sum(1.4)).toBeLessThan(sum(0.2) * 0.6)
        expect(rings(fades.frame(2))).toEqual([])
        // A lamp that turned shows the dust that is there, and not the dust that it showed before.
        const places = async (turn: number) => rings((await lit(lamp(), (s) => { s.play(to(s.root.children[0]!, (n) => n.rotate(turn)), { duration: 1 }) })).frame(1)).map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`)
        const before = await places(0.001), after = await places(0.2), same = after.filter((place) => before.includes(place)).length / after.length
        expect(same).toBeGreaterThan(0.15)
        expect(same).toBeLessThan(0.8)
    })

    it('is lit in its own area, in a group that moves, and in a drawing that is made again on each frame', async () => {
        const boxed = rings((await compile((s) => {
            const lamp = s.add(halo({ radius: 150 }).at(400, 0))
            s.add(particles('snow', { lit: lamp, area: [800, 400], count: 3000 }).at(200, 0))
            s.wait(1)
        }, { bloom: 0 })).frame(0.5))
        expect(boxed.length).toBeGreaterThan(200)
        for (const { x, y } of boxed) expect(Math.hypot(x - 1360, y - 540)).toBeLessThan(165)
        const places = async (build: (dust: ReturnType<typeof particles>, s: Stage) => void) => rings((await compile((s) => {
            const lamp = s.add(beam({ length: 600, angle: 0.4 }).at(-300, -400))
            build(particles('dust', { lit: lamp, count: 600 }), s)
            s.wait(1)
        }, { bloom: 0 })).frame(0.5)).map(({ x, y }) => `${x.toFixed(0)} ${y.toFixed(0)}`)
        const plain = await places((dust, s) => s.add(dust)), moved = await places((dust, s) => s.add(group(dust).at(500, 0).scale(2).rotate(1)))
        expect(moved.filter((place) => plain.includes(place)).length).toBeGreaterThan(plain.length * 0.9)
        for (const turn of [0, 1]) {
            const drawn = await compile((s) => {
                s.add(dynamic(() => {
                    const lamp = beam({ length: 600, angle: 0.4 }).at(-300, -400), dust = particles('dust', { lit: lamp, count: 600 })
                    return turn ? [dust, lamp] : group(lamp, dust)
                }).at(100, 0))
                s.wait(1)
            }, { bloom: 0 })
            const found = rings(drawn.frame(0.5))
            expect(found.length).toBeGreaterThan(plain.length * 0.8)
            for (const { x } of found) expect(Math.abs(x - 760)).toBeLessThan(150)
        }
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

    it('copies its own streams', async () => {
        const built = await compile((s) => {
            const embers = s.add(particles('embers', { area: [0, 0], life: 1, stream: [0, 1] }).at(-600, 0))
            const copy = embers.clone().at(600, 0)
            s.wait(3)
            s.play(copy.start())
            s.wait(1)
        }, { bloom: 0 })
        const found = rings(built.frame(3.9))
        expect(found.length).toBeGreaterThan(40)
        expect(Math.min(...found.map(({ x }) => x))).toBeGreaterThan(1200)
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
        [() => particles('dust', { area: [0, 0] }), 'particles: area is the list [0, 0], and dust fills an area. Give a width and a height of more than 0'],
        [() => particles('sparks', { fire: true as never }), 'particles: fire is the value true. Give a time of the film in seconds, or a list of times'],
        [() => particles('embers', { stream: ['a', 'b'] as never }), 'particles: stream is a list. Give the times of the film'],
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

describe('the film check of room', () => {
    it.each(['dust', 'snow', 'rain', 'stars', 'speed', 'embers'] as const)('does not take %s for the content of a frame', async (preset) => {
        const built = await compile((s) => {
            s.add(text('A corner', { size: 60 }).at(-700, -400), particles(preset), halo())
            s.wait(4)
        })
        expect((await checkFilm(built, { emptySpace: 0.5, emptySeconds: 2 })).diagnostics.map((entry) => entry.code)).toEqual(['film.empty_space'])
    })
})

describe('the painters', () => {
    /** A context that keeps what it is told. */
    function recorder(log: string[], format = {}): Record<string, unknown> {
        const state: Record<string, unknown> = { globalCompositeOperation: 'source-over', canvas: { width: 320, height: 180 }, imageSmoothingEnabled: true, getContextAttributes: () => format }
        for (const call of ['clearRect', 'fillRect', 'setTransform', 'save', 'transform', 'clip', 'setLineDash', 'stroke']) state[call] = () => {}
        state['restore'] = () => { state['imageSmoothingEnabled'] = true; state['globalCompositeOperation'] = 'source-over' }
        state['fill'] = () => log.push('fill')
        state['drawImage'] = (source: { width: number; height: number; float?: boolean }) => log.push(`${source.float ? 'floats' : 'bytes'} ${source.width}x${source.height} ${state['globalCompositeOperation']} ${state['imageSmoothingEnabled'] ? 'smooth' : 'nearest'} at ${(state['globalAlpha'] as number).toFixed(2)}`)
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
    const scope = globalThis as { Path2D?: unknown; OffscreenCanvas?: unknown; ImageData?: unknown; Float16Array?: unknown }
    const paint = (frame: Frame, scale: number, format = {}): string[] => {
        const saved = [scope.Path2D, scope.OffscreenCanvas, scope.ImageData, scope.Float16Array], log: string[] = []
        scope.Path2D = class { moveTo() {} lineTo() {} bezierCurveTo() {} closePath() {} }
        scope.OffscreenCanvas = Canvas
        scope.ImageData = class { constructor(public data: unknown) {} }
        // Node.js 22 has no half floats. A browser that has them is the case here.
        scope.Float16Array = Float32Array
        try {
            paintFrame(recorder(log, format) as never, frame, scale)
        } finally {
            [scope.Path2D, scope.OffscreenCanvas, scope.ImageData, scope.Float16Array] = saved
        }
        return log
    }

    it('paints a path of hundreds of dots in parts, and as one path where parts that overlap would add up', async () => {
        const points = Array.from({ length: 490 }, (_, i) => [i - 240, 0] as const)
        const fills = async (style: Parameters<typeof dots>[1], blend: 'normal' | 'screen' = 'normal') => paint((await small((s) => { s.add(dots(points, style).set('blend', blend)); s.wait(1) })).frame(0), 1).length
        expect(await fills({})).toBe(11)
        expect(await fills({ opacity: 0.5 })).toBe(1)
        expect(await fills({ fill: 'rgba(255, 0, 0, 0.5)' })).toBe(1)
        expect(await fills({}, 'screen')).toBe(1)
    })

    it('gives a light the pixels of its output, and half floats where the canvas has them', async () => {
        const built = await compile((s) => { s.add(halo({ radius: 400 })); s.wait(1) })
        const frame = built.frame(0)
        const columns = (line: string) => Number(/(\d+)x/.exec(line)![1])
        const [small1] = paint(frame, 1), [large] = paint(frame, 2)
        expect(small1).toMatch(/^bytes .* screen nearest at /)
        expect(columns(large!)).toBeGreaterThan(columns(small1!) * 1.6)
        // The samples of the light, for any size of the output, with no grain.
        const floats = paint(frame, 2, { colorType: 'float16' })
        expect(floats).toEqual(paint(frame, 1, { colorType: 'float16' }))
        expect(floats[0]).toMatch(/^floats .* screen smooth at /)
        // The SVG of a still at 4K has the pixels of 4K.
        const size = (detail: number) => frameToSvg(frame, { detail }).length
        expect(size(2)).toBeGreaterThan(size(1) * 2)
    })

    it('paints less of a light that is dim', async () => {
        const built = await underSpotlight(), alpha = (time: number) => Number(paint(built.frame(time), 1).find((line) => line.startsWith('bytes'))!.split(' at ')[1])
        expect(alpha(1.9)).toBeLessThan(alpha(0) * 0.6)
    })

    it('gives a still at 4K the pixels of 4K, and knows a frame with a light again', async () => {
        const built = await compile((s) => { s.add(halo({ radius: 400 })); s.wait(1) })
        const job = (width: number, time = 0) => framesToJob([built.frame(time)], width, () => [0, 0, 0])
        expect(job(3840).svgs[0]!.length).toBeGreaterThan(job(1920).svgs[0]!.length * 2)
        expect(sameRasterJob(job(1920), job(1920, 0.5))).toBe(true)
    })

    it('sends a light to the browser and back as it is', async () => {
        const built = await compile((s) => { s.add(sky('night'), halo(), particles('mist')); s.wait(1) })
        const frame = built.frame(0)
        const sent = decodeGpuJob(encodeGpuJob({ frames: [frame], width: 1920, height: 1080, dither: false }).buffer as ArrayBuffer) as unknown as { frames: Frame[] }
        expect(frameToSvg(sent.frames[0]!)).toBe(frameToSvg(frame))
        expect(images(sent.frames[0]!)[0]!.image.light!.field).toEqual(images(frame)[0]!.image.light!.field)
    })
})
