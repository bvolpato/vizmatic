/** A person in a long coat, from behind or from the side. */
import { definePart, type PartPlace, type ShaderPart, type Value } from '../stage'
import { colorOf, isVec, known, moves as canMove, now, oneOf, placesOf, within, type Moving, type Vec3 } from './options'

export interface CoatFigurePlace extends PartPlace {
    /** Where it looks: how far to its right and how far up its head turns, in radians. */
    look?: readonly [right: number, up: number]
    /** The leg that carries it, from -1, the left one, to 1. */
    weight?: number
    /** How much it walks, from 0, which stands, to 1, and where it is in two steps, from 0 to 1. */
    walk?: number
    step?: number
    /** Where its left wrist is, in its own space: x is to its right, y is ahead, and z is up. */
    reach?: Vec3
    /** The color of its coat. */
    color?: string
    /** What it has on its head. */
    head?: Top
}

/** A point, a place, or a list of them. */
export type CoatFigurePlaces = Vec3 | CoatFigurePlace | readonly (Vec3 | CoatFigurePlace)[]

export interface CoatFigureOptions {
    /** Where it stands, with its feet as the place. With no turn it looks to +y, away from most cameras. A list is many persons. A function gets the time. */
    at?: CoatFigurePlaces | ((time: number) => CoatFigurePlaces)
    /** How tall, in meters. Defaults to 1.74. */
    height?: number
    /** The color of the coat. Defaults to '#20242a'. */
    color?: string
    /** What it has on its head. Defaults to 'hood'. */
    head?: Top
    /** The color of its hair, for a head with no hood. Defaults to '#2b2019'. */
    hair?: string
    /** The color of its skin, for a head with no hood. Defaults to '#8d5f48'. */
    skin?: string
    /** How much it moves by itself, from 0, which is a statue, to 1: it breathes, shifts its weight and looks around. Defaults to 1. */
    alive?: number
    /** How much wind moves the hem, from 0 to 1. Defaults to 0.15. */
    wind?: Moving<number> | Value
    /** Another seed is another rhythm. Defaults to 1. */
    seed?: number
    /** Another name for its functions and for messages, where a picture has more than one. Defaults to 'coatFigure'. */
    name?: string
}

const KEYS: readonly (keyof CoatFigureOptions)[] = ['at', 'height', 'color', 'head', 'hair', 'skin', 'alive', 'wind', 'seed', 'name']
const PLACE_KEYS: readonly (keyof CoatFigurePlace)[] = ['at', 'turn', 'lean', 'roll', 'scale', 'look', 'weight', 'walk', 'step', 'reach', 'color', 'head']
type Top = 'hood' | 'hat' | 'hair'
const TOPS: readonly Top[] = ['hood', 'hat', 'hair']
/** The height of the shape, in its own units. */
const TALL = 1.74

/** A random number from 0 to 1 that is the same for the same two numbers. */
const chance = (a: number, b: number): number => { const s = Math.sin(a * 127.1 + b * 311.7 + 17.3) * 43758.5453; return s - Math.floor(s) }
const smooth = (u: number): number => { const k = Math.max(0, Math.min(1, u)); return k * k * k * (k * (k * 6 - 15) + 10) }
/** A value that stays for some seconds, and then goes to another one in one to two seconds. */
function rests(time: number, seed: number, every: number, low: number, high: number): number {
    const u = time / every + chance(seed, 3) * 7, i = Math.floor(u), from = low + (high - low) * chance(seed, i), to = low + (high - low) * chance(seed, i + 1)
    const start = 0.25 + 0.45 * chance(seed + 0.5, i), takes = (1.1 + 0.9 * chance(seed + 0.7, i)) / every
    return from + (to - from) * smooth((u - i - start) / takes)
}

/**
 * A person in a long coat, for a view from behind or from the side, from one meter on. It breathes, shifts its weight from leg to leg, and
 * looks around. It is never to be seen from in front: it has no face.
 */
