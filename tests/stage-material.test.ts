import { createHash } from 'node:crypto'
import { decode } from 'fast-png'
import { Resvg } from '@resvg/resvg-js'
import { describe, expect, it } from 'vitest'
import { checkFilm, circle, compileFilm, contactShadow, film, frameToSvg, innerShadow, material, MATERIAL_KINDS, rect, rectPath, shift, text, type Frame, type ImageOp, type Stage } from '../src/stage/index'
import { develop } from '../src/stage/materials/surface'
import { brickSurface } from '../src/stage/materials/brick'
import { coverage, edgeDistance } from '../src/stage/materials/mask'
import { decodeGpuJob, encodeGpuJob, TextureLedger, type GpuFrameJob } from '../src/stage/gpu-wire'
import { pixelLevel, storedPng, type PixelImage } from '../src/stage/pixels'
import { framesToJob, RasterPool, sameRasterJob } from '../src/stage/raster'

const SMALL = { width: 96, height: 64, detail: 1 } as const
const background = () => [0, 0, 0] as const
const pictures = (frame: Frame) => frame.ops.filter((op): op is ImageOp => op.kind === 'image')
const pixelsOf = (frame: Frame) => new Resvg(frameToSvg(frame), { font: { loadSystemFonts: false } }).render().pixels
const scene = (build: (s: Stage) => void, size: { width?: number; height?: number } = {}) => compileFilm(film({ width: 480, height: 270, bloom: 0, background: '#202226', ...size }, build))
const largest = (a: Uint8Array, b: Uint8Array) => a.reduce((most, value, i) => Math.max(most, Math.abs(value - b[i]!)), 0)

async function still(kind: (typeof MATERIAL_KINDS)[number], options: Parameters<typeof material>[1] = {}): Promise<PixelImage> {
    const compiled = await scene((s) => { s.add(material(kind, { ...SMALL, ...options })); s.wait(1) })
    return pictures(compiled.frame(0))[0]!.image.pixels!
}

describe('materials', () => {
    it('gives each kind one opaque texture that depends on the seed, the color, the light and the age', async () => {
        for (const kind of MATERIAL_KINDS) {
            const plain = await still(kind)
            expect([plain.width, plain.height], kind).toEqual([96, 64])
            expect(plain.data.every((value, i) => i % 4 !== 3 || value === 255), kind).toBe(true)
            expect(new Set(plain.data).size, kind).toBeGreaterThan(24)
            for (const options of [{ seed: 2 }, { color: '#335577' }, { light: { from: 'right', height: 15 } }, { age: 1 }] as const) {
                expect(Buffer.compare(Buffer.from(plain.data), Buffer.from((await still(kind, options)).data)), `${kind} ${JSON.stringify(options)}`).not.toBe(0)
            }
        }
    })

    it('has the same bytes on every machine and in every version of Node', async () => {
        // A new look of a material changes this value on purpose. Nothing else may.
        const hash = createHash('sha256')
        for (const kind of MATERIAL_KINDS) hash.update((await still(kind)).data)
        expect(hash.digest('hex').slice(0, 16)).toBe('6da0a1d54df6ca12')
    })

    it('gives a piece of a wall the texels that the whole wall has there', () => {
        const plan = { width: 320, height: 200, seed: 3, color: [139, 82, 64], mortar: [158, 148, 132], bond: 'running', brick: [116, 35], joint: 6, relief: 1, age: 0.4, grain: 1 } as const
        const surface = brickSurface(plan), light = { x: -0.5, y: -0.6, z: 0.62, strength: 1, ambient: 0.32, color: [1, 1, 1], shade: [1, 1, 1], fall: 0.1 } as const
        const whole = develop(surface, light, { x: -160, y: -100, width: 320, height: 200 }, 1).pixels
        const piece = develop(surface, light, { x: -48, y: -36, width: 64, height: 48 }, 1).pixels
        for (let y = 0; y < 48; y++) for (let x = 0; x < 64 * 4; x++) {
            expect(Math.abs(piece[y * 256 + x]! - whole[(y + 64) * 1280 + 112 * 4 + x]!)).toBeLessThanOrEqual(1)
        }
    })

    it('makes a texture one time for two films with the same options, and draws nothing new in a frame with no change', async () => {
        const build = (s: Stage) => { s.add(material('concrete', { ...SMALL, seed: 91 })); s.wait(1) }
        const first = await scene(build), second = await scene(build)
        const pixels = pictures(first.frame(0))[0]!.image
        expect(pictures(second.frame(0.5))[0]!.image).toBe(pixels)
        expect(sameRasterJob(framesToJob([first.frame(0)], 480, background), framesToJob([first.frame(0.5)], 480, background))).toBe(true)
    })

    it('stops a wrong option with a message that says what to give', () => {
        expect(() => material('bricks' as never)).toThrow(/the string "bricks". Use one of: brick, concrete/)
        expect(() => material('wood', { bond: 'stack' })).toThrow(/bond is an option of bricks, and this is wood/)
        expect(() => material('brick', { age: 3 })).toThrow(/age is the value 3. Give an age, from 0 to 1/)
        expect(() => material('brick', { light: { from: 'above' as never } })).toThrow(/Use one of: top, top-right/)
        expect(() => material('brick', { colour: 'red' } as never)).toThrow(/there is no option "colour"/)
        expect(() => material('brick', { width: 4000, height: 2000, detail: 2 })).toThrow(/16 megapixels at the most, so give 0.25 to/)
        expect(() => material('slate').bricks).toThrow(/slate has no bricks/)
        expect(() => material('slate').write('')).toThrow(/has no letters/)
        expect(() => material('slate', { shape: 'round' as never })).toThrow(/Give a path, such as rectPath/)
    })
})

