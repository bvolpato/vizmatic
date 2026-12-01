import { mkdir, stat, writeFile } from 'node:fs/promises'
import { totalmem } from 'node:os'
import { dirname, resolve } from 'node:path'
import { encode as encodePng } from 'fast-png'
import * as gifenc from 'gifenc'
import { AUDIO_PEAK, measureSound, soundInput, type MovieSound } from '../audio-peak'
import { HARDWARE_H264_ENCODERS, renderRgbaVideo, resolveH264Encoder, type H264Encoder, type H264EncoderRequest, type HardwareH264Encoder, type RgbaVideoOptions, type RgbaVideoOutput, type VideoCodec, type VideoFrameInfo } from '../video'
import { frameToSvg, type Frame } from './display'
import { backgroundBytes, frameAt, gpuQuality, partOf } from './export-frame'
import { GpuPictures } from './gpu-pictures'
import { chooseSolids } from './solids'
import type { GpuQuality } from './gpu-picture'
import { RasterPool, defaultPoolSize, framesToJob, reportExportStats, sameRasterJob, type ExportStats, type RasterJob } from './raster'
import type { GpuRasterizer } from './gpu-raster'
import { film as defineFilm, isFilm, type CompiledFilm, type CompileOverrides, type FilmDefinition } from './stage'
import { text } from './text'

export type Quality = 'draft' | 'standard' | 'high' | 'master'
export type { H264Encoder, H264EncoderRequest, MovieSound, VideoCodec } from '../video'

export type RenderBackend = 'auto' | 'cpu' | 'gpu'

export interface FilmRenderOptions extends CompileOverrides {
    /** Output width in pixels. Defaults to the film's logical width. */
    width?: number
    quality?: Quality
    h264Encoder?: H264EncoderRequest
    /** Auto measures local hardware before choosing. CI always defaults to CPU rendering. `gpu` with the dither paints in half floats. */
    backend?: RenderBackend
    requireH264Encoder?: boolean
    /**
     * Dither the bloom, so that soft light on a dark look has no contour lines. Without this option, a movie
     * has the dither at `high` and `master` and not at `draft` and `standard`, and a PNG has it. A GIF never
     * has it. An MP4 with the dither also gets the encoder settings that keep the grain. With the backend `gpu`,
     * the dither paints in half floats, and then it is over the whole picture, in each look.
     */
    dither?: boolean
    /** Sub-frames averaged per frame for real motion blur. 1 turns it off. */
    motionBlur?: number
    /** Fraction of the frame interval the shutter stays open. */
    shutter?: number
    workers?: number
    /** Approximate limit in bytes for frame buffers held at one time. */
    memoryBudget?: number
    from?: number
    to?: number
    /** Set to false to leave chapter markers out of an MP4. */
    chapters?: boolean
    /** Set to false to leave the caption track out of an MP4. The WebVTT sidecar is not affected. */
    embedCaptions?: boolean
    audioPath?: string
    /**
     * Hold the true peak of the sound after its codec at this limit, in dBFS. When only the codec is over it, the movie has
     * the sound some tenths of a decibel lower. Without it, the sound stays, and the output says what a meter reads against
     * a limit of -1.5.
     */
    audioPeak?: number
    ffmpegPath?: string
    /** Encoder threads. Rasterizing is usually the slower step, so a few are enough. */
    threads?: number
    signal?: AbortSignal
    onProgress?: (frame: VideoFrameInfo) => void | Promise<void>
}

export interface FilmVideoOutput extends RgbaVideoOutput {
    title: string
    workers: number
    motionBlur: number
    codec: VideoCodec
    backend: 'cpu' | 'gpu'
    backendReason: string
    gpuDevice?: string
    /** How the GPU painted. Soft light of many layers is smooth in half floats, and can have contour lines in bytes. */
    gpuPrecision?: 'half-float' | 'byte'
}

export interface FilmGifOutput {
    width: number
    height: number
    frameCount: number
    duration: number
    fps: number
    bytes: number
    outputPath: string
    title: string
}

/**
 * `dither` says if a movie at this quality has a dithered bloom when the export does not say. `grain` is what
 * the H.264 encoder gets in addition when the film has a dithered bloom or a picture in half floats, as x264 settings.
 *
 * A dithered bloom is fine grain of one level, in place of contour lines in soft light. It costs time, in the
 * bloom pass and in the encoder. So `draft` and `standard`, the qualities for work on a film, have none unless
 * the export asks for it. `high` and `master`, the qualities for a copy to publish, have it.
 *
 * With the settings of a film alone, the encoder drops the grain and leaves squares of 16 px in its place.
 * - `trellis=0` keeps the small values that are the grain.
 * - `subme=6` stops the search for the best mode at P-frames. In B-frames, that search costs about 40% more
 *   encoder time with the grain.
 * - `aq-strength` gives the flat dark parts the bits that keep the grain. `high` and `master` have enough bits
 *   with the 0.6 of the animation tune. `standard` needs 1.0, and `draft` needs 2.0.
 * None of these changes the decoder settings of the file, so `filmEncoderSettings` stays true.
 */
const QUALITY: Record<Quality, { crf: number; videoToolboxQuality: number; vp9Crf: number; preset: string; motionBlur: number; dither: boolean; grain: string }> = {
    draft: { crf: 26, videoToolboxQuality: 55, vp9Crf: 40, preset: 'veryfast', motionBlur: 1, dither: false, grain: 'aq-strength=2.0' },
    standard: { crf: 18, videoToolboxQuality: 75, vp9Crf: 31, preset: 'medium', motionBlur: 1, dither: false, grain: 'aq-strength=1.0:subme=6:trellis=0' },
    high: { crf: 15, videoToolboxQuality: 90, vp9Crf: 24, preset: 'slow', motionBlur: 4, dither: true, grain: 'subme=6:trellis=0' },
    master: { crf: 11, videoToolboxQuality: 95, vp9Crf: 15, preset: 'slow', motionBlur: 8, dither: true, grain: 'subme=6:trellis=0' },
}

