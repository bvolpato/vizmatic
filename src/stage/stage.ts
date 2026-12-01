import type { FilmSolids, SolidsBy } from './solids'
import { getColorTokens, isGradient, parseColor, setColorTokens, type Rgba } from './color'
import { smooth, type Ease } from './ease'
import { buildOps, flatOps, frameToSvg, imageOpBounds, type DrawOp, type Frame } from './display'
import type { GpuLayer } from './gpu-picture'
import { resolveLook, type Look, type LookName } from './look'
import { Node, allWithMattes, mountTree, type StageImage } from './node'
import { isImageAsset, resolveLegacyImage, validateStageImage, ImageAssetError, type ImageAsset } from './image'
import { clock, spending, type Spent } from './track'
import { fadeOut, stagger, Value, type Anim, type Target } from './anim'
import { focusOn, resetCamera, type FocusOptions } from './camera'
import { fontBytes, fontNames, fontSources, type FontFamily } from './font'
import { encloses } from './enclose'
import { apply, compose, IDENTITY, invert, pathBounds, type Vec } from './geometry'
import { settleLights, type Light, type MorphRecord } from './light'
import { Block, nodesFor, oneNode, type LayoutItem } from './layout'
import { shaderDefaults, type ShaderDefaults } from './shader-defaults'
import type { FilmShot, ShotNode } from './shots'
import { notAPlace, type MarkCall, type MarkPoint, type SoundMark } from './sound-marks'

export type Aspect = '16:9' | '9:16' | '1:1' | '4:3' | '21:9'

export interface FilmOptions {
    /** Images and fonts at a network address are allowed by default. Prepared image assets never use the network. */
    imageNetwork?: 'allow' | 'deny'
    /** Lines and shapes run past the frame edges on purpose, as a warped grid does. Text is still checked. */
    bleed?: boolean
    title?: string
    description?: string
    /** Logical stage size. 16:9 is 1920x1080. Everything is authored in these units. */
    aspect?: Aspect
    width?: number
    height?: number
    fps?: number
    look?: LookName | Look
    /**
     * The font of every text of the film that names none: a `text()` with no `font`, and each label of an
     * object that got no `font`. A text or an object that names a font keeps it, and so do the code and the
     * values that an object sets in mono. Without it, such a text is sans.
     */
    font?: FontFamily
    background?: string | null
    /** Light that spills from bright marks. Defaults to the look's value. */
    bloom?: number
    /** Time in seconds of the frame to use as a poster. Defaults to the richest frame. */
    poster?: number
    /**
     * What each shader of the film has when it does not say: `{ shutter: 1 / 60, grain: 0.06, vignette: 0.3 }`. The glare,
     * the vignette and the grain are for scenes in space, and not for a drawing with `paint`.
     */
    shader?: ShaderDefaults
}

export interface Chapter {
    title: string
    time: number
}

export interface Clip {
    t0: number
    t1: number
    labels: string[]
}

export interface Caption {
    t0: number
    t1: number
    text: string
}

export interface PlayOptions {
    duration?: number
    ease?: Ease
    /** Name shown in timelines. */
    label?: string
}

/** The background of a film as a color. A look token is valid, and a value that is not a color gives the `bg` of the look. */
function backdropOf(background: string, look: Look): Rgba {
    const colors = look.colors as Record<string, string>
    try {
        return parseColor(colors[background] ?? background)
    } catch {
        return parseColor(colors['bg']!)
    }
}

const ASPECTS: Record<Aspect, [number, number]> = {
    '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080], '4:3': [1440, 1080], '21:9': [2520, 1080],
}

interface Updater {
    node: Node
    fn: (node: Node, time: number) => void
    from: number
    to: number
}

