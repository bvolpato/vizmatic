/** Glass: plates, blocks and rings with a color that deepens, a rim that gathers the light, a light that fills them, and one that runs in them. */
import { cellColor, definePart, linearColor, numbers, type PartPlace, type ShaderPart, type ShaderWords } from '../stage'
import { colorOf, known, oneOf, placesOf, within, type Moving, type Vec3 } from './options'
import { sheetOf } from './words'

export interface GlassPiece extends PartPlace {
    /** A block: how wide, deep and high it is. A ring: how wide it is, how thick its wall is, and how high it is. Defaults to that of the part. */
    size?: Vec3
    /** The color of the glass. Defaults to that of the part. */
    color?: string
    /** How much light is in it. 0 is glass that only takes light, and 1 is a lamp. Defaults to 0. */
    lit?: number
    /** How high the light stands in it, from 0 to 1. Defaults to 1. */
    fill?: number
    /** Where a light runs in it: from 0 to 1 along a block, or around a ring. Defaults to none. */
    run?: number | null
    /** What is in it, one beside the other: colors, or numbers from -1 to 1 as cellColor shows them. Up to 16. */
    cells?: readonly (string | number)[]
    /** How much of it is there, from 0 to 1. Defaults to 1. */
    show?: number
    /** A word in a block: one of `words`. */
    word?: string
    /** Set to true for a word with no glass around it. */
    bare?: boolean
}
export type GlassPieces = Vec3 | GlassPiece | readonly (Vec3 | GlassPiece)[]
export interface GlassOptions {
    /** Defaults to 'block'. A plate is a block that is thin. */
    shape?: 'block' | 'ring'
    /** The pieces: a point, a piece, or up to 64 of them. The point is the middle. A function gets the time. */
    at?: GlassPieces | ((time: number) => GlassPieces)
    /** The size of a piece that has none. Defaults to [0.5, 0.12, 0.3], and to [1, 0.12, 0.2] for a ring. */
    size?: Vec3
    /** The color of a piece that has none. Defaults to a pale green blue. */
    color?: string
    /** All words of the pieces. */
    words?: readonly string[]
    /** How much the glass lights what is near, as a factor. Defaults to 1. */
    glow?: number
    /** How much of its color the sun throws through it, as a factor. Defaults to 1. */
    caustics?: number
    /** What hangs in it: bubbles and dust, as a factor. Defaults to 0.5. */
    dust?: number
    /** How dense the color is, as a factor. Defaults to 1. */
    density?: number
    /** What messages and films call it. Two in one picture need two names. Defaults to 'glass'. */
    name?: string
}

const KEYS: readonly (keyof GlassOptions)[] = ['shape', 'at', 'size', 'color', 'words', 'glow', 'caustics', 'dust', 'density', 'name']
export const PIECE_KEYS: readonly (keyof GlassPiece)[] = ['at', 'turn', 'lean', 'roll', 'scale', 'size', 'color', 'lit', 'fill', 'run', 'cells', 'show', 'word', 'bare']
/** The pieces of one part, what is in one, and the texels of one. */
const MOST = 64, CELLS = 16, ROWS = 8
/** The most that one can break into. The whole of what breaks has the row after them. */
export const SHARDS = 160
type Shape = 'block' | 'ring'
const said = (value: unknown): string => (typeof value === 'function' ? 'a function' : JSON.stringify(value)?.slice(0, 70) ?? String(value))
export type Quat = readonly [number, number, number, number]
export const times = (a: Quat, b: Quat): Quat => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]]
/** The turn of a place, as the engine has it. */
export const turnOf = ({ turn = 0, lean = 0, roll = 0 }: Pick<PartPlace, 'turn' | 'lean' | 'roll'>): Quat => times(times([0, 0, Math.sin(turn / 2), Math.cos(turn / 2)], [Math.sin(-lean / 2), 0, 0, Math.cos(lean / 2)]), [0, Math.sin(roll / 2), 0, Math.cos(roll / 2)])

