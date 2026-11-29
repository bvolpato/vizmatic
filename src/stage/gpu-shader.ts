/** The painter of a `shader`: the GLSL of an author for each sample of each pixel, and many small lights. */
import { authorError, glslFor, SHADER_HEAD } from './gpu-glsl'
import { drawPoints, padded, pointReader, pointTexture, SEEN_GLSL, type ShaderPoints } from './gpu-points'
import { GpuPictureError, type Gpu, type GpuPainter, type GpuTarget, type GpuView } from './gpu-picture'

/** The types of the uniforms of an author. */
export type ShaderType = 'float' | 'bool' | 'vec2' | 'vec3' | 'vec4' | 'mat2' | 'mat3' | 'mat4'

export interface ShaderUniform {
    readonly name: string
    readonly type: ShaderType
    /** How many, for a list. 0 is no list. */
    readonly list: number
    /** The numbers of each moment, one moment after the other. */
    readonly values: Float32Array
    readonly moments: number
    /** How many of a list are in use in each moment. */
    readonly counts?: readonly number[]
}

/** A texture of an author. The sampler and a function have its name. */
export type ShaderTexture =
    /** Letters and shapes as distances. Segments of outlines, four numbers each: first the edges, and then the rings that say what is inside. The box is in the units of the author, with y up. */
    | { readonly kind: 'shape'; readonly name: string; readonly segments: Float32Array; readonly edges: number; readonly box: readonly [x: number, y: number, width: number, height: number]; readonly texels: readonly [number, number]; readonly fat: number }
    /** Numbers in a list, a grid or a volume. */
    | { readonly kind: 'numbers'; readonly name: string; readonly array: Float32Array; readonly size: readonly number[]; readonly channels: number; readonly smooth: boolean; readonly repeat: boolean }
    /** A drawing of the stage, by its number in the picture. */
    | { readonly kind: 'layer'; readonly name: string; readonly index: number; readonly box: readonly [x: number, y: number, width: number, height: number] }

/** The numbers of a camera at one moment: eye, right, up, forward, then the lens, its center, how far it is sharp and how wide it is open. */
export const CAMERA_NUMBERS = 18

export interface ShaderData {
    readonly glsl: string
    readonly entry: 'light' | 'paint' | 'mainImage'
    /** What the entry returns. */
    readonly returns: 'vec3' | 'vec4'
    /** The axis that goes up. */
    readonly up: 'y' | 'z'
    readonly uniforms: readonly ShaderUniform[]
    readonly textures: readonly ShaderTexture[]
    readonly points: readonly ShaderPoints[]
    /** `CAMERA_NUMBERS` for each moment. */
    readonly camera: Float32Array | null
    /** The time of each moment. */
    readonly times: readonly number[]
}

/** The functions that read the textures of an author. */
function readers(data: ShaderData): string {
    const up = data.entry === 'light' ? '' : '-', number = (v: number) => { const text = v.toPrecision(9); return /[.e]/.test(text) ? text : `${text}.0` }
    return data.textures.map((texture) => {
        const { name } = texture
        if (texture.kind === 'numbers') {
            const { size, channels } = texture, type = channels === 1 ? 'float' : `vec${channels}`, part = ['r', 'rg', 'rgb', 'rgba'][channels - 1]!
            if (size.length === 1) return `const int ${name}Count = ${size[0]};\n${type} vz_get_${name}(int i) { i = clamp(i, 0, ${size[0]! - 1}); return texelFetch(${name}, ivec2(i % 1024, i / 1024), 0).${part}; }\n`
            return size.length === 2
                ? `${type} vz_get_${name}(vec2 p) { return texture(${name}, p).${part}; }\n${type} vz_get_${name}(ivec2 p) { return texelFetch(${name}, p, 0).${part}; }\n`
                : `${type} vz_get_${name}(vec3 p) { return texture(${name}, p).${part}; }\n${type} vz_get_${name}(ivec3 p) { return texelFetch(${name}, p, 0).${part}; }\n`
        }
        const [x, y, w, h] = texture.box.map(number)
        if (texture.kind === 'shape') return `const vec4 ${name}Box = vec4(${x}, ${y}, ${w}, ${h});
float vz_get_${name}(vec2 p) {
    p.y = ${up}p.y;
    vec2 q = clamp(p, ${name}Box.xy, ${name}Box.xy + ${name}Box.zw), u = (q - ${name}Box.xy) / ${name}Box.zw;
    return textureLod(${name}, vec2(u.x, 1.0 - u.y), 0.0).r + length(p - q)${texture.fat === 0 ? '' : ` - (${number(texture.fat)})`};
}
`
        return `const vec4 ${name}Box = vec4(${x}, ${y}, ${w}, ${h});
vec4 vz_get_${name}(vec2 p) {
    p.y = ${up}p.y;
    vec2 u = (p - ${name}Box.xy) / ${name}Box.zw;
    if (u.x < 0.0 || u.y < 0.0 || u.x > 1.0 || u.y > 1.0) return vec4(0.0);
    return texture(${name}, vec2(u.x, 1.0 - u.y));
}
`
    }).join('')
}

