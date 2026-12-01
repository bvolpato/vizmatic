/** Thin smoke that folds while it rises: from a candle, a burnt edge, a cup. */
import { definePart, type ShaderPart } from '../stage'
import { airOf, isFlat, lightsOf, placeOf, placesIn, rnd, seconds, type Place, type Size } from './grains'
import { known, within, type Vec3 } from './options'

export interface SmokeWispsOptions {
    /** Where it rises: a point, or up to 8 points. Defaults to 0, 0, 0, and to a place low on the stage. */
    from?: Place | readonly Place[]
    /** When it starts, in seconds of the film. Defaults to long ago. */
    at?: number
    /** When no more rises. The last of it goes up and is gone. Defaults to never. */
    until?: number
    /** How high it goes, in units of the scene. Defaults to 0.5, and to 520 over the stage. */
    height?: number
    /** How wide it is where it starts, as a half. Defaults to a part of the height. */
    wide?: number
    /** How many seconds it takes to the top. Defaults to 3.5. */
    life?: number
    /** How thick it is, as a factor. Defaults to 1. */
    strength?: number
    /** The color of the smoke. Defaults to a grey that is a little blue. */
    colors?: string
    /** Where the wind takes the top of it, in units of the scene. */
    wind?: Place
    /** Another scatter. */
    seed?: number
}

const NAMES: readonly (keyof SmokeWispsOptions)[] = ['from', 'at', 'until', 'height', 'wide', 'life', 'strength', 'colors', 'wind', 'seed']
/** The sources of one part. */
const MOST = 8

/**
 * Thin smoke that folds while it rises: `smokeWisps({ from: [0, 0, 0.1] })`. It is three sheets behind each other for each source, so it costs little. It shows best
 * before something dark, with the light behind it.
 */
export function smokeWisps(options: SmokeWispsOptions = {}): ShaderPart {
    return make(options, null)
}

function make(options: SmokeWispsOptions, stage: Size | null): ShaderPart {
    known('smokeWisps', options, NAMES)
    const { seed = 1 } = options, froms = placesIn('smokeWisps', 'from', options.from ?? (stage ? [0, 0.3 * stage[1]] : [0, 0, 0])), flat = stage !== null || isFlat(Array.isArray(options.from) && Array.isArray(options.from[0]) ? options.from[0] : options.from)
    if (froms.length > MOST) throw new Error(`smokeWisps: from has ${froms.length} points, and ${MOST} are the most of one part. Give a second part for the other ones`)
    const height = within('smokeWisps', 'height', options.height ?? (flat ? 520 : 0.5), 1e-6, 1e6), wide = within('smokeWisps', 'wide', options.wide ?? 0.035 * height, 0, 1e6), life = within('smokeWisps', 'life', options.life ?? 3.5, 0.1, 100), strength = within('smokeWisps', 'strength', options.strength ?? 1, 0, 20), wind = placeOf('smokeWisps', 'wind', options.wind ?? [0, 0, 0])
    const at = options.at === undefined ? -1e4 : seconds('smokeWisps', 'at', options.at), until = options.until === undefined || options.until === Infinity ? Infinity : seconds('smokeWisps', 'until', options.until, at), [tint] = lightsOf('smokeWisps', 'colors', options.colors ?? '#b4bac4')
    /** How far the first of it is, how far the last of it is, in heights, and how far it has flowed. Where it is over, nothing moves. */
    const flow = (time: number): Vec3 => { const front = (time - at) / life, base = (time - until) / life; return !(front > 0) || base > 1.3 ? [0, 9, 0] : [Math.min(front, 9), Math.max(base, -1), (time % 600) / life] }
    return definePart(airOf({
        name: 'smokeWisps', kind: 'air',
        uniforms: { source: froms.map((p, i) => [...p, 7 * rnd(seed, i, 1) + seed]), flow, high: height, wide: wide / height, much: strength, tint: tint as readonly number[], wind: wind.map((v) => v / height) },
        glsl: `
        vec4 through(Ray r, float t) {
            vec3 sum = vec3(0.0);
            float left = 1.0;
            if (flow.y > 1.2 || much <= 0.0) return vec4(sum, left);
            for (int i = 0; i < sourceCount; i++) {
                vec4 from = source[i];
                vec3 look = vec3(eye.xy - from.xy, 0.0), n = length(look) > 1e-4 ? normalize(look) : vec3(0.0, -1.0, 0.0), side = cross(UP, n);
                vec3 day = vec3(-1.0), low = vec3(0.0);
                float see = 0.0, down = dot(r.direction, n);
                if (abs(down) < 0.02) continue;
                // Sheets across the way of the eye, the near one first.
                for (int k = 0; k < 3; k++) {
                    float s = dot(from.xyz + n * high * 0.05 * (1.0 - float(k)) - r.origin, n) / down;
                    if (s <= 0.0) continue;
                    vec3 p = r.origin + r.direction * s, q = (p - from.xyz) / high;
                    float h = q.z, x = dot(q - wind * h * abs(h), side);
                    if (h < -0.02 || h > 1.12 || abs(x) > 0.16 + wide * 2.0 + 0.35 * h) continue;
                    float w = wide + 0.11 * h * sqrt(max(h, 0.0)) + 0.05 * h, seed_ = from.w + 3.7 * float(k), go = flow.z * (1.0 + 0.12 * float(k)), px = footprint(s) / high;
                    // It sways more the higher it is, and folds.
                    vec4 a = tile(vec3(x * 0.9, h * 0.75 - go * 0.8, seed_), px);
                    float u = x + (0.015 + 0.16 * h) * a.x + 0.03 * h * sin(5.0 * h - 6.0 * go + seed_);
                    vec4 b = tile(vec3(u * 2.6, h * 0.42 - go * 0.55, seed_ + 5.0), px * 2.6);
                    float line_ = exp(-abs(b.y + 0.35 * a.y) * (15.0 - 8.0 * h)), thin = 0.35 * exp(-abs(a.w) * 5.0);
                    float den = much * (line_ + thin * line_ + 0.10) * exp(-u * u / (w * w)) * smoothstep(-0.01, 0.05, h) * pow(max(1.0 - h / 1.1, 0.0), 1.3) * 0.85;
                    den *= smoothstep(flow.x, flow.x - 0.22, h) * smoothstep(flow.y - 0.15, flow.y + 0.1, h) * smoothstep(0.0, 0.06 * high, t - s) * smoothstep(0.0, 0.1 * high, s);
                    if (den < 0.003) continue;
                    if (day.x < 0.0) { vec3 way = worldSunWay(p); day = worldSun(p) * open(p, way); low = worldFill(p, UP); see = pow(0.5 + 0.5 * dot(r.direction, way), 3.0); }
                    float cover = 1.0 - exp(-den);
                    sum += left * cover * tint * (low * 0.85 + day * (0.22 + 0.9 * see));
                    left *= 1.0 - cover;
                }
            }
            return vec4(sum, left);
        }`,
    }, (all) => make(options, all)))
}
