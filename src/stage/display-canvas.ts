import { pathBounds, type Path, type Ring } from './geometry'
import { css, isGradient, sampleStops, type Gradient, type Paint, type Rgba } from './color'
import type { BlendMode, StageImage } from './node'
import { browserImageSource, ImageAssetError } from './image'
import { beginPainting, lightCanvas, lightPixels } from './light-picture'
import { frameDone, pixelCanvas, type PixelImage } from './pixels'
import { GpuLostError, GpuMissingError, type GpuLayer, type GpuQuality } from './gpu-picture'
import { gpuOfPage, paintGpuPicture } from './gpu-paint'
import { placeOf } from './gpu-place'
import { BLUR_REACH, glowBounds, glowOf, glowProfile, marksBounds, texturesOf, type DrawOp, type Frame, type ImageOp, type LayerOp, type PathOp } from './display'

// ── Canvas backend ──────────────────────────────────────────────────────────

export type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

const path2dCache = new WeakMap<Path & object, Path2D>()
const gradientCache = new WeakMap<Canvas2D, WeakMap<Gradient, CanvasGradient>>()
const EMPTY_DASH: number[] = []

function ringsToPath2D(path: Path): Path2D {
    let cached = path2dCache.get(path as Path & object)
    if (cached) return cached
    cached = new Path2D()
    for (const r of path as readonly Ring[]) {
        const p = r.p
        if (p.length < 2) continue
        cached.moveTo(p[0]!, p[1]!)
        if (r.straight) for (let o = 2; o + 5 < p.length; o += 6) cached.lineTo(p[o + 4]!, p[o + 5]!)
        else for (let o = 2; o + 5 < p.length; o += 6) cached.bezierCurveTo(p[o]!, p[o + 1]!, p[o + 2]!, p[o + 3]!, p[o + 4]!, p[o + 5]!)
        if (r.closed) cached.closePath()
    }
    path2dCache.set(path as Path & object, cached)
    return cached
}

/** A GPU takes far longer for one path of thousands of shapes than for many paths of a few. */
const PART = 48
const partsCache = new WeakMap<Path & object, readonly Path2D[]>()

function partsOf(op: PathOp, path: Path, paint: Paint, alpha: number): readonly Path2D[] | null {
    // Two parts that overlap add up, and two shapes of one path do not. So each part hides all that is under it.
    if (!op.parts || path.length <= PART * 2 || alpha < 1 || op.blend !== 'normal' || (isGradient(paint) ? paint.stops.some(([, color]) => color[3] < 1) : (paint as Rgba)[3] < 1)) return null
    let made = partsCache.get(path as Path & object)
    if (!made) {
        made = Array.from({ length: Math.ceil(path.length / PART) }, (_, i) => ringsToPath2D(path.slice(i * PART, (i + 1) * PART)))
        partsCache.set(path as Path & object, made)
    }
    return made
}

/** The largest alpha of a paint. */
const alphaOf = (paint: Paint): number => (isGradient(paint) ? Math.max(...paint.stops.map(([, color]) => color[3])) : (paint as Rgba)[3]) || 1

/** A paint with each alpha divided by `alpha`. */
function canvasPaint(ctx: Canvas2D, paint: Paint, alpha: number): string | CanvasGradient {
    if (!isGradient(paint)) return css(paint as Rgba, 1 / alpha)
    let perCtx = gradientCache.get(ctx)
    const cached = perCtx?.get(paint)
    if (cached) return cached
    const gradient = paint.type === 'linear'
        ? ctx.createLinearGradient(paint.from[0], paint.from[1], paint.to[0], paint.to[1])
        : paint.type === 'radial'
            ? ctx.createRadialGradient(paint.center[0], paint.center[1], 0, paint.center[0], paint.center[1], paint.radius)
            : null
    if (!gradient) return css(sampleStops(paint.stops, 0.5), 1 / alpha)
    for (const [at, color] of paint.stops) gradient.addColorStop(at, css(color, 1 / alpha))
    if (!perCtx) {
        perCtx = new WeakMap()
        gradientCache.set(ctx, perCtx)
    }
    perCtx.set(paint, gradient)
    return gradient
}

