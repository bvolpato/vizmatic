#!/usr/bin/env node

import { inspect, parseArgs } from 'util'
import { existsSync } from 'fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'fs/promises'
import { randomUUID } from 'crypto'
import { createRequire, Module } from 'module'
import { tmpdir } from 'os'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
import type { ReactNode } from 'react'
import type { CropRegion } from './autocrop'
import type { AnimatedScene } from './animate'
import type { WatermarkImageOptions, WatermarkInput, WatermarkOptions, WatermarkPosition } from './brand'
import { extractRootJsx, findBareRootJsxStart } from './bare-source'
import { diagnosticFromMessage, type CheckDiagnostic } from './diagnostics'
import { planMediaExcerpt } from './media-excerpt'
import { readAnimationLine, readPresetLine as readSharedPresetLine } from './playground-settings'
import {
    isBackgroundMetadataLine,
    isThemeColorsMetadataLine,
    mergePlaygroundThemeColors,
    parseBackgroundMetadataLine,
    parseThemeColorsMetadataLine,
    type PlaygroundBackground,
    type PlaygroundThemeColors,
} from './frame-theme'
import { validatePlaygroundAnimation } from './playground-animation'
import type { RenderBackground } from './render'
import type { SatoriNode } from './satori'
import { parseDensity, setDefaultDensity, type Density } from './density'
import type { ThemeMode, ThemePreset } from './theme'
import type { DefinedAnimation } from './timeline'
import type { RgbaVideoOutput } from './video'
import type { FilmCheckFileReport } from './film-cli'
import type { LookName } from './stage/look'

type PublicApiModule = typeof import('./index')
type FilmCliModule = typeof import('./film-cli')
type NarratedCliModule = typeof import('./narrated-cli')
type ReactModule = typeof import('react')
type ResvgModule = typeof import('@resvg/resvg-js')

let publicApiPromise: Promise<PublicApiModule> | undefined
let filmCliPromise: Promise<FilmCliModule> | undefined
let narratedCliPromise: Promise<NarratedCliModule> | undefined
let reactPromise: Promise<ReactModule> | undefined
let resvgPromise: Promise<ResvgModule> | undefined
let cachedReact: ReactModule | undefined

const loadPublicApi = (): Promise<PublicApiModule> => (publicApiPromise ??= import('./index'))
const loadFilmCli = (): Promise<FilmCliModule> => (filmCliPromise ??= import('./film-cli'))
const loadNarratedCli = (): Promise<NarratedCliModule> => (narratedCliPromise ??= import('./narrated-cli'))
const loadResvg = (): Promise<ResvgModule> => (resvgPromise ??= import('@resvg/resvg-js'))
const loadReact = async (): Promise<ReactModule> => {
    if (cachedReact) return cachedReact
    reactPromise ??= import('react').then((mod) => (mod.default ?? mod) as ReactModule)
    cachedReact = await reactPromise
    return cachedReact
}

const REACT_ELEMENT_TYPE = Symbol.for('react.element')
const REACT_TRANSITIONAL_ELEMENT_TYPE = Symbol.for('react.transitional.element')

function isReactElement(value: unknown): value is import('react').ReactElement {
    if (cachedReact) return cachedReact.isValidElement(value)
    if (typeof value !== 'object' || value === null) return false
    const tag = (value as { $$typeof?: unknown }).$$typeof
    return tag === REACT_ELEMENT_TYPE || tag === REACT_TRANSITIONAL_ELEMENT_TYPE
}

function isSuspend(error: unknown): boolean {
    return typeof error === 'object' && error !== null && (error as { isVizmaticSuspend?: boolean }).isVizmaticSuspend === true
}

function pixelView(buffer: Uint8Array): Uint8Array {
    return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
}

interface FrameModule {
    width?: number
    height?: number
    /** Type, spacing, and stroke scale for this frame: dense, compact, comfortable, presentation, or a number. */
    density?: Density
    autoSize?: boolean | Partial<AutoSizeAxes>
    __vizmaticAutoSize?: Partial<AutoSizeAxes>
    __vizmaticThemeColors?: PlaygroundThemeColors
    __vizmaticBackground?: PlaygroundBackground
    __vizmaticPreset?: ThemePreset
    __vizmaticRootComponent?: string
    create?: (theme: ThemeMode) => ReactNode
    createScenes?: (theme: ThemeMode) => AnimatedScene[]
    createAnimation?: (theme: ThemeMode) => DefinedAnimation<any>
    default?: ReactNode | {
        create?: (theme: ThemeMode) => ReactNode
        createAnimation?: (theme: ThemeMode) => DefinedAnimation<any>
        default?: ReactNode
        width?: number
        height?: number
    }
    watermark?: WatermarkInput
    brand?: boolean | string
}

interface AutoSizeAxes {
    width: boolean
    height: boolean
}

interface RenderArgs {
    inputs: string[]
    outDir: string
    themes: ThemeMode[]
    watermark?: WatermarkInput
    crop: boolean
    scale?: number
    fps?: number
    background?: RenderBackground
    format: OutputFormat
}

type OutputFormat = 'png' | 'svg' | 'both'
type StaticOutputFormat = Exclude<OutputFormat, 'both'>

interface CheckArgs {
    inputs: string[]
    themes: ThemeMode[]
    background?: RenderBackground
    json: boolean
    /** Looks for film files. Frames ignore this. */
    looks: LookName[]
    /** Whether --theme appeared, so a film can map it to a look. */
    explicitTheme: boolean
    /** For film files: also inspect every frame. */
    motion: boolean
    /** For film files: the canvas y where content starts, for the blank scan. */
    contentTop?: number
    textMargin?: number
    textGap?: number
    textSize?: number
    emptySpace?: number
    emptySeconds?: number
    /** For film files: the characters a viewer reads in one second, for the motion scan. */
    readingSpeed?: number
    /** For film files: with the motion scan, look for things that show for a few frames, and the seconds that one lasts at the most. */
    flashes: boolean
    flashSeconds?: number
    /** For film files: draw the film small, and look at its pictures. */
    pictureReport: boolean
    /** For film files: the seconds that a picture may stay the same while the voice speaks, for the picture report. */
    stillSeconds?: number
    /** For film files: the film plays one chapter at a time, so text that is up at a stop has time. */
    stepped: boolean
    /** For film files: who draws the solids. */
    solids?: 'cpu' | 'gpu'
}

interface VideoArgs extends RenderArgs {
    audioPath?: string
    ffmpegPath?: string
    preset?: string
    crf?: number
    threads?: number
}

interface CheckThemeReport {
    theme: ThemeMode
    ok: boolean
    dimensions: {
        input: { width: number; height: number }
        resolved?: { width: number; height: number }
        output?: { width: number; height: number }
    }
    diagnostics: CheckDiagnostic[]
}

interface CheckFileReport {
    source: string
    ok: boolean
    autoSize?: AutoSizeAxes
    diagnostics: Array<CheckDiagnostic | FilmCheckFileReport['diagnostics'][number]>
    themes: CheckThemeReport[]
    /** Present when the file is a film. Diagnostics carry times and bounding boxes. */
    film?: Pick<FilmCheckFileReport, 'title' | 'width' | 'height' | 'duration' | 'sampled' | 'frames' | 'shots'> & { look?: string }
}

const RENDER_EXTENSIONS = new Set(['.js', '.jsx', '.mjs', '.ts', '.tsx'])
const IMPORT_RESOLUTION_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json']
const DEFAULT_FRAME_WIDTH = 960
const DEFAULT_FRAME_HEIGHT = 540
// Large enough for a presentation-density system map. The limit only stops a runaway layout.
const AUTO_SIZE_MAX_WIDTH = 8192
const AUTO_SIZE_MAX_HEIGHT = 8192
const AUTO_SIZE_GROWTH = 1.25
const AUTO_SIZE_ATTEMPTS = 6
const SVG_AUTOCROP_PADDING = 24
const SVG_CROP_THRESHOLD_PERCENT = 10
const cliRequire = createRequire(import.meta.url)
let frameDependencyAliasesInstalled = false
const BARE_FRAME_EXTRA_EXPORTS = new Set([
    'canvas',
    'colors',
    'defineIllustration',
    'defineAnimation',
    'divergingColor',
    'getColor',
    'getGradient',
    'getReadableTextColor',
    'getReadableToneColor',
    'getStyles',
    'getThemeColors',
    'getToneFill',
    'getToneColor',
    'getToneGradient',
    'gradients',
    'heatColor',
    'hold',
    'keyframe',
    'sampleAnimationFrames',
    'styles',
    'toneGradients',
    'tween',
    'typography',
    'wrapWithWatermark',
])
let cachedBareFrameExports: string[] | undefined
async function getBareFrameExports(): Promise<string[]> {
    if (cachedBareFrameExports) return cachedBareFrameExports
    const publicApi = await loadPublicApi()
    cachedBareFrameExports = Object.keys(publicApi)
        .filter((name) => /^[A-Za-z_$][\w$]*$/.test(name))
        .filter((name) => /^[A-Z]/.test(name) || BARE_FRAME_EXTRA_EXPORTS.has(name))
        .sort()
    return cachedBareFrameExports
}

type ResolveFilename = (request: string, parent: unknown, isMain: boolean, options?: unknown) => string
const framesNeedingGlobalReact = new WeakSet<object>()