const DEFAULT_GIF_WIDTH = 960
/** GIF delays are whole hundredths of a second, so 25 fps keeps time exactly. */
const DEFAULT_GIF_FPS = 25
const GIF_PALETTE_FRAMES = 12
const GIF_PALETTE_PIXELS = 1 << 19
const MAX_GIF_DELAY = 655_350

/** The compiled film, with the shots that it shows at some times, or in a range. */
async function resolveFilm(film: FilmDefinition | CompiledFilm, overrides: CompileOverrides, shown: Parameters<CompiledFilm['prepare']>[0]): Promise<CompiledFilm> {
    // The definition compiles itself, so this works even if a tool bundles its own engine.
    const compiled = isFilm(film) ? await film.compile(overrides) : film
    // A film of an older engine has no shots.
    await compiled.prepare?.(shown)
    await chooseSolids(compiled)
    return compiled
}

/** Output size for an image. Height follows the film's proportions. */
function outputSize(film: CompiledFilm, requested?: number): { width: number; height: number } {
    const width = requested ?? film.width
    if (!Number.isInteger(width) || width < 2) throw new Error(`Output width must be an integer of at least 2, but received ${width}.`)
    return { width, height: Math.max(1, Math.round(width * film.height / film.width)) }
}

/** H.264 and VP9 need even dimensions, so round to the nearest even size. */
function evenSize(film: CompiledFilm, requested?: number): { width: number; height: number } {
    const { width, height } = outputSize(film, requested)
    return { width: width + (width % 2), height: Math.max(2, height + (height % 2)) }
}

function timeRange(film: CompiledFilm, options: FilmRenderOptions): { from: number; to: number } {
    const from = Math.max(0, options.from ?? 0)
    const to = Math.min(film.duration, options.to ?? film.duration)
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) {
        throw new Error(`The render range ${from}:${to} is empty. The film is ${film.duration.toFixed(2)} seconds long.`)
    }
    return { from, to }
}

export interface RenderPlan {
    workers: number
    readAhead: number
}

/**
 * Limit how many full frames exist at once. A 4K frame is 33 MB, and a worker
 * holds more than one while it rasterizes and composites, so a fixed read-ahead
 * could use many gigabytes.
 */
export function planRender(width: number, height: number, motionBlur: number, options: { workers?: number; memoryBudget?: number } = {}): RenderPlan {
    const frameBytes = width * height * 4
    const budget = options.memoryBudget ?? Math.min(2 * 1024 ** 3, totalmem() * 0.25)
    const requested = Math.max(1, Math.floor(options.workers ?? defaultPoolSize()))
    // Measured at 4K: a worker holds about three frames without motion blur. With motion
    // blur it also holds every sub-frame until garbage collection, plus the running sum.
    const perWorker = frameBytes * (motionBlur > 1 ? motionBlur + 4 : 3)
    const workers = Math.max(1, Math.min(requested, Math.floor(budget * 0.75 / perWorker)))
    const extra = Math.floor(budget * 0.25 / frameBytes)
    return { workers, readAhead: Math.max(workers + 1, Math.min(workers * 2, workers + extra)) }
}

/** A job and the pixels that it gives. */
interface Rendered {
    job: RasterJob
    pixels: Promise<Uint8Array>
}

/**
 * Rasterize frames in parallel and hand them out in order, holding only a bounded
 * number at a time. Call `next(i)` with i increasing from 0.
 *
 * A frame that is equal to the frame before takes its pixels, and no worker sees it. The two frames
 * share one buffer, so the caller must not write to the pixels. For the comparison, the stream keeps
 * the SVG text of the last job, and the pixels of the last frame until the stream ends.
 */
function frameStream(
    film: CompiledFilm,
    pool: RasterPool,
    pictures: GpuPictures,
    timeOf: (index: number) => number,
    size: { width: number; height: number },
    count: number,
    readAhead: number,
    subframes = 1,
    shutterSpan = 0,
    dither = true,
    quality: GpuQuality = 'film',
): (index: number) => Promise<Uint8Array> {
    const inFlight = new Map<number, Promise<Uint8Array>>()
    const stats = pool.stats
    // The job of the frame before. Jobs are compared in the order of the frames.
    let before: Promise<Rendered | null> = Promise.resolve(null)
    const submit = (index: number): Promise<Uint8Array> => {
        const previous = before
        const rendered = (async (): Promise<Rendered> => {
            const base = timeOf(index)
            const frames: Frame[] = []
            for (let sub = 0; sub < subframes; sub++) {
                const started = performance.now()
                const frame = frameAt(film, base + (sub / subframes) * shutterSpan, partOf(sub, subframes, shutterSpan))
                stats.mainMs += performance.now() - started
                frames.push(await frame)
            }
            const drawn = frames.some((frame) => frame.gpu) ? await pictures.frames(frames, size.width, quality) : frames
            let started = performance.now()
            const job = framesToJob(drawn, size.width, backgroundBytes, size.height, dither)
            stats.mainMs += performance.now() - started
            // A frame before that failed has nothing to share. Its own index reports the failure.
            const last = await previous.catch(() => null)
            started = performance.now()
            const same = last !== null && sameRasterJob(last.job, job)
            stats.mainMs += performance.now() - started
            if (same) {
                stats.reused++
                return last!
            }
            return { job, pixels: pool.run(job) }
        })()
        before = rendered
        return rendered.then((entry) => entry.pixels)
    }
    return async (index) => {
        for (let ahead = index; ahead < Math.min(count, index + readAhead); ahead++) {
            if (inFlight.has(ahead)) continue
            const job = submit(ahead)
            // The consumer awaits it later. An abort must not surface as an unhandled rejection first.
            job.catch(() => {})
            inFlight.set(ahead, job)
        }
        const pixels = await inFlight.get(index)!
        inFlight.delete(index)
        return pixels
    }
}

/** Encode a film to H.264 MP4 or VP9 WebM. Frames rasterize in parallel and encode in order. */
/**
 * The H.264 settings that a film uses at a quality. Use them for any clip you join to a film
 * without encoding it again. Players such as QuickTime read one set of decoder settings from
 * the start of a file, and they stop decoding at a clip that uses different ones.
 */
