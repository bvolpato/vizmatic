/** The shaders of a field: its surface for the eye, and its depth for a map of shadows. */
import { glslFor, SHADER_HEAD } from '../../gpu-glsl'
import type { FieldBody } from './field'

const types = ['', 'float', 'vec2', 'vec3', 'vec4']

/** The GLSL of an author with a function of a name. An expression becomes one. */
function bodyOf(text: string, type: string, name: string): string {
    return new RegExp(`\\b${type}\\s+${name}\\s*\\(`).test(text) ? text : `${type} ${name}(vec3 p) { return ${text.trim().replace(/;$/, '')}; }`
}

/** The box of a field, with no arrays: its points come from their numbers. */
export const FIELD_VERTEX = `#version 300 es
precision highp float;
uniform vec3 vf_low, vf_high;
uniform mat4 vf_place, vf_clip;
out vec3 vf_at;
void main() {
    const int corners[36] = int[](0,2,1, 1,2,3, 4,5,6, 5,7,6, 0,1,4, 1,5,4, 2,6,3, 3,6,7, 0,4,2, 2,4,6, 1,3,5, 3,7,5);
    int k = corners[gl_VertexID];
    vec3 p = mix(vf_low, vf_high, vec3(k & 1, (k >> 1) & 1, (k >> 2) & 1));
    vf_at = (vf_place * vec4(p, 1.0)).xyz;
    gl_Position = vf_clip * vec4(vf_at, 1.0);
}`

/** The text of a fragment shader of a field, and the text of the author in it. */
export function fieldFragment(body: Pick<FieldBody, 'glsl' | 'paint' | 'names'>, kind: 'surface' | 'shadow', moving: boolean): { fragment: string; author: string } {
    const text = `${bodyOf(body.glsl, 'float', 'map')}${body.paint ? `\n${bodyOf(body.paint, 'vec3', 'paint')}` : ''}`, own = [...body.names.map(({ name }) => name), 'map', 'paint']
    const { before, names, author, after } = glslFor(text, { who: 'field3d', up: 'z', own })
    const declared = body.names.map(({ name, size }) => `uniform ${types[size]} ${name};\n`).join('')
    return {
        author,
        fragment: `${SHADER_HEAD}in vec3 vf_at;\n${kind === 'surface' ? 'layout(location = 0) out vec4 vf_color;\nlayout(location = 1) out vec4 vf_normal;\nlayout(location = 2) out vec4 vf_surface;\nlayout(location = 3) out vec4 vf_where;\n' : ''}${declared}${before}${names}#line 1 1\n${author}\n#line 1 0\n${after}
uniform vec3 vf_low, vf_high, vf_eye, vf_way, vf_forward;
uniform mat4 vf_place, vf_back, vf_clip;
uniform int vf_steps;
uniform float vf_step, vf_pixel, vf_part, vf_near;
uniform vec4 vf_paint, vf_look, vf_side;
uniform bool vf_far, vf_zero;
${moving ? 'uniform mat4 vf_before, vf_after;\nuniform mat2 vf_toPixel;\nuniform float vf_share;\nuniform vec4 vf_cameras[8];\n' : ''}
vec3 vf_gradient(vec3 p, float e) {
    vec2 k = vec2(1.0, -1.0);
    return k.xyy * map(p + k.xyy * e) + k.yyx * map(p + k.yyx * e) + k.yxy * map(p + k.yxy * e) + k.xxx * map(p + k.xxx * e);
}
${moving ? 'vec3 vf_seen(int c, vec3 w) { vec3 q = w - vf_cameras[c].xyz; float d = dot(q, vf_cameras[c + 3].xyz), l = vf_cameras[c].w; return vec3(dot(q, vf_cameras[c + 1].xyz) * l + vf_cameras[c + 1].w * d, vf_cameras[c + 2].w * d - dot(q, vf_cameras[c + 2].xyz) * l, d); }\n' : ''}
vec2 vf_toOct(vec3 n) { n /= abs(n.x) + abs(n.y) + abs(n.z); return n.z >= 0.0 ? n.xy : (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0); }
void main() {
    vz_pixel = gl_FragCoord.xy;
    // The way of the eye, or of the light, in the scene and in the body. One of the way is as long as it is in the scene.
    vec3 way = vf_far ? vf_way : normalize(vf_at - vf_eye), from = vf_far ? vf_at - vf_way * 1e4 : vf_eye;
    vec3 o = (vf_back * vec4(vf_far ? vf_at : vf_eye, 1.0)).xyz, d = mat3(vf_back) * way;
    vec3 inv = 1.0 / mix(d, vec3(1e-9), lessThan(abs(d), vec3(1e-9))), a = (vf_low - o) * inv, b = (vf_high - o) * inv, low = min(a, b), high = max(a, b);
    float t = max(low.x, max(low.y, low.z)), end = min(high.x, min(high.y, high.z)), unit = length(d);
    if (!vf_far) t = max(t, vf_near);
    // A mirror shows what is on its side of the plane.
    if (vf_side.xyz != vec3(0.0)) {
        float under = vf_side.w - dot(vf_side.xyz, vf_eye), up = dot(vf_side.xyz, way);
        if (under > 0.0) { if (up <= 0.0) discard; t = max(t, under / up); }
    }
    if (t >= end) discard;
    bool found = false;
    float last = 0.0;
    for (int i = 0; i < vf_steps; i++) {
        float far = map(o + d * t) / unit, least = vf_pixel * (vf_far ? 1.0 : t) * 0.5;
        if (far < least) { found = true; break; }
        last = far * vf_step;
        t += last;
        if (t > end) break;
    }
    // A ray that has no more steps and is near to the surface is on it.
    if (!found) { if (t > end || map(o + d * t) / unit > vf_pixel * (vf_far ? 1.0 : t) * 4.0) discard; }
    vec3 p = o + d * t, w = (vf_place * vec4(p, 1.0)).xyz;
    vec4 c = vf_clip * vec4(w, 1.0);
    gl_FragDepth = clamp(vf_zero ? c.z / c.w : c.z / c.w * 0.5 + 0.5, 0.0, 1.0);
${kind === 'surface' ? `    float e = max(1e-5, vf_pixel * t * unit * 0.7);
    vec3 g = vf_gradient(p, e), n = normalize(transpose(mat3(vf_back)) * g), view = -way;
    float facing = dot(n, view);
    if (facing < 0.0) n = normalize(n - view * facing);
    vec3 tint = vf_paint.rgb${body.paint ? ' * paint(p)' : ''};
    vf_color = vec4(tint, vf_paint.a);
    vf_normal = vec4(n, vf_look.x);
    vf_surface = vec4(vf_toOct(n), vf_look.y, vf_look.z);
    vec2 moved = vec2(0.0);
${moving ? '    vec3 q0 = vf_seen(0, (vf_before * vec4(p, 1.0)).xyz), q1 = vf_seen(4, (vf_after * vec4(p, 1.0)).xyz);\n    if (q0.z > 0.001 && q1.z > 0.001) moved = vf_toPixel * (q1.xy / q1.z - q0.xy / q0.z) * vf_share;\n' : ''}    vf_where = vec4(dot(w - vf_eye, vf_forward), moved, vf_part + 0.96);` : ''}
}`,
    }
}