/** The timeline a film is authored on. All coordinates are centered: (0, 0) is mid-frame and y points down. */
export class Stage {
    readonly root = new Node()
    /** Move, zoom, and rotate the view with to(s.camera, ...). `sx` is the zoom. */
    readonly camera = new Node()
    readonly width: number
    readonly height: number
    readonly fps: number
    readonly look: Look
    /** The font that the film names for its texts, or null when it names none. A text with no font is then sans. */
    readonly font: FontFamily | null
    /** False in a film that must stay offline, with `imageNetwork: 'deny'`. */
    readonly network: boolean
    readonly chapters: Chapter[] = []
    readonly clips: Clip[] = []
    readonly captions: Caption[] = []
    readonly updaters: Updater[] = []
    /** The lights that `spotlight` added. `settleLights` turns them into the `dim` of each node, in time order. */
    readonly lights: Light[] = []
    /**
     * Three records for the lights, of facts that the timeline does not hold. Only a film with a light reads
     * them, so they change nothing in a film with none.
     * `arrivals` is the time at which a verb brought a node to the stage: a node that arrives at the very
     * time of a light enters with it, and at time 0 the timeline cannot tell it from a node of `s.add`.
     * `marks` is the node that a mark of a verb belongs to, such as the line of `circumscribe` and its
     * target: the mark is as bright as that node.
     * `morphs` is each morph with its nodes: a light must not dim a node while it changes its shape.
     */
    readonly arrivals = new WeakMap<Node, number>()
    readonly marks = new Map<Node, Node>()
    readonly morphs: MorphRecord[] = []
    /** The calls of `c.mark` in a narrated film. `soundMarks` of the compiled film gives them to the mix. */
    readonly markCalls: MarkCall[] = []
    /** The color that a dim node goes toward: the background of the film, or of its look when the film has none. */
    readonly backdrop: Rgba
    /**
     * Checks that run when the timeline is complete, in order. The clock of a narrated scene adds one: it
     * asks then what was on the stage at each of its cues. A check that fails throws, and the film does not build.
     */
    readonly checks: (() => void)[] = []
    /** The scenes of solids, and who draws them. */
    readonly solids: FilmSolids = { by: 'auto', scenes: [], others: null, reason: null }
    /** What each shader of the film has when it does not say. */
    readonly shader: ShaderDefaults
    /** The shots of the film, in the order of the calls. `compiled.shots` has their names and their times. */
    readonly shotNodes: ShotNode[] = []
    /** True while the compiler looks at some frames of the film. It makes no shot for that. */
    holdsShots = false
    /** True when the callback of the film is done and its checks ran. */
    complete = false
    time = 0
    private ending = 0

    constructor(options: FilmOptions) {
        const [w, h] = ASPECTS[options.aspect ?? '16:9']
        this.width = options.width ?? w
        this.height = options.height ?? h
        this.fps = options.fps ?? 60
        this.look = resolveLook(options.look)
        // A film is not type-checked when it runs, so any value can arrive as its font.
        if (options.font !== undefined && !fontNames().includes(options.font)) {
            throw new Error(`film: font is ${fontNames().map((name) => `'${name}'`).join(', ').replace(/, ([^,]*)$/, ' or $1')}, not ${JSON.stringify(options.font)}`)
        }
        this.font = options.font ?? null
        this.network = (options.imageNetwork ?? 'allow') === 'allow'
        this.shader = shaderDefaults(options.shader)
        this.backdrop = backdropOf(options.background ?? this.look.background, this.look)
        this.root.mounted = true
        this.camera.mounted = true
    }

    /** Half of the frame in each direction. */
    get right(): number {
        return this.width / 2
    }
    get left(): number {
        return -this.width / 2
    }
    get top(): number {
        return -this.height / 2
    }
    get bottom(): number {
        return this.height / 2
    }

    /**
     * Take the clock for this film. Each call that the callback makes on its stage starts here. When the
     * callbacks of two films await, they take turns, and the other film has put its own font on the clock
     * since the last call. A stage whose callback does not run leaves the clock alone.
     */
    private claim(): void {
        if (clock.making !== null) {
            throw new Error(`${clock.making} calls the stage while its nodes are made. The nodes of a shot are made when a frame needs them, so its function gives nodes and puts nothing on the timeline. Move the call out of the function, beside the list of shots, or make the nodes before and give them in place of the function: [3, nodes]`)
        }
        if (building(this)) {
            setColorTokens(this.look.colors)
            clock.font = this.font
            clock.canvas = this
        }
    }

    /**
     * Put nodes on stage now. A block of the layout, and a list that the layout placed, put their nodes there:
     * `s.add(place(row([a, b]), region))`. Returns the first, so setup reads as one line.
     */
    add<T extends LayoutItem>(first: T, ...rest: LayoutItem[]): T {
        this.claim()
        clock.now = this.time
        for (const node of [first, ...rest].flatMap((item, index) => nodesFor('s.add', item, `argument ${index}`))) {
            if (!node.mounted) {
                node.parent?.drop(node)
                node.parent = this.root
                this.root.children.push(node)
                mountTree(node, this.time)
            } else if (!node.get('visible')) {
                node.track('visible').step(this.time, true)
            }
        }
        return first
    }

    /** Put a node on stage so it first shows at `time`, which may differ from the cursor. */
    mountAt(node: Node, time: number): void {
        this.claim()
        oneNode('s.mountAt', node)
        if (node.mounted) return
        node.parent?.drop(node)
        node.parent = this.root
        this.root.children.push(node)
        mountTree(node, time)
        // At time 0 the timeline does not say that a verb brought this node, so keep the time for the lights.
        this.arrivals.set(node, time)
    }

    remove(...nodes: LayoutItem[]): void {
        this.claim()
        for (const node of nodes.flatMap((item, index) => nodesFor('s.remove', item, `argument ${index}`))) node.track('visible').step(this.time, false)
    }

