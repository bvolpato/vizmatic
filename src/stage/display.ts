import {
    apply, compose, IDENTITY, matScale, mul, pathBounds, pathLength, pathToD, rectPath, transformPath, trimPath, unionBounds,
    type Mat, type Path,
} from './geometry'
import { css, dimPaint, isGradient, sampleStops, type Gradient, type Paint, type Rgba } from './color'
import { clock, spending } from './track'
import type { BlendMode, Node, StageImage } from './node'
import { imageHasVisiblePixels, ImageAssetError } from './image'
import { drawnDim } from './light'
import { beginPainting, lightPixels } from './light-picture'
import { pixelDataUri, textureLayers, type PixelImage, type TextureLayer } from './pixels'
import { encloses } from './enclose'
import type { ShaderTable } from './shader'

const clockNow = () => clock.now

export interface PathOp {
    readonly kind: 'path'
    /** Intersecting clip paths in frame coordinates. */
    readonly clips?: readonly Path[]
    readonly path: Path
    /** Stroke geometry when it differs from the fill, such as during a partial draw. */
    readonly strokePath: Path
    readonly fill: Paint | null
    readonly fillAlpha: number
    readonly stroke: Paint | null
    readonly strokeAlpha: number
    readonly strokeWidth: number
    readonly cap: 'round' | 'butt' | 'square'
    readonly join: 'round' | 'miter' | 'bevel'
    readonly dash: readonly number[] | null
    readonly dashOffset: number
    readonly glow: number
    readonly glowColor: Rgba | null
    readonly blend: BlendMode
    /** The rings stand alone, so a painter may paint a path of thousands of them in parts. */
    readonly parts?: boolean
    /** The node that produced this mark, for checks and tools. */
    readonly node?: Node
}

export interface ImageOp {
    readonly kind: 'image'
    /** Intersecting clip paths in frame coordinates. */
    readonly clips?: readonly Path[]
    readonly image: StageImage
    readonly matrix: Mat
    readonly alpha: number
    readonly blend?: BlendMode
    readonly node?: Node
    /**
     * A dim picture: each pixel keeps this part of its color, and the rest of it is `backdrop`. The alpha of
     * each pixel stays, so the clear parts of the picture stay clear.
     */
    readonly dim?: number
    readonly backdrop?: Rgba
    /** The tables that the GLSL of a shader reads, for a check that asks for them. */
    readonly tables?: readonly ShaderTable[]
}

/** Marks that are one picture. The picture is made first, then blurred, then cut by its matte, then drawn with its alpha and its blend. */
export interface LayerOp {
    readonly kind: 'layer'
    /** Intersecting clip paths in frame coordinates. */
    readonly clips?: readonly Path[]
    readonly ops: readonly DrawOp[]
    readonly alpha: number
    readonly blend: BlendMode
    /** The standard deviation of the blur in frame pixels. 0 is sharp. */
    readonly blur: number
    /**
     * The picture starts from the background of the frame, and from this many marks that are a copy of the marks
     * before the layer.
     */
    readonly under?: number
    /** The marks whose alpha cuts the picture. With `invert`, the picture shows where they are not. */
    readonly matte: { readonly ops: readonly DrawOp[]; readonly invert: boolean } | null
    /** The node that produced this layer, for checks and tools. */
    readonly node?: Node
}

export type DrawOp = PathOp | ImageOp | LayerOp

export interface Frame {
    readonly width: number
    readonly height: number
    readonly background: string | null
    readonly bloom: number
    readonly ops: readonly DrawOp[]
    readonly dark: boolean
    /** A mark of it is a picture that a GPU draws. */
    readonly gpu?: boolean
}

export interface CameraState {
    readonly x: number
    readonly y: number
    readonly zoom: number
    readonly zoomY?: number
    readonly rotation: number
}

const ALONG_PIECE_LENGTH = 14
const MAX_ALONG_PIECES = 96

export function worldPaint(paint: Paint | null, m: Mat): Paint | null {
    if (!paint || !isGradient(paint)) return paint
    if (paint.type === 'linear') {
        return { ...paint, from: apply(m, paint.from[0], paint.from[1]), to: apply(m, paint.to[0], paint.to[1]) }
    }
    if (paint.type === 'radial') {
        return { ...paint, center: apply(m, paint.center[0], paint.center[1]), radius: paint.radius * matScale(m) }
    }
    return paint
}

function sameMatrix(a: Mat, b: Mat): boolean {
    return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3] && a[4] === b[4] && a[5] === b[5]
}

interface WorldCache {
    path: Path
    matrix: Mat
    world: Path
}

const worldCache = new WeakMap<Node, WorldCache>()

function toWorld(node: Node, path: Path, m: Mat): Path {
    const cached = worldCache.get(node)
    if (cached && cached.path === path && sameMatrix(cached.matrix, m)) return cached.world
    const world = transformPath(path, m)
    worldCache.set(node, { path, matrix: m, world })
    return world
}

