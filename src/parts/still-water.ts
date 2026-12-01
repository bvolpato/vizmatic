/** Still water in fog, with the sun or the moon behind it. */
import { definePart, type HourLight, type Hours, type ShaderPart, type Value } from '../stage'
import { colorOf, fromHours, hoursOf, known, moving, oneOf, pale, within, type Moving, type Vec3 } from './options'

export interface StillWaterOptions {
    /** The light: a name, or hours() for a light that changes. Defaults to 'white': the sun of a morning behind fog. */
    light?: 'white' | 'gold' | 'grey' | 'night' | Hours
    /** How thick the fog is, from 0, which is clear air, to 3. Defaults to 1, where a person is grey at 30 meters. */
    fog?: Moving<number> | Value
    /** How much the water moves, from 0, which is a mirror, to 1. Defaults to 0.25. */
    swell?: Moving<number> | Value
    /** The way to the sun, or to the moon. Defaults to a place behind the middle. */
    sun?: Vec3
    /** The color that the water has where one looks down into it. Defaults to that of the light. */
    water?: string
}

const KEYS: readonly (keyof StillWaterOptions)[] = ['light', 'fog', 'swell', 'sun', 'water']
/** The light of each: the fog away from the sun and above, the wide and the narrow light around the sun, the sun itself, and how wide each of the two is. */
const LIGHT = {
    white: { low: [0.20, 0.225, 0.245], high: [0.36, 0.40, 0.43], wide: [0.50, 0.49, 0.47], near: [0.95, 0.90, 0.80], disc: 0, sun: [0.62, 0.58, 0.52], way: [-0.52, 0.80, 0.30], focus: [2.6, 12], water: '#18272a' },
    gold: { low: [0.115, 0.120, 0.145], high: [0.17, 0.20, 0.27], wide: [0.62, 0.34, 0.15], near: [1.9, 0.98, 0.34], disc: 7, sun: [2.6, 1.5, 0.62], way: [0.34, 0.92, 0.135], focus: [3.2, 34], water: '#141d20' },
    grey: { low: [0.19, 0.205, 0.22], high: [0.36, 0.385, 0.405], wide: [0.13, 0.13, 0.125], near: [0.04, 0.04, 0.04], disc: 0, sun: [0.08, 0.08, 0.08], way: [0.2, 0.6, 0.75], focus: [1.2, 5], water: '#17221f' },
    night: { low: [0.0060, 0.0105, 0.019], high: [0.0050, 0.0095, 0.022], wide: [0.022, 0.031, 0.045], near: [0.10, 0.115, 0.135], disc: 9, sun: [0.26, 0.32, 0.42], way: [0.26, 0.94, 0.20], focus: [7, 90], water: '#03080b' },
} as const

/**
 * Still water to the horizon, in fog that has the light of the sun in it, and mirrors all that stands in it. The water is at z = 0. With
 * something dark near the camera, the fog has a depth.
 */
