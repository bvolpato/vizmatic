import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderRgbaVideo, resolveH264Encoder, type RgbaVideoOptions, type RgbaVideoOutput } from '../src/video'
import { renderFilmVideo } from '../src/stage/export'
import { GpuRasterizer, GpuUnavailableError } from '../src/stage/gpu-raster'
import { selectGpuRenderer, type GpuExportOptions } from '../src/stage/gpu-selection'
import type { GpuJob } from '../src/stage/gpu-wire'
import { createBloom } from '../src/stage/bloom-kernel.mjs'
import { RasterPool, framesToJob } from '../src/stage/raster'
import { layer } from '../src/stage/node'
import { polygon, rect } from '../src/stage/shapes'
import { compileFilm, film, Suspend } from '../src/stage/stage'

vi.mock('../src/video', () => ({
    HARDWARE_H264_ENCODERS: ['videotoolbox', 'nvenc', 'vaapi', 'qsv', 'amf'],
    renderRgbaVideo: vi.fn(),
    resolveH264Encoder: vi.fn(),
}))

function encoded(options: RgbaVideoOptions): RgbaVideoOutput {
    const fps = options.fps ?? 30
    return {
        width: options.width, height: options.height, fps,
        frameCount: Math.round(options.duration / 1000 * fps), duration: options.duration,
        outputPath: options.outputPath, bytes: 0, audioIncluded: false,
    }
}

beforeEach(() => {
    vi.stubEnv('CI', '')
    vi.stubEnv('GITHUB_ACTIONS', '')
    vi.spyOn(GpuRasterizer, 'create').mockRejectedValue(new GpuUnavailableError('No test GPU'))
    // The encoder boundary is mocked. Large fixtures exercise selection gates without rasterizing them.
    vi.mocked(renderRgbaVideo).mockImplementation(async (_render, options) => encoded(options))
})

afterEach(() => {
    vi.restoreAllMocks()
    vi.resetAllMocks()
    vi.unstubAllEnvs()
})

function fixture(eligibleForAuto = false) {
    return compileFilm(film({
        width: eligibleForAuto ? 1280 : 16, height: eligibleForAuto ? 720 : 16,
        fps: eligibleForAuto ? 30 : 2, background: '#123456', bloom: 0,
    }, s => { s.wait(eligibleForAuto ? 10 : 1) }))
}

function selection(request: 'auto' | 'gpu', signal?: AbortSignal): GpuExportOptions {
    return { request, width: 16, height: 16, from: 0, to: 1, count: 2, subframes: 1, shutterSpan: 0, dither: false, workers: 1, signal }
}

function mockGpu(mismatch = false) {
    const pixels = new Uint8Array(16 * 16 * 4)
    if (!mismatch) for (let at = 0; at < pixels.length; at += 4) pixels.set([0x12, 0x34, 0x56, 255], at)
    const run = vi.fn<GpuRasterizer['run']>().mockResolvedValue(pixels)
    const close = vi.fn(async () => {})
    const gpu = { device: 'Test GPU', rasterMs: 0, bloomMs: 0, readbackMs: 0, run, close } as unknown as GpuRasterizer
    vi.mocked(GpuRasterizer.create).mockResolvedValue(gpu)
    return { gpu, run, close, pixels }
}