export function filmEncoderSettings(quality: Quality = 'standard'): { crf: number; preset: string; tune: 'animation' } {
    const settings = QUALITY[quality]
    if (!settings) throw new Error(`Unknown quality: ${quality}. Use draft, standard, high, or master.`)
    return { crf: settings.crf, preset: settings.preset, tune: 'animation' }
}

/**
 * What all frames of a movie are made with. It is chosen one time, so that each part of a movie that several processes
 * make has one picture and one set of encoder settings. It is plain data, so a process can send it to another one.
 */
export interface FilmMoviePlan {
    width: number
    height: number
    fps: number
    codec: VideoCodec
    quality: Quality
    from: number
    to: number
    /** The frames of the movie. The time of frame `i` is `from + i / fps`. */
    count: number
    motionBlur: number
    shutter: number
    dither: boolean
    /** The export turned the dither off, so the colors of a GPU picture are rounded with no noise too. */
    plain?: boolean
    /** The encoder gets the settings that keep the grain of the dither. */
    grain: boolean
    encoder?: H264Encoder | H264EncoderRequest
    backend: 'cpu' | 'gpu'
    /** The GPU paints in half floats. */
    float: boolean
    backendReason: string
    gpuDevice?: string
    /** The hash of the film that the page of the GPU compiles itself. All pages must have one film. */
    page?: string
}

/** A plan, and the renderer that its choice opened. */
export interface ChosenFilmMovie {
    plan: FilmMoviePlan
    gpu?: GpuRasterizer
    pool?: RasterPool
    /** The page of the GPU compiles the film itself, so no draw lists go to it. */
    source: boolean
}

type FilmVideoOptions = FilmRenderOptions & { codec?: VideoCodec }

/** Choose what a movie is made with: its size, its frames, the encoder, and the CPU or the GPU. */
export async function chooseFilmMovie(compiled: CompiledFilm, options: FilmVideoOptions = {}): Promise<ChosenFilmMovie> {
    const quality = QUALITY[options.quality ?? 'standard']
    if (!quality) throw new Error(`Unknown quality: ${options.quality}. Use draft, standard, high, or master.`)
    const size = evenSize(compiled, options.width)
    const motionBlur = Math.max(1, Math.floor(options.motionBlur ?? quality.motionBlur))
    const shutter = options.shutter ?? 0.5
    const fps = compiled.fps
    const codec = options.codec ?? 'h264'
    const { from, to } = timeRange(compiled, options)
    const plan = planRender(size.width, size.height, motionBlur, options)
    const count = Math.max(1, Math.round((to - from) * fps))
    const dither = options.dither ?? quality.dither
    const request = options.backend ?? 'auto'
    const ci = !!(process.env.CI || process.env.GITHUB_ACTIONS)
    // Resolve native hardware H.264 encoders (VideoToolbox, NVENC, VAAPI, QSV, AMF):
    // - explicit hardware requests always probe (even in CI)
    // - explicit 'auto' or default HD+ non-grain local exports probe automatically
    // - grain-dithered high/master, CI, and tiny/short clips stay on libx264 unless overridden
    const probeEncoder = (target: HardwareH264Encoder | 'auto') => resolveH264Encoder(target, options.ffmpegPath, { ...size, fps }, {
        ...(target === 'videotoolbox' ? { videoToolboxQuality: quality.videoToolboxQuality }
            : target === 'auto' ? (process.platform === 'darwin' ? {} : { preset: quality.preset })
            : { crf: quality.crf, preset: quality.preset }),
        signal: options.signal, requireH264Encoder: options.requireH264Encoder,
    })
    let encoder: H264Encoder | H264EncoderRequest | undefined = options.h264Encoder
    if (codec === 'h264' && (isHardware(encoder) || (encoder === 'auto' && !ci))) encoder = await probeEncoder(encoder)
    if (!['auto', 'cpu', 'gpu'].includes(request)) throw new Error('backend must be auto, cpu or gpu')
    if (ci && request === 'gpu') throw new Error('GPU rendering is disabled in CI. Use backend: cpu or auto.')
    const demanding = motionBlur > 1 || size.width * size.height >= 3840 * 2160 || plan.workers < 8
        || (compiled.bloom > 0 && compiled.look?.dark === true) || compiled.drawsOnGpu === true
    let gpu: GpuRasterizer | undefined
    let pool: RasterPool | undefined
    let source = false, float = false
    let backendReason = ci ? 'CI uses CPU rendering' : request === 'cpu' ? 'CPU requested' : 'CPU avoids GPU probing for a short, small, or inexpensive export'
    if (!ci && request !== 'cpu' && (request === 'gpu' || (demanding && count >= 300 && size.width * size.height >= 1280 * 720))) {
        const { selectGpuRenderer } = await import('./gpu-selection')
        const selection = await selectGpuRenderer(compiled, {
            request, ...size, from, to, count, subframes: motionBlur, shutterSpan: shutter / fps, dither,
            workers: plan.workers, memoryBudget: options.memoryBudget, keepPool: true, signal: options.signal, quality: gpuQuality(options.quality), plain: options.dither === false,
        })
        gpu = selection.gpu; pool = selection.pool; source = selection.source; float = selection.float; backendReason = selection.reason
    }
    // A picture in half floats is dithered everywhere, also in a light look and with no bloom. The grain chooses the
    // default encoder, so that choice comes after the choice of the renderer.
    const grain = dither && (float || (compiled.bloom > 0 && compiled.look?.dark === true))
    try {
        if (codec === 'h264' && encoder === undefined && !ci && !grain && size.width * size.height >= 1280 * 720 && count >= 60) encoder = await probeEncoder('auto')
    } catch (error) {
        await pool?.close()
        await gpu?.close()
        throw error
    }
    return {
        plan: {
            ...size, fps, codec, quality: options.quality ?? 'standard', from, to, count, motionBlur, shutter, dither, ...(options.dither === false ? { plain: true } : {}), grain, encoder,
            backend: gpu ? 'gpu' : 'cpu', float, backendReason, ...(gpu ? { gpuDevice: gpu.device, ...(source ? { page: gpu.filmHash } : {}) } : {}),
        },
        gpu, pool, source,
    }
}