/** Where a ray goes through a piece, in the space of that piece. `form` is the shape. */
const form = (shape: Shape): string => (shape === 'block' ? `
        void cut(vec3 o, vec3 d, vec3 h, float far, int i) {
            vec3 inv = 1.0 / mix(d, vec3(1e-6), step(abs(d), vec3(1e-6))), a = (-h - o) * inv, b = (h - o) * inv, lo = min(a, b), hi = max(a, b);
            put(max(max(lo.x, lo.y), lo.z), min(min(hi.x, hi.y), hi.z), far, i);
        }
        // How far a place on the skin is from the next edge of its face, the normal, and the way to that edge.
        float face(vec3 p, vec3 h, out vec3 n, out vec3 to) {
            vec3 g = h - abs(p), s = sign(p);
            n = g.x < min(g.y, g.z) ? vec3(s.x, 0.0, 0.0) : g.y < g.z ? vec3(0.0, s.y, 0.0) : vec3(0.0, 0.0, s.z);
            g += abs(n) * 1e3;
            to = g.x < min(g.y, g.z) ? vec3(s.x, 0.0, 0.0) : g.y < g.z ? vec3(0.0, s.y, 0.0) : vec3(0.0, 0.0, s.z);
            return min(g.x, min(g.y, g.z));
        }
        // The part of a way that is deeper in it than w.
        void core(vec3 o, vec3 d, vec3 h, float w, inout float a, inout float b) {
            vec3 inv = 1.0 / mix(d, vec3(1e-6), step(abs(d), vec3(1e-6))), q = max(h - w, h * 0.3), lo = min((-q - o) * inv, (q - o) * inv), hi = max((-q - o) * inv, (q - o) * inv);
            a = max(a, max(max(lo.x, lo.y), lo.z));
            b = min(b, min(min(hi.x, hi.y), hi.z));
        }
        float along(vec3 p, vec3 h) { return p.x / h.x * 0.5 + 0.5; }
        float outOf(vec3 p, vec3 h) { return length(max(abs(p) - h, 0.0)); }
        float skinOf(vec3 p, vec3 h) { vec3 g = h - abs(p); return min(g.x, min(g.y, g.z)); }
` : `
        void cut(vec3 o, vec3 d, vec3 h, float far, int i) {
            float a = max(dot(d.xy, d.xy), 1e-9), b = dot(o.xy, d.xy), c = dot(o.xy, o.xy), w = b * b - a * (c - h.x * h.x), dz = abs(d.z) < 1e-6 ? 1e-6 : d.z, z0 = (-h.z - o.z) / dz, z1 = (h.z - o.z) / dz;
            if (w <= 0.0) return;
            w = sqrt(w);
            float s = max(min(z0, z1), (-b - w) / a), e = min(max(z0, z1), (-b + w) / a), in_ = b * b - a * (c - h.y * h.y);
            if (in_ <= 0.0) { put(s, e, far, i); return; }
            in_ = sqrt(in_);
            put(s, min(e, (-b - in_) / a), far, i);
            put(max(s, (-b + in_) / a), e, far, i);
        }
        float face(vec3 p, vec3 h, out vec3 n, out vec3 to) {
            float r = length(p.xy), up = h.z - abs(p.z);
            vec3 away_ = vec3(p.xy / max(r, 1e-6), 0.0);
            bool outer = r > 0.5 * (h.x + h.y);
            float wall = outer ? h.x - r : r - h.y;
            if (up < wall) { n = vec3(0.0, 0.0, sign(p.z)); to = away_ * (outer ? 1.0 : -1.0); return wall; }
            n = away_ * (outer ? 1.0 : -1.0);
            to = vec3(0.0, 0.0, sign(p.z));
            return up;
        }
        void core(vec3 o, vec3 d, vec3 h, float w, inout float a, inout float b) {
            w = min(w, 0.35 * min(h.x - h.y, 2.0 * h.z));
            float A = max(dot(d.xy, d.xy), 1e-9), B = dot(o.xy, d.xy), c = dot(o.xy, o.xy), k = B * B - A * (c - (h.x - w) * (h.x - w)), dz = abs(d.z) < 1e-6 ? 1e-6 : d.z, z0 = (w - h.z - o.z) / dz, z1 = (h.z - w - o.z) / dz;
            if (k <= 0.0) { b = a - 1.0; return; }
            k = sqrt(k);
            a = max(a, max(min(z0, z1), (-B - k) / A));
            b = min(b, min(max(z0, z1), (-B + k) / A));
            k = B * B - A * (c - (h.y + w) * (h.y + w));
            if (k <= 0.0) return;
            k = sqrt(k);
            if (a < (-B - k) / A) b = min(b, (-B - k) / A);
            else a = max(a, (-B + k) / A);
        }
        float along(vec3 p, vec3 h) { return atan(p.x, -p.y) / 6.2831853 + 0.5; }
        float outOf(vec3 p, vec3 h) { float r = length(p.xy); return length(max(vec2(max(r - h.x, h.y - r), abs(p.z) - h.z), 0.0)); }
        float skinOf(vec3 p, vec3 h) { float r = length(p.xy); return min(min(h.x - r, r - h.y), h.z - abs(p.z)); }`)

/** What glass has that breaks: planes, inside of which a piece is, where it is and how large, and its point. The whole has no planes, and its cracks are where two points are equally near. */
const CUTS = `
        const int CUTS_ = 16, WHOLE = ${SHARDS};
        float shown(int i) { return i == WHOLE ? at_(0, 7).z : at_(i, 0).w; }
        void clip(vec3 o, vec3 d, int i) {
            lo_ = -1e9;
            hi_ = 1e9;
            for (int k = 0; k < CUTS_; k++) {
                vec4 c = texelFetch(cuts, ivec2(k, i), 0);
                if (dot(c.xyz, c.xyz) < 0.5) break;
                float s = dot(c.xyz, d), g = c.w - dot(c.xyz, o);
                if (abs(s) < 1e-7) { if (g < 0.0) hi_ = -1e9; }
                else if (s > 0.0) hi_ = min(hi_, g / s);
                else lo_ = max(lo_, g / s);
            }
        }
        // A place can be on a side of the whole, or on a cut.
        float face_(int i, vec3 p, vec3 h, out vec3 n, out vec3 to) {
            float e = face(p, h, n, to), in_ = skinOf(p, h), a = 1e3, b = 1e3;
            if (i == WHOLE) return e;
            vec3 na = vec3(0.0), nb = na;
            for (int k = 0; k < CUTS_; k++) {
                vec4 c = texelFetch(cuts, ivec2(k, i), 0);
                float g = c.w - dot(c.xyz, p);
                if (dot(c.xyz, c.xyz) < 0.5) break;
                if (g < a) { b = a; nb = na; a = g; na = c.xyz; }
                else if (g < b) { b = g; nb = c.xyz; }
            }
            if (a < in_) { to = b < in_ ? nb : n; n = na; return min(b, in_); }
            if (a < e) { to = na; return a; }
            return e;
        }
        // A crack of the whole. They run from the blow.
        float crack_(vec3 p, float px) {
            vec4 blow = texelFetch(cuts, ivec2(CUTS_ + 1, WHOLE), 0);
            float large = texelFetch(cuts, ivec2(CUTS_, WHOLE), 0).w, far = length(p - blow.xyz), a = 1e9, b = 1e9, grown = at_(0, 7).y;
            if (far > grown * large) return 0.0;
            vec3 pa = vec3(0.0), pb = pa;
            for (int k = 0; k < int(blow.w + 0.5); k++) {
                vec3 s = texelFetch(cuts, ivec2(CUTS_ + 1, k), 0).xyz;
                float d = dot(p - s, p - s);
                if (d < a) { b = a; pb = pa; a = d; pa = s; }
                else if (d < b) { b = d; pb = s; }
            }
            // In the end they widen to the gaps between the pieces.
            float wide = 0.0022 * large * (1.0 + 2.5 * at_(0, 7).w);
            return smoothstep(wide + px, 0.0, dot(p - 0.5 * (pa + pb), normalize(pa - pb))) * min(1.0, 1.5 * wide / px) * smoothstep(0.0, 0.1, grown - far / large);
        }`

