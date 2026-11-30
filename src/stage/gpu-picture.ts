/**
 * Pictures that a GPU draws, pixel by pixel.
 *
 * Such a picture is a leaf of the draw list, like any picture: an `ImageOp` whose image has a `gpu`. It is plain data,
 * so it goes to the page of an export as it is. A painter draws it: `PAINTERS` in gpu-painters.ts has the painters by
 * their names. This file has what all painters share: what a picture is, the context with its programs and textures,
 * the samples of a pixel, and what becomes of the light at the end.
 *
 * - A painter gives plain light: linear, with no limit at 1, with its alpha multiplied in.
 * - A picture is drawn one time for each sample. The samples of a pixel differ in their place in the pixel, in their
 *   place on the lens and in their time, so edges, focus and motion blur come from one sum.
 * - The sum gets its exposure, its tone and its dither one time, at the end.
 * - A picture is drawn for the pixels of the output, through any zoom and turn of the camera, so nothing scales it.
 *
 * This file loads in Node too, where nothing calls the GPU.
 */
import type { DrawOp } from './display'
import type { Rgba } from './color'
import { invert, mul, type Bounds, type Mat } from './geometry'
import { Meter } from './gpu-cost'
import { Proofs, Watch, type ReadAs } from './gpu-proof'
import { grain } from './light-picture'

// ── What a picture is ───────────────────────────────────────────────────────

/** A picture that a GPU draws. All of it is plain data: numbers, strings, lists, objects and typed arrays. */
export interface GpuPicture<D = unknown> {
    /** The name of its painter in `PAINTERS`. */
    readonly painter: string
    /** Two pictures with one key have the same light, so a frame with the same key is not drawn again. */
    readonly key: string
    /** What a message calls it, such as `shader 'night'`. */
    readonly name: string
    /** Its size in its own coordinates, which are stage units. Its middle is at 0, 0 and y goes down. */
    readonly width: number
    readonly height: number
    /**
     * What the painter needs. A typed array in it must not change after that, and the same array in the next picture is
     * the same content: the page of an export keeps large arrays, and a painter keeps their textures, by the array.
     */
    readonly data: D
    readonly develop: Develop
    /** The samples of a pixel: in a film, and in a draft. */
    readonly samples: { readonly film: number; readonly draft: number }
    /** Parts of the picture get as many samples as their noise needs, from `least` to `most`, for an error of `error` on a screen from 0 to 1. */
    readonly adapts?: { readonly least: number; readonly most: number; readonly error: number }
    /** The part of the samples that this picture is, in an export that blurs motion from several pictures. */
    readonly part?: GpuPart
    /** The seed of the noise of its samples, such as the number of the frame. Equal seeds give equal noise. */
    readonly seed: number
    /** Drawings of the stage, and images in them. `view.layer(n)` gives their textures. */
    readonly layers?: readonly GpuLayer[]
}

/** A drawing of the stage as a texture of a picture. */
export interface GpuLayer {
    readonly ops: readonly DrawOp[]
    /** The part of the stage that it shows, in stage units. */
    readonly box: Bounds
    /** The size of the texture in texels. */
    readonly width: number
    readonly height: number
    readonly dark: boolean
}

/** One of several pictures of one moment, whose mean is the motion blur of an export. */
export interface GpuPart {
    readonly index: number
    readonly of: number
    /** The time in seconds that each of them covers. */
    readonly open: number
}

/** What becomes of the light. */
export interface Develop {
    /**
     * 'film' has the contrast of a film, keeps the hue of a bright light, and lets it go to white in the end.
     * 'neutral' keeps the colors of a picture that is not brighter than the screen. 'plain' changes nothing under 1.
     */
    readonly tone: 'film' | 'neutral' | 'plain'
    /** How much light there is, as a factor. Defaults to 1. */
    readonly exposure?: number
    /** Write with a power of 1 / 2.2 in place of the curve of sRGB, for a picture whose colors were read with 2.2. */
    readonly gamma?: boolean
    /** How much of the light a lens spreads around bright things, from 0 to 1. Defaults to 0. */
    readonly glare?: number
    /** How dark the corners are, from 0 to 1. Defaults to 0. */
    readonly vignette?: number
    /** How much grain there is, from 0 to 1. Defaults to 0. */
    readonly grain?: number
}

/** How much work a picture may be: the frame of a film, one of a draft, or one of a preview that plays. */
export type GpuQuality = 'film' | 'draft' | 'live'

/** The pixels to draw. */
export interface GpuShot {
    readonly width: number
    readonly height: number
    /** From the coordinates of the picture to the pixels, with x to the right and y down. The first pixel is from 0 to 1. */
    readonly matrix: Mat
    readonly quality: GpuQuality
    /** Each color keeps this part, and the rest is the backdrop, as the light of a film dims a picture. */
    readonly dim?: number
    readonly backdrop?: Rgba
    /** Set to false to round the colors with no noise. */
    readonly dither?: boolean
}

/** What a painter needs to know about one sample. */
export interface GpuView {
    /** The pixels of the target. */
    readonly width: number
    readonly height: number
    /** From pixels to the coordinates of the picture, with the place of the sample in the pixel: `at = matrix * (x, y)`, where x and y are the middle of a pixel, from the left and from the top. */
    readonly matrix: Mat
    /** The same from the coordinates of the picture to pixels, for a painter that draws triangles. */
    readonly toPixels: Mat
    /** The pixels of the target in one unit of the picture. */
    readonly scale: number
    /** The size of the picture, in its own coordinates. */
    readonly size: readonly [width: number, height: number]
    /** Which sample this is, of how many, in this picture. */
    readonly index: number
    readonly count: number
    /** The place on the lens, in a circle of radius 1. With one sample, it is the middle. */
    readonly lens: readonly [number, number]
    /** The time of the sample, from 0 when the shutter opens to 1 when it closes. */
    readonly shutter: number
    /** Four numbers from 0 to 1, for random numbers of a painter. Add the noise of the pixel and take the fraction. */
    readonly random: readonly [number, number, number, number]
    /** Where the tile of noise starts in this picture, in pixels. See `NOISE_GLSL`. */
    readonly noise: readonly [number, number]
    readonly quality: GpuQuality
    /** What a message calls the picture. */
    readonly name: string
    /** A drawing of `layers` as a texture of light, with its alpha multiplied in. Its first row is the top. */
    readonly layer: (index: number) => WebGLTexture
}

/** Where a painter adds the light of one sample. */
export interface GpuTarget {
    readonly width: number
    readonly height: number
    /** Bind it, with a blend that adds. Call it before the last pass, whose output is `vec4(light * alpha, alpha)`. */
    begin(): void
    /** Some pixels have fewer samples than others. A surface for what is seen then needs a depth, and `skip` before it is drawn into. */
    readonly skips: boolean
    /** Leave out the pixels that have all of their samples, in what is drawn now into a surface with a depth. */
    skip(surface: GpuSurface): void
}

/** The pixels of a side of a part of a picture with a number of samples of its own. */
const TILE = 8

/**
 * A painter of pictures. `draw` adds the light of one sample. The state of the context at its start: no blend, no depth
 * test, no culling, no scissor, all color channels, no program and no vertex array. It may leave any state behind.
 */
export interface GpuPainter<D = unknown> {
    draw(gpu: Gpu, target: GpuTarget, view: GpuView, data: D): void
}

/** An error in the picture of an author. It stops the film with its message. */
export class GpuPictureError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'GpuPictureError'
    }
}

/** A page that cannot draw a picture. An image that has `pixels` too is then drawn from them. */
export class GpuMissingError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'GpuMissingError'
    }
}

// ── Samples ─────────────────────────────────────────────────────────────────

/** A picture of fewer pixels than this has more than one sample while a preview plays. */
const FEW = 600_000

/** A picture at rest in a preview is as good as in a draft. A large one that plays has no time for more than one sample. */
export function sampleCount(picture: GpuPicture, quality: GpuQuality, pixels = Infinity): number {
    const all = quality === 'film' ? picture.samples.film : quality === 'draft' ? picture.samples.draft : pixels < FEW ? Math.min(4, picture.samples.draft) : 1
    return Math.max(1, Math.ceil(all / (picture.part?.of ?? 1)))
}

const fract = (x: number) => x - Math.floor(x)
/** A number from 0 to 1 with the mean place at 0, that has more in the middle than at the ends. */
const tent = (u: number) => (u < 0.5 ? Math.sqrt(2 * u) - 1 : 1 - Math.sqrt(2 - 2 * u))
/** How far from the middle of a pixel a sample can be. Over half a pixel, an edge is as smooth as in a photograph. */
const REACH = 0.8

const orders = new Map<number, readonly number[]>()
/**
 * The order of the samples of a picture whose parts have numbers of samples of their own: the first 2, 4, 6 and so on are
 * spread over the pixel, the lens, the time and the random numbers as all of them are.
 */