const BLEND: Record<BlendMode, GlobalCompositeOperation> = {
    normal: 'source-over', screen: 'screen', multiply: 'multiply', overlay: 'overlay',
}

export interface ImageLookup {
    (image: StageImage): CanvasImageSource | null
}

/** The last dim copy of each picture. A light is still for most frames, so the next frame asks for the same copy. */
const dimCopies = new WeakMap<object, { key: string; copy: CanvasImageSource }>()

/**
 * A copy of a picture, or of its crop, with each pixel mixed toward the backdrop. It paints the backdrop
 * over the picture and keeps the alpha of the picture, which is what the color matrix of the SVG does.
 */
function dimCopy(source: CanvasImageSource, image: StageImage, dim: number, backdrop: Rgba, texture: PixelImage | null): CanvasImageSource {
    const crop = image.crop
    const width = Math.max(1, Math.ceil(texture?.width ?? crop?.width ?? image.asset?.width ?? image.width)), height = Math.max(1, Math.ceil(texture?.height ?? crop?.height ?? image.asset?.height ?? image.height))
    const key = [dim, backdrop[0], backdrop[1], backdrop[2], crop?.x, crop?.y, width, height].join(' ')
    const kept = dimCopies.get(source)
    if (kept?.key === key) return kept.copy
    const copy = typeof OffscreenCanvas === 'undefined' ? Object.assign(document.createElement('canvas'), { width, height }) : new OffscreenCanvas(width, height)
    const pen = copy.getContext('2d') as Canvas2D
    if (crop) pen.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height)
    else pen.drawImage(source, 0, 0, width, height)
    pen.globalCompositeOperation = 'source-atop'
    pen.globalAlpha = 1 - dim
    pen.fillStyle = css([backdrop[0], backdrop[1], backdrop[2], 1])
    pen.fillRect(0, 0, width, height)
    dimCopies.set(source, { key, copy })
    return copy
}

/** Paint a frame to a 2D context at a device scale. Same result as the SVG backend. `quality` is the work that a GPU picture may be, and `dither` is the noise of its colors. */
export function paintFrame(ctx: Canvas2D, frame: Frame, scale = 1, images?: ImageLookup, quality: GpuQuality = 'draft', dither = true): void {
    beginPainting()
    // Isolate retained paint state so earlier gradients cannot alter later glows.
    ctx.save()
    try {
        paintFrameContents(ctx, frame, scale, images, quality, dither)
    } finally {
        ctx.restore()
    }
}

function paintFrameContents(ctx: Canvas2D, frame: Frame, scale: number, images: ImageLookup | undefined, quality: GpuQuality, dither: boolean): void {
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.clearRect(0, 0, ctx.canvas?.width ?? frame.width * scale, ctx.canvas?.height ?? frame.height * scale)
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    if (frame.background) {
        ctx.fillStyle = frame.background
        ctx.fillRect(0, 0, frame.width, frame.height)
    }
    const textures = { painted: false }
    paintMarks(ctx, frame.ops, { frame, scale, images, left: 0, top: 0, room: 0, depth: 0, format: formatOf(ctx), textures, quality, dither })
    if (textures.painted) frameDone()
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
}

/** Does the stroke of a mark follow its whole path? A frame that came from Node has two copies of one path, with the same coordinates. */
const wholeStroke = (op: PathOp) => op.strokePath === op.path || (op.strokePath.length === op.path.length && op.strokePath.every((ring, i) => ring.p === op.path[i]!.p))

/** Where the marks of a list go: the frame itself, or the picture of a layer. */
interface Sheet {
    readonly frame: Frame
    readonly scale: number
    readonly images: ImageLookup | undefined
    /** The place of the frame on the canvas, in device pixels. */
    readonly left: number
    readonly top: number
    /** How far outside the frame a mark still counts, because a blur brings it in. In frame pixels. */
    readonly room: number
    /** How many layers hold this sheet. */
    readonly depth: number
    /** The pixel format of the canvas of the frame. A layer of a frame in half floats is in half floats too. */
    readonly format: CanvasRenderingContext2DSettings
    /** Say here that the frame shows a texture, in a layer or not. */
    readonly textures: { painted: boolean }
    readonly quality: GpuQuality
    readonly dither: boolean
}

