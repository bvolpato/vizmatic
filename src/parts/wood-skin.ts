/** Wood: oak, birch, boards that are grey with age, and boards with paint that peels. */
import { definePart, type ShaderPart } from '../stage'
import { colorOf, glsl, groundOf, oneOf, SKIN_KEYS, within, type Axis, type SkinOptions } from './skin'

export interface WoodSkinOptions extends SkinOptions {
    /** The wood. 'weathered' is bare boards that are grey with age, and 'painted' is such boards with paint that peels. Defaults to 'oak'. */
    kind?: 'oak' | 'birch' | 'weathered' | 'painted'
    /** The color of the wood, and that of the paint for 'painted'. Defaults to that of the kind. */
    color?: string
    /** How old it is, from 0, which is new, to 1. For 'painted' it is how much paint came off. Defaults to 0.3 for oak and birch, and to 0.5 for the boards. */
    age?: number
    /** The way of the grain. Defaults to 'x'. */
    along?: Axis
    /** How wide a board is, in meters. 0 is one piece with no joints. Defaults to 0 for oak and birch, and to 0.14 for the boards. */
    plank?: number
}

const KEYS: readonly (keyof WoodSkinOptions)[] = [...SKIN_KEYS, 'kind', 'color', 'age', 'along', 'plank']
const COLORS = { oak: '#b08f68', birch: '#d9c09a', weathered: '#7b756c', painted: '#64827a' } as const

/**
 * Wood for any thing, cut from one trunk, so that its sides, its top and its ends fit: `skin: woodSkin({ kind: 'oak' })`. With `plank` it is
 * boards with joints.
 */
export function woodSkin(options: WoodSkinOptions = {}): ShaderPart {
    const ground = groundOf('woodSkin', options, KEYS), kind = oneOf('woodSkin', 'kind', options.kind ?? 'oak', ['oak', 'birch', 'weathered', 'painted']), boards = kind === 'weathered' || kind === 'painted'
    const age = within('woodSkin', 'age', options.age ?? (boards ? 0.5 : 0.3), 0, 1), plank = within('woodSkin', 'plank', options.plank ?? (boards ? 0.14 : 0), 0, 100), color = colorOf('woodSkin', 'color', options.color ?? COLORS[kind])
    return definePart({
        name: 'woodSkin', kind: 'skin', uniforms: { tint: color, ...(boards ? { bareTint: kind === 'painted' ? COLORS.weathered : color } : {}) },
        glsl: `${ground}
        const float AGE = ${glsl(age)}, PLANK = ${glsl(plank)};
        struct Board { vec2 id; float edge; vec2 side; };
        // Boards that are finer than a pixel are all the same, with no joints.
        float bySelf(float w) { return seen_(0.5 * PLANK, w); }
        // The board that a place is in: its number, how far its edge is on this side, and the way to that edge.
        Board boardAt(vec3 q, vec3 m, float w) {
            if (PLANK <= 0.0) return Board(vec2(0.0), 9.0, vec2(0.0));
            vec2 g = (q.yz - 0.137 * PLANK * m.yz) / PLANK + 0.5, f = (fract(g) - 0.5) * PLANK, e = 0.5 * PLANK - abs(f) + 9.0 * step(0.72, abs(m.yz));
            return Board(floor(g), min(e.x, e.y) + 0.4 * PLANK * (1.0 - bySelf(w)), e.x < e.y ? vec2(sign(f.x), 0.0) : vec2(0.0, sign(f.y)));
        }
        // Three random numbers of a board.
        vec3 ofBoard(vec3 k, float w) { return PLANK <= 0.0 ? hash3(k) : mix(vec3(0.5), hash3(k), bySelf(w)); }
        // How much of a thin dark line a pixel has, where half of it is this wide.
        float lineOf(float d, float a, float w) { return smoothstep(a + w, 0.25 * a, d) * min(1.0, 2.0 * a / (a + w)); }
        ${CLEAN(kind)}
        ${boards ? OLD : ''}
        ${kind === 'oak' ? OAK : kind === 'birch' ? BIRCH : kind === 'weathered' ? WEATHERED : PAINTED}`,
    })
}