describe('the shape and the light of a material', () => {
    it('cuts to the outline of a node, and lights the edge on the side of the light', async () => {
        const compiled = await scene((s) => { s.add(material('brushed-metal', { shape: circle(80), edge: 12, detail: 1, light: { from: 'top' } })); s.wait(1) })
        const px = pixelsOf(compiled.frame(0)), at = (x: number, y: number) => px[(y * 480 + x) * 4]!
        expect(at(10, 10)).toBe(0x20)
        expect(at(240 + 60, 135 + 60)).toBe(0x20)
        expect(at(240, 60)).toBeGreaterThan(at(240, 210) + 25)
    })

    it('finds the cover of a path and the distance to its edge, also inside a hole', () => {
        const ring = [...circle(40).get('path')!, ...circle(20).get('path')!.map((r) => ({ ...r, p: Float64Array.from(r.p) }))]
        const grid = { width: 120, height: 120, x: -59.5, y: -59.5, step: 1 }
        const distance = edgeDistance(coverage(circle(40).get('path')!, grid), 120, 120)
        for (const x of [60, 80, 95, 105, 115]) expect(Math.abs(distance[60 * 120 + x]! - (Math.hypot(x - 59.5, 0.5) - 40))).toBeLessThan(0.8)
        expect(coverage(ring, grid).reduce((a, b) => a + b)).toBeGreaterThan(Math.PI * 1600 * 0.99)
        expect(coverage(rectPath(-10.5, -10.25, 21, 20.5), grid).reduce((a, b) => a + b)).toBeCloseTo(21 * 20.5, 1)
    })

    it('lights a wall with a lamp that moves, and gives a lamp at rest one picture', async () => {
        const wall = material('brick', { width: 480, height: 270, detail: 1, lamp: { at: [-160, 0], reach: 120 } })
        const compiled = await scene((s) => { s.add(wall); s.play(shift(wall.lamp!, 320, 0), { duration: 2 }); s.wait(1) })
        const mean = (time: number, from: number) => {
            const { data } = pictures(compiled.frame(time))[0]!.image.pixels!
            let sum = 0
            for (let y = 100; y < 170; y++) for (let x = from; x < from + 70; x++) sum += data[(y * 480 + x) * 4]!
            return sum / 4900
        }
        expect(mean(0, 45)).toBeGreaterThan(mean(0, 365) * 1.8)
        expect(mean(2.5, 365)).toBeGreaterThan(mean(2.5, 45) * 1.8)
        expect(pictures(compiled.frame(2.2))[0]!.image).toBe(pictures(compiled.frame(2.8))[0]!.image)
        // A lamp that is off leaves the light from far, which is dark.
        const off = await scene((s) => { const dark = material('brick', { width: 480, height: 270, detail: 1, lamp: true }); dark.lamp!.opacity(0); s.add(dark); s.wait(1) })
        expect(pictures(off.frame(0))[0]!.image.pixels!.data.reduce((a, b) => a + b)).toBeLessThan(pictures(compiled.frame(0))[0]!.image.pixels!.data.reduce((a, b) => a + b))
    })
})

