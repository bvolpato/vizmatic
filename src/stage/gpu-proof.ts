/**
 * What shows that the GPU did its work. A GPU that hangs, also by the fault of another program, drops work without an
 * error, and the pixels stay as they were. So each part of a picture leaves something that must be there at the end:
 *
 * - Each draw asks the GPU if one of its samples was drawn. The answer is made in the pass of the draw itself.
 * - One pixel of each part and of each sample is read two times, into two places of a buffer that do not have the same
 *   bytes. They have the same bytes only when both reads were done, after the draw.
 * - Work that has no answer, such as a clear, an upload or the smaller sizes of a texture, is done two times.
 *
 * On Metal, some hundred answers for a picture take longer than its meshes. There, each draw of a whole picture and each
 * pass of meshes is asked, nothing is done two times, and gpu-restarts.ts finds what another program made the GPU lose.
 */

import type { Meter } from './gpu-cost'

export interface ReadAs { readonly format: number; readonly type: number }

/** A draw that can have nothing to draw, such as a thing that is hidden, is drawn again for its answer for so many pictures. */
const LONG = 60

interface Asked { readonly key: string; readonly first: WebGLQuery; readonly second: WebGLQuery | null }

type Work = Record<string, (...args: unknown[]) => unknown>

/** The draws of a context. It stands between the painters and the context, so that no painter can forget it. */
export class Watch {
    /** Where the draws are noted now. */
    proofs: Proofs | null = null
    private readonly free: WebGLQuery[] = []
    /** The draws that had no samples, and in which picture that was. */
    private readonly empty = new Map<string, number>()
    private readonly ids = new WeakMap<WebGLProgram, number>()
    private programs = 0
    private pictures = 0
    private program: WebGLProgram | null = null
    private deep = true
    private func: number
    private colors: readonly boolean[] = [true, true, true, true]
    private readonly real: Work

    /** A pass has no answer yet. */
    private starts = true

    /** `each`: all draws are asked, and work with no answer is done two times. Without it, of the draws of meshes in one pass only the first one is asked. */
    constructor(readonly gl: WebGL2RenderingContext, private readonly each: boolean) {
        this.real = Object.getPrototypeOf(gl) as Work
        this.func = gl.LESS
        const own = gl as unknown as Work
        for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) own[name] = (...args) => this.draw(name, args)
        for (const name of ['clear', 'clearBufferfv', 'clearBufferiv', 'clearBufferuiv', 'clearBufferfi', 'generateMipmap', 'blitFramebuffer', 'texImage2D', 'texImage3D', 'texSubImage2D', 'texSubImage3D', 'bufferData', 'bufferSubData']) {
            own[name] = (...args) => {
                this.call(name, args)
                if (this.proofs && this.each && args[0] !== gl.PIXEL_PACK_BUFFER) this.call(name, args)
            }
        }
        // What a draw needs to know, without a question to the GPU.
        own.useProgram = (program) => { this.program = program as WebGLProgram | null; return this.call('useProgram', [program]) }
        own.bindFramebuffer = (...args) => { this.starts = true; return this.call('bindFramebuffer', args) }
        own.depthMask = (deep) => { this.deep = deep as boolean; return this.call('depthMask', [deep]) }
        own.depthFunc = (func) => { this.func = func as number; return this.call('depthFunc', [func]) }
        own.colorMask = (...colors) => { this.colors = colors as boolean[]; return this.call('colorMask', colors) }
    }

    /** A picture starts. */
    open(name: string): Proofs {
        this.pictures++
        return new Proofs(this, name)
    }

    private call(name: string, args: readonly unknown[]): unknown {
        return this.real[name]!.apply(this.gl, args as unknown[])
    }

    private draw(name: string, args: readonly unknown[]): void {
        const { gl, proofs } = this
        if (!proofs || !this.each && !this.starts && name !== 'drawArraysInstanced' && !(name === 'drawArrays' && args[2] === 3)) {
            this.call(name, args)
            return
        }
        this.starts = false
        let id = this.program ? this.ids.get(this.program) : 0
        if (id === undefined) this.ids.set(this.program!, id = ++this.programs)
        const key = proofs.keyOf(`${id} ${name} ${args.join()}`), at = this.empty.get(key)
        const first = this.ask(name, args)
        let second: WebGLQuery | null = null
        if (at !== undefined && this.pictures - at < LONG) {
            // It had no samples some pictures ago. Where it was drawn now, its own depths are there, and where it was not, they are not.
            this.call('colorMask', [false, false, false, false])
            this.call('depthMask', [false])
            if (this.deep) this.call('depthFunc', [this.func === gl.LESS ? gl.LEQUAL : this.func === gl.GREATER ? gl.GEQUAL : this.func])
            second = this.ask(name, args)
            this.call('colorMask', this.colors)
            this.call('depthMask', [this.deep])
            this.call('depthFunc', [this.func])
        }
        proofs.asked.push({ key, first, second })
    }

    private ask(name: string, args: readonly unknown[]): WebGLQuery {
        const { gl } = this, query = this.free.pop() ?? gl.createQuery()!
        gl.beginQuery(gl.ANY_SAMPLES_PASSED, query)
        this.call(name, args)
        gl.endQuery(gl.ANY_SAMPLES_PASSED)
        return query
    }

    /** The answers are there. */
    ready(asked: readonly Asked[]): boolean {
        const { gl } = this, last = asked[asked.length - 1]
        return last === undefined || gl.getQueryParameter(last.second ?? last.first, gl.QUERY_RESULT_AVAILABLE) as boolean
    }

    /**
     * 'lost': a draw was not done. 'again': a draw had no samples, and nobody knows if that is right. It is, when it has
     * none the next time too.
     */
    verdict(asked: readonly Asked[]): 'good' | 'again' | 'lost' {
        const { gl } = this, drawn = (query: WebGLQuery) => Boolean(gl.getQueryParameter(query, gl.QUERY_RESULT))
        let result: 'good' | 'again' | 'lost' = 'good'
        for (const { key, first, second } of asked) {
            if (drawn(first)) continue
            this.empty.set(key, this.pictures)
            if (!second) result = result === 'lost' ? 'lost' : 'again'
            else if (drawn(second)) result = 'lost'
        }
        if (this.empty.size > 20_000) for (const [key, at] of this.empty) if (this.pictures - at >= LONG) this.empty.delete(key)
        return result
    }

    release(asked: readonly Asked[]): void {
        for (const { first, second } of asked) this.free.push(first, ...(second ? [second] : []))
    }
}

