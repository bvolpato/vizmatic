/**
 * A movie in parts: `vizmatic film --jobs <n>`.
 *
 * One process compiles each frame of a film on its main thread, so a film with heavy frames uses one core. Here the
 * parent chooses what the movie is made with, cuts it into parts at whole frames, and gives the parts to workers. A
 * worker is this command line again: it loads the film one time, and renders part after part. Each part is a closed MP4
 * of its own, and the parent joins them without encoding them again.
 *
 * Each worker compiles the film itself, so all of them must have one film: a worker whose film draws something else than
 * the film of the parent stops the run. The parts depend on the film and on the options only, and not on the number of
 * workers or on their speed. So a movie has the same bytes with two workers and with eight.
 */
import { execFileSync, fork, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises'
import { availableParallelism, freemem, loadavg, totalmem } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { loadFilmDefinition, type FilmLoader } from './film-cli'
import { addReads, libraryFolders, noReads, sentReads, watchReads, type FilmReads, type ReadWatch, type SentReads } from './film-inputs'
import { chooseFilmMovie, filmMovieTracks, openFilmMovie, paintOf, planRender, renderChosenFilmMovie, type ChosenFilmMovie, type FilmMoviePlan, type FilmRenderOptions, type FilmVideoOutput, type OpenFilmMovie } from './stage/export'
import { GpuUnavailableError } from './stage/gpu-raster'
import { sampleGpuFrames } from './stage/gpu-selection'
import { rememberGpuSource } from './stage/gpu-source'
import { encodeGpuJob } from './stage/gpu-wire'
import type { LookName } from './stage/look'
import type { CompiledFilm } from './stage/stage'
import { RasterPool, defaultPoolSize } from './stage/raster'
import { HARDWARE_H264_ENCODERS, joinVideoParts, type HardwareH264Encoder } from './video'

/** How a worker compiles the film: plain data, as the command line gave it. */
export interface FilmCompileOptions {
    look?: LookName
    fps?: number
    background?: string | null
}

export interface FilmPart {
    /** The number of the part in the movie. */
    index: number
    /** The first frame, and how many. */
    first: number
    count: number
}

/** Encoder threads of one part. The bytes of a movie depend on this number, so it is the same for any number of jobs. */
const PART_THREADS = 3
/**
 * A movie has about this many parts, of half a second to this many frames. Short parts balance the workers, and each one
 * costs a key frame. An encoder that makes the whole movie has a key frame after as many frames as the longest part has.
 */
const PART_COUNT = 32
const PART_FRAMES = 250

/** The parts of a movie. All but the last have one length. */
export function filmParts(count: number, fps: number): FilmPart[] {
    const length = Math.min(PART_FRAMES, Math.max(Math.ceil(fps / 2), Math.ceil(count / PART_COUNT)))
    const parts: FilmPart[] = []
    for (let first = 0; first < count; first += length) parts.push({ index: parts.length, first, count: Math.min(length, count - first) })
    // A last part of a few frames costs a start of the encoder and a key frame for nothing.
    const last = parts[parts.length - 1]!
    if (parts.length > 1 && last.count < length / 3) {
        parts.pop()
        parts[parts.length - 1]!.count += last.count
    }
    return parts
}

/** The memory that a program can take before the machine must swap, in bytes. */
function freeMemory(): number {
    const limit = process.constrainedMemory?.() ?? 0
    const total = limit > 0 ? Math.min(totalmem(), limit) : totalmem()
    if (process.platform === 'darwin') {
        // macOS keeps most of its memory in caches that it gives back, and Node counts them as used.
        try {
            const said = execFileSync('vm_stat', { encoding: 'utf8', timeout: 5000 })
            const page = Number(/page size of (\d+) bytes/.exec(said)?.[1])
            const pages = ['free', 'inactive', 'speculative', 'purgeable'].map((name) => Number(new RegExp(`Pages ${name}:\\s+(\\d+)`).exec(said)?.[1] ?? 0)).reduce((sum, one) => sum + one, 0)
            if (page > 0 && pages > 0) return Math.min(total, page * pages)
        } catch {
            return total / 2
        }
    }
    return Math.min(total, freemem())
}

/** About what one worker takes, in bytes: Node with the film, its raster threads or its browser, and the encoder. */
export function jobMemory(plan: Pick<FilmMoviePlan, 'width' | 'height' | 'backend' | 'float' | 'motionBlur'>): number {
    const pixels = plan.width * plan.height
    // Measured on an M5 Max at 1080p and at 4K, with a film of solids. The encoder alone takes 2 GB at 4K. A browser
    // that paints in half floats holds several pictures of 8 bytes a pixel, and the meshes of the film.
    const perPixel = plan.backend === 'gpu' ? (plan.float ? 560 : 360) : 320 + 16 * Math.min(8, plan.motionBlur - 1)
    return (plan.backend === 'gpu' ? 1.3 : 1.2) * 1024 ** 3 + pixels * perPixel
}

export interface Machine {
    cores: number
    /** Bytes of the machine, and bytes that are free. */
    memory: number
    free: number
    /** Threads of other programs that want a core. */
    load: number
}

export const thisMachine = (): Machine => ({ cores: availableParallelism(), memory: totalmem(), free: freeMemory(), load: loadavg()[0]! })

/** The most workers for `--jobs auto`. A worker has work for about three cores, and all of them leave half of the memory to the rest of the machine. */
export function mostJobs(plan: Pick<FilmMoviePlan, 'width' | 'height' | 'backend' | 'float' | 'motionBlur'>, parts: number, machine: Machine): number {
    const cores = Math.floor(machine.cores / 3)
    const memory = Math.floor(Math.min(machine.memory * 0.5, machine.free * 0.7) / jobMemory(plan))
    return Math.max(1, Math.min(8, cores, memory, Math.floor(parts / 2)))
}

/** Milliseconds of one frame: on the main thread or the page that builds it, and on the raster threads, added over them. */
export interface FrameCost {
    main: number
    raster: number
}

/** Milliseconds that the encoder takes for a frame of 1080p, when it has the machine for itself. */
const ENCODE_MS = { draft: 2, standard: 4, high: 9, master: 12 }
/** More processes are not worth it for less: a share of the time of one process, milliseconds, and milliseconds of its main thread. */
const LEAST_SHARE = 0.3, LEAST_GAIN = 20_000, LEAST_MAIN = 20_000

/**
 * The workers that make a movie soonest, or 1 when more would save little. `start` is the milliseconds that a process
 * takes to load and compile the film. A worker shares the cores with the other work of the machine, as every thread does.
 */
export function bestJobs(plan: Pick<FilmMoviePlan, 'width' | 'height' | 'count' | 'quality'>, costs: readonly FrameCost[], threads: number, start: number, most: number, machine: Machine): number {
    const encode = ENCODE_MS[plan.quality] * plan.width * plan.height / (1920 * 1080)
    /** The milliseconds of a frame, with a number of processes that share the raster threads. */
    const frame = (jobs: number): number => costs.reduce((sum, { main, raster }) => {
        const own = Math.max(main, raster * jobs / threads, jobs === 1 ? encode : 2 * encode)
        // The threads that are at work, and the part of a core that each one gets.
        const busy = jobs * (main + raster + 4 * encode) / own
        return sum + own / jobs / Math.min(1, machine.cores / (machine.load + busy))
    }, 0) / Math.max(1, costs.length)
    const main = costs.reduce((sum, cost) => sum + cost.main, 0) / Math.max(1, costs.length)
    if (main * plan.count < LEAST_MAIN) return 1
    const one = frame(1) * plan.count
    let best = 1, soonest = one
    for (let jobs = 2; jobs <= most; jobs++) {
        const time = (start + 1000 + COMPARED.length * main) / Math.min(1, machine.cores / (machine.load + jobs)) + frame(jobs) * plan.count
        if (time < soonest) [best, soonest] = [jobs, time]
    }
    return one - soonest >= LEAST_GAIN && soonest <= one * (1 - LEAST_SHARE) ? best : 1
}

/** Frames of the movie that `--jobs auto` paints, to know what limits one process. */
const SAMPLES = 12

async function frameCosts(compiled: CompiledFilm, chosen: ChosenFilmMovie, options: FilmJobsOptions): Promise<{ costs: FrameCost[]; threads: number }> {
    const { plan } = chosen
    // The render of one process takes the threads that are open then.
    if (!chosen.gpu) chosen.pool ??= new RasterPool(planRender(plan.width, plan.height, plan.motionBlur, options).workers)
    const movie = await openFilmMovie(compiled, plan, options, chosen)
    const costs: FrameCost[] = [], { stats } = movie
    for (let index = 0; index < SAMPLES; index++) {
        const main = stats.mainMs, raster = stats.rasterMs + stats.averageMs + stats.bloomMs
        const wall = await movie.probe(Math.floor((index + 0.5) * plan.count / SAMPLES), 1)
        costs.push(chosen.gpu ? { main: wall, raster: 0 } : { main: stats.mainMs - main, raster: stats.rasterMs + stats.averageMs + stats.bloomMs - raster })
    }
    // The first frame waits for the threads to start.
    return { costs: costs.slice(1), threads: Math.max(1, movie.workers) }
}

/** Moments of a film, as shares of its length, whose draw lists say if two processes have one film. */
const COMPARED = [0.11, 0.5, 0.89]

const sha256 = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex')

/** One name for the marks and the pictures of a frame. */
async function drawList(compiled: CompiledFilm, seconds: number, signal?: AbortSignal): Promise<string> {
    const frames = await sampleGpuFrames(compiled, [seconds], signal)
    return sha256(encodeGpuJob({ frames, width: compiled.width, height: compiled.height, dither: false }))
}

/** What a film is: one name for what does not change in time, and one for each compared draw list. */
async function filmMarks(compiled: CompiledFilm, signal?: AbortSignal): Promise<string[]> {
    const { width, height, fps, duration, title, chapters, captions, background, bloom } = compiled
    const marks = [sha256(JSON.stringify([width, height, fps, duration, title, chapters, captions, background, bloom, compiled.look.name]))]
    for (const share of COMPARED) marks.push(await drawList(compiled, compiled.duration * share, signal))
    return marks
}

const CAUSES = 'The likely causes are a file of the film that changed during the render, a random number with no seed, the clock, and a variable of the environment.'
const OTHER_FILM = `A process of the render compiled another film than the command did, so its parts do not fit. ${CAUSES} Run the command again. A film with random numbers takes them from seededRandom(seed). Without --jobs, one process makes the movie.`
const changedFrame = (seconds: number) => `A frame of the film, at ${seconds.toFixed(2)} s, is not what it was at the start of the render. ${CAUSES} Run the command again. Without --jobs, or with --jobs 1, one process makes the movie.`
const otherFrame = (seconds: number) => `Two parts of the movie do not fit: the frame at ${seconds.toFixed(2)} s is not the same in the part before it and in its own part. ${CAUSES} Run the command again. Without --jobs, or with --jobs 1, one process makes the movie.`
const dependentFrame = (seconds: number) => `This film cannot render in parts: the picture of its frame at ${seconds.toFixed(2)} s depends on the frames that were drawn before it, and a part does not draw the frames before it. Render the film in one process: leave out --jobs, or pass --jobs 1.`

export interface JobsProgress {
    /** Frames that are done, of the frames of the movie. */
    done: number
    count: number
    /** The part of the work that is done, from 0 to 1, by the cost of the frames. */
    share: number
    /** The workers that are there now. */
    jobs: number
    partsDone: number
    parts: number
}

export interface FilmJobsOptions extends FilmRenderOptions {
    jobs: number | 'auto'
    /** The film file, which each worker loads. */
    file: string
    compile: FilmCompileOptions
    /** Milliseconds that this process took to load and compile the film. */
    compileMs: number
    /** What the film reads, for a build that keeps it. What a frame reads in a worker is added. */
    reads?: FilmReads
    onJobs?: (progress: JobsProgress) => void
}

export interface FilmJobsOutput extends FilmVideoOutput {
    jobs: number
    parts: number
}

type ToWorker =
    | { kind: 'start'; file: string; compile: FilmCompileOptions; plan: FilmMoviePlan; workers: number; ffmpegPath?: string; watch: boolean }
    | { kind: 'probe'; id: number; first: number; count: number }
    | { kind: 'part'; id: number; first: number; count: number; path: string }
    /** Does the frame at a time depend on the frames before it? */
    | { kind: 'question'; file: string; compile: FilmCompileOptions; seconds: number; before: number[] }

type FromWorker =
    | { kind: 'ready'; marks: string[]; page?: string }
    | { kind: 'probed'; id: number; ms: number }
    | { kind: 'frames'; id: number; done: number }
    /** The first frame of a part. */
    | { kind: 'begun'; id: number; first: string }
    /** The first frame of the next part, drawn after this one. `changed` is the moment of a compared frame that is not what it was, in seconds. */
    | { kind: 'made'; id: number; after?: string; changed?: number; reads?: SentReads }
    | { kind: 'answer'; depends: boolean }
    /** `again`: another try can go well. `leaves`: the worker ends, because its browser is of no use. */
    | { kind: 'failed'; message: string; again: boolean; leaves: boolean }

const partName = (part: FilmPart): string => `${String(part.index).padStart(4, '0')}.mp4`

const isHardware = (value: unknown): value is HardwareH264Encoder => HARDWARE_H264_ENCODERS.includes(value as HardwareH264Encoder)

const partsName = (outputPath: string): string => `.${basename(outputPath)}.parts-`

/** The folder of the parts of this run. */
async function partsFolder(outputPath: string): Promise<string> {
    await mkdir(dirname(outputPath), { recursive: true })
    return mkdtemp(join(dirname(outputPath), `${partsName(outputPath)}${process.pid}-`))
}

/** Remove the parts that a killed run of a movie left. The next run of the movie does it, in one process or in some. */
export async function removeDeadParts(outputPath: string): Promise<void> {
    const directory = dirname(resolve(outputPath)), name = partsName(outputPath)
    for (const entry of await readdir(directory).catch(() => [])) {
        const owner = entry.startsWith(name) ? Number(/^(\d+)-/.exec(entry.slice(name.length))?.[1]) : NaN
        if (owner > 0 && owner !== process.pid && !isAlive(owner)) await rm(join(directory, entry), { recursive: true, force: true })
    }
}

function isAlive(pid: number): boolean {
    try {
        return process.kill(pid, 0)
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'EPERM'
    }
}

/** Render a movie in parts, in some processes at a time. */
export async function renderFilmJobs(compiled: CompiledFilm, outputPath: string, options: FilmJobsOptions): Promise<FilmJobsOutput> {
    const path = resolve(outputPath)
    const chosen = await chooseFilmMovie(compiled, options)
    const { plan } = chosen
    const parts = filmParts(plan.count, plan.fps)
    let jobs = Math.min(parts.length, options.jobs === 'auto' ? mostJobs(plan, parts.length, thisMachine()) : options.jobs)
    let open = true
    const close = async () => {
        open = false
        await chosen.pool?.close()
        await chosen.gpu?.close()
    }
    try {
        if (options.jobs === 'auto' && jobs > 1) {
            const { costs, threads } = await frameCosts(compiled, chosen, options)
            jobs = bestJobs(plan, costs, threads, options.compileMs, jobs, thisMachine())
            if (jobs === 1) plan.backendReason += '; one process, because more would save little time'
        }
        if (jobs === 1) {
            // One worker is slower than this process, which needs no parts.
            open = false
            return { ...await renderChosenFilmMovie(compiled, chosen, path, options), jobs: 1, parts: 1 }
        }
        await close()
        const folder = await partsFolder(path)
        try {
            await makeParts(compiled, plan, parts, folder, jobs, options)
            const joined = await joinVideoParts({
                parts: parts.map((part) => ({ path: join(folder, partName(part)), frames: part.count })), fps: plan.fps, outputPath: path,
                ...filmMovieTracks(compiled, plan, options), ffmpegPath: options.ffmpegPath, signal: options.signal,
            })
            return {
                width: plan.width, height: plan.height, frameCount: joined.frameCount, duration: joined.duration, fps: plan.fps, bytes: joined.bytes,
                outputPath: joined.outputPath, audioIncluded: joined.audioIncluded, h264Encoder: isHardware(plan.encoder) ? plan.encoder : 'libx264',
                title: compiled.title, workers: jobWorkers(options.workers, jobs) * jobs, motionBlur: plan.motionBlur, codec: 'h264',
                backend: plan.backend, backendReason: plan.backendReason, ...paintOf(plan), jobs, parts: parts.length,
            }
        } finally {
            await rm(folder, { recursive: true, force: true, maxRetries: 5 })
        }
    } finally {
        if (open) await close()
    }
}

/** The raster threads of one worker: its share of the threads of the export. */
const jobWorkers = (workers: number | undefined, jobs: number): number => Math.max(1, Math.round((workers ?? defaultPoolSize()) / jobs))

interface Worker {
    child: ChildProcess
    /** The task that it works on. */
    task?: { kind: 'probe' | 'part'; part: FilmPart }
    ready: boolean
    /** It said that it ends, so it gets no task. */
    leaves: boolean
    stderr: string
    /** Node said that the memory is full. A long trace comes after that line. */
    full: boolean
    exited: Promise<void>
}

/** A part is tried again this many times, and a render starts this many workers in place of lost ones for each job. */
const PART_RETRIES = 2, RESTARTS = 3
const QUESTION_FRAMES = 48

/** Why a worker ended, in words that say what to do. */
function endOf(code: number | null, signal: string | null, worker: Worker): string {
    if (worker.full) return 'A worker had no memory left. The film keeps too much for one process: give Node more memory, such as NODE_OPTIONS=--max-old-space-size=8192'
    if (signal === 'SIGKILL') return 'A worker ended with the signal SIGKILL. When the memory is short, the system ends a process: use fewer jobs'
    const said = worker.stderr.trim().split('\n').slice(-3).join('\n')
    return `A worker ended with ${signal ? `the signal ${signal}` : `exit code ${code}`}${said ? `: ${said}` : ''}`
}

/** Give the parts to the workers, and wait for all of them. */
async function makeParts(compiled: CompiledFilm, plan: FilmMoviePlan, parts: readonly FilmPart[], folder: string, jobs: number, options: FilmJobsOptions): Promise<void> {
    const marks = await filmMarks(compiled, options.signal)
    const done = new Set<number>(), work = new Set(parts)
    /** Milliseconds of one frame of a part, by its number. The parts that cost most come first, so that no worker ends long after the others. */
    const costs = new Map<number, number>()
    const probes = parts.length > jobs ? [...parts] : []
    const tries = new Map<number, number>()
    /** Frames of the parts that are in work. */
    const partial = new Map<number, number>()
    /** The first frame of each part, as its own worker draws it and as the worker of the part before it does. */
    const firsts = new Map<number, string>(), afters = new Map<number, string>()
    const workers = new Set<Worker>(), all = new Set<Worker>()
    let restarts = RESTARTS * jobs
    let ended = false, failure: Error | undefined
    /** The frame that two processes draw in two ways, in seconds, and what to say of it. */
    let other: { seconds: number; message: string } | undefined

    const mean = () => (costs.size > 0 ? [...costs.values()].reduce((sum, cost) => sum + cost, 0) / costs.size : 1)
    const costOf = (part: FilmPart) => (costs.get(part.index) ?? mean())
    const report = () => {
        let total = 0, made = 0, frames = 0
        for (const part of parts) {
            const cost = costOf(part), ready = done.has(part.index) ? part.count : partial.get(part.index) ?? 0
            total += cost * part.count
            made += cost * ready
            frames += ready
        }
        options.onJobs?.({ done: frames, count: plan.count, share: total > 0 ? made / total : 1, jobs: workers.size, partsDone: done.size, parts: parts.length })
    }

    await new Promise<void>((settle) => {
        const end = () => {
            ended = true
            settle()
        }
        const fail = (error: Error) => {
            failure ??= error
            end()
        }
        const give = (worker: Worker) => {
            if (ended || !worker.ready || worker.leaves || worker.task) return
            const probe = probes.shift()
            if (probe) {
                const count = Math.min(2, probe.count), first = probe.first + Math.floor((probe.count - count) / 2)
                worker.task = { kind: 'probe', part: probe }
                send(worker, { kind: 'probe', id: probe.index, first, count })
                return
            }
            let next: FilmPart | undefined
            for (const part of work) if (!next || costOf(part) * part.count > costOf(next) * next.count) next = part
            if (!next) return
            work.delete(next)
            worker.task = { kind: 'part', part: next }
            send(worker, { kind: 'part', id: next.index, first: next.first, count: next.count, path: join(folder, partName(next)) })
        }
        /** Do a part and the one before it fit? All parts of one film do. */
        const compare = (part: FilmPart | undefined) => {
            if (!part || ended || !firsts.has(part.index) || !afters.has(part.index - 1) || firsts.get(part.index) === afters.get(part.index - 1)) return
            const seconds = plan.from + part.first / plan.fps
            other = { seconds, message: otherFrame(seconds) }
            end()
        }
        const giveAll = () => { for (const worker of workers) give(worker) }
        /** Put a task back. A part that failed too often ends the run. */
        const again = ({ kind, part }: NonNullable<Worker['task']>, message: string, retry: boolean) => {
            partial.delete(part.index)
            const tried = (tries.get(part.index) ?? 0) + 1
            tries.set(part.index, tried)
            if (!retry || tried > PART_RETRIES) {
                const from = (plan.from + part.first / plan.fps).toFixed(2), to = (plan.from + (part.first + part.count) / plan.fps).toFixed(2)
                fail(new Error(`The part from ${from} s to ${to} s failed: ${message}`))
            } else if (kind === 'probe') probes.push(part)
            else work.add(part)
        }
        const gone = (worker: Worker, why: string) => {
            if (!workers.delete(worker) || ended) return
            const { task } = worker
            worker.task = undefined
            if (task) again(task, why, true)
            if (ended) return
            // The others go on, and a new one takes the place. A worker that cannot start ends the run, and not the time of the person.
            if (restarts-- > 0) start()
            else if (workers.size === 0) return fail(new Error(why))
            report()
            giveAll()
        }
        const start = () => {
            const child = fork(process.argv[1]!, ['film-worker'], { execArgv: process.execArgv, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] })
            const worker: Worker = { child, ready: false, leaves: false, stderr: '', full: false, exited: new Promise((left) => { child.once('close', () => left()) }) }
            workers.add(worker)
            all.add(worker)
            child.stderr?.on('data', (chunk: Buffer) => {
                worker.stderr = (worker.stderr + chunk.toString()).slice(-4096)
                worker.full ||= worker.stderr.includes('heap out of memory')
            })
            child.on('message', (message: FromWorker) => {
                if (ended || !workers.has(worker)) return
                const task = worker.task
                if (message.kind === 'ready') {
                    const differs = message.page !== plan.page ? 0 : marks.findIndex((mark, index) => message.marks[index] !== mark)
                    if (differs === 0) return fail(new Error(OTHER_FILM))
                    if (differs > 0) {
                        other = { seconds: compiled.duration * COMPARED[differs - 1]!, message: OTHER_FILM }
                        return end()
                    }
                    worker.ready = true
                } else if (message.kind === 'failed') {
                    worker.task = undefined
                    worker.leaves = message.leaves
                    if (task) again(task, message.message, message.again)
                    // The film of a worker that did not start fails in each one. A browser can be slow beside many others.
                    else if (!message.again) return fail(new Error(message.message))
                } else if (message.kind === 'probed' && task) {
                    costs.set(task.part.index, message.ms)
                    worker.task = undefined
                } else if (message.kind === 'frames' && task) {
                    partial.set(task.part.index, message.done)
                } else if (message.kind === 'begun' && task) {
                    firsts.set(task.part.index, message.first)
                    compare(task.part)
                } else if (message.kind === 'made' && task) {
                    if (message.changed !== undefined) {
                        other = { seconds: message.changed, message: changedFrame(message.changed) }
                        return end()
                    }
                    if (message.reads && options.reads) addReads(options.reads, message.reads)
                    if (message.after !== undefined) afters.set(task.part.index, message.after)
                    compare(parts[task.part.index + 1])
                    partial.delete(task.part.index)
                    done.add(task.part.index)
                    worker.task = undefined
                }
                if (ended) return
                report()
                if (done.size === parts.length) return end()
                giveAll()
            })
            child.once('error', (error) => gone(worker, `A worker did not start: ${error.message}`))
            child.once('close', (code, signal) => gone(worker, endOf(code, signal, worker)))
            send(worker, { kind: 'start', file: options.file, compile: options.compile, plan, workers: jobWorkers(options.workers, jobs), ffmpegPath: options.ffmpegPath, watch: options.reads !== undefined })
        }
        options.signal?.addEventListener('abort', end, { once: true })
        if (options.signal?.aborted) return end()
        for (let index = 0; index < jobs; index++) start()
        report()
    })
    await stopWorkers(all)
    if (failure) throw failure
    if (other) throw new Error(await dependsOnBefore(other.seconds, options) ? dependentFrame(other.seconds) : other.message)
    if (options.signal?.aborted) {
        const error = new Error('Video export was aborted.')
        error.name = 'AbortError'
        throw error
    }
}

