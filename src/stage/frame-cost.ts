/** Draw some frames of a movie as its export does, and say where the time went. */
import { performance } from 'node:perf_hooks'
import type { DrawOp, Frame } from './display'
import { planRender, type ChosenFilmMovie, type FilmMoviePlan, type FilmRenderOptions } from './export'
import { backgroundBytes, gpuQuality, partOf, type Part } from './export-frame'
import type { GpuPictureCost } from './gpu-cost'
import type { GpuPicture } from './gpu-picture'
import { GpuPictures } from './gpu-pictures'
import type { GpuAskedCost, GpuRasterizer } from './gpu-raster'
import { RasterPool, framesToJob, sameRasterJob, type RasterJob } from './raster'
import { isSuspend, type CompiledFilm } from './stage'
import { hasThreadClock, threadMs } from './thread-clock'
import type { Spent } from './track'

/**
 * Where the time of one frame went, in milliseconds. The first four are the time that the main thread had a core, where
 * Node says it. Other programs that want the cores do not change it.
 */
export interface FrameTimes {
    /** The time of the film in seconds. */
    time: number
    /** The film makes the frame. */
    js: number
    /** The main thread packs the work for the page, makes the job of the raster threads, and takes what comes back. */
    pack: number
    marks: number
    rest: number
    /** The main thread was at work, and also when it had to wait for a core. */
    busy: number
    /** The page: it reads the job, builds a frame that it compiled itself, hands the work to the GPU, and paints the marks. */
    decode: number
    build: number
    submit: number
    paint: number
    /** The copy of the pixels out of the GPU. */
    read: number
    /** Programs of the GPU that were compiled for it. */
    compile: number
    gpu: number
    /** The raster threads, added over them: the marks, the mean of motion blur, and the bloom. */
    raster: number
    /** Bytes that went to the page. */
    bytes: number
    pictures: GpuPictureCost[]
    spent: readonly Spent[]
    /** Empty where the page builds the film itself. */
    frames: readonly Frame[]
    /** The keys of the pictures that a frame before it drew, and that it shows as they are. A render draws them one time. */
    resting: readonly string[]
    /** It shows what the frame before it shows, so a render takes the pixels of that one. */
    same: boolean
    pixels: Uint8Array
}

/** The GPU pictures of a frame, in the order in which they are drawn. */
export function gpuPicturesOf(ops: readonly DrawOp[]): GpuPicture[] {
    return ops.flatMap((op) => (op.kind === 'layer' ? [...gpuPicturesOf(op.ops), ...(op.matte ? gpuPicturesOf(op.matte.ops) : [])] : op.kind === 'image' && op.image.gpu ? [op.image.gpu] : []))
}

export class FrameCosts {
    private page: GpuRasterizer | undefined
    private costs: GpuAskedCost[] = []
    /** The pictures of the frames that are in work. */
    private drawing: GpuPictures | undefined

    private constructor(private readonly film: CompiledFilm, readonly chosen: ChosenFilmMovie, private readonly pool: RasterPool | null, private readonly pictures: GpuPictures, /** The raster threads of a render. */ readonly threads: number, private readonly signal?: AbortSignal) {}

    static open(film: CompiledFilm, chosen: ChosenFilmMovie, options: Pick<FilmRenderOptions, 'workers' | 'memoryBudget' | 'signal'> = {}): FrameCosts {
        const { plan, gpu } = chosen, { workers } = planRender(plan.width, plan.height, plan.motionBlur, options)
        // The time of each job counts, and not the time of all of them, so one thread is enough.
        return new FrameCosts(film, chosen, gpu ? null : new RasterPool(1), new GpuPictures(undefined, !plan.plain), workers, options.signal)
    }

    private get plan(): FilmMoviePlan {
        return this.chosen.plan
    }

    /** The device that draws, once there is one. */
    get device(): string | undefined {
        return this.page?.device
    }

    /** The processor draws in place of a GPU. */
    get software(): boolean {
        return this.page?.software ?? false
    }