const inHalfFloats = (sheet: Sheet): boolean => (sheet.format as { colorType?: string }).colorType === 'float16'

function paintMarks(ctx: Canvas2D, ops: readonly DrawOp[], sheet: Sheet): void {
    const { frame, scale, images, left, top, room } = sheet
    // A canvas keeps 8 bits of the alpha of a color, and all bits of `globalAlpha`. In half floats, the alpha of a paint goes there.
    const fine = inHalfFloats(sheet)
    // Adjacent marks from a clipped group share its paths, even when their clip arrays differ.
    let activeClips: readonly Path[] | undefined
    let hasDash = false
    let lastDashOffset = 0
    let lastBlend: GlobalCompositeOperation | null = 'source-over'
    let lastStrokePaint: Paint | null = null
    let lastStrokeStyle: string | CanvasGradient | null = null
    let lastFillPaint: Paint | null = null
    let lastFillStyle: string | CanvasGradient | null = null
    let lastLineWidth = -1
    let lastCap = ''
    let lastJoin = ''
    // After a restore, the context has the state that it had at the save, which this function does not know.
    const resetStyleCache = () => {
        hasDash = true
        lastDashOffset = Number.NaN
        lastBlend = null
        lastStrokePaint = null
        lastStrokeStyle = null
        lastFillPaint = null
        lastFillStyle = null
        lastLineWidth = -1
        lastCap = ''
        lastJoin = ''
    }
    try {
        for (const op of ops) {
            const clips = op.clips?.length ? op.clips : undefined
            if (clips !== activeClips && (clips?.length !== activeClips?.length || clips?.some((clip, i) => clip !== activeClips?.[i]))) {
                if (activeClips) {
                    ctx.restore()
                    resetStyleCache()
                }
                activeClips = clips
                if (clips) {
                    ctx.save()
                    for (const clip of clips) ctx.clip(ringsToPath2D(clip))
                }
            }
            if (op.kind === 'layer') {
                paintLayer(ctx, op, sheet)
                continue
            }
            if (op.kind === 'image' && op.image.gpu && paintGpu(ctx, op, sheet)) continue
            if (op.kind === 'image' && op.image.light) {
                paintLight(ctx, op, sheet)
                continue
            }
            if (op.kind === 'image') {
                const textures = texturesOf(op, scale), dimmed = op.dim !== undefined && op.dim < 1
                // A texture does not change, so all that show it share one canvas. One that is for one frame writes to the canvas of its node.
                const source = textures ? pixelCanvas(textures[0]!.pixels, textures[0]!.pixels.brief && !dimmed ? op.node : undefined) : op.image.pixels ? pixelCanvas(op.image.pixels, dimmed ? undefined : op.node) : images?.(op.image) ?? browserImageSource(op.image.asset)
                if (!source) throw new ImageAssetError('Image pixels are unavailable. Await image preparation and provide an ImageLookup outside the browser.')
                const m = op.matrix
                ctx.save()
                ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5])
                ctx.globalAlpha = textures ? textures[0]!.alpha : op.alpha
                ctx.globalCompositeOperation = BLEND[op.blend ?? 'normal']
                if (textures) ctx.imageSmoothingQuality = 'high'
                const crop = op.image.crop
                if (dimmed && op.backdrop) ctx.drawImage(dimCopy(source, op.image, op.dim!, op.backdrop, textures?.[0]!.pixels ?? null), 0, 0, op.image.width, op.image.height)
                else if (crop) ctx.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, op.image.width, op.image.height)
                else ctx.drawImage(source, 0, 0, op.image.width, op.image.height)
                // The next size of a texture, over the first one.
                if (textures?.[1]) {
                    const second = pixelCanvas(textures[1].pixels)
                    ctx.globalAlpha = textures[1].alpha
                    ctx.drawImage(dimmed && op.backdrop ? dimCopy(second, op.image, op.dim!, op.backdrop, textures[1].pixels) : second, 0, 0, op.image.width, op.image.height)
                }
                if (textures) sheet.textures.painted = true
                ctx.restore()
                continue
            }
            const blend = BLEND[op.blend]
            if (blend !== lastBlend) {
                ctx.globalCompositeOperation = blend
                lastBlend = blend
            }
            if (op.glow > 0) {
                const color = glowOf(op)
                const path = op.strokePath.length ? op.strokePath : op.path
                const profile = glowProfile(op)
                const rawBounds = pathBounds(path)
                const bounds = rawBounds ? glowBounds(path, profile.width, profile.sigma, frame, room) : null
                if (color && rawBounds && bounds) {
                    const base = Math.max(op.fillAlpha, op.strokeAlpha) * color[3] * (frame.dark ? 1 : 0.22)
                    ctx.save()
                    // Bound the filter's intermediate surface, especially on CPU-backed canvases.
                    ctx.beginPath()
                    ctx.rect(bounds.x, bounds.y, bounds.width, bounds.height)
                    ctx.clip()
                    ctx.globalCompositeOperation = frame.dark ? 'screen' : 'source-over'
                    ctx.globalAlpha = profile.alpha * base
                    ctx.strokeStyle = css([color[0], color[1], color[2], 1])
                    ctx.lineCap = 'round'
                    ctx.lineJoin = 'round'
                    ctx.lineWidth = profile.width
                    ctx.setLineDash(EMPTY_DASH)
                    // shadowBlur uses sigma = blur / 2 in device pixels, unaffected by setTransform.
                    // Drawing only the shadow is faster than ctx.filter on CPU canvases and also works without filter support.
                    const offset = (frame.width + room - rawBounds.x + profile.width / 2 + 4 * profile.sigma) * scale
                    ctx.setTransform(scale, 0, 0, scale, left + offset, top)
                    ctx.shadowColor = ctx.strokeStyle
                    ctx.shadowBlur = 2 * profile.sigma * scale
                    ctx.shadowOffsetX = -offset
                    ctx.shadowOffsetY = 0
                    ctx.stroke(ringsToPath2D(path))
                    ctx.restore()
                }
            }
            if (op.blend !== 'normal' && op.fill && op.fillAlpha > 0 && op.stroke && op.strokeAlpha > 0 && wholeStroke(op)) {
                // A fill and its stroke are one mark, so they blend with what is behind them one time, as in the SVG.
                paintLayer(ctx, { kind: 'layer', ops: [{ ...op, blend: 'normal', glow: 0 }], alpha: 1, blend: op.blend, blur: 0, matte: null }, sheet)
                continue
            }
            if (op.fill && op.fillAlpha > 0) {
                const alpha = fine ? alphaOf(op.fill) : 1
                ctx.globalAlpha = op.fillAlpha * alpha
                if (op.fill !== lastFillPaint) {
                    lastFillPaint = op.fill
                    lastFillStyle = canvasPaint(ctx, op.fill, alpha)
                    ctx.fillStyle = lastFillStyle
                }
                const parts = partsOf(op, op.path, op.fill, op.fillAlpha)
                if (parts) for (const part of parts) ctx.fill(part)
                else ctx.fill(ringsToPath2D(op.path))
            }
            if (op.stroke && op.strokeAlpha > 0 && op.strokePath.length) {
                const alpha = fine ? alphaOf(op.stroke) : 1
                ctx.globalAlpha = op.strokeAlpha * alpha
                if (op.stroke !== lastStrokePaint) {
                    lastStrokePaint = op.stroke
                    lastStrokeStyle = canvasPaint(ctx, op.stroke, alpha)
                    ctx.strokeStyle = lastStrokeStyle
                }
                if (op.strokeWidth !== lastLineWidth) {
                    ctx.lineWidth = op.strokeWidth
                    lastLineWidth = op.strokeWidth
                }
                if (op.cap !== lastCap) {
                    ctx.lineCap = op.cap
                    lastCap = op.cap
                }
                if (op.join !== lastJoin) {
                    ctx.lineJoin = op.join
                    lastJoin = op.join
                }
                if (op.dash && op.dash.length > 0) {
                    ctx.setLineDash([...op.dash])
                    hasDash = true
                } else if (hasDash) {
                    ctx.setLineDash(EMPTY_DASH)
                    hasDash = false
                }
                if (op.dashOffset !== lastDashOffset) {
                    ctx.lineDashOffset = op.dashOffset
                    lastDashOffset = op.dashOffset
                }
                const parts = partsOf(op, op.strokePath, op.stroke, op.strokeAlpha)
                if (parts) for (const part of parts) ctx.stroke(part)
                else ctx.stroke(ringsToPath2D(op.strokePath))
            }
        }
    } finally {
        if (activeClips) ctx.restore()
    }
}

