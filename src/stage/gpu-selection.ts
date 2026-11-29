import { findBrowser } from './gpu-browser'
import { GpuRasterizer, GpuUnavailableError } from './gpu-raster'
import { GpuPictures } from './gpu-pictures'
import type { GpuQuality } from './gpu-picture'
export { findBrowser, GpuRasterizer }
import { gpuSourceOf } from './gpu-source'
import { RasterPool, framesToJob, sameRasterJob } from './raster'
import { createBloom } from './bloom-kernel.mjs'
import { measureRounding, withoutRounding } from './gpu-rounding'
import { parseColor } from './color'
import { isSuspend, type CompiledFilm } from './stage'
import type { DrawOp, Frame } from './display'
import type { Path } from './geometry'
import { totalmem } from 'node:os'

export interface GpuExportOptions {
    request: 'auto' | 'gpu'
    width: number
    height: number
    from: number
    to: number
    count: number
    subframes: number
    shutterSpan: number
    dither: boolean
    workers: number
    memoryBudget?: number
    /** When true and CPU is selected, return the warmed CPU RasterPool instead of closing it. */
    keepPool?: boolean
    signal?: AbortSignal
    /** The work that a GPU picture may be. */
    quality?: GpuQuality
    /** The colors of a GPU picture are rounded with no noise. */
    plain?: boolean
}

export interface GpuSelection {
    gpu?: GpuRasterizer
    pool?: RasterPool
    source: boolean
    /** The GPU paints in half floats, and not in bytes. */
    float: boolean
    reason: string
}

function withAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
    if (!signal) return promise
    if (signal.aborted) {
        promise.catch(() => {})
        return Promise.reject(new DOMException('The export was aborted', 'AbortError'))
    }
    return new Promise((resolve, reject) => {
        const cleanup = () => signal.removeEventListener('abort', onAbort)
        const onAbort = () => {
            cleanup()
            reject(new DOMException('The export was aborted', 'AbortError'))
        }
        signal.addEventListener('abort', onAbort, { once: true })
        promise.then(
            value => { cleanup(); resolve(value) },
            error => { cleanup(); reject(error) },
        )
    })
}

export async function sampleGpuFrames(film: CompiledFilm, times: readonly number[], signal?: AbortSignal, open = 0): Promise<Frame[]> {
    const frames: Frame[] = []
    for (const [index, time] of times.entries()) for (;;) {
        if (signal?.aborted) throw new DOMException('The export was aborted', 'AbortError')
        try { frames.push(film.frame(time, times.length > 1 ? { index, of: times.length, open: open / times.length } : null)); break } catch (error) {
            if (!isSuspend(error)) throw error
            await withAbort(error.promise, signal)
        }
    }
    return frames
}

/**
 * The bias that a picture in half floats can have in a square, in levels. A film has up to 1.6, where the CPU shows the
 * seams between marks that share an edge and the GPU does not. Lost lines of a dim grid have 2.1.
 */
const HALF_LIMIT = 1.8
/** Colors that differ by this many levels are an edge, and not grain or a soft ramp. */
const EDGE = 8
/** The same for two pictures of one renderer. Right ones have up to 0.2. */
const SAME_LIMIT = 1

/**
 * Approximate parity safeguard: tolerate antialiasing differences while checking local color bias, up to `limit` levels
 * in a square of 64 pixels. With `edges`, the bias of a square does not count what is only at the edges of marks.
 */
export function matchingGpuPixels(cpu: Uint8Array, gpu: Uint8Array, width = cpu.length / 4, limit = 2.5, edges = false): boolean {
    if (!cpu.length || cpu.length !== gpu.length || cpu.length % 4
        || !Number.isSafeInteger(width) || width < 1 || (cpu.length / 4) % width) return false
    const pixels = cpu.length / 4, height = pixels / width
    let total = 0, different = 0, alpha = 0
    for (let top = 0; top < height; top += 64) for (let left = 0; left < width; left += 64) {
        const right = Math.min(left + 64, width), bottom = Math.min(top + 64, height)
        const signed = [0, 0, 0], most = (right - left) * (bottom - top) * limit
        for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
            const i = (y * width + x) * 4
            let peak = 0
            for (let channel = 0; channel < 3; channel++) {
                const delta = cpu[i + channel] - gpu[i + channel]
                const magnitude = Math.abs(delta)
                signed[channel] += delta
                total += magnitude; peak = Math.max(peak, magnitude)
            }
            if (peak > 48) different++
            if (Math.abs(cpu[i + 3] - gpu[i + 3]) > 8) alpha++
        }
        if (signed.some((sum, channel) => Math.abs(sum) > most
            && !(edges && Math.abs(biasInside(cpu, gpu, width, left, top, right, bottom, channel)) <= most))) return false
    }
    return total <= pixels * 3 * 2.5 && different <= pixels * 0.004 && alpha <= pixels * 0.001
}