    /** Open the page that draws, so that its start is no part of a frame. */
    async start(): Promise<void> {
        this.page = this.chosen.gpu ?? await this.pictures.page()
        if (this.page) this.page.onCost = (cost) => { this.costs.push(cost) }
    }

    /**
     * Draw frames that follow each other, from the one with this number in the movie. They wait for each other as in a
     * render, so that the GPU has its full speed. `change` gives other pictures than the film has, for a trial. It does not
     * wait for a frame when the signal says to stop.
     */
    async draw(first: number, count: number, change?: (picture: GpuPicture) => GpuPicture): Promise<FrameTimes[]> {
        const { signal } = this
        signal?.throwIfAborted()
        const drawn = this.drawn(first, count, change)
        drawn.catch(() => {})
        let stop = () => {}
        const stopped = new Promise<never>((_, reject) => { signal?.addEventListener('abort', stop = () => reject(signal.reason as Error), { once: true }) })
        try {
            return await Promise.race([drawn, stopped])
        } finally {
            signal?.removeEventListener('abort', stop)
        }
    }

    /** The frame with this number in the movie, made here, and what its JavaScript takes. */
    async frame(index: number): Promise<{ frame: Frame; spent: readonly Spent[] }> {
        return this.made(this.plan.from + index / this.plan.fps, null)
    }

    private async drawn(first: number, count: number, change?: (picture: GpuPicture) => GpuPicture): Promise<FrameTimes[]> {
        const { plan, pool } = this, { width, height, motionBlur: of, dither, plain } = plan, quality = gpuQuality(plan.quality), span = plan.shutter / plan.fps
        const gpu = this.chosen.gpu, fromPage = gpu !== undefined && this.chosen.source && !change
        const all = Array.from({ length: count }, (_, k) => ({ time: plan.from + (first + k) / plan.fps, js: 0, spent: [] as Spent[], frames: [] as Frame[] }))
        this.costs = []
        const busy = performance.eventLoopUtilization(), had = threadMs()
        for (const one of all) for (let sub = 0; sub < of && !fromPage; sub++) {
            const made = await this.made(one.time + sub / of * span, partOf(sub, of, span))
            one.js += made.ms
            one.spent.push(...made.spent)
            one.frames.push(change ? changed(made.frame, change) : made.frame)
        }
        /** Which frame a job of the page is for. */
        const owner = new Map<GpuPicture, number>()
        all.forEach(({ frames }, k) => { for (const frame of frames) for (const picture of gpuPicturesOf(frame.ops)) owner.set(picture, k) })
        const drawn: { pixels: Uint8Array; same: boolean; marks: number; raster: number }[] = []
        if (gpu) {
            const pictures = this.film.drawsOnGpu, made = await Promise.all(all.map(({ time, frames }) => gpu.run(fromPage
                ? { width, height, dither, quality, plain, open: span, pictures, times: Array.from({ length: of }, (_, sub) => time + sub / of * span) }
                : { width, height, dither, quality, plain, pictures, frames })))
            made.forEach((pixels, k) => drawn.push({ pixels, same: k > 0 && pixels === made[k - 1], marks: 0, raster: 0 }))
        } else {
            // A picture that was drawn before must be drawn again, so what is drawn is kept for these frames only.
            const pictures = this.drawing = new GpuPictures(undefined, !plain), shown = await Promise.all(all.map(({ frames }) => pictures.frames(frames, width, quality))).finally(() => pictures.close())
            let before: RasterJob | null = null
            for (const [k, frames] of shown.entries()) {
                const started = threadMs(), job: RasterJob = framesToJob(frames, width, backgroundBytes, height, dither)
                const same = before !== null && sameRasterJob(before, job), marks = threadMs() - started
                const spent = () => pool!.stats.rasterMs + pool!.stats.averageMs + pool!.stats.bloomMs, raster = spent()
                const pixels = same ? drawn[k - 1]!.pixels : await pool!.run(job)
                drawn.push({ pixels, same, marks, raster: spent() - raster })
                before = job
            }
        }
        const { costs } = this, active = performance.eventLoopUtilization(busy).active, main = hasThreadClock ? threadMs() - had : active
        const known = all.reduce((sum, { js }) => sum + js, 0) + costs.reduce((sum, { pack }) => sum + pack, 0) + drawn.reduce((sum, { marks }) => sum + marks, 0)
        /** The jobs of each frame. What comes back from the page is for them. */
        const jobs = all.map((_, k) => costs.filter((cost, index) => (cost.picture ? owner.get(cost.picture) === k : index === k))), weights = jobs.map((list) => list.length + 0.05), rest = Math.max(0, main - known) / weights.reduce((sum, weight) => sum + weight, 0)
        const asked = new Set(costs.map((cost) => cost.picture)), done = new Set<string>()
        return all.map(({ time, js, spent, frames }, k) => {
            const own = jobs[k]!, pictures = own.flatMap((cost) => cost.pictures)
            const sum = (of: (cost: GpuAskedCost) => number) => own.reduce((total, cost) => total + of(cost), 0), over = (of: (cost: GpuPictureCost) => number) => pictures.reduce((total, cost) => total + of(cost), 0)
            const pack = sum((cost) => cost.pack), marks = drawn[k]!.marks, back = rest * weights[k]!, shown = frames.flatMap((frame) => gpuPicturesOf(frame.ops))
            // The painters of Node keep a picture that they drew. The page of the GPU backend draws it again.
            const resting = gpu ? [] : [...new Set(shown.filter((picture) => !asked.has(picture) && done.has(picture.key)).map(({ key }) => key))]
            for (const picture of shown) if (asked.has(picture)) done.add(picture.key)
            return {
                time, js, pack, marks, rest: back, busy: active * (js + pack + marks + back) / Math.max(1e-6, main), decode: sum((cost) => cost.decode), build: sum((cost) => cost.build), submit: over((one) => one.submit),
                paint: gpu ? sum((cost) => cost.paint) : 0, read: gpu ? sum((cost) => cost.read) : over((one) => one.read), compile: over((one) => one.compile), gpu: over((one) => one.gpu),
                raster: drawn[k]!.raster, bytes: sum((cost) => cost.bytes), pictures, spent, frames, resting, same: drawn[k]!.same, pixels: drawn[k]!.pixels,
            }
        })
    }