/** A light is a picture of its own: in half floats on such a canvas, and else with the grain of the bytes of this canvas. */
function paintLight(ctx: Canvas2D, op: ImageOp, sheet: Sheet): void {
    const { image, matrix: m } = op, light = image.light!, { scale } = sheet
    const soft = inHalfFloats(sheet) ? lightCanvas(light) : null
    const pixels = soft ? null : lightPixels(light, image.width * Math.hypot(m[0], m[1]) * scale, image.height * Math.hypot(m[2], m[3]) * scale, scale, op.alpha)
    if (soft && light.grain) return
    let source = soft ?? pixelCanvas(pixels!)
    let alpha = op.alpha
    if (op.dim !== undefined && op.dim < 1 && op.backdrop) {
        // A dim light is a light with less of it. A sky goes toward the backdrop, as a picture does.
        if (light.sky) source = dimCopy(source, image, op.dim, op.backdrop, null)
        else alpha *= op.dim
    }
    ctx.save()
    ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5])
    ctx.globalAlpha = alpha
    ctx.globalCompositeOperation = BLEND[op.blend ?? 'normal']
    // The grain is for the pixels of this canvas, so a wide picture is not smoothed.
    ctx.imageSmoothingEnabled = !pixels?.coarse
    if (soft && light.sky && source === soft) {
        // Between the middles of the first and the last row, so that no row fades at an edge of the frame.
        ctx.drawImage(source, 0.5, 0.5, 1, light.height - 1, 0, 0, image.width, image.height)
    } else {
        if (soft && light.fine) ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(source, 0, 0, image.width, image.height)
    }
    ctx.restore()
}