function emit(node: Node, path: Path, m: Mat, alpha: number, blend: BlendMode, ops: DrawOp[]): void {
    const fill = node.get('fill')
    const stroke = node.get('stroke')
    const fillAlpha = fill ? alpha * node.get('fillOpacity') : 0
    const strokeAlpha = stroke ? alpha * node.get('strokeOpacity') : 0
    const glow = node.get('glow')
    if (fillAlpha <= 0.002 && strokeAlpha <= 0.002 && glow <= 0) return
    const world = toWorld(node, path, m)
    const scale = matScale(m)
    const trimFrom = node.get('trimFrom'), trimTo = node.get('trimTo')
    let strokePath = world
    if (trimFrom > 0 || trimTo < 1) strokePath = trimPath(world, trimFrom, trimTo, node.get('trimEach'))
    if (strokePath.length === 0 && fillAlpha <= 0.002) return
    const dash = node.get('dash')
    const op: PathOp = {
        kind: 'path',
        path: world,
        strokePath,
        fill: fillAlpha > 0.002 ? worldPaint(fill, m) : null,
        fillAlpha,
        stroke: strokeAlpha > 0.002 ? worldPaint(stroke, m) : null,
        strokeAlpha,
        strokeWidth: node.get('strokeWidth') * scale,
        cap: node.get('cap'),
        join: node.get('join'),
        dash: dash ? dash.map((value) => value * scale) : null,
        dashOffset: node.get('dashOffset') * scale,
        glow: glow * scale,
        glowColor: node.get('glowColor'),
        blend,
        ...(node.data['parts'] ? { parts: true } : {}),
        node,
    }
    if (op.stroke && isGradient(op.stroke) && op.stroke.type === 'along') splitAlong(op, op.stroke, ops)
    else ops.push(op)
}

/** A stroke whose color changes along its length draws as short solid pieces. */
function splitAlong(op: PathOp, paint: Gradient, ops: DrawOp[]): void {
    if (op.fill || op.glow > 0) {
        ops.push({
            ...op,
            stroke: null,
            // Retain strokeAlpha when glowing so glow intensity matches the stroke even with no fill.
            strokeAlpha: op.glow > 0 ? op.strokeAlpha : 0,
            glowColor: op.glow > 0 ? (op.glowColor ?? sampleStops(paint.stops, 0.5)) : op.glowColor,
        })
    }
    const glowless = { ...op, fill: null, fillAlpha: 0, glow: 0 }
    const length = pathLength(op.strokePath)
    const full = pathLength(op.path)
    if (length === 0) return
    const fraction = full > 0 ? Math.min(1, length / full) : 1
    const pieces = Math.min(MAX_ALONG_PIECES, Math.max(2, Math.ceil(length / ALONG_PIECE_LENGTH)))
    const overlap = 0.6 / pieces
    for (let i = 0; i < pieces; i++) {
        const from = i / pieces, to = Math.min(1, (i + 1) / pieces + overlap)
        const piece = trimPath(op.strokePath, from, to)
        if (piece.length === 0) continue
        ops.push({
            ...glowless,
            strokePath: piece,
            path: piece,
            stroke: sampleStops(paint.stops, ((i + 0.5) / pieces) * fraction),
            cap: i === 0 || i === pieces - 1 ? op.cap : 'butt',
        })
    }
}

/** What an object that draws other nodes itself needs, so that they look as they do on the stage. */
export interface Surroundings {
    /** The color that a dim node goes toward: the background of the film. */
    readonly backdrop: Rgba
    /** The node that each mark of a verb belongs to, in a film with a light. */
    readonly marks: ReadonlyMap<Node, Node> | null
    /** The `dim` that the marks of the object get after it drew them. */
    readonly dim: number
    /** The most blur of a picture, in frame pixels, that both painters can draw. */
    readonly mostBlur: number
}

/** What is the same for every node of one frame. */
interface Pass extends Surroundings {
    readonly screen: Mat
    readonly ops: DrawOp[]
    /** Called for each node that emits its own marks, in a drawing that is not on the stage. */
    readonly raw?: (node: Node) => void
}

/**
 * Dim the marks that one node drew, which are `ops` from `first` on. Each paint goes toward the backdrop and
 * no alpha changes, so a dim plate still hides the line behind it. A picture has no paint to mix: the
 * painter mixes its pixels.
 */
function dimOps(ops: DrawOp[], first: number, dim: number, backdrop: Rgba): void {
    for (let i = first; i < ops.length; i++) {
        const op = ops[i]!
        // A layer here is the marks of this node, such as a material that fades. The marks of its children come later.
        if (op.kind === 'layer') {
            const inner = [...op.ops]
            dimOps(inner, 0, dim, backdrop)
            ops[i] = { ...op, ops: inner }
            continue
        }
        ops[i] = op.kind === 'image' ? { ...op, dim, backdrop } : {
            ...op,
            fill: op.fill && dimPaint(op.fill, dim, backdrop),
            stroke: op.stroke && dimPaint(op.stroke, dim, backdrop),
            // A glow with no color of its own takes the dim color of the stroke or the fill.
            glowColor: op.glowColor && dimPaint(op.glowColor, dim, backdrop) as Rgba,
        }
    }
}

/** The `dim` that a mark of a verb takes from the node that it belongs to, so that it is as bright as that node. */
function markDim(node: Node, marks: ReadonlyMap<Node, Node>): number {
    const target = marks.get(node)
    return target ? Math.min(drawnDim(target), markDim(target, marks)) : 1
}

/**
 * `alpha` is the product of the opacities above the node. `dim` is the least `dim` above it: opacities
 * multiply along a branch, and a node in a dim group is not dimmed a second time.
 */
