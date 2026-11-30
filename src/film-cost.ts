/**
 * What the frames of a film cost: `vizmatic film --cost`.
 *
 * It draws moments of the film as a render does, and says how long one frame takes, what takes the time, and how long
 * the render takes. It draws no movie.
 *
 * - The parts of a render work at the same time: the main thread of Node, the GPU with the page of the browser, the raster
 *   threads, and the encoder. So a frame takes as long as the slowest part, and not as long as all of them.
 * - The GPU is slow when it starts from rest, and fast when one frame waits behind the other. So a moment is some frames
 *   in a row, as in a render, and the lower time of two such rows counts.
 * - Other programs make each number higher. No clock of a GPU leaves them out: the queries of a browser on Metal count
 *   the time in the queue, and the count of macOS gives the time of a shared GPU to one of the two programs. So the
 *   command looks at the GPU while it draws nothing itself, and says when the numbers are high.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { availableParallelism, loadavg, tmpdir } from 'node:os'
import { join } from 'node:path'
import { chooseFilmMovie, movieEncoder, type FilmMoviePlan, type FilmRenderOptions } from './stage/export'
import { FrameCosts, gpuPicturesOf, type FrameTimes } from './stage/frame-cost'
import type { GpuPicture } from './stage/gpu-picture'
import { gpuUseBetween, gpuUsers } from './stage/gpu-load'
import { hasThreadClock } from './stage/thread-clock'
import type { ShaderData } from './stage/gpu-shader'
import { glslSteps, type GlslSteps } from './stage/gpu-steps'
import type { CompiledFilm } from './stage/stage'
import type { Spent } from './stage/track'
import { renderRgbaVideo } from './video'

/** A part of a film with one picture: a shot of the film, or a part that starts with a chapter or where a GPU picture comes or goes. */
export interface CostShot {
    from: number
    to: number
    /** The name of a shot of the film. */
    name?: string
    /** The scene of the shot, or the chapter. */
    scene: string
    /** The GPU pictures that are on the screen. */
    pictures: string[]
}

/** What is slowest in a frame. */
export type CostLimit = 'GPU' | 'JavaScript' | 'transfer' | 'marks' | 'raster' | 'encoder'

/** A GPU picture of a frame. */
export interface CostPicture {
    name: string
    /** The pixels that it covers. */
    width: number
    height: number
    /** The samples of a pixel: those that were drawn, on average, those that the film asks for, and the most that a part gets. */
    samples: number
    of: number
    most: number
    /** Its part of the time of the GPU, from 0 to 1. */
    share: number
    /** It is at rest, and a render draws it one time. */
    rests: boolean
}

/** One moment of a film. All times are in seconds, and for one frame. */
export interface CostMoment {
    time: number
    /** The shot of the film that it is in. */
    shot?: string
    scene: string
    /** What a frame of a render takes here: the time of the slowest part, as the lowest of the measurements. */
    seconds: number
    /** The same with the work that this machine has now, as the median of the measurements, and the highest of them. */
    now: number
    high: number
    limit: CostLimit
    gpu: number
    /** The film makes its frame, and the work for the GPU is packed. */
    javascript: number
    /** The way of the arrays to the GPU and of the pixels back. */
    transfer: number
    /** The marks of the stage and the bloom: on the main thread, and on one raster thread. */
    marks: number
    /** A new frame for the encoder, or a repeat of the frame before where the frames are still. */
    encoder: number | null
    /** The frames here show the same picture. `seconds` is the time of such a repeat. */
    still: boolean
    /** Programs of the GPU that the first frame compiled. It is not in `seconds`. */
    compile: number
    /** The pictures at rest here, which a render draws one time, at the first moment that has them. It is not in `seconds`. */
    once: number
    /** Nothing but the film makes the time: no other program used the GPU that limits it, and its thread had a core. */
    sure: boolean
    pictures: CostPicture[]
    /** What the JavaScript spends most time on. */
    spent: { who: string; what: string; seconds: number }[]
    /** Megabytes that go to the page for each frame. */
    megabytes: number
    /** The part of the time in which other programs used the GPU just before, from 0 to 1. Null where the system does not say it. */
    gpuShared: number | null
}

export interface CostHint {
    picture: string
    shot?: string
    scene: string
    time: number
    text: string
}

export interface FilmCost {
    width: number
    height: number
    fps: number
    quality: string
    backend: 'cpu' | 'gpu'
    /** The GPU, or the processor of a machine that has none. */
    device?: string
    software?: boolean
    from: number
    to: number
    frames: number
    /** The moments, the slowest first. */
    moments: CostMoment[]
    /** The parts of the film, the one that takes most of the render first. Empty when the moments were chosen by hand. */
    shots: (CostShot & { seconds: number; share: number })[]
    /** The whole render in one process, in seconds: in all, with the work that the machine has now, to start and to compile, and for one frame. `limits` is the part of the time in which each part is the slowest. */
    render?: { seconds: number; now: number; start: number; frame: number; limits: Partial<Record<CostLimit, number>> }
    hints: CostHint[]
    /** The machine while nothing was drawn: the part of the time in which other programs used the GPU, and the threads that want a core. */
    machine: { gpuBusy: number | null; programs: { name: string; share: number }[]; load: number; cores: number }
    mostCost?: number
    /** The moments over the budget, and those of them that are not sure. */
    over: number
    unsure: number
    ok: boolean
}

export interface FilmCostOptions extends FilmRenderOptions {
    /** These moments, in seconds. */
    times?: readonly number[]
    /** A moment for each so many seconds, and no other. */
    every?: number
    /** The most seconds that a frame may take. */
    mostCost?: number
    /** Milliseconds that this process took to load and compile the film. */
    compileMs?: number
    onMoment?: (done: number, count: number) => void
}

// ── The shots and the moments ───────────────────────────────────────────────

/** The most moments of parts that the film has no shots for, and the least seconds between two moments of one part. */
const MOST_MOMENTS = 40, LEAST_GAP = 4

/** What is read of a node. The film can come from another copy of the engine. */
interface ShownNode { get(key: 'visible' | 'opacity'): unknown; readonly children: readonly ShownNode[]; readonly parent: ShownNode | null; readonly pictureAt?: unknown; readonly options?: { readonly name?: string; readonly glsl?: string }; readonly gpuOnly?: { readonly must: readonly string[] } }

