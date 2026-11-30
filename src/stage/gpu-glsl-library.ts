/**
 * The GLSL library of pictures. In its code, all names start with `vz_`, so that they never meet a name of an author:
 * `gpu-glsl.ts` gives them their public names where an author uses them.
 */

import { TILE_READ } from './tile'

/** A part of the library. */
export interface GlslPart {
    readonly name: string
    /** Where it is in the docs. */
    readonly group: string
    /** How it is called, and what it is, for the docs and for messages. */
    readonly usage: string
    readonly code: string
    /** Functions of the author that it calls. */
    readonly calls?: readonly GlslCall[]
    /** It reads the map of an author for shadows, `float shadowMap(vec3 p)`: where there is one, or only where there is no `map`. */
    readonly shadows?: 'first' | 'last'
    /** Its name inside, where that is not `vz_` and the name. */
    readonly inside?: string
    /** For other parts only. */
    readonly hidden?: boolean
}
export type GlslCall = 'map' | 'land' | 'air' | 'airLight' | 'shadowMap'

const parts: GlslPart[] = []
let group = 'The picture and the camera'
const part = (name: string, usage: string, code: string, more: { calls?: readonly GlslCall[]; shadows?: GlslPart['shadows']; inside?: string; hidden?: boolean } = {}): void => { parts.push({ name, group, usage, code, ...more }) }

// ── The picture and the camera ──────────────────────────────────────────────

part('time', 'float time: the time of the film in seconds', '')
part('size', 'vec2 size: the size of the picture in stage units', '')
part('eye', 'vec3 eye: where the camera is', '')
part('focus', 'float focus: how far from the camera it is sharp', '')
part('aperture', 'float aperture: how far its lens is open, as the camera has it', '', { inside: 'vz_open' })
part('pixel', 'vec2 pixel: the pixel of the output, from the top left', '')
part('UP', 'vec3 UP: the direction that goes up', '')
part('Ray', 'struct Ray { vec3 origin; vec3 direction; }', 'struct vz_Ray { vec3 origin; vec3 direction; };\n')
part('Hit', 'struct Hit { bool found; float t; vec3 p; vec3 n; float id; }: t is the distance on the ray, p the place, n the direction that the surface looks to, and id the y of a map that returns vec2', 'struct vz_Hit { bool found; float t; vec3 p; vec3 n; float id; };\n')
part('Surface', 'struct Surface { vec3 color; float rough; float metal; vec3 glow; }', 'struct vz_Surface { vec3 color; float rough; float metal; vec3 glow; };\n')
part('surface', 'Surface surface(vec3 color, float rough) and surface(color, rough, metal): a surface with no glow', `
vz_Surface vz_surface(vec3 color, float rough, float metal) { return vz_Surface(color, rough, metal, vec3(0.0)); }
vz_Surface vz_surface(vec3 color, float rough) { return vz_Surface(color, rough, 0.0, vec3(0.0)); }
`)
part('height', 'float height(vec3 p): how high a place is', 'float vz_height(vec3 p) { return dot(p, vz_UP); }\n')
part('plan', 'vec2 plan(vec3 p): a place on the ground, as a map shows it', 'vec2 vz_plan(vec3 p) { return vz_UP.z > 0.5 ? p.xy : p.xz; }\n')
part('place', 'vec3 place(vec2 plan, float height): the place in space', 'vec3 vz_place(vec2 p, float h) { return vz_UP.z > 0.5 ? vec3(p, h) : vec3(p.x, h, p.y); }\n')
part('footprint', 'float footprint(float t): how wide a pixel is at a distance, in units of the scene', 'float vz_footprint(float t) { return t / max(vz_lens * vz_scale, 1e-6); }\n')
part('fine', 'float fine(float t, float size): how much of a detail of this size a pixel at a distance still shows, from 1 near the eye to 0 where it is finer than a pixel or out of focus', `
float vz_fine(float t, float size) { return 1.0 - smoothstep(0.35, 1.2, max(vz_footprint(t), 0.5 * vz_open * vz_many * abs(t / max(vz_focus, 1e-6) - 1.0)) / max(size, 1e-9)); }
`)
part('random', 'float random(int k) and random(int k, int stream): a random number of this pixel and this sample, from 0 to 1. Give another k for each use. The numbers of another stream are others for the same k', `
float vz_random1(int k, int stream) { return fract(vz_random[(k + stream) & 3] + vz_tile(vz_grain, ivec2(vz_pixel) + vz_start + k * ivec2(17, 37) + stream * ivec2(29, 11)) + float(k >> 2) * 0.6180339887 + float(stream) * 0.7548776662); }
float vz_random1(int k) { return fract(vz_random[k & 3] + vz_tile(vz_grain, ivec2(vz_pixel) + vz_start + k * ivec2(17, 37)) + float(k >> 2) * 0.6180339887); }
`, { inside: 'vz_random1' })
part('ray', 'Ray ray(vec2 at): the ray of the camera through a place of the picture', `
vz_Ray vz_ray(vec2 at) {
    vec3 d = vz_forward * vz_lens + vz_right * (at.x - vz_center.x) - vz_upward * (at.y - vz_center.y);
    if (vz_open <= 0.0 || vz_many < 0.5) return vz_Ray(vz_eye, normalize(d));
    // Each pixel turns the places on the lens, so that what is out of focus is fine noise, and not copies.
    float turn = 6.28318530718 * vz_tile(vz_grain, ivec2(vz_pixel) + vz_start), c = cos(turn), s = sin(turn);
    vec2 l = mat2(c, s, -s, c) * vz_lensAt * vz_open;
    vz_shift = vz_right * l.x + vz_upward * l.y;
    return vz_Ray(vz_eye + vz_shift, normalize(d * (vz_focus / vz_lens) - vz_shift));
}
`)
part('spot', 'vec2 spot(vec3 p): where a place is on the picture, in stage units, as node.spot gives it', `
vec2 vz_spot(vec3 p) { vec3 q = p - vz_eye; return vz_center + vec2(dot(q, vz_right), -dot(q, vz_upward)) * vz_lens / max(dot(q, vz_forward), 1e-6); }
`)
part('seen', 'void seen(Hit hit, Surface s): what the points of the picture light, and what hides them. seen(hit, s, left) also says how much of its light is left behind fog', `
void vz_seen(vz_Hit hit, vz_Surface s, float left) { vz_seenAt = hit.found ? hit.t : -1.0; vz_seenN = hit.n; vz_seenTint = s.color * (1.0 - 0.8 * s.metal); vz_seenLeft = left; }
void vz_seen(vz_Hit hit, vz_Surface s) { vz_seen(hit, s, 1.0); }
`)
part('fromScreen', 'vec3 fromScreen(vec3 color): the light of a color of a screen', '')
part('toScreen', 'vec3 toScreen(vec3 light): the color of a screen for light', '')
part('luma', 'float luma(vec3 light): how bright light is to an eye', 'float vz_luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }\n')
part('heat', 'vec3 heat(float kelvin): the color of a thing that glows with heat: 1900 is a candle, 2700 a bulb, 6500 daylight', `
vec3 vz_heat(float k) {
    float t = clamp(k, 800.0, 20000.0);
    vec3 c = t < 6600.0
        ? vec3(1.0, clamp(0.39008 * log(t / 100.0) - 0.63184, 0.0, 1.0), t < 1900.0 ? 0.0 : clamp(0.54321 * log(t / 100.0 - 10.0) - 1.19625, 0.0, 1.0))
        : vec3(clamp(1.29294 * pow(t / 100.0 - 60.0, -0.13320), 0.0, 1.0), clamp(1.12989 * pow(t / 100.0 - 60.0, -0.07551), 0.0, 1.0), 1.0);
    return vz_fromScreen(c);
}
`)

// ── Random numbers and noise ────────────────────────────────────────────────
group = 'Noise'

