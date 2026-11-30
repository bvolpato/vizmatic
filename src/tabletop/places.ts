/** The places of the library: the ground, the light, and what is around. A film can write its own. */
import { letters, Node, parseSvgPath, polyPath, type ShaderOptions, type ShaderShape, type Vec } from '../stage'
import type { TableLight, TableSkin } from './looks'

/**
 * A place. Its `glsl` has some of these functions, and what it leaves out has a default:
 * `float placeMap(vec3 p)`: what stands around, as a distance. `Surface placeSkin(vec3 p, inout vec3 n, float wide)`: what it is made of.
 * `float placeGround(vec3 p)`: the ground, in place of a plane. `Surface placeFloor(vec3 p, inout vec3 n, float wide)`: its surface.
 * `vec4 placeCards(vec3 p, vec3 d, float t)`: flat pictures of what stands far behind or near the lens, nearer than t, with how much of it there is in a.
 * `vec3 placeSky(vec3 p, vec3 d, float rough)`: what is seen in the direction d where nothing is, also by a mirror. `float placeSun(vec3 p)`: how much of the sun comes to a place.
 * `vec4 placeAir(vec3 p, vec3 d, float t)`: the light of the air on the way t in rgb, and what is left of the light behind it in a.
 */
export interface TablePlace {
    name: string
    /** The ground is pale, with dark print on it. */
    pale: boolean
    /** The surface of the ground, where the GLSL has no placeFloor. */
    ground: TableSkin
    /** The lights by their names. The first one is the default. */
    lights: Readonly<Record<string, TableLight>>
    /** How much the ground is a mirror, from 0 to 1. Defaults to 0. */
    mirror?: number
    /** The boxes that what stands around is in: two corners each, with x from the middle of the picture. What is outside is not looked at, so tight boxes are fast. Defaults to all. */
    boxes?: readonly (readonly [low: readonly [number, number, number], high: readonly [number, number, number]])[]
    /** The lamp has a shade, so that its light has soft shadows and falls off. Defaults to false. */
    shade?: boolean
    glsl?: string
    uniforms?: ShaderOptions['uniforms']
    textures?: ShaderOptions['textures']
    /** Exposure, the dark of the corners, grain and glare of the film. */
    film: { exposure: number; vignette: number; grain: number; glare: number }
}

/** A branch before the window, as a shape: its shadow lies on the table. */
export function branch(): ShaderShape {
    const g = new Node(), rnd = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }, stem: Vec[] = Array.from({ length: 20 }, (_, i) => [i * 34 - 320, -60 * Math.sin(i / 19 * 1.9) + i * 9])
    g.add(new Node(polyPath(stem)).stroke('#000000', 12))
    for (let i = 1; i < 20; i++) for (const side of [-1, 1]) {
        const [x, y] = stem[i]!, k = 0.8 + 0.5 * rnd(i * 2 + side)
        g.add(new Node(parseSvgPath('M0 0C40 -46 120 -46 170 0C120 40 44 34 0 0Z')).fill('#000000').set('sx', k).set('sy', k * (0.7 + 0.4 * rnd(i * 7))).set('rotation', side * (0.75 + 0.5 * rnd(i * 5 + side)) + 0.25).at(x, y))
    }
    return letters(g, { size: 4.2, detail: 768 })
}

/** Shapes of things that stand far behind, as flat pictures: they are always out of focus. */
const CARDS = `
float vessel(vec2 p, float r, float h, float neck) { float z = clamp(p.y / h, 0.0, 1.0), w = r * mix(0.72 + 0.28 * sin(z * 2.6 + 0.4), neck, smoothstep(0.62, 0.95, z)); return max(abs(p.x) - w, abs(p.y - 0.5 * h) - 0.5 * h); }
float leafOf(vec2 p, float size, float angle) { p = turn(p, angle); float k = clamp(p.x / size, 0.0, 1.0); return max(abs(p.y - 0.12 * p.x * p.x / size) - size * 0.22 * sin(3.14159 * pow(k, 0.8)), max(-p.x, p.x - size)); }
float boxOf(vec2 p, vec2 at, vec2 half_) { vec2 q = abs(p - at) - half_; return max(q.x, q.y); }
// Where a ray meets a wall of pictures at y, and how far that is. What is far is more out of focus than the lens makes it.
bool cardAt(vec3 p, vec3 d, float y, float t, out vec2 u) { float k = (y - p.y) / d.y; vec3 q = p + d * k + farBlur(vec3(0.0, y, 0.0)); u = vec2(repeat(q.x, PLACE), q.z); return d.y > 0.01 && k > 0.0 && k < t + 1.5 && q.z > -1.2; }
void over_(inout vec4 c, vec3 color, float d) { float a = smoothstep(0.02, -0.02, d); c = vec4(mix(c.rgb, color, a), max(c.a, a)); }
`