/** The sum of the differences in a square, less the differences of antialiasing: at an edge, each picture has one of the colors that the other has around it. */
function biasInside(cpu: Uint8Array, gpu: Uint8Array, width: number, left: number, top: number, right: number, bottom: number, channel: number): number {
    const height = cpu.length / 4 / width
    /** How far a color is from the colors that the other picture has in the nine pixels there. Without an edge there, one pixel counts. */
    const outside = (value: number, other: Uint8Array, x: number, y: number): number => {
        let low = 255, high = 0
        for (let v = Math.max(0, y - 1); v <= Math.min(height - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(width - 1, x + 1); u++) {
            const near = other[(v * width + u) * 4 + channel]
            low = Math.min(low, near); high = Math.max(high, near)
        }
        if (high - low < EDGE) low = high = other[(y * width + x) * 4 + channel]
        return value < low ? value - low : value > high ? value - high : 0
    }
    let sum = 0
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
        const i = (y * width + x) * 4 + channel, ofCpu = outside(cpu[i], gpu, x, y), ofGpu = outside(gpu[i], cpu, x, y)
        sum += Math.abs(ofCpu) > Math.abs(ofGpu) ? ofCpu : -ofGpu
    }
    return sum
}

/** A coordinate that is not a finite number. The SVG reader stops a path at it, and a canvas leaves it out. */
function hasBrokenMark(ops: readonly DrawOp[]): boolean {
    const broken = (path: Path) => path.some(ring => ring.p.some(value => !Number.isFinite(value)))
    return ops.some(op => op.kind === 'layer' ? hasBrokenMark(op.ops) || (op.matte !== null && hasBrokenMark(op.matte.ops))
        : op.kind === 'image' ? op.matrix.some(value => !Number.isFinite(value)) : broken(op.path) || broken(op.strokePath))
}

/** Open the renderer that a selection chose, in another process. The selection checked its pixels, so nothing is sampled again. */
export async function openGpuRenderer(film: CompiledFilm, float: boolean, signal?: AbortSignal): Promise<{ gpu: GpuRasterizer; source: boolean }> {
    const gpu = await GpuRasterizer.create(signal, gpuSourceOf(film), float)
    return { gpu, source: gpu.usesFilmSource }
}