/** What the picture of a node is called, as in the report. */
const nameOf = ({ options, gpuOnly }: ShownNode): string => (options?.glsl !== undefined ? options.name ?? 'shader' : gpuOnly?.must.includes('field3d') ? 'field3d' : 'solid3d')

/** The nodes of a film that are GPU pictures. */
function pictureNodes(node: ShownNode): ShownNode[] {
    return [...(typeof node.pictureAt === 'function' ? [node] : []), ...node.children.flatMap(pictureNodes)]
}

/** Which of these nodes are on the screen at a time. It draws nothing, and it does not run the updates of the film. */
function shownAt(film: CompiledFilm, nodes: readonly ShownNode[], time: number): number[] {
    const shows = (node: ShownNode | null): boolean => node === null || node.get('visible') === true && (node.get('opacity') as number) > 0.002 && shows(node.parent)
    const found: number[] = []
    if (nodes.length > 0) film.stage.at(time, () => nodes.forEach((node, index) => { if (shows(node)) found.push(index) }))
    return found
}

/** The parts of a film between two times: its shots, and what is between them. */
export function costShots(film: CompiledFilm, from: number, to: number): CostShot[] {
    const { fps } = film, first = Math.round(from * fps), last = Math.round(to * fps)
    // A film of an older engine has no shots.
    const own = (film.shots ?? []).map(({ name, start, end, scene }) => ({ name, scene, first: Math.round(start * fps), last: Math.round(end * fps) }))
    const chapterAt = (frame: number) => film.chapters.filter(({ time }) => Math.round(time * fps) <= frame).pop()?.title ?? '', ownAt = (frame: number) => own.filter((shot) => shot.first <= frame && frame < shot.last).pop()
    const nodes = film.stage ? pictureNodes(film.stage.root as unknown as ShownNode) : [], key = (frame: number): string => shownAt(film, nodes, frame / fps).join()
    const borders = new Set([...film.chapters.filter(({ time }) => !ownAt(Math.round(time * fps))).map(({ time }) => Math.round(time * fps)), ...own.flatMap((shot) => [shot.first, shot.last])])
    const step = Math.max(1, Math.round(fps / 8))
    let before = key(first)
    for (let frame = first + step; frame < last; frame += step) {
        const now = key(frame)
        if (now === before) continue
        // The change is after the look before this one.
        let low = frame - step, high = frame
        while (high - low > 1) {
            const middle = (low + high) >> 1
            if (key(middle) === before) low = middle
            else high = middle
        }
        // A shot of the film is one part, whatever comes and goes in it.
        if (!ownAt(high)) borders.add(high)
        before = now
    }
    const edges = [first, ...[...borders].filter((frame) => frame > first && frame < last).sort((a, b) => a - b), last]
    return edges.slice(1).map((end, index) => {
        const start = edges[index]!, shot = ownAt(start)
        return {
            from: start / fps, to: end / fps, ...(shot ? { name: shot.name } : {}), scene: shot?.scene ?? chapterAt(start),
            pictures: [...new Set(shownAt(film, nodes, (start + end) / 2 / fps).map((node) => nameOf(nodes[node]!)))],
        }
    })
}

/** The moments of a film: the middle of each of its shots, and in the other parts one, or more in a long one. */
export function costMoments(parts: readonly CostShot[], every?: number): number[] {
    const from = parts[0]!.from, to = parts[parts.length - 1]!.to
    if (every !== undefined) {
        const count = Math.max(1, Math.round((to - from) / every))
        return Array.from({ length: count }, (_, k) => from + (k + 0.5) * (to - from) / count)
    }
    const gap = Math.max(LEAST_GAP, (to - from) / 16), named = parts.filter(({ name }) => name !== undefined), middle = (part: CostShot) => (part.from + part.to) / 2
    // With too many parts, the short ones are like the ones that show the same.
    const chosen = parts.filter(({ name }) => name === undefined).sort((a, b) => b.to - b.from - (a.to - a.from)).slice(0, MOST_MOMENTS)
    const spare = MOST_MOMENTS - chosen.length, wanted = chosen.map((part) => Math.max(1, Math.round((part.to - part.from) / gap)))
    const extra = wanted.reduce((sum, count) => sum + count - 1, 0), share = extra > spare ? spare / extra : 1
    return [...named.map(middle), ...chosen.flatMap((part, index) => {
        const count = 1 + Math.floor((wanted[index]! - 1) * share)
        return Array.from({ length: count }, (_, k) => part.from + (k + 0.5) * (part.to - part.from) / count)
    })].sort((a, b) => a - b)
}

// ── One moment ──────────────────────────────────────────────────────────────

/** From this part of the time on, other programs make the numbers of the GPU too high. */
export const GPU_SHARED = 0.2
/** A frame that takes longer than this is drawn in one row of two frames, and not in two. In milliseconds. */
const SLOW = 2500

/**
 * Milliseconds of one frame. The main thread has the first three: the film makes its frame and packs it, the marks become
 * a job, and the pixels come back. `busy` is the same with the time that it waits for a core. The page hands the work to
 * the GPU and reads the pixels. It waits for the GPU there, so the GPU waits for the page too, and their times add up. In
 * a movie of the GPU backend, the page also builds and paints each frame. The raster threads are all threads of a render.
 */
export interface CostLanes { js: number; marks: number; rest: number; busy: number; page: number; build: number; paint: number; gpu: number; threads: number }

/**
 * The frames of one row: each part has them one after the other, so their mean is what one takes. A read in a row can wait
 * for the frame behind it, so `read` is that of a frame that was drawn alone.
 */
export function lanesOf(row: readonly FrameTimes[], threads: number, read = Infinity): CostLanes {
    const mean = (of: (frame: FrameTimes) => number) => row.reduce((sum, frame) => sum + of(frame), 0) / row.length
    return {
        js: mean((f) => f.js + f.pack), marks: mean((f) => f.marks), rest: mean((f) => f.rest), busy: mean((f) => f.busy),
        page: mean((f) => f.decode + f.submit) + Math.min(read, ...row.map((f) => f.read)), build: mean((f) => f.build), paint: mean((f) => f.paint), gpu: mean((f) => f.gpu), threads: mean((f) => f.raster) / threads,
    }
}

