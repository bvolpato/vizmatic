import { spawnSync } from 'child_process'
import { existsSync } from 'fs'
import { cp, mkdir, rename, stat, writeFile } from 'fs/promises'
import { cpus } from 'os'
import { basename, dirname, extname, join, relative, resolve } from 'path'
import { fileURLToPath } from 'url'
import { soundLine } from './audio-peak'
import type { FilmCompileOptions, FilmJobsOptions, JobsProgress } from './film-jobs'
import { pictureReport, type PictureOptions } from './picture-report'
import { captionsToVtt, posterTime, renderFilmFrame, renderFilmGif, renderFilmSheet, renderFilmSvg, renderFilmVideo, type FilmRenderOptions, type FilmVideoOutput, type Quality, type RenderBackend, type H264EncoderRequest } from './stage/export'
import { checkFilm, type FilmCheckOptions, type FilmCheckReport, type FilmDiagnostic } from './stage/check'
import { flatOps } from './stage/display'
import { GpuPictures } from './stage/gpu-pictures'
import { drawExamplePlates } from './stage/plates'
import { chooseSolids } from './stage/solids'
import { LOOKS, type LookName } from './stage/look'
import { FILM_TEMPLATES } from './stage/templates'
import { PART_RECORDS } from './parts/records'
import { TABLETOP_RECORDS } from './tabletop/records'
import { FILM_OBJECTS } from './stage/catalog'
import { LOOK_WORDS } from './catalog/families'
import { isFilm, isSuspend, type CompiledFilm, type FilmDefinition } from './stage/stage'
import * as stageApi from './stage/index'
import { HARDWARE_H264_ENCODERS, probeAvailableH264Encoders, resolveH264Encoder, type VideoFrameInfo } from './video'
import { rememberGpuSource } from './stage/gpu-source'
import { defaultPoolSize } from './stage/raster'

export type FilmFormat = 'mp4' | 'webm' | 'gif' | 'png' | 'svg'

const FORMATS: readonly FilmFormat[] = ['mp4', 'webm', 'gif', 'png', 'svg']
const QUALITIES: readonly Quality[] = ['draft', 'standard', 'high', 'master']

export interface FilmArgs {
    inputs: string[]
    outDir: string
    looks: LookName[]
    fps?: number
    width?: number
    quality: Quality
    /** Turn the dither of the bloom on or off. Without it, the quality and the format decide. */
    dither?: boolean
    motionBlur?: number
    shutter?: number
    from?: number
    to?: number
    frames: number[]
    /** Write stills at this interval, in seconds, across the film or its range. */
    every?: number | 'shot'
    /** Join the stills into contact sheets, in place of one file for each. */
    sheet: boolean
    /** Write the marks of the scenes for the sound to this file, and render nothing. */
    marks?: string
    /** Tiles in a row of a contact sheet. */
    columns?: number
    /** Measure what the frames cost, and write nothing. */
    cost: boolean
    /** The most seconds that a frame may take. */
    mostCost?: number
    poster: boolean
    formats: FilmFormat[]
    workers?: number
    /** Render an MP4 in parts, in this many processes at a time. */
    jobs?: number | 'auto'
    backend?: RenderBackend
    /** Who draws the solids. */
    solids?: 'cpu' | 'gpu'
    encoder?: H264EncoderRequest
    /** The name of the output files and of the manifest, in place of the name of the film file. For one film only. */
    name?: string
    audioPath?: string
    /** Hold the true peak of the sound after its codec here, in dBFS. */
    audioPeak?: number
    ffmpegPath?: string
    background?: string | null
    json: boolean
}

export interface FilmOutputRecord {
    format: FilmFormat
    path: string
    look: string
    width: number
    height: number
    bytes: number
    time?: number
    /** For a contact sheet: the time of each tile, in reading order. */
    times?: number[]
    columns?: number
    rows?: number
    frameCount?: number
    fps?: number
    duration?: number
    codec?: string
    quality?: Quality
    motionBlur?: number
    workers?: number
    /** For a movie that was made in parts: the processes, and the parts. */
    jobs?: number
    parts?: number
    renderSeconds?: number
    renderFps?: number
    backend?: 'cpu' | 'gpu'
    backendReason?: string
    gpuDevice?: string
    gpuPrecision?: 'half-float' | 'byte'
    /** Who drew the solids, for a film that has some, and why. */
    solids?: 'cpu' | 'gpu'
    solidsReason?: string
    encoder?: string
    /** The true peak of the sound after its codec, in dBFS, and the decibels that were taken from the sound for it. */
    truePeak?: number
    soundLowered?: number
}

export interface FilmManifestEntry {
    name: string
    source: string
    title: string
    duration: number
    fps: number
    width: number
    height: number
    chapters: readonly { title: string; time: number }[]
    /** The shots of the film, with their names and their times, when it has any. */
    shots?: CompiledFilm['shots']
    captions?: string
    outputs: FilmOutputRecord[]
}

export type FilmLoader = (file: string) => Promise<unknown>

export function isLookName(value: string): value is LookName {
    return Object.hasOwn(LOOKS, value)
}

function requireValue(args: readonly string[], index: number, name: string): string {
    const value = args[index + 1]
    if (value === undefined || value.startsWith('--')) throw new Error(`${name} requires a value`)
    return value
}

function positiveNumber(value: string, name: string): number {
    const parsed = Number(value)
    if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`${name} must be a positive number, but received ${value}`)
    return parsed
}

function positiveInteger(value: string, name: string): number {
    const parsed = positiveNumber(value, name)
    if (!Number.isInteger(parsed)) throw new Error(`${name} must be a whole number, but received ${value}`)
    return parsed
}

function parseLooks(value: string): LookName[] {
    const looks = value.split(',').map((item) => item.trim()).filter(Boolean)
    for (const look of looks) {
        if (!isLookName(look)) throw new Error(`Unknown look ${JSON.stringify(look)}. Run "vizmatic looks" to see all looks: ${Object.keys(LOOKS).join(', ')}.`)
    }
    if (looks.length === 0) throw new Error('--look requires at least one look')
    return looks as LookName[]
}

/** Who draws the solids. */
export function parseSolids(value: string): 'cpu' | 'gpu' {
    if (value !== 'cpu' && value !== 'gpu') throw new Error(`--solids must be cpu or gpu, but received ${value}. Without it, the GPU of a browser draws the solids where there is one`)
    return value
}