part('hash3', 'vec3 hash3(vec2 p) and hash3(vec3 p): three random numbers of a place, from 0 to 1', `
uvec3 vz_mixed(uvec3 v) {
    v = v * 1664525u + 1013904223u;
    v += v.yzx * v.zxy;
    v ^= v >> 16u;
    v += v.yzx * v.zxy;
    return v;
}
vec3 vz_hash3(vec3 p) { return vec3(vz_mixed(floatBitsToUint(p + 0.0)) >> 8u) / 16777216.0; }
vec3 vz_hash3(vec2 p) { return vz_hash3(vec3(p, 0.5)); }
vec3 vz_hash3(float p) { return vz_hash3(vec3(p, 1.5, 0.5)); }
`)
part('hash2', 'vec2 hash2(vec2 p) and hash2(vec3 p): two random numbers of a place, from 0 to 1', `
vec2 vz_hash2(vec3 p) { return vz_hash3(p).xy; }
vec2 vz_hash2(vec2 p) { return vz_hash3(vec3(p, 0.5)).xy; }
vec2 vz_hash2(float p) { return vz_hash3(vec3(p, 1.5, 0.5)).xy; }
`)
part('hash', 'float hash(float p), hash(vec2 p) and hash(vec3 p): a random number of a place, from 0 to 1', `
float vz_hash(vec3 p) { return vz_hash3(p).x; }
float vz_hash(vec2 p) { return vz_hash3(vec3(p, 0.5)).x; }
float vz_hash(float p) { return vz_hash3(vec3(p, 1.5, 0.5)).x; }
`)
// Random bits of the corners of a cell. The products of the corners are made one time for all of them.
const BITS = `
uint vz_bits(uvec3 q) { uint n = (q.x ^ q.y ^ q.z) * 2654435769u; return n ^ (n >> 15); }
vec3 vz_way(uint n) { return vec3(n & 1023u, (n >> 10) & 1023u, (n >> 20) & 1023u) * (2.0 / 1023.0) - 1.0; }
`
part('bits', '', BITS, { hidden: true })
part('noise', 'float noise(vec2 p) and noise(vec3 p): waves of random size, from about -1 to 1, with 0 as the mean', `
float vz_noise(vec3 p) {
    vec3 i = floor(p), f = p - i, g = f - 1.0, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    const uvec3 m = uvec3(1597334673u, 3812015801u, 2798796415u);
    uvec3 a = uvec3(ivec3(i)) * m, b = a + m;
    float n = mix(
        mix(mix(dot(vz_way(vz_bits(a)), f), dot(vz_way(vz_bits(uvec3(b.x, a.yz))), vec3(g.x, f.yz)), u.x),
            mix(dot(vz_way(vz_bits(uvec3(a.x, b.y, a.z))), vec3(f.x, g.y, f.z)), dot(vz_way(vz_bits(uvec3(b.xy, a.z))), vec3(g.xy, f.z)), u.x), u.y),
        mix(mix(dot(vz_way(vz_bits(uvec3(a.xy, b.z))), vec3(f.xy, g.z)), dot(vz_way(vz_bits(uvec3(b.x, a.y, b.z))), vec3(g.x, f.y, g.z)), u.x),
            mix(dot(vz_way(vz_bits(uvec3(a.x, b.yz))), vec3(f.x, g.yz)), dot(vz_way(vz_bits(b)), g), u.x), u.y), u.z);
    return n * 1.3;
}
float vz_noise(vec2 p) {
    vec2 i = floor(p), f = p - i, g = f - 1.0, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    const uvec2 m = uvec2(1597334673u, 3812015801u);
    uvec2 a = uvec2(ivec2(i)) * m, b = a + m;
    return 1.4 * mix(mix(dot(vz_way(vz_bits(uvec3(a, 7u))).xy, f), dot(vz_way(vz_bits(uvec3(b.x, a.y, 7u))).xy, vec2(g.x, f.y)), u.x),
                     mix(dot(vz_way(vz_bits(uvec3(a.x, b.y, 7u))).xy, vec2(f.x, g.y)), dot(vz_way(vz_bits(uvec3(b, 7u))).xy, g), u.x), u.y);
}
`)
part('valueNoise', 'float valueNoise(vec2 p) and valueNoise(vec3 p): smooth random numbers, from 0 to 1', `
float vz_valueOf(uint n) { return float(n >> 8) / 16777216.0; }
float vz_valueNoise(vec3 p) {
    vec3 i = floor(p), f = p - i;
    f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    const uvec3 m = uvec3(1597334673u, 3812015801u, 2798796415u);
    uvec3 a = uvec3(ivec3(i)) * m, b = a + m;
    return mix(mix(mix(vz_valueOf(vz_bits(a)), vz_valueOf(vz_bits(uvec3(b.x, a.yz))), f.x), mix(vz_valueOf(vz_bits(uvec3(a.x, b.y, a.z))), vz_valueOf(vz_bits(uvec3(b.xy, a.z))), f.x), f.y),
               mix(mix(vz_valueOf(vz_bits(uvec3(a.xy, b.z))), vz_valueOf(vz_bits(uvec3(b.x, a.y, b.z))), f.x), mix(vz_valueOf(vz_bits(uvec3(a.x, b.yz))), vz_valueOf(vz_bits(b)), f.x), f.y), f.z);
}
float vz_valueNoise(vec2 p) {
    vec2 i = floor(p), f = p - i;
    f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    const uvec2 m = uvec2(1597334673u, 3812015801u);
    uvec2 a = uvec2(ivec2(i)) * m, b = a + m;
    return mix(mix(vz_valueOf(vz_bits(uvec3(a, 7u))), vz_valueOf(vz_bits(uvec3(b.x, a.y, 7u))), f.x), mix(vz_valueOf(vz_bits(uvec3(a.x, b.y, 7u))), vz_valueOf(vz_bits(uvec3(b, 7u))), f.x), f.y);
}
`)
part('fbm', 'float fbm(vec2 p, int octaves) and fbm(vec3 p, int octaves): noise of many sizes, from about -0.6 to 0.6. 5 octaves when left out', `
float vz_fbm(vec3 p, int octaves) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < octaves; i++) { s += a * vz_noise(p); p = mat3(0.0, 0.8, 0.6, -0.8, 0.36, -0.48, -0.6, -0.48, 0.64) * p * 2.03 + 17.3; a *= 0.5; }
    return s;
}
float vz_fbm(vec2 p, int octaves) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < octaves; i++) { s += a * vz_noise(p); p = mat2(0.8, 0.6, -0.6, 0.8) * p * 2.03 + 17.3; a *= 0.5; }
    return s;
}
float vz_fbm(vec3 p) { return vz_fbm(p, 5); }
float vz_fbm(vec2 p) { return vz_fbm(p, 5); }
`)
part('tile', 'vec4 tile(vec3 p) and tile(vec3 p, float wide): noise that is read and not computed, so it costs little. x is fbm of 4 octaves, y noise with 2 waves in a unit, z how far it is to the edge of one of 2 cells in a unit, and w noise with 4 waves in a unit. wide is how wide a pixel is in units of p, so that nothing boils far away', `
uniform highp sampler3D vz_volume;
vec4 vz_tileAt(vec3 p, float wide) { return ${TILE_READ}; }
vec4 vz_tileAt(vec3 p) { return vz_tileAt(p, 0.0); }
`, { inside: 'vz_tileAt' })
part('tileFbm', 'float tileFbm(vec3 p, int octaves) and tileFbm(vec3 p, int octaves, float wide): fbm from tile. One read is up to 5 octaves, and each 4 more are one more read. 5 octaves when left out', `
float vz_tileFbm(vec3 p, int octaves, float wide) {
    float a = 1.0, s = 0.0;
    for (int i = max((octaves + 2) / 4, 1); i > 0; i--) { s += a * vz_tileAt(p, wide).x; p = mat3(0.0, 0.8, 0.6, -0.8, 0.36, -0.48, -0.6, -0.48, 0.64) * p * 16.3 + 17.3; wide *= 16.3; a *= 0.0625; }
    return s;
}
float vz_tileFbm(vec3 p, int octaves) { return vz_tileFbm(p, octaves, 0.0); }
float vz_tileFbm(vec3 p) { return vz_tileAt(p, 0.0).x; }
`)
part('ridges', 'float ridges(vec2 p, int octaves) and ridges(vec3 p, int octaves): noise with sharp crests, as of mountains, from 0 to about 1', `
float vz_ridges(vec3 p, int octaves) {
    float a = 0.5, s = 0.0, w = 1.0;
    for (int i = 0; i < octaves; i++) { float n = 1.0 - abs(vz_noise(p)); n *= n; s += a * n * w; w = clamp(n * 1.6, 0.0, 1.0); p = mat3(0.0, 0.8, 0.6, -0.8, 0.36, -0.48, -0.6, -0.48, 0.64) * p * 2.07 + 9.1; a *= 0.5; }
    return s;
}
float vz_ridges(vec2 p, int octaves) {
    float a = 0.5, s = 0.0, w = 1.0;
    for (int i = 0; i < octaves; i++) { float n = 1.0 - abs(vz_noise(p)); n *= n; s += a * n * w; w = clamp(n * 1.6, 0.0, 1.0); p = mat2(0.8, 0.6, -0.6, 0.8) * p * 2.07 + 9.1; a *= 0.5; }
    return s;
}
`)
part('voronoi', 'vec3 voronoi(vec2 p) and voronoi(vec3 p): cells. x is the distance to the nearest point, y the distance to the edge of the cell, z a random number of the cell', `
vec3 vz_voronoi(vec3 p) {
    vec3 c = floor(p), f = p - c;
    float a = 1e9, b = 1e9, id = 0.0;
    const uvec3 m = uvec3(1597334673u, 3812015801u, 2798796415u);
    uvec3 base = uvec3(ivec3(c)) * m;
    for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
        uint n = vz_bits(base + uvec3(ivec3(i, j, k)) * m);
        vec3 d = vec3(i, j, k) + 0.5 + 0.5 * vz_way(n) - f;
        float l = dot(d, d);
        if (l < a) { b = a; a = l; id = float((n >> 4) & 1023u) / 1023.0; } else b = min(b, l);
    }
    a = sqrt(a);
    b = sqrt(b);
    return vec3(a, (b - a) * 0.5, id);
}
vec3 vz_voronoi(vec2 p) {
    vec2 c = floor(p), f = p - c, near = vec2(0.0);
    float a = 1e9, edge = 1e9, id = 0.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
        vec2 o = vec2(i, j), h = vz_hash2(c + o), d = o + h - f;
        float l = dot(d, d);
        if (l < a) { a = l; near = d; id = fract(h.x * 91.7 + h.y * 17.3); }
    }
    for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
        vec2 o = vec2(i, j), d = o + vz_hash2(c + o) - f, e = d - near;
        if (dot(e, e) > 1e-5) edge = min(edge, dot(0.5 * (d + near), normalize(e)));
    }
    return vec3(sqrt(a), edge, id);
}
`)

