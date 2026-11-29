/** The shaders of solids. The formulas of the light are those of solid-light.ts, so that a film keeps its mood. */

export const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
`

/** The numbers of a material, and the places of the parts. */
const TABLES = `
uniform sampler2D places;
uniform sampler2D materials;
uniform ivec2 momentsOf;
vec4 placeRow(int moment, int part, int row) { int k = (moment * momentsOf.y + part) * 3 + row; return texelFetch(places, ivec2(k % 1536, k / 1536), 0); }
vec4 material(int part, int k) { int n = part * 6 + k; return texelFetch(materials, ivec2(n % 1536, n / 1536), 0); }
`

/**
 * The vertex shader of everything that has triangles. MANY: many things of one mesh. MOVING: it gives how far a point
 * goes while the shutter is open. SHADOW: only its place, for a map of shadows.
 */
export const VERTEX = (defines: string) => `${HEAD}${defines}
layout(location = 0) in vec3 aPoint;
layout(location = 1) in vec4 aNormal;
layout(location = 2) in vec2 aUV;
layout(location = 3) in vec4 aColor;
#ifdef MANY
layout(location = 4) in vec4 aRow0;
layout(location = 5) in vec4 aRow1;
layout(location = 6) in vec4 aRow2;
layout(location = 7) in vec4 aTint;
#ifdef MOVING
layout(location = 8) in vec4 aFrom0;
layout(location = 9) in vec4 aFrom1;
layout(location = 10) in vec4 aFrom2;
layout(location = 11) in vec4 aTo0;
layout(location = 12) in vec4 aTo1;
layout(location = 13) in vec4 aTo2;
#endif
uniform int onePart;
// The middle of the mesh, and how far it goes from there.
uniform vec4 ball;
uniform float pixels;
#else
layout(location = 4) in uint aPart;
#endif
#ifdef LIVE
layout(location = 5) in vec3 aWay;
#endif
${TABLES}
uniform ivec3 moment;
uniform vec3 shares;
uniform vec3 eyes[3];
uniform vec3 rights[3];
uniform vec3 ups[3];
uniform vec3 forwards[3];
uniform vec4 lenses[3];
uniform vec3 clipX, clipY;
uniform vec2 clipZ;
#ifdef SHADOW
uniform mat4 shadow;
#else
out vec3 vPoint;
out vec3 vNormal;
out vec2 vUV;
out vec4 vColor;
flat out int vPart;
#ifdef MOVING
out vec3 vBefore;
out vec3 vAfter;
#endif
#endif
void rows(int at, int part, out vec4 a, out vec4 b, out vec4 c) {
#ifdef MANY
    a = aRow0; b = aRow1; c = aRow2;
#ifdef MOVING
    float f = shares[at];
    if (f < 0.5) { a = mix(aFrom0, aRow0, f * 2.0); b = mix(aFrom1, aRow1, f * 2.0); c = mix(aFrom2, aRow2, f * 2.0); }
    else { a = mix(aRow0, aTo0, f * 2.0 - 1.0); b = mix(aRow1, aTo1, f * 2.0 - 1.0); c = mix(aRow2, aTo2, f * 2.0 - 1.0); }
#endif
#else
    a = placeRow(moment[at], part, 0); b = placeRow(moment[at], part, 1); c = placeRow(moment[at], part, 2);
#endif
}
vec3 seen(vec3 p, int at) {
    vec3 q = p - eyes[at];
    float d = dot(q, forwards[at]);
    return vec3(lenses[at].y * d + dot(q, rights[at]) * lenses[at].x, lenses[at].z * d - dot(q, ups[at]) * lenses[at].x, d);
}
void main() {
#ifdef MANY
    int part = onePart;
#else
    int part = int(aPart);
#endif
    vec4 a, b, c;
    rows(0, part, a, b, c);
    vec4 point = vec4(aPoint, 1.0);
    vec3 p = vec3(dot(a, point), dot(b, point), dot(c, point));
#ifdef SHADOW
    gl_Position = shadow * vec4(p, 1.0);
    if (a.x == 0.0 && a.y == 0.0 && a.z == 0.0 && b.x == 0.0 && b.y == 0.0 && b.z == 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
#else
    vec3 x = vec3(a.x, b.x, c.x), y = vec3(a.y, b.y, c.y), z = vec3(a.z, b.z, c.z), turned = cross(y, z);
    vec3 n = turned * aNormal.x + cross(z, x) * aNormal.y + cross(x, y) * aNormal.z;
    vNormal = dot(x, turned) < 0.0 ? -n : n;
    vUV = aUV;
    vPart = part;
#ifdef MANY
    vColor = vec4(aTint.rgb * aColor.rgb, aTint.a);
    if (aTint.a > 0.0) {
        // A light that is smaller than a pixel would be in some samples and not in others. It is as large as a pixel, with its light.
        vec4 center = vec4(ball.xyz, 1.0);
        vec3 c0 = vec3(dot(a, center), dot(b, center), dot(c, center));
        float wide = sqrt(max(dot(x, x), max(dot(y, y), dot(z, z)))) * ball.w * pixels / max(1e-6, dot(c0 - eyes[0], forwards[0]));
        if (wide > 0.0 && wide < 0.8) { p = c0 + (p - c0) * (0.8 / wide); vColor.rgb *= wide * wide / 0.64; }
    }
#else
    vColor = vec4(aColor.rgb, material(part, 0).a);
#endif
    vPoint = p;
    vec3 s = seen(p, 0);
    gl_Position = vec4(dot(clipX, s), dot(clipY, s), clipZ.x * s.z + clipZ.y, s.z);
#ifdef MOVING
    vec4 point1 = point, point2 = point;
#ifdef LIVE
    point1.xyz -= aWay * 0.5; point2.xyz += aWay * 0.5;
#endif
    rows(1, part, a, b, c);
    vBefore = seen(vec3(dot(a, point1), dot(b, point1), dot(c, point1)), 1);
    rows(2, part, a, b, c);
    vAfter = seen(vec3(dot(a, point2), dot(b, point2), dot(c, point2)), 2);
#endif
#endif
}`

export const SHADOW_FRAGMENT = `${HEAD}void main() {}`

/** The colors of a texture function at a place, from its tiles. */
const SKIN = `
uniform sampler2D skinPages;
uniform sampler2D skinAtlas;
vec4 skin(int part, vec2 uv) {
    vec4 page = material(part, 4);
    if (page.z <= 0.0) return vec4(1.0);
    vec4 to = material(part, 5);
    vec2 cell = clamp((uv - to.xy) * to.zw, vec2(0.0), page.zw - 0.001);
    vec4 entry = texelFetch(skinPages, ivec2(page.xy + floor(cell)), 0);
    if (entry.x < 0.0) return vec4(1.0);
    vec2 wide = exp2(vec2(floor(entry.y / 64.0), mod(entry.y, 64.0))), at = clamp((cell - entry.zw) / wide, 0.0, 1.0);
    vec2 slot = vec2(mod(entry.x, 31.0), floor(entry.x / 31.0));
    return textureLod(skinAtlas, (slot * 132.0 + 2.0 + at * 128.0) / 4092.0, 0.0);
}
`

const OCT = `
vec2 toOct(vec3 n) { n /= abs(n.x) + abs(n.y) + abs(n.z); vec2 e = n.z >= 0.0 ? n.xy : (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0); return e; }
vec3 fromOct(vec2 e) { vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y)); float t = max(-n.z, 0.0); n.xy -= vec2(n.x >= 0.0 ? t : -t, n.y >= 0.0 ? t : -t); return normalize(n); }
`

/** What is known of the surface of each pixel: its color, its normal, its material and where it is. */
export const SURFACE_FRAGMENT = (defines: string) => `${HEAD}${defines}
in vec3 vPoint;
in vec3 vNormal;
in vec2 vUV;
in vec4 vColor;
flat in int vPart;
#ifdef MOVING
in vec3 vBefore;
in vec3 vAfter;
uniform mat2 toPixel;
uniform float wayShare;
#endif
${TABLES}${SKIN}${OCT}
uniform vec3 eyes[3];
uniform vec3 forwards[3];
#ifdef SIDE
uniform vec4 side;
#endif
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNormal;
layout(location = 2) out vec4 outSurface;
layout(location = 3) out vec4 outWhere;
void main() {
#ifdef SIDE
    if (dot(side.xyz, vPoint) < side.w) discard;
#endif
    vec4 m0 = material(vPart, 0), m1 = material(vPart, 1), m2 = material(vPart, 2);
    vec3 view = normalize(eyes[0] - vPoint), n = normalize(vNormal), flatWay = cross(dFdx(vPoint), dFdy(vPoint));
    float extent = length(flatWay);
    flatWay = extent > 0.0 ? flatWay / extent : n;
    float facing = dot(n, view);
    if (facing < 0.0) n = m2.x > 0.5 ? normalize(n - view * facing) : -n;
    vec3 color = m0.rgb;
    float glow = m0.a;
    if (m2.w > 0.5) { color *= vColor.rgb; glow = vColor.a; }
    color *= skin(vPart, vUV).rgb;
    float alpha = 1.0;
    if (m2.z > 0.0) { float k = min(1.0, vUV.y / m2.z); alpha = k * k * (3.0 - 2.0 * k); }
    outColor = vec4(color, glow);
    outNormal = vec4(n, m1.x);
    outSurface = vec4(toOct(flatWay), m1.y, m1.z);
    vec2 way = vec2(0.0);
#ifdef MOVING
    if (vBefore.z > 0.001 && vAfter.z > 0.001) way = toPixel * (vAfter.xy / vAfter.z - vBefore.xy / vBefore.z) * wayShare;
#endif
    outWhere = vec4(dot(vPoint - eyes[0], forwards[0]), way, float(vPart) + alpha * 0.96);
}`

/** The camera of a pass over all pixels: the way of the eye through a pixel. */
const CAMERA = `
uniform vec3 eyes[3];
uniform vec3 rights[3];
uniform vec3 ups[3];
uniform vec3 forwards[3];
uniform vec4 lenses[3];
uniform vec3 pictureX, pictureY;
uniform float tall;
// The pixels of the picture for each pixel that is drawn.
uniform vec2 grid;
vec3 rayAt(vec2 frag) {
    vec3 q = vec3(frag.x * grid.x, tall - frag.y * grid.y, 1.0);
    vec2 s = (vec2(dot(pictureX, q), dot(pictureY, q)) - lenses[0].yz) / lenses[0].x;
    return forwards[0] + rights[0] * s.x - ups[0] * s.y;
}
`

/** Where a place of the scene is on the picture, and how far it is. */
const SEEN = `
uniform vec3 clipX, clipY;
vec3 pixelOf(vec3 p) {
    vec3 q = p - eyes[0];
    float d = dot(q, forwards[0]);
    vec3 s = vec3(lenses[0].y * d + dot(q, rights[0]) * lenses[0].x, lenses[0].z * d - dot(q, ups[0]) * lenses[0].x, d);
    return vec3(vec2(dot(clipX, s), dot(clipY, s)) / max(d, 1e-5) * 0.5 + 0.5, d);
}
`

const NOISE = `
uniform sampler2D grainTile;
uniform ivec2 grainAt;
uniform vec4 random;
float noise(int k) { return fract(random[k] + texelFetch(grainTile, (ivec2(gl_FragCoord.xy) + grainAt + ivec2(k * 17, k * 29)) & 63, 0).r); }
`

/** The light of a place: the sun, the sky and the lamps, with their shadows. */
const LIGHT = `
uniform vec3 sunTo, sunColor, skyTop, skyHorizon, skyGround;
uniform vec4 fogColor;
uniform vec2 fogRange;
uniform sampler2D lamps;
uniform int lampCount;
uniform sampler2DArray lampMaps;
uniform sampler2D sunMap;
uniform vec3 sunRight, sunUp;
uniform vec4 sunAt;
uniform vec4 sunDepth;
uniform int looks;
uniform float lampSide;

