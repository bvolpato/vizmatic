/** A bright, quiet studio for things on a floor: a plaster wall, a soft floor, and a window at the side. */
import { definePart, type HourLight, type Hours, type ShaderPart } from '../stage'
import { colorOf, fromHours, hoursOf, known, oneOf, pale, within, type Vec3 } from './options'

export interface StudioOptions {
    /** The light: a name, or hours() for a light that changes. Defaults to 'day'. */
    light?: 'day' | 'evening' | Hours
    /** The color of the wall. Defaults to that of the light. */
    wall?: string
    /** The color of the floor. Defaults to that of the light. */
    floor?: string
    /** The side of the window. Defaults to 'left'. */
    side?: 'left' | 'right'
    /** How much sun comes through the window, from 0, which is an overcast day, to 1. Defaults to 1. */
    sun?: number
    /** How many panes the window has across and up. Defaults to [3, 4]. */
    panes?: readonly [number, number]
    /** How far the wall is behind the middle, in sizes of the room. Defaults to 1.5. */
    back?: number
    /** How much the floor mirrors, from 0, which is felt, to 1, which is polished stone. Defaults to 0.3. */
    gloss?: number
    /** How large the room is, as a factor, for things that are much larger or smaller than a hand. Defaults to 1. */
    size?: number
}

const KEYS: readonly (keyof StudioOptions)[] = ['light', 'wall', 'floor', 'side', 'sun', 'panes', 'back', 'gloss', 'size']
/** The light of each time of day: the way to the sun, its light, that of the sky in the window, and that of the room from above and from below. */
const LIGHT = {
    day: { to: [-0.76, -0.38, 0.53], sun: [1.72, 1.54, 1.31], sky: [1.60, 1.80, 2.05], above: [0.435, 0.462, 0.505], below: [0.30, 0.287, 0.270], wall: '#e1dad1', floor: '#ddd6cc', soft: 0.03 },
    evening: { to: [-0.84, -0.47, 0.27], sun: [2.5, 1.36, 0.60], sky: [0.50, 0.56, 0.84], above: [0.135, 0.14, 0.185], below: [0.13, 0.105, 0.10], wall: '#cdbbaa', floor: '#d4c4b2', soft: 0.026 },
} as const
/** How far the window is to the side, and half of its width and height. */
const AWAY = 2.6, HALF = [1.15, 1.45] as const
/** The way to the sun of an hour in a room: as high as the hour says, as far as it comes through the window, and through the side of the window onto the middle of the floor. The sun goes a little around the room with the hour. */
function throughWindow([x, y, z]: Vec3, side: number): Vec3 {
    const up = Math.min(Math.tan(43 * Math.PI / 180), Math.max(Math.tan(20 * Math.PI / 180), z / Math.max(1e-6, Math.hypot(x, y)))), back = -0.42 + 0.08 * Math.max(-1, Math.min(1, y)), long = Math.hypot(1, back), n = Math.hypot(1, back, up * long)
    return [-side / n, back / n, up * long / n]
}

/**
 * A bright studio: a plaster wall that goes over into a soft floor, and a window at the side. The sun comes through its panes, and
 * its sky lights what stands there, with shadows as soft as the window is large. Things are at the middle, some decimeters large.
 */