function usageText() {
    return `Films:
  vizmatic new <name> [--template explainer|equation|architecture|chart|deck|story|narrated] [--force]
  vizmatic narrated <build|voice|score|marks|mix|loudness|check|cost|poster|stills|sheet|beats|transcribe|sync|lag|probe|resound|draft> <folder> [options of the step] [--dry-run]
  vizmatic narrated batch <folder of films> [--films <n>|auto] [--jobs <n>|auto] [--only <id ...>] [--changed] [--draft] [--check-only] [--json]
  vizmatic narrated gallery <folder of films> --out <folder> [--draft] [--copy] [--title <text>]
  vizmatic preview <file> [--port <n>] [--open]
  vizmatic check <file> [--look midnight,paper] [--motion] [--content-top <px>] [--text-margin <px>] [--text-gap <part>] [--text-size <px>] [--empty-space <part>] [--empty-seconds <s>] [--reading-speed <n>] [--flashes] [--flash-seconds <s>] [--picture-report] [--still-seconds <s>] [--stepped] [--solids cpu|gpu] [--json]
  vizmatic film <file...> [--out <dir>] [--look midnight,paper] [--format mp4,webm,gif,png,svg] [--quality draft|standard|high|master]
                [--backend auto|cpu|gpu] [--solids cpu|gpu] [--encoder auto|libx264|nvenc|videotoolbox|vaapi|qsv|amf]
                [--dither|--no-dither] [--fps <n>] [--width <n>] [--motion-blur <n>] [--shutter <0-1>] [--range a:b] [--frame t[,t]] [--every <seconds>|shot]
                [--sheet] [--columns <n>] [--poster] [--cost] [--most-cost <seconds>] [--marks <file.json>] [--workers <n>] [--jobs <n>|auto] [--audio <file>] [--audio-peak <dBFS>] [--name <output name>] [--background <color|none>]
                [--ffmpeg <path>] [--json]
  vizmatic doctor [--probe-gpu] [--ffmpeg <path>] [--json]
  vizmatic looks [--json]
  vizmatic sounds [list]
  vizmatic sounds render <name> --out <file.wav> [--seconds s] [--size n] [--speed n] [--pitch n] [--material name] [--seed n]
  vizmatic sounds sheet [--out <folder>]
  vizmatic sounds bed --voice <recording|-> --out <bed.wav|-> [--seed N] [--palette warm|open|low] [--timing <file.json>] [--start-sample N] [--end-sample N]
  vizmatic objects [--json]
  vizmatic catalog [search <words> [--kind <k>] [--tag <t>] [--limit <n>] | show <id> | example <id> [--out <file>] | still <id> [--out <dir>] [--width <n>]] [--json]

Frames:
  vizmatic <file-or-directory...> [--out <dir>] [--theme dark,light] [--background transparent|theme|color] [--watermark Label] [--watermark-image path-or-url] [--watermark-position top-right] [--no-crop]
  vizmatic render <file-or-directory...> [--out <dir>] [--theme dark,light] [--density dense|compact|comfortable|presentation|number] [--background transparent|theme|color] [--watermark Label] [--watermark-image path-or-url] [--watermark-position top-right] [--no-crop] [--format png|svg|both]
  vizmatic check <file-or-directory...> [--theme dark,light] [--background transparent|theme|color] [--json]
  vizmatic gif <file-or-directory...> [--out <dir>] [--theme dark] [--background transparent|theme|color] [--watermark Label] [--watermark-image path-or-url] [--watermark-position top-right] [--scale 1] [--fps 20]
  vizmatic video <file-or-directory...> [--out <dir>] [--theme dark,light] [--background theme|color] [--scale 1] [--fps 30] [--audio <file>] [--crf 18] [--preset fast] [--threads 4] [--ffmpeg <path>]
  vizmatic plan-excerpt <start-frame> <frame-count> --fps <fps> --sample-rate <hz>

  Browser animation metadata renders at t=0 in static output; GIF output still requires createAnimation(theme) or createScenes(theme).
  Video requires a film or createAnimation(theme) and FFmpeg on PATH; it writes H.264 MP4 with optional AAC audio at 1-120 fps.
  A film is a file whose default export comes from film() or narrated() in vizmatic/stage. The render, check, and video commands detect films.
  A narrated film is a folder with a script, scenes, and film.json. "vizmatic narrated" alone lists its steps.
  --jobs renders an MP4 in parts, in some processes at a time. auto measures some frames, and keeps one process when more would save little time.
  --cost draws moments of the film and says how long a frame takes, what takes the time, and how long the render takes. It writes no movie. With --most-cost, a frame that takes longer is an error.
  A film check looks where the film comes to rest. --motion also looks at every frame, and reports collisions and blank frames between pictures as warnings.
  --text-margin sets how near text may come to an edge of the frame. The default is 2% of the shorter side, and 0 turns the rule off.
  --text-gap <part> turns on the rule for crowded text: how near text may come to another mark, as a part of its font size. Try 0.3.
  --text-size <px> turns on the rule for small text: the least size of text on the screen, in pixels of a frame that is 1080 high. Try 26.
  --empty-space <part> turns on the rule for empty space: the largest part of the frame that may stay empty in one piece for 4 seconds. Try 0.5.
  --empty-seconds <s> sets how long that rectangle must stay empty. Defaults to 4. Use with --empty-space.
  With --motion, text that leaves before a viewer can read it is a warning. --reading-speed sets the characters per second. The default is 20, and 0 turns the rule off.
  --flashes turns on --motion and the rule for flashes: a thing that comes back for a few frames after its scene, stays over a cut, or is there for a few frames only.
  --flash-seconds <s> sets how long a flash lasts at the most. Defaults to 0.13. Use with --flashes.
  --picture-report draws the film small, two pictures for each second, and reports a picture that stays the same while the voice speaks, a film with no dark side, and shots with nearly the same picture.
  --still-seconds <s> sets how long a picture may stay the same there. Defaults to 4, and 0 turns the rule off. Use with --picture-report.
  --stepped is for a deck, which waits at each chapter: text that is up there has time.
  The catalog lists what a film or a figure can use, with parameters and an example that runs. Search it by meaning before you build an object.

Examples:
  vizmatic new intro --template explainer
  vizmatic preview intro.ts
  vizmatic film intro.ts --out dist/films --look midnight,paper --quality high
  vizmatic film intro.ts --quality high --jobs auto
  vizmatic film intro.ts --frame 2.5,7 --width 1280
  vizmatic film intro.ts --every 5 --sheet --width 480
  vizmatic film intro.ts --cost --most-cost 1.2
  vizmatic examples/attention-head.tsx --out dist/frames --theme dark,light
  vizmatic ./frame.tsx --out ./dist/frames --theme dark
  vizmatic ./frame.tsx --out ./dist/frames --theme light --background theme
  vizmatic check ./frame.tsx --theme dark,light --json
  vizmatic render examples --out docs/assets/examples --theme dark --watermark Vizmatic
  vizmatic render frames/attention.tsx --out dist/frames --theme dark,light
  vizmatic gif examples/animated-pipeline.tsx --out docs/assets/examples --theme dark --watermark Vizmatic
  vizmatic video examples/nccl-all-reduce.tsx --out dist/videos --theme dark --fps 60`
}

function usage(): never {
    console.error(usageText())
    process.exit(1)
}

function help(): never {
    console.log(usageText())
    process.exit(0)
}

const WATERMARK_POSITIONS = new Set<WatermarkPosition>(['top-left', 'top-right', 'bottom-left', 'bottom-right'])
const IMAGE_MIME_BY_EXT: Record<string, string> = {
    '.apng': 'image/apng',
    '.avif': 'image/avif',
    '.gif': 'image/gif',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
}

function imageMime(source: string): string {
    return IMAGE_MIME_BY_EXT[extname(source).toLowerCase()] ?? 'application/octet-stream'
}

async function imageSourceToDataUri(source: string): Promise<string> {
    if (/^(data:|https?:\/\/)/i.test(source)) return source
    const filePath = resolve(source)
    const data = await readFile(filePath)
    return `data:${imageMime(filePath)};base64,${data.toString('base64')}`
}

async function resolveWatermarkAssets(watermark: WatermarkInput | undefined): Promise<WatermarkInput | undefined> {
    if (watermark == null || typeof watermark !== 'object') return watermark
    if (isReactElement(watermark) || !('image' in watermark) || !watermark.image) return watermark

    if (typeof watermark.image === 'string') {
        return {
            ...watermark,
            image: await imageSourceToDataUri(watermark.image),
        }
    }

    return {
        ...watermark,
        image: {
            ...watermark.image,
            src: await imageSourceToDataUri(watermark.image.src),
        },
    }
}

function resolveSelfEntry(): string | undefined {
    const moduleDir = dirname(fileURLToPath(import.meta.url))
    const bundledEntry = join(moduleDir, 'index.cjs')
    if (existsSync(bundledEntry)) return bundledEntry

    const sourceEntry = join(moduleDir, 'index.ts')
    if (existsSync(sourceEntry)) return sourceEntry

    try {
        return cliRequire.resolve('vizmatic')
    } catch {
        return undefined
    }
}

function resolveSelfImportEntry(): string | undefined {
    const moduleDir = dirname(fileURLToPath(import.meta.url))
    const bundledEntry = join(moduleDir, 'index.js')
    if (existsSync(bundledEntry)) return bundledEntry

    const sourceEntry = join(moduleDir, 'index.ts')
    if (existsSync(sourceEntry)) return sourceEntry

    return undefined
}

function resolveSelfImportSpecifier(): string {
    const entry = resolveSelfImportEntry()
    return entry ? pathToFileURL(entry).href : 'vizmatic'
}

/** What a film imports beside the figures: its name in the package, and its source. */
const STAGE_ENTRIES = {
    stage: { bundle: 'stage', source: 'stage/index.ts' },
    'stage/export': { bundle: 'stage-export', source: 'stage-export.ts' },
    parts: { bundle: 'parts', source: 'parts.ts' },
    tabletop: { bundle: 'tabletop', source: 'tabletop.ts' },
} as const
type StageEntry = keyof typeof STAGE_ENTRIES

/** Find the engine beside the CLI, so a film works without a local install of the package. */
function resolveStageImportSpecifier(subpath: StageEntry): string {
    const moduleDir = dirname(fileURLToPath(import.meta.url)), { bundle, source } = STAGE_ENTRIES[subpath]
    for (const candidate of [`${bundle}.js`, source]) {
        const path = join(moduleDir, candidate)
        if (existsSync(path)) return pathToFileURL(path).href
    }
    return `vizmatic/${subpath}`
}

function resolveReactImportSpecifier(): string {
    const entry = resolveFrameDependency('react') ?? 'react'
    return isAbsolute(entry) ? pathToFileURL(entry).href : entry
}

/** CommonJS entry of the engine beside this CLI, for a film loaded without a local install. */
function resolveStageEntry(subpath: StageEntry): string | undefined {
    const moduleDir = dirname(fileURLToPath(import.meta.url)), { bundle, source } = STAGE_ENTRIES[subpath]
    for (const candidate of [`${bundle}.cjs`, source]) {
        const path = join(moduleDir, candidate)
        if (existsSync(path)) return path
    }
    return undefined
}

function resolveFrameDependency(request: string): string | undefined {
    try {
        if (request === 'vizmatic') return resolveSelfEntry()
        if (request === 'vizmatic/stage') return resolveStageEntry('stage')
        if (request === 'vizmatic/stage/export') return resolveStageEntry('stage/export')
        if (request === 'vizmatic/parts') return resolveStageEntry('parts')
        if (request === 'vizmatic/tabletop') return resolveStageEntry('tabletop')
        if (request === 'react' || request.startsWith('react/')) return cliRequire.resolve(request)
    } catch {
        return undefined
    }
    return undefined
}

function installFrameDependencyAliases() {
    if (frameDependencyAliasesInstalled) return
    frameDependencyAliasesInstalled = true

    const moduleWithResolver = Module as unknown as { _resolveFilename: ResolveFilename }
    const resolveFilename = moduleWithResolver._resolveFilename
    moduleWithResolver._resolveFilename = function resolveFrameDependencyAlias(request, parent, isMain, options) {
        return resolveFrameDependency(request) ?? resolveFilename.call(this, request, parent, isMain, options)
    }
}

function maskStringsAndComments(source: string): string {
    const masked = source.split('')
    let mode: 'code' | 'line-comment' | 'block-comment' | 'string' = 'code'
    let quote: '"' | "'" | '`' | undefined
    let escaped = false

    for (let index = 0; index < source.length; index += 1) {
        const character = source[index]
        const next = source[index + 1]

        if (mode === 'line-comment') {
            if (character === '\n') mode = 'code'
            else masked[index] = ' '
            continue
        }
        if (mode === 'block-comment') {
            if (character !== '\n') masked[index] = ' '
            if (character === '*' && next === '/') {
                masked[index + 1] = ' '
                index += 1
                mode = 'code'
            }
            continue
        }
        if (mode === 'string') {
            if (character !== '\n') masked[index] = ' '
            if (escaped) escaped = false
            else if (character === '\\') escaped = true
            else if (character === quote) {
                quote = undefined
                mode = 'code'
            }
            continue
        }
        if (character === '/' && next === '/') {
            masked[index] = ' '
            masked[index + 1] = ' '
            index += 1
            mode = 'line-comment'
            continue
        }
        if (character === '/' && next === '*') {
            masked[index] = ' '
            masked[index + 1] = ' '
            index += 1
            mode = 'block-comment'
            continue
        }
        if (character === '"' || character === "'" || character === '`') {
            masked[index] = ' '
            quote = character
            mode = 'string'
        }
    }

    return masked.join('')
}

function rewriteStaticModuleSpecifier(statement: string, specifier: string, replacement: string): string {
    const escaped = escapeRegExp(specifier)
    const fromPattern = new RegExp(`(\\bfrom\\s+)(["'])${escaped}\\2`)
    const sideEffectPattern = new RegExp(`(^\\s*import\\s+)(["'])${escaped}\\2`, 'm')
    return statement
        .replace(fromPattern, (_match, before: string) => `${before}${replacement}`)
        .replace(sideEffectPattern, (_match, before: string) => `${before}${replacement}`)
}

function rewriteRelativeImports(statement: string, framePath: string): string {
    const specifier = staticImportSource(statement)
    if (!specifier?.match(/^\.{1,2}\//)) return statement
    const replacement = JSON.stringify(resolveRelativeImportSpecifier(dirname(framePath), specifier))
    return rewriteStaticModuleSpecifier(statement, specifier, replacement)
}

const REACT_IMPORT_BINDING = /^\s*import\s+(?:React(?:\s*,|\s+from)|\*\s+as\s+React\s+from|\{[^}]*\bdefault\s+as\s+React\b[^}]*\}\s+from)/m

function hasReactImportBinding(source: string): boolean {
    return REACT_IMPORT_BINDING.test(maskStringsAndComments(source))
}

function containsJsx(source: string): boolean {
    return /<[A-Za-z][A-Za-z0-9.:-]*(\s|\/|>)/.test(source)
}

function installTemporaryGlobalReactBinding(react: ReactModule): () => void {
    const globalScope = globalThis as typeof globalThis & { React?: ReactModule }
    const hadOwnBinding = Object.prototype.hasOwnProperty.call(globalScope, 'React')
    const previousBinding = globalScope.React
    globalScope.React = react
    return () => {
        if (hadOwnBinding) globalScope.React = previousBinding
        else Reflect.deleteProperty(globalScope, 'React')
    }
}

async function withTemporaryGlobalReact<T>(callback: () => Promise<T>): Promise<T> {
    const react = await loadReact()
    const restore = installTemporaryGlobalReactBinding(react)
    try {
        return await callback()
    } finally {
        restore()
    }
}