const isHardware = (value: H264EncoderRequest | undefined): value is HardwareH264Encoder =>
    value !== undefined && value !== 'auto' && value !== 'libx264' && HARDWARE_H264_ENCODERS.includes(value)

/** What the encoder of a movie gets, for all of its frames. */
export function movieEncoder(plan: FilmMoviePlan, options: Pick<FilmRenderOptions, 'threads' | 'ffmpegPath' | 'requireH264Encoder'> = {}): Pick<RgbaVideoOptions, 'codec' | 'h264Encoder' | 'requireH264Encoder' | 'videoToolboxQuality' | 'crf' | 'preset' | 'tune' | 'x264Params' | 'threads' | 'ffmpegPath'> {
    const { codec, encoder } = plan, quality = QUALITY[plan.quality], hardware = isHardware(encoder)
    return {
        codec, h264Encoder: codec === 'h264' ? encoder ?? 'auto' : encoder, requireH264Encoder: options.requireH264Encoder,
        ...(encoder === 'videotoolbox' ? { videoToolboxQuality: quality.videoToolboxQuality }
            : { crf: codec === 'vp9' ? quality.vp9Crf : quality.crf }),
        preset: quality.preset,
        // Flat color and fine lines keep their edges better with this tuning.
        tune: codec === 'h264' && !hardware ? filmEncoderSettings(plan.quality).tune : undefined,
        x264Params: codec === 'h264' && plan.grain && !hardware ? quality.grain : undefined,
        threads: options.threads ?? 6,
        ffmpegPath: options.ffmpegPath,
    }
}

/** Some frames of a movie, in a file of their own. */
export interface FilmMoviePart {
    /** The first frame, and how many. */
    first: number
    count: number
    outputPath: string
    onProgress?: (frame: VideoFrameInfo) => void | Promise<void>
}

/** An open renderer. It stays open from one part of a movie to the next one. */
export interface OpenFilmMovie {
    readonly stats: ExportStats
    readonly workers: number
    /** The hash of the film that the page of the GPU compiles itself. */
    readonly page?: string
    /** Paint frames and drop them, and return the milliseconds that they took. */
    probe(first: number, count: number): Promise<number>
    encode(part: FilmMoviePart, tracks?: Pick<RgbaVideoOptions, 'audioPath' | 'audioOffset' | 'audioPeak' | 'title' | 'chapters' | 'captions' | 'duration'>): Promise<RgbaVideoOutput>
    close(): Promise<void>
}

/** Open the renderer of a plan, or use the one that the choice opened. */
export async function openFilmMovie(
    compiled: CompiledFilm,
    plan: FilmMoviePlan,
    options: Pick<FilmRenderOptions, 'workers' | 'memoryBudget' | 'threads' | 'ffmpegPath' | 'requireH264Encoder' | 'signal'> = {},
    chosen?: Omit<ChosenFilmMovie, 'plan'>,
): Promise<OpenFilmMovie> {
    const { from, fps, motionBlur, dither } = plan
    const size = { width: plan.width, height: plan.height }
    const render = planRender(size.width, size.height, motionBlur, options)
    const opened = chosen ?? (plan.backend === 'gpu'
        ? await (await import('./gpu-selection')).openGpuRenderer(compiled, plan.float, options.signal)
        : { source: false })
    const gpu = opened.gpu, source = opened.source
    const pool = gpu ? undefined : (chosen?.pool ?? new RasterPool(render.workers))
    const pictures = new GpuPictures(undefined, !plan.plain)
    const stats: ExportStats = pool?.stats ?? {
        workers: 0, computed: 0, reused: 0, mainMs: 0, rasterMs: 0, averageMs: 0, bloomMs: 0,
        frameWaitMs: 0, encoderWaitMs: 0, encoderFinishMs: 0,
    }
    // The number of a frame in the movie gives its time, so a part has the times of the whole movie, to the last bit.
    const frames = (first: number, count: number) => {
        const timeOf = (index: number) => from + (first + index) / fps
        return gpu
            ? gpuFrameStream(compiled, gpu, source, size, count, timeOf, motionBlur, plan.shutter / fps, dither, stats, gpuQuality(plan.quality), plan.plain)
            : frameStream(compiled, pool!, pictures, timeOf, size, count, render.readAhead, motionBlur, plan.shutter / fps, dither, gpuQuality(plan.quality))
    }
    return {
        stats,
        workers: pool?.size ?? 0,
        ...(gpu && source ? { page: gpu.filmHash } : {}),
        async probe(first, count) {
            const next = frames(first, count), started = performance.now()
            for (let index = 0; index < count; index++) {
                options.signal?.throwIfAborted()
                await next(index)
            }
            return performance.now() - started
        },
        async encode(part, tracks) {
            const next = frames(part.first, part.count)
            // When the export loop took the last frame. From then, it waits for the encoder.
            let handed = 0
            let lastPixels: Uint8Array | undefined
            let lastWasRepeat = false
            const output = await renderRgbaVideo(async (info) => {
                const asked = performance.now()
                if (handed > 0) stats.encoderWaitMs += asked - handed
                const pixels = await next(info.index)
                lastWasRepeat = lastPixels !== undefined && pixels === lastPixels
                lastPixels = pixels
                handed = performance.now()
                stats.frameWaitMs += handed - asked
                return pixels
            }, {
                width: size.width, height: size.height, fps, duration: part.count * 1000 / fps, outputPath: part.outputPath,
                frameIsRepeat: () => lastWasRepeat,
                ...movieEncoder(plan, options),
                signal: options.signal,
                onProgress: part.onProgress,
                ...tracks,
            })
            stats.encoderFinishMs = performance.now() - handed
            return output
        },
        async close() {
            if (gpu) { stats.rasterMs = gpu.rasterMs; stats.bloomMs = gpu.bloomMs; stats.readbackMs = gpu.readbackMs }
            await pool?.close()
            await gpu?.close()
            await pictures.close()
        },
    }
}

