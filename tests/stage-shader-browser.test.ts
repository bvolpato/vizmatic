import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { decode } from 'fast-png'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { checkFilmFile } from '../src/film-cli'
import { circle, compileFilm, film, group, letters, numbers, picture, rect, shader, tileAt, type ImageOp, type ShaderOptions, type Stage } from '../src/stage'
import { renderFilmFrame } from '../src/stage/export'
import { GpuBrowser } from '../src/stage/gpu-browser'
import { GLSL_LIBRARY } from '../src/stage/gpu-glsl-library'
import { GpuPictures } from '../src/stage/gpu-pictures'

describe.runIf(process.env.VIZMATIC_BROWSER_TESTS === '1')('a shader in a browser', () => {
    // One page for all of it.
    const held = new GpuPictures()
    let folder = ''
    beforeAll(async () => {
        vi.stubEnv('VIZMATIC_BROWSER_EXECUTABLE_PATH', process.env.VIZMATIC_BROWSER_EXECUTABLE_PATH ?? chromium.executablePath())
        folder = await mkdtemp(join(tmpdir(), 'vizmatic-shader-'))
    })
    afterAll(async () => {
        await held.close()
        await rm(folder, { recursive: true, force: true })
        vi.unstubAllEnvs()
    })

    const filmOf = (put: (s: Stage) => void) => compileFilm(film({ width: 160, height: 90, fps: 30, bloom: 0, background: '#000000' }, (s) => { put(s); s.wait(2) }))
    async function stillOf(put: (s: Stage) => void, time = 1, width = 160, options: Parameters<typeof renderFilmFrame>[3] = {}) {
        const { outputPath } = await renderFilmFrame(await filmOf(put), time, join(folder, `${Math.round(performance.now() * 1000)}.png`), { width, ...options })
        const { data, channels } = decode(await readFile(outputPath)), height = data.length / channels / width
        const at = (x: number, y: number) => [0, 1, 2].map((c) => data[(y * width + x) * channels + c]!)
        /** How much light there is, where its middle is, and how far it goes from there to the right and down. */
        const spot = () => {
            let all = 0, sx = 0, sy = 0, xx = 0, yy = 0
            for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
                const v = lightOf(at(x, y)[0]!)
                all += v; sx += v * (x + 0.5); sy += v * (y + 0.5); xx += v * (x + 0.5) ** 2; yy += v * (y + 0.5) ** 2
            }
            return { light: all, x: sx / all, y: sy / all, wide: Math.sqrt(xx / all - (sx / all) ** 2), tall: Math.sqrt(yy / all - (sy / all) ** 2) }
        }
        return { data: Uint8Array.from(data), at, spot }
    }
    const lightOf = (byte: number) => (byte / 255 <= 0.04045 ? byte / 255 / 12.92 : ((byte / 255 + 0.055) / 1.055) ** 2.4)
    const paint = (glsl: string, options: Partial<ShaderOptions> = {}) => (s: Stage) => { s.add(shader({ glsl, samples: 4, ...options })) }
    const near = (a: readonly number[], b: readonly number[], by = 1) => a.forEach((v, i) => expect(Math.abs(v - b[i]!), `${a} and ${b}`).toBeLessThanOrEqual(by))

    it('shows the colors of a screen as they are, under and over the marks of the stage', async () => {
        const still = await stillOf((s) => {
            s.add(circle(40, { fill: '#ff0000' }))
            s.add(shader({ width: 80, height: 90, samples: 4, glsl: 'vec3 paint(vec2 at) { return fromScreen(vec3(0.2, 0.4, 0.6)); }' }).at(40, 0))
            s.add(circle(10, { fill: '#00ff00' }).at(60, 0))
        })
        near(still.at(100, 45), [51, 102, 153])
        near(still.at(60, 45), [255, 0, 0])
        near(still.at(140, 45), [0, 255, 0])
        // Its left edge is at a whole pixel, so it is sharp.
        near(still.at(79, 45), [255, 0, 0])
        near(still.at(80, 45), [51, 102, 153])
    }, 60_000)

    it('has y down in paint, an alpha, and the same bytes in any order', async () => {
        const put = paint('vec4 paint(vec2 at) { return vec4(1.0, 1.0, 1.0, at.y > 0.0 ? 0.5 + 0.0 * time : fract(time)); }')
        const [late, early] = [await stillOf(put, 1.5), await stillOf(put, 0.25)]
        near(late.at(80, 80), [128, 128, 128], 2)
        near(early.at(80, 10), [64 + 4, 64 + 4, 64 + 4], 4)
        expect((await stillOf(put, 0.25)).data).toEqual(early.data)
        expect((await stillOf(put, 1.5)).data).toEqual(late.data)
    })

    it('is drawn at the size of the output through a camera that zooms', async () => {
        const still = await stillOf((s) => {
            s.add(shader({ samples: 4, glsl: 'vec3 paint(vec2 at) { return vec3(step(length(at - vec2(10.0, 0.0)), 5.0)); }' }))
            s.camera.set('sx', 4)
            s.camera.at(10, 0)
        }, 1, 320)
        // The disc is in the middle of the frame, 5 * 4 * 2 pixels to its edge.
        near(still.at(160 + 36, 90), [255, 255, 255])
        near(still.at(160 + 44, 90), [0, 0, 0])
    })

    it('reads letters, lists, grids and drawings', async () => {
        const still = await stillOf((s) => {
            s.add(shader({
                samples: 1, width: 160, height: 90,
                textures: {
                    ring: letters(circle(20, { stroke: 'ink', width: 10 }), { size: 50, detail: 256 }), colors: [[1, 0, 0], [0, 1, 0]], grid: numbers([0, 1, 2, 3], { size: [2, 2], smooth: false }),
                    sheet: picture(group(rect(20, 20, { fill: '#ffffff', stroke: null }))),
                },
                glsl: `vec3 paint(vec2 at) {
                    vec3 c = colors(colorsCount - 1) * step(ring(at + vec2(50.0, 0.0)), 0.0);
                    if (at.x > 60.0) c = vec3(texelFetch(grid, ivec2(1, 1), 0).r / 3.0);
                    return c + sheet(at - vec2(30.0, 0.0)).rgb * vec3(0.0, 0.0, 1.0);
                }`,
            }))
        })
        near(still.at(30 + 20, 45), [0, 255, 0])
        near(still.at(30, 45), [0, 0, 0])
        near(still.at(110, 45), [0, 0, 255])
        near(still.at(150, 45), [255, 255, 255])
    }, 60_000)

    it('reads many words from one sheet, at their places', async () => {
        // Each word is a row of its own. Its ink goes as far as its size says, and its neighbor on the sheet is not in it.
        const still = await stillOf((s) => {
            s.add(shader({ samples: 1, textures: { name: letters(['HHH', 'HH', 'g'], { size: 12 }) }, glsl: 'vec3 paint(vec2 at) { int i = int(floor((at.y + 45.0) / 30.0)); vec2 q = at - vec2(0.0, float(i) * 30.0 - 30.0); return vec3(step(name(i, q), 0.0), step(abs(q.x), nameSize(i).x * 0.5) * step(abs(q.y), 2.0), float(nameCount) / 3.0); }' }))
        })
        const ink = (row: number) => Array.from({ length: 160 }, (_, x) => x).filter((x) => Array.from({ length: 30 }, (_, y) => still.at(x, row * 30 + y)[0]!).some((v) => v > 128))
        const size = (row: number) => Array.from({ length: 160 }, (_, x) => x).filter((x) => still.at(x, row * 30 + 15)[1]! > 128)
        for (const row of [0, 1, 2]) {
            expect(Math.abs(ink(row)[0]! - size(row)[0]!)).toBeLessThanOrEqual(1)
            expect(Math.abs(ink(row).at(-1)! - size(row).at(-1)!)).toBeLessThanOrEqual(1)
        }
        expect(ink(0).length).toBeGreaterThan(ink(1).length * 1.3)
        const rows = (row: number) => Array.from({ length: 30 }, (_, y) => y).filter((y) => Array.from({ length: 160 }, (_, x) => still.at(x, row * 30 + y)[0]!).some((v) => v > 128))
        // A capital is 12 high, around the middle. A g goes under the line.
        expect(Math.abs(rows(0)[0]! - 9)).toBeLessThanOrEqual(1)
        expect(Math.abs(rows(0).at(-1)! - 20)).toBeLessThanOrEqual(1)
        expect(rows(2).at(-1)!).toBeGreaterThan(21)
        near(still.at(80, 2), [0, 0, 255])
    }, 60_000)

    it('reads the noise that a film has too, and none where it is finer than a pixel', async () => {
        const still = await stillOf(paint(`vec4 paint(vec2 at) {
            vec2 c = floor(pixel / 4.0);
            if (c.y > 20.0) return vec4(vec3(0.5 + tile(vec3(c * 7.3, 1.0), 40.0).x), 1.0);
            vec4 v = tile(vec3(c.x * 0.73 - 9.0, c.y * 1.91, 0.5)) * vec4(0.8, 0.5, 1.6, 0.5) + vec4(0.5, 0.5, 0.0, 0.5);
            return vec4(fromScreen(vec3(v[int(mod(c.x, 4.0))])), 1.0);
        }`, { samples: 1, shutter: 0 }), 1, 160, { dither: false })
        for (let y = 0; y < 20; y++) for (let x = 0; x < 40; x++) {
            const k = x % 4, want = tileAt([Math.fround(x * 0.73 - 9), Math.fround(y * 1.91), 0.5])[k]! * [0.8, 0.5, 1.6, 0.5][k]! + (k === 2 ? 0 : 0.5)
            expect(Math.abs(still.at(x * 4 + 2, y * 4 + 2)[0]! - want * 255), `${x} ${y}`).toBeLessThan(2)
        }
        for (let x = 2; x < 160; x += 4) near(still.at(x, 88), [188, 188, 188], 3)
        // How strong the fine noise is, for pixels of some widths. A wave of it is a quarter of a unit.
        const strength = async (wide: string) => { const still = await stillOf(paint(`vec4 paint(vec2 at) { vec2 c = floor(pixel / 2.0); return vec4(fromScreen(vec3(0.5 + 0.5 * tile(vec3(c * 1.37, 0.4), ${wide}).w)), 1.0); }`, { samples: 1, shutter: 0 }), 1, 160, { dither: false }); let sum = 0; for (let y = 1; y < 90; y += 2) for (let x = 1; x < 160; x += 2) sum += (still.at(x, y)[0]! / 255 - 0.5) ** 2; return Math.sqrt(sum) }
        const all = await strength('0.0')
        expect(await strength('0.03') / all).toBeGreaterThan(0.9)
        expect(await strength('0.12') / all).toSatisfy((v: number) => v > 0.35 && v < 0.85)
        expect(await strength('0.3') / all).toSatisfy((v: number) => v > 0.02 && v < 0.35)
    }, 60_000)

    it('keeps functions, structs and values of an author that have a new name of the library', async () => {
        const still = await stillOf(paint(`
            struct Window { float a; };
            const float fine = 0.25;
            vec2 nearer(vec2 a, vec2 b) { return a; }
            float tile(vec2 p) { return 0.5; }
            bool inBox(vec3 a, vec3 b) { return true; }
            Window window(float a) { return Window(a); }
            vec3 paint(vec2 at) { vec2 hitBall = vec2(1.0); Window w = window(1.0); return fromScreen(vec3(tile(at), nearer(vec2(fine), hitBall).x, inBox(vec3(0.0), vec3(1.0)) ? w.a : 0.0)); }`))
        near(still.at(80, 45), [128, 64, 255])
    })

    it('limits the light of one sample, also where the same GLSL has no limit', async () => {
        // One of 32 samples is a speck.
        const speck = 'vec3 paint(vec2 at) { return vec3(random(1) < 0.03 ? 900.0 : 0.1); }', options = { samples: { film: 64, least: 64 }, tone: 'plain' as const }
        const light = async (most?: number) => { const still = await stillOf(paint(speck, { ...options, ...(most === undefined ? {} : { mostLight: most }) })); let sum = 0; for (let y = 10; y < 80; y++) for (let x = 10; x < 150; x++) sum += lightOf(still.at(x, y)[0]!); return sum / 70 / 140 }
        expect(await light()).toBeGreaterThan(0.6)
        expect(Math.abs(await light(2) - (0.97 * 0.1 + 0.03 * 2))).toBeLessThan(0.02)
        // A color keeps its hue.
        near((await stillOf(paint('vec3 paint(vec2 at) { return vec3(8.0, 4.0, 0.0); }', { mostLight: 1, tone: 'plain' }))).at(80, 45), [255, 188, 0])
    }, 60_000)

    it('names the textures of a picture that has too many', async () => {
        const textures = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`t${i}`, numbers([0, 1, 2, 3], { size: [2, 2] })])), sum = (n: number) => Array.from({ length: n }, (_, i) => `t${i}(at)`).join(' + ')
        // Those that the GLSL does not read do not count.
        await stillOf(paint(`vec3 paint(vec2 at) { return vec3(${sum(4)}); }`, { textures }))
        await expect(stillOf(paint(`vec3 paint(vec2 at) { return vec3(tile(vec3(at, 0.0)).x + ${sum(40)}); }`, { textures, name: 'many' }))).rejects.toThrow(/shader 'many': the GLSL reads 42 textures, and this GPU has \d+ for one picture: t0, t1, .*t39, the noise of tile, the noise of the library\. Put words on one sheet/)
    }, 60_000)

    it('goes through the map for shadows where there is one, and through the map for all else', async () => {
        const of = async (map: string, shadowMap: string) => (await stillOf((s) => { s.add(shader({
            samples: 4, tone: 'plain', glare: 0, camera: { eye: [0, -10, 2], target: [0, 0, 1], lens: 400 },
            glsl: `${map}\n${shadowMap}\nvec3 light(Ray ray) { return vec3(shadow(vec3(0.0, 0.0, 0.01), UP), occlusion(vec3(0.0, 0.0, 0.01), UP), windowShadow(window(vec3(0.0, 0.0, 9.0), vec3(0.1, 0.0, 0.0), vec3(0.0, 0.1, 0.0), vec3(1.0)), vec3(0.0, 0.0, 0.01))); }`,
        })) })).at(80, 45)
        const BALL = '(vec3 p) { return min(p.z, sdSphere(p - vec3(0.0, 0.0, 1.0), 1.0)); }', FREE = '(vec3 p) { return 10.0; }'
        const [shadow, occlusion, window] = await of(`float map${BALL}`, '')
        expect([shadow, window]).toEqual([0, 0])
        expect(occlusion).toBeLessThan(150)
        // A helper of the film that is called something else changes nothing.
        expect(await of(`float map${BALL}`, `float block${FREE}`)).toEqual([shadow, occlusion, window])
        // What hides the light is in the map for shadows, and what is near is in the map.
        expect(await of(`float map${BALL}`, `float shadowMap${FREE}`)).toEqual([255, occlusion, 255])
        expect(await of(`float map${FREE}`, `float shadowMap${BALL}`)).toEqual([0, 255, 0])
        // With no other map, it is for both.
        expect(await of('', `float shadowMap${BALL}`)).toEqual([0, occlusion, 0])
    })

    it('has other random numbers in another stream', async () => {
        const still = await stillOf(paint('vec3 paint(vec2 at) { return fromScreen(vec3(random(3), random(3, 1), random(3, 2))); }', { samples: 1, shutter: 0 }), 1, 160, { dither: false })
        const lists = [0, 1, 2].map((c) => Array.from({ length: 140 * 80 }, (_, i) => still.at(10 + i % 140, 5 + Math.floor(i / 140))[c]! / 255)), mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length
        for (const list of lists) {
            expect(Math.abs(mean(list) - 0.5)).toBeLessThan(0.02)
            expect(Math.abs(Math.sqrt(mean(list.map((v) => (v - 0.5) ** 2))) - 0.289)).toBeLessThan(0.02)
        }
        for (const [a, b] of [[0, 1], [0, 2], [1, 2]] as const) expect(Math.abs(mean(lists[a]!.map((v, i) => (v - 0.5) * (lists[b]![i]! - 0.5))) / 0.083)).toBeLessThan(0.08)
    })

    it('marches a scene with the camera of spot, and hides a light behind it', async () => {
        const camera = { eye: [0, -10, 0], target: [0, 0, 0], lens: 400 } as const
        const put = (y: number) => (s: Stage) => { s.add(shader({
            samples: 4, tone: 'plain', glare: 0, camera, points: { star: { at: [[0, y, 0]], color: '#ffffff', size: 0.5 } },
            glsl: `float map(vec3 p) { return sdBox(p - vec3(0.5, 0.0, 0.0), vec3(1.0, 0.1, 0.5)); }
                vec3 light(Ray ray) { Hit hit = march(ray); seen(hit, surface(vec3(1.0), 0.5)); return hit.found ? fromScreen(vec3(0.5, 0.0, 0.0)) : vec3(0.0); }`,
        })) }
        const behind = await stillOf(put(3)), before = await stillOf(put(-3))
        // The wall is from -0.5 to 1.5, and a unit is 40 pixels at its place.
        near(behind.at(80, 45), [128, 0, 0], 2)
        near(behind.at(80 + 50, 45), [128, 0, 0], 2)
        expect(before.at(80, 45)[1]).toBeGreaterThan(200)
    })

    it('has smooth edges, at their places', async () => {
        for (const edge of [10, 10.25, 10.5]) {
            const still = await stillOf(paint(`vec3 paint(vec2 at) { return vec3(step(at.x, ${edge.toFixed(2)})); }`, { samples: 32 })), row = Array.from({ length: 20 }, (_, i) => lightOf(still.at(80 + i, 45)[0]!))
            expect(Math.abs(row.reduce((a, b) => a + b, 0) - edge), `an edge at ${edge}`).toBeLessThan(0.2)
            expect(row.slice(8, 13).filter((v) => v > 0.02 && v < 0.98).length).toBeGreaterThan(0)
        }
        // The samples of a draft are those of a draft.
        const edge = paint('vec3 paint(vec2 at) { return vec3(step(at.x, 10.5)); }', { samples: { film: 1, draft: 16 } })
        expect((await stillOf(edge)).at(90, 45)[0]).toSatisfy((v: number) => v === 0 || v === 255)
        expect((await stillOf(edge, 1, 160, { quality: 'draft' })).at(90, 45)[0]).toSatisfy((v: number) => v > 120 && v < 240)
    })

    it('has as many samples in each part as its noise needs, and no seam between the parts', async () => {
        // At the left a flat color, at the right noise, with an edge between them.
        const NOISY = 'vec3 paint(vec2 at) { return fromScreen(vec3(at.x < 0.0 ? 0.3 : 0.3 + 0.4 * random(int(at.y) & 3))); }'
        const of = async (samples: ShaderOptions['samples'], glsl = NOISY) => stillOf(paint(glsl, { samples, shutter: 0 }), 1, 160, { dither: false })
        const spread = (still: Awaited<ReturnType<typeof stillOf>>, x0: number) => { const list = Array.from({ length: 60 * 80 }, (_, i) => still.at(x0 + i % 60, 5 + Math.floor(i / 60))[0]!), mean = list.reduce((a, b) => a + b, 0) / list.length; return { mean, sd: Math.sqrt(list.reduce((a, b) => a + (b - mean) ** 2, 0) / list.length) } }
        const all = await of({ film: 16, least: 16 }), some = await of(16), most = await of({ film: 16, most: 64 })
        // What has noise has all of the samples, so it is what it is with all of them.
        for (const x of [100, 120, 150]) near(some.at(x, 40), all.at(x, 40), 1)
        near(some.at(40, 40), [77, 77, 77])
        expect(Math.abs(spread(some, 90).mean - spread(all, 90).mean)).toBeLessThan(0.3)
        expect(spread(most, 90).sd).toBeLessThan(spread(all, 90).sd * 0.75)
        // An alpha, points and a drawing over it are divided by the same numbers.
        const clear = await of(16, 'vec4 paint(vec2 at) { return vec4(1.0, 1.0, 1.0, at.x < 0.0 ? 0.5 : random(0)); }')
        near(clear.at(40, 40), [128, 128, 128], 1)
        // A soft shade has no step at the parts, which are 8 pixels wide.
        const shade = await of(16, 'vec3 paint(vec2 at) { return fromScreen(vec3(0.2 + 0.002 * (at.x + 80.0) + (at.x > 20.0 ? 0.1 * (random(1) - 0.5) : 0.0))); }')
        for (let x = 8; x < 88; x += 8) expect(Math.abs(shade.at(x, 45)[0]! - shade.at(x - 1, 45)[0]!)).toBeLessThanOrEqual(1)
    })

    it('blurs what moves around the time of the frame, where spot says that it is', async () => {
        const still = { shutter: 0.1, samples: 16, tone: 'plain' as const, glare: 0 }, camera = { eye: [0, -10, 0], target: [0, 0, 0], lens: 1000 } as const
        const DISC = 'vec3 paint(vec2 at) { return vec3(step(length(at - vec2(x, 0.0)), 4.0)); }', SPHERE = 'float map(vec3 p) { return sdSphere(p, 0.04); }\nvec3 light(Ray ray) { return march(ray).found ? vec3(1.0) : vec3(0.0); }'
        // All go to the right, 200 pixels in a second, and are at 10 pixels now.
        const ways: Record<string, ShaderOptions> = {
            time: { ...still, glsl: DISC.replace('x,', '(time - 0.95) * 200.0,') },
            uniform: { ...still, glsl: DISC, uniforms: { x: (t) => (t - 0.95) * 200 } },
            camera: { ...still, glsl: SPHERE, camera: (t) => ({ ...camera, eye: [(0.95 - t) * 2, -10, 0], target: [(0.95 - t) * 2, 0, 0] }) },
            points: { ...still, glsl: 'vec3 light(Ray ray) { return vec3(0.0); }', camera, points: { p: { at: (t) => [[(t - 0.95) * 2, 0, 0]], color: '#ffffff', size: 0.04 } } },
        }
        for (const [name, options] of Object.entries(ways)) {
            const { x, y, wide, tall } = (await stillOf((s) => { s.add(shader(options)) })).spot()
            expect(Math.abs(x - 90), `${name} is at ${x}`).toBeLessThan(0.4)
            expect(Math.abs(y - 45)).toBeLessThan(0.3)
            // The way while the shutter is open is 20 pixels.
            expect(wide / tall, `${name} is ${wide} wide and ${tall} tall`).toBeGreaterThan(2.2)
        }
    })

    it('has no fine detail where it is not sharp', async () => {
        const of = async (aperture: number) => (await stillOf((s) => { s.add(shader({ samples: 4, tone: 'plain', glare: 0, camera: { eye: [0, -10, 0], target: [0, 0, 0], lens: 1000, aperture, focus: 5 }, glsl: 'vec3 light(Ray ray) { return vec3(fine(20.0, 0.1), fine(5.0, 0.1), fine(20.0, 3.0)); }' })) })).at(80, 45)
        expect(await of(0)).toEqual([255, 255, 255])
        expect(await of(0.1)).toEqual([0, 255, 255])
    })

    it('blurs what is not at the distance that is sharp', async () => {
        const of = async (aperture: number, focus: number, options: Partial<ShaderOptions>) => (await stillOf((s) => { s.add(shader({
            samples: 64, tone: 'plain', glare: 0, camera: { eye: [0, -10, 0], target: [0, 0, 0], lens: 1000, aperture, focus }, glsl: 'vec3 light(Ray ray) { return vec3(0.0); }', ...options,
        })) })).spot()
        const ways: Partial<ShaderOptions>[] = [{ exposure: 8, glsl: 'float map(vec3 p) { return sdSphere(p, 0.02); }\nvec3 light(Ray ray) { return march(ray).found ? vec3(1.0) : vec3(0.0); }' }, { points: { p: { at: [[0, 0, 0]], color: '#ffffff', size: 0.02, strength: 8 } } }]
        for (const way of ways) {
            // A disc of radius r is r / 2 wide in this measure. Its radius is 0.1 * 1000 * (1 / 5 - 1 / 10) pixels.
            const open = await of(0.1, 5, way), sharp = await of(0.1, 10, way), closed = await of(0, 5, way)
            expect(Math.abs(open.wide - 5), `${open.wide}`).toBeLessThan(0.7)
            expect(Math.abs(open.tall - 5)).toBeLessThan(0.7)
            for (const { wide } of [sharp, closed]) expect(wide).toBeLessThan(2)
            for (const { x, y } of [open, sharp, closed]) expect(Math.hypot(x - 80, y - 45)).toBeLessThan(0.4)
        }
    })

    it('shows nothing of the picture before where its GLSL leaves a pixel out', async () => {
        const put = (glsl: string) => (s: Stage) => { s.add(shader({ samples: 2, shutter: 0, tone: 'plain', glare: 0, camera: { eye: [0, -8, 1], target: [0, 0, 0], lens: 400 }, points: { p: { at: [[0, 0, 0.5]], size: 0.05 } }, glsl })) }
        await stillOf(put('vec3 light(Ray ray) { return vec3(0.9, 0.0, 0.9); }'))
        const still = await stillOf(put('vec3 light(Ray ray) { if (ray.direction.x < 0.0) discard; return vec3(0.2); }'))
        near(still.at(20, 80), [0, 0, 0])
        near(still.at(140, 80), [124, 124, 124], 2)
    })

    it('lights what is near its points', async () => {
        const of = async (reach: number) => (await stillOf((s) => { s.add(shader({
            samples: 4, tone: 'plain', glare: 0, camera: { eye: [0, -10, 4], target: [0, 0, 0], lens: 400 }, points: { p: { at: [[0, 0, 0.5]], color: '#ffffff', size: 0.02, reach, shown: false } },
            glsl: 'vec3 light(Ray ray) { Hit hit = ground(ray, 0.0); seen(hit, surface(vec3(1.0), 0.8)); return vec3(0.0); }',
        })) })).spot().light
        expect(await of(0)).toBe(0)
        expect(await of(2)).toBeGreaterThan(20)
    })

    it('has the tones, the exposure, the glare, the vignette and the grain that it says', async () => {
        const of = async (glsl: string, options: Partial<ShaderOptions> = {}, x = 80, y = 45) => (await stillOf(paint(`vec3 paint(vec2 at) { return ${glsl}; }`, options))).at(x, y)
        for (const [light, want, tone] of [
            ['vec3(0.18)', [118, 118, 118], 'plain'], ['vec3(0.18)', [141, 141, 141], 'film'], ['vec3(1.0)', [231, 231, 231], 'film'], ['vec3(8.0)', [255, 255, 255], 'film'],
            ['vec3(2.0, 0.0, 0.0)', [238, 44, 33], 'film'], ['vec3(10.0, 0.0, 0.0)', [234, 136, 123], 'film'], ['vec3(0.0, 0.0, 4.0)', [13, 66, 225], 'film'], ['vec3(0.5)', [181, 181, 181], 'neutral'],
        ] as const) near(await of(light, { tone }), want, 2)
        near(await of('vec3(0.1)', { exposure: 2 }), await of('vec3(0.2)'))
        // A lens spreads the light of a disc over what is dark beside it.
        const disc = 'vec3(4.0 * step(length(at), 10.0))'
        expect((await of(disc, {}, 120))[0]).toBe(0)
        expect((await of(disc, { glare: 0.2 }, 120))[0]).toBeGreaterThan(5)
        expect((await of('vec3(0.5)', { vignette: 0.8 }, 2, 2))[0]).toBeLessThan((await of('vec3(0.5)', { vignette: 0.8 }))[0]! - 40)
        const grainy = await stillOf(paint('vec3 paint(vec2 at) { return fromScreen(vec3(128.0 / 255.0)); }', { grain: 0.5 })), plain = await stillOf(paint('vec3 paint(vec2 at) { return fromScreen(vec3(128.0 / 255.0)); }'))
        expect(new Set(plain.data.filter((_, i) => i % 4 === 0)).size).toBe(1)
        expect(new Set(grainy.data.filter((_, i) => i % 4 === 0)).size).toBeGreaterThan(8)
    })

    it('has no steps in a soft shade, and none of that noise when the export has no dither', async () => {
        const SHADE = paint('vec3 paint(vec2 at) { return fromScreen(vec3((at.x / size.x + 0.5) * 4.0 / 255.0)); }'), soft = await stillOf(SHADE), hard = await stillOf(SHADE, 1, 160, { dither: false })
        for (let x = 4; x < 152; x += 8) {
            let sum = 0
            for (let y = 0; y < 90; y++) for (let k = 0; k < 4; k++) sum += soft.at(x + k, y)[0]!
            expect(Math.abs(sum / 360 - (x + 2) / 40), `at ${x}`).toBeLessThan(0.15)
            expect(new Set(Array.from({ length: 90 }, (_, y) => hard.at(x, y)[0])).size).toBe(1)
        }
    })

    it('keeps one bad sample out of the sum, and takes the light of a spotlight', async () => {
        // Half of the samples are no numbers, or have no end.
        const half = await stillOf(paint('vec3 paint(vec2 at) { float no = at.x * 0.0; return vec3(random(3) < 0.25 ? no / no : random(3) < 0.5 ? exp2(200.0 + no) : 1.0); }', { samples: 64 }))
        expect(lightOf(half.at(40, 45)[0]!)).toSatisfy((v: number) => v > 0.3 && v < 0.7)
        const frame = (await filmOf(paint('vec3 paint(vec2 at) { return fromScreen(vec3(1.0, 0.0, 0.0)); }'))).frame(1), op = frame.ops[0] as ImageOp
        const pixelOf = async (ops: ImageOp[]) => [...((await held.frame({ ...frame, ops }, 160)).ops[0] as ImageOp).image.pixels!.data.slice(0, 4)]
        near(await pixelOf([{ ...op, dim: 0.25, backdrop: [0, 0, 255, 1] }]), [64, 0, 191, 255])
    })

    it('has one browser for all of its users, and closes it with the last one', async () => {
        const [one, two] = await Promise.all([GpuBrowser.launch(() => {}), GpuBrowser.launch(() => {})])
        await one.close()
        expect(await two.send('Browser.getVersion')).toMatchObject({ product: expect.any(String) })
        await two.close()
    })

    it('compiles all of its library, with each axis up', async () => {
        const all = GLSL_LIBRARY.filter(({ hidden }) => !hidden).map(({ name }) => `${name}()`).join(' ')
        for (const up of ['z', 'y'] as const) await stillOf(paint(`
            #ifdef NEVER
            ${all}
            #endif
            float map(vec3 p) { return p.z; } float land(vec2 p) { return 0.0; } float air(vec3 p) { return 0.0; } vec3 airLight(vec3 p) { return vec3(0.0); }
            vec3 light(Ray ray) { return vec3(0.5); }`, { up, camera: { eye: [0, -5, 1], target: [0, 0, 0] } }))
    }, 60_000)

    it.each([0, 1, 2])('has a library whose numbers are right: part %i', async (part) => {
        /** The second read of `tileFbm(vec3(3.1, 0.2, 7.0), 9)`. */
        const second = tileAt([[0, -0.8, -0.6], [0.8, 0.36, -0.48], [0.6, -0.48, 0.64]].map((row) => (row[0]! * 3.1 + row[1]! * 0.2 + row[2]! * 7) * 16.3 + 17.3) as unknown as [number, number, number])[0]
        /** How much of the light of all around comes from a rectangle in front of a place, with these half sides over its distance. */
        const form = (x: number, y: number) => 4 * (x / Math.hypot(1, x) * Math.atan(y / Math.hypot(1, x)) + y / Math.hypot(1, y) * Math.atan(x / Math.hypot(1, y))) / (2 * Math.PI)
        // Each value is a cell of 8 by 8 pixels, as the color of a screen.
        const values: [glsl: string, want: number, by?: number][] = [
            ['sdCone(vec3(0.0, 0.0, 2.0), 1.0, 0.5, 1.0)', 1], ['sdCone(vec3(2.0, 0.0, 0.0), 1.0, 0.5, 1.0) / 2.0', 2.5 / Math.hypot(0.5, 2) / 2], ['sdTorus(vec3(1.5, 0.0, 0.4), 1.0, 0.2)', Math.hypot(0.5, 0.4) - 0.2],
            ['sdBox(vec3(1.3, 1.4, 0.2), vec3(1.0))', 0.5], ['sdRoundBox(vec2(1.3, 0.0), vec2(1.0), 0.2)', 0.3], ['sdCylinder(vec3(0.0, 1.3, 1.4), 1.0, 1.0)', 0.5], ['sdCapsule(vec3(0.5, 0.0, 0.7), vec3(0.0), vec3(1.0, 0.0, 0.0), 0.2)', 0.5],
            ['sdEllipsoid(vec3(1.5, 0.0, 0.0), vec3(1.0, 0.5, 0.5))', 0.5], ['sdSegment(vec2(0.5, 0.4), vec2(0.0), vec2(1.0, 0.0))', 0.4], ['smin(0.3, 0.35, 0.2)', 0.3 - 0.5625 * 0.05], ['smax(0.3, 0.35, 0.2)', 0.35 + 0.5625 * 0.05], ['smin(0.4, 0.3, 0.0)', 0.3],
            ['0.5 + extrude(-0.2, 0.0, 0.1)', 0.4], ['0.5 + carve(-0.2, -0.1, 0.02, 0.05)', 0.53], ['0.5 + carve(-0.2, 0.3, 0.02, 0.05)', 0.3], ['0.5 + raise(0.3, -0.1, -0.02, 0.05)', 0.47],
            ['0.5 + 0.5 * repeat(5.2, 2.0)', 0.1], ['0.5 * turn(vec2(1.0, 0.0), 1.5707963).y', 0.5], ['fresnel(1.0, 0.04)', 0.04], ['fresnel(0.0, 0.04)', 1], ['reachOf(1.0, 3.0)', (1 / 1.0025) * (1 - 1 / 81) ** 2], ['luma(vec3(0.0, 1.0, 0.0))', 0.7152],
            // Noise: it moves, and its mean is 0.
            ['0.5 + 0.5 * noise(vec3(0.0))', 0.5], ['noises(0)', 0.5, 0.06], ['noises(1)', 0.25, 0.1], ['noises(2)', 0.5, 0.06], ['noises(3)', 0.25, 0.1], ['noises(4)', 0.5, 0.03], ['noises(5)', 0.29, 0.02],
            // A ball, a floor, a block with its edge at x = 20, a sheet that is thinner than the steps of a ray, seen straight and from the side, and one with no inside.
            ['march(Ray(vec3(5.0, -5.0, 1.0), vec3(0.0, 1.0, 0.0))).t / 9.0', 0.5], ['0.5 - 0.5 * march(Ray(vec3(5.0, -5.0, 1.0), vec3(0.0, 1.0, 0.0))).n.y', 1], ['march(Ray(vec3(5.0, -5.0, 5.0), vec3(0.0, 1.0, 0.0))).found ? 0.0 : 1.0', 1], ['0.5 + 0.5 * normal(vec3(5.5, 0.0, 1.0)).x', 1],
            // With few steps, beside the ball, in it, and along the floor.
            ['march(Ray(vec3(5.503, -5.0, 1.0), vec3(0.0, 1.0, 0.0)), 100.0, 8).found ? 1.0 : 0.0', 1], ['march(Ray(vec3(5.503, -5.0, 1.0), vec3(0.0, 1.0, 0.0)), 100.0, 8, true).found ? 1.0 : 0.0', 0], ['march(Ray(vec3(5.49, -5.0, 1.0), vec3(0.0, 1.0, 0.0)), 100.0, 8, true).found ? 1.0 : 0.0', 1], ['march(Ray(vec3(8.0, 100.0, 0.002), vec3(0.0, 1.0, 0.0)), 100.0, 8, true).found ? 1.0 : 0.0', 0],
            ['march(Ray(vec3(8.0, 100.0, 1.0), normalize(vec3(0.0, 1.0, -0.05))), 100.0, 40, true).t / 40.0', Math.hypot(20, 1) / 40], ['focus / 10.0', 0.5], ['aperture', 0.25],
            ['shadow(vec3(5.0, 0.0, 0.0), UP)', 0], ['shadow(vec3(8.0, 0.0, 0.0), UP)', 1], ['shadow(vec3(20.002, 0.0, 0.0), UP, 30.0, 0.1)', 0.5, 0.03], ['shadow(vec3(19.998, 0.0, 0.0), UP, 30.0, 0.1)', 0.5, 0.03], ['shadow(vec3(21.5, 0.0, 0.0), UP, 30.0, 0.1)', 0], ['shadow(vec3(18.5, 0.0, 0.0), UP, 30.0, 0.1)', 1],
            ['shadow(vec3(-10.0, 0.0, 0.0), UP)', 0], ['shadow(vec3(-10.0, 0.0, 0.0), UP, 30.0, 0.1)', 0], ['shadow(vec3(-10.0, 0.0, 0.0), normalize(vec3(0.3, 0.2, 1.0)), 30.0, 0.005)', 0], ['shadowTo(vec3(-10.0, 0.0, 0.0), vec3(-10.0, 0.0, 4.0), 0.1)', 0], ['shadowTo(vec3(8.0, 0.0, 0.0), vec3(8.0, 0.0, 4.0), 0.1)', 1],
            ['shadow(vec3(-30.0, 0.0, 0.0), UP)', 0], ['shadow(vec3(60.0, 0.0, 0.0), normalize(vec3(1.0, 0.0, 0.14)))', 1], ['occlusion(vec3(8.0, 0.0, 0.0), UP, 1.0)', 1], ['occlusion(vec3(5.0, 0.0, 0.0), UP, 1.0)', 0.3, 0.15], ['thin(vec3(5.0, 0.0, 1.5), UP, 0.2)', 0, 0.02],
            ['0.5 + 2.0 * (fog(Ray(vec3(0.0, 0.0, 1.0), normalize(vec3(1.0, 0.0, -0.1))), 8.0, 0.1, 0.5) - fogs(1.0, -0.1))', 0.5], ['0.5 + 2.0 * (fog(Ray(vec3(0.0, 0.0, -1.0), normalize(vec3(1.0, 0.0, 0.2))), 8.0, 0.1, 0.5) - fogs(-1.0, 0.2))', 0.5],
            ['fogs(-1.0, 0.2) - 0.3 > 0.0 ? 1.0 : 0.0', 1], ['lampAir(Ray(vec3(0.0), vec3(0.0, 1.0, 0.0)), 10.0, vec3(1.0, 5.0, 0.0), 0.0) / 4.0', 2 * Math.atan(5) / 4], ['isinf(lampAir(Ray(vec3(0.0), vec3(0.0, 1.0, 0.0)), 10.0, vec3(0.0, 5.0, 0.0), 0.0)) ? 1.0 : 0.0', 0],
            // What a white mirror and a white wall give back of light from all around.
            ['0.5 * furnace(1.0, 0.5)', 0.457, 0.015], ['0.5 * furnace(0.0, 0.5)', 0.49, 0.02], ['0.5 * shade(surface(vec3(1.0), 1.0), UP, UP, UP, vec3(1.0)).x', 0.485, 0.01],
            // Rays and bodies: from outside, beside them, from inside, along them, and from far away.
            ['hitBall(Ray(vec3(0.0, -5.0, 0.0), vec3(0.0, 1.0, 0.0)), vec3(0.0), 1.0).t / 8.0', 0.5], ['0.5 - 0.5 * hitBall(Ray(vec3(0.0, -5.0, 0.0), vec3(0.0, 1.0, 0.0)), vec3(0.0), 1.0).n.y', 1], ['hitBall(Ray(vec3(0.0, -5.0, 1.01), vec3(0.0, 1.0, 0.0)), vec3(0.0), 1.0).found ? 0.0 : 1.0', 1], ['hitBall(Ray(vec3(0.0), vec3(0.0, 1.0, 0.0)), vec3(0.0), 0.5).t', 0.5], ['0.5 - 0.5 * hitBall(Ray(vec3(0.0), vec3(0.0, 1.0, 0.0)), vec3(0.0), 0.5).n.y', 1], ['hitBall(Ray(vec3(0.0, 5.0, 0.0), vec3(0.0, 1.0, 0.0)), vec3(0.0), 1.0).found ? 0.0 : 1.0', 1],
            ['hitBox(Ray(vec3(0.25, -5.0, 0.0), vec3(0.0, 1.0, 0.0)), vec3(-1.0), vec3(1.0)).t / 8.0', 0.5], ['0.5 - 0.5 * hitBox(Ray(vec3(0.25, -5.0, 0.0), vec3(0.0, 1.0, 0.0)), vec3(-1.0), vec3(1.0)).n.y', 1], ['hitBox(Ray(vec3(0.25, 0.0, 0.0), vec3(0.0, 1.0, 0.0)), vec3(-1.0), vec3(1.0)).t * 0.5', 0.5], ['0.5 - 0.5 * hitBox(Ray(vec3(0.25, 0.0, 0.0), vec3(0.0, 1.0, 0.0)), vec3(-1.0), vec3(1.0)).n.y', 1],
            ['hitCapsule(Ray(vec3(0.0, -5.0, 0.5), vec3(0.0, 1.0, 0.0)), vec3(0.0), vec3(0.0, 0.0, 1.0), 1.0).t / 8.0', 0.5], ['hitCapsule(Ray(vec3(0.0, 0.0, 6.0), vec3(0.0, 0.0, -1.0)), vec3(0.0), vec3(0.0, 0.0, 1.0), 1.0).t / 8.0', 0.5], ['0.1 * (901.0 - hitCapsule(Ray(vec3(0.005, -900.0, 0.5), vec3(0.0, 1.0, 0.0)), vec3(0.0), vec3(0.0, 0.0, 1.0), 0.01).t)', 0.1, 0.01], ['0.5 + 0.5 * hitCapsule(Ray(vec3(0.005, -900.0, 0.5), vec3(0.0, 1.0, 0.0)), vec3(0.0), vec3(0.0, 0.0, 1.0), 0.01).n.x', 0.75, 0.01],
            ['hitTube(Ray(vec3(0.0, -5.0, 0.5), vec3(0.0, 1.0, 0.0)), vec3(0.0), vec3(0.0, 0.0, 1.0), 1.0).t / 8.0', 0.5], ['hitTube(Ray(vec3(0.5, 0.0, 5.0), vec3(0.0, 0.0, -1.0)), vec3(0.0), vec3(0.0, 0.0, 1.0), 1.0).t / 8.0', 0.5], ['hitTube(Ray(vec3(0.5, 0.0, 5.0), vec3(0.0, 0.0, -1.0)), vec3(0.0), vec3(0.0, 0.0, 1.0), 1.0).n.z', 1], ['hitTube(Ray(vec3(0.0, -5.0, 1.01), vec3(0.0, 1.0, 0.0)), vec3(0.0), vec3(0.0, 0.0, 1.0), 1.0).found ? 0.0 : 1.0', 1],
            ['hitRound(Ray(vec3(0.0, -5.0, 2.0), vec3(0.0, 1.0, 0.0)), vec3(0.0), vec3(0.0, 0.0, 4.0), 1.0, 0.5).n.z', 0.125], ['rounds(0)', 0, 0.01], ['rounds(1)', 0, 0.01], ['nearer(hitBall(Ray(vec3(0.0, -5.0, 0.0), vec3(0.0, 1.0, 0.0)), vec3(0.0), 1.0), hitBall(Ray(vec3(0.0, -5.0, 0.0), vec3(0.0, 1.0, 0.0)), vec3(0.0, 5.0, 0.0), 1.0)).t / 8.0', 0.5], ['nearer(vec2(2.0, 0.25), vec2(1.0, 0.75)).y', 0.75],
            ['through(vec3(0.25, -5.0, 0.0)).x / 8.0', 0.5], ['through(vec3(0.25, -5.0, 0.0)).y / 8.0', 0.75], ['through(vec3(0.25, 0.0, 0.0)).x + 0.5', 0.5], ['through(vec3(1.25, -5.0, 0.0)).z', 0],
            // A pixel is 0.001 of the distance here.
            ['fine(5.0, 1.0)', 1], ['fine(5.0, 0.001)', 0], ['fine(20.0, 0.1)', 1], ['fine(100.0, 0.1)', 0.138, 0.01],
            // The light of a window on a place in front of it, and what a rough mirror sees of it. The half of it that is under the horizon gives nothing.
            ['windowLight(window(vec3(0.0, 2.0, 0.0), vec3(1.5, 0.0, 0.0), vec3(0.0, 0.0, 1.0), vec3(1.0)), vec3(0.0), vec3(0.0, 1.0, 0.0)).x', form(0.75, 0.5)], ['windowLight(window(vec3(0.0, 2.0, 0.0), vec3(1.5, 0.0, 0.0), vec3(0.0, 0.0, 1.0), vec3(1.0)), vec3(0.0), vec3(0.0, -1.0, 0.0)).x', 0],
            ['0.5 + windowLight(window(vec3(0.0, 2.0, 0.0), vec3(1.5, 0.0, 0.0), vec3(0.0, 0.0, 1.0), vec3(1.0)), vec3(0.0), UP).x - windowLight(window(vec3(0.0, 2.0, 0.5), vec3(1.5, 0.0, 0.0), vec3(0.0, 0.0, 0.5), vec3(1.0)), vec3(0.0), UP).x', 0.5], ['windowLight(window(vec3(0.0, 2.0, 0.0), vec3(1.5, 0.0, 0.0), vec3(0.0, 0.0, 1.0), vec3(1.0), vec2(2.0, 1.0), 0.3), vec3(0.0), vec3(0.0, 1.0, 0.0)).x', form(0.75, 0.5) * 0.8 * 0.85],
            ['windowSeen(window(vec3(0.0, 2.0, 0.0), vec3(1.5, 0.0, 0.0), vec3(0.0, 0.0, 1.0), vec3(1.0)), vec3(0.0), vec3(0.0, 1.0, 0.0), 0.5).x', form(1.5, 1)], ['windowSeen(window(vec3(0.0, 2.0, 0.0), vec3(1.5, 0.0, 0.0), vec3(0.0, 0.0, 1.0), vec3(0.7)), vec3(0.0), vec3(0.0, 1.0, 0.0), 0.0).x', 0.7], ['windowSeen(window(vec3(0.0, 2.0, 0.0), vec3(1.5, 0.0, 0.0), vec3(0.0, 0.0, 1.0), vec3(1.0)), vec3(0.0), normalize(vec3(2.0, 1.0, 0.0)), 0.0).x', 0], ['windowSeen(window(vec3(0.0, 2.0, 0.0), vec3(1.5, 0.0, 0.0), vec3(0.0, 0.0, 1.0), vec3(1.0)), vec3(0.0), vec3(0.0, -1.0, 0.0), 0.1).x', 0],
            ['windowSeen(window(vec3(0.0, 2.0, 0.0), vec3(1.5, 0.0, 0.0), vec3(0.0, 0.0, 1.0), vec3(1.0), vec2(2.0, 1.0), 0.3), vec3(0.0), vec3(0.0, 1.0, 0.0), 0.0).x', 0], ['windowSeen(window(vec3(0.0, 2.0, 0.0), vec3(0.2, 0.0, 0.0), vec3(0.0, 0.0, 0.2), vec3(1.0)), vec3(0.0), normalize(vec3(0.0, 1.0, 0.3)), 0.1, vec3(0.0, 0.0, 0.8)).x - windowSeen(window(vec3(0.0, 2.0, 0.0), vec3(0.2, 0.0, 0.0), vec3(0.0, 0.0, 0.2), vec3(1.0)), vec3(0.0), normalize(vec3(0.0, 1.0, 0.3)), 0.1, vec3(0.8, 0.0, 0.0)).x > 0.03 ? 1.0 : 0.0', 1],
            ['windowShade(surface(vec3(0.6), 1.0, 0.0), Hit(true, 1.0, vec3(0.0), vec3(0.0, 1.0, 0.0), 0.0), Ray(vec3(0.0, 1.0, 0.0), vec3(0.0, -1.0, 0.0)), window(vec3(0.0, 0.5, 0.0), vec3(90.0, 0.0, 0.0), vec3(0.0, 0.0, 90.0), vec3(1.0))).x', 0.6, 0.03], ['windowShadow(window(vec3(8.0, 0.0, 9.0), vec3(1.0, 0.0, 0.0), vec3(0.0, 1.0, 0.0), vec3(1.0)), vec3(8.0, 0.0, 0.01))', 1], ['windowShadow(window(vec3(5.0, 0.0, 9.0), vec3(0.2, 0.0, 0.0), vec3(0.0, 0.2, 0.0), vec3(1.0)), vec3(5.0, 0.0, 0.01))', 0], ...[0, 1, 4, 5].map((octaves) => [`10.0 * (tileFbm(vec3(3.1, 0.2, 7.0), ${octaves}) - tile(vec3(3.1, 0.2, 7.0)).x) + 0.5`, 0.5] as [string, number]), ...[6, 9].map((octaves) => [`10.0 * (tileFbm(vec3(3.1, 0.2, 7.0), ${octaves}) - tile(vec3(3.1, 0.2, 7.0)).x) + 0.5`, 0.5 + 10 * 0.0625 * second] as [string, number, number?]), ['hitTube(Ray(vec3(0.0, -5.0, 0.3), vec3(0.0, 1.0, 0.0)), vec3(0.0, 0.0, 0.3), vec3(0.0, 0.0, 0.3), 0.2).found ? 0.0 : 1.0', 1], ['hitTube(Ray(vec3(0.0, -5.0, 2.3), normalize(vec3(0.0, 1.0, 0.1))), vec3(0.0), vec3(0.0), 0.2).found ? 0.0 : 1.0', 1], ['hitBall(Ray(vec3(0.0, -5.0, 0.3), vec3(0.0, 1.0, 0.0)), vec3(0.0, 0.0, 0.3), 0.0).found ? 0.0 : 1.0', 1],
            ['ground(Ray(vec3(0.0, 0.0, 3.0), normalize(vec3(1.0, 0.0, -1.0))), 1.0).t / 4.0', Math.SQRT2 * 2 / 4], ['0.5 + spot(vec3(0.0)).x / 100.0', 0.5], ['height(vec3(0.0, 0.0, 0.7))', 0.7], ['0.1 * word(vec2(5.5, 0.0))', 0.5], ['0.5 + word(vec2(0.0))', 0, 0.01], ['ring(vec2(0.0, 0.0))', 0.5 * 48.5 / 51.5],
        ]
        // All of them in one program take a processor half a minute.
        const own = values.filter((_, k) => k % 3 === part)
        const still = await stillOf((s) => { s.add(shader({
            samples: 1, shutter: 0, tone: 'plain', glare: 0, camera: { eye: [8, -20, 3], target: [0, 0, 0], lens: 1000, focus: 5, aperture: 0.25 }, textures: { word: letters(circle(50, { fill: '#ffffff', stroke: null }), { size: 1, detail: 512 }), ring: letters(circle(50, { stroke: '#ffffff', width: 3 }), { size: 1, detail: 512 }) },
            glsl: `float map(vec3 p) {
                    float d = min(sdBox(p - vec3(30.0, 0.0, 7.0), vec3(10.0, 40.0, 2.0)), sdBox(p - vec3(-10.0, 0.0, 1.5), vec3(3.0, 3.0, 0.01)));
                    return min(min(d, length(vec2(max(abs(p.x + 30.0) - 3.0, 0.0), p.z - 1.5))), min(p.z, sdSphere(p - vec3(5.0, 0.0, 1.0), 0.5)));
                }
                float fogs(float from, float up) { float z = normalize(vec3(1.0, 0.0, up)).z, sum = 0.0; for (int i = 0; i < 400; i++) sum += 0.1 * exp(-0.5 * (from + z * 8.0 * (float(i) + 0.5) / 400.0)) * 8.0 / 400.0; return 1.0 - exp(-sum); }
                float noises(int k) { float s = 0.0, q = 0.0; for (int i = 0; i < 1024; i++) { float v = k < 2 ? noise(vec3(float(i) * 0.37, float(i) * 0.11, 0.5)) : k < 4 ? noise(vec2(float(i) * 0.37, float(i) * 0.13)) : 2.0 * hash(float(i)) - 1.0; s += v; q += v * v; } return k % 2 == 0 ? 0.5 + 0.5 * s / 1024.0 : sqrt(q / 1024.0) * (k == 5 ? 0.5 : 1.0); }
                float furnace(float metal, float rough) { float s = 0.0; for (int j = 0; j < 64; j++) for (int i = 0; i < 64; i++) { float z = (float(j) + 0.5) / 64.0, a = 6.2831853 * (float(i) + 0.5) / 64.0, r = sqrt(1.0 - z * z); s += shade(surface(vec3(1.0), rough, metal), UP, UP, vec3(r * cos(a), r * sin(a), z), vec3(1.0)).x; } return 2.0 * s / 4096.0; }
                // Rays from all sides to a limb that gets thin and to a bar: the largest error of the place, as their distances have it.
                float rounds(int k) {
                    float worst = 0.0;
                    for (int i = 0; i < 200; i++) {
                        vec3 a = vec3(0.1, -0.2, 0.3), b = vec3(0.9, 0.4, -0.5), at = mix(a, b, hash(float(i) + 0.5)) + 0.5 * (hash3(vec3(float(i), 2.0, 0.0)) - 0.5), o = at + 4.0 * normalize(hash3(vec3(float(i), 1.0, 0.0)) - 0.5), ba = b - a;
                        Ray r = Ray(o, normalize(at - o));
                        Hit h = hitTube(r, a, b, 0.3);
                        if (k == 0) h = hitRound(r, a, b, 0.4, 0.2);
                        if (!h.found) continue;
                        float l = length(ba), y = dot(h.p - a, ba) / l, x = length(h.p - a - ba / l * y), s = 0.2 / l, c = sqrt(1.0 - s * s), m = (y - x * s / c) / l;
                        float d = k == 1 ? max(x - 0.3, abs(y - 0.5 * l) - 0.5 * l) : m < 0.0 ? length(vec2(x, y)) - 0.4 : m > 1.0 ? length(vec2(x, y - l)) - 0.2 : x * c + y * s - 0.4;
                        worst = max(worst, max(abs(d), abs(length(h.n) - 1.0)) + (dot(h.n, r.direction) > 0.0 ? 1.0 : 0.0));
                    }
                    return worst;
                }
                vec3 through(vec3 o) { float a, b; bool yes = inBox(Ray(o, vec3(0.0, 1.0, 0.0)), vec3(-1.0), vec3(1.0), a, b); return vec3(a, b, yes ? 1.0 : 0.0); }
                float value(int k) { ${own.map(([glsl], k) => `if (k == ${k}) return ${glsl};`).join('\n')} return 0.0; }
                vec3 light(Ray ray) { ivec2 c = ivec2(pixel) / 8; return fromScreen(vec3(value(c.y * 20 + c.x))); }`,
        })) })
        for (const [k, [glsl, want, by = 0.006]] of own.entries()) expect.soft(Math.abs(still.at((k % 20) * 8 + 4, Math.floor(k / 20) * 8 + 4)[0]! / 255 - want), `${glsl} is ${still.at((k % 20) * 8 + 4, Math.floor(k / 20) * 8 + 4)[0]! / 255} and not ${want}`).toBeLessThanOrEqual(by)
    }, 60_000)

    it('stops with the line of the GLSL that does not compile', async () => {
        await expect(stillOf(paint('vec3 paint(vec2 at) {\n    return vec3(fmb(at));\n}', { name: 'sea' }))).rejects.toThrow(/shader 'sea': the GLSL does not compile[\s\S]*line 2: fmb[\s\S]*Is it fbm\?[\s\S]*> +2 \|/)
        const textures = { names: letters(['A', 'B']) }
        for (const call of ['names(at)', 'names(1.0, at)']) await expect(stillOf(paint(`vec3 paint(vec2 at) { return vec3(${call}); }`, { textures }))).rejects.toThrow(/line 1: names: [^\n]*names is a sheet of words: float names\(int i, vec2 at\)/)
    })

    it('is found by the check of a film', async () => {
        const of = (glsl: string) => checkFilmFile('sea.ts', async () => ({ default: film({ width: 160, height: 90 }, (s) => { s.add(shader({ name: 'sea', glsl })); s.wait(1) }) }), [])
        const [wrong] = await of('vec3 paint(vec2 at) { return vec3(1) * 2; }'), [right] = await of('vec3 paint(vec2 at) { return vec3(1.0); }')
        expect(wrong).toMatchObject({ ok: false, summary: { errors: 1 }, diagnostics: [{ code: 'film.gpu_picture', severity: 'error', message: expect.stringContaining("shader 'sea'") }] })
        expect(right!.ok).toBe(true)
    })

    describe('in a page', () => {
        let browser: Browser, page: Page, engine: string
        const closing: Promise<void>[] = []
        const open = async () => {
            browser = await chromium.launch({ headless: true, executablePath: process.env.VIZMATIC_BROWSER_EXECUTABLE_PATH, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] })
            page = await browser.newPage()
            await page.route('http://shader.test/**', (route) => route.request().url().endsWith('/engine.js')
                ? route.fulfill({ contentType: 'text/javascript', body: engine })
                : route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Shader</title>' }))
            await page.goto('http://shader.test/')
        }
        const close = () => closing.push(browser.close().catch(() => {}))
        beforeAll(async () => {
            const bundled = await build({ stdin: { contents: "export * from './src/stage/index'; export * from './src/stage/gpu-paint'; export { PAINTERS } from './src/stage/gpu-painters'; export { placeOf } from './src/stage/gpu-place'; export { gpuLayer } from './src/stage/display-canvas'", resolveDir: resolve('.') }, bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2022' })
            engine = bundled.outputFiles[0]!.text
            await open()
        })
        // The page of a test that took too long can still be at work.
        afterEach(async ({ task }) => { if (task.result?.state === 'fail') { close(); await open() } })
        afterAll(async () => { if (browser) close(); await Promise.all(closing) })

        /** Run code with the engine, and with a film of marks. */
        const run = <T>(code: string) => page.evaluate(`(async () => {
            const engine = await import('/engine.js'), { film, shader, rect } = engine
            const filmOf = (put) => engine.compileFilm(film({ width: 160, height: 90, fps: 30, bloom: 0, background: '#000000' }, (s) => { put(s); s.wait(2) }))
            const pen = new OffscreenCanvas(160, 90).getContext('2d'), same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
            const painted = (compiled, time = 1) => { engine.paintFrame(pen, compiled.frame(time), 1, undefined, 'film'); return [...pen.getImageData(0, 0, 160, 90).data] }
            const bytesOf = (compiled, time = 1) => { const frame = compiled.frame(time), op = frame.ops.find((one) => one.image?.gpu), picture = op.image.gpu; return engine.readGpuPicture(picture, engine.placeOf(op, picture, frame, 1, 0, 'film').shot, {}) }
            const lose = () => engine.gpuOfPage().gl.getExtension('WEBGL_lose_context').loseContext()
            /** As a GPU that hangs does: work goes away, and nothing says so. */
            const gl = WebGL2RenderingContext.prototype, whole = { drawArrays: gl.drawArrays, readPixels: gl.readPixels, clear: gl.clear }, work = ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'clear', 'clearBufferfv', 'generateMipmap', 'blitFramebuffer', 'texImage2D', 'texSubImage2D', 'bufferData', 'bufferSubData'], all = Object.fromEntries(work.map((name) => [name, gl[name]]))
            const drop = (when) => { let calls = 0; for (const name in whole) gl[name] = function (...args) { if (!when(name === 'drawArrays' ? ++calls : calls)) whole[name].apply(this, args) } }
            const mend = () => Object.assign(gl, whole, all)
            ${code}
        })()`) as Promise<T>

        const GLSL = 'vec3 paint(vec2 at) { return fromScreen(vec3(at / size + 0.5, 0.25)); }'

        it('paints on a canvas what a still shows, with its blend and its alpha', async () => {
            const put = (s: Stage) => {
                s.add(rect(160, 90, { fill: '#204060', stroke: null }))
                s.add(shader({ width: 60, height: 90, samples: 4, glsl: GLSL }).at(-40, 0).set('blend', 'screen'))
                s.add(shader({ width: 60, height: 90, samples: 4, glsl: GLSL }).at(40, 0).set('opacity', 0.4))
            }
            const still = await stillOf(put)
            const pixels = await run<number[]>(`return painted(await filmOf((s) => {
                s.add(rect(160, 90, { fill: '#204060', stroke: null }))
                s.add(shader({ width: 60, height: 90, samples: 4, glsl: ${JSON.stringify(GLSL)} }).at(-40, 0).set('blend', 'screen'))
                s.add(shader({ width: 60, height: 90, samples: 4, glsl: ${JSON.stringify(GLSL)} }).at(40, 0).set('opacity', 0.4))
            }))`)
            for (const [x, y] of [[20, 5], [40, 45], [60, 80], [80, 45], [100, 10], [120, 45], [140, 80]] as const) near(pixels.slice((y * 160 + x) * 4, (y * 160 + x) * 4 + 3), still.at(x, y), 2)
        })

        it('draws again after the GPU lost its context, also while it draws', async () => {
            const { first, after, during, tries, message } = await run<{ first: boolean; after: boolean; during: boolean; tries: number; message: string }>(`
                const compiled = await filmOf((s) => { s.add(shader({ samples: 4, glsl: ${JSON.stringify(GLSL)} })) })
                const right = painted(compiled), { draw } = engine.PAINTERS.shader
                await engine.gpuPainted()
                lose()
                const after = same(painted(compiled), right)
                await engine.gpuPainted()
                let tries = 0
                engine.PAINTERS.shader.draw = (...args) => { if (tries++ === 1) lose(); draw(...args) }
                const again = await engine.withRetries(async () => { const pixels = painted(compiled); await engine.gpuPainted(); return pixels })
                engine.PAINTERS.shader.draw = (...args) => { lose(); draw(...args) }
                const message = await bytesOf(compiled).then(() => '', (error) => error.name + ': ' + error.message)
                engine.PAINTERS.shader.draw = draw
                return { first: right.some((v, i) => i % 4 === 0 && v > 100), after, during: same(again, right), tries, message }`)
            expect({ first, after, during }).toEqual({ first: true, after: true, during: true })
            expect(tries).toBeGreaterThan(4)
            expect(message).toMatch(/^GpuPictureError: shader: the GPU stopped while it drew this picture, 3 times/)
        }, 30_000)

        it('finds work that the GPU dropped without an error, draws it again, and stops when that fails too', async () => {
            const result = await run<Record<string, unknown>>(`
                const compiled = await filmOf((s) => { s.add(shader({ width: 48, height: 32, samples: 2, glsl: ${JSON.stringify(GLSL)} })) }), right = [...await bytesOf(compiled)], canvas = painted(compiled)
                await engine.gpuPainted()
                // The GPU is back in the pause before the next try.
                const { setTimeout: later } = window
                let on = true
                window.setTimeout = (f, ms) => { if (ms >= 100) on = false; return later(f, Math.min(ms, 5)) }
                // One sample of the picture, then its last draw with what reads its pixels, then all of the first try.
                const bytes = []
                let count = 0
                await bytesOf(compiled)
                drop((call) => { count = call; return false })
                await bytesOf(compiled)
                for (const lost of [(call) => call === 2, (call) => call === count, () => true]) {
                    on = true
                    drop((call) => on && lost(call))
                    bytes.push(same([...await bytesOf(compiled)], right))
                    mend()
                    await bytesOf(compiled)
                }
                // What was made for a picture that failed is made again too.
                const disc = await filmOf((s) => { s.add(shader({ width: 48, height: 32, samples: 2, textures: { disc: engine.letters(engine.circle(20), { size: 2, detail: 16 }) }, glsl: 'vec3 paint(vec2 at) { return vec3(step(disc(at / 12.0), 0.0)); }' })) })
                on = true
                drop(() => on)
                const first = [...await bytesOf(disc)]
                mend()
                engine.gpuOfPage().broken = true
                bytes.push(same(first, [...await bytesOf(disc)]))
                await bytesOf(compiled)
                drop((call) => call === 2)
                const wrong = painted(compiled)
                mend()
                const found = await engine.gpuPainted().then(() => 'nothing', (error) => error.name)
                const mended = same(painted(compiled), canvas)
                await engine.gpuPainted()
                drop(() => true)
                const message = await bytesOf(compiled).then(() => '', (error) => error.name + ': ' + error.message)
                mend()
                window.setTimeout = later
                return { bytes, wrong: !same(wrong, canvas), found, mended, message, last: same([...await bytesOf(compiled)], right) }`)
            expect(result).toMatchObject({ bytes: [true, true, true, true], wrong: true, found: 'GpuLostError', mended: true, last: true, message: expect.stringMatching(/^GpuPictureError: shader: the GPU stopped while it drew this picture, 3 times/) })
        }, 60_000)

        it('finds a sample that the GPU did not do where each draw has a good answer, and a picture in a drawing that a draft leaves out', async () => {
            const result = await run<Record<string, unknown>>(`
                const compiled = await filmOf((s) => { s.add(shader({ samples: 4, glsl: ${JSON.stringify(GLSL)} })) }), right = [...await bytesOf(compiled)], { getQueryParameter } = gl
                await bytesOf(compiled)
                let on = true
                gl.getQueryParameter = function (query, name) { return name === this.QUERY_RESULT ? 1 : getQueryParameter.call(this, query, name) }
                drop((call) => on && call === 2)
                const read = bytesOf(compiled)
                setTimeout(() => { on = false }, 100)
                const sample = same([...await read], right)
                mend()
                Object.assign(gl, { getQueryParameter })
                const page = await filmOf((s) => s.add(shader({ samples: 2, textures: { page: engine.picture(shader({ width: 200, height: 100, samples: 2, glsl: 'vec3 paint(vec2 at) { return vec3(0.5, 0.2, 0.1); }' })) }, glsl: 'vec4 paint(vec2 at) { return page(at); }' })))
                const frame = page.frame(1), op = frame.ops[0], shot = engine.placeOf(op, op.image.gpu, frame, 1, 0, 'draft').shot
                let fails = false
                const inside = () => engine.readGpuPicture(op.image.gpu, shot, { layer: (layer) => {
                    // The first draws of a new program are measured, and that fails in place.
                    if (fails) { fails = false; gl.readPixels = () => {} }
                    try { return engine.gpuLayer(layer, undefined, 'draft') } finally { mend() }
                } })
                engine.gpuOfPage().broken = true
                const shown = [...await inside()]
                engine.gpuOfPage().broken = true
                fails = true
                return { sample, drawn: shown[0] > 50, inside: same([...await inside()], shown), tried: !fails }`)
            expect(result).toEqual({ sample: true, drawn: true, inside: true, tried: true })
        }, 60_000)

        it.each(['shader', 'solids', 'a shader in a picture'])('finds each call that the GPU did not do: %s', async (kind) => {
            const { calls, tried, wrong } = await run<{ calls: number; tried: number; wrong: string[] }>(`
                const put = {
                    shader: (s) => s.add(shader({
                        samples: 2, glare: 0.3, camera: { eye: [0, -8, 1], target: [0, 0, 0], lens: 300 }, textures: { disc: engine.letters(engine.circle(20), { size: 2, detail: 64 }), grid: engine.numbers(Float32Array.from({ length: 256 }, (_, i) => i / 256), { size: [16, 16] }) },
                        points: { p: { at: [[0, 0, 0.5], [1, 0, 0.4]], size: 0.06, reach: 1.5 } },
                        glsl: 'vec3 light(Ray ray) { Hit h = ground(ray, 0.0); seen(h, surface(vec3(0.6), 0.5)); return h.found ? vec3(0.1) + 0.2 * step(disc(h.p.xy), 0.0) + 0.1 * grid(h.p.xy * 0.1) + p(spot(h.p), 4.0) : vec3(0.02, 0.03, 0.06); }',
                    })),
                    'a shader in a picture': (s) => s.add(shader({ samples: 2, textures: { page: engine.picture(shader({ width: 200, height: 100, samples: 2, glsl: 'vec3 paint(vec2 at) { return vec3(0.5, 0.2, 0.1); }' })) }, glsl: 'vec4 paint(vec2 at) { return page(at); }' })),
                    solids: (s) => s.add(engine.solid3d({ eye: [0, -6, 3], target: [0, 0, 1], sun: { from: [1, -1, 1] }, lights: [{ at: [1, -1, 3], reach: 9, size: 0.2, shadow: true }] }).add(
                        engine.part3d(engine.mesh3d.ball(1), { color: '#aaaaaa', rough: 0.3, metal: 1 }, engine.pose3d({ at: [0, 0, 1] })), engine.part3d(engine.mesh3d.box(6, 6, 0.1), { color: '#888888', rough: 0.8 }, engine.pose3d({ at: [0, 0, -0.1] })))),
                }[${JSON.stringify(kind)}]
                const compiled = await filmOf(put), frame = compiled.frame(1), op = frame.ops.find((one) => one.image?.gpu), picture = { ...op.image.gpu, samples: { film: 2, draft: 2 } }, shot = engine.placeOf(op, picture, frame, 0.5, 0, 'film').shot
                const read = () => engine.readGpuPicture(picture, shot, { layer: (layer) => engine.gpuLayer(layer) }), { setTimeout: later } = window
                window.setTimeout = (f, ms) => later(f, Math.min(ms, 20))
                const fresh = () => { engine.gpuOfPage().broken = true }
                const right = await read()
                let calls = 0, target = -1, lost = ''
                const own = (name) => function (...args) { if (args[0] !== this.PIXEL_PACK_BUFFER && calls++ === target) { lost = name; return } return all[name].apply(this, args) }
                for (const name of work) gl[name] = own(name)
                fresh()
                await read()
                const made = calls, wrong = []
                calls = 0
                await read()
                const kept = calls
                let tried = 0
                const many = ${kind === 'solids' ? 8 : 16}
                for (let k = 0; k < many; k++) {
                    // A slow machine draws a picture one more time now and then, so one read has more calls than the next. After a
                    // read that had fewer calls than the target, the target is one of those that it had.
                    let bytes, count = k % 2 === 0 ? made : kept
                    lost = ''
                    for (let again = 0; again < 4 && lost === '' && count > 0; again++) {
                        // Half of the pictures start in a new context, where all is made.
                        if (k % 2 === 0) fresh()
                        calls = 0; target = Math.floor((k + 0.5) * count / many)
                        bytes = await read().catch((error) => error.message)
                        target = -1
                        count = calls
                    }
                    if (lost === '') continue
                    tried++
                    if (typeof bytes === 'string' || bytes.some((v, i) => Math.abs(v - right[i]) > 1)) wrong.push(lost + ' ' + k + ' ' + (typeof bytes === 'string' ? bytes : ''))
                }
                mend()
                window.setTimeout = later
                return { calls: made, tried, wrong }`)
            expect(wrong).toEqual([])
            expect(calls).toBeGreaterThan(20)
            expect(tried).toBeGreaterThan(3)
        }, 120_000)

        it('draws a slow program in parts, and frees what it does not need any more', async () => {
            const { slow, quick, alive } = await run<{ slow: number[]; quick: number[]; alive: number }>(`
                /** The time of each draw of a program that takes so long for a pixel, in ms. The clock of the page goes on with the draws only. */
                const draws = async (each) => {
                    const compiled = await filmOf((s) => { s.add(shader({ samples: 2, glsl: 'vec3 paint(vec2 at) { return vec3(0.5 + ' + each.toFixed(6) + '); }' })) }), times = [], { scissor } = gl, { now } = performance
                    let clock = 0, area = 0
                    performance.now = () => clock
                    gl.scissor = function (x, y, width, height) { area = width * height; scissor.call(this, x, y, width, height) }
                    gl.drawArrays = function (...args) { const ms = each * (this.isEnabled(this.SCISSOR_TEST) ? area : 160 * 90); clock += ms; times.push(ms); whole.drawArrays.apply(this, args) }
                    try { await bytesOf(compiled) } finally { mend(); Object.assign(gl, { scissor }); performance.now = now }
                    return times.slice(0, -1)
                }
                // A draw that the test before this one took away is drawn two times, in its context.
                engine.gpuOfPage().broken = true
                const quick = await draws(0.00001), slow = await draws(0.02)
                let alive = 0
                const { createTexture, deleteTexture } = gl
                gl.createTexture = function () { alive++; return createTexture.call(this) }
                gl.deleteTexture = function (texture) { alive--; deleteTexture.call(this, texture) }
                const compiled = await filmOf((s) => { s.add(shader({ samples: 1, width: 40, height: 40, glsl: 'vec3 paint(vec2 at) { return vec3(0.5); }' })) }), frame = compiled.frame(1), op = frame.ops.find((one) => one.image?.gpu)
                // A picture that grows has targets of a new size for each frame.
                for (let i = 0; i < 120; i++) await engine.readGpuPicture(op.image.gpu, { width: 20 + i, height: 20, matrix: [1, 0, 0, 1, 10, 10], quality: 'film' }, {})
                Object.assign(gl, { createTexture, deleteTexture })
                return { slow, quick, alive }`)
            // Both have two samples of 14400 pixels. A draw of 100 ms is what a GPU can stop.
            expect(quick.length).toBeLessThan(10)
            expect(Math.max(...slow)).toBeLessThan(100)
            expect(slow.slice(0, -1).reduce((a, b) => a + b, 0)).toBeGreaterThan(0.02 * 14400 * 1.5)
            expect(alive).toBeLessThan(120)
        }, 30_000)
    })
})