describe('the bricks of a wall', () => {
    const options = { width: 480, height: 270, detail: 1, brick: [116, 35], joint: 6 } as const

    it('draws a wall at rest as one picture, and the first step of a brick shows no seam', async () => {
        const plain = await scene((s) => { s.add(material('brick', options)); s.wait(1) })
        const compiled = await scene((s) => {
            const wall = material('brick', options)
            s.add(wall)
            s.update(wall.brickAt(0, 0), (brick, time) => { if (time > 0.5) brick.shift(0, 1e-5) })
            s.wait(1)
        })
        expect(pictures(compiled.frame(0))).toHaveLength(1)
        const rest = pixelsOf(plain.frame(0))
        expect(Buffer.compare(rest, pixelsOf(compiled.frame(0)))).toBe(0)
        expect(pictures(compiled.frame(0.8)).length).toBeGreaterThan(1)
        expect(largest(rest, pixelsOf(compiled.frame(0.8)))).toBeLessThanOrEqual(6)
    })

    it('opens the bed of a brick that is taken out, and moves the paint on it with it', async () => {
        const compiled = await scene((s) => {
            const wall = material('brick', options)
            wall.write(circle(30), { color: '#ffffff', wear: 0 })
            const brick = wall.brickAt(0, 0)
            s.add(wall)
            s.update(brick, (node, time) => { if (time > 0.5) node.at(brick.place.x, brick.place.y + 90) })
            s.wait(1)
        })
        const before = pixelsOf(compiled.frame(0)), after = pixelsOf(compiled.frame(0.9)), at = (px: Uint8Array, x: number, y: number) => px[(y * 480 + x) * 4]!
        expect(at(before, 240, 135)).toBeGreaterThan(150)
        expect(at(after, 240, 135)).toBeLessThan(80)
        expect(at(after, 240, 225)).toBeGreaterThan(150)
    })

    it('takes the mortar away and leaves the bricks', async () => {
        const compiled = await scene((s) => { const wall = material('brick', options); wall.mortar.opacity(0); s.add(wall); s.wait(1) })
        const px = pixelsOf(compiled.frame(0))
        // The middle of a joint shows the background, and the middle of a brick does not.
        expect([px[(155 * 480 + 240) * 4], px[(155 * 480 + 240) * 4 + 1]]).toEqual([0x20, 0x22])
        expect(px[(135 * 480 + 240) * 4]).not.toBe(0x20)
    })

    it('lays each bond with no gap between two bricks of a course', () => {
        for (const bond of ['running', 'third', 'stack', 'english', 'flemish'] as const) {
            const rows = new Map<number, { x: number; width: number }[]>()
            for (const { place } of material('brick', { ...options, bond }).bricks) rows.set(place.row, [...(rows.get(place.row) ?? []), place])
            for (const row of rows.values()) row.sort((a, b) => a.x - b.x).forEach((place, i) => { if (i > 0) expect(place.x - place.width / 2 - row[i - 1]!.x - row[i - 1]!.width / 2, bond).toBeCloseTo(6, 6) })
        }
    })
})

describe('letters on a material', () => {
    it('keeps the relief of the wall in the paint, and leaves the wall as it is around the letters', async () => {
        const wall = (write: boolean) => scene((s) => { const m = material('brick', { width: 480, height: 270, detail: 1 }); if (write) m.write('IN', { size: 200, weight: 700, color: '#f0ead8', wear: 0 }); s.add(m); s.wait(1) })
        const bare = pixelsOf((await wall(false)).frame(0)), painted = pixelsOf((await wall(true)).frame(0))
        const inside: number[] = []
        for (let i = 0; i < painted.length; i += 4) if (painted[i + 2]! > 120 && bare[i + 2]! < 110) inside.push(painted[i]!)
        expect(inside.length).toBeGreaterThan(3000)
        expect(Math.max(...inside) - Math.min(...inside)).toBeGreaterThan(40)
        expect(Buffer.compare(bare.subarray(0, 480 * 4 * 20), painted.subarray(0, 480 * 4 * 20))).toBe(0)
    })

    it('gives each letter as a node, and fades it', async () => {
        const compiled = await scene((s) => {
            const m = material('slate', { width: 480, height: 270, detail: 1 }), words = m.write('AB A', { size: 120 })
            expect(words.chars).toHaveLength(3)
            expect(words.find('A')).toHaveLength(2)
            words.find('B')[0]!.opacity(0)
            s.add(m)
            s.wait(1)
        })
        expect(pictures(compiled.frame(0))).toHaveLength(3)
    })
})