/** A new process has drawn nothing, so it knows if a frame is another one after the frames before it. It draws some of those. */
async function dependsOnBefore(seconds: number, options: FilmJobsOptions): Promise<boolean> {
    const before = Array.from({ length: QUESTION_FRAMES }, (_, index) => index / QUESTION_FRAMES * seconds)
    const child = fork(process.argv[1]!, ['film-worker'], { execArgv: process.execArgv, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] })
    const stop = () => { child.kill('SIGTERM') }
    options.signal?.addEventListener('abort', stop, { once: true })
    const exited = new Promise<void>((left) => { child.once('close', () => left()) })
    let depends = false
    child.on('message', (message: FromWorker) => {
        depends = message.kind === 'answer' && message.depends
        stop()
    })
    child.once('error', stop)
    child.send({ kind: 'question', file: options.file, compile: options.compile, seconds, before } as ToWorker, () => {})
    await exited
    options.signal?.removeEventListener('abort', stop)
    return depends
}

function send(worker: Worker, message: ToWorker): void {
    // A worker that is gone reports itself, so the error of this write says nothing new.
    worker.child.send(message, () => {})
}

/** End the workers. Each one stops its encoder and its browser, and one that does not answer is killed. */
async function stopWorkers(workers: ReadonlySet<Worker>): Promise<void> {
    await Promise.all([...workers].map(async (worker) => {
        const { child } = worker
        if (child.exitCode !== null || child.signalCode !== null) return
        child.kill('SIGTERM')
        const timer = setTimeout(() => child.kill('SIGKILL'), 10_000)
        await worker.exited
        clearTimeout(timer)
    }))
}