/** The slowest part, and its milliseconds. On the main thread, what takes most of it. */
export function slowest({ js, marks, rest, page, build, paint, gpu, threads }: CostLanes, encoder: number | null): { limit: CostLimit; ms: number } {
    const main: CostLimit = js >= marks && js >= rest ? 'JavaScript' : marks >= rest ? 'marks' : 'transfer', drawn = Math.max(gpu, paint), painted: CostLimit = build > drawn ? 'JavaScript' : page > drawn ? 'transfer' : 'GPU'
    const all: [CostLimit, number][] = [[main, js + marks + rest], [painted, page + build + drawn], ['raster', threads], ['encoder', encoder ?? 0]]
    const [limit, ms] = all.reduce((most, one) => (one[1] > most[1] ? one : most))
    return { limit, ms }
}

interface Measured {
    time: number
    /** The rows of frames that were drawn, and the frames of them that say what a frame of a render takes. */
    rows: FrameTimes[][]
    used: FrameTimes[][]
    lanes: CostLanes[]
    /** The first frame, which was drawn alone. */
    first: FrameTimes
    still: boolean
    /** The keys of the pictures at rest, and what their frame takes more than the next one, in milliseconds. */
    resting: readonly string[]
    once: number
    /** The part of the time in which other programs used the GPU just before it. */
    shared: number | null
}

/** The lowest time of each part. What is not the film makes a time higher, and never lower. */
export function lowest(rows: readonly CostLanes[]): CostLanes {
    const lanes = { ...rows[0]! }
    for (const row of rows) for (const lane of Object.keys(lanes) as (keyof CostLanes)[]) lanes[lane] = Math.min(lanes[lane], row[lane])
    return lanes
}

/** A first frame that compiled programs for longer than this, in milliseconds, does not say what a frame takes. */
const COLD = 20

/** The frames before a moment that are drawn, so that it is in the middle of them, and all of them. */
const BEFORE = 3, FRAMES = 7

/** Draw a moment. `first` and `end` are the frames of its shot: the next shot is another picture. */
async function measure(costs: FrameCosts, index: number, first: number, end: number, shared: number | null): Promise<Measured> {
    const { plan } = costs.chosen
    const start = Math.max(first, Math.min(index, end - FRAMES)), alone = (await costs.draw(start, 1))[0]!
    const cold = alone.compile > COLD, once = lanesOf([alone], costs.threads), slow = once.gpu > SLOW || once.js > SLOW
    const rows: FrameTimes[][] = []
    // Where other programs use the GPU, one more row finds more often a moment when they do not.
    for (let row = 0; row < (slow ? 1 : (shared ?? 0) > GPU_SHARED ? 3 : 2) && start + 2 + row * 2 < end; row++) rows.push(await costs.draw(start + 1 + row * 2, 2))
    // A shot of one or two frames has no row, and a second time of its first frame has no programs to compile.
    if (rows.length === 0 && cold) rows.push(await costs.draw(start, 1))
    if (!cold) rows.unshift([alone])
    return { time: plan.from + start / plan.fps, rows, first: alone, shared, ...usedOf(rows, costs.threads, alone.read) }
}

/**
 * The frames that say what a frame takes. Where a frame shows a picture that the frame before it drew, a render does not
 * draw it again, so the frame behind counts and the first one is a thing of one time. Where that is so in some rows only,
 * the film starts or stops there, and the rows that move count.
 */
export function usedOf(rows: FrameTimes[][], threads: number, read: number): Pick<Measured, 'used' | 'lanes' | 'still' | 'resting' | 'once'> {
    const pairs = rows.filter((row) => row.length > 1), rests = (row: readonly FrameTimes[]) => row.length > 1 && (row[1]!.same || row[1]!.resting.length > 0)
    const all = pairs.length > 0 && pairs.every(rests), used = all ? pairs.map((row) => row.slice(1)) : rows.filter((row) => !rests(row))
    const of = (row: readonly FrameTimes[]) => slowest(lanesOf(row, threads, read), null).ms
    return {
        used, lanes: used.map((row) => lanesOf(row, threads, read)), still: all && pairs.every((row) => row[1]!.same),
        resting: all ? [...new Set(pairs.flatMap((row) => row[1]!.resting))] : [], once: all ? Math.max(0, Math.min(...pairs.map((row) => of(row.slice(0, 1)) - of(row.slice(1))))) : 0,
    }
}

// ── The machine ─────────────────────────────────────────────────────────────

/** The part of the time in which other programs use the GPU. Ask while this program draws nothing. Null where the system does not say it. */
async function gpuBusy(ms: number): Promise<{ share: number; programs: { name: string; share: number }[] } | null> {
    const before = await gpuUsers(), started = performance.now()
    if (!before) return null
    await new Promise((resolve) => setTimeout(resolve, ms))
    const after = await gpuUsers(), over = performance.now() - started
    if (!after) return null
    const others = gpuUseBetween(before, after)
    return { share: Math.min(1, others.reduce((sum, one) => sum + one.ms, 0) / over), programs: others.map((one) => ({ name: one.name, share: one.ms / over })) }
}

/** Milliseconds that the encoder takes: for a new frame, and for a repeat of the frame before. Null without an encoder. */
export interface EncoderMs { frame: number; repeat: number }

/** Time short encodes of frames that are there. `repeats`: a moment is still, so the time of a repeat counts. */
export async function encoderMs(plan: FilmMoviePlan, frames: readonly Uint8Array[], options: FilmCostOptions, repeats: boolean): Promise<EncoderMs | null> {
    if (frames.length === 0) return null
    const folder = await mkdtemp(join(tmpdir(), 'vizmatic-cost-')), count = Math.max(16, frames.length)
    const encode = async (length: number, frame: (index: number) => Uint8Array, repeat?: () => boolean): Promise<number> => {
        const started = performance.now()
        await renderRgbaVideo(({ index }) => Promise.resolve(frame(index)), {
            width: plan.width, height: plan.height, fps: plan.fps, duration: length * 1000 / plan.fps, outputPath: join(folder, `cost-${length}.${plan.codec === 'vp9' ? 'webm' : 'mp4'}`),
            ...(repeat ? { frameIsRepeat: repeat } : {}), ...movieEncoder(plan, options), signal: options.signal,
        })
        return performance.now() - started
    }
    try {
        let full = 0
        await encode(3 * count, (index) => {
            // From here on, the encoder has started and its buffers are full.
            if (index === count) full = performance.now()
            return frames[index % frames.length]!
        })
        const frame = (performance.now() - full) / (2 * count)
        if (!repeats) return { frame, repeat: frame }
        // A repeat waits for nothing, so the end of a long and of a short encode says what it takes.
        const same = () => frames[0]!, short = await encode(40, same, () => true), long = await encode(160, same, () => true)
        return { frame, repeat: Math.min(frame, Math.max(0, long - short) / 120) }
    } catch (error) {
        if (options.signal?.aborted) throw error
        return null
    } finally {
        await rm(folder, { recursive: true, force: true })
    }
}

