/** Walls: stone blocks, bricks, concrete that was cast between boards, and glazed tiles. */
import { definePart, type ShaderPart } from '../stage'
import { colorOf, glsl, groundOf, oneOf, SKIN_KEYS, within, type SkinOptions } from './skin'

export interface StoneSkinOptions extends SkinOptions {
    /** 'ashlar' is cut stone, and 'tile' is glazed tiles. Defaults to 'ashlar'. */
    kind?: 'ashlar' | 'brick' | 'concrete' | 'tile'
    /** The color of the stone, of the bricks, of the concrete, or of the glaze. Defaults to that of the kind. */
    color?: string
    /** The color of the mortar. Defaults to that of the kind. */
    mortar?: string
    /** How long and how high a block is, in meters. For concrete, how wide a board and how high a cast is. Defaults to [0.6, 0.3] for ashlar, [0.225, 0.075] for brick, [0.14, 2.4] for concrete, and [0.15, 0.075] for tile. 'one' is one piece with no joints, for a thing that is smaller than a block. */
    block?: readonly [number, number] | 'one'
    /** How wide a joint is, in meters. Defaults to 0.008 for ashlar, 0.010 for brick, and 0.003 for tile. */
    joint?: number
    /** How old it is, from 0, which is new, to 1: chips, stains and dirt. Defaults to 0.4. */
    age?: number
    /** How much water runs down it, from 0 to 1. Defaults to 0. */
    wet?: number
    /** For brick: how much of it is under old limewash, from 0 to 1. Defaults to 0. */
    lime?: number
}

const KEYS: readonly (keyof StoneSkinOptions)[] = [...SKIN_KEYS, 'kind', 'color', 'mortar', 'block', 'joint', 'age', 'wet', 'lime']
const COLORS = { ashlar: '#948c7e', brick: '#8a5747', concrete: '#918e89', tile: '#2f5f52' } as const, MORTAR = { ashlar: '#8f887b', brick: '#9a9184', concrete: '#918e89', tile: '#8b8a82' } as const
const BLOCK = { ashlar: [0.6, 0.3], brick: [0.225, 0.075], concrete: [0.14, 2.4], tile: [0.15, 0.075] } as const, JOINT = { ashlar: 0.008, brick: 0.010, concrete: 0, tile: 0.003 } as const

/**
 * A wall of stone blocks, bricks, concrete or glazed tiles on any side of a thing: `skin: stoneSkin({ kind: 'brick' })`. Courses lie, and go
 * around a corner. `wall_relief(p, n)` of `skins: { wall: stoneSkin() }` is how deep the face is at a place, for the map of a thing.
 */