/** The GLSL of glass. Each piece has six texels of the texture `piece`, and up to 16 lights of `core_`. */
const body = (shape: Shape, words: boolean, moved: boolean, broken: boolean): string => `
        vec4 at_(int i, int k) { return texelFetch(piece, ivec2(k, i), 0); }
        // How many there are, and the box around all of them, beside the pieces that they are of.
        int many() { return int(at_(0, 7).x + 0.5); }
        vec3 into(vec3 v, vec4 q) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) - q.w * v); }
        vec3 outto(vec3 v, vec4 q) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
        // The ways of a ray through glass, from near to far.
        const int N = 16;
        float from_[N], to_[N];
        int of_[N], ways = 0;
${broken ? '        // What its cuts leave of a way.\n        float lo_ = -1e9, hi_ = 1e9;\n' : ''}        void put(float a, float b, float far, int i) {
            a = max(a, ${broken ? 'max(lo_, 0.0)' : '0.0'});
            b = min(b, ${broken ? 'min(hi_, far)' : 'far'});
            // With more than it has room for, the far ones are the ones that are not drawn.
            if (b - a < 1e-5 || ways >= N && a >= from_[N - 1]) return;
            int k = min(ways, N - 1);
            ways = min(ways + 1, N);
            for (; k > 0 && from_[k - 1] > a; k--) { from_[k] = from_[k - 1]; to_[k] = to_[k - 1]; of_[k] = of_[k - 1]; }
            from_[k] = a;
            to_[k] = b;
            of_[k] = i;
        }
${form(shape)}${broken ? CUTS : `
        float face_(int i, vec3 p, vec3 h, out vec3 n, out vec3 to) { return face(p, h, n, to); }`}
${words ? `        // A word in the middle of it: white, with a soft dark behind it, so that it is read on each color.
        float dull = 1.0;
        vec3 word_(int i, vec3 o, vec3 d, float ta, float tb, float px, vec3 c, inout vec3 pass) {
            float s = -o.y / (abs(d.y) < 1e-5 ? 1e-5 : d.y);
            if (s < ta || s > tb) return c;
            int k = int(at_(i, 3).w + 0.5);
            vec3 h = at_(i, 2).xyz, l = o + d * s;
            float cap = min(0.9 * h.z, 1.5 * h.x / max(sheetSize(k).x, 1e-3)), g = sheet(k, vec2(l.x, l.z) / cap) * cap, ink = smoothstep(px, -px, g), dim = smoothstep(0.42 * cap, 0.04 * cap, g);
            dim *= smoothstep(1.0, 0.8, max(abs(l.x) / h.x, abs(l.z) / h.z));
            c = mix(c * mix(1.0, min(1.0, 0.025 / max(luma(c), 1e-3)), dim), vec3(1.5, 1.48, 1.42), ink);
            pass *= mix(1.0, 0.03, dim) * (1.0 - ink);
            dull = 1.0 - 0.9 * dim;
            return c;
        }