// ── Distances ───────────────────────────────────────────────────────────────
group = 'Distances'

part('sdSphere', 'float sdSphere(vec3 p, float r): a ball', 'float vz_sdSphere(vec3 p, float r) { return length(p) - r; }\n')
part('sdBox', 'float sdBox(vec3 p, vec3 halfSize) and sdBox(vec2 p, vec2 halfSize): a block', `
float vz_sdBox(vec3 p, vec3 b) { vec3 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0); }
float vz_sdBox(vec2 p, vec2 b) { vec2 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }
`)
part('sdRoundBox', 'float sdRoundBox(vec3 p, vec3 halfSize, float r) and sdRoundBox(vec2 p, vec2 halfSize, float r): the size has the round edge in it', `
float vz_sdRoundBox(vec3 p, vec3 b, float r) { return vz_sdBox(p, b - r) - r; }
float vz_sdRoundBox(vec2 p, vec2 b, float r) { return vz_sdBox(p, b - r) - r; }
`)
part('sdCylinder', 'float sdCylinder(vec3 p, float r, float halfHeight): it stands up', `
float vz_sdCylinder(vec3 p, float r, float h) { vec2 d = vec2(length(vz_plan(p)) - r, abs(vz_height(p)) - h); return min(max(d.x, d.y), 0.0) + length(max(d, 0.0)); }
`)
part('sdCone', 'float sdCone(vec3 p, float r1, float r2, float halfHeight): it stands up, with the radius r1 at its foot and r2 at its top', `
float vz_sdCone(vec3 p, float r1, float r2, float h) {
    vec2 q = vec2(length(vz_plan(p)), vz_height(p)), k1 = vec2(r2, h), k2 = vec2(r2 - r1, 2.0 * h);
    vec2 ca = vec2(q.x - min(q.x, q.y < 0.0 ? r1 : r2), abs(q.y) - h), cb = q - k1 + k2 * clamp(dot(k1 - q, k2) / dot(k2, k2), 0.0, 1.0);
    return (cb.x < 0.0 && ca.y < 0.0 ? -1.0 : 1.0) * sqrt(min(dot(ca, ca), dot(cb, cb)));
}
`)
part('sdCapsule', 'float sdCapsule(vec3 p, vec3 a, vec3 b, float r): from a to b', `
float vz_sdCapsule(vec3 p, vec3 a, vec3 b, float r) { vec3 q = p - a, d = b - a; return length(q - d * clamp(dot(q, d) / max(dot(d, d), 1e-12), 0.0, 1.0)) - r; }
`)
part('sdTorus', 'float sdTorus(vec3 p, float R, float r): a ring that lies flat', `
float vz_sdTorus(vec3 p, float R, float r) { return length(vec2(length(vz_plan(p)) - R, vz_height(p))) - r; }
`)
part('sdEllipsoid', 'float sdEllipsoid(vec3 p, vec3 r): nearly a distance', `
float vz_sdEllipsoid(vec3 p, vec3 r) { float k = length(p / r), l = length(p / (r * r)); return l > 0.0 ? k * (k - 1.0) / l : -min(r.x, min(r.y, r.z)); }
`)
part('sdCircle', 'float sdCircle(vec2 p, float r): a disc', 'float vz_sdCircle(vec2 p, float r) { return length(p) - r; }\n')
part('sdSegment', 'float sdSegment(vec2 p, vec2 a, vec2 b): the distance to a line from a to b', `
float vz_sdSegment(vec2 p, vec2 a, vec2 b) { vec2 q = p - a, d = b - a; return length(q - d * clamp(dot(q, d) / max(dot(d, d), 1e-12), 0.0, 1.0)); }
`)
part('smin', 'float smin(float a, float b, float k): two shapes as one, with a round of size k where they meet', 'float vz_smin(float a, float b, float k) { k = max(k, 1e-6); float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }\n')
part('smax', 'float smax(float a, float b, float k): what two shapes share, or with -b a cut, with a round of size k', 'float vz_smax(float a, float b, float k) { k = max(k, 1e-6); float h = max(k - abs(a - b), 0.0) / k; return max(a, b) + h * h * k * 0.25; }\n')
part('extrude', 'float extrude(float d, float z, float halfDepth): a flat shape, such as letters, with a thickness', `
float vz_extrude(float d, float z, float h) { vec2 w = vec2(d, abs(z) - h); return min(max(w.x, w.y), 0.0) + length(max(w, 0.0)); }
`)
part('revolve', 'vec2 revolve(vec3 p, float offset): the place in a profile that turns around the axis that goes up', 'vec2 vz_revolve(vec3 p, float o) { return vec2(length(vz_plan(p)) - o, vz_height(p)); }\n')
part('carve', 'float carve(float body, float letters, float below, float depth): letters cut in a body, as a chisel does. below is how far under the face of the body the place is', `
float vz_carve(float body, float letters, float below, float depth) {
    // The walls go down at 45 degrees and meet, so a thin stroke is not as deep as a wide one.
    return max(body, -max((letters + below) * 0.7071, below - depth));
}
`)
part('raise', 'float raise(float body, float letters, float below, float height): letters that stand on a body, with a bevel', `
float vz_raise(float body, float letters, float below, float height) { return min(body, max(max(letters, -below - height), (letters - below - height * 0.6) * 0.7071)); }
`)
part('turn', 'vec2 turn(vec2 p, float angle): a place turned around 0', 'vec2 vz_turn(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }\n')
part('repeat', 'vec2 repeat(vec2 p, vec2 cell) and repeat(vec3 p, vec3 cell): the place in a cell of a pattern, from its middle', `
vec2 vz_repeat(vec2 p, vec2 c) { return p - c * floor(p / c + 0.5); }
vec3 vz_repeat(vec3 p, vec3 c) { return p - c * floor(p / c + 0.5); }
float vz_repeat(float p, float c) { return p - c * floor(p / c + 0.5); }
`)
part('cover', 'float cover(float d): how much of a pixel a flat shape covers, for paint: d is its distance in stage units', 'float vz_cover(float d) { return clamp(0.5 - d * vz_scale, 0.0, 1.0); }\n')

// ── Rays ────────────────────────────────────────────────────────────────────
group = 'Rays'