const float TURN = 2.399963229728653;

/** How much of the sun reaches a place. A shadow is sharp where it starts, and as soft as the scene says far from there. */
float sunLit(vec3 p, vec3 n, vec3 plane, float turn, float turn2) {
    if (sunDepth.w <= 0.0) return 1.0;
    float texel = 1.0 / sunAt.z;
    // The side of a round thing is flat pieces. A step along its normal keeps them from a shadow on themselves.
    p += n * (dot(n, sunTo) < 0.0 ? -1.5 : 1.5) * texel;
    float reach = max(1.0, sunDepth.z * sunAt.z);
    vec2 at = (vec2(dot(p, sunRight), dot(p, sunUp)) - sunAt.xy) * sunAt.z;
    if (at.x < -reach || at.y < -reach || at.x > sunAt.w + reach || at.y > sunAt.w + reach) return 1.0;
    float facing = dot(plane, sunTo), k = -texel / (facing > 0.0 ? max(facing, 1e-3) : min(facing, -1e-3));
    vec2 slope = vec2(dot(plane, sunRight), dot(plane, sunUp)) * k;
    float lean = length(slope);
    if (lean > texel * 8.0) { slope *= texel * 8.0 / lean; lean = texel * 8.0; }
    float d = dot(p, sunTo) + texel * 1.2 + lean * 1.6, deep = sunDepth.y - sunDepth.x;
    int side = int(sunAt.w);
    float over = 0.0, found = 0.0;
    for (int i = 0; i < looks; i++) {
        float r = sqrt((float(i) + turn2) / float(looks)) * reach, a = float(i) * TURN + turn * 6.2831853;
        ivec2 q = ivec2(floor(at + vec2(cos(a), sin(a)) * r));
        if (q.x < 0 || q.y < 0 || q.x >= side || q.y >= side) continue;
        float z = texelFetch(sunMap, q, 0).r;
        if (z >= 1.0) continue;
        float there = sunDepth.x + (1.0 - z) * deep, own = d + dot(vec2(q) + 0.5 - at, slope);
        if (there > own) { over += there - own; found += 1.0; }
    }
    if (found < 0.5) return 1.0;
    float wide = clamp(over / found / (sunDepth.z * 2.5 + texel), 0.35, 1.0) * reach;
    wide = max(wide, 0.9);
    float lit = 0.0;
    for (int i = 0; i < looks; i++) {
        float r = sqrt((float(i) + turn2) / float(looks)) * wide, a = float(i) * TURN + turn * 6.2831853;
        ivec2 q = ivec2(floor(at + vec2(cos(a), sin(a)) * r));
        if (q.x < 0 || q.y < 0 || q.x >= side || q.y >= side) { lit += 1.0; continue; }
        float z = texelFetch(sunMap, q, 0).r;
        if (z >= 1.0 || sunDepth.x + (1.0 - z) * deep <= d + dot(vec2(q) + 0.5 - at, slope)) lit += 1.0;
    }
    return lit / float(looks);
}

vec4 lampRow(int i, int k) { return texelFetch(lamps, ivec2(k, i), 0); }

int faceOf(vec3 d) {
    vec3 a = abs(d);
    if (a.x >= a.y && a.x >= a.z) return d.x < 0.0 ? 1 : 0;
    if (a.y >= a.z) return d.y < 0.0 ? 3 : 2;
    return d.z < 0.0 ? 5 : 4;
}
vec3 faceWay(int f) { vec3 v = vec3(0.0); v[f >> 1] = (f & 1) == 0 ? 1.0 : -1.0; return v; }
void across(vec3 w, out vec3 u, out vec3 v) { u = normalize(abs(w.z) > 0.9 ? cross(vec3(1, 0, 0), w) : cross(vec3(0, 0, 1), w)); v = cross(w, u); }

/** One over the distance, along the axis of its map, of the first thing that a lamp sees in a direction, and of a plane there. */
bool lampLook(vec3 way, vec3 axis, int first, bool one, float span, vec3 plane, float plain, float own, float steep, out float there, out float mine) {
    vec3 w = axis;
    int layer = first;
    if (!one) { int f = faceOf(way); w = faceWay(f); layer = first + f; }
    float along = dot(way, w);
    if (along <= 1e-4) return false;
    vec3 u, v;
    across(w, u, v);
    vec2 q = vec2(dot(way, u), dot(way, v)) / along / span * 0.5 + 0.5;
    if (q.x < 0.0 || q.y < 0.0 || q.x >= 1.0 || q.y >= 1.0) return false;
    float flatness = dot(way, plane);
    // How far the plane of the surface is in this direction. One over it is flat over the map.
    float far = plain / flatness, inv = 1.0 / (far * along), least = own / along;
    if (!(far > 0.0)) inv = least;
    mine = clamp(inv, least * (1.0 - steep), least * (1.0 + steep));
    there = texelFetch(lampMaps, ivec3(ivec2(q * lampSide), layer), 0).r;
    return true;
}

