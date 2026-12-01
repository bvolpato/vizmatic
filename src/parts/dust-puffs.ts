/** Dust that a blow throws up: soft balls with a lit side, and splinters of what breaks. */
import { definePart, type ShaderPart, type ShaderPointsOptions } from '../stage'
import { airOf, atTimes, grainsOf, halvesOf, isFlat, lightsOf, pairsOf, placeOf, placesIn, put, rnd, smooth, type Place, type Size } from './grains'
import { known, oneOf, within, type Vec3 } from './options'

export interface DustPuffsOptions {
    /** What happens. 'landing' is a ring that runs out from under a thing, 'break' is a cloud with splinters, and 'step' is the puff of a foot. Defaults to 'landing'. */
    kind?: 'landing' | 'break' | 'step'
    /** Where: a point on the floor, or a list of points. Defaults to 0, 0, 0, and to the middle of the stage. */
    from?: Place | readonly Place[]
    /** When, in seconds of the film. A list is one for each point, or many blows at one point. Defaults to 0. */
    at?: number | readonly number[]
    /** How wide the thing is, as a half of its sides: a number, [x, y, z], or [x, y]. The dust comes from its edge. Defaults to the kind. */
    wide?: number | Place
    /** How far the dust runs, in units of the scene. Defaults to the kind: 0.35, 0.4 and 0.12, and 520 times as much over the stage. */
    reach?: number
    /** How many seconds it is in the air. Defaults to 1.9, 2.2 and 1.1. */
    life?: number
    /** How thick it is, as a factor. Defaults to 1. */
    strength?: number
    /** The color of the dust, or a list: the dust, and the splinters. Defaults to the color of plaster. */
    colors?: string | readonly string[]
    /** The wind, in units of the scene in a second. */
    wind?: Place
    /** How many splinters fly off in each blow. Defaults to 50 for 'break', and to 0. */
    splinters?: number
    /** Another scatter. */
    seed?: number
}

const NAMES: readonly (keyof DustPuffsOptions)[] = ['kind', 'from', 'at', 'wide', 'reach', 'life', 'strength', 'colors', 'wind', 'splinters', 'seed']
/** The balls of one blow, how far it runs, how long it lives, how wide the thing is, how thick the dust is, and the splinters. */
const KINDS = {
    landing: { balls: 18, reach: 0.35, life: 1.9, wide: [0.12, 0.07, 0], thick: 1.5, splinters: 0 },
    break: { balls: 24, reach: 0.4, life: 2.2, wide: [0.08, 0.08, 0.08], thick: 1.15, splinters: 50 },
    step: { balls: 7, reach: 0.12, life: 1.1, wide: [0.05, 0.09, 0], thick: 1.1, splinters: 0 },
} as const
/** The balls of one picture. Where many blows are in the air at a time, each of them has fewer, which are larger. */
const MOST = 96

/**
 * Dust of a blow: `dustPuffs({ from: [0, 0, 0], at: 2 })` runs out from under a thing that lands at 2 s. It is thick for a moment and then thin, so that what
 * landed is seen. The sun of the world and the shadows of the things are on it.
 */
export function dustPuffs(options: DustPuffsOptions = {}): ShaderPart {
    return make(options, null)
}

