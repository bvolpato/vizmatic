import { setImmediate } from 'node:timers/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GpuBrowser } from '../src/stage/gpu-browser'
import { GpuRasterizer } from '../src/stage/gpu-raster'
import { decodeGpuJob, encodeGpuJob } from '../src/stage/gpu-wire'
import * as sourceBundle from '../src/stage/gpu-source'
import type { Frame } from '../src/stage/index'

vi.mock('../src/stage/gpu-browser', () => ({ GpuBrowser: { launch: vi.fn() } }))
/** How often the GPU was started again, for each question. */
const restarts = vi.hoisted(() => ({ counts: [0] as (number | null)[] }))
vi.mock('../src/stage/gpu-restarts', () => ({
    gpuRestarts: async () => (restarts.counts.length > 1 ? restarts.counts.shift()! : restarts.counts[0]!),
}))
vi.mock('../src/stage/display-canvas', () => ({ paintFrame: vi.fn() }))
vi.mock('../src/stage/bloom-canvas', () => ({ paintCanvasBloom: vi.fn() }))
vi.mock('../src/stage/bloom-webgl', () => ({
    supportsWebGLBloom: () => true,
    WebGLSubframeAccumulator: class { begin() { return false } add() { return false } resolveTo() { return false } },
}))
vi.mock('node:fs/promises', async importOriginal => {
    const fs = await importOriginal<typeof import('node:fs/promises')>()
    return { ...fs, readdir: () => Promise.resolve([]), readFile: (...args: Parameters<typeof fs.readFile>) =>
        String(args[0]).endsWith('/gpu-renderer.js') ? Promise.resolve(Buffer.from('')) : fs.readFile(...args) }
})

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.clearAllMocks()
    vi.resetModules()
})

function deferred<T>() {
    let resolve!: (value: T) => void
    let reject!: (error: Error) => void
    const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
    return { promise, resolve, reject }
}