    /** Run animations together and advance the timeline past them. */
    play(...items: (Anim | PlayOptions)[]): this {
        this.claim()
        items.forEach((item: unknown, index) => {
            // A node is not an animation: without this, the call would do nothing and say nothing.
            if (item instanceof Node || item instanceof Block) throw new Error(`s.play: argument ${index} is ${item instanceof Node ? 'a node' : 'a block of the layout'}, and play takes animations. Give an animation of it, such as fadeIn(${item instanceof Node ? 'node' : 'block'}), or put it on the stage with s.add`)
            if (typeof item !== 'object' || item === null) throw new Error(`s.play: argument ${index} is ${String(item)}. Give animations, such as fadeIn(node), and then the options of the play`)
        })
        const anims = items.filter((item): item is Anim => 'schedule' in item)
        const options = (items.find((item) => !('schedule' in item)) ?? {}) as PlayOptions
        if (anims.length === 0) return this
        // With an explicit duration every animation fills it. Otherwise each keeps its own length.
        const natural = Math.max(...anims.map((anim) => anim.duration))
        const duration = options.duration ?? natural
        const t0 = this.time
        const t1 = t0 + duration
        for (const anim of anims) {
            clock.now = t0
            const end = options.duration !== undefined ? t1 : t0 + anim.duration
            anim.schedule({ t0, t1: end, ease: options.ease ?? anim.ease ?? smooth, stage: this })
        }
        this.clips.push({ t0, t1, labels: options.label ? [options.label] : anims.map((anim) => anim.label) })
        this.time = t1
        this.ending = Math.max(this.ending, t1)
        clock.now = t1
        return this
    }

    /** Stagger an animation across items and advance the timeline past it. */
    stagger<T>(items: readonly T[], build: (item: T, index: number) => Anim, options: { lag?: number; duration?: number; ease?: Ease } = {}): this {
        return this.play(stagger(items, build, options), options.ease ? { ease: options.ease } : {})
    }

    /** Smoothly pan and zoom the stage camera to focus on a node, block, box, or [x, y] point. */
    focus(target: Parameters<typeof focusOn>[1], options?: FocusOptions): this {
        return this.play(focusOn(this, target, options))
    }

    /** Smoothly return the stage camera to the full-frame home view. */
    resetView(options?: { duration?: number; ease?: Ease }): this {
        return this.play(resetCamera(this, options))
    }

    /**
     * Smoothly fade out every currently visible top-level node on the stage, optionally keeping named nodes.
     * Useful for transitioning between acts without manually tracking every element.
     */
    clear(options: { keep?: Target; duration?: number; shift?: Vec; ease?: Ease } = {}): this {
        this.claim()
        clock.now = this.time
        const keepRoots = new Set<Node>()
        if (options.keep !== undefined) {
            for (const node of nodesFor('s.clear', options.keep, 'keep')) {
                let top: Node | null = node
                while (top && top.parent && top.parent !== this.root) top = top.parent
                if (top) keepRoots.add(top)
            }
        }
        const outgoing = this.root.children.filter((child) => !keepRoots.has(child) && child.get('visible') && child.get('opacity') > 0.002)
        if (outgoing.length === 0) return this
        return this.play(fadeOut(outgoing, {
            duration: options.duration ?? 0.55,
            shift: options.shift ?? [0, -18],
            ease: options.ease,
        }))
    }

    /** Hold on the current picture. */
    wait(seconds = 1): this {
        this.claim()
        this.time += seconds
        this.ending = Math.max(this.ending, this.time)
        clock.now = this.time
        return this
    }

    /** Author something at another time, then return to where you were. */
    at(time: number, build: () => void): this {
        this.claim()
        const saved = this.time
        this.time = time
        clock.now = time
        try {
            build()
            this.ending = Math.max(this.ending, this.time)
        } finally {
            this.time = saved
            clock.now = saved
        }
        return this
    }

    /** Mark a chapter for the player, presentation steps, and the timeline. */
    chapter(title: string): this {
        this.claim()
        this.chapters.push({ title, time: this.time })
        return this
    }

    /** There is no such call: the message says what to write. */
    shots(..._list: readonly unknown[]): never {
        throw new Error("s.shots: cuts are a function that takes the stage: import { shots } from 'vizmatic/stage', and shots(s, [[0, () => wide()], [3, () => near()]], { end: 6 }). In a scene of a narrated film, use c.shots([...])")
    }

    /** Show a caption until its duration ends or the next caption starts. Also exports as VTT. */
    caption(text: string, duration = 3): this {
        this.claim()
        this.captions.push({ t0: this.time, t1: this.time + duration, text })
        this.ending = Math.max(this.ending, this.time + duration)
        return this
    }

    /** A number that animates, for driving dynamic drawings. */
    value(initial = 0): Value {
        this.claim()
        return new Value(initial)
    }

