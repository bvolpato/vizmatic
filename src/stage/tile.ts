/**
 * A block of noise that is made one time and repeats with no seam. The GLSL of a picture reads it with `tile` and
 * `tileFbm`, in place of computing noise. Its random numbers are whole numbers, so another machine has the same bytes, but for
 * one step here and there where its rounding is another one.
 */
import type { Gpu } from './gpu-picture'

/** The texels on a side of the block. */
const SIDE = 128
/** The waves of `fbm` on a side. One of them is one unit of the author. */
const WAVES = 6
/** The noise in the block: its channel, its waves on a side, how strong it is, and where its random numbers start. */
const LAYERS = [[0, WAVES, 0.5, 11], [0, WAVES * 2, 0.25, 101], [0, WAVES * 4, 0.125, 211], [0, WAVES * 8, 0.0625, 307], [1, WAVES * 2, 1, 401], [3, WAVES * 4, 1, 503]] as const
const CELLS = WAVES * 2, CELLS_START = 601
/**
 * From a place of the author to the block, as the rows of a matrix. The block is askew, so that a flat side in it meets
 * the same place again only after more than two blocks, and then with a shift.
 */
const ASKEW = [[-0.3216, 0.7568, -0.569], [-0.5691, 0.3259, 0.755], [0.7568, 0.5666, 0.3259]].map((row) => row.map((v) => v / WAVES))
/** What a byte of each of the four numbers is: 0 is the first number, and 255 is the sum of the two. */
const LEAST = [-0.6, -1, 0, -1], RANGE = [1.2, 2, 0.6, 2]

// With few digits, a place far from 0 would be another one in the GLSL than in `tileAt`.
const list = (numbers: readonly number[]) => numbers.map((v) => v.toFixed(10)).join(', ')
/** The read of the block in GLSL, for a place and for how wide a pixel is there. A matrix of GLSL has columns. */
export const TILE_READ = `textureLod(vz_volume, mat3(${list([0, 1, 2].flatMap((c) => ASKEW.map((row) => row[c]!)))}) * p, log2(max(wide * ${(SIDE / WAVES).toFixed(4)}, 1e-6))) * vec4(${list(RANGE)}) + vec4(${list(LEAST)})`

/** One slice of the block. The same numbers are in `texel`. */
const BAKE = `#version 300 es
precision highp float;
precision highp int;
uniform float slice;
out vec4 color;
vec3 way(ivec3 c, int waves, int start) {
    uvec3 q = uvec3((c + waves) % waves + start) * uvec3(1597334673u, 3812015801u, 2798796415u);
    uint n = (q.x ^ q.y ^ q.z) * 2654435769u;
    n ^= n >> 15;
    return vec3(n & 1023u, (n >> 10) & 1023u, (n >> 20) & 1023u) * (2.0 / 1023.0) - 1.0;
}
float noise(vec3 at, int waves, int start) {
    vec3 p = at * float(waves), i = floor(p), f = p - i, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    float sum = 0.0;
    for (int k = 0; k < 8; k++) {
        ivec3 c = ivec3(k & 1, (k >> 1) & 1, k >> 2);
        vec3 w = mix(1.0 - u, u, vec3(c));
        sum += w.x * w.y * w.z * dot(way(ivec3(i) + c, waves, start), f - vec3(c));
    }
    return 1.3 * sum;
}
void main() {
    vec3 at = vec3(gl_FragCoord.xy, slice + 0.5) / ${SIDE}.0, p = at * ${CELLS}.0, i = floor(p), f = p - i;
    vec4 v = vec4(0.0);
${LAYERS.map(([channel, waves, strength, start]) => `    v[${channel}] += ${strength.toFixed(4)} * noise(at, ${waves}, ${start});\n`).join('')}    float first = 9.0, second = 9.0;
    for (int n = 0; n < 27; n++) {
        ivec3 c = ivec3(n % 3, n / 3 % 3, n / 9) - 1;
        vec3 d = vec3(c) + 0.5 + 0.5 * way(ivec3(i) + c, ${CELLS}, ${CELLS_START}) - f;
        float l = dot(d, d);
        if (l < first) { second = first; first = l; } else second = min(second, l);
    }
    v.z = (sqrt(second) - sqrt(first)) * 0.5;
    color = (v - vec4(${list(LEAST)})) / vec4(${list(RANGE)});
}`

const BLOCK = {}

