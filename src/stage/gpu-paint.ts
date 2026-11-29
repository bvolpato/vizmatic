/** GPU pictures in a page: the one context of the page, and more tries when the GPU stopped. */
import { PAINTERS } from './gpu-painters'
import { Gpu, GpuLostError, GpuMissingError, GpuPictureError, type GpuPainter, type GpuPicture, type GpuShot, type GpuSources } from './gpu-picture'

let gpu: Gpu | null = null
/** This page had a context. One that it does not get now comes back when the GPU starts again. */
let had = false
/** Each time the GPU stopped, the next draws are smaller. */
let care = 1
/** The picture on a canvas that failed since the last time that somebody asked. */
let failed: string | null = null

/** The context of this page. It throws a `GpuMissingError` in a page that has none, and a `GpuLostError` while the GPU starts again. */
export function gpuOfPage(): Gpu {
    if (gpu && (gpu.lost || gpu.broken)) {
        // Nobody can say any more that they were painted.
        if (gpu.asks) failed ??= ''
        gpu.close()
        gpu = null
        care = Math.min(4, care * 2)
    }
    if (gpu) return gpu
    try {
        gpu = Gpu.open(care)
    } catch (error) {
        if (had && error instanceof GpuMissingError) throw new GpuLostError('')
        throw error
    }
    had = true
    return gpu
}

/** Forget all that is kept on the GPU. */
export function forgetGpu(): void {
    gpu?.close()
    gpu = null
}

function painterOf(picture: GpuPicture): GpuPainter {
    const painter = PAINTERS[picture.painter]
    if (!painter) throw new GpuPictureError(`${picture.name}: this copy of Vizmatic has no painter ${JSON.stringify(picture.painter)}. Two copies of Vizmatic are in use. Build or install it again`)
    return painter as GpuPainter
}

/**
 * Draw a picture. Return the canvas that has it at its lower left, until the next picture or the end of this task.
 * `float`: in half floats where the browser has them, with no dither. Ask `gpuPainted` later if the GPU did it.
 */
export function paintGpuPicture(picture: GpuPicture, shot: GpuShot, sources: GpuSources, float: boolean): HTMLCanvasElement | OffscreenCanvas {
    const painter = painterOf(picture)
    try {
        const now = gpuOfPage()
        try {
            now.paint(picture, painter, shot, sources, float)
        } catch (error) {
            if (!now.lost) throw error
        }
        if (now.lost) throw new GpuLostError(picture.name)
        return now.canvas
    } catch (error) {
        if (error instanceof GpuLostError) failed = picture.name
        throw error
    }
}

/** Wait until the GPU is done with the pictures on canvases. A `GpuLostError` says that they are to be painted again. */
export async function gpuPainted(): Promise<void> {
    const before = failed
    failed = null
    await gpu?.painting()
    if (before !== null) throw new GpuLostError(before)
}

/** The bytes of a picture: red, green, blue and alpha, from the top. The alpha is not multiplied in. */
export async function readGpuPicture(picture: GpuPicture, shot: GpuShot, sources: GpuSources): Promise<Uint8Array<ArrayBuffer>> {
    const painter = painterOf(picture)
    return withRetries(async () => {
        const now = gpuOfPage(), before = failed
        try {
            failed = null
            const bytes = now.read(picture, painter, shot, sources), inside = failed
            failed = before
            // A draft goes on without a picture in a drawing that the GPU did not draw.
            if (inside !== null) {
                bytes.catch(() => {})
                throw new GpuLostError(inside)
            }
            return await bytes
        } catch (error) {
            // A page knows some time later that its context is lost, and calls can fail before that.
            if (!(error instanceof GpuPictureError)) await pause(100)
            throw now.lost ? new GpuLostError(picture.name) : error
        }
    })
}

/** The pauses before the next try, in ms. A GPU that hangs takes some seconds to start again. */
const PAUSES = [300, 1500]
/** How often a picture is drawn again to know if a draw with no samples is right. Each time, more of them are known. */
const AGAIN = 6
/** How long a page may be without a context after it had one. */
const BACK_MS = 15_000

/** Do work on the GPU, and do it again when the GPU stopped. */
export async function withRetries<T>(work: () => Promise<T>): Promise<T> {
    for (let tries = 0, again = 0; ; tries++) {
        try {
            return await work()
        } catch (error) {
            if (!(error instanceof GpuLostError)) throw error
            failed = null
            if (error.again && again++ < AGAIN) {
                tries--
                continue
            }
            if (tries === PAUSES.length) throw new GpuPictureError(`${error.picture ? `${error.picture}: ` : ''}${error.why || 'the GPU stopped while it drew this picture'}, ${tries + 1} times. The picture takes too long or needs too much memory, or another program keeps the GPU busy. Give it fewer samples or fewer steps of its loops, or draw it at a smaller width`)
            await pause(PAUSES[tries]!)
            for (const since = performance.now(); performance.now() - since < BACK_MS; await pause(250)) if (isBack()) break
        }
    }
}

function isBack(): boolean {
    try {
        return gpuOfPage() !== null
    } catch {
        return false
    }
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
