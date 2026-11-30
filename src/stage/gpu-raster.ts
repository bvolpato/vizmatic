import { createHash, randomBytes } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GpuBrowser } from './gpu-browser'
import type { GpuJobCost } from './gpu-cost'
import { GpuPictureError, type GpuPicture } from './gpu-picture'
import type { GpuAsk } from './gpu-place'
import { gpuRestarts } from './gpu-restarts'
import { encodeGpuJob, TextureLedger, type GpuJob } from './gpu-wire'
import { bundleGpuFilm, type GpuFilmSource } from './gpu-source'
import { threadMs } from './thread-clock'

/** How long a page may take to answer at all, then for each step to load a film, and for each shutter sample of a frame. */
const ANSWER_MS = 10_000, STEP_MS = 60_000, SAMPLE_MS = 30_000
/** How long a page for GPU pictures may take to start. A machine with much to do is slow. */
const START_MS = 45_000
/** How long a frame may take at least, on a GPU that other programs use too, and after how long a line says what is waited for. */
const FRAME_MS = 240_000, WAITS_MS = 15_000
/** How long one GPU picture may take on a machine with no GPU, where the processor draws it. */
const SOFTWARE_MS = 900_000
/** How often a frame is drawn again when the GPU was started again. */
const RESTARTS = 5
/** A GPU picture that takes longer than this gets a warning, one time. */
const SLOW_MS = 4_000

export class GpuUnavailableError extends Error {
    constructor(message: string) { super(message); this.name = 'GpuUnavailableError' }
}

/** What a job of the page cost. `pack` is the milliseconds of this process for it, and `bytes` is how large it was. */
export interface GpuAskedCost extends GpuJobCost { pack: number; bytes: number; picture?: GpuPicture }

interface Pending {
    id: number
    packet: Uint8Array
    /** What a message calls it, and how long it may take. */
    asked: string
    limit: number
    bytes: number
    pack: number
    picture?: GpuPicture
    resolve: (pixels: Uint8Array) => void
    reject: (error: Error) => void
    timer: ReturnType<typeof setTimeout>
}

async function runtimePath(): Promise<string> {
    let directory = dirname(import.meta.url ? fileURLToPath(import.meta.url) : __filename)
    for (let depth = 0; depth < 5; depth++) {
        for (const path of [join(directory, 'stage-browser', 'gpu-renderer.js'), join(directory, 'dist', 'stage-browser', 'gpu-renderer.js')]) {
            try { await readFile(path); return path } catch (error) {
                if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
            }
        }
        directory = dirname(directory)
    }
    throw new GpuUnavailableError('The GPU renderer bundle is missing. Rebuild or reinstall Vizmatic.')
}

async function body(request: IncomingMessage, maximum: number): Promise<Buffer> {
    const chunks: Buffer[] = []
    let length = 0
    for await (const chunk of request) {
        length += chunk.length
        if (length > maximum) throw new GpuUnavailableError('GPU frame delivery exceeded its expected size')
        chunks.push(chunk)
    }
    return Buffer.concat(chunks, length)
}