/** What an MP4 carries beside its picture. A range render shifts the chapters and the captions to its own start. */
export function filmMovieTracks(compiled: CompiledFilm, plan: FilmMoviePlan, options: FilmRenderOptions): Pick<RgbaVideoOptions, 'audioPath' | 'audioOffset' | 'audioPeak' | 'title' | 'chapters' | 'captions'> {
    const { from, to, count, fps } = plan
    return {
        audioPath: options.audioPath,
        audioOffset: from > 0 ? from : undefined,
        audioPeak: options.audioPeak,
        title: compiled.title,
        chapters: options.chapters === false ? [] : shiftedChapters(compiled, from),
        captions: options.embedCaptions === false ? [] : shiftedCaptions(compiled, from, Math.min(to, from + count / fps)),
    }
}

/** What a meter says of the sound of a movie whose export did not ask for a limit. */
export async function filmMovieSound(movie: string, plan: FilmMoviePlan, options: FilmRenderOptions): Promise<MovieSound | undefined> {
    if (options.audioPath === undefined || options.audioPeak !== undefined) return undefined
    const { audioPath, audioOffset } = { audioPath: resolve(options.audioPath), audioOffset: plan.from > 0 ? plan.from : undefined }
    return measureSound(options.ffmpegPath ?? 'ffmpeg', movie, soundInput(audioPath, audioOffset, plan.count / plan.fps), AUDIO_PEAK, {}, options.signal)
}

export async function renderFilmVideo(
    film: FilmDefinition | CompiledFilm,
    outputPath: string,
    options: FilmVideoOptions = {},
): Promise<FilmVideoOutput> {
    const compiled = await resolveFilm(film, options, options)
    return renderChosenFilmMovie(compiled, await chooseFilmMovie(compiled, options), outputPath, options)
}

/** What the output of a movie says of the GPU that painted it. */
export const paintOf = (plan: FilmMoviePlan): Pick<FilmVideoOutput, 'gpuDevice' | 'gpuPrecision'> =>
    plan.backend === 'gpu' ? { gpuDevice: plan.gpuDevice, gpuPrecision: plan.float ? 'half-float' : 'byte' } : {}

/** Render a movie in this process, with the renderer that its choice opened. */
export async function renderChosenFilmMovie(compiled: CompiledFilm, chosen: ChosenFilmMovie, outputPath: string, options: FilmVideoOptions = {}): Promise<FilmVideoOutput> {
    const { plan } = chosen
    const movie = await openFilmMovie(compiled, plan, options, chosen)
    let output: RgbaVideoOutput
    try {
        output = await movie.encode({ first: 0, count: plan.count, outputPath, onProgress: options.onProgress },
            { duration: (plan.to - plan.from) * 1000, ...filmMovieTracks(compiled, plan, options) })
    } finally {
        await movie.close()
    }
    reportExportStats(movie.stats)
    const sound = output.sound ?? await filmMovieSound(output.outputPath, plan, options)
    return { ...output, ...(sound && { sound }), title: compiled.title, workers: movie.workers, motionBlur: plan.motionBlur, codec: plan.codec,
        backend: plan.backend, backendReason: plan.backendReason, ...paintOf(plan) }
}

/** Keep GPU readback and delivery overlapped without retaining a film's worth of raw frames. */
function gpuFrameStream(
    film: CompiledFilm, gpu: GpuRasterizer, source: boolean, size: { width: number; height: number },
    count: number, timeOf: (index: number) => number, subframes: number, shutterSpan: number, dither: boolean, stats: ExportStats, quality: GpuQuality, plain: boolean | undefined,
): (index: number) => Promise<Uint8Array> {
    const pending = new Map<number, Promise<Uint8Array>>()
    let before: Promise<{ job: RasterJob | null; pixels: Promise<Uint8Array> } | null> = Promise.resolve(null)
    const submit = (index: number): Promise<Uint8Array> => {
        const previous = before
        const rendered = (async () => {
            const started = performance.now()
            const times = Array.from({ length: subframes }, (_, sub) => timeOf(index) + sub / subframes * shutterSpan)
            const frames: Frame[] = []
            let job: RasterJob | null = null
            if (!source) {
                for (const [sub, time] of times.entries()) frames.push(await frameAt(film, time, partOf(sub, subframes, shutterSpan)))
                // A frame with a GPU picture has no raster job: the page knows if it shows the same.
                job = frames.some((frame) => frame.gpu) ? null : framesToJob(frames, size.width, backgroundBytes, size.height, dither)
            }
            const last = await previous.catch(() => null)
            if (job && last?.job && sameRasterJob(last.job, job)) {
                stats.mainMs += performance.now() - started
                stats.reused++
                return last
            }
            const pixels = gpu.run(source ? { ...size, times, dither, quality, plain, open: shutterSpan, pictures: film.drawsOnGpu } : { ...size, frames, dither, quality, plain, pictures: film.drawsOnGpu })
            stats.mainMs += performance.now() - started
            stats.computed++
            return { job, pixels }
        })()
        before = rendered
        return rendered.then(entry => entry.pixels)
    }
    return async index => {
        for (let ahead = index; ahead < Math.min(count, index + 4); ahead++) if (!pending.has(ahead)) {
            const pixels = submit(ahead)
            pixels.catch(() => {})
            pending.set(ahead, pixels)
        }
        const pixels = await pending.get(index)!
        pending.delete(index)
        return pixels
    }
}

/** Chapters for a render that starts at `from`. The chapter already running at that moment starts the video. */
function shiftedChapters(film: CompiledFilm, from: number): { title: string; time: number }[] {
    const sorted = [...film.chapters].sort((a, b) => a.time - b.time)
    const running = sorted.filter((chapter) => chapter.time <= from).pop()
    const later = sorted.filter((chapter) => chapter.time > from).map((chapter) => ({ title: chapter.title, time: chapter.time - from }))
    return running ? [{ title: running.title, time: 0 }, ...later] : later
}

// The package format differs between bundlers, so accept both shapes.
type GifencApi = Pick<typeof gifenc, 'GIFEncoder' | 'applyPalette' | 'quantize'>
const gifApi: GifencApi = typeof gifenc.GIFEncoder === 'function' ? gifenc : (gifenc as unknown as { default: GifencApi }).default