function walk(node: Node, parent: Mat, alpha: number, dim: number, inheritedBlend: BlendMode, pass: Pass): void {
    if (!node.get('visible')) return
    const opacity = node.get('opacity') * alpha
    if (opacity <= 0.002) return
    const { screen, ops, marks } = pass
    const least = Math.min(node.get('dim'), dim, marks ? markDim(node, marks) : 1)
    const ownBlend = node.get('blend')
    const blend: BlendMode = ownBlend !== 'normal' ? ownBlend : inheritedBlend
    const base = node.get('fixed') ? screen : parent
    const m = mul(base, node.localMatrix())
    const first = ops.length
    const blur = Math.min(node.get('blur') * matScale(m), pass.mostBlur), { matteNode } = node
    // A node whose blur can change is a picture at each time, so that nothing jumps when its blur comes to zero.
    if (node.isLayer || matteNode || blur > MIN_BLUR || node.base.blur > 0 || node.tracks?.has('blur')) {
        const inner: DrawOp[] = []
        drawNode(node, m, 1, least, 'normal', { ...pass, ops: inner })
        let matte: LayerOp['matte'] = null
        if (matteNode) {
            const cut: DrawOp[] = []
            walk(matteNode, m, 1, 1, 'normal', { ...pass, ops: cut })
            matte = { ops: cut, invert: node.matteInvert }
        }
        pushLayer({ kind: 'layer', ops: inner, alpha: opacity, blend, blur: blur > MIN_BLUR ? blur : 0, matte, node }, ops)
    } else drawNode(node, m, opacity, least, blend, pass)
    if (node.clipPath) {
        const clip = transformPath(node.clipPath, m)
        for (let i = first; i < ops.length; i++) {
            const op = ops[i]!
            ops[i] = { ...op, clips: [clip, ...(op.clips ?? [])] }
        }
    }
}

/** The marks of a node and of everything in it, under its matrix. */
function drawNode(node: Node, m: Mat, opacity: number, least: number, blend: BlendMode, pass: Pass): void {
    const { ops, backdrop } = pass
    const first = ops.length
    const path = node.get('path')
    if (path && path.length > 0) emit(node, path, m, opacity, blend, ops)
    const image = node.get('image')
    if (image) ops.push({ kind: 'image', image, matrix: m, alpha: opacity, blend, node })
    if (node.rawOps) {
        pass.raw?.(node)
        node.rawOps(m, opacity, ops, blend, { backdrop, marks: pass.marks, dim: Math.min(least, pass.dim), mostBlur: pass.mostBlur })
    }
    // The object that this drawing is in dims its marks after this, and a node in a dim group is not dimmed a second time.
    const own = least / pass.dim
    if (own < 1) dimOps(ops, first, own, backdrop)
    if (node.draw) {
        const draw = node.draw, built = spending(node.label || 'the film', 'drawings', () => draw.call(node, clockNow()))
        if (built) {
            const list: readonly Node[] = Array.isArray(built) ? built as readonly Node[] : [built as Node]
            // Before the first of them is drawn, because one of them can ask where another one is.
            for (const child of list) child.drawer = node
            for (const child of inOrder(list)) {
                walk(child, m, opacity, least, blend, pass)
            }
        }
    }
    const ordered = inOrder(node.drawnChildren ?? node.children)
    for (let i = 0; i < ordered.length; i++) {
        const child = ordered[i]!
        if (!child.pictureOf) {
            walk(child, m, opacity, least, blend, pass)
            continue
        }
        // Neighbors that arrive or leave together are one picture. At full opacity they are drawn as they are.
        const { pictureOf } = child, alpha = pictureOf.get('opacity')
        let end = i + 1
        while (end < ordered.length && ordered[end]!.pictureOf === pictureOf) end++
        const run = ordered.slice(i, end)
        i = end - 1
        if (alpha * opacity <= 0.002) continue
        if (alpha >= 1) {
            for (const one of run) walk(one, m, opacity, least, blend, pass)
            continue
        }
        // A mark that blends needs what is under it, so that it looks in a fade as it looks at rest. Then the picture
        // starts from the background of the film and from a copy of the marks before it.
        const inner: DrawOp[] = [...ops], under = ops.length
        for (const one of run) walk(one, m, 1, least, 'normal', { ...pass, ops: inner })
        const own = inner.slice(under), blends = !own.every(plain)
        pushLayer({ kind: 'layer', ops: blends ? inner : own, alpha: alpha * opacity, blend, blur: 0, matte: null, node: pictureOf, ...(blends && own.length > 0 ? { under } : {}) }, ops)
    }
}

/** Nodes by their z, and by their place in the list where the z is the same. */
function inOrder(nodes: readonly Node[]): readonly Node[] {
    if (nodes.every((node) => node.get('z') === 0)) return nodes
    return nodes.map((node, index) => ({ node, index, z: node.get('z') })).sort((a, b) => a.z - b.z || a.index - b.index).map((entry) => entry.node)
}

/** A blur that no eye sees. It costs a layer and changes nothing. */
const MIN_BLUR = 0.05
/** The most blur, as a part of half the shorter side of the frame. The room of a blur around the frame is three times as much. */
const MOST_BLUR = 0.8 / 3

/** A mark that looks the same in a picture of its own as on what is behind it. */
const plain = (op: DrawOp): boolean => (op.blend ?? 'normal') === 'normal' && (op.kind !== 'path' || op.glow <= 0)

/**
 * Add a layer to a draw list. A layer that changes nothing adds its marks instead: normal marks in a picture
 * that is opaque, sharp, and whole are the same without the picture.
 */