const declared = (data: ShaderData) => data.uniforms.map(({ name, type, list, counts }) => `uniform ${type} ${name}${list > 0 ? `[${list}]` : ''};\n${list > 0 ? (counts ? `uniform int ${name}Count;\n` : `const int ${name}Count = ${list};\n`) : ''}`).join('')
    + data.textures.map((t) => `uniform highp ${t.kind === 'numbers' && t.size.length === 3 ? 'sampler3D' : 'sampler2D'} ${t.name};\n`).join('')
    + data.points.filter((p) => p.read).map(({ name }) => `uniform highp sampler2D vz_points_${name};\n`).join('')

function main(data: ShaderData): string {
    const call = data.entry === 'mainImage'
        ? 'vec4 c = vec4(0.0); mainImage(c, vec2(at.x + 0.5 * vz_size.x, 0.5 * vz_size.y - at.y)); c = vec4(vz_fromScreen(c.rgb), 1.0);'
        : `vec4 c = ${data.returns === 'vec3' ? 'vec4(' : ''}${data.entry === 'light' ? 'light(vz_ray(at))' : 'paint(at)'}${data.returns === 'vec3' ? ', 1.0)' : ''};`
    return `
void main() {
    vz_pixel = vec2(gl_FragCoord.x, vz_tall - gl_FragCoord.y);
    vec2 at = vec2(dot(vz_toX, vec3(vz_pixel, 1.0)), dot(vz_toY, vec3(vz_pixel, 1.0)));
    ${call}
    if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0, 0.0, 0.0, 1.0);
    c = vec4(clamp(c.rgb, 0.0, 65000.0), clamp(c.a, 0.0, 1.0));
    vz_out = vec4(c.rgb * c.a, c.a);
${data.points.length > 0 ? '    vz_outPlace = vec4(vz_seenAt, vz_seenN);\n    vz_outTint = vec4(vz_seenTint, vz_seenLeft * c.a);\n' : ''}}
`
}

interface Assembled { readonly fragment: string; readonly author: string }

function assemble(data: ShaderData, who: string): Assembled {
    const { before, names, author, after } = glslFor(data.glsl, { who, up: data.up, own: [...data.uniforms, ...data.textures, ...data.points].map(({ name }) => name) })
    const reads = data.textures.map(({ name }) => `#define ${name}(p) vz_get_${name}(p)\n`).join(''), many = data.points.length > 0
    const shadertoy = data.entry === 'mainImage' ? '#define iResolution vec3(vz_size, 1.0)\n#define iTime vz_time\n' : ''
    return {
        author,
        fragment: `${SHADER_HEAD}${many ? 'layout(location = 0) out vec4 vz_out;\nlayout(location = 1) out vec4 vz_outPlace;\nlayout(location = 2) out vec4 vz_outTint;\n' : 'out vec4 vz_out;\n'}${SEEN_GLSL}${declared(data)}${readers(data)}${data.points.map(pointReader).join('')}${before}${names}${reads}${shadertoy}#line 1 1\n${author}\n#line 1 0\n${data.textures.map(({ name }) => `#undef ${name}\n`).join('')}${after}${main(data)}`,
    }
}