/** The body of a worker. It takes its work from the parent, and it ends with the parent. */
export async function runFilmWorker(load: FilmLoader): Promise<void> {
    if (!process.send) throw new Error('vizmatic film-worker renders the parts of a movie for another process. To render a film in parts: vizmatic film intro.ts --jobs auto')
    const controller = new AbortController()
    const stop = () => controller.abort()
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
    process.once('disconnect', stop)
    const reply = (message: FromWorker) => { if (process.connected) process.send!(message, () => {}) }
    const inbox: ToWorker[] = []
    let wake = () => {}
    process.on('message', (message: ToWorker) => { inbox.push(message); wake() })
    controller.signal.addEventListener('abort', () => wake())
    const next = async (): Promise<ToWorker | undefined> => {
        while (inbox.length === 0 && !controller.signal.aborted) await new Promise<void>((resume) => { wake = resume })
        return controller.signal.aborted ? undefined : inbox.shift()
    }
    let open: { movie: OpenFilmMovie; compiled: CompiledFilm; marks: string[]; plan: FilmMoviePlan } | undefined
    const frameAt = (frame: number) => drawList(open!.compiled, open!.plan.from + frame / open!.plan.fps, controller.signal)
    // The parent knows what the film reads while it compiles. A frame can read more.
    const late = noReads()
    let watch: ReadWatch | undefined
    let compared = 0
    /** Is a compared frame still what it was before this process drew the others? One of them after each part, in turn. */
    const changed = async (): Promise<number | undefined> => {
        const { compiled, marks } = open!, index = compared++ % COMPARED.length, seconds = compiled.duration * COMPARED[index]!
        return await drawList(compiled, seconds, controller.signal) === marks[index + 1] ? undefined : seconds
    }
    try {
        for (let message = await next(); message; message = await next()) {
            try {
                if (message.kind === 'start') {
                    if (message.watch) {
                        watch = watchReads(late, await libraryFolders(message.file))
                        watch.framesOnly()
                    }
                    open = await openWorkerMovie(message, load, controller.signal)
                    reply({ kind: 'ready', marks: open.marks, page: open.movie.page })
                } else if (message.kind === 'probe') {
                    reply({ kind: 'probed', id: message.id, ms: await open!.movie.probe(message.first, message.count) / message.count })
                } else if (message.kind === 'question') {
                    const { seconds, before } = message
                    const compiled = await compileFilm(message.file, message.compile, load), drawn = () => drawList(compiled, seconds, controller.signal)
                    await drawn()
                    const alone = await drawn(), again = await drawn()
                    for (const time of before) await drawList(compiled, time, controller.signal)
                    // A frame that is another one each time takes a random number or the clock.
                    reply({ kind: 'answer', depends: alone === again && await drawn() !== alone })
                } else {
                    const { id } = message, end = message.first + message.count
                    reply({ kind: 'begun', id, first: await frameAt(message.first) })
                    let told = 0
                    await open!.movie.encode({
                        first: message.first, count: message.count, outputPath: message.path,
                        onProgress: ({ index }) => {
                            const now = performance.now()
                            if (now - told < 200) return
                            told = now
                            reply({ kind: 'frames', id, done: index + 1 })
                        },
                    })
                    // It is drawn now, so it is the frame that one process has here.
                    const after = end < open!.plan.count ? await frameAt(end) : undefined
                    const now = await changed()
                    reply({ kind: 'made', id, after, changed: now, ...(watch ? { reads: sentReads(late) } : {}) })
                }
            } catch (error) {
                if (controller.signal.aborted) return
                const text = error instanceof Error ? error.message : String(error)
                // The film fails in the same way each time. A browser, an encoder or a device can be busy.
                const leaves = error instanceof GpuUnavailableError || message.kind === 'start'
                reply({ kind: 'failed', message: text, again: error instanceof GpuUnavailableError || /FFmpeg|H\.264/.test(text), leaves })
                if (leaves) return
            }
        }
    } finally {
        watch?.stop()
        await open?.movie.close().catch(() => {})
        if (process.connected) process.disconnect?.()
        process.exitCode ??= controller.signal.aborted ? 130 : 0
    }
}

async function compileFilm(file: string, compile: FilmCompileOptions, load: FilmLoader): Promise<CompiledFilm> {
    return (await loadFilmDefinition(file, load)).compile({ ...compile })
}

async function openWorkerMovie(start: Extract<ToWorker, { kind: 'start' }>, load: FilmLoader, signal: AbortSignal): Promise<{ movie: OpenFilmMovie; compiled: CompiledFilm; marks: string[]; plan: FilmMoviePlan }> {
    const compiled = await compileFilm(start.file, start.compile, load)
    const { plan } = start
    rememberGpuSource(compiled, start.file)
    const marks = await filmMarks(compiled, signal)
    const movie = await openFilmMovie(compiled, plan, {
        workers: start.workers, threads: PART_THREADS, ffmpegPath: start.ffmpegPath, signal,
        // All parts have one encoder, so a device that is busy is an error, and never another encoder.
        requireH264Encoder: isHardware(plan.encoder),
    })
    return { movie, compiled, marks, plan }
}