export function stoneSkin(options: StoneSkinOptions = {}): ShaderPart {
    const ground = groundOf('stoneSkin', options, KEYS), kind = oneOf('stoneSkin', 'kind', options.kind ?? 'ashlar', ['ashlar', 'brick', 'concrete', 'tile'])
    const one = options.block === 'one', block = one ? [1000, 1000] : options.block ?? BLOCK[kind]
    if (!Array.isArray(block) || block.length !== 2) throw new Error(`stoneSkin: block is ${JSON.stringify(block)}. Give how long and how high a block is, such as [0.6, 0.3], or 'one' for one piece`)
    block.forEach((v: unknown, i: number) => within('stoneSkin', i === 0 ? 'the length of block' : 'the height of block', v, 0.001, one ? 1000 : 100))
    for (const key of ['joint', 'mortar'] as const) if (options[key] !== undefined && (kind === 'concrete' || one)) throw new Error(`stoneSkin: there is a ${key}, and ${one ? 'one piece' : 'concrete'} has no joints. Leave ${key} out`)
    if (options.lime !== undefined && kind !== 'brick') throw new Error(`stoneSkin: lime is for brick, and this is ${kind}. Leave lime out`)
    const joint = within('stoneSkin', 'joint', options.joint ?? Math.min(JOINT[kind], block[1] * 0.2), 0, Math.min(block[0]!, block[1]!) * 0.5)
    return definePart({
        name: 'stoneSkin', kind: 'skin', gives: ['relief'],
        uniforms: { tint: colorOf('stoneSkin', 'color', options.color ?? COLORS[kind]), mortar: colorOf('stoneSkin', 'mortar', options.mortar ?? MORTAR[kind]) },
        glsl: `${ground}
        const bool ONE = ${one};
        const vec2 BLOCK = vec2(${glsl(block[0]!)}, ${glsl(block[1]!)});
        const float JOINT = ${glsl(joint)}, AGE = ${glsl(within('stoneSkin', 'age', options.age ?? 0.4, 0, 1))}, WET = ${glsl(within('stoneSkin', 'wet', options.wet ?? 0, 0, 1))}, LIME = ${glsl(within('stoneSkin', 'lime', options.lime ?? 0, 0, 1))};
        // A place on the side of a thing that looks to m: along the courses and up, and the two ways of them.
        vec2 face(vec3 q, vec3 m, out vec3 x, out vec3 y) {
            vec3 a = abs(m);
            x = a.x > a.y && a.x >= a.z ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
            y = a.z > a.x && a.z > a.y ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
            return vec2(dot(q, x), dot(q, y));
        }
        struct Cell { vec2 id; vec2 e; vec2 f; };
        // The block that a place is in: its number, how far its edges are, and the place in it, from -0.5 to 0.5.
        Cell cellAt(vec2 u, float shift) {
            vec2 g = u / BLOCK + (ONE ? 0.5 : 0.0);
            float row = floor(g.y);
            g.x += 0.5 * mod(row, 2.0) + shift * (hash(vec2(row, 3.7)) - 0.5);
            vec2 f = fract(g) - 0.5;
            return Cell(vec2(floor(g.x), row), (0.5 - abs(f)) * BLOCK - 0.5 * JOINT, f);
        }
        // Three random numbers of a block. Where a block is finer than a pixel, all blocks are the same.
        // How much of a place is block and not joint. Where a joint is much finer than a pixel, each place has some of both.
        float inBlock(float edge, float soft, float w) { float f = smoothstep(-soft - w, soft + w, edge); return mix((1.0 - JOINT / BLOCK.x) * (1.0 - JOINT / BLOCK.y), f, seen_(0.6 * BLOCK.y, w)); }
        vec3 own3(vec2 id, float k, vec3 o, float w) { return mix(vec3(0.5), hash3(vec3(id, k) + floor(o * 9.0)), seen_(0.7 * BLOCK.y, w)); }
        ${KINDS[kind]}
        // How deep the face is under the form of a thing that looks to n there, in its units.
        float relief(vec3 p, vec3 n) { vec3 x, y; vec2 u = face(p / SIZE, n, x, y); return -high(u, own(), 0.0003).x * SIZE; }
        // Water runs down in bands that join.
        float wetAt(vec3 p, vec3 o, float w) { return WET <= 0.0 ? 0.0 : smoothstep(0.10, 0.42, tile(vec3(p.xy * 4.0, p.z * 0.35) + o, w * 4.0).x + 0.45 * tile(vec3(p.xy * 17.0, p.z * 0.8) + o.zxy, w * 17.0).x + 0.65 * (WET - 0.45)); }
        Surface skin(vec3 p, float id, inout vec3 n) {
            vec3 q = p / SIZE, o = own(), x, y;
            vec2 u = face(q, n, x, y);
            // Water runs down a wall, and not on a floor. Its relief is no wall.
            float w = pixelOn(n), e = max(0.0006, 0.8 * w), upright = smoothstep(0.9, 0.75, abs(n.z));
            vec3 h = high(u, o, w), hx = high(u + vec2(e, 0.0), o, w), hy = high(u + vec2(0.0, e), o, w);
            vec2 slope = vec2(slopeOf(h.x, hx.x, e, 1.1), slopeOf(h.x, hy.x, e, 1.1));
            Surface s = look(q, u, h, n, x, y, o, w);
            n = normalize(n - (x * slope.x + y * slope.y) * BUMP);
            float wet = wetAt(q, o, w) * upright;
            s.color *= mix(1.0, 0.42, wet);
            s.rough = mix(s.rough, 0.14, 0.9 * wet);
            s.color = max(s.color, 0.004);
            s.rough = clamp(s.rough, 0.05, 0.97);
            return s;
        }`,
    })
}