function parseRange(value: string): { from?: number; to?: number } {
    const match = /^([\d.]*):([\d.]*)$/.exec(value)
    if (!match || (!match[1] && !match[2])) throw new Error(`--range needs start:end in seconds, such as 3:8 or 3: or :8, but received ${value}`)
    const from = match[1] ? Number(match[1]) : undefined
    const to = match[2] ? Number(match[2]) : undefined
    if ((from !== undefined && !Number.isFinite(from)) || (to !== undefined && !Number.isFinite(to))) throw new Error(`--range has an invalid number: ${value}`)
    if (from !== undefined && to !== undefined && to <= from) throw new Error(`--range must end after it starts, but received ${value}`)
    return { from, to }
}

export function parseFilmArgs(argv: readonly string[]): FilmArgs {
    const args: FilmArgs = {
        inputs: [], outDir: 'dist/films', looks: [], quality: 'standard', frames: [], sheet: false, cost: false, poster: false, formats: [], json: false,
    }
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i]!
        switch (arg) {
            case '--out': args.outDir = requireValue(argv, i++, arg); break
            case '--look': args.looks = parseLooks(requireValue(argv, i++, arg)); break
            case '--fps': args.fps = positiveInteger(requireValue(argv, i++, arg), arg); break
            case '--width': args.width = positiveInteger(requireValue(argv, i++, arg), arg); break
            case '--motion-blur': args.motionBlur = positiveInteger(requireValue(argv, i++, arg), arg); break
            case '--shutter': args.shutter = positiveNumber(requireValue(argv, i++, arg), arg); break
            case '--dither': args.dither = true; break
            case '--no-dither': args.dither = false; break
            case '--workers': args.workers = positiveInteger(requireValue(argv, i++, arg), arg); break
            case '--jobs': {
                const value = requireValue(argv, i++, arg)
                if (value !== 'auto' && !/^[1-9]\d*$/.test(value)) throw new Error(`--jobs is auto, or how many processes render the movie at a time, such as 4, but received ${value}`)
                args.jobs = value === 'auto' ? value : Number(value)
                break
            }
            case '--backend': {
                const value = requireValue(argv, i++, arg) as RenderBackend
                if (!['auto', 'cpu', 'gpu'].includes(value)) throw new Error('--backend must be auto, cpu or gpu')
                args.backend = value
                break
            }
            case '--solids': args.solids = parseSolids(requireValue(argv, i++, arg)); break
            case '--encoder': {
                const value = requireValue(argv, i++, arg) as H264EncoderRequest
                const valid = ['auto', 'libx264', ...HARDWARE_H264_ENCODERS]
                if (!valid.includes(value)) throw new Error('--encoder must be auto, libx264, nvenc, videotoolbox, vaapi, qsv or amf')
                args.encoder = value
                break
            }
            case '--audio': args.audioPath = requireValue(argv, i++, arg); break
            case '--audio-peak': {
                const value = requireValue(argv, i++, arg), peak = Number(value)
                if (!Number.isFinite(peak) || peak > 0 || peak < -20) throw new Error(`--audio-peak is the highest true peak of the sound in dBFS, from -20 to 0, such as -1.5, but received ${value}`)
                args.audioPeak = peak
                break
            }
            case '--name': {
                const value = requireValue(argv, i++, arg)
                if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)) throw new Error(`--name is the name of the output files, with letters, digits, dots, hyphens and underscores and no folder, but received ${JSON.stringify(value)}`)
                args.name = value
                break
            }
            case '--ffmpeg': args.ffmpegPath = requireValue(argv, i++, arg); break
            case '--background': {
                const value = requireValue(argv, i++, arg)
                args.background = value === 'none' || value === 'transparent' ? null : value
                break
            }
            case '--poster': args.poster = true; break
            case '--json': args.json = true; break
            case '--quality': {
                const value = requireValue(argv, i++, arg) as Quality
                if (!QUALITIES.includes(value)) throw new Error(`--quality must be one of ${QUALITIES.join(', ')}, but received ${value}`)
                args.quality = value
                break
            }
            case '--range': Object.assign(args, parseRange(requireValue(argv, i++, arg))); break
            case '--frame': {
                for (const part of requireValue(argv, i++, arg).split(',')) {
                    const time = Number(part)
                    if (!Number.isFinite(time) || time < 0) throw new Error(`--frame needs times in seconds, but received ${part}`)
                    args.frames.push(time)
                }
                break
            }
            case '--every': {
                const every = requireValue(argv, i++, arg)
                args.every = every === 'shot' ? every : positiveNumber(every, arg)
                break
            }
            case '--sheet': args.sheet = true; break
            case '--marks': args.marks = requireValue(argv, i++, arg); break
            case '--cost': args.cost = true; break
            case '--most-cost': args.mostCost = positiveNumber(requireValue(argv, i++, arg), arg); break
            case '--columns': args.columns = positiveInteger(requireValue(argv, i++, arg), arg); break
            case '--format': {
                for (const part of requireValue(argv, i++, arg).split(',')) {
                    const format = part.trim() as FilmFormat
                    if (!FORMATS.includes(format)) throw new Error(`--format must list ${FORMATS.join(', ')}, but received ${part}`)
                    if (!args.formats.includes(format)) args.formats.push(format)
                }
                break
            }
            default:
                if (arg.startsWith('--')) throw new Error(`Unknown option for vizmatic film: ${arg}`)
                args.inputs.push(arg)
        }
    }
    if (args.inputs.length === 0) throw new Error('vizmatic film needs a film file, such as: vizmatic film ./intro.ts --out dist/films')
    if (args.every !== undefined && args.frames.length > 0) throw new Error('Use --frame or --every, not both: --frame lists times, and --every samples the film at an interval.')
    if (args.columns !== undefined && !args.sheet) throw new Error('--columns sets the width of a contact sheet, so it needs --sheet.')
    if (args.marks !== undefined && args.inputs.length !== 1) throw new Error('--marks writes the marks of one film, so it needs one film file.')
    if (args.mostCost !== undefined && !args.cost) throw new Error('--most-cost is the most seconds that a frame may take, so it needs --cost.')
    if (args.cost && (args.sheet || args.poster || args.formats.length > 0 || args.marks !== undefined)) throw new Error('--cost measures frames and writes no file, so it takes no --format, --sheet, --poster or --marks.')
    if (args.cost && args.jobs !== undefined) throw new Error('--cost measures the render in one process. Leave --jobs out: the report says what limits each shot, and more processes help a shot that JavaScript limits.')
    if (args.cost && args.looks.length > 1) throw new Error('--cost measures one look. Give one, such as --look midnight.')
    if (args.name !== undefined && args.inputs.length !== 1) throw new Error('--name names the output of one film, so it needs one film file.')
    return args
}