/** A studio of fine plaster beside a window with leaves: a day from morning to dusk, and a night by the light of the machine. */
export const daylight: TablePlace = {
    name: 'daylight', pale: true, ground: { color: '#aeaba5', grain: 'plaster', rough: 0.5, gloss: 0.10 }, mirror: 0.07,
    lights: {
        noon: { sun: [-0.52, -0.22, 0.72], light: [5.1, 4.85, 4.4], sky: [0.20, 0.26, 0.37], room: [0.80, 0.81, 0.85] },
        morning: { sun: [0.66, 0.10, 0.50], light: [5.4, 4.2, 2.95], sky: [0.14, 0.19, 0.29], room: [0.58, 0.57, 0.60] },
        afternoon: { sun: [-0.66, -0.20, 0.60], light: [5.2, 4.5, 3.5], sky: [0.18, 0.22, 0.30], room: [0.74, 0.69, 0.65] },
        gold: { sun: [0.83, -0.18, 0.46], light: [5.4, 3.7, 2.05], sky: [0.22, 0.26, 0.43], room: [0.80, 0.74, 0.76] },
        dusk: { sun: [0.88, -0.14, 0.38], light: [0, 0, 0], sky: [0.11, 0.17, 0.38], room: [0.29, 0.36, 0.63], lamp: [4.0, 2.75, 1.6], lampAt: [-2.4, -2.2, 6.6], pool: 9.4, pane: [0.15, 0.26, 0.56] },
        night: { sun: [-0.80, 0.28, 0.42], light: [0.10, 0.12, 0.17], sky: [0.028, 0.040, 0.078], room: [0.095, 0.112, 0.17], lamp: [0.20, 0.22, 0.27], lampAt: [-2.4, -2.2, 6.6], pool: 9.4, dark: 1, glow: 2.6 },
        open: { sun: [-0.50, -0.36, 0.80], light: [5.4, 5.15, 4.6], sky: [0.28, 0.33, 0.39], room: [1.05, 1.02, 0.97], open: 1 },
    },
    textures: { leaf: () => leafShape() },
    glsl: `${CARDS}
    // The sun comes through windows that stand along the table. A branch is before it, and it stirs. Far from the window the light is weaker.
    float placeSun(vec3 p) {
        vec3 l = toSun;
        vec2 g = p.xy - l.xy * (p.z / max(l.z, 0.05));
        float vx = abs(repeat(g.x + 0.31 * g.y - 5.4, PLACE)), hy = abs(repeat(g.y - 0.30 * g.x - 0.6, 5.88));
        float bars = mix(1.0, smoothstep(-0.5, 0.5, vx - 0.24), 0.75) * mix(1.0, smoothstep(-0.5, 0.5, hy - 0.16), 0.5), edge = max(g.y - 6.6 - 0.5 * sin(g.x * 0.32057 + 0.9), -g.y - 13.5);
        vec2 sway = vec2(0.09 * sin(time * 0.9), 0.06 * sin(time * 1.31 + 1.0)), b = vec2(repeat(g.x - 8.6, PLACE), g.y - 6.0), b2 = vec2(repeat(g.x - 6.2, PLACE), g.y + 7.0);
        bars *= 1.0 - 0.8 * smoothstep(0.26, -0.20, leaf(turn(b + sway * (0.4 + 0.2 * b.x), 0.40 + 0.02 * sin(time * 0.7)) / 1.3) * 1.3);
        bars *= 1.0 - 0.8 * smoothstep(0.30, -0.22, leaf(turn(b2 + sway.yx * (0.3 - 0.2 * b2.x), 2.9 + 0.02 * sin(time * 0.8 + 2.0)) / 1.2) * 1.2);
        // The hot side and the dark side.
        float side = 0.80 + 0.20 * cos(6.28318 * (g.x * sign(-l.x) + 4.5) / PLACE);
        return mix((0.30 + 0.70 * bars) * (0.10 + 0.90 * smoothstep(1.0, -1.0, edge)) * side, 1.0, OPEN);
    }
    // The table ends behind the things. Behind it stand a vessel, books and a plant.
    float placeGround(vec3 p) { vec2 e = vec2(p.z, p.y - 9.4) + 0.3; return min(max(e.x, e.y), 0.0) + length(max(e, 0.0)) - 0.3; }
    vec4 placeCards(vec3 p, vec3 d, float t) {
        vec4 c = vec4(0.0);
        vec2 u;
        vec3 day = ROOM + SUN * 0.10;
        if (cardAt(p, d, 8.4, t, u) && u.y < 5.4) {
            float lit = smoothstep(1.2, -1.2, u.x - 7.2);
            for (int i = 0; i < 7; i++) over_(c, mix(vec3(0.02, 0.05, 0.015), vec3(0.09, 0.16, 0.05), hash(float(i))) * day, leafOf(u - vec2(7.2, 2.1), 1.7 + 0.5 * hash(float(i) + 3.0), -0.35 - 0.42 * float(i)));
            over_(c, vec3(0.46, 0.44, 0.42) * day * mix(0.35, 1.1, lit), vessel(u - vec2(7.2, 0.0), 0.95, 2.3, 0.42));
            over_(c, mix(vec3(0.36, 0.05, 0.04), vec3(0.14), 0.0) * day, boxOf(u, vec2(-7.4, 0.22), vec2(1.5, 0.21)));
            over_(c, vec3(0.50, 0.46, 0.40) * day, boxOf(u, vec2(-7.2, 0.64), vec2(1.4, 0.20)));
            over_(c, vec3(0.05, 0.09, 0.22) * day, boxOf(u, vec2(-7.5, 1.06), vec2(1.2, 0.20)));
            over_(c, vec3(0.08, 0.14, 0.17) * day, vessel(u - vec2(-4.7, 0.0), 0.42, 1.8, 0.6));
        }
        vec2 near_;
        if (cardAt(p, d, -10.0, t, near_) && near_.y < 4.0 && near_.x > 4.0) for (int i = 0; i < 4; i++) over_(c, vec3(0.02, 0.045, 0.015) * day, leafOf(near_ - vec2(11.0, -0.2), 3.0, -1.75 - 0.36 * float(i)));
        return c;
    }
    // A wall, and at its left a tall window with the light of the sky. Under it is the dark of the room.
    vec3 placeSky(vec3 p, vec3 d, float rough) {
        float soft = 0.35 + 5.0 * rough;
        vec3 c = (d.z < 0.0 ? vec3(0.34, 0.33, 0.32) : mix(vec3(0.40, 0.40, 0.42), vec3(0.30, 0.34, 0.41), smoothstep(0.0, 0.75, d.z))) * (0.5 + 0.5 * smoothstep(0.6, -0.6, d.x));
        if (d.y > 0.05) {
            vec3 q = p + d * ((30.0 - p.y) / d.y);
            float x = q.x - p.x * 0.0;
            c = mix(vec3(0.66, 0.62, 0.56), vec3(0.20, 0.195, 0.20), smoothstep(-20.0, 20.0, q.x)) * smoothstep(-16.0, 2.0, q.z + 8.0);
            vec2 w = vec2(q.x + 9.0, q.z - 4.0), g = abs(repeat(w, vec2(5.2, 5.6))) - vec2(2.6, 2.8);
            c += vec3(2.5, 2.7, 3.0) * smoothstep(soft, -soft, max(abs(w.x) - 7.6, abs(w.y) - 8.4)) * smoothstep(0.08, -0.08, 0.16 + max(g.x, g.y));
            c += vec3(0.5, 0.40, 0.28) * smoothstep(soft + 2.0, 0.0, length(vec2(q.x - 17.0, q.z - 3.0)) - 1.6);
        }
        if (d.z > 0.1) { vec2 q = (p + d * ((16.0 - p.z) / d.z)).xy - vec2(-4.0, -6.0); c += vec3(3.0, 3.15, 3.4) * smoothstep(1.2 + soft, -1.2, max(abs(q.x) - 12.0, abs(q.y) - 2.6)); }
        if (d.x < -0.02) { vec2 w = (p + d * ((22.0 + p.x) / -d.x)).yz - vec2(-3.0, 11.0), g = abs(repeat(w, vec2(4.6, 5.2))) - 0.5 * vec2(4.6, 5.2); c += vec3(2.6, 2.8, 3.1) * smoothstep(soft + 0.2, -0.5, max(abs(w.x) - 9.0, abs(w.y) - 9.0)) * smoothstep(0.1, -0.1, 0.14 + max(g.x, g.y)); }
        return c * ROOM;
    }`,
    film: { exposure: 0.74, vignette: 0.24, grain: 0.025, glare: 0.03 },
}
let shape: ShaderShape | null = null
const leafShape = (): ShaderShape => (shape ??= branch())