` : ''}        // What a way gives, and what it leaves of the light behind it.
        vec3 shade_(int i, Ray r, float ta, float tb, float far, out vec3 pass) {
            vec4 A = at_(i, 0), q = at_(i, 1), H = at_(i, 2), V = at_(i, 3), T = at_(i, 4), G = at_(i, 5);
            vec3 o = into(r.origin - A.xyz, q), d = into(r.direction, q), h = H.xyz, n, n2, to, to2, hue = G.rgb, tint = T.rgb, p = o + d * ta, x = o + d * tb;
            float w = H.w, bw = 0.20 * ${broken ? 'min(w, i == WHOLE ? w : 0.7 * texelFetch(cuts, ivec2(CUTS_, i), 0).w)' : 'w'}, px = 0.8 * footprint(ta), L = tb - ta, e = face_(i, p, h, n, to), e2 = face_(i, x, h, n2, to2);
            bool in_ = ta <= 0.0, whole_ = tb < far - 1e-4;
            // Two lines at each edge: the sharp one, and the light that gathers in the bevel. Those of the far side are seen through it.
            float bev = in_ ? 0.0 : smoothstep(bw + px, 0.0, e), line_ = in_ ? 0.0 : smoothstep(0.16 * bw + px, 0.0, e) * min(1.0, 0.3 * bw / px), bev2 = whole_ ? smoothstep(bw + px, 0.0, e2) : 0.0, line2 = whole_ ? smoothstep(0.16 * bw + px, 0.0, e2) * min(1.0, 0.3 * bw / px) : 0.0;
            vec3 nb = normalize(n + to * bev * 0.8), N_ = outto(nb, q), P_ = r.origin + r.direction * ta, way = worldSunWay(P_), sky = worldFill(P_, vec3(0.0, 0.0, 1.0)), m = reflect(r.direction, N_);
            float c_ = in_ ? 1.0 : max(dot(-r.direction, N_), 0.0), fr = in_ ? 0.0 : 0.04 + 0.96 * pow(1.0 - c_, 5.0), deep = 1.0 - exp(-1.1 * L / w), room = luma(sky);
            // A way that goes out of another side than the far one was thrown back in the glass, and is as long as the glass.
            float edge_ = in_ || !whole_ ? 0.0 : smoothstep(0.5, 1.2, length(n + n2));
${words ? '            if (V.y < -0.5) { pass = vec3(1.0); vec3 c = word_(i, o, d, ta, tb, px, vec3(0.0), pass); pass = mix(vec3(1.0), pass, A.w); return c * A.w; }\n' : ''}
            // The light in it: what is deeper than the rim, and under its level.
            float a = ta, b = tb, level = -h.z + 2.0 * h.z * V.y;
            core(o, d, h, 0.13 * w, a, b);
            bool full = V.y >= 0.999;
            if (!full) { float wave = 0.02 * w * sin(9.0 * p.x / w + 2.2 * ${moved ? 'time' : '0.0'}) , z_ = level + wave, s = (z_ - o.z) / (abs(d.z) < 1e-5 ? 1e-5 : d.z); if (d.z > 0.0) b = min(b, s); else a = max(a, s); }
            float long_ = max(b - a, 0.0), dens = 1.0 - exp(-2.6 * long_ / w);
            vec3 mid = o + d * 0.5 * (a + b), col = hue;
            float gap = 1.0;
            if (T.w > 0.5) {
                // Where one looks along it, a way goes through more than one of them.
                col = vec3(0.0);
                gap = 0.0;
                float wide = ${shape === 'block' ? '2.0 * h.x' : '3.14159 * (h.x + h.y)'} / T.w / w, spread = smoothstep(1.3, 3.0, long_ / w);
                for (int n_ = 0; n_ < 3; n_++) { float k = clamp(along(o + d * mix(0.5 * (a + b), mix(a, b, (float(n_) + random(31, i + n_)) / 3.0), spread), h), 0.0, 0.9999) * T.w, f = fract(k), g = smoothstep(0.06, 0.16, min(f, 1.0 - f) * wide); col += g * texelFetch(core_, ivec2(int(k), i), 0).rgb; gap += g; }
                col /= max(gap, 1e-3);
                gap /= 3.0;
            }
            float lit = V.x, rim = full ? 1.0 : mix(0.15, 1.0, smoothstep(0.3 * w, -0.3 * w, p.z - level));
            // The body is half as bright as the light at its sides.
            float sides_ = in_ ? 0.0 : 0.75 * exp(-max(e, 0.0) / (0.55 * w)) + (whole_ ? 0.3 * exp(-max(e2, 0.0) / (0.55 * w)) : 0.0);
            vec3 pale = mix(vec3(0.55, 0.92, 0.95), hue, 0.45), c = col * dens * gap * ((T.w > 0.5 ? 0.15 : 0.04) * min(room, 1.5) + lit * (T.w > 0.5 ? 0.85 : 0.40 + sides_));
            if (lit > 0.02) { float k = 1.1 / (0.5 * w + h.z), v_ = tile(mid * k + vec3(0.0, 0.0, 0.08 * ${moved ? 'time' : '0.0'})).x + 0.5 * tile(mid * 2.3 * k - vec3(0.05 * ${moved ? 'time' : '0.0'}, 0.0, 0.0)).x; c *= 0.95 + 0.35 * pow(clamp(1.0 - abs(v_) * 2.0, 0.0, 1.0), 3.0); }
            // What is left of the light behind: the color deepens where the way is long.
            pass = pow(tint, vec3(density * (L / w + 3.4 * edge_) + 0.06)) * (1.0 - fr) * (1.0 - 0.22 * edge_) * mix(1.0, 0.30, dens * gap * clamp(lit, 0.0, 1.0)) * (T.w > 0.5 ? mix(vec3(1.0), mix(tint * tint * 0.55, 0.05 + 0.62 * col, gap), dens) : vec3(1.0));
            c += pale * deep * 0.012 * room;
            // The rim.
            c += (pale * (0.10 * bev + 0.42 * line_ + 0.05 * bev2 + 0.20 * line2) * (0.18 + 0.75 * room) + mix(col, vec3(1.0), 0.25) * lit * rim * (0.55 * bev + 0.8 * line_ + 0.25 * bev2 + 0.4 * line2));
            // Where an edge catches the sun, and where it sends the light another way.
            if (line_ > 0.02) c += worldSun(P_) * 0.16 * line_;
            pass *= mix(vec3(1.0), tint * tint * 0.7, 0.6 * bev) * mix(vec3(1.0), tint * 0.8, 0.45 * bev2);
${broken ? `            if (i == WHOLE && at_(0, 7).y > 0.001) {
                float ck = in_ ? 0.0 : crack_(p, px), ck2 = whole_ ? crack_(x, px) : 0.0;
                c += mix(pale, vec3(1.0), 0.3) * (0.9 * ck + 0.45 * ck2) * (0.12 + 0.6 * room + 0.7 * lit);
                pass *= (1.0 - 0.5 * ck) * (1.0 - 0.25 * ck2);
            }