/** One hardware Canvas/WebGL worker. Binary frames stay on an authenticated loopback connection. */
export class GpuRasterizer {
    device = ''
    usesFilmSource = false
    /** The hash of the film that the page compiles itself. */
    filmHash?: string
    rasterMs = 0
    bloomMs = 0
    readbackMs = 0
    /** With it, the page measures each job. */
    onCost: ((cost: GpuAskedCost) => void) | undefined
    private readonly token = randomBytes(24).toString('hex')
    private readonly server = createServer((req, res) => {
        void this.handle(req, res).catch(error => {
            if (!res.headersSent) res.writeHead(500).end()
            else res.destroy()
            this.fail(error instanceof GpuUnavailableError ? error : new GpuUnavailableError(String(error)))
        })
    })
    private browser: GpuBrowser | undefined
    private origin = ''
    private source: Buffer = Buffer.alloc(0)
    private readonly files = new Map<string, Uint8Array>()
    private starting = true
    private target: string | undefined
    /** The processor draws in place of a GPU. */
    software = false
    /** What the page does before it is ready. */
    private step = ''
    private waitForStep = (): void => {}
    private readonly pending = new Map<number, Pending>()
    private readonly queue: Pending[] = []
    private poll: ServerResponse | undefined
    private serial = 0
    private textures = new TextureLedger()
    /** The last count of restarts of the GPU that this renderer has. A question that failed leaves it. */
    private restarts: number | null = null
    /** The count of restarts of the GPU for which the page forgot what it keeps. */
    private freshFor: number | null = null
    private fresh = false
    private lastPixels: Uint8Array | undefined
    private lastPixelsId = -1
    private failure: Error | undefined
    private closing: Promise<void> | undefined
    private readyResolve!: () => void
    private readyReject!: (error: Error) => void
    private readonly ready = new Promise<void>((resolve, reject) => { this.readyResolve = resolve; this.readyReject = reject })

    private constructor(private readonly signal?: AbortSignal, private readonly filmSource?: GpuFilmSource, private readonly float = false, private readonly pictures = false) {
        this.ready.catch(() => {})
        this.server.on('error', error => this.fail(error))
        signal?.addEventListener('abort', this.abort, { once: true })
    }

    /**
     * `float` paints in half floats, so that soft light has no steps. The dithered write at the end is the only one that
     * rounds. With `pictures`, the page only draws GPU pictures, and a processor may stand for the GPU.
     */
    static async create(signal?: AbortSignal, source?: GpuFilmSource, float = false, pictures = false): Promise<GpuRasterizer> {
        const renderer = new GpuRasterizer(signal, source, float, pictures)
        try {
            await renderer.start()
            if (renderer.failure) throw renderer.failure
            renderer.starting = false
            return renderer
        } catch (error) {
            await renderer.close()
            if (signal?.aborted) throw new DOMException('The export was aborted', 'AbortError')
            if (error instanceof Error && error.name === 'AbortError') throw error
            throw error instanceof GpuUnavailableError ? error : new GpuUnavailableError((error as Error).message)
        }
    }

    private readonly abort = () => {
        this.fail(new DOMException('The export was aborted', 'AbortError'))
        if (!this.starting) void this.close()
    }

    private async start(): Promise<void> {
        if (this.signal?.aborted) throw new DOMException('The export was aborted', 'AbortError')
        const path = await runtimePath(), restarts = gpuRestarts()
        this.source = await readFile(path)
        const filmBundle = this.filmSource && await bundleGpuFilm(this.filmSource).catch(() => undefined)
        if (filmBundle) {
            this.files.set('film.js', filmBundle)
            this.filmHash = createHash('sha256').update(filmBundle).digest('hex')
            const directory = dirname(path)
            for (const name of await readdir(directory)) if (name.endsWith('.js')) this.files.set(`engine/${name}`, await readFile(join(directory, name)))
            const fonts = join(directory, '..', '..', 'assets', 'fonts')
            for (const name of await readdir(fonts)) if (name.endsWith('.ttf')) this.files.set(`assets/fonts/${name}`, await readFile(join(fonts, name)))
        }
        if (this.failure) throw this.failure
        await new Promise<void>((resolve, reject) => {
            this.server.once('error', reject)
            this.server.listen(0, '127.0.0.1', () => { this.server.removeListener('error', reject); resolve() })
        })
        const address = this.server.address()
        if (!address || typeof address === 'string') throw new GpuUnavailableError('Could not open the GPU frame transport')
        this.origin = `http://127.0.0.1:${address.port}`
        if (this.failure) throw this.failure
        this.browser = await GpuBrowser.launch(error => this.fail(new GpuUnavailableError(error.message)), this.signal)
        if (this.signal?.aborted) { await this.browser.close(); throw new DOMException('The export was aborted', 'AbortError') }
        const patience = this.pictures ? START_MS : undefined
        await this.browser.send('Target.setDiscoverTargets', { discover: true }, patience)
        this.target = (await this.browser.send<{ targetId?: string }>('Target.createTarget', { url: `${this.origin}/${this.token}/` }, patience))?.targetId
        const { gpu } = await this.browser.send<{ gpu: { auxAttributes?: { glRenderer?: string }; featureStatus?: Record<string, string> } }>('SystemInfo.getInfo', {}, patience)
        this.device = String(gpu.auxAttributes?.glRenderer ?? '')
        this.software = !this.device || /SwiftShader|llvmpipe|softpipe|software rasterizer|Microsoft Basic Render/i.test(this.device)
        if (!this.pictures && (this.software || !String(gpu.featureStatus?.['2d_canvas']).startsWith('enabled'))) {
            throw new GpuUnavailableError('The browser has no hardware-accelerated Canvas renderer')
        }
        // The page cannot answer while a film builds its meshes, so each step that it reports has a time of its own.
        let timer: ReturnType<typeof setTimeout> | undefined
        this.waitForStep = (): void => {
            clearTimeout(timer)
            const limit = this.step ? STEP_MS : patience ?? ANSWER_MS
            timer = setTimeout(() => this.fail(new GpuUnavailableError(this.step
                ? `The GPU renderer did not become ready: the browser took more than ${STEP_MS / 1000} seconds to ${this.step}`
                : 'The GPU renderer did not become ready: the page did not answer')), limit)
        }
        this.waitForStep()
        try { await this.ready } finally { clearTimeout(timer); this.waitForStep = () => {} }
        this.restarts = await restarts
    }