function withTemporaryGlobalReactSync<T>(callback: () => T): T {
    if (!cachedReact) throw new Error('React runtime was not initialized before executing a JSX frame.')
    const restore = installTemporaryGlobalReactBinding(cachedReact)
    try {
        return callback()
    } finally {
        restore()
    }
}

let registeredTsxImport: ((specifier: string, parentURL: string) => Promise<unknown>) | undefined
let tsxLoaderRegistered = false

function needsProcessWideTsxLoader(): boolean {
    const [nodeMajor, nodeMinor, nodePatch] = process.versions.node.split('.').map(Number)
    return nodeMajor >= 24
        || (nodeMajor === 22 && (nodeMinor > 22 || (nodeMinor === 22 && nodePatch >= 3)))
}

async function importWithTsx<T>(url: string): Promise<T> {
    // Node 22.22.2 and 23.11.1 need a scoped importer; process-wide loading triggers ERR_REQUIRE_CYCLE_MODULE.
    // Node 22.22.3+ and 24+ use process-wide loading; Node 24's scoped importer cannot resolve TSX URLs.
    if (typeof Module.register === 'function' && !needsProcessWideTsxLoader()) {
        let scopedImport = registeredTsxImport
        if (!scopedImport) {
            const { register } = await import('tsx/esm/api') as unknown as {
                register: (options: { namespace: string }) => {
                    import: (specifier: string, parentURL: string) => Promise<unknown>
                }
            }
            scopedImport = register({ namespace: randomUUID() }).import
            registeredTsxImport = scopedImport
        }
        return await scopedImport(url, import.meta.url) as T
    }

    if (needsProcessWideTsxLoader()) {
        if (!tsxLoaderRegistered) {
            const { register } = await import('tsx/esm/api') as unknown as { register: () => unknown }
            register()
            tsxLoaderRegistered = true
        }
        return await import(url) as T
    }

    const { tsImport } = await import('tsx/esm/api')
    return await tsImport<T>(url, import.meta.url)
}