function pushLayer(op: LayerOp, ops: DrawOp[]): void {
    if (op.ops.length === (op.under ?? 0) || (op.matte && !op.matte.invert && op.matte.ops.length === 0)) return
    const matte = op.matte && op.matte.ops.length > 0 ? op.matte : null
    if (!matte && op.blur === 0 && op.blend === 'normal' && op.alpha >= 1 && op.ops.every(plain)) {
        for (const inner of op.ops) ops.push(inner)
        return
    }
    ops.push(matte === op.matte ? op : { ...op, matte })
}

/** Is all of a mark inside a shape? The corners and the middle of its box say so. */
function hides(shape: Path, op: PathOp | ImageOp): boolean {
    const b = marksBounds([op])
    if (!b) return false
    return [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height], [b.x + b.width / 2, b.y + b.height / 2]].every(([x, y]) => encloses(shape, x!, y!))
}

/**
 * The marks of a frame with no layers, for tools that read marks and not pictures: each mark has the alpha of the
 * layers that it is in, and the box of a matte clips it. A mark that an inverted matte covers is not there.
 */
export function flatOps(ops: readonly DrawOp[]): readonly (PathOp | ImageOp)[] {
    if (!ops.some((op) => op.kind === 'layer')) return ops as readonly (PathOp | ImageOp)[]
    const out: (PathOp | ImageOp)[] = []
    const visit = (list: readonly DrawOp[], alpha: number, clips: readonly Path[], covered: readonly PathOp[]) => {
        for (const op of list) {
            let covers = covered
            if (op.kind === 'layer') {
                const own = [...clips, ...(op.clips ?? [])]
                if (op.matte?.invert) covers = [...covers, ...op.matte.ops.filter((mark): mark is PathOp => mark.kind === 'path' && mark.fill !== null && !isGradient(mark.fill) && mark.fillAlpha * mark.fill[3] > 0.95)]
                else if (op.matte) {
                    const box = frameInkBounds({ width: 0, height: 0, background: null, bloom: 0, dark: false, ops: op.matte.ops })
                    if (!box) continue
                    own.push(rectPath(box.x, box.y, box.width, box.height))
                }
                visit(op.ops.slice(op.under ?? 0), alpha * op.alpha, own, covers)
            } else if (covered.some((mark) => hides(mark.path, op))) continue
            else if (alpha === 1 && clips.length === 0) out.push(op)
            else {
                const held = clips.length > 0 ? { clips: [...clips, ...(op.clips ?? [])] } : {}
                out.push(op.kind === 'image' ? { ...op, ...held, alpha: op.alpha * alpha } : { ...op, ...held, fillAlpha: op.fillAlpha * alpha, strokeAlpha: op.strokeAlpha * alpha })
            }
        }
    }
    visit(ops, 1, [], [])
    return out
}

/**
 * The draw list of a tree. `backdrop` is the color that a dim node goes toward, and `marks` gives the node
 * that each mark of a verb is as bright as. They have an effect only in a film with a light, where
 * `spotlight` gives nodes a `dim` under 1.
 */
export function buildOps(root: Node, camera: CameraState, width: number, height: number, backdrop: Rgba = [0, 0, 0, 1], marks: ReadonlyMap<Node, Node> | null = null): DrawOp[] {
    // The root is one node, such as the root of a stage. A block of the layout and a list are not.
    if (typeof (root as { localMatrix?: unknown } | null)?.localMatrix !== 'function') throw new Error('buildOps: the root is not a node. Give one node, such as the root of a stage, or a group of the nodes: group(block)')
    const screen: Mat = [1, 0, 0, 1, width / 2, height / 2]
    const view = mul(screen, compose(0, 0, -camera.rotation, camera.zoom, camera.zoomY ?? camera.zoom, camera.x, camera.y))
    const ops: DrawOp[] = []
    // The blur of a picture has a limit that both painters can draw. It is 144 in a film of 1080 lines.
    walk(root, view, 1, 1, 'normal', { screen, backdrop, marks, dim: 1, mostBlur: MOST_BLUR * Math.min(screen[4], screen[5]), ops })
    return ops
}

/** The marks of a drawing in its own coordinates, for an object that puts it in a place of its own, as a panel of a 3D scene does. */
export function drawingOps(root: Node, around: Surroundings, raw: (node: Node) => void): DrawOp[] {
    const ops: DrawOp[] = []
    walk(root, IDENTITY, 1, 1, 'normal', { ...around, mostBlur: Infinity, screen: IDENTITY, ops, raw })
    return ops
}

// ── Glow ────────────────────────────────────────────────────────────────────

/** A blurred understroke with the old halo's approximate intensity and reach, without its seven hard edges. */
export function glowProfile(op: PathOp): { width: number; sigma: number; alpha: number } {
    return { width: (op.stroke ? op.strokeWidth : 0) + op.glow * 0.4, sigma: op.glow * 0.3, alpha: 0.65 }
}

/** Include the round stroke and four standard deviations; retain offscreen source pixels that can bleed into view. */
export function glowBounds(path: Path, width: number, sigma: number, frame: Frame, room = 0): { x: number; y: number; width: number; height: number } | null {
    const b = pathBounds(path)
    if (!b) return null
    const tail = 4 * sigma, pad = width / 2 + tail
    const x = Math.max(b.x - pad, -tail - room), y = Math.max(b.y - pad, -tail - room)
    const right = Math.min(b.x + b.width + pad, frame.width + tail + room)
    const bottom = Math.min(b.y + b.height + pad, frame.height + tail + room)
    return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : null
}

