/**
 * Many small lights in the scene of a `shader`: each is drawn as a disc of light, through the same camera, and lights what
 * is near it. A light that is smaller than a pixel keeps its light, and one that is out of focus is a disc of the lens.
 */
import type { Gpu, GpuSurface, GpuTarget, GpuView } from './gpu-picture'
import { SHADER_HEAD } from './gpu-glsl'
import { GLSL_LIBRARY } from './gpu-glsl-library'
import { NOISE_GLSL } from './gpu-picture'

export interface ShaderPoints {
    readonly name: string
    readonly count: number
    /** Where they are when the shutter opens, and when it closes. Three numbers each. */
    readonly at: Float32Array
    readonly to: Float32Array
    /** The light of each, or of all: three numbers. */
    readonly color: Float32Array
    /** The radius of each, or of all. */
    readonly size: Float32Array
    /** A factor of the light of all. */
    readonly strength: number
    /** How much of their light the air takes on each unit of the way to the eye. */
    readonly fade: number
    /** How far each lights what is around it. 0 is not at all. */
    readonly reach: number
    /** They are in the picture. Without it, only the GLSL of the author shows them. */
    readonly shown: boolean
    /** The GLSL of the author reads their picture. */
    readonly read: boolean
    /** Each is a streak, whose other end is in `to`. */
    readonly streak: boolean
    /** How much thinner and darker a streak is at its tail. */
    readonly taper: number
    /** How much it hides of what is behind it. */
    readonly cover: number
    /** The sizes are pixels of the stage at the distance that is sharp. */
    readonly pixels: boolean
}

/** What the rays of a picture see, for the lights: the distance on the ray, the direction of the surface, its color, and what is left of its light on the way to the eye. */
export const SEEN_GLSL = `
float vz_seenAt = -1.0;
vec3 vz_seenN = vec3(0.0), vz_seenTint = vec3(0.0);
float vz_seenLeft = 1.0;
`

/** The picture of the lights for the GLSL of an author: `vec3 name(vec2 at)`, with no occlusion, and `vec3 name(vec2 at, float soft)`. */
export const pointReader = ({ name, read, count }: ShaderPoints): string => `const int ${name}Count = ${count};\n${read ? `vec3 ${name}(vec2 at, float soft) {
    vec2 u = (vz_toPixel * vec3(at, 1.0)).xy / vec2(textureSize(vz_points_${name}, 0));
    u.y = 1.0 - u.y;
    if (u.x < 0.0 || u.y < 0.0 || u.x > 1.0 || u.y > 1.0) return vec3(0.0);
    return textureLod(vz_points_${name}, u, log2(max(soft * vz_scale, 1.0))).rgb;
}
vec3 ${name}(vec2 at) { return ${name}(at, 0.0); }
` : ''}`

