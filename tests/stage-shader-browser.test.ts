import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { decode } from 'fast-png'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { checkFilmFile } from '../src/film-cli'
import { circle, compileFilm, film, group, letters, numbers, picture, rect, shader, type ShaderOptions, type Stage } from '../src/stage'
import { renderFilmFrame } from '../src/stage/export'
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
    async function stillOf(put: (s: Stage) => void, time = 1, width = 160) {
        const { outputPath } = await renderFilmFrame(await filmOf(put), time, join(folder, `${Math.round(performance.now() * 1000)}.png`), { width })
        const { data, channels } = decode(await readFile(outputPath))
        return { data: Uint8Array.from(data), at: (x: number, y: number) => [0, 1, 2].map((c) => data[(y * width + x) * channels + c]!) }
    }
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
    })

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
                    ring: letters(circle(20, { stroke: 'ink', width: 10 }), { size: 50 }), colors: [[1, 0, 0], [0, 1, 0]], grid: numbers([0, 1, 2, 3], { size: [2, 2], smooth: false }),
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

    it('compiles all of its library, with each axis up', async () => {
        const all = GLSL_LIBRARY.filter(({ hidden }) => !hidden).map(({ name }) => name).join(' ')
        for (const up of ['z', 'y'] as const) await stillOf(paint(`
            #ifdef NEVER
            ${all}
            #endif
            float map(vec3 p) { return p.z; } float land(vec2 p) { return 0.0; } float air(vec3 p) { return 0.0; } vec3 airLight(vec3 p) { return vec3(0.0); }
            vec3 light(Ray ray) { return vec3(0.5); }`, { up, camera: { eye: [0, -5, 1], target: [0, 0, 0] } }))
    })

    it('stops with the line of the GLSL that does not compile', async () => {
        await expect(stillOf(paint('vec3 paint(vec2 at) {\n    return vec3(fmb(at));\n}', { name: 'sea' }))).rejects.toThrow(/shader 'sea': the GLSL does not compile[\s\S]*line 2: fmb[\s\S]*Is it fbm\?[\s\S]*> +2 \|/)
    })

    it('is found by the check of a film', async () => {
        const of = (glsl: string) => checkFilmFile('sea.ts', async () => ({ default: film({ width: 160, height: 90 }, (s) => { s.add(shader({ name: 'sea', glsl })); s.wait(1) }) }), [])
        const [wrong] = await of('vec3 paint(vec2 at) { return vec3(1) * 2; }'), [right] = await of('vec3 paint(vec2 at) { return vec3(1.0); }')
        expect(wrong).toMatchObject({ ok: false, summary: { errors: 1 }, diagnostics: [{ code: 'film.gpu_picture', severity: 'error', message: expect.stringContaining("shader 'sea'") }] })
        expect(right!.ok).toBe(true)
    })

    it('paints on a canvas what a still shows, also after the GPU lost its context', async () => {
        const glsl = 'vec3 paint(vec2 at) { return fromScreen(vec3(at / size + 0.5, 0.25)); }'
        const still = await stillOf(paint(glsl))
        const bundled = await build({ stdin: { contents: "export * from './src/stage/index'; export { gpuOfPage } from './src/stage/gpu-paint'; export { PAINTERS } from './src/stage/gpu-painters'", resolveDir: resolve('.') }, bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2022' })
        const browser = await chromium.launch({ headless: true, executablePath: process.env.VIZMATIC_BROWSER_EXECUTABLE_PATH, args: ['--enable-unsafe-swiftshader'] })
        try {
            const page = await browser.newPage()
            await page.route('http://shader.test/**', (route) => route.request().url().endsWith('/engine.js')
                ? route.fulfill({ contentType: 'text/javascript', body: bundled.outputFiles[0]!.text })
                : route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Shader</title>' }))
            await page.goto('http://shader.test/')
            const { pixels, same, tries, message } = await page.evaluate(`(async () => {
                const engine = await import('/engine.js')
                const compiled = await engine.compileFilm(engine.film({ width: 160, height: 90, fps: 30, bloom: 0, background: '#000000' }, (s) => { s.add(engine.shader({ samples: 4, glsl: ${JSON.stringify(glsl)} })); s.wait(2) }))
                const canvas = new OffscreenCanvas(160, 90), pen = canvas.getContext('2d')
                const paint = () => { engine.paintFrame(pen, compiled.frame(1), 1, undefined, 'film'); return [...pen.getImageData(0, 0, 160, 90).data] }
                const lose = () => engine.gpuOfPage().gl.getExtension('WEBGL_lose_context').loseContext()
                const first = paint(), draw = engine.PAINTERS.shader.draw
                lose()
                const second = paint()
                // While it draws. The second try is right.
                let tries = 0
                engine.PAINTERS.shader.draw = (...args) => { if (tries++ === 1) lose(); draw(...args) }
                const third = paint()
                engine.PAINTERS.shader.draw = (...args) => { lose(); draw(...args) }
                let message = ''
                try { paint() } catch (error) { message = error.message }
                return { pixels: first, same: JSON.stringify(first) === JSON.stringify(second) && JSON.stringify(first) === JSON.stringify(third), tries, message }
            })()`) as { pixels: number[]; same: boolean; tries: number; message: string }
            for (const [x, y] of [[5, 5], [80, 45], [150, 80], [20, 70]] as const) near(pixels.slice((y * 160 + x) * 4, (y * 160 + x) * 4 + 3), still.at(x, y), 1)
            expect(same).toBe(true)
            expect(tries).toBeGreaterThan(4)
            expect(message).toMatch(/the GPU stopped while it drew this picture, two times/)
        } finally {
            await browser.close()
        }
    })
})
