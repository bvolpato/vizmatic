import { createHash } from 'node:crypto'
import { decode } from 'fast-png'
import { Resvg } from '@resvg/resvg-js'
import { describe, expect, it } from 'vitest'
import { checkFilm, circle, compileFilm, contactShadow, dynamic, fadeOut, film, flatOps, frameToSvg, group, grow, innerShadow, layer, line, material, MATERIAL_KINDS, morph, popIn, rect, rectPath, reverseRing, rotate, scalarField, shift, spotlight, text, vignette, type Frame, type ImageOp, type LayerOp, type Stage } from '../src/stage/index'
import { develop, lightNear, type Surface } from '../src/stage/materials/surface'
import { paintFrame } from '../src/stage/display'
import { sameFrame } from '../src/stage/gpu-same'
import { brickSurface } from '../src/stage/materials/brick'
import { coverage, edgeDistance } from '../src/stage/materials/mask'
import { decodeGpuJob, encodeGpuJob, TextureLedger, type GpuFrameJob } from '../src/stage/gpu-wire'
import { frameDone, holdBytes, storedPng, textureLayers, textureLevel, useBytes, type PixelImage } from '../src/stage/pixels'
import { framesToJob, RasterPool, sameRasterJob } from '../src/stage/raster'

const SMALL = { width: 96, height: 64, detail: 1 } as const
const background = () => [0, 0, 0] as const
const pictures = (frame: Frame) => frame.ops.filter((op): op is ImageOp => op.kind === 'image')
const pixelsOf = (frame: Frame) => new Resvg(frameToSvg(frame), { font: { loadSystemFonts: false } }).render().pixels
const scene = (build: (s: Stage) => void, size: { width?: number; height?: number; bloom?: number | undefined } = {}) => compileFilm(film({ width: 480, height: 270, bloom: 0, background: '#202226', ...size }, build))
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
            for (const options of [{ seed: 2 }, { color: '#335577' }, { light: { from: 'right', elevation: 0.26 } }, { age: 1 }] as const) {
                expect(Buffer.compare(Buffer.from(plain.data), Buffer.from((await still(kind, options)).data)), `${kind} ${JSON.stringify(options)}`).not.toBe(0)
            }
        }
    })

    it('has the same bytes on every machine and in every version of Node', async () => {
        // A new look of a material changes this value on purpose. Nothing else may.
        const hash = createHash('sha256')
        for (const kind of MATERIAL_KINDS) hash.update((await still(kind)).data)
        expect(hash.digest('hex').slice(0, 16)).toBe('84750f1d18934306')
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

    it('takes the bloom of the look away, the more of the frame it fills, and leaves the bloom that a film sets', async () => {
        const bloom = async (width: number, own?: number) => (await scene((s) => { s.add(material('paper', { width, height: 270, detail: 1 })); s.wait(1) }, own === undefined ? { bloom: undefined } : { bloom: own })).frame(0).bloom
        const [none, some, full] = [(await scene((s) => { s.wait(1) }, { bloom: undefined })).frame(0).bloom, await bloom(48), await bloom(480)]
        expect(none).toBeGreaterThan(0)
        expect(Math.abs(some - none / 2)).toBeLessThan(none * 0.04)
        expect(full).toBe(0)
        expect(await bloom(480, 0.4)).toBe(0.4)
    })

    it('counts for the bloom only what shows of it: not a wall behind a card, and not the hole of a ring', async () => {
        const bloom = async (build: (s: Stage) => void) => (await scene((s) => { build(s); s.wait(1) }, { bloom: undefined })).frame(0).bloom
        const none = await bloom(() => {}), wall = () => material('wood', { width: 480, height: 270, detail: 1 })
        expect(await bloom((s) => { s.add(wall(), rect(480, 270, { fill: '#0b0c10', stroke: null })) })).toBeCloseTo(none, 6)
        expect(await bloom((s) => { s.add(rect(480, 270, { fill: '#0b0c10', stroke: null }), wall()) })).toBe(0)
        expect(await bloom((s) => { s.add(material('brushed-metal', { shape: [...rectPath(-120, -120, 240, 240), ...rectPath(-116, -116, 232, 232).map(reverseRing)], detail: 1 })) })).toBeGreaterThan(none * 0.8)
        expect(await bloom((s) => { s.add(layer(wall()).opacity(0.5)) })).toBe(0)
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
        expect(() => material('brick', { light: { elevation: 32 } })).toThrow(/Give radians over the surface, from 0.09 to Math.PI \/ 2/)
        expect(() => material('brick', { light: { from: 90 } })).toThrow(/an angle in radians: 0 is the right/)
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

    it('puts the ground behind a ridge in the shade of a lamp, and makes the pool of a lamp smaller with its scale', () => {
        // A flat ground with a ridge across it, 8 high. The lamp is low, and left of the ridge.
        const ground = (ridge: number): Surface => ({ width: 128, height: 64, relief: 8, crease: 4, shiny: false, polish: 0, brushed: false, soft: 0, paint: (maps, x, _y, step) => {
            maps.color.fill(180)
            for (let i = 0; i < maps.depth.length; i++) maps.depth[i] = Math.abs(x + (i % maps.width) * step) < 3 ? ridge : 0
        } })
        const far = { x: 0, y: 0, z: 1, strength: 0, ambient: 0.3, color: [1, 1, 1], shade: [1, 1, 1], fall: 0 } as const, part = { x: -64, y: -32, width: 128, height: 64 }
        const at = (ridge: number, x: number) => {
            const surface = ground(ridge), { kept } = develop(surface, far, part, 1, [], true)
            return lightNear(kept!, surface, { x: -50, y: 0, z: 14, reach: 400, strength: 2, color: [1, 1, 1] }, -64, -32, 1)[(32 * 128 + x + 64) * 4]!
        }
        expect(at(8, 8)).toBeLessThan(at(0, 8) * 0.5)
        expect(Math.abs(at(8, -20) - at(0, -20))).toBeLessThan(8)
        const { lamp } = material('brick', { ...SMALL, lamp: { height: 200, reach: 600 } })
        expect(lamp!.light()).toMatchObject({ z: 200, reach: 600 })
        lamp!.set('sx', 0.5).set('sy', 0.5)
        expect(lamp!.light()).toMatchObject({ z: 100, reach: 300 })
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
            wall.write(circle(30, { fill: '#ffffff', stroke: null }), { color: '#ffffff', wear: 0 })
            const brick = wall.brickAt(0, 0)
            s.add(wall)
            s.update(brick, (node, time) => { if (time > 0.5) node.at(brick.place.x, brick.place.y + 90) })
            s.wait(1)
        })
        const before = pixelsOf(compiled.frame(0)), after = pixelsOf(compiled.frame(0.9))
        const at = (px: Uint8Array, x: number, y: number) => { let sum = 0; for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) sum += px[((y + dy) * 480 + x + dx) * 4]!; return sum / 49 }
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

    it('opens each bed by itself: a brick far away changes nothing, and a brick that went stays away', async () => {
        const compiled = await scene((s) => {
            const wall = material('brick', options), order = [...wall.bricks].sort((a, b) => a.place.x - b.place.x), part = (from: number, to: number) => order.slice(Math.floor(order.length * from), Math.floor(order.length * to))
            s.add(wall)
            // A quarter fades out first. Then one brick after the other starts to go, past a half of the wall.
            for (const brick of part(0, 0.25)) s.update(brick, (node, time) => { if (time > 0.1) node.opacity(0) })
            part(0.25, 0.6).forEach((brick, i) => s.update(brick, (node, time) => { if (time > 0.2 + i * 0.01) node.shift(0, -400) }))
            s.wait(1)
        })
        const at = (time: number) => pixelsOf(compiled.frame(time)), zone = (px: Uint8Array, x0: number, x1: number) => { const out: number[] = []; for (let y = 0; y < 270; y++) for (let x = x0; x < x1; x++) out.push(px[(y * 480 + x) * 4]!); return out }
        const before = at(0.15), await0 = at(0)
        for (const time of [0.25, 0.35, 0.5, 0.8]) {
            const after = at(time)
            expect(zone(after, 380, 480)).toEqual(zone(before, 380, 480))
            // The bricks that faded out do not come back. Their beds are dark.
            expect(zone(after, 0, 60).filter((value) => value > 110).length).toBeLessThan(zone(await0, 0, 60).filter((value) => value > 110).length * 0.6)
        }
    })

    it('draws a loose brick over the bricks that are at their place, while the mortar goes', async () => {
        const wallX = material('brick', options).brickAt(180, 0).place.x
        const compiled = await scene((s) => {
            const wall = material('brick', options)
            // The wall is white, and one brick of it has black paint.
            wall.write(rect(110, 30, { fill: '#000000', stroke: null }), { color: '#000000', wear: 0, style: 'paint' })
            s.add(wall)
            // It goes up and down over its neighbors, which come after and before it in the order of the wall.
            s.update(wall.brickAt(0, 0), (node, time) => { if (time > 0.1) node.shift(0, time < 0.5 ? 41 : -41) })
            s.update(wall.brickAt(180, 0), (node, time) => { if (time > 0.1) node.shift(0, 84) })
            // The bricks under it are loose too, but they only start to move.
            for (const x of [-50, 50]) s.update(wall.brickAt(x, 41), (node, time) => { if (time > 0.1) node.shift(0.5, 0) })
            s.update(wall.mortar, (node, time) => { if (time > 0.1) node.opacity(0.6) })
            s.wait(1)
        })
        const mean = (time: number, y: number) => { const px = pixelsOf(compiled.frame(time)); let sum = 0; for (let x = 210; x < 270; x++) sum += px[(y * 480 + x) * 4]!; return sum / 60 }
        expect(mean(0, 135 + 41)).toBeGreaterThan(80)
        expect(mean(0.3, 135 + 41)).toBeLessThan(60)
        expect(mean(0.8, 135 - 41)).toBeLessThan(60)
        // The bed that a brick left is dark in the mortar that is left.
        const gone = (time: number) => pixelsOf(compiled.frame(time))[(135 * 480 + 240 + Math.round(wallX)) * 4]!
        expect(gone(0)).toBeGreaterThan(80)
        expect(gone(0.8)).toBeLessThan(45)
    })

    it('keeps the texture of a wall while its mortar goes and its bricks fly, and while it fades', async () => {
        const compiled = await scene((s) => {
            const wall = material('brick', { ...options, seed: 12 })
            const words = wall.write('NO', { size: 100 })
            s.add(wall)
            wall.bricks.slice(0, 30).forEach((brick) => s.update(brick, (node, time) => { node.shift(0, time * 200) }))
            s.update(wall.mortar, (node, time) => { node.opacity(1 - time * 0.5) })
            s.update(words.chars[0]!, (node, time) => { node.opacity(1 - time) })
            s.wait(1)
            s.play(fadeOut(wall), { duration: 1 })
        })
        const textures = (time: number) => new Set(framesToJob([compiled.frame(time)], 480, background).textures!.map(([href]) => href))
        const first = textures(0.5)
        // The brick that has a piece of the letter that fades has a picture of its own for each step of it.
        for (const time of [0.6, 0.9, 1.3, 1.6]) expect([...textures(time)].filter((href) => !first.has(href)).length).toBeLessThan(12)
    })

    it('shows a loose brick and its bed in the light of the lamp now', async () => {
        const compiled = await scene((s) => {
            const wall = material('brick', { ...options, lamp: { at: [-200, 0], reach: 80, strength: 6 } })
            s.add(wall)
            s.update(wall.brickAt(0, 0), (node) => { node.shift(0, 41) })
            s.update(wall.lamp!, (node, time) => { node.at(time < 0.5 ? -200 : 0, 20) })
            s.wait(1)
        })
        const own = (time: number) => pictures(compiled.frame(time)).filter((op) => op.image.width < 200 && op.image.pixels!.width > 60)
        const [bed, brick] = [own(0.2)[0]!, own(0.2).at(-1)!], sum = (op: ImageOp) => op.image.pixels!.data.reduce((a, b) => a + b)
        expect(own(0.8)[0]!.image).not.toBe(bed.image)
        expect(sum(own(0.8)[0]!)).toBeGreaterThan(sum(bed) * 1.02)
        expect(sum(own(0.8).at(-1)!)).toBeGreaterThan(sum(brick) * 1.1)
    })

    it('throws the shadow of a loose brick on the wall and on the paint', async () => {
        const compiled = await scene((s) => {
            const wall = material('brick', { ...options, color: '#d8d2c4', mortar: '#d8d2c4' })
            wall.write(rect(300, 200, { fill: '#ffffff', stroke: null }), { color: '#f4efe4', wear: 0 })
            s.add(wall)
            s.update(wall.brickAt(0, 0), (node, time) => { if (time > 0.5) node.shift(20, 40) })
            s.wait(1)
        })
        const still = pixelsOf(compiled.frame(0)), moved = pixelsOf(compiled.frame(0.9)), sum = (px: Uint8Array) => { let total = 0; for (let x = 220; x < 300; x++) total += px[((135 + 40 + 24) * 480 + x + 12) * 4]!; return total / 80 }
        expect(sum(still) - sum(moved)).toBeGreaterThan(12)
    })

    it('gives a copy of a wall bricks of its own, also a copy that a frame makes', async () => {
        const compiled = await scene((s) => {
            const wall = material('brick', { ...options, width: 200 })
            void wall.bricks
            wall.at(-120, 0)
            // The frame draws the wall, and then it makes the copy. Only the copy has a loose brick.
            s.add(wall, dynamic(() => {
                const copy = wall.clone().at(120, 0)
                copy.brickAt(0, 0).set('visible', false)
                return copy
            }))
            s.wait(1)
        })
        const px = pixelsOf(compiled.frame(0.5)), at = (x: number) => px[(135 * 480 + x) * 4]!
        expect(at(120)).toBeGreaterThan(80)
        expect(at(360)).toBeLessThan(60)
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

    it('fades with its material as one picture', async () => {
        const build = (whole: boolean) => scene((s) => {
            const m = material('leather', { width: 300, height: 180, detail: 1 }), words = m.write('AB', { size: 120, weight: 700, style: 'raise' })
            s.add(m)
            if (whole) m.opacity(0.5)
            expect(words.chars).toHaveLength(2)
            s.wait(1)
        }, { })
        const full = pixelsOf((await build(true)).frame(0)), plain = pixelsOf((await build(false)).frame(0))
        // A letter that is half there is half there in a wall that fades too.
        const letters = async (opacity: number) => pixelsOf((await scene((s) => { const m = material('slate', { width: 300, height: 180, detail: 1 }); for (const letter of m.write('III', { size: 120, weight: 700, style: 'paint', color: '#ffffff', wear: 0 }).chars) letter.opacity(opacity); m.opacity(0.5); s.add(m); s.wait(1) })).frame(0)).reduce((a, b) => a + b)
        const [none, half, all] = [await letters(0), await letters(0.5), await letters(1)]
        expect((half - none) / (all - none)).toBeCloseTo(0.5, 1)
        // Each pixel is the half of what it is with no fade, and the half of the background.
        let most = 0
        for (let y = 50; y < 220; y++) for (let x = 100; x < 380; x++) { const i = (y * 480 + x) * 4; most = Math.max(most, Math.abs(full[i]! - (plain[i]! + 0x20) / 2)) }
        expect(most).toBeLessThanOrEqual(3)
    })

    it('ends at the edge of the material', async () => {
        const compiled = await scene((s) => { const m = material('paper', { shape: circle(60), detail: 1, edge: 0 }); m.write('WIDE WORDS', { size: 90, weight: 700, color: '#000000' }); s.add(m); s.wait(1) }, { })
        const px = pixelsOf(compiled.frame(0))
        for (let x = 0; x < 480; x++) if (Math.abs(x - 240) > 62) expect(px[(135 * 480 + x) * 4]).toBe(0x20)
    })

    it('takes the line of a node, its width and its dashes, and leaves the inside of a ring as it is', async () => {
        const bare = pixelsOf((await scene((s) => { s.add(material('slate', { width: 480, height: 270, detail: 1 })); s.wait(1) })).frame(0))
        const compiled = await scene((s) => {
            const m = material('slate', { width: 480, height: 270, detail: 1 })
            m.write(circle(50, { fill: null, stroke: '#ffffff', width: 14 }), { at: [-120, 0], style: 'paint', color: '#ffffff', wear: 0 })
            m.write(line([-60, 0], [60, 0], { stroke: '#ffffff', width: 12, dash: [30, 30] }), { at: [120, 0], style: 'paint', color: '#ffffff', wear: 0 })
            s.add(m)
            s.wait(1)
        })
        const px = pixelsOf(compiled.frame(0)), lifted = (x: number, y: number) => px[(y * 480 + x) * 4]! - bare[(y * 480 + x) * 4]!
        expect(lifted(120 + 50, 135)).toBeGreaterThan(60)
        expect(Math.abs(lifted(120, 135))).toBeLessThan(6)
        expect([300 + 15, 300 + 75].map((x) => lifted(x, 135) > 60)).toEqual([true, true])
        expect([300 + 45, 300 + 105].map((x) => Math.abs(lifted(x, 135)) < 6)).toEqual([true, true])
        expect(() => material('slate').write(circle(50, { fill: null, stroke: null }))).toThrow(/no fill and no line/)
    })

    it('loses more of its paint with more wear, and takes a default color that shows', async () => {
        const painted = async (wear: number) => {
            const compiled = await scene((s) => { const m = material('brick', { width: 480, height: 270, detail: 1 }); m.write(rect(300, 160, { fill: '#ffffff', stroke: null }), { color: '#ffffff', wear }); s.add(m); s.wait(1) })
            const px = pixelsOf(compiled.frame(0))
            let white = 0
            for (let y = 60; y < 210; y++) for (let x = 100; x < 380; x++) if (px[(y * 480 + x) * 4 + 2]! > 150) white++
            return white
        }
        const [fresh, worn, old] = [await painted(0), await painted(0.7), await painted(1)]
        expect(worn).toBeLessThan(fresh * 0.97)
        expect(old).toBeLessThan(worn * 0.9)
        const report = await checkFilm(film({ bloom: 0 }, (s) => { const m = material('brick', { color: '#e8e0d0' }); m.write('PALE', { size: 200, weight: 700 }); s.add(m); s.wait(3) }))
        expect(report.diagnostics).toEqual([])
    })

    it('does not morph, and says what to do', async () => {
        const build = (a: () => Parameters<typeof morph>[0], b: () => Parameters<typeof morph>[1]) => scene((s) => { const from = a(); s.add(from as never); s.play(morph(from, b()), { duration: 1 }) })
        await expect(build(() => material('paper', SMALL), () => material('wood', SMALL))).rejects.toThrow(/morph: a paper surface is a picture.*Use fadeOut and fadeIn/)
        await expect(build(() => circle(20, { fill: '#ffffff' }), () => group(material('wood', SMALL)))).rejects.toThrow(/a wood surface is a picture/)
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
    const order = async (build: (s: Stage) => void, time: number) => {
        const asked = await scene(build), fresh = await scene(build)
        for (let t = 1; t < 1.95; t += 0.02) pixelsOf(asked.frame(t))
        return Buffer.compare(pixelsOf(asked.frame(time)), pixelsOf(fresh.frame(time)))
    }

    it('gives a frame the same shadow in any order of the frames', async () => {
        // The film is long and the object is there for one second, so the compiler does not sample it.
        const alone = (play: (s: Stage) => void) => (s: Stage) => { s.wait(1); play(s); s.remove(...s.root.children); s.wait(40) }
        const card = (fill = '#ffffff') => rect(120, 90, { fill, stroke: null })
        expect(await order(alone((s) => { const a = card(); s.add(contactShadow(a, { height: 20 })); s.play(popIn(a, { scale: 0.2 }), { duration: 1 }) }), 1.95)).toBe(0)
        expect(await order(alone((s) => { const a = card(); s.add(contactShadow(a, { height: 20 })); s.play(grow(a), { duration: 1 }) }), 1.95)).toBe(0)
        expect(await order(alone((s) => { const a = card(), b = circle(30, { fill: '#ffffff', stroke: null }), g = group(a, b); s.add(contactShadow(g, { height: 20 }), g); s.play(shift(b, 120, 0), { duration: 1 }) }), 1.95)).toBe(0)
        expect(await order(alone((s) => { const a = rect(420, 18, { fill: '#ffffff', stroke: null }), g = group(a); s.add(contactShadow(g, { height: 3 }), g); s.play(rotate(a, 0.12), { duration: 1, ease: (t) => t }) }), 1.95)).toBe(0)
        expect(await order(alone((s) => { const a = card(); s.add(contactShadow(a, { height: 20 }), a); s.play(morph(a, circle(90, { fill: '#ffffff', stroke: null })), { duration: 1 }) }), 1.6)).toBe(0)
    })

    it('has the shape of its object now: its turn, its size, and a child that moved', async () => {
        const compiled = await scene((s) => {
            const bar = rect(160, 20, { fill: '#202226', stroke: null })
            s.add(contactShadow(bar, { height: 8, from: 'left' }), bar)
            s.update(bar, (node, time) => { node.set('rotation', time > 0.5 ? Math.PI / 2 : 0) })
            s.wait(1)
        })
        const dark = (time: number, x: number, y: number) => 0x20 - pixelsOf(compiled.frame(time))[(y * 480 + x) * 4]!
        expect(dark(0, 240, 148)).toBeGreaterThan(3)
        expect(dark(0, 254, 190)).toBe(0)
        expect(dark(0.8, 254, 190)).toBeGreaterThan(3)
        // A path that changes, with no move.
        const grown = await scene((s) => {
            const card = rect(40, 40, { fill: '#202226', stroke: null })
            s.add(contactShadow(card, { height: 8, from: 'left' }), card)
            s.update(card, (node, time) => { if (time > 0.5) node.set('path', rectPath(-20, -90, 40, 180)) })
            s.wait(1)
        })
        const under = (time: number) => 0x20 - pixelsOf(grown.frame(time))[((135 + 70) * 480 + 240 + 24) * 4]!
        expect(under(0.2)).toBe(0)
        expect(under(0.8)).toBeGreaterThan(3)
    })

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

    it('takes a smaller size for a picture that shows small, and mixes two sizes between them', async () => {
        const pixels = await still('concrete')
        expect(textureLevel(pixels, 1)).toEqual({ level: pixels, share: 0 })
        expect(textureLevel(pixels, 0.5).level).toBe(pixels)
        expect(textureLevel(pixels, 0.3)).toEqual({ level: pixels.half, share: 0 })
        expect(pixels.half!.width).toBe(48)
        const flat: PixelImage = { width: 8, height: 8, data: new Uint8ClampedArray(256) }
        expect(textureLevel(flat, 0.01).level).toBe(flat)
        // The share of the half goes up with no step, for two pictures, and for one picture that mixes the two.
        const shares = Array.from({ length: 41 }, (_, k) => textureLayers(pixels, 1 / (2 + k * 0.035), 1, true)).map((layers) => (layers[0]!.pixels === pixels ? layers[1]?.alpha ?? 0 : 1))
        expect(shares[0]).toBe(0)
        expect(shares.at(-1)).toBe(1)
        shares.forEach((share, i) => { if (i > 0) expect(share - shares[i - 1]!).toBeGreaterThanOrEqual(0); if (i > 0) expect(share - shares[i - 1]!).toBeLessThan(0.1) })
        const [mixed] = textureLayers(pixels, 1 / 2.7, 0.5, false), at = (texture: PixelImage, x: number, y: number) => texture.data[(y * texture.width + x) * 4]!
        expect(mixed!.alpha).toBe(0.5)
        // Two pictures over each other cover what one picture with the alpha would: here a half, with the two sizes in their shares.
        const [lower, upper] = textureLayers(pixels, 1 / 2.7, 0.5, true), through = (1 - lower!.alpha) * (1 - upper!.alpha)
        expect(through).toBeCloseTo(0.5, 6)
        expect(upper!.alpha).toBeCloseTo(0.25, 6)
        const middle = (at(pixels, 40, 20) + (at(pixels.half!, 20, 10) * 9 + at(pixels.half!, 19, 10) * 3 + at(pixels.half!, 20, 9) * 3 + at(pixels.half!, 19, 9)) / 16) / 2
        expect(Math.abs(at(mixed!.pixels, 40, 20) - middle)).toBeLessThan(2)
    })

    it('ends for a picture of no size, and for a soft shadow that is its own half', async () => {
        const own: { width: number; height: number; data: Uint8ClampedArray; half?: PixelImage } = { width: 4, height: 4, data: new Uint8ClampedArray(64) }
        own.half = own
        for (const scale of [0, 1e-9, 0.1]) expect(textureLevel(own, scale).level).toBe(own)
        expect(textureLevel(await still('slate'), 0).share).toBe(0)
        // The shadow, the wall and the brick draw nothing at a scale of 0, on both paths.
        const compiled = await scene((s) => {
            const wall = material('brick', { width: 480, height: 270, detail: 1, brick: [116, 35], joint: 6 }), card = rect(80, 60, { fill: '#ffffff', stroke: null })
            s.add(wall, contactShadow(card), card)
            s.update(card, (node, time) => { if (time > 0.5) node.set('sx', 0).set('sy', 0) })
            s.update(wall.brickAt(0, 0), (node, time) => { if (time > 0.5) node.set('sx', 0).set('sy', 0) })
            s.wait(1)
        })
        const frame = compiled.frame(0.9)
        expect(pictures(frame).every((op) => Math.abs(op.matrix[0] * op.matrix[3] - op.matrix[1] * op.matrix[2]) > 1e-9)).toBe(true)
        expect(frameToSvg(frame).length).toBeGreaterThan(0)
        expect(encodeGpuJob({ frames: [frame], width: 480, height: 270, dither: false }).byteLength).toBeGreaterThan(0)
    })

    it('lets the bytes of old textures go over a limit, and keeps what the last frames used', () => {
        const names = ['a', 'b', 'c'], owners = names.map(() => ({})), gone: string[] = []
        owners.forEach((owner, i) => holdBytes(owner, 'test', 1e12, () => { gone.push(names[i]!) }))
        for (let k = 0; k < 4; k++) { useBytes(owners[2]!, 'test'); frameDone(1.5e12) }
        expect(gone).toEqual(['a', 'b'])
        for (let k = 0; k < 6; k++) { useBytes(owners[2]!, 'test'); frameDone(0) }
        expect(gone).toEqual(['a', 'b'])
        for (let k = 0; k < 6; k++) frameDone(0)
        expect(gone).toEqual(['a', 'b', 'c'])
    })

    it('counts a mix of two sizes as any texture, and makes it again', async () => {
        const [mixed] = textureLayers(await still('slate', { seed: 55 }), 1 / 2.7, 1, false), before = mixed!.pixels.data, copy = before.slice()
        expect(mixed!.pixels.data).toBe(before)
        for (let k = 0; k < 6; k++) frameDone(0)
        expect(mixed!.pixels.data).not.toBe(before)
        expect(mixed!.pixels.data).toEqual(copy)
    })

    it('makes a texture again after its bytes went', async () => {
        const pixels = await still('plaster', { seed: 77 }), first = createHash('sha256').update(pixels.data).digest('hex'), before = pixels.data
        for (let k = 0; k < 6; k++) frameDone(0)
        expect(pixels.data).not.toBe(before)
        expect(createHash('sha256').update(pixels.data).digest('hex')).toBe(first)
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

    it('paints the same sizes on a canvas, and a dim copy at the size of its texture', async () => {
        interface Pen { images: [width: number, alpha: number][] }
        const scope = globalThis as { Path2D?: unknown; OffscreenCanvas?: unknown }, saved = [scope.Path2D, scope.OffscreenCanvas]
        const sizes: number[] = []
        const pen = (log: Pen | null): unknown => new Proxy({ globalAlpha: 1 } as Record<string, unknown>, { get: (target, name: string) =>
            name === 'drawImage' ? (image: { width: number }) => { log?.images.push([image.width, Math.round((target['globalAlpha'] as number) * 100) / 100]) }
                : name === 'createImageData' ? (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : name in target ? target[name] : () => undefined })
        scope.Path2D = class { moveTo() {} lineTo() {} bezierCurveTo() {} closePath() {} }
        scope.OffscreenCanvas = class { constructor(readonly width: number, readonly height: number) { sizes.push(width) } getContext() { return pen(null) } }
        try {
            const compiled = await scene((s) => { s.add(material('wood', { width: 480, height: 270, detail: 2 })); s.wait(1) })
            const paint = (frame: Frame, scale: number) => { const log: Pen = { images: [] }; paintFrame(pen(log) as never, frame, scale); return log.images }
            expect(paint(compiled.frame(0), 1)).toEqual([[960, 1]])
            expect(paint(compiled.frame(0), 0.5)).toEqual([[480, 1]])
            const two = paint(compiled.frame(0), 0.75)
            expect(two.map(([width]) => width)).toEqual([960, 480])
            expect(two[1]![1]).toBeGreaterThan(0.3)
            expect(two[1]![1]).toBeLessThan(0.7)
            const half = await scene((s) => { s.add(material('wood', { width: 480, height: 270, detail: 2 }).opacity(0.5)); s.wait(1) }), faded = paint(half.frame(0), 0.75)
            expect((1 - faded[0]![1]) * (1 - faded[1]![1])).toBeCloseTo(0.5, 1)
            expect(faded[0]![1]).toBeLessThan(0.5)
            const lit = await scene((s) => { const c = circle(20, { fill: '#ffffff' }); s.add(material('wood', { width: 480, height: 270, detail: 2 }), c); s.play(spotlight(c, { duration: 0 })); s.wait(1) })
            sizes.length = 0
            paint(lit.frame(0.5), 1)
            expect(sizes.at(-1)).toBe(960)
        } finally {
            ;[scope.Path2D, scope.OffscreenCanvas] = saved
        }
    })

    it('knows a frame with another texture, and one with the same, for the GPU page', async () => {
        const wall = material('brick', { width: 480, height: 270, detail: 1, lamp: true })
        const compiled = await scene((s) => { s.add(wall); s.wait(1); s.play(shift(wall.lamp!, 100, 0), { duration: 1 }) })
        expect(sameFrame(compiled.frame(0.2), compiled.frame(0.6))).toBe(true)
        expect(sameFrame(compiled.frame(0.2), compiled.frame(1.5))).toBe(false)
        // The pixels of a scalar field can change in place.
        const field = await scene((s) => { s.add(scalarField(() => 1, { x: [0, 1], y: [0, 1], domain: [0, 1], colors: ['#000000', '#ffffff'], resolution: 4 })); s.wait(1) })
        expect(sameFrame(field.frame(0.2), field.frame(0.2))).toBe(false)
    })

    it('stays dim beside a spotlight while it fades', async () => {
        const dims = async (opacity: number) => {
            const compiled = await scene((s) => {
                const c = circle(20, { fill: '#ffffff' }), wall = material('brick', { width: 480, height: 270, detail: 1 })
                wall.write('AB', { size: 90 })
                s.add(wall.opacity(opacity), c)
                s.play(spotlight(c, { duration: 0 }))
                s.wait(1)
            })
            return flatOps(compiled.frame(0.5).ops).flatMap((op) => (op.kind === 'image' ? [op.dim] : []))
        }
        const whole = await dims(1)
        expect(whole.length).toBeGreaterThan(1)
        expect(whole.every((dim) => dim! < 0.5)).toBe(true)
        expect(await dims(0.9)).toEqual(whole)
    })

    it('keeps the bloom of the look off a wall that a light lies over', async () => {
        const bloom = async (add: (s: Stage) => void) => (await scene((s) => { s.add(material('paper', { width: 480, height: 270, detail: 1 })); add(s); s.wait(1) }, { bloom: undefined })).frame(0).bloom
        expect(await bloom((s) => s.add(vignette()))).toBe(await bloom(() => {}))
    })

    it('sends both sizes of a texture that shows between them, and looks into layers', async () => {
        const compiled = await scene((s) => { s.add(layer(material('wood', { width: 480, height: 270, detail: 2 }), circle(20, { fill: '#ffffff' })).opacity(0.5)); s.wait(1) })
        const frame = compiled.frame(0)
        expect(frame.ops.map(({ kind }) => kind)).toEqual(['layer'])
        const open = (width: number) => ((decodeGpuJob(encodeGpuJob({ frames: [frame], width, height: width * 9 / 16, dither: false }).buffer as ArrayBuffer) as GpuFrameJob).frames[0]!.ops[0] as LayerOp).ops[0] as ImageOp
        const two = open(360).image.pixels!
        expect([two.width, two.half!.width, two.half!.data.length]).toEqual([960, 480, 480 * two.half!.height * 4])
        expect(textureLevel(two, 360 / 480 / 2).share).toBeGreaterThan(0)
        const one = open(480).image.pixels!
        expect(one.half).toBe(one)
        expect(framesToJob([frame], 360, background).textures).toHaveLength(2)
        expect(sameFrame(frame, compiled.frame(0.5))).toBe(true)
        const other = await scene((s) => { s.add(layer(material('wood', { width: 480, height: 270, detail: 2, seed: 2 }), circle(20, { fill: '#ffffff' })).opacity(0.5)); s.wait(1) })
        expect(sameFrame(frame, other.frame(0))).toBe(false)
    })

    it('rasterizes a texture in a layer, and in the matte of one', async () => {
        const build = (s: Stage) => { s.add(layer(material('brick', { width: 480, height: 270, detail: 1 })).matte(material('slate', { shape: circle(60), detail: 1 }))); s.wait(1) }
        const compiled = await scene(build), pool = new RasterPool(1)
        try {
            const job = framesToJob([compiled.frame(0)], 480, background, 270), px = await pool.run(job)
            expect(px[(135 * 480 + 240) * 4]).toBeGreaterThan(60)
            expect(px[(135 * 480 + 60) * 4]).toBe(0x20)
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

    it('compares text with the light that is there: a lamp, a light of the film, a scrim, a line around the letters, and the hole of a shape', async () => {
        const contrast = async (build: (s: Stage) => void) => (await check(build)).diagnostics.filter(({ code }) => code === 'film.text_contrast').map(({ text: words }) => words)
        const dark = (color: string) => (s: Stage) => { s.add(material('plaster', { lamp: { at: [-900, -500], reach: 200 } }), text('words', { size: 90, color }).at(500, 300)); s.wait(3) }
        expect(await contrast(dark('#ffffff'))).toEqual([])
        expect(await contrast(dark('#000000'))).toEqual(['words'])
        expect(await contrast((s) => { const words = text('lit', { size: 90, color: '#ffffff' }); s.add(material('paper', { width: 2000, height: 1200 }), words); s.play(spotlight(words), { duration: 0.5 }); s.wait(3) })).toEqual([])
        const scrim = (alpha: number) => (s: Stage) => { s.add(material('paper', { width: 2000, height: 1200 }), rect(1920, 1080, { fill: '#000000', stroke: null }).opacity(alpha), text('over', { size: 90, color: '#ffffff' })); s.wait(3) }
        expect(await contrast(scrim(0.7))).toEqual([])
        expect(await contrast(scrim(0.1))).toEqual(['over'])
        expect(await contrast((s) => { const words = text('ringed', { size: 160, color: '#8b5240' }); for (const glyph of words.chars) glyph.stroke('#ffffff', 8); s.add(material('brick'), words); s.wait(3) })).toEqual([])
        // A picture over a material hides it, and the check knows no color of it.
        const sky = () => scalarField(() => 1, { x: [0, 1], y: [0, 1], domain: [0, 1], colors: ['#ffffff', '#ffffff'], width: 700, height: 300, resolution: 4 })
        expect(await contrast((s) => { s.add(material('slate'), sky(), text('on it', { size: 80, color: '#222222' })); s.wait(3) })).toEqual([])
        expect(await contrast((s) => { s.add(material('slate'), text('on it', { size: 80, color: '#222222' })); s.wait(3) })).toEqual(['on it'])
        const frame = [...rectPath(-500, -300, 1000, 600), ...rectPath(-450, -250, 900, 500).map(reverseRing)]
        expect(await contrast((s) => { s.add(material('paper', { shape: frame }), text('inside', { size: 80, color: '#ffffff' })); s.wait(3) })).toEqual([])
    })

    it('reads the letters of a material that fades, and leaves a loose brick under letters alone', async () => {
        expect(await codes((s) => { const m = material('slate', { width: 1800, height: 1000 }); m.write('tiny', { size: 20 }); m.opacity(0.9); s.add(m); s.wait(6) })).toEqual(['film.text_small tiny'])
        expect(await codes((s) => { const m = material('brick'); m.write('GAP', { size: 200 }); s.add(m); m.brickAt(0, 0).shift(0, 300); s.wait(6) })).toEqual([])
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