describe('GPU probe selection', () => {
    it.each([
        { workers: 32, memoryBudget: 1024 ** 3 },
        { workers: 4, memoryBudget: 3 * 16 * 16 * 16 },
    ])('keeps the CPU when the probe cannot fill a batch of $workers workers', async options => {
        const result = await selectGpuRenderer(await fixture(), { ...selection('auto'), ...options })
        expect(result.gpu).toBeUndefined()
        expect(result.reason).toContain('whole CPU worker batch')
        expect(GpuRasterizer.create).not.toHaveBeenCalled()
    })

    /** A GPU whose pictures come from a job: one in half floats, and one in bytes. */
    function painters(half: ((job: GpuJob) => Uint8Array) | Error, bytes: (job: GpuJob) => Uint8Array, source: { half?: boolean; bytes?: boolean } = {}) {
        const painter = (paint: typeof half, usesFilmSource = false) => {
            const run = vi.fn<GpuRasterizer['run']>(async job => { if (paint instanceof Error) throw paint; return paint(job) })
            return { close: vi.fn(async () => {}), run, usesFilmSource, device: 'Test GPU', rasterMs: 0, bloomMs: 0, readbackMs: 0 }
        }
        const made = { half: painter(half, source.half), bytes: painter(bytes, source.bytes) }
        vi.mocked(GpuRasterizer.create).mockReset().mockImplementation(async (_signal, _source, float) => (float ? made.half : made.bytes) as unknown as GpuRasterizer)
        return made
    }
    const solid = (color: readonly number[]) => Uint8Array.from({ length: 16 * 16 * 4 }, (_, i) => i % 4 === 3 ? 255 : Math.round(color[i % 4]!))
    const page = [0x12, 0x34, 0x56]
    /** 40 panels of 1% over the page. The CPU rounds each of them, and is 20 levels off. */
    const panels = (bloom = 0) => compileFilm(film({ width: 16, height: 16, fps: 2, background: '#123456', bloom }, s => {
        for (let i = 0; i < 40; i++) s.add(rect(40, 40, { fill: '#ffd9a0', opacity: 0.01, stroke: null }))
        s.wait(1)
    }))
    const exact = [255, 217, 160].map((level, c) => level + (page[c]! - level) * 0.99 ** 40)
    const lit = (pixels: Uint8Array, amount: number) => { createBloom()(pixels, 16, 16, amount, page, true); return pixels }
    const bloomOfJob = (job: GpuJob) => ('frames' in job ? job.frames[0]!.bloom : 0.4)
    const dithered: GpuExportOptions = { ...selection('gpu'), dither: true }

    it('paints a dithered export in half floats when the picture is right, and in bytes when that fails', async () => {
        const choose = async (half: ((job: GpuJob) => Uint8Array) | Error, options = dithered) => {
            const made = painters(half, () => solid(page))
            return { ...made, result: await selectGpuRenderer(await fixture(), options) }
        }
        const good = await choose(() => solid(page))
        expect(good.result.gpu).toBe(good.half)
        expect(good.result).toMatchObject({ float: true, reason: expect.stringContaining('half floats') })
        expect(good.half.close).not.toHaveBeenCalled()
        for (const [half, why] of [
            [new GpuUnavailableError('the frame is too large for a write in half floats'), 'too large'],
            [() => solid([0, 0, 0]), 'differ materially'],
        ] as const) {
            const fallen = await choose(half)
            expect(fallen.result.gpu).toBe(fallen.bytes)
            expect(fallen.result.float).toBe(false)
            expect(fallen.result.reason).toContain('bytes, because')
            expect(fallen.result.reason).toContain(why)
            expect(fallen.bytes.close).not.toHaveBeenCalled()
            expect(fallen.half.close).toHaveBeenCalledTimes(1)
        }
        for (const options of [{ ...dithered, dither: false }, { ...dithered, request: 'auto' as const, count: 3 }]) {
            const plain = await choose(() => solid(page), options)
            expect(plain.half.run).not.toHaveBeenCalled()
            expect(vi.mocked(GpuRasterizer.create).mock.calls.every(([, , float]) => !float)).toBe(true)
        }
        vi.mocked(GpuRasterizer.create).mockRejectedValueOnce(new GpuUnavailableError('this browser has no canvas in half floats'))
        expect((await selectGpuRenderer(await fixture(), dithered)).reason).toContain('bytes, because this browser has no canvas in half floats')
    })

    it('checks half floats against the picture without the rounding of the CPU', async () => {
        for (const [off, right] of [[0, true], [-0.5, true], [-3, false], [2.2, false]] as const) {
            const made = painters(() => solid(exact.map(level => level + off)), () => solid(page))
            const chosen = selectGpuRenderer(await panels(), dithered)
            if (right) expect((await chosen).gpu).toBe(made.half)
            // The bytes are wrong too, and the message says why each failed and what to do.
            else await expect(chosen).rejects.toThrow('GPU sample pixels differ materially from the CPU renderer. Half floats failed first: the sample pixels in half floats differ materially. Use backend: cpu or auto.')
        }
    })

    it('compares the bloom in half floats with the bloom of the CPU over the same picture', async () => {
        for (const [factor, right] of [[1, true], [0, false], [0.6, false], [1.5, false]] as const) {
            // A bright corner, so that there is light to spread.
            const corner = (pixels: Uint8Array) => { for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) pixels.set([255, 240, 200, 255], (y * 16 + x) * 4); return pixels }
            const made = painters(job => lit(corner(solid(page)), bloomOfJob(job) * factor), () => solid(page))
            const compiled = await compileFilm(film({ width: 16, height: 16, fps: 2, background: '#123456', bloom: 0.4 }, s => { s.add(rect(8, 8, { fill: '#fff0c8', stroke: null }).at(-4, -4)); s.wait(1) }))
            const chosen = selectGpuRenderer(compiled, dithered)
            if (right) expect((await chosen).gpu).toBe(made.half)
            else await expect(chosen).rejects.toThrow('the bloom in half floats differs materially')
        }
    })

    it('compares the film that the browser compiled with the frames of Node, and keeps which of them the bytes use', async () => {
        const right = painters(() => solid(page), () => solid(page), { half: true, bytes: true })
        expect(await selectGpuRenderer(await fixture(), dithered)).toMatchObject({ gpu: right.half, source: true, float: true })
        expect(right.half.run.mock.calls.filter(([job]) => 'times' in job)).toHaveLength(3)
        // The browser could load the film only in half floats, and its film has another page.
        const other = painters(job => solid('times' in job ? page.map(level => level + 2) : page), () => solid(page), { half: true })
        const fallen = await selectGpuRenderer(await fixture(), dithered)
        expect(fallen).toMatchObject({ gpu: other.bytes, source: false, float: false })
        expect(fallen.reason).toContain('the film in the browser, or its bloom, differs materially')
    })

    it('gives the bytes a CPU picture with bloom after half floats failed', async () => {
        const plain = await compileFilm(film({ width: 16, height: 16, fps: 2, background: '#123456', bloom: 0.4 }, s => { s.add(rect(8, 8, { fill: '#fff0c8', stroke: null }).at(-4, -4)); s.wait(1) }))
        const pool = new RasterPool(1)
        const cpu = await pool.run(framesToJob([plain.frame(0)], 16, () => [page[0]!, page[1]!, page[2]!], 16, true)).finally(() => pool.close())
        const made = painters(new GpuUnavailableError('the frame is too large for a write in half floats'), () => cpu)
        expect(await selectGpuRenderer(plain, dithered)).toMatchObject({ gpu: made.bytes, float: false })
    })

    it.each([false, true])('names a mark that is not a number when the pictures differ: %s', async broken => {
        painters(() => solid([0, 0, 0]), () => solid([0, 0, 0]))
        const compiled = await compileFilm(film({ width: 16, height: 16, fps: 2, background: '#123456', bloom: 0 }, s => {
            s.add(layer(polygon([[0, 0], [4, 0], [4, broken ? Math.pow(-1, 0.7) : 4]], { fill: '#123456', stroke: null })).opacity(0.5))
            s.wait(1)
        }))
        const message = await selectGpuRenderer(compiled, dithered).catch(error => (error as Error).message)
        expect(String(message).includes('At 0.00 s a mark of the film has a coordinate that is NaN or infinite')).toBe(broken)
    })

    it('does not fall back to bytes after an abort', async () => {
        const controller = new AbortController()
        painters(() => { controller.abort(); throw new GpuUnavailableError('The GPU renderer is closed') }, () => solid(page))
        await expect(selectGpuRenderer(await fixture(), { ...dithered, signal: controller.signal })).rejects.toMatchObject({ name: 'GpuUnavailableError' })
        expect(GpuRasterizer.create).toHaveBeenCalledTimes(1)
    })

    it.each(['auto', 'gpu'] as const)('aborts a never-resolving suspended frame and closes both backends for %s', async request => {
        const controller = new AbortController()
        const gpu = mockGpu()
        const closeCpu = vi.spyOn(RasterPool.prototype, 'close')
        const compiled = await fixture()
        vi.spyOn(compiled, 'frame').mockImplementationOnce(() => {
            queueMicrotask(() => controller.abort())
            throw new Suspend(new Promise(() => {}))
        })
        await expect(selectGpuRenderer(compiled, selection(request, controller.signal))).rejects.toMatchObject({ name: 'AbortError' })
        expect(gpu.close).toHaveBeenCalledTimes(1)
        expect(closeCpu).toHaveBeenCalledTimes(1)
    })

    it.each(['warmup', 'results'] as const)('aborts a pending CPU %s and closes both backends', async phase => {
        const controller = new AbortController()
        const gpu = mockGpu()
        const closeCpu = vi.spyOn(RasterPool.prototype, 'close')
        let timer: ReturnType<typeof setTimeout> | undefined
        const run = vi.spyOn(RasterPool.prototype, 'run').mockImplementation(() => {
            timer ??= setTimeout(() => controller.abort(), 0)
            return new Promise(() => {})
        })
        if (phase === 'results') run.mockResolvedValueOnce(gpu.pixels)
        try {
            await expect(selectGpuRenderer(await fixture(), selection('auto', controller.signal))).rejects.toMatchObject({ name: 'AbortError' })
            expect(gpu.close).toHaveBeenCalledTimes(1)
            expect(closeCpu).toHaveBeenCalledTimes(1)
        } finally { clearTimeout(timer) }
    })

    it.each([
        { request: 'auto', held: 3, selected: false },
        { request: 'auto', held: 1, selected: true },
        { request: 'auto', held: 0, selected: true },
        { request: 'gpu', held: 3, selected: true },
    ] as const)('samples consecutive output frames for $request with $held holds', async ({ request, held, selected }) => {
        const gpu = mockGpu()
        const closeCpu = vi.spyOn(RasterPool.prototype, 'close')
        const compiled = await compileFilm(film({ width: 16, height: 16, fps: 30 }, s => { s.wait(40) }))
        const frameAt = compiled.frame.bind(compiled)
        vi.spyOn(compiled, 'frame').mockImplementation(time => {
            const index = Math.round(time * compiled.fps)
            // Each sample center belongs to a different scene. The first scenes hold their frames.
            const scene = Math.floor(index / 400)
            const value = scene < held ? scene : index % 400
            return { ...frameAt(time), background: `#${value.toString(16).padStart(6, '0')}` }
        })
        let now = 0
        vi.spyOn(performance, 'now').mockImplementation(() => now)
        vi.spyOn(RasterPool.prototype, 'run').mockImplementation(async () => { now += 100; return gpu.pixels })
        gpu.run.mockImplementation(async () => { now += 10; return gpu.pixels })
        const result = await selectGpuRenderer(compiled, { ...selection(request), to: 40, count: 1200 })
        expect(result.gpu).toBe(selected ? gpu.gpu : undefined)
        expect(gpu.close).toHaveBeenCalledTimes(selected ? 0 : 1)
        expect(closeCpu).toHaveBeenCalledTimes(1)
    })

    it.each([4, 5])('requires %i frames to amortize the entire probe, including warmup', async count => {
        const gpu = mockGpu()
        const compiled = await compileFilm(film({ width: 16, height: 16, fps: 30 }, s => { s.wait(count / 30) }))
        const frameAt = compiled.frame.bind(compiled)
        vi.spyOn(compiled, 'frame').mockImplementation(time => ({
            ...frameAt(time), background: `#00000${Math.round(time * compiled.fps)}`,
        }))
        let now = 0
        vi.spyOn(performance, 'now').mockImplementation(() => now)
        vi.spyOn(RasterPool.prototype, 'run').mockImplementation(async () => { now += 100; return gpu.pixels })
        gpu.run.mockImplementation(async () => { now += 10; return gpu.pixels })
        const result = await selectGpuRenderer(compiled, { ...selection('auto'), count, to: compiled.duration })
        // Warmup costs 110 ms and measurement costs 330 ms. Each exported frame saves 90 ms.
        if (count === 4) {
            expect(result.gpu).toBeUndefined()
            expect(result.reason).toContain('CPU avoids GPU transfer/startup overhead')
            expect(gpu.close).toHaveBeenCalledTimes(1)
        } else {
            expect(result.gpu).toBe(gpu.gpu)
            expect(gpu.close).not.toHaveBeenCalled()
        }
    })

    it.each(['auto', 'gpu'] as const)('preserves abort and closes both probe backends for %s', async request => {
        const controller = new AbortController()
        const aborted = new DOMException('Probe cancelled', 'AbortError')
        const gpu = mockGpu()
        const closeCpu = vi.spyOn(RasterPool.prototype, 'close')
        gpu.run.mockImplementationOnce(async () => { controller.abort(); throw aborted })
        await expect(selectGpuRenderer(await fixture(), selection(request, controller.signal))).rejects.toBe(aborted)
        expect(gpu.close).toHaveBeenCalledTimes(1)
        expect(closeCpu).toHaveBeenCalledTimes(1)
    })

    it.each(['auto', 'gpu'] as const)('rejects mismatched pixels and closes both probe backends for %s', async request => {
        const gpu = mockGpu(true)
        const closeCpu = vi.spyOn(RasterPool.prototype, 'close')
        const selected = selectGpuRenderer(await fixture(), selection(request))
        const reason = 'GPU sample pixels differ materially from the CPU renderer'
        if (request === 'auto') await expect(selected).resolves.toEqual({ source: false, float: false, reason })
        else await expect(selected).rejects.toThrow(reason)
        expect(gpu.close).toHaveBeenCalledTimes(1)
        expect(closeCpu).toHaveBeenCalledTimes(1)
    })
})

