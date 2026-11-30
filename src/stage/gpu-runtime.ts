import { gpuLayer, paintFrame } from './display-canvas'
import { forgetGpu, gpuPainted, readGpuPicture, withRetries } from './gpu-paint'
import { GpuPictureError, type GpuQuality } from './gpu-picture'
import { paintCanvasBloom, type CanvasBloom } from './bloom-canvas'
import { gpuCosts, type GpuJobCost } from './gpu-cost'
import { createWebGLBloomPresenter, supportsWebGLBloom, WebGLSubframeAccumulator, type WebGLBloomPresenter } from './bloom-webgl'
import { parseColor } from './color'
import type { Frame, DrawOp, ImageOp } from './display'
import { sameFrame } from './gpu-same'
import { decodeGpuJob, PageTextures, type GpuFrameJob, type GpuPictureJob } from './gpu-wire'
import type { StageImage } from './node'
import { isSuspend, type CompiledFilm, type CompileOverrides } from './stage'
import type * as Engine from './browser'

const canvas = document.createElement('canvas')
let context: CanvasRenderingContext2D
const accumulated = document.createElement('canvas')
let average: CanvasRenderingContext2D
/** The picture is painted in half floats, and the dithered write at the end is the only one that rounds. */
let float = false
const bloomCanvas = document.createElement('canvas')
let bloomPresenter: WebGLBloomPresenter | null | undefined
let bloomBgKey: string | null | undefined
let bloomBgRgb: readonly number[] = [0, 0, 0]
let floatAccum: WebGLSubframeAccumulator | null = null
const images = new Map<string, ImageBitmap>()
let bloom: CanvasBloom | null = null
let film: CompiledFilm | undefined
let lastRenderedJob: { width: number; height: number; dither: boolean; frames: readonly Frame[] } | null = null

function sameJobFrames(job: GpuFrameJob): boolean {
    const prev = lastRenderedJob
    if (!prev || prev.width !== job.width || prev.height !== job.height || prev.dither !== job.dither) return false
    if (prev.frames.length !== job.frames.length) return false
    for (let i = 0; i < job.frames.length; i++) if (!sameFrame(prev.frames[i]!, job.frames[i]!)) return false
    return true
}

/** A 2D context, in half floats when the export asks for them and the browser has them. */
function context2d(target: HTMLCanvasElement, wanted: boolean): CanvasRenderingContext2D | null {
    const made = target.getContext('2d', { willReadFrequently: false, ...(wanted ? { colorType: 'float16' } : {}) } as CanvasRenderingContext2DSettings)
    if (made && wanted && (made.getContextAttributes() as { colorType?: string }).colorType !== 'float16') throw new Error('this browser has no canvas in half floats')
    return made
}

interface FilmSource { overrides: CompileOverrides; expected: Record<string, unknown> }

/** Say what comes next. The answer is there before the work starts, because a film can hold the page for a long time. */
async function say(step: string): Promise<void> {
    await fetch('./step', { method: 'POST', body: step })
}

async function prepareFilm(source: FilmSource): Promise<CompiledFilm> {
    const engineUrl = new URL('./engine/stage.js', location.href).href
    const filmUrl = new URL('./film.js', location.href).href
    await say('load the engine')
    const engine = await import(engineUrl) as typeof Engine
    engine.setAssetBase(new URL('./assets/', location.href).href)
    engine.readFontsWith(async (file) => {
        const response = await fetch(new URL(`./film-fonts/${file}`, location.href))
        if (!response.ok) throw new Error(`The film in Node has no font file ${file}`)
        return response.arrayBuffer()
    })
    await say('load the film')
    const module = await import(filmUrl)
    const definition = [module.default, module.default?.default, module.film].find(engine.isFilm)
    if (!definition) throw new Error('The GPU source module does not export a film')
    await say('compile the film')
    const compiled = await engine.compileFilm(definition, source.overrides)
    for (const [key, value] of Object.entries(source.expected)) {
        if (compiled[key as keyof CompiledFilm] !== value) throw new Error(`GPU film metadata differs from the CPU film: ${key}`)
    }
    // A frame can be the first one to use a font. One that the page cannot get stops here, so Node prepares the frames.
    await say('load the fonts of the film')
    await engine.loadOwnFonts()
    return compiled
}

