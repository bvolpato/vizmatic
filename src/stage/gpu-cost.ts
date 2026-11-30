/** What a GPU picture costs, for `vizmatic film --cost`. The page measures only when a job asks for it. */
import type { GpuPicture } from './gpu-picture'

/** The cost of one picture. Times are in milliseconds. */
export interface GpuPictureCost {
    readonly name: string
    readonly painter: string
    readonly width: number
    readonly height: number
    /** The samples of a pixel that were drawn, as the mean over the picture. */
    samples: number
    /** The samples that the picture asks for, and the most that a part of it can get. */
    readonly of: number
    most: number
    /** The page hands the work and the arrays to the GPU, without the time to compile programs. */
    submit: number
    /** Programs that were compiled for this picture, with the first draw of each. */
    compile: number
    /**
     * The GPU worked on it: from its first draw, or from the end of the picture before it, until it was done. Work of
     * other programs in that time is in it. Pictures that wait for each other, as in a render, keep the GPU at its speed.
     */
    gpu: number
    /** The copy of the pixels out of the GPU. */
    read: number
}

/** The cost of one job of the page. */
export interface GpuJobCost {
    /** Milliseconds: the page reads the job, builds the frame of a film that it compiled itself, and paints the marks and the bloom. */
    decode: number
    build: number
    paint: number
    /** The copy of the pixels of a whole frame out of the GPU. */
    read: number
    pictures: GpuPictureCost[]
}

/** The pictures of the job that starts now and asks for its cost. Null when it does not ask, and then nothing is measured. */
export const gpuCosts: { now: GpuPictureCost[] | null } = { now: null }

interface TimerQuery { readonly TIME_ELAPSED_EXT: number; readonly GPU_DISJOINT_EXT: number }

/** One query of the time can be open in a context. */
let timed = false
/** When the GPU was done with the last picture. */
let free = 0

/** Measures one picture. */
export class Meter {
    readonly cost: GpuPictureCost
    private readonly started = performance.now()
    private query: WebGLQuery | null = null
    private need: { buffer: WebGLBuffer; texels: number } | null = null

    /**
     * `timer`: the queries of the time are right. On Metal they are not: the passes of a picture are in a queue, each query
     * counts the time in the queue too, and one query around 16 passes of 150 ms in all said 1290 ms.
     */
    private constructor(private readonly gl: WebGL2RenderingContext, picture: GpuPicture, width: number, height: number, count: number, timer: boolean) {
        this.cost = { name: picture.name, painter: picture.painter, width, height, samples: count, of: count, most: count, submit: 0, compile: 0, gpu: 0, read: 0 }
        const ext = timer && !timed ? gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerQuery | null : null
        if (!ext) return
        this.query = gl.createQuery()
        gl.beginQuery(ext.TIME_ELAPSED_EXT, this.query!)
        timed = true
    }

    /** A meter, when a job asks for its cost. */
    static open(gl: WebGL2RenderingContext, picture: GpuPicture, width: number, height: number, count: number, timer: boolean): Meter | null {
        if (!gpuCosts.now) return null
        const meter = new Meter(gl, picture, width, height, count, timer)
        gpuCosts.now.push(meter.cost)
        return meter
    }

    compiled(ms: number): void {
        this.cost.compile += ms
    }

    /** The samples of each part are in the surface that is bound, in the red channel. */
    parts(width: number, height: number, most: number): void {
        const { gl } = this, buffer = gl.createBuffer()!
        this.cost.most = most
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer)
        gl.bufferData(gl.PIXEL_PACK_BUFFER, width * height * 16, gl.STREAM_READ)
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, 0)
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
        this.need = { buffer, texels: width * height }
    }

    /** The GPU has all of the work. */
    end(): void {
        if (this.query) {
            this.gl.endQuery(this.gl.getExtension('EXT_disjoint_timer_query_webgl2')!.TIME_ELAPSED_EXT as number)
            timed = false
        }
        this.cost.submit = Math.max(0, performance.now() - this.started - this.cost.compile)
    }

    /** The GPU is done. */
    done(): void {
        const now = performance.now()
        this.cost.gpu = Math.max(0, now - Math.max(this.started, free) - this.cost.compile)
        free = Math.max(free, now)
    }

    /** After all else, so that a question to the GPU does not count. */
    async close(): Promise<void> {
        const { gl } = this
        if (this.need) {
            const { buffer, texels } = this.need, values = new Float32Array(texels * 4)
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer)
            gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, values)
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
            gl.deleteBuffer(buffer)
            let sum = 0
            for (let i = 0; i < texels; i++) sum += values[i * 4]!
            this.cost.samples = sum / texels
        }
        if (!this.query) return
        for (let tries = 0; tries < 200 && !gl.getQueryParameter(this.query, gl.QUERY_RESULT_AVAILABLE); tries++) await new Promise((resolve) => setTimeout(resolve, 1))
        const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerQuery
        if (gl.getQueryParameter(this.query, gl.QUERY_RESULT_AVAILABLE) && !gl.getParameter(ext.GPU_DISJOINT_EXT)) this.cost.gpu = Number(gl.getQueryParameter(this.query, gl.QUERY_RESULT)) / 1e6
        gl.deleteQuery(this.query)
    }
}