    private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
        response.setHeader('Cache-Control', 'no-store')
        response.setHeader('X-Content-Type-Options', 'nosniff')
        const base = `/${this.token}/`
        const origin = request.headers.origin
        if (request.headers.host !== this.origin.slice(7) || (origin !== undefined && origin !== this.origin)
            || request.headers['sec-fetch-site'] === 'cross-site' || !request.url?.startsWith(base)) {
            response.writeHead(403, { Connection: 'close' }).end(); return
        }
        const route = request.url.slice(base.length)
        if (request.method === 'GET' && route === '') {
            response.setHeader('Content-Type', 'text/html')
            response.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; connect-src 'self' data:; img-src data: blob:")
            response.end('<!doctype html><title>Vizmatic GPU export</title><script type="module" src="./runtime.js"></script>')
        } else if (request.method === 'GET' && route === 'runtime.js') {
            response.writeHead(200, { 'Content-Type': 'text/javascript' }).end(this.source)
        } else if (request.method === 'GET' && route === 'config') {
            response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ float: this.float, ...(this.pictures ? { pictures: true } : {}), source: this.files.has('film.js') && this.filmSource && { overrides: this.filmSource.overrides, expected: this.filmSource.expected } }))
        } else if (request.method === 'GET' && this.filmSource && route.startsWith('film-fonts/')) {
            // The font comes from Node by its name. An address beside the page can be another file with the same path.
            const bytes = await this.filmSource.fontFile(route.slice('film-fonts/'.length)).catch(() => null)
            if (bytes) response.writeHead(200, { 'Content-Type': 'font/ttf' }).end(new Uint8Array(bytes))
            else response.writeHead(404).end()
        } else if (request.method === 'GET' && this.files.has(route)) {
            response.writeHead(200, { 'Content-Type': route.endsWith('.js') ? 'text/javascript' : 'font/ttf' }).end(this.files.get(route))
        } else if (request.method === 'POST' && route === 'step') {
            this.step = (await body(request, 256)).toString('utf8').replace(/[\x00-\x1f\x7f]/g, ' ')
            response.end(); this.waitForStep()
        } else if (request.method === 'POST' && route === 'ready') {
            this.usesFilmSource = this.files.has('film.js') && request.headers['x-film-source'] === 'ready'
            response.end(); this.readyResolve()
        } else if (request.method === 'GET' && route === 'next') {
            if (this.closing || this.failure) { response.writeHead(204).end(); return }
            if (this.poll) { response.writeHead(409).end(); return }
            this.poll = response
            response.once('close', () => { if (this.poll === response) this.poll = undefined })
            this.dispatch()
        } else if (request.method === 'POST' && /^result\/\d+$/.test(route)) {
            const id = Number(route.slice(7)), job = this.pending.get(id)
            if (!job) { response.writeHead(404, { Connection: 'close' }).end(); return }
            let pixels: Uint8Array
            if (request.headers['x-picture-error'] === '1') {
                const message = (await body(request, 65536)).toString('utf8').replace(/[\x00-\x09\x0b-\x1f\x7f]/g, ' ')
                this.pending.delete(id); clearTimeout(job.timer)
                response.end(); job.reject(new GpuPictureError(message))
                return
            }
            if (request.headers['x-frame-repeat'] === '1') {
                await body(request, 0)
                if (!this.lastPixels || this.lastPixels.byteLength !== job.bytes || this.lastPixelsId !== id - 1) {
                    throw new GpuUnavailableError('GPU frame repeat arrived out of order or before an initial frame')
                }
                pixels = this.lastPixels
                this.lastPixelsId = id
            } else {
                pixels = await body(request, job.bytes)
                if (pixels.byteLength !== job.bytes) throw new GpuUnavailableError('GPU frame delivery was truncated')
                this.lastPixels = pixels
                this.lastPixelsId = id
            }
            this.pending.delete(id); clearTimeout(job.timer)
            // The page paints one frame at a time, so the time of the frames behind this one starts now.
            for (const behind of this.pending.values()) behind.timer.refresh()
            this.progress = performance.now()
            this.rasterMs += Number(request.headers['x-raster-ms']) || 0
            this.bloomMs += Number(request.headers['x-bloom-ms']) || 0
            this.readbackMs += Number(request.headers['x-readback-ms']) || 0
            response.end(); job.resolve(pixels)
        } else if (request.method === 'POST' && /^cost\/\d+$/.test(route)) {
            const job = this.pending.get(Number(route.slice(5))), cost = JSON.parse((await body(request, 1024 * 1024)).toString('utf8')) as GpuJobCost
            if (job) this.onCost?.({ ...cost, pack: job.pack, bytes: job.packet.byteLength, picture: job.picture })
            response.end()
        } else if (request.method === 'POST' && route === 'error') {
            const message = (await body(request, 8192)).toString('utf8').replace(/[\x00-\x1f\x7f]/g, ' ')
            response.end(); this.fail(new GpuUnavailableError(message))
        } else response.writeHead(404).end()
    }

    private dispatch(): void {
        if (!this.poll || !this.queue.length) return
        const response = this.poll, job = this.queue.shift()!
        this.poll = undefined
        response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'x-frame-id': String(job.id) }).end(job.packet)
    }

    /** The pixels of a job. One with a GPU picture is drawn again when the GPU was started again in that time. */
    run(job: GpuJob): Promise<Uint8Array> {
        return 'picture' in job || job.pictures ? this.sure(job) : this.send(job)
    }

    private async sure(job: GpuJob): Promise<Uint8Array> {
        for (let tries = 0; ; tries++) {
            const before = this.restarts, pixels = await this.send(job), now = await gpuRestarts()
            this.restarts = now ?? this.restarts
            if (before === null || now === null || now === before) return pixels
            if (tries === RESTARTS) throw new GpuPictureError(`${'picture' in job ? `${job.picture.name}: ` : ''}another program makes the GPU hang again and again, and each time the picture lost a part. It was drawn ${tries + 1} times. Render again when that program is done`)
            if (this.freshFor === now) continue
            // What the page keeps on the GPU can be wrong too.
            this.freshFor = now
            this.fresh = true
            this.textures = new TextureLedger()
            process.stderr.write('A program made the GPU hang, and the GPU was started again. What it drew then is drawn again\n')
        }
    }

    private send(job: GpuJob): Promise<Uint8Array> {
        if (this.failure) return Promise.reject(this.failure)
        if (this.closing) return Promise.reject(new GpuUnavailableError('The GPU renderer is closed'))
        const started = this.onCost ? threadMs() : 0
        const packet = encodeGpuJob(this.fresh || this.onCost ? { ...job, ...(this.fresh ? { fresh: true } : {}), ...(this.onCost ? { timed: true } : {}) } : job, this.textures), id = this.serial++, pack = this.onCost ? threadMs() - started : 0
        this.fresh = false
        return new Promise((resolve, reject) => {
            const asked = 'picture' in job ? job.picture.name : ''
            const limit = 'picture' in job ? (this.software ? SOFTWARE_MS : FRAME_MS) : Math.max(FRAME_MS, SAMPLE_MS * ('times' in job ? job.times.length : job.frames.length))
            if (this.pending.size === 0) this.progress = performance.now()
            this.notice ??= setInterval(() => {
                const waited = performance.now() - this.progress, [next] = this.pending.values()
                if (!next || waited < WAITS_MS || this.noticed === next.id) return
                this.noticed = next.id
                process.stderr.write(`The GPU has not drawn ${next.asked || `frame ${next.id + 1} of this renderer`} for ${Math.round(waited / 1000)} seconds. Another program can keep it busy. It goes on, or stops after ${next.limit / 1000} seconds\n`)
            }, WAITS_MS / 3)
            this.notice.unref()
            const timer = setTimeout(() => this.fail(asked
                ? new GpuPictureError(`${asked}: the picture of one frame took more than ${limit / 1000} seconds. Give it fewer samples, or fewer steps in its loops`)
                : new GpuUnavailableError('The GPU renderer timed out while painting a frame')), limit)
            const pending = { id, packet, asked, limit, bytes: job.width * job.height * 4, pack, ...('picture' in job ? { picture: job.picture } : {}), resolve, reject, timer }
            this.pending.set(id, pending); this.queue.push(pending); this.dispatch()
        })
    }

    /** The bytes of a GPU picture. */
    async picture({ picture, shot }: Pick<GpuAsk, 'picture' | 'shot'>): Promise<Uint8Array> {
        const started = performance.now(), waits = this.pending.size
        const bytes = await this.run({ picture, shot, width: shot.width, height: shot.height })
        const took = (performance.now() - started) / (waits + 1)
        if (took > SLOW_MS && !this.software && !this.onCost && !this.slow.has(picture.name)) {
            this.slow.add(picture.name)
            process.stderr.write(`${picture.name}: the picture of one frame takes about ${(took / 1000).toFixed(1)} seconds at ${shot.width} by ${shot.height}. Fewer samples and fewer steps in its loops are faster\n`)
        }
        return bytes
    }

    private readonly slow = new Set<string>()
    /** When the last frame came, and what says that the next one takes long. */
    private progress = 0
    private notice: ReturnType<typeof setInterval> | undefined
    private noticed = -1

    private fail(error: Error): void {
        this.failure ??= error
        this.readyReject(this.failure)
        for (const job of this.pending.values()) { clearTimeout(job.timer); job.reject(this.failure) }
        this.pending.clear(); this.queue.length = 0
        this.poll?.writeHead(204).end(); this.poll = undefined
    }

    close(): Promise<void> {
        if (this.closing) return this.closing
        this.closing = (async () => {
            this.signal?.removeEventListener('abort', this.abort)
            this.fail(new GpuUnavailableError('The GPU renderer is closed'))
            // The browser can have another page that is in use.
            if (this.target) await this.browser?.send('Target.closeTarget', { targetId: this.target }).catch(() => {})
            clearInterval(this.notice)
            await this.browser?.close().catch(() => {})
            this.server.closeAllConnections()
            if (this.server.listening) await new Promise<void>(resolve => this.server.close(() => resolve()))
        })()
        return this.closing
    }
}