/** The film a module exports, if any. A CommonJS-loaded module nests its default one level down. */
export function filmFromModule(mod: unknown): FilmDefinition | undefined {
    const top = mod as { default?: { default?: unknown }; film?: unknown } | undefined
    for (const candidate of [top?.default, top?.default?.default, top?.film]) {
        if (isFilm(candidate)) return candidate
    }
    return undefined
}

/** Load a module and return its film, with a clear message for the common mistakes. */
export async function loadFilmDefinition(file: string, load: FilmLoader): Promise<FilmDefinition> {
    const shown = relative(process.cwd(), file)
    const loaded = await load(file).catch((error: unknown) => {
        // Only require() refuses a file URL, and only a CommonJS file calls it. So this error does not mean that a
        // file is missing: the film was loaded as CommonJS, and the cause is the package.json beside it.
        if (error instanceof Error && /Cannot find module 'file:\/\//.test(error.message)) {
            throw new Error(`${shown} was loaded as CommonJS, because the package.json beside it has no "type": "module". A film is an ES module. Add "type": "module" to the package.json beside the film.`)
        }
        throw error
    })
    const candidate = filmFromModule(loaded)
    if (candidate) return candidate
    throw new Error(`${shown} must export a film as its default export: export default film({ title: 'Intro' }, (s) => { ... })`)
}