export function glowOf(op: PathOp): Rgba | null {
    if (op.glowColor) return op.glowColor
    const paint = op.stroke ?? op.fill
    if (!paint) return null
    return isGradient(paint) ? sampleStops(paint.stops, 0.5) : paint as Rgba
}

/** Where the marks of a list have ink, with their strokes, their glow, and the blur of the layers among them. */
export function marksBounds(ops: readonly DrawOp[]): { x: number; y: number; width: number; height: number } | null {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
    for (const op of ops) {
        let box = op.kind === 'layer' ? marksBounds(op.ops) : op.kind === 'image' ? imageOpBounds(op) : pathBounds(op.path), pad = op.kind === 'layer' ? BLUR_REACH * op.blur : 0
        if (op.kind === 'path') {
            if (op.strokePath !== op.path) box = unionBounds(box, pathBounds(op.strokePath))
            if (op.stroke) pad = op.strokeWidth * (op.join === 'miter' ? 2 : 0.5) * (op.cap === 'square' ? 1.5 : 1)
            if (op.glow > 0) pad = Math.max(pad, glowProfile(op).width / 2 + 4 * glowProfile(op).sigma)
        }
        if (!box) continue
        left = Math.min(left, box.x - pad)
        top = Math.min(top, box.y - pad)
        right = Math.max(right, box.x + box.width + pad)
        bottom = Math.max(bottom, box.y + box.height + pad)
    }
    return right >= left ? { x: left, y: top, width: right - left, height: bottom - top } : null
}

/** A blur has no visible light past this many standard deviations. */
export const BLUR_REACH = 3

// ── SVG backend ─────────────────────────────────────────────────────────────

const dCache = new WeakMap<Path & object, string>()

function pathData(path: Path): string {
    let d = dCache.get(path as Path & object)
    if (d === undefined) {
        d = pathToD(path)
        dCache.set(path as Path & object, d)
    }
    return d
}

function fmt(value: number): string {
    return String(Math.round(value * 1000) / 1000)
}

/** A number for a color matrix, where a thousandth is more than one step of a color. */
function exact(value: number): string {
    return String(Math.round(value * 1e6) / 1e6)
}

function gradientDef(id: string, paint: Gradient): string {
    const stops = paint.stops.map(([at, color]) =>
        `<stop offset="${fmt(at)}" stop-color="${css([color[0], color[1], color[2], 1])}"${color[3] < 1 ? ` stop-opacity="${fmt(color[3])}"` : ''}/>`).join('')
    if (paint.type === 'linear') {
        return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${fmt(paint.from[0])}" y1="${fmt(paint.from[1])}" x2="${fmt(paint.to[0])}" y2="${fmt(paint.to[1])}">${stops}</linearGradient>`
    }
    if (paint.type === 'radial') {
        return `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${fmt(paint.center[0])}" cy="${fmt(paint.center[1])}" r="${fmt(paint.radius)}">${stops}</radialGradient>`
    }
    return ''
}

function strokeAttrs(op: PathOp): string {
    let attrs = ` stroke-linecap="${op.cap}" stroke-linejoin="${op.join}"`
    if (op.dash) attrs += ` stroke-dasharray="${op.dash.map(fmt).join(' ')}" stroke-dashoffset="${fmt(op.dashOffset)}"`
    return attrs
}

function escapeAttr(value: string): string {
    return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
}

/**
 * How far outside the frame a part of a mark is before the SVG leaves it out, in frame pixels. resvg draws a thin
 * stroke wider than it is, and blends an edge into the pixel beside it, so a part that only just misses the frame
 * stays. resvg stops with an error at two frame widths.
 */
const OUTSIDE = 16

/** Can anything inside these bounds, with this much room around them, put a pixel in the frame? A place that is not a number stays. */
function reaches(b: { x: number; y: number; width: number; height: number } | null, pad: number, frame: Frame): boolean {
    const room = pad + OUTSIDE
    return b !== null && !(b.x - room > frame.width || b.y - room > frame.height || b.x + b.width + room < 0 || b.y + b.height + room < 0)
}

/** Does a path start in the frame? Most marks do, and this costs less than their bounds. */
function startsInside(path: Path, frame: Frame): boolean {
    const p = path[0]?.p
    return p !== undefined && p[0]! >= 0 && p[0]! <= frame.width && p[1]! >= 0 && p[1]! <= frame.height
}

/**
 * The parts of a mark that can put a pixel in the frame. The SVG leaves out the others. They cost a path that
 * nobody sees, and resvg stops with an error on a blended or clipped part that is far outside the frame. Each
 * part has its own place: a stroke that is drawn in part is not where its path is, and a glow reaches into the
 * frame from a fill that does not. A miter join reaches four half widths from its corner, and a square cap
 * reaches past a half width.
 */