export async function selectGpuRenderer(film: CompiledFilm, options: GpuExportOptions): Promise<GpuSelection> {
    if (options.signal?.aborted) throw new DOMException('The export was aborted', 'AbortError')
    const { width, height, dither, subframes, shutterSpan, workers, quality, plain } = options
    let count = 3
    if (options.request === 'auto') {
        // Time one whole CPU worker batch (capped at 12 frames) to measure sustained throughput without bloated probes.
        const budget = options.memoryBudget ?? Math.min(2 * 1024 ** 3, totalmem() * 0.25)
        const capacity = Math.min(12, Math.max(3, workers), Math.floor(budget / (width * height * 4 * 4)))
        count = Math.floor(capacity / workers) * workers
        if (count < 3) return { source: false, float: false, reason: 'GPU probe needs at least three frames and a whole CPU worker batch' }
    }
    let gpu: GpuRasterizer | undefined
    let keep = false
    // The page of the GPU export draws the GPU pictures of the CPU frames too.
    const pictures = new GpuPictures(ask => gpu!.picture(ask), !plain)
    const started = performance.now()
    try {
        // A dithered export that asked for the GPU paints in half floats. A choice by speed compares like with like.
        let float = options.request === 'gpu' && dither, paint = '', why = ''
        const inBytes = (error: unknown) => {
            if (!float || options.signal?.aborted || !(error instanceof GpuUnavailableError)) throw error
            float = false
            why = error.message
            paint = `bytes, because ${why}; `
        }
        try { gpu = await GpuRasterizer.create(options.signal, gpuSourceOf(film), float) } catch (error) {
            inBytes(error)
            gpu = await GpuRasterizer.create(options.signal, gpuSourceOf(film))
        }
        let source = gpu.usesFilmSource
        // Explicit GPU mode only needs up to 3 CPU workers for pixel parity verification, not the entire CPU pool.
        const probeWorkers = options.request === 'gpu' ? Math.min(options.workers, count) : options.workers
        const pool = new RasterPool(probeWorkers)
        let keepPool = false
        const timesAt = (time: number) => Array.from({ length: subframes }, (_, index) => time + index / subframes * shutterSpan)
        const background = (value: string | null): readonly [number, number, number] => {
            const color = parseColor(value ?? '#000000'); return [color[0], color[1], color[2]]
        }
        try {
            const indices = Array.from({ length: count }, (_, i) => Math.floor(options.count * (i + 0.5) / count))
            const frameTime = (index: number) => options.from + index / film.fps
            const moments = indices.map(frameTime)
            if (options.request === 'auto') {
                const warmTimes = timesAt(moments[0])
                const warm = await sampleGpuFrames(film, warmTimes, options.signal, shutterSpan)
                const warmJob = framesToJob(await pictures.frames(warm, width, quality), width, background, height, dither)
                // Start every CPU worker before measuring; otherwise worker startup makes GPU look faster.
                await withAbort(Promise.all(Array.from({ length: probeWorkers }, () => pool.run(warmJob))), options.signal)
                await gpu.run(source ? { times: warmTimes, width, height, dither, quality, plain, open: shutterSpan } : { frames: warm, width, height, dither, quality, plain })
            }
            // The check of half floats starts from pictures with no bloom.
            const plainCpu = float, bloomOf = createBloom()
            let buildMs = 0, prepareCpuMs = 0, bloomMs = 0
            const lit = (pixels: Uint8Array, { bloom, background: page }: ReturnType<typeof framesToJob>) => {
                const before = performance.now()
                if (bloom > 0) bloomOf(pixels, width, height, bloom, page, dither)
                bloomMs += performance.now() - before
                return pixels
            }
            const frames: Frame[][] = [], drawn: Frame[][] = []
            const jobs: ReturnType<typeof framesToJob>[] = []
            const cpuStart = performance.now()
            const cpuPromises: Promise<Uint8Array>[] = []
            for (const moment of moments) {
                if (options.signal?.aborted) throw new DOMException('The export was aborted', 'AbortError')
                const before = performance.now()
                const frame = await sampleGpuFrames(film, timesAt(moment), options.signal, shutterSpan)
                buildMs += performance.now() - before
                frames.push(frame)
                drawn.push(await pictures.frames(frame, width, quality))
                const job = framesToJob(drawn[drawn.length - 1], width, background, height, dither)
                prepareCpuMs += performance.now() - before
                jobs.push(job)
                const rendered = pool.run(plainCpu ? { ...job, bloom: 0 } : job)
                rendered.catch(() => {})
                cpuPromises.push(rendered)
            }
            const cpu = await withAbort(Promise.all(cpuPromises), options.signal)
            const sampledMs = performance.now() - cpuStart
            let gpuMs = 0
            const sample = async () => {
                const gpuStart = performance.now()
                const pictures = await Promise.all(moments.map((moment, index) => gpu!.run(source
                    ? { times: timesAt(moment), width, height, dither, quality, plain, open: shutterSpan }
                    : { frames: frames[index], width, height, dither, quality, plain })))
                gpuMs = performance.now() - gpuStart + (source ? 0 : buildMs)
                return pictures
            }
            // Two steps check the pictures in half floats:
            // 1. The picture with no bloom, from the frames of Node, is the picture of the CPU, or that picture without its
            //    rounding. The bloom is left out, because it makes the error of the rounding larger.
            // 2. The frame that the export paints is the picture of step 1 with the bloom of the CPU. This finds a wrong
            //    bloom, and a film that the browser compiles to other frames.
            const checkHalf = async (half: readonly Uint8Array[]) => {
                const plain = frames.map(of => of.map(frame => ({ ...frame, bloom: 0 })))
                const painted = await Promise.all(plain.map((of, i) => jobs[i].bloom > 0 || source ? gpu!.run({ frames: of, width, height, dither, quality }) : half[i]))
                for (const [i, job] of jobs.entries()) {
                    const near = (want: Uint8Array) => matchingGpuPixels(want, painted[i], width, HALF_LIMIT, true)
                    if (!near(cpu[i])) {
                        const rounding = await measureRounding({ ...drawn[i][drawn[i].length >> 1], bloom: 0 }, width, height, (frame, part, w, h) => pool.run(framesToJob([frame], w, background, h, dither, part)))
                            .catch(error => { throw new GpuUnavailableError(`the picture without rounding failed: ${(error as Error).message}`) })
                        if (!near(withoutRounding(cpu[i], painted[i], width, rounding))) throw new GpuUnavailableError('the sample pixels in half floats differ materially')
                    }
                    if (!matchingGpuPixels(lit(Uint8Array.from(painted[i]), job), half[i], width, SAME_LIMIT)) throw new GpuUnavailableError(source ? 'the film in the browser, or its bloom, differs materially' : 'the bloom in half floats differs materially')
                }
            }
            if (float) {
                try {
                    await withAbort(checkHalf(await sample()), options.signal)
                    paint = 'half floats; '
                } catch (error) {
                    inBytes(error)
                    await gpu.close()
                    gpu = await GpuRasterizer.create(options.signal, gpuSourceOf(film))
                    source = gpu.usesFilmSource
                }
            }
            if (!float) {
                const bytes = await sample()
                bloomMs = 0
                if (plainCpu) for (const [i, job] of jobs.entries()) lit(cpu[i], job)
                if (!cpu.every((pixels, i) => matchingGpuPixels(pixels, bytes[i], width))) {
                    const broken = frames.findIndex(of => of.some(frame => hasBrokenMark(frame.ops)))
                    const failed = 'GPU sample pixels differ materially from the CPU renderer' + (broken < 0 ? ''
                        : `. At ${moments[broken].toFixed(2)} s a mark of the film has a coordinate that is NaN or infinite, and the two renderers differ there: correct that mark`)
                    throw new GpuUnavailableError(options.request === 'auto' ? failed : `${failed}. ${why && `Half floats failed first: ${why}. `}Use backend: cpu or auto.`)
                }
            }
            let reuse = 0
            if (options.request === 'auto') {
                // An export can reuse only the preceding output frame. Two distant probe
                // centers can differ even when each belongs to a long hold.
                for (const [i, index] of indices.entries()) {
                    if (!index) continue
                    const previous = await sampleGpuFrames(film, timesAt(frameTime(index - 1)), options.signal, shutterSpan)
                    if (sameRasterJob(jobs[i], framesToJob(await pictures.frames(previous, width, quality), width, background, height, dither))) reuse++
                }
            }
            // The CPU still builds a raster job on a hold, but skips the worker's raster work.
            const cpuMs = sampledMs + bloomMs / probeWorkers
            const estimatedCpuMs = cpuMs - Math.max(0, cpuMs - prepareCpuMs) * reuse / count
            const measured = `CPU ${(estimatedCpuMs / count).toFixed(1)} ms/frame, GPU ${(gpuMs / count).toFixed(1)} ms/frame`
                + (options.request === 'auto' ? `; ${reuse}/${count} sampled frames reusable on CPU` : '')
            if (options.request === 'auto') {
                const probeMs = performance.now() - started
                if (gpuMs >= estimatedCpuMs * 0.85 || (estimatedCpuMs - gpuMs) / count * options.count <= probeMs) {
                    if (options.keepPool) {
                        keepPool = true
                        pool.stats.computed = pool.stats.reused = pool.stats.mainMs = pool.stats.rasterMs = pool.stats.averageMs = pool.stats.bloomMs = 0
                    }
                    return { ...(keepPool ? { pool } : {}), source: false, float: false, reason: `${measured}; CPU avoids GPU transfer/startup overhead` }
                }
            }
            keep = true
            gpu.rasterMs = gpu.bloomMs = gpu.readbackMs = 0
            return { gpu, source: !!source, float, reason: `${options.request === 'gpu' ? 'GPU requested; ' : ''}${paint}${measured}` }
        } finally { if (!keepPool) await pool.close() }
    } catch (error) {
        if (options.request === 'gpu' || !(error instanceof GpuUnavailableError)) throw error
        return { source: false, float: false, reason: error.message }
    } finally { if (!keep) await gpu?.close() }
}