    /** A frame of the film, and what its JavaScript took. The time to wait for an asset is no part of it. */
    private async made(time: number, part: Part): Promise<{ frame: Frame; spent: readonly Spent[]; ms: number }> {
        const { film } = this
        for (;;) {
            const started = performance.now(), had = threadMs()
            try {
                // A film of an older engine does not say what it spends the time on.
                const made = typeof film.costOf === 'function' ? film.costOf(time, part) : { frame: film.frame(time, part), spent: [] }
                const ms = threadMs() - had, share = Math.min(1, ms / Math.max(1e-6, performance.now() - started))
                return { frame: made.frame, spent: made.spent.map((one) => ({ ...one, ms: one.ms * share })), ms }
            } catch (error) {
                if (!isSuspend(error)) throw error
                await error.promise
            }
        }
    }

    async close(): Promise<void> {
        if (this.page) this.page.onCost = undefined
        // A frame that was stopped in the middle still uses the page, and a page that is in use does not close.
        await this.drawing?.close()
        await this.pool?.close()
        await this.chosen.pool?.close()
        await this.chosen.gpu?.close()
        await this.pictures.close()
    }
}

/** A frame with other GPU pictures. */
function changed(frame: Frame, change: (picture: GpuPicture) => GpuPicture): Frame {
    const list = (ops: readonly DrawOp[]): DrawOp[] => ops.map((op) => (op.kind === 'layer' ? { ...op, ops: list(op.ops), matte: op.matte && { ...op.matte, ops: list(op.matte.ops) } }
        : op.kind === 'image' && op.image.gpu ? { ...op, image: { ...op.image, gpu: change(op.image.gpu) } } : op))
    return frame.gpu ? { ...frame, ops: list(frame.ops) } : frame
}