describe('shadows', () => {
    it('follows its object and fades with it', async () => {
        const compiled = await scene((s) => {
            const card = circle(40, { fill: '#ffffff', stroke: null })
            s.add(contactShadow(card, { height: 20, from: 'left' }), card)
            s.play(shift(card, 120, 0), { duration: 1 })
            s.update(card, (node, time) => { if (time > 1.5) node.opacity(0) })
            s.wait(1)
        })
        const dark = (time: number) => { const px = pixelsOf(compiled.frame(time)); let sum = 0, n = 0; for (let x = 0; x < 480; x++) { const v = 0x20 - px[(135 * 480 + x) * 4]!; if (v > 0) { sum += v * x; n += v } } return n === 0 ? null : sum / n }
        expect(dark(0)!).toBeGreaterThan(280)
        expect(dark(1.2)! - dark(0)!).toBeCloseTo(120, 0)
        expect(dark(1.8)).toBeNull()
    })

    it('darkens the side of a hollow that the light comes from', async () => {
        const compiled = await scene((s) => { s.add(innerShadow(rectPath(-100, -60, 200, 120), { from: 'top', depth: 14 })); s.wait(1) })
        const px = pixelsOf(compiled.frame(0)), at = (y: number) => px[(y * 480 + 240) * 4]!
        expect(at(80)).toBeLessThan(0x14)
        expect(at(185)).toBeGreaterThan(0x1d)
        expect(at(60)).toBe(0x20)
    })
})

describe('textures in the renderers', () => {
    it('writes a PNG that decodes to its pixels, with and without clear texels, and with a row longer than a block', () => {
        for (const [width, height, clear] of [[9, 7, false], [9, 7, true], [300, 250, false], [30000, 3, false]] as const) {
            const data = new Uint8ClampedArray(width * height * 4).map((_, i) => (i % 4 === 3 ? (clear && i % 8 === 3 ? 40 : 255) : (i * 7919) >> 4))
            const png = decode(storedPng({ width, height, data }), { checkCrc: true })
            expect(png.channels).toBe(clear ? 4 : 3)
            for (let i = 0; i < width * height; i++) for (let c = 0; c < png.channels; c++) if (png.data[i * png.channels + c] !== data[i * 4 + c]) throw new Error(`texel ${i} channel ${c} of ${width} by ${height}`)
        }
    })

    it('takes a smaller size for a picture that shows small, and the full size for one that shows large', async () => {
        const pixels = await still('concrete')
        expect(pixelLevel(pixels, 1)).toBe(pixels)
        expect(pixelLevel(pixels, 0.5)).toBe(pixels)
        expect(pixelLevel(pixels, 0.3)).toBe(pixels.half)
        expect(pixels.half!.width).toBe(48)
        const flat: PixelImage = { width: 8, height: 8, data: new Uint8ClampedArray(256) }
        expect(pixelLevel(flat, 0.01)).toBe(flat)
    })

    it('rasterizes a texture in shared memory as it does the texture in the SVG, and moves it in parts of a pixel', async () => {
        const compiled = await scene((s) => { const m = material('brick', { width: 520, height: 300, detail: 1 }); s.add(m); s.play(shift(m, 1, 0), { duration: 1, ease: (t) => t }) })
        const pool = new RasterPool(2)
        try {
            const job = framesToJob([compiled.frame(0.3)], 480, background, 270)
            expect(job.textures).toHaveLength(1)
            expect(job.svgs[0]!.length).toBeLessThan(2000)
            expect(Buffer.compare(await pool.run(job), pixelsOf(compiled.frame(0.3)))).toBe(0)
            const moved = await pool.run(framesToJob([compiled.frame(0.1)], 480, background, 270))
            expect(Buffer.compare(moved, await pool.run(job))).not.toBe(0)
        } finally {
            await pool.close()
        }
    })

    it('sends a texture to the page one time', async () => {
        const compiled = await scene((s) => { const m = material('brick', { width: 480, height: 270, detail: 1 }); s.add(m); s.play(shift(m, 40, 0), { duration: 1 }) })
        const job = (time: number): GpuFrameJob => ({ frames: [compiled.frame(time)], width: 480, height: 270, dither: false })
        const ledger = new TextureLedger(), held = new Map()
        const first = encodeGpuJob(job(0.2), ledger), second = encodeGpuJob(job(0.4), ledger)
        expect(first.byteLength).toBeGreaterThan(480 * 270 * 4)
        expect(second.byteLength).toBeLessThan(5000)
        const open = (bytes: Uint8Array) => (pictures((decodeGpuJob(bytes.buffer as ArrayBuffer, held) as GpuFrameJob).frames[0]!)[0]!.image.pixels!)
        const texture = open(first)
        expect(open(second)).toBe(texture)
        expect(texture.half).toBeDefined()
        // A job with no texture lets the page drop it, and the next job sends it again.
        encodeGpuJob({ ...job(0.6), frames: [{ ...compiled.frame(0.6), ops: [] }] }, ledger)
        expect(encodeGpuJob(job(0.8), ledger).byteLength).toBeGreaterThan(480 * 270 * 4)
        expect(() => decodeGpuJob(second.buffer as ArrayBuffer, new Map())).toThrow(/a texture that the page does not have/)
    })
})