function formatClock(seconds: number): string {
    const whole = Math.max(0, Math.round(seconds))
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`
    return `${(bytes / 1024 ** 2).toFixed(1)} MB`
}

/** One live line on a terminal. Plain periodic lines for logs, so CI output stays readable. */
function progressReporter(label: string, quiet: boolean): { update: (frame: VideoFrameInfo) => void; done: () => number } {
    const started = performance.now()
    const live = process.stderr.isTTY === true
    let lastPrint = 0
    let lastDecile = -1
    return {
        update(frame) {
            if (quiet) return
            const now = performance.now()
            const completed = frame.index + 1
            const finished = completed === frame.count
            if (live && !finished && now - lastPrint < 80) return
            lastPrint = now
            const elapsed = (now - started) / 1000
            const fps = completed / Math.max(elapsed, 1e-3)
            const remaining = (frame.count - completed) / Math.max(fps, 1e-3)
            const percent = Math.floor((completed / frame.count) * 100)
            const line = `${label}  frame ${completed}/${frame.count}  ${percent}%  ${fps.toFixed(1)} fps  ETA ${formatClock(remaining)}`
            if (live) {
                process.stderr.write(`\r\x1b[2K${line}`)
            } else {
                const decile = Math.floor(percent / 10)
                if (decile !== lastDecile) {
                    lastDecile = decile
                    process.stderr.write(`${line}\n`)
                }
            }
        },
        done() {
            if (!quiet && live) process.stderr.write('\r\x1b[2K')
            return (performance.now() - started) / 1000
        },
    }
}

/** One line for all the processes of a movie in parts. The time that is left follows the cost of the frames, because the heavy parts come first. */
function jobsReporter(label: string, quiet: boolean): (progress: JobsProgress) => void {
    const started = performance.now()
    const live = process.stderr.isTTY === true
    let lastPrint = 0
    let lastDecile = -1
    return ({ done, count, share, jobs, partsDone, parts }) => {
        if (quiet) return
        const now = performance.now()
        if (live && done < count && now - lastPrint < 80) return
        lastPrint = now
        const elapsed = (now - started) / 1000
        const percent = Math.floor((done / count) * 100)
        const left = share > 0.01 ? `  ETA ${formatClock(elapsed / share - elapsed)}` : ''
        const line = `${label}  frame ${done}/${count}  ${percent}%  ${(done / Math.max(elapsed, 1e-3)).toFixed(1)} fps${left}  part ${partsDone}/${parts}  ${jobs} job${jobs === 1 ? '' : 's'}`
        if (live) process.stderr.write(`\r\x1b[2K${line}`)
        else if (Math.floor(percent / 10) !== lastDecile) {
            lastDecile = Math.floor(percent / 10)
            process.stderr.write(`${line}\n`)
        }
    }
}

function frameStamp(time: number): string {
    return `t${time.toFixed(3).padStart(7, '0')}`
}

/** Rows of one contact sheet. A longer list of times continues on the next sheet. */
const SHEET_ROWS = 6
/** Tiles of a contact sheet when no times and no interval are given. */
const SHEET_DEFAULT_TILES = 12

/** The times of the stills: the ones listed, or samples of the film or its range. */
function stillTimes(compiled: CompiledFilm, args: FilmArgs): number[] {
    if (args.frames.length > 0) return args.frames
    if (args.every === undefined && !args.sheet) return []
    const from = Math.max(0, args.from ?? 0), to = Math.min(compiled.duration, args.to ?? compiled.duration)
    if (!(to > from)) throw new Error(`The range ${from}:${to} is empty. The film is ${compiled.duration.toFixed(2)} seconds long.`)
    const times: number[] = []
    if (args.every === 'shot') {
        // The middle of each shot, where its picture is whole.
        for (const { start, end } of compiled.shots ?? []) if (end > from && start < to) times.push(Math.round((Math.max(from, start) + Math.min(to, end)) / 2 * 1000) / 1000)
        if (times.length === 0) throw new Error('--every shot writes a still of each shot, and the film has no shots there. Its scenes give them with c.shots([...]), or with shots(s, [...]). Or give seconds, such as --every 5')
        return times
    }
    if (args.every !== undefined) {
        // The first still is at the start of the range. The last moment of the film is often a fade, so it is not sampled.
        for (let index = 0; from + index * args.every < to - 1e-9; index++) times.push(Math.round((from + index * args.every) * 1000) / 1000)
        return times
    }
    // A sheet with no times: evenly spaced moments, each in the middle of its share of the film.
    for (let index = 0; index < SHEET_DEFAULT_TILES; index++) times.push(Math.round((from + (index + 0.5) * (to - from) / SHEET_DEFAULT_TILES) * 1000) / 1000)
    return times
}

/** Make the shots that the command shows, and no others. A fault in one stops here, and not in the middle of a render. A film of an older engine has none. */
async function prepareShots(compiled: CompiledFilm, args: FilmArgs): Promise<void> {
    const times = stillTimes(compiled, args)
    if (times.length > 0) await compiled.prepare?.(times)
    // A poster is the richest frame of all.
    if (args.poster || times.length === 0 && args.formats.some((format) => format === 'png' || format === 'svg')) await compiled.prepare?.()
    if (args.formats.some((format) => format !== 'png' && format !== 'svg')) await compiled.prepare?.({ from: args.from, to: args.to })
}

async function renderOneLook(
    compiled: CompiledFilm,
    name: string,
    lookLabel: string,
    args: FilmArgs,
    signal: AbortSignal,
    say: (line: string) => void,
    source: Pick<FilmJobsOptions, 'file' | 'compile' | 'compileMs'>,
): Promise<FilmOutputRecord[]> {
    const outputs: FilmOutputRecord[] = []
    const stem = lookLabel ? `${name}_${lookLabel}` : name
    const shown = (path: string) => relative(process.cwd(), path)
    const common = {
        quality: args.quality, dither: args.dither, motionBlur: args.motionBlur, shutter: args.shutter, workers: args.workers,
        from: args.from, to: args.to, audioPath: args.audioPath, audioPeak: args.audioPeak, ffmpegPath: args.ffmpegPath, signal, width: args.width,
    }
    const look = compiled.look.name
    const stillFormats = args.formats.filter((format): format is 'png' | 'svg' => format === 'png' || format === 'svg')
    const movieFormats = args.formats.filter((format): format is 'mp4' | 'webm' | 'gif' => format === 'mp4' || format === 'webm' || format === 'gif')

    const stills: { time: number; suffix: string; formats: readonly ('png' | 'svg')[] }[] = []
    const times = stillTimes(compiled, args)
    if (args.sheet) {
        const columns = args.columns ?? (times.length <= 9 ? 3 : 4), perSheet = columns * SHEET_ROWS
        const pages = Math.ceil(times.length / perSheet)
        for (let page = 0; page < pages; page++) {
            const suffix = pages > 1 ? `_sheet_${String(page + 1).padStart(String(pages).length, '0')}` : '_sheet'
            const written = await renderFilmSheet(compiled, times.slice(page * perSheet, (page + 1) * perSheet), join(args.outDir, `${stem}${suffix}.png`), { width: args.width, columns, workers: args.workers, dither: args.dither, quality: args.quality })
            const bytes = (await stat(written.outputPath)).size
            outputs.push({ format: 'png', path: shown(written.outputPath), look, width: written.width, height: written.height, bytes, times: written.times, columns: written.columns, rows: written.rows })
            say(`rendered ${shown(written.outputPath)} (${written.times.length} frames from ${written.times[0]!.toFixed(2)}s to ${written.times[written.times.length - 1]!.toFixed(2)}s, ${written.width}x${written.height}, ${formatBytes(bytes)})`)
        }
    } else {
        for (const time of times) stills.push({ time, suffix: `_${frameStamp(time)}`, formats: stillFormats.length ? stillFormats : ['png'] })
    }
    if (times.length === 0 && (args.poster || stillFormats.length > 0)) {
        stills.push({ time: await posterTime(compiled), suffix: '', formats: stillFormats.length ? stillFormats : ['png'] })
    } else if (args.poster) {
        stills.push({ time: await posterTime(compiled), suffix: '', formats: ['png'] })
    }
    for (const still of stills) {
        for (const format of still.formats) {
            const path = join(args.outDir, `${stem}${still.suffix}.${format}`)
            const written = format === 'png'
                ? await renderFilmFrame(compiled, still.time, path, { width: args.width, dither: args.dither, quality: args.quality })
                : await renderFilmSvg(compiled, still.time, path, { width: args.width })
            const bytes = (await stat(written.outputPath)).size
            outputs.push({ format, path: shown(written.outputPath), look, width: written.width, height: written.height, bytes, time: Math.round(still.time * 1000) / 1000 })
            say(`rendered ${shown(written.outputPath)} at ${still.time.toFixed(2)}s (${written.width}x${written.height}, ${formatBytes(bytes)})`)
        }
    }

    for (const format of movieFormats) {
        const path = join(args.outDir, `${stem}.${format}`)
        const progress = progressReporter(`${basename(path)}`, args.json)
        const onProgress = (frame: VideoFrameInfo) => progress.update(frame)
        if (format === 'gif') {
            const gif = await renderFilmGif(compiled, path, { ...common, fps: args.fps, onProgress })
            const seconds = progress.done()
            outputs.push({
                format, path: shown(gif.outputPath), look, width: gif.width, height: gif.height, bytes: gif.bytes,
                frameCount: gif.frameCount, fps: gif.fps, duration: gif.duration / 1000,
                renderSeconds: Math.round(seconds * 100) / 100, renderFps: Math.round((gif.frameCount / seconds) * 10) / 10,
            })
            say(`rendered ${shown(gif.outputPath)} (${gif.frameCount} frames at ${gif.width}x${gif.height}, ${formatBytes(gif.bytes)}, ${seconds.toFixed(1)}s)`)
            continue
        }
        const options: FilmRenderOptions = {
            ...common, onProgress, backend: args.backend,
            ...(format === 'mp4' ? { h264Encoder: args.encoder, requireH264Encoder: args.encoder !== undefined && args.encoder !== 'auto' } : {}),
        }
        const inParts = format === 'mp4' && args.jobs !== undefined && args.jobs !== 1
        if (format === 'mp4') await (await import('./film-jobs')).removeDeadParts(path)
        const video: FilmVideoOutput & { jobs?: number; parts?: number } = inParts
            ? await (await import('./film-jobs')).renderFilmJobs(compiled, path, { ...options, ...source, jobs: args.jobs!, onJobs: jobsReporter(basename(path), args.json) })
            : await renderFilmVideo(compiled, path, { ...options, codec: format === 'webm' ? 'vp9' : 'h264' })
        const seconds = progress.done()
        const parts = video.parts !== undefined && video.parts > 1 ? { jobs: video.jobs, parts: video.parts } : {}
        outputs.push({
            format, path: shown(video.outputPath), look, width: video.width, height: video.height, bytes: video.bytes,
            frameCount: video.frameCount, fps: video.fps, duration: video.duration / 1000, codec: video.codec,
            quality: args.quality, motionBlur: video.motionBlur, workers: video.workers, ...parts,
            backend: video.backend, backendReason: video.backendReason, gpuDevice: video.gpuDevice, gpuPrecision: video.gpuPrecision, encoder: video.h264Encoder ?? 'libvpx-vp9',
            renderSeconds: Math.round(seconds * 100) / 100, renderFps: Math.round((video.frameCount / seconds) * 10) / 10,
            ...(video.sound && { truePeak: video.sound.truePeak, soundLowered: video.sound.lowered }),
        })
        say(`rendered ${shown(video.outputPath)} (${video.frameCount} frames at ${video.width}x${video.height}, ${formatBytes(video.bytes)}, ${(video.frameCount / seconds).toFixed(1)} render fps)`)
        const made = parts.parts === undefined ? '' : `; ${parts.parts} parts, ${parts.jobs} at a time`
        say(`  ${video.backend} renderer, ${video.h264Encoder ?? 'libvpx-vp9'} encoder: ${video.backendReason}${made}`)
        if (args.audioPath !== undefined) say(`  ${video.sound ? soundLine(video.sound, basename(args.audioPath), args.audioPeak !== undefined) : 'sound: the true peak was not measured, because this FFmpeg has no ebur128 filter'}`)
    }
    return outputs
}

/** Write the marks of a film for its sound, and say where they are. Nothing is rendered. */
async function writeMarks(args: FilmArgs, file: string, load: FilmLoader): Promise<void> {
    const definition = await loadFilmDefinition(file, load)
    const compiled = await definition.compile(args.looks[0] ? { look: args.looks[0] } : {})
    let marks: ReturnType<CompiledFilm['soundMarks']> | undefined
    while (!marks) {
        // The place of a mark can be in a shot, and a shot can need a font that is not loaded.
        try { marks = compiled.soundMarks() } catch (error) {
            if (!isSuspend(error)) throw error
            await error.promise
        }
    }
    await mkdir(dirname(args.marks!), { recursive: true })
    await writeFile(args.marks!, `${JSON.stringify({ duration: compiled.duration, marks })}\n`)
    const said = marks.map(({ name, scene, time, seconds }) => `  ${time.toFixed(2)}s  ${scene}  ${name}${seconds === undefined ? '' : `  for ${seconds.toFixed(2)}s`}`)
    console.log([...said, `${marks.length} mark${marks.length === 1 ? '' : 's'} in ${relative(process.cwd(), args.marks!)}`].join('\n'))
}

/** Draw the pictures of an example of the catalog, in a folder beside its film. It gives the names of their files. */
export async function drawFilmPlates(file: string, load: FilmLoader, folder: string): Promise<string[]> {
    await loadFilmDefinition(file, load)
    return (await drawExamplePlates(file, await load(file), folder)).map((name) => join(folder, `${name}.png`))
}

/** Draw one moment of a film as a PNG, for a look at it. Without a time, it is the moment of its poster. */
export async function drawFilmStill(file: string, load: FilmLoader, path: string, { time, width }: { time?: number; width: number }): Promise<void> {
    const compiled = await (await loadFilmDefinition(file, load)).compile({})
    rememberGpuSource(compiled, file)
    const pictures = new GpuPictures()
    try {
        await chooseSolids(compiled)
        await renderFilmFrame(compiled, time ?? await posterTime(compiled), path, { width })
    } finally {
        await pictures.close()
    }
}

/** Measure what the frames of films cost. With a budget, a film over it ends the command with an exit code. */
async function runCost(args: FilmArgs, files: readonly string[], load: FilmLoader): Promise<void> {
    const { filmCost, printFilmCost } = await import('./film-cost')
    const controller = new AbortController(), abort = () => controller.abort()
    process.once('SIGINT', abort)
    process.once('SIGTERM', abort)
    const films: object[] = []
    let ok = true
    try {
        for (const file of files) {
            const started = performance.now(), definition = await loadFilmDefinition(file, load)
            const compiled = await definition.compile({
                ...(args.looks[0] ? { look: args.looks[0] } : {}), ...(args.fps ? { fps: args.fps } : {}),
                ...(args.background !== undefined ? { background: args.background } : {}), ...(args.solids ? { solids: args.solids } : {}),
            })
            const source = relative(process.cwd(), file)
            rememberGpuSource(compiled, file)
            // The solids and the GPU pictures of a shot are known when the shot is made.
            await compiled.prepare?.(args.frames.length > 0 ? args.frames : { from: args.from, to: args.to })
            const compileMs = performance.now() - started
            await chooseSolids(compiled)
            const live = process.stderr.isTTY === true && !args.json
            const cost = await filmCost(compiled, {
                quality: args.quality, dither: args.dither, motionBlur: args.motionBlur, shutter: args.shutter, workers: args.workers, width: args.width, from: args.from, to: args.to,
                backend: args.backend, h264Encoder: args.encoder, ffmpegPath: args.ffmpegPath, times: args.frames, every: args.every === 'shot' ? undefined : args.every, mostCost: args.mostCost, compileMs, signal: controller.signal,
                ...(live ? { onMoment: (done: number, count: number) => { process.stderr.write(done < count ? `\r\x1b[2K${source}  moment ${done + 1}/${count}` : '\r\x1b[2K') } } : {}),
            })
            ok &&= cost.ok
            films.push({ source, title: compiled.title, ...cost })
            if (!args.json) printFilmCost(source, cost)
        }
        if (args.json) process.stdout.write(`${JSON.stringify({ schemaVersion: 1, command: 'cost', ok, films }, (_key, value: unknown) => (typeof value === 'number' ? Math.round(value * 1e4) / 1e4 : value), 2)}\n`)
        if (!ok) process.exitCode = 1
    } finally {
        process.removeListener('SIGINT', abort)
        process.removeListener('SIGTERM', abort)
    }
}

/** Render films for every requested look and format, then write a manifest. */
export async function runFilmCommand(args: FilmArgs, files: readonly string[], stems: Map<string, string>, load: FilmLoader): Promise<void> {
    if (files.length === 0) throw new Error('No film files were found.')
    if (process.env.VIZMATIC_TABLETOP) console.error(`VIZMATIC_TABLETOP is ${process.env.VIZMATIC_TABLETOP}, so each table is drawn ${process.env.VIZMATIC_TABLETOP}`)
    if (args.marks !== undefined) return writeMarks(args, files[0]!, load)
    if (args.cost) return runCost(args, files, load)
    if (args.formats.length === 0 && args.frames.length === 0 && args.every === undefined && !args.sheet) args.formats = ['mp4']
    if (args.jobs !== undefined && !args.formats.includes('mp4')) throw new Error(`--jobs renders an MP4 in parts, and this command writes ${args.formats.length > 0 ? args.formats.join(' and ') : 'stills'}. Leave --jobs out, or add --format mp4.`)
    const say = (line: string) => {
        if (!args.json) console.log(line)
    }
    const controller = new AbortController()
    const abort = () => controller.abort()
    process.once('SIGINT', abort)
    process.once('SIGTERM', abort)
    const manifest: FilmManifestEntry[] = []
    const started = performance.now()
    // The page for GPU pictures stays open from one output to the next one.
    const pictures = new GpuPictures()
    try {
        await mkdir(args.outDir, { recursive: true })
        for (const file of files) {
            const loading = performance.now()
            const definition = await loadFilmDefinition(file, load)
            const loadMs = performance.now() - loading
            const name = args.name ?? stems.get(file) ?? basename(file, extname(file))
            const looks: (LookName | undefined)[] = args.looks.length > 0 ? args.looks : [undefined]
            const outputs: FilmOutputRecord[] = []
            let first: CompiledFilm | undefined
            let captionsPath: string | undefined
            for (const look of looks) {
                const compile: FilmCompileOptions = {
                    ...(look ? { look } : {}),
                    ...(args.fps ? { fps: args.fps } : {}),
                    ...(args.background !== undefined ? { background: args.background } : {}),
                    ...(args.solids ? { solids: args.solids } : {}),
                }
                const compiling = performance.now()
                const compiled = await definition.compile({ ...compile })
                const compileMs = loadMs + performance.now() - compiling
                rememberGpuSource(compiled, file)
                await prepareShots(compiled, args)
                const solids = await chooseSolids(compiled)
                if (solids) {
                    say(`solids: ${solids.reason}`)
                    // The processes of a movie in parts do not choose again.
                    compile.solids = solids.by
                }
                first ??= compiled
                const rendered = await renderOneLook(compiled, name, args.looks.length > 1 ? look! : '', args, controller.signal, say, { file, compile, compileMs })
                outputs.push(...rendered.map((output) => (solids ? { ...output, solids: solids.by, solidsReason: solids.reason } : output)))
                const movie = rendered.find(({ format }) => format === 'mp4' || format === 'webm')
                if (compiled.captions.length > 0 && !captionsPath && movie?.duration !== undefined) {
                    const from = args.from ?? 0
                    const to = Math.min(args.to ?? compiled.duration, from + movie.duration)
                    captionsPath = join(args.outDir, `${name}.vtt`)
                    await writeFile(captionsPath, captionsToVtt(compiled, { from, to }))
                    say(`wrote captions ${relative(process.cwd(), captionsPath)}`)
                }
            }
            manifest.push({
                name,
                source: relative(process.cwd(), file),
                title: first!.title,
                duration: first!.duration,
                fps: first!.fps,
                width: first!.width,
                height: first!.height,
                chapters: first!.chapters,
                ...(first!.shots?.length ? { shots: first!.shots } : {}),
                ...(captionsPath ? { captions: relative(process.cwd(), captionsPath) } : {}),
                outputs,
            })
        }
        const report = { schemaVersion: 1, command: 'film', ok: true, elapsedSeconds: Math.round((performance.now() - started) / 10) / 100, films: manifest }
        const text = `${JSON.stringify(report, null, 2)}\n`
        // With a name for its files, a run writes its manifest under that name too, so it replaces no file of another run.
        await writeFile(join(args.outDir, args.name ? `${args.name}.manifest.json` : 'film-manifest.json'), text)
        if (args.json) process.stdout.write(text)
    } finally {
        process.removeListener('SIGINT', abort)
        process.removeListener('SIGTERM', abort)
        await pictures.close()
    }
}

export interface FilmCheckFileReport extends FilmCheckReport {
    source: string
    title: string
    /** Who draws the solids, and why. */
    solids?: string
}

/** Check a loaded film and return a report in the shape agents read. */
export async function checkFilmFile(
    file: string,
    load: FilmLoader,
    looks: readonly LookName[],
    options: Pick<FilmCheckOptions, 'motion' | 'contentTop' | 'textMargin' | 'textGap' | 'textSize' | 'emptySpace' | 'emptySeconds' | 'readingSpeed' | 'flashes' | 'flashSeconds' | 'stepped'> & PictureOptions & { solids?: 'cpu' | 'gpu'; pictureReport?: boolean } = {},
): Promise<FilmCheckFileReport[]> {
    const definition = await loadFilmDefinition(file, load)
    const source = relative(process.cwd(), file)
    const reports: FilmCheckFileReport[] = []
    for (const look of looks.length > 0 ? looks : [undefined]) {
        const compiled = await definition.compile({ ...(look ? { look } : {}), ...(options.solids ? { solids: options.solids } : {}) })
        const report = await withGpuPictures(compiled, await checkFilm(compiled, options))
        reports.push({ source, title: compiled.title, ...options.pictureReport ? await withPictures(compiled, report, options) : report })
    }
    return reports
}

/** Add what the picture report finds. A film with a picture that nothing can draw has no pictures to look at. */
async function withPictures<T extends FilmCheckReport>(compiled: CompiledFilm, report: T, options: PictureOptions): Promise<T> {
    if (report.diagnostics.some(({ code }) => code === 'film.gpu_picture' || code === 'film.gpu_missing' || code === 'film.image_asset')) return report
    const found = await pictureReport(compiled, options)
    return { ...report, diagnostics: [...report.diagnostics, ...found], summary: { ...report.summary, warnings: report.summary.warnings + found.length } }
}

/** The width at which a check draws a GPU picture, and the most moments at which it does. */
const GPU_CHECK_WIDTH = 320, GPU_CHECK_MOMENTS = 8
/** The width at which an object looks at its own picture. */
const LOOK_WIDTH = 960
/** What an object looks for in its own picture, and when. A place is in stage pixels from the middle of the frame. */
interface PictureLook {
    times(seconds: number): readonly number[]
    at(time: number, pixels: { readonly width: number; readonly height: number; readonly data: ArrayLike<number> }): readonly { severity: 'error' | 'warning' | 'note'; message: string; x: number; y: number; width: number; height: number }[]
}

/** Draw the GPU pictures of a film, small and at a few moments, so that a check finds GLSL that does not compile, and solids that nothing can draw. */
async function withGpuPictures(compiled: CompiledFilm, report: FilmCheckReport): Promise<FilmCheckReport & { solids?: string }> {
    const step = Math.max(1, Math.ceil(report.sampled.length / GPU_CHECK_MOMENTS)), found = new Map<string, FilmDiagnostic>(), notes = new Map<string, { message: string; time: number; until: number }>()
    const add = (time: number, code: 'film.gpu_picture' | 'film.gpu_missing', severity: FilmDiagnostic['severity'], message: string) => {
        const known = found.get(message)
        if (known) known.until = time
        else found.set(message, { code, severity, message, time, until: time, box: { x: 0, y: 0, width: compiled.width, height: compiled.height }, stage: { x: 0, y: 0 } })
    }
    // A film can have another copy of the engine, so the name counts.
    const missing = (name: string) => name === 'GpuMissingError' || name === 'GpuUnavailableError'
    const pictures = new GpuPictures()
    let solids: string | undefined
    try {
        // Solids that nothing can draw are a fault of the film on this machine, as a render would say.
        try { solids = (await chooseSolids(compiled))?.reason } catch (error) {
            const { name, message } = error as Error
            if (name !== 'GpuPictureError' && !missing(name)) throw error
            add(0, 'film.gpu_picture', 'error', message)
        }
        // An object can look at its own picture, such as a table whose words are in GLSL, at moments of its own.
        const lookers = compiled.stage.root.all().filter((node) => node.data['looks']).map((node) => ({ node, look: node.data['looks'] as PictureLook }))
        const moments = [...new Set([...report.sampled.filter((_, index) => index % step === 0), ...lookers.flatMap(({ look }) => look.times(compiled.duration))])].sort((a, b) => a - b)
        if (compiled.drawsOnGpu && found.size === 0) for (const time of moments) {
            let frame
            try { frame = compiled.frame(time) } catch (error) {
                if (!isSuspend(error)) throw error
                await error.promise
                continue
            }
            try {
                const drawn = await pictures.frame(frame, lookers.length > 0 ? LOOK_WIDTH : GPU_CHECK_WIDTH, 'live')
                for (const op of flatOps(drawn.ops)) for (const { node, look } of lookers) if (op.kind === 'image' && op.node === node && op.image.pixels) for (const { x, y, width, height, message, severity } of look.at(time, op.image.pixels)) {
                    // A note stops nothing. One finding for a text, with its first moment.
                    if (severity === 'note') { notes.set(message.replace(/[\d.]+, and /, ''), { message, time, until: time }); continue }
                    const key = message.replace(/[\d.]+, and /, ''), known = found.get(key)
                    if (known) known.until = time
                    else found.set(key, { code: 'film.tabletop', severity, message, time, until: time, box: { x: x + compiled.width / 2, y: y + compiled.height / 2, width, height }, stage: { x: x + width / 2, y: y + height / 2 } })
                }
            } catch (error) {
                const { name, message } = error as Error
                if (missing(name)) {
                    // The film can be right. A machine with no browser checks the rest of it.
                    add(time, 'film.gpu_missing', 'warning', `The GLSL of the film was not checked. ${message}`)
                    break
                }
                if (name !== 'GpuPictureError') throw error
                add(time, 'film.gpu_picture', 'error', message)
            }
        }
    } finally {
        await pictures.close()
    }
    const said = { ...(solids === undefined ? {} : { solids }), ...(notes.size > 0 ? { notes: [...report.notes ?? [], ...notes.values()] } : {}) }
    if (found.size === 0) return { ...report, ...said }
    const errors = [...found.values()].filter(({ severity }) => severity === 'error').length
    return { ...report, ...said, ok: report.ok && errors === 0, diagnostics: [...report.diagnostics, ...found.values()], summary: { errors: report.summary.errors + errors, warnings: report.summary.warnings + found.size - errors } }
}

/** Print a film check the way a person reads it. */
export function printFilmCheck(report: FilmCheckFileReport): void {
    const status = report.ok ? 'ok' : 'failed'
    const frames = report.frames === undefined ? '' : ` and ${report.frames} frames`
    console.log(`${report.source}: ${status}, ${report.diagnostics.length} finding(s) in ${report.sampled.length} sampled moments${frames} over ${report.duration.toFixed(1)}s`)
    if (report.solids) console.log(`  solids: ${report.solids}`)
    for (const { message, time, until } of report.notes ?? []) console.log(`  note at ${time.toFixed(2)}s to ${until.toFixed(2)}s: ${message}`)
    for (const entry of report.diagnostics) {
        const span = entry.time === entry.until ? `${entry.time.toFixed(2)}s` : `${entry.time.toFixed(2)}s to ${entry.until.toFixed(2)}s`
        const repeats = entry.motion && entry.motion.spans > 1 ? `, ${entry.motion.spans} times, ${entry.motion.seconds}s in total` : ''
        // A text that leaves too soon is not a problem of two things that cross while they move, and its
        // message says how many times it comes.
        const when = entry.code === 'film.text_brief' ? span : entry.motion ? `${span} (in motion${repeats})` : span
        const { x, y, width, height } = entry.box
        console.log(`  ${entry.severity} ${entry.code} at ${when}${entry.shot === undefined ? '' : ` in the shot "${entry.shot}"`}: ${entry.message} Box x=${x} y=${y} w=${width} h=${height}. Stage (${entry.stage.x}, ${entry.stage.y}).`)
    }
}

/** Scaffold a starter film. */
export async function runNewCommand(argv: readonly string[]): Promise<void> {
    let templateName = 'explainer'
    let force = false
    let target: string | undefined
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i]!
        if (arg === '--template') templateName = requireValue(argv, i++, arg)
        else if (arg === '--force') force = true
        else if (arg === '--list') {
            for (const template of FILM_TEMPLATES) console.log(`${template.name.padEnd(14)}${template.description}`)
            return
        } else if (arg.startsWith('--')) throw new Error(`Unknown option for vizmatic new: ${arg}`)
        else target = arg
    }
    const template = FILM_TEMPLATES.find((entry) => entry.name === templateName)
    if (!template) throw new Error(`Unknown template ${JSON.stringify(templateName)}. Use one of: ${FILM_TEMPLATES.map((entry) => entry.name).join(', ')}.`)
    if (!target) throw new Error(`vizmatic new needs a name, such as: vizmatic new intro --template ${template.name}`)
    if (template.folder) {
        await writeFolderTemplate(template.folder, template.name, target, force)
        return
    }
    const path = resolve(extname(target) ? target : `${target}.ts`)
    if (existsSync(path) && !force) throw new Error(`${relative(process.cwd(), path)} already exists. Pass --force to replace it.`)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, template.source!)
    const shown = relative(process.cwd(), path)
    console.log(`created ${shown} from the ${template.name} template

Next:
  vizmatic preview ${shown}
  vizmatic check ${shown}
  vizmatic film ${shown} --out dist/films`)
}

/** Copy a template of many files from the package into a new folder. */
async function writeFolderTemplate(folder: string, name: string, target: string, force: boolean): Promise<void> {
    const path = resolve(target)
    if (existsSync(path) && !force) throw new Error(`${relative(process.cwd(), path)} already exists. Pass --force to replace its files.`)
    // The templates sit beside dist/ in the package, and beside src/ in the repository.
    await cp(fileURLToPath(new URL(`../templates/${folder}/`, import.meta.url)), path, { recursive: true })
    // npm leaves a file named .gitignore out of a package, so the template has it under another name.
    await rename(join(path, 'gitignore'), join(path, '.gitignore'))
    const shown = relative(process.cwd(), path)
    console.log(`created ${shown}/ from the ${name} template

Next, one command makes the voice, the sound mix, the layout check and a draft movie:
  vizmatic narrated build ${shown} --draft

Change the script and the scenes, and run it again: it runs only the steps that have work to do.
The film must find the vizmatic package: create the folder inside a project that has it installed.`)
}

export function runLooksCommand(argv: readonly string[]): void {
    let json = false
    for (const arg of argv) {
        if (arg === '--json') json = true
        else throw new Error(`Unknown option for looks: ${arg}`)
    }
    const looks = Object.values(LOOKS).map((look) => ({
        name: look.name, dark: look.dark, background: look.background, bloom: look.bloom,
        note: LOOK_WORDS[look.name as LookName]?.[0] ?? '', colors: look.colors,
    }))
    if (json) {
        process.stdout.write(`${JSON.stringify({ looks }, null, 2)}\n`)
        return
    }
    for (const look of looks) console.log(`${look.name.padEnd(11)}${look.dark ? 'dark ' : 'light'}  ${look.background}  bloom ${look.bloom.toFixed(2)}  ${look.note}`)
    console.log(`\nUse a look: film({ look: 'paper' }, ...), or vizmatic film ./intro.ts --look midnight,paper
Named colors work in every look: ${Object.keys(midnightColors()).join(', ')}.`)
}

function midnightColors(): Record<string, string> {
    return LOOKS.midnight.colors
}

export function runObjectsCommand(argv: readonly string[]): void {
    let json = false
    for (const arg of argv) {
        if (arg === '--json') json = true
        else throw new Error(`Unknown option for objects: ${arg}`)
    }
    const known = new Set(FILM_OBJECTS.map((entry) => entry.name))
    // fromComponent lives in the Node-only export module, because it needs the layout engine.
    const exported = [...Object.keys(stageApi), 'fromComponent']
    const present = new Set(exported)
    const objects = FILM_OBJECTS.filter((entry) => present.has(entry.name))
    if (json) {
        process.stdout.write(`${JSON.stringify({ objects, parts: PART_RECORDS, tabletop: TABLETOP_RECORDS, otherExports: exported.filter((name) => !known.has(name)).sort() }, null, 2)}\n`)
        return
    }
    const groups = new Map<string, typeof objects>()
    for (const entry of objects) groups.set(entry.group, [...(groups.get(entry.group) ?? []), entry])
    for (const [name, entries] of groups) {
        console.log(`${name}`)
        for (const entry of entries) console.log(`  ${entry.name.padEnd(18)}${entry.usage}`)
        console.log('')
    }
    console.log(`Parts of a picture from GLSL, for shader({ parts: [...] }). Import them from 'vizmatic/parts'`)
    for (const { name, call, summary } of PART_RECORDS) console.log(`  ${name.padEnd(18)}${call}: ${summary}`)
    console.log(`\nA table with the things of an explainer. Import it from 'vizmatic/tabletop'`)
    for (const { name, call, summary } of TABLETOP_RECORDS) console.log(`  ${name.padEnd(18)}${call}: ${summary}`)
    console.log('')
        console.log(`Import everything else from 'vizmatic/stage'. Add --json for a machine-readable list.\nTo search this and more by meaning, with parameters and examples: vizmatic catalog search "a queue that fills up"`)
}

/** Report local CPU, FFmpeg, native hardware H.264 encoders, GPU browser, and uv readiness. */
export async function runDoctorCommand(argv: readonly string[]): Promise<void> {
    let json = false
    let probeGpu = false
    let ffmpegPath = 'ffmpeg'
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i]!
        if (arg === '--json') json = true
        else if (arg === '--probe-gpu') probeGpu = true
        else if (arg === '--ffmpeg') {
            const next = argv[++i]
            if (!next || next.startsWith('-')) throw new Error('--ffmpeg requires a path to an FFmpeg executable')
            ffmpegPath = next
        } else {
            throw new Error(`Unknown option for doctor: ${arg}`)
        }
    }
    const ffmpegCheck = spawnSync(ffmpegPath, ['-version'], { encoding: 'utf8' })
    const ffmpegAvailable = ffmpegCheck.status === 0
    const ffmpegVersion = ffmpegAvailable ? (ffmpegCheck.stdout.split(/\r?\n/)[0] ?? '').trim() : null
    const uvCheck = spawnSync('uv', ['--version'], { encoding: 'utf8' })
    const uvVersion = uvCheck.status === 0 ? uvCheck.stdout.trim() : null

    const hardwareEncoders = ffmpegAvailable
        ? await probeAvailableH264Encoders(ffmpegPath, { width: 1280, height: 720, fps: 30 })
        : []
    const autoEncoder = ffmpegAvailable
        ? await resolveH264Encoder('auto', ffmpegPath, { width: 1280, height: 720, fps: 30 })
        : 'libx264'

    const { findBrowser, GpuRasterizer } = await import('./stage/gpu-selection')
    const browserPath = await findBrowser().catch(() => null)
    let gpuDevice: string | null = null
    let gpuError: string | null = null
    if (probeGpu) {
        try {
            const gpu = await GpuRasterizer.create()
            gpuDevice = gpu.device
            await gpu.close()
        } catch (error) {
            gpuError = error instanceof Error ? error.message : String(error)
        }
    }

    const report = {
        platform: process.platform,
        arch: process.arch,
        node: process.version,
        cpuCores: cpus().length,
        defaultWorkers: defaultPoolSize(),
        ci: Boolean(process.env.CI || process.env.GITHUB_ACTIONS),
        ffmpeg: { path: ffmpegPath, available: ffmpegAvailable, version: ffmpegVersion },
        h264: { auto: autoEncoder, hardware: hardwareEncoders, supported: ['libx264', ...HARDWARE_H264_ENCODERS] },
        gpuBrowser: { executable: browserPath, ...(probeGpu ? { device: gpuDevice, error: gpuError } : {}) },
        uv: { available: uvVersion !== null, version: uvVersion },
    }
    if (json) {
        process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
        return
    }
    console.log(`Vizmatic accelerator diagnostics (${report.platform}/${report.arch}, Node ${report.node})`)
    console.log(`  CPU:          ${report.cpuCores} logical cores (default raster pool: ${report.defaultWorkers} workers)`)
    console.log(`  FFmpeg:       ${ffmpegAvailable ? ffmpegVersion : 'not found (install FFmpeg for MP4/WebM export)'}`)
    console.log(`  H.264 auto:   ${report.h264.auto}${report.ci ? ' (CI disables automatic hardware encoding)' : ''}`)
    console.log(`  Hardware H264:${hardwareEncoders.length ? ` ${hardwareEncoders.join(', ')}` : ' none detected (software libx264 available)'}`)
    console.log(`  GPU browser:  ${browserPath ?? 'not found (set VIZMATIC_BROWSER_EXECUTABLE_PATH for --backend gpu)'}`)
    if (probeGpu) console.log(`  GPU device:   ${gpuDevice ?? `unavailable (${gpuError})`}`)
    console.log(`  uv (audio):   ${uvVersion ?? 'not found (optional; needed for vizmatic narrated audio tools)'}`)
}
