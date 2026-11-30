/** What each export needs to draw one frame of a film. */
import { parseColor } from './color'
import type { Frame } from './display'
import type { GpuQuality } from './gpu-picture'
import { isSuspend, type CompiledFilm } from './stage'

export type Part = Parameters<CompiledFilm['frame']>[1]

/** A frame, after the assets that it asks for are there. */
export function frameAt(film: CompiledFilm, time: number, part: Part = null): Frame | Promise<Frame> {
    try {
        return film.frame(time, part)
    } catch (error) {
        if (!isSuspend(error)) throw error
        return error.promise.then(() => frameAt(film, time, part))
    }
}

/** Which one of the frames of a shutter it is. A picture that blurs motion itself takes its part. */
export const partOf = (index: number, of: number, span: number): Part => (of > 1 ? { index, of, open: span / of } : null)

/** The work that a GPU picture may be at a quality. */
export const gpuQuality = (quality: string | undefined): GpuQuality => (quality === 'draft' ? 'draft' : 'film')

export function backgroundBytes(color: string | null): readonly [number, number, number] {
    if (!color) return [0, 0, 0]
    const rgba = parseColor(color)
    return [rgba[0], rgba[1], rgba[2]]
}
