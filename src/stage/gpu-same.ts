/** Compare two frames, so that the GPU page does not paint a frame again that is equal to the one before it. */
import type { DrawOp, Frame } from './display'
import type { Path } from './geometry'

function samePaint(a: unknown, b: unknown): boolean {
    if (a === b) return true
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
    if (Array.isArray(a) || Array.isArray(b)) {
        if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
        for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
        return true
    }
    const ga = a as {
        type?: string
        from?: readonly number[]
        to?: readonly number[]
        center?: readonly number[]
        radius?: number
        stops?: readonly (readonly [number, readonly number[]])[]
    }
    const gb = b as typeof ga
    if (ga.type !== gb.type || !ga.stops || !gb.stops || ga.stops.length !== gb.stops.length) return false
    if (Boolean(ga.from) !== Boolean(gb.from) || Boolean(ga.to) !== Boolean(gb.to)) return false
    if (ga.from && gb.from && (ga.from[0] !== gb.from[0] || ga.from[1] !== gb.from[1])) return false
    if (ga.to && gb.to && (ga.to[0] !== gb.to[0] || ga.to[1] !== gb.to[1])) return false
    if (Boolean(ga.center) !== Boolean(gb.center) || ga.radius !== gb.radius) return false
    if (ga.center && gb.center && (ga.center[0] !== gb.center[0] || ga.center[1] !== gb.center[1])) return false
    for (let i = 0; i < ga.stops.length; i++) {
        const sa = ga.stops[i]!, sb = gb.stops[i]!
        if (sa[0] !== sb[0] || !samePaint(sa[1], sb[1])) return false
    }
    return true
}

function samePath(a: Path, b: Path): boolean {
    if (a === b) return true
    if (a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) {
        const ra = a[i]!, rb = b[i]!
        if (ra.closed !== rb.closed || Boolean(ra.straight) !== Boolean(rb.straight) || ra.p.length !== rb.p.length) return false
        for (let j = 0; j < ra.p.length; j++) if (ra.p[j] !== rb.p[j]) return false
    }
    return true
}

function sameCrop(
    a?: { x: number; y: number; width: number; height: number },
    b?: { x: number; y: number; width: number; height: number },
): boolean {
    if (a === b) return true
    if (!a || !b) return false
    return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

function sameClips(a?: readonly Path[], b?: readonly Path[]): boolean {
    if (a === b) return true
    if (!a || !b || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (!samePath(a[i]!, b[i]!)) return false
    return true
}

export function sameFrame(a: Frame, b: Frame): boolean {
    if (a === b) return true
    return a.width === b.width && a.height === b.height && a.background === b.background
        && a.bloom === b.bloom && a.dark === b.dark && sameMarks(a.ops, b.ops)
}

/** Do two lists of marks show the same? */
export const sameOps = (a: readonly DrawOp[], b: readonly DrawOp[]): boolean => sameMarks(a, b)

function sameMarks(a: readonly DrawOp[], b: readonly DrawOp[]): boolean {
    if (a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) {
        const oa = a[i]!, ob = b[i]!
        if (oa.kind !== ob.kind) return false
        if (oa.kind === 'layer' && ob.kind === 'layer') {
            if (oa.alpha !== ob.alpha || oa.blend !== ob.blend || oa.blur !== ob.blur || oa.under !== ob.under || !sameClips(oa.clips, ob.clips) || oa.matte?.invert !== ob.matte?.invert
                || !sameMarks(oa.ops, ob.ops) || !sameMarks(oa.matte?.ops ?? [], ob.matte?.ops ?? [])) return false
        } else if (oa.kind === 'image' && ob.kind === 'image') {
            // A texture does not change, and a light and its samples do not. Any other picture from pixels can change in place.
            // The key of a GPU picture says what it shows.
            if (oa.image.gpu || ob.image.gpu) {
                if (oa.image.gpu?.key !== ob.image.gpu?.key) return false
            } else if (oa.image.light !== ob.image.light || oa.image.pixels !== ob.image.pixels || (oa.image.pixels && !oa.image.pixels.half)) return false
            if (oa.alpha !== ob.alpha || oa.blend !== ob.blend || oa.dim !== ob.dim
                || !samePaint(oa.backdrop, ob.backdrop) || !sameClips(oa.clips, ob.clips)
                || !sameCrop(oa.image.crop, ob.image.crop)
                || oa.image.src !== ob.image.src || oa.image.width !== ob.image.width || oa.image.height !== ob.image.height) return false
            for (let m = 0; m < 6; m++) if (oa.matrix[m] !== ob.matrix[m]) return false
        } else if (oa.kind === 'path' && ob.kind === 'path') {
            if (oa.fillAlpha !== ob.fillAlpha || oa.strokeAlpha !== ob.strokeAlpha
                || oa.strokeWidth !== ob.strokeWidth || oa.cap !== ob.cap || oa.join !== ob.join
                || oa.dashOffset !== ob.dashOffset || oa.glow !== ob.glow || oa.blend !== ob.blend
                || !sameClips(oa.clips, ob.clips) || !samePaint(oa.fill, ob.fill)
                || !samePaint(oa.stroke, ob.stroke) || !samePaint(oa.glowColor, ob.glowColor)) return false
            if ((oa.dash?.length ?? 0) !== (ob.dash?.length ?? 0)) return false
            if (oa.dash && ob.dash) {
                for (let d = 0; d < oa.dash.length; d++) if (oa.dash[d] !== ob.dash[d]) return false
            }
            if (!samePath(oa.path, ob.path) || !samePath(oa.strokePath, ob.strokePath)) return false
        }
    }
    return true
}