` : ''}            // The level: a skin of light, and a line where it meets the wall.
            if (!full && V.y > 0.001) {
                float s = (level - o.z) / (abs(d.z) < 1e-5 ? 1e-5 : d.z);
                if (s > ta && s < tb) { vec3 l = o + d * s; float wall = ${shape === 'block' ? 'min(h.x - abs(l.x), h.y - abs(l.y))' : 'min(h.x - length(l.xy), length(l.xy) - h.y)'}; c += mix(col, vec3(1.0), 0.35) * (0.15 + lit) * (0.35 + 0.9 * exp(-wall / (0.10 * w))); pass *= 0.75; }
                float dz = abs(p.z - level); if (!in_) c += mix(col, vec3(1.0), 0.5) * (0.12 * room + 0.9 * lit) * smoothstep(0.05 * w + px, 0.0, dz);
            }
            // A light that runs in it.
            if (V.z > -0.5) {
                vec3 g = vec3(0.0);
                for (int k = 0; k < 3; k++) {
                    float u = along(o + d * mix(ta, tb, (float(k) + 0.5) / 3.0), h), f = u - V.z;
                    ${shape === 'ring' ? 'f -= floor(f + 0.5);' : ''}
                    f *= ${shape === 'block' ? '2.0 * h.x' : '6.2832 * h.x'} / w;
                    float head = exp(-0.8 * f * f), tail = f < 0.0 ? exp(0.26 * f) : exp(-2.0 * f * f);
                    g += mix(T.w > 0.5 ? texelFetch(core_, ivec2(int(clamp(u, 0.0, 0.9999) * T.w), i), 0).rgb : hue, vec3(1.0), 0.5 * head) * (0.75 * head + 0.6 * tail);
                }
                c += g / 3.0 * (0.9 * dens + 0.5 * bev + 0.8 * line_);
            }
            // What hangs in it.
            if (dust > 0.0) for (int k = 0; k < 2; k++) {
                vec3 s = o + d * mix(ta, tb, 0.3 + 0.4 * float(k)), g = s / w * 3.1 + 7.0 * float(k) + float(${broken ? '0' : 'i'}), cell = floor(g), f = fract(g) - 0.5, j = vec3(hash(cell.xy + cell.z * 17.0), hash(cell.yz + cell.x * 31.0 + 5.0), hash(cell.zx + cell.y * 13.0 + 9.0)) - 0.5;
                f -= j * 0.7; f -= d * dot(f, d);
                float size_ = 0.02 + 0.07 * max(j.z, 0.0), ds = length(f), pf = 3.1 * px / w;
                c += mix(col, vec3(1.0), 0.6) * (0.25 * room + 0.9 * lit * (full ? 1.0 : smoothstep(0.0, -0.2 * w, s.z - level))) * dust * step(0.15, j.x) * (smoothstep(size_ + pf, size_ * 0.6, ds) * 0.5 + smoothstep(pf + 0.012, 0.0, abs(ds - size_)) * 0.4) * min(1.0, size_ / pf);
            }
${words ? '            dull = 1.0; if (V.w > -0.5) c = word_(i, o, d, ta, tb, px, c, pass);\n' : ''}            // The mirror on it.
            if (!in_) { c += worldEnv(P_, m, 0.02) * fr${words ? ' * dull' : ''}; float spec = pow(max(dot(m, way), 0.0), 260.0); if (spec > 0.01) c += worldSun(P_) * spec * 3.0; }
            float show_ = ${broken ? 'shown(i)' : 'A.w'};
            pass = mix(vec3(1.0), pass, show_);
            return c * show_;
        }
        // The light of a piece at a side of it.
        vec3 lightOf(int i, vec3 p, vec3 h) {
            float n = at_(i, 4).w;
            if (n < 0.5) return at_(i, 5).rgb;
            float u = clamp(along(p, h), 0.0, 1.0) * n - 0.5, a = floor(u);
            ${shape === 'ring' ? 'vec2 k = mod(vec2(a, a + 1.0), n);' : 'vec2 k = clamp(vec2(a, a + 1.0), 0.0, n - 1.0);'}
            vec3 c = mix(texelFetch(core_, ivec2(int(k.x), i), 0).rgb, texelFetch(core_, ivec2(int(k.y), i), 0).rgb, smoothstep(0.0, 1.0, u - a));
            return ${shape === 'ring' ? 'mix(at_(i, 5).rgb, c, smoothstep(0.2, 1.0, length(p.xy) / h.x))' : 'c'};
        }
        // What it leaves of white light that goes across it.
        vec3 T_(int i, vec3 o, vec3 h) { vec4 t = at_(i, 4); return t.w > 0.5 ? mix(t.rgb, lightOf(i, o, h), 0.7) : pow(t.rgb, vec3(1.4 * density)); }
        vec3 left_ = vec3(1.0);
        // The air around a light.
        vec3 halo(int i, Ray r, float t) {
            vec4 V = at_(i, 3);
            if (V.x < 0.01 || V.y < 0.0) return vec3(0.0);
            vec4 A = at_(i, 0), H = at_(i, 2);
            float al = dot(A.xyz - r.origin, r.direction), big = length(${shape === 'block' ? 'H.xyz' : 'H.xz'});
            if (V.x * A.w < 0.01 || al <= 0.0) return vec3(0.0);
            vec3 p = into(r.origin + r.direction * min(al, t) - A.xyz, at_(i, 1));
            return lightOf(i, p, H.xyz) * V.x * A.w * V.y * 0.15 * min(1.0, 3.0 * H.w / big) * exp(-outOf(p, H.xyz) / (0.55 * big));
        }
        vec4 through(Ray r, float t) {
            vec3 sum = vec3(0.0), air_ = vec3(0.0);
            left_ = vec3(1.0);
            ways = 0;
            vec4 low = at_(1, 7), high = at_(2, 7);
            float s0 = 0.0, s1 = t;
            if (!inBox(r, low.xyz - 3.0 * low.w, high.xyz + 3.0 * low.w, s0, s1)) return vec4(0.0, 0.0, 0.0, 1.0);
            for (int n_ = 0; n_ < many()${broken ? ' + 1' : ''}; n_++) {
                int i = ${broken ? 'n_ == many() ? WHOLE : n_' : 'n_'};
                vec4 A = at_(i, 0);
                if (${broken ? 'shown(i)' : 'A.w'} < 0.004) continue;
                vec4 H = at_(i, 2)${broken ? ', B = texelFetch(cuts, ivec2(CUTS_, i), 0)' : ''};
                float big = ${broken ? 'B.w' : `length(${shape === 'block' ? 'H.xyz' : 'H.xz'})`};
                vec3 to = A.xyz - r.origin${broken ? ' + (i == WHOLE ? vec3(0.0) : outto(B.xyz, at_(i, 1)))' : ''}, miss = to - r.direction * dot(to, r.direction);
                float al = dot(to, r.direction);
${broken ? '' : '                air_ += halo(i, r, t);\n'}                if (dot(miss, miss) > big * big || al < -big || al - big > t) continue;
                vec4 q = at_(i, 1);
                vec3 o = into(r.origin - A.xyz, q), d = into(r.direction, q);
${broken ? '                clip(o, d, i);\n' : ''}                cut(o, d, H.xyz, t, i);
            }
${broken ? '            air_ = halo(WHOLE, r, t);\n' : ''}            for (int k = 0; k < ways && max(left_.r, max(left_.g, left_.b)) > 0.006; k++) {
                vec3 pass, c = shade_(of_[k], r, from_[k], to_[k], t, pass);
                sum += left_ * c;
                left_ *= pass;
            }
            return vec4(sum + air_ * mix(0.4, 1.0, luma(left_)), luma(left_));
        }
        vec3 clear(Ray r, float t) { return left_; }
        // The light that it gives to what is near, its shadow, and the color that the sun throws through it.
        vec3 glowOn(vec3 p, vec3 n) {
            vec3 c = vec3(0.0), way = worldSunWay(p), day = worldSun(p) * max(dot(n, way), 0.0), low = worldFill(p, n);
            float crawl = -1.0, open_ = 1.0, none = 1.0, foot = 1.0, sunny = luma(day);
            vec3 rest = vec3(1.0);
            vec4 box_ = at_(1, 7), high = at_(2, 7);
            float s0 = 0.0, s1 = 1e6;
            vec3 from_box = max(max(box_.xyz - p, p - high.xyz), 0.0);
            if (dot(from_box, from_box) > 81.0 * box_.w * box_.w && !inBox(Ray(p, way), box_.xyz, high.xyz, s0, s1)) return c;
            for (int i = ${broken ? 'WHOLE' : '0'}; i < ${broken ? 'WHOLE + 1' : 'many()'}; i++) {
                vec4 A = at_(i, 0);
                if (A.w < 0.004) continue;
                vec4 V = at_(i, 3), H = at_(i, 2), q = at_(i, 1);
                if (V.y < 0.0) continue;
                float big = length(${shape === 'block' ? 'H.xyz' : 'H.xz'});
                vec3 l = p - A.xyz;
                bool close = dot(l, l) < 81.0 * big * big;
                if (!close && dot(cross(l, way), cross(l, way)) > 1.3 * big * big) continue;
                vec3 o = into(l, q);
                float far = outOf(o, H.xyz), f = far / big, lamp_ = A.w * glow * (V.x * mix(0.25, 1.0, V.y) * 1.3 + (V.z > -0.5 ? 0.35 : 0.0));
                if (lamp_ > 0.002 && f < 8.0) c += lightOf(i, o, H.xyz) * lamp_ * min(1.0, 5.0 * H.w / big) / (1.0 + 4.0 * f * f) * smoothstep(8.0, 3.0, f) * (0.45 + 0.55 * max(dot(n, -l) / max(length(l), 1e-4), 0.0));
                // Where it stands, it takes the light of the room.
                foot *= 1.0 - 0.5 * A.w * exp(-far * far / (0.25 * H.w * H.w));
                // Behind it as the sun sees it: a shadow with its color, and light that it gathers.
                if (sunny < 0.004 || dot(-l, way) < -big) continue;
                vec3 w = into(way, q), side_ = o - w * dot(o, w);
                bool behind = dot(side_, side_) < 1.3 * big * big;
                if (!behind${shape === 'ring' ? ' && dot(o.xy, o.xy) > 2.0 * H.x * H.x' : ''}) continue;
                if (crawl < 0.0) { float a = tile(p * 1.7 / big + vec3(0.0, 0.0, 0.05 * ${moved ? 'time' : '0.0'})).x, b = tile(p * 2.9 / big - vec3(0.04 * ${moved ? 'time' : '0.0'}, 0.0, 0.0)).x; crawl = 0.35 + 1.5 * pow(clamp(1.0 - abs(a + 0.6 * b) * 2.0, 0.0, 1.0), 1.5); open_ = open(p + n * 0.002, way); }
                if (behind) {
                    // The way of the light through it. The sun is not a point.
                    ways = 0;
${broken ? '                    lo_ = -1e9;\n                    hi_ = 1e9;\n' : ''}                    cut(o, normalize(w + 0.03 * (vec3(random(61, i), random(62, i), random(63, i)) - 0.5)), H.xyz, 1e6, i);
                    float L = 0.0;
                    for (int k = 0; k < ways; k++) L += to_[k] - from_[k];
                    ways = 0;
                    float cover = A.w * open_ * (1.0 - exp(-9.0 * L / H.w));
                    vec3 T = at_(i, 4).w > 0.5 ? T_(i, o, H.xyz) : pow(at_(i, 4).rgb, vec3(1.2 * density * L / H.w));
                    // More than one behind each other is the color of all of them.
                    rest *= mix(vec3(1.0), T * (1.0 + 0.7 * min(caustics, 1.0) * exp(-3.0 * L / H.w)), cover);
                    none *= 1.0 - cover;
                }
${shape === 'ring' ? `                // The inner wall throws light back, and where it is gathered there are arcs, as in a cup.
                float len = length(w.xy);
                // Where one of them can come from: a place of the wall that is up to one width away.
                float rise = 2.0 * H.y * w.z / max(len, 1e-3);
                if (caustics > 0.0 && len > 0.15 && dot(o.xy, o.xy) < 2.0 * H.x * H.x && max(o.z, o.z + rise) > -H.z && min(o.z, o.z + rise) < H.z) {
                    vec2 go = -w.xy / len;
                    float sum = 0.0, wide = 0.030 * H.y + 0.002;
                    for (int k = 0; k < 14; k++) {
                        float a = ((float(k) + random(71, k)) / 14.0 - 0.5) * 3.14159;
                        vec2 m = go * cos(a) + vec2(-go.y, go.x) * sin(a), back = go - 2.0 * dot(go, m) * m, pm = o.xy - H.y * m;
                        float al = dot(pm, back), z = o.z + al * w.z / len;
                        vec2 off = pm - back * al;
                        if (al > 0.0) sum += cos(a) * exp(-dot(off, off) / (wide * wide)) * smoothstep(H.z, 0.92 * H.z, abs(z));
                    }
                    c += day * A.w * open_ * caustics * smoothstep(1.41 * H.x, 1.05 * H.x, length(o.xy)) * sqrt(at_(i, 4).rgb) * sum * 0.7 * 3.14159 / 14.0 * H.y / (1.772 * wide) * 0.5;
                }