describe('GPU startup settlement', () => {
    it('can paint prepared frames when a Node-only source cannot bundle for the browser', async () => {
        vi.spyOn(sourceBundle, 'bundleGpuFilm').mockRejectedValue(new Error('Cannot bundle node:fs for browser'))
        vi.mocked(GpuBrowser.launch).mockResolvedValue({
            async close() {},
            async send(method: string, params?: { url: string }) {
                if (method === 'Target.createTarget') {
                    const url = params!.url
                    const config = await (await fetch(new URL('./config', url))).json()
                    expect(config.source).toBeFalsy()
                    expect(config.float).toBe(true)
                    await fetch(new URL('./ready', url), { method: 'POST', headers: { 'x-film-source': 'frames' } })
                }
                return { gpu: { auxAttributes: { glRenderer: 'Hardware GPU' }, featureStatus: { '2d_canvas': 'enabled' } } }
            },
        } as unknown as GpuBrowser)
        const renderer = await GpuRasterizer.create(undefined, {
            file: 'local-film.ts', overrides: {}, fontFile: () => Promise.reject(new Error('no font')), expected: { width: 1, height: 1, fps: 1, duration: 1, title: '' },
        }, true)
        try { expect(renderer.usesFilmSource).toBe(false) } finally { await renderer.close() }
    })

    it.each([
        ['the page never answers', [], 10_000, 'the page did not answer'],
        ['a step never ends', ['load the film', 'compile the film'], 60_000, 'the browser took more than 60 seconds to compile the film'],
    ] as const)('says what the page did when %s', async (_, steps, limit, reason) => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        let url = ''
        const closed = vi.fn(async () => {})
        vi.mocked(GpuBrowser.launch).mockResolvedValue({
            close: closed,
            async send(method: string, params?: { url: string }) {
                if (method === 'Target.createTarget') url = params!.url
                return { gpu: { auxAttributes: { glRenderer: 'Hardware GPU' }, featureStatus: { '2d_canvas': 'enabled' } } }
            },
        } as unknown as GpuBrowser)
        try {
            let settled = false
            const created = GpuRasterizer.create()
            created.catch(() => {}).finally(() => { settled = true })
            while (!url) await setImmediate()
            for (let i = 0; i < 5; i++) await setImmediate()
            for (const step of steps) {
                // Together the steps take longer than one may.
                vi.advanceTimersByTime(limit - 51_000)
                await fetch(new URL('./step', url), { method: 'POST', body: step })
                vi.advanceTimersByTime(50_000)
            }
            for (let i = 0; i < 5; i++) await setImmediate()
            expect(settled).toBe(false)
            vi.advanceTimersByTime(limit)
            await expect(created).rejects.toThrow(`The GPU renderer did not become ready: ${reason}`)
            expect(closed).toHaveBeenCalledTimes(1)
        } finally { vi.useRealTimers() }
    })

    it('counts the time of a frame from the frame before it', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        let url = ''
        vi.mocked(GpuBrowser.launch).mockResolvedValue({
            async close() {},
            async send(method: string, params?: { url: string }) {
                if (method === 'Target.createTarget') { url = params!.url; await fetch(new URL('./ready', url), { method: 'POST' }) }
                return { gpu: { auxAttributes: { glRenderer: 'Hardware GPU' }, featureStatus: { '2d_canvas': 'enabled' } } }
            },
        } as unknown as GpuBrowser)
        try {
            const renderer = await GpuRasterizer.create(), job = { frames: [], width: 1, height: 1, dither: false }
            const [first, second] = [renderer.run(job), renderer.run({ ...job, frames: [{}, {}] as never })]
            second.catch(() => {})
            const deliver = async () => {
                const next = await fetch(new URL('./next', url))
                await next.arrayBuffer()
                await fetch(new URL(`./result/${next.headers.get('x-frame-id')}`, url), { method: 'POST', body: Uint8Array.of(1, 2, 3, 255) })
            }
            vi.advanceTimersByTime(25_000)
            await deliver()
            await first
            // Two shutter samples may take twice as long.
            vi.advanceTimersByTime(55_000)
            await deliver()
            expect([...await second]).toEqual([1, 2, 3, 255])
            await renderer.close()
        } finally { vi.useRealTimers() }
    })

    it.each([['Hardware GPU', 241_000, '240 seconds'], ['SwiftShader', 901_000, '900 seconds']])('stops a picture that takes too long on %s', async (glRenderer, limit, said) => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        vi.mocked(GpuBrowser.launch).mockResolvedValue({
            async close() {},
            async send(method: string, params?: { url: string }) {
                if (method === 'Target.createTarget') await fetch(new URL('./ready', params!.url), { method: 'POST' })
                return { gpu: { auxAttributes: { glRenderer }, featureStatus: { '2d_canvas': 'enabled' } } }
            },
        } as unknown as GpuBrowser)
        try {
            const renderer = await GpuRasterizer.create(undefined, undefined, false, true)
            const asked = renderer.picture({ picture: { painter: 'shader', key: '', name: "shader 'sea'", width: 1, height: 1, data: {}, develop: { tone: 'plain' }, samples: { film: 1, draft: 1 }, seed: 0 }, shot: { width: 1, height: 1, matrix: [1, 0, 0, 1, 0, 0], quality: 'film' } })
            let settled = false
            asked.catch(() => {}).finally(() => { settled = true })
            vi.advanceTimersByTime(limit - 2000)
            await setImmediate()
            expect(settled).toBe(false)
            vi.advanceTimersByTime(2000)
            await expect(asked).rejects.toThrow(`shader 'sea': the picture of one frame took more than ${said}. Give it fewer samples`)
            await renderer.close()
        } finally { vi.useRealTimers() }
    })

    it('draws a picture again when the GPU was started again in that time, with nothing that the page kept', async () => {
        let url = ''
        vi.mocked(GpuBrowser.launch).mockResolvedValue({
            async close() {},
            async send(method: string, params?: { url: string }) {
                if (method === 'Target.createTarget') { url = params!.url; await fetch(new URL('./ready', url), { method: 'POST' }) }
                return { gpu: { auxAttributes: { glRenderer: 'Hardware GPU' }, featureStatus: { '2d_canvas': 'enabled' } } }
            },
        } as unknown as GpuBrowser)
        const said = vi.spyOn(process.stderr, 'write').mockReturnValue(true)
        restarts.counts = [3, 4, 4]
        try {
            const renderer = await GpuRasterizer.create(undefined, undefined, false, true), list = new Float32Array(5000)
            const asked = renderer.picture({ picture: { painter: 'shader', key: '', name: 'shader', width: 1, height: 1, data: { list }, develop: { tone: 'plain' }, samples: { film: 1, draft: 1 }, seed: 0 }, shot: { width: 1, height: 1, matrix: [1, 0, 0, 1, 0, 0], quality: 'film' } })
            const deliver = async (value: number) => {
                const next = await fetch(new URL('./next', url)), job = decodeGpuJob(await next.arrayBuffer())
                await fetch(new URL(`./result/${next.headers.get('x-frame-id')}`, url), { method: 'POST', body: Uint8Array.of(value, value, value, 255) })
                return job
            }
            expect((await deliver(1)).fresh).toBeUndefined()
            // The large list goes again, because the page forgets the one that it has.
            expect(await deliver(2)).toMatchObject({ fresh: true, picture: { data: { list } } })
            expect([...await asked]).toEqual([2, 2, 2, 255])
            expect(String(said.mock.calls[0]![0])).toMatch(/the GPU was started again/)
            await renderer.close()
        } finally {
            restarts.counts = [0]
            said.mockRestore()
        }
    })

    it('finds a restart that another renderer saw first, and one in the time of a question that failed', async () => {
        const urls: string[] = []
        vi.mocked(GpuBrowser.launch).mockResolvedValue({
            async close() {},
            async send(method: string, params?: { url: string }) {
                if (method === 'Target.createTarget') { urls.push(params!.url); await fetch(new URL('./ready', params!.url), { method: 'POST' }) }
                return { gpu: { auxAttributes: { glRenderer: 'Hardware GPU' }, featureStatus: { '2d_canvas': 'enabled' } } }
            },
        } as unknown as GpuBrowser)
        const said = vi.spyOn(process.stderr, 'write').mockReturnValue(true), drawn: string[] = []
        // A page draws what it is asked, and says if it was told to forget.
        const page = async (name: string, url: string) => {
            for (;;) {
                const next = await fetch(new URL('./next', url)).catch(() => null)
                if (!next || next.status !== 200) return
                drawn.push(`${name}${decodeGpuJob(await next.arrayBuffer()).fresh ? ' fresh' : ''}`)
                await fetch(new URL(`./result/${next.headers.get('x-frame-id')}`, url), { method: 'POST', body: Uint8Array.of(1, 1, 1, 255) })
            }
        }
        try {
            restarts.counts = [3]
            const [a, b] = [await GpuRasterizer.create(undefined, undefined, false, true), await GpuRasterizer.create(undefined, undefined, false, true)]
            void page('a', urls[0]!)
            void page('b', urls[1]!)
            const draw = (renderer: GpuRasterizer) => renderer.picture({ picture: { painter: 'shader', key: '', name: 'shader', width: 1, height: 1, data: {}, develop: { tone: 'plain' }, samples: { film: 1, draft: 1 }, seed: 0 }, shot: { width: 1, height: 1, matrix: [1, 0, 0, 1, 0, 0], quality: 'film' } })
            restarts.counts = [4]
            await draw(a)
            await draw(b)
            expect(drawn.splice(0)).toEqual(['a', 'a fresh', 'b', 'b fresh'])
            restarts.counts = [null, 5]
            await draw(a)
            await draw(a)
            expect(drawn).toEqual(['a', 'a', 'a fresh'])
            await a.close()
            await b.close()
        } finally {
            restarts.counts = [0]
            said.mockRestore()
        }
    })

    it('serves a font of the film by its name', async () => {
        vi.spyOn(sourceBundle, 'bundleGpuFilm').mockResolvedValue(new Uint8Array())
        const own = Uint8Array.of(1, 2, 3), got: Record<string, Uint8Array | number> = {}
        vi.mocked(GpuBrowser.launch).mockResolvedValue({
            async close() {},
            async send(method: string, params?: { url: string }) {
                if (method === 'Target.createTarget') {
                    for (const path of ['film-fonts/poster/400', 'film-fonts/poster/700']) {
                        const response = await fetch(new URL(`./${path}`, params!.url))
                        got[path] = response.ok ? new Uint8Array(await response.arrayBuffer()) : response.status
                    }
                    await fetch(new URL('./ready', params!.url), { method: 'POST', headers: { 'x-film-source': 'ready' } })
                }
                return { gpu: { auxAttributes: { glRenderer: 'Hardware GPU' }, featureStatus: { '2d_canvas': 'enabled' } } }
            },
        } as unknown as GpuBrowser)
        const renderer = await GpuRasterizer.create(undefined, {
            file: 'film.ts', overrides: {}, expected: { width: 1, height: 1, fps: 1, duration: 1, title: '' },
            fontFile: async (font) => { if (font === 'poster/400') return own.buffer; throw new Error('not there') },
        })
        try {
            expect(renderer.usesFilmSource).toBe(true)
            expect(Object.values(got)).toEqual([own, 404])
        } finally { await renderer.close() }
    })

    it('accumulates separate bloom and readback timings from delivered frames', async () => {
        let url = ''
        vi.mocked(GpuBrowser.launch).mockResolvedValue({
            async close() {},
            async send(method: string, params?: { url: string }) {
                if (method === 'Target.createTarget') {
                    url = params!.url
                    await fetch(new URL('./ready', url), { method: 'POST' })
                }
                return { gpu: { auxAttributes: { glRenderer: 'Hardware GPU' }, featureStatus: { '2d_canvas': 'enabled' } } }
            },
        } as unknown as GpuBrowser)
        const renderer = await GpuRasterizer.create()
        try {
            for (let index = 0; index < 2; index++) {
                const pixels = renderer.run({ frames: [], width: 1, height: 1, dither: false })
                const job = await fetch(new URL('./next', url))
                await job.arrayBuffer()
                const delivered = await fetch(new URL(`./result/${job.headers.get('x-frame-id')}`, url), {
                    method: 'POST', body: Uint8Array.of(1, 2, 3, 255),
                    headers: { 'x-raster-ms': '2', 'x-bloom-ms': '3', 'x-readback-ms': '7' },
                })
                expect(delivered.ok).toBe(true)
                expect([...await pixels]).toEqual([1, 2, 3, 255])
            }
            expect(renderer).toMatchObject({ rasterMs: 4, bloomMs: 6, readbackMs: 14 })
        } finally {
            await renderer.close()
        }
    })

    it.each(['supported', 'unsupported', 'probe error'] as const)('keeps cancellation after ready when the probe is %s', async probe => {
        const controller = new AbortController()
        const close = vi.fn(async () => {})
        let url = ''
        vi.mocked(GpuBrowser.launch).mockResolvedValue({
            close,
            async send(method: string, params?: { url: string }) {
                if (method === 'Target.createTarget') {
                    url = params!.url
                    await fetch(new URL('./ready', url), { method: 'POST' })
                }
                if (method === 'SystemInfo.getInfo') {
                    controller.abort()
                    if (probe === 'probe error') throw new Error('GPU probe failed')
                    return { gpu: { auxAttributes: { glRenderer: probe === 'supported' ? 'Hardware GPU' : 'SwiftShader' }, featureStatus: { '2d_canvas': 'enabled' } } }
                }
                return {}
            },
        } as unknown as GpuBrowser)
        let renderer: GpuRasterizer | undefined, error: unknown
        try {
            try { renderer = await GpuRasterizer.create(controller.signal) } catch (caught) { error = caught }
            expect(error).toMatchObject({ name: 'AbortError', message: 'The export was aborted' })
            expect(close).toHaveBeenCalledTimes(1)
            await expect(fetch(url)).rejects.toThrow()
        } finally {
            await renderer?.close()
        }
    })

    it('preserves a browser failure reported after ready and closes the transport', async () => {
        const close = vi.fn(async () => {})
        let url = ''
        vi.mocked(GpuBrowser.launch).mockImplementation(async onFailure => ({
            close,
            async send(method: string, params?: { url: string }) {
                if (method === 'Target.createTarget') {
                    url = params!.url
                    await fetch(new URL('./ready', url), { method: 'POST' })
                }
                if (method === 'SystemInfo.getInfo') {
                    onFailure(new Error('GPU browser disconnected'))
                    return { gpu: { auxAttributes: { glRenderer: 'Hardware GPU' }, featureStatus: { '2d_canvas': 'enabled' } } }
                }
                return {}
            },
        } as unknown as GpuBrowser))
        let renderer: GpuRasterizer | undefined, error: unknown
        try {
            try { renderer = await GpuRasterizer.create() } catch (caught) { error = caught }
            expect(error).toMatchObject({ name: 'GpuUnavailableError', message: 'GPU browser disconnected' })
            expect(close).toHaveBeenCalledTimes(1)
            await expect(fetch(url)).rejects.toThrow()
        } finally {
            await renderer?.close()
        }
    })
})