/** Draw a GPU picture. False when this page has no GPU and the image has pixels of its own. */
function paintGpu(ctx: Canvas2D, op: ImageOp, sheet: Sheet): boolean {
    const picture = op.image.gpu!, place = placeOf(op, picture, sheet.frame, sheet.scale, sheet.room, sheet.quality, sheet.dither)
    if (!place) return true
    const { shot } = place
    let drawn: HTMLCanvasElement | OffscreenCanvas
    try {
        // With no GPU, the pixels of the image are right and much faster.
        if (op.image.pixels && gpuOfPage().software) return false
        drawn = paintGpuPicture(picture, shot, { layer: (layer) => gpuLayer(layer, sheet.images, sheet.quality, sheet.depth + 1) }, inHalfFloats(sheet))
    } catch (error) {
        // A page that plays shows the rest of the frame, and paints it again when the GPU is back.
        if (error instanceof GpuLostError && sheet.quality !== 'film') return true
        if (!(error instanceof GpuMissingError)) throw error
        if (op.image.pixels) return false
        // An export stops. A page shows the rest of the film, and says what is missing.
        if (sheet.quality === 'film') throw error
        paintMissing(ctx, op, sheet, error.message)
        return true
    }
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = op.alpha
    ctx.globalCompositeOperation = BLEND[op.blend ?? 'normal']
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(drawn, 0, drawn.height - shot.height, shot.width, shot.height, place.x + sheet.left, place.y + sheet.top, shot.width, shot.height)
    ctx.restore()
    return true
}

