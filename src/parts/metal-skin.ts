/** Metal: bronze that goes green, brass, steel with the lines of a brush, lead and cast iron. */
import { definePart, type ShaderPart } from '../stage'
import { colorOf, glsl, groundOf, oneOf, SKIN_KEYS, within, type Axis, type SkinOptions } from './skin'

export interface MetalSkinOptions extends SkinOptions {
    /** The metal. Defaults to 'bronze'. */
    kind?: 'bronze' | 'brass' | 'steel' | 'lead' | 'iron'
    /** The color of the clean metal. Defaults to that of the kind. */
    color?: string
    /** How much the years did to it, from 0, which is new and clean, to 1. Bronze and brass get brown, steel and iron get rust, and lead gets a grey skin. Defaults to 0.5 for bronze and iron, to 0.4 for brass, to 0.35 for lead, and to 0.15 for steel. */
    age?: number
    /** For bronze and brass: how green it is where rain ran over it, from 0 to 1. Defaults to 0. */
    green?: number
    /** How much of the lines of a brush or of a file it has, from 0 to 1. Defaults to 0.8 for steel, to 0.15 for brass and lead, and to 0 for what is cast. */
    brush?: number
    /** The way of those lines. 'turned' is what a lathe leaves on a round thing, around z. Defaults to 'x'. */
    along?: Axis | 'turned'
}

const KEYS: readonly (keyof MetalSkinOptions)[] = [...SKIN_KEYS, 'kind', 'color', 'age', 'green', 'brush', 'along']
const COLORS = { bronze: '#b08052', brass: '#d6ae68', steel: '#b9bbbe', lead: '#aeb0b4', iron: '#696562' } as const
const AGE = { bronze: 0.5, brass: 0.4, steel: 0.15, lead: 0.35, iron: 0.5 } as const, BRUSH = { bronze: 0, brass: 0.15, steel: 0.8, lead: 0.15, iron: 0 } as const

/**
 * Metal for any thing, with the marks of its making and of its years: `skin: metalSkin({ kind: 'bronze', green: 0.6 })`. It has darker and
 * lighter places, so it is metal also in a white room.
 */
export function metalSkin(options: MetalSkinOptions = {}): ShaderPart {
    const turned = options.along === 'turned', ground = groundOf('metalSkin', turned ? { ...options, along: 'x' } : options, KEYS, ['turned']), kind = oneOf('metalSkin', 'kind', options.kind ?? 'bronze', ['bronze', 'brass', 'steel', 'lead', 'iron']), copper = kind === 'bronze' || kind === 'brass'
    if (options.green !== undefined && !copper) throw new Error(`metalSkin: green is for bronze and brass, and this is ${kind}. Give age, which is ${kind === 'lead' ? 'its grey skin' : 'its rust'}`)
    const age = within('metalSkin', 'age', options.age ?? AGE[kind], 0, 1), green = within('metalSkin', 'green', options.green ?? 0, 0, 1), brush = within('metalSkin', 'brush', options.brush ?? BRUSH[kind], 0, 1)
    return definePart({
        name: 'metalSkin', kind: 'skin', uniforms: { tint: colorOf('metalSkin', 'color', options.color ?? COLORS[kind]) },
        glsl: `${ground}
        const float AGE = ${glsl(age)}, GREEN = ${glsl(green)}, BRUSH = ${glsl(brush)};
        const bool TURNED = ${turned};
        ${COMMON}
        ${KINDS[kind]}
        Surface skin(vec3 p, float id, inout vec3 n) {
            vec3 m = along(n), q = along(p) / SIZE, o = own();
            float w = pixelOn(n);
            Surface s = metal(p / SIZE, q, m, o, w);
            // A mirror that is curved has dark at its sides, as from the black cards of a photographer, so that its form is seen in a white room.
            float side = 1.0 - clamp(dot(n, toEye), 0.0, 1.0);
            s.color *= 1.0 - 0.54 * s.metal * smoothstep(0.22, 0.80, side) * (1.0 - smoothstep(0.90, 1.0, side));
            n = along(normalize(m));
            s.rough = clamp(s.rough, 0.10, 0.95);
            return s;
        }`,
    })
}