describe('film export backend', () => {
    it.each(['auto', 'gpu'] as const)('handles an unavailable GPU for %s without hiding the reason', async backend => {
        const unavailable = new GpuUnavailableError('Hardware renderer is unavailable')
        vi.mocked(GpuRasterizer.create).mockRejectedValue(unavailable)
        const output = renderFilmVideo(await fixture(true), 'unused.mp4', { backend, workers: 1 })
        if (backend === 'auto') {
            await expect(output).resolves.toMatchObject({ backend: 'cpu', backendReason: unavailable.message })
            expect(renderRgbaVideo).toHaveBeenCalledTimes(1)
        } else {
            await expect(output).rejects.toBe(unavailable)
            expect(renderRgbaVideo).not.toHaveBeenCalled()
        }
        expect(GpuRasterizer.create).toHaveBeenCalledTimes(1)
    })

    it.each(['CI', 'GITHUB_ACTIONS'])('never launches a GPU under %s, including explicit requests', async name => {
        vi.stubEnv(name, 'true')
        const compiled = await fixture(true)
        for (const backend of [undefined, 'auto', 'cpu', 'gpu'] as const) {
            vi.mocked(renderRgbaVideo).mockClear()
            const output = renderFilmVideo(compiled, 'unused.mp4', { backend, workers: 1 })
            if (backend === 'gpu') {
                await expect(output).rejects.toThrow('GPU rendering is disabled in CI')
                expect(renderRgbaVideo).not.toHaveBeenCalled()
            } else {
                await expect(output).resolves.toMatchObject({ backend: 'cpu', backendReason: 'CI uses CPU rendering' })
                expect(renderRgbaVideo).toHaveBeenCalledTimes(1)
            }
        }
        expect(GpuRasterizer.create).not.toHaveBeenCalled()
    })

    it.each([true, false])('keeps the grain, and the encoder for it, only where the picture has it: half floats %s', async float => {
        const pixels = new Uint8Array(1280 * 720 * 4)
        for (let at = 0; at < pixels.length; at += 4) pixels.set([0x12, 0x34, 0x56, 255], at)
        const gpu = { device: 'Test GPU', rasterMs: 0, bloomMs: 0, readbackMs: 0, run: async () => pixels, close: async () => {} } as unknown as GpuRasterizer
        vi.mocked(GpuRasterizer.create).mockImplementation(async (_signal, _source, wanted) => {
            if (wanted && !float) throw new GpuUnavailableError('this browser has no canvas in half floats')
            return gpu
        })
        vi.mocked(resolveH264Encoder).mockResolvedValue('videotoolbox')
        // A film with no bloom: a picture in bytes has no grain.
        const output = await renderFilmVideo(await fixture(true), 'unused.mp4', { backend: 'gpu', dither: true, workers: 1 })
        expect(output).toMatchObject({ backend: 'gpu', gpuPrecision: float ? 'half-float' : 'byte' })
        const options = vi.mocked(renderRgbaVideo).mock.calls[0]![1]
        expect(options.h264Encoder).toBe(float ? 'auto' : 'videotoolbox')
        expect(options.x264Params).toBe(float ? 'aq-strength=1.0:subme=6:trellis=0' : undefined)
        expect(options.tune).toBe(float ? 'animation' : undefined)
    })

    it.each(['success', 'abort'] as const)('closes the selected GPU after export %s', async outcome => {
        const gpu = mockGpu()
        const controller = new AbortController()
        const aborted = new DOMException('Encoding cancelled', 'AbortError')
        vi.mocked(renderRgbaVideo).mockImplementationOnce(async (render, options) => {
            const frame = await render({ index: 0, count: 2, time: 0, duration: 1000, progress: 0, fps: 2 })
            expect(frame).toEqual(gpu.pixels)
            if (outcome === 'abort') { controller.abort(); throw aborted }
            return encoded(options)
        })
        const output = renderFilmVideo(await fixture(), 'unused.mp4', { backend: 'gpu', workers: 1, signal: controller.signal })
        if (outcome === 'abort') await expect(output).rejects.toBe(aborted)
        else await expect(output).resolves.toMatchObject({ backend: 'gpu', gpuDevice: 'Test GPU' })
        expect(gpu.close).toHaveBeenCalledTimes(1)
        expect(renderRgbaVideo).toHaveBeenCalledTimes(1)
    })
})
