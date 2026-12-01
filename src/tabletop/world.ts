/** The solid view: the GLSL of a table. It draws what `pack` makes of a state, with its materials and the light of a place. */
import { toneColor } from './flat'
import { linearColor } from '../stage'
import type { TableGrain, TableLook, TableSkin } from './looks'
import { CELL, GRID_H, GRID_W, HERE, TONE_SIDE, X0, Y0 } from './pack'
import type { TablePlace } from './places'
import { C, PX, S } from './project'
import { TONES } from './atoms'
import { PLACE } from './state'

const f = (v: number): string => { const text = String(Math.round(v * 1e6) / 1e6); return /[.e]/.test(text) ? text : `${text}.0` }
const v3 = (c: readonly [number, number, number], k = 1): string => `vec3(${c.map((v) => f(v * k)).join(', ')})`

/** What each material does to a color, and to the way a surface looks. `wide` is how wide a pixel is there. */
const GRAINS: Record<TableGrain, (skin: TableSkin) => string> = {
    glaze: ({ rough, soft = 0 }) => `vec4 g = tile(p * 1.1, wide * 1.1); n = normalize(n + 0.010 * vec3(g.y, g.w, 0.0)); Surface s = surface(tint, ${f(rough)}); ${soft > 0 ? `s.glow = tint * ${f(0.05 * soft)} * ROOM;` : ''} return s;`,
    paper: ({ rough }) => `vec4 a = tile(p * vec3(2.4, 7.0, 7.0), wide * 7.0), b = tile(p * 15.0, wide * 15.0), e = tile(p * 0.5, wide * 0.5);
        n = normalize(n + 0.055 * vec3(b.y, b.w, b.x) + 0.02 * vec3(a.y, a.w, 0.0));
        return surface(tint * (1.0 + 0.05 * e.x + 0.06 * a.x + 0.07 * b.x) * (1.0 - 0.14 * smoothstep(0.30, 0.46, b.w)), ${f(rough)});`,
    lacquer: ({ rough }) => `vec4 g = tile(p * vec3(0.6, 1.6, 1.0), wide * 1.6); n = normalize(n + 0.008 * vec3(g.y, g.w, 0.0)); return surface(tint * (1.0 + 0.4 * g.x), ${f(rough)});`,
    wood: ({ rough }) => `vec3 u = p * 1.5; float bend = tile(vec3(u.x * 0.12, u.yz * 0.30), wide * 0.5).y, ring = length(u.yz - vec2(0.7, -4.2)) * 2.4 + 1.5 * bend, w = fract(ring), late = smoothstep(0.1, 0.9, w) * smoothstep(1.0, 0.93, w);
        vec4 pores = tile(vec3(u.x * 0.6, u.yz * 10.0), wide * 15.0), fleck = tile(vec3(u.x * 1.8, u.yz * 24.0), wide * 36.0);
        float dark = smoothstep(0.14, 0.42, pores.x) * (0.4 + 0.6 * late);
        n = normalize(n + 0.03 * vec3(0.0, pores.y, pores.w) + 0.012 * vec3(0.0, fleck.w, fleck.y));
        return surface(tint * mix(1.25, 0.62, late) * (1.0 + 0.16 * tile(u * 0.25, wide * 0.4).x + 0.12 * fleck.x) * (1.0 - 0.5 * dark), ${f(rough)} + 0.12 * late + 0.25 * dark);`,
    brass: ({ rough }) => `vec4 g = tile(p * vec3(0.8, 18.0, 18.0), wide * 18.0), b = tile(p * 0.7, wide * 0.7), m = tile(p * 5.0, wide * 5.0);
        n = normalize(n + 0.035 * vec3(0.0, g.y, g.w) + 0.012 * vec3(b.y, b.w, 0.0));
        return surface(tint * (1.0 + 0.10 * g.x + 0.16 * b.x) * (1.0 - 0.22 * smoothstep(0.25, 0.5, m.x)), ${f(rough)} + 0.08 * g.x + 0.10 * smoothstep(0.2, 0.5, m.x), 0.4);`,
    plaster: ({ rough }) => `vec4 a = tile(vec3(p.xy * 0.5, 0.2), wide * 0.5), b = tile(vec3(p.yx * 1.6, 0.7), wide * 1.6);
        n = normalize(n + vec3(a.y, 0.0, 0.0) * 0.012 + vec3(b.w, b.y, 0.0) * 0.010);
        return surface(tint * (1.0 + 0.05 * a.x + 0.025 * b.x), ${f(rough)});`,
    stone: ({ rough }) => `vec4 a = tile(vec3(p.xy * vec2(0.22, 0.30), 0.3), wide * 0.3), b = tile(vec3(p.xy * vec2(1.3, 2.1), 0.7), wide * 2.1), e = tile(vec3(p.xy * 9.0, 0.1), wide * 9.0);
        float cleft = smoothstep(0.02, 0.0, abs(a.y + 0.35 * b.x - 0.12)) * 0.5;
        n = normalize(n + vec3(a.y, a.w, 0.0) * 0.035 + vec3(b.y, b.w, 0.0) * 0.045 + vec3(e.y, e.w, 0.0) * 0.05);
        return surface(tint * (1.0 + 0.30 * a.x + 0.22 * b.x + 0.18 * e.x) * (1.0 - 0.18 * cleft) + 0.006 * smoothstep(0.35, 0.6, e.w), clamp(${f(rough)} + 0.18 * b.x + 0.15 * e.x, 0.25, 1.0));`,
}

/** What a place has where its GLSL leaves a function out. */
const DEFAULTS: Readonly<Record<string, string>> = {
    placeSun: 'float placeSun(vec3 p) { return 1.0; }',
    placeGround: 'float placeGround(vec3 p) { return p.z; }',
    placeSkin: 'Surface placeSkin(vec3 p, inout vec3 n, float wide) { return surface(vec3(0.3), 0.7); }',
    placeSky: 'vec3 placeSky(vec3 p, vec3 d, float rough) { return ROOM * mix(vec3(0.42, 0.41, 0.40), vec3(0.62, 0.66, 0.72), smoothstep(-0.2, 0.6, d.z)); }',
    placeCards: 'vec4 placeCards(vec3 p, vec3 d, float t) { return vec4(0.0); }',
    placeAir: 'vec4 placeAir(vec3 p, vec3 d, float t) { return vec4(0.0, 0.0, 0.0, 1.0); }',
}
const has = (glsl: string, name: string): boolean => new RegExp(`\\b(?:float|vec3|vec4|Surface)\\s+${name}\\s*\\(`).test(glsl)