async function sample(time: number, index: number, times: readonly number[], open = 0) {
    if (!film) throw new Error('No film was loaded in the GPU renderer')
    const of = times.length
    for (;;) {
        try { return film.frame(time, of > 1 ? { index, of, open: open / of } : null) } catch (error) {
            if (!isSuspend(error)) throw error
            await error.promise
        }
    }
}

/** The pictures of a list of marks that come from a file, with the ones in layers. */
function* filePictures(ops: readonly DrawOp[]): Generator<ImageOp> {
    for (const op of ops) {
        if (op.kind === 'layer') {
            yield* filePictures(op.ops)
            if (op.matte) yield* filePictures(op.matte.ops)
        } else if (op.kind === 'image' && op.image.gpu) {
            for (const layer of op.image.gpu.layers ?? []) yield* filePictures(layer.ops)
        } else if (op.kind === 'image' && !op.image.pixels && !op.image.light) yield op
    }
}

async function prepareImages(lists: readonly (readonly DrawOp[])[]): Promise<void> {
    for (const ops of lists) for (const op of filePictures(ops)) {
        const source = op.image.asset?.src ?? op.image.src
        if (images.has(source)) continue
        if (!/^data:image\/(png|jpeg|gif);base64,/.test(source)) throw new Error('GPU image assets must contain embedded image bytes')
        const response = await fetch(source)
        images.set(source, await createImageBitmap(await response.blob()))
    }
}

function lookup(image: StageImage): CanvasImageSource | null {
    return images.get(image.asset?.src ?? image.src) ?? null
}

/** Paint the samples of a frame, and their mean. */
function rasterize(frames: readonly Frame[], width: number, height: number, quality: GpuQuality, dither: boolean): { target: HTMLCanvasElement; targetCtx: CanvasRenderingContext2D | null } {
    let directSource: HTMLCanvasElement | null = null
    if (frames.length > 1) {
        if (!floatAccum && typeof WebGLSubframeAccumulator === 'function') floatAccum = new WebGLSubframeAccumulator(float)
        if (floatAccum?.begin(canvas)) {
            let ok = true
            for (let i = 0; i < frames.length; i++) {
                paintFrame(context, frames[i], width / frames[i].width, lookup, quality, dither)
                if (!floatAccum.add(canvas)) { ok = false; break }
            }
            if (ok) directSource = floatAccum.resolveCanvas()
        }
    }
    let target: HTMLCanvasElement
    let targetCtx: CanvasRenderingContext2D | null = null
    if (frames.length === 1) {
        paintFrame(context, frames[0], width / frames[0].width, lookup, quality, dither)
        target = canvas
        targetCtx = context
    } else if (directSource) {
        target = directSource
    } else {
        average.resetTransform()
        average.globalAlpha = 1
        average.globalCompositeOperation = 'source-over'
        average.clearRect(0, 0, width, height)
        for (let i = 0; i < frames.length; i++) {
            paintFrame(context, frames[i], width / frames[i].width, lookup, quality, dither)
            if (i === 0) {
                average.globalCompositeOperation = 'copy'
                average.drawImage(canvas, 0, 0)
            } else {
                average.globalCompositeOperation = 'destination-in'
                average.globalAlpha = i / (i + 1)
                average.fillRect(0, 0, width, height)
                average.globalCompositeOperation = 'lighter'
                average.globalAlpha = 1 / (i + 1)
                average.drawImage(canvas, 0, 0)
            }
        }
        average.globalAlpha = 1
        average.globalCompositeOperation = 'source-over'
        target = accumulated
        targetCtx = average
    }
    return { target, targetCtx }
}