function visibleParts(op: PathOp, frame: Frame, room = 0): { fill: boolean; stroke: boolean; glow: { color: Rgba; path: Path; profile: ReturnType<typeof glowProfile>; bounds: NonNullable<ReturnType<typeof glowBounds>> } | null } {
    const fills = op.fill !== null && op.fillAlpha > 0, strokes = op.stroke !== null && op.strokeAlpha > 0 && op.strokePath.length > 0
    const pad = op.strokeWidth * (op.join === 'miter' ? 2 : 0.5) * (op.cap === 'square' ? 1.5 : 1)
    const shows = (path: Path, pad: number) => startsInside(path, frame) || reaches(pathBounds(path), pad, frame)
    const parts: ReturnType<typeof visibleParts> = { fill: fills && shows(op.path, room), stroke: strokes && shows(op.strokePath, pad + room), glow: null }
    const color = op.glow > 0 ? glowOf(op) : null
    if (color) {
        const path = op.strokePath.length ? op.strokePath : op.path, profile = glowProfile(op), bounds = glowBounds(path, profile.width, profile.sigma, frame, room)
        // The region of a glow has the room that its blur needs, and it can be outside the frame.
        if (bounds && reaches(bounds, room, frame)) parts.glow = { color, path, profile, bounds }
    }
    return parts
}

/** The pixels of the output for each texel of a texture, when a frame is `scale` times its own size. */
export function texelScale(op: ImageOp, pixels: PixelImage, scale: number): number {
    return matScale(op.matrix) * op.image.width / pixels.width * scale
}

/** The pictures that show the texture of a mark, or null for a picture that is not a texture. */
export function texturesOf(op: ImageOp, scale: number): readonly TextureLayer[] | null {
    const { pixels } = op.image
    if (!pixels?.half) return null
    return textureLayers(pixels, texelScale(op, pixels, scale), op.alpha, (op.blend ?? 'normal') === 'normal')
}

/**
 * Serialize a frame to standalone SVG. Text is already outlines, so no fonts are needed. `detail` is the pixels of
 * the output for each pixel of the frame, for a rasterizer that enlarges the SVG and for the pictures of soft light. It
 * is the `scale` by default. `texture` gives a reference in place of the bytes of a texture. `view` is the part to show, in
 * pixels of the frame, and it can reach over the edges of the frame.
 */
