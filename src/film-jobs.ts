/**
 * A movie in parts: `vizmatic film --jobs <n>`.
 *
 * One process compiles each frame of a film on its main thread, so a film with heavy frames uses one core. Here the
 * parent chooses what the movie is made with, cuts it into parts at whole frames, and gives the parts to workers. A
 * worker is this command line again: it loads the film one time, and renders part after part. Each part is a closed MP4
 * of its own, and the parent joins them without encoding them again.
 *
 * The parts depend on the film and on the options only, and not on the number of workers or on their speed. So a movie
 * has the same bytes with two workers and with eight, and a run that was stopped continues with the parts that are done.
 */
import { execFileSync, fork, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { availableParallelism, freemem, totalmem } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { changedInput, inputsHash, readFilmInputs, type FilmInputs } from './film-inputs'
import { loadFilmDefinition, partsFolder, type FilmLoader } from './film-cli'
import { chooseFilmMovie, filmMovieTracks, openFilmMovie, paintOf, renderChosenFilmMovie, type ChosenFilmMovie, type FilmMoviePlan, type FilmRenderOptions, type FilmVideoOutput, type OpenFilmMovie } from './stage/export'
import { GpuUnavailableError } from './stage/gpu-raster'
import { rememberGpuSource } from './stage/gpu-source'
import type { LookName } from './stage/look'
import type { CompiledFilm } from './stage/stage'
import { defaultPoolSize } from './stage/raster'
import { HARDWARE_H264_ENCODERS, isWholeVideoPart, joinVideoParts, type HardwareH264Encoder } from './video'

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
/** Change it when parts of an older version must not join with new ones. */
const PART_VERSION = 1

const greatestDivisor = (a: number, b: number): number => (b === 0 ? a : greatestDivisor(b, a % b))

/**
 * The parts of a movie. All but the last have one length, which is a whole number of microseconds too: FFmpeg joins the
 * parts at such times, and a rounding in each part would add up to an uneven frame.
 */
export function filmParts(count: number, fps: number): FilmPart[] {
    const unit = fps / greatestDivisor(fps, 1_000_000)
    const frames = Math.min(PART_FRAMES, Math.max(Math.ceil(fps / 2), Math.ceil(count / PART_COUNT)))
    const length = Math.max(1, Math.round(frames / unit)) * unit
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
}

export const thisMachine = (): Machine => ({ cores: availableParallelism(), memory: totalmem(), free: freeMemory() })

/** The number of workers for `--jobs auto`. A worker has work for about three cores, and all of them leave half of the memory to the rest of the machine. */
export function autoJobs(plan: Pick<FilmMoviePlan, 'width' | 'height' | 'backend' | 'float' | 'motionBlur'>, parts: number, machine: Machine): number {
    const cores = Math.floor(machine.cores / 3)
    const memory = Math.floor(Math.min(machine.memory * 0.5, machine.free * 0.7) / jobMemory(plan))
    return Math.max(1, Math.min(8, cores, memory, Math.floor(parts / 2)))
}

/** Milliseconds of one frame: on the main thread, which builds it, and on the raster threads, added over them. */
export interface FrameCost {
    main: number
    raster: number
}

/** The part of the time of one process in which its main thread is the limit. Only then does a second process make the movie faster. */
export function mainShare(costs: readonly FrameCost[], workers: number): number {
    let total = 0, limited = 0
    for (const { main, raster } of costs) {
        const time = Math.max(main, raster / workers)
        total += time
        if (main >= time) limited += time
    }
    return total > 0 ? limited / total : 0
}

/** Frames of the movie that `--jobs auto` paints, to know what limits one process. */
const SAMPLES = 12

async function frameCosts(compiled: CompiledFilm, plan: FilmMoviePlan, options: FilmJobsOptions): Promise<{ costs: FrameCost[]; workers: number }> {
    const movie = await openFilmMovie(compiled, plan, options)
    try {
        const costs: FrameCost[] = [], { stats } = movie
        for (let index = 0; index < SAMPLES; index++) {
            const main = stats.mainMs, raster = stats.rasterMs + stats.averageMs + stats.bloomMs
            await movie.probe(Math.floor((index + 0.5) * plan.count / SAMPLES), 1)
            costs.push({ main: stats.mainMs - main, raster: stats.rasterMs + stats.averageMs + stats.bloomMs - raster })
        }
        // The first frame waits for the threads to start.
        return { costs: costs.slice(1), workers: movie.workers }
    } finally {
        await movie.close()
    }
}

export interface JobsProgress {
    /** Frames that are done, of the frames of the movie. Frames of an earlier run are done at the start. */
    done: number
    count: number
    /** The part of the work of this run that is done, from 0 to 1, by the cost of the frames. */
    share: number
    jobs: number
    partsDone: number
    parts: number
    /** Frames that an earlier run made. */
    kept: number
}

export interface FilmJobsOptions extends FilmRenderOptions {
    jobs: number | 'auto'
    /** The film file, which each worker loads. */
    file: string
    compile: FilmCompileOptions
    /** The files that the film read while it compiled, from a watch. */
    reads: Iterable<string>
    onJobs?: (progress: JobsProgress) => void
}

export interface FilmJobsOutput extends FilmVideoOutput {
    jobs: number
    parts: number
    /** Parts that an earlier run had finished. */
    keptParts: number
}

type ToWorker =
    | { kind: 'start'; file: string; compile: FilmCompileOptions; plan: FilmMoviePlan; duration: number; workers: number; ffmpegPath?: string }
    | { kind: 'probe'; id: number; first: number; count: number }
    | { kind: 'part'; id: number; first: number; count: number; path: string }

type FromWorker =
    | { kind: 'ready' }
    | { kind: 'probed'; id: number; ms: number }
    | { kind: 'frames'; id: number; done: number }
    | { kind: 'made'; id: number }
    | { kind: 'failed'; id: number; message: string; again: boolean }

const partName = (part: FilmPart): string => `${String(part.index).padStart(4, '0')}.mp4`

const isHardware = (value: unknown): value is HardwareH264Encoder => HARDWARE_H264_ENCODERS.includes(value as HardwareH264Encoder)

function ffmpegVersion(ffmpegPath = 'ffmpeg'): string {
    try {
        return execFileSync(ffmpegPath, ['-version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n')[0]!
    } catch {
        return ''
    }
}

/** A name for what was asked for. Two runs with one name make the same parts. Without the inputs of the film, no run can take the parts of another one. */
function requestKey(compiled: CompiledFilm, inputs: FilmInputs, options: FilmJobsOptions): string {
    return createHash('sha256').update(JSON.stringify({
        version: PART_VERSION, threads: PART_THREADS, inputs: inputsHash(inputs), compile: options.compile,
        fps: compiled.fps, duration: compiled.duration, look: compiled.look.name, background: compiled.background, bloom: compiled.bloom,
        width: options.width, quality: options.quality, dither: options.dither, motionBlur: options.motionBlur, shutter: options.shutter, from: options.from, to: options.to,
        backend: options.backend, encoder: options.h264Encoder, ffmpeg: [options.ffmpegPath, ffmpegVersion(options.ffmpegPath)],
        // What a film and the choice of the renderer read from the environment.
        scenes: process.env.VIZMATIC_SCENES, ci: !!(process.env.CI || process.env.GITHUB_ACTIONS), browser: process.env.VIZMATIC_BROWSER_EXECUTABLE_PATH,
        node: process.version, machine: [process.platform, process.arch],
    })).digest('hex')
}

/** Take the folder of the parts for this run. Two runs would write the same parts, and the first one to end removes them. */
async function lockParts(folder: string, outputPath: string): Promise<() => Promise<void>> {
    await mkdir(folder, { recursive: true })
    const lock = join(folder, 'lock')
    for (let attempt = 0; ; attempt++) {
        try {
            await writeFile(lock, String(process.pid), { flag: 'wx' })
            return async () => { await rm(lock, { force: true }) }
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
        }
        let other = Number(await readFile(lock, 'utf8').catch(() => ''))
        if (other === 0) {
            // The other run can have made the file, and not yet written its number into it.
            await new Promise((resume) => setTimeout(resume, 100))
            other = Number(await readFile(lock, 'utf8').catch(() => ''))
        }
        let alive = false
        try { alive = other > 0 && process.kill(other, 0) } catch (error) { alive = (error as NodeJS.ErrnoException).code === 'EPERM' }
        if (alive && other !== process.pid) throw new Error(`Process ${other} renders ${basename(outputPath)} in parts too. Wait for it to end, or give this run another output name.`)
        if (attempt > 3) throw new Error(`The lock ${lock} cannot be taken. Remove it, and run again.`)
        await rm(lock, { force: true })
    }
}

/** The plan of the parts on the disk, when they are the parts of this request. The parts of another request are removed. */
async function keptPlan(folder: string, key: string | undefined): Promise<FilmMoviePlan | undefined> {
    try {
        const kept = JSON.parse(await readFile(join(folder, 'plan.json'), 'utf8')) as { key: string; plan: FilmMoviePlan }
        if (key !== undefined && kept.key === key && kept.plan.count > 0) return kept.plan
    } catch {
        // No plan, or one that is not whole: the parts beside it have no meaning.
    }
    for (const name of await readdir(folder)) if (name !== 'lock') await rm(join(folder, name), { recursive: true, force: true })
    return undefined
}

/** The numbers of the parts that an earlier run finished. A part that is not whole is made again. */
async function wholeParts(folder: string, parts: readonly FilmPart[], fps: number, options: FilmJobsOptions): Promise<Set<number>> {
    const done = new Set<number>(), queue = parts.filter((part) => existsSync(join(folder, partName(part))))
    await Promise.all(Array.from({ length: 4 }, async () => {
        for (let part = queue.shift(); part; part = queue.shift()) {
            const path = join(folder, partName(part))
            if (await isWholeVideoPart({ path, frames: part.count }, fps, options.ffmpegPath, options.signal)) done.add(part.index)
            else if (!options.signal?.aborted) await rm(path, { force: true })
        }
    }))
    options.signal?.throwIfAborted()
    return done
}

async function writePlan(folder: string, key: string, plan: FilmMoviePlan): Promise<void> {
    await writeFile(join(folder, 'plan.json.tmp'), JSON.stringify({ key, plan }))
    await rename(join(folder, 'plan.json.tmp'), join(folder, 'plan.json'))
}

/** Render a movie in parts, in some processes at a time. */
export async function renderFilmJobs(compiled: CompiledFilm, outputPath: string, options: FilmJobsOptions): Promise<FilmJobsOutput> {
    const path = resolve(outputPath), folder = partsFolder(path)
    const unlock = await lockParts(folder, path)
    let finished = false
    try {
        const inputs = await readFilmInputs(options.file, options.reads), key = inputs && requestKey(compiled, inputs, options)
        let plan = await keptPlan(folder, key)
        let chosen: ChosenFilmMovie | undefined
        if (!plan) {
            chosen = await chooseFilmMovie(compiled, options)
            plan = chosen.plan
        }
        const parts = filmParts(plan.count, plan.fps)
        let jobs = Math.min(parts.length, options.jobs === 'auto' ? autoJobs(plan, parts.length, thisMachine()) : options.jobs)
        // One process rasterizes on many threads already. More processes are of use where its main thread is the limit.
        if (options.jobs === 'auto' && chosen && jobs > 1 && plan.backend === 'cpu') {
            const { costs, workers } = await frameCosts(compiled, plan, options)
            if (mainShare(costs, workers) < 0.3) {
                jobs = 1
                plan.backendReason += '; one process, because its main thread is not the limit'
            }
        }
        const done = await wholeParts(folder, parts, plan.fps, options)
        if (jobs === 1 && chosen) {
            // One worker is slower than this process, which needs no parts.
            const output = await renderChosenFilmMovie(compiled, chosen, path, options)
            finished = true
            return { ...output, jobs: 1, parts: 1, keptParts: 0 }
        }
        await chosen?.pool?.close()
        await chosen?.gpu?.close()
        if (key !== undefined) await writePlan(folder, key, plan)
        // A worker that was killed leaves the file that it wrote.
        for (const name of await readdir(folder)) if (name.startsWith('.')) await rm(join(folder, name), { force: true })
        const kept = done.size
        await makeParts(compiled, plan, parts, done, folder, jobs, options)
        options.signal?.throwIfAborted()
        // A worker loads the film when it starts. A file that was saved in between gives parts of two films.
        const changed = inputs && await changedInput(options.file, inputs)
        if (changed) {
            for (const part of parts) await rm(join(folder, partName(part)), { force: true })
            throw new Error(`${changed} while the film was rendered, so its parts can be of two films, and they are removed. Run the command again.`)
        }
        const joined = await joinVideoParts({
            parts: parts.map((part) => ({ path: join(folder, partName(part)), frames: part.count })), fps: plan.fps, outputPath: path,
            ...filmMovieTracks(compiled, plan, options), ffmpegPath: options.ffmpegPath, signal: options.signal,
        })
        finished = true
        return {
            width: plan.width, height: plan.height, frameCount: joined.frameCount, duration: joined.duration, fps: plan.fps, bytes: joined.bytes,
            outputPath: joined.outputPath, audioIncluded: joined.audioIncluded, h264Encoder: isHardware(plan.encoder) ? plan.encoder : 'libx264',
            title: compiled.title, workers: jobWorkers(options.workers, jobs) * jobs, motionBlur: plan.motionBlur, codec: 'h264',
            backend: plan.backend, backendReason: plan.backendReason, ...paintOf(plan),
            jobs, parts: parts.length, keptParts: kept,
        }
    } finally {
        if (finished) await rm(folder, { recursive: true, force: true })
        else {
            await unlock()
            // A folder with no finished part is of no use to the next run.
            if (!(await readdir(folder).catch(() => [])).some((name) => name.endsWith('.mp4') && !name.startsWith('.'))) await rm(folder, { recursive: true, force: true })
        }
    }
}

/** The raster threads of one worker: its share of the threads of the export. */
const jobWorkers = (workers: number | undefined, jobs: number): number => Math.max(1, Math.round((workers ?? defaultPoolSize()) / jobs))

interface Worker {
    child: ChildProcess
    /** The task that it works on. */
    task?: { kind: 'probe' | 'part'; part: FilmPart }
    ready: boolean
    stderr: string
    exited: Promise<void>
}

/** Give the parts that are not done to the workers, and wait for all of them. */
async function makeParts(compiled: CompiledFilm, plan: FilmMoviePlan, parts: readonly FilmPart[], done: Set<number>, folder: string, jobs: number, options: FilmJobsOptions): Promise<void> {
    const waiting = parts.filter((part) => !done.has(part.index))
    if (waiting.length === 0) return
    const keptFrames = parts.reduce((sum, part) => sum + (done.has(part.index) ? part.count : 0), 0)
    /** Milliseconds of one frame of a part, by its number. The parts that cost most come first, so that no worker ends long after the others. */
    const costs = new Map<number, number>()
    const probes = waiting.length > jobs ? [...waiting] : []
    const tries = new Map<number, number>()
    /** Frames of the parts that are in work. */
    const partial = new Map<number, number>()
    const workers = new Set<Worker>(), all = new Set<Worker>()
    let restarts = 2
    const controller = new AbortController()
    let failure: Error | undefined

    const mean = () => (costs.size > 0 ? [...costs.values()].reduce((sum, cost) => sum + cost, 0) / costs.size : 1)
    const costOf = (part: FilmPart) => (costs.get(part.index) ?? mean())
    const work = new Set(waiting)
    const report = () => {
        let total = 0, made = 0, frames = keptFrames
        for (const part of waiting) {
            const cost = costOf(part), ready = done.has(part.index) ? part.count : partial.get(part.index) ?? 0
            total += cost * part.count
            made += cost * ready
            frames += ready
        }
        options.onJobs?.({ done: frames, count: plan.count, share: total > 0 ? made / total : 1, jobs, partsDone: done.size, parts: parts.length, kept: keptFrames })
    }

    await new Promise<void>((settle) => {
        const end = () => {
            controller.abort()
            settle()
        }
        const fail = (error: Error) => {
            failure ??= error
            end()
        }
        const give = (worker: Worker) => {
            if (failure || controller.signal.aborted || !worker.ready || worker.task) return
            const probe = probes.shift()
            if (probe) {
                const count = Math.min(2, probe.count), first = probe.first + Math.floor((probe.count - count) / 2)
                worker.task = { kind: 'probe', part: probe }
                send(worker, { kind: 'probe', id: probe.index, first, count })
                return
            }
            let next: FilmPart | undefined
            for (const part of work) if (!next || costOf(part) * part.count > costOf(next) * next.count) next = part
            if (!next) {
                if (done.size === parts.length) end()
                return
            }
            work.delete(next)
            worker.task = { kind: 'part', part: next }
            send(worker, { kind: 'part', id: next.index, first: next.first, count: next.count, path: join(folder, partName(next)) })
        }
        /** Put a part back, one time. The second failure of a part ends the run. */
        const again = (part: FilmPart, message: string, retry: boolean) => {
            partial.delete(part.index)
            const tried = (tries.get(part.index) ?? 0) + 1
            tries.set(part.index, tried)
            if (!retry || tried > 1) {
                const from = (plan.from + part.first / plan.fps).toFixed(2), to = (plan.from + (part.first + part.count) / plan.fps).toFixed(2)
                fail(new Error(`The part from ${from} s to ${to} s failed: ${message}`))
                return
            }
            work.add(part)
        }
        const start = () => {
            const child = fork(process.argv[1]!, ['film-worker'], { execArgv: process.execArgv, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] })
            const worker: Worker = { child, ready: false, stderr: '', exited: new Promise((gone) => { child.once('close', () => gone()) }) }
            workers.add(worker)
            all.add(worker)
            child.stderr?.on('data', (chunk: Buffer) => { worker.stderr = (worker.stderr + chunk.toString()).slice(-4096) })
            child.on('message', (message: FromWorker) => {
                if (failure || controller.signal.aborted) return
                const task = worker.task
                if (message.kind === 'ready') worker.ready = true
                else if (message.kind === 'failed') {
                    worker.task = undefined
                    if (!task) {
                        // A browser that starts beside many others can be slow. A new worker starts when the others are at work.
                        workers.delete(worker)
                        if (message.again && restarts-- > 0) start()
                        else if (!message.again || workers.size === 0) fail(new Error(message.message))
                        return
                    }
                    if (task.kind === 'probe') probes.push(task.part)
                    again(task.part, message.message, message.again)
                } else if (message.kind === 'probed' && task) {
                    costs.set(task.part.index, message.ms)
                    worker.task = undefined
                } else if (message.kind === 'frames' && task) {
                    partial.set(task.part.index, message.done)
                } else if (message.kind === 'made' && task) {
                    partial.delete(task.part.index)
                    done.add(task.part.index)
                    worker.task = undefined
                }
                report()
                if (done.size === parts.length) return end()
                give(worker)
                // A part that came back is for any worker that has nothing to do.
                for (const other of workers) give(other)
            })
            const gone = (message: string) => {
                if (!workers.delete(worker) || failure || controller.signal.aborted) return
                const said = worker.stderr.trim().split('\n').slice(-3).join('\n')
                const why = `${message}${said ? `: ${said}` : ''}`
                // The system ends a process when the memory is short. The other workers go on, and one less is at work.
                if (worker.task) {
                    const { kind, part } = worker.task
                    if (kind === 'probe') costs.set(part.index, mean())
                    else again(part, why, true)
                }
                if (failure) return
                if (!worker.ready && restarts-- <= 0 && workers.size === 0) return fail(new Error(why))
                if (workers.size === 0) start()
                for (const other of workers) give(other)
            }
            child.once('error', (error) => gone(`A worker did not start: ${error.message}`))
            child.once('close', (code, signal) => gone(`A worker ended with ${signal ? `the signal ${signal}` : `exit code ${code}`}`))
            send(worker, {
                kind: 'start', file: options.file, compile: options.compile, plan, duration: compiled.duration,
                workers: jobWorkers(options.workers, jobs), ffmpegPath: options.ffmpegPath,
            })
        }
        options.signal?.addEventListener('abort', end, { once: true })
        if (options.signal?.aborted) return end()
        report()
        for (let index = 0; index < Math.min(jobs, waiting.length); index++) start()
    })
    await stopWorkers(all)
    if (options.signal?.aborted || failure) {
        const ready = done.size > 0 ? ` ${done.size} of ${parts.length} parts are done, and the same command goes on from there.` : ''
        if (failure) throw new Error(`${failure.message}${ready}`, { cause: failure })
        const error = new Error(`Video export was aborted.${ready}`)
        error.name = 'AbortError'
        throw error
    }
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
    let movie: OpenFilmMovie | undefined
    try {
        for (let message = await next(); message; message = await next()) {
            try {
                if (message.kind === 'start') {
                    movie = await openWorkerMovie(message, load, controller.signal)
                    reply({ kind: 'ready' })
                } else if (message.kind === 'probe') {
                    reply({ kind: 'probed', id: message.id, ms: await movie!.probe(message.first, message.count) / message.count })
                } else {
                    const { id } = message
                    let told = 0
                    await movie!.encode({
                        first: message.first, count: message.count, outputPath: message.path,
                        onProgress: ({ index }) => {
                            const now = performance.now()
                            if (now - told < 200) return
                            told = now
                            reply({ kind: 'frames', id, done: index + 1 })
                        },
                    })
                    reply({ kind: 'made', id })
                }
            } catch (error) {
                if (controller.signal.aborted) return
                const text = error instanceof Error ? error.message : String(error)
                // The film fails in the same way each time. A browser, an encoder or a device can be busy.
                const again = error instanceof GpuUnavailableError || /FFmpeg|H\.264/.test(text)
                reply({ kind: 'failed', id: message.kind === 'start' ? -1 : message.id, message: text, again })
                if (message.kind === 'start') return
                // The renderer of the GPU is of no use after a failure. The next worker opens its own.
                if (error instanceof GpuUnavailableError) return
            }
        }
    } finally {
        await movie?.close().catch(() => {})
        if (process.connected) process.disconnect?.()
        process.exitCode ??= controller.signal.aborted ? 130 : 0
    }
}

async function openWorkerMovie(start: Extract<ToWorker, { kind: 'start' }>, load: FilmLoader, signal: AbortSignal): Promise<OpenFilmMovie> {
    const definition = await loadFilmDefinition(start.file, load)
    const compiled = await definition.compile({ ...start.compile })
    const { plan } = start
    if (compiled.duration !== start.duration || compiled.fps !== plan.fps) throw new Error('The film of a worker has another length than the film of the command. Was a file of the film changed? Run the command again.')
    rememberGpuSource(compiled, start.file)
    return openFilmMovie(compiled, plan, {
        workers: start.workers, threads: PART_THREADS, ffmpegPath: start.ffmpegPath, signal,
        // All parts have one encoder, so a device that is busy is an error, and never another encoder.
        requireH264Encoder: isHardware(plan.encoder),
    })
}