/** The block as a texture, made one time for a context. Ask for it before you bind what you draw into. */
export function tileTexture(gpu: Gpu): WebGLTexture {
    const { gl } = gpu
    return gpu.keep(BLOCK, 'tile', () => {
        const made = gl.createTexture()!, framebuffer = gl.createFramebuffer()!
        gl.bindTexture(gl.TEXTURE_3D, made)
        gpu.parameters(gl.TEXTURE_3D, 'far', 'repeat')
        gl.texStorage3D(gl.TEXTURE_3D, 1 + Math.log2(SIDE), gl.RGBA8, SIDE, SIDE, SIDE)
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
        gl.viewport(0, 0, SIDE, SIDE)
        gl.disable(gl.BLEND)
        const program = gpu.program(BAKE).use()
        for (let slice = 0; slice < SIDE; slice++) {
            gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, made, 0, slice)
            program.set({ slice })
            gpu.fill(SIDE, SIDE, true)
        }
        gl.deleteFramebuffer(framebuffer)
        gl.bindTexture(gl.TEXTURE_3D, made)
        gl.generateMipmap(gl.TEXTURE_3D)
        return made
    }, SIDE ** 3 * 4 * 8 / 7, (made) => gl.deleteTexture(made))
}

// ── The same numbers in Node ────────────────────────────────────────────────

const mod = (v: number, n: number) => ((v % n) + n) % n

function way(x: number, y: number, z: number, waves: number, start: number): [number, number, number] {
    const n = Math.imul(Math.imul(mod(x, waves) + start, 1597334673) ^ Math.imul(mod(y, waves) + start, 3812015801) ^ Math.imul(mod(z, waves) + start, 2798796415), 2654435769), bits = n ^ (n >>> 15)
    return [(bits & 1023) * 2 / 1023 - 1, (bits >>> 10 & 1023) * 2 / 1023 - 1, (bits >>> 20 & 1023) * 2 / 1023 - 1]
}

const known = new Map<number, number[]>()

/** The four bytes of one texel of the block. */
function texel(at: readonly number[]): number[] {
    const key = (mod(at[2]!, SIDE) * SIDE + mod(at[1]!, SIDE)) * SIDE + mod(at[0]!, SIDE), before = known.get(key)
    if (before) return before
    const v = [0, 0, 0, 0]
    for (const [channel, waves, strength, start] of LAYERS) {
        const p = at.map((one) => (mod(one, SIDE) + 0.5) / SIDE * waves), i = p.map(Math.floor), f = p.map((one, k) => one - i[k]!), u = f.map((t) => t * t * t * (t * (t * 6 - 15) + 10))
        for (let k = 0; k < 8; k++) {
            const c = [k & 1, k >> 1 & 1, k >> 2], w = c.reduce((all, one, axis) => all * (one ? u[axis]! : 1 - u[axis]!), 1.3 * strength), g = way(i[0]! + c[0]!, i[1]! + c[1]!, i[2]! + c[2]!, waves, start)
            v[channel]! += w * (g[0] * (f[0]! - c[0]!) + g[1] * (f[1]! - c[1]!) + g[2] * (f[2]! - c[2]!))
        }
    }
    const p = at.map((one) => (mod(one, SIDE) + 0.5) / SIDE * CELLS), i = p.map(Math.floor)
    let first = 9, second = 9
    for (let n = 0; n < 27; n++) {
        const c = [n % 3 - 1, Math.floor(n / 3) % 3 - 1, Math.floor(n / 9) - 1], g = way(i[0]! + c[0]!, i[1]! + c[1]!, i[2]! + c[2]!, CELLS, CELLS_START)
        const l = c.reduce((sum, one, k) => sum + (i[k]! + one + 0.5 + 0.5 * g[k]! - p[k]!) ** 2, 0)
        if (l < first) { second = first; first = l } else second = Math.min(second, l)
    }
    v[2] = (Math.sqrt(second) - Math.sqrt(first)) * 0.5
    const bytes = v.map((one, k) => Math.max(0, Math.min(255, Math.round((one - LEAST[k]!) / RANGE[k]! * 255))))
    if (known.size > 100_000) known.clear()
    known.set(key, bytes)
    return bytes
}

/**
 * What `tile(p)` of the GLSL is at a place, for a thing of a film that stands on a ground from it: fbm, noise with 2 waves
 * in a unit, the distance to the edge of a cell, and noise with 4 waves in a unit.
 */
export function tileAt(p: readonly [x: number, y: number, z: number]): [fbm: number, noise: number, cells: number, fine: number] {
    if (!Array.isArray(p) || p.length !== 3 || !p.every((v) => Number.isFinite(v))) throw new Error(`tileAt: the place is ${JSON.stringify(p) ?? String(p)}. Give [x, y, z], as tile(vec3 p) has it in the GLSL`)
    const q = ASKEW.map((row) => (row[0]! * p[0] + row[1]! * p[1] + row[2]! * p[2]) * SIDE - 0.5), low = q.map(Math.floor), out = [0, 0, 0, 0]
    for (let corner = 0; corner < 8; corner++) {
        const b = [corner & 1, corner >> 1 & 1, corner >> 2], share = b.reduce((w, one, i) => w * (one ? q[i]! - low[i]! : 1 - q[i]! + low[i]!), 1)
        for (const [k, byte] of texel(low.map((one, i) => one + b[i]!)).entries()) out[k]! += share * (byte / 255 * RANGE[k]! + LEAST[k]!)
    }
    return out as ReturnType<typeof tileAt>
}
