import { afterAll, describe, expect, it } from 'vitest'
import { paintFrame, type DrawOp, type Frame, type LayerOp, type PathOp } from '../src/stage/display'
import { matchingGpuPixels } from '../src/stage/gpu-selection'
import type { Gradient } from '../src/stage/color'
import { rectPath, type Path } from '../src/stage/geometry'
import { RasterPool, framesToJob } from '../src/stage/raster'
import { composeFrame, measureRounding, withoutRounding, type DrawPart } from '../src/stage/gpu-rounding'

const SIZE = 64
const pool = new RasterPool(2)
afterAll(() => pool.close())
const draw: DrawPart = (of, part, width, height) => pool.run(framesToJob([of], width, () => [0, 0, 0], height, false, part))

const mark = (change: Partial<PathOp> = {}): PathOp => {
    const path = change.path ?? rectPath(8, 8, 48, 48)
    return {
        kind: 'path', path, strokePath: path, fill: [255, 217, 160, 1], fillAlpha: 1, stroke: null, strokeAlpha: 0, strokeWidth: 0,
        cap: 'round', join: 'round', dash: null, dashOffset: 0, glow: 0, glowColor: null, blend: 'normal', ...change,
    }
}
/** The picture of the CPU, in bytes. */
const cpuOf = (of: Frame, size = SIZE) => pool.run(framesToJob([of], size, () => [0, 0, 0], size, false))
const all = rectPath(-10, -10, 100, 100)
const frame = (ops: readonly DrawOp[], change: Partial<Frame> = {}): Frame => ({ width: SIZE, height: SIZE, background: '#0b0c10', bloom: 0, dark: true, ops, ...change })
/** The color of the pixel of the composed picture at a place of the frame. */
const colorAt = ({ width, light }: { width: number; light: Float32Array }, x: number, y: number) => [...light.slice((y / 4 * width + x / 4) * 4, (y / 4 * width + x / 4) * 4 + 3)]
const solid = (color: readonly number[], size = SIZE): Uint8Array => Uint8Array.from({ length: size * size * 4 }, (_, i) => i % 4 === 3 ? 255 : Math.round(color[i % 4]!))

/** A halo that is brightest in the middle. */
const halo: Gradient = { type: 'radial', center: [32, 32], radius: 30, stops: [[0, [242, 184, 75, 0.1]], [1, [242, 184, 75, 0]]] }
const pixels = { width: 2, height: 2, data: new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 128, 255, 255, 255, 255]) }
const gray = { width: 2, height: 2, data: new Uint8ClampedArray([60, 70, 80, 255, 80, 70, 60, 255, 70, 60, 80, 255, 60, 80, 70, 255]) }
const clip: readonly Path[] = [rectPath(0, 0, 32, 64)]
const layer = (ops: readonly DrawOp[], change: Partial<LayerOp> = {}): LayerOp => ({ kind: 'layer', ops, alpha: 1, blend: 'normal', blur: 0, matte: null, ...change })
/** Soft marks of few levels, because the blur of resvg is not a Gaussian. */
const dim = [mark({ fill: [60, 70, 90, 1] }), mark({ path: rectPath(20, 0, 20, 40), fill: [90, 60, 50, 1], fillAlpha: 0.6 })]