` : ''}            }
${broken ? `            // Each piece is a small dark on what it lies on, with its color in the sun.
            float pile = 1.0;
            for (int i = 0; i < many(); i++) {
                vec4 m = at_(i, 6);
                vec3 l = m.xyz - p;
                float far = dot(l, l) / (m.w * m.w), show_ = at_(i, 0).w;
                if (far > 40.0 || show_ < 0.004) continue;
                pile *= 1.0 - 0.35 * show_ * exp(-0.9 * far);
                float along_ = dot(l, way);
                if (along_ < -m.w || luma(day) < 0.004) continue;
                vec3 off = l - way * along_;
                if (open_ > 0.999) open_ = open(p + n * 0.002, way) * 0.999;
                float cover = 0.8 * show_ * open_ * smoothstep(1.0, 0.35, length(off) / m.w);
                rest *= mix(vec3(1.0), T_(i, vec3(0.0), at_(i, 2).xyz), cover);
                none *= 1.0 - cover;
            }
` : ''}            if (none < 1.0) c += day * (rest * mix(1.0, mix(0.85, 0.6 + 0.7 * crawl, min(caustics, 1.0)) * max(caustics, 1.0), 1.0 - none) - 1.0) * 0.94;
            return c - low * ${broken ? '(1.0 - max(pile, 0.15) * (0.4 + 0.6 * foot))' : '0.6 * (1.0 - foot)'};
        }`