export function orderOf(count: number): readonly number[] {
    let made = orders.get(count)
    if (made) return made
    const all = Array.from({ length: count }, (_, index) => {
        const { jitter, lens, shutter, random } = samplePlace(index, count, undefined)
        return { index, turn: fract(Math.atan2(lens[1], lens[0]) / (2 * Math.PI)), flat: [jitter[0] / (2 * REACH) + 0.5, jitter[1] / (2 * REACH) + 0.5, lens[0] ** 2 + lens[1] ** 2, shutter, ...random] }
    })
    /** How far some samples are from an even spread. */
    const uneven = (own: typeof all): number => {
        let sum = 0
        for (let d = 0; d < 8; d++) {
            const values = own.map((one) => one.flat[d]!).sort((p, q) => p - q)
            sum += values.reduce((far, value, k) => far + (value - (k + 0.5) / own.length) ** 2, 0) / own.length * (d < 4 ? 2 : 1)
        }
        const turns = own.map((one) => one.turn).sort((p, q) => p - q)
        for (let k = 0; k < turns.length; k++) sum += 0.5 * (fract(turns[(k + 1) % turns.length]! - turns[k]! + 1) - 1 / turns.length) ** 2
        return sum
    }
    const left = new Set(all), order: typeof all = []
    while (left.size > 0) {
        // The best group of four of many, and in it the best two first.
        const rest = [...left], size = Math.min(4, rest.length)
        let best: typeof all = rest.slice(0, size), least = Infinity
        for (let k = 0; k < 4000 && rest.length > size; k++) {
            const own = new Set<(typeof all)[number]>()
            for (let j = 0; own.size < size; j++) own.add(rest[Math.floor(fract((k * 4 + own.size) * 0.6180339887 + j * 0.7548776662 + k * 0.1234567) * rest.length)]!)
            const bad = uneven([...own])
            if (bad < least) [best, least] = [[...own], bad]
        }
        let pair = best, apart = Infinity
        for (let i = 0; i < best.length; i++) for (let j = i + 1; j < best.length; j++) {
            const bad = uneven([best[i]!, best[j]!])
            if (bad < apart) [pair, apart] = [[best[i]!, best[j]!, ...best.filter((_, n) => n !== i && n !== j)], bad]
        }
        order.push(...pair)
        for (const one of pair) left.delete(one)
    }
    orders.set(count, made = order.map(({ index }) => index))
    return made
}

/** The place of a sample in its pixel, on the lens and in time. `adapts`: not all pixels have all samples, and the first ones are for all. */
export function sampleAt(index: number, count: number, part: GpuPart | undefined, adapts = false): ReturnType<typeof samplePlace> {
    return samplePlace(adapts ? orderOf(count)[index]! : index, count, part)
}

function samplePlace(index: number, count: number, part: GpuPart | undefined): { jitter: [number, number]; lens: [number, number]; shutter: number; random: [number, number, number, number] } {
    const of = part?.of ?? 1, n = (part?.index ?? 0) + index * of, all = count * of
    const random: [number, number, number, number] = [fract(0.5 + n * 0.8566748838545029), fract(0.5 + n * 0.7338918566271260), fract(0.5 + n * 0.6287067210378087), fract(0.5 + n * 0.5385972572236101)]
    if (all === 1) return { jitter: [0, 0], lens: [0, 0], shutter: 0.5, random }
    const x = fract(0.5 + n * 0.7548776662466927), y = fract(0.5 + n * 0.5698402909980532)
    // The lens is a sunflower. Each part of an export has seeds of all of it, and the time is not in step with the ring.
    const turn = n * 2.399963229728653, out = Math.sqrt((n + 0.5) / all)
    return { jitter: [tent(x) * REACH, tent(y) * REACH], lens: [Math.cos(turn) * out, Math.sin(turn) * out], shutter: (stride(index, count) + 0.5) / count, random }
}

const scaleOf = (m: Mat) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))

/** The numbers from 0 to count, each one time, with neighbors far apart. */
function stride(index: number, count: number): number {
    let step = Math.max(1, Math.round(count * 0.381966))
    const common = (a: number, b: number): number => (b === 0 ? a : common(b, a % b))
    while (common(step, count) > 1) step++
    return index * step % count
}

// ── GLSL for all painters ───────────────────────────────────────────────────