const COMMON = `
        // Lines of a brush: fine ones in the relief, and what is finer than a pixel as the light of many of them. A lathe leaves them around z.
        vec3 brushed(vec3 q, vec3 m, vec3 o, float w, float much, inout float rough) {
            float r = length(q.xy), flat_ = TURNED ? smoothstep(0.0, 0.004, r) : smoothstep(0.9, 0.6, abs(m.x));
            vec3 side = TURNED ? normalize(cross(vec3(-q.y, q.x, 1e-6) / max(r, 1e-5), m) + 1e-6) : normalize(vec3(1e-4, m.z, -m.y)), s = (TURNED ? vec3(0.3 * q.x / max(r, 1e-4), r, q.z) : q) + o;
            vec4 a = tile(vec3(s.x * 1.6, s.yz * 150.0), w * 150.0), b = tile(vec3(s.x * 5.0, s.yz * 620.0), w * 620.0);
            float line_ = 0.7 * a.w + 0.6 * b.y + 0.5 * b.w, lost = 1.0 - seen_(0.0011, w), far_ = smoothstep(0.003, 0.02, w);
            rough += much * flat_ * (0.06 * b.x + 0.12 * far_);
            return side * flat_ * much * (0.105 * line_ + 0.20 * (random(31) + random(32) - 1.0) * (0.45 + 0.55 * lost) * (1.0 - far_));
        }
        // Scratches that go all ways. x: how deep, y: to which side they tilt.
        vec2 scratched(vec3 q, vec3 m, vec3 o, float w, float scale) {
            vec2 sum = vec2(0.0);
            for (int i = 0; i < 3; i++) {
                vec3 d = i == 0 ? vec3(0.857, 0.508, 0.085) : i == 1 ? vec3(-0.302, 0.101, 0.948) : vec3(0.212, -0.955, 0.207), e = normalize(cross(d, vec3(0.3, 0.2, -0.9))), r = q * scale + o + float(i) * 5.0;
                // A scratch lies in the surface.
                float lies = 1.0 - smoothstep(0.20, 0.50, abs(dot(m, d)));
                if (lies <= 0.0) continue;
                vec4 v = tile(vec3(dot(r, d) * 5.0, dot(r, e) * 230.0, dot(r, cross(d, e)) * 230.0), w * scale * 230.0), some = tile(r * 8.0 + 3.0);
                float on = lies * smoothstep(0.36, 0.56, v.y) * smoothstep(0.0, 0.35, some.y);
                sum += vec2(on, on * sign(some.w));
            }
            return sum;
        }
        // Where rain comes down a thing: streaks that go down, wide at the top.
        float rain(vec3 p, vec3 o, float w) { return tile(vec3(p.xy * 5.5, p.z * 0.75) + o, w * 5.5).x + 0.6 * tile(vec3(p.xy * 24.0, p.z * 1.7) + o.yzx, w * 24.0).x; }`

const COPPER = (bronze: boolean) => `
        Surface metal(vec3 p, vec3 q, inout vec3 m, vec3 o, float w) {
            vec4 big = tile(q * 3.6 + o, w * 3.6), mid = tile(q * 17.0 + o.zxy, w * 17.0), small = tile(q * 80.0 + o.yzx, w * 80.0), micro = tile(q * 360.0 + o, w * 360.0);
            float cloud = big.x + 0.55 * mid.x + 0.25 * small.x, run = rain(p, o, w);
            vec2 cut = scratched(q, m, o, w, 1.0);
            // Brown comes with the years, from the air and from hands.
            float brown = smoothstep(0.0, 0.25, AGE) * smoothstep(-0.30, 0.42, 1.1 * cloud + 0.45 * run + 1.1 * (AGE - 0.5));
            float spot = smoothstep(0.36, 0.45, tile(q * 11.0 + 0.08 * mid.ywx + o.yxz, w * 11.0).z + 0.16 * small.x) * smoothstep(0.0, 0.3, big.y) * AGE;
            vec3 clean = tint * (1.0 + 0.16 * mid.x + 0.10 * small.x), c = mix(clean, tint * vec3(0.30, 0.245, 0.20) * (1.0 + 0.5 * mid.x), brown);
            c = mix(c, tint * vec3(0.16, 0.12, 0.09), 0.7 * spot);
            c = mix(c, clean * 1.15, 0.6 * clamp(cut.x, 0.0, 1.0) * seen_(0.0016, w) * brown);
            float rough = ${bronze ? '0.23 + 0.16 * brown + 0.07 * mid.x + 0.06 * small.y' : '0.16 + 0.20 * brown + 0.06 * mid.x + 0.04 * small.y'} + 0.18 * spot - 0.06 * cut.x;
            vec3 bump = ${bronze ? '0.020 * big.ywx + 0.050 * mid.ywx + 0.050 * small.ywx * seen_(0.006, w) + 0.035 * micro.ywx * seen_(0.0014, w)' : '0.012 * big.ywx + 0.014 * mid.ywx + 0.016 * small.ywx * seen_(0.006, w) + 0.012 * micro.ywx * seen_(0.0014, w)'};
            bump += vec3(0.07, -0.05, 0.06) * cut.y * seen_(0.0016, w);
            vec3 lines = brushed(q, m, o, w, BRUSH, rough);
            float metal_ = 1.0;
            // Green grows where rain runs and stays. Its edge is dark, and its crust is dry and rough.
            float grow = big.x * 0.9 + 1.05 * run + 0.45 * mid.x + 0.35 * small.x + 0.10 * micro.x + 1.15 * (GREEN - 0.5), on = past(-0.02, 0.10, grow, 0.08, w) * smoothstep(0.0, 0.08, GREEN), rim = past(-0.26, -0.02, grow, 0.08, w) * smoothstep(0.0, 0.08, GREEN);
            c = mix(c, vec3(0.060, 0.034, 0.022) * (1.0 + mid.x), 0.75 * rim * (1.0 - on));
            rough = mix(rough, 0.55, 0.7 * rim);
            vec3 pale = vec3(0.225, 0.365, 0.290), deep = vec3(0.034, 0.118, 0.092);
            vec3 crust = mix(deep, pale, smoothstep(-0.40, 0.42, 0.8 * mid.x + 0.9 * small.x + 0.7 * run + 0.5 * big.y + 0.5 * micro.x));
            crust = mix(crust, vec3(0.43, 0.53, 0.45), 0.40 * smoothstep(0.18, 0.50, small.x + 0.6 * mid.y));
            crust = mix(crust, vec3(0.075, 0.060, 0.038), 0.55 * smoothstep(0.10, 0.45, mid.w + 0.6 * big.w + 0.4 * small.y));
            c = mix(c, crust, on);
            metal_ -= on;
            rough = mix(rough, 0.86, on);
            bump = mix(bump + lines, 0.15 * small.ywx * seen_(0.006, w) + 0.13 * micro.ywx * seen_(0.0014, w) + 0.06 * mid.ywx, on);
            m = normalize(m + bump * BUMP);
            return surface(c, rough, clamp(metal_, 0.0, 1.0));
        }`