/** A bench of dark slate in a workshop, with a warm lamp, shelves in the dark, and the blue of the evening in a window far away. */
export const workbench: TablePlace = {
    name: 'workbench', pale: false, ground: { color: '#151d23', grain: 'stone', rough: 0.85, gloss: 0 }, mirror: 0.05, shade: true,
    lights: {
        lamp: { sun: [0.6, 0.3, 0.6], light: [0, 0, 0], sky: [0.06, 0.08, 0.13], room: [0.26, 0.28, 0.34], lamp: [4.2, 3.2, 2.2], lampAt: [-3.6, -2.4, 7.6], pool: 13, dark: 1 },
        late: { sun: [0.6, 0.3, 0.6], light: [0, 0, 0], sky: [0.03, 0.045, 0.09], room: [0.12, 0.14, 0.2], lamp: [4.4, 2.9, 1.6], lampAt: [-3.6, -2.2, 5.4], pool: 6.6, dark: 1 },
        window: { sun: [0.72, 0.36, 0.52], light: [2.6, 2.5, 2.4], sky: [0.20, 0.25, 0.34], room: [0.55, 0.57, 0.62], lamp: [1.6, 1.15, 0.7], lampAt: [-4.4, -1.8, 7.6], pool: 10.5, dark: 0.8 },
    },
    glsl: `${CARDS}
    float placeSun(vec3 p) {
        vec2 g = p.xy - toSun.xy * (p.z / max(toSun.z, 0.05)), w = vec2(repeat(g.x + 0.25 * g.y - 2.0, PLACE), g.y + 0.2), h = abs(abs(w) - vec2(2.3, 2.1)) - vec2(2.05, 1.85);
        return mix(0.06 + 0.94 * smoothstep(0.5, -0.5, max(h.x, h.y)), 1.0, OPEN);
    }
    float placeGround(vec3 p) { vec2 e = vec2(p.z, p.y - 9.6) + 0.12; return min(max(e.x, e.y), 0.0) + length(max(e, 0.0)) - 0.12; }
    // Jars with brushes, a block of wood and a bottle at the far edge. A coil of rope near the lens.
    vec4 placeCards(vec3 p, vec3 d, float t) {
        vec4 c = vec4(0.0);
        vec2 u;
        vec3 day = ROOM + LAMP * 0.085;
        if (cardAt(p, d, 8.6, t, u) && u.y < 4.6) {
            for (int i = 0; i < 5; i++) { vec2 w = turn(u - vec2(6.4 + 0.22 * float(i - 2), 1.2), 0.17 * float(i - 2)); over_(c, vec3(0.30, 0.17, 0.08) * day, abs(w.x) - 0.06 + step(2.2, w.y) * 9.0 + step(w.y, 0.0) * 9.0); over_(c, vec3(0.16, 0.09, 0.05) * day, length((w - vec2(0.0, 2.45)) / vec2(0.15, 0.42)) - 1.0); }
            over_(c, vec3(0.20, 0.21, 0.23) * day * mix(0.4, 1.3, smoothstep(0.9, -0.9, u.x - 6.4)), vessel(u - vec2(6.4, 0.0), 0.8, 1.7, 1.0));
            over_(c, vec3(0.17, 0.09, 0.045) * day, boxOf(u, vec2(-7.0, 0.6), vec2(1.5, 0.6)));
            over_(c, vec3(0.24, 0.14, 0.07) * day, boxOf(u, vec2(-7.2, 1.5), vec2(0.8, 0.28)));
            over_(c, vec3(0.03, 0.08, 0.05) * day, vessel(u - vec2(8.5, 0.0), 0.5, 2.8, 0.4));
        }
        vec2 near_;
        if (cardAt(p, d, -9.4, t, near_) && near_.y < 2.4 && near_.x < -4.0) { float coil = abs(length((near_ - vec2(-10.2, 0.0)) / vec2(1.7, 1.2)) - 0.8) - 0.22; over_(c, vec3(0.20, 0.14, 0.08) * day * (0.7 + 0.3 * sin(near_.x * 9.0)), coil); }
        return c;
    }
    // Shelves with books in the dark, some small lights, and a window with the blue of the evening.
    vec3 placeSky(vec3 p, vec3 d, float rough) {
        float soft = 0.1 + 4.0 * rough;
        vec3 c = ROOM * (d.z < 0.0 ? vec3(0.10, 0.10, 0.11) + LAMP * vec3(0.05, 0.045, 0.04) / max(ROOM, vec3(0.05)) : mix(vec3(0.34, 0.33, 0.34), vec3(0.10, 0.12, 0.17), smoothstep(0.0, 0.7, d.z))) * (0.7 + 0.5 * smoothstep(0.5, -0.8, d.x));
        if (d.y > 0.05) {
            vec3 q = p + d * ((24.0 - p.y) / d.y);
            float shelf = floor(q.z / 3.2), z = q.z - shelf * 3.2, book = floor(q.x / 0.52 + 7.0 * hash(shelf)), k = hash(vec2(book, shelf)), tall = 1.6 + 0.9 * k;
            vec3 spine = mix(mix(vec3(0.26, 0.09, 0.05), vec3(0.05, 0.10, 0.14), step(0.4, k)), vec3(0.30, 0.22, 0.12), step(0.75, k));
            vec3 wall = z < 0.16 ? vec3(0.12, 0.075, 0.04) : z < tall && k > 0.12 ? spine : vec3(0.02);
            c = wall * (LAMP * 0.15 * exp(-abs(repeat(q.x + 5.0, PLACE)) * 0.07) + ROOM * 0.40) * smoothstep(-9.0, 1.0, q.z + 2.0);
            // A window at the right, and lights on a string.
            vec2 w = vec2(q.x - 15.0, q.z - 6.0), g = abs(repeat(w, vec2(3.4, 4.4))) - vec2(1.7, 2.2);
            float in_ = smoothstep(soft + 0.1, -0.1, max(abs(w.x) - 5.0, abs(w.y) - 6.4));
            c = mix(c, vec3(0.06, 0.12, 0.30) * (rough > 0.03 ? 1.6 : 6.0) * (SKY.b + 0.05) / 0.17 * smoothstep(0.1, -0.1, 0.14 + max(g.x, g.y)), in_);
            vec2 b = vec2(repeat(q.x, 2.6), q.z - 7.4 + 0.5 * sin(q.x * 0.35));
            c += vec3(3.4, 1.8, 0.7) * smoothstep(0.26, 0.16, length(b)) * step(q.x, 9.0);
        }
        if (d.z > 0.05) { vec2 q = (p + d * ((lampAt.z - p.z) / d.z)).xy - lampAt.xy; c += LAMP * (1.5 * smoothstep(1.5 + soft, 0.9, length(q)) + 0.16 * exp(-dot(q, q) * 0.05)); }
        if (d.x > 0.05) { vec2 q = (p + d * ((20.0 - p.x) / d.x)).yz - vec2(3.0, 9.0), g = abs(repeat(q, vec2(4.0, 5.0))) - vec2(2.0, 2.5); c += SKY * 5.0 * smoothstep(0.6 + soft, -0.6, max(abs(q.x) - 6.0, abs(q.y) - 6.5)) * smoothstep(0.1, -0.1, 0.16 + max(g.x, g.y)); }
        return c;
    }`,
    film: { exposure: 0.9, vignette: 0.32, grain: 0.035, glare: 0.06 },
}