    /** Re-run a function each frame while the node shows. It can set any property on the node. */
    update<T extends Node>(node: T, fn: (node: T, time: number) => void, window: { from?: number; to?: number } = {}): T {
        this.claim()
        oneNode('s.update', node)
        this.updaters.push({
            node, fn: fn as (node: Node, time: number) => void,
            from: window.from ?? this.time, to: window.to ?? Infinity,
        })
        return node
    }

    get duration(): number {
        return Math.max(this.ending, this.time)
    }
}

export interface FilmDefinition {
    readonly kind: 'vizmatic.film'
    readonly options: FilmOptions
    readonly build: (stage: Stage) => void | Promise<void>
    /**
     * Compile with the engine that authored this film. The clock is module state,
     * so a tool with its own bundled engine must call this and not its own compileFilm.
     */
    readonly compile: (overrides?: CompileOverrides) => Promise<CompiledFilm>
}

/** Define a film: a function that authors a timeline on a stage. */
export function film(build: (stage: Stage) => void | Promise<void>): FilmDefinition
export function film(options: FilmOptions, build: (stage: Stage) => void | Promise<void>): FilmDefinition
export function film(a: FilmOptions | ((stage: Stage) => void | Promise<void>), b?: (stage: Stage) => void | Promise<void>): FilmDefinition {
    const options = typeof a === 'function' ? {} : a
    const build = typeof a === 'function' ? a : b
    if (!build) throw new Error('film(options, build) needs a build function.')
    const definition: FilmDefinition = {
        kind: 'vizmatic.film', options, build,
        compile: (overrides) => compileFilm(definition, overrides),
    }
    return definition
}

export function isFilm(value: unknown): value is FilmDefinition {
    return !!value && typeof value === 'object' && (value as FilmDefinition).kind === 'vizmatic.film'
}

/** Thrown while an asset loads. The compiler waits and runs the build function again. */
export class Suspend {
    /** Lets a second copy of the engine recognize this without instanceof. */
    readonly isVizmaticSuspend = true
    /**
     * What a tool prints when this leaves the compiler: a text at the top of a film file throws it when the
     * file loads, and a second copy of the engine throws one that this copy does not know.
     */
    readonly message = 'vizmatic needs a font, the math engine or another asset that is not loaded yet. A film loads them while its callback runs, '
        + 'and then runs the callback again. Make each text, equation and graph inside the callback of film(), not at the top of a file. '
        + 'If they are inside the callback, the film file and a file that it imports use two copies of vizmatic: '
        + 'give the folder of the film a package.json with "type": "module".'
    constructor(readonly promise: Promise<unknown>) {}

    toString(): string {
        return this.message
    }
}

/** True for a Suspend thrown by any copy of the engine. */
export function isSuspend(error: unknown): error is Suspend {
    return typeof error === 'object' && error !== null && (error as Suspend).isVizmaticSuspend === true
}

export interface CompileOverrides {
    imageNetwork?: 'allow' | 'deny'
    look?: LookName | Look
    fps?: number
    bloom?: number
    background?: string | null
    /** Who draws the solids. 'auto' takes the GPU of a browser where there is one, for the whole film. */
    solids?: SolidsBy
}

/** A film ready to sample. `frame(t)` is pure: seek to any time, in any order. */
export class CompiledFilm {
    private readonly allowImageNetwork: boolean
    private readonly imageAssets = new Map<string, ImageAsset>()
    private readonly imageLoads = new Map<string, Promise<ImageAsset>>()
    private readonly fonts = fontSources()
    readonly width: number
    readonly height: number
    readonly fps: number
    readonly duration: number
    readonly title: string
    readonly description: string
    readonly look: Look
    readonly bloom: number
    /** The film says its bloom. With none, it has the one of its look, which gives way to a material. */
    readonly ownBloom: boolean
    readonly background: string | null
    /** The author's chosen poster time, when set. */
    readonly posterTime: number | undefined
    readonly bleed: boolean
    readonly chapters: readonly Chapter[]
    readonly clips: readonly Clip[]
    readonly captions: readonly Caption[]
    readonly stage: Stage
    private drewOnGpu = false

    constructor(stage: Stage, options: FilmOptions, overrides: CompileOverrides) {
        this.allowImageNetwork = stage.network
        this.stage = stage
        this.width = stage.width
        this.height = stage.height
        this.fps = overrides.fps ?? stage.fps
        this.duration = Math.max(stage.duration, 1 / this.fps)
        this.title = options.title ?? ''
        this.description = options.description ?? ''
        this.look = stage.look
        this.bloom = overrides.bloom ?? options.bloom ?? stage.look.bloom
        this.ownBloom = overrides.bloom !== undefined || options.bloom !== undefined
        const background = overrides.background !== undefined ? overrides.background
            : options.background !== undefined ? options.background : stage.look.background
        // A look token is valid here too, but SVG and canvas need the real color.
        this.background = background === null ? null : (stage.look.colors as Record<string, string>)[background] ?? background
        this.posterTime = options.poster
        this.bleed = options.bleed === true
        this.chapters = stage.chapters
        this.clips = stage.clips
        const captions = [...stage.captions].sort((a, b) => a.t0 - b.t0)
        this.captions = captions.map((cue, index) => ({
            ...cue,
            t1: Math.min(cue.t1, captions[index + 1]?.t0 ?? this.duration),
        })).filter(cue => cue.t1 > cue.t0)
    }