/** What the parts of glass have in common, checked. */
export function glassOf(who: string, options: Omit<GlassOptions, 'at'>, most: number) {
    const shape = oneOf(who, 'shape', options.shape ?? 'block', ['block', 'ring']), ring = shape === 'ring', size = sizeOf(who, 'size', options.size ?? (ring ? [1, 0.12, 0.2] : [0.5, 0.12, 0.3]), ring), color = colorOf(who, 'color', options.color ?? '#bfeee8')
    const words = options.words ?? [], amount = (key: 'glow' | 'caustics' | 'dust' | 'density', or: number): number => within(who, key, options[key] ?? or, 0, 20)
    if (ring && words.length > 0) throw new Error(`${who}: a ring has no words. Give words to blocks`)
    const { numbers: named, sheet } = sheetOf(who, words, { weight: 700 }), piece = new Float32Array(most * ROWS * 4), cores = new Float32Array(most * CELLS * 4)
    /** Write one piece, and give half of its sizes. `middle` is where a piece of it is, and how large. */
    const write = (one: GlassPiece, i: number, at: Vec3 = one.at as Vec3, turn: Quat = turnOf(one), middle: readonly number[] = [0, 0, 0, 0]): Vec3 => {
        const own = most > SHARDS ? 'the piece' : `piece ${i}`, of = `of ${own}`, num = (key: 'lit' | 'fill' | 'show' | 'run', or: number, low: number, high: number): number => within(who, `${key} ${of}`, one[key] ?? or, low, high)
        const [x, y, z] = one.size ? sizeOf(who, `size ${of}`, one.size, ring) : size, k = one.scale ?? 1, half: Vec3 = ring ? [k * x / 2, k * (x / 2 - y), k * z / 2] : [k * x / 2, k * y / 2, k * z / 2], thin = ring ? k * Math.min(y, z) : 2 * Math.min(...half)
        const light = linearColor(one.color === undefined ? color : colorOf(who, `color ${of}`, one.color)), top = Math.max(...light.slice(0, 3), 1e-4), hue = [0, 1, 2].map((c) => light[c]! / top), cells = one.cells ?? [], mean = [0, 0, 0]
        if (!Array.isArray(cells) || cells.length > CELLS) throw new Error(`${who}: cells ${of} is ${said(cells)}. Give up to ${CELLS} colors or numbers`)
        if (one.bare && (ring || !one.word)) throw new Error(`${who}: ${own} is bare, and it has no word. Give a block with a word`)
        if (one.word !== undefined && one.word !== '' && !named.has(one.word)) throw new Error(`${who}: word ${of} is ${said(one.word)}, and words has ${[...named.keys()].map((word) => JSON.stringify(word)).join(', ') || 'none'}. Give all words of the part: words: [${said(one.word)}]`)
        cells.forEach((cell: unknown, n) => {
            if (typeof cell === 'number' && !Number.isFinite(cell)) throw new Error(`${who}: cell ${n} ${of} is ${cell}. Give a number from -1 to 1, or a color`)
            const c = typeof cell === 'number' ? linearColor(cellColor(Math.max(-1, Math.min(1, cell)))).map((v) => v * (0.06 + 0.94 * Math.min(1, Math.abs(cell)))) : linearColor(colorOf(who, `cell ${n} ${of}`, cell))
            cores.set([c[0]!, c[1]!, c[2]!, 1], (i * CELLS + n) * 4)
            mean.forEach((_, m) => { mean[m]! += c[m]! / cells.length })
        })
        piece.set([...at, k > 0 ? num('show', 1, 0, 1) : 0, ...turn, ...half, thin, num('lit', 0, 0, 20), one.bare ? -1 : num('fill', 1, 0, 1), one.run === undefined || one.run === null ? -1 : num('run', 0, -0.4, 1.4), one.word ? named.get(one.word)! : -1, ...hue.map((v) => (0.02 + 0.96 * v ** 0.55) * (0.3 + 0.7 * Math.min(1, 2 * top))), cells.length, ...(cells.length > 0 ? mean : hue), half[2], ...middle], i * ROWS * 4)
        return half
    }
    return {
        write, ring,
        radiusOf: (half: Vec3): number => Math.hypot(half[0], ring ? half[2] : half[1], half[2]),
        /** The last texels of the first rows: how many there are, with what a break has besides, and the box around all of them. */
        tables: (count: number, low: readonly number[], high: readonly number[], big: number, [crack, whole, gaps] = [0, 0, 0]) => { piece.set([count, crack, whole, gaps], (ROWS - 1) * 4); piece.set([...low, big], (2 * ROWS - 1) * 4); piece.set([...high, 0], (3 * ROWS - 1) * 4); return ({ piece: numbers(piece.slice(), { size: [ROWS, most], channels: 4, smooth: false }), core_: numbers(cores.slice(), { size: [CELLS, most], channels: 4, smooth: false }) }) },
        uniforms: { glow: amount('glow', 1), caustics: amount('caustics', 1), dust: amount('dust', 0.5), density: amount('density', 1) }, textures: (sheet ? { sheet } : {}) as Record<string, ShaderWords>,
        glsl: (moved: boolean, broken = false): string => body(shape, sheet !== null, moved, broken),
    }
}