describe('the film check on a material', () => {
    const check = (build: (s: Stage) => void) => checkFilm(film({ bloom: 0 }, build), { textGap: 0.3, textSize: 26, emptySpace: 0.4 })
    const codes = async (build: (s: Stage) => void) => (await check(build)).diagnostics.map(({ code, text: words }) => `${code}${words ? ` ${words}` : ''}`)

    it('does not report a wall that fills the frame or more, its loose bricks, a sheet, or a shadow', async () => {
        expect(await codes((s) => {
            const wall = material('brick', { width: 2100, height: 1200 }), sheet = material('old-paper', { width: 700, height: 600 })
            sheet.write('A letter', { size: 90 })
            sheet.at(-300, 0)
            s.add(wall, contactShadow(sheet), sheet, text('in clear', { size: 80, color: '#ffffff' }).at(560, 0))
            for (const brick of wall.bricks.slice(0, 6)) brick.shift(-70, -60)
            s.wait(6)
        })).toEqual([])
    })

    it('reads letters on a material as text: their size, their place and what they cross', async () => {
        const found = await codes((s) => {
            const wall = material('slate')
            wall.write('small words', { size: 20, at: [0, -300] })
            wall.write('one', { size: 120, at: [0, 0] })
            s.add(wall, text('two', { size: 120, color: '#ffffff' }).at(20, 10))
            wall.write('at the edge', { size: 60, at: [0, 490] })
            s.wait(6)
        })
        expect(found).toEqual(expect.arrayContaining(['film.text_small small words', 'film.text_overlap one', 'film.text_edge at the edge']))
    })

    it('compares text with the brightness of the material behind it', async () => {
        const report = await check((s) => {
            const wall = material('brick')
            wall.write('GOOD', { size: 200, weight: 700, at: [-400, -200] })
            wall.write('LOST', { size: 200, weight: 700, at: [400, -200], color: '#a0583f' })
            s.add(wall, text('also lost', { size: 80, color: '#7d4a39' }).at(-400, 200), rect(520, 160, { fill: '#f4efe4', stroke: null }).at(400, 200), text('on a plate', { size: 80, color: '#7d4a39' }).at(400, 200))
            s.wait(6)
        })
        const contrast = report.diagnostics.filter(({ code }) => code === 'film.text_contrast')
        expect(contrast.map(({ text: words }) => words).sort()).toEqual(['LOST', 'also lost'])
        expect(contrast[0]!.message).toMatch(/has a contrast of 1\.\d with the material behind it of a brick wall\. Give 3 or more/)
        // A cut has no color of its own, and it is no finding.
        expect(await codes((s) => { const plate = material('brushed-metal'); plate.write('CUT', { size: 240 }); s.add(plate); s.wait(6) })).toEqual([])
    })
})