// ── The whole film ──────────────────────────────────────────────────────────

const NOTHING = new Uint8Array(0)
/** Bytes of frames that are kept for the encoder. */
const KEPT = 256 * 1024 * 1024
/** How long the command looks at the GPU before each moment, in milliseconds. */
const LOOK = 250

/** Measure what the frames of a film cost. */
export async function filmCost(film: CompiledFilm, options: FilmCostOptions = {}): Promise<FilmCost> {
    const { times, every, mostCost, signal } = options
    // The choice of 'auto' draws many frames two times, so it is no part of this.
    const choosing = performance.now(), chosen = await chooseFilmMovie(film, { ...options, backend: options.backend === 'gpu' ? 'gpu' : 'cpu' })
    const { plan } = chosen, costs = FrameCosts.open(film, chosen, options)
    try {
        const shots = costShots(film, plan.from, plan.to), moments = times && times.length > 0 ? [...times] : costMoments(shots, every)
        for (const time of moments) if (time < plan.from - 1e-6 || time > plan.to + 1e-6) throw new Error(`--frame ${time} is not in the film, which is from ${plan.from.toFixed(2)} s to ${plan.to.toFixed(2)} s here.`)
        const measured: Measured[] = [], busy: NonNullable<Awaited<ReturnType<typeof gpuBusy>>>[] = [], kept: Uint8Array[] = []
        const byHand = times !== undefined && times.length > 0
        // The choice of the GPU renderer opens its page and compiles its programs.
        let startMs = chosen.gpu ? performance.now() - choosing : 0
        const start = async () => {
            if (costs.device) return
            const started = performance.now()
            await costs.start()
            startMs += performance.now() - started
        }
        for (const [done, time] of moments.entries()) {
            options.onMoment?.(done, moments.length)
            const at = Math.min(plan.count - 1, Math.max(0, Math.round((time - plan.from) * plan.fps))), index = byHand ? at : at - BEFORE
            const part = shots.find(({ to }) => plan.from + at / plan.fps < to - 1e-6), frameOf = (seconds: number) => Math.max(0, Math.min(plan.count, Math.round((seconds - plan.from) * plan.fps)))
            // A moment that the author chose starts where the author says.
            const first = part && !byHand ? frameOf(part.from) : byHand ? at : 0, end = Math.max(first + 1, part ? frameOf(part.to) : plan.count)
            if (film.drawsOnGpu || chosen.gpu) await start()
            let seen = costs.device ? await gpuBusy(LOOK) : null, one = await measure(costs, index, first, end, seen?.share ?? null)
            // A drawing can make the first GPU picture of the film. Then the page opened in the middle of the frame.
            if (!costs.device && one.first.frames.some((frame) => frame.gpu)) {
                await start()
                seen = await gpuBusy(LOOK)
                one = await measure(costs, index, first, end, seen?.share ?? null)
            }
            if (seen) busy.push(seen)
            measured.push(one)
            for (const frame of [one.first, ...one.rows.flat()]) {
                if (frame !== one.first && (kept.length + 1) * frame.pixels.byteLength <= KEPT) kept.push(frame.pixels)
                // A frame can hold megabytes of numbers. The last row is for what to try first.
                frame.pixels = NOTHING
                if (!one.rows[one.rows.length - 1]!.includes(frame)) frame.frames = []
            }
        }
        options.onMoment?.(moments.length, moments.length)
        const encoder = await encoderMs(plan, kept, options, measured.some(({ still }) => still)), load = loadavg()[0]!, cores = availableParallelism(), drawn = new Set<string>()
        const named = measured.map((one) => {
            const made = momentOf(one, encoder, shots), part = shots.indexOf(partAt(shots, made.time)!), keys = one.resting.length > 0 ? one.resting : [`still ${part}`]
            // A picture at rest is drawn one time in the film, so the first moment that has it has its time.
            const fresh = keys.some((key) => !drawn.has(key))
            for (const key of keys) drawn.add(key)
            return { ...made, once: fresh ? made.once : 0, sure: sureOf(made, costs.software, load > cores * BUSY_CORES) }
        })
        const whole = byHand ? undefined : estimate(shots, named, plan, startMs + (options.compileMs ?? 0))
        const tooSlow = mostCost === undefined ? [] : named.filter(({ seconds }) => seconds > mostCost), over = tooSlow.length
        const mean = busy.length > 0 ? busy.reduce((sum, { share }) => sum + share, 0) / busy.length : null
        const programs = new Map<string, number>()
        for (const { programs: list } of busy) for (const { name, share } of list) programs.set(name, (programs.get(name) ?? 0) + share / busy.length)
        return {
            width: plan.width, height: plan.height, fps: plan.fps, quality: plan.quality, backend: plan.backend, ...(costs.device ? { device: costs.device, software: costs.software } : {}),
            from: plan.from, to: plan.to, frames: plan.count,
            moments: [...named].sort((a, b) => b.seconds - a.seconds), shots: whole?.shots ?? [], ...(whole ? { render: whole.render } : {}),
            hints: await hintsOf({ costs, busy: async () => (await gpuBusy(LOOK))?.share ?? 0 }, measured, named, signal),
            machine: { gpuBusy: mean, programs: [...programs].map(([name, share]) => ({ name, share })).sort((a, b) => b.share - a.share).slice(0, 4), load, cores },
            ...(mostCost === undefined ? {} : { mostCost }), over, unsure: tooSlow.filter(({ sure }) => !sure).length, ok: over === 0,
        }
    } finally {
        await costs.close()
    }
}