function changedRegion(previous: Uint8Array, current: Uint8Array, width: number, height: number): { x: number; y: number; width: number; height: number } | null {
    let minX = width, minY = height, maxX = -1, maxY = -1
    if (previous.byteOffset % 4 === 0 && current.byteOffset % 4 === 0) {
        const prev32 = new Uint32Array(previous.buffer, previous.byteOffset, width * height)
        const curr32 = new Uint32Array(current.buffer, current.byteOffset, width * height)
        for (let y = 0; y < height; y++) {
            const row = y * width
            for (let x = 0; x < width; x++) {
                if (prev32[row + x] !== curr32[row + x]) {
                    if (x < minX) minX = x
                    if (x > maxX) maxX = x
                    if (y < minY) minY = y
                    maxY = y
                }
            }
        }
        return maxX < 0 ? null : { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
    }
    for (let y = 0; y < height; y++) {
        const row = y * width * 4
        for (let x = 0; x < width; x++) {
            const o = row + x * 4
            if (previous[o] !== current[o] || previous[o + 1] !== current[o + 1] || previous[o + 2] !== current[o + 2] || previous[o + 3] !== current[o + 3]) {
                if (x < minX) minX = x
                if (x > maxX) maxX = x
                if (y < minY) minY = y
                maxY = y
            }
        }
    }
    return maxX < 0 ? null : { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
}

function cropRegion(pixels: Uint8Array, canvasWidth: number, region: { x: number; y: number; width: number; height: number }): Uint8Array {
    const out = new Uint8Array(region.width * region.height * 4)
    for (let y = 0; y < region.height; y++) {
        const start = ((region.y + y) * canvasWidth + region.x) * 4
        out.set(pixels.subarray(start, start + region.width * 4), y * region.width * 4)
    }
    return out
}

/**
 * Encode a film as an optimized GIF with one shared palette. Only the changed
 * rectangle of each frame is stored. FFmpeg is not needed.
 */
export async function renderFilmGif(film: FilmDefinition | CompiledFilm, outputPath: string, options: FilmRenderOptions & { loop?: boolean } = {}): Promise<FilmGifOutput> {
    const compiled = await resolveFilm(film, { ...options, fps: undefined }, options)
    const size = outputSize(compiled, options.width ?? Math.min(DEFAULT_GIF_WIDTH, compiled.width))
    const fps = Math.min(options.fps ?? DEFAULT_GIF_FPS, 50)
    const { from, to } = timeRange(compiled, options)
    const count = Math.max(1, Math.round((to - from) * fps))
    const delay = 1000 / fps
    const plan = planRender(size.width, size.height, 1, options)
    const pool = new RasterPool(plan.workers), pictures = new GpuPictures(undefined, false)
    try {
        // Build one palette from frames across the film, so colors do not flicker between frames.
        const sampleCount = Math.min(count, GIF_PALETTE_FRAMES)
        const samples = await Promise.all(Array.from({ length: sampleCount }, async (_, i) => {
            const index = Math.floor((i + 0.5) * count / sampleCount)
            return pool.run(framesToJob([await pictures.frame(await frameAt(compiled, from + index / fps), size.width)], size.width, backgroundBytes, size.height, false))
        }))
        const perFrame = Math.max(1, Math.floor(GIF_PALETTE_PIXELS / sampleCount))
        const combined = new Uint8Array(perFrame * sampleCount * 4)
        samples.forEach((pixels, i) => {
            const total = pixels.length / 4
            for (let k = 0; k < perFrame; k++) {
                const at = Math.floor((k + 0.5) * total / perFrame) * 4
                combined.set(pixels.subarray(at, at + 4), (i * perFrame + k) * 4)
            }
        })
        const palette = gifApi.quantize(combined, 256, { format: 'rgb565' })
        const gif = gifApi.GIFEncoder()
        // A palette of 256 colors cannot hold the grain of a dithered bloom, so a GIF gets the plain write.
        const next = frameStream(compiled, pool, pictures, (index) => from + index / fps, size, count, plan.readAhead, 1, 0, false)
        const repeat = options.loop === false ? -1 : 0
        let previous: Uint8Array | null = null
        let pending: { index: Uint8Array; region: { x: number; y: number; width: number; height: number }; delay: number } | null = null
        // Carry sub-centisecond rounding error across frames so non-dividing frame rates (like 30 fps) keep accurate playback speed.
        let delayError = 0
        const flush = (first: boolean) => {
            if (!pending) return
            const target = pending.delay + delayError
            const rounded = Math.max(20, Math.round(target / 10) * 10)
            delayError = target - rounded
            let remaining = rounded
            let includePalette = first
            do {
                const span = Math.min(MAX_GIF_DELAY, remaining)
                const start = gif.bytesView().length
                gif.writeFrame(pending.index, pending.region.width, pending.region.height, {
                    ...(includePalette ? { palette } : {}),
                    delay: Math.max(20, span), repeat, dispose: 1,
                })
                if (pending.region.x !== 0 || pending.region.y !== 0) {
                    // gifenc has no frame offset option, so patch the image descriptor.
                    const bytes = gif.bytesView()
                    const descriptor = start + 8
                    if (bytes[descriptor] !== 0x2c) throw new Error('The GIF encoder wrote an unexpected frame layout.')
                    bytes[descriptor + 1] = pending.region.x & 0xff
                    bytes[descriptor + 2] = (pending.region.x >> 8) & 0xff
                    bytes[descriptor + 3] = pending.region.y & 0xff
                    bytes[descriptor + 4] = (pending.region.y >> 8) & 0xff
                }
                includePalette = false
                remaining -= span
            } while (remaining > 0)
        }
        let wroteAny = false
        for (let i = 0; i < count; i++) {
            options.signal?.throwIfAborted()
            const pixels = await next(i)
            // A frame that is equal to the frame before arrives as the same buffer.
            const region: { x: number; y: number; width: number; height: number } | null = !previous
                ? { x: 0, y: 0, width: size.width, height: size.height }
                : previous === pixels ? null : changedRegion(previous, pixels, size.width, size.height)
            if (!region) {
                // Nothing changed, so the previous frame simply holds longer.
                if (pending) pending.delay += delay
            } else {
                flush(!wroteAny)
                if (pending) wroteAny = true
                const cropped = region.width === size.width && region.height === size.height ? pixels : cropRegion(pixels, size.width, region)
                pending = { index: gifApi.applyPalette(cropped, palette, 'rgb565'), region, delay }
                previous = pixels
            }
            await options.onProgress?.({ index: i, count, time: i * delay, duration: count * delay, progress: i / count, fps })
        }
        flush(!wroteAny)
        gif.finish()
        const path = resolve(outputPath)
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, gif.bytesView())
        return { width: size.width, height: size.height, frameCount: count, duration: count * delay, fps, bytes: (await stat(path)).size, outputPath: path, title: compiled.title }
    } finally {
        await pool.close()
        await pictures.close()
    }
}

/**
 * The bytes of a frame for a PNG. A frame has its alpha multiplied in, and a PNG has not. A bloom adds light without cover, and a PNG has no more light than
 * its cover: such a pixel keeps its alpha and its hue, as bright as it can be, and what a bloom adds where nothing is drawn is clear.
 */
function straight(pixels: Uint8Array): Uint8Array {
    let out: Uint8Array | null = null
    for (let i = 3; i < pixels.length; i += 4) {
        const a = pixels[i]!
        if (a === 0 || a === 255) continue
        out ??= Uint8Array.from(pixels)
        const most = Math.max(a, pixels[i - 3]!, pixels[i - 2]!, pixels[i - 1]!)
        for (let k = i - 3; k < i; k++) out[k] = Math.round(pixels[k]! * 255 / most)
    }
    return out ?? pixels
}

/** Render one moment to a PNG. */
export async function renderFilmFrame(
    film: FilmDefinition | CompiledFilm,
    time: number,
    outputPath: string,
    options: FilmRenderOptions & { pool?: RasterPool } = {},
): Promise<{ width: number; height: number; outputPath: string }> {
    const compiled = await resolveFilm(film, options, [time])
    const { width, height } = outputSize(compiled, options.width)
    const ownsPool = !options.pool
    const pool = options.pool ?? new RasterPool(1), pictures = new GpuPictures(undefined, options.dither !== false)
    try {
        const frame = await pictures.frame(await frameAt(compiled, time), width, gpuQuality(options.quality))
        // A still is for a look at the picture, so it has the dither unless the export turns it off.
        const pixels = await pool.run(framesToJob([frame], width, backgroundBytes, height, options.dither !== false))
        const path = resolve(outputPath)
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, encodePng({ width, height, data: straight(pixels), depth: 8, channels: 4 }))
        return { width, height, outputPath: path }
    } finally {
        if (ownsPool) await pool.close()
        await pictures.close()
    }
}