/** How much of a lamp reaches a place. The shadow of a large lamp is sharp where it starts and soft far from there. */
float lampLit(int i, vec3 p, vec3 n, vec3 plane, float turn, float turn2) {
    vec4 l0 = lampRow(i, 0), l2 = lampRow(i, 2), l3 = lampRow(i, 3), l4 = lampRow(i, 4), l7 = lampRow(i, 7);
    // The map of this sample looks from a point of the lamp, which stands for a part of it.
    l0.xyz += l7.xyz;
    l2.x *= l7.w;
    int first = int(l4.y);
    if (first < 0) return 1.0;
    bool one = l4.z < 1.5;
    float span = lampRow(i, 6).w, texel = 2.0 * span / lampSide, nearest = l4.w, size = l2.x;
    float tilt = dot(n, l0.xyz - p) / max(1e-9, length(p - l0.xyz));
    p += n * (tilt < 0.0 ? -2.0 : 2.0) * length(p - l0.xyz) * texel;
    // Where the light goes around the side of a round thing, the side is not in the shadow of itself.
    float close = size * 0.6 * (1.0 - smoothstep(0.1, 0.4, abs(tilt)));
    vec3 from = p - l0.xyz;
    float d = length(from);
    vec3 way = from / d, e1, e2;
    across(way, e1, e2);
    float own = 1.0 / d, plain = dot(from, plane), slope = min(8.0, sqrt(max(0.0, 1.0 - (plain * own) * (plain * own))) / max(0.02, abs(plain * own)));
    float more = texel * (1.2 + 1.2 * slope), widest = min(0.6, max(0.17, size * own * 4.0)), steep = 0.0, sum = 0.0, found = 0.0, there, mine;
    // With a point of the lamp for each sample, few looks of each are enough.
    bool few = l7.w < 0.9;
    int search = few ? looks * 2 / 3 : looks * 3 / 2;
    for (int k = 0; k < search; k++) {
        float r = pow((float(k) + turn2) / float(search), 1.8) * widest, a = float(k) * TURN + turn * 6.2831853;
        vec3 w = normalize(way + (e1 * cos(a) + e2 * sin(a)) * r);
        if (!lampLook(w, l3.xyz, first, one, span, plane, plain, own, r * 8.0 + 0.02, there, mine)) continue;
        there /= nearest;
        if (there <= mine * (1.0 + more)) continue;
        // A thing counts when the lamp, as large as it is, can be behind it.
        float at = there * dot(w, one ? l3.xyz : faceWay(faceOf(w)));
        if (r > size * (at - own) * 1.1 + texel * 1.5) continue;
        sum += 1.0 / at; found += 1.0;
    }
    if (found < 0.5) return 1.0;
    float reach = clamp(size * (found / sum - own), texel * 1.0, widest), lit = 0.0;
    int more2 = few ? looks : looks * 2;
    for (int k = 0; k < more2; k++) {
        float r = sqrt((float(k) + turn2) / float(more2)) * reach, a = float(k) * TURN + turn * 6.2831853;
        vec3 w = normalize(way + (e1 * cos(a) + e2 * sin(a)) * r);
        if (!lampLook(w, l3.xyz, first, one, span, plane, plain, own, r * 8.0 + 0.02, there, mine) || there / nearest <= mine * (1.0 + more)) { lit += 1.0; continue; }
        if (close > 0.0) lit += 1.0 - clamp((1.0 / mine - nearest / there) / close, 0.0, 1.0);
    }
    return lit / float(more2);
}

float inBox(int i, float edge, vec3 p) {
    vec4 low = lampRow(i, 5);
    if (low.w < 0.5) return 1.0;
    vec3 high = lampRow(i, 6).xyz, d = max(low.xyz - p, p - high);
    float off = max(d.x, max(d.y, d.z));
    return off <= 0.0 ? 1.0 : max(0.0, 1.0 - off / edge);
}

struct Place { vec3 p, n, plane, v; float far; vec3 color; float glow, rough, metal, through, mirror, open, facing, contact; };