    get frameCount(): number {
        return Math.max(1, Math.round(this.duration * this.fps))
    }

    /** A frame of it had a picture that a GPU draws, or a shot of it that is not made can have one. */
    get drawsOnGpu(): boolean {
        return this.drewOnGpu || this.stage.shotNodes.some((shot) => !shot.made)
    }

    /** The shots of the film, in the order of their times. */
    get shots(): readonly FilmShot[] {
        return this.stage.shotNodes.map(({ name, start, end, scene }): FilmShot => ({ name, start, end: Math.min(end, this.duration), ...(scene === undefined ? {} : { scene }) }))
            .filter(({ start }) => start < this.duration).sort((a, b) => a.start - b.start)
    }

    /**
     * Make the shots that the film shows at some times, or from one time to another, with one frame of each. A frame makes the
     * shot that it needs by itself. A render calls this before its first frame, so that a fault in a shot stops it then.
     */
    async prepare(shown: readonly number[] | { readonly from?: number; readonly to?: number } = {}): Promise<void> {
        const { from = 0, to = this.duration } = Array.isArray(shown) ? {} : shown as { from?: number; to?: number }
        for (const shot of this.stage.shotNodes) {
            if (shot.made) continue
            // The middle of what shows of it: at its start, the first shot of a film can be clear.
            const time = Array.isArray(shown) ? (shown as readonly number[]).find((time) => time >= shot.start && time < shot.end) : shot.start < to && shot.end > from ? (Math.max(from, shot.start) + Math.min(to, shot.end, this.duration)) / 2 : undefined
            while (time !== undefined) {
                try {
                    shot.make()
                    this.frame(time)
                    break
                } catch (error) {
                    if (!(error instanceof Suspend)) throw error
                    await error.promise
                }
            }
        }
    }

    private async prepareImage(image: StageImage): Promise<ImageAsset> {
        if (image.asset) {
            if (!isImageAsset(image.asset)) throw new ImageAssetError('Image asset was not prepared by resolveImageAsset.')
            validateStageImage(image, image.asset)
            return image.asset
        }
        let pending = this.imageLoads.get(image.src)
        if (!pending) {
            pending = resolveLegacyImage(image.src, this.allowImageNetwork).then(asset => {
                this.imageAssets.set(image.src, asset)
                return asset
            }).catch(error => {
                this.imageLoads.delete(image.src)
                // A picture of data has no name, and some messages have the name already.
                if (!(error instanceof Error) || image.src.startsWith('data:') || error.message.includes(image.src)) throw error
                throw new ImageAssetError(`${image.src}: ${error.message}`)
            })
            this.imageLoads.set(image.src, pending)
        }
        const asset = await pending
        validateStageImage(image, asset)
        return asset
    }

    /** Preload static and keyed images, including those not visible in the first frame. */
    async preloadImages(): Promise<void> {
        for (const node of allWithMattes(this.stage.root)) {
            const track = node.tracks?.get('image')
            const images = [node.base.image, track?.initial, ...(track?.keys.map(key => key.to) ?? [])] as (StageImage | null | undefined)[]
            for (const image of images) if (image) await this.prepareImage(image)
        }
    }