export function frameToSvg(frame: Frame, options: { scale?: number; transparent?: boolean; detail?: number; texture?: (pixels: PixelImage) => string; view?: { x: number; y: number; width: number; height: number } } = {}): string {
    beginPainting()
    const scale = options.scale ?? 1, detail = options.detail ?? scale
    const w = frame.width, h = frame.height, view = options.view ?? { x: 0, y: 0, width: w, height: h }
    const defs: string[] = []
    const body: string[] = []
    let gradientCount = 0, dimCount = 0, glowCount = 0, blurCount = 0, matteCount = 0
    const clipIds = new Map<Path, string>()
    const paintAttr = (paint: Paint, attr: 'fill' | 'stroke', alpha: number): string => {
        if (isGradient(paint)) {
            const id = `g${gradientCount++}`
            defs.push(gradientDef(id, paint))
            return `${attr}="url(#${id})"${alpha < 1 ? ` ${attr}-opacity="${fmt(alpha)}"` : ''}`
        }
        const rgba = paint as Rgba
        const a = rgba[3] * alpha
        return `${attr}="${css([rgba[0], rgba[1], rgba[2], 1])}"${a < 1 ? ` ${attr}-opacity="${fmt(a)}"` : ''}`
    }
    const blendStyle = (blend: BlendMode) => (blend !== 'normal' ? ` style="mix-blend-mode:${blend}"` : '')
    /** A mark in its clips. A group with a clip is a picture of its own, so the blend of the mark is on the outer group. */
    const clipped = (clips: readonly Path[] | undefined, blend: BlendMode, mark: (style: string) => string): string => {
        if (!clips?.length) return mark(blendStyle(blend))
        let open = '', close = ''
        for (const clip of clips) {
            let id = clipIds.get(clip)
            if (!id) {
                id = `c${clipIds.size}`
                clipIds.set(clip, id)
                defs.push(`<clipPath id="${id}" clipPathUnits="userSpaceOnUse"><path d="${pathData(clip)}"/></clipPath>`)
            }
            open += `<g clip-path="url(#${id})"${open === '' ? blendStyle(blend) : ''}>`
            close += '</g>'
        }
        return open + mark('') + close
    }
    // The rasterizer resolves no reference of a picture in a mask, so a texture in one has its bytes in the SVG.
    let inMask = false
    const imageMark = (op: ImageOp, style: string): string => {
        const m = op.matrix
        const { image } = op, crop = image.crop
        if (image.gpu && !image.pixels) throw new Error(`${image.gpu.name}: a GPU draws this picture, and an SVG of a frame needs its pixels. Render the film with renderFilmFrame, renderFilmSvg or renderFilmVideo of vizmatic/stage/export, or with the command vizmatic film, which draw it in a browser`)
        const light = image.light && lightPixels(image.light, image.width * Math.hypot(m[0], m[1]) * detail, image.height * Math.hypot(m[2], m[3]) * detail, detail, op.alpha)
        const pixels = light ?? image.pixels
        // A dim light is a light with less of it.
        const alpha = light && !image.light!.sky ? op.alpha * (op.dim ?? 1) : op.alpha, dims = op.dim !== undefined && op.dim < 1 && op.backdrop && !(light && !image.light!.sky)
        if (crop && !image.asset) throw new ImageAssetError('Cropped image SVG needs a prepared image asset.')
        const textures = texturesOf(op, detail)
        // The rasterizer moves a picture that it does not scale in whole pixels, and a pan would go in steps. So a texture always has a scale that is not 1.
        const picture = textures
            ? textures.map((layer) => `<image href="${escapeAttr((inMask ? undefined : options.texture?.(layer.pixels)) ?? pixelDataUri(layer.pixels))}" width="${image.width * (1 + 1e-6)}" height="${image.height}" preserveAspectRatio="none"${layer.pixels.coarse ? ' image-rendering="optimizeSpeed"' : ''}${textures.length > 1 && layer.alpha < 1 ? ` opacity="${exact(layer.alpha)}"` : ''}/>`).join('')
            : `<image href="${escapeAttr(pixels ? pixelDataUri(pixels) : image.src)}" width="${crop ? image.asset!.width : image.width}" height="${crop ? image.asset!.height : image.height}" preserveAspectRatio="none"${pixels?.coarse ? ' image-rendering="optimizeSpeed"' : ''}/>`
        const content = crop
            ? `<svg width="${fmt(image.width)}" height="${fmt(image.height)}" viewBox="${[crop.x, crop.y, crop.width, crop.height].map(fmt).join(' ')}" preserveAspectRatio="none" overflow="hidden">${picture}</svg>`
            : picture
        let filter = ''
        if (dims) {
            // Each color is `dim` of the pixel and the rest of the backdrop. The alpha row is as it is, so clear pixels stay clear.
            const id = `d${dimCount++}`, keep = exact(op.dim!)
            const [r, g, b] = [0, 1, 2].map((i) => exact((1 - op.dim!) * op.backdrop![i]! / 255))
            defs.push(`<filter id="${id}" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${keep} 0 0 0 ${r} 0 ${keep} 0 0 ${g} 0 0 ${keep} 0 ${b} 0 0 0 1 0"/></filter>`)
            filter = ` filter="url(#${id})"`
        }
        // A thousandth of the scale of a wall is two pixels at its edge, which shows as steps in a slow zoom.
        return `<g transform="matrix(${m.map((value, i) => (textures && i < 4 ? exact(value) : fmt(value))).join(' ')})"${alpha < 1 && !(textures && textures.length > 1) ? ` opacity="${fmt(alpha)}"` : ''}${filter}${style}>${content}</g>`
    }
    const pathMark = (op: PathOp, room: number): string => {
        const { fill, stroke, glow } = visibleParts(op, frame, room)
        // The parts of a mark that do not blend share one group for their clips, so an edge of a clip cuts them as one.
        const parts: { blend: BlendMode; mark: (style: string) => string }[] = []
        if (glow) {
            const { color, path, profile, bounds } = glow
            const base = Math.max(op.fillAlpha, op.strokeAlpha) * color[3] * (frame.dark ? 1 : 0.22)
            const id = `h${glowCount++}`
            defs.push(`<filter id="${id}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" x="${fmt(bounds.x)}" y="${fmt(bounds.y)}" width="${fmt(bounds.width)}" height="${fmt(bounds.height)}" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${fmt(profile.sigma)}"/></filter>`)
            parts.push({ blend: frame.dark ? 'screen' : 'normal', mark: (style) => `<path d="${pathData(path)}" fill="none" stroke="${css([color[0], color[1], color[2], 1])}" stroke-opacity="${fmt(profile.alpha * base)}" stroke-width="${fmt(profile.width)}" stroke-linecap="round" stroke-linejoin="round" filter="url(#${id})"${style}/>` })
        }
        if (fill && stroke && op.strokePath === op.path) {
            parts.push({ blend: op.blend, mark: (style) => `<path d="${pathData(op.path)}" ${paintAttr(op.fill!, 'fill', op.fillAlpha)} ${paintAttr(op.stroke!, 'stroke', op.strokeAlpha)} stroke-width="${fmt(op.strokeWidth)}"${strokeAttrs(op)}${style}/>` })
        } else {
            if (fill) parts.push({ blend: op.blend, mark: (style) => `<path d="${pathData(op.path)}" ${paintAttr(op.fill!, 'fill', op.fillAlpha)}${style}/>` })
            if (stroke) parts.push({ blend: op.blend, mark: (style) => `<path d="${pathData(op.strokePath)}" fill="none" ${paintAttr(op.stroke!, 'stroke', op.strokeAlpha)} stroke-width="${fmt(op.strokeWidth)}"${strokeAttrs(op)}${style}/>` })
        }
        let out = ''
        for (let i = 0; i < parts.length;) {
            let end = i + 1
            // The blur of a glow and a mark in one group with a clip can stop resvg.
            while (!(glow && i === 0) && parts[i]!.blend === 'normal' && parts[end]?.blend === 'normal') end++
            const run = parts.slice(i, end)
            out += clipped(op.clips, run[0]!.blend, (style) => run.map((part) => part.mark(style)).join(''))
            i = end
        }
        return out
    }
    const layerMark = (op: LayerOp, room: number): string => {
        // resvg stops with an error on a group that is a frame away, so the room around the frame has a limit.
        const tail = Math.max(0, Math.min(BLUR_REACH * op.blur, 0.4 * Math.min(w, h) - room)), reach = room + tail
        const marked = marks(op.ops, reach)
        if (!marked) return ''
        const content = op.under !== undefined && frame.background && !options.transparent ? `<rect width="${w}" height="${h}" fill="${frame.background}"/>${marked}` : marked
        let attrs = op.alpha < 1 ? ` opacity="${fmt(op.alpha)}"` : ''
        const ink = marksBounds(op.ops)
        if (!ink) return ''
        // The part of the frame, and of the room around it, that the picture reaches. A blur or a mask of the whole
        // frame costs far more than one of a small mark.
        const x = Math.max(ink.x - tail - 2, -reach), y = Math.max(ink.y - tail - 2, -reach)
        const wide = Math.min(ink.x + ink.width + tail + 2, w + reach) - x, tall = Math.min(ink.y + ink.height + tail + 2, h + reach) - y
        if (wide <= 0 || tall <= 0) return ''
        const region = op.under !== undefined ? `x="${fmt(-reach)}" y="${fmt(-reach)}" width="${fmt(w + 2 * reach)}" height="${fmt(h + 2 * reach)}"` : `x="${fmt(x)}" y="${fmt(y)}" width="${fmt(wide)}" height="${fmt(tall)}"`
        // resvg counts that frame from the corner of the picture that a group is in. A mark that starts outside the
        // frame moves the corner, and the region of a filter holds it. The filter changes no pixel.
        const far = ink.x < -room - w / 8 || ink.y < -room - h / 8
        if (op.blur > 0 || far) {
            const id = `b${blurCount++}`
            defs.push(`<filter id="${id}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" ${region} color-interpolation-filters="sRGB">${op.blur > 0 ? `<feGaussianBlur stdDeviation="${fmt(op.blur)}"/>` : '<feOffset/>'}</filter>`)
            attrs += ` filter="url(#${id})"`
        }
        if (op.matte) {
            const outer = inMask
            inMask = true
            const cut = marks(op.matte.ops, room)
            inMask = outer
            if (!cut && !op.matte.invert) return ''
            if (cut) {
                const id = `m${matteCount++}`
                if (op.matte.invert) {
                    // Black marks on white, as light: the picture shows where the matte is not.
                    defs.push(`<filter id="k${id}" filterUnits="userSpaceOnUse" ${region} color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0"/></filter>`)
                    defs.push(`<mask id="${id}" maskUnits="userSpaceOnUse" ${region} mask-type="luminance"><rect ${region} fill="#fff"/><g filter="url(#k${id})">${cut}</g></mask>`)
                } else defs.push(`<mask id="${id}" maskUnits="userSpaceOnUse" ${region} mask-type="alpha">${cut}</mask>`)
                attrs += ` mask="url(#${id})"`
            }
        }
        return clipped(op.clips, op.blend, (style) => `<g${attrs}${style || ' style="isolation:isolate"'}>${content}</g>`)
    }
    /** The marks of a list that can put a pixel in the frame, or in a room around it that a blur brings into the frame. */
    const marks = (ops: readonly DrawOp[], room: number): string => {
        let out = ''
        for (const op of ops) {
            if (op.kind === 'layer') out += layerMark(op, room)
            else if (op.kind === 'image') {
                if (reaches(imageOpBounds(op), room, frame)) out += clipped(op.clips, op.blend ?? 'normal', (style) => imageMark(op, style))
            } else out += pathMark(op, room)
        }
        return out
    }
    if (frame.background && !options.transparent) body.push(`<rect width="${w}" height="${h}" fill="${frame.background}"/>`)
    body.push(marks(frame.ops, Math.max(0, -view.x, -view.y, view.x + view.width - w, view.y + view.height - h)))
    const defsBlock = defs.length ? `<defs>${defs.join('')}</defs>` : ''
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${view.width * scale}" height="${view.height * scale}" viewBox="${view.x} ${view.y} ${view.width} ${view.height}">${defsBlock}${body.join('')}</svg>`
}

