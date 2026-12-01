/** Numbers of a grid as one texture with all its sizes: each place of a smaller one stands for four of the size before it, so that a far grid is at rest. */
import { numbers, type ShaderNumbers } from '../stage'
import { glsl } from './options'

/** Where each size is in the texture. The first one is at the left, and the smaller ones are above each other at its right. */
export class Pools {
    readonly levels: readonly { readonly w: number; readonly h: number; readonly x: number; readonly y: number }[]
    readonly width: number
    readonly height: number
    private last: { values: Float32Array; made: ShaderNumbers } | null = null

    /** `mix` puts the numbers of up to four places together. It gets a list of them, how many there are, and where to write. */
    constructor(readonly cols: number, readonly rows: number, readonly channels: number, readonly sheets: number, private readonly mix: (from: Float32Array, count: number, into: Float32Array, at: number) => void) {
        const levels = [{ w: cols, h: rows, x: 0, y: 0 }]
        for (let y = 0; levels[levels.length - 1]!.w > 1 || levels[levels.length - 1]!.h > 1;) { const { w, h } = levels[levels.length - 1]!, next = { w: Math.ceil(w / 2), h: Math.ceil(h / 2), x: cols, y }; levels.push(next); y += next.h }
        const tall = Math.max(rows, levels.slice(1).reduce((sum, { h }) => sum + h, 0)), wide = cols + (levels[1]?.w ?? 0)
        this.levels = levels
        this.across = Math.max(1, Math.min(sheets, Math.floor(4096 / wide)))
        this.width = wide * this.across
        this.height = tall * Math.ceil(sheets / this.across)
        this.tall = tall
        this.wide = wide
    }

    readonly across: number
    readonly tall: number
    readonly wide: number

    /** The texture of the numbers. The same numbers are the same texture, so a still picture is drawn one time. */
    texture(values: Float32Array): ShaderNumbers {
        const { cols, rows, channels, sheets, levels, width } = this
        if (this.last && this.last.values.length === values.length && values.every((v, i) => v === this.last!.values[i])) return this.last.made
        const out = new Float32Array(width * this.height * channels), four = new Float32Array(4 * channels)
        for (let s = 0; s < sheets; s++) {
            const x0 = s % this.across * this.wide, y0 = Math.floor(s / this.across) * this.tall, at = (l: number, i: number, j: number) => ((y0 + levels[l]!.y + j) * width + x0 + levels[l]!.x + i) * channels
            for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) for (let c = 0; c < channels; c++) out[at(0, i, j) + c] = values[((s * rows + j) * cols + i) * channels + c]!
            for (let l = 1; l < levels.length; l++) for (let j = 0; j < levels[l]!.h; j++) for (let i = 0; i < levels[l]!.w; i++) {
                let n = 0
                for (let k = 0; k < 4; k++) { const x = 2 * i + (k & 1), y = 2 * j + (k >> 1); if (x < levels[l - 1]!.w && y < levels[l - 1]!.h) { four.set(out.subarray(at(l - 1, x, y), at(l - 1, x, y) + channels), n * channels); n++ } }
                this.mix(four, n, out, at(l, i, j))
            }
        }
        this.last = { values: Float32Array.from(values), made: numbers(out, { size: [width, this.height], channels, smooth: false }) }
        return this.last.made
    }

    /** `vec4 name(ivec2 c, int l, int k)`: place `c` of size `l` of sheet `k`, for a texture `of`. `MOST_` is the last size. */
    glsl(name: string, of: string): string {
        const { wide, tall, across, levels } = this
        return `const int MOST_ = ${levels.length - 1};
        const float SIZES_ = ${glsl(levels.length - 1)};
        vec4 ${name}(ivec2 c, int l, int k) {
            l = min(l, MOST_);
            return texelFetch(${of}, ivec2(k % ${across} * ${wide} + ${this.list('x')}, k / ${across} * ${tall} + ${this.list('y')}) + clamp(c, ivec2(0), ivec2(${this.list('w')}, ${this.list('h')}) - 1), 0);
        }`
    }

    /** One read of the one sheet of a texture. */
    read(of: string, c: string, l: string): string {
        return `texelFetch(${of}, ivec2(${this.list('x', l)}, ${this.list('y', l)}) + clamp(${c}, ivec2(0), ivec2(${this.list('w', l)}, ${this.list('h', l)}) - 1), 0)`
    }

    private list(key: 'x' | 'y' | 'w' | 'h', l = 'l'): string {
        return `int[${this.levels.length}](${this.levels.map((one) => one[key]).join(', ')})[${l}]`
    }
}