/** A trunk: the rings of the years, seen from each side. */
const CLEAN = (kind: string) => `
        // A place in the trunk: x along, y how many years it is from the pith, and the way from the pith in zw.
        vec4 trunk(vec3 q, vec2 id, vec3 o) {
            vec3 h = hash3(id + o.xy);
            float a = 6.2832 * h.x;
            vec2 pith = vec2(cos(a), sin(a)) * (0.10 + 0.12 * h.y), lean = 0.10 * (h.yz - 0.5);
            vec4 bend = tile(vec3(q.x * 0.55 + o.x, h.x * 7.0 + o.y, h.y * 5.0));
            vec2 v = q.yz - pith - lean * q.x - 0.020 * bend.yw;
            float r = length(v) + 0.0042 * tile(vec3(q.x * 1.6, q.yz * 9.0) + o).y + 0.0011 * tile(vec3(q.x * 5.0, q.yz * 42.0) + o).y;
            // Good years and bad years.
            float years = r * ${kind === 'birch' ? '300.0' : '230.0'};
            years += 2.2 * tile(vec3(r * 14.0, h.z * 9.0, 0.3) + o.yzx).y;
            return vec4(q.x, years, v);
        }`
const OAK = `
        // x: how dark, y: how deep the pores are, z: how light a ray of the wood is.
        vec3 grain(vec3 q, vec3 m, vec2 id, vec3 o, float w, float end) {
            vec4 t = trunk(q, id, o);
            float f = fract(t.y), rings = seen_(0.0040, w), year = hash(floor(t.y) + id.x * 7.0 + id.y * 13.0);
            // In spring the tree makes a row of wide pores, and in summer wood that is dense.
            float spring = smoothstep(0.0, 0.07, f) * smoothstep(0.30 + 0.35 * year, 0.10, f), summer = smoothstep(0.45, 0.98, f);
            vec3 s = q + o;
            float broad = tile(vec3(s.x * 0.6, s.yz * 4.2), w * 4.2).x, streak = tile(vec3(s.x * 1.5, s.yz * 38.0), w * 38.0).x, fiber = tile(vec3(s.x * 6.0, s.yz * 210.0), w * 210.0).x;
            vec4 holes = tile(vec3(s.x * 11.0, s.yz * 520.0), w * 520.0), dash = tile(vec3(s.x * 21.0, s.yz * 260.0 + 9.0), w * 260.0);
            float row = mix(0.35, spring, rings), pore = smoothstep(0.22, 0.50, holes.w * 0.85 + holes.y * 0.30 + 0.44 * row + 0.30 * streak) * (0.22 + 0.78 * row);
            pore = max(pore, 0.55 * smoothstep(0.34, 0.56, dash.w + 0.3 * dash.x) * (1.0 - row));
            // A side that looks along the radius shows the rays of the wood as silk, and an end shows them as lines from the pith.
            vec2 way = normalize(t.zw + 1e-5), across = vec2(-way.y, way.x);
            float quarter = (1.0 - smoothstep(0.10, 0.65, abs(dot(normalize(m.yz + 1e-5), way)))) * (1.0 - end);
            float ray = smoothstep(0.22, 0.44, tile(vec3(s.x * 8.0 + 3.0 * streak, dot(s.yz, way) * 9.0 + 20.0 * s.x, dot(s.yz, way) * 60.0), w * 60.0).y + 0.3 * broad) * quarter * 0.5;
            ray = max(ray, end * 0.55 * smoothstep(0.12, 0.40, tile(vec3(atan(t.w, t.z) * 46.0, length(t.zw) * 5.0, o.x), w * 220.0).y));
            float dark = 0.40 + (0.36 * spring * (0.45 + 0.55 * year) - 0.14 + 0.16 * summer) * rings * mix(1.0, 1.25, end) - 0.75 * broad - 0.80 * streak - 0.75 * fiber + 0.14 * (year - 0.5) * rings;
            return vec3(dark, pore, ray);
        }
        Surface skin(vec3 p, float id, inout vec3 n) {
            vec3 m = along(n), q = along(p) / SIZE, o = own();
            float w = pixelOn(n), end = smoothstep(0.55, 0.85, abs(m.x));
            Board b = boardAt(q, m, w);
            vec3 g = grain(q, m, b.id, o, w, end);
            // The relief goes across the grain.
            vec3 side = normalize(vec3(1e-4, m.z, -m.y));
            float e = max(0.00025, 0.8 * w);
            vec3 g2 = grain(q + side * e, m, b.id, o, w, end);
            float slope = slopeOf(-0.00012 * g.y - 0.00008 * g.x, -0.00012 * g2.y - 0.00008 * g2.x, e, 0.45);
            m = normalize(m - side * slope * BUMP * (1.0 - end) + end * 0.10 * BUMP * vec3(0.0, tile(q * 160.0 + o, w * 160.0).yw) * seen_(0.003, w));
            vec3 h = ofBoard(vec3(b.id + o.zx, 0.5), w);
            float dark = clamp(g.x + 0.24 * (h.x - 0.5) * step(0.001, PLANK), 0.0, 1.0);
            vec3 light = tint * vec3(1.22, 1.21, 1.18), deep = tint * vec3(0.44, 0.365, 0.29);
            vec3 c = mix(light, deep, dark);
            c = mix(c, tint * vec3(0.23, 0.175, 0.13), 0.78 * g.y);
            c = mix(c, light * vec3(1.06, 1.03, 0.97), 0.42 * g.z);
            c *= mix(vec3(1.0), vec3(0.66, 0.60, 0.52), end);
            // Years of hands, of light and of spills make it darker, and less even.
            vec4 far_ = tile(q * 1.9 + o, w * 1.9), near_ = tile(q * 9.0 + o.zxy, w * 9.0);
            c *= mix(vec3(1.0), vec3(0.60, 0.50, 0.41) * (1.0 + 0.5 * far_.x), AGE);
            float stain = smoothstep(0.18, 0.36, far_.x + 0.35 * near_.x) * AGE;
            c = mix(c, c * vec3(0.30, 0.27, 0.25), 0.7 * stain);
            float rough = 0.42 + 0.28 * g.y + 0.10 * dark - 0.12 * g.z + 0.14 * near_.x + 0.16 * end - 0.06 * stain;
            // The joint of two boards: a thin dark line with round edges.
            float gap = lineOf(b.edge, 0.0010, w);
            m = normalize(m + vec3(0.0, b.side) * 0.40 * BUMP * smoothstep(0.0032, 0.0006, b.edge) * (1.0 - gap) * seen_(0.0025, w));
            c *= 1.0 - 0.90 * gap;
            n = along(m);
            return surface(max(c, 0.004), clamp(mix(rough, 0.97, gap), 0.2, 0.97));
        }`