const packetOf = (ops: Frame['ops'], gpu = false) => encodeGpuJob({ frames: [{ width: 2, height: 2, background: null, bloom: 0, dark: true, ops, ...(gpu ? { gpu } : {}) }], width: 2, height: 2, dither: false })

async function startRuntime(upload: 'ok' | 'network error' | 'HTTP error', unavailableSource = false, packets = [packetOf([])]) {
    const readback = deferred<PlaneLayout[]>(), copying = deferred<void>(), next = deferred<Response>()
    const closed = vi.fn(), errors: string[] = [], uploads: Uint8Array[] = [], headers: Headers[] = []
    if (unavailableSource) vi.stubGlobal('location', { href: 'file:///unavailable-source/' })
    let polls = 0, pollSignal: AbortSignal | null | undefined
    vi.stubGlobal('document', {
        createElement: () => ({ width: 0, height: 0, getContext: () => ({ resetTransform() {}, clearRect() {} }) }),
    })
    vi.stubGlobal('VideoFrame', class {
        copyTo(buffer: Uint8Array) { buffer.fill(23); copying.resolve(); return readback.promise }
        close = closed
    })
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit): Promise<Response> => {
        if (url === './config') return Response.json(unavailableSource ? { source: { overrides: {}, expected: {} } } : {})
        if (url === './ready') {
            expect(new Headers(init?.headers).get('x-film-source')).toBe('frames')
            return new Response(null)
        }
        if (url === './error') { errors.push(String(init!.body)); return new Response(null) }
        if (url === './next') {
            const packet = packets[polls++]
            if (packet) return new Response(Uint8Array.from(packet).buffer, { headers: { 'x-frame-id': String(polls - 1) } })
            pollSignal = init?.signal
            pollSignal?.addEventListener('abort', () => next.reject(pollSignal!.reason), { once: true })
            return next.promise
        }
        if (url.startsWith('./result/')) {
            uploads.push(init!.body as Uint8Array)
            headers.push(new Headers(init!.headers))
            if (upload === 'network error') throw new Error('Upload disconnected')
            return new Response(null, { status: upload === 'HTTP error' ? 503 : 200 })
        }
        throw new Error(`Unexpected GPU request: ${url}`)
    })
    await import('../src/stage/gpu-runtime')
    await copying.promise
    return {
        readback, closed, errors, uploads, headers, pollAborted: () => pollSignal?.aborted,
        async finish() {
            readback.resolve([])
            next.resolve(new Response(null, { status: 204 }))
            await setImmediate()
        },
    }
}