describe('a frame composed in floats', () => {
    it.each<[string, readonly DrawOp[], Partial<Frame>?]>([
        ['an opaque mark, and one that is outside the frame', [mark(), mark({ path: rectPath(200, 8, 20, 20) })]],
        ['an opacity and the alpha of a color', [mark({ fillAlpha: 0.5, fill: [255, 217, 160, 0.6] })]],
        ['opaque marks under and over a translucent one', [mark({ path: rectPath(0, 0, 40, 40), fill: [75, 184, 242, 1] }), mark({ fillAlpha: 0.5 }), mark({ path: rectPath(30, 30, 20, 60), fill: [255, 107, 107, 1] })]],
        ['a gradient with alpha', [mark({ fill: { ...halo, stops: [[0, [242, 184, 75, 0.9]], [1, [75, 184, 242, 0.2]]] }, fillAlpha: 0.7 })]],
        ['a stroke with a gradient', [mark({ fill: null, stroke: { type: 'linear', from: [0, 0], to: [64, 0], stops: [[0, [255, 0, 0, 0.8]], [1, [0, 0, 255, 0.3]]] }, strokeAlpha: 1, strokeWidth: 14 })]],
        ['a fill and a stroke at part opacity', [mark({ fillAlpha: 0.5, stroke: [75, 184, 242, 1], strokeAlpha: 0.5, strokeWidth: 12 })]],
        ...(['screen', 'multiply', 'overlay'] as const).map(blend => [`a fill and a stroke with the blend ${blend}`, [mark({ path: all, fill: [120, 90, 160, 1] }), mark({ blend, fillAlpha: 0.6, stroke: [75, 184, 242, 1], strokeAlpha: 0.8, strokeWidth: 12 })]] as [string, DrawOp[]]),
        ['a glow of a stroke on a dark look', [mark({ fill: null, stroke: [255, 217, 160, 1], strokeAlpha: 0.8, strokeWidth: 4, glow: 20 })]],
        ['a glow of its own color on a light look', [mark({ fillAlpha: 0.9, glow: 24, glowColor: [40, 90, 200, 0.8] })], { dark: false, background: '#f7f3ea' }],
        ['an image at part opacity with a blend', [{ kind: 'image', image: { src: '', width: 40, height: 40, pixels }, matrix: [1, 0, 0, 1, 12, 12], alpha: 0.6, blend: 'screen' } as unknown as DrawOp]],
        ['a clip', [mark({ fillAlpha: 0.5, clips: clip })]],
        ['a layer at part opacity with a blend', [mark({ path: all, fill: [90, 60, 120, 1] }), layer([mark(), mark({ path: rectPath(0, 0, 40, 40), fill: [75, 184, 242, 1] })], { alpha: 0.5, blend: 'screen' })]],
        ['a layer in a layer, in a clip', [layer([layer([mark({ fillAlpha: 0.5 })], { alpha: 0.7 }), mark({ path: rectPath(0, 40, 64, 20), fill: [75, 184, 242, 1] })], { alpha: 0.8, clips: clip })]],
        ['a layer with a fine blur', [layer(dim, { blur: 1.5 })]],
        ['a layer with a wide blur', [layer([...dim, mark({ path: rectPath(-30, 10, 25, 25), fill: [90, 90, 60, 1] })], { blur: 7 })]],
        ['a blur that brings in a mark from outside', [layer([mark({ path: rectPath(-70, -40, 52, 140) }), mark({ fill: [60, 70, 90, 1] })], { blur: 10 })]],
        ['a blur that starts from the background, over another mark', [mark({ path: rectPath(17, 17, 30, 30) }), layer([mark({ path: rectPath(24, 24, 16, 16), fill: [50, 50, 60, 1] })], { blur: 5, under: 0 })]],
        ['a picture in a blurred layer', [layer([{ kind: 'image', image: { src: '', width: 40, height: 40, pixels: gray }, matrix: [1, 0, 0, 1, 12, 12], alpha: 1 } as unknown as DrawOp], { blur: 5, alpha: 0.8 })]],
        ['a matte', [layer([mark({ path: all })], { matte: { ops: [mark({ fillAlpha: 0.6 })], invert: false } })]],
        ['an inverted matte over a blur', [layer(dim, { blur: 1.5, matte: { ops: [mark({ path: rectPath(0, 0, 30, 64) })], invert: true } })]],
        ['no background', [mark({ fillAlpha: 0.5 }), mark({ fillAlpha: 0.5, fill: [75, 184, 242, 1], path: rectPath(20, 20, 40, 40) })], { background: null }],
    ])('is the picture of the CPU where little is rounded: %s', async (_, ops, change) => {
        const of = frame(ops, change), [composed, cpu] = await Promise.all([composeFrame(of, SIZE, SIZE, draw), cpuOf(of)])
        let worst = 0, drawn = 0
        for (let y = 0; y < SIZE; y += 4) for (let x = 0; x < SIZE; x += 4) for (const [c, value] of colorAt(composed, x, y).entries()) {
            worst = Math.max(worst, Math.abs(value - cpu[(y * SIZE + x) * 4 + c]!))
            drawn = Math.max(drawn, Math.abs(value - (change?.background === '#f7f3ea' ? 247 : 11)))
        }
        expect(worst).toBeLessThan(3)
        expect(drawn).toBeGreaterThan(10)
    })

    it('has no rounding in many layers, and the picture of the CPU has', async () => {
        const layers = 40, alpha = 0.01, page = [11, 12, 16], light = [255, 217, 160]
        const of = frame(Array.from({ length: layers }, () => mark({ path: all, fillAlpha: alpha })))
        const want = light.map((level, c) => level + (page[c]! - level) * (1 - alpha) ** layers)
        const [composed, rounding, cpu] = await Promise.all([composeFrame(of, SIZE, SIZE, draw), measureRounding(of, SIZE, SIZE, draw), cpuOf(of)])
        for (const [c, level] of colorAt(composed, 32, 32).entries()) expect(level).toBeCloseTo(want[c]!, 1)
        expect(Math.abs(cpu[1]! - want[1]!)).toBeGreaterThan(20)
        const without = (half: Uint8Array) => withoutRounding(cpu, half, SIZE, rounding)
        expect(matchingGpuPixels(cpu, solid(want), SIZE)).toBe(false)
        expect(matchingGpuPixels(without(solid(want)), solid(want), SIZE, 0.6)).toBe(true)
        // Half floats can be a little too dark after 40 writes, and not too bright. A lost layer is another picture.
        expect(matchingGpuPixels(without(solid(want.map(level => level - 0.5))), solid(want.map(level => level - 0.5)), SIZE, 0.6)).toBe(true)
        for (const by of [3, -4]) expect(matchingGpuPixels(without(solid(want.map(level => level + by))), solid(want.map(level => level + by)), SIZE, 1.8)).toBe(false)
    })

    it('blurs with a Gaussian, and the CPU does not', async () => {
        const size = 256, sigma = 12, edge = 100.3, of: Frame = { ...frame([layer([mark({ path: rectPath(edge, -200, 400, 700), fill: [220, 220, 220, 1] })], { blur: sigma })], { background: '#000000' }), width: size, height: size }
        const [composed, cpu] = await Promise.all([composeFrame(of, size, size, draw), cpuOf(of, size)])
        // The share of a Gaussian that is past the edge, from a sum.
        const want = (x: number) => { let part = 0, all = 0; for (let k = -60; k <= 60; k += 0.1) { const weight = Math.exp(-(k * k) / (2 * sigma * sigma)); all += weight; if (x + 0.5 + k > edge) part += weight } return 220 * part / all }
        let worst = 0, cpuWorst = 0
        for (let x = 64; x < 144; x += 4) {
            worst = Math.max(worst, Math.abs(colorAt(composed, x, 128)[0]! - want(x)))
            cpuWorst = Math.max(cpuWorst, Math.abs(cpu[(128 * size + x) * 4]! - want(x)))
        }
        expect(worst).toBeLessThan(0.8)
        expect(cpuWorst).toBeGreaterThan(1.5)
    })

    it('draws a part of a frame with the pictures of the whole frame', () => {
        const light = { kind: 'image', image: { src: '', width: 64, height: 64, light: { key: 'part', width: 2, height: 2, field: Float32Array.of(1, 0, 0, 1), color: [1, 1, 1], adds: true, gain: 1 } }, matrix: [1, 0, 0, 1, 0, 0], alpha: 1, blend: 'screen' } as unknown as DrawOp
        const hrefOf = (view?: { x: number; y: number; width: number; height: number }) => framesToJob([frame([light])], view ? 64 : 128, () => [0, 0, 0], undefined, false, view).svgs[0]!.match(/href="([^"]+)"/)![1]
        expect(hrefOf({ x: 16, y: 0, width: 32, height: 16 })).toBe(hrefOf())
        expect(framesToJob([frame([light])], 64, () => [0, 0, 0], undefined, false, { x: 16, y: 0, width: 32, height: 16 }).height).toBe(32)
    })

    it('has no rounding in a blurred layer', async () => {
        // Over all of the frame, a blur changes nothing but the edges. The CPU rounds the marks in it.
        const of = frame([layer(Array.from({ length: 40 }, () => mark({ path: rectPath(-60, -60, 190, 190), fillAlpha: 0.01 })), { blur: 4, under: 0 })])
        const want = [255, 217, 160].map((level, c) => level + ([11, 12, 16][c]! - level) * 0.99 ** 40)
        const [composed, cpu] = await Promise.all([composeFrame(of, SIZE, SIZE, draw), cpuOf(of)])
        for (const [c, level] of colorAt(composed, 32, 32).entries()) expect(Math.abs(level - want[c]!)).toBeLessThan(0.6)
        expect(Math.abs(cpu[(32 * SIZE + 32) * 4 + 1]! - want[1]!)).toBeGreaterThan(20)
    })

    it('refuses a layer without its blur, its matte, its blend or its place', async () => {
        const large = 256, light = (at: number): DrawOp => mark({ path: rectPath(at, 40, 60, 90), fill: [200, 160, 90, 1] }), under = mark({ path: rectPath(0, 70, 256, 60), fill: [60, 80, 140, 1] })
        const scene = (change: Partial<LayerOp>, at = 60): Frame => ({ ...frame([under, layer([light(at), light(at + 80)], { blur: 9, blend: 'screen', alpha: 0.8, matte: { ops: [mark({ path: rectPath(30, 30, 160, 70) })], invert: false }, ...change })]), width: large, height: large })
        const right = scene({}), [rounding, cpu] = await Promise.all([measureRounding(right, large, large, draw), cpuOf(right, large)])
        const passes = (picture: Uint8Array) => matchingGpuPixels(withoutRounding(cpu, picture, large, rounding), picture, large, 1.8, true)
        expect(passes(cpu)).toBe(true)
        for (const wrong of [scene({ blur: 0 }), scene({ blur: 18 }), scene({ matte: null }), scene({ matte: { ...right.ops.map((op) => (op as LayerOp).matte)[1]!, invert: true } }), scene({ blend: 'normal' }), scene({ blend: 'multiply' }), scene({ alpha: 1 }), scene({}, 80), { ...right, ops: [under] }]) expect(passes(await cpuOf(wrong, large))).toBe(false)
    })

    it.each([0, 1.5, 9])('refuses a layer with another picture, with a blur of %s', async (blur) => {
        const large = 256, picture = (data: readonly number[], x = 60): DrawOp => ({ kind: 'image', image: { src: '', width: 120, height: 120, pixels: { width: 2, height: 1, data: new Uint8ClampedArray(data) } }, matrix: [1, 0, 0, 1, x, 60], alpha: 1 }) as unknown as DrawOp
        const warm = [200, 120, 60, 255, 60, 120, 200, 255], scene = (op: DrawOp | null, alpha = 0.6): Frame => ({ ...frame([layer(op ? [op] : [], { blur, alpha })]), width: large, height: large })
        const right = scene(picture(warm)), [rounding, cpu] = await Promise.all([measureRounding(right, large, large, draw), cpuOf(right, large)])
        const passes = (pixels: Uint8Array) => matchingGpuPixels(withoutRounding(cpu, pixels, large, rounding), pixels, large, 1.8, true)
        expect(passes(cpu)).toBe(true)
        for (const wrong of [scene(null), scene(picture([60, 120, 200, 255, 200, 120, 60, 255])), scene(picture([210, 130, 70, 255, 70, 130, 210, 255])), scene(picture(warm, 80)), scene(picture(warm), 0.75)]) expect(passes(await cpuOf(wrong, large))).toBe(false)
    })

    it('draws a light with no grain of its own, and leaves out the grain that is for bytes', async () => {
        const light = (change: object) => ({ kind: 'image', image: { src: '', width: 64, height: 64, light: { key: JSON.stringify(change), width: 2, height: 2, field: Float32Array.of(1, 1, 1, 1), color: [1, 0.8, 0.5], adds: true, gain: 0.6, ...change } }, matrix: [1, 0, 0, 1, 0, 0], alpha: 0.5, blend: 'screen' }) as unknown as DrawOp
        const plain = await composeFrame(frame([light({})]), SIZE, SIZE, draw)
        // 255 times the gain, the color and the opacity, as a screen over the page.
        for (const [c, level] of colorAt(plain, 32, 32).entries()) { const s = 255 * 0.6 * [1, 0.8, 0.5][c]! * 0.5, d = [11, 12, 16][c]!; expect(Math.abs(level - (s + d - s * d / 255))).toBeLessThan(1) }
        expect(colorAt(await composeFrame(frame([light({ grain: true })]), SIZE, SIZE, draw), 32, 32)).toEqual([11, 12, 16])
    })

    it('measures at the size of the film for a larger output, and finds the halos that the CPU rounds', async () => {
        const of = frame(Array.from({ length: 30 }, () => mark({ path: all, fill: halo }))), large = SIZE * 2
        const [rounding, cpu] = await Promise.all([measureRounding(of, large, large, draw), cpuOf(of, large)])
        expect([rounding.width, rounding.height]).toEqual([SIZE / 4, SIZE / 4])
        const exact = Uint8Array.from(cpu)
        for (let y = 0; y < large; y++) for (let x = 0; x < large; x++) {
            const far = Math.hypot((x + 0.5) / 2 - 32, (y + 0.5) / 2 - 32) / 30, keep = (1 - 0.1 * Math.max(0, 1 - far)) ** 30
            for (const [c, level] of [242, 184, 75].entries()) exact[(y * large + x) * 4 + c] = Math.round(level + ([11, 12, 16][c]! - level) * keep)
        }
        expect(matchingGpuPixels(cpu, exact, large)).toBe(false)
        expect(matchingGpuPixels(withoutRounding(cpu, exact, large, rounding), exact, large, 1.8)).toBe(true)
        const lost = solid([11, 12, 16], large)
        expect(matchingGpuPixels(withoutRounding(cpu, lost, large, rounding), lost, large, 1.8)).toBe(false)
    })
})