/** Pixel-space bounds of a frame's ink, used by checks for off-canvas marks. */
export function frameInkBounds(frame: Frame): { x: number; y: number; width: number; height: number } | null {
    let result: { x: number; y: number; width: number; height: number } | null = null
    for (const op of flatOps(frame.ops)) {
        if (op.kind === 'image' && !imageHasVisiblePixels(op.image.asset, op.image.crop)) continue
        const b = op.kind === 'image' ? imageOpBounds(op) : pathBounds(op.path)
        if (!b) continue
        const pad = op.kind === 'path' && op.stroke ? op.strokeWidth / 2 : 0
        let next = { x: b.x - pad, y: b.y - pad, width: b.width + pad * 2, height: b.height + pad * 2 }
        for (const clip of op.clips ?? []) {
            const box = pathBounds(clip)
            if (!box) { next.width = next.height = 0; break }
            const x = Math.max(next.x, box.x), y = Math.max(next.y, box.y)
            const right = Math.min(next.x + next.width, box.x + box.width)
            const bottom = Math.min(next.y + next.height, box.y + box.height)
            next = { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) }
        }
        if ((op.clips?.length ?? 0) > 0 && (next.width === 0 || next.height === 0)) continue
        if (!result) result = next
        else {
            const x = Math.min(result.x, next.x), y = Math.min(result.y, next.y)
            result = { x, y, width: Math.max(result.x + result.width, next.x + next.width) - x, height: Math.max(result.y + result.height, next.y + next.height) - y }
        }
    }
    return result
}

/** Destination bounds after the node and camera transforms, in frame pixels. */
export function imageOpBounds(op: ImageOp): { x: number; y: number; width: number; height: number } {
    const { width, height } = op.image
    const corners = [[0, 0], [width, 0], [0, height], [width, height]].map(([x, y]) => apply(op.matrix, x, y))
    const xs = corners.map(p => p[0]), ys = corners.map(p => p[1])
    const x = Math.min(...xs), y = Math.min(...ys)
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}

// Keep existing browser imports compatible; the implementation is Canvas-only.
export { paintFrame, type Canvas2D, type ImageLookup } from './display-canvas'