function make(options: DustPuffsOptions, stage: Size | null): ShaderPart {
    known('dustPuffs', options, NAMES)
    const kind = oneOf('dustPuffs', 'kind', options.kind ?? 'landing', ['landing', 'break', 'step']), K = KINDS[kind], { seed = 1 } = options, froms = placesIn('dustPuffs', 'from', options.from ?? (stage ? [0, 0] : [0, 0, 0]))
    const flat = stage !== null || [options.from].flat().some(() => isFlat(options.from) || Array.isArray(options.from) && isFlat(options.from[0])), unit = flat ? 520 : 1, blows = pairsOf('dustPuffs', froms, atTimes('dustPuffs', options.at ?? 0))
    const wide: Vec3 = options.wide === undefined ? K.wide.map((v) => v * unit) as unknown as Vec3 : halvesOf('dustPuffs', options.wide, flat).map((v, k) => (k === 2 && kind !== 'break' && typeof options.wide === 'number' ? 0 : v)) as unknown as Vec3
    const reach = within('dustPuffs', 'reach', options.reach ?? K.reach * unit, 1e-6, 1e6), life = within('dustPuffs', 'life', options.life ?? K.life, 0.1, 100), strength = within('dustPuffs', 'strength', options.strength ?? 1, 0, 20), wind = placeOf('dustPuffs', 'wind', options.wind ?? [0, 0, 0]), each = within('dustPuffs', 'splinters', options.splinters ?? K.splinters, 0, 2000)
    if (!Number.isInteger(each)) throw new Error(`dustPuffs: splinters is ${each}. Give a whole number, such as 50`)
    const [tint, chip = tint!] = lightsOf('dustPuffs', 'colors', options.colors ?? ['#bfae92', '#8f806a']), starts = blows.map(({ time }) => time), airborne = (time: number) => starts.filter((one) => one <= time && time < one + life).length
    // So none has to go before its time.
    const shares = starts.map((time) => Math.max(1, Math.min(K.balls, Math.floor(MOST / Math.max(...starts.filter((one) => one >= time && one < time + life).map(airborne)))))), count = Math.max(...starts.map((time) => starts.reduce((sum, one, n) => sum + (one <= time && time < one + life ? shares[n]! : 0), 0)))
    if (count > MOST) throw new Error(`dustPuffs: ${starts.length} blows are ${count} balls of dust at a time, and ${MOST} are the most. Give a second part for some of them`)
    /** The balls at a time: each has a place, a radius, how thick it is, and where its lumps come from. */
    const balls = (time: number): number[][] => {
        const out: number[][] = []
        blows.forEach(({ at: p, time: start }, n) => {
            const age = time - start, u = age / life
            if (!(age >= 0) || u >= 1) return
            const have = shares[n]!, more = (K.balls / have) ** 0.4
            for (let i = 0; i < have; i++) {
                const id = n * 131 + i, a = 6.2832 * (i + 0.8 * rnd(seed, id, 1)) / have, far = reach * (0.35 + 0.75 * rnd(seed, id, 2)), run = 1 - Math.exp(-4.2 * u), up = kind === 'break' && i % 3 > 0 ? 0.1 + 0.9 * rnd(seed, id, 3) : 0, flat_ = Math.sqrt(1 - up * up)
                const r = reach * (kind === 'break' ? 0.15 + 0.30 * run : kind === 'step' ? 0.20 + 0.42 * run : 0.12 + 0.34 * run) * (0.7 + 0.6 * rnd(seed, id, 4)) * more, rise = reach * (kind === 'break' ? 0.25 * u : 0.22 * u), swirl = 0.1 * reach * run * Math.sin(age * 2 + id)
                const at: Vec3 = [p[0] + Math.cos(a) * (wide[0] + far * flat_ * run) + swirl + wind[0] * age, p[1] + Math.sin(a) * (wide[1] + far * flat_ * run) - swirl + wind[1] * age, p[2] + 0.55 * r + wide[2] * up + far * up * run * 0.5 + rise + wind[2] * age]
                const thick = K.thick * strength * Math.min(1, age / 0.05) * Math.exp(-2.2 * u) * (1 - smooth(0.45, 1, u)) * (0.6 + 0.8 * rnd(seed, id, 5))
                out.push([...at, r, thick, 9 * rnd(seed, id, 6) + n, 0.55 * run + 0.25 * u, u])
            }
        })
        while (out.length < count) out.push([0, 0, 0, 0, 0, 0, 0, 0])
        return out
    }
    let last: { time: number; list: number[][] } | null = null
    const now = (time: number) => (last?.time === time ? last : (last = { time, list: balls(time) })).list
    // A splinter is a little stick that turns in the air, and then lies.
    const points: Record<string, ShaderPointsOptions> = each === 0 ? {} : { splinters: grainsOf(each * blows.length, (time, g) => blows.forEach(({ at: p, time: start }, n) => {
        const age = time - start
        if (!(age >= 0) || age > life + 3) return
        for (let k = 0; k < each; k++) {
            const i = n * each + k, a = 6.2832 * rnd(seed, i, 11), z = rnd(seed, i, 12) ** 0.7, q = Math.sqrt(1 - z * z), v = reach * (0.8 + 3.6 * rnd(seed, i, 13)), g_ = 9 * reach / 0.4, from: Vec3 = [0, 1, 2].map((c) => p[c]! + wide[c]! * (2 * rnd(seed, i, 14 + c) - 1)) as unknown as Vec3, base = Math.min(p[2] + 0.01 * reach, from[2]), vz = v * z
            const lies = (vz + Math.sqrt(vz * vz + 2 * g_ * (from[2] - base))) / g_, s = Math.min(age, lies), run = (1 - Math.exp(-1.2 * s)) / 1.2, at: Vec3 = [from[0] + v * q * Math.cos(a) * run, from[1] + v * q * Math.sin(a) * run, Math.max(base, from[2] + vz * s - 0.5 * g_ * s * s)]
            const turn = 6.2832 * rnd(seed, i, 17) + s * (12 * rnd(seed, i, 18) - 6), lean = age >= lies ? 0 : 1.2 * Math.sin(s * (4 + 9 * rnd(seed, i, 19)) + i), long = reach * (0.012 + 0.07 * rnd(seed, i, 20) ** 3), way: Vec3 = [Math.cos(turn) * Math.cos(lean), Math.sin(turn) * Math.cos(lean), Math.sin(lean)]
            const gone = 1 - smooth(life + 2, life + 3, age), end = (sign: number): Vec3 => [0, 1, 2].map((c) => at[c]! + sign * long * way[c]!) as unknown as Vec3
            put(g, i, end(1), end(-1), chip, 0.45 + 0.5 * rnd(seed, i, 21), (1 + 1.6 * rnd(seed, i, 22) ** 2) * gone)
        }
    }), { pixels: true, cover: 1 }) }
    return definePart(airOf({
        name: 'dustPuffs', kind: 'air', points,
        uniforms: { ball: (t) => now(t).map((b) => b.slice(0, 4)), more: (t) => now(t).map((b) => b.slice(4)), tint: (stage ? tint!.map((v) => 0.5 * v) : tint) as readonly number[] },
        glsl: `
        vec4 through(Ray r, float t) {
            vec3 sum = vec3(0.0);
            float left = 1.0;
            for (int i = 0; i < ballCount; i++) {
                vec4 b = ball[i], k = more[i];
                vec3 o = b.xyz - r.origin;
                float far = dot(o, r.direction);
                if (k.x <= 0.0 || far < -b.w || far - 1.7 * b.w > t) continue;
                vec3 c = r.origin + r.direction * far - b.xyz;
                float q = dot(c, c) / (b.w * b.w);
                if (q > 3.0) continue;
                // Lumps that roll with the ball.
                vec3 p = r.origin + r.direction * clamp(far, 0.0, t), n = (p - b.xyz) / b.w, m = 0.42 * n + vec3(k.y, 1.7 * k.y, -k.z);
                float wide = footprint(far) / b.w * 0.42, lump = 0.52 - 0.34 * k.w + 1.25 * tile(m, wide).x + 0.6 * tile(m * 2.7 + 3.1, wide * 2.7).x, thick = k.x * exp(-1.75 * q) * max(lump, 0.0) * smoothstep(-0.7, 0.7, (t - far) / b.w) * smoothstep(-0.4, 0.6, far / b.w);
                if (thick < 0.004) continue;
                // Each ball has one light, that of its middle, so that no edge of a shadow is in soft dust.
                vec3 way = worldSunWay(b.xyz), day = worldSun(b.xyz), low = worldFill(b.xyz, UP);
                if (thick > 0.04 && max(day.r, max(day.g, day.b)) > 0.01) day *= open(b.xyz, way);
                float lit = clamp(0.34 + 0.42 * dot(n, way) + 0.8 * (lump - 0.5), 0.0, 1.0), a = 1.0 - exp(-thick), see = pow(0.5 + 0.5 * dot(r.direction, way), 4.0);
                sum += left * a * tint * (low * (0.50 + 0.24 * n.z) + day * (0.12 + 0.72 * lit + 0.5 * see));
                left *= 1.0 - a;
                if (left < 0.02) break;
            }
            return vec4(sum, left);
        }`,
    }, (all) => make(options, all)))
}