export function coatFigure(options: CoatFigureOptions = {}): ShaderPart {
    known('coatFigure', options, KEYS)
    const height = within('coatFigure', 'height', options.height ?? 1.74, 0.01, 100), alive = within('coatFigure', 'alive', options.alive ?? 1, 0, 1), seed = within('coatFigure', 'seed', options.seed ?? 1, -1e6, 1e6), color = options.color ?? '#20242a'
    const { at = [0, 0, 0] } = options, wind = options.wind ?? 0.15, moves = typeof at === 'function' || alive > 0 || canMove(wind)
    for (const key of ['color', 'hair', 'skin'] as const) if (options[key] !== undefined) colorOf('coatFigure', key, options[key])
    if (typeof at !== 'function' && !canMove(wind)) within('coatFigure', 'wind', wind, 0, 1)
    interface One { place: PartPlace; pose: readonly number[]; look: readonly number[]; hand: readonly number[]; tint: string; top: Top }
    let latest: { time: number; list: One[] } = { time: NaN, list: [] }, kinds: readonly Top[] | null = null
    /** The persons at a time. The picture asks for `at` first, and then for what else a person has. */
    const all = (time: number, anew = false): One[] => {
        if (!anew && latest.time === time) return latest.list
        const made = placesOf<CoatFigurePlace>('coatFigure', typeof at === 'function' ? at(time) : at, PLACE_KEYS, time).map((one, i): One => {
            const { look, weight, walk = 0, step = 0, reach, color: own, head = options.head ?? 'hood', ...place } = one, give = (key: string, value: unknown, what: string): never => { throw new Error(`coatFigure: ${key} of place ${i} is ${JSON.stringify(value)}. Give ${what}`) }
            if (look !== undefined && !(Array.isArray(look) && look.length === 2 && look.every((v) => typeof v === 'number' && Math.abs(v) <= 3))) give('look', look, 'how far to its right and up it looks, such as [0.4, 0]')
            if (reach !== undefined && !isVec(reach)) give('reach', reach, 'a point of its own space, such as [-0.3, 0.45, 1.3]')
            if (typeof step !== 'number' || !Number.isFinite(step)) give('step', step, 'where it is in two steps, such as 0.25')
            if (weight !== undefined) within('coatFigure', `weight of place ${i}`, weight, -1, 1)
            if (own !== undefined) colorOf('coatFigure', `color of place ${i}`, own)
            const me = seed * 13.7 + i * 5.3, stands = 1 - within('coatFigure', `walk of place ${i}`, walk, 0, 1), blow = within('coatFigure', 'wind', now(wind, time), 0, 1)
            const shift = weight === undefined ? (chance(me, 1) < 0.5 ? 1 : -1) * (Math.floor(time / 6.2 + chance(me, 3) * 7) % 2 === 0 ? 1 : -1) : 0
            // It stands on one leg, and after some seconds on the other one.
            const u = time / 6.2 + chance(me, 3) * 7, k = u - Math.floor(u), turn = 0.72 + 0.1 * chance(me, Math.floor(u)), own_ = weight ?? shift * (1 - 2 * smooth((k - turn) / 0.2)) * (0.75 + 0.2 * Math.sin(time * 0.7 + me)) * alive
            const looks = look ?? [alive * rests(time, me + 2.1, 4.7, -0.42, 0.42), alive * rests(time, me + 5.9, 5.9, -0.10, 0.12)]
            return {
                place: { ...place, scale: (place.scale ?? 1) * height / TALL }, pose: [step, walk, (weight === undefined && alive === 0 ? 0.6 : own_) * stands, Math.sin(time * 1.5 + me * 2) * alive],
                look: [looks[0] * 1 + 0.012 * alive * Math.sin(time * 0.9 + me), looks[1], blow], hand: reach ? [...reach, 1] : [0, 0, 0, 0], tint: own ?? color, top: oneOf('coatFigure', `head of place ${i}`, head, TOPS),
            }
        })
        // A picture has the heads that are there at the start, so that its program is short.
        const there: readonly Top[] = kinds ??= TOPS.filter((top) => made.some((one) => one.top === top))
        for (const { top } of made) if (!there.includes(top)) throw new Error(`coatFigure: a head is ${top} at ${time.toFixed(2)} s, and none is at the start of the film. Give a person with ${top} a place at each time`)
        latest = { time, list: made }
        return made
    }
    // The text has the heads that are there at the start. Where a place needs a value of a later scene, it has all of them.
    try { all(0) } catch (error) {
        if (typeof at !== 'function') throw error
        kinds = TOPS
    }
    const each = <T>(get: (one: One) => T, anew = false): Moving<readonly T[]> => (moves ? (time) => all(time, anew).map(get) : all(0).map(get))
    /** What a person is in: a box that is wider for a step, and for an arm that reaches. */
    const boundOf = ({ pose, hand }: One): readonly [Vec3, Vec3] => { const far = 0.46 + 0.14 * pose[1]!, side = hand[3] ? 0.95 : 0.46; return [[-side, hand[3] ? -0.95 : -far, -0.005], [side, hand[3] ? 0.95 : far, hand[3] ? 2.1 : 1.87]] }
    return definePart({
        name: options.name ?? 'coatFigure', kind: 'thing', bounds: each(boundOf), step: 0.78, steps: 90,
        at: each((one) => one.place, true),
        each: { pose: each((one) => one.pose), look: each((one) => one.look), hand: each((one) => one.hand), tint: each((one) => one.tint), top: each((one) => TOPS.indexOf(one.top)) },
        uniforms: { hairColor: options.hair ?? '#2b2019', skinColor: options.skin ?? '#8d5f48' },
        glsl: `
        float hill(float x) { return exp(-x * x); }
        float limb(vec3 p, vec3 a, vec3 b, float ra, float rb) { vec3 q = p - a, d = b - a; float h = clamp(dot(q, d) / dot(d, d), 0.0, 1.0); return length(q - d * h) - mix(ra, rb, h); }
        // Cloth is drawn finer where it is near.
        float folds(vec3 u) { return tile(u, footprint(away) * 5.0).x; }
        // Around a limb, the folds have no seam. k is how many there are around it.
        float foldsAround(float ang, float k, float u) { return tile(vec3(vec2(cos(ang), sin(ang)) * k, u), footprint(away) * 5.0).x; }
        // Rings of thick cloth gather at the elbow, and the cuff is turned up.
        float sleeve(vec3 p, vec3 a, vec3 m, vec3 b, float seed, float fine_) {
            float d1 = limb(p, a, m, 0.090, 0.073), d2 = smax(limb(p, m, b, 0.073, 0.060), dot(p - b, normalize(b - m)) - 0.012, 0.006), d = smin(d1, d2, 0.035);
            if (d > 0.05 || fine_ <= 0.0) return d;
            float la = length(m - a), lb = length(b - m), over = smoothstep(-0.03, 0.03, d1 - d2), bump_ = 0.0;
            vec3 x = normalize(cross(m - a, b - m) + vec3(0.0004, 0.0, 0.0));
            for (int k = 0; k < 2; k++) {
                float part_ = k == 0 ? 1.0 - over : over;
                if (part_ < 0.01) continue;
                vec3 v = (k == 0 ? m - a : b - m) / (k == 0 ? la : lb), q = p - (k == 0 ? a : m), y = cross(x, v);
                float along = (k == 0 ? 0.0 : la) + dot(q, v), ang = atan(dot(q, x), dot(q, y)), gather = hill((along - la) / 0.085) + 0.6 * smoothstep(la + lb - 0.14, la + lb, along);
                bump_ += part_ * (0.016 + 0.030 * gather) * foldsAround(ang, 0.30, along * 4.5 + seed * 40.0 + 0.5 * sin(ang + seed * 9.0));
                bump_ += part_ * (0.006 * smoothstep(la + lb - 0.072, la + lb - 0.066, along) - 0.004 * hill((along - la - lb + 0.070) / 0.004));
            }
            return d - bump_ * fine_;
        }
        // Where a foot is in a step: it stands and goes back under the body, and then it swings. y is how far it is lifted.
        vec2 footOf(float b) { b = fract(b); if (b < 0.5) return vec2(1.0 - 4.0 * b, 0.0); float u = (b - 0.5) * 2.0; return vec2(-1.0 + 2.0 * u * u * (3.0 - 2.0 * u), sin(3.14159 * u)); }
        vec2 leg(vec3 p, vec2 best, float fine_) {
            for (int k = 0; k < 2; k++) {
                float sd = k == 0 ? 1.0 : -1.0, w = pose.y, free_ = max(0.0, -sd * pose.z) * (1.0 - w);
                vec2 g = footOf(pose.x + (k == 0 ? -0.25 : 0.25)) * w;
                // The leg that does not carry stands a little ahead and out, with its knee bent.
                vec3 foot = vec3((0.088 + 0.028 * free_) * sd, 0.3413 * g.x + 0.055 * free_, 0.05 + 0.10 * g.y), knee = vec3((0.082 + 0.022 * free_) * sd, 0.08 * g.x + 0.07 * g.y + 0.075 * free_, 0.50 - 0.008 * free_);
                float d = limb(p, knee, foot + vec3(0.0, -0.03, 0.06), 0.074, 0.060);
                vec3 b = p - foot - vec3(0.0, 0.035, 0.0);
                b.xy = turn(b.xy, (0.14 + 0.16 * free_) * sd);
                b.yz = turn(b.yz, -0.55 * g.y * step(g.x, 0.2) + 0.18 * max(g.x - 0.6, 0.0));
                // The toe is lower than the heel, and the ankle is thin.
                float shoe = smax(smax(sdRoundBox(b.xy, vec2(0.050, 0.140), 0.048), b.z - 0.052 + 0.20 * max(b.y + 0.03, 0.0), 0.07), -b.z - 0.044, 0.016);
                d = smin(d, shoe, 0.045);
                if (d < 0.05) {
                    float over_ = smoothstep(0.11, 0.17, p.z - foot.z) * fine_;
                    d -= over_ * (0.005 + 0.016 * folds(vec3((p.xy - foot.xy) * 3.0, (p.z - foot.z) * 5.5 + sd)) + 0.005 * hill((p.z - foot.z - 0.17) / 0.02));
                    d = min(d, smax(sdRoundBox(b.xy, vec2(0.0485, 0.139), 0.047), abs(b.z + 0.044) - 0.009, 0.005));
                }
                best = nearer(best, vec2(d, 3.0));
            }
            return best;
        }
        // The bell of a long coat, from the shoulders to the shins.
        float coat(vec3 q, float z, float a, float fine_) {
            float w = pose.y, hem = smoothstep(1.10, 0.36, z), ang = atan(q.x, -q.y), s = sin(a);
            float R = mix(0.190, 0.258, smoothstep(1.475, 1.28, z)) - 0.014 * smoothstep(1.25, 1.02, z) + 0.074 * smoothstep(1.0, 0.36, z) + 0.004 * pose.w * smoothstep(1.0, 1.25, z);
            float run = hem * (0.016 * sin(ang * 7.0 + 1.3 * sin(z * 3.0) + 0.5 * pose.z) + 0.010 * sin(ang * 13.0 + 2.0)) + hem * w * (0.022 * cos(ang - 1.57) * s + 0.018 * cos(ang + 1.2) * sin(a - 0.9));
            ${wind === 0 ? '' : 'run += hem * hem * look.z * (0.05 * sin(ang * 2.0 + time * 2.3) + 0.028 * sin(ang * 5.0 - time * 3.7));'}
            float d = (length(vec2(q.x, q.y * mix(1.42, 1.15, hem))) - R - run) * 0.68;
            if (fine_ > 0.0 && d < 0.06) {
                // Its weight pulls long folds from the shoulder blades.
                d -= (0.046 * foldsAround(ang + 0.1 * z, 0.75, z * 0.85) + 0.026 * foldsAround(ang - 0.1 * z, 1.5, z * 1.7 + 4.0)) * smoothstep(1.48, 1.25, z) * fine_;
                // A seam goes down the back, a half belt holds it, and a hem ends it.
                float thin_ = clamp(3.0 * fine_ - 2.0, 0.0, 1.0), seam = abs(q.x + 0.004 * sin(z * 9.0)), belt = max(abs(z - 1.075 - 0.012 * q.x * q.x * 20.0) - 0.026, abs(q.x) - 0.125);
                d += (0.0030 * smoothstep(0.006, 0.0, seam) - 0.0022 * hill((seam - 0.012) / 0.007)) * step(q.y, 0.0) * step(z, 1.335) * thin_;
                d -= 0.0085 * smoothstep(0.004, -0.004, belt) * step(q.y, 0.0) * fine_ + 0.004 * smoothstep(0.450, 0.440, z) * thin_;
            }
            d = smax(smax(d, z - 1.435, 0.10), 0.40 + 0.016 * sin(ang * 7.0) + 0.02 * w * cos(ang + 1.2) * sin(a - 0.9) - z, 0.02);
            // The vent of its back closes where it is finer than a pixel, so that nothing pops.
            return fine_ > 0.0 ? smax(d, -max(max(abs(q.x + 0.02) - (0.008 + 0.02 * hem) * fine_, q.y), z - 0.72), 0.02 * fine_) : d;
        }
        // From where the legs are, the body leans into its walk, and hangs over the leg that carries it.
        vec3 bodyOf(vec3 p) {
            float w = pose.y, a = 6.28318 * pose.x;
            p.x -= 0.022 * sin(a) * w + pose.z * (0.034 * smoothstep(0.05, 0.92, p.z) - 0.020 * smoothstep(0.95, 1.5, p.z));
            p.z -= (0.016 * cos(2.0 * a) - 0.010) * w + 0.03 * pose.z * p.x * smoothstep(1.0, 1.4, p.z) + 0.002 * pose.w;
            p.y -= 0.035 * (p.z - 0.9) * w;
            return p;
        }
        void arms(float a, out vec3 er, out vec3 hr, out vec3 el, out vec3 hl) {
            float s = sin(a) * pose.y;
            er = vec3(0.262, -0.030 + 0.10 * s, 1.105);
            hr = vec3(0.258, 0.05 + 0.20 * s, 0.865);
            el = vec3(-0.262, -0.030 - 0.10 * s, 1.105);
            hl = vec3(-0.258, 0.05 - 0.20 * s, 0.865);
            if (hand.w < 0.5) return;
            vec3 from = vec3(-0.205, 0.0, 1.385), v = hand.xyz - from;
            float l = clamp(length(v), 0.05, 0.585);
            v = normalize(v) * l;
            vec3 bend = normalize(vec3(-0.55, -0.35, -0.85));
            bend = normalize(bend - v * dot(bend, v) / (l * l));
            el = from + 0.5 * v + bend * sqrt(max(0.0, 0.295 * 0.295 - 0.25 * l * l));
            hl = from + v;
        }
        vec3 headOf(vec3 q) { vec3 h = q - vec3(0.0, 0.012, 1.555); h.xy = turn(h.xy, look.x); h.yz = turn(h.yz, -look.y); return h; }
        vec2 head(vec3 q, float z, float d, float fine_) {
            vec3 h = headOf(q);
            float fold = atan(h.x, -h.y);
            ${kinds!.map((top, k) => `${k + 1 < kinds!.length ? `if (top < ${TOPS.indexOf(top)}.5) ` : ''}{${HEADS[top]}\n            }`).join('\n            ')}
        }
        vec2 map(vec3 p) {
            float a = 6.28318 * pose.x;
            // How much of a detail of two centimeters is seen. What is finer goes first, so that nothing pops.
            float fine_ = fine(away, 0.02);
            float bound_ = hand.w > 0.5 ? 0.0 : length(p.xy) - 0.46 - 0.14 * pose.y;
            if (bound_ > 0.1) return vec2(bound_, 1.0);
            vec3 q = bodyOf(p), er, hr, el, hl;
            float z = q.z, d = coat(q, z, a, fine_);
            d = smin(d, min(limb(q, vec3(0.0, -0.010, 1.445), vec3(-0.178, -0.005, 1.385), 0.062, 0.080), limb(q, vec3(0.0, -0.010, 1.445), vec3(0.178, -0.005, 1.385), 0.062, 0.080)), 0.08);
            arms(a, er, hr, el, hl);
            d = smin(d, min(sleeve(q, vec3(0.205, 0.0, 1.385), er, hr, 0.13, fine_), sleeve(q, vec3(-0.205, 0.0, 1.385), el, hl, 0.57, fine_)), 0.030);
            vec3 fr = normalize(hr - er), fl = normalize(hl - el);
            vec2 m = z > 1.25 ? head(q, z, d, fine_) : vec2(d, 1.0);
            m = nearer(m, vec2(min(limb(q, hr, hr + fr * 0.105, 0.043, 0.034), limb(q, hl, hl + fl * 0.105, 0.043, 0.034)), 2.0));
            return z < 0.75 ? leg(p, m, fine_) : m;
        }
        // A shadow does not know the folds of the cloth: limbs and a bell are enough.
        float shadowMap(vec3 p) {
            vec3 q = bodyOf(p), side = vec3(abs(q.x), q.yz), er, hr, el, hl;
            float d = max(limb(q * vec3(1.0, mix(1.25, 1.62, smoothstep(0.45, 1.0, q.z)), 1.0), vec3(0.0, 0.0, 0.40), vec3(0.0, 0.0, 1.20), 0.272, 0.198) * 0.66, 0.42 - q.z);
            d = min(d, limb(side, vec3(0.0, 0.005, 1.405), vec3(0.178, 0.0, 1.375), 0.045, 0.068));
            arms(6.28318 * pose.x, er, hr, el, hl);
            d = min(d, min(min(limb(q, vec3(0.205, 0.0, 1.385), er, 0.08, 0.068), limb(q, er, hr + (hr - er) * 0.35, 0.066, 0.042)), min(limb(q, vec3(-0.205, 0.0, 1.385), el, 0.08, 0.068), limb(q, el, hl + (hl - el) * 0.35, 0.066, 0.042))));
            vec3 h = headOf(q);
            d = min(d, sdEllipsoid(h - vec3(0.0, 0.0, 0.05), top < 0.5 ? vec3(0.115, 0.14, 0.15) : vec3(0.077, 0.098, 0.112)));
            ${kinds!.includes('hat') ? 'if (top > 0.5 && top < 1.5) d = min(d, min(sdCylinder(h - vec3(0.0, 0.0, 0.15), 0.085, 0.055), sdCylinder(h - vec3(0.0, 0.0, 0.108), 0.158, 0.006)));' : ''}
            if (p.z > 0.6) return d;
            for (int k = 0; k < 2; k++) {
                float sd = k == 0 ? 1.0 : -1.0, free_ = max(0.0, -sd * pose.z) * (1.0 - pose.y);
                vec2 g = footOf(pose.x + (k == 0 ? -0.25 : 0.25)) * pose.y;
                vec3 foot = vec3((0.088 + 0.028 * free_) * sd, 0.3413 * g.x + 0.055 * free_, 0.05 + 0.10 * g.y), knee = vec3((0.082 + 0.022 * free_) * sd, 0.08 * g.x + 0.07 * g.y + 0.075 * free_, 0.50);
                d = min(d, min(limb(p, knee, foot + vec3(0.0, -0.03, 0.06), 0.072, 0.056), limb(p, foot - vec3(0.0, 0.055, 0.0), foot + vec3(0.03 * sd, 0.125, -0.010), 0.050, 0.040)));
            }
            return d;
        }
        Surface skin(vec3 p, float id, inout vec3 n) {
            float w = footprint(away), side = 1.0 - max(dot(n, toEye), 0.0), wet = smoothstep(0.0, 0.5, p.z);
            vec4 wool = tile(p * 90.0, w * 90.0), worn = tile(p * 4.0, w * 4.0);
            float near_ = fine(away, 0.008);
            if (id > 3.5 && id < 4.5) { n = normalize(n + 0.05 * wool.yxw * near_); return surface(tint * 0.75 * (1.0 + 0.2 * wool.x) + vec3(0.02) * pow(side, 3.0), 0.8); }
            if (id > 5.5) { n = normalize(n + 0.04 * wool.yxw * near_); return surface(skinColor * (1.0 + 0.12 * worn.x), 0.5); }
            if (id > 4.5) { vec4 hair = tile(p * vec3(95.0, 95.0, 16.0), w * 95.0); n = normalize(n + 0.22 * vec3(hair.y, hair.w, 0.0) * near_); return surface(hairColor * (1.0 + 0.8 * hair.x + 0.4 * worn.x), 0.5); }
            if (id > 2.5) return surface(vec3(0.022, 0.020, 0.019) * (1.0 + 0.5 * worn.x), 0.38 + 0.25 * worn.x);
            if (id > 1.5) { n = normalize(n + 0.04 * wool.yxw * near_); return surface(vec3(0.024, 0.022, 0.021), 0.6); }
            // Wool has short hairs, which are light where one looks along them.
            n = normalize(n + (0.15 * wool.yxw + 0.05 * worn.yxw) * near_);
            vec3 c = tint * (1.0 + 0.45 * wool.x + 0.2 * worn.x) * mix(0.72, 1.0, wet);
            return surface(c + (c * 2.2 + 0.012) * pow(side, 3.0), 0.95);
        }`,
    })
}