const VERTEX = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D pointAt, pointTo, pointColor, pointSize;
uniform bool oneColor, oneSize;
uniform float shutter, reach, strength, fade, vz_lens, vz_focus, vz_open, vz_scale, vz_many;
uniform vec3 vz_eye, vz_right, vz_upward, vz_forward;
uniform vec2 vz_center, target;
uniform mat3 vz_toPixel;
flat out vec3 light, place;
flat out float disc, soft, far, share;
out vec2 off;
ivec2 cell(int i) { return ivec2(i % 1024, i / 1024); }
void main() {
    int i = gl_InstanceID;
    vec3 p = mix(texelFetch(pointAt, cell(i), 0).xyz, texelFetch(pointTo, cell(i), 0).xyz, shutter), q = p - vz_eye;
    float depth = dot(q, vz_forward), size = texelFetch(pointSize, cell(oneSize ? 0 : i), 0).r;
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1 & 1) * 2.0 - 1.0;
    light = texelFetch(pointColor, cell(oneColor ? 0 : i), 0).rgb * strength;
    place = p;
    far = length(q);
    light *= exp(-fade * far);
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    if (max(light.r, max(light.g, light.b)) <= 0.0) return;
    if (reach > 0.0) {
        // The square around what the light can reach. Very near, it is all of the picture.
        if (depth < -reach) return;
        float room = depth - reach;
        vec2 at = vz_center + vec2(dot(q, vz_right), -dot(q, vz_upward)) * vz_lens / max(depth, 1e-4);
        off = corner;
        vec2 pixel = (vz_toPixel * vec3(at + corner * reach * 1.1 * vz_lens / max(room, 1e-4), 1.0)).xy;
        gl_Position = room < 0.05 * reach ? vec4(corner, 0.0, 1.0) : vec4(2.0 * pixel.x / target.x - 1.0, 1.0 - 2.0 * pixel.y / target.y, 0.0, 1.0);
        return;
    }
    if (depth <= 1e-4) return;
    vec2 at = vz_center + vec2(dot(q, vz_right), -dot(q, vz_upward)) * vz_lens / depth;
    float r = size * vz_lens / depth, least = 0.75 / vz_scale;
    soft = sqrt(r * r + least * least);
    disc = vz_open * vz_lens * abs(1.0 / depth - 1.0 / vz_focus) * vz_many;
    // All of its light, spread over what it covers.
    share = r * r;
    float all = disc + soft * 3.0;
    off = corner * all;
    vec2 pixel = (vz_toPixel * vec3(at + off, 1.0)).xy;
    gl_Position = vec4(2.0 * pixel.x / target.x - 1.0, 1.0 - 2.0 * pixel.y / target.y, 0.0, 1.0);
    // A light that would not show is not drawn.
    if (max(light.r, max(light.g, light.b)) * share / (disc * disc + soft * soft) < 1e-5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`

const DISC = `#version 300 es
precision highp float;
uniform highp sampler2D seen;
uniform bool hides;
flat in vec3 light, place;
flat in float disc, soft, far, share;
in vec2 off;
out vec4 color;
void main() {
    if (hides) {
        float t = texelFetch(seen, ivec2(gl_FragCoord.xy), 0).r;
        if (t >= 0.0 && t < far * 0.999 - 0.002) discard;
    }
    float d = length(off), w = clamp(disc / soft - 0.6, 0.0, 1.0);
    float point = exp(-d * d / (soft * soft)) / (soft * soft), wide = (1.0 - smoothstep(disc - soft, disc + soft, d)) / (disc * disc + soft * soft * 0.6);
    color = vec4(light * share * mix(point, wide, w), 0.0);
}`

/** A streak: a soft line from one place to another one, with the size and the focus of each end. */
const STREAK_VERTEX = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D pointAt, pointTo, pointColor, pointSize;
uniform bool oneColor, oneSize, pixels;
uniform float strength, fade, vz_lens, vz_focus, vz_open, vz_scale, vz_many;
uniform vec3 vz_eye, vz_right, vz_upward, vz_forward;
uniform vec2 vz_center, target;
uniform mat3 vz_toPixel;
flat out vec3 light;
flat out vec4 ends; // The radius and the disc of the lens of the head, and those of the tail.
flat out vec3 span; // How long it is, and how far each end is from the eye.
out vec2 off;
ivec2 cell(int i) { return ivec2(i % 1024, i / 1024); }
void main() {
    int i = gl_InstanceID;
    vec3 a = texelFetch(pointAt, cell(i), 0).xyz - vz_eye, b = texelFetch(pointTo, cell(i), 0).xyz - vz_eye;
    float da = dot(a, vz_forward), db = dot(b, vz_forward), size = texelFetch(pointSize, cell(oneSize ? 0 : i), 0).r, least = 0.75 / vz_scale, soon = 0.02 * vz_focus;
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1 & 1) * 2.0 - 1.0;
    light = texelFetch(pointColor, cell(oneColor ? 0 : i), 0).rgb * strength;
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    if (size <= 0.0 || max(da, db) <= soon) return;
    // What is behind the lens is cut away.
    if (da < soon) { a = mix(a, b, (soon - da) / (db - da)); da = soon; }
    if (db < soon) { b = mix(b, a, (soon - db) / (da - db)); db = soon; }
    vec2 pa = vz_center + vec2(dot(a, vz_right), -dot(a, vz_upward)) * vz_lens / da, pb = vz_center + vec2(dot(b, vz_right), -dot(b, vz_upward)) * vz_lens / db, way = pb - pa;
    float unit = pixels ? vz_focus : vz_lens, open_ = vz_open * vz_lens * vz_many;
    ends = vec4(size * unit / da, open_ * abs(1.0 / da - 1.0 / vz_focus), size * unit / db, open_ * abs(1.0 / db - 1.0 / vz_focus));
    span = vec3(length(way), length(a), length(b));
    light *= exp(-fade * 0.5 * (span.y + span.z));
    way = span.x > 1e-4 ? way / span.x : vec2(1.0, 0.0);
    float room = max(ends.y + 3.0 * sqrt(ends.x * ends.x + least * least), ends.w + 3.0 * sqrt(ends.z * ends.z + least * least));
    off = vec2(corner.x < 0.0 ? -room : span.x + room, corner.y * room);
    vec2 pixel = (vz_toPixel * vec3(pa + way * off.x + vec2(-way.y, way.x) * off.y, 1.0)).xy;
    gl_Position = vec4(2.0 * pixel.x / target.x - 1.0, 1.0 - 2.0 * pixel.y / target.y, 0.0, 1.0);
}`

const STREAK = `#version 300 es
precision highp float;
uniform highp sampler2D seen;
uniform bool hides;
uniform float vz_scale, taper, cover;
flat in vec3 light;
flat in vec4 ends;
flat in vec3 span;
in vec2 off;
out vec4 color;
// The light of a soft line up to a place, so that two lines that meet are one.
float upTo(float x) { return tanh(clamp(1.2 * x, -8.0, 8.0)); }
void main() {
    float h = clamp(off.x / max(span.x, 1e-4), 0.0, 1.0);
    if (hides) {
        float t = texelFetch(seen, ivec2(gl_FragCoord.xy), 0).r, far = mix(span.y, span.z, h);
        if (t >= 0.0 && t < far * 0.999 - 0.002 * min(far, 1.0)) discard;
    }
    float r = mix(ends.x, ends.z, h) * mix(1.0, 0.45, h * taper), disc = mix(ends.y, ends.w, h), least = 0.75 / vz_scale, soft = sqrt(r * r + least * least), w = clamp(disc / soft - 0.6, 0.0, 1.0);
    // Sharp, it is a soft line. Out of focus, it is a line of discs of the lens.
    float wide = mix(soft, sqrt(disc * disc + 0.6 * soft * soft), w), along = 0.5 * (upTo(off.x / wide) - upTo((off.x - span.x) / wide)) / max(upTo(0.5 * span.x / wide), 1e-4);
    if (span.x < 0.02 * wide) { float e = off.x / wide; along = exp(-e * e); }
    float d = length(vec2(off.x - clamp(off.x, 0.0, span.x), off.y)), across = exp(-off.y * off.y / (soft * soft)), round_ = 1.0 - smoothstep(disc - soft, disc + soft, d);
    // A thing that covers has an edge, and light has none.
    float edge = 1.0 - smoothstep(max(r - least, 0.0), r + least, d);
    float form = mix(mix(across * along, edge, smoothstep(0.8, 1.0, cover) * step(least, r)), round_, w), share = min(r / wide, 1.0) * min((r + span.x) / (wide + span.x), 1.0) * pow(1.0 - h * taper, 1.5);
    // The head of a streak of light that gets thinner is hot.
    vec3 hot = mix(light, vec3(max(light.r, max(light.g, light.b))), 0.6 * taper * step(cover, 0.99) * (1.0 - h) * (1.0 - w) * exp(-5.0 * off.y * off.y / (soft * soft)));
    color = vec4(hot * share * form, cover * clamp(share * form, 0.0, 1.0));
}`

const POOL = `${SHADER_HEAD}
uniform highp sampler2D seen, tint;
uniform float reach;
flat in vec3 light, place;
flat in float disc, soft, far, share;
in vec2 off;
out vec4 color;
struct vz_Ray { vec3 origin; vec3 direction; };
${NOISE_GLSL}${GLSL_LIBRARY.find(({ name }) => name === 'ray')!.code}
void main() {
    vec4 place4 = texelFetch(seen, ivec2(gl_FragCoord.xy), 0);
    if (place4.x < 0.0 || dot(place4.yzw, place4.yzw) < 0.25) discard;
    vz_pixel = vec2(gl_FragCoord.x, vz_tall - gl_FragCoord.y);
    vz_Ray ray = vz_ray(vec2(dot(vz_toX, vec3(vz_pixel, 1.0)), dot(vz_toY, vec3(vz_pixel, 1.0))));
    vec3 to = place - ray.origin - ray.direction * place4.x;
    float d = length(to), k = d / reach;
    if (k >= 1.0) discard;
    float w = 1.0 - k * k * k * k, third = reach / 3.0;
    vec4 t = texelFetch(tint, ivec2(gl_FragCoord.xy), 0);
    // A light that is under the surface by a little still lights it.
    float facing = clamp((dot(place4.yzw, to) + 0.02 * reach) / (d + 0.02 * reach), 0.0, 1.0);
    color = vec4(light * t.rgb * (t.a * facing * w * w * third * third / (d * d + third * third * 0.03)), 0.0);
}`

const COPY = `#version 300 es
precision highp float;
uniform highp sampler2D source;
out vec4 color;
void main() { color = texelFetch(source, ivec2(gl_FragCoord.xy), 0); }`

/** The same numbers, with zeros up to whole rows of 1024 texels. */
const rowsOf = new WeakMap<Float32Array, Float32Array>()
export function padded(array: Float32Array, channels: number): Float32Array {
    let rows = rowsOf.get(array)
    if (!rows) {
        rows = new Float32Array(Math.max(1, Math.ceil(array.length / channels / 1024)) * 1024 * channels)
        rows.set(array)
        rowsOf.set(array, rows)
    }
    return rows
}

type Common = Readonly<Record<string, number | ArrayLike<number>>>

function draw(gpu: Gpu, points: ShaderPoints, view: GpuView, common: Common, fragment: string, reach: number, textures: Record<string, WebGLTexture>, hides: boolean): void {
    if (fragment === DISC && points.streak) fragment = STREAK
    const { gl } = gpu, list = (array: Float32Array, channels: number) => {
        const rows = padded(array, channels)
        return gpu.texture(rows, { width: 1024, height: rows.length / channels / 1024, channels, filter: 'near' })
    }
    gpu.program(fragment, fragment === STREAK ? STREAK_VERTEX : VERTEX).use().set({
        ...common, shutter: points.streak ? 0 : view.shutter, reach, hides, strength: points.strength, fade: points.fade, target: [view.width, view.height],
        oneColor: points.color.length <= 3, oneSize: points.size.length <= 1, ...(fragment === STREAK ? { taper: points.taper, cover: points.cover, pixels: points.pixels } : {}),
    }).textures({ pointAt: list(points.at, 3), pointTo: list(points.to, 3), pointColor: list(points.color, 3), pointSize: list(points.size, 1), vz_grain: gpu.noise, ...textures })
    gl.enable(gl.BLEND)
    gl.blendEquation(gl.FUNC_ADD)
    gpu.empty(() => gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, points.count))
}