/** A long dark hall with a floor that mirrors, pillars that go away into mist, and cold light between them. The machine gives its own light. */
export const nightHall: TablePlace = {
    name: 'nightHall', pale: false, boxes: [[[-14, -4, 0], [-11, 150, 30]], [[11, -4, 0], [14, 150, 30]]], ground: { color: '#0d1219', grain: 'stone', rough: 0.45, gloss: 0 }, mirror: 0.16,
    lights: {
        moon: { sun: [0.80, 0.34, 0.50], light: [0.95, 1.25, 1.75], sky: [0.06, 0.085, 0.13], room: [0.16, 0.185, 0.23], dark: 1, glow: 1.9 },
        machine: { sun: [0.80, 0.34, 0.50], light: [0.10, 0.14, 0.22], sky: [0.02, 0.03, 0.05], room: [0.05, 0.062, 0.09], dark: 1, glow: 3.2 },
        dawn: { sun: [0.82, 0.30, 0.34], light: [3.0, 1.75, 0.95], sky: [0.07, 0.09, 0.16], room: [0.17, 0.17, 0.22], dark: 1, glow: 1.4 },
    },
    glsl: `
    // Light comes between the pillars at the right, and lies in long bars on the floor.
    float placeSun(vec3 p) {
        vec2 g = p.xy - toSun.xy * (p.z / max(toSun.z, 0.05));
        float y = repeat(g.y - 0.42 * g.x + 1.4, 6.4), bar = smoothstep(0.5, -0.5, abs(y) - 1.15);
        return mix(0.03 + 0.97 * bar * smoothstep(16.0, 2.0, abs(g.x + 2.0)), 1.0, OPEN);
    }
    // None is between the camera and the things.
    float pillar(vec3 p) { vec2 q = vec2(abs(repeat(p.x, PLACE * 2.0)) - 12.6, repeat(p.y - 5.0, 6.4)); return max(length(q) - 1.15 - 0.06 * cos(12.0 * atan(q.y, q.x)), max(-p.z, -4.0 - p.y)); }
    float placeMap(vec3 p) { return pillar(p); }
    Surface placeSkin(vec3 p, inout vec3 n, float wide) { return surface(vec3(0.10, 0.11, 0.125) * (1.0 + 0.4 * tile(p * 1.4, wide * 1.4).x), 0.6); }
    Surface placeFloor(vec3 p, inout vec3 n, float wide) {
        vec2 k = abs(repeat(p.xy, vec2(4.9, 6.4))) - vec2(2.45, 3.2);
        float joint = smoothstep(-0.02 - wide, 0.0, max(k.x, k.y));
        vec4 a = tile(p * 0.6, wide * 0.6), b = tile(p * 5.0, wide * 5.0);
        n = normalize(n + 0.012 * vec3(a.y, a.w, 0.0) + 0.006 * vec3(b.y, b.w, 0.0));
        return surface(vec3(0.018, 0.024, 0.034) * (1.0 + 0.5 * a.x) * (1.0 - 0.6 * joint), 0.35 + 0.2 * b.x);
    }
    vec3 placeSky(vec3 p, vec3 d, float rough) {
        // The far end of the hall: a tall cold gate, and mist.
        vec3 c = ROOM * mix(vec3(0.20, 0.23, 0.30), vec3(0.05), smoothstep(-0.1, 0.5, d.z));
        if (d.y > 0.02) {
            vec3 q = p + d * ((120.0 - p.y) / d.y);
            float gate = max(abs(q.x) - 9.0, q.z - 22.0 - sqrt(max(81.0 - q.x * q.x, 0.0)));
            c += (SUN * 0.55 + SKY * 2.0) * (smoothstep(3.0 + 30.0 * rough, -3.0, gate) + 0.5 * exp(-max(gate, 0.0) * 0.06));
        }
        float side = abs(d.x);
        if (side > 0.02) { float t = (13.0 - abs(p.x) * 0.0) / side; vec3 q = p + d * t; float y = abs(repeat(q.y - 1.8, 6.4)); c += (SUN * 0.16 + SKY * 0.7) * smoothstep(1.4 + 8.0 * rough, 0.6, y) * smoothstep(0.0, 3.0, q.z) * smoothstep(30.0, 8.0, q.z) * (d.x > 0.0 ? 1.0 : 0.35); }
        return c;
    }
    // Mist lies on the floor, and the far pillars go into it.
    vec4 placeAir(vec3 p, vec3 d, float t) {
        float near_ = max(distance(p, vec3(0.0)) - 14.0, 0.0), far_ = max(t - 30.0, 0.0) * step(0.0, 60.0 - t) + 30.0 * step(60.0, t);
        vec3 q = p + d * t;
        float low = exp(-max(q.z, 0.0) * 1.3) * (0.03 + 0.10 * tile(vec3(q.xy * 0.16 + vec2(time * 0.02, 0.0), time * 0.015)).x) * smoothstep(3.0, 14.0, length(q.xy));
        float a = clamp(1.0 - exp(-max(q.y - 6.0, 0.0) * 0.017) + max(low, 0.0), 0.0, 1.0);
        return vec4((SUN * 0.05 + ROOM * 0.22 + SKY * 0.35) * a, 1.0 - a);
    }`,
    film: { exposure: 1.15, vignette: 0.3, grain: 0.04, glare: 0.07 },
}

export const PLACES_BY_NAME: Readonly<Record<string, TablePlace>> = { daylight, workbench, nightHall }