const BIRCH = `
        // x: how dark, y: how deep it is, z: how the fibers stand, which is the silk.
        vec3 grain(vec3 q, vec3 m, vec2 id, vec3 o, float w, float end) {
            vec4 t = trunk(q, id, o);
            float f = fract(t.y), rings = seen_(0.0030, w), year = hash(floor(t.y) + id.x * 7.0 + id.y * 13.0), line_ = smoothstep(0.55, 0.98, f) * smoothstep(1.0, 0.99, f);
            vec3 s = q + o;
            vec4 broad = tile(vec3(s.x * 0.7, s.yz * 5.0), w * 5.0), streak = tile(vec3(s.x * 2.2, s.yz * 60.0), w * 60.0), fiber = tile(vec3(s.x * 9.0, s.yz * 330.0), w * 330.0);
            // Thin vessels, and here and there a brown fleck of the pith.
            float vessel = smoothstep(0.22, 0.60, tile(vec3(s.x * 34.0, s.yz * 620.0), w * 620.0).w), fleck = smoothstep(0.50, 0.62, tile(vec3(s.x * 10.0, s.yz * 75.0), w * 75.0).y + 0.25 * broad.x) * (1.0 - 0.6 * end);
            float dark = 0.36 + (0.30 * line_ - 0.06 + 0.16 * (year - 0.5)) * rings * mix(1.0, 1.6, end) - 0.70 * broad.x - 0.45 * streak.x - 0.40 * fiber.x + 0.10 * vessel + 0.55 * fleck;
            return vec3(dark, 0.7 * vessel + 0.4 * fleck + 0.25 * line_ * rings, broad.y + 0.5 * streak.y);
        }
        Surface skin(vec3 p, float id, inout vec3 n) {
            vec3 m = along(n), q = along(p) / SIZE, o = own();
            float w = pixelOn(n), end = smoothstep(0.55, 0.85, abs(m.x));
            Board b = boardAt(q, m, w);
            vec3 g = grain(q, m, b.id, o, w, end), side = normalize(vec3(1e-4, m.z, -m.y));
            float e = max(0.00025, 0.8 * w);
            vec3 g2 = grain(q + side * e, m, b.id, o, w, end);
            float slope = slopeOf(-0.00006 * g.y - 0.00005 * g.x, -0.00006 * g2.y - 0.00005 * g2.x, e, 0.35);
            // The fibers go up and down in long waves, and the light goes over them as over silk.
            vec4 wave = tile(vec3(q.x * 26.0, q.yz * 6.0) + o, w * 26.0);
            m = normalize(m - side * slope * BUMP * (1.0 - end) + vec3(0.022 * wave.y + 0.018 * g.z, 0.0, 0.0) * BUMP * (1.0 - end) + end * 0.08 * BUMP * vec3(0.0, tile(q * 170.0 + o, w * 170.0).yw) * seen_(0.003, w));
            vec3 h = ofBoard(vec3(b.id + o.zx, 0.5), w);
            float dark = clamp(g.x + 0.20 * (h.x - 0.5) * step(0.001, PLANK), 0.0, 1.0);
            vec3 c = mix(tint * vec3(1.10, 1.10, 1.09), tint * vec3(0.60, 0.50, 0.38), dark);
            c *= mix(vec3(1.0), vec3(0.74, 0.68, 0.59), end);
            vec4 far_ = tile(q * 1.7 + o, w * 1.7), near_ = tile(q * 9.0 + o.zxy, w * 9.0);
            c *= (1.0 + 0.05 * wave.y * (1.0 - end)) * mix(vec3(1.0), vec3(0.74, 0.62, 0.48) * (1.0 + 0.4 * far_.x), AGE);
            float stain = smoothstep(0.20, 0.38, far_.x + 0.35 * near_.x) * AGE;
            c = mix(c, c * vec3(0.46, 0.41, 0.36), 0.6 * stain);
            float gap = lineOf(b.edge, 0.0009, w);
            m = normalize(m + vec3(0.0, b.side) * 0.38 * BUMP * smoothstep(0.0030, 0.0006, b.edge) * (1.0 - gap) * seen_(0.0025, w));
            n = along(m);
            return surface(max(c * (1.0 - 0.88 * gap), 0.004), clamp(0.40 + 0.22 * g.y + 0.10 * dark + 0.12 * near_.x + 0.16 * end + 0.6 * gap, 0.2, 0.97));
        }`