/** The GLSL of the picture. */
export function worldGlsl({ look, place, parts }: { look: TableLook; place: TablePlace; parts: boolean }): string {
    const { body, paint, model, share, vector } = look, { ground, pale, glsl = '', mirror = 0 } = place, pressed = look.letters === 'pressed', shade = place.shade ?? false, dark = pale ? 0.46 : 0.42, enamel = (skin: TableSkin) => (skin.grain === 'brass' ? 1 : dark), around = has(glsl, 'placeMap'), air = has(glsl, 'placeAir'), cards = has(glsl, 'placeCards'), floor = has(glsl, 'placeFloor'), boxes = place.boxes ?? [], tall = boxes.length > 0 ? Math.max(...boxes.map(([, high]) => high[2])) : around ? 40 : 0
    return `
#define top info(8)
#define PLACE ${f(PLACE / PX)}
const vec2 GRID0 = vec2(${f(X0)}, ${f(Y0)}), GRID1 = vec2(${f(X0 + GRID_W * CELL)}, ${f(Y0 + GRID_H * CELL)});
const float S = ${S.toFixed(5)}, C = ${C.toFixed(5)}, MIRROR = ${f(mirror)};
const vec3 LIT = ${v3(linearColor(look.lit))}, PAINT = ${v3(linearColor(paint.color), enamel(paint))}, PAINT_INK = ${v3(linearColor(paint.ink), 0.94)}, BODY = ${v3(linearColor(body.color))}, LINE = ${v3(linearColor(model.line))};
const float INKS = ${pale ? '0.34' : '0.12'};
const vec3 PLUS = ${v3(linearColor(vector.plus))}, MINUS = ${v3(linearColor(vector.minus))}, ZERO = ${v3(linearColor(vector.zero))};
bool FINE = true, CAST = true, PLAIN = false, WHOLE = false;
float SHUT = 0.0;
${around ? `// Is what stands around near the ray or the place? Where it is not, it is not looked at.
bool AROUND = false;
bool boxed(Ray r, float far) { ${boxes.length === 0 ? 'return true;' : `float a, b; ${boxes.map(([low, high]) => `if (inBox(r, ${v3(low)}, ${v3(high)}, a, b) && a < far) return true;`).join(' ')} return false;`} }
bool boxed(vec3 p, float by) { ${boxes.length === 0 ? 'return true;' : `return ${boxes.map(([low, high]) => `all(greaterThan(p, ${v3(low)} - by)) && all(lessThan(p, ${v3(high)} + by))`).join(' || ')};`} }` : ''}
// What is far behind the things is more out of focus than the lens makes it.
vec3 farBlur(vec3 p) { return vz_shift * (p.y > 0.0 ? 2.6 : 1.5); }
${glsl}
${Object.entries(DEFAULTS).filter(([name]) => !has(glsl, name)).map(([, text]) => text).join('\n')}
vec4 P(int i, int k) { return texelFetch(prim, ivec2(k, i), 0); }
float tones(int at) { return texelFetch(tone, ivec2(at % ${TONE_SIDE}, at / ${TONE_SIDE}), 0).r; }
float word(int i, vec2 p) { return i < 0 ? 9.0 : i < 256 ? w7(i, p) : i < 512 ? w6(i - 256, p) : w8(i - 512, p); }
bool there(int i, float a) { return a > 0.995 || a > random(7, i); }
float over(vec3 q, float HF, float slope) { return (q.z - HF - q.y * slope) / sqrt(1.0 + slope * slope); }
// A slab with round corners: q is from the middle of its front edge on what it stands on. A side that is joined to another one is flat. vs is how much of its y is seen.
float slab(vec3 q, float hw, float D, float HF, float slope, float round_, float bevel, vec2 joined, float vs) {
    vec2 j = step(0.5, joined);
    float x0 = -hw - 0.36 * j.x, x1 = hw + 0.36 * j.y;
    vec2 m = vec2(q.x - 0.5 * (x0 + x1), q.y - 0.5 * D);
    float plan = sdRoundBox(vec2(m.x, m.y * vs), vec2(0.5 * (x1 - x0), 0.5 * D * vs), min(round_, 0.5 * D * vs));
    vec2 a = vec2(plan, over(q, HF, slope)) + bevel;
    float d = max(length(max(a, 0.0)) + min(max(a.x, a.y), 0.0) - bevel, -q.z);
    if (j.x + j.y > 0.5 && !WHOLE) d = max(d, max(j.x > 0.5 ? -q.x - hw - 0.015 : -9.0, j.y > 0.5 ? q.x - hw - 0.015 : -9.0));
    return d;
}
// The space of a solid that stands: its face looks to us.
vec3 posed(vec3 q, float pose) { if (pose < 0.01) return q; float c = cos(pose), s = sin(pose); return vec3(q.x, q.y * c + q.z * s, q.z * c - q.y * s); }
// The place on the face of a slab, in the units of its print.
vec2 onFace(vec3 q, float D, float slope, float k, float vs) { return vec2(q.x, (q.y - 0.5 * D) * (vs + slope * C)) / k; }
// What is at a solid: the distance, and what part it is. 0 is the body, and 1 its letters.
vec2 solid(int i, vec4 a, vec3 p, float best) {
    float kind = a.w;
    vec4 b = P(i, 1), e = P(i, 10);
    vec3 q = posed(p - a.xyz - P(i, 8).xyz * SHUT, e.x);
    if (kind < 9.5) {
        float far = max(abs(q.x) - b.x - 0.03, max(-q.y, q.y - b.y));
        if (far > best) return vec2(best, 0.0);
        vec4 c = P(i, 2), j = P(i, 7);
        float bevel = kind < 0.5 ? ${pressed ? '0.025' : '0.06'} : kind < 1.5 ? 0.05 : kind < 2.5 ? 0.09 : 0.04;
        float d = slab(q, b.x, b.y, b.z, b.w, c.x, min(bevel, b.z * 0.45), j.xy, e.y);
        if (j.w > 0.003 && (kind > 1.5 && kind < 2.5 || kind > 3.5 && kind < 4.5)) { float inset = P(i, 9).w; d = smax(d, -max(sdRoundBox(vec2(q.x, (q.y - 0.5 * b.y) * e.y), vec2(b.x, 0.5 * b.y * e.y) - inset, max(0.02, c.x - 0.5 * inset)), b.z - j.w - q.z), 0.03); }
        vec2 m = vec2(d, 0.0);
        if (FINE && d < 0.2 && kind < 0.5) {
            vec4 w = P(i, 3);
            float o = over(q, b.z, b.w);
            vec2 u = onFace(q, b.y, b.w, c.w, S);
            if ((w.x > -0.5 || j.w > 0.003) && o < 0.2 && o > -0.12 && abs(u.y) < 0.5 * b.y * (S + b.w * C)) {
                float l = word(int(w.x), (u - w.zw) / w.y) * w.y * c.w;
                if (j.w > 0.003) l = min(l, (length(u - vec2(j.z, w.w - 0.06 * w.y)) - j.w) * c.w);
                ${pressed
        ? `float deep = min(0.055 * w.y, 0.05) * c.w, cut = max(l, -o - deep);
                d = smax(d, -cut, 0.012);
                m = vec2(d, l < 0.0 && o < -0.4 * deep ? 1.0 : 0.0);`
        : `float h = min(0.14 * w.y, 0.18) * c.w, red = max(max(max(l, o - h), (l + o - h * 0.72) * 0.7071), -o - 0.05);
                if (red < m.x) m = vec2(red, 1.0);`}
            }
        }
        return m.x < best ? m : vec2(best, 0.0);
    }
    if (kind < 10.5) {
        // Raised letters that lie on the table.
        float z = abs(q.z - 0.5 * b.z) - 0.5 * b.z, far = max(abs(q.x) - b.x, z);
        if (far > best) return vec2(best, 0.0);
        vec4 c = P(i, 2), w = P(i, 3);
        float lean = (a.x - info(1)) * LEAN, l = word(int(w.x), vec2(q.x - lean * q.y, q.y * S) / (c.w * w.y)) * w.y * c.w * 0.84, r = min(0.025, 0.6 * b.z);
        vec2 u = vec2(l, q.z - b.z) + r;
        return vec2(min(best, max(max(length(max(u, 0.0)) + min(max(u.x, u.y), 0.0) - r, -q.z), far)), 1.0);
    }
    if (kind < 11.5) {
        // Letters that rise from the table, or stand. Their plane goes up from their base line. They have no shadow: it would lie on what is behind them.
        if (!CAST) return vec2(best, 0.0);
        float ca = cos(e.w), sa = sin(e.w);
        vec3 l = vec3(q.x, q.y * ca + q.z * sa, q.z * ca - q.y * sa);
        float far = max(abs(l.x) - b.x, max(abs(l.y - 0.5 * b.z + 0.1) - 0.5 * b.z - 0.15, abs(l.z - 0.5 * b.y) - 0.5 * b.y));
        if (far > best) return vec2(best, 0.0);
        vec4 w = P(i, 3);
        float d2 = word(int(w.x), vec2(l.x / w.y, (l.y - w.w - 0.5 * w.z) / w.z)) * min(w.y, w.z) * 0.88, r = min(0.018, 0.4 * b.y);
        vec2 u = vec2(d2, abs(l.z - 0.5 * b.y) - 0.5 * b.y) + r;
        return vec2(min(best, max(length(max(u, 0.0)) + min(max(u.x, u.y), 0.0) - r, far)), 1.0);
    }
    if (kind > 13.5) {
        // A line through the air, or a ring that stands. They have no shadow, as letters.
        if (!CAST) return vec2(best, 0.0);
        vec3 w = p - a.xyz - P(i, 8).xyz * SHUT;
        vec4 c = P(i, 2);
        if (kind < 14.5) { vec3 l = b.xyz - a.xyz; return vec2(min(best, length(w - l * clamp(dot(w, l) / max(dot(l, l), 1e-5), 0.0, 1.0)) - c.x), 0.0); }
        if (P(i, 3).z < 0.999 && fract(atan(w.x, w.z) / 6.28318 + 1.0) > P(i, 3).z) return vec2(best, 0.0);
        return vec2(min(best, length(vec2(sdRoundBox(w.xz, b.xy, c.x), w.y)) - P(i, 3).y), 0.0);
    }
    if (kind < 13.5) {
        // Many small tiles, or the cells of a vector: the one of this cell.
        vec4 c = P(i, 2), w = P(i, 3), n = P(i, 4);
        vec2 cell = clamp(floor(vec2(q.x / b.x, -q.y / b.y)), vec2(0.0), n.zw - 1.0), m = q.xy - vec2((cell.x + 0.5) * b.x, -(cell.y + 0.5) * b.y);
        float k = cell.y * n.z + cell.x, gap = min(b.x * 0.5 - w.z, b.y * 0.5 - w.w), d = max(min(b.x, b.y) * 0.5 - max(abs(m.x), abs(m.y)), 0.0) + gap + 0.01;
        vec2 all = n.zw * b.xy;
        float out_ = max(max(-q.x, q.x - all.x), max(q.y, -q.y - all.y)) + 0.01;
        if (out_ > 0.02) return vec2(min(best, length(vec2(out_, max(max(q.z - b.z - b.w, -q.z), 0.0)))), 0.0);
        if (e.x > 0.01 && q.z < -0.02) return vec2(min(best, -q.z), 0.0);
        // Over all of them, the next one is not nearer than the highest of them.
        d = max(d, q.z - b.z - b.w);
        if (k < n.y) {
            int at = int(n.x + k * (kind < 12.5 ? 2.0 : 1.0) + 0.5);
            if (kind > 12.5 || tones(at) > 0.5) d = min(d, slab(vec3(m.x, m.y + w.w, q.z - (kind < 12.5 ? tones(at + 1) : 0.0)), w.z, 2.0 * w.w, b.z, 0.0, c.x, min(0.03, b.z * 0.4), vec2(0.0), e.y));
        }
        return vec2(min(best, max(d, out_)), 0.0);
    }
    return vec2(best, 0.0);
}
// Rows of slabs into the depth: the row and the column of a place, and the place in it.
vec2 fieldAt(vec3 p, out vec3 q) {
    float y = p.y - fld(12) * SHUT, r = clamp(round((y - 0.5 * fld(7) - fld(1)) / fld(2) + fld(5)), fld(10), fld(11)), c = clamp(round((p.x - fld(0)) / fld(3)), 0.0, fld(4) - 1.0);
    q = vec3(p.x - fld(0) - c * fld(3), y - fld(1) - (r - fld(5)) * fld(2), p.z);
    return vec2(r, c);
}
float fieldD(vec3 p) { vec3 q; vec2 at = fieldAt(p, q); return slab(q, fld(6), fld(7), fld(8), 0.0, 0.1, 0.04, vec2(0.0), S) * 0.92; }
ivec2 cellOf(vec2 p) { return ivec2(floor((p - vec2(${f(X0)}, ${f(Y0)})) / ${f(CELL)})); }
bool inGrid(ivec2 c) { return c.x >= 0 && c.y >= 0 && c.x < ${GRID_W} && c.y < ${GRID_H}; }
vec3 toWorld(vec3 p) { return vec3(p.x + info(0), p.yz); }
vec2 scene(vec3 p) {
    vec2 m = vec2(placeGround(p), -1.0);
    ${around ? 'if (AROUND && boxed(p, 1.2)) { float far_ = placeMap(toWorld(p)); if (far_ < m.x) m = vec2(far_, -2.0); }' : ''}
    if (info(16) > 0.5 && p.z < fld(8) + 0.6) { float f = fieldD(p); if (f < m.x) m = vec2(f, 4000.0); }
    if (p.z > top + 0.4) return p.z - top < m.x ? vec2(p.z - top, -1.0) : m;
    ivec2 cell = cellOf(p.xy);
    if (!inGrid(cell)) { vec2 far_ = max(vec2(GRID0) - p.xy, p.xy - vec2(GRID1)); float step_ = max(0.5, max(far_.x, far_.y)); return m.x < step_ ? m : vec2(step_, -1.0); }
    vec4 g = texelFetch(grid, ivec2(cell.x * 4, cell.y), 0);
    if (abs(g.x) < m.x) m = vec2(abs(g.x), m.y);
    for (int k = 0; k < ${HERE}; k++) {
        int lane = (k + 1) & 3;
        if (lane == 0) g = texelFetch(grid, ivec2(cell.x * 4 + ((k + 1) >> 2), cell.y), 0);
        float at = g[lane];
        if (at < -0.5) break;
        int i = int(at + 0.5);
        vec4 a = P(i, 0);
        if (a.w > 19.5 || !there(i, P(i, 2).y)) continue;
        vec2 d = solid(i, a, p, m.x);
        if (d.x < m.x) m = vec2(d.x, float(i) * 4.0 + d.y);
    }
    return m;
}
bool meet(Ray ray, float far, out float t, out float id) {
    float high = top;
    ${around ? `// Where the ray comes to the ground, at the latest.
    AROUND = AROUND && boxed(ray, ray.direction.z < -0.01 ? (ray.origin.z + 0.3) / -ray.direction.z : far);
    if (AROUND) high = max(high, ${f(tall)});` : ''}
    t = ray.direction.z < -0.02 ? max(0.0, (ray.origin.z - high - 0.02) / -ray.direction.z) : 0.0;
    vec2 m = vec2(1.0, -1.0);
    float fine_ = 0.001;
    int late = 0;
    for (int i = 0; i < 132; i++) {
        if (t >= far || late > 2) break;
        vec3 p = ray.origin + ray.direction * t;
        // A ray that goes up over all of it meets nothing.
        if (ray.direction.z > 0.0 && p.z > high + 0.2) { t = far; break; }
        m = scene(p);
        fine_ = max(0.0003, footprint(t) * 0.35);
        if (late > 0 || m.x < fine_) late++;
        if (late < 3) t += m.x;
    }
    id = m.y;
    // A ray that is still on its way after all steps meets nothing: what is there is far, and the room is behind it.
    return t < far && (late > 0 || m.x < 0.02);
}
// ── Light ──
float dusk(vec2 p) { vec2 g = vec2(repeat(p.x - 0.34 * p.y - 3.4, PLACE), p.y - 0.6), h = abs(abs(g) - vec2(2.5, 2.2)) - vec2(2.1, 1.8); return smoothstep(0.45, -0.45, max(h.x, h.y)); }
float shadowOf(vec3 p, vec3 l, float far, float soft, int steps) {
    float open_ = 1.0, t = 0.012 + 0.02 * random(3);
    CAST = false;
    for (int i = 0; i < steps && t < far; i++) {
        FINE = t < 0.7;
        vec3 q = p + l * t;
        if (q.z > top) break;
        float h = scene(q).x;
        open_ = min(open_, 0.5 + 0.5 * h / (soft * t + 0.004));
        if (open_ < 0.0) break;
        t += clamp(h, 0.010 + 0.012 * t, 0.8);
    }
    FINE = CAST = true;
    open_ = max(open_, 0.0);
    open_ = open_ * open_ * (3.0 - 2.0 * open_);
    ${parts ? 'return open_ > 0.01 ? open_ * open(p, l, far, soft) : open_;' : 'return open_;'}
}
float openAt(vec3 p, vec3 n, float reach) {
    float dark = 0.0, weight = 1.0;
    for (int i = 0; i < 5; i++) {
        float h = reach * (0.02 + (float(i) + random(10)) / 5.0);
        dark += (h - scene(p + n * h).x) * weight / reach;
        weight *= 0.68;
    }
    float o = clamp(exp(-1.15 * max(dark, 0.0)) * 1.02, 0.0, 1.0);
    ${parts ? 'return min(o, contact(p, n, reach));' : 'return o;'}
}
// A matte thing, such as ink, has no shine.
vec3 given(Surface s, Hit hit, Ray ray, vec3 l, vec3 c) { return s.rough > 0.985 ? s.color * max(dot(hit.n, l), 0.0) * c : shade(s, hit, ray, l, c); }
// How near a place of the picture is to a beam, which is a curve through three points, in stage pixels.
float curve(vec2 p, vec2 a, vec2 b, vec2 c) {
    vec2 e = b - a, g = a - 2.0 * b + c;
    if (dot(g, g) < 1.0) { vec2 h = c - a, q = p - a; return length(q - h * clamp(dot(q, h) / max(dot(h, h), 1e-6), 0.0, 1.0)); }
    // The nearest of some points of the curve, and then two steps of Newton.
    float best = 1e9, t = 0.0;
    for (int i = 0; i <= 6; i++) { float u = float(i) / 6.0; vec2 q = a + (2.0 * e + g * u) * u - p; float d = dot(q, q); if (d < best) { best = d; t = u; } }
    for (int i = 0; i < 2; i++) { vec2 q = a + (2.0 * e + g * t) * t - p, h = 2.0 * (e + g * t); t = clamp(t - dot(q, h) / max(dot(h, h) + 2.0 * dot(q, g), 1e-3), 0.0, 1.0); }
    return length(a + (2.0 * e + g * t) * t - p);
}
vec2 sp(vec3 p) { return spot(toWorld(p)); }
vec4 B(int i, int k) { return texelFetch(beams, ivec2(k, i), 0); }
// The light of the beams in the air, at a place that is seen.
vec3 beamsSeen(vec3 p, vec3 c) {
    vec2 at = sp(p);
    for (int i = 0; i < int(info(14) + 0.5); i++) {
        vec4 a = B(i, 0), b = B(i, 1);
        vec2 p0 = sp(a.xyz), p1 = sp(b.xyz), p2 = sp(B(i, 2).xyz), low = min(p0, min(p1, p2)), high = max(p0, max(p1, p2));
        float w = a.w * ${PX}.0 * length(sp(a.xyz + vec3(0.1, 0.0, 0.0)) - p0) / 10.0, out_ = length(max(max(low - at, at - high), 0.0));
        if (out_ > 5.0 * w + 30.0) continue;
        float d = curve(at, p0, p1, p2), core = smoothstep(1.12 * w + 1.5, 0.62 * w, d), halo = exp(-d / (w * 1.1 + 6.0)), ends = exp(-min(dot(at - p0, at - p0), dot(at - p2, at - p2)) / (w * w * 2.6 + 60.0));
        vec3 k = B(i, 3).rgb;
        // In a bright place a beam is a color that is there, and in a dark one it is light. It lands in a small pool.
        c = mix(c, k * mix(1.35, 2.4, DARK), min(1.0, 0.86 * b.w * core)) + k * b.w * (halo * mix(0.10, 0.5, DARK) + ends * mix(0.35, 1.2, DARK)) + vec3(1.0, 0.95, 0.85) * b.w * exp(-d * d / (w * w * 0.16 + 0.5)) * mix(0.25, 1.4, DARK);
    }
    return c;
}
// The light that the beams throw on a place.
vec3 beamsOn(vec3 p) {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < int(info(14) + 0.5); i++) {
        vec4 a = B(i, 0), b = B(i, 1), c = B(i, 2);
        vec2 low = min(a.xy, min(b.xy, c.xy)), high = max(a.xy, max(b.xy, c.xy));
        if (length(max(max(low - p.xy, p.xy - high), 0.0)) > 2.0) continue;
        float d = curve(p.xy * ${PX}.0, a.xy * ${PX}.0, b.xy * ${PX}.0, c.xy * ${PX}.0) / ${PX}.0;
        sum += B(i, 3).rgb * b.w * (0.5 + 3.0 * a.w) * exp(-d * d * 2.2);
    }
    return sum;
}
vec4 G(int i, int k) { return texelFetch(glass, ivec2(k, i), 0); }
// What is seen through the stores of glass: their walls mirror the room, and their edges shine.
vec3 throughGlass(Ray ray, float t, vec3 c) {
    for (int i = 0; i < int(info(15) + 0.5); i++) {
        vec4 a = G(i, 0), b = G(i, 1);
        vec3 low = vec3(a.x - a.z, a.y, 0.0), high = vec3(a.x + a.z, a.w, b.x);
        float t0, t1;
        if (!inBox(ray, low, high, t0, t1)) continue;
        for (int side = 1; side >= 0; side--) {
            float at = side == 0 ? t0 : t1;
            if (at > t || at < 0.01) continue;
            vec3 p = ray.origin + ray.direction * at, m = 0.5 * (low + high), h = 0.5 * (high - low), e = (p - m) / h, w = h - abs(p - m);
            vec3 n = abs(e.x) > max(abs(e.y), abs(e.z)) ? vec3(sign(e.x), 0.0, 0.0) : abs(e.y) > abs(e.z) ? vec3(0.0, sign(e.y), 0.0) : vec3(0.0, 0.0, 1.0);
            if (p.z < 0.004) continue;
            // How near it is to an edge of the box: the second smallest of the ways to its sides.
            float edge = max(min(w.x, w.y), min(max(w.x, w.y), w.z)), fr = 0.04 + 0.96 * pow(1.0 - abs(dot(n, ray.direction)), 5.0);
            vec3 r = reflect(ray.direction, side == 0 ? n : -n);
            c = c * mix(vec3(1.0), vec3(0.94, 0.97, 0.975), b.y) + placeSky(p, r, 0.05) * fr * 0.8 * b.y;
            float line = exp(-edge * edge * 2400.0), near_ = side == 0 ? 1.0 : 0.5;
            c = mix(c, vec3(0.22, 0.36, 0.42) * (0.25 + 0.8 * ROOM), line * mix(0.85, 0.15, DARK) * b.y * near_) + mix(0.35, 1.0, DARK) * (ROOM * 0.55 + LAMP * 0.07 + LINE * (0.35 * GLOW + 1.2 * b.z)) * (exp(-(edge - 0.02) * (edge - 0.02) * 9000.0) * 0.75 + 0.07 * exp(-edge * 10.0)) * b.y * near_;
        }
    }
    return c;
}
// The way to the lamp.
vec3 toLamp(vec3 p) { return normalize(lampAt - p + ${shade ? '0.5 * (vec3(random(13), random(14), random(13, 1)) - 0.5)' : '0.0'}); }
// How much of the light of the sky, of the sun and of the lamp comes to a place.
vec3 comes(Hit hit, float reach) {
    vec3 c = vec3(openAt(hit.p, hit.n, reach), 1.0, 1.0);
    for (int i = 0; i < 2; i++) {
        if (i == 0 ? SUN.x + SUN.b < 0.03 : LAMP.x < 0.02) continue;
        vec3 k = i == 0 ? toSun : toLamp(hit.p);
        if (dot(hit.n, k) < -0.1) continue;
        float seen_ = shadowOf(hit.p + hit.n * 0.008, k, 7.0, i == 0 ? 0.034 : 0.05, 30);
        if (i == 0) c.y = seen_; else c.z = seen_;
    }
    return c;
}
// The light that a surface gives back.
vec3 lit_(Surface s, Hit hit, Ray ray, float gloss, vec3 come) {
    vec3 n = hit.n, c = vec3(0.0), w0 = toWorld(hit.p);
    float open_ = come.x;
    if (SUN.x + SUN.b > 0.03 && dot(n, toSun) > 0.0) c = given(s, hit, ray, toSun, SUN * placeSun(w0)) * come.y;
    if (LAMP.x > 0.02) {
        vec3 d = lampAt - hit.p, k = toLamp(hit.p);
        if (dot(n, k) > 0.0) c += given(s, hit, ray, k, LAMP * (${shade ? '0.035 + 0.965' : '0.10 + 0.90'} * exp(-dot(d.xy, d.xy) / (pool * pool)))) * come.z;
    }
    vec3 base = s.color * (1.0 - s.metal);
    if (LAMP.x > 0.02) c += base * PANE * dusk(w0.xy) * max(n.z, 0.0);
    c += base * SKY * max(dot(n, normalize(vec3(${shade ? '0.75, 0.35, 0.5' : '-0.75, 0.45, 0.6'}))), 0.0) * mix(0.5, 1.0, open_);
    c += base * ROOM * mix(vec3(0.27, 0.24, 0.21), vec3(0.20, 0.25, 0.33), n.z * 0.5 + 0.5) * open_;
    // What the ground gives back to the sides that look to us, and a little light from the camera, so that a front is never black.
    c += base * (ROOM * vec3(0.40, 0.37, 0.33)${shade ? ' + LAMP * vec3(0.022, 0.019, 0.016)' : ''}) * max(0.0, -n.y) * exp(-max(hit.p.z, 0.0) * 0.3) * mix(0.5, 1.0, open_);
    vec3 r = reflect(ray.direction, n), fr = mix(vec3(0.04 + 0.96 * pow(1.0 - clamp(dot(n, -ray.direction), 0.0, 1.0), 5.0) * (1.0 - s.rough)), s.color, s.metal) * gloss;
    if (GLOW > 1.2 && info(6) > 0.0) {
        // The machine is a light: the ground and the things round it are in it.
        float d = length(max(abs(hit.p.xy - vec2(info(2), info(3))) - vec2(info(4), info(5)), 0.0));
        c += base * LINE * vec3(0.37, 0.39, 0.41) * (GLOW - 1.2) * info(6) * (exp(-d * 1.4) + 0.24 * exp(-d * 0.4)) * mix(0.4, 1.0, open_);
    }
    if (s.rough > 0.2 && s.metal > 0.5) r = normalize(r + s.rough * 0.35 * (vec3(random(15), random(16), random(17)) - 0.5));
    if (max(fr.r, fr.g) > 0.004) c += placeSky(hit.p, r, s.rough) * fr * mix(open_, 1.0, 0.25 + 0.5 * s.metal);
    // The light is on what is named, as that of a lamp: an ellipse that falls off. The rest goes down.
    if (info(13) > 0.004) {
        float d = length((hit.p.xy - vec2(info(9), info(10)) - vec2(0.0, 0.35 * hit.p.z)) / (vec2(info(11), info(12)) * 1.12 + 0.3)), in_ = smoothstep(1.75, 0.62, d);
        c *= mix(vec3(1.0), mix(vec3(0.34, 0.35, 0.38) * mix(1.0, 1.35, DARK), vec3(1.20, 1.14, 1.04) * mix(1.0, 1.3, DARK), in_), info(13));
        s.glow *= mix(1.0, mix(0.45, 1.1, in_), info(13));
    }
    return c + s.glow + base * beamsOn(hit.p);
}
// The materials.
Surface skinGround(vec3 p, vec3 tint, float wide, inout vec3 n) { ${GRAINS[ground.grain](ground)} }
Surface skinBody_(vec3 p, vec3 tint, float wide, inout vec3 n) { ${GRAINS[body.grain](body)} }
// In a dark place a body has a little light of its own, so that print on it can be read.
Surface skinBody(vec3 p, vec3 tint, float wide, inout vec3 n) { Surface s = skinBody_(p, tint, wide, n); s.glow += s.color * LIFT; return s; }
Surface skinPaint(vec3 p, vec3 tint, float wide, inout vec3 n) { ${GRAINS[paint.grain](paint)} }
Surface skinModel(vec3 p, vec3 tint, float wide, inout vec3 n) { ${GRAINS[model.grain](model)} }
Surface skinShare(vec3 p, vec3 tint, float wide, inout vec3 n) { ${GRAINS[share.grain](share)} }
Surface skinPaper(vec3 p, vec3 tint, float wide, inout vec3 n) { ${GRAINS.paper({ color: '#f6f1e4', grain: 'paper', rough: 1, gloss: 0 })} }
Surface inked(Surface s, vec3 ink, float on) { s.color = mix(s.color, ink, on); s.metal *= 1.0 - on; s.rough = mix(s.rough, 1.0, on); s.glow *= 1.0 - on; return s; }
// Print: words, lines and rings that lie on what is under them. rgb, and how much of it.
vec4 inkAt(vec3 p, float wide) {
    ivec2 cell = cellOf(p.xy);
    if (!inGrid(cell)) return vec4(0.0);
    vec4 g = texelFetch(grid, ivec2(cell.x * 4, cell.y), 0), ink = vec4(0.0);
    for (int k = 0; k < ${HERE}; k++) {
        int lane = (k + 1) & 3;
        if (lane == 0) g = texelFetch(grid, ivec2(cell.x * 4 + ((k + 1) >> 2), cell.y), 0);
        if (g[lane] < -0.5) break;
        int i = int(g[lane] + 0.5);
        vec4 a = P(i, 0);
        if (a.w < 19.5 || abs(p.z - a.z) > 0.06) continue;
        vec4 b = P(i, 1), c = P(i, 2), w = P(i, 3);
        vec3 q = p - a.xyz - P(i, 8).xyz * SHUT;
        float d = 9.0;
        vec2 u = vec2(q.x, q.y * S) / c.w;
        if (a.w < 20.5) { if (abs(q.x) < b.x + 0.1) { u.x -= (a.x - info(1)) * LEAN * q.y / c.w; d = word(int(w.x), u / w.y) * w.y; } }
        else if (a.w < 21.5) d = (sdSegment(vec2(p.x - P(i, 8).x * SHUT, p.y * S), vec2(a.x, a.y * S), vec2(b.x, b.y * S)) - c.x * c.w) / c.w;
        else {
            d = abs(sdRoundBox(u, b.xy, c.x)) - w.y;
            if (w.z < 0.999 && fract(atan(u.x, u.y) / 6.28318 + 1.0) > w.z) d = 9.0;
        }
        float on = smoothstep(wide, -wide, d) * c.y;
        ink = vec4(mix(ink.rgb, P(i, 5).rgb, on / max(on + ink.a * (1.0 - on), 1e-4)), on + ink.a * (1.0 - on));
    }
    return ink;
}
// The materials, each of them in one place, so that the program is short.
Surface made(int mat, float rough, vec3 own, vec3 tint, float wide, inout vec3 n) {
    if (mat == 0) return skinBody(own, tint, wide, n);
    if (mat == 1) { Surface s = skinPaint(own, tint, wide, n); s.glow += s.color * LIFT * 5.0 * s.metal; return s; }
    if (mat == 2) return skinModel(own, tint, wide, n);
    if (mat == 3) return skinShare(own, tint, wide, n);
    if (mat == 4) { Surface s = skinPaper(own, tint, wide, n); s.glow += s.color * LIFT * 0.7; return s; }
    return surface(tint, rough);
}
// The side that a ray meets, and how much of the light comes there: of the sky, of the sun, and of the lamp. Before the materials, so that the program has little to keep while it looks.
vec3 comesTo(inout Hit hit, float id, float wide) {
    float reach = 0.5;
    PLAIN = false;
    vec3 n = vec3(0.0, 0.0, 1.0);
    if (id < -0.5) {
        if (id < -1.5 || hit.p.z < -0.01 || abs(placeGround(hit.p) - hit.p.z) > 0.001) {
            // What stands around, and where the ground is not flat.
            n = vec3(0.0);
            for (int k = 0; k < 4; k++) { vec3 e = (2.0 * vec3((((k + 3) >> 1) & 1), ((k >> 1) & 1), (k & 1)) - 1.0) * max(0.004, wide * 0.8); ${around ? 'n += e * (id < -1.5 ? placeMap(toWorld(hit.p) + e) : placeGround(hit.p + e));' : 'n += e * placeGround(hit.p + e);'} }
        }
        if (id > -1.5) {
            // Where nothing is near and no shadow comes, the ground is plain, which costs little.
            ivec2 cell = cellOf(hit.p.xy);
            vec4 g = texelFetch(grid, ivec2(cell.x * 4, cell.y), 0);
            PLAIN = (!inGrid(cell) || g.y < -0.5 && g.x > 0.0) && info(16) < 0.5;
            ${around ? 'PLAIN = PLAIN && !boxed(hit.p, 0.8);' : ''}
            ${parts ? 'PLAIN = PLAIN && near(hit.p) > 0.9;' : ''}
        }
    } else if (id > 3999.0) {
        vec3 e = vec3(0.004, -0.004, 0.0);
        n = e.xyy * fieldD(hit.p + e.xyy) + e.yyx * fieldD(hit.p + e.yyx) + e.yxy * fieldD(hit.p + e.yxy) + e.xxx * fieldD(hit.p + e.xxx);
        reach = 0.4;
    } else {
        // The side of this solid alone: where two touch, that of the whole scene leans. Letters come from a picture of distances, so that a smaller step sees its pixels.
        int i = int(id * 0.25 + 0.01);
        vec4 a = P(i, 0);
        float by = a.w > 9.5 && a.w < 11.5 ? max(0.014, wide) : max(0.003, 0.6 * wide);
        reach = a.w > 13.5 ? 0.3 : a.w > 11.5 ? 0.25 : a.w > 9.5 ? 0.3 : a.w > 5.5 && a.w < 6.5 ? 0.2 : 0.45;
        WHOLE = true;
        n = vec3(0.0);
        for (int k = 0; k < 4; k++) { vec3 e = 2.0 * vec3((((k + 3) >> 1) & 1), ((k >> 1) & 1), (k & 1)) - 1.0; n += e * solid(i, a, hit.p + e * by, 9.0).x; }
        WHOLE = false;
    }
    hit.n = normalize(n);
    return PLAIN ? vec3(1.0) : comes(hit, reach);
}
// What a thing is made of where a ray meets it: its material and its color, and what is printed on it.
Surface skinAt(inout Hit hit, float id, float wide, inout float gloss) {
    Surface s;
    int i = 0, wi = -1, ni = -1, mat = 5;
    float kind = -1.0, ws = 1.0, ns = 1.0, dot_ = 9.0, shown = 0.0, rough = 0.5;
    vec2 wu = vec2(0.0), nu = vec2(0.0);
    vec3 q = hit.p, n0 = vec3(0.0, 0.0, 1.0);
    bool lies = true;
    if (id < -0.5) {
        if (id < -1.5) { s = placeSkin(toWorld(hit.p), hit.n, wide); gloss = mix(0.9, 0.05, s.rough); return s; }
        s = ${floor ? 'placeFloor(toWorld(hit.p), hit.n, wide)' : `skinGround(toWorld(hit.p), ${v3(linearColor(ground.color))}, wide, hit.n)`};
    } else if (id > 3999.0) {
        kind = 30.0;
        lies = false;
        vec2 at = fieldAt(hit.p, q);
        float n = fld(16), k = at.x * fld(4) + at.y;
        vec4 u = texelFetch(cells, ivec2(int(k - n * floor(k / n) + 0.5), 0), 0);
        vec2 f2 = vec2(q.x, (q.y - 0.5 * fld(7)) * S);
        bool row = fld(9) > 0.5;
        shown = abs(at.x - fld(18)) < 0.5 ? fld(19) : 0.0;
        mat = !row || q.x < fld(13) ? 1 : 0;
        if (hit.n.z > 0.7) { if (row) { wi = int(u.y); wu = (f2 - vec2(u.z, 0.0)) / fld(14); ws = fld(14); } ni = int(u.x); nu = (f2 - vec2(row ? fld(20) : 0.0, 0.0)) / fld(15); ns = fld(15); }
        q += at.x;
    } else {
        i = int(id * 0.25 + 0.01);
        vec4 a = P(i, 0);
        kind = a.w;
        vec4 b = P(i, 1), pose = P(i, 10);
        q = posed(hit.p - a.xyz - P(i, 8).xyz * SHUT, pose.x);
        // Its direction in the space of the solid.
        n0 = posed(hit.n, pose.x);
        float k = P(i, 2).w;
        vec4 w = P(i, 3), num = P(i, 4), j = P(i, 7);
        bool upper = n0.z > 0.7;
        lies = upper && pose.x < 0.01 && kind > 0.5 && (kind < 9.5 || kind > 12.5 && kind < 13.5);
        vec2 u = onFace(q, b.y, b.w, k, pose.y);
        if (kind < 0.5) {
            float o = over(q, b.z, b.w);
            if (o < -0.03 && n0.y < -0.35) {
                // The front of a block is painted from the left, with its number.
                shown = P(i, 6).a;
                mat = q.x < b.x * (2.0 * shown - 1.0) ? 1 : 0;
                if (mat == 1) { ni = int(num.x); ns = num.y; nu = (vec2(q.x, (q.z - 0.5 * b.z) * info(17)) / k - num.zw) / (num.y * mix(1.0, 1.22, (info(17) - C) / (1.0 - C))); }
            } else mat = 0;
            ${pressed ? `if (o > -0.12 && n0.z > -0.2 && o < 0.02 && abs(u.y) < 0.5 * b.y) { wi = int(w.x); wu = (u - w.zw) / w.y; ws = w.y; if (j.w > 0.003) dot_ = length(u - vec2(j.z, w.w - 0.06 * w.y)) - j.w; }` : 'if (id - float(i) * 4.0 > 0.5) mat = 5;'}
        } else if (kind < 9.5) {
            if (upper && (kind < 1.5 || kind > 2.5)) { wi = int(w.x); wu = (u - w.zw) / w.y; ws = w.y; }
            if (kind > 1.5 && kind < 2.5) { if (pose.z > 0.5 && n0.y < -0.5) { ni = int(num.x); nu = (vec2(q.x, (q.z - 0.5 * b.z) * C) / k - num.zw) / num.y; ns = num.y; } }
            else if (upper && pose.z < 0.5) { ni = int(num.x); nu = (u - num.zw) / num.y; ns = num.y; }
        }
    }
    float word_ = smoothstep(wide, -wide, min(dot_, word(wi, wu) * ws)), num_ = smoothstep(wide, -wide, word(ni, nu) * ns);
    vec4 ink = lies ? inkAt(hit.p, wide) : vec4(0.0);
    if (kind < -0.5) {
        s = inked(s, ink.rgb * INKED, ink.a);
        // Print on a dark ground gives some light, so that it can be read where the lamp does not come.
        s.glow += ink.rgb * ink.a * INK_GLOW;
        gloss = ${f(mirror > 0 ? 0 : ground.gloss)} * (1.0 - ink.a); return s;
    }
    vec4 col = P(i, 5), ink1 = P(i, 6);
    // The inks of the three prints, how much light each gives, and the light of the material.
    vec3 tint = col.rgb, first = ink1.rgb * 0.94, second = PAINT_INK, third = ink.rgb, glow = vec3(0.0);
    float litUp = P(i, 2).z, gives1 = 0.0, gives2 = 0.0, gives3 = 0.0, shine = clamp(GLOW - 1.2, 0.0, 1.0), clear = 1.0 - max(ink.a, max(word_, num_));
    if (kind > 29.5) {
        tint = mat == 1 ? PAINT : mix(BODY, LIT, 0.72 * shown);
        first = ${v3(linearColor(look.ink.body.word))} * INKS * (0.8 - 0.45 * shown);
        gives2 = 0.16 * ROOM.g + 0.4 * INK_GLOW;
        gloss = mat == 1 ? ${f(paint.gloss)} : ${f(body.gloss)};
    } else if (kind < 0.5) {
        if (mat == 5) { tint = ink1.rgb * INKS; rough = 0.26; glow = ink1.rgb * (0.05 * ROOM + 0.085 * DARK); gloss = 0.45; }
        else if (mat == 1) {
            // A number can be read where the sun does not come.
            tint = PAINT; glow = PAINT * (0.5 * shine + 0.10 * ROOM); gives2 = 0.34 * ROOM.g + 0.5 * INK_GLOW; gloss = ${f(paint.gloss)} * (1.0 - num_);
        } else { tint = mix(col.rgb, LIT, 0.92 * smoothstep(0.0, 0.75, litUp) * ${pressed ? '0.8' : '1.0'}); glow = LIT * 0.12 * litUp; gloss = ${f(body.gloss)}; first = ink1.rgb * INKS * 0.5; }
    } else if (kind < 1.5) {
        tint = mix(col.rgb * ${f(enamel(paint))}, vec3(0.16, 0.17, 0.19), col.a * 0.8);
        glow = LIT * 0.1 * litUp + tint * (0.2 * shine + 0.08 * ROOM); tint = mix(tint, LIT, 0.55 * litUp);
        mat = 1; gives1 = 0.25 * ROOM.g + 0.4 * INK_GLOW; gloss = ${f(paint.gloss)} * clear;
    } else if (kind < 2.5) {
        // The machine: dark, with a thin line of light that breathes.
        vec4 b = P(i, 1), pose = P(i, 10);
        float warm = P(i, 8).w, pit = P(i, 7).w;
        mat = 2; tint = mix(col.rgb, LIT, 0.045 * litUp); second = P(i, 9).rgb; gives2 = gives3 = 0.16 * ROOM.g + INK_GLOW * 0.7; glow = LIT * 0.03 * litUp;
        if (n0.z > 0.7 && q.z > b.z - 0.03) {
            float rim = -sdRoundBox(vec2(q.x, (q.y - 0.5 * b.y) * pose.y), vec2(b.x, 0.5 * b.y * pose.y), P(i, 2).x) - 0.13, hum = 0.8 + 0.2 * sin(time * 2.1);
            glow += mix(LINE, LIT, litUp) * (1.0 + litUp) * hum * GLOW * (1.1 * exp(-rim * rim * 3200.0) + (0.04 + ${shade ? '0.04' : '0.05'} * warm) * exp(-rim * rim * 12.0));
        }
        // A layer that works has its line also on its front.
        if (n0.y < -0.6 && warm + litUp > 0.01) { float e = min(b.z - q.z, q.z) - 0.06; glow += mix(LINE, LIT, litUp) * GLOW * max(warm, litUp) * (0.9 + litUp) * exp(-e * e * 2600.0); }
        if (pit > 0.003 && q.z < b.z - pit + 0.03) tint *= 0.45;
        gloss = ${f(model.gloss)} * clear;
    } else if (kind < 3.5) {
        // Cards, and the disc of a step.
        bool dark_ = max(col.r, max(col.g, col.b)) < 0.12;
        mat = 0; tint = mix(col.rgb * 0.97, LIT, 0.5 * litUp);
        if (!dark_) glow = BODY * ${f(pale ? 0.05 : 0)};
        gives1 = ${pale ? 'dark_ ? 0.3 * ROOM.g : 0.0' : 'INK_GLOW * 0.8'};
        gloss = dark_ ? 0.5 * (1.0 - word_) : ${f(body.gloss * 0.3)};
    } else if (kind < 4.5) {
        // A socket: a dark place with a soft floor.
        mat = 5; tint = mix(col.rgb * (q.z < P(i, 1).z - 0.5 * P(i, 7).w ? 0.8 : 1.0), LIT, 0.5 * litUp); first = ink1.rgb * INKED; gives1 = INK_GLOW * 0.5; gloss = 0.3;
        ink.a = num_ = 0.0;
    } else if (kind < 5.5) {
        if (q.x / P(i, 2).w < P(i, 7).z) { mat = 1; tint = mix(PAINT, vec3(luma(PAINT)), 0.35 * (1.0 - ink1.a)); glow = PAINT * 0.06 * ROOM; gloss = ${f(paint.gloss)}; }
        else { mat = 0; tint = mix(col.rgb, LIT, 0.72 * litUp); gloss = ${f(body.gloss * 0.7)}; }
        // On a row that is lit, ink is darker.
        second = P(i, 9).rgb * INKS * (0.8 - 0.45 * litUp); third = ink.rgb * INKS * (0.8 - 0.45 * litUp); gives1 = 0.25 * ROOM.g + 0.4 * INK_GLOW; gloss *= clear;
    } else if (kind < 6.5) {
        // A slot of the machine: dark glass, with light at its rim.
        vec4 b = P(i, 1);
        float rim = -sdRoundBox(vec2(q.x, (q.y - 0.5 * b.y) * S), vec2(b.x, 0.5 * b.y * S), P(i, 2).x);
        mat = 5; rough = 0.1; tint = vec3(0.004, 0.005, 0.008); hit.n = vec3(0.0, 0.0, 1.0);
        glow = LINE * GLOW * (0.6 * exp(-rim * 22.0) + 0.09 * exp(-rim * 5.0)) * (0.85 + 0.15 * sin(time * 2.2)) * smoothstep(0.02, 0.5, q.y / b.y);
        gloss = 0.4; ink.a = word_ = num_ = 0.0;
    } else if (kind < 7.5) {
        // A bar of a share.
        mat = 3; tint = mix(col.rgb * ${f(enamel(share))}, LIT, 0.6 * litUp);
        glow = LIT * 0.14 * litUp + col.rgb * (0.16 * shine + 0.06 * ROOM) + tint * LIFT * 1.6;
        gloss = ${f(share.gloss)} * (1.0 - ink.a); num_ = 0.0;
    } else if (kind < 9.5) { mat = 4; tint = mix(col.rgb * 0.96, LIT, 0.5 * litUp); first = ink1.rgb * INKS; third = ink.rgb * INKS; gloss = 0.0; num_ = 0.0; }
    else if (kind < 11.5 || kind > 13.5) { mat = 5; rough = ${pale ? '0.55' : '1.0'}; tint = col.rgb * INKED; glow = col.rgb * INK_GLOW * ${shade ? '2.2' : '1.4'}; gloss = ${pale ? '0.18' : '0.06'}; }
    else {
        vec4 b = P(i, 1), n = P(i, 4);
        vec2 cell = clamp(floor(vec2(q.x / b.x, -q.y / b.y)), vec2(0.0), n.zw - 1.0);
        if (kind > 12.5) {
            // A cell of a vector: enamel that gives more light the larger its number is.
            float v = tones(int(n.x + cell.y * n.z + cell.x + 0.5)), size_ = pow(min(abs(v), 1.0), 1.7);
            tint = mix(ZERO, v > 0.0 ? PLUS : MINUS, size_) * mix(1.0, 0.24, col.a);
            glow = tint * size_ * mix(0.08, ${shade ? '0.24' : '0.40'}, clamp(INK_GLOW * 3.0, 0.0, 1.0));
            tint *= ${f(shade ? dark * 0.44 : dark * 0.94)}; mat = 5; rough = 0.22; gives3 = 0.25 * ROOM.g + INK_GLOW * ${shade ? '1.4' : '0.7'}; gloss = 0.5 * (1.0 - ink.a);
        } else {
            float tn = tones(int(n.x + (cell.y * n.z + cell.x) * 2.0 + 0.5));
            tint = ${TONES.slice(1, -1).map((name, j) => `tn < ${f(j + 1.5)} ? ${v3(linearColor(toneColor(look, place, TONES.indexOf(name))), name === 'off' || name === 'body' ? 0.95 : enamel(paint))}`).join(' : ')} : ${v3(linearColor(toneColor(look, place, TONES.length - 1)), dark)};
            mat = 0; gloss = ${f(body.gloss)} * (tn < 1.5 ? 0.3 : 0.8); ink.a = 0.0;
        }
    }
    // Each body is from another place of its material.
    if (kind < 29.5) q += P(i, 7).x + P(i, 7).y > 0.5 ? vec3(P(i, 0).x, 0.0, 0.0) : vec3(float(i % 7) * 3.1, float(i % 5) * 2.7, float(i % 3) * 1.9);
    s = made(mat, rough, q, tint, wide, hit.n);
    s.glow += glow;
    s = inked(inked(inked(s, first, word_), second, num_), third, ink.a);
    s.glow += first * word_ * gives1 + second * num_ * gives2 + third * ink.a * gives3;
    return s;
}
vec3 light(Ray ray) {
    SHUT = time - info(7);
    ray.origin.x -= info(0);
    vec3 sum = vec3(0.0), carry = vec3(1.0);
    for (int bounce = 0; bounce < ${mirror > 0 ? "(time > -1e6 ? 2 : 1)" : 1}; bounce++) {
        float t, id, gloss = 0.0, mirror_ = 0.0;
        ${around ? `AROUND = bounce == 0 || MIRROR > 0.2;
        ` : ''}bool found = meet(ray, 160.0, t, id);
        ${around ? 'AROUND = found && boxed(ray.origin + ray.direction * t, 1.0);' : ''}
        vec3 c, come = vec3(1.0);
        Hit hit = Hit(found, t, ray.origin + ray.direction * t, vec3(0.0, 0.0, 1.0), id);
        Surface s;
        ${parts ? `Hit other = meetAll(ray, found ? t : 160.0);
        if (other.found) { t = other.t; hit = other; s = vzSkin(hit, ray); gloss = mix(0.9, 0.15, s.rough); come = comes(hit, 0.3); id = -3.0; found = true; }
        else ` : ''}if (found) { come = comesTo(hit, id, footprint(t) * 0.6); s = skinAt(hit, id, footprint(t) * 0.6, gloss); }
        if (found) {
            c = lit_(s, hit, ray, gloss, come);
            if (id > -1.5 && id < -0.5 && hit.n.z > 0.9) { float m = 1.0 - clamp(dot(hit.n, -ray.direction), 0.0, 1.0), m2 = m * m; mirror_ = (MIRROR + (1.0 - MIRROR) * m2 * m2 * m * 0.5) * (1.0 - 0.6 * s.rough); }
        } else { t = 160.0; c = placeSky(toWorld(ray.origin), ray.direction, bounce == 0 ? 0.0 : 0.08); }
        ${air ? 'vec4 a = placeAir(toWorld(ray.origin), ray.direction, t); c = c * a.a + a.rgb; mirror_ *= a.a;' : ''}
        ${cards ? 'if (bounce == 0) { vec4 k = placeCards(toWorld(ray.origin), ray.direction, t); c = mix(c, k.rgb, k.a); mirror_ *= 1.0 - k.a; }' : ''}
        if (bounce == 0) {
            if (info(15) > 0.5) c = throughGlass(ray, t, c);
            if (info(14) > 0.5) c = beamsSeen(ray.origin + ray.direction * t, c);
        }
        // In the mirror of the ground a light is not brighter than white, so that it does not boil.
        else c = min(c, vec3(4.0));
        sum += carry * c;
        if (mirror_ < 0.006) break;
        carry *= mirror_;
        ray = Ray(hit.p + vec3(0.0, 0.0, 0.004), normalize(reflect(ray.direction, hit.n) + s.rough * 0.10 * (vec3(random(18), random(19), random(20)) - 0.5)));
        if (ray.direction.z < 0.01) break;
    }
    return sum;
}`
}