describe('GPU runtime final-frame delivery', () => {
    it.each([
        ['readback', 'Readback failed'],
        ['network error', 'Upload disconnected'],
        ['HTTP error', 'GPU frame delivery returned HTTP 503'],
    ] as const)('reports a %s failure without waiting for the next frame', async (failure, message) => {
        const runtime = await startRuntime(failure === 'readback' ? 'ok' : failure)
        try {
            if (failure === 'readback') runtime.readback.reject(new Error(message))
            else runtime.readback.resolve([])
            await expect.poll(() => runtime.errors, { timeout: 2000, interval: 5 }).toEqual([message])
            expect(runtime.pollAborted()).toBe(true)
            expect(runtime.closed).toHaveBeenCalledTimes(1)
            expect(runtime.uploads).toHaveLength(failure === 'readback' ? 0 : 1)
        } finally {
            await runtime.finish()
        }
    })

    it('asks the GPU if it painted the pictures of a frame before the pixels go out', async () => {
        const painted = deferred<void>(), asked = vi.spyOn(await import('../src/stage/gpu-paint'), 'gpuPainted').mockReturnValue(painted.promise)
        let out = false
        const starting = startRuntime('ok', false, [packetOf([], true)]).then((runtime) => { out = true; return runtime })
        await expect.poll(() => asked.mock.calls.length).toBe(1)
        for (let i = 0; i < 20; i++) await setImmediate()
        expect(out).toBe(false)
        painted.resolve()
        const runtime = await starting
        runtime.readback.resolve([])
        await runtime.finish()
    })

    it('paints a frame again when only its light is another one', async () => {
        const light = (key: string): Frame['ops'][number] => ({
            kind: 'image', matrix: [1, 0, 0, 1, 0, 0], alpha: 1, blend: 'screen',
            image: { src: '', width: 2, height: 2, light: { key, width: 1, height: 1, field: Float32Array.of(1), color: [1, 1, 1], adds: true, gain: 1 } },
        })
        const runtime = await startRuntime('ok', false, [packetOf([light('a')]), packetOf([light('b')]), packetOf([]), packetOf([])])
        try {
            runtime.readback.resolve([])
            await expect.poll(() => runtime.uploads.length, { timeout: 2000, interval: 5 }).toBe(4)
            expect(runtime.headers.map((sent) => sent.get('x-frame-repeat'))).toEqual([null, null, null, '1'])
            expect(runtime.errors).toEqual([])
        } finally {
            await runtime.finish()
        }
    })

    it.each([false, true])('delivers a prepared frame with an unavailable browser source: %s', async unavailableSource => {
        let now = 100
        vi.spyOn(performance, 'now').mockImplementation(() => now)
        const runtime = await startRuntime('ok', unavailableSource)
        try {
            now += 50
            runtime.readback.resolve([])
            await expect.poll(() => runtime.uploads.length, { timeout: 2000, interval: 5 }).toBe(1)
            expect([...runtime.uploads[0]]).toEqual(Array(16).fill(23))
            expect(runtime.headers[0].get('x-bloom-ms')).toBe('0')
            expect(runtime.headers[0].get('x-readback-ms')).toBe('50')
            expect(runtime.errors).toEqual([])
            expect(runtime.pollAborted()).not.toBe(true)
            expect(runtime.closed).toHaveBeenCalledTimes(1)
        } finally {
            await runtime.finish()
        }
    })
})