const KINDS: Record<'bronze' | 'brass' | 'steel' | 'lead' | 'iron', string> = {
    bronze: COPPER(true),
    brass: COPPER(false),
    steel: `
        Surface metal(vec3 p, vec3 q, inout vec3 m, vec3 o, float w) {
            vec4 big = tile(q * 3.2 + o, w * 3.2), mid = tile(q * 15.0 + o.zxy, w * 15.0), small = tile(q * 85.0 + o.yzx, w * 85.0);
            vec2 cut = scratched(q, m, o, w, 1.0);
            float wipe = tile(vec3(q.x * 2.0, q.yz * 7.0) + o, w * 7.0).x, rough = 0.20 + 0.10 * wipe + 0.06 * mid.x - 0.05 * cut.x;
            vec3 c = tint * (0.92 + 0.14 * big.x + 0.10 * wipe + 0.05 * small.x), bump = 0.008 * big.ywx + 0.008 * mid.ywx + brushed(q, m, o, w, BRUSH, rough) + vec3(0.06, -0.05, 0.06) * cut.y * seen_(0.0016, w);
            c = mix(c, tint * 1.12, 0.5 * clamp(cut.x, 0.0, 1.0) * seen_(0.0016, w));
            // Rust starts in spots, and they grow together. Around each one the steel is brown.
            vec4 cells = tile(q * 7.0 + 0.10 * mid.ywx + o.yxz, w * 7.0);
            float grow = cells.z - 0.36 + 0.55 * big.x + 0.40 * mid.x + 0.35 * small.x + 0.95 * (AGE - 0.42), on = past(0.02, 0.10, grow, 0.05, w) * smoothstep(0.02, 0.1, AGE), halo = past(-0.22, 0.06, grow, 0.05, w) * smoothstep(0.02, 0.1, AGE);
            c = mix(c, c * vec3(0.58, 0.42, 0.30), 0.75 * halo);
            rough = mix(rough, 0.5, 0.6 * halo);
            vec3 rust = mix(vec3(0.070, 0.026, 0.013), vec3(0.33, 0.125, 0.042), smoothstep(-0.35, 0.35, small.x + 0.8 * mid.y));
            m = normalize(m + BUMP * mix(bump, 0.20 * small.ywx * seen_(0.006, w) + 0.07 * mid.ywx + 0.10 * tile(q * 320.0 + o, w * 320.0).ywx * seen_(0.0015, w), on));
            return surface(mix(c, rust, on), mix(rough, 0.88, on), 1.0 - on);
        }`,
    lead: `
        Surface metal(vec3 p, vec3 q, inout vec3 m, vec3 o, float w) {
            vec4 big = tile(q * 5.0 + o, w * 5.0), mid = tile(q * 26.0 + o.zxy, w * 26.0), small = tile(q * 120.0 + o.yzx, w * 120.0), micro = tile(q * 520.0 + o, w * 520.0);
            vec2 cut = scratched(q, m, o, w, 1.3), gouge = scratched(q + 0.3, m, o.zxy, w, 0.42);
            // The oxide is dull. Where it is worn the metal under it is bright.
            float cloud = big.x + 0.5 * mid.x, skin_ = clamp(AGE * 1.5 * smoothstep(-0.45, 0.25, cloud + 0.3 * small.x + 0.6 * (AGE - 0.3)), 0.0, 1.0), rough = 0.27 + 0.22 * skin_ + 0.10 * mid.x + 0.06 * small.y;
            vec3 bright = tint * (0.92 + 0.15 * mid.x), dull = mix(vec3(0.150, 0.154, 0.162), vec3(0.36, 0.362, 0.365), smoothstep(-0.4, 0.4, big.y * 0.5 + mid.x + 0.5 * small.x));
            vec3 c = mix(bright, dull, skin_);
            float cuts = clamp(cut.x * seen_(0.0016, w) + 0.8 * gouge.x * seen_(0.003, w), 0.0, 1.0);
            c = mix(c, bright, 0.55 * cuts);
            // It is soft, so it has dents, and its cast has pits where dirt stays.
            float pit = smoothstep(0.44, 0.50, tile(q * 34.0 + o.yxz, w * 34.0).z) * smoothstep(0.05, 0.35, big.y) * seen_(0.003, w);
            c = mix(c, vec3(0.016), 0.80 * pit);
            m = normalize(m + BUMP * (0.045 * big.ywx + 0.060 * mid.ywx + 0.040 * small.ywx * seen_(0.005, w) + 0.030 * micro.ywx * seen_(0.0011, w) + vec3(0.09, -0.07, 0.08) * cut.y * seen_(0.0016, w) + vec3(-0.12, 0.10, 0.10) * gouge.y * seen_(0.004, w) + brushed(q, m, o, w, BRUSH, rough)));
            return surface(c, rough - 0.10 * cuts + 0.15 * pit, (1.0 - 0.8 * pit) * mix(1.0, 0.86, skin_));
        }`,
    iron: `
        Surface metal(vec3 p, vec3 q, inout vec3 m, vec3 o, float w) {
            vec4 big = tile(q * 3.4 + o, w * 3.4), mid = tile(q * 16.0 + o.zxy, w * 16.0), small = tile(q * 70.0 + o.yzx, w * 70.0), micro = tile(q * 300.0 + o, w * 300.0);
            float run = rain(p, o, w), rough = 0.57 + 0.10 * mid.x + 0.06 * small.x;
            // The sand of the mold is in its face: grains, and here and there a hole.
            float grain = smoothstep(0.0, 0.34, small.z), hole = smoothstep(0.42, 0.50, mid.z) * smoothstep(0.10, 0.35, big.y) * seen_(0.006, w);
            vec3 c = tint * (0.86 + 0.40 * mid.x + 0.40 * small.x + 0.30 * micro.x) * mix(1.0, 0.94 + 0.08 * grain, seen_(0.007, w));
            vec3 bump = 0.030 * big.ywx + 0.090 * mid.ywx + 0.130 * small.ywx * seen_(0.007, w) + 0.090 * micro.ywx * seen_(0.0016, w) + brushed(q, m, o, w, BRUSH, rough);
            float grow = 0.8 * big.x + 0.55 * run + 0.50 * mid.x + 0.35 * small.x + 1.05 * (AGE - 0.55), on = past(-0.06, 0.30, grow, 0.08, w) * smoothstep(0.02, 0.1, AGE), thin = past(-0.40, 0.05, grow, 0.08, w) * smoothstep(0.02, 0.1, AGE);
            c = mix(c, c * vec3(0.72, 0.50, 0.36), 0.7 * thin);
            vec3 rust = mix(vec3(0.042, 0.018, 0.011), vec3(0.215, 0.080, 0.030), smoothstep(-0.42, 0.45, small.x + 0.7 * mid.y + 0.7 * micro.x));
            c = mix(c, rust, 0.88 * on) * (1.0 - 0.80 * hole);
            m = normalize(m + BUMP * mix(bump, bump * 1.1 + 0.12 * micro.ywx * seen_(0.0016, w), on));
            return surface(c, mix(max(rough + 0.06 * thin, 0.515), 0.88, on), mix(0.85, 0.0, on) * (1.0 - hole));
        }`,
}