/** With more threads than this for each core, a thread waits for one. */
const BUSY_CORES = 1.25

/** Can other programs make this time? What limits the moment says which ones. */
export function sureOf({ limit, gpuShared }: Pick<CostMoment, 'limit' | 'gpuShared'>, software: boolean, crowded: boolean): boolean {
    if (limit === 'GPU') return !software && (gpuShared ?? 0) <= GPU_SHARED
    // The main thread has a clock that does not count the time of other programs.
    return !crowded || (hasThreadClock && (limit === 'JavaScript' || limit === 'marks'))
}

const partAt = (shots: readonly CostShot[], time: number): CostShot | undefined => shots.filter((shot) => shot.from <= time + 1e-6).pop()

/** A short name of a picture: the name that the film gave, or what it is. */
export const pictureName = (name: string): string => /^shader '(.*)'$/.exec(name)?.[1] ?? name

function momentOf({ time, used, lanes: each, first, still, resting, once, shared }: Measured, encoders: EncoderMs | null, shots: readonly CostShot[]): Omit<CostMoment, 'sure'> {
    const frames = used.flat(), shown = frames[frames.length - 1]!, low = (of: (frame: FrameTimes) => number) => Math.min(...frames.map(of)), lanes = lowest(each)
    const encoder = encoders === null ? null : still ? encoders.repeat : encoders.frame, { limit, ms } = slowest(lanes, encoder)
    const walls = each.map((row) => Math.max(ms, slowest(row, encoder).ms, row.busy)).sort((a, b) => a - b), part = partAt(shots, time)
    const spent = new Map<string, { who: string; what: string; seconds: number }>()
    for (const { who, what, ms: took } of shown.spent) {
        const known = spent.get(`${who} ${what}`) ?? { who, what, seconds: 0 }
        known.seconds += took / 1000
        spent.set(`${who} ${what}`, known)
    }
    // One picture after the other has its own time only in the first frame, which is drawn alone.
    const all = first.pictures.reduce((sum, one) => sum + one.gpu, 0), rests = (name: string) => (still || resting.length > 0) && !frames.some((frame) => frame.pictures.some((picture) => picture.name === name))
    const pictures = new Map<string, CostPicture>()
    for (const one of first.pictures.length >= shown.pictures.length ? first.pictures : shown.pictures) {
        const name = pictureName(one.name), known = pictures.get(name)
        if (known) known.share += all > 0 ? one.gpu / all : 0
        else pictures.set(name, { name, width: one.width, height: one.height, samples: one.samples, of: one.of, most: one.most, share: all > 0 ? one.gpu / all : 0, rests: rests(one.name) })
    }
    return {
        time, ...(part?.name === undefined ? {} : { shot: part.name }), scene: part?.scene ?? '', seconds: ms / 1000, now: walls[(walls.length - 1) >> 1]! / 1000, high: walls[walls.length - 1]! / 1000, limit,
        gpu: Math.max(lanes.gpu, lanes.paint) / 1000, javascript: low((f) => f.js + f.pack + f.build) / 1000, transfer: low((f) => f.decode + f.submit + f.rest) / 1000 + Math.min(first.read, low((f) => f.read)) / 1000,
        marks: low((f) => f.marks + f.raster) / 1000, encoder: encoder === null ? null : encoder / 1000, still, compile: first.compile / 1000, once: once / 1000,
        pictures: [...pictures.values()].sort((a, b) => b.share - a.share),
        spent: [...spent.values()].sort((a, b) => b.seconds - a.seconds).slice(0, 4), megabytes: low((f) => f.bytes) / 1024 ** 2, gpuShared: shared,
    }
}

/** The render of the whole film in one process: each shot takes the mean of its moments. */
export function estimate(shots: readonly CostShot[], moments: readonly CostMoment[], plan: Pick<FilmMoviePlan, 'fps' | 'count'>, startMs: number): { shots: FilmCost['shots']; render: NonNullable<FilmCost['render']> } {
    const mean = (list: readonly CostMoment[], of: (moment: CostMoment) => number) => list.reduce((sum, moment) => sum + of(moment), 0) / list.length
    const inside = (shot: CostShot) => moments.filter(({ time }) => time >= shot.from - 1e-6 && time < shot.to - 1e-6)
    const limits: Partial<Record<CostLimit, number>> = {}
    const costed = shots.map((shot) => {
        const own = inside(shot)
        // A shot with no moment is like the others that show the same.
        const alike = own.length > 0 ? own : shots.filter((other) => other.pictures.join() === shot.pictures.join()).flatMap(inside)
        const list = alike.length > 0 ? alike : moments, frames = (shot.to - shot.from) * plan.fps
        for (const moment of list) limits[moment.limit] = (limits[moment.limit] ?? 0) + moment.seconds * frames / list.length
        return { shot, seconds: mean(list, (moment) => moment.seconds) * frames, now: mean(list, (moment) => moment.now) * frames }
    })
    const start = startMs / 1000 + moments.reduce((sum, { compile, once }) => sum + compile + once, 0)
    const seconds = costed.reduce((sum, one) => sum + one.seconds, 0), now = costed.reduce((sum, one) => sum + one.now, 0)
    for (const limit of Object.keys(limits) as CostLimit[]) limits[limit]! /= seconds || 1
    return {
        shots: costed.map(({ shot, seconds: own }) => ({ ...shot, seconds: own, share: seconds > 0 ? own / seconds : 0 })).sort((a, b) => b.seconds - a.seconds),
        render: { seconds: seconds + start, now: now + start, start, frame: seconds / plan.count, limits },
    }
}

// ── What to try first ───────────────────────────────────────────────────────

/** Pictures that get hints, and a frame that is fast enough to get none, in seconds. */
const HINTED = 3, FAST = 0.25

const isShader = (picture: GpuPicture): picture is GpuPicture<ShaderData> => picture.painter === 'shader'

/** What draws the trials, and what looks at the GPU. */
export interface Trials {
    readonly costs: Pick<FrameCosts, 'draw' | 'frame' | 'threads'> & { readonly chosen: { readonly plan: Pick<FilmMoviePlan, 'from' | 'fps' | 'motionBlur'> } }
    busy(): Promise<number>
}