export function stillWater(options: StillWaterOptions = {}): ShaderPart {
    known('stillWater', options, KEYS)
    const day = hoursOf('stillWater', options.light), light = LIGHT[day ? 'white' : oneOf('stillWater', 'light', options.light ?? 'white', ['white', 'gold', 'grey', 'night'])], way = options.sun ?? light.way, n = Math.hypot(...way)
    if (!Array.isArray(way) || way.length !== 3 || !(n > 0) || !way.every((v) => typeof v === 'number' && Number.isFinite(v))) throw new Error(`stillWater: sun is ${JSON.stringify(way)}. Give the way to it, such as [0.3, 0.9, 0.3]`)
    if (options.water !== undefined) colorOf('stillWater', 'water', options.water)
    within('stillWater', 'the height of the sun', way[2]! / n, 0.02, 1)
    /** What the hours give: the fog away from the sun, the one above, and the light around the sun. The sun has its own place, or that of the hours. */
    const ofHours = (by: Hours) => {
        const of = (make: (h: HourLight) => Vec3) => fromHours(by, make)
        return { low: of((h) => pale(h.low, 0.62, 0.9)), high: of((h) => pale(h.sky, 0.62, 0.9).map((v, i) => v + 0.26 * h.low[i]!) as unknown as Vec3), wide: of((h) => pale(h.sun, 0.13, 0.9)), narrow: of((h) => pale(h.sun, 0.46, 1)), sunLight: of((h) => pale(h.sun, 0.32, 1)), focus_: [2.8, 18], disc: 4, ...(options.sun ? {} : { sunWay: fromHours(by, (h) => { const [x, y, z] = h.toSun, up = Math.max(z, 0.03), k = 1 / Math.hypot(x, y, up); return [x * k, y * k, up * k] as Vec3 }) }) }
    }
    return definePart({
        name: 'stillWater', kind: 'world', soft: options.light === 'gold' || options.light === 'night' ? 0.03 : 0.12, reach: 0.4,
        uniforms: {
            low: light.low, high: light.high, wide: light.wide, narrow: light.near, sunLight: light.sun, sunWay: way.map((v) => v / n), focus_: light.focus, disc: light.disc, deep: options.water ?? light.water,
            thick: moving('stillWater', 'fog', options.fog ?? (day ? fromHours(day, (h) => h.fog) : 1), 0, 3), swell: moving('stillWater', 'swell', options.swell ?? 0.25, 0, 1), ...(day ? ofHours(day) : {}),
        },
        gives: ['mist', 'lost', 'slope'],
        glsl: `
        // The fog in a direction: cool away from the sun, white or gold around it. A rough mirror sees it softer.
        vec3 mist(vec3 d, float soft) {
            float c = dot(d, sunWay), k = 1.0 + 6.0 * soft;
            vec3 l = mix(low, high, smoothstep(-0.25, 0.8, d.z));
            l += wide * exp((c - 1.0) * focus_.x / (1.0 + 1.5 * soft)) / (1.0 + 1.2 * soft);
            l += narrow * exp((c - 1.0) * focus_.y / (k * k)) / (1.0 + 4.0 * soft);
            return l;
        }
        // Where the fog is thin, the disc of the sun is in it. It is behind all of the fog.
        vec3 sky(vec3 d, float soft) {
            float s = length(cross(d, sunWay)), r = 0.017, round_ = smoothstep(r * 1.06 + soft * 0.3, r * 0.92 - soft * 0.2, s) / (1.0 + 60.0 * soft);
            return mist(d, soft) + (dot(d, sunWay) > 0.0 ? narrow.r * mix(vec3(1.0, 0.80, 0.46), vec3(1.0), ${options.light === 'night' ? '0.9' : '0.0'}) * disc * exp(-0.5 * thick) * round_ * ${options.light === 'night' ? '(0.75 + 0.9 * tile(d * 34.0).x)' : '1.0'} : vec3(0.0));
        }
        // The sun on water that is not flat is a way of light: narrow to its sides, and long to the eye.
        vec3 glitter(vec3 d) {
            vec2 to = normalize(sunWay.xy);
            float wide_ = 0.35 + 2.6 * swell, side_ = (d.x * to.y - d.y * to.x) / (0.016 + 0.010 * wide_), up = (d.z - sunWay.z) / (0.085 * wide_);
            return dot(d.xy, to) > 0.0 ? sunLight * 2.2 * exp(-side_ * side_ - up * up) : vec3(0.0);
        }
        // The water is darker than the sky that it mirrors. What the water itself mirrors has the way of light in it, so that a thing hides it.
        vec3 env(vec3 p, vec3 d, float rough) {
            float in_ = smoothstep(0.5 * rough, -0.5 * rough - 0.002, d.z);
            vec3 c = sky(normalize(mix(d, vec3(d.xy, abs(d.z)), in_)), rough) * mix(1.0, 0.30 + 0.45 * pow(1.0 - min(abs(d.z), 1.0), 3.0), in_);
            return p.z < 0.001 && rough < 0.03 ? c + glitter(d) : c;
        }
        vec3 toSun(vec3 p) { return sunWay; }
        vec3 sun(vec3 p) { return sunLight; }
        vec3 fill(vec3 p, vec3 n) { return env(p, normalize(n + vec3(0.0, 0.0, 0.12)), 1.0) * (0.62 + 0.10 * n.z); }
        float meet(Ray r) { return r.direction.z < -1e-5 && r.origin.z > 0.0 ? -r.origin.z / r.direction.z : -1.0; }
        // How steep the water is: a long swell, and small wind that comes and goes over it.
        vec2 slope(vec2 p, float w) {
            float t = time;
            vec4 a = tile(vec3(p * 0.16 + vec2(0.02, 0.05) * t, t * 0.035), w * 0.16), b = tile(vec3(p.yx * 0.75 + vec2(-0.06, 0.04) * t, 4.0 + t * 0.10), w * 0.75), c = tile(vec3(p * vec2(2.6, 3.4) + vec2(0.10, 0.16) * t, 9.0 + t * 0.22), w * 3.4);
            float wind = smoothstep(-0.15, 0.35, tile(vec3(p * 0.045 + 0.02 * t, 2.0), w * 0.045).x);
            return swell * (0.030 * a.yw + 0.042 * b.yw + (0.02 + 0.07 * wind) * c.yw);
        }
        // How much of a ray is lost in the fog. It lies thicker on the water, and it has puffs.
        float lost(vec3 o, vec3 d, float t) {
            float k = d.z * 0.9, on = 0.016 * exp(-max(o.z, 0.0) * 0.9) * (abs(k * t) < 1e-3 ? t : (1.0 - exp(clamp(-k * t, -40.0, 30.0))) / k);
            vec3 m = o + d * min(t * 0.55, 14.0);
            float puff = 1.0 + 1.4 * tile(vec3(m.xy * 0.13 + vec2(time * 0.03, 0.0), m.z * 0.3)).x + 0.7 * tile(vec3(m.xy * 0.4 + vec2(time * 0.05, 4.0), m.z * 0.7)).x;
            return 1.0 - exp(-thick * max(0.25, puff) * (0.014 * t + max(on, 0.0)));
        }
        vec3 ground(Ray r, float t, float open, out vec3 mirror, out float shine) {
            vec3 p = r.origin + r.direction * t, v = -r.direction;
            float w = footprint(t) / max(v.z, 0.05);
            vec2 s = slope(p.xy, w);
            vec3 n = normalize(vec3(-s, 1.0));
            mirror = reflect(r.direction, n);
            mirror.z = abs(mirror.z) + 0.001;
            mirror = normalize(mirror);
            float c = clamp(dot(n, v), 0.0, 1.0);
            shine = 0.022 + 0.978 * pow(1.0 - c, 5.0);
            vec3 under = deep * (0.35 + 0.65 * contact(p, vec3(0.0, 0.0, 1.0), 0.3)) * (low + high * 0.8 + sunLight * 0.12 * open);
            return under * (1.0 - shine);
        }
        // The fog has no disc of the sun in it: that is behind it, and a thing hides it.
        vec4 air(Ray r, float t) { float k = lost(r.origin, r.direction, t); return vec4(mist(normalize(vec3(r.direction.xy, max(r.direction.z, 0.0))), 0.0) * k, 1.0 - k); }`,
    })
}