part('normal', 'vec3 normal(vec3 p, float step): the direction that the surface of the map looks to. step is 0.001 when left out', `
vec3 vz_normal(vec3 p, float e) {
    // The loop keeps the compiler from writing the map four times.
    vec3 n = vec3(0.0);
    for (int i = min(0, int(vz_tall)); i < 4; i++) {
        vec3 d = 0.5773 * (2.0 * vec3((((i + 3) >> 1) & 1), ((i >> 1) & 1), (i & 1)) - 1.0);
        n += d * vz_scene(p + d * e);
    }
    return normalize(n);
}
vec3 vz_normal(vec3 p) { return vz_normal(p, 0.001); }
`, { calls: ['map'] })
part('march', 'Hit march(Ray ray), march(ray, far), march(ray, far, steps) and march(ray, far, steps, true): the first place of the map on a ray. far is 100 and steps is 160 when left out. A ray that has no more steps near a surface is a hit, and with true it is not, where it goes past', `
vz_Hit vz_march(vz_Ray ray, float far, int steps, bool sure) {
    float t = 0.0, d = 0.0, fine = 0.0, before = 0.0, way = 0.0;
    for (int i = 0; i < (sure ? steps + 48 : steps) && t < far; i++) {
        d = vz_scene(ray.origin + ray.direction * t);
        fine = max(0.00015, vz_footprint(t) * 0.4);
        if (d < fine || sure && i == steps - 1 && d > fine * 24.0) break;
        // A ray that is to be sure goes on: straight to the surface that it runs along, or past it.
        way = i >= steps && d < before && d < fine * 24.0 ? way * d / (before - d) : d;
        before = d;
        t += way;
    }
    // A ray that runs along a surface ends before it is on it, and it is near enough.
    if (t >= far || d > fine * (sure ? 1.0 : 24.0)) return vz_Hit(false, far, ray.origin + ray.direction * far, vec3(0.0), -1.0);
    // A map that is not quite a distance lets the ray go in. It comes back to the surface.
    for (int i = 0; i < 3; i++) { t += d; d = vz_scene(ray.origin + ray.direction * t); }
    vec3 p = ray.origin + ray.direction * t;
    return vz_Hit(true, t, p, vz_normal(p, max(0.0004, vz_footprint(t) * 0.75)), vz_sceneId(p));
}
vz_Hit vz_march(vz_Ray ray, float far, int steps) { return vz_march(ray, far, steps, false); }
vz_Hit vz_march(vz_Ray ray, float far) { return vz_march(ray, far, 160, false); }
vz_Hit vz_march(vz_Ray ray) { return vz_march(ray, 100.0, 160, false); }
`, { calls: ['map'] })
part('marchLand', 'Hit marchLand(Ray ray, float far, int steps): the first place of a land on a ray, for a float land(vec2 p) of yours that gives its height', `
vec3 vz_landNormal(vec2 p, float e) {
    float a = vz_landAt(p - vec2(e, 0)) - vz_landAt(p + vec2(e, 0)), b = vz_landAt(p - vec2(0, e)) - vz_landAt(p + vec2(0, e));
    return normalize(vz_place(vec2(a, b), 2.0 * e));
}
vz_Hit vz_marchLand(vz_Ray ray, float far, int steps) {
    float t = 0.01, before = 0.0, d = 1.0;
    for (int i = 0; i < steps && t < far; i++) {
        vec3 p = ray.origin + ray.direction * t;
        d = vz_height(p) - vz_landAt(vz_plan(p));
        if (d < 0.0) break;
        before = t;
        t += max(d * 0.45, vz_footprint(t) * 0.6);
    }
    if (d >= 0.0) return vz_Hit(false, far, ray.origin + ray.direction * far, vec3(0.0), -1.0);
    for (int i = 0; i < 7; i++) { float m = 0.5 * (before + t); vec3 p = ray.origin + ray.direction * m; if (vz_height(p) < vz_landAt(vz_plan(p))) t = m; else before = m; }
    vec3 p = ray.origin + ray.direction * t;
    return vz_Hit(true, t, p, vz_landNormal(vz_plan(p), max(0.002, vz_footprint(t))), 0.0);
}
vz_Hit vz_marchLand(vz_Ray ray, float far) { return vz_marchLand(ray, far, 300); }
`, { calls: ['land'] })
part('landShadow', 'float landShadow(vec3 p, vec3 toLight, float far, float soft): how much of a light comes to a place of a land', `
float vz_landShadow(vec3 p, vec3 l, float far, float soft) {
    float open = 1.0, t = 0.02 + vz_random1(9) * 0.03;
    for (int i = 0; i < 64 && t < far; i++) {
        vec3 q = p + l * t;
        float d = vz_height(q) - vz_landAt(vz_plan(q));
        open = min(open, d / (soft * t));
        if (open < -1.0) break;
        t += clamp(d * 0.6, 0.02 + 0.015 * t, 0.2 * far);
    }
    open = max(open, -1.0);
    return 0.25 * (1.0 + open) * (1.0 + open) * (2.0 - open);
}
`, { calls: ['land'] })
part('shadow', 'float shadow(vec3 p, vec3 toLight), shadow(p, toLight, far, soft) and shadow(p, toLight, far, soft, steps): how much of a light comes to a place, from 0 to 1. soft is the size of the light over its distance: 0.01 is the sun, 0.1 a window', `
float vz_shadow(vec3 p, vec3 l, float far, float soft, int steps) {
    // It starts some pixels away from the surface, whatever the units of the scene are.
    float start = vz_footprint(distance(p, vz_eye)) * (2.0 + 2.0 * vz_random1(8)) + 1e-4, open = 1.0, t = start, least = start + 0.06 * far / float(steps);
    float before = -1.0, gone = 1.0, entry = -1.0, steep = 0.0, exit = 0.0, up = 0.0, after = 0.0, sheet = -1.0;
    bool middle = false;
    soft = max(soft, 0.001);
    for (int i = 0; i < steps && t < far; i++) {
        float d = vz_scene(p + l * t);
        // Half of the light is hidden where the middle of its ray touches a thing.
        open = min(open, d / (soft * t));
        if (middle) {
            // A thing that is as deep in its middle as the slopes of its two sides allow has no edge near, so it hides all of the light.
            open = min(open, -smoothstep(0.6, 0.95, -d / max(min(steep * (t - entry), up * (exit - t)), 1e-6)));
            middle = false;
            entry = -1.0;
            t = after;
        } else {
            float slope = i > 0 ? (d - before) / gone : 0.0, fine = 0.08 * start + 0.01 * soft * t;
            // It is at the other side of a sheet that has no inside.
            if (d >= 0.0 && d <= sheet && (slope > 0.3 || d < 1e-6)) return 0.0;
            if (d < 0.0 && before >= 0.0) { entry = t - d / slope; steep = -slope; }
            before = d;
            gone = d < 0.0 ? max(fine, max(-2.0 * d, 0.5 * (t - entry))) : clamp(d, min(least, 0.5 * start + 0.045 * t), max(0.2 * far, least));
            // A ray that will go in goes just in, and not past a thing that is thin.
            sheet = -1.0;
            if (d >= 0.0 && slope < 0.0 && fine - d / slope <= gone) {
                gone = fine - d / slope;
                if (slope < -0.6) sheet = 1.5 * fine;
            }
            if (d >= 0.0 && entry >= 0.0) {
                // It came out.
                exit = t - d / slope;
                up = slope;
                after = t;
                t = 0.5 * (entry + exit);
                middle = true;
            }
        }
        if (open <= -1.0) return 0.0;
        if (!middle) t += gone;
    }
    return 0.25 * (1.0 + open) * (1.0 + open) * (2.0 - open);
}
float vz_shadow(vec3 p, vec3 l, float far, float soft) { return vz_shadow(p, l, far, soft, 44); }
float vz_shadow(vec3 p, vec3 l) { return vz_shadow(p, l, 30.0, 0.02, 44); }
`, { calls: ['map'], shadows: 'first' })
part('shadowTo', 'float shadowTo(vec3 p, vec3 lamp, float radius): how much of a lamp of this radius a place sees', `
float vz_shadowTo(vec3 p, vec3 at, float r) { vec3 d = at - p; float far = length(d); return vz_shadow(p, d / far, max(0.01, far - r), r / far); }
`, { calls: ['map'], shadows: 'first' })
part('occlusion', 'float occlusion(vec3 p, vec3 n, float reach): how open a place is to the light around it, from 0 in a corner to 1. reach is 0.5 when left out', `
float vz_occlusion(vec3 p, vec3 n, float reach) {
    float dark = 0.0, weight = 1.0;
    for (int i = 0; i < 6; i++) {
        float h = reach * (0.02 + (float(i) + vz_random1(10)) / 6.0);
        dark += (h - vz_scene(p + n * h)) * weight / reach;
        weight *= 0.72;
    }
    // Some light comes from what is near too, so a corner is never all dark.
    return clamp(exp(-1.15 * max(dark, 0.0)) * 1.02, 0.0, 1.0);
}
float vz_occlusion(vec3 p, vec3 n) { return vz_occlusion(p, n, 0.5); }
`, { calls: ['map'], shadows: 'last' })
part('thin', 'float thin(vec3 p, vec3 n, float depth): how much light comes through a thing from behind, from 0 to 1, for wax, leaves and skin', `
float vz_thin(vec3 p, vec3 n, float depth) {
    float s = 0.0;
    for (int i = 0; i < 6; i++) { float h = depth * (0.7 + float(i) + vz_random1(11)) / 6.7; s += clamp(1.0 + vz_scene(p - n * h) / h, 0.0, 1.0); }
    return s / 6.0;
}
`, { calls: ['map'] })
part('nearRay', 'vec2 nearRay(Ray ray, vec3 p): how near a ray comes to a place, and the distance on the ray where it does', `
vec2 vz_nearRay(vz_Ray ray, vec3 p) { float t = max(0.0, dot(p - ray.origin, ray.direction)); return vec2(length(ray.origin + ray.direction * t - p), t); }
`)
part('ground', 'Hit ground(Ray ray, float height): where a ray meets a flat ground at this height', `
vz_Hit vz_ground(vz_Ray ray, float h) {
    float down = vz_height(ray.direction), t = (h - vz_height(ray.origin)) / (abs(down) < 1e-7 ? -1e-7 : down);
    return vz_Hit(t > 0.0, t > 0.0 ? t : 1e9, ray.origin + ray.direction * (t > 0.0 ? t : 1e9), vz_UP * -sign(down), 0.0);
}
`)
part('noHit', '', 'const vz_Hit vz_noHit = vz_Hit(false, 1e9, vec3(0.0), vec3(0.0), -1.0);\n', { hidden: true })
part('inBox', 'bool inBox(Ray ray, vec3 low, vec3 high, out float t0, out float t1): does a ray go through a box, and where does it go in and out. t0 is 0 for a ray that starts in the box', `
bool vz_inBox(vz_Ray ray, vec3 low, vec3 high, out float t0, out float t1) {
    vec3 inv = 1.0 / mix(ray.direction, vec3(1e-9), lessThan(abs(ray.direction), vec3(1e-9))), a = (low - ray.origin) * inv, b = (high - ray.origin) * inv, s = min(a, b), e = max(a, b);
    t0 = max(max(s.x, s.y), max(s.z, 0.0));
    t1 = min(e.x, min(e.y, e.z));
    return t1 > t0;
}
`)
part('hitBox', 'Hit hitBox(Ray ray, vec3 low, vec3 high): where a ray meets a box with these corners. From inside, it meets its walls, as in a room', `
vz_Hit vz_hitBox(vz_Ray ray, vec3 low, vec3 high) {
    float t0, t1;
    if (!vz_inBox(ray, low, high, t0, t1)) return vz_noHit;
    float t = t0 > 0.0 ? t0 : t1;
    vec3 p = ray.origin + ray.direction * t, q = (p - 0.5 * (low + high)) / (0.5 * (high - low)), a = abs(q), n = step(a.yzx, a) * step(a.zxy, a) * sign(q);
    return vz_Hit(true, t, p, normalize(t0 > 0.0 ? n : -n), 0.0);
}
`)
part('hitBall', 'Hit hitBall(Ray ray, vec3 at, float r): where a ray meets a ball. From inside, it meets the other side', `
vz_Hit vz_hitBall(vz_Ray ray, vec3 at, float r) {
    // From the place on the ray that is next to the ball, or a small one far away is lost in the precision of a float.
    float s = dot(at - ray.origin, ray.direction);
    vec3 o = ray.origin + ray.direction * s - at;
    float h = r * r - dot(o, o);
    if (h < 0.0 || r <= 0.0) return vz_noHit;
    h = sqrt(h);
    float t = s - h > 0.0 ? s - h : s + h;
    if (t <= 0.0) return vz_noHit;
    vec3 n = (o + ray.direction * (t - s)) / r;
    return vz_Hit(true, t, at + n * r, s - h > 0.0 ? n : -n, 0.0);
}
`)
part('hitRound', 'Hit hitRound(Ray ray, vec3 a, vec3 b, float r1, float r2): where a ray meets a limb that has the radius r1 at a and r2 at b, with round ends', `
vz_Hit vz_hitRound(vz_Ray ray, vec3 a, vec3 b, float r1, float r2) {
    vec3 ba = b - a, d = ray.direction;
    // From a place on the ray that is near, or a thin pole far away is lost in the precision of a float.
    float s = max(dot(0.5 * (a + b) - ray.origin, d) - 0.5 * length(ba) - 1.5 * max(r1, r2), 0.0), rr = r1 - r2, m0 = dot(ba, ba), d2 = m0 - rr * rr;
    vec3 oa = ray.origin + d * s - a, ob = oa - ba;
    float m1 = dot(ba, oa), m2 = dot(ba, d), m3 = dot(d, oa), m6 = dot(d, ob), t = 1e9;
    vec3 n = vec3(0.0);
    if (d2 > 0.0) {
        float k2 = d2 - m2 * m2, k1 = d2 * m3 - m1 * m2 + m2 * rr * r1, k0 = d2 * dot(oa, oa) - m1 * m1 + m1 * rr * r1 * 2.0 - m0 * r1 * r1, h = k1 * k1 - k0 * k2;
        if (h >= 0.0) {
            // The first of two places that is on the side, between the two round ends.
            h = sqrt(h);
            float q = -k1 - (k1 < 0.0 ? -h : h), u = q / (abs(k2) < 1e-12 ? 1e-12 : k2), v = k0 / (abs(q) < 1e-12 ? 1e-12 : q);
            for (int i = 0; i < 2; i++) {
                float w = i == 0 ? min(u, v) : max(u, v), y = m1 - r1 * rr + w * m2;
                if (w > 0.0 && w < t && y > 0.0 && y < d2) {
                    vec3 g = d2 * (oa + d * w) - ba * y;
                    if (dot(g, d) < 0.0) { t = w; n = normalize(g); }
                }
            }
        }
    }
    float h1 = m3 * m3 - dot(oa, oa) + r1 * r1, h2 = m6 * m6 - dot(ob, ob) + r2 * r2, t1 = -m3 - sqrt(max(h1, 0.0)), t2 = -m6 - sqrt(max(h2, 0.0));
    // A round end counts only behind its side, so that a ray from inside meets none of it.
    if (h1 > 0.0 && t1 > 0.0 && t1 < t && (d2 <= 0.0 || m1 - r1 * rr + t1 * m2 < 0.001 * d2)) { t = t1; n = (oa + d * t) / r1; }
    if (h2 > 0.0 && t2 > 0.0 && t2 < t && (d2 <= 0.0 || m1 - r1 * rr + t2 * m2 > 0.999 * d2)) { t = t2; n = (ob + d * t) / r2; }
    if (t > 1e8) return vz_noHit;
    return vz_Hit(true, s + t, ray.origin + d * s + d * t, n, 0.0);
}
`)
part('hitCapsule', 'Hit hitCapsule(Ray ray, vec3 a, vec3 b, float r): where a ray meets a limb from a to b, with round ends', 'vz_Hit vz_hitCapsule(vz_Ray ray, vec3 a, vec3 b, float r) { return vz_hitRound(ray, a, b, r, r); }\n')
part('hitTube', 'Hit hitTube(Ray ray, vec3 a, vec3 b, float r): where a ray meets a round bar from a to b, with flat ends', `
vz_Hit vz_hitTube(vz_Ray ray, vec3 a, vec3 b, float r) {
    vec3 ba = b - a, d = ray.direction;
    float m0 = dot(ba, ba), s = max(dot(0.5 * (a + b) - ray.origin, d) - 0.5 * length(ba) - 1.5 * r, 0.0);
    // A bar that has not grown yet.
    if (m0 == 0.0 || r <= 0.0) return vz_noHit;
    vec3 oa = ray.origin + d * s - a;
    float m1 = dot(ba, oa), m2 = dot(ba, d), k2 = max(m0 - m2 * m2, 1e-9 * m0), k1 = m0 * dot(d, oa) - m1 * m2, k0 = m0 * dot(oa, oa) - m1 * m1 - r * r * m0, h = k1 * k1 - k2 * k0;
    if (h < 0.0) return vz_noHit;
    h = sqrt(h);
    float t = (-k1 - h) / k2, y = m1 + t * m2;
    vec3 n = (oa + d * t - ba * y / m0) / r;
    if (y <= 0.0 || y >= m0) {
        // Not on its side, so it is on the end that the ray comes to.
        if (m2 == 0.0) return vz_noHit;
        t = ((m2 > 0.0 ? 0.0 : m0) - m1) / m2;
        if (abs(k1 + k2 * t) > h) return vz_noHit;
        n = -sign(m2) * ba / sqrt(m0);
    }
    if (t <= 0.0) return vz_noHit;
    return vz_Hit(true, s + t, ray.origin + d * s + d * t, n, 0.0);
}
`)
part('nearer', 'Hit nearer(Hit a, Hit b) and vec2 nearer(vec2 a, vec2 b): the one that is nearer to the eye, and the one of two results of a map that is nearer', `
vec2 vz_nearer(vec2 a, vec2 b) { return a.x < b.x ? a : b; }
vz_Hit vz_nearer(vz_Hit a, vz_Hit b) { if (b.found && (!a.found || b.t < a.t)) return b; return a; }
`)
part('glossy', 'vec3 glossy(vec3 direction, vec3 n, float rough, int k): where a rough mirror sends a ray. It is random for each sample', `
vec3 vz_glossy(vec3 d, vec3 n, float rough, int k) {
    float a = rough * rough, u = vz_random1(k * 2 + 20), v = vz_random1(k * 2 + 21), c = sqrt((1.0 - u) / (1.0 + (a * a - 1.0) * u)), s = sqrt(max(0.0, 1.0 - c * c)), turn = 6.28318530718 * v;
    vec3 x = normalize(abs(n.z) < 0.9 ? cross(n, vec3(0, 0, 1)) : cross(n, vec3(1, 0, 0))), y = cross(n, x);
    vec3 h = n * c + (x * cos(turn) + y * sin(turn)) * s, r = reflect(d, h);
    return dot(r, n) > 0.0 ? r : reflect(d, n);
}
`)
part('bumped', 'vec3 bumped(vec3 n, vec3 p, float scale, float amount): the direction n with bumps of noise, of this many for each unit', `
vec3 vz_bumped(vec3 n, vec3 p, float scale, float amount) {
    const float e = 0.02;
    vec3 q = p * scale;
    float o = vz_fbm(q, 4);
    vec3 g = vec3(vz_fbm(q + vec3(e, 0, 0), 4), vz_fbm(q + vec3(0, e, 0), 4), vz_fbm(q + vec3(0, 0, e), 4)) - o;
    g = g / e * amount;
    return normalize(n - (g - n * dot(g, n)));
}
`)

