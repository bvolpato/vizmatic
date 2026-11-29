/**
 * GPU pictures for the painters of Node. One page of the browser of this process draws them, and resvg draws the rest of
 * a frame. The page opens with the first picture, and it closes with its last user.
 */
import type { Frame } from './display'
import { GpuPictureError, type GpuQuality } from './gpu-picture'
import { exactPixels, withPixels, type GpuAsk } from './gpu-place'
import type { PixelImage } from './pixels'
import type { GpuRasterizer } from './gpu-raster'

type Page = { readonly draw: GpuRasterizer; readonly missing?: undefined } | { readonly draw?: undefined; readonly missing: string }

let users = 0
let page: Promise<Page> | null = null

async function open(): Promise<Page> {
    const { GpuRasterizer } = await import('./gpu-raster')
    try {
        const draw = await GpuRasterizer.create(undefined, undefined, false, true)
        if (draw.software) process.stderr.write(`GPU pictures: this machine has no GPU (${draw.device || 'none'}), so its processor draws them. That is right, and slow.\n`)
        return { draw }
    } catch (error) {
        return { missing: (error as Error).message }
    }
}

/** A picture of a hold is drawn one time. This is the room for such pictures, in pixels. */
const ROOM = 24_000_000

/** One user of the page. `close` it, always. */
export class GpuPictures {
    private closed = false
    private readonly drawn = new Map<string, { made: Promise<PixelImage | null>; size: number }>()
    private held = 0

    /** `draw` gives the bytes of a picture from a page that is open already, such as that of the GPU export. */
    constructor(private readonly draw?: (ask: GpuAsk) => Promise<Uint8Array>) {
        if (!draw) users++
    }

    /** A frame with pixels in place of its GPU pictures, for an output of this width. A frame with none comes back as it is. */
    async frame(frame: Frame, width: number, quality: GpuQuality = 'film'): Promise<Frame> {
        return frame.gpu ? withPixels(frame, width / frame.width, quality, (ask) => this.pixels(ask)) : frame
    }

    async frames(frames: readonly Frame[], width: number, quality: GpuQuality = 'film'): Promise<Frame[]> {
        return Promise.all(frames.map((frame) => this.frame(frame, width, quality)))
    }

    private pixels(ask: GpuAsk): Promise<PixelImage | null> {
        const { picture, shot } = ask, key = `${picture.key} ${JSON.stringify(shot)} ${ask.fallback}`, known = this.drawn.get(key)
        if (known) {
            // The map is in the order of the last use.
            this.drawn.delete(key)
            this.drawn.set(key, known)
            return known.made
        }
        const made = this.ask(ask), size = shot.width * shot.height
        this.drawn.set(key, { made, size })
        this.held += size
        made.catch(() => {
            // A picture that failed can be right the next time.
            if (this.drawn.get(key)?.made === made) {
                this.drawn.delete(key)
                this.held -= size
            }
        })
        for (const [name, old] of this.drawn) {
            if (this.held <= ROOM || name === key) break
            this.drawn.delete(name)
            this.held -= old.size
        }
        return made
    }

    private async ask(ask: GpuAsk): Promise<PixelImage | null> {
        const { shot } = ask
        if (this.draw) return exactPixels(shot.width, shot.height, await this.draw(ask))
        const { draw, missing } = await (page ??= open())
        if (draw) return exactPixels(shot.width, shot.height, await draw.picture(ask))
        return this.missing(ask, missing)
    }

    /** With no browser, an image that has pixels of its own is drawn from them. `withPixels` does that for null. */
    private missing({ picture, fallback }: GpuAsk, why: string): null {
        if (fallback) return null
        throw new GpuPictureError(`${picture.name}: a GPU picture needs a browser to draw it, and there is none. ${why.replace(/ or use the CPU backend/, '')} Install Google Chrome, Microsoft Edge or Chromium, or set VIZMATIC_BROWSER_EXECUTABLE_PATH to the program`)
    }

    async close(): Promise<void> {
        if (this.closed) return
        this.closed = true
        if (this.draw) return
        users--
        if (users > 0 || !page) return
        const open = page
        page = null
        await (await open).draw?.close()
    }
}