function rewritePackageImports(source: string, packageName: string, replacement: string): string {
    const lines = source.split('\n')
    const maskedLines = maskStringsAndComments(source).split('\n')
    const rewritten: string[] = []

    for (let index = 0; index < lines.length; index += 1) {
        const startsStaticModuleStatement = /^\s*import(?:\s|[{'"*])/.test(maskedLines[index] ?? '')
            || /^\s*export\s*(?:\{|\*)/.test(maskedLines[index] ?? '')
        if (!startsStaticModuleStatement) {
            rewritten.push(lines[index])
            continue
        }

        const imported = readStaticImport(lines, index)
        const specifier = staticImportSource(imported.statement)
        rewritten.push(specifier === packageName
            ? rewriteStaticModuleSpecifier(imported.statement, specifier, replacement)
            : imported.statement)
        index = imported.end
    }

    return rewritten.join('\n')
}

function rewriteFrameModuleImports(source: string): string {
    const selfImport = JSON.stringify(resolveSelfImportSpecifier())
    const reactImport = JSON.stringify(resolveReactImportSpecifier())
    const own = (Object.keys(STAGE_ENTRIES) as StageEntry[]).reduce(
        (text, entry) => rewritePackageImports(text, `vizmatic/${entry}`, JSON.stringify(resolveStageImportSpecifier(entry))),
        rewritePackageImports(source, 'vizmatic', selfImport),
    )
    const rewritten = rewritePackageImports(own, 'react', reactImport)
    const hasReactBinding = hasReactImportBinding(rewritten)
    return `/** @jsxRuntime classic */\n${hasReactBinding ? '' : 'const React = globalThis.React\n'}${rewritten}`
}

function resolveRelativeImportSpecifier(frameDir: string, specifier: string): string {
    const absolute = resolve(frameDir, specifier)
    if (existsSync(absolute)) return absolute

    for (const extension of IMPORT_RESOLUTION_EXTENSIONS) {
        const candidate = `${absolute}${extension}`
        if (existsSync(candidate)) return candidate
    }

    for (const extension of IMPORT_RESOLUTION_EXTENSIONS) {
        const candidate = join(absolute, `index${extension}`)
        if (existsSync(candidate)) return candidate
    }

    return absolute
}

function readDimensionLine(line: string): { name: 'width' | 'height'; value: number } | undefined {
    const candidate = line.replace(/^\s*\/\/\s*/, '').replace(/\s*\/\/.*$/, '')
    const match = candidate.match(/^\s*(?:export\s+)?(?:(?:const|let|var)\s+)?(width|height)\s*[:=]\s*(\d+)\s*;?\s*$/i)
    if (!match?.[1] || !match[2]) return undefined
    return { name: match[1].toLowerCase() as 'width' | 'height', value: Number(match[2]) }
}

type PresetLine = {
    preset?: ThemePreset
    requested: string
}

function readPresetLine(line: string): PresetLine | undefined {
    return readSharedPresetLine(line)
}

function readFrameDimension(jsx: string, name: 'width' | 'height'): number | undefined {
    const frameOpen = jsx.match(/<Frame\b[^>]*>/)?.[0]
    const value = frameOpen?.match(new RegExp(`${name}\\s*=\\s*(?:{(\\d+)}|"(\\d+)"|'(\\d+)'|(\\d+))`))
    const raw = value?.[1] ?? value?.[2] ?? value?.[3] ?? value?.[4]
    return raw ? Number(raw) : undefined
}

function staticImportSource(statement: string): string | undefined {
    const match = statement.trim().match(/(?:\bfrom\s+)?(["'])([^"']+)\1\s*;?(?:\s*\/\/.*)?$/s)
    return match?.[2]
}

function readStaticImport(lines: string[], start: number): { statement: string; end: number } {
    const statement = [lines[start]]
    let end = start

    while (staticImportSource(statement.join('\n')) == null && end + 1 < lines.length) {
        end += 1
        statement.push(lines[end])
    }

    return { statement: statement.join('\n'), end }
}

function bareFrameAlias(name: string): string {
    return `__Vizmatic_${name}`
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

async function bareFrameExportsForSource(source: string): Promise<string[]> {
    const exportsList = await getBareFrameExports()
    return exportsList.filter((name) => {
        if (name === 'getThemeColors') return true
        const escapedName = escapeRegExp(name)
        if (/^[A-Z]/.test(name)) return new RegExp(`<\\/?${escapedName}(?:\\s|>|/)|\\b${escapedName}\\s*\\(`).test(source)
        return new RegExp(`\\b${escapedName}\\b`).test(source)
    })
}

function buildAutoImportStatement(names: string[]): string {
    const specifiers = names.map((name) => `    ${name} as ${bareFrameAlias(name)}`).join(',\n')
    return `import {\n${specifiers}\n} from ${JSON.stringify(resolveSelfImportSpecifier())}`
}

function buildAutoImportDeclarations(names: string[], preset: ThemePreset): string {
    return names.map((name) => {
        if (name === 'getThemeColors') {
            return `const getThemeColors = (theme, requestedPreset = ${JSON.stringify(preset)}) => __getTheme(theme, requestedPreset);`
        }
        if (name === 'Watermark' || name === 'MathText') return `const ${name} = ${bareFrameAlias(name)};`
        if (name === 'DotPoint' || name === 'DashedLine') return `const ${name} = __withTheme(${bareFrameAlias(name)}, true);`
        if (/^[A-Z]/.test(name)) return `const ${name} = __withTheme(${bareFrameAlias(name)});`
        return `const ${name} = ${bareFrameAlias(name)};`
    }).join('\n')
}

async function buildBareFrameModule(framePath: string, source: string): Promise<string | undefined> {
    const imports: string[] = []
    const bodyLines: string[] = []
    let width: number | undefined
    let height: number | undefined
    let preset: ThemePreset = 'default'
    let density: Density | undefined
    let animationDuration: number | undefined
    let animationFps: number | undefined
    let themeColors: PlaygroundThemeColors = {}
    let sourceBackground: PlaygroundBackground | undefined

    const lines = source.split(/\r?\n/)
    const maskedLines = maskStringsAndComments(source).split(/\r?\n/)

    for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index]
        const trimmed = maskedLines[index]?.trim() ?? ''
        if (trimmed === 'import' || trimmed.startsWith('import ')) {
            const imported = readStaticImport(lines, index)
            const specifier = staticImportSource(imported.statement)
            if (specifier !== 'react' && specifier !== 'vizmatic') {
                imports.push(rewriteRelativeImports(imported.statement, framePath))
            }
            index = imported.end
            continue
        }

        bodyLines.push(line)
    }

    const body = bodyLines.join('\n')
    const jsxStart = findBareRootJsxStart(body)
    if (jsxStart < 0) return undefined

    const setupLines: string[] = []
    let metadataPreamble = true
    let metadataBlockComment = false
    for (const line of body.slice(0, jsxStart).split(/\r?\n/)) {
        const trimmed = line.trim()
        if (metadataBlockComment) {
            if (trimmed.includes('*/')) metadataBlockComment = false
            setupLines.push(line)
            continue
        }
        if (trimmed.startsWith('/*')) {
            metadataBlockComment = !trimmed.slice(2).includes('*/')
            setupLines.push(line)
            continue
        }

        const dimension = metadataPreamble ? readDimensionLine(line) : undefined
        if (dimension) {
            if (dimension.name === 'width') width = dimension.value
            if (dimension.name === 'height') height = dimension.value
            continue
        }

        const frameDensity = metadataPreamble ? line.match(/^\s*(?:\/\/\s*)?(?:export\s+)?(?:(?:const|let|var)\s+)?density\s*[:=]\s*['"]?([\w.]+)['"]?\s*;?\s*$/) : undefined
        if (frameDensity?.[1]) {
            density = parseDensity(frameDensity[1])
            continue
        }

        const framePreset = metadataPreamble ? readPresetLine(line) : undefined
        if (framePreset) {
            if (framePreset.preset) preset = framePreset.preset
            else {
                console.warn(
                    `warning: Unknown preset ${JSON.stringify(framePreset.requested)}; using "default". Available presets: "default", "engineering".`,
                )
            }
            continue
        }

        const animationLine = metadataPreamble ? readAnimationLine(line) : undefined
        if (animationLine) {
            if (animationLine.name === 'animationDuration') animationDuration = animationLine.value
            else animationFps = animationLine.value
            continue
        }

        if (metadataPreamble && isThemeColorsMetadataLine(line)) {
            themeColors = parseThemeColorsMetadataLine(line) ?? {}
            continue
        }

        if (metadataPreamble && isBackgroundMetadataLine(line)) {
            sourceBackground = parseBackgroundMetadataLine(line)
            continue
        }

        if (trimmed && !trimmed.startsWith('//')) metadataPreamble = false
        setupLines.push(line)
    }

    const setup = setupLines.join('\n').replace(/^\s*export\s+/gm, '')
    if (animationFps !== undefined && animationDuration === undefined) {
        throw new Error('animationFps requires animationDuration in the metadata preamble.')
    }
    const hasAnimationMetadata = animationDuration !== undefined
    if (animationDuration !== undefined) {
        validatePlaygroundAnimation({ duration: animationDuration, fps: animationFps ?? 10 })
    }

    const jsx = extractRootJsx(body.slice(jsxStart).trim().replace(/^export\s+default\s+/, ''))
    const rootComponent = jsx.match(/^\s*<([A-Za-z][\w.]*)\b/)?.[1]
    const declaresThemeColors = /\b(?:const|let|var)\s+c\b/.test(setup)

    const frameWidth = readFrameDimension(jsx, 'width')
    const frameHeight = readFrameDimension(jsx, 'height')
    const autoSize = {
        width: width == null && frameWidth == null,
        height: height == null && frameHeight == null,
    }
    width ??= frameWidth ?? DEFAULT_FRAME_WIDTH
    height ??= frameHeight ?? DEFAULT_FRAME_HEIGHT
    const autoImports = await bareFrameExportsForSource(body)
    // Keep injected values outside the source scope, as in the browser renderer. Source bindings then shadow them naturally.
    const createBody = hasAnimationMetadata
        ? `    const c = __theme
    const t = 0
    return (() => {
${setup}
        return (
${jsx}
        )
    })()`
        : `${declaresThemeColors ? '' : '    const c = __theme\n'}${setup}
    return (
${jsx}
    )`

    return `/** @jsxRuntime classic */
const React = globalThis.React
${buildAutoImportStatement(autoImports)}
${imports.join('\n')}

function __getTheme(theme, requestedPreset = ${JSON.stringify(preset)}) {
    return { ...__Vizmatic_getThemeColors(theme, requestedPreset), ...${JSON.stringify(themeColors)} }
}
let __theme = __getTheme('dark')
function __withTheme(Component, returnsArray = false) {
    function VizmaticAutoTheme(props) {
        const themedProps = props?.c ? props : { ...props, c: __theme }
        return returnsArray
            ? React.createElement(React.Fragment, null, Component(themedProps))
            : React.createElement(Component, themedProps)
    }
    VizmaticAutoTheme.__vizmaticPrimitive = true
    const chartMarker = Symbol.for('vizmatic.canvasChartComponent')
    if (Component[chartMarker]) Object.defineProperty(VizmaticAutoTheme, chartMarker, { value: true })
    return VizmaticAutoTheme
}
const Frame = ({ children }) => React.createElement(React.Fragment, null, children)
${buildAutoImportDeclarations(autoImports, preset)}

export const width = ${width}
export const height = ${height}
export const __vizmaticAutoSize = ${JSON.stringify(autoSize)}
${density !== undefined ? `export const density = ${JSON.stringify(density)}` : ''}
export const __vizmaticThemeColors = ${JSON.stringify(themeColors)}
export const __vizmaticBackground = ${JSON.stringify(sourceBackground)}
export const __vizmaticPreset = ${JSON.stringify(preset)}
export const __vizmaticRootComponent = ${JSON.stringify(rootComponent)}

export function create(theme = 'dark') {
    __theme = __getTheme(theme)
${createBody}
}

export default { create, width, height }
`
}

function hasAnimationMetadataPreamble(source: string): boolean {
    let metadataPreamble = true
    let metadataBlockComment = false
    const lines = source.split(/\r?\n/)
    const maskedLines = maskStringsAndComments(source).split(/\r?\n/)

    for (let index = 0; index < lines.length && metadataPreamble; index += 1) {
        const line = lines[index] ?? ''
        const trimmed = maskedLines[index]?.trim() ?? ''
        if (metadataBlockComment) {
            if (trimmed.includes('*/')) metadataBlockComment = false
            continue
        }
        if (trimmed.startsWith('/*')) {
            metadataBlockComment = !trimmed.slice(2).includes('*/')
            continue
        }

        if (readDimensionLine(line) || readPresetLine(line)) continue
        try {
            if (readAnimationLine(line)) return true
        } catch {
            // Keep malformed animation metadata on the bare-source path so its shared parser reports the useful validation error.
            if (/^\s*(?:\/\/\s*)?(?:export\s+)?(?:(?:const|let|var)\s+)?animation(?:Duration|Fps)\s*[:=]/.test(line)) return true
        }

        if (trimmed && !trimmed.startsWith('//')) metadataPreamble = false
    }

    return false
}

function isBareFrameSource(source: string): boolean {
    const rootJsxStart = findBareRootJsxStart(source)
    if (rootJsxStart < 0) return false

    if (hasAnimationMetadataPreamble(source.slice(0, rootJsxStart))) {
        const maskedSource = maskStringsAndComments(source)
        const exportsFrameFactory = /\bexport\s+(?:(?:async\s+)?function\s+(?:create|createScenes|createAnimation)\b|(?:const|let|var)\s+(?:create|createScenes|createAnimation)\b)/.test(maskedSource)
            || /\bexport\s*\{[^}]*\b(?:create|createScenes|createAnimation)\b[^}]*\}/s.test(maskedSource)
            || /\bexport\s+default\s+(?:(?:async\s+)?function\s+(?:create|createScenes|createAnimation)\b|(?:create|createScenes|createAnimation)\b|\{[^}]*\b(?:create|createScenes|createAnimation)\b[^}]*\})/s.test(maskedSource)
        if (!exportsFrameFactory && !/\bdefineIllustration\s*\(|\bcreateScenes\s*\(/.test(maskedSource)) return true
    }

    if (/\bdefineIllustration\s*\(/.test(source)) return false
    if (/\bcreateScenes\s*\(/.test(source)) return false
    if (/\bcreateAnimation\s*\(/.test(source)) return false
    if (/\bexport\s+(?:const|function)\s+create\b/.test(source)) return false

    return true
}

async function importBareFrame(filePath: string, source?: string): Promise<FrameModule | undefined> {
    source ??= await readFile(filePath, 'utf8')
    const moduleSource = await buildBareFrameModule(filePath, source)
    if (!moduleSource) return undefined

    const tempDir = await mkdtemp(join(tmpdir(), 'vizmatic-frame-'))
    const tempPath = join(tempDir, `${basename(filePath).replace(/\.[^.]+$/, '')}.generated.tsx`)
    await writeFile(join(tempDir, 'package.json'), '{"type":"module"}\n')
    await writeFile(tempPath, `${moduleSource}\n`)

    try {
        const mod = await withTemporaryGlobalReact(() => importWithTsx<FrameModule>(pathToFileURL(tempPath).href))
        framesNeedingGlobalReact.add(mod)
        return mod
    } finally {
        await rm(tempDir, { recursive: true, force: true })
    }
}

async function importRewrittenFrame(filePath: string, source: string): Promise<FrameModule> {
    const extension = extname(filePath)
    const stem = basename(filePath, extension)
    // The copy imports the engine by its file URL, which only an ES module can do. Beside a package.json with no
    // "type": "module", a .ts file is CommonJS, and its require() of that URL fails with "Cannot find module" for
    // a file that exists. A .mts file is an ES module in every folder.
    const tempPath = join(dirname(filePath), `.${stem}.vizmatic-${randomUUID()}${extension === '.ts' ? '.mts' : extension}`)
    await writeFile(tempPath, rewriteFrameModuleImports(source))

    try {
        return await importWithTsx<FrameModule>(pathToFileURL(tempPath).href)
    } finally {
        await rm(tempPath, { force: true })
    }
}

function parseRenderArgs(argv: string[], defaults: { maxFps?: number; outDir?: string } = {}): RenderArgs {
    const inputs: string[] = []
    let outDir = defaults.outDir ?? 'dist/frames'
    let themes: ThemeMode[] = ['dark', 'light']
    let watermark: WatermarkInput | undefined
    let watermarkOptions: WatermarkOptions | undefined
    let crop = true
    let scale: number | undefined
    let fps: number | undefined
    let background: RenderBackground | undefined
    let format: OutputFormat = 'png'

    function mutableWatermark(): WatermarkOptions {
        if (!watermarkOptions) {
            watermarkOptions = typeof watermark === 'object' && watermark !== null && !isReactElement(watermark)
                ? { ...watermark }
                : {}
            if (typeof watermark === 'string') watermarkOptions.text = watermark
            watermark = watermarkOptions
        }
        return watermarkOptions
    }

    function readOptionalValue(index: number): string | undefined {
        const next = argv[index + 1]
        if (!next || next.startsWith('-')) return undefined
        return next
    }

    function setWatermarkImageSource(src: string) {
        const current = mutableWatermark().image
        if (current && typeof current === 'object') {
            current.src = src
        } else {
            mutableWatermark().image = src
        }
    }

    function mutableWatermarkImage(): WatermarkImageOptions {
        const watermarkConfig = mutableWatermark()
        if (!watermarkConfig.image || typeof watermarkConfig.image === 'string') {
            watermarkConfig.image = { src: watermarkConfig.image ?? '' }
        }
        return watermarkConfig.image
    }

    for (let index = 0; index < argv.length; index += 1) {
        const arg = argv[index]
        if (!arg) continue

        if (arg === '--out') {
            outDir = argv[++index] ?? usage()
        } else if (arg === '--theme') {
            const raw = argv[++index] ?? usage()
            themes = raw.split(',').map((theme) => theme.trim()).filter(Boolean) as ThemeMode[]
            if (themes.length === 0 || themes.some((theme) => theme !== 'dark' && theme !== 'light')) usage()
        } else if (arg === '--brand') {
            // The label is optional, so only consume the next token when it is not another flag.
            const label = readOptionalValue(index)
            mutableWatermark().text = label ?? 'Vizmatic'
            if (label) index += 1
        } else if (arg === '--watermark') {
            const label = readOptionalValue(index)
            if (label) {
                mutableWatermark().text = label
                index += 1
            } else {
                watermark = true
                watermarkOptions = undefined
            }
        } else if (arg === '--watermark-text') {
            const rawText = argv[++index] ?? usage()
            mutableWatermark().text = rawText === 'false' || rawText === 'none' ? false : rawText
        } else if (arg === '--watermark-icon') {
            const rawIcon = argv[++index] ?? usage()
            mutableWatermark().icon = rawIcon === 'false' || rawIcon === 'none' ? false : rawIcon
        } else if (arg === '--watermark-image') {
            setWatermarkImageSource(argv[++index] ?? usage())
        } else if (arg === '--watermark-image-width') {
            const width = Number(argv[++index])
            if (!Number.isFinite(width) || width <= 0) usage()
            mutableWatermarkImage().width = width
        } else if (arg === '--watermark-image-height') {
            const height = Number(argv[++index])
            if (!Number.isFinite(height) || height <= 0) usage()
            mutableWatermarkImage().height = height
        } else if (arg === '--watermark-position') {
            const position = argv[++index] as WatermarkPosition | undefined
            if (!position || !WATERMARK_POSITIONS.has(position)) usage()
            mutableWatermark().position = position
        } else if (arg === '--no-brand') {
            watermark = false
            watermarkOptions = undefined
        } else if (arg === '--no-watermark') {
            watermark = false
            watermarkOptions = undefined
        } else if (arg === '--no-crop') {
            crop = false
        } else if (arg === '--transparent' || arg === '--transparent-background') {
            background = 'transparent'
        } else if (arg === '--density') {
            requestedDensity = parseDensity(argv[++index])
        } else if (arg === '--background') {
            background = argv[++index] ?? usage()
        } else if (arg === '--scale') {
            const rawScale = Number(argv[++index])
            if (!Number.isFinite(rawScale) || rawScale <= 0) usage()
            scale = rawScale
        } else if (arg === '--fps') {
            const rawFps = Number(argv[++index])
            if (!Number.isInteger(rawFps) || rawFps < 1 || rawFps > (defaults.maxFps ?? 50)) usage()
            fps = rawFps
        } else if (arg === '--format') {
            const rawFormat = argv[++index]
            if (rawFormat !== 'png' && rawFormat !== 'svg' && rawFormat !== 'both') usage()
            format = rawFormat
        } else if (arg.startsWith('-')) {
            usage()
        } else {
            inputs.push(arg)
        }
    }

    if (inputs.length === 0) usage()
    return { inputs, outDir, themes, watermark, crop, scale, fps, background, format }
}

function parseVideoArgs(argv: string[]): VideoArgs {
    const common: string[] = []
    const video: Pick<VideoArgs, 'audioPath' | 'ffmpegPath' | 'preset' | 'crf' | 'threads'> = {}
    for (let index = 0; index < argv.length; index++) {
        const arg = argv[index]
        if (arg === '--audio' || arg === '--ffmpeg' || arg === '--preset' || arg === '--crf' || arg === '--threads') {
            const value = argv[++index]
            if (!value || value.startsWith('--')) throw new Error(`${arg} requires a value`)
            if (arg === '--audio') video.audioPath = value
            else if (arg === '--ffmpeg') video.ffmpegPath = value
            else if (arg === '--preset') video.preset = value
            else if (arg === '--crf') video.crf = Number(value)
            else video.threads = Number(value)
        } else {
            common.push(arg)
        }
    }
    return { ...parseRenderArgs(common, { maxFps: 120, outDir: 'dist/videos' }), ...video }
}

async function parseCheckArgs(argv: string[]): Promise<CheckArgs> {
    const inputs: string[] = []
    let themes: ThemeMode[] = ['dark', 'light']
    let background: RenderBackground | undefined
    let json = false
    let looks: LookName[] = []
    let explicitTheme = false
    let motion = false
    let contentTop: number | undefined
    let textMargin: number | undefined
    let textGap: number | undefined
    let textSize: number | undefined
    let emptySpace: number | undefined
    let emptySeconds: number | undefined
    let readingSpeed: number | undefined
    let flashes = false
    let flashSeconds: number | undefined
    let pictureReport = false
    let stillSeconds: number | undefined
    let stepped = false
    let solids: 'cpu' | 'gpu' | undefined

    for (let index = 0; index < argv.length; index += 1) {
        const arg = argv[index]
        if (!arg) continue

        if (arg === '--solids') {
            const { parseSolids } = await loadFilmCli()
            solids = parseSolids(argv[++index] ?? usage())
        } else if (arg === '--theme') {
            const raw = argv[++index] ?? usage()
            themes = raw.split(',').map((theme) => theme.trim()).filter(Boolean) as ThemeMode[]
            if (themes.length === 0 || themes.some((theme) => theme !== 'dark' && theme !== 'light')) usage()
            explicitTheme = true
        } else if (arg === '--look') {
            const raw = argv[++index] ?? usage()
            looks = raw.split(',').map((look) => look.trim()).filter(Boolean) as LookName[]
            const { isLookName } = await loadFilmCli()
            const unknown = looks.find((look) => !isLookName(look))
            if (unknown || looks.length === 0) throw new Error(`Unknown look ${JSON.stringify(unknown ?? raw)}. Run "vizmatic looks" to see all looks.`)
        } else if (arg === '--transparent' || arg === '--transparent-background') {
            background = 'transparent'
        } else if (arg === '--density') {
            requestedDensity = parseDensity(argv[++index])
        } else if (arg === '--background') {
            background = argv[++index] ?? usage()
        } else if (arg === '--json') {
            json = true
        } else if (arg === '--motion') {
            motion = true
        } else if (arg === '--content-top') {
            contentTop = Number(argv[++index])
            if (!Number.isFinite(contentTop) || contentTop < 0) throw new Error('--content-top needs a canvas y in pixels, such as 200')
        } else if (arg === '--text-margin') {
            textMargin = Number(argv[++index])
            if (!Number.isFinite(textMargin) || textMargin < 0) throw new Error('--text-margin needs a distance in canvas pixels, such as 40. 0 turns the rule off')
        } else if (arg === '--text-gap') {
            textGap = Number(argv[++index])
            if (!Number.isFinite(textGap) || textGap < 0) throw new Error('--text-gap needs a part of the font size, such as 0.3. 0 turns the rule off')
        } else if (arg === '--text-size') {
            textSize = Number(argv[++index])
            if (!Number.isFinite(textSize) || textSize < 0) throw new Error('--text-size needs the least size of text in pixels of a frame that is 1080 high, such as 26. 0 turns the rule off')
        } else if (arg === '--empty-space') {
            emptySpace = Number(argv[++index])
            if (!Number.isFinite(emptySpace) || emptySpace < 0 || emptySpace >= 1) throw new Error('--empty-space needs the largest part of the frame that may stay empty in one piece, from 0 to 1, such as 0.5. 0 turns the rule off')
        } else if (arg === '--empty-seconds') {
            emptySeconds = Number(argv[++index])
            if (!Number.isFinite(emptySeconds) || emptySeconds <= 0) throw new Error('--empty-seconds needs a positive number of seconds, such as 4 or 2. Use it with --empty-space')
        } else if (arg === '--stepped') {
            stepped = true
        } else if (arg === '--flashes') {
            // The rule looks at each frame.
            flashes = motion = true
        } else if (arg === '--flash-seconds') {
            flashSeconds = Number(argv[++index])
            if (!Number.isFinite(flashSeconds) || flashSeconds <= 0) throw new Error('--flash-seconds needs the seconds that a flash lasts at the most, such as 0.13. Use it with --flashes')
        } else if (arg === '--picture-report') {
            pictureReport = true
        } else if (arg === '--still-seconds') {
            stillSeconds = Number(argv[++index])
            if (!Number.isFinite(stillSeconds) || stillSeconds < 0) throw new Error('--still-seconds needs the seconds that a picture may stay the same while the voice speaks, such as 4. Use it with --picture-report. 0 turns the rule off')
        } else if (arg === '--reading-speed') {
            readingSpeed = Number(argv[++index])
            if (!Number.isFinite(readingSpeed) || readingSpeed < 0) throw new Error('--reading-speed needs a number of characters per second, such as 20. 0 turns the rule off')
        } else if (arg.startsWith('-')) {
            usage()
        } else {
            inputs.push(arg)
        }
    }

    if (inputs.length === 0) usage()
    // An option that does nothing without its switch hides a mistake.
    if (flashSeconds !== undefined && !flashes) throw new Error('--flash-seconds needs --flashes, which looks for things that show for a few frames')
    if (stillSeconds !== undefined && !pictureReport) throw new Error('--still-seconds needs --picture-report, which looks at the pictures of the film')
    return { inputs, themes, background, json, looks, explicitTheme, motion, contentTop, textMargin, textGap, textSize, emptySpace, emptySeconds, readingSpeed, flashes, flashSeconds, pictureReport, stillSeconds, stepped, solids }
}

async function findFrameFiles(inputs: string[]): Promise<string[]> {
    const files = new Set<string>()

    async function walk(path: string, explicit: boolean) {
        const resolved = resolve(path)
        const entries = await readdir(resolved, { withFileTypes: true }).catch(() => undefined)
        if (!entries) {
            if (explicit && !existsSync(resolved)) {
                throw new Error(`Input path not found: ${path}`)
            }
            if (RENDER_EXTENSIONS.has(extname(resolved)) && !resolved.endsWith('.d.ts')) {
                files.add(resolved)
            }
            return
        }

        for (const entry of entries) {
            const next = join(resolved, entry.name)
            if (entry.isDirectory()) {
                if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('_')) continue
                await walk(next, false)
            } else if (RENDER_EXTENSIONS.has(extname(entry.name)) && !entry.name.endsWith('.d.ts')) {
                files.add(next)
            }
        }
    }

    for (const input of inputs) {
        await walk(input, true)
    }

    return [...files].sort()
}

function commonDirectory(paths: string[]): string {
    let candidate = dirname(paths[0] ?? process.cwd())
    while (!paths.every((path) => {
        const rel = relative(candidate, path)
        return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel))
    })) {
        const parent = dirname(candidate)
        if (parent === candidate) return candidate
        candidate = parent
    }
    return candidate
}

function outputStems(files: string[]): Map<string, string> {
    const basenameCounts = new Map<string, number>()
    for (const file of files) {
        const name = basename(file, extname(file))
        basenameCounts.set(name, (basenameCounts.get(name) ?? 0) + 1)
    }

    const root = commonDirectory(files)
    const stems = new Map<string, string>()
    const used = new Map<string, string>()
    for (const file of files) {
        const base = basename(file, extname(file))
        const stem = basenameCounts.get(base) === 1
            ? base
            : relative(root, file).slice(0, -extname(file).length).split(sep).join('__')
        const previous = used.get(stem)
        if (previous) {
            throw new Error(`output name collision for ${relative(process.cwd(), previous)} and ${relative(process.cwd(), file)}: ${stem}`)
        }
        used.set(stem, file)
        stems.set(file, stem)
    }
    return stems
}

async function importFrame(filePath: string): Promise<FrameModule> {
    installFrameDependencyAliases()
    const url = pathToFileURL(filePath).href
    if (!RENDER_EXTENSIONS.has(extname(filePath))) return await import(url) as FrameModule

    const source = await readFile(filePath, 'utf8')
    const isBareFrame = isBareFrameSource(source)
    const preferBareFrame = isBareFrame && !/\bexport\s+default\b/.test(source)
    const needsGlobalReactBinding = !hasReactImportBinding(source) && containsJsx(source)

    async function importWithOptionalReactBinding(loader: () => Promise<FrameModule>): Promise<FrameModule> {
        const mod = needsGlobalReactBinding ? await withTemporaryGlobalReact(loader) : await loader()
        if (needsGlobalReactBinding) {
            framesNeedingGlobalReact.add(mod)
        }
        return mod
    }

    let loadError: unknown
    const cliRunsFromTypeScript = extname(fileURLToPath(import.meta.url)) === '.ts'
    if (!needsProcessWideTsxLoader() || cliRunsFromTypeScript) {
        try {
            const mod = await importWithOptionalReactBinding(() => import(url) as Promise<FrameModule>)
            if (!isBareFrame || mod.create || mod.default || mod.createScenes || mod.createAnimation) return mod
        } catch (nativeError) {
            if (isSuspend(nativeError)) throw nativeError
            loadError = nativeError
        }
    }

    try {
        const mod = await importWithOptionalReactBinding(() => importWithTsx<FrameModule>(url))
        if (!isBareFrame || mod.create || mod.default || mod.createScenes || mod.createAnimation) return mod
    } catch (tsxError) {
        if (isSuspend(tsxError)) throw tsxError
        loadError = tsxError
        // Fall through to CLI-owned module loading.
    }

    if (preferBareFrame) {
        const bareFrame = await importBareFrame(filePath, source)
        if (bareFrame) return bareFrame
    }

    try {
        const mod = await importWithOptionalReactBinding(() => importRewrittenFrame(filePath, source))
        if (!isBareFrame || mod.create || mod.default || mod.createScenes || mod.createAnimation) return mod
    } catch (rewrittenError) {
        if (isSuspend(rewrittenError)) throw rewrittenError
        if (!isBareFrame) throw rewrittenError
    }

    if (!preferBareFrame) {
        const bareFrame = await importBareFrame(filePath, source)
        if (bareFrame) return bareFrame
    }
    throw loadError ?? new Error(`Unable to load frame ${filePath}`)
}

type NormalizedFrameModule = Required<Pick<FrameModule, 'width' | 'height'>> & FrameModule & {
    autoSize: AutoSizeAxes
}

/** Density from --density, which wins over a frame's own setting. */
let requestedDensity: Density | undefined

function normalizeAutoSize(value: FrameModule['autoSize'] | FrameModule['__vizmaticAutoSize'] | undefined, defaults: AutoSizeAxes): AutoSizeAxes {
    if (value === true) return { width: true, height: true }
    if (value === false) return { width: false, height: false }
    if (value && typeof value === 'object') {
        return {
            width: value.width ?? defaults.width,
            height: value.height ?? defaults.height,
        }
    }
    return defaults
}

function normalizeFrameModule(mod: FrameModule): NormalizedFrameModule {
    const defaultObject = typeof mod.default === 'object'
        && mod.default
        && !isReactElement(mod.default)
        && ('create' in mod.default || 'createAnimation' in mod.default || 'default' in mod.default)
        ? mod.default as Exclude<FrameModule['default'], ReactNode>
        : undefined
    const hasAutoSizeSetting = mod.autoSize != null || mod.__vizmaticAutoSize != null
    const hasWidth = mod.width != null || defaultObject?.width != null
    const hasHeight = mod.height != null || defaultObject?.height != null
    const width = mod.width ?? defaultObject?.width ?? DEFAULT_FRAME_WIDTH
    const height = mod.height ?? defaultObject?.height ?? DEFAULT_FRAME_HEIGHT
    // A frame's size suits the density it was written for. With --density, its size is a minimum:
    // asking for a larger density must grow the canvas, not fail on overflow.
    // A bare frame's __vizmaticAutoSize is derived from its size, so only an explicit autoSize opts out.
    const growForDensity = requestedDensity !== undefined && mod.autoSize == null
    const autoSize = normalizeAutoSize(mod.autoSize ?? (growForDensity ? true : mod.__vizmaticAutoSize), {
        width: !hasWidth || (!hasAutoSizeSetting && width === DEFAULT_FRAME_WIDTH),
        height: !hasHeight || (!hasAutoSizeSetting && height === DEFAULT_FRAME_HEIGHT),
    })

    const normalized = {
        ...mod,
        ...(defaultObject ?? {}),
        width,
        height,
        autoSize,
    }
    if (framesNeedingGlobalReact.has(mod)) framesNeedingGlobalReact.add(normalized)
    return normalized
}

function withFrameReactBinding<T>(mod: FrameModule, callback: () => T): T {
    const needsGlobalReactBinding = framesNeedingGlobalReact.has(mod)
    return needsGlobalReactBinding ? withTemporaryGlobalReactSync(callback) : callback()
}

function frameElement(mod: FrameModule, theme: ThemeMode, background?: RenderBackground): ReactNode {
    // Primitives can run while the frame builds, or later during layout, so both see this default.
    setDefaultDensity(requestedDensity ?? mod.density)
    const element = withFrameReactBinding(mod, () => {
        if (mod.create) return mod.create(theme)
        if (mod.default && !(typeof mod.default === 'object' && 'create' in mod.default)) return mod.default as ReactNode
        throw new Error('frame module must export create(theme) or default React element')
    })
    if (!background || (mod.__vizmaticRootComponent !== 'Board' && mod.__vizmaticRootComponent !== 'Scene')
        || !isReactElement(element) || Object.hasOwn(element.props as Record<string, unknown>, 'background')) return element
    if (!cachedReact) throw new Error('React runtime was not initialized before cloning a frame element.')
    return cachedReact.cloneElement(element as React.ReactElement<Record<string, unknown>>, { background })
}

function sourceFrameBackground(mod: FrameModule, theme: ThemeMode, requested?: RenderBackground): RenderBackground | undefined {
    const background = requested ?? mod.__vizmaticBackground
    if (background == null) return undefined
    if (background === 'theme') {
        if (mod.__vizmaticRootComponent == null && mod.__vizmaticBackground == null) return 'theme'
        return mergePlaygroundThemeColors(theme, mod.__vizmaticPreset ?? 'default', mod.__vizmaticThemeColors).bg
    }
    return background
}

type OverflowEdge = 'top' | 'right' | 'bottom' | 'left'

function overflowEdges(error: unknown): OverflowEdge[] | undefined {
    if (error && typeof error === 'object' && 'overflow' in error && (error as { name?: unknown }).name === 'CanvasOverflowError') {
        const overflow = (error as { overflow: { edges: Record<OverflowEdge, boolean> } }).overflow
        return (Object.entries(overflow.edges) as Array<[OverflowEdge, boolean]>)
            .filter(([, overflows]) => overflows)
            .map(([edge]) => edge)
    }
    const message = error instanceof Error ? error.message : String(error)
    const match = message.match(/Content overflows canvas at: ([^.]+)/)
    if (!match?.[1]) return undefined
    const edges = match[1].split(',').map((edge) => edge.trim()).filter(Boolean)
    if (edges.some((edge) => edge !== 'top' && edge !== 'right' && edge !== 'bottom' && edge !== 'left')) {
        return undefined
    }
    return edges as OverflowEdge[]
}

function growDimension(value: number, max: number): number {
    // A frame may already be larger than the limit. Growing must never shrink it.
    return Math.max(value, Math.min(max, Math.ceil((value * AUTO_SIZE_GROWTH) / 10) * 10))
}

function nextAutoSize(width: number, height: number, autoSize: AutoSizeAxes, edges: OverflowEdge[]): { width: number; height: number } | undefined {
    const growWidth = autoSize.width && (edges.includes('left') || edges.includes('right'))
    const growHeight = autoSize.height && (edges.includes('top') || edges.includes('bottom'))

    const nextWidth = growWidth ? growDimension(width, AUTO_SIZE_MAX_WIDTH) : width
    const nextHeight = growHeight ? growDimension(height, AUTO_SIZE_MAX_HEIGHT) : height

    if (nextWidth === width && nextHeight === height) return undefined
    return { width: nextWidth, height: nextHeight }
}

async function renderFrameToPng(
    mod: NormalizedFrameModule,
    theme: ThemeMode,
    options: Omit<Parameters<PublicApiModule['renderToPngWithOutput']>[1], 'width' | 'height' | 'onNodeDetected'> & { width: number; height: number; inspectLayout?: boolean },
): Promise<{ width: number; height: number; outputWidth: number; outputHeight: number; logicalOutputWidth: number; logicalOutputHeight: number; contentBounds?: { x: number; y: number; width: number; height: number }; layoutNodes: SatoriNode[] }> {
    const [, { renderToPngWithOutput }] = await Promise.all([loadReact(), loadPublicApi()])
    let width = options.width
    let height = options.height
    const { inspectLayout, ...renderOptions } = options
    const background = sourceFrameBackground(mod, theme, options.background)

    for (let attempt = 0; attempt < AUTO_SIZE_ATTEMPTS; attempt += 1) {
        try {
            const layoutNodes: SatoriNode[] = []
            const recreate = mod.create
                ? (nextTheme: ThemeMode) => frameElement(mod, nextTheme, background)
                : undefined
            const output = await renderToPngWithOutput(frameElement(mod, theme, background), {
                ...renderOptions,
                background,
                width,
                height,
                onNodeDetected: inspectLayout ? (node) => layoutNodes.push(node) : undefined,
            }, recreate, theme)
            return {
                width,
                height,
                outputWidth: output.pixelWidth,
                outputHeight: output.pixelHeight,
                logicalOutputWidth: output.width,
                logicalOutputHeight: output.height,
                contentBounds: output.contentBounds,
                layoutNodes,
            }
        } catch (error) {
            const edges = overflowEdges(error)
            const next = edges ? nextAutoSize(width, height, mod.autoSize, edges) : undefined
            if (!next || attempt === AUTO_SIZE_ATTEMPTS - 1) throw error
            width = next.width
            height = next.height
        }
    }

    return { width, height, outputWidth: width, outputHeight: height, logicalOutputWidth: width, logicalOutputHeight: height, layoutNodes: [] }
}

async function rasterizeSvgForBounds(svg: string, width: number) {
    const [{ Resvg }, { getResvgFontOptions }] = await Promise.all([loadResvg(), loadPublicApi()])
    return new Resvg(svg, {
        fitTo: { mode: 'width', value: width },
        background: 'rgba(0, 0, 0, 0)',
        font: getResvgFontOptions(svg),
    }).render()
}

function replaceSvgRootAttribute(attributes: string, name: string, value: string): string {
    const pattern = new RegExp(`\\s${name}="[^"]*"`)
    return pattern.test(attributes)
        ? attributes.replace(pattern, ` ${name}="${value}"`)
        : `${attributes} ${name}="${value}"`
}

function cropSvgToRegion(svg: string, region: CropRegion): { svg: string; width: number; height: number } {
    const x = Math.max(0, Math.floor(region.x))
    const y = Math.max(0, Math.floor(region.y))
    const width = Math.max(1, Math.ceil(region.width))
    const height = Math.max(1, Math.ceil(region.height))
    const cropped = svg.replace(/^<svg\b([^>]*)>/, (_match, attributes: string) => {
        let next = replaceSvgRootAttribute(attributes, 'width', String(width))
        next = replaceSvgRootAttribute(next, 'height', String(height))
        next = replaceSvgRootAttribute(next, 'viewBox', `${x} ${y} ${width} ${height}`)
        return `<svg${next}>`
    })
    return { svg: cropped, width, height }
}

async function renderFrameToSvg(
    mod: NormalizedFrameModule,
    theme: ThemeMode,
    options: {
        width: number
        height: number
        watermark?: WatermarkInput
        crop: boolean
        background?: RenderBackground
    },
): Promise<{ width: number; height: number; outputWidth: number; outputHeight: number; svg: string }> {
    const [, { CanvasOverflowError, detectBackgroundColor, detectContentBounds, detectLayoutOverflow, detectOverflow, renderToSvg }] = await Promise.all([
        loadReact(),
        loadPublicApi(),
    ])
    let width = options.width
    let height = options.height
    const frameBackground = sourceFrameBackground(mod, theme, options.background)
    let originalElement: ReactNode = frameElement(mod, theme, frameBackground)
    let originalSvg = ''
    let initialBounds: CropRegion | undefined
    let initialRasterHeight = height

    for (let attempt = 0; attempt < AUTO_SIZE_ATTEMPTS; attempt += 1) {
        originalElement = frameElement(mod, theme, frameBackground)
        const layoutNodes: SatoriNode[] = []
        try {
            originalSvg = await renderToSvg(originalElement, width, height, {
                background: frameBackground,
                theme,
                onNodeDetected: (node) => layoutNodes.push(node),
            })
        } catch (error) {
            const edges = overflowEdges(error)
            const next = edges ? nextAutoSize(width, height, mod.autoSize, edges) : undefined
            if (!next || attempt === AUTO_SIZE_ATTEMPTS - 1) throw error
            width = next.width
            height = next.height
            continue
        }

        const initialRaster = await rasterizeSvgForBounds(originalSvg, width)
        const pixels = pixelView(initialRaster.pixels)
        const background = detectBackgroundColor(pixels)
        const rasterOverflow = detectOverflow(pixels, initialRaster.width, initialRaster.height, background)
        const overflow = rasterOverflow.overflows ? rasterOverflow : detectLayoutOverflow(layoutNodes, width, height)
        if (overflow.overflows) {
            const edges = (Object.entries(overflow.edges) as Array<[OverflowEdge, boolean]>)
                .filter(([, overflows]) => overflows)
                .map(([edge]) => edge)
            const next = nextAutoSize(width, height, mod.autoSize, edges)
            if (!next || attempt === AUTO_SIZE_ATTEMPTS - 1) {
                throw new CanvasOverflowError(width, height, overflow)
            }
            width = next.width
            height = next.height
            continue
        }

        initialRasterHeight = initialRaster.height
        initialBounds = detectContentBounds(
            pixels,
            initialRaster.width,
            initialRaster.height,
            background,
            SVG_AUTOCROP_PADDING,
        )
        break
    }

    if (!initialBounds) throw new Error('unable to measure SVG content bounds')

    let finalWidth = width
    let finalHeight = height
    let finalElement = originalElement
    let finalSvg = originalSvg
    let viewportBounds: CropRegion | undefined = options.watermark ? undefined : initialBounds
    let viewportRasterHeight = initialRasterHeight

    const croppedHeight = initialBounds.y + initialBounds.height
    const heightSavedPercent = ((height - croppedHeight) / height) * 100
    if (options.crop && heightSavedPercent >= SVG_CROP_THRESHOLD_PERCENT) {
        finalHeight = croppedHeight
        finalElement = mod.create ? frameElement(mod, theme, frameBackground) : originalElement
    }

    const renderFinalSvg = (element: ReactNode, targetWidth: number, targetHeight: number) => renderToSvg(
        element,
        targetWidth,
        targetHeight,
        {
            watermark: options.watermark,
            background: frameBackground,
            theme,
        },
    )
    if (finalHeight < height || options.watermark) {
        finalSvg = await renderFinalSvg(finalElement, finalWidth, finalHeight)
        viewportBounds = undefined
    }

    if (finalHeight < height) {
        const cropRaster = await rasterizeSvgForBounds(finalSvg, finalWidth)
        const cropPixels = pixelView(cropRaster.pixels)
        const cropBackground = detectBackgroundColor(cropPixels)
        const cropOverflow = detectOverflow(cropPixels, cropRaster.width, cropRaster.height, cropBackground)
        if (cropOverflow.overflows) {
            finalHeight = height
            finalElement = originalElement
            finalSvg = options.watermark ? await renderFinalSvg(finalElement, finalWidth, finalHeight) : originalSvg
            viewportBounds = options.watermark ? undefined : initialBounds
            viewportRasterHeight = initialRasterHeight
        } else {
            viewportRasterHeight = cropRaster.height
            viewportBounds = detectContentBounds(
                cropPixels,
                cropRaster.width,
                cropRaster.height,
                cropBackground,
                SVG_AUTOCROP_PADDING,
            )
        }
    }

    if (options.crop) {
        if (!viewportBounds) {
            const viewportRaster = await rasterizeSvgForBounds(finalSvg, finalWidth)
            const viewportPixels = pixelView(viewportRaster.pixels)
            const viewportBackground = detectBackgroundColor(viewportPixels)
            viewportRasterHeight = viewportRaster.height
            viewportBounds = detectContentBounds(
                viewportPixels,
                viewportRaster.width,
                viewportRaster.height,
                viewportBackground,
                SVG_AUTOCROP_PADDING,
            )
        }

        if (
            viewportBounds.width < finalWidth
            || viewportBounds.height < viewportRasterHeight
        ) {
            const cropped = cropSvgToRegion(finalSvg, viewportBounds)
            finalSvg = cropped.svg
            finalWidth = cropped.width
            finalHeight = cropped.height
        }
    }

    return {
        width,
        height,
        outputWidth: finalWidth,
        outputHeight: finalHeight,
        svg: finalSvg,
    }
}

/** A film has looks in place of themes. Map --theme when someone asked for one by name. */
function looksForThemes(themes: readonly ThemeMode[], explicit: boolean): LookName[] {
    if (!explicit) return []
    return themes.map((theme) => theme === 'light' ? 'paper' : 'midnight')
}

function filmBackgroundFromCli(background: RenderBackground | undefined): string | null | undefined {
    if (background === undefined || background === 'theme') return undefined
    if (background === 'transparent' || background === 'none') return null
    return background
}

/** Show a film's frames from the static commands. A single render writes its poster. */
async function renderFilmsFromFrameCommand(
    filmFiles: string[],
    stems: Map<string, string>,
    args: RenderArgs,
    explicitTheme: boolean,
    formats: Array<'png' | 'svg' | 'mp4'>,
): Promise<void> {
    if (filmFiles.length === 0) return
    const { parseFilmArgs, runFilmCommand } = await loadFilmCli()
    const filmArgs = parseFilmArgs([filmFiles[0]!, '--out', args.outDir])
    filmArgs.looks = looksForThemes(args.themes, explicitTheme)
    filmArgs.formats = formats
    filmArgs.fps = args.fps
    filmArgs.background = filmBackgroundFromCli(args.background)
    await runFilmCommand(filmArgs, filmFiles, stems, importFrame)
}

async function renderCommand(argv: string[]) {
    const args = parseRenderArgs(argv)
    const explicitTheme = argv.includes('--theme')
    const cliWatermark = await resolveWatermarkAssets(args.watermark)
    const files = await findFrameFiles(args.inputs)
    if (files.length === 0) throw new Error('no frame files found')
    const stems = outputStems(files)

    await mkdir(args.outDir, { recursive: true })
    const manifest: Array<{
        name: string
        source: string
        width: number
        height: number
        outputWidth: number
        outputHeight: number
        outputs: string[]
        outputDetails: Array<{
            theme: ThemeMode
            format: StaticOutputFormat
            path: string
            width: number
            height: number
        }>
    }> = []

    const routedFilms: string[] = []
    for (const file of files) {
        const rawMod = await importFrame(file)
        if (isFilmModule(rawMod)) {
            routedFilms.push(file)
            continue
        }
        const mod = normalizeFrameModule(rawMod)
        const name = stems.get(file) ?? basename(file).replace(/\.[^.]+$/, '')
        const outputs: string[] = []
        const outputDetails: Array<{ theme: ThemeMode; format: StaticOutputFormat; path: string; width: number; height: number }> = []
        const moduleWatermark = await resolveWatermarkAssets(mod.watermark ?? mod.brand)
        let renderWidth = mod.width
        let renderHeight = mod.height
        let outputWidth = 0
        let outputHeight = 0

        for (const theme of args.themes) {
            const inputWidth = renderWidth
            const inputHeight = renderHeight
            let themeWidth = inputWidth
            let themeHeight = inputHeight

            if (args.format === 'png' || args.format === 'both') {
                const outputName = `${name}_${theme}.png`
                const outputPath = join(args.outDir, outputName)
                const rendered = await renderFrameToPng(mod, theme, {
                    width: inputWidth,
                    height: inputHeight,
                    outputPath,
                    watermark: cliWatermark ?? moduleWatermark,
                    crop: args.crop,
                    scale: args.scale,
                    background: args.background,
                })
                themeWidth = rendered.width
                themeHeight = rendered.height
                outputWidth = Math.max(outputWidth, rendered.outputWidth)
                outputHeight = Math.max(outputHeight, rendered.outputHeight)
                outputs.push(outputName)
                outputDetails.push({
                    theme,
                    format: 'png',
                    path: outputName,
                    width: rendered.outputWidth,
                    height: rendered.outputHeight,
                })
                console.log(`rendered ${relative(process.cwd(), outputPath)}`)
            }

            if (args.format === 'svg' || args.format === 'both') {
                const outputName = `${name}_${theme}.svg`
                const outputPath = join(args.outDir, outputName)
                const rendered = await renderFrameToSvg(mod, theme, {
                    width: inputWidth,
                    height: inputHeight,
                    watermark: cliWatermark ?? moduleWatermark,
                    crop: args.crop,
                    background: args.background,
                })
                await writeFile(outputPath, rendered.svg)
                themeWidth = rendered.width
                themeHeight = rendered.height
                outputWidth = Math.max(outputWidth, rendered.outputWidth)
                outputHeight = Math.max(outputHeight, rendered.outputHeight)
                outputs.push(outputName)
                outputDetails.push({
                    theme,
                    format: 'svg',
                    path: outputName,
                    width: rendered.outputWidth,
                    height: rendered.outputHeight,
                })
                console.log(`rendered ${relative(process.cwd(), outputPath)}`)
            }

            renderWidth = themeWidth
            renderHeight = themeHeight
        }

        manifest.push({
            name,
            source: relative(process.cwd(), file),
            width: renderWidth,
            height: renderHeight,
            outputWidth,
            outputHeight,
            outputs,
            outputDetails,
        })
    }

    if (routedFilms.length > 0) {
        const formats: Array<'png' | 'svg'> = args.format === 'both' ? ['png', 'svg'] : [args.format]
        await renderFilmsFromFrameCommand(routedFilms, stems, args, explicitTheme, formats)
    }

    if (manifest.length > 0) {
        await writeFile(join(args.outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
    }
}

interface CapturedConsoleMessage {
    severity: 'error' | 'warning'
    message: string
}

function formatConsoleArgs(args: unknown[]): string {
    return args.map((value) => {
        if (value instanceof Error) return value.message
        if (typeof value === 'string') return value
        try {
            return JSON.stringify(value)
        } catch {
            return String(value)
        }
    }).join(' ')
}

async function captureConsole<T>(run: () => Promise<T>): Promise<{
    value?: T
    error?: unknown
    messages: CapturedConsoleMessage[]
}> {
    const messages: CapturedConsoleMessage[] = []
    const original = {
        debug: console.debug,
        error: console.error,
        info: console.info,
        log: console.log,
        warn: console.warn,
    }

    console.debug = () => undefined
    console.log = () => undefined
    console.info = () => undefined
    console.warn = (...args: unknown[]) => messages.push({ severity: 'warning', message: formatConsoleArgs(args) })
    console.error = (...args: unknown[]) => messages.push({ severity: 'error', message: formatConsoleArgs(args) })

    try {
        return { value: await run(), messages }
    } catch (error) {
        return { error, messages }
    } finally {
        console.debug = original.debug
        console.error = original.error
        console.info = original.info
        console.log = original.log
        console.warn = original.warn
    }
}

function suppressConsoleOutput(): () => void {
    const original = {
        debug: console.debug,
        error: console.error,
        info: console.info,
        log: console.log,
        warn: console.warn,
    }
    console.debug = () => undefined
    console.error = () => undefined
    console.info = () => undefined
    console.log = () => undefined
    console.warn = () => undefined
    return () => {
        console.debug = original.debug
        console.error = original.error
        console.info = original.info
        console.log = original.log
        console.warn = original.warn
    }
}

function checkDiagnosticCounts(files: CheckFileReport[]) {
    const diagnostics = files.flatMap((file) => [
        ...file.diagnostics,
        ...file.themes.flatMap((theme) => theme.diagnostics),
    ])
    return {
        errors: diagnostics.filter((diagnostic) => diagnostic.severity === 'error').length,
        warnings: diagnostics.filter((diagnostic) => diagnostic.severity === 'warning').length,
        info: diagnostics.filter((diagnostic) => diagnostic.severity === 'info').length,
    }
}

function printCheckReport(files: CheckFileReport[]) {
    for (const file of files) {
        // Films print with their times and boxes as they are checked.
        if (file.film) continue
        console.log(`${file.ok ? 'ok' : 'error'} ${file.source}`)
        for (const theme of file.themes) {
            const resolved = theme.dimensions.resolved ?? theme.dimensions.input
            const output = theme.dimensions.output
            const outputLabel = output ? ` -> ${output.width}×${output.height}` : ''
            console.log(`  ${theme.ok ? 'ok' : 'error'} ${theme.theme} ${resolved.width}×${resolved.height}${outputLabel}`)
            for (const diagnostic of theme.diagnostics) {
                console.log(`    ${diagnostic.severity} ${diagnostic.code}: ${diagnostic.message}`)
                if (diagnostic.suggestion) console.log(`      ${diagnostic.suggestion}`)
            }
        }
        for (const diagnostic of file.diagnostics) {
            console.log(`  ${diagnostic.severity} ${diagnostic.code}: ${diagnostic.message}`)
        }
    }
}

function isFilmModule(mod: unknown): boolean {
    if (!mod || typeof mod !== 'object') return false
    const top = mod as { default?: { default?: unknown }; film?: unknown }
    const isFilmValue = (value: unknown): boolean =>
        Boolean(value && typeof value === 'object' && (value as { kind?: unknown }).kind === 'vizmatic.film')
    return isFilmValue(top.default) || isFilmValue(top.default?.default) || isFilmValue(top.film)
}

async function checkCommand(argv: string[]) {
    const args = await parseCheckArgs(argv)
    const restoreConsole = args.json ? suppressConsoleOutput() : undefined
    try {
        await checkCommandWithArgs(args)
    } catch (error) {
        restoreConsole?.()
        throw error
    }
}

async function checkCommandWithArgs(args: CheckArgs) {
    const files = await findFrameFiles(args.inputs)
    if (files.length === 0) throw new Error('no frame files found')

    const reports: CheckFileReport[] = []

    for (const file of files) {
        const source = relative(process.cwd(), file)
        const imported = await captureConsole(() => importFrame(file))
        const diagnostics = imported.messages.map((message) =>
            diagnosticFromMessage(message.message, message.severity),
        )

        if (!imported.value) {
            diagnostics.push({
                code: 'frame.load_error',
                severity: 'error',
                message: describeThrown(imported.error),
            })
            reports.push({ source, ok: false, diagnostics, themes: [] })
            continue
        }

        if (isFilmModule(imported.value)) {
            const { checkFilmFile, printFilmCheck } = await loadFilmCli()
            const looks = args.looks.length > 0 ? args.looks : looksForThemes(args.themes, args.explicitTheme)
            const module = imported.value
            try {
                const filmReports = await checkFilmFile(file, async () => module, looks, { motion: args.motion, contentTop: args.contentTop, textMargin: args.textMargin, textGap: args.textGap, textSize: args.textSize, emptySpace: args.emptySpace, emptySeconds: args.emptySeconds, readingSpeed: args.readingSpeed, flashes: args.flashes, flashSeconds: args.flashSeconds, pictureReport: args.pictureReport, stillSeconds: args.stillSeconds, stepped: args.stepped, solids: args.solids })
                filmReports.forEach((filmReport, index) => {
                    const mergedDiagnostics = [...diagnostics, ...filmReport.diagnostics]
                    const ok = filmReport.ok && !diagnostics.some((diagnostic) => diagnostic.severity === 'error')
                    reports.push({
                        source,
                        ok,
                        diagnostics: mergedDiagnostics,
                        themes: [],
                        film: {
                            title: filmReport.title, width: filmReport.width, height: filmReport.height,
                            duration: filmReport.duration, sampled: filmReport.sampled,
                            ...(filmReport.frames === undefined ? {} : { frames: filmReport.frames }),
                            ...(filmReport.shots ? { shots: filmReport.shots } : {}),
                            ...(looks[index] ? { look: looks[index] } : {}),
                        },
                    })
                    if (!args.json) {
                        for (const entry of diagnostics) console.error(`${entry.severity} ${entry.code}: ${entry.message}`)
                        printFilmCheck(filmReport)
                    }
                })
            } catch (error) {
                diagnostics.push({
                    code: 'frame.load_error',
                    severity: 'error',
                    message: describeThrown(error),
                })
                reports.push({ source, ok: false, diagnostics, themes: [] })
            }
            continue
        }

        const [, { checkFrame }] = await Promise.all([loadReact(), loadPublicApi()])
        const mod = normalizeFrameModule(imported.value)
        const themeReports: CheckThemeReport[] = []
        try {
            for (const theme of args.themes) {
                const background = sourceFrameBackground(mod, theme, args.background)
                const checked = await checkFrame({
                    source,
                    width: mod.width,
                    height: mod.height,
                    autoSize: mod.autoSize,
                    create: (nextTheme) => frameElement(mod, nextTheme, background),
                }, {
                    themes: [theme],
                    background,
                    failOn: 'error',
                })
                themeReports.push(...checked.themes)
            }
        } catch (error) {
            diagnostics.push({
                code: 'frame.load_error',
                severity: 'error',
                message: describeThrown(error),
            })
        }
        const ok = !diagnostics.some((diagnostic) => diagnostic.severity === 'error')
            && themeReports.every((theme) => theme.ok)
        reports.push({
            source,
            ok,
            autoSize: mod.autoSize,
            diagnostics,
            themes: themeReports,
        })
    }

    const summary = checkDiagnosticCounts(reports)
    const report = {
        schemaVersion: 1,
        command: 'check',
        ok: summary.errors === 0,
        files: reports,
        summary: {
            files: reports.length,
            ...summary,
        },
    }

    if (args.json) {
        process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
    } else {
        printCheckReport(reports)
        console.log(`checked ${report.summary.files} file(s): ${summary.errors} error(s), ${summary.warnings} warning(s), ${summary.info} info`)
    }

    if (!report.ok) process.exitCode = 1
}

async function gifCommand(argv: string[]) {
    const args = parseRenderArgs(argv)
    if (args.format !== 'png') {
        throw new Error('--format applies to static rendering only; gif always writes GIF output')
    }
    const [, { renderAnimatedGifWithOutput, renderAnimationGifWithOutput }] = await Promise.all([loadReact(), loadPublicApi()])
    const cliWatermark = await resolveWatermarkAssets(args.watermark)
    const files = await findFrameFiles(args.inputs)
    if (files.length === 0) throw new Error('no frame files found')
    const stems = outputStems(files)

    await mkdir(args.outDir, { recursive: true })
    const manifest: Array<{
        name: string
        source: string
        width: number
        height: number
        outputs: string[]
        outputDetails: Array<{
            theme: ThemeMode
            path: string
            width: number
            height: number
            frameCount: number
            encodedFrameCount: number
            deltaFrameCount: number
            duration: number
            bytes: number
        }>
    }> = []

    for (const file of files) {
        const rawMod = await importFrame(file)
        const mod = normalizeFrameModule(rawMod)
        const name = stems.get(file) ?? basename(file).replace(/\.[^.]+$/, '')
        const outputs: string[] = []
        const outputDetails: Array<{
            theme: ThemeMode
            path: string
            width: number
            height: number
            frameCount: number
            encodedFrameCount: number
            deltaFrameCount: number
            duration: number
            bytes: number
        }> = []
        const moduleWatermark = await resolveWatermarkAssets(mod.watermark ?? mod.brand)
        const outputScale = args.scale ?? 1

        if (!mod.createAnimation && !mod.createScenes) {
            throw new Error(`${relative(process.cwd(), file)} must export createAnimation(theme) or createScenes(theme) for GIF rendering`)
        }

        for (const theme of args.themes) {
            const outputName = `${name}_${theme}.gif`
            const outputPath = join(args.outDir, outputName)
            const commonOptions = {
                width: mod.width,
                height: mod.height,
                outputPath,
                watermark: cliWatermark ?? moduleWatermark,
                scale: outputScale,
                theme,
                background: args.background,
                fps: args.fps,
            }
            const rendered = mod.createAnimation
                ? await renderAnimationGifWithOutput(
                    withFrameReactBinding(mod, () => mod.createAnimation!(theme)),
                    commonOptions,
                )
                : await renderAnimatedGifWithOutput(
                    withFrameReactBinding(mod, () => mod.createScenes!(theme)),
                    commonOptions,
                )
            outputs.push(outputName)
            outputDetails.push({
                theme,
                path: outputName,
                width: rendered.width,
                height: rendered.height,
                frameCount: rendered.frameCount,
                encodedFrameCount: rendered.encodedFrameCount,
                deltaFrameCount: rendered.deltaFrameCount,
                duration: rendered.duration,
                bytes: rendered.bytes,
            })
            console.log(`rendered ${relative(process.cwd(), outputPath)}`)
        }

        manifest.push({
            name,
            source: relative(process.cwd(), file),
            width: mod.width,
            height: mod.height,
            outputs,
            outputDetails,
        })
    }

    await writeFile(join(args.outDir, 'gif-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
}

async function videoCommand(argv: string[]) {
    const args = parseVideoArgs(argv)
    const explicitTheme = argv.includes('--theme')
    if (args.format !== 'png') throw new Error('--format applies to static rendering only; video always writes MP4 output')
    const cliWatermark = await resolveWatermarkAssets(args.watermark)
    const files = await findFrameFiles(args.inputs)
    if (files.length === 0) throw new Error('no frame files found')
    const stems = outputStems(files)
    const manifest: Array<{
        name: string
        source: string
        width: number
        height: number
        outputs: string[]
        outputDetails: Array<RgbaVideoOutput & { theme: ThemeMode; path: string }>
    }> = []
    const controller = new AbortController()
    const abort = () => controller.abort()
    process.once('SIGINT', abort)
    process.once('SIGTERM', abort)
    try {
        await mkdir(args.outDir, { recursive: true })
        const routedFilms: string[] = []
        for (const file of files) {
            const imported = await importFrame(file)
            if (isFilmModule(imported)) {
                routedFilms.push(file)
                continue
            }
            const [, { renderAnimationVideo }] = await Promise.all([loadReact(), loadPublicApi()])
            const mod = normalizeFrameModule(imported)
            if (!mod.createAnimation) {
                throw new Error(`${relative(process.cwd(), file)} must export createAnimation(theme) for video rendering`)
            }
            const name = stems.get(file) ?? basename(file).replace(/\.[^.]+$/, '')
            const outputDetails: Array<RgbaVideoOutput & { theme: ThemeMode; path: string }> = []
            const moduleWatermark = await resolveWatermarkAssets(mod.watermark ?? mod.brand)
            for (const theme of args.themes) {
                const outputName = `${name}_${theme}.mp4`
                const outputPath = join(args.outDir, outputName)
                const animation = withFrameReactBinding(mod, () => mod.createAnimation!(theme))
                const rendered = await renderAnimationVideo({
                    ...animation,
                    render: (state, frame) => withFrameReactBinding(mod, () => animation.render(state, frame)),
                }, {
                    width: mod.width,
                    height: mod.height,
                    outputPath,
                    fps: args.fps,
                    scale: args.scale,
                    theme,
                    background: sourceFrameBackground(mod, theme, args.background) ?? 'theme',
                    watermark: cliWatermark ?? moduleWatermark,
                    audioPath: args.audioPath,
                    ffmpegPath: args.ffmpegPath,
                    crf: args.crf,
                    preset: args.preset,
                    threads: args.threads,
                    signal: controller.signal,
                })
                outputDetails.push({ ...rendered, theme, path: outputName })
                console.log(`rendered ${relative(process.cwd(), outputPath)}`)
            }
            manifest.push({
                name,
                source: relative(process.cwd(), file),
                width: mod.width,
                height: mod.height,
                outputs: outputDetails.map((output) => output.path),
                outputDetails,
            })
        }
        if (routedFilms.length > 0) {
            const { parseFilmArgs, runFilmCommand } = await loadFilmCli()
            const filmArgs = parseFilmArgs([routedFilms[0]!, '--out', args.outDir])
            filmArgs.looks = looksForThemes(args.themes, explicitTheme)
            filmArgs.formats = ['mp4']
            filmArgs.fps = args.fps
            filmArgs.audioPath = args.audioPath
            filmArgs.ffmpegPath = args.ffmpegPath
            filmArgs.background = filmBackgroundFromCli(args.background)
            if (args.threads !== undefined) filmArgs.workers = args.threads
            await runFilmCommand(filmArgs, routedFilms, stems, importFrame)
        }
        if (manifest.length > 0) {
            await writeFile(join(args.outDir, 'video-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
        }
    } finally {
        process.removeListener('SIGINT', abort)
        process.removeListener('SIGTERM', abort)
    }
}

async function filmCommand(argv: string[]) {
    const { parseFilmArgs, runFilmCommand } = await loadFilmCli()
    const args = parseFilmArgs(argv)
    const found = await findFrameFiles(args.inputs)
    // A directory can hold helpers beside its films. A file named directly must be a film.
    const named = new Set(args.inputs.map((input) => resolve(input)))
    const files: string[] = []
    for (const file of found) {
        if (named.has(file) || /\b(film|narrated)\s*\(/.test(await readFile(file, 'utf8'))) files.push(file)
    }
    await runFilmCommand(args, files, outputStems(files), importFrame)
}

async function previewCommand(argv: string[]) {
    let port: number | undefined
    let open = false
    const inputs: string[] = []
    for (let index = 0; index < argv.length; index += 1) {
        const arg = argv[index]!
        if (arg === '--port') {
            port = Number(argv[++index])
            if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new Error('--port must be a port number')
        } else if (arg === '--open') {
            open = true
        } else if (arg.startsWith('--')) {
            throw new Error(`Unknown option for vizmatic preview: ${arg}`)
        } else {
            inputs.push(arg)
        }
    }
    if (inputs.length !== 1) throw new Error('vizmatic preview needs one film file, such as: vizmatic preview ./intro.ts')
    const { startPreview } = await import('./stage/preview/server')
    const preview = await startPreview({ file: resolve(inputs[0]!), port, log: (line) => console.log(line) })
    console.log(`Preview: ${preview.url}`)
    console.log('Press Ctrl+C to stop.')
    if (open) await preview.open()
    await new Promise<void>((done) => {
        const stop = () => { void preview.close().then(done) }
        process.once('SIGINT', stop)
        process.once('SIGTERM', stop)
    })
}

/** The message of what was thrown. A value that is not an Error is shown with its content, never as "[object Object]". */
function describeThrown(error: unknown): string {
    if (error instanceof Error) return error.message
    if (typeof error === 'object' && error !== null) {
        const message = (error as { message?: unknown }).message
        return typeof message === 'string' && message ? message : `A value that is not an error was thrown: ${inspect(error, { depth: 2, breakLength: 120 })}`
    }
    return String(error)
}

async function main() {
    const args = process.argv.slice(2)
    const [command, ...rest] = args
    if (command === 'sounds') {
        const { runSoundsCommand } = await loadNarratedCli()
        runSoundsCommand(rest)
    } else if (command === 'narrated') {
        const { runNarratedCommand } = await loadNarratedCli()
        await runNarratedCommand(rest)
    } else if (command === '--version' || command === '-v') {
        const pkgPath = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'package.json')
        const pkg = JSON.parse(await readFile(pkgPath, 'utf8')) as { version?: string }
        console.log(pkg.version ?? '0.0.0')
    } else if (rest.includes('--help') || rest.includes('-h')) {
        help()
    } else if (command === 'render') {
        await renderCommand(rest)
    } else if (command === 'check') {
        await checkCommand(rest)
    } else if (command === 'gif') {
        await gifCommand(rest)
    } else if (command === 'video') {
        await videoCommand(rest)
    } else if (command === 'plan-excerpt') {
        const { positionals, values } = parseArgs({ args: rest, allowPositionals: true,
            options: { fps: { type: 'string' }, 'sample-rate': { type: 'string' } } })
        if (positionals.length !== 2 || !values.fps || !values['sample-rate'])
            throw new Error('Usage: vizmatic plan-excerpt <start-frame> <frame-count> --fps <fps> --sample-rate <hz>')
        const [startFrame, frameCount] = positionals.map(Number)
        console.log(JSON.stringify(planMediaExcerpt({
            startFrame, frameCount, fps: Number(values.fps), sampleRate: Number(values['sample-rate']),
        })))
    } else if (command === 'film') {
        await filmCommand(rest)
    } else if (command === 'film-worker') {
        // A worker of "vizmatic film --jobs", which starts it.
        const { runFilmWorker } = await import('./film-jobs')
        await runFilmWorker(importFrame)
    } else if (command === 'preview') {
        await previewCommand(rest)
    } else if (command === 'new') {
        const { runNewCommand } = await loadFilmCli()
        await runNewCommand(rest)
    } else if (command === 'doctor') {
        const { runDoctorCommand } = await loadFilmCli()
        await runDoctorCommand(rest)
    } else if (command === 'looks') {
        const { runLooksCommand } = await loadFilmCli()
        runLooksCommand(rest)
    } else if (command === 'objects') {
        const { runObjectsCommand } = await loadFilmCli()
        runObjectsCommand(rest)
    } else if (command === 'catalog') {
        const { runCatalogCommand } = await import('./catalog-cli')
        await runCatalogCommand(rest, {
            film: async (file, path, options) => (await loadFilmCli()).drawFilmStill(file, importFrame, path, options),
            plates: async (file, folder) => (await loadFilmCli()).drawFilmPlates(file, importFrame, folder),
            frame: (file, outDir) => renderCommand([file, '--out', outDir, '--theme', 'dark']),
        })
    } else if (!command || command === 'help' || command === '--help' || command === '-h') {
        help()
    } else if (!command.startsWith('-')) {
        await renderCommand(args)
    } else {
        usage()
    }
}

main().catch((error) => {
    if (process.env.VIZMATIC_DEBUG === '1' && error instanceof Error) {
        console.error(error.stack ?? error.message)
    } else {
        console.error(describeThrown(error))
    }
    process.exit(error instanceof Error && error.name === 'AbortError' ? 130 : 1)
})