// ── Light ───────────────────────────────────────────────────────────────────
group = 'Light'

part('fresnel', 'float fresnel(float cosine, float f0): how much a surface reflects, from f0 when you look straight at it to 1 at its side', 'float vz_fresnel(float c, float f0) { float m = clamp(1.0 - c, 0.0, 1.0); return f0 + (1.0 - f0) * m * m * m * m * m; }\n')
part('shade', 'vec3 shade(Surface s, Hit hit, Ray ray, vec3 toLight, vec3 light): what a surface gives back of a light from one direction. With light 1, a white surface that looks to it is 1', `
vec3 vz_shade(vz_Surface s, vec3 n, vec3 v, vec3 l, vec3 light) {
    float nl = dot(n, l);
    if (nl <= 0.0) return vec3(0.0);
    vec3 h = normalize(v + l);
    float nv = max(dot(n, v), 1e-3), nh = clamp(dot(n, h), 0.0, 1.0), a = max(0.0016, s.rough * s.rough), a2 = a * a, q = nh * nh * (a2 - 1.0) + 1.0;
    vec3 f0 = mix(vec3(0.04), s.color, s.metal);
    float m = 1.0 - clamp(dot(v, h), 0.0, 1.0), m2 = m * m;
    vec3 f = f0 + (1.0 - f0) * m2 * m2 * m;
    // The distribution has no pi, as the color has none, so a white mirror gives back what a white wall does.
    float shine = min(a2 / (q * q), 4096.0) * 0.5 / (nl * sqrt(nv * nv * (1.0 - a2) + a2) + nv * sqrt(nl * nl * (1.0 - a2) + a2));
    return (s.color * (1.0 - s.metal) * (1.0 - f) + f * shine) * nl * light;
}
vec3 vz_shade(vz_Surface s, vz_Hit hit, vz_Ray ray, vec3 l, vec3 light) { return vz_shade(s, hit.n, -ray.direction, l, light); }
`)
part('reachOf', 'float reachOf(float distance, float reach): how strong a lamp is at a distance: 1 at a third of its reach, and 0 from its reach on', `
float vz_reachOf(float d, float reach) { float k = d / reach, w = clamp(1.0 - k * k * k * k, 0.0, 1.0), third = reach / 3.0; return third * third / (d * d + third * third * 0.0025) * w * w; }
`)
part('lamp', 'vec3 lamp(Surface s, Hit hit, Ray ray, vec3 at, vec3 color, float reach): a lamp with a place, with no shadow. Multiply it with shadowTo(hit.p, at, radius)', `
vec3 vz_lamp(vz_Surface s, vz_Hit hit, vz_Ray ray, vec3 at, vec3 color, float reach) {
    vec3 d = at - hit.p;
    float far = length(d);
    return far >= reach ? vec3(0.0) : vz_shade(s, hit.n, -ray.direction, d / far, color * vz_reachOf(far, reach));
}
`)
part('spotlamp', 'vec3 spotlamp(Surface s, Hit hit, Ray ray, vec3 at, vec3 aim, float cone, vec3 color, float reach): a lamp that looks at a place. cone is how wide its light is, in radians', `
vec3 vz_spotlamp(vz_Surface s, vz_Hit hit, vz_Ray ray, vec3 at, vec3 aim, float cone, vec3 color, float reach) {
    float in_ = dot(normalize(aim - at), normalize(hit.p - at));
    return vz_lamp(s, hit, ray, at, color, reach) * smoothstep(cos(cone * 0.5), cos(cone * 0.38), in_);
}
`)
part('around', 'vec3 around(Surface s, Hit hit, Ray ray, vec3 top, vec3 side, vec3 below): the light of the sky, of the horizon and of the ground. Multiply it with occlusion(hit.p, hit.n)', `
vec3 vz_aroundAt(vec3 d, vec3 top, vec3 side, vec3 below) { float h = vz_height(d); return h > 0.0 ? mix(side, top, sqrt(h)) : mix(side, below, sqrt(-h)); }
vec3 vz_around(vz_Surface s, vz_Hit hit, vz_Ray ray, vec3 top, vec3 side, vec3 below) {
    float h = vz_height(hit.n), nv = clamp(dot(hit.n, -ray.direction), 0.0, 1.0);
    vec3 from = mix(below, top, h * 0.5 + 0.5) * 0.6 + side * 0.4, r = normalize(mix(reflect(ray.direction, hit.n), hit.n, s.rough * s.rough * 0.7));
    vec3 f0 = mix(vec3(0.04), s.color, s.metal), f = f0 + (max(vec3(1.0 - s.rough), f0) - f0) * pow(1.0 - nv, 5.0);
    return s.color * (1.0 - s.metal) * (1.0 - f) * from + f * mix(vz_aroundAt(r, top, side, below), from, s.rough * s.rough) + s.glow;
}
`)
part('Window', 'struct Window { vec3 at; vec3 x; vec3 y; vec3 color; vec2 panes; float bar; }: a rectangle of light, as a window, a soft box or the mouth of a furnace', 'struct vz_Window { vec3 at; vec3 x; vec3 y; vec3 color; vec2 panes; float bar; };\n')
part('window', 'Window window(vec3 at, vec3 x, vec3 y, vec3 color) and window(at, x, y, color, vec2 panes, float bar): its middle, its two half sides, its light, how many panes it has across and up, and how wide the bars between them are', `
vz_Window vz_window(vec3 at, vec3 x, vec3 y, vec3 color, vec2 panes, float bar) { return vz_Window(at, x, y, color, panes, bar); }
vz_Window vz_window(vec3 at, vec3 x, vec3 y, vec3 color) { return vz_Window(at, x, y, color, vec2(1.0), 0.0); }
`)
part('quad', '', `
// The part of a circle that the arc between two directions is, times the z of its axis.
float vz_arc(vec3 a, vec3 b) {
    // A place in the corner of a window has no direction to it.
    a *= inversesqrt(max(dot(a, a), 1e-30));
    b *= inversesqrt(max(dot(b, b), 1e-30));
    float x = dot(a, b), y = abs(x), v = (0.8543985 + (0.4965155 + 0.0145206 * y) * y) / (3.4175940 + (4.1616724 + y) * y);
    return (a.x * b.y - a.y * b.x) * (x > 0.0 ? v : 0.5 * inversesqrt(max(1.0 - x * x, 1e-7)) - v);
}
// How much of the light of all around a place comes from a rectangle, where the light from z counts most, and less to its
// sides. With a frame that is longer in x and y, what counts is a narrow lobe around z, which is what a rough mirror sees.
float vz_quad(vec3 q, vec3 x, vec3 y, mat3 frame) {
    vec3 c = q * frame, u = x * frame, v = y * frame, corner[4] = vec3[4](c - u - v, c + u - v, c + u + v, c - u + v), out_ = vec3(0.0), in_ = vec3(0.0);
    float sum = 0.0;
    bool cut = false;
    for (int i = 0; i < 4; i++) {
        vec3 a = corner[i], b = corner[(i + 1) & 3];
        if (a.z < 0.0 && b.z < 0.0) continue;
        if (a.z < 0.0) { a = mix(a, b, a.z / (a.z - b.z)); in_ = a; cut = true; }
        else if (b.z < 0.0) { b = mix(a, b, a.z / (a.z - b.z)); out_ = b; cut = true; }
        sum += vz_arc(a, b);
    }
    if (cut) sum += vz_arc(out_, in_);
    return min(abs(sum), 1.0);
}
`, { hidden: true, inside: 'vz_quad' })
part('windowLight', 'vec3 windowLight(Window w, vec3 p, vec3 n): the light of a window on a place that looks to n, with no shadow. Multiply it with the color of the place and with windowShadow(w, p). In front of a large window, it is the color of the window', `
vec3 vz_windowLight(vz_Window w, vec3 p, vec3 n) {
    vec3 x = normalize(abs(n.z) < 0.9 ? cross(n, vec3(0, 0, 1)) : cross(n, vec3(1, 0, 0)));
    vec2 bars = clamp(w.bar * w.panes * 0.5 / vec2(length(w.x), length(w.y)), 0.0, 1.0);
    return w.color * (vz_quad(w.at - p, w.x, w.y, mat3(x, cross(n, x), n)) * (1.0 - bars.x) * (1.0 - bars.y));
}
`)
part('windowShadow', 'float windowShadow(Window w, vec3 p): how much of a window a place sees. Each sample looks at another place of the window, so a large one has the soft shadow that it has', `
float vz_windowShadow(vz_Window w, vec3 p) {
    vec3 d = w.at + w.x * (1.8 * vz_random1(13) - 0.9) + w.y * (1.8 * vz_random1(14) - 0.9) - p;
    float far = length(d);
    return vz_shadow(p, d / far, 0.98 * far, clamp(0.2 * max(length(w.x), length(w.y)) / far, 0.02, 0.15), 36);
}
`, { calls: ['map'], shadows: 'first' })
part('windowSeen', 'vec3 windowSeen(Window w, vec3 p, vec3 d, float rough) and windowSeen(w, p, d, rough, vec3 way): what a mirror of this roughness at p sees of a window, where d is the direction of the mirror image. A mirror that is rougher in one way, as brushed metal is, has that way, and its length is how rough it is there', `
float vz_bars(float u, float bar, float soft) {
    // The part of a way that bars cover, at each whole number one bar.
    vec2 x = u + vec2(soft, -soft) + 0.5, sum = floor(x) * bar + clamp(fract(x) - 0.5 + 0.5 * bar, 0.0, bar);
    return (sum.x - sum.y) / (2.0 * soft);
}
vec3 vz_windowSeen(vz_Window w, vec3 p, vec3 d, float rough, vec3 way) {
    vec3 q = w.at - p, x = way - d * dot(way, d), y, n = cross(w.x, w.y);
    float strong = dot(way, way), narrow = max(2.0 * rough * rough, 0.0015);
    if (dot(x, x) < 1e-8) { x = abs(d.z) < 0.9 ? cross(d, vec3(0, 0, 1)) : cross(d, vec3(1, 0, 0)); strong = 0.0; }
    x = normalize(x);
    y = cross(d, x);
    vec2 wide = vec2(max(2.0 * strong, narrow), narrow);
    float share = vz_quad(q, w.x, w.y, mat3(x / wide.x, y / wide.y, d));
    if (share < 1e-4) return vec3(0.0);
    float lx = length(w.x), ly = length(w.y), face = dot(d, n), t = dot(q, n) / (abs(face) < 1e-6 ? 1e-6 : face);
    if (w.bar > 0.0 || w.panes.x * w.panes.y > 1.5) {
        // Where the image is on the glass, in panes, and how far the roughness spreads it.
        vec3 hit = d * t - q, gx = w.x / lx - n * (dot(d, w.x) / (lx * face)), gy = w.y / ly - n * (dot(d, w.y) / (ly * face));
        vec2 panes = max(w.panes, 1.0), size = 2.0 * vec2(lx, ly) / panes, u = clamp(vec2(dot(hit, w.x) / (lx * lx), dot(hit, w.y) / (ly * ly)), -1.0, 1.0), at = (u * 0.5 + 0.5) * panes;
        vec2 soft = max(abs(t) * vec2(length(vec2(dot(gx, x), dot(gx, y)) * wide), length(vec2(dot(gy, x), dot(gy, y)) * wide)) / size, 0.002), bar = min(w.bar / size, 1.0);
        share *= (1.0 - vz_bars(at.x, bar.x, soft.x)) * (1.0 - vz_bars(at.y, bar.y, soft.y));
        // The sky is brighter at the top of a window, and no pane of old glass is like the next one.
        vec2 pane = floor(min(at, panes - 0.001));
        share *= (0.94 + 0.16 * u.y) * (1.0 + 0.14 * (vz_hash(pane) - 0.5) * (1.0 - smoothstep(0.05, 0.4, max(soft.x, soft.y))));
    }
    return w.color * max(share, 0.0);
}
vec3 vz_windowSeen(vz_Window w, vec3 p, vec3 d, float rough) { return vz_windowSeen(w, p, d, rough, vec3(0.0)); }
`)
part('windowShade', 'vec3 windowShade(Surface s, Hit hit, Ray ray, Window w): what a surface gives back of a window, with its mirror image. Multiply it with windowShadow(w, hit.p)', `
vec3 vz_windowShade(vz_Surface s, vz_Hit hit, vz_Ray ray, vz_Window w) {
    float nv = clamp(dot(hit.n, -ray.direction), 0.0, 1.0), m = 1.0 - nv, m2 = m * m;
    vec3 f0 = mix(vec3(0.04), s.color, s.metal), f = f0 + (max(vec3(1.0 - s.rough), f0) - f0) * m2 * m2 * m, r = normalize(mix(reflect(ray.direction, hit.n), hit.n, s.rough * s.rough * 0.7));
    vec3 c = f * vz_windowSeen(w, hit.p, r, s.rough);
    return s.metal < 1.0 ? c + s.color * (1.0 - s.metal) * (1.0 - f) * vz_windowLight(w, hit.p, hit.n) : c;
}
`)
part('sky', 'vec3 sky(vec3 direction, vec3 toSun): the sky of a clear day, of an evening or of a night, from where the sun is', `
vec3 vz_sky(vec3 d, vec3 sun) {
    // One scattering in air that gets thin with its height, and the light that the rest of the air gives. A unit is a kilometer.
    const vec3 blue = vec3(5.8e-3, 13.5e-3, 33.1e-3), ozone = vec3(0.65e-3, 1.88e-3, 0.085e-3) * 11.0;
    const float haze = 3.0e-3;
    float up = max(vz_height(d), 0.0), b = 6371.0 * up, far = min(sqrt(b * b + 2.0 * 6371.0 * 60.0) - b, 500.0), c = clamp(dot(d, sun), -1.0, 1.0), s = vz_height(sun);
    float rayleigh = 0.0597 * (1.0 + c * c), mie = 0.1194 * 0.4224 * (1.0 + c * c) / (2.5776 * pow(1.5776 - 1.52 * c, 1.5));
    // How much air is on the way to the sun, from 1 overhead to 38 at the horizon.
    float way = 1.0 / max(0.0263, s + 0.15 * pow(max(2.0, 57.29578 * (asin(clamp(s, -1.0, 1.0)) + 0.0678)), -1.253));
    vec3 r = vec3(0.0), m = vec3(0.0), around = vec3(0.0);
    float thickR = 0.0, thickM = 0.0, before = 0.0;
    for (int i = 0; i < 18; i++) {
        float k = (float(i) + 1.0) / 18.0, t = far * k * k, dt = t - before, q = (t + before) * 0.5;
        before = t;
        float h = sqrt(6371.0 * 6371.0 + q * q + 2.0 * 6371.0 * q * up) - 6371.0, dr = exp(-h / 8.0) * dt, dm = exp(-h / 1.2) * dt;
        // Half of its own step, so that the first step is not all in the open.
        vec3 eye = exp(-(blue * (thickR + dr * 0.5) + haze * 1.1 * (thickM + dm * 0.5)));
        thickR += dr;
        thickM += dm;
        // Under the horizon, the shadow of the earth climbs.
        float lit = smoothstep(-1.0, 1.0, (h - 6371.0 * 0.5 * s * s * step(s, 0.0)) / (2.0 + h * 0.3));
        vec3 a = eye * exp(-(blue * 8.0 * exp(-h / 8.0) + haze * 1.3 * exp(-h / 1.2) + ozone) * way) * lit;
        r += a * dr;
        m += a * dm;
        around += eye * dr;
    }
    float day = smoothstep(-0.22, 0.25, s);
    vec3 more = around * blue * mix(vec3(0.020, 0.030, 0.052), vec3(0.055, 0.070, 0.085), clamp(s, 0.0, 1.0)) * day * day;
    return 13.0 * (r * blue * rayleigh + m * haze * mie) + more * 6.0 + vec3(0.0005, 0.0009, 0.0020) * (1.0 - 0.4 * up);
}
`)
part('stars', 'vec3 stars(vec3 direction, float amount): stars. 1 is a clear night', `
vec3 vz_stars(vec3 d, float amount) {
    vec3 sum = vec3(0.0);
    // A star that is out of focus is a disc. The ray through the middle of the lens and a wider star give the disc with no noise.
    float wide = max(1.1 / max(vz_lens * vz_scale, 1.0), 0.7 * vz_open * vz_many / max(vz_focus, 1e-3));
    d = normalize(d * vz_focus / max(dot(d, vz_forward), 0.2) + vz_shift);
    for (int k = 0; k < 3; k++) {
        float cells = k == 0 ? 40.0 : k == 1 ? 90.0 : 180.0;
        vec3 a = abs(d), q = a.x > a.y && a.x > a.z ? vec3(d.yz / d.x, d.x > 0.0 ? 1.0 : 2.0) : a.y > a.z ? vec3(d.xz / d.y, d.y > 0.0 ? 3.0 : 4.0) : vec3(d.xy / d.z, d.z > 0.0 ? 5.0 : 6.0);
        vec2 u = q.xy * cells, c = floor(u);
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            vec2 o = c + vec2(i, j);
            vec3 h = vz_hash3(vec3(o, q.z + float(k) * 10.0));
            if (h.z > 0.42) continue;
            vec2 e = (u - o - h.xy) / cells;
            float bright = pow(h.z / 0.42, -1.0) * 0.06 / (1.0 + float(k) * 1.5), r = max(wide, 0.0004);
            vec3 tint = mix(vec3(1.0, 0.82, 0.62), vec3(0.72, 0.85, 1.0), vz_hash(vec3(o, 3.0)));
            // A star is a point, so its light stays the same however wide a pixel is.
            sum += tint * min(bright, 1.6) * exp(-dot(e, e) / (r * r)) * min(1.0, 4e-7 / (r * r) * 2.2);
        }
    }
    return sum * amount;
}
`)
part('moon', 'vec3 moon(vec3 direction, vec3 toMoon, float radius): the disc of a full moon with its seas. radius is in radians, and 0.0046 is the real one', `
vec3 vz_moon(vec3 d, vec3 to, float r) {
    float c = dot(d, to);
    if (c < 0.5) return vec3(0.0);
    vec3 x = normalize(cross(to, abs(to.z) < 0.99 ? vec3(0, 0, 1) : vec3(1, 0, 0))), y = cross(x, to);
    vec2 q = vec2(dot(d, x), dot(d, y)) / r;
    float l = length(q), edge = 1.5 / max(vz_lens * vz_scale * r, 1.0);
    if (l > 1.0 + edge) return vec3(0.0);
    float z = sqrt(max(0.0, 1.0 - l * l));
    vec3 s = vec3(q, z);
    float seas = smoothstep(-0.15, 0.35, vz_fbm(s * 1.7 + 3.1, 5)), rough = vz_fbm(s * 9.0, 4);
    return vec3(1.0, 0.96, 0.88) * mix(0.5, 1.0, seas) * (0.94 + 0.12 * rough) * (0.72 + 0.28 * z) * smoothstep(1.0 + edge, 1.0 - edge, l);
}
`)