const COLLAR = 'float ring = length(vec2(length((q.xy - vec2(0.0, -0.004)) * vec2(1.0, 1.12)) - 0.083, (z - 1.475) * 0.55)) - 0.026 + 0.004 * sin(fold * 5.0);\n            vec2 m = vec2(smin(d, ring, 0.04), 1.0);'
/** A face for the view from the side and from behind at an angle: a brow, a nose, lips and a chin, with no eyes. */
const FACE = `float face = smin(sdEllipsoid(h - vec3(0.0, 0.030, 0.045), vec3(0.067, 0.078, 0.098)), sdEllipsoid(h - vec3(0.0, 0.066, -0.030), vec3(0.042, 0.040, 0.036)), 0.045);
            face = smin(face, limb(h, vec3(0.0, 0.098, 0.052), vec3(0.0, 0.117, 0.016), 0.010, 0.013), 0.020);
            face = smin(face, sdEllipsoid(h - vec3(0.0, 0.098, -0.012), vec3(0.022, 0.010, 0.012)), 0.014);
            face = smin(face, limb(h, vec3(0.0, -0.012, 0.0), vec3(0.0, -0.016, -0.12), 0.052, 0.056), 0.035);
            vec3 ear = h - vec3(0.071 * sign(h.x), -0.006, 0.034);
            face = smin(face, sdEllipsoid(ear, vec3(0.010, 0.018, 0.030)), 0.008);
            m = nearer(m, vec2(face, 6.0));`