describe('paint on a canvas in half floats', () => {
    it('gives the alpha of a paint to globalAlpha, which keeps more than 8 bits', () => {
        const painted = (fine: boolean): string[] => {
            const out: string[] = [], state: Record<string, unknown> = {}
            const record = (kind: string) => () => { out.push(`${kind} ${String(state[`${kind}Style`])} ${Math.round(Number(state['globalAlpha']) * 1e6) / 1e6}`) }
            const gradient = () => { const stops: string[] = []; return { addColorStop: (at: number, color: string) => stops.push(`${at} ${color}`), toString: () => stops.join(', ') } }
            const calls: Record<string, unknown> = { fill: record('fill'), stroke: record('stroke'), createRadialGradient: gradient, getContextAttributes: () => ({ colorType: fine ? 'float16' : 'unorm8' }) }
            const scope = globalThis as { Path2D?: unknown }, saved = scope.Path2D
            scope.Path2D = class { moveTo() {} lineTo() {} bezierCurveTo() {} closePath() {} }
            try {
                paintFrame(new Proxy(state, { has: (_, name) => name === 'getContextAttributes', get: (target, name: string) => calls[name] ?? target[name] ?? (() => undefined) }) as never, frame([
                    mark({ fill: [255, 217, 160, 0.02], fillAlpha: 0.5 }),
                    mark({ fill: { ...halo, stops: [[0, [242, 184, 75, 0.023]], [1, [242, 184, 75, 0]]] }, stroke: [75, 184, 242, 0.007], strokeAlpha: 1, strokeWidth: 2 }),
                    mark(),
                ]))
            } finally { scope.Path2D = saved }
            return out
        }
        expect(painted(true)).toEqual(['fill rgb(255,217,160) 0.01', 'fill 0 rgb(242,184,75), 1 rgba(242,184,75,0) 0.023', 'stroke rgb(75,184,242) 0.007', 'fill rgb(255,217,160) 1'])
        expect(painted(false)).toEqual(['fill rgba(255,217,160,0.02) 0.5', 'fill 0 rgba(242,184,75,0.023), 1 rgba(242,184,75,0) 1', 'stroke rgba(75,184,242,0.007) 1', 'fill rgb(255,217,160) 1'])
    })
})