/**
 * Glass with light in it: `glass({ at: { at: [0, 0, 0.4], size: [1.2, 0.2, 0.5], color: '#ff9a3c', lit: 1, fill: 0.7 } })`. Its color deepens where one looks along it, its rim gathers the
 * light, and it throws its color on what is near. It shows best before something dark, with a wall or a floor near it.
 */
export function glass(options: GlassOptions = {}): ShaderPart {
    known('glass', options, KEYS)
    const { write, radiusOf, tables, uniforms, textures, glsl } = glassOf('glass', options, MOST), given = options.at ?? ([0, 0, 0.5] as Vec3), moved = typeof given === 'function'
    let last: { time: number; made: ReturnType<typeof tables> } | null = null
    const at = (time: number) => {
        if (last && (!moved || last.time === time)) return last
        const list = placesOf<GlassPiece>('glass', moved ? given(time) : given, PIECE_KEYS, time)
        if (list.length > MOST) throw new Error(`glass: there are ${list.length} pieces at ${time.toFixed(2)} s, and one part has room for ${MOST}. Give a second part for the other ones`)
        const low = [1e6, 1e6, 1e6], high = [-1e6, -1e6, -1e6]
        let big = 0
        list.forEach((one, i) => { const radius = radiusOf(write(one, i)); if (one.scale !== 0) { big = Math.max(big, radius); one.at.forEach((v, k) => { low[k] = Math.min(low[k]!, v - radius); high[k] = Math.max(high[k]!, v + radius) }) } })
        return last = { time, made: tables(list.length, low, high, big) }
    }
    const table = <T>(make: (time: number) => T): Moving<T> => (moved ? make : make(0))
    return definePart({
        name: options.name ?? 'glass', kind: 'air', uniforms,
        textures: { ...textures, piece: table((time) => at(time).made.piece), core_: table((time) => at(time).made.core_) },
        // What does not move is drawn one time, so its light is at rest too.
        glsl: glsl(moved),
    })
}

function sizeOf(who: string, key: string, value: unknown, ring: boolean): Vec3 {
    if (!Array.isArray(value) || value.length !== 3 || !value.every((v) => typeof v === 'number' && v > 0 && Number.isFinite(v))) throw new Error(`${who}: ${key} is ${said(value)}. Give three numbers over 0: ${ring ? 'how wide the ring is, how thick its wall is, and how high it is' : 'how wide, deep and high it is'}`)
    if (ring && !(value[1] < value[0] / 2)) throw new Error(`${who}: ${key} is ${said(value)}. The wall of a ring is thinner than half of its width`)
    return value as unknown as Vec3
}