/** The head of each kind. 1 is the cloth of the coat, 4 a hat, 5 hair and 6 skin. */
const HEADS: Record<Top, string> = {
    hood: `
            float hood = sdEllipsoid(h - vec3(0.0, 0.0, 0.050), vec3(0.122, 0.148, 0.160));
            hood = smin(hood, limb(h, vec3(0.0, -0.040, 0.150), vec3(0.0, -0.115, 0.150), 0.062, 0.022), 0.08);
            hood = smin(hood, limb(q, vec3(-0.060, -0.020, 1.452), vec3(0.060, -0.020, 1.452), 0.078, 0.078), 0.040);
            if (fine_ > 0.0 && hood < 0.06) {
                float neck = hill((h.z + 0.085) / 0.05), seam = abs(h.x + 0.003 * sin(h.z * 30.0));
                hood -= fine_ * (0.016 * foldsAround(fold + h.z, 0.8, h.z * 3.0) * (0.6 + 0.9 * neck) + 0.012 * neck * foldsAround(fold, 0.4, h.z * 7.5 + 5.0));
                // The seam from the brow to the neck, with the cloth of its two sides drawn to it.
                hood += (0.0032 * smoothstep(0.006, 0.0, seam) - 0.0025 * hill((seam - 0.012) / 0.008)) * clamp(3.0 * fine_ - 2.0, 0.0, 1.0);
            }
            // It is open in front, and it falls in a soft ring on the shoulders.
            hood = smax(hood, -sdEllipsoid(h - vec3(0.0, 0.175, 0.030), vec3(0.086, 0.14, 0.116)), 0.022);
            float ring = length(vec2(length((q.xy - vec2(0.0, -0.012)) * vec2(1.0, 1.15)) - 0.100 - 0.006 * sin(fold * 5.0), z - 1.448)) - 0.022;
            return vec2(smin(d, smin(hood, ring, 0.060), 0.035), 1.0);`,
    hat: `
            ${COLLAR}
            ${FACE}
            // Short hair, down to the neck.
            float hair = sdEllipsoid(h - vec3(0.0, -0.012, 0.060), vec3(0.080, 0.094, 0.104));
            hair = smax(smin(hair, sdEllipsoid(h - vec3(0.0, -0.052, -0.030), vec3(0.056, 0.036, 0.058)), 0.04), h.y - 0.028 + 0.35 * h.z, 0.02);
            m = nearer(m, vec2(hair - 0.0025 * foldsAround(fold, 6.0, h.z * 2.5), 5.0));
            // A hat with a pinched crown, a band, and a brim that dips in front and behind.
            vec3 c = h - vec3(0.0, 0.004, 0.108);
            float r = length(c.xy * vec2(1.06, 0.92)), brim = max(abs(c.z + 0.10 * c.x * c.x * 18.0 * 0.12 - 1.5 * c.x * c.x + 0.45 * c.y * c.y) - 0.0045, r - 0.163) * 0.8;
            float crown = smax(r - 0.093 + 0.10 * c.z + 0.012 * smoothstep(0.04, 0.10, c.z) * smoothstep(-0.02, 0.10, c.y), abs(c.z - 0.045) - 0.058, 0.025) * 0.9;
            crown = smax(crown, -(length(vec2(c.x, (c.z - 0.112) * 1.3)) - 0.022), 0.03);
            float felt = smin(brim, crown - 0.0025 * smoothstep(0.030, 0.026, abs(c.z - 0.016)), 0.012);
            return nearer(m, vec2(felt, 4.0));`,
    hair: `
            ${COLLAR}
            ${FACE}
            // Hair that is drawn back into a knot.
            float hair = smax(sdEllipsoid(h - vec3(0.0, -0.006, 0.066), vec3(0.083, 0.102, 0.106)), h.y - 0.040 - 0.40 * (h.z - 0.02), 0.02);
            hair = smin(hair, sdEllipsoid(h - vec3(0.0, -0.066, -0.004), vec3(0.052, 0.032, 0.046)), 0.04);
            hair = smin(hair, sdEllipsoid(h - vec3(0.003, -0.118, 0.092), vec3(0.042, 0.038, 0.040)), 0.018);
            return nearer(m, vec2(hair - 0.003 * foldsAround(fold + 0.6 * h.z, 7.0, h.z * 1.5), 5.0));`,
}