/** For each kind: `high`, which gives how high the face is in meters, how much mortar is there, and one number more, and `look`. */
const KINDS: Record<'ashlar' | 'brick' | 'concrete' | 'tile', string> = {
    ashlar: `
        vec3 high(vec2 u, vec3 o, float w) {
            vec2 v = u + 0.0016 * vec2(tile(vec3(u * 9.0, 1.3) + o).y, tile(vec3(u * 9.0, 6.1) + o).y);
            Cell c = cellAt(v, 0.22);
            vec3 h = own3(c.id, 5.0, o, w);
            float edge = min(c.e.x, c.e.y), part_ = hash(vec3(c.id + 0.25 * sign(c.f), 11.0));
            // Each block has a face and a way of the chisel of its own.
            vec2 k = turn(u, 0.5 + 2.2 * h.y);
            vec4 big = tile(vec3(u * 2.2, h.x * 9.0) + o, w * 2.2), mid = tile(vec3(u * 9.0, h.x * 9.0) + o, w * 9.0), small = tile(vec3(u * 42.0, h.y * 9.0) + o, w * 42.0), cut = tile(vec3(k.x * 34.0, k.y * 5.0, h.z * 9.0) + o, w * 34.0);
            float face_ = 0.0050 * (h.x - 0.5) + 0.0060 * big.x + 0.0042 * mid.x + 0.0030 * cut.y * smoothstep(-0.3, 0.3, big.y + mid.x) + 0.0022 * small.x - 0.0035 * smoothstep(0.36, 0.48, small.z) * smoothstep(-0.1, 0.3, mid.y) * seen_(0.006, w) + 0.0013 * tile(vec3(u * 150.0, 4.0) + o, w * 150.0).x;
            // Edges are worn, and here and there one is broken.
            float worn = 0.006 + 0.010 * AGE * (0.5 + mid.y), chip = smoothstep(0.020, 0.0, edge + 0.010 * mid.y + 0.004 * small.y) * smoothstep(0.10, 0.45, tile(vec3(u * 4.5, 3.0) + o, w * 4.5).y + 0.5 * (AGE - 0.4));
            face_ -= 0.0070 * exp(-max(edge, 0.0) / worn) + 0.0100 * chip + 0.030 * smoothstep(0.012, -0.012, c.e.x * (0.5 + part_) + c.e.y - (0.025 + 0.050 * fract(part_ * 7.0)) + 0.012 * mid.y + 0.005 * small.y) * step(0.93 - 0.30 * AGE, part_);
            float in_ = inBlock(edge, 0.0015, w), bed = -0.0120 + 0.0040 * tile(vec3(u * 24.0, 2.5) + o, w * 24.0).x;
            return vec3(mix(bed, max(face_, bed), in_), 1.0 - in_, face_);
        }
        Surface look(vec3 q, vec2 u, vec3 h, vec3 n, vec3 x, vec3 y, vec3 o, float w) {
            vec3 b = own3(cellAt(u, 0.22).id, 8.0, o, w);
            vec4 stain = tile(q * vec3(0.9, 0.9, 0.5) + o, w * 0.9), mid = tile(q * 6.0 + o.zxy, w * 6.0), grit = tile(q * 70.0 + o.yzx, w * 70.0), fine_ = tile(q * 330.0 + o, w * 330.0);
            float light = 1.0 + 0.60 * stain.x + 0.46 * (b.x - 0.5) + 0.42 * mid.x + 0.46 * grit.x + 0.40 * fine_.x;
            vec3 c = tint * light * mix(vec3(1.0), vec3(1.06, 0.99, 0.88), b.y * 0.6 + 0.5 * stain.y);
            // Quartz is light, mica is dark, and the hollows keep dirt.
            c *= 1.0 + (0.32 * smoothstep(0.28, 0.5, fine_.w) - 0.38 * smoothstep(0.30, 0.5, fine_.y)) * seen_(0.0014, w);
            c *= mix(1.0, 0.50, smoothstep(0.001, -0.010, h.z) * 0.8);
            float run = tile(vec3(q.xy * 5.0, q.z * 0.45) + o, w * 5.0).x + 0.5 * tile(vec3(q.xy * 22.0, q.z * 1.1) + o, w * 22.0).x;
            c *= 1.0 - 0.75 * AGE * smoothstep(-0.02, 0.42, run);
            c = mix(c, c * vec3(0.62, 0.68, 0.48), 0.7 * AGE * smoothstep(0.05, 0.40, stain.y * 0.6 + mid.x - 0.1));
            vec3 m = mortar * (0.80 + 0.35 * mid.x + 0.40 * grit.x) * 0.50;
            c *= mix(1.0, 0.62, smoothstep(-0.0008, -0.0060, h.z));
            return surface(mix(c, m, h.y), 0.86 - 0.06 * mid.x);
        }`,
    brick: `
        vec2 wobble(vec2 u, vec3 o) { return u + 0.0016 * vec2(tile(vec3(u * 14.0, 1.3) + o).y, tile(vec3(u * 14.0, 6.1) + o).y) + 0.0009 * vec2(tile(vec3(u * 60.0, 1.3) + o).y, tile(vec3(u * 60.0, 6.1) + o).y); }
        vec3 high(vec2 u, vec3 o, float w) {
            vec2 v = wobble(u, o);
            Cell c = cellAt(v, 0.10);
            vec3 h = own3(c.id, 5.0, o, w);
            c.e -= 0.0022 * (h.xy - 0.4);
            float edge = min(c.e.x, c.e.y), lean = dot(h.yz - 0.5, c.f) * 0.006;
            vec4 mid = tile(vec3(u * 16.0, h.x * 9.0) + o, w * 16.0), small = tile(vec3(u * 75.0, h.y * 9.0) + o, w * 75.0), fine_ = tile(vec3(u * 300.0, 2.0) + o, w * 300.0);
            float chip = smoothstep(0.009, 0.0, edge + 0.005 * mid.y + 0.003 * small.y) * smoothstep(0.05, 0.40, mid.y + 0.4 * (AGE - 0.3));
            float face_ = 0.0022 * (h.x - 0.5) + lean + 0.0022 * mid.x + 0.0024 * small.x + 0.0015 * fine_.x - 0.0026 * exp(-max(edge, 0.0) / 0.0030) - 0.0045 * chip - 0.0040 * smoothstep(0.34, 0.46, small.z) * smoothstep(0.1, 0.4, mid.y);
            float in_ = inBlock(edge, 0.0012, w), bed = -0.0058 + 0.0036 * tile(vec3(u * 40.0, 2.5) + o, w * 40.0).x + 0.0014 * fine_.x;
            float at = mix(bed, max(face_, bed), in_);
            // Limewash is thick: it fills the joints, and it cracks and falls.
            if (LIME > 0.0) { float coat = tile(vec3(u * 1.4, 7.0) + o, w * 1.4).x + 0.45 * mid.x + 0.20 * small.x + 1.0 * (LIME - 0.45), on = past(-0.03, 0.03, coat, 0.2, w); at = mix(at, 0.62 * at + 0.0008 + 0.0006 * small.y, on); return vec3(at, 1.0 - in_, coat); }
            return vec3(at, 1.0 - in_, face_);
        }
        Surface look(vec3 q, vec2 u, vec3 h, vec3 n, vec3 x, vec3 y, vec3 o, float w) {
            vec2 v = wobble(u, o);
            vec3 b = own3(cellAt(v, 0.10).id, 8.0, o, w);
            vec4 stain = tile(q * vec3(1.3, 1.3, 0.8) + o, w * 1.3), mid = tile(q * vec3(11.0, 11.0, 22.0) + o.zxy, w * 22.0), grit = tile(q * 95.0 + o.yzx, w * 95.0), fine_ = tile(q * 380.0 + o, w * 380.0);
            // Each brick had a place of its own in the kiln.
            vec3 c = tint * mix(vec3(0.46, 0.44, 0.47), vec3(1.30, 1.28, 1.16), smoothstep(0.0, 1.0, b.x)) * mix(vec3(1.0), vec3(1.06, 1.16, 1.10), step(0.72, b.y) * b.z);
            c *= 1.0 + 0.50 * mid.x + 0.45 * grit.x + 0.40 * fine_.x;
            c = mix(c, tint * vec3(1.5, 1.45, 1.3), 0.45 * smoothstep(0.30, 0.50, fine_.w) * seen_(0.0016, w));
            c = mix(c, tint * 0.22, 0.75 * smoothstep(0.10, 0.45, mid.x + 0.4 * stain.y) * step(0.80, b.z));
            vec3 m = mortar * (0.80 + 0.45 * grit.x + 0.40 * fine_.x + 0.45 * stain.x + 0.30 * mid.y) * mix(1.0, 0.80, smoothstep(-0.0045, -0.0075, h.x));
            float run = tile(vec3(q.xy * 6.0, q.z * 0.5) + o, w * 6.0).x + 0.5 * tile(vec3(q.xy * 26.0, q.z * 1.2) + o, w * 26.0).x;
            c = mix(c, m, h.y);
            c *= 1.0 - 0.75 * AGE * smoothstep(-0.05, 0.45, run + 0.6 * stain.x);
            // Salt comes out of the wall as a white bloom.
            c = mix(c, vec3(0.62, 0.60, 0.56), 0.50 * AGE * smoothstep(0.16, 0.42, stain.x + 0.45 * grit.x + 0.3 * mid.y));
            float rough = 0.88;
            if (LIME > 0.0) {
                float on = past(-0.02, 0.02, h.z, 0.2, w), rim = smoothstep(-0.10, 0.0, h.z) * (1.0 - on) * seen_(0.1, w), crack = smoothstep(0.012 + 8.0 * w, 0.0, abs(tile(vec3(u * 5.0, 3.0) + 0.3 * mid.x + o, w * 5.0).y)) * smoothstep(0.0, 0.3, stain.y);
                vec3 lime = vec3(0.76, 0.745, 0.71) * (0.94 + 0.14 * stain.x + 0.10 * grit.x) * (1.0 - 0.30 * AGE * smoothstep(0.0, 0.45, run)) * (1.0 - 0.45 * crack * seen_(0.002, w));
                c = mix(c * (1.0 - 0.45 * rim), lime, on);
            }
            return surface(c, rough);
        }`,
    concrete: `
        vec3 high(vec2 u, vec3 o, float w) {
            float lift = floor(u.y / BLOCK.y + (ONE ? 0.5 : 0.0)), ly = ONE ? 9.0 : u.y - lift * BLOCK.y, bx = u.x / BLOCK.x + 0.37 * lift + (ONE ? 0.5 : 0.0), id = floor(bx), lx = (fract(bx) - 0.5) * BLOCK.x, seed = hash(vec2(id, lift) + floor(o.xy * 9.0)), edge = 0.5 * BLOCK.x - abs(lx);
            vec4 grain = tile(vec3(u.x * 26.0 + seed * 9.0, u.y * 1.3, seed * 7.0) + o, w * 26.0), small = tile(vec3(u * 38.0, 2.0) + o, w * 38.0), big = tile(vec3(u * 1.6, 5.0) + o, w * 1.6);
            // The boards left their steps, their grain, and a seam of paste between two of them.
            float at = 0.0040 * (seed - 0.5) * seen_(0.6 * BLOCK.x, w) + 0.0034 * grain.x + 0.0021 * tile(vec3(u.x * 90.0 + seed * 5.0, u.y * 3.0, seed) + o, w * 90.0).x + 0.0008 * small.x + 0.0030 * big.x + 0.0024 * smoothstep(0.0026, 0.0, edge) * smoothstep(-0.1, 0.3, big.y + grain.y * 0.4);
            // The line of a cast, the holes of the ties, and the holes of air.
            at -= 0.0045 * exp(-min(ly, BLOCK.y - ly) * 190.0);
            vec2 t = vec2(mod(u.x + 0.35, 1.2) - 0.6, mod(ly, 0.6) - 0.3);
            float r = length(t), tie = ONE ? 0.0 : smoothstep(0.0135, 0.0115, r) * step(0.5, BLOCK.y);
            float air = 0.9 * smoothstep(0.37, 0.43, tile(vec3(u * 17.0, 4.0) + o, w * 17.0).z - 0.04 + 0.16 * big.y) + 0.8 * smoothstep(0.36, 0.44, tile(vec3(u * 60.0, 8.0) + o, w * 60.0).z + 0.12 * big.y) * seen_(0.003, w);
            at -= (0.0120 * tie + 0.0040 * clamp(air, 0.0, 1.0)) * seen_(0.012, w);
            return vec3(at, (tie + 0.65 * clamp(air, 0.0, 1.0) * (1.0 - tie)) * seen_(0.012, w), seed);
        }
        Surface look(vec3 q, vec2 u, vec3 h, vec3 n, vec3 x, vec3 y, vec3 o, float w) {
            float lift = floor(u.y / BLOCK.y + (ONE ? 0.5 : 0.0)), ly = ONE ? 9.0 : u.y - lift * BLOCK.y, seed = h.z, lx = abs(fract(u.x / BLOCK.x + 0.37 * lift + (ONE ? 0.5 : 0.0)) - 0.5) * BLOCK.x;
            vec4 big = tile(vec3(u * 0.55, 5.0) + o, w * 0.55), mid = tile(vec3(u.x * 6.0, u.y * 2.2, seed * 5.0) + o, w * 6.0), grit = tile(q * 60.0 + o.yzx, w * 60.0), fine_ = tile(q * 260.0 + o, w * 260.0), grain = tile(vec3(u.x * 30.0 + seed * 9.0, u.y * 1.3, seed * 7.0) + o, w * 30.0);
            float tone = 1.0 + 0.30 * (seed - 0.5) * seen_(0.6 * BLOCK.x, w) + 0.50 * big.x + 0.34 * mid.x + 0.32 * grain.x + 0.22 * grit.x + 0.20 * fine_.x;
            // Lime and dirt run down it.
            float run = tile(vec3(u.x * 2.6, u.y * 0.14, 3.0) + o, w * 2.6).x + 0.5 * tile(vec3(u.x * 11.0, u.y * 0.35, 9.0) + o, w * 11.0).x, pale = tile(vec3(u.x * 5.0, u.y * 0.2, 14.0) + o, w * 5.0).x;
            tone *= 1.0 - 0.75 * AGE * smoothstep(-0.02, 0.42, run);
            tone += 0.22 * AGE * smoothstep(0.16, 0.45, pale);
            tone *= 1.0 - 0.10 * smoothstep(0.5 * BLOCK.x - 0.006, 0.5 * BLOCK.x, lx) * seen_(0.008, w) - 0.22 * seen_(0.02, w) * exp(-min(ly, BLOCK.y - ly) * 70.0);
            vec2 t = vec2(mod(u.x + 0.35, 1.2) - 0.6, mod(ly, 0.6) - 0.3);
            float tail = smoothstep(0.013, 0.0, abs(t.x) + 0.004 * grit.y) * step(t.y, 0.0) * exp(t.y * 4.0) * (ONE ? 0.0 : step(0.5, BLOCK.y));
            vec3 c = tint * tone * mix(vec3(1.0, 0.985, 0.955), vec3(0.965, 0.99, 1.01), 0.5 + 0.8 * big.y);
            c = mix(c, c * vec3(0.66, 0.50, 0.36), 0.55 * tail * AGE);
            return surface(c * (1.0 - 0.78 * clamp(h.y, 0.0, 1.0)), 0.87 - 0.10 * smoothstep(0.1, 0.4, big.y));
        }`,
    tile: `
        vec3 high(vec2 u, vec3 o, float w) {
            Cell c = cellAt(u, 0.0);
            vec3 h = own3(c.id, 5.0, o, w);
            float edge = min(c.e.x, c.e.y) - 0.0005 * (h.x - 0.5), in_ = inBlock(edge, 0.0006, 0.7 * w);
            vec4 wave = tile(vec3(u * 13.0, h.z * 9.0) + o, w * 13.0), grain = tile(vec3(u * 170.0, 2.0) + o, w * 170.0);
            // No tile lies quite flat, and the glaze is thin at its round edge.
            float lean = dot(h.xy - 0.5, c.f * BLOCK) * 0.040, pillow = -0.0016 * exp(-max(edge, 0.0) / 0.0022), chip = smoothstep(0.004, 0.0, edge + 0.0025 * wave.w) * smoothstep(0.30, 0.55, wave.y + 0.6 * (AGE - 0.4));
            float at = 0.0008 * (h.z - 0.5) + lean + pillow + 0.00050 * wave.x + 0.00016 * tile(vec3(u * 40.0, 3.0) + o, w * 40.0).y - 0.0013 * chip;
            return vec3(mix(-0.0020 + 0.0005 * grain.x, at, in_), 1.0 - in_, chip);
        }
        Surface look(vec3 q, vec2 u, vec3 h, vec3 n, vec3 x, vec3 y, vec3 o, float w) {
            Cell k = cellAt(u, 0.0);
            vec3 b = own3(k.id, 8.0, o, w);
            float edge = min(k.e.x, k.e.y);
            vec4 stain = tile(q * vec3(1.2, 1.2, 0.7) + o, w * 1.2), mid = tile(q * 14.0 + b.x * 9.0 + o.zxy, w * 14.0), grit = tile(q * 120.0 + o.yzx, w * 120.0);
            // The glaze runs to the edges: it is deeper in its middle, and each tile came from the kiln a little other.
            vec3 c = tint * (0.95 + 0.14 * (b.x - 0.5) + 0.06 * mid.x) * mix(vec3(1.0), vec3(1.03, 1.0, 0.93), b.y);
            c = mix(c, mix(tint, vec3(0.78, 0.75, 0.68), 0.45), 0.55 * exp(-max(edge, 0.0) / 0.0018) * seen_(0.004, w));
            // Hair cracks in the glaze, with the dirt of years in them.
            float craze = smoothstep(0.030 + 20.0 * w, 0.0, tile(q * 24.0 + 0.10 * grit.ywx + b.z * 9.0, w * 24.0).z) * step(0.45, b.z) * AGE * seen_(0.004, w);
            c *= 1.0 - 0.35 * craze;
            c = mix(c, vec3(0.40, 0.28, 0.20) * (1.0 + grit.x), h.z);
            vec3 m = mortar * (0.85 + 0.35 * grit.x + 0.5 * stain.x) * mix(1.0, 0.62, AGE);
            float run = tile(vec3(q.xy * 6.0, q.z * 0.5) + o, w * 6.0).x;
            c *= 1.0 - 0.16 * AGE * smoothstep(0.05, 0.45, run + 0.4 * stain.x);
            return surface(mix(c, m, h.y), mix(0.09 + 0.10 * AGE * smoothstep(0.0, 0.4, stain.x + 0.4 * mid.x) + 0.5 * h.z + 0.24 * (1.0 - seen_(0.02, w)), 0.9, h.y));
        }`,
}