const missing = new Set<string>()
/** A dark box with a message, in place of a GPU picture in a page that cannot draw one. */
function paintMissing(ctx: Canvas2D, op: ImageOp, sheet: Sheet, why: string): void {
    const { image: { width, height, gpu }, matrix: m } = op
    if (!missing.has(why)) console.warn(`${gpu!.name}: ${why} The picture is not shown.`)
    missing.add(why)
    ctx.save()
    ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5])
    ctx.globalAlpha = op.alpha
    ctx.fillStyle = sheet.frame.dark ? '#15171d' : '#efe9db'
    ctx.fillRect(0, 0, width, height)
    ctx.fillStyle = sheet.frame.dark ? '#a5a7ad' : '#5e5a50'
    ctx.textAlign = 'center'
    ctx.font = `${Math.max(12, Math.min(34, width / 34))}px sans-serif`
    ctx.fillText('This picture needs a browser with WebGL 2 and float targets', width / 2, height / 2)
    ctx.restore()
}

/** A drawing that a GPU picture has as a texture. `depth` is how many layers are being painted. */
export function gpuLayer(layer: GpuLayer, images?: ImageLookup, quality: GpuQuality = 'draft', depth = 1): HTMLCanvasElement {
    const { box, width, height } = layer, scale = width / box.width
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const pen = canvas.getContext('2d')!
    pen.setTransform(scale, 0, 0, scale, -box.x * scale, -box.y * scale)
    // The marks are around the box of the drawing, which can be anywhere.
    const frame: Frame = { width: box.x + box.width, height: box.y + box.height, background: null, bloom: 0, dark: layer.dark, ops: layer.ops }
    paintMarks(pen, layer.ops, { frame, scale, images, left: -box.x * scale, top: -box.y * scale, room: Math.max(0, -box.x, -box.y), depth, format: {}, textures: { painted: false }, quality, dither: true })
    return canvas
}

// ── Layers ──────────────────────────────────────────────────────────────────

interface Picture { canvas: HTMLCanvasElement | OffscreenCanvas; ctx: Canvas2D }
/** Canvases for the pictures of layers. They only grow, and the layers at one depth use the same ones in turn. */
const pictures = new Map<string, Picture>()

function formatOf(ctx: Canvas2D): CanvasRenderingContext2DSettings {
    const { colorType, colorSpace } = ('getContextAttributes' in ctx ? ctx.getContextAttributes() : {}) as { colorType?: string; colorSpace?: PredefinedColorSpace }
    return { ...(colorType ? { colorType } : {}), ...(colorSpace ? { colorSpace } : {}) } as CanvasRenderingContext2DSettings
}

function picture(format: CanvasRenderingContext2DSettings, name: string, width: number, height: number): Picture {
    const key = `${name} ${JSON.stringify(format)}`
    let kept = pictures.get(key)
    if (!kept) {
        const canvas = typeof OffscreenCanvas === 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(1, 1)
        const ctx = canvas.getContext('2d', format) as Canvas2D | null
        if (!ctx) throw new Error('A layer needs a canvas, and this browser gave none.')
        pictures.set(key, kept = { canvas, ctx })
    }
    // A new size clears a canvas and its state.
    if (kept.canvas.width < width) kept.canvas.width = width
    if (kept.canvas.height < height) kept.canvas.height = height
    kept.ctx.setTransform(1, 0, 0, 1, 0, 0)
    kept.ctx.globalAlpha = 1
    kept.ctx.globalCompositeOperation = 'source-over'
    kept.ctx.clearRect(0, 0, width, height)
    return kept
}

