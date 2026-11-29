/** GPU pictures in a page: the one context of the page, and a second try when it was lost. */
import { PAINTERS } from './gpu-painters'
import { Gpu, GpuLostError, GpuPictureError, type GpuPainter, type GpuPicture, type GpuShot, type GpuSources } from './gpu-picture'

let gpu: Gpu | null = null

/** The context of this page. It throws a `GpuMissingError` in a page that has none. */
export function gpuOfPage(): Gpu {
    if (gpu?.lost) gpu = null
    return gpu ??= Gpu.open()
}

function painterOf(picture: GpuPicture): GpuPainter {
    const painter = PAINTERS[picture.painter]
    if (!painter) throw new GpuPictureError(`${picture.name}: this copy of Vizmatic has no painter ${JSON.stringify(picture.painter)}. Two copies of Vizmatic are in use. Build or install it again`)
    return painter as GpuPainter
}

/**
 * Draw a picture. Return the canvas that has it at its lower left, until the next picture or the end of this task.
 * `float`: in half floats where the browser has them, with no dither.
 */
export function paintGpuPicture(picture: GpuPicture, shot: GpuShot, sources: GpuSources, float: boolean): HTMLCanvasElement | OffscreenCanvas {
    const painter = painterOf(picture)
    for (let again = false; ; again = true) {
        const now = gpuOfPage()
        try {
            now.paint(picture, painter, shot, sources, float)
        } catch (error) {
            if (!now.lost) throw error
        }
        if (!now.lost) return now.canvas
        if (again) throw lost(picture)
    }
}

/** The bytes of a picture: red, green, blue and alpha, from the top. The alpha is not multiplied in. */
export async function readGpuPicture(picture: GpuPicture, shot: GpuShot, sources: GpuSources): Promise<Uint8Array<ArrayBuffer>> {
    const painter = painterOf(picture)
    for (let again = false; ; again = true) {
        const now = gpuOfPage()
        try {
            return await now.read(picture, painter, shot, sources)
        } catch (error) {
            if (!(error instanceof GpuLostError) && !now.lost) throw error
            if (again) throw lost(picture)
        }
    }
}

const lost = (picture: GpuPicture) => new GpuPictureError(`${picture.name}: the GPU stopped while it drew this picture, two times. The picture takes too long or needs too much memory. Give it fewer samples or fewer steps of its loops, or draw it at a smaller width`)
