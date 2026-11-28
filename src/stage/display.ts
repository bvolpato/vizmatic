import {
    apply, compose, matScale, mul, pathBounds, pathLength, pathToD, transformPath, trimPath,
    type Mat, type Path,
} from './geometry'
import { css, dimPaint, isGradient, sampleStops, type Gradient, type Paint, type Rgba } from './color'
import { clock } from './track'
import type { BlendMode, Node, StageImage } from './node'
import { imageHasVisiblePixels, ImageAssetError } from './image'
import { drawnDim } from './light'
import { pixelDataUri, textureLayers, type PixelImage, type TextureLayer } from './pixels'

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
}

export type DrawOp = PathOp | ImageOp

export interface Frame {
    readonly width: number
    readonly height: number
    readonly background: string | null
    readonly bloom: number
    readonly ops: readonly DrawOp[]
    readonly dark: boolean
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

/** What is the same for every node of one frame. */
interface Pass {
    readonly screen: Mat
    /** The color that a dim node goes toward: the background of the film. */
    readonly backdrop: Rgba
    /** The node that each mark of a verb belongs to, in a film with a light. */
    readonly marks: ReadonlyMap<Node, Node> | null
    readonly ops: DrawOp[]
}

/**
 * Dim the marks that one node drew, which are `ops` from `first` on. Each paint goes toward the backdrop and
 * no alpha changes, so a dim plate still hides the line behind it. A picture has no paint to mix: the
 * painter mixes its pixels.
 */
function dimOps(ops: DrawOp[], first: number, dim: number, backdrop: Rgba): void {
    for (let i = first; i < ops.length; i++) {
        const op = ops[i]!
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
    const path = node.get('path')
    if (path && path.length > 0) emit(node, path, m, opacity, blend, ops)
    const image = node.get('image')
    if (image) ops.push({ kind: 'image', image, matrix: m, alpha: opacity, blend, node })
    if (node.rawOps) node.rawOps(m, opacity, ops, blend)
    if (least < 1) dimOps(ops, first, least, pass.backdrop)
    if (node.draw) {
        const built = node.draw(clockNow())
        if (built) {
            const list: readonly Node[] = Array.isArray(built) ? built as readonly Node[] : [built as Node]
            let needsSort = false
            for (let i = 0; i < list.length; i++) {
                if (list[i]!.get('z') !== 0) { needsSort = true; break }
            }
            const orderedBuilt = needsSort ? list.map((child, index) => ({ child, index, z: child.get('z') }))
                .sort((a, b) => a.z - b.z || a.index - b.index).map((entry) => entry.child) : list
            for (const child of orderedBuilt) {
                child.drawer = node
                walk(child, m, opacity, least, blend, pass)
            }
        }
    }
    const children = node.children
    let sorted = false
    for (let i = 0; i < children.length; i++) {
        if (children[i]!.get('z') !== 0) {
            sorted = true
            break
        }
    }
    const ordered = sorted ? children.map((child, index) => ({ child, index, z: child.get('z') }))
        .sort((a, b) => a.z - b.z || a.index - b.index).map((entry) => entry.child) : children
    for (const child of ordered) walk(child, m, opacity, least, blend, pass)
    if (node.clipPath) {
        const clip = transformPath(node.clipPath, m)
        for (let i = first; i < ops.length; i++) {
            const op = ops[i]!
            ops[i] = { ...op, clips: [clip, ...(op.clips ?? [])] }
        }
    }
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
    walk(root, view, 1, 1, 'normal', { screen, backdrop, marks, ops })
    return ops
}

// ── Glow ────────────────────────────────────────────────────────────────────

/** A blurred understroke with the old halo's approximate intensity and reach, without its seven hard edges. */
export function glowProfile(op: PathOp): { width: number; sigma: number; alpha: number } {
    return { width: (op.stroke ? op.strokeWidth : 0) + op.glow * 0.4, sigma: op.glow * 0.3, alpha: 0.65 }
}

/** Include the round stroke and four standard deviations; retain offscreen source pixels that can bleed into view. */
export function glowBounds(path: Path, width: number, sigma: number, frame: Frame): { x: number; y: number; width: number; height: number } | null {
    const b = pathBounds(path)
    if (!b) return null
    const tail = 4 * sigma, pad = width / 2 + tail
    const x = Math.max(b.x - pad, -tail), y = Math.max(b.y - pad, -tail)
    const right = Math.min(b.x + b.width + pad, frame.width + tail)
    const bottom = Math.min(b.y + b.height + pad, frame.height + tail)
    return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : null
}

export function glowOf(op: PathOp): Rgba | null {
    if (op.glowColor) return op.glowColor
    const paint = op.stroke ?? op.fill
    if (!paint) return null
    return isGradient(paint) ? sampleStops(paint.stops, 0.5) : paint as Rgba
}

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
function visibleParts(op: PathOp, frame: Frame): { fill: boolean; stroke: boolean; glow: { color: Rgba; path: Path; profile: ReturnType<typeof glowProfile>; bounds: NonNullable<ReturnType<typeof glowBounds>> } | null } {
    const fills = op.fill !== null && op.fillAlpha > 0, strokes = op.stroke !== null && op.strokeAlpha > 0 && op.strokePath.length > 0
    const pad = op.strokeWidth * (op.join === 'miter' ? 2 : 0.5) * (op.cap === 'square' ? 1.5 : 1)
    const shows = (path: Path, room: number) => startsInside(path, frame) || reaches(pathBounds(path), room, frame)
    const parts: ReturnType<typeof visibleParts> = { fill: fills && shows(op.path, 0), stroke: strokes && shows(op.strokePath, pad), glow: null }
    const color = op.glow > 0 ? glowOf(op) : null
    if (color) {
        const path = op.strokePath.length ? op.strokePath : op.path, profile = glowProfile(op), bounds = glowBounds(path, profile.width, profile.sigma, frame)
        // The region of a glow has the room that its blur needs, and it can be outside the frame.
        if (bounds && reaches(bounds, 0, frame)) parts.glow = { color, path, profile, bounds }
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
    const plain = op.alpha >= 1 && (op.blend ?? 'normal') === 'normal' && !(op.dim !== undefined && op.dim < 1)
    return textureLayers(pixels, texelScale(op, pixels, scale), plain)
}

/**
 * Serialize a frame to standalone SVG. Text is already outlines, so no fonts are needed. `detail` is the pixels of
 * the output for each pixel of the frame, for a rasterizer that enlarges the SVG. `texture` gives a reference in
 * place of the bytes of a texture.
 */
export function frameToSvg(frame: Frame, options: { scale?: number; transparent?: boolean; detail?: number; texture?: (pixels: PixelImage) => string } = {}): string {
    const scale = options.scale ?? 1
    const w = frame.width, h = frame.height
    const defs: string[] = []
    const body: string[] = []
    let gradientCount = 0, dimCount = 0, glowCount = 0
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
    const imageMark = (op: ImageOp, style: string): string => {
        const m = op.matrix
        const { image } = op, crop = image.crop
        if (crop && !image.asset) throw new ImageAssetError('Cropped image SVG needs a prepared image asset.')
        const textures = texturesOf(op, options.detail ?? scale)
        // The rasterizer moves a picture that it does not scale in whole pixels, and a pan would go in steps. So a texture always has a scale that is not 1.
        const picture = textures
            ? textures.map((layer) => `<image href="${escapeAttr(options.texture?.(layer.pixels) ?? pixelDataUri(layer.pixels))}" width="${image.width * (1 + 1e-6)}" height="${image.height}" preserveAspectRatio="none"${layer.alpha < 1 ? ` opacity="${exact(layer.alpha)}"` : ''}/>`).join('')
            : `<image href="${escapeAttr(image.pixels ? pixelDataUri(image.pixels) : image.src)}" width="${crop ? image.asset!.width : image.width}" height="${crop ? image.asset!.height : image.height}" preserveAspectRatio="none"/>`
        const content = crop
            ? `<svg width="${fmt(image.width)}" height="${fmt(image.height)}" viewBox="${[crop.x, crop.y, crop.width, crop.height].map(fmt).join(' ')}" preserveAspectRatio="none" overflow="hidden">${picture}</svg>`
            : picture
        let filter = ''
        if (op.dim !== undefined && op.dim < 1 && op.backdrop) {
            // Each color is `dim` of the pixel and the rest of the backdrop. The alpha row is as it is, so clear pixels stay clear.
            const id = `d${dimCount++}`, keep = exact(op.dim)
            const [r, g, b] = [0, 1, 2].map((i) => exact((1 - op.dim!) * op.backdrop![i]! / 255))
            defs.push(`<filter id="${id}" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${keep} 0 0 0 ${r} 0 ${keep} 0 0 ${g} 0 0 ${keep} 0 ${b} 0 0 0 1 0"/></filter>`)
            filter = ` filter="url(#${id})"`
        }
        // A thousandth of the scale of a wall is two pixels at its edge, which shows as steps in a slow zoom.
        return `<g transform="matrix(${m.map((value, i) => (textures && i < 4 ? exact(value) : fmt(value))).join(' ')})"${op.alpha < 1 ? ` opacity="${fmt(op.alpha)}"` : ''}${filter}${style}>${content}</g>`
    }
    const pathMark = (op: PathOp): string => {
        const { fill, stroke, glow } = visibleParts(op, frame)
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
            while (parts[i]!.blend === 'normal' && parts[end]?.blend === 'normal') end++
            const run = parts.slice(i, end)
            out += clipped(op.clips, run[0]!.blend, (style) => run.map((part) => part.mark(style)).join(''))
            i = end
        }
        return out
    }
    if (frame.background && !options.transparent) body.push(`<rect width="${w}" height="${h}" fill="${frame.background}"/>`)
    for (const op of frame.ops) {
        if (op.kind === 'path') body.push(pathMark(op))
        else if (reaches(imageOpBounds(op), 0, frame)) body.push(clipped(op.clips, op.blend ?? 'normal', (style) => imageMark(op, style)))
    }
    const defsBlock = defs.length ? `<defs>${defs.join('')}</defs>` : ''
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w * scale}" height="${h * scale}" viewBox="0 0 ${w} ${h}">${defsBlock}${body.join('')}</svg>`
}

/** Pixel-space bounds of a frame's ink, used by checks for off-canvas marks. */
export function frameInkBounds(frame: Frame): { x: number; y: number; width: number; height: number } | null {
    let result: { x: number; y: number; width: number; height: number } | null = null
    for (const op of frame.ops) {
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