/** What one picture left behind. */
export class Proofs {
    private static readonly MANY = 256
    private static readonly START = (() => {
        const start = new Uint8Array(Proofs.MANY * 32)
        for (let i = 0; i < Proofs.MANY; i++) start.fill(0xa5, i * 32, i * 32 + 16)
        return start
    })()
    /** The draws of the picture. */
    readonly asked: Asked[] = []
    /** What was drawn for this picture and is kept for the next ones. */
    readonly made: { key: unknown; name: string }[] = []
    private readonly buffers: WebGLBuffer[] = []
    private count = 0
    private seen = new Map<string, number>()
    /** How long the GPU had for it, to know if a draw takes too long. */
    readonly started = performance.now()
    fence: WebGLSync | null = null
    /** What the picture costs, when somebody asks. */
    meter: Meter | null = null

    constructor(readonly watch: Watch, readonly name: string) {}

    get draws(): number {
        return this.count
    }

    /** A sample starts. Its draws are those of the sample before it. */
    sample(): void {
        this.seen = new Map()
    }

    /** A draw by what it is, and by how many of these there were in the sample. */
    keyOf(what: string): string {
        const before = this.seen.get(what) ?? 0
        this.seen.set(what, before + 1)
        return `${what} ${before}`
    }

    /** Read a pixel of what is bound. */
    take({ format, type }: ReadAs): void {
        const { gl } = this.watch, at = this.count++ % Proofs.MANY
        if (at === 0) {
            const buffer = gl.createBuffer()!
            this.buffers.push(buffer)
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer)
            gl.bufferData(gl.PIXEL_PACK_BUFFER, Proofs.START, gl.STREAM_READ)
        } else gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffers[this.buffers.length - 1]!)
        for (const place of [0, 16]) gl.readPixels(0, 0, 1, 1, format, type, at * 32 + place)
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
    }

    /** Wait in place for the last read, and say if it was done. */
    last(): boolean {
        return this.same(this.buffers.length - 1, (this.count - 1) % Proofs.MANY, 1)
    }

    /** Every read was done. Ask when the GPU is done, or it waits in place. */
    read(): boolean {
        return this.buffers.every((_, i) => this.same(i, 0, Math.min(Proofs.MANY, this.count - i * Proofs.MANY)))
    }

    private same(buffer: number, from: number, count: number): boolean {
        const { gl } = this.watch, bytes = Uint8Array.from(Proofs.START.subarray(0, count * 32))
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffers[buffer]!)
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, from * 32, bytes)
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
        // How many bytes a read writes depends on the format. It writes one or more.
        for (let i = 0; i < count; i++) if (bytes[i * 32] !== bytes[i * 32 + 16]) return false
        return true
    }

    free(): void {
        const { gl } = this.watch
        this.watch.release(this.asked.splice(0))
        for (const buffer of this.buffers) gl.deleteBuffer(buffer)
        if (this.fence) gl.deleteSync(this.fence)
    }
}