/** The distance from outlines, made one time from their segments. */
const SHAPE = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D segments;
uniform int count, edges;
uniform vec4 box;
uniform vec2 texels;
out vec4 color;
void main() {
    vec2 u = gl_FragCoord.xy / texels, p = box.xy + vec2(u.x, 1.0 - u.y) * box.zw;
    float near = 1e20;
    int turns = 0;
    for (int i = 0; i < count; i++) {
        vec4 s = texelFetch(segments, ivec2(i % 1024, i / 1024), 0);
        vec2 a = s.xy, d = s.zw - a, q = p - a;
        if (i < edges) {
            vec2 e = q - d * clamp(dot(q, d) / max(dot(d, d), 1e-20), 0.0, 1.0);
            near = min(near, dot(e, e));
            continue;
        }
        // How many times the outlines turn around the place says if it is inside.
        if (a.y <= p.y) { if (s.w > p.y && d.x * q.y - d.y * q.x > 0.0) turns++; }
        else if (s.w <= p.y && d.x * q.y - d.y * q.x < 0.0) turns--;
    }
    color = vec4(turns != 0 ? -sqrt(near) : sqrt(near), 0.0, 0.0, 1.0);
}`

function shapeTexture(gpu: Gpu, texture: Extract<ShaderTexture, { kind: 'shape' }>): WebGLTexture {
    const { gl } = gpu, [width, height] = texture.texels, { segments, edges, box } = texture, count = segments.length / 4
    return gpu.keep(segments, `shape ${width} ${height}`, () => {
        const made = gl.createTexture()!, framebuffer = gl.createFramebuffer()!
        const rows = padded(segments, 4), list = gpu.texture(rows, { width: 1024, height: rows.length / 4096, channels: 4, filter: 'near' })
        gl.bindTexture(gl.TEXTURE_2D, made)
        gpu.parameters(gl.TEXTURE_2D, 'smooth', 'edge')
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R16F, width, height)
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, made, 0)
        gl.viewport(0, 0, width, height)
        gl.disable(gl.BLEND)
        gpu.program(SHAPE).use().set({ count, edges, box, texels: [width, height] }).textures({ segments: list })
        gpu.fill(width, height)
        gl.deleteFramebuffer(framebuffer)
        return made
    }, width * height * 2, (made) => gl.deleteTexture(made))
}

function textureOf(gpu: Gpu, texture: ShaderTexture, view: GpuView): WebGLTexture {
    if (texture.kind === 'shape') return shapeTexture(gpu, texture)
    if (texture.kind !== 'numbers') return view.layer(texture.index)
    const { array, size, channels, smooth, repeat } = texture, outside = repeat ? 'repeat' : 'edge', filter = smooth ? 'smooth' : 'near'
    if (size.length === 1) {
        const rows = padded(array, channels)
        return gpu.texture(rows, { width: 1024, height: rows.length / channels / 1024, channels, filter: 'near' })
    }
    return gpu.texture(array, { width: size[0]!, height: size[1]!, ...(size.length === 3 ? { depth: size[2]! } : {}), channels, filter, outside })
}

export const shaderPainter: GpuPainter<ShaderData> = {
    draw(gpu: Gpu, target: GpuTarget, view: GpuView, data: ShaderData): void {
        const { gl } = gpu
        const textures = data.textures.map((texture) => textureOf(gpu, texture, view))
        const key = `${data.entry} ${data.returns} ${data.up} ${declared(data)} ${readers(data)} ${data.points.map(pointReader).join('')} ${data.glsl}`
        const { fragment, author } = gpu.keep(key, 'glsl', () => assemble(data, view.name), 0, () => {})
        const program = gpu.program(fragment, undefined, (log) => authorError(view.name, log, author, data))
        const m = view.matrix, p = view.toPixels, moments = data.times.length, moment = Math.min(moments - 1, Math.floor(view.shutter * moments))
        const common: Record<string, number | ArrayLike<number>> = {
            vz_toX: [m[0], m[2], m[4]], vz_toY: [m[1], m[3], m[5]], vz_size: view.size, vz_tall: view.height, vz_scale: view.scale, vz_time: data.times[moment]!,
            vz_toPixel: [p[0], p[1], 0, p[2], p[3], 0, p[4], p[5], 1], vz_many: view.count > 1 ? 1 : 0, vz_random: view.random, vz_lensAt: view.lens, vz_start: view.noise,
        }
        if (data.camera) {
            const c = data.camera.subarray(moment * CAMERA_NUMBERS, (moment + 1) * CAMERA_NUMBERS)
            Object.assign(common, { vz_eye: c.subarray(0, 3), vz_right: c.subarray(3, 6), vz_upward: c.subarray(6, 9), vz_forward: c.subarray(9, 12), vz_lens: c[12]!, vz_center: c.subarray(13, 15), vz_focus: c[15]!, vz_open: c[16]! })
        }
        const pictures = data.points.map((points, i) => points.read ? pointTexture(gpu, points, i, view, common) : null)
        // What a ray sees goes to textures of its own, so that the lights behind it are hidden and the ones before it light it.
        const seen = data.points.length > 0 ? gpu.surface('seen', view.width, view.height, ['rgba16f', 'rgba32f', 'rgba16f']) : null
        if (seen) gpu.into(seen)
        else target.begin()
        program.use().set(common).textures({ vz_grain: gpu.noise })
        data.points.forEach(({ name }, i) => { if (pictures[i]) program.textures({ [`vz_points_${name}`]: pictures[i]! }) })
        for (const { name, values, moments: own, counts } of data.uniforms) {
            const at = Math.min(own - 1, Math.floor(view.shutter * own)), size = values.length / own
            program.set({ [name]: values.subarray(at * size, (at + 1) * size), ...(counts ? { [`${name}Count`]: counts[at]! } : {}) })
        }
        data.textures.forEach(({ name, ...texture }, i) => program.textures({ [name]: textures[i]! }, texture.kind === 'numbers' && texture.size.length === 3 ? gl.TEXTURE_3D : gl.TEXTURE_2D))
        gpu.fill(view.width, view.height)
        if (seen) drawPoints(gpu, data.points, seen, target, view, common)
        // To ask for an error is to wait for the GPU, so it is asked one time for each program.
        gpu.keep(key, 'checked', () => {
            const error = gl.getError()
            if (error !== gl.NO_ERROR && !gl.isContextLost()) throw new GpuPictureError(`${view.name}: the GPU refused to draw (WebGL error ${error})`)
            return true
        }, 0, () => {})
    },
}