async function paint(job: GpuFrameJob): Promise<{ repeat?: boolean; pixels: Promise<Uint8Array<ArrayBuffer>>; rasterMs: number; bloomMs: number; readbackStarted: number }> {
    const { width, height, frames, dither } = job
    if (!frames.length) throw new Error('A GPU frame needs at least one sample')
    if (sameJobFrames(job)) {
        const now = performance.now()
        return { repeat: true, pixels: Promise.resolve(new Uint8Array(0)), rasterMs: 0, bloomMs: 0, readbackStarted: now }
    }
    if (!supportsWebGLBloom(canvas)) throw new Error('The GPU rendering context was lost')
    if (canvas.width !== width || canvas.height !== height) {
        canvas.width = accumulated.width = width
        canvas.height = accumulated.height = height
        bloom = null
    }
    await prepareImages(frames.map(frame => frame.ops))
    const quality = job.quality ?? 'film'
    const started = performance.now()
    let { target, targetCtx } = frames.some(frame => frame.gpu) ? await withRetries(async () => {
        const made = rasterize(frames, width, height, quality, !job.plain)
        // Before anything uses the pixels, the GPU says that it did all of its work.
        await gpuPainted()
        return made
    }) : rasterize(frames, width, height, quality, !job.plain)
    const rasterMs = performance.now() - started
    const bloomStart = performance.now()
    const last = frames[frames.length - 1]
    let outputCanvas: HTMLCanvasElement = target
    if (float || (last.dark && last.bloom > 0)) {
        if (bloomBgKey !== last.background) {
            bloomBgKey = last.background
            bloomBgRgb = parseColor(last.background ?? '#000000')
        }
        if (bloomPresenter === undefined) bloomPresenter = createWebGLBloomPresenter(bloomCanvas, undefined, float)
        // In half floats, the frame of a light look and a frame with no bloom need the dithered write too.
        if (bloomPresenter && bloomPresenter.paint(target, last.dark ? last.bloom : 0, bloomBgRgb, dither)) {
            // Direct WebGL2 bloom skips the WebGL2-to-Canvas2D drawImage roundtrip before VideoFrame capture.
            outputCanvas = bloomCanvas
        } else if (float) {
            throw new Error('the frame is too large for a write in half floats')
        } else {
            if (!targetCtx) {
                average.resetTransform()
                average.globalAlpha = 1
                average.globalCompositeOperation = 'copy'
                average.drawImage(target, 0, 0)
                target = accumulated
                targetCtx = average
            }
            bloom = paintCanvasBloom(target, targetCtx, last.bloom, last.background, bloom, dither)
            outputCanvas = target
        }
    }
    const bloomMs = performance.now() - bloomStart
    // Raw RGBA goes through the same FFmpeg color conversion and quality settings as CPU export.
    const readbackStarted = performance.now()
    const snapshot = new VideoFrame(outputCanvas, { timestamp: 0 })
    const buffer = new Uint8Array(width * height * 4)
    const pixels = snapshot.copyTo(buffer, { format: 'RGBA', colorSpace: 'srgb' }).then(() => buffer).finally(() => snapshot.close())
    pixels.catch(() => {})
    lastRenderedJob = { width, height, dither, frames }
    // Keep only assets used by this frame. Generated pixel canvases use the painter's WeakMap.
    const used = new Set(frames.flatMap(frame => [...filePictures(frame.ops)].map(op => op.image.asset?.src ?? op.image.src)))
    for (const [source, bitmap] of images) if (!used.has(source)) { bitmap.close(); images.delete(source) }
    return { pixels, rasterMs, bloomMs, readbackStarted }
}

/** The bytes of one GPU picture, for a painter in Node. */
async function picture(job: GpuPictureJob): ReturnType<typeof paint> {
    await prepareImages((job.picture.layers ?? []).map(layer => layer.ops))
    const started = performance.now()
    // The frame before this picture is not the last answer any more.
    lastRenderedJob = null
    const pixels = readGpuPicture(job.picture, job.shot, { layer: layer => gpuLayer(layer, lookup, job.shot.quality) })
    pixels.catch(() => {})
    return { pixels, rasterMs: performance.now() - started, bloomMs: 0, readbackStarted: started }
}