/** The lights alone, for the GLSL of an author, with smaller sizes for soft reflections. */
export function pointTexture(gpu: Gpu, points: ShaderPoints, index: number, view: GpuView, common: Common): WebGLTexture {
    const { gl } = gpu, surface = gpu.surface(`points ${index}`, view.width, view.height, ['rgba16f'], { filter: 'far' })
    gpu.into(surface)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.blendFunc(gl.ONE, gl.ONE)
    draw(gpu, points, view, common, DISC, 0, { seen: gpu.noise }, false)
    gl.disable(gl.BLEND)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, surface.textures[0]!)
    gl.generateMipmap(gl.TEXTURE_2D)
    return surface.textures[0]!
}

/** Add what was seen, what the lights light, and the lights. */
export function drawPoints(gpu: Gpu, all: readonly ShaderPoints[], seen: GpuSurface, target: GpuTarget, view: GpuView, common: Common): void {
    const { gl } = gpu
    // What covers is drawn over one sample, and not over the sum of those before it.
    const mixed = all.some(({ cover }) => cover > 0) ? gpu.surface('mixed', view.width, view.height, ['rgba16f']) : null
    if (mixed) {
        gpu.into(mixed)
        gl.disable(gl.BLEND)
        gl.disable(gl.DEPTH_TEST)
    } else target.begin()
    gpu.program(COPY).use().textures({ source: seen.textures[0]! })
    gpu.fill(view.width, view.height, true)
    for (const points of all) {
        if (mixed) gl.blendFunc(gl.ONE, gl.ONE)
        if (points.reach > 0) draw(gpu, points, view, common, POOL, points.reach, { seen: seen.textures[1]!, tint: seen.textures[2]! }, false)
        if (mixed) gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
        if (points.shown) draw(gpu, points, view, common, DISC, 0, { seen: seen.textures[1]! }, true)
    }
    if (!mixed) return
    target.begin()
    gpu.program(COPY).use().textures({ source: mixed.textures[0]! })
    gpu.fill(view.width, view.height, true)
}