/** The picture with at most this many samples. */
function withSamples(picture: GpuPicture, film: number): GpuPicture {
    const { adapts: own, ...rest } = picture, low = Math.min(own?.least ?? 4, film)
    return { ...rest, key: `${picture.key} ${film} samples`, samples: { ...picture.samples, film }, ...(own && film >= 8 && low < film ? { adapts: { ...own, least: low, most: film } } : {}) }
}

/** What to try first for the slowest pictures. Each sentence says what was measured here. */
export async function hintsOf(trials: Trials, measured: readonly Pick<Measured, 'rows' | 'time'>[], moments: readonly CostMoment[], signal?: AbortSignal): Promise<CostHint[]> {
    const hints: CostHint[] = [], told = new Set<string>(), tried = new Set<string>()
    for (const moment of [...moments].sort((a, b) => b.seconds - a.seconds)) {
        if (told.size >= HINTED || moment.seconds < FAST) break
        if (moment.still || (moment.limit !== 'GPU' && moment.limit !== 'JavaScript')) continue
        const one = measured[moments.indexOf(moment)]!, top = moment.pictures.find(({ rests }) => !rests), name = top?.name ?? 'the marks'
        const say = (text: string) => hints.push({ picture: name, ...(moment.shot === undefined ? {} : { shot: moment.shot }), scene: moment.scene, time: moment.time, text })
        try {
            const { plan } = trials.costs.chosen, last = one.rows[one.rows.length - 1]!, shown = last.find((frame) => !frame.same) ?? last[0]!, index = Math.round((shown.time - plan.from) * plan.fps)
            // The page of the GPU renderer builds the frames of the film, so this process has none of them yet.
            const own = shown.frames.length > 0 ? null : await trials.costs.frame(index), frames = own ? [own.frame] : shown.frames
            const picture = frames.flatMap((frame) => gpuPicturesOf(frame.ops)).find((each) => pictureName(each.name) === name)
            // Two pictures with one name are two pictures, and two shots with one GLSL are one.
            const key = `${moment.limit} ${name} ${picture && isShader(picture) ? picture.data.glsl : ''}`
            if (told.has(key)) continue
            told.add(key)
            if (moment.limit === 'JavaScript') scriptHints(one, moment, own?.spent).forEach(say)
            else if (picture && isShader(picture)) for (const text of await gpuHints(trials, picture, top!, index, tried)) say(text)
        } catch (error) {
            signal?.throwIfAborted()
            // The numbers of the report are there, also when a trial of one picture fails.
            say(`what to try was not measured: ${(error as Error).message.split('\n')[0]}`)
        }
    }
    return hints
}

/** A part of the samples and of the time that is larger than the error. The same picture took up to 15% more or less from one row to the next. */
const CLEAR = 0.15
/** Places with steps that are tried for one picture, each one a program to compile, and how often each is drawn. */
const TRIED = 3, TURNS = 2

async function gpuHints({ costs, busy }: Trials, picture: GpuPicture<ShaderData>, own: CostPicture, index: number, tried: Set<string>): Promise<string[]> {
    const say: string[] = [], { motionBlur } = costs.chosen.plan, { glsl } = picture.data
    const only = (change: (picture: GpuPicture<ShaderData>) => GpuPicture) => (each: GpuPicture) => (isShader(each) && each.name === picture.name && each.data.glsl === glsl ? change(each) : each)
    // The same picture has the same samples, whatever else the GPU does. So this needs one frame.
    if (own.of >= 8 && motionBlur === 1) {
        const film = Math.max(4, Math.round(Math.max(own.of, own.most) / 2)), [frame] = await costs.draw(index, 1, only((each) => withSamples(each, film)))
        const drawn = frame!.pictures.find((each) => pictureName(each.name) === own.name)!.samples, less = 1 - drawn / own.samples
        const now = `it draws ${own.samples.toFixed(1)} samples of ${own.most > own.of ? `${own.of} to ${own.most}` : own.of}. With ${film} at the most it draws ${drawn.toFixed(1)}`
        say.push(less > CLEAR ? `${now}, which is ${Math.round(less * 100)}% fewer samples, with more noise where it has much.` : `${now}, so the samples are not what to change.`)
    }
    const places: GlslSteps[] = []
    if (tried.has(glsl)) return say
    tried.add(glsl)
    const found = glslSteps(glsl).slice(0, TRIED), list = (some: readonly GlslSteps[]) => some.map((place) => place.say).join(', ')
    if (found.length === 0) return say
    // With other programs at the GPU, a time says nothing about a change of some percent.
    const blind = (some: readonly GlslSteps[]) => [...say, `${list(some)}. What fewer bring is not measured, because other programs use the GPU.`]
    if (await busy() > GPU_SHARED) return blind(found)
    const change = (place: GlslSteps | null) => only((each) => (place ? { ...each, key: `${each.key} ${place.say}`, data: { ...each.data, glsl: place.halved } } : each))
    for (const place of found) {
        // With half of its steps, a text of an author can be wrong, and then it says nothing.
        const fits = await costs.draw(index, 1, change(place)).then(() => true, (error: Error) => {
            if (error.name !== 'GpuPictureError') throw error
            return false
        })
        if (fits) places.push(place)
    }
    const timed = async (place: GlslSteps | null): Promise<number> => lanesOf(await costs.draw(index, 2, change(place)), costs.threads).gpu
    // The picture as it is comes first and last in each turn, so a machine that gets faster or slower is in its times too.
    const base: number[] = [], took = places.map((): number[] => [])
    for (let turn = 0; turn < TURNS; turn++) {
        base.push(await timed(null))
        for (const [i, place] of places.entries()) took[i]!.push(await timed(place))
        base.push(await timed(null))
    }
    if (places.length === 0) return say
    if (await busy() > GPU_SHARED) return blind(places)
    const least = Math.min(...base), seconds = (time: number) => frameTime(time / 1000), none: GlslSteps[] = []
    for (const [i, place] of places.entries()) {
        // Each time of the trial is under each time of the picture as it is, by more than the error.
        if (Math.max(...took[i]!) < least && Math.min(...took[i]!) < least * (1 - CLEAR)) say.push(`${place.say}. With ${place.half} a frame takes ${seconds(Math.max(...took[i]!))} or less in place of ${seconds(least)} or more. Look at the picture with fewer.`)
        else none.push(place)
    }
    if (none.length > 0) say.push(`${list(none)}. Half of them makes no clear difference, so they are not what to change.`)
    return say
}