/** A vertex shader for one triangle that fills the target. `gpu.fill` draws it. */
export const FILL_VERTEX = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0), 0.0, 1.0); }`

/**
 * Noise of a pixel, with its error in fine grain. `vz_tile(vz_grain, pixel + start)` is from 0 to 1 and the same for each
 * sample, so `fract(random + vz_tile(...))` is spread over the samples of each pixel.
 */
export const NOISE_GLSL = `
float vz_tile(highp sampler2D tile, ivec2 p) { return texelFetch(tile, p & 63, 0).r; }
`

/** From light to what a screen shows, and back. */
export const SCREEN_GLSL = `
vec3 vz_toScreen(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
vec3 vz_fromScreen(vec3 c) { return mix(c / 12.92, pow((max(c, 0.0) + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
`

/** The tones of `Develop`. */
export const TONE_GLSL = `
vec3 vzToLab(vec3 c) {
    vec3 m = pow(max(vec3(0.0), vec3(dot(c, vec3(0.4122214708, 0.5363325363, 0.0514459929)), dot(c, vec3(0.2119034982, 0.6806995451, 0.1073969566)), dot(c, vec3(0.0883024619, 0.2817188376, 0.6299787005)))), vec3(1.0 / 3.0));
    return vec3(dot(m, vec3(0.2104542553, 0.7936177850, -0.0040720468)), dot(m, vec3(1.9779984951, -2.4285922050, 0.4505937099)), dot(m, vec3(0.0259040371, 0.7827717662, -0.8086757660)));
}
vec3 vzFromLab(vec3 c) {
    vec3 m = vec3(c.x + 0.3963377774 * c.y + 0.2158037573 * c.z, c.x - 0.1055613458 * c.y - 0.0638541728 * c.z, c.x - 0.0894841775 * c.y - 1.2914855480 * c.z);
    m = m * m * m;
    return vec3(dot(m, vec3(4.0767416621, -3.3077115913, 0.2309699292)), dot(m, vec3(-1.2684380046, 2.6097574011, -0.3413193965)), dot(m, vec3(-0.0041960863, -0.7034186147, 1.7076147010)));
}
// The curve of a film: the fit of Narkowicz to ACES.
float vzCurve(float x) { return clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 vzFilm(vec3 c) {
    c = max(c, 0.0);
    float peak = max(c.r, max(c.g, c.b));
    if (peak < 1e-6) return vec3(0.0);
    // The curve of the brightest channel keeps the hue. A light that is far brighter than the screen goes to white on its way.
    vec3 kept = c / peak * vzCurve(peak), each = vec3(vzCurve(c.r), vzCurve(c.g), vzCurve(c.b));
    float over = 0.035 * peak * sqrt(peak), white = over / (over + 1.0);
    vec3 lab = vzToLab(mix(kept, each, 0.22));
    lab.yz *= 1.0 - white;
    lab.x = mix(lab.x, 1.0, white * white);
    return clamp(vzFromLab(lab), 0.0, 1.0);
}
// The PBR neutral curve of Khronos.
vec3 vzNeutral(vec3 c) {
    float low = min(c.r, min(c.g, c.b)), off = low < 0.08 ? low - 6.25 * low * low : 0.04;
    c -= off;
    float peak = max(c.r, max(c.g, c.b));
    if (peak < 0.76) return c;
    float next = 1.0 - 0.0576 / (peak - 0.52);
    return mix(c * next / peak, vec3(next), 1.0 - 1.0 / (0.15 * (peak - next) + 1.0));
}
`

const PLAIN_COPY = `#version 300 es
precision highp float;
uniform highp sampler2D source;
out vec4 color;
void main() { color = texelFetch(source, ivec2(gl_FragCoord.xy), 0); }`

/** The first row of a picture of the page is its top, and it stays the first row of the texture. */
const COPY = `#version 300 es
precision highp float;
uniform highp sampler2D source;
out vec4 color;
void main() { vec4 c = texelFetch(source, ivec2(gl_FragCoord.xy), 0); color = vec4(c.rgb * c.a, c.a); }`

const START = `#version 300 es
precision highp float;
uniform highp sampler2D source;
uniform float part;
out vec4 color;
void main() { color = min(texelFetch(source, ivec2(gl_FragCoord.xy), 0) * part, 60000.0); }`

const SMALLER = `#version 300 es
precision highp float;
uniform highp sampler2D source;
uniform vec2 size;
uniform float part;
uniform bool first;
out vec4 color;
vec3 at(vec2 p, vec2 d) {
    vec3 c = texture(source, (p + d) / size).rgb * part;
    return first ? c / (1.0 + max(c.r, max(c.g, c.b)) / 64.0) : c;
}
void main() {
    vec2 p = gl_FragCoord.xy * 2.0;
    vec3 c = at(p, vec2(0)) * 0.125;
    c += (at(p, vec2(-2, -2)) + at(p, vec2(2, -2)) + at(p, vec2(-2, 2)) + at(p, vec2(2, 2))) * 0.03125;
    c += (at(p, vec2(0, -2)) + at(p, vec2(-2, 0)) + at(p, vec2(2, 0)) + at(p, vec2(0, 2))) * 0.0625;
    c += (at(p, vec2(-1, -1)) + at(p, vec2(1, -1)) + at(p, vec2(-1, 1)) + at(p, vec2(1, 1))) * 0.125;
    color = vec4(c, 1.0);
}`

const LARGER = `#version 300 es
precision highp float;
uniform highp sampler2D source;
uniform highp sampler2D under;
uniform vec2 size;
uniform float part;
out vec4 color;
vec3 at(vec2 p, vec2 d) { return texture(source, (p + d) / size).rgb; }
void main() {
    vec2 p = gl_FragCoord.xy * 0.5;
    vec3 c = at(p, vec2(0)) * 4.0 + (at(p, vec2(-1, 0)) + at(p, vec2(1, 0)) + at(p, vec2(0, -1)) + at(p, vec2(0, 1))) * 2.0 + at(p, vec2(-1, -1)) + at(p, vec2(1, -1)) + at(p, vec2(-1, 1)) + at(p, vec2(1, 1));
    color = vec4(mix(texelFetch(under, ivec2(gl_FragCoord.xy), 0).rgb, c / 16.0, part), 1.0);
}`

const DEVELOP = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D source;
uniform highp sampler2D spread;
uniform highp sampler2D vz_grain;
uniform vec2 size;
uniform float part, exposure, glare, vignette, grain, dim, scale;
uniform int tone;
uniform vec3 backdrop;
uniform vec3 toX, toY;
uniform vec2 half_;
uniform ivec2 noise;
uniform bool flip, straight, rounded, gamma;
out vec4 color;
${NOISE_GLSL}${SCREEN_GLSL}${TONE_GLSL}
float random(vec2 p) {
    uvec2 q = uvec2(ivec2(floor(p))) * uvec2(1597334673u, 3812015801u);
    uint n = (q.x ^ q.y) * 1597334673u;
    return float(n ^ (n >> 16)) / 4294967295.0;
}
void main() {
    ivec2 p = ivec2(gl_FragCoord.xy);
    if (flip) p.y = int(size.y) - 1 - p.y;
    vec2 above = vec2(float(p.x) + 0.5, size.y - float(p.y) - 0.5);
    vec4 sum = texelFetch(source, p, 0) * part;
    float alpha = clamp(sum.a, 0.0, 1.0);
    vec3 light = sum.rgb;
    if (glare > 0.0) light = mix(light, texture(spread, (vec2(p) + 0.5) / size).rgb * alpha, glare);
    if (alpha > 0.0) light /= alpha;
    vec2 at = vec2(dot(toX, vec3(above, 1.0)), dot(toY, vec3(above, 1.0)));
    // How much of the pixel the picture covers, so that its own edge is smooth.
    vec2 room = (half_ - abs(at)) * scale + 0.5;
    alpha *= clamp(room.x, 0.0, 1.0) * clamp(room.y, 0.0, 1.0);
    float away = dot(at, at) / dot(half_, half_);
    light *= exposure * (1.0 - vignette * smoothstep(0.1, 1.15, away));
    light = tone == 2 ? vzFilm(light) : tone == 1 ? vzNeutral(light) : light;
    vec3 shown = gamma ? pow(clamp(light, 0.0, 1.0), vec3(1.0 / 2.2)) : vz_toScreen(light);
    if (grain > 0.0) {
        // Grain is as large on each screen: a little more than a unit of the stage.
        vec2 g = (at + half_) * 0.8 + vec2(noise) * 7.0, c = floor(g), f = smoothstep(0.0, 1.0, g - c);
        float n = mix(mix(random(c), random(c + vec2(1, 0)), f.x), mix(random(c + vec2(0, 1)), random(c + vec2(1, 1)), f.x), f.y) + random(g * 1.9 + 31.0) - 1.0;
        float bright = dot(shown, vec3(0.2126, 0.7152, 0.0722));
        shown += n * grain * 0.16 * (0.25 + 1.5 * sqrt(max(bright, 0.0))) * (1.0 - bright * 0.8);
    }
    shown = mix(backdrop, clamp(shown, 0.0, 1.0), dim);
    vec3 written = straight ? shown : shown * alpha;
    if (rounded) {
        ivec2 q = ivec2(above) + noise;
        vec3 fine = vec3(vz_tile(vz_grain, q), vz_tile(vz_grain, q + ivec2(13, 29)), vz_tile(vz_grain, q + ivec2(51, 43)));
        // Two values of the tile make a triangle, whose error is the same for each level. A whole level stays as it is.
        vec3 more = vec3(vz_tile(vz_grain, q + ivec2(37, 17)), vz_tile(vz_grain, q + ivec2(5, 47)), vz_tile(vz_grain, q + ivec2(23, 7)));
        vec3 level = written * 255.0, near = floor(level + 0.5);
        written = mix(floor(level + 0.5 + (fine + more - 1.0) * 0.75), near, vec3(lessThan(abs(level - near), vec3(0.004)))) / 255.0;
        alpha = floor(alpha * 255.0 + 0.5) / 255.0;
        if (!straight) written = min(written, vec3(alpha));
    }
    color = alpha > 0.0 ? vec4(clamp(written, 0.0, 1.0), alpha) : vec4(0.0);
}`

/** How much noise each part has: the difference of two halves of the first samples, as a screen shows it. */
const NOISE_OF_PART = `#version 300 es
precision highp float;
uniform highp sampler2D half_, all;
uniform float count, exposure;
uniform int tone;
uniform ivec2 size;
out vec4 color;
${TONE_GLSL}
vec3 shown(vec3 c) { c *= exposure; c = tone == 2 ? vzFilm(c) : tone == 1 ? vzNeutral(c) : clamp(c, 0.0, 1.0); return sqrt(c); }
void main() {
    ivec2 corner = ivec2(gl_FragCoord.xy) * ${TILE};
    float sum = 0.0, plain = 0.0, n = 0.0, edge = 0.0;
    for (int j = 0; j < ${TILE}; j++) for (int i = 0; i < ${TILE}; i++) {
        ivec2 p = corner + ivec2(i, j);
        if (p.x >= size.x || p.y >= size.y) continue;
        vec4 a = texelFetch(half_, p, 0), b = texelFetch(all, p, 0) - a;
        a *= 2.0 / count;
        b *= 2.0 / count;
        vec3 d = shown(a.rgb) - shown(b.rgb);
        float e = max(dot(d * d, vec3(0.2126, 0.7152, 0.0722)), (a.a - b.a) * (a.a - b.a));
        sum += e;
        plain += sqrt(e);
        n += 1.0;
        vec3 own = shown(texelFetch(all, p, 0).rgb / count), right = shown(texelFetch(all, min(p + ivec2(1, 0), size - 1), 0).rgb / count), below = shown(texelFetch(all, min(p + ivec2(0, 1), size - 1), 0).rgb / count);
        edge = max(edge, max(length(own - right), length(own - below)));
    }
    n = max(n, 1.0);
    // The share of the pixels that have the noise: an edge has few of them, and what is out of focus or moves has many.
    float wide = plain * plain / max(sum * n, 1e-12);
    color = vec4(sum / n, sum / n * smoothstep(0.15, 0.4, wide), edge, 1.0);
}`

/** How many samples each part gets, over 256. */
const SAMPLES_OF_PART = `#version 300 es
precision highp float;
uniform highp sampler2D noise;
uniform float first, least, most, error;
out vec4 color;
void main() {
    ivec2 p = ivec2(gl_FragCoord.xy), last = textureSize(noise, 0) - 1;
    float v = 0.0;
    // Noise that is beside a part is in it in the next frame.
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) v = max(v, texelFetch(noise, clamp(p + ivec2(i, j), ivec2(0), last), 0).r * (i == 0 && j == 0 ? 1.0 : i == 0 || j == 0 ? 0.8 : 0.6));
    // What moves a lot is farther away in the next sample.
    for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) v = max(v, texelFetch(noise, clamp(p + ivec2(i, j), ivec2(0), last), 0).g * exp(-0.5 * float(i * i + j * j)));
    // The difference of two means of half of the first samples has this error for one sample.
    float one = sqrt(v * first * 0.25), need = one * one / (error * error), edge = 0.0;
    // All pixels of an edge have the same samples, so it can look as if it had no noise. A strong one needs many.
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) edge = max(edge, texelFetch(noise, clamp(p + ivec2(i, j), ivec2(0), last), 0).b);
    need = ceil(max(need, min(32.0, 0.2 * edge / error)) / 2.0) * 2.0;
    need = clamp(need, least, most);
    // The parts at the left have all of them, so that each draw of a sample draws something.
    if (p.x == 0) need = most;
    color = vec4(need, 0.0, 0.0, 1.0);
}`

const SKIP_DONE = `#version 300 es
precision highp float;
uniform highp sampler2D need;
void main() { gl_FragDepth = texelFetch(need, ivec2(gl_FragCoord.xy) / ${TILE}, 0).r / 4096.0; }`

/** The sum over how many samples each pixel has. */
const MEAN_OF_PART = `#version 300 es
precision highp float;
uniform highp sampler2D sum, need;
out vec4 color;
void main() { color = texelFetch(sum, ivec2(gl_FragCoord.xy), 0) / texelFetch(need, ivec2(gl_FragCoord.xy) / ${TILE}, 0).r; }`

// ── The context ─────────────────────────────────────────────────────────────

type Value = number | boolean | ArrayLike<number>

/** A program with its uniforms. `set` takes numbers and lists of numbers, and the type comes from the program. */
export class GpuProgram {
    private readonly uniforms = new Map<string, { at: WebGLUniformLocation; type: number; size: number }>()
    private readonly units = new Map<string, number>()

    constructor(private readonly gl: WebGL2RenderingContext, readonly program: WebGLProgram) {
        const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number
        for (let i = 0; i < count; i++) {
            const info = gl.getActiveUniform(program, i)!, at = gl.getUniformLocation(program, info.name)
            if (at) this.uniforms.set(info.name.replace(/\[0\]$/, ''), { at, type: info.type, size: info.size })
        }
    }

    use(): this {
        this.gl.useProgram(this.program)
        return this
    }

    has(name: string): boolean {
        return this.uniforms.has(name)
    }

    /** Set uniforms of the program in use. A name that the program does not use is left out. */
    set(values: Readonly<Record<string, Value>>): this {
        for (const name in values) {
            const uniform = this.uniforms.get(name)
            if (uniform) this.setOne(uniform, values[name]!)
        }
        return this
    }

    private setOne({ at, type, size }: { at: WebGLUniformLocation; type: number; size: number }, value: Value): void {
        const gl = this.gl, list = typeof value === 'object'
        const floats = () => (value instanceof Float32Array ? value : Float32Array.from(value as ArrayLike<number>)), ints = () => Int32Array.from(list ? (value as ArrayLike<number>) : [Number(value)])
        switch (type) {
            case gl.FLOAT: if (list && size > 1) gl.uniform1fv(at, floats()); else gl.uniform1f(at, list ? (value as ArrayLike<number>)[0]! : Number(value)); break
            case gl.FLOAT_VEC2: gl.uniform2fv(at, floats()); break
            case gl.FLOAT_VEC3: gl.uniform3fv(at, floats()); break
            case gl.FLOAT_VEC4: gl.uniform4fv(at, floats()); break
            case gl.FLOAT_MAT2: gl.uniformMatrix2fv(at, false, floats()); break
            case gl.FLOAT_MAT3: gl.uniformMatrix3fv(at, false, floats()); break
            case gl.FLOAT_MAT4: gl.uniformMatrix4fv(at, false, floats()); break
            case gl.INT_VEC2: case gl.BOOL_VEC2: gl.uniform2iv(at, ints()); break
            case gl.INT_VEC3: case gl.BOOL_VEC3: gl.uniform3iv(at, ints()); break
            case gl.INT_VEC4: case gl.BOOL_VEC4: gl.uniform4iv(at, ints()); break
            case gl.UNSIGNED_INT: gl.uniform1uiv(at, Uint32Array.from(list ? (value as ArrayLike<number>) : [Number(value)])); break
            default: gl.uniform1iv(at, ints())
        }
    }

    /** Bind textures to samplers of the program in use. */
    textures(textures: Readonly<Record<string, WebGLTexture>>, target: number = this.gl.TEXTURE_2D): this {
        const gl = this.gl
        for (const name in textures) {
            const uniform = this.uniforms.get(name)
            if (!uniform) continue
            let unit = this.units.get(name)
            if (unit === undefined) this.units.set(name, unit = this.units.size)
            gl.activeTexture(gl.TEXTURE0 + unit)
            gl.bindTexture(target, textures[name]!)
            gl.uniform1i(uniform.at, unit)
        }
        return this
    }
}

export type GpuFormat = 'rgba8' | 'r16f' | 'rg16f' | 'rgba16f' | 'r32f' | 'rg32f' | 'rgba32f' | 'r32ui' | 'rg32ui' | 'rgba32ui'

/** Textures to draw into. */
export interface GpuSurface {
    readonly width: number
    readonly height: number
    readonly formats: readonly GpuFormat[]
    readonly framebuffer: WebGLFramebuffer
    readonly textures: readonly WebGLTexture[]
    readonly depth: WebGLTexture | null
}

export interface GpuTextureOptions {
    readonly width: number
    readonly height: number
    /** A 3D texture has a depth. */
    readonly depth?: number
    /** From 1 to 4. Defaults to what the length of the array says. */
    readonly channels?: number
    /** 'near' reads one texel, 'smooth' mixes the nearest ones, and 'far' also has smaller sizes. Defaults to 'smooth'. */
    readonly filter?: 'near' | 'smooth' | 'far'
    /** What is outside of it: its edge, or the same again. Defaults to 'edge'. */
    readonly outside?: 'edge' | 'repeat'
    /** The bytes are colors of a screen. The texture gives their light. */
    readonly screen?: boolean
}

type GpuArray = Float32Array | Uint8Array | Uint8ClampedArray | Uint16Array | Uint32Array | Int32Array

interface Kept { value: unknown; bytes: number; free: (value: never) => void; used: number; key: unknown; name: string }

/** The bytes that textures and buffers may hold before the ones that no recent picture used go. */
const ROOM = 1024 * 1024 * 1024
/** After this many pictures, a thing that none of them used goes. A picture that grows or shrinks has targets of a new size for each frame. */
const LONG = 600, SHORT = 12

/** The time that one draw may take, in ms. A GPU stops a draw that takes seconds, and with it what other programs draw. */
const DRAW_MS = 30
/** A picture has no more than this many parts, or it would take too long in all. */
const PARTS = 48
/** How long the GPU may take for one picture, in ms. */
const WAIT_MS = 200_000
/** How long the answers of the draws may take after the GPU is done, in ms. */
const ANSWER_MS = 10_000
/** A program is measured again after this many pictures. */
const AGAIN = 30

/** Wait for the next task. The page knows only then what the GPU said. */
const nextTask = () => new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => { port1.close(); resolve() }
    port2.postMessage(null)
})

/** The context, with all that it keeps. One for each page. */
export class Gpu {
    readonly device: string
    /** The processor draws in place of a GPU. It is right, and slow. */
    readonly software: boolean
    /** A draw can add to 32 bit floats. */
    private readonly adds: boolean
    private readonly halves: boolean
    private readonly items = new Map<unknown, Map<string, Kept>>()
    private readonly none: WebGLVertexArrayObject
    private serial = 0
    private held = 0
    /** How long a program takes for a pixel, in ms, and the picture after which that is measured again. */
    private pace = new WeakMap<WebGLProgram, { ms: number; until: number }>()
    /** Programs that were not drawn with yet. The first draw can compile them too. */
    private readonly unused = new WeakSet<WebGLProgram>()
    /** What was bound by `into`. */
    private bound: GpuSurface | null = null
    /** It sees each draw. */
    private readonly watch: Watch
    /** The proofs of the pictures on the canvas that nobody asked about yet. */
    private painted: Proofs[] = []
    /** Work was dropped, so what is kept can be wrong too. The page opens a new context. */
    broken = false
    /** The canvas has half floats. */
    private wide = false

    private constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas, readonly gl: WebGL2RenderingContext, private readonly care: number) {
        const debug = gl.getExtension('WEBGL_debug_renderer_info')
        this.device = String(gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
        this.software = /SwiftShader|llvmpipe|softpipe|software|Microsoft Basic Render/i.test(this.device)
        this.watch = new Watch(gl, this.software || !/Metal/.test(this.device))
        if (!gl.getExtension('EXT_color_buffer_float')) throw new GpuMissingError('This browser cannot draw light in floats (EXT_color_buffer_float).')
        this.adds = gl.getExtension('EXT_float_blend') !== null
        this.halves = gl.getExtension('EXT_color_buffer_half_float') !== null
        gl.getExtension('OES_texture_float_linear')
        gl.getExtension('EXT_texture_filter_anisotropic')
        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
        gl.disable(gl.DITHER)
        this.none = gl.createVertexArray()!
    }

    /** With more care, each draw is smaller. */
    static open(care = 1): Gpu {
        const canvas = typeof OffscreenCanvas === 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(1, 1)
        const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' }) as WebGL2RenderingContext | null
        if (!gl) throw new GpuMissingError('This browser has no WebGL 2.')
        return new Gpu(canvas, gl, care)
    }

    get lost(): boolean {
        return this.gl.isContextLost()
    }

    // ── What is kept ────────────────────────────────────────────────────────

    /**
     * Make a thing one time and keep it, by an object and a name: `gpu.keep(array, 'buffer', make, bytes, free)`. What
     * no recent picture used is freed. An array that is a key must not change.
     */
    keep<T>(key: unknown, name: string, make: () => T, bytes: number | ((value: T) => number), free: (value: T) => void): T {
        let list = this.items.get(key)
        const known = list?.get(name)
        if (known) {
            known.used = this.serial
            return known.value as T
        }
        const { proofs } = this.watch, draws = proofs?.asked.length ?? 0, last = this.painted[this.painted.length - 1]
        const value = make(), size = typeof bytes === 'number' ? bytes : bytes(value)
        if (proofs && proofs.asked.length > draws) proofs.made.push({ key, name })
        // A drawing can have pictures in it. It is wrong when one of them is.
        for (const inside of this.painted.slice(last ? this.painted.indexOf(last) + 1 : 0)) inside.made.push({ key, name })
        // Making it can need other things, so the list can be new.
        list = this.items.get(key)
        if (!list) this.items.set(key, list = new Map())
        list.set(name, { value, bytes: size, free: free as (value: never) => void, used: this.serial, key, name })
        this.held += size
        return value
    }

    /** A picture is done. Free what is old. */
    private sweep(): void {
        this.serial++
        if (this.serial % 32 !== 0 && this.held < ROOM) return
        const all: Kept[] = []
        for (const list of this.items.values()) for (const kept of list.values()) if (kept.used < this.serial - 2) all.push(kept)
        all.sort((a, b) => a.used - b.used)
        for (const kept of all) {
            if (this.held < ROOM && kept.used > this.serial - (typeof kept.key === 'string' && kept.key.startsWith('surface ') ? SHORT : LONG)) continue
            this.drop(kept)
        }
    }

    private drop(kept: Kept): void {
        kept.free(kept.value as never)
        this.held -= kept.bytes
        const list = this.items.get(kept.key)!
        list.delete(kept.name)
        if (list.size === 0) this.items.delete(kept.key)
    }

    /** Free everything, with the context. */
    close(): void {
        this.items.clear()
        this.painted = []
        this.gl.getExtension('WEBGL_lose_context')?.loseContext()
    }

    /**
     * A program, kept by its text. `fail` makes the error of a text that does not compile, from the log of the
     * compiler and from the text with the error.
     */
    program(fragment: string, vertex: string = FILL_VERTEX, fail: (log: string, stage: 'vertex' | 'fragment' | 'link') => Error = (log) => new Error(`A shader of Vizmatic does not compile: ${log}`)): GpuProgram {
        const { gl } = this
        return this.keep(vertex, fragment, () => {
            const program = gl.createProgram()!, shaders: WebGLShader[] = [], meter = this.watch.proofs?.meter, started = meter ? performance.now() : 0
            try {
                for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
                    const shader = gl.createShader(type)!
                    shaders.push(shader)
                    gl.shaderSource(shader, text)
                    gl.compileShader(shader)
                    gl.attachShader(program, shader)
                }
                gl.linkProgram(program)
                if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
                    for (const [i, stage] of (['vertex', 'fragment'] as const).entries()) if (!gl.getShaderParameter(shaders[i]!, gl.COMPILE_STATUS)) throw fail(gl.getShaderInfoLog(shaders[i]!) ?? '', stage)
                    throw fail(gl.getProgramInfoLog(program) ?? '', 'link')
                }
                const made = new GpuProgram(gl, program)
                this.unused.add(program)
                meter?.compiled(performance.now() - started)
                return made
            } catch (error) {
                gl.deleteProgram(program)
                throw error
            } finally {
                for (const shader of shaders) gl.deleteShader(shader)
            }
        }, 0, (made) => gl.deleteProgram(made.program))
    }

    /** The texture of an array, kept by the array. Floats are kept as half floats, which is enough for light, where the filter is not 'near'. */
    texture(array: GpuArray, options: GpuTextureOptions): WebGLTexture {
        const { gl } = this, { width, height, depth, filter = 'smooth', outside = 'edge', screen = false } = options
        const channels = options.channels ?? Math.round(array.length / (width * height * (depth ?? 1)))
        return this.keep(array, `texture ${width} ${height} ${depth} ${channels} ${filter} ${outside} ${screen}`, () => {
            const target = depth === undefined ? gl.TEXTURE_2D : gl.TEXTURE_3D, texture = gl.createTexture()!
            gl.bindTexture(target, texture)
            this.parameters(target, filter, outside)
            const of = channels - 1, float = array instanceof Float32Array, byte = array instanceof Uint8Array || array instanceof Uint8ClampedArray
            // A float that is mixed with its neighbors needs half floats, which each GPU can mix. One that is read as it is keeps its bits.
            const [internal, format, type] = float
                ? [filter === 'near' ? [gl.R32F, gl.RG32F, gl.RGB32F, gl.RGBA32F][of]! : [gl.R16F, gl.RG16F, gl.RGB16F, gl.RGBA16F][of]!, [gl.RED, gl.RG, gl.RGB, gl.RGBA][of]!, gl.FLOAT]
                : byte ? [screen && channels === 4 ? gl.SRGB8_ALPHA8 : screen && channels === 3 ? gl.SRGB8 : [gl.R8, gl.RG8, gl.RGB8, gl.RGBA8][of]!, [gl.RED, gl.RG, gl.RGB, gl.RGBA][of]!, gl.UNSIGNED_BYTE]
                    : array instanceof Uint16Array ? [[gl.R16UI, gl.RG16UI, gl.RGB16UI, gl.RGBA16UI][of]!, [gl.RED_INTEGER, gl.RG_INTEGER, gl.RGB_INTEGER, gl.RGBA_INTEGER][of]!, gl.UNSIGNED_SHORT]
                        : array instanceof Uint32Array ? [[gl.R32UI, gl.RG32UI, gl.RGB32UI, gl.RGBA32UI][of]!, [gl.RED_INTEGER, gl.RG_INTEGER, gl.RGB_INTEGER, gl.RGBA_INTEGER][of]!, gl.UNSIGNED_INT]
                            : [[gl.R32I, gl.RG32I, gl.RGB32I, gl.RGBA32I][of]!, [gl.RED_INTEGER, gl.RG_INTEGER, gl.RGB_INTEGER, gl.RGBA_INTEGER][of]!, gl.INT]
            const bytes = array instanceof Uint8ClampedArray ? new Uint8Array(array.buffer, array.byteOffset, array.length) : array
            if (depth === undefined) gl.texImage2D(target, 0, internal, width, height, 0, format, type, bytes)
            else gl.texImage3D(target, 0, internal, width, height, depth, 0, format, type, bytes)
            if (filter === 'far') gl.generateMipmap(target)
            return texture
        }, array.byteLength, (texture) => gl.deleteTexture(texture))
    }

    /** Set how the bound texture is read. */
    parameters(target: number, filter: 'near' | 'smooth' | 'far', outside: 'edge' | 'repeat'): void {
        const { gl } = this, wrap = outside === 'repeat' ? gl.REPEAT : gl.CLAMP_TO_EDGE
        gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, filter === 'near' ? gl.NEAREST : filter === 'far' ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
        gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter === 'near' ? gl.NEAREST : gl.LINEAR)
        gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrap)
        gl.texParameteri(target, gl.TEXTURE_WRAP_T, wrap)
        if (target === gl.TEXTURE_3D) gl.texParameteri(target, gl.TEXTURE_WRAP_R, wrap)
        const wide = gl.getExtension('EXT_texture_filter_anisotropic')
        if (filter === 'far' && wide && target === gl.TEXTURE_2D) gl.texParameterf(target, wide.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(16, gl.getParameter(wide.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number))
    }

    /** The buffer of an array, kept by the array. */
    buffer(array: GpuArray | Float32Array, kind: 'points' | 'index' = 'points'): WebGLBuffer {
        const { gl } = this, target = kind === 'index' ? gl.ELEMENT_ARRAY_BUFFER : gl.ARRAY_BUFFER
        return this.keep(array, `buffer ${kind}`, () => {
            const buffer = gl.createBuffer()!
            gl.bindVertexArray(null)
            gl.bindBuffer(target, buffer)
            gl.bufferData(target, array, gl.STATIC_DRAW)
            return buffer
        }, array.byteLength, (buffer) => gl.deleteBuffer(buffer))
    }

    /**
     * Textures to draw into, kept by a name and a size. They hold what was drawn last. `depth` gives a depth texture,
     * and 'compare' one for shadows, which a `sampler2DShadow` reads.
     */
    surface(name: string, width: number, height: number, formats: readonly GpuFormat[], options: { depth?: boolean | 'compare'; filter?: 'near' | 'smooth' | 'far'; layers?: number } = {}): GpuSurface {
        const { gl } = this, { depth: wantsDepth = false, filter = 'near' } = options
        const size = { rgba8: 4, r16f: 2, rg16f: 4, rgba16f: 8, r32f: 4, rg32f: 8, rgba32f: 16, r32ui: 4, rg32ui: 8, rgba32ui: 16 }
        return this.keep(`surface ${name}`, `${width} ${height} ${formats.join()} ${wantsDepth} ${filter}`, () => {
            const framebuffer = gl.createFramebuffer()!
            const internal = { rgba8: gl.RGBA8, r16f: gl.R16F, rg16f: gl.RG16F, rgba16f: gl.RGBA16F, r32f: gl.R32F, rg32f: gl.RG32F, rgba32f: gl.RGBA32F, r32ui: gl.R32UI, rg32ui: gl.RG32UI, rgba32ui: gl.RGBA32UI }
            gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
            const textures = formats.map((format, i) => {
                const texture = gl.createTexture()!
                gl.bindTexture(gl.TEXTURE_2D, texture)
                this.parameters(gl.TEXTURE_2D, filter, 'edge')
                gl.texStorage2D(gl.TEXTURE_2D, filter === 'far' ? 1 + Math.floor(Math.log2(Math.max(width, height))) : 1, internal[format], width, height)
                gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, texture, 0)
                return texture
            })
            let depth: WebGLTexture | null = null
            if (wantsDepth) {
                depth = gl.createTexture()!
                gl.bindTexture(gl.TEXTURE_2D, depth)
                this.parameters(gl.TEXTURE_2D, wantsDepth === 'compare' ? 'smooth' : 'near', 'edge')
                gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT32F, width, height)
                if (wantsDepth === 'compare') {
                    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE)
                    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL)
                }
                gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0)
            }
            gl.drawBuffers(textures.length > 0 ? textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i) : [gl.NONE])
            if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) throw new Error(`This browser cannot draw into ${formats.join(', ')} of ${width} by ${height} pixels.`)
            this.bound = null
            return { width, height, formats, framebuffer, textures, depth }
        }, width * height * (formats.reduce((sum, format) => sum + size[format], 0) + (wantsDepth ? 4 : 0)), (made) => {
            gl.deleteFramebuffer(made.framebuffer)
            for (const texture of made.textures) gl.deleteTexture(texture)
            if (made.depth) gl.deleteTexture(made.depth)
        })
    }

    /** Draw into a surface from now on. */
    into(surface: GpuSurface): void {
        const { gl } = this
        gl.bindFramebuffer(gl.FRAMEBUFFER, surface.framebuffer)
        gl.viewport(0, 0, surface.width, surface.height)
        this.bound = surface
    }

    /** Draw with no arrays: a program that makes its points from their numbers. */
    empty(draw: () => void): void {
        this.gl.bindVertexArray(this.none)
        draw()
    }

    /**
     * Run the program in use for each pixel of what is bound, which is `height` pixels high. A program that takes long
     * does it in parts, so that no draw takes too long. `whole`: in one draw, for a program that is never slow.
     */
    fill(width: number, height: number, whole = false): void {
        const { gl } = this
        gl.bindVertexArray(this.none)
        const program = whole || this.bound?.formats.length === 0 ? null : gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram | null
        const known = program && this.pace.get(program), most = known ? Math.max(width * height / PARTS / this.care, DRAW_MS / this.care / Math.max(known.ms, 1e-9)) : 0
        if (!program || known && known.until > this.serial && most >= width * height) {
            gl.drawArrays(gl.TRIANGLES, 0, 3)
            return
        }
        gl.enable(gl.SCISSOR_TEST)
        if (known && known.until > this.serial) this.parts(width, height, () => most)
        else this.measure(program, width, height)
        gl.disable(gl.SCISSOR_TEST)
    }

    /** Run the program in use in parts. `each` comes after a part of so many pixels. */
    private parts(width: number, height: number, most: () => number, each?: (pixels: number) => void): void {
        const { gl } = this
        for (let y = 0; y < height;) {
            const rows = Math.min(height - y, Math.max(8, Math.floor(most() / width)))
            for (let x = 0; x < width;) {
                const columns = Math.min(width - x, Math.max(8, Math.floor(most() / rows)))
                gl.scissor(x, y, columns, rows)
                gl.drawArrays(gl.TRIANGLES, 0, 3)
                this.prove()
                gl.flush()
                each?.(columns * rows)
                x += columns
            }
            y += rows
        }
    }

    /** Run the program in use, first for a few pixels and then for more, and see how long it takes. */
    private measure(program: WebGLProgram, width: number, height: number): void {
        const own = this.watch.proofs === null, proofs = this.watch.proofs ??= this.watch.open(''), limit = DRAW_MS / this.care, fewest = width * height / PARTS / this.care
        const wait = () => {
            if (!proofs.last() || this.lost) {
                this.broken = true
                throw new GpuLostError(proofs.name)
            }
            return performance.now()
        }
        // What came before it must be done, or its time counts too.
        this.prove()
        // The first part also has the time to compile the program.
        let most = (this.software ? 1024 : 4096) / this.care, before = wait(), ms = 0, first = !this.pace.has(program)
        const parts: { pixels: number; took: number }[] = []
        this.parts(width, height, () => most, (pixels) => {
            const now = wait(), took = now - before
            before = now
            if (!first) parts.push({ pixels, took })
            else if (this.unused.delete(program)) proofs.meter?.compiled(took)
            first = false
            // A part takes this time with any number of pixels: to ask the GPU, and the loops of one pixel.
            const least = Math.min(...parts.map((part) => part.took))
            // The time of a small part says more about what else the GPU does than about its pixels.
            ms = Math.max(0, ...parts.map((part) => part.pixels < fewest ? 0 : (part.took - least) / part.pixels))
            // A part at the end of a row is small.
            const grown = pixels * 2 < most ? most : pixels * Math.max(1.25, Math.min(8, 2 * limit / took))
            most = Math.min(grown, Math.max(fewest, limit / Math.max(ms, 1e-9)))
        })
        if (own) {
            proofs.free()
            this.watch.proofs = null
        }
        this.pace.set(program, { ms, until: parts.length > 0 ? this.serial + AGAIN : this.serial })
    }

    /** Take a proof that what was drawn into what is bound is done. */
    private prove(): void {
        this.watch.proofs?.take(this.readAs())
    }

    /** How to read what is bound. */
    private readAs(): ReadAs {
        const { gl, bound } = this, now = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null
        if (!now) return { format: gl.RGBA, type: this.wide ? gl.FLOAT : gl.UNSIGNED_BYTE }
        if (!bound || now !== bound.framebuffer || bound.formats.length === 0) return { format: gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_FORMAT) as number, type: gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE) as number }
        const [format] = bound.formats
        return format === 'rgba8' ? { format: gl.RGBA, type: gl.UNSIGNED_BYTE } : format!.endsWith('ui') ? { format: gl.RGBA_INTEGER, type: gl.UNSIGNED_INT } : { format: gl.RGBA, type: gl.FLOAT }
    }

    private async done(fence: WebGLSync | null, name: string): Promise<void> {
        const { gl } = this
        for (const since = performance.now(); ;) {
            if (!fence || this.lost) throw new GpuLostError(name)
            const state = gl.clientWaitSync(fence, 0, 0)
            if (state === gl.ALREADY_SIGNALED || state === gl.CONDITION_SATISFIED) return
            if (state === gl.WAIT_FAILED) throw new GpuLostError(name)
            // A processor that draws in place of a GPU can take long, and it does not hang.
            if (!this.software && performance.now() - since > WAIT_MS) throw new GpuLostError(name, `the GPU did not draw this picture in ${WAIT_MS / 1000} seconds`)
            await new Promise((resolve) => setTimeout(resolve, 1))
        }
    }

    /** Wait until the GPU is done, and see that it did all. */
    private async sure(proofs: Proofs, done: () => void = () => {}): Promise<void> {
        const { gl, watch } = this, { name } = proofs
        let after: WebGLSync | null = null
        try {
            await this.done(proofs.fence, name)
            proofs.meter?.done()
            // A draw that took too long is measured again.
            if ((performance.now() - proofs.started) / proofs.draws > DRAW_MS * 3) this.pace = new WeakMap()
            done()
            // A GPU that stopped says so with the next work that it gets, which is this.
            this.into(this.surface('after', 1, 1, ['rgba8']))
            gl.clear(gl.COLOR_BUFFER_BIT)
            after = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
            gl.flush()
            await this.done(after, name)
            gl.flush()
            for (const since = performance.now(); !watch.ready(proofs.asked);) {
                if (this.lost || performance.now() - since > ANSWER_MS) throw new GpuLostError(name)
                await new Promise((resolve) => setTimeout(resolve, 1))
            }
            const verdict = watch.verdict(proofs.asked), read = proofs.read(), error = gl.getError()
            await nextTask()
            if (error !== gl.NO_ERROR || this.lost) throw new GpuLostError(name, error === gl.NO_ERROR ? '' : `the GPU refused to draw (WebGL error ${error})`)
            await proofs.meter?.close()
            if (!read || verdict === 'lost') throw new GpuLostError(name)
            if (verdict === 'again') {
                // What this picture made for the next ones is made again too.
                for (const { key, name: part } of proofs.made) {
                    const kept = this.items.get(key)?.get(part)
                    if (kept) this.drop(kept)
                }
                throw new GpuLostError(name, '', true)
            }
        } catch (error) {
            if (error instanceof GpuLostError && !error.again) this.broken = true
            throw error
        } finally {
            if (after) gl.deleteSync(after)
            proofs.free()
        }
    }

    /** The tile of noise for `vz_tile`. */
    get noise(): WebGLTexture {
        return this.texture(grain(), { width: 64, height: 64, filter: 'near', outside: 'repeat' })
    }

    // ── A picture ───────────────────────────────────────────────────────────

    /** The state that a painter finds. */
    private plain(): void {
        const { gl } = this
        for (const what of [gl.BLEND, gl.DEPTH_TEST, gl.CULL_FACE, gl.SCISSOR_TEST, gl.STENCIL_TEST, gl.POLYGON_OFFSET_FILL, gl.RASTERIZER_DISCARD]) gl.disable(what)
        gl.colorMask(true, true, true, true)
        gl.depthMask(true)
        gl.depthFunc(gl.LESS)
        gl.depthRange(0, 1)
        gl.frontFace(gl.CCW)
        gl.cullFace(gl.BACK)
        gl.blendEquation(gl.FUNC_ADD)
        gl.useProgram(null)
        gl.bindVertexArray(null)
        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
        gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null)
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    }

    /** Add up the samples of a picture. */
    private expose(picture: GpuPicture, painter: GpuPainter, shot: GpuShot, sources: GpuSources, proofs: Proofs): { sum: GpuSurface; count: number } {
        const { gl } = this, { width, height } = shot, count = sampleCount(picture, shot.quality, width * height)
        // A drawing can have a GPU picture in it, so it is drawn before this picture starts.
        for (const layer of picture.layers ?? []) this.layerTexture(layer, sources)
        const of = picture.part?.of ?? 1, adapts = this.adds && picture.adapts && shot.quality === 'film' && count >= 4 ? picture.adapts : null
        const first = count >= 8 ? 4 : 2, most = adapts ? Math.max(count, Math.ceil(adapts.most / of)) : count
        const sum = this.surface('sum', width, height, [this.adds ? 'rgba32f' : 'rgba16f'], { depth: adapts !== null })
        /** The surfaces that have the depths of the samples, after the first ones. */
        let masked: Set<GpuSurface> | null = null, need: GpuSurface | null = null, now = 0
        this.plain()
        this.into(sum)
        gl.clearColor(0, 0, 0, 0)
        gl.clear(gl.COLOR_BUFFER_BIT)
        // In half floats, each sample counts less, so that the sum stays small.
        const share = this.adds ? 1 : 1 / count
        const target: GpuTarget = {
            width, height, skips: adapts !== null,
            begin: () => {
                this.into(sum)
                gl.enable(gl.BLEND)
                gl.blendEquation(gl.FUNC_ADD)
                gl.blendColor(share, share, share, share)
                gl.blendFunc(share === 1 ? gl.ONE : gl.CONSTANT_COLOR, gl.ONE)
                target.skip(sum)
            },
            skip: (surface) => {
                if (!masked || !need) return
                if (!masked.has(surface)) {
                    masked.add(surface)
                    this.into(surface)
                    gl.disable(gl.BLEND)
                    gl.enable(gl.DEPTH_TEST)
                    gl.depthMask(true)
                    gl.depthFunc(gl.ALWAYS)
                    gl.depthRange(0, 1)
                    gl.colorMask(false, false, false, false)
                    this.program(SKIP_DONE).use().textures({ need: need.textures[0]! })
                    this.fill(width, height, true)
                    gl.colorMask(true, true, true, true)
                    if (surface === sum) gl.enable(gl.BLEND)
                }
                gl.enable(gl.DEPTH_TEST)
                gl.depthMask(false)
                gl.depthFunc(gl.LESS)
                gl.depthRange((now + 0.5) / 4096, (now + 0.5) / 4096)
            },
        }
        const still: Mat = invert(shot.matrix), scale = scaleOf(shot.matrix)
        const noise: [number, number] = [Math.floor(64 * fract(picture.seed * 0.7548776662466927)), Math.floor(64 * fract(picture.seed * 0.5698402909980532))]
        for (let index = 0; index < most; index++) {
            now = index
            if (adapts && index === first) {
                need = this.share(picture, sum, first, Math.max(first, Math.ceil(adapts.least / of)), most, adapts.error)
                masked = new Set()
            }
            const { jitter, lens, shutter, random } = sampleAt(index, most, picture.part, adapts !== null)
            proofs.sample()
            this.plain()
            painter.draw(this, target, {
                width, height, matrix: mul(still, [1, 0, 0, 1, jitter[0], jitter[1]]), toPixels: mul([1, 0, 0, 1, -jitter[0], -jitter[1]], shot.matrix), scale, size: [picture.width, picture.height],
                index, count: most, lens, shutter, random, noise, quality: shot.quality, name: picture.name,
                layer: (n) => this.layerTexture(picture.layers![n]!, sources),
            }, picture.data)
            this.into(sum)
            this.prove()
            if (adapts && index === first / 2 - 1) this.copyOf(sum)
            // The machine starts with this sample while the next one is prepared.
            gl.flush()
        }
        proofs.sample()
        this.plain()
        if (need) {
            if (proofs.meter) {
                this.into(need)
                proofs.meter.parts(need.width, need.height, most)
            }
            const mean = this.surface('mean', width, height, ['rgba32f'])
            this.into(mean)
            this.program(MEAN_OF_PART).use().textures({ sum: sum.textures[0]!, need: need.textures[0]! })
            this.fill(width, height, true)
            return { sum: mean, count: 1 }
        }
        return { sum, count: this.adds ? count : 1 }
    }

    /** A copy of the sum of half of the first samples. */
    private copyOf(sum: GpuSurface): void {
        const copy = this.surface('half', sum.width, sum.height, ['rgba32f'])
        this.plain()
        this.into(copy)
        this.program(PLAIN_COPY).use().textures({ source: sum.textures[0]! })
        this.fill(sum.width, sum.height, true)
    }

    /** How many samples each part of a picture gets, from its first ones. */
    private share(picture: GpuPicture, sum: GpuSurface, first: number, least: number, most: number, error: number): GpuSurface {
        const { width, height } = sum, w = Math.ceil(width / TILE), h = Math.ceil(height / TILE), { tone, exposure = 1 } = picture.develop
        const noise = this.surface('noise of parts', w, h, ['rgba32f']), need = this.surface('samples of parts', w, h, ['r16f'])
        this.plain()
        this.into(noise)
        this.program(NOISE_OF_PART).use().set({ count: first, exposure, tone: tone === 'film' ? 2 : tone === 'neutral' ? 1 : 0, size: [width, height] }).textures({ half_: this.surface('half', width, height, ['rgba32f']).textures[0]!, all: sum.textures[0]! })
        this.fill(w, h, true)
        this.into(need)
        this.program(SAMPLES_OF_PART).use().set({ first, least, most, error }).textures({ noise: noise.textures[0]! })
        this.fill(w, h, true)
        return need
    }

    /** The light of a picture, spread by a lens: the mean of the light at many sizes. */
    private spread(sum: GpuSurface, part: number): WebGLTexture {
        const { gl } = this, levels: GpuSurface[] = []
        const smaller = this.program(SMALLER)
        // Half floats, because each GPU can mix them.
        const start = this.surface('spread 0', sum.width, sum.height, ['rgba16f'], { filter: 'smooth' })
        this.into(start)
        this.program(START).use().set({ part }).textures({ source: sum.textures[0]! })
        this.fill(start.width, start.height, true)
        levels.push(start)
        smaller.use()
        for (let w = sum.width, h = sum.height; levels.length < 9 && Math.min(w, h) > 8;) {
            w = Math.max(1, w >> 1)
            h = Math.max(1, h >> 1)
            const from = levels[levels.length - 1]!, level = this.surface(`spread ${levels.length}`, w, h, ['rgba16f'], { filter: 'smooth' })
            this.into(level)
            smaller.set({ size: [from.width, from.height], part: 1, first: levels.length === 1 }).textures({ source: from.textures[0]! })
            this.fill(w, h, true)
            levels.push(level)
        }
        // From the smallest up. Each size has its own light and that of the sizes under it.
        const larger = this.program(LARGER).use()
        let below = levels[levels.length - 1]!
        for (let i = levels.length - 2; i >= 1; i--) {
            const own = levels[i]!, level = this.surface(`spread up ${i}`, own.width, own.height, ['rgba16f'], { filter: 'smooth' })
            this.into(level)
            larger.set({ size: [below.width, below.height], part: 0.62 }).textures({ source: below.textures[0]!, under: own.textures[0]! })
            this.fill(own.width, own.height, true)
            below = level
        }
        gl.useProgram(null)
        return below.textures[0]!
    }

    private meter(picture: GpuPicture, shot: GpuShot): Meter | null {
        return Meter.open(this.gl, picture, shot.width, shot.height, sampleCount(picture, shot.quality, shot.width * shot.height), !/Metal/.test(this.device))
    }

    /** Write the picture of a sum to what is bound. */
    private develop(picture: GpuPicture, shot: GpuShot, sum: GpuSurface, part: number, write: { flip: boolean; straight: boolean; rounded: boolean; bind: () => void }): void {
        const { gl } = this, { tone, exposure = 1, gamma = false, glare = 0, vignette = 0, grain: grainy = 0 } = picture.develop
        const spread = glare > 0 ? this.spread(sum, part) : sum.textures[0]!
        const m = invert(shot.matrix), backdrop = shot.backdrop ?? [0, 0, 0, 1]
        const program = this.program(DEVELOP)
        write.bind()
        gl.viewport(0, 0, shot.width, shot.height)
        program.use().set({
            size: [shot.width, shot.height], part, exposure, gamma, glare, vignette, grain: grainy, dim: shot.dim ?? 1, scale: scaleOf(shot.matrix), tone: tone === 'film' ? 2 : tone === 'neutral' ? 1 : 0,
            backdrop: [backdrop[0] / 255, backdrop[1] / 255, backdrop[2] / 255], toX: [m[0], m[2], m[4]], toY: [m[1], m[3], m[5]], half_: [picture.width / 2, picture.height / 2],
            noise: [Math.floor(64 * fract(picture.seed * 0.7548776662466927)), Math.floor(64 * fract(picture.seed * 0.5698402909980532))],
            flip: write.flip, straight: write.straight, rounded: write.rounded && shot.dither !== false,
        }).textures({ source: sum.textures[0]!, spread, vz_grain: this.noise })
        gl.bindVertexArray(this.none)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
    }

    /**
     * Draw a picture on the canvas of the context, at its lower left. It stays there until the next picture, or until
     * the page is done with its task. `float`: in half floats, with no dither.
     */
    paint(picture: GpuPicture, painter: GpuPainter, shot: GpuShot, sources: GpuSources, float: boolean): void {
        const { gl, canvas, watch } = this, proofs = watch.open(picture.name), { proofs: outer } = watch
        // A drawing of this picture can have a picture too, which uses the canvas.
        watch.proofs = proofs
        proofs.meter = this.meter(picture, shot)
        try {
            const { sum, count } = this.expose(picture, painter, shot, sources, proofs)
            if (canvas.width < shot.width || canvas.height < shot.height) {
                canvas.width = Math.max(canvas.width, shot.width)
                canvas.height = Math.max(canvas.height, shot.height)
            }
            const storage = gl as WebGL2RenderingContext & { drawingBufferStorage?: (format: number, width: number, height: number) => void; drawingBufferFormat?: number }
            const wide = this.wide = float && this.halves && storage.drawingBufferStorage !== undefined, format = wide ? gl.RGBA16F : gl.RGBA8
            if (storage.drawingBufferStorage && storage.drawingBufferFormat !== format) storage.drawingBufferStorage(format, canvas.width, canvas.height)
            if (gl.drawingBufferWidth < shot.width || gl.drawingBufferHeight < shot.height) throw new GpuMissingError(`This browser has no canvas of ${shot.width} by ${shot.height} pixels.`)
            this.develop(picture, shot, sum, 1 / count, { flip: false, straight: false, rounded: !wide, bind: () => gl.bindFramebuffer(gl.FRAMEBUFFER, null) })
            proofs.take(this.readAs())
            proofs.meter?.end()
        } finally {
            watch.proofs = outer
        }
        proofs.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
        // Without it, the fence can stay in a list of the page for ever.
        gl.flush()
        this.painted.push(proofs)
        // A page that never asks keeps a few of them.
        if (this.painted.length > 64) this.painted.shift()!.free()
        gl.useProgram(null)
        this.sweep()
    }

    /** There are pictures on the canvas that nobody asked about. */
    get asks(): boolean {
        return this.painted.length > 0
    }

    /** Wait until the GPU is done with each picture that `paint` drew since the last time, and see that it did all. It throws a `GpuLostError`. */
    async painting(): Promise<void> {
        await Promise.all(this.painted.splice(0).map((proofs) => this.sure(proofs)))
    }

    /** The bytes of a picture: red, green, blue, alpha, row by row from the top. The alpha is not multiplied in. */
    async read(picture: GpuPicture, painter: GpuPainter, shot: GpuShot, sources: GpuSources): Promise<Uint8Array<ArrayBuffer>> {
        const { gl, watch } = this, { width, height } = shot, proofs = watch.open(picture.name), before = this.painted.length
        watch.proofs = proofs
        proofs.meter = this.meter(picture, shot)
        try {
            const { sum, count } = this.expose(picture, painter, shot, sources, proofs), bytes = this.surface('bytes', width, height, ['rgba8'])
            this.develop(picture, shot, sum, 1 / count, { flip: true, straight: true, rounded: true, bind: () => this.into(bytes) })
        } finally {
            watch.proofs = null
        }
        const pack = gl.createBuffer()!
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack)
        gl.bufferData(gl.PIXEL_PACK_BUFFER, width * height * 4, gl.STREAM_READ)
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, 0)
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
        proofs.take(this.readAs())
        proofs.meter?.end()
        proofs.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
        gl.flush()
        this.sweep()
        // The pictures in its drawings.
        const inside = this.painted.splice(before).map((each) => this.sure(each)), out = new Uint8Array(width * height * 4)
        try {
            await Promise.all([...inside, this.sure(proofs, () => {
                const started = performance.now()
                gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack)
                gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, out)
                gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
                if (proofs.meter) proofs.meter.cost.read = performance.now() - started
            })])
            return out
        } finally {
            gl.deleteBuffer(pack)
        }
    }

    private layerTexture(layer: GpuLayer, sources: GpuSources): WebGLTexture {
        return this.keep(layer.ops, `layer ${layer.width} ${layer.height}`, () => this.upload(sources.layer(layer)), layer.width * layer.height * 11, (texture) => this.gl.deleteTexture(texture))
    }

    /** A picture of the page as a texture of light, with its alpha multiplied in, so that no texel beside a clear one gets dark. */
    private upload(source: TexImageSource): WebGLTexture {
        const { gl } = this, from = gl.createTexture()!, texture = gl.createTexture()!, framebuffer = gl.createFramebuffer()!
        const bound = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null, view = gl.getParameter(gl.VIEWPORT) as Int32Array
        gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null)
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, from)
        this.parameters(gl.TEXTURE_2D, 'near', 'edge')
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, source)
        const [width, height] = sizeOf(source)
        gl.bindTexture(gl.TEXTURE_2D, texture)
        this.parameters(gl.TEXTURE_2D, 'far', 'edge')
        gl.texStorage2D(gl.TEXTURE_2D, 1 + Math.floor(Math.log2(Math.max(width, height))), gl.RGBA16F, width, height)
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
        gl.viewport(0, 0, width, height)
        gl.disable(gl.BLEND)
        this.program(COPY).use().textures({ source: from })
        this.fill(width, height, true)
        gl.bindTexture(gl.TEXTURE_2D, texture)
        gl.generateMipmap(gl.TEXTURE_2D)
        gl.bindFramebuffer(gl.FRAMEBUFFER, bound)
        gl.viewport(view[0]!, view[1]!, view[2]!, view[3]!)
        gl.deleteFramebuffer(framebuffer)
        gl.deleteTexture(from)
        return texture
    }
}

function sizeOf(source: TexImageSource): [number, number] {
    const { width, height } = source as { width: number; height: number }, natural = source as Partial<HTMLImageElement>, frame = source as Partial<VideoFrame>
    return [natural.naturalWidth || frame.displayWidth || width, natural.naturalHeight || frame.displayHeight || height]
}

/** What a picture takes from the page. */
export interface GpuSources {
    layer(layer: GpuLayer): TexImageSource
}

/** The GPU stopped while it drew. The picture is drawn one more time, in a new context. */
export class GpuLostError extends Error {
    /** `again`: nobody knows if it stopped, and the picture that comes next says so. */
    constructor(readonly picture: string, readonly why = '', readonly again = false) {
        super('The GPU stopped while it drew a picture')
        this.name = 'GpuLostError'
    }
}