    /**
     * The marks of the scenes for the sound, in the order of their times. Each has its place across the picture, as the
     * camera shows it. A thing that moves has thirty places in one second.
     */
    soundMarks(): SoundMark[] {
        const { stage } = this
        const across = (point: MarkPoint | Node | Block): number => {
            if (Array.isArray(point)) return seen(point[0] as number, point[1] as number)
            const nodes = point instanceof Block ? point.nodes : [point as Node]
            const boxes = nodes.map((node) => node.bounds())
            const x = (Math.min(...boxes.map((box) => box.x)) + Math.max(...boxes.map((box) => box.x + box.width))) / 2
            const y = (Math.min(...boxes.map((box) => box.y)) + Math.max(...boxes.map((box) => box.y + box.height))) / 2
            // The camera does not move a node that is pinned to the screen.
            const pinned = (node: Node | null): boolean => node !== null && (node.get('fixed') || pinned(node.parent))
            return nodes.every(pinned) ? x : seen(x, y)
        }
        const seen = (x: number, y: number): number => {
            const { camera } = stage, zoom = camera.get('sx')
            return apply(compose(0, 0, -camera.get('rotation'), zoom, zoom, camera.get('x'), camera.get('y')), x, y)[0]
        }
        return stage.markCalls.map(({ name, scene, time, seconds, at }): SoundMark => {
            const where = `The mark "${name}" of the scene "${scene}"`
            if (time > this.duration + 1e-6) throw new Error(`${where} is at ${Math.round(time * 100) / 100} s, after the end of the film at ${Math.round(this.duration * 100) / 100} s. Remove its offset, or mark an earlier moment`)
            const mark: SoundMark = { name, scene, time: Math.round(time * 1e6) / 1e6 }
            if (seconds !== undefined) mark.seconds = seconds
            if (at === undefined) return mark
            let last = 0
            const place = (moment: number): number => {
                // The thing that a function follows can be in a shot.
                if (typeof at === 'function') for (const shot of stage.shotNodes) if (shot.start <= moment && moment < shot.end) shot.make()
                stage.at(moment, () => {
                    const point = typeof at === 'function' ? at(moment) : at
                    // A thing that goes behind the camera keeps the place that it had.
                    if (point === null && typeof at === 'function') return
                    const wrong = notAPlace(point)
                    if (wrong !== null) throw new Error(`${where}: the place at ${Math.round(moment * 100) / 100} s is ${wrong}. Give a node, a block of the layout, or a point such as [-600, 0]`)
                    if (point instanceof Node && !point.mounted) throw new Error(`${where}: the node of its place is never on the stage. Give the node that the scene shows, or a point such as [-600, 0]`)
                    last = across(point as MarkPoint | Node | Block) / (stage.width / 2)
                })
                // A thing that is far outside the frame is heard from its edge.
                return Math.round(Math.max(-1.5, Math.min(1.5, last)) * 1000) / 1000
            }
            if (seconds === undefined) return { ...mark, x: place(time) }
            const count = Math.max(2, Math.ceil(seconds * 30) + 1)
            return { ...mark, x: Array.from({ length: count }, (_, index) => place(time + seconds * index / (count - 1))) }
        }).sort((a, b) => a.time - b.time)
    }

    /** The bytes of a font that the film registered, such as 'poster/400'. The GPU export gives them to its page. */
    async fontFile(file: string): Promise<ArrayBuffer> {
        const source = this.fonts.get(file)
        if (source === undefined) throw new Error(`The film did not register the font ${JSON.stringify(file)}`)
        return fontBytes(source, this.allowImageNetwork)
    }

    /**
     * The draw list at a time in seconds. May throw Suspend if a drawing needs a new asset. `part` says that it is one
     * of several frames of one moment, whose mean is the motion blur of an export. `late` is the time that the picture
     * of a shader or of solids may be late: a check of a film looks at each frame, and not at each of these pictures. The
     * marks of the shaders in `tables` have the tables that their GLSL reads at that time.
     */
    frame(time: number, part: typeof clock.part = null, late = 0, tables: typeof clock.tables = null): Frame {
        const t = Math.max(0, Math.min(this.duration, time))
        const stage = this.stage
        const previous = { mode: clock.mode, now: clock.now, font: clock.font, canvas: clock.canvas, part: clock.part, late: clock.late, tables: clock.tables, colors: getColorTokens() }
        setColorTokens(stage.look.colors)
        clock.mode = 'render'
        clock.part = part
        clock.late = late
        clock.tables = tables
        clock.now = t
        // A drawing that is rebuilt on each frame makes its texts now, so they need the font of the film here too.
        clock.font = stage.font
        clock.canvas = stage
        clock.frame++
        try {
            for (const updater of stage.updaters) {
                if (t >= updater.from && t <= updater.to) spending('the film', 'updates', () => updater.fn(updater.node, t))
            }
            const camera = stage.camera
            const sx = camera.get('sx'), sy = camera.get('sy')
            const ops = buildOps(stage.root, {
                x: camera.get('x'), y: camera.get('y'), zoom: sx, zoomY: sy !== 1 || sx === 1 ? sy : sx, rotation: camera.get('rotation'),
            }, stage.width, stage.height, stage.backdrop, stage.lights.length > 0 ? stage.marks : null)
            let gpu = false
            const prepared = (op: DrawOp): DrawOp => {
                if (op.kind === 'layer') return { ...op, ops: op.ops.map(prepared), matte: op.matte && { ...op.matte, ops: op.matte.ops.map(prepared) } }
                if (op.kind === 'image' && op.image.gpu) {
                    gpu = true
                    const { layers } = op.image.gpu
                    return layers ? { ...op, image: { ...op.image, gpu: { ...op.image.gpu, layers: layers.map((layer) => preparedLayer(layer, prepared)) } } } : op
                }
                if (op.kind !== 'image' || op.image.pixels || op.image.light) return op
                const asset = op.image.asset ?? this.imageAssets.get(op.image.src)
                if (!asset) throw new Suspend(this.prepareImage(op.image))
                if (!isImageAsset(asset)) throw new ImageAssetError('Image asset was not prepared by resolveImageAsset.')
                validateStageImage(op.image, asset)
                return { ...op, image: { ...op.image, src: asset.src, asset } }
            }
            const preparedOps = ops.map(prepared)
            if (gpu) this.drewOnGpu = true
            return { width: stage.width, height: stage.height, background: this.background, bloom: this.ownBloom || this.bloom === 0 ? this.bloom : this.bloom * bloomBeside(preparedOps, stage.width, stage.height), dark: stage.look.dark, ops: preparedOps, ...(gpu ? { gpu } : {}) }
        } finally {
            setColorTokens(previous.colors)
            clock.mode = previous.mode
            clock.now = previous.now
            clock.font = previous.font
            clock.canvas = previous.canvas
            clock.part = previous.part
            clock.late = previous.late
            clock.tables = previous.tables
        }
    }