/** The numbers that a shader gets for each frame, and how many of them differ from one frame to the next. */
export function numbersOf(before: ShaderData, after: ShaderData): { of: number; changed: number; copies: string[] } {
    let of = 0, changed = 0
    const copies: string[] = []
    const compare = (say: string, a: Float32Array | undefined, b: Float32Array, kept: boolean) => {
        of += b.length
        if (a === b) return
        let differ = a && a.length === b.length ? 0 : b.length
        if (a && a.length === b.length) for (let i = 0; i < b.length; i++) if (a[i] !== b[i]) differ++
        changed += differ
        // A list that is the same object goes to the GPU one time.
        if (differ === 0 && kept && b.byteLength > 8192) copies.push(say)
    }
    const named = <T extends { name: string }>(list: readonly T[], name: string) => list.find((one) => one.name === name)
    for (const uniform of after.uniforms) compare(`uniform ${uniform.name}`, named(before.uniforms, uniform.name)?.values, uniform.values, false)
    for (const texture of after.textures) if (texture.kind === 'numbers') {
        const old = named(before.textures, texture.name)
        compare(`texture ${texture.name}`, old?.kind === 'numbers' ? old.array : undefined, texture.array, true)
    }
    for (const points of after.points) compare(`points ${points.name}`, named(before.points, points.name)?.at, points.at, true)
    return { of, changed, copies }
}

function scriptHints(one: Pick<Measured, 'rows'>, moment: CostMoment, spent: CostMoment['spent'] | readonly Spent[] = moment.spent): string[] {
    const say: string[] = [], last = one.rows[one.rows.length - 1]!, row = last.length > 1 && !last[1]!.same ? last : null, ms = (seconds: number) => `${Math.round(seconds * 1000)} ms`
    const sums = new Map<string, number>()
    for (const part of spent) sums.set(`${part.what} of ${pictureName(part.who)}`, (sums.get(`${part.what} of ${pictureName(part.who)}`) ?? 0) + ('seconds' in part ? part.seconds : part.ms / 1000))
    const top = [...sums].filter(([, seconds]) => seconds > moment.seconds * 0.1).sort((a, b) => b[1] - a[1]).slice(0, 4)
    if (top.length > 0) say.push(`JavaScript of one frame: ${top.map(([what, seconds]) => `${what} ${ms(seconds)}`).join(', ')}.`)
    const pack = Math.min(...one.rows.flat().filter((frame) => !frame.same).map((frame) => frame.pack)) / 1000
    if (pack > moment.seconds * 0.1) say.push(`the numbers for the GPU take ${ms(pack)} to make and to pack, ${moment.megabytes.toFixed(1)} MB for each frame.`)
    if (row) for (const picture of row[1]!.frames.flatMap((frame) => gpuPicturesOf(frame.ops))) {
        const old = row[0]!.frames.flatMap((frame) => gpuPicturesOf(frame.ops)).find((each) => each.name === picture.name)
        if (!isShader(picture) || !old || !isShader(old)) continue
        const { of, changed, copies } = numbersOf(old.data, picture.data), name = pictureName(picture.name)
        if (changed > 256) say.push(`${changed} of the ${of} numbers of ${name} change from one frame to the next.`)
        for (const copy of copies) say.push(`the ${copy} of ${name} is a new list with the same numbers in each frame. Give the same list, and it goes to the GPU one time.`)
    }
    return say
}

// ── What a person reads ─────────────────────────────────────────────────────

const ROWS = 12

/** A time of one frame, such as 1.24 s, 0.086 s or 4 ms. */
function frameTime(seconds: number): string {
    return seconds >= 1 ? `${seconds.toFixed(2)} s` : seconds >= 0.1 ? `${Math.round(seconds * 1000)} ms` : `${(seconds * 1000).toFixed(seconds >= 0.01 ? 0 : 1)} ms`
}

/** A long time, such as 2 h 41 min, 14 min, 3 min 5 s or 50 s. */
export function longTime(seconds: number): string {
    if (seconds < 90) return `${Math.round(seconds)} s`
    if (seconds < 600) return `${Math.floor(Math.round(seconds) / 60)} min ${Math.round(seconds) % 60} s`
    const minutes = Math.round(seconds / 60)
    return minutes < 90 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

/** The columns of a report, and the most that a name of a shot and the names of the pictures have of them. */
const WIDE = 100, SHOT = 16, DRAWN = 18

const cut = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text)

/** A text in lines. The lines after the first one start with the indent too. */
function wrapped(text: string, indent = ''): string[] {
    const lines: string[] = []
    let line = indent
    for (const word of text.split(' ')) {
        if (line.trim() !== '' && line.length + 1 + word.length > WIDE) {
            lines.push(line)
            line = indent
        }
        line += line.trim() === '' ? word : ` ${word}`
    }
    return [...lines, line]
}

function table(head: readonly string[], rows: readonly (readonly string[])[], left: ReadonlySet<number>): string[] {
    const widths = head.map((name, index) => Math.max(name.length, ...rows.map((row) => row[index]!.length)))
    return [head, ...rows].map((row) => row.map((cell, index) => (left.has(index) ? cell.padEnd(widths[index]!) : cell.padStart(widths[index]!))).join(' ').trimEnd())
}