/** Boards that stood in the rain: the soft wood of each year is gone, so that the hard wood stands out, with checks, knots and nails. */
const OLD = `
        const float NAILS = 0.6;
        // x: how high, in meters, y: how light, z: how open a check is, w: a knot.
        vec4 bare(vec3 q, vec3 m, Board b, vec3 o, float w) {
            vec3 h = hash3(b.id * 3.0 + o.xz), s = q + o + vec3(h.x * 9.0, 0.0, 0.0);
            // The grain goes around a knot.
            vec2 face = step(abs(m.zy), abs(m.yz)), across = face.yx;
            float cell = floor(s.x / 0.62), kn = hash(vec2(cell, b.id.x + 3.0 * b.id.y));
            vec2 k = vec2(s.x - (cell + 0.3 + 0.4 * h.y) * 0.62, dot(q.yz - (PLANK > 0.0 ? (b.id + 0.5 * (kn - 0.5)) * PLANK : vec2(0.02)), across));
            float big = 0.006 + 0.010 * fract(kn * 7.3), even = length(k * vec2(0.70, 1.0)), r = even * (1.0 + 0.30 * tile(vec3(k * 34.0, kn * 9.0)).y), knot = step(kn, 0.48) * step(0.5, dot(face, face)), in_ = knot * smoothstep(big * 1.10, big * 0.90, r) * seen_(0.012, w);
            vec3 g = q;
            g.yz -= across * k.y * knot * 0.80 * exp(-even * even / (big * big * 7.0)) * (1.0 - in_);
            vec4 t = trunk(g, b.id, o);
            float f = fract(t.y * 0.82), rings = seen_(0.0040, w), ridge = smoothstep(0.10, 0.80, f) * smoothstep(1.0, 0.90, f);
            vec3 u = g + o;
            vec4 a = tile(vec3(u.x * 1.1, u.yz * 24.0), w * 24.0), c = tile(vec3(u.x * 3.0, u.yz * 120.0), w * 120.0), d = tile(vec3(u.x * 8.0, u.yz * 380.0), w * 380.0);
            float fiber = 0.5 + 0.75 * a.x + 0.80 * c.x + 0.80 * d.x + 0.50 * d.w + 0.55 * tile(vec3(u.x * 22.0, u.yz * 900.0), w * 900.0).y;
            // The sun split it along the grain: checks that open in their middle.
            float check = 0.0, y = dot(u.yz, across);
            for (int i = 0; i < 2; i++) {
                float wide = i == 0 ? 0.034 : 0.0085, long_ = i == 0 ? 0.9 : 0.24, lane = floor(y / wide), at = s.x / long_ + 7.0 * hash(vec2(lane, float(i) + b.id.x)), n0 = floor(at);
                vec3 z = hash3(vec3(lane, n0, float(i) + 3.0 * b.id.x + b.id.y));
                float mid = (lane + 0.5 + 0.5 * (z.x - 0.5)) * wide + 0.0026 * tile(vec3(u.x * 5.0, lane, z.x * 9.0)).x * (i == 0 ? 2.0 : 1.0), part_ = (at - n0 - 0.5) / (0.18 + 0.30 * z.y), taper = max(0.0, 1.0 - part_ * part_), thick = (i == 0 ? 0.0011 : 0.00042) * taper * (0.5 + z.z);
                check = max(check, step(z.z, (i == 0 ? 0.25 : 0.20) + 0.55 * AGE) * smoothstep(thick + 0.5 * w, thick * 0.3, abs(y - mid)) * smoothstep(0.0, 0.3, taper) * min(1.0, thick / max(0.35 * w, 1e-5)));
            }
            // A knot is hard wood, with a ring of bark and cracks from its middle.
            float turns = fract(r * 620.0 + 2.5 * c.x), bark = in_ * smoothstep(big * 0.66, big * 1.0, r);
            // It dries from its middle, so its cracks go out to three sides, and no two are as long.
            float turn_ = atan(k.y, k.x) + 1.6 * tile(vec3(k * 60.0, kn * 7.0)).y + kn * 9.0, third = floor(turn_ * 0.4775), long_ = big * (0.35 + 0.75 * hash(vec2(third, kn)));
            float spokes = in_ * smoothstep(0.00040 + 0.5 * w, 0.0, abs(fract(turn_ * 0.4775) - 0.5) * 2.094 * r) * smoothstep(long_, long_ * 0.5, r);
            float high = mix((0.00055 * (ridge - 0.5) * rings + 0.00022 * (fiber - 0.5)) * (0.5 + AGE) - 0.0011 * check, 0.0006 + 0.00010 * turns - 0.0009 * bark - 0.0010 * spokes, in_);
            float light = mix(0.46 + 0.46 * (ridge - 0.5) * rings + 0.85 * (fiber - 0.5), -0.05 + 0.10 * turns - 0.12 * bark + 0.25 * c.x, in_);
            return vec4(high, light, max(check * (1.0 - in_), spokes), in_);
        }
        // Nails: a row of two in each board. x: the head, y: how far it is in its lengths, z: the rust that ran down.
        vec3 nail(vec3 p, vec3 q, vec3 m, Board b, vec3 o, float w, out vec3 to) {
            to = vec3(0.0);
            if (PLANK <= 0.0) return vec3(0.0, 9.0, 0.0);
            float row = floor(q.x / NAILS), x = q.x - (row + 0.5) * NAILS;
            vec2 face = step(abs(m.zy), abs(m.yz)), across = face.yx;
            float y = dot(q.yz - b.id * PLANK, across), side = sign(y), h = hash(vec3(row, b.id) + side);
            vec2 d = vec2(x - 0.010 * (h - 0.5), abs(y) - PLANK * (0.27 + 0.05 * h));
            float r = length(d), on = step(abs(m.x), 0.6);
            to = (vec3(d.x, 0.0, 0.0) + vec3(0.0, across) * d.y * side) / max(r, 1e-5);
            // Down is -z of the thing.
            vec3 down = along(vec3(0.0, 0.0, -1.0));
            vec2 fall = vec2(dot(vec2(d.x, d.y * side), vec2(down.x, dot(down.yz, across))), 0.0);
            float off = sqrt(max(r * r - fall.x * fall.x, 0.0)), long_ = 0.05 + 0.10 * h;
            float rust = (smoothstep(0.020, 0.004, r) * 0.6 + step(0.0, fall.x) * exp(-fall.x / long_) * smoothstep(0.0075 * exp(-max(fall.x, 0.0) * 7.0) + 0.001, 0.0, off + 0.010 * tile(vec3(p.xy * 90.0, p.z * 6.0) + o).x) * (0.4 + 0.6 * h)) * on * step(0.001, abs(down.x) + abs(dot(down.yz, across)) + step(r, 0.02));
            return vec3(smoothstep(0.0046, 0.0038, r) * on * seen_(0.005, w), mix(9.0, r, seen_(0.005, w)), rust * seen_(0.016, w));
        }
        // The wood of it: its relief goes to m.
        Surface boards(vec3 p, vec3 q, inout vec3 m, vec3 o, Board b, float w, out float groove) {
            float end = smoothstep(0.55, 0.85, abs(m.x)), e = max(0.0003, 0.8 * w);
            vec3 flat_ = m, side = normalize(vec3(1e-4, m.z, -m.y)), to, k = nail(p, q, m, b, o, w, to);
            vec4 g = bare(q, m, b, o, w), g2 = bare(q + side * e, m, b, o, w);
            float slope = slopeOf(g.x, g2.x, e, 0.9);
            vec3 h = ofBoard(vec3(b.id + o.zx, 0.5), w);
            vec4 far_ = tile(q * vec3(1.2, 2.4, 2.4) + o, w * 2.4), near_ = tile(q * 11.0 + o.zxy, w * 11.0);
            groove = g.z;
            vec3 grey = mix(bareTint * vec3(0.26, 0.245, 0.23), bareTint * vec3(1.30, 1.30, 1.31), clamp(g.y + 0.30 * far_.x, 0.0, 1.0)), brown = mix(vec3(0.085, 0.052, 0.030), vec3(0.36, 0.25, 0.16), clamp(g.y, 0.0, 1.0));
            // What the sun does not see stays brown, and the sun makes the rest silver.
            vec3 c = mix(brown, grey, clamp(0.34 + 1.0 * AGE + 0.9 * far_.x + 0.5 * (h.y - 0.5), 0.0, 1.0) * (1.0 - 0.45 * g.w)) * (0.80 + 0.40 * h.x) * (1.0 + 0.25 * near_.x);
            c = mix(c, c * vec3(0.78, 0.86, 0.70), 0.5 * smoothstep(0.05, 0.35, far_.y * 0.5 + near_.x) * AGE);
            c *= (1.0 - 0.90 * g.z) * mix(1.0, 0.62, end) * (1.0 - 0.50 * g.w);
            float gap = lineOf(b.edge, 0.0014 + 0.001 * h.z, w);
            m = normalize(m - side * slope * BUMP * (1.0 - end) + end * 0.22 * BUMP * vec3(0.0, tile(q * vec3(40.0, 150.0, 150.0) + o, w * 150.0).yw) * seen_(0.003, w) + vec3(0.0, b.side) * 0.7 * BUMP * smoothstep(0.0055, 0.0012, b.edge) * seen_(0.005, w));
            m = normalize(mix(m, flat_ + to * (0.9 * smoothstep(0.0012, 0.0044, k.y) - 0.5), k.x * seen_(0.004, w)));
            c *= 1.0 - 0.94 * gap;
            c = mix(c, mix(vec3(0.16, 0.062, 0.022), c * vec3(0.62, 0.40, 0.26), 0.45), clamp(k.z, 0.0, 1.0) * 0.8);
            c = mix(c, vec3(0.055, 0.034, 0.024) * (1.0 + 1.2 * near_.x), k.x);
            c *= 1.0 - 0.55 * smoothstep(0.0062, 0.0044, k.y) * (1.0 - k.x);
            return surface(max(c, 0.003), mix(0.86, 0.62, k.x), 0.5 * k.x);
        }`