    /**
     * Internal. The draw list at a time, and what its JavaScript takes. `vizmatic film --cost` calls it, and it can change.
     * @internal
     */
    costOf(time: number, part: typeof clock.part = null): { frame: Frame; spent: readonly Spent[] } {
        const spent: Spent[] = clock.spent = []
        try {
            return { frame: this.frame(time, part), spent }
        } finally {
            clock.spent = null
        }
    }

    /** Standalone SVG for a time. */
    svg(time: number, options: { transparent?: boolean; scale?: number } = {}): string {
        return frameToSvg(this.frame(time), options)
    }
}

const preparedLayers = new WeakMap<readonly DrawOp[], readonly DrawOp[]>()
/** A drawing in a GPU picture, with its images. The marks of a drawing that does not change stay one list, so its texture stays too. */
function preparedLayer(layer: GpuLayer, prepared: (op: DrawOp) => DrawOp): GpuLayer {
    let ops = preparedLayers.get(layer.ops)
    if (!ops) preparedLayers.set(layer.ops, ops = layer.ops.map(prepared))
    return { ...layer, ops }
}

/** The part of the frame that materials fill from which the bloom of the look is off. */
const MATERIAL_SHARE = 0.2
/**
 * The points of a frame at which the materials are counted, from 0 to 1. They are spread with no rows, so that the edge
 * of a wall that slides in passes them one by one, and the bloom does not go in steps.
 */
const BLOOM_POINTS = Array.from({ length: 640 }, (_, n): readonly [number, number] => [(0.5 + n * 0.7548776662466927) % 1, (0.5 + n * 0.5698402909980532) % 1])

/**
 * How much of the bloom of a look stays in a frame with materials. Bloom takes light from all that is brighter than the
 * background, and a wall or a sheet of paper is, so its dark ink would turn gray. The more of the frame shows a
 * material, the less bloom there is. A material that is behind a fill, or that a shape cuts away, does not count.
 */
function bloomBeside(all: readonly DrawOp[], width: number, height: number): number {
    const ops = flatOps(all), first = ops.findIndex((op) => op.kind === 'image' && op.node?.data['tone'])
    if (first < 0) return 1
    const marks = ops.slice(first).flatMap((op) => {
        const material = op.kind === 'image' && !!op.node?.data['tone'], alpha = op.kind === 'image' ? op.alpha : op.fill && !isGradient(op.fill) ? op.fillAlpha * op.fill[3] : 0
        // A letter, a loose brick and a shadow are a part of the picture of their material. A light does not hide it.
        if (alpha < 0.02 || (op.kind === 'image' && op.image.light) || (op.kind === 'image' && !material && op.node?.data['decoration'])) return []
        const box = op.kind === 'image' ? imageOpBounds(op) : pathBounds(op.path)
        return box ? [{ material, alpha, box, path: op.kind === 'image' ? null : op.path, back: op.kind === 'image' ? invert(op.matrix) : IDENTITY, image: op.kind === 'image' ? op.image : null, clips: op.clips ?? [] }] : []
    })
    let share = 0
    for (const [px, py] of BLOOM_POINTS) {
        const x = px * width, y = py * height
        let shown = 0
        for (const { material, alpha, box, path, back, image, clips } of marks) {
            if (x < box.x || y < box.y || x > box.x + box.width || y > box.y + box.height) continue
            if (path && !encloses(path, x, y)) continue
            if (image) {
                const [u, v] = apply(back, x, y)
                if (u < 0 || v < 0 || u > image.width || v > image.height) continue
            }
            if (!clips.every((clip) => encloses(clip, x, y))) continue
            shown = material ? shown + alpha * (1 - shown) : shown * (1 - alpha)
        }
        share += shown / BLOOM_POINTS.length
    }
    return Math.max(0, 1 - share / MATERIAL_SHARE)
}