/** Render many moments as PNG files, for review strips and posters. */
export async function renderFilmFrames(film: FilmDefinition | CompiledFilm, times: readonly number[], outputPrefix: string, options: FilmRenderOptions = {}): Promise<string[]> {
    const compiled = await resolveFilm(film, options, times)
    const { width, height } = outputSize(compiled, options.width)
    const plan = planRender(width, height, 1, options)
    const pool = new RasterPool(plan.workers), pictures = new GpuPictures(undefined, options.dither !== false)
    try {
        await mkdir(dirname(resolve(outputPrefix)), { recursive: true })
        // Frames are sampled one at a time because the engine's clock is shared.
        const frames: Frame[] = []
        for (const time of times) frames.push(await pictures.frame(await frameAt(compiled, time), width, gpuQuality(options.quality)))
        return await Promise.all(frames.map(async (frame, index) => {
            const pixels = await pool.run(framesToJob([frame], width, backgroundBytes, height, options.dither !== false))
            const path = resolve(`${outputPrefix}${String(index).padStart(3, '0')}.png`)
            await writeFile(path, encodePng({ width, height, data: straight(pixels), depth: 8, channels: 4 }))
            return path
        }))
    } finally {
        await pool.close()
        await pictures.close()
    }
}

export interface FilmSheetOptions extends CompileOverrides {
    /** Width of one tile in pixels. Defaults to 480. */
    width?: number
    /** Tiles in a row. Defaults to 3 for up to nine tiles, and 4 for more. */
    columns?: number
    /** Set to false for tiles with no dither in their bloom. */
    dither?: boolean
    /** At `draft`, a GPU picture has the samples of a draft. */
    quality?: Quality
    workers?: number
    /** Approximate limit in bytes for frame buffers held at one time. */
    memoryBudget?: number
}

export interface FilmSheetOutput {
    width: number
    height: number
    columns: number
    rows: number
    /** The time of each tile, in reading order. */
    times: number[]
    outputPath: string
}

/** The time under a tile of a contact sheet, such as 1:02.50. */
export function sheetStamp(time: number): string {
    const hundredths = Math.round(time * 100)
    const minutes = Math.floor(hundredths / 6000)
    return `${minutes}:${((hundredths - minutes * 6000) / 100).toFixed(2).padStart(5, '0')}`
}

/**
 * Render many moments into one PNG: a grid of small frames, each with its time under it.
 * Use it to read a film that you cannot play. The frames are in reading order.
 */