const WEATHERED = `
        Surface skin(vec3 p, float id, inout vec3 n) {
            vec3 m = along(n), q = along(p) / SIZE, o = own();
            float w = pixelOn(n), groove;
            Board b = boardAt(q, m, w);
            Surface s = boards(p / SIZE, q, m, o, b, w, groove);
            n = along(m);
            return s;
        }`
const PAINTED = `
        // How much the paint wants to come off. Paint goes in flakes, and each one has its own mind.
        float peel(vec3 q, Board b, vec3 o, float w, out vec3 flake) {
            vec3 s = q + o;
            vec4 a = tile(vec3(s.x * 1.0, s.yz * 2.6) + b.id.xyx * 1.7, w * 2.6), c = tile(vec3(s.x * 5.0, s.yz * 15.0) + b.id.yxy, w * 15.0), d = tile(vec3(s.x * 26.0, s.yz * 90.0), w * 90.0);
            vec3 v = vec3(s.x * 12.0, s.yz * 27.0) + 0.45 * vec3(c.yw, c.x);
            flake = voronoi(v);
            vec3 tiny = voronoi(v * 3.1 + 5.0);
            return 1.05 * a.x + 0.45 * c.x + 0.10 * d.x + 0.30 * (flake.z - 0.5) * seen_(0.026, w) + 0.07 * (tiny.z - 0.5) * seen_(0.009, w) + 0.26 * exp(-b.edge / 0.012) * seen_(0.016, w) + 0.95 * AGE - 0.62;
        }
        Surface skin(vec3 p, float id, inout vec3 n) {
            vec3 m = along(n), q = along(p) / SIZE, o = own(), flat_ = m, flake, none;
            float w = pixelOn(n), e = max(0.0005, 0.9 * w), groove;
            Board b = boardAt(q, m, w);
            vec3 side = normalize(vec3(1e-4, m.z, -m.y)), long_ = normalize(cross(side, m));
            float at = peel(q, b, o, w, flake), px = peel(q + long_ * e, b, o, w, none), py = peel(q + side * e, b, o, w, none);
            // How far it is to the edge of the paint, in meters, so that the edge is sharp where the paint is torn and where it is worn.
            float way = clamp(length(vec2(px - at, py - at)) / e, 5.0, 60.0), far = at / way, soft = 0.00025 + 0.6 * w;
            float off = smoothstep(-soft, soft, far), ox = smoothstep(-soft, soft, px / way), oy = smoothstep(-soft, soft, py / way), near_ = seen_(0.0016, w);
            Surface s = boards(p / SIZE, q, m, o, b, w, groove);
            // The paint is thick, and its edge comes up from the wood. It fills the grain, but not all of it.
            vec3 lip = (long_ * clamp((ox - off) / e * 0.00042, -0.8, 0.8) + side * clamp((oy - off) / e * 0.00042, -0.8, 0.8)) * near_;
            float curl = smoothstep(-0.006, 0.0, far) * (1.0 - off);
            vec3 over = normalize(mix(flat_, m, 0.22) + 0.020 * tile(vec3(q.x * 30.0, q.yz * 55.0) + o, w * 55.0).wyx + curl * 0.16 * (long_ * (px - at) + side * (py - at)) / (way * e));
            // It cracks before it comes off.
            float crack = smoothstep(0.016 + 14.0 * w, 0.0, flake.y + 0.02 * none.y) * smoothstep(-0.34, -0.02, at) * seen_(0.0016, w);
            vec4 far_ = tile(q * vec3(1.6, 3.0, 3.0) + o.zxy, w * 3.0), fine_ = tile(vec3(q.x * 8.0, q.yz * 70.0) + o, w * 70.0);
            vec3 c = tint * (0.96 + 0.10 * far_.x + 0.06 * fine_.x + 0.06 * (ofBoard(vec3(b.id, 0.5), w).x - 0.5));
            c *= 1.0 - 0.60 * crack;
            // Dirt runs down, and stays at the foot of each board.
            vec3 d = p / SIZE + o;
            float runs = smoothstep(0.02, 0.42, tile(vec3(d.xy * 9.0, d.z * 0.8), w * 9.0).x + 0.35 * tile(vec3(d.xy * 34.0, d.z * 1.6), w * 34.0).x);
            c = mix(c, c * vec3(0.60, 0.555, 0.47), (0.25 + 0.55 * runs) * AGE);
            c = mix(c, c * vec3(0.55, 0.53, 0.42), 0.6 * exp(-b.edge / 0.009) * seen_(0.012, w) * (0.5 + runs) * AGE);
            float gap = lineOf(b.edge, 0.0011, w);
            c *= (1.0 - 0.93 * gap) * (1.0 - 0.30 * groove);
            vec3 none_, nails = nail(p / SIZE, q, flat_, b, o, w, none_);
            c = mix(c, vec3(0.30, 0.145, 0.065) * (0.6 + 0.4 * tint), clamp(nails.z, 0.0, 1.0) * 0.55 * AGE);
            // The edge of the paint is bright where it broke, and the wood under it is dark.
            s.color *= 1.0 - 0.62 * smoothstep(0.0026, 0.0, far) * off;
            c = mix(c, mix(tint, vec3(0.80), 0.5) * 1.05, 0.62 * smoothstep(-0.0010 - 0.5 * w, -0.0001, far) * (1.0 - off) * near_);
            m = normalize(mix(over, m, off) - lip * BUMP + vec3(0.0, b.side) * 0.5 * BUMP * (1.0 - off) * smoothstep(0.004, 0.001, b.edge) * seen_(0.004, w));
            n = along(m);
            return Surface(mix(c, s.color, off), mix(0.44 + 0.20 * runs * AGE + 0.1 * far_.x + 0.2 * crack, s.rough, off), s.metal * off, vec3(0.0));
        }`