export function studio(options: StudioOptions = {}): ShaderPart {
    known('studio', options, KEYS)
    const day = hoursOf('studio', options.light), light = LIGHT[day ? 'day' : oneOf('studio', 'light', options.light ?? 'day', ['day', 'evening'])], side = oneOf('studio', 'side', options.side ?? 'left', ['left', 'right']) === 'left' ? 1 : -1
    const { wall = light.wall, floor = light.floor, panes = [3, 4] } = options, size = within('studio', 'size', options.size ?? 1, 0.01, 100), sun = within('studio', 'sun', options.sun ?? 1, 0, 1), back = within('studio', 'back', options.back ?? 1.5, 0.2, 50) * size
    colorOf('studio', 'wall', wall)
    colorOf('studio', 'floor', floor)
    if (!Array.isArray(panes) || panes.length !== 2) throw new Error(`studio: panes is ${JSON.stringify(panes)}. Give how many there are across and up, such as [2, 3]`)
    for (const n of panes) if (!Number.isInteger(n) || n < 1 || n > 12) throw new Error(`studio: panes is ${JSON.stringify(panes)}. Give whole numbers from 1 to 12`)
    const n = Math.hypot(...light.to), to = light.to.map((v) => v / n), far = AWAY / -to[0]!
    // The sun that comes through the middle of the window comes to the middle of the room.
    const middle = [to[1]! * far + 0.30, Math.max(to[2]! * far + 0.35, HALF[1] + 0.3)]
    /** What the hours give: the sun, the sky in the window, and the light of the room, which has less color than the sky. */
    const ofHours = (by: Hours) => {
        const of = (make: (h: HourLight) => Vec3) => fromHours(by, make)
        return { sunWay: of((h) => throughWindow(h.toSun, side)), sunLight: of((h) => h.sun.map((v) => v * sun * 0.85) as unknown as Vec3), skyLight: of((h) => pale(h.sky, 3.2 * (2.3 - 1.3 * sun), 0.6)), above: of((h) => pale(h.low, 0.40 * (1.35 - 0.35 * sun)).map((v, i) => v + pale(h.sky, 0.36, 0.5)[i]!) as unknown as Vec3), below: of((h) => pale(h.low, 0.44 * (1.35 - 0.35 * sun), 0.4)) }
    }
    return definePart({
        name: 'studio', kind: 'world', soft: light.soft, reach: 0.16 * size,
        uniforms: {
            wallColor: wall, floorColor: floor, sunWay: [to[0]! * side, to[1]!, to[2]!], sunLight: light.sun.map((v) => v * sun), // Without its sun, a day has more light of the sky.
            skyLight: light.sky.map((v) => v * (2.3 - 1.3 * sun)), above: light.above.map((v) => v * (1.35 - 0.35 * sun)), below: light.below.map((v) => v * (1.35 - 0.35 * sun)),
            win: [-AWAY * side * size, middle[0]! * size, middle[1]! * size], half_: [HALF[0] * size, HALF[1] * size], panes: [panes[0], panes[1]], bar: 0.07 * size, side, unit: size, back, cove: Math.min(0.45 * size, back * 0.6), gloss: within('studio', 'gloss', options.gloss ?? 0.3, 0, 1), softness: light.soft, ...(day ? ofHours(day) : {}),
        },
        gives: ['windowAt', 'patch'],
        glsl: `
        Window windowAt() { return window(win, vec3(0.0, half_.x, 0.0), vec3(0.0, 0.0, half_.y), skyLight, panes, bar); }
        // How much of one way the bars of the window cover, for light that is this soft.
        float bars(float u, float cell, float soft) { float d = abs(u - cell * floor(u / cell + 0.5)), b = 0.5 * bar; return max(0.0, min(d + soft, b) - max(d - soft, -b)) / (2.0 * soft); }
        // The sun on a place: the window and its bars, as soft as the sun is wide.
        float patch(vec3 p, float more) {
            float t = (win.x - p.x) / sunWay.x;
            if (t <= 0.0) return 0.0;
            vec2 q = (p + sunWay * t).yz - win.yz, cell = 2.0 * half_ / panes;
            float soft = 0.62 * softness * t + more + 0.004 * unit;
            vec2 in_ = smoothstep(vec2(-soft), vec2(soft), half_ - abs(q)), c = q + half_;
            return in_.x * in_.y * (1.0 - bars(c.x, cell.x, soft)) * (1.0 - bars(c.y, cell.y, soft));
        }
        vec3 toSun(vec3 p) { return sunWay; }
        vec3 sun(vec3 p) { return sunLight * patch(p, 0.0); }
        vec3 sunColor() { return sunLight; }
        // The light of the room on a side: the ceiling, the floor, and what the sunny floor and the wall give back.
        vec3 fill(vec3 p, vec3 n) {
            float up = 0.5 + 0.5 * n.z, low = exp(-max(p.z, 0.0) / (0.5 * unit)), near_ = exp(-max(back - p.y, 0.0) / (0.5 * unit));
            vec3 c = mix(below * (0.75 + 0.45 * low), above, up);
            // The side of the window is the brighter one.
            c *= 1.0 - 0.16 * n.x * side;
            c += sunLight * floorColor * 0.055 * max(0.0, -n.z * 0.8 + 0.35) * low;
            // Where the wall and the floor come together, each takes light from the other.
            return c * (1.0 - 0.20 * near_ * low) * mix(vec3(1.0), wallColor * 1.25, 0.25 * max(-n.y, 0.0));
        }
        // The window as a large light. Each sample looks at another place of it, so its shadows are as soft as they are.
        vec3 area(vec3 p, vec3 n, out vec3 to, out float far, out float soft) {
            to = win + vec3(0.0, half_ * (1.84 * vec2(random(13), random(14)) - 0.92)) - p;
            far = length(to);
            to /= far;
            far *= 0.98;
            soft = 0.045;
            return windowLight(windowAt(), p, n);
        }
        // The wall goes over into the floor on a quarter of a pipe.
        float meet(Ray r) {
            vec3 o = r.origin, d = r.direction;
            float best = -1.0, t = d.z < -1e-5 ? -o.z / d.z : -1.0;
            if (t > 0.0 && o.y + d.y * t < back - cove) best = t;
            t = d.y > 1e-5 ? (back - o.y) / d.y : -1.0;
            if (t > 0.0 && o.z + d.z * t > cove && (best < 0.0 || t < best)) best = t;
            vec2 q = o.yz - vec2(back - cove, cove), e = d.yz;
            float a = dot(e, e), b = dot(q, e), k = b * b - a * (dot(q, q) - cove * cove);
            if (k > 0.0 && a > 1e-8) {
                t = (-b + sqrt(k)) / a;
                vec2 h = q + e * t;
                if (t > 0.0 && h.x >= -1e-4 && h.y <= 1e-4 && (best < 0.0 || t < best)) best = t;
            }
            return best;
        }
        // What a mirror sees of the room: the floor, the wall, the ceiling, a pale wall across from the window, and the window.
        vec3 env(vec3 p, vec3 d, float rough) {
            float wide = 0.06 + rough, down = smoothstep(wide, -wide, d.z), behind = smoothstep(-0.35 - rough, 0.2 + rough, d.y), t = max(p.z, 0.01 * unit) / max(-d.z, 0.06);
            vec3 q = p + d * min(t, 2.5 * unit), w = p + d * min(max(back - p.y, 0.05 * unit) / max(d.y, 0.08), 4.0 * unit);
            float soft = 0.15 * unit + rough * 0.6 * unit;
            vec3 lowLight = floorColor * (below * 1.05 + 0.12 * skyLight + sunLight * sunWay.z * patch(vec3(q.xy, 0.0), soft));
            vec3 wallLight = wallColor * (0.8 * above + 0.12 * skyLight + sunLight * max(-sunWay.y, 0.0) * patch(w, soft));
            vec3 far_ = mix(vec3(1.0), wallColor * 1.25, 0.8) * mix(above * 0.95, above * 0.66, smoothstep(-0.2, 0.9, d.x * -side));
            // A card across from the window gives a soft light to the dark side.
            far_ += above * 0.55 * smoothstep(0.35, 0.95, d.x * side) * smoothstep(-0.3, 0.3, d.z);
            vec3 c = mix(mix(far_, wallLight, behind), above * 1.15, smoothstep(0.35, 0.95, d.z));
            c = mix(c, lowLight, down);
            return c + windowSeen(windowAt(), p, d, rough);
        }
        vec3 tone(float z) { return mix(floorColor, wallColor, smoothstep(0.0, 1.0, clamp(z / max(cove * 1.2, 0.02 * unit), 0.0, 1.0))); }
        Surface skin(vec3 p, float t, inout vec3 n) {
            vec2 q = p.yz - vec2(back - cove, cove);
            n = q.y > 0.0 ? vec3(0.0, -1.0, 0.0) : q.x < 0.0 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, normalize(-q));
            float wall_ = smoothstep(0.15, 0.85, -n.y), wide = footprint(t) / unit;
            vec3 u = p / unit, side_ = vec3(1.0, 0.0, 0.0), other = cross(n, side_);
            // Plaster has long soft waves from the hand, the ridges of a trowel, and grain. The floor has fine grain only.
            vec4 big = tile(u * 1.7 + 3.0, wide * 1.7), mid = tile(u * vec3(7.0, 7.0, 10.0), wide * 10.0), small = tile(u * 46.0, wide * 46.0), grain = tile(u * 190.0, wide * 190.0);
            vec2 g = wall_ * (0.045 * big.yw + 0.060 * mid.yw) + (0.015 + 0.035 * wall_) * small.yw * fine(t, 0.010 * unit) + 0.05 * grain.yw * fine(t, 0.003 * unit);
            n = normalize(n + side_ * g.x + other * g.y);
            vec3 c = tone(p.z) * (1.0 + 0.035 * big.x + wall_ * 0.07 * mid.x + 0.03 * small.x + 0.06 * grain.x);
            // The wall and the floor have no end: far behind all that stands there they go over into the light of the room, so that a view to the side has no edge.
            float most = max(3.6 * unit, 1.6 * back), far_ = smoothstep(most, 2.5 * most, length(p.xy)), rough = mix(mix(0.92, 0.26, gloss), 0.9, wall_);
            if (far_ <= 0.0) return surface(c, rough);
            return Surface(c * (1.0 - far_), mix(rough, 1.0, far_), far_, env(p + toEye * t, -toEye, 0.0) * far_);
        }`,
    })
}