export async function renderFilmSheet(film: FilmDefinition | CompiledFilm, times: readonly number[], outputPath: string, options: FilmSheetOptions = {}): Promise<FilmSheetOutput> {
    if (times.length === 0) throw new Error('A contact sheet needs at least one time.')
    const compiled = await resolveFilm(film, options, times)
    const tile = outputSize(compiled, options.width ?? 480)
    const requested = options.columns ?? (times.length <= 9 ? 3 : 4)
    if (!Number.isInteger(requested) || requested < 1) throw new Error(`A contact sheet needs a whole number of columns, at least 1, but received ${requested}.`)
    const columns = Math.min(times.length, requested)
    const rows = Math.ceil(times.length / columns)
    const gap = Math.max(4, Math.round(tile.width * 0.025))
    // The band under each tile holds its time.
    const band = Math.max(20, Math.round(tile.width * 0.075))
    const width = columns * tile.width + (columns + 1) * gap
    const height = rows * (tile.height + band) + (rows + 1) * gap
    const corner = (index: number) => ({ x: gap + (index % columns) * (tile.width + gap), y: gap + Math.floor(index / columns) * (tile.height + band + gap) })
    const plan = planRender(tile.width, tile.height, 1, options)
    const pool = new RasterPool(plan.workers), pictures = new GpuPictures(undefined, options.dither !== false)
    try {
        // Frames are sampled one at a time because the engine's clock is shared.
        const frames: Frame[] = []
        for (const time of times) frames.push(await pictures.frame(await frameAt(compiled, time), tile.width, gpuQuality(options.quality)))
        const tiles = await Promise.all(frames.map((frame) => pool.run(framesToJob([frame], tile.width, backgroundBytes, tile.height, options.dither !== false))))
        // A film with shots has the name of the shot beside the time, as much of it as there is room for.
        const room = Math.floor(tile.width / (band * 0.36)) - 10
        const stampOf = (time: number): string => {
            const name = compiled.shots?.find(({ start, end }) => start <= time && time < end)?.name ?? ''
            return `${sheetStamp(time)}${name && room > 3 ? `  ${name.length > room ? `${name.slice(0, room - 1).trimEnd()}…` : name}` : ''}`
        }
        // The times are a film frame of their own, so they use the film's look and its fonts.
        const labels = await defineFilm({ width, height, look: compiled.look, background: 'surface', bloom: 0 }, (stage) => {
            times.forEach((time, index) => {
                const at = corner(index)
                stage.add(text(stampOf(time), { font: 'mono', size: band * 0.6, color: 'dim' }).at(at.x + tile.width / 2 - width / 2, at.y + tile.height + band / 2 - height / 2))
            })
        }).compile({})
        const sheet = await pool.run(framesToJob([await frameAt(labels, 0)], width, backgroundBytes, height))
        tiles.forEach((pixels, index) => {
            const at = corner(index)
            for (let row = 0; row < tile.height; row++) {
                sheet.set(pixels.subarray(row * tile.width * 4, (row + 1) * tile.width * 4), ((at.y + row) * width + at.x) * 4)
            }
        })
        const path = resolve(outputPath)
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, encodePng({ width, height, data: straight(sheet), depth: 8, channels: 4 }))
        return { width, height, columns, rows, times: [...times], outputPath: path }
    } finally {
        await pool.close()
        await pictures.close()
    }
}

/** Write one moment as standalone SVG. Text is outlines, so no fonts are needed to view it. */
export async function renderFilmSvg(film: FilmDefinition | CompiledFilm, time: number, outputPath: string, options: FilmRenderOptions = {}): Promise<{ width: number; height: number; outputPath: string }> {
    const compiled = await resolveFilm(film, options, [time])
    const path = resolve(outputPath)
    await mkdir(dirname(path), { recursive: true })
    const scale = (options.width ?? compiled.width) / compiled.width, pictures = new GpuPictures()
    try {
        await writeFile(path, frameToSvg(await pictures.frame(await frameAt(compiled, time), compiled.width * scale), { scale }))
    } finally {
        await pictures.close()
    }
    return { width: Math.round(compiled.width * scale), height: Math.round(compiled.height * scale), outputPath: path }
}

/**
 * A good still for a thumbnail: the author's choice, or else the latest moment at
 * rest that shows most of what the fullest moment shows. Mid-animation frames
 * make poor posters, so only moments between animations qualify.
 */
export async function posterTime(film: CompiledFilm): Promise<number> {
    if (film.posterTime !== undefined) return Math.max(0, Math.min(film.duration, film.posterTime))
    const active = (t: number) => film.clips.some((clip) => clip.t0 < t && t < clip.t1)
    const nudge = 1e-3
    const candidates = new Set<number>()
    for (const clip of film.clips) {
        const t = clip.t1 + nudge
        if (t < film.duration && !active(t)) candidates.add(t)
    }
    if (candidates.size === 0) for (let i = 1; i <= 10; i++) candidates.add((film.duration * i) / 10 - nudge)
    const scored: { time: number; ink: number }[] = []
    for (const time of [...candidates].sort((a, b) => a - b)) {
        const frame = await frameAt(film, time)
        scored.push({ time, ink: frame.ops.length })
    }
    const fullest = Math.max(...scored.map((entry) => entry.ink))
    const rich = scored.filter((entry) => entry.ink >= fullest * 0.75)
    return rich[rich.length - 1]?.time ?? film.duration
}

/** Clip each cue to the selected interval and measure its times from the start of the clip. */
function shiftedCaptions(film: CompiledFilm, from: number, to: number) {
    return film.captions
        .map((cue) => ({ t0: Math.max(0, cue.t0 - from), t1: Math.min(cue.t1, to) - from, text: cue.text }))
        .filter(({ t0, t1 }) => Math.round(t1 * 1000) > Math.round(t0 * 1000))
}

/** Captions as WebVTT, for the full film or a clip in seconds. */
export function captionsToVtt(film: CompiledFilm, range?: Pick<FilmRenderOptions, 'from' | 'to'>): string {
    const stamp = (seconds: number) => {
        const totalMs = Math.max(0, Math.round(seconds * 1000))
        const hours = Math.floor(totalMs / 3_600_000)
        const minutes = Math.floor(totalMs / 60_000) % 60
        const secs = Math.floor(totalMs / 1_000) % 60
        const ms = totalMs % 1_000
        const mm = String(minutes).padStart(2, '0')
        const ss = String(secs).padStart(2, '0')
        const mmm = String(ms).padStart(3, '0')
        return hours > 0 ? `${String(hours).padStart(2, '0')}:${mm}:${ss}.${mmm}` : `${mm}:${ss}.${mmm}`
    }
    const clean = (value: string) => value.replace(/-->/g, '--&gt;').replace(/\r?\n\s*\r?\n/g, '\n')
    const { from, to } = timeRange(film, range ?? {})
    const cues = shiftedCaptions(film, from, to).map((cue) => `${stamp(cue.t0)} --> ${stamp(cue.t1)}\n${clean(cue.text)}`)
    return `WEBVTT\n\n${cues.join('\n\n')}\n`
}

export { fromComponent, type FromComponentOptions } from './objects/from-component'