/** Draw a picture with a blur whose standard deviation is in device pixels. */
function drawSoft(to: Canvas2D, from: Picture, width: number, height: number, x: number, y: number, sigma: number, sheet: Sheet): void {
    if (sigma <= 0) to.drawImage(from.canvas, 0, 0, width, height, x, y, width, height)
    else if ('filter' in to) {
        // Without the clip, a canvas on the CPU filters all of its pixels.
        to.save()
        to.beginPath()
        to.rect(x, y, width, height)
        to.clip()
        to.filter = `blur(${sigma}px)`
        to.drawImage(from.canvas, 0, 0, width, height, x, y, width, height)
        to.restore()
    } else {
        // A browser with no canvas filter: a weighted sum of moved copies, along each axis in turn.
        const target = to as Canvas2D
        const taps = Math.min(24, Math.max(4, Math.ceil(sigma * 1.5))), step = BLUR_REACH * sigma / taps
        const weights = Array.from({ length: 2 * taps + 1 }, (_, i) => Math.exp(-0.5 * ((i - taps) * step / sigma) ** 2))
        const total = weights.reduce((sum, weight) => sum + weight, 0)
        let source = from
        for (const [axis, dx, dy] of [['x', step, 0], ['y', 0, step]] as const) {
            const next = picture(sheet.format, `soft-${axis} ${sheet.depth}`, width, height)
            next.ctx.globalCompositeOperation = 'lighter'
            weights.forEach((weight, i) => {
                next.ctx.globalAlpha = weight / total
                next.ctx.drawImage(source.canvas, 0, 0, width, height, (i - taps) * dx, (i - taps) * dy, width, height)
            })
            source = next
        }
        target.drawImage(source.canvas, 0, 0, width, height, x, y, width, height)
    }
}

/** Paint the marks of a layer on a canvas of their own, blur it, cut it with its matte, and draw it as one picture. */
function paintLayer(ctx: Canvas2D, op: LayerOp, sheet: Sheet): void {
    const { frame, scale } = sheet
    const tail = BLUR_REACH * op.blur, room = sheet.room + tail
    const ink = op.under !== undefined && frame.background ? { x: 0, y: 0, width: frame.width, height: frame.height } : marksBounds(op.ops)
    if (!ink) return
    // The part of the frame that the picture reaches, in whole device pixels.
    const x0 = Math.floor(Math.max(ink.x - tail, -room) * scale), y0 = Math.floor(Math.max(ink.y - tail, -room) * scale)
    const width = Math.ceil(Math.min(ink.x + ink.width + tail, frame.width + room) * scale) - x0
    const height = Math.ceil(Math.min(ink.y + ink.height + tail, frame.height + room) * scale) - y0
    if (width <= 0 || height <= 0) return
    const depth = sheet.depth + 1
    const paintOn = (name: string, ops: readonly DrawOp[]): Picture => {
        const made = picture(sheet.format, `${name} ${depth}`, width, height)
        made.ctx.save()
        try {
            made.ctx.setTransform(scale, 0, 0, scale, -x0, -y0)
            if (name === 'layer' && op.under !== undefined && frame.background) {
                made.ctx.fillStyle = frame.background
                made.ctx.fillRect(0, 0, frame.width, frame.height)
            }
            paintMarks(made.ctx, ops, { ...sheet, left: -x0, top: -y0, room, depth })
        } finally {
            made.ctx.restore()
        }
        return made
    }
    let shown = paintOn('layer', op.ops), sigma = op.blur * scale
    if (op.matte) {
        if (sigma > 0) {
            const soft = picture(sheet.format, `blurred ${depth}`, width, height)
            drawSoft(soft.ctx, shown, width, height, 0, 0, sigma, { ...sheet, depth })
            shown = soft
            sigma = 0
        }
        const cut = paintOn('matte', op.matte.ops)
        shown.ctx.setTransform(1, 0, 0, 1, 0, 0)
        shown.ctx.save()
        shown.ctx.beginPath()
        shown.ctx.rect(0, 0, width, height)
        shown.ctx.clip()
        shown.ctx.globalAlpha = 1
        shown.ctx.globalCompositeOperation = op.matte.invert ? 'destination-out' : 'destination-in'
        shown.ctx.drawImage(cut.canvas, 0, 0, width, height, 0, 0, width, height)
        shown.ctx.restore()
    }
    ctx.save()
    try {
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.globalAlpha = op.alpha
        ctx.globalCompositeOperation = BLEND[op.blend]
        drawSoft(ctx, shown, width, height, x0 + sheet.left, y0 + sheet.top, sigma, { ...sheet, depth })
    } finally {
        ctx.restore()
    }
}
