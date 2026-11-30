/**
 * GPU pictures for the painters of Node. One page of the browser of this process draws them, and resvg draws the rest of
 * a frame. The page opens with the first picture, and it closes with its last user.
 */
import type { Frame } from './display'
import { GpuMissingError, type GpuQuality } from './gpu-picture'
import { exactPixels, withPixels, type GpuAsk } from './gpu-place'
import type { PixelImage } from './pixels'
import type { GpuRasterizer } from './gpu-raster'

type Page = { readonly draw: GpuRasterizer; readonly missing?: undefined } | { readonly draw?: undefined; readonly missing: string }

let users = 0
let page: Promise<Page> | null = null
/** This process said that its processor draws. */
let slow = false

async function open(): Promise<Page> {
    const { findBrowser } = await import('./gpu-browser'), { GpuRasterizer } = await import('./gpu-raster')
    let browser: string
    try { browser = await findBrowser() } catch (error) {
        return { missing: (error as Error).message }
    }
    // A browser that is there must work. One that is slow or stops gets one more try.
    for (let again = false; ; again = true) {
        try {
            return { draw: await GpuRasterizer.create(undefined, undefined, false, true) }
        } catch (error) {
            if (again) throw new GpuMissingError(`GPU pictures: the browser ${browser} is there, and it did not start, two times: ${(error as Error).message.trim()}. Try again when the machine has less to do, or set VIZMATIC_BROWSER_EXECUTABLE_PATH to another browser. --solids cpu draws a film with no other GPU picture`)
        }
    }
}

/** What the page of this process has, for who draws the solids. It opens the page, and closes it when nothing uses it. */
export async function gpuPage(): Promise<{ device: string; software: boolean; missing?: undefined } | { missing: string }> {
    const user = new GpuPictures()
    try {
        const { draw, missing } = await (page ??= open())
        return draw ? { device: draw.device, software: draw.software } : { missing: missing! }
    } finally {
        await user.close()
    }
}

/** A picture of a hold is drawn one time. This is the room for such pictures, in pixels. */
const ROOM = 24_000_000

/** One user of the page. `close` it, always. */
export class GpuPictures {
    private closed = false
    private readonly drawn = new Map<string, { made: Promise<PixelImage | null>; size: number }>()
    private held = 0

    /** `draw` gives the bytes of a picture from a page that is open already, such as that of the GPU export. Without `dither`, colors are rounded with no noise. */
    constructor(private readonly draw?: (ask: GpuAsk) => Promise<Uint8Array>, private readonly dither = true) {
        if (!draw) users++
    }

    /** A frame with pixels in place of its GPU pictures, for an output of this width. A frame with none comes back as it is. */
    async frame(frame: Frame, width: number, quality: GpuQuality = 'film'): Promise<Frame> {
        return frame.gpu ? withPixels(frame, width / frame.width, quality, (ask) => this.pixels(ask), this.dither) : frame
    }

    async frames(frames: readonly Frame[], width: number, quality: GpuQuality = 'film'): Promise<Frame[]> {
        return Promise.all(frames.map((frame) => this.frame(frame, width, quality)))
    }

    /** The page that draws, when this machine has a browser. */
    async page(): Promise<GpuRasterizer | undefined> {
        return (await (page ??= open())).draw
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
        for (let again = false; ; again = true) {
            const opened = page ??= open(), { draw, missing } = await opened
            if (!draw) return this.missing(ask, missing)
            // With no GPU, the pixels of the image are right and much faster.
            if (draw.software && ask.fallback) return null
            if (draw.software && !slow) process.stderr.write(`GPU pictures: this machine has no GPU (${draw.device || 'none'}), so its processor draws them. That is right, and slow.\n`)
            slow ||= draw.software
            try {
                return exactPixels(shot.width, shot.height, await draw.picture(ask))
            } catch (error) {
                // The browser can stop too. A new one draws the picture one more time.
                if (this.closed || (error as Error).name !== 'GpuUnavailableError') throw error
                // Some frames from the GPU and some from other pixels would not be one film.
                if (again) return this.missing({ ...ask, fallback: false }, (error as Error).message)
                if (page === opened) page = null
                await draw.close()
            }
        }
    }

    /** With no browser, an image that has pixels of its own is drawn from them. `withPixels` does that for null. */
    private missing({ picture, fallback }: GpuAsk, why: string): null {
        if (fallback) return null
        throw new GpuMissingError(`${picture.name}: a GPU picture needs a browser with WebGL 2 to draw it. ${why.replace(/ Set VIZMATIC_\w+ or use the CPU backend\.?/, '').replace(/[.\s]*$/, '')}. Install Google Chrome, Microsoft Edge or Chromium, or set VIZMATIC_BROWSER_EXECUTABLE_PATH to the program`)
    }

    async close(): Promise<void> {
        if (this.closed) return
        this.closed = true
        if (this.draw) return
        users--
        if (users > 0 || !page) return
        const open = page
        page = null
        await (await open.catch(() => null))?.draw?.close()
    }
}