/** The lines of a report. */
export function costLines(source: string, cost: FilmCost): string[] {
    const ms = (seconds: number) => (seconds < 0.0005 ? '0' : `${(seconds * 1000).toFixed(seconds < 0.01 ? 1 : 0)}`)
    const samples = ({ pictures }: CostMoment) => {
        const [one] = pictures
        return one === undefined ? '' : `${one.samples < one.most ? one.samples.toFixed(1) : one.samples}/${one.most > one.of ? `${one.of}-${one.most}` : one.of}`
    }
    const what = ({ pictures }: CostMoment) => cut(pictures.map(({ name, rests }) => (rests ? `(${name})` : name)).join(', ') || 'marks', DRAWN)
    const shared = ({ gpu, gpuShared }: CostMoment) => gpu > 0 && (gpuShared ?? 0) > GPU_SHARED
    const lines = [...wrapped(`${source}: ${cost.moments.length} moment${cost.moments.length === 1 ? '' : 's'} of ${(cost.to - cost.from).toFixed(1)} s, ${cost.width}x${cost.height}, ${cost.fps} fps, ${cost.quality}, ${cost.backend} renderer`), '']
    const say = (text: string) => lines.push('', ...wrapped(text))
    const rows = cost.moments.slice(0, ROWS).map((one) => [
        one.time.toFixed(2), cut(one.shot ?? one.scene, SHOT), `${frameTime(one.seconds)}${cost.mostCost !== undefined && one.seconds > cost.mostCost ? (one.sure ? ' !' : ' ?') : ''}`, frameTime(one.high), one.still ? 'still' : one.limit,
        `${ms(one.gpu)}${shared(one) ? '*' : ' '}`, ms(one.javascript), ms(one.transfer), ms(one.marks), samples(one), one.compile + one.once >= 0.001 ? ms(one.compile + one.once) : '', what(one),
    ])
    lines.push(...table(['at', 'shot', 'a frame', 'up to', 'limit', 'GPU ', 'JS', 'transfer', 'marks', 'samples', 'once', 'drawn'], rows, new Set([1, 4, 11])))
    if (cost.moments.length > ROWS) lines.push(`and ${cost.moments.length - ROWS} more, each ${frameTime(cost.moments[ROWS]!.seconds)} or less`)
    const fresh = cost.moments.find(({ still }) => !still), encoder = (fresh ?? cost.moments[0])?.encoder ?? null
    say(`GPU to once are milliseconds. Their work overlaps in a render, so a frame takes about as long as the slowest part.${encoder === null ? '' : ` The encoder takes ${frameTime(encoder)} for a ${fresh ? 'frame' : 'repeat of a frame'}.`}${cost.moments.some(({ pictures }) => pictures.some(({ rests }) => rests)) ? ' A picture in brackets is at rest: a render draws it one time.' : ''}${cost.moments.some(shared) ? ' * Other programs used the GPU then, so this is the most that it takes, and it can be much less.' : ''}`)
    if (cost.render) {
        const { seconds, now, start, frame, limits } = cost.render
        say(`The render with --jobs 1: about ${longTime(seconds)}${now > seconds * 1.15 ? `, and ${longTime(now)} with the work that this machine has now` : ''}. ${cost.frames} frames at ${frameTime(frame)} each, and ${longTime(start)} to start, to compile and for pictures at rest.`)
        const top: string[] = []
        let share = 0
        for (const shot of cost.shots) {
            if (share >= 0.6 || top.length === 6 || shot.share < SMALL) break
            share += shot.share
            top.push(`${shot.from.toFixed(1)}-${shot.to.toFixed(1)} s ${cut(shot.name ?? [shot.scene, shot.pictures.join('+')].filter(Boolean).join(' '), 32)} ${Math.round(shot.share * 100)}%`)
        }
        if (cost.shots.length > 1) lines.push(...wrapped(top.length > 0 ? `Most of it: ${top.join('; ')}.` : `No shot has more than ${Math.round(SMALL * 100)}% of it.`))
        const parts = (Object.entries(limits) as [CostLimit, number][]).filter(([, part]) => part >= 0.05).sort((a, b) => b[1] - a[1]), main = (limits.JavaScript ?? 0) + (limits.marks ?? 0) + (limits.transfer ?? 0)
        lines.push(...wrapped(`The slowest part: ${parts.map(([limit, part]) => `${limit} in ${Math.round(part * 100)}% of the time`).join(', ')}.${main > 0.3 && seconds > 60 ? ' Where it is JavaScript, marks or transfer, more processes are faster: --jobs auto.' : ''}`))
    }
    for (const line of machineLines(cost)) say(line)
    for (const [index, hint] of cost.hints.entries()) {
        const before = cost.hints[index - 1]
        if (index === 0) lines.push('', 'Try first:')
        if (before?.picture !== hint.picture || before.time !== hint.time) lines.push(...wrapped(`${hint.picture}, ${hint.time.toFixed(2)} s${hint.shot ?? hint.scene ? ` (${hint.shot ?? hint.scene})` : ''}`, '  '))
        lines.push(...wrapped(hint.text, '    '))
    }
    if (cost.mostCost !== undefined) say(budgetLine(cost))
    return lines
}

/** A shot with less of the render than this is not named. */
const SMALL = 0.03

/** What the budget says of a film. */
export function budgetLine({ over, unsure, mostCost }: Pick<FilmCost, 'over' | 'unsure' | 'mostCost'>): string {
    if (over === 0) return `No moment takes more than ${mostCost} s.`
    return `${over} moment${over === 1 ? ' takes' : 's take'} more than ${mostCost} s.${unsure > 0 ? ` ${unsure === over ? (over === 1 ? 'It is' : 'All of them are') : `${unsure} of them ${unsure === 1 ? 'is' : 'are'}`} not sure, because other programs or a machine with no GPU can be the reason: measure again.` : ''}`
}

/** What makes the numbers higher than the film. */
function machineLines({ machine, software, device }: FilmCost): string[] {
    const lines: string[] = software ? [`This machine has no GPU (${device}), so its processor draws the GPU pictures. With a GPU they take far less.`] : []
    if (machine.gpuBusy !== null && machine.gpuBusy > GPU_SHARED) {
        const who = machine.programs.filter(({ share }) => share > 0.02).slice(0, 3).map(({ name, share }) => `${name} ${Math.round(share * 100)}%`).join(', ')
        lines.push(`Other programs used ${Math.round(machine.gpuBusy * 100)}% of the GPU between the moments${who ? ` (${who})` : ''}. A render shares the GPU with them.`)
    }
    if (machine.load > machine.cores * 1.25) lines.push(`The machine has ${machine.cores} cores, and ${Math.round(machine.load)} threads want one. A render waits for a core, and then it takes the longer time.`)
    return lines
}

export function printFilmCost(source: string, cost: FilmCost): void {
    console.log(costLines(source, cost).join('\n'))
}