/** What a place shows: all of its light, and the light that it mirrors, for glass. shown has what a mirror shows, and how much of it. */
void lightOf(Place s, float shine, float cut, float wide, vec4 shown, float turn, float turn2, out vec3 all, out vec3 mirrored, out float gloss) {
    float lambert = dot(s.n, sunTo), reach = lambert > 0.0 || s.through > 0.0 ? sunLit(s.p, s.n, s.plane, turn, turn2) * s.contact : 0.0, dull = 1.0 - s.metal;
    float front = lambert > 0.0 ? lambert * reach : 0.0, behind = s.through > 0.0 && lambert < 0.0 ? s.through * -lambert * reach : 0.0;
    vec3 body = (sunColor * (front + behind) + mix(skyHorizon, s.n.z >= 0.0 ? skyTop : skyGround, abs(s.n.z)) * s.open) * dull;
    float spec = 0.0;
    if (lambert > 0.0 && reach > 0.0) {
        vec3 h = sunTo + s.v;
        float bent = dot(s.n, h) / max(1e-6, length(h));
        if (bent > cut) spec = pow(bent, shine) * (shine + 2.0) / 8.0 * lambert * reach;
    }
    float flatness = 1.0 - s.facing, square = flatness * flatness, fifth = square * square * flatness, fres = fifth * (1.0 - s.rough) * (1.0 - s.rough);
    float rz = 2.0 * s.facing * s.n.z - s.v.z, up = min(1.0, abs(rz) * (1.2 - s.rough * 0.5));
    vec3 around = mix(skyHorizon, rz >= 0.0 ? skyTop : skyGround, up), f0 = mix(vec3(0.04), s.color, s.metal), k = f0 + (1.0 - f0) * fres, k1 = k;
    float share = s.metal * 0.75 + (1.0 - s.rough) * (0.35 + 0.65 * s.open), free = 1.0;
    if (s.mirror > 0.0 && shown.a >= 0.0) {
        around = around * (1.0 - shown.a) + shown.rgb;
        k1 = vec3(s.mirror + (1.0 - s.mirror) * fifth * (1.0 - s.rough));
        share = 1.0;
        free = max(0.0, 1.0 - shown.a);
    }
    vec3 lampBody = vec3(0.0), lampSpec = vec3(0.0), lampFlat = vec3(0.0), lampAround = vec3(0.0);
    for (int i = 0; i < lampCount; i++) {
        vec4 l0 = lampRow(i, 0);
        bool away = l0.w < 0.0;
        vec3 l = away ? l0.xyz : l0.xyz - s.p;
        float d2 = dot(l, l);
        if (!away && d2 >= l0.w) continue;
        vec4 l1 = lampRow(i, 1), l2 = lampRow(i, 2), l3 = lampRow(i, 3);
        float d = max(1e-9, sqrt(d2)), inv = 1.0 / d, nl = dot(s.n, l) * inv, far = away ? 0.0 : d2 / l0.w, end = (1.0 - far) * (1.0 - far), box = inBox(i, l2.w, s.p);
        if (box <= 0.0) continue;
        float back = l2.z * end * box * s.open * (0.65 + 0.35 * nl) / l1.a;
        lampBody += l1.rgb * back;
        lampAround += l1.rgb * back;
        float wrap = min(0.5, l2.x * inv), lit = nl > -wrap ? (nl + wrap) / (1.0 + wrap) : 0.0, through = s.through > 0.0 && nl < 0.0 ? -nl * s.through : 0.0;
        if (lit <= 0.0 && through <= 0.0) continue;
        float light = (1.0 - far * far) * (1.0 - far * far) * box / (d2 + l2.y);
        if (l3.w > -1.0) { float c = clamp((-dot(l, l3.xyz) * inv - l3.w) / (lampRow(i, 4).x - l3.w), 0.0, 1.0); light *= c * c * (3.0 - 2.0 * c); }
        if (away) light *= s.open * (s.mirror > 0.0 ? 0.4 : 1.0);
        if (light <= 0.0) continue;
        light *= lampLit(i, s.p, s.n, s.plane, fract(turn + float(i) * 0.618034), turn2);
        if (light <= 0.0) continue;
        lampBody += l1.rgb * light * (lit + through) * (away ? 0.3 : 1.0);
        if (nl <= 0.0) continue;
        vec3 r = 2.0 * s.facing * s.n - s.v, c = dot(l, r) * r - l;
        l += c * min(1.0, l2.x / max(1e-9, length(c)));
        l = normalize(l);
        vec3 h = normalize(l + s.v);
        float w = min(1.0, wide + l2.x * inv * 0.5), norm = wide / w, a2 = wide * wide, nh = max(0.0, dot(s.n, h)), den = nh * nh * (a2 - 1.0) + 1.0, kk = (s.rough + 1.0) * (s.rough + 1.0) / 8.0;
        float one = light * nl * norm * norm * a2 / (den * den) * 0.25 / ((nl * (1.0 - kk) + kk) * (s.facing * (1.0 - kk) + kk)), vh = 1.0 - max(0.0, dot(s.v, h)), v2 = vh * vh;
        lampSpec += l1.rgb * one;
        lampFlat += l1.rgb * one * v2 * v2 * vh;
    }
    mirrored = k * sunColor * spec * free + k1 * around * share + (f0 * lampSpec + (1.0 - f0) * lampFlat) * free + k1 * share * lampAround;
    all = s.color * (body + s.glow + dull * lampBody) + mirrored;
    gloss = k.g;
    if (fogColor.a > 0.0) {
        float f = clamp((s.far - fogRange.x) / (fogRange.y - fogRange.x), 0.0, 1.0);
        all = mix(all, fogColor.rgb, f);
        mirrored *= 1.0 - f;
    }
}
`

/** The light of each pixel that has a surface. */
export const LIGHT_FRAGMENT = `${HEAD}${TABLES}${OCT}${CAMERA}${SEEN}${NOISE}${LIGHT}
uniform sampler2D gColor, gNormal, gSurface, gWhere, openness, mirrorPicture;
uniform vec3 mirrorTo;
uniform bool hasOpen;
uniform float pixels;
out vec4 color;
/** A thing that is smaller than a texel of the map of the sun is not in the map. Near its foot, the picture itself says what hides the sun. */
float contact(vec3 p, vec3 n, float d, float jump) {
    float texel = 1.0 / sunAt.z, pixel = d / pixels;
    if (sunDepth.w <= 0.0 || texel < pixel) return 1.0;
    float far = min(texel * 4.0, pixel * 120.0);
    p += n * pixel * 1.5;
    const int STEPS = 12;
    for (int i = 0; i < STEPS; i++) {
        float t = (float(i) + jump) / float(STEPS) * far + pixel;
        vec3 at = pixelOf(p + sunTo * t);
        if (at.z <= 0.0 || at.x <= 0.0 || at.y <= 0.0 || at.x >= 1.0 || at.y >= 1.0) return 1.0;
        float there = texelFetch(gWhere, ivec2(at.xy * vec2(textureSize(gWhere, 0))), 0).x;
        if (there > 0.0 && at.z - there > pixel && at.z - there < far * 1.5) return smoothstep(0.75, 1.0, t / far);
    }
    return 1.0;
}
void main() {
    ivec2 q = ivec2(gl_FragCoord.xy);
    vec4 where = texelFetch(gWhere, q, 0);
    if (where.x <= 0.0) { color = vec4(0.0, 0.0, 0.0, 1.0); return; }
    vec4 c = texelFetch(gColor, q, 0), n = texelFetch(gNormal, q, 0), f = texelFetch(gSurface, q, 0);
    int part = int(floor(where.w));
    float alpha = min(1.0, fract(where.w) / 0.96);
    vec4 m1 = material(part, 1), m2 = material(part, 2), m3 = material(part, 3);
    vec3 ray = rayAt(gl_FragCoord.xy);
    Place s;
    s.p = eyes[0] + ray * where.x;
    s.v = -normalize(ray);
    s.far = length(ray) * where.x;
    s.n = normalize(n.xyz);
    s.plane = fromOct(f.xy);
    s.facing = max(0.0, dot(s.n, s.v));
    s.color = c.rgb; s.glow = c.a; s.rough = n.a; s.metal = f.z; s.through = f.w; s.mirror = m1.w;
    s.open = hasOpen ? texelFetch(openness, q, 0).r : 1.0;
    float turn = noise(0), turn2 = noise(1);
    s.contact = contact(s.p, s.n, where.x, noise(2));
    if (m2.y >= 0.0) {
        float reach = sunLit(s.p, s.n, s.plane, turn, turn2) * s.contact, a = min(1.0, ((1.0 - reach) + (1.0 - s.open) * 0.6) * m2.y);
        color = vec4(s.color * a, 1.0 - a);
        return;
    }
    vec4 shown = vec4(0.0, 0.0, 0.0, -1.0);
    if (mirrorTo.z > 0.0) shown = texture(mirrorPicture, gl_FragCoord.xy * mirrorTo.xy);
    vec3 all, mirrored;
    float gloss;
    lightOf(s, m3.x, m3.y, m3.z, shown, turn, turn2, all, mirrored, gloss);
    color = vec4(all * alpha, 1.0 - alpha);
}`

/**
 * What a mirror shows, and how far the light of each pixel spreads on it: as far as the thing that it shows is from the
 * mirror. `mirrorPlane` is the plane, and `mirrorHigh` how far the eye is from it.
 */
export const SPREAD_FRAGMENT = `${HEAD}${CAMERA}
uniform sampler2D lit, gWhere;
uniform vec4 mirrorPlane;
uniform float mirrorHigh, rough, pixels;
layout(location = 0) out vec4 color;
layout(location = 1) out vec4 spread;
void main() {
    ivec2 q = ivec2(gl_FragCoord.xy);
    vec4 c = texelFetch(lit, q, 0);
    float a = 1.0 - c.a, peak = max(c.r, max(c.g, c.b));
    a = max(a, min(1.0, peak * step(a, 0.999)));
    color = vec4(c.rgb, a);
    spread = vec4(0.0);
    vec3 ray = rayAt(gl_FragCoord.xy);
    float way = dot(mirrorPlane.xyz, ray), inv = way / mirrorHigh, there = texelFetch(gWhere, q, 0).x;
    if (a <= 0.0 || inv <= 0.0) return;
    float deep = there > 0.0 ? max(0.0, there - 1.0 / inv) : 0.0, facing = min(1.0, abs(way) / length(ray));
    spread = vec4(2.0 * rough * rough * facing * deep / (1.0 / inv + deep) * pixels * a);
}`

const GO = `
uniform sampler2D colors, spreads;
uniform float level;
float goes(ivec2 q, float a) { return a > 0.0 ? clamp(log2(max(1e-6, texelFetch(spreads, q, 0).r / a / 0.8)) - level, 0.0, 1.0) : 0.0; }
`
/** What spreads no farther than a pixel of this size stays here. */
export const STAY_FRAGMENT = `${HEAD}${GO}
out vec4 color;
void main() { ivec2 q = ivec2(gl_FragCoord.xy); vec4 c = texelFetch(colors, q, 0); color = c * (1.0 - goes(q, c.a)); }`
/** The rest goes to a picture of half of the size. */
export const HALF_FRAGMENT = `${HEAD}${GO}
layout(location = 0) out vec4 color;
layout(location = 1) out vec4 spread;
void main() {
    ivec2 size = textureSize(colors, 0), base = ivec2(gl_FragCoord.xy) * 2 - 1;
    color = vec4(0.0); spread = vec4(0.0);
    for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
        ivec2 q = clamp(base + ivec2(i, j), ivec2(0), size - 1);
        vec4 c = texelFetch(colors, q, 0);
        float w = (i == 0 || i == 3 ? 0.125 : 0.375) * (j == 0 || j == 3 ? 0.125 : 0.375) * goes(q, c.a);
        color += c * w; spread += vec4(texelFetch(spreads, q, 0).r * w);
    }
}`
/** The picture of a size and of the ones below it. A light on a mirror that the eye sees at a flat angle is long. */
export const BACK_FRAGMENT = `${HEAD}${CAMERA}
uniform sampler2D stay, below;
uniform vec4 mirrorPlane;
uniform vec2 along, finer;
uniform bool longer, has;
out vec4 color;
void main() {
    ivec2 q = ivec2(gl_FragCoord.xy), size = textureSize(stay, 0);
    if (longer) {
        vec3 ray = rayAt(gl_FragCoord.xy * finer);
        float s = min(4.0, 1.0 / max(0.1, min(1.0, abs(dot(mirrorPlane.xyz, ray)) / length(ray)))) - 1.0, sum = 0.0;
        int reach = int(ceil(s * 1.5));
        color = vec4(0.0);
        for (int i = -reach; i <= reach; i++) {
            ivec2 at = q + ivec2(round(along * float(i)));
            float w = exp(-float(i * i) / (s * s * 0.72 + 0.05));
            sum += w;
            if (at.x >= 0 && at.y >= 0 && at.x < size.x && at.y < size.y) color += texelFetch(stay, at, 0) * w;
        }
        color /= sum;
    } else color = texelFetch(stay, q, 0);
    if (has) color += texture(below, gl_FragCoord.xy / vec2(textureSize(stay, 0)));
    if (!longer && color.a > 1.0) color /= color.a;
}`

/** The picture of what is behind, and the place on it of a point of the scene. */
const BEHIND = `
uniform sampler2D behindPicture, gWhere;
${SEEN}`

/**
 * A thing that mirrors shows the things around it where the picture has them, in place of the sky. A rough one looks in
 * many ways, one for each sample.
 */
export const AROUND_FRAGMENT = `${HEAD}${TABLES}${OCT}${CAMERA}${NOISE}${BEHIND}
uniform sampler2D gColor, gNormal, gSurface, openness;
uniform vec3 skyTop, skyHorizon, skyGround;
uniform bool hasOpen;
uniform float pixels;
uniform int rays;
out vec4 color;
void main() {
    ivec2 q = ivec2(gl_FragCoord.xy);
    vec4 where = texelFetch(gWhere, q, 0);
    color = vec4(0.0);
    if (where.x <= 0.0) return;
    int part = int(floor(where.w));
    vec4 m1 = material(part, 1), m2 = material(part, 2), n4 = texelFetch(gNormal, q, 0), c = texelFetch(gColor, q, 0), f = texelFetch(gSurface, q, 0);
    float rough = n4.a, metal = f.z;
    if (m2.y >= 0.0 || m1.w > 0.0 || rough > 0.62) return;
    vec3 ray = rayAt(gl_FragCoord.xy), p = eyes[0] + ray * where.x, v = -normalize(ray), n = normalize(n4.xyz);
    float facing = clamp(dot(n, v), 0.0, 1.0), open = hasOpen ? texelFetch(openness, q, 0).r : 1.0, flatness = 1.0 - facing, square = flatness * flatness;
    vec3 f0 = mix(vec3(0.04), c.rgb, metal), k = f0 + (1.0 - f0) * square * square * flatness * (1.0 - rough) * (1.0 - rough);
    // The part of the sky that is in the light of this place, which the things around it take away. A mirror does not give more light than it gets.
    float share = metal * 0.75 + (1.0 - rough) * (0.35 + 0.65 * open), given = min(1.0, share), most = max(k.r, max(k.g, k.b)) * share;
    // What shows less than this is not worth the way.
    if (most < 0.02) return;
    float a = rough * rough, rz = 2.0 * facing * n.z - v.z, height = min(1.0, abs(rz) * (1.2 - rough * 0.5)), far = where.x * 2.5, start = where.x * 0.004;
    vec3 sky = mix(skyHorizon, rz >= 0.0 ? skyTop : skyGround, height), side = normalize(abs(n.z) > 0.9 ? cross(vec3(1, 0, 0), n) : cross(vec3(0, 0, 1), n)), other = cross(n, side), sum = vec3(0.0);
    ivec2 size = textureSize(gWhere, 0);
    // A sharp mirror has one way. A rough one has many, and few of them find a small light.
    int many = rough < 0.06 ? 1 : rays;
    for (int shot = 0; shot < many; shot++) {
        float r1 = fract(noise(2) + float(shot) * 0.754878) * mix(0.7, 0.45, smoothstep(0.1, 0.4, rough)), r2 = fract(noise(3) + float(shot) * 0.569840) * 6.2831853, cosT = sqrt((1.0 - r1) / (1.0 + (a * a - 1.0) * r1)), sinT = sqrt(max(0.0, 1.0 - cosT * cosT));
        vec3 h = normalize(side * cos(r2) * sinT + other * sin(r2) * sinT + n * cosT), way = reflect(-v, h);
        float up = dot(way, n);
        if (up <= 0.01) continue;
        float jump = fract(noise(0) + float(shot) * 0.618034), last = 0.0, found = -1.0, hidden = -1.0;
        const int STEPS = 22;
        for (int i = 0; i < STEPS; i++) {
            float s = (float(i) + jump) / float(STEPS), t = start + s * s * far;
            vec3 at = pixelOf(p + way * t);
            if (at.z <= 0.0 || at.x <= 0.0 || at.y <= 0.0 || at.x >= 1.0 || at.y >= 1.0) break;
            float there = texelFetch(gWhere, ivec2(at.xy * vec2(size)), 0).x, over = at.z - there;
            if (there > 0.0 && over > 0.0) {
                // A flat surface that leans has steps of a pixel, and the way over it is not behind them.
                if (dot(n, eyes[0] + rayAt(floor(at.xy * vec2(size)) + 0.5) * there - p) < up * t * 0.3) { last = t; continue; }
                // Behind a thing that is thinner than a step, the way goes on.
                if (over > (t - last) * 1.5 + where.x * 0.01) { if (hidden < 0.0) hidden = last; last = t; continue; }
                float low = last, high = t, deep = over;
                for (int j = 0; j < 5; j++) {
                    float m = (low + high) * 0.5;
                    vec3 b = pixelOf(p + way * m);
                    float z = texelFetch(gWhere, ivec2(b.xy * vec2(size)), 0).x;
                    if (z > 0.0 && b.z > z) { high = m; deep = b.z - z; } else low = m;
                }
                // At the side of a thing, the depth has a step. The way goes behind the thing there, and does not meet it.
                if (deep > (high - low) * 2.0 + where.x * 0.004) { if (hidden < 0.0) hidden = last; last = t; continue; }
                found = high;
                break;
            }
            last = t;
        }
        // A way that goes on behind a near thing ends at what is seen next to that thing.
        float sure = found < 0.0 ? 0.75 : 1.0;
        if (found < 0.0) found = hidden;
        if (found <= 0.0) continue;
        vec3 at = pixelOf(p + way * found);
        vec2 edge = smoothstep(vec2(0.0), vec2(0.06), at.xy) * smoothstep(vec2(0.0), vec2(0.06), 1.0 - at.xy);
        vec4 seen = textureLod(behindPicture, at.xy, clamp(log2(max(1.0, a * found / max(at.z, 1e-3) * pixels)), 0.0, 6.0));
        float keep = edge.x * edge.y * (1.0 - seen.a) * smoothstep(1.0, 0.75, found / far) * smoothstep(0.62, 0.4, rough) * sure;
        // The back of a thing does not look to this place. It is not on the picture.
        vec3 n2 = texelFetch(gNormal, ivec2(at.xy * vec2(size)), 0).xyz;
        if (sure == 1.0) keep *= smoothstep(0.2, -0.1, dot(way, n2));
        // A small bright thing in a rough mirror is a wide and dim light. Few ways find it, so each of them has a limit.
        seen.rgb *= min(1.0, mix(5.0, 1.6, smoothstep(0.12, 0.42, rough)) / max(max(seen.r, max(seen.g, seen.b)), 1e-4));
        sum += k * (seen.rgb * given - sky * share) * keep;
    }
    color = vec4(sum / float(many), 0.0);
}`

/** What a place mirrors, with a mean of its neighbors on the same surface where it is rough. */
export const CALM_FRAGMENT = `${HEAD}
uniform sampler2D around, gNormal, gWhere;
out vec4 color;
void main() {
    ivec2 q = ivec2(gl_FragCoord.xy), size = textureSize(gWhere, 0);
    vec4 n = texelFetch(gNormal, q, 0), where = texelFetch(gWhere, q, 0);
    vec3 sum = texelFetch(around, q, 0).rgb;
    float all = 1.0, rough = smoothstep(0.06, 0.2, n.a);
    if (where.x > 0.0 && rough > 0.0 && n.a < 0.62) for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
        if (i == 0 && j == 0) continue;
        ivec2 at = q + ivec2(i, j);
        if (at.x < 0 || at.y < 0 || at.x >= size.x || at.y >= size.y) continue;
        vec4 there = texelFetch(gWhere, at, 0);
        if (floor(there.w) != floor(where.w) || abs(there.x - where.x) > where.x * 0.02) continue;
        float w = rough * smoothstep(0.96, 0.995, dot(texelFetch(gNormal, at, 0).xyz, n.xyz)) * exp(-float(i * i + j * j) * 0.22);
        sum += texelFetch(around, at, 0).rgb * w; all += w;
    }
    color = vec4(sum / all, 0.0);
}`

/** The back of glass: its normal, and how far it is. */
export const BACK_OF_GLASS = `${HEAD}
in vec3 vPoint;
in vec3 vNormal;
in vec2 vUV;
in vec4 vColor;
flat in int vPart;
uniform vec3 eyes[3];
uniform vec3 forwards[3];
out vec4 back;
void main() { back = vec4(normalize(vNormal), dot(vPoint - eyes[0], forwards[0])); }`

/** Clear parts and glass, over the light of what is behind them. The alpha that is kept is what comes through. */
export const CLEAR_FRAGMENT = (defines: string) => `${HEAD}${defines}
in vec3 vPoint;
in vec3 vNormal;
in vec2 vUV;
in vec4 vColor;
flat in int vPart;
${TABLES}${SKIN}${CAMERA}${NOISE}${LIGHT}${BEHIND}uniform sampler2D backOfGlass;
uniform bool bends;
#ifdef SIDE
uniform vec4 side;
#endif
out vec4 color;
vec4 behindAt(vec2 at, float lod) { return textureLod(behindPicture, clamp(at, 0.0, 1.0), lod); }
void main() {
#ifdef SIDE
    if (dot(side.xyz, vPoint) < side.w) discard;
#endif
    vec4 m0 = material(vPart, 0), m1 = material(vPart, 1), m2 = material(vPart, 2), m3 = material(vPart, 3), tile = skin(vPart, vUV);
    bool glass = m3.w > 0.5;
    float alpha = clamp(tile.a, 0.0, 1.0);
    if (material(vPart, 4).z <= 0.0) alpha = 0.02;
    if (alpha <= 0.002 && !glass) discard;
    Place s;
    vec3 to = eyes[0] - vPoint, n = normalize(vNormal), plane = cross(dFdx(vPoint), dFdy(vPoint));
    s.p = vPoint; s.far = length(to); s.v = to / s.far;
    float extent = length(plane), facing = dot(n, s.v);
    if (facing < 0.0) { if (m2.x > 0.5) { n = normalize(n - s.v * facing); facing = 0.0; } else { n = -n; facing = -facing; } }
    s.plane = extent > 0.0 ? plane / extent : n;
    s.n = n; s.facing = facing; s.color = m0.rgb; s.glow = m0.a;
    if (m2.w > 0.5) { s.color *= vColor.rgb; s.glow = vColor.a; }
    s.color *= tile.rgb;
    s.rough = m1.x; s.metal = m1.y; s.through = m1.z; s.mirror = 0.0; s.open = 1.0; s.contact = 1.0;
    vec3 all, mirrored;
    float gloss;
    lightOf(s, m3.x, m3.y, m3.z, vec4(0.0, 0.0, 0.0, -1.0), noise(0), noise(1), all, mirrored, gloss);
    if (glass) {
        float through = (1.0 - alpha) * (1.0 - gloss);
        vec3 more = vec3(0.0);
        if (bends && m2.x > 0.5) {
            // Light bends where it goes in, and where it goes out on the other side. What is behind is where that light comes from.
            vec3 in1 = refract(-s.v, n, 1.0 / 1.5), here = pixelOf(vPoint);
            vec4 back = texture(backOfGlass, here.xy);
            float thick = back.w - here.z;
            if (thick > 0.0) {
                vec3 out1 = vPoint + in1 * thick * 0.9;
                for (int i = 0; i < 2; i++) {
                    vec4 there = texture(backOfGlass, pixelOf(out1).xy);
                    if (there.w <= here.z) break;
                    back = there;
                    // The point of the other side that is on the way.
                    float k = dot(in1, forwards[0]);
                    out1 = vPoint + in1 * clamp((there.w - here.z) / max(0.2, k), 0.0, thick * 2.0);
                }
                vec3 n2 = normalize(back.xyz), out2 = refract(in1, -n2, 1.5);
                if (dot(out2, out2) < 0.01) out2 = reflect(in1, -n2);
                float far = max(0.0, texelFetch(gWhere, ivec2(gl_FragCoord.xy), 0).x - dot(out1 - eyes[0], forwards[0])), k = max(0.15, dot(out2, forwards[0]));
                vec3 seen = out1 + out2 * (far > 0.0 ? far : thick * 4.0) / k, at = pixelOf(seen);
                for (int i = 0; i < 2; i++) {
                    float z = texture(gWhere, clamp(at.xy, 0.0, 1.0)).x;
                    if (z <= 0.0) break;
                    seen = out1 + out2 * max(0.0, z - dot(out1 - eyes[0], forwards[0])) / k;
                    at = pixelOf(seen);
                }
                vec4 a = behindAt(here.xy, 0.0), b = behindAt(at.xy, clamp(m1.x * 7.0, 0.0, 5.0));
                // Off the picture, it shows the sky.
                vec2 off = smoothstep(vec2(-0.02), vec2(0.04), at.xy) * smoothstep(vec2(-0.02), vec2(0.04), 1.0 - at.xy);
                vec3 sky = mix(skyHorizon, out2.z >= 0.0 ? skyTop : skyGround, min(1.0, abs(out2.z) * 1.15)) * (1.0 - a.a);
                more = (mix(sky, b.rgb + sky * b.a, off.x * off.y) - a.rgb) * through;
            }
        }
        color = vec4(all * alpha + mirrored * (1.0 - alpha) + more, through);
    }
    else color = vec4(all * alpha, 1.0 - alpha);
}`

/**
 * The light in the air, over what is behind it. Each lamp has its looks where its light is strong, so few of them are
 * enough. The alpha is what comes through.
 */
export const AIR_FRAGMENT = `${HEAD}${CAMERA}${NOISE}${LIGHT}
uniform sampler2D gWhere;
uniform vec4 airColor, airLook;
uniform float airFar, airTime;
out vec4 color;
uint bits(uvec3 q) { uint n = (q.x ^ q.y ^ q.z) * 2654435769u; return n ^ (n >> 15); }
float cloud(vec3 p) {
    vec3 i = floor(p), f = p - i;
    f = f * f * (3.0 - 2.0 * f);
    const uvec3 m = uvec3(1597334673u, 3812015801u, 2798796415u);
    uvec3 a = uvec3(ivec3(i)) * m, b = a + m;
    vec4 low = vec4(bits(a) >> 8, bits(uvec3(b.x, a.yz)) >> 8, bits(uvec3(a.x, b.y, a.z)) >> 8, bits(uvec3(b.xy, a.z)) >> 8), high = vec4(bits(uvec3(a.xy, b.z)) >> 8, bits(uvec3(b.x, a.y, b.z)) >> 8, bits(uvec3(a.x, b.yz)) >> 8, bits(b) >> 8);
    vec4 z = mix(low, high, f.z) / 16777216.0;
    return mix(mix(z.x, z.y, f.x), mix(z.z, z.w, f.x), f.y);
}
// How thick the air is at a place.
float thick(vec3 p) {
    float t = airLook.y > 0.0 ? exp(-max(0.0, p.z) / airLook.y) : 1.0;
    if (airLook.w > 0.0) {
        float size = airColor.a * 26.0;
        vec3 q = p * size + vec3(0.11, -0.07, 0.05) * airTime;
        t *= max(0.0, 1.0 + airLook.w * 2.6 * (cloud(q) * 0.65 + cloud(q * 2.3 + 7.0) * 0.35 - 0.5));
    }
    return t;
}
// How much light is left after a way from the eye.
float left(vec3 from, vec3 way, float t) {
    float k = t;
    if (airLook.y > 0.0) { float h = way.z / airLook.y * t; k *= exp(-max(0.0, from.z) / airLook.y) * (abs(h) > 1e-3 ? (1.0 - exp(-h)) / h : 1.0); }
    return exp(-airColor.a * k);
}
float ahead(float c) { float g = airLook.z; return 0.25 * (1.0 - g * g) / pow(max(1e-3, 1.0 + g * g - 2.0 * g * c), 1.5); }
void main() {
    ivec2 q = ivec2(gl_FragCoord.xy);
    float depth = texelFetch(gWhere, q, 0).x;
    vec3 ray = rayAt(gl_FragCoord.xy), way = normalize(ray), from = eyes[0];
    float end = depth > 0.0 ? min(airFar, depth * length(ray)) : airFar, jump = noise(0), jump2 = noise(1);
    vec3 sum = vec3(0.0);
    const int SUN = 6;
    vec3 sky = (skyTop + skyHorizon) * 0.35;
    bool sunny = dot(sunColor, vec3(1.0)) > 0.0;
    for (int i = 0; i < SUN; i++) {
        float s = (float(i) + jump) / float(SUN), t = s * s * end, w = 2.0 * s * end / float(SUN);
        vec3 p = from + way * t;
        vec3 light = sky;
        if (sunny) {
            float lit = 1.0;
            if (sunDepth.w > 0.0) {
                ivec2 at = ivec2(floor((vec2(dot(p, sunRight), dot(p, sunUp)) - sunAt.xy) * sunAt.z));
                if (at.x >= 0 && at.y >= 0 && at.x < int(sunAt.w) && at.y < int(sunAt.w)) { float z = texelFetch(sunMap, at, 0).r; if (z < 1.0 && sunDepth.x + (1.0 - z) * (sunDepth.y - sunDepth.x) > dot(p, sunTo)) lit = 0.0; }
            }
            light += sunColor * lit * ahead(dot(way, sunTo)) * 3.14159265 * airLook.x;
        }
        sum += light * thick(p) * left(from, way, t) * w;
    }
    for (int i = 0; i < lampCount; i++) {
        vec4 l0 = lampRow(i, 0);
        if (l0.w < 0.0) continue;
        vec3 to = l0.xyz - from;
        float middle = dot(to, way), off2 = max(1e-6, dot(to, to) - middle * middle), span2 = l0.w - off2;
        if (span2 <= 0.0) continue;
        float a = max(0.0, middle - sqrt(span2)), b = min(end, middle + sqrt(span2));
        vec4 l1 = lampRow(i, 1), l2 = lampRow(i, 2), l3 = lampRow(i, 3), l4 = lampRow(i, 4), l7 = lampRow(i, 7);
        if (l3.w > 0.05) {
            // All looks are in the cone of a lamp with a shade.
            float dw = dot(way, l3.xyz), ow = -dot(to, l3.xyz), c2 = l3.w * l3.w, qa = dw * dw - c2, qb = ow * dw + c2 * middle, qc = ow * ow - c2 * dot(to, to), under = qb * qb - qa * qc;
            if (under > 0.0 && abs(qa) > 1e-6) {
                float root = sqrt(under), t0 = (-qb - root) / qa, t1 = (-qb + root) / qa, low = min(t0, t1), high = max(t0, t1);
                if (qa < 0.0) { if (ow + (low + high) * 0.5 * dw <= 0.0) continue; a = max(a, low); b = min(b, high); }
                else if (dw > 0.0) a = max(a, high); else b = min(b, low);
            } else if (qa < 0.0) continue;
        }
        if (b <= a) continue;
        float off = sqrt(off2 + l2.y), low = atan(a - middle, off), high = atan(b - middle, off);
        const int LOOKS = 3;
        for (int k = 0; k < LOOKS; k++) {
            float angle = mix(low, high, (float(k) + fract(jump2 + float(i) * 0.618)) / float(LOOKS)), t = clamp(middle + off * tan(angle), a, b);
            vec3 p = from + way * t, l = l0.xyz - p;
            float d2 = dot(l, l), far = d2 / l0.w, d = sqrt(d2);
            if (far >= 1.0) continue;
            float light = (1.0 - far * far) * (1.0 - far * far) / (d2 + l2.y) * inBox(i, l2.w, p);
            if (l3.w > -1.0) { float c = clamp((-dot(l, l3.xyz) / d - l3.w) / (l4.x - l3.w), 0.0, 1.0); light *= c * c * (3.0 - 2.0 * c); }
            if (light <= 0.0) continue;
            int first = int(l4.y);
            if (first >= 0) {
                vec3 at = p - l0.xyz - l7.xyz, w = l3.xyz;
                int layer = first;
                if (l4.z > 1.5) { int f = faceOf(at); w = faceWay(f); layer += f; }
                float along = dot(at, w);
                vec3 u, v;
                across(w, u, v);
                vec2 uv = vec2(dot(at, u), dot(at, v)) / max(along, 1e-6) / lampRow(i, 6).w * 0.5 + 0.5;
                if (along > 0.0 && uv.x >= 0.0 && uv.y >= 0.0 && uv.x < 1.0 && uv.y < 1.0 && texelFetch(lampMaps, ivec3(ivec2(uv * lampSide), layer), 0).r / l4.w > 1.0 / along) continue;
            }
            // One over how often a look is here, with the light that it has for each unit of the way.
            float share = (off * off + (t - middle) * (t - middle)) / off * (high - low) / float(LOOKS);
            sum += l1.rgb * light * ahead(dot(way, l) / max(d, 1e-6)) * 3.14159265 * airLook.x * thick(p) * left(from, way, t) * share;
        }
    }
    color = vec4(sum * airColor.a * airColor.rgb, left(from, way, end));
}`

/** How open each place is to the light of the sky, from the depths around it. */
export const OPEN_FRAGMENT = `${HEAD}${NOISE}
uniform sampler2D gWhere;
uniform vec4 cornersAt;
uniform float pixels;
out vec4 open;
void main() {
    ivec2 q = ivec2(gl_FragCoord.xy), size = textureSize(gWhere, 0);
    float d = texelFetch(gWhere, q, 0).x;
    if (d <= 0.0) { open = vec4(1.0); return; }
    float reach = cornersAt.y, wide = clamp(reach * pixels / d, 2.0 * cornersAt.z, 120.0 * cornersAt.z), turn = noise(2) * 6.2831853, jump = noise(3), hidden = 0.0;
    const int TAPS = 10;
    for (int k = 0; k < TAPS; k++) {
        float a = turn + float(k) * 2.399963, r = sqrt((float(k) + jump) / float(TAPS)) * wide;
        ivec2 off = ivec2(round(vec2(cos(a), sin(a)) * r)), to = q + off, other = q - off;
        if (min(min(to.x, to.y), min(other.x, other.y)) < 0 || max(to.x, other.x) >= size.x || max(to.y, other.y) >= size.y) continue;
        float near = texelFetch(gWhere, to, 0).x, far = texelFetch(gWhere, other, 0).x;
        if (near <= 0.0 || far <= 0.0) continue;
        // A flat surface has its two neighbors as far over it as under it, so their mean is the surface.
        float over = d - (near + far) * 0.5;
        if (over > reach * 0.02 && over < reach * 2.0) hidden += min(1.0, over / (reach * 0.35));
    }
    open = vec4(1.0 - cornersAt.x * min(1.0, hidden / float(TAPS) * 1.8));
}`

/** A mean of the openness of a few pixels on the same surface. */
export const SMOOTH_FRAGMENT = `${HEAD}
uniform sampler2D openness, gWhere;
uniform ivec2 stepTo;
out vec4 open;
void main() {
    ivec2 q = ivec2(gl_FragCoord.xy), size = textureSize(gWhere, 0);
    float d = texelFetch(gWhere, q, 0).x, sum = 0.0, all = 0.0;
    if (d <= 0.0) { open = vec4(1.0); return; }
    for (int i = -2; i <= 2; i++) {
        ivec2 at = clamp(q + stepTo * i, ivec2(0), size - 1);
        float other = texelFetch(gWhere, at, 0).x, w = exp(-abs(other - d) / d * 120.0) * (other > 0.0 ? 1.0 : 0.0);
        sum += texelFetch(openness, at, 0).r * w; all += w;
    }
    open = vec4(all > 0.0 ? sum / all : texelFetch(openness, q, 0).r);
}`

/** How wide the blur of the lens is at a distance, in pixels. Nothing is as far as can be. */
const BLUR = `
uniform vec3 blur;
float wideAt(float d) { return d > 0.0 ? min(blur.z, abs(1.0 / d - blur.y) * blur.x) : min(blur.z, blur.y * blur.x); }
`

/**
 * The light of a sample without what is spread in another way. A small bright light that is out of focus is a disc of the
 * lens, and few samples would show it as many lights. Its light over the rest goes to the second picture, with one over
 * its distance. What does not give light, and goes fast, has a limit: a bright edge that is thinner than a pixel comes and
 * goes along it, and a smear shows that.
 */
export const PART_FRAGMENT = `${HEAD}${BLUR}
uniform sampler2D lit, gWhere, gColor;
uniform float exposure, whole;
uniform bool lens;
layout(location = 0) out vec4 rest;
layout(location = 1) out vec4 extra;
float peakOf(vec3 c) { return max(c.r, max(c.g, c.b)); }
void main() {
    ivec2 q = ivec2(gl_FragCoord.xy), size = textureSize(lit, 0);
    vec4 c = texelFetch(lit, q, 0), where = texelFetch(gWhere, q, 0);
    float peak = peakOf(c.rgb) * exposure;
    extra = vec4(0.0);
    if (where.x > 0.0 && peak > 1.5 && texelFetch(gColor, q, 0).a <= 0.0) {
        float limit = 1.5 + (peak - 1.5) / (1.0 + (peak - 1.5) * 0.6), k = mix(1.0, limit / peak, smoothstep(2.0, 12.0, length(where.yz) * whole));
        c.rgb *= k;
        peak *= k;
    }
    rest = c;
    if (!lens || where.x <= 0.0 || peak <= 0.3) return;
    float wide = wideAt(where.x), part = (1.0 - 0.3 / peak) * smoothstep(2.0, 4.0, wide);
    if (part <= 0.0) return;
    // A light is small when what is as far from it as its blur is dark. The blur of a large one needs no help.
    float around = 0.0;
    for (int k = 0; k < 8; k++) {
        float a = float(k) * 0.7853982, r = wide * ((k & 1) == 0 ? 1.0 : 0.7);
        ivec2 at = q + ivec2(round(vec2(cos(a), sin(a)) * r));
        if (at.x >= 0 && at.y >= 0 && at.x < size.x && at.y < size.y) around += min(1.0, peakOf(texelFetch(lit, at, 0).rgb) * exposure / peak);
    }
    part *= 1.0 - smoothstep(2.4, 5.0, around);
    rest.rgb = c.rgb * (1.0 - part);
    extra = vec4(c.rgb * part, 1.0 / where.x);
}`

/** A disc of the lens for each block of pixels that has light in the second picture. It is where its light is for the middle of the lens. */
export const DISC_VERTEX = `${HEAD}${BLUR}
uniform sampler2D extra;
uniform ivec2 blocks;
uniform vec2 shift;
out vec2 vAway;
flat out vec4 vLight;
flat out float vWide;
const int SIDE_OF = 2;
void main() {
    ivec2 block = ivec2(gl_InstanceID % blocks.x, gl_InstanceID / blocks.x) * SIDE_OF, size = textureSize(extra, 0);
    vec3 sum = vec3(0.0), place = vec3(0.0);
    float all = 0.0;
    for (int j = 0; j < SIDE_OF; j++) for (int i = 0; i < SIDE_OF; i++) {
        ivec2 q = block + ivec2(i, j);
        if (q.x >= size.x || q.y >= size.y) continue;
        vec4 one = texelFetch(extra, q, 0);
        float w = max(one.r, max(one.g, one.b));
        sum += one.rgb; place += vec3(vec2(q) + 0.5, one.a) * w; all += w;
    }
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vAway = vec2(0.0); vLight = vec4(0.0); vWide = 1.0;
    if (all <= 0.0) return;
    place /= all;
    vWide = wideAt(1.0 / place.z);
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
    vAway = corner * (vWide + 1.0);
    vLight = vec4(sum / (3.14159265 * vWide * vWide), place.z);
    gl_Position = vec4((place.xy - shift * (blur.y - place.z) + vAway) / vec2(size) * 2.0 - 1.0, 0.0, 1.0);
}`
export const DISC_FRAGMENT = `${HEAD}${BLUR}
uniform sampler2D gWhere;
uniform float share;
in vec2 vAway;
flat in vec4 vLight;
flat in float vWide;
out vec4 color;
void main() {
    float part = clamp(vWide + 0.5 - length(vAway), 0.0, 1.0);
    if (part <= 0.0) discard;
    // What is in front of the light hides it. Other samples see by its side, as far as it is out of focus.
    float there = texelFetch(gWhere, ivec2(gl_FragCoord.xy), 0).x;
    if (there > 0.0 && there * vLight.a < 0.97) discard;
    color = vec4(vLight.rgb * part * share, 0.0);
}`

/**
 * One sample goes to the sum. The lens and the shutter have few samples, so each of them is spread over the part that
 * it stands for: a disc of the blur of the lens, and a line along the way of the pixel. A very bright thing that is
 * sharp counts less at its edge. With its full light, the edge would be as bright as the thing, and have steps.
 */
export const ADD_FRAGMENT = `${HEAD}${NOISE}${BLUR}
uniform sampler2D lit, gWhere;
uniform float exposure, whole, lensPart;
uniform bool spreads;
layout(location = 0) out vec4 sum;
layout(location = 1) out vec4 cover;
// How far a place is from the line that a pixel goes along.
float off(vec2 at, vec2 way) { float l = dot(way, way); return l < 1e-4 ? length(at) : length(at - way * clamp(dot(at, way) / l, -0.5, 0.5)); }
// The pixels that a pixel is spread over.
float areaOf(float wide, vec2 way) { float w = max(wide, 0.564); return 3.14159265 * w * w + 2.0 * w * length(way); }
void main() {
    ivec2 q = ivec2(gl_FragCoord.xy), size = textureSize(lit, 0);
    vec4 c = texelFetch(lit, q, 0), where = texelFetch(gWhere, q, 0);
    float a = 1.0 - c.a, calm = 1.0;
    if (spreads) {
        vec2 way = where.yz, most = way;
        float wide = wideAt(where.x);
        const int LOOKS = 14;
        float turn = noise(0) * 6.2831853, turn2 = noise(1);
        // What is near goes over this pixel too: the widest blur around it says how far to look.
        float reach = wide;
        for (int i = 0; i < 8; i++) {
            float b = float(i) * 0.7853982 + turn;
            ivec2 at = clamp(q + ivec2(round(vec2(cos(b), sin(b)) * min(blur.z, 14.0) * (0.4 + 0.6 * fract(turn2 + float(i) * 0.618)))), ivec2(0), size - 1);
            vec4 there = texelFetch(gWhere, at, 0);
            if (there.x > 0.0 && (where.x <= 0.0 || there.x < where.x * 1.02)) {
                reach = max(reach, wideAt(there.x));
                if (dot(there.yz, there.yz) > dot(most, most)) most = there.yz;
            }
        }
        // A look stands for some pixels, and each pixel gives to this one what comes to it from all that it is spread over.
        float own = 1.0 / areaOf(wide, way), each = max(0.0, areaOf(reach, most) - 1.0) / float(LOOKS), sumW = own, frontW = 0.0;
        vec4 all = vec4(c.rgb, a) * own, front = vec4(0.0);
        for (int i = 0; i < LOOKS; i++) {
            float r = sqrt((float(i) + 0.5) / float(LOOKS)), b = float(i) * 2.399963 + turn, along = (fract(turn2 + float(i) * 0.618034) - 0.5);
            vec2 from = vec2(cos(b), sin(b)) * r * reach + most * along;
            ivec2 at = q + ivec2(round(from));
            if (at == q || at.x < 0 || at.y < 0 || at.x >= size.x || at.y >= size.y) continue;
            vec4 there = texelFetch(gWhere, at, 0), light = texelFetch(lit, at, 0);
            // A pixel gives to this one as far as its own blur goes. One that is behind shows as far as the blur of this one goes.
            bool behind = where.x > 0.0 && (there.x <= 0.0 || there.x > where.x * 1.02), before = there.x > 0.0 && (where.x <= 0.0 || there.x < where.x * 0.98);
            float own2 = behind ? wide : wideAt(there.x);
            vec2 way2 = behind ? way : there.yz;
            float w = clamp(own2 + 1.0 - off(from, way2), 0.0, 1.0) * each / areaOf(own2, way2);
            vec4 value = vec4(light.rgb, 1.0 - light.a) * w;
            if (before) { front += value; frontW += w; } else { all += value; sumW += w; }
        }
        all /= sumW;
        // What is in front of this pixel lies over it.
        if (frontW > 0.0) all = mix(all, front / frontW, min(1.0, frontW));
        c.rgb = all.rgb; a = all.a;
        calm = 1.0 - smoothstep(0.8, 3.0, max(reach * 2.0 / lensPart, length(most) * whole));
    }
    float peak = max(c.r, max(c.g, c.b)), bright = smoothstep(1.5, 5.0, peak / max(a, 1e-4) * exposure) * (1.0 - calm);
    // Light that lies over nothing, such as that of a lamp in glass, covers as much as it is bright.
    a = max(a, min(1.0, peak * step(a, 0.999)));
    float k = 1.0 / (1.0 + (a > 0.0 ? peak / max(a, 1e-3) : 0.0) * exposure * calm);
    sum = vec4(c.rgb, a) * k;
    cover = vec4(a, peak * bright, 0.0, 0.0);
}`

/**
 * The mean of the samples, with its exposure and its tone. It is what a screen shows, as light, because the sum of the
 * picture has light. A film has the curve of Narkowicz for the brightest and the darkest channel, and the one between
 * them keeps its place, so a color keeps its hue. A very bright color goes to white.
 */
export const MEAN_FRAGMENT = `${HEAD}
uniform sampler2D sums, covers, discs;
uniform float count, exposure;
uniform bool film, hasDiscs;
out vec4 color;
float curve(float x) { return clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 filmOf(vec3 c) {
    c = max(c, 0.0);
    float high = max(c.r, max(c.g, c.b)), low = min(c.r, min(c.g, c.b)), top = curve(high), bottom = curve(low);
    vec3 each = vec3(curve(c.r), curve(c.g), curve(c.b)), kept = high > low ? bottom + (c - low) / (high - low) * (top - bottom) : each;
    float white = 1.0 - 1.0 / (1.0 + 0.1 * max(0.0, high - 1.0));
    // In the light of a day, each channel has the curve, as a film has it. A bright color would become another color.
    return mix(mix(kept, each, mix(1.0, 0.6, smoothstep(1.5, 6.0, high))), vec3(top), white);
}
vec3 plainOf(vec3 c) {
    float low = min(c.r, min(c.g, c.b)), off = low < 0.08 ? low - 6.25 * low * low : 0.04;
    c -= off;
    float peak = max(c.r, max(c.g, c.b));
    if (peak < 0.76) return c;
    float next = 1.0 - 0.0576 / (peak - 0.52);
    return mix(c * next / peak, vec3(next), 1.0 - 1.0 / (0.15 * (peak - next) + 1.0));
}
vec3 fromScreen(vec3 c) { return mix(c / 12.92, pow((max(c, 0.0) + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 screenOf(vec3 c) { return pow(clamp(film ? filmOf(c) : plainOf(c), 0.0, 1.0), vec3(1.0 / 2.2)); }
void main() {
    ivec2 q = ivec2(gl_FragCoord.xy);
    vec4 s = texelFetch(sums, q, 0);
    vec2 cover = texelFetch(covers, q, 0).rg;
    float a = cover.r / count;
    vec3 discLight = hasDiscs ? texelFetch(discs, q, 0).rgb / count * exposure : vec3(0.0);
    if (s.a <= 0.0 && discLight == vec3(0.0)) { color = vec4(0.0); return; }
    vec3 light = s.a > 0.0 ? s.rgb / s.a * exposure : vec3(0.0), shown = screenOf(light) * a;
    // The blur of a bright thing over nothing is light, and not a part of a thing: it covers as much as it is bright.
    float soft = clamp(cover.g / max(max(s.r, max(s.g, s.b)), 1e-4), 0.0, 1.0);
    if (soft > 0.0 && a < 0.999) {
        vec3 over = screenOf(light * a);
        float b = max(a, max(over.r, max(over.g, over.b)));
        shown = mix(shown, over, soft);
        a = mix(a, b, soft);
    }
    if (discLight != vec3(0.0)) {
        // The light of the discs and what is behind them are one light. Where they are weak, they come over a thing that covers a part of the pixel.
        float own = cover.r / count, disc = max(discLight.r, max(discLight.g, discLight.b)), base = max(light.r, max(light.g, light.b)) * own;
        vec3 with = light * own, whole = screenOf(with + discLight), both = shown + max(vec3(0.0), whole - screenOf(with));
        shown = mix(both, whole, own >= 0.999 ? 1.0 : clamp(disc / (disc + base * 0.3), 0.0, 1.0));
        a = max(a, max(shown.r, max(shown.g, shown.b)));
    }
    color = vec4(fromScreen(shown / max(a, 1e-6)) * a, a) * count;
}`