// ── Air ─────────────────────────────────────────────────────────────────────
group = 'Air, snow and sparks'

part('fog', 'float fog(Ray ray, float t, float density, float falloff): how much of a ray is lost in fog that lies on the ground, from 0 to 1. density is at the height 0. falloff is how fast it gets thin with the height, and 0 is even fog', `
float vz_fog(vz_Ray ray, float t, float density, float falloff) {
    float h = vz_height(ray.origin), k = vz_height(ray.direction) * falloff;
    float thick = density * exp(min(-h * falloff, 20.0)) * (abs(k * t) < 1e-3 ? t : (1.0 - exp(clamp(-k * t, -60.0, 40.0))) / k);
    return 1.0 - exp(-max(thick, 0.0));
}
`)
part('lampAir', 'float lampAir(Ray ray, float t, vec3 at, float radius): the light that even air gives back around a lamp, along a ray to the distance t', `
float vz_lampAir(vz_Ray ray, float t, vec3 at, float r) {
    vec3 q = ray.origin - at;
    float b = dot(ray.direction, q), s = sqrt(max(max(dot(q, q) - b * b, 0.0) + r * r, 1e-8));
    return (atan((t + b) / s) - atan(b / s)) / s;
}
`)
part('throughAir', 'vec4 throughAir(Ray ray, float t, int steps): a way through air of yours: float air(vec3 p) is how thick it is, and vec3 airLight(vec3 p) the light at a place. rgb is the light of the air, and a is what is left of the light behind it: color * a.a + a.rgb', `
vec4 vz_throughAir(vz_Ray ray, float t, int steps) {
    vec3 sum = vec3(0.0);
    float left = 1.0, dt = t / float(steps), start = vz_random1(12);
    for (int i = 0; i < steps; i++) {
        vec3 p = ray.origin + ray.direction * (float(i) + start) * dt;
        float thick = vz_airAt(p);
        if (thick <= 0.0) continue;
        float stays = exp(-thick * dt);
        sum += vz_airLightAt(p) * left * (1.0 - stays);
        left *= stays;
        if (left < 0.003) break;
    }
    return vec4(sum, left);
}
`, { calls: ['air', 'airLight'] })
part('snowfall', 'float snowfall(Ray ray, float t, float amount): flakes of snow that fall in front of the distance t. 1 is a lot', `
float vz_snowfall(vz_Ray ray, float t, float amount) {
    float sum = 0.0;
    for (int k = 0; k < 16; k++) {
        float far = 0.55 * pow(1.26, float(k)) + 0.15;
        if (far > t) break;
        vec3 p = ray.origin + ray.direction * far;
        float cell = 0.16 + far * 0.06;
        vec3 drift = vz_UP * vz_time * (0.75 + 0.2 * sin(float(k) * 2.1)) + vz_place(vec2(sin(vz_time * 0.5 + float(k)), cos(vz_time * 0.4 + float(k) * 1.7)) * 0.25, 0.0);
        p += drift;
        vec3 c = floor(p / cell - 0.5);
        for (int j = 0; j < 8; j++) {
            vec3 o = c + vec3(j & 1, (j >> 1) & 1, j >> 2), h = vz_hash3(o + float(k) * 31.0);
            if (h.x > amount * 0.22) continue;
            vec3 g = vz_hash3(o + float(k) * 31.0 + 0.5), q = (o + 0.15 + 0.7 * g) * cell - p;
            float deep = dot(q, ray.direction), r = 0.004 + 0.008 * h.y, wide = max(r, vz_footprint(far) * 0.7), d2 = max(dot(q, q) - deep * deep, 0.0);
            // A flake fades before its cell is too far from the ray, so nothing cuts it.
            sum += exp(-d2 / (wide * wide)) * (r * r) / (wide * wide) * smoothstep(0.5, 0.3, abs(deep) / cell);
        }
    }
    return min(sum, 1.0);
}
`)
part('sparks', 'vec3 sparks(Ray ray, float t, vec3 at, int count, float speed, float life): sparks that fly up from a place and fall, nearer than the distance t', `
vec3 vz_sparks(vz_Ray ray, float t, vec3 at, int count, float speed, float life) {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < count; i++) {
        vec3 h = vz_hash3(float(i) + 0.5);
        float own = life * (0.5 + 0.5 * h.x), turn = vz_time / own + h.y, n = floor(turn), age = (turn - n) * own;
        vec3 g = vz_hash3(vec3(float(i), n, 7.0)), v = vz_place((g.xy - 0.5) * 1.6, 0.6 + 0.8 * g.z) * speed * (0.5 + 0.8 * g.x);
        vec3 a = at + v * age - vz_UP * age * age * 1.6, b = a - (v - vz_UP * age * 3.2) * 0.018;
        // The nearest points of the ray and of the short way that the spark flies while the shutter is open.
        vec3 d = b - a, w = ray.origin - a;
        float e = dot(d, ray.direction), k = dot(d, d) - e * e, s = clamp(k > 1e-9 ? (dot(d, w) - e * dot(ray.direction, w)) / k : 0.0, 0.0, 1.0);
        vec3 q = a + d * s;
        float far = dot(q - ray.origin, ray.direction);
        if (far < 0.0 || far > t) continue;
        float r = max(0.004, vz_footprint(far) * 0.8), off = length(q - ray.origin - ray.direction * far), left = 1.0 - age / own;
        sum += vz_heat(1100.0 + 1500.0 * left) * exp(-off * off / (r * r)) * (0.004 / r) * 14.0 * left;
    }
    return sum;
}
`)

// ── Water ───────────────────────────────────────────────────────────────────
group = 'Water'

part('waves', 'vec3 waves(vec2 p, float time, float amount, float footprint): the direction that water looks to. amount is how steep its waves are, and footprint how wide a pixel is there', `
vec3 vz_waves(vec2 p, float t, float amount, float wide) {
    vec2 slope = vec2(0.0), q = p;
    float f = 0.9, weight = 1.0, all = 0.0;
    for (int i = 0; i < 20; i++) {
        float turn = float(i) * 2.399963 + 0.7;
        vec2 d = vec2(cos(turn), sin(turn));
        float x = dot(q, d) * f + t * sqrt(9.8 * f) * 0.6 + float(i) * 1.7, e = exp(sin(x) - 1.0), run = e * cos(x);
        // A wave that is finer than a pixel is rough water, and not a pattern.
        slope += d * run * f * weight * (1.0 - smoothstep(0.6, 2.4, f * wide));
        q -= d * run * weight * 0.10;
        all += weight;
        weight *= 0.81;
        f *= 1.19;
    }
    return normalize(vz_place(-slope * amount / all, 1.0));
}
`)

export const GLSL_LIBRARY: readonly GlslPart[] = parts