/** A film whose callback runs now, and the clock that it found when it started. */
interface Build {
    readonly stage: Stage
    found: {
        mode: typeof clock.mode
        now: number
        font: FontFamily | null
        canvas: typeof clock.canvas
        colors: Readonly<Record<string, string>>
    }
}

/**
 * The films whose callbacks run now, in the order of their starts. There is more than one when a callback
 * awaits and another film starts, and when a callback compiles a film.
 */
const builds: Build[] = []

function building(stage: Stage): boolean {
    return builds.some((build) => build.stage === stage)
}

/** The callback of a film starts: the film takes the clock, and keeps what it found. */
function begin(stage: Stage): Build {
    const build: Build = {
        stage,
        found: { mode: clock.mode, now: clock.now, font: clock.font, canvas: clock.canvas, colors: getColorTokens() },
    }
    builds.push(build)
    setColorTokens(stage.look.colors)
    clock.mode = 'compile'
    clock.now = 0
    clock.font = stage.font
    clock.canvas = stage
    return build
}

/** The callback of a film is done, or it threw. A second call for one film does nothing. */
function end(build: Build): void {
    const index = builds.indexOf(build)
    if (index < 0) return
    builds.splice(index, 1)
    const later = builds[index]
    if (!later) {
        // No film that started after this one still builds: put back the clock that this film found.
        setColorTokens(build.found.colors)
        clock.mode = build.found.mode
        clock.now = build.found.now
        clock.font = build.found.font
        clock.canvas = build.found.canvas
        return
    }
    // A film that started later still builds, because the two callbacks await. It found the clock of this
    // film, which is of no use now. It takes what this film found, so the last film to end puts back the
    // clock from before them all. Until its next call, the clock has the font and colors of the newest film.
    later.found = build.found
    const current = builds[builds.length - 1]!.stage
    setColorTokens(current.look.colors)
    clock.font = current.font
    clock.canvas = current
}

const TWO_ENGINES = 'Two copies of vizmatic/stage built this film, so a part of it is on another timeline. '
    + 'The usual cause is a film of several files in a folder with no "type": "module" in its package.json: '
    + 'one file then loads the package as CommonJS and another as an ES module. Add "type": "module" to the package.json beside the film.'

/** Run the build function, waiting for fonts and math when it asks for them, and return a seekable film. */
export async function compileFilm(definition: FilmDefinition, overrides: CompileOverrides = {}): Promise<CompiledFilm> {
    const options: FilmOptions = {
        ...definition.options, ...(overrides.look ? { look: overrides.look } : {}), ...(overrides.fps ? { fps: overrides.fps } : {}),
        // The stage needs the background too: a light dims a node toward it.
        ...(overrides.background !== undefined ? { background: overrides.background } : {}),
        ...(overrides.imageNetwork ? { imageNetwork: overrides.imageNetwork } : {}),
    }
    for (let attempt = 0; attempt < 64; attempt++) {
        const stage = new Stage(options)
        stage.solids.by = overrides.solids ?? 'auto'
        const build = begin(stage)
        try {
            // A callback that is not async is done when it returns. Do not await it: the clock then goes
            // back before any other film can start, so two such films never have the clock of each other.
            const pending = definition.build(stage) as unknown
            if (pending !== null && typeof pending === 'object' && typeof (pending as PromiseLike<void>).then === 'function') await pending
            setColorTokens(stage.look.colors)
            // The timeline is complete, so each check and each light can ask what was on the stage at a time.
            for (const check of stage.checks) check()
            for (const shot of stage.shotNodes) shot.finish()
            stage.complete = true
            settleLights(stage)
            const compiled = new CompiledFilm(stage, options, overrides)
            end(build)
            await compiled.preloadImages()
            // Drawings can ask for assets too, so sample across the timeline before returning.
            await probe(compiled)
            return compiled
        } catch (error) {
            end(build)
            clock.capture = null
            if (error instanceof Suspend) {
                await error.promise
                continue
            }
            // A wait for an asset that this engine does not know as its own comes from a second copy of the
            // engine. That copy has its own timeline, so the part of the film that it built cannot be right.
            if (isSuspend(error)) throw new Error(TWO_ENGINES)
            throw error
        }
    }
    throw new Error('The film kept requesting new assets while compiling.')
}

async function probe(film: CompiledFilm): Promise<void> {
    const samples = [0, 0.25, 0.5, 0.75, 1]
    for (const fraction of samples) {
        for (let attempt = 0; attempt < 16; attempt++) {
            film.stage.holdsShots = true
            try {
                film.frame(film.duration * fraction)
                break
            } catch (error) {
                if (!(error instanceof Suspend)) throw error
                await error.promise
            } finally {
                film.stage.holdsShots = false
            }
        }
    }
}

export type { Frame } from './display'