async function run(): Promise<void> {
    const { source, float: wanted, pictures } = await (await fetch('./config')).json() as { source?: FilmSource; float?: boolean; pictures?: boolean }
    float = wanted === true
    if (!pictures) {
        const main = context2d(canvas, float), sums = context2d(accumulated, float)
        if (!main || !sums || !supportsWebGLBloom(canvas)) throw new Error('Hardware Canvas/WebGL bloom is unavailable')
        context = main
        average = sums
    }
    // Node can prepare display frames when the browser cannot load the film or its local assets.
    if (source) film = await prepareFilm(source).catch(() => undefined)
    await fetch('./ready', { method: 'POST', headers: { 'x-film-source': film ? 'ready' : 'frames' } })
    const transport = new AbortController()
    const { signal } = transport
    try {
        let next = fetch('./next', { signal })
        const pending: Promise<void>[] = []
        const textures = new PageTextures()
        for (;;) {
            const response = await next
            if (response.status === 204) { await Promise.all(pending); return }
            if (!response.ok) throw new Error(`GPU frame transport returned HTTP ${response.status}`)
            const id = response.headers.get('x-frame-id')!
            const bytes = await response.arrayBuffer(), arrived = performance.now()
            const decoded = decodeGpuJob(bytes, textures)
            const cost: GpuJobCost | null = decoded.timed ? { decode: performance.now() - arrived, build: 0, paint: 0, read: 0, pictures: gpuCosts.now = [] } : null
            if (decoded.fresh) {
                forgetGpu()
                for (const bitmap of images.values()) bitmap.close()
                images.clear()
                lastRenderedJob = null
            }
            next = fetch('./next', { signal })
            next.catch(() => {})
            // An error in a picture of the film stops its frame with a message, and not the page.
            let failed: string | undefined
            const { repeat, pixels, rasterMs, bloomMs, readbackStarted } = await ('picture' in decoded ? picture(decoded) : (async () => {
                const started = performance.now()
                const job: GpuFrameJob = 'times' in decoded ? { ...decoded, frames: await Promise.all(decoded.times.map((time, index) => sample(time, index, decoded.times, decoded.open))) } : decoded
                if (cost) cost.build = performance.now() - started
                return paint(job)
            })()).catch((error: unknown) => {
                if (!(error instanceof GpuPictureError)) throw error
                failed = error.message
                lastRenderedJob = null
                return { repeat: false, pixels: Promise.resolve(new TextEncoder().encode(failed)), rasterMs: 0, bloomMs: 0, readbackStarted: performance.now() }
            })
            gpuCosts.now = null
            // Keep pixel readback pipelined, but serialize HTTP delivery so full frames
            // never overtake each other and corrupt a subsequent x-frame-repeat snapshot.
            const prior = pending[pending.length - 1]
            const sent = pixels.catch((error: unknown) => {
                if (!(error instanceof GpuPictureError)) throw error
                return new TextEncoder().encode(failed = error.message)
            }).then(async buffer => {
                if (prior) await prior
                const headers: Record<string, string> = {
                    'x-raster-ms': String(rasterMs),
                    'x-bloom-ms': String(bloomMs),
                    'x-readback-ms': String(repeat ? 0 : performance.now() - readbackStarted),
                }
                if (repeat) headers['x-frame-repeat'] = '1'
                if (failed !== undefined) headers['x-picture-error'] = '1'
                if (cost) await fetch(`./cost/${id}`, { method: 'POST', signal, body: JSON.stringify({ ...cost, paint: rasterMs + bloomMs, read: repeat || 'picture' in decoded ? 0 : performance.now() - readbackStarted }) })
                const result = await fetch(`./result/${id}`, { method: 'POST', body: buffer, signal, headers })
                if (!result.ok) throw new Error(`GPU frame delivery returned HTTP ${result.status}`)
            })
            sent.catch(error => transport.abort(error))
            pending.push(sent)
            if (pending.length >= 4) await pending.shift()
        }
    } catch (error) {
        throw signal.aborted ? signal.reason : error
    } finally {
        transport.abort()
    }
}

void run().catch(async error => {
    await fetch('./error', { method: 'POST', body: String(error?.message ?? error).slice(0, 2048) }).catch(() => {})
})
