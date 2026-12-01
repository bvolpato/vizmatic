/** Cast bells with a word, bronze or green with age. */
import { definePart, type LettersOptions, type PartPlace, type ShaderPart, type Value } from '../stage'
import { colorOf, glsl, known, moves as canMove, now, placesOf, within, type Moving, type Vec3 } from './options'
import { sheetOf } from './words'

export interface BellPlace extends PartPlace {
    /** The word on it: its number in `words`, or the word. Defaults to the number of the place. '' is none. */
    word?: number | string
    /** How far it swings to its right, in radians, around the ring that it hangs from. */
    swing?: number
    /** How far its clapper hangs to the right of its middle, in radians. Defaults to 0.8 of the swing to the other side. */
    clapper?: number
    /** How green it is with age, and how hot, from 0 to 1. */
    green?: number
    heat?: number
}

/** A point, a place, or a list of them. */
export type BellPlaces = Vec3 | BellPlace | readonly (Vec3 | BellPlace)[]

export interface CastBellOptions {
    /** The words, one for each bell. Defaults to none. */
    words?: string | readonly string[]
    /** Where the bells are, with the middle of their lip as the place. A function gets the time. Defaults to one bell in the middle, on the ground. */
    at?: BellPlaces | ((time: number) => BellPlaces)
    /** How high a bell is, from its lip to its crown, in meters. Defaults to 1. */
    height?: number
    /** How green it is with age, from 0, which is new bronze, to 1. Defaults to 0.55. */
    green?: Moving<number> | Value
    /** How hot it is, from 0 to 1, as a bell that was just cast. Defaults to 0. */
    heat?: Moving<number> | Value
    /** The color of its bronze. Defaults to '#b98a52'. */
    color?: string
    /** Another skin, in place of its bronze: a part of the kind skin, such as metalSkin({ kind: 'iron' }). It has no green, heat and color then. */
    skin?: ShaderPart
    /** Set to false for a bell with no clapper. Defaults to true. */
    clapper?: boolean
    /** The font of the words. Defaults to 'serif'. */
    font?: LettersOptions['font']
    /** How bold the words are. Defaults to 700. */
    weight?: LettersOptions['weight']
    /** Another name for its functions and for messages, where a picture has more than one. Defaults to 'castBell'. */
    name?: string
}

const KEYS: readonly (keyof CastBellOptions)[] = ['words', 'at', 'height', 'green', 'heat', 'color', 'skin', 'clapper', 'font', 'weight', 'name']
const PLACE_KEYS: readonly (keyof BellPlace)[] = ['at', 'turn', 'lean', 'roll', 'scale', 'word', 'swing', 'clapper', 'green', 'heat']
/** The ring that a bell hangs from, in heights of the bell. */
const PIVOT = 1.22

/** Cast bells: bronze with a raised word, moldings, a crown and a clapper, green with age where rain runs. They stand, hang and swing. */
export function castBell(options: CastBellOptions = {}): ShaderPart {
    known('castBell', options, KEYS)
    const height = within('castBell', 'height', options.height ?? 1, 0.001, 1000), words = options.words === undefined ? [] : typeof options.words === 'string' ? [options.words] : options.words
    if (!Array.isArray(words) || words.some((word) => typeof word !== 'string')) throw new Error(`castBell: words is ${JSON.stringify(words)?.slice(0, 60)}. Give a word for each bell, such as ['AUBE', 'SOIR']`)
    const { numbers, sheet } = sheetOf('castBell', words, { font: options.font ?? 'serif', weight: options.weight ?? 700, size: 0.108, fat: 0.0035 })
    // A long word is smaller, so that all of it is seen from one side.
    const fits = [...numbers.values()].map((i) => Math.min(1, 0.43 / sheet!.places[i * 4 + 2]!))
    const { at = [0, 0, 0] } = options, moves = [at, options.green, options.heat].some((value) => typeof value === 'function') || canMove(options.green) || canMove(options.heat), share = (value: Moving<number> | Value, time: number, key: string) => within('castBell', key, now(value, time), 0, 1)
    if (options.color !== undefined) colorOf('castBell', 'color', options.color)
    const worn = options.skin
    if (worn !== undefined) {
        if (!worn || typeof worn !== 'object' || worn.kind !== 'skin') throw new Error(`castBell: skin is ${typeof worn === 'function' ? 'a function' : JSON.stringify(worn)?.slice(0, 60)}. Give a part of the kind skin, such as metalSkin({ kind: 'iron' })`)
        for (const key of ['green', 'heat', 'color'] as const) if (options[key] !== undefined) throw new Error(`castBell: there is a skin and ${key}, which is of its bronze. Give it to the skin: metalSkin({ green: 0.5 }) or hotMetal({ heat: 0.5 })`)
    }
    interface One { place: PartPlace; word: number; fit: number; hang: number; green: number; heat: number }
    let latest: { time: number; list: One[] } = { time: NaN, list: [] }
    /** The bells at a time. The picture asks for `at` first, and then for what else a bell has. */
    const all = (time: number, anew = false): One[] => {
        if (!anew && latest.time === time) return latest.list
        const list = placesOf<BellPlace>('castBell', typeof at === 'function' ? at(time) : at, PLACE_KEYS, time).map((place, i): One => {
            if (worn && (place.green !== undefined || place.heat !== undefined)) throw new Error(`castBell: there is a skin, and place ${i} has ${place.green !== undefined ? 'green' : 'heat'}, which is of its bronze. Give it to the skin`)
            const { word: chosen, swing = 0, clapper, green, heat, ...rest } = place, scale = (place.scale ?? 1) * height, text = chosen === undefined ? words[i] ?? '' : typeof chosen === 'number' ? words[chosen] : chosen
            if (text === undefined) throw new Error(`castBell: word of place ${i} is ${chosen}, and there are ${words.length} words`)
            const word = text.trim() === '' ? -1 : numbers.get(text) ?? -2
            if (word < -1) throw new Error(`castBell: word of place ${i} is ${JSON.stringify(text)}, which is not in words. Add it there`)
            within('castBell', `swing of place ${i}`, swing, -10, 10)
            if (clapper !== undefined) within('castBell', `clapper of place ${i}`, clapper, -10, 10)
            // It swings around its ring, and not around its lip. Its right is x before its turn.
            const turn = place.turn ?? 0, c = Math.cos(turn), s = Math.sin(turn), side = -Math.sin(swing) * PIVOT * scale, up = (1 - Math.cos(swing)) * PIVOT * scale
            return { place: { ...rest, at: [place.at[0] + side * c, place.at[1] + side * s, place.at[2] + up], roll: (place.roll ?? 0) + swing, scale }, word, fit: word < 0 ? 1 : fits[word]!, hang: clapper ?? -0.8 * swing, green: green === undefined ? share(options.green ?? 0.55, time, 'green') : within('castBell', `green of place ${i}`, green, 0, 1), heat: heat === undefined ? share(options.heat ?? 0, time, 'heat') : within('castBell', `heat of place ${i}`, heat, 0, 1) }
        })
        latest = { time, list }
        return list
    }
    const each = <T>(get: (one: One) => T, anew = false): Moving<readonly T[]> => (moves ? (time) => all(time, anew).map(get) : all(0).map(get))
    return definePart({
        name: options.name ?? 'castBell', kind: 'thing', bound: [[-0.56, -0.56, -0.12], [0.56, 0.56, 1.3]], step: 0.95, steps: 90,
        at: each((one) => one.place, true),
        each: { word: each((one) => one.word), fit: each((one) => one.fit), hang: each((one) => one.hang), green: each((one) => one.green), hot: each((one) => one.heat) },
        uniforms: { bronzeColor: options.color ?? '#b98a52' },
        textures: sheet ? { names: sheet } : {},
        ...(worn ? { skins: { worn } } : {}),
        gives: ['profile'],
        glsl: `
        // How far the wall of a bell is from its axis. The lip is at 0 and the crown at 1.
        float profile(float z) { float s = clamp(z, 0.0, 1.0), b = (s - 0.07) / 0.05; return 0.250 + 0.232 * exp(-3.4 * s) + 0.012 * exp(-b * b); }
        float band(float z, float at, float w) { return smoothstep(w, w * 0.35, abs(z - at)); }
        float molding(float z) { return 0.010 * (band(z, 0.185, 0.012) + band(z, 0.215, 0.008) + band(z, 0.50, 0.007) + band(z, 0.735, 0.007) + band(z, 0.765, 0.012) + band(z, 0.90, 0.010)); }
        ${sheet ? 'float letter(vec3 p) { if (word < -0.5 || p.y > 0.05) return 1.0; return names(int(word + 0.5), vec2(atan(p.x, -p.y) * 0.285, p.z - 0.615) / fit) * fit; }' : 'float letter(vec3 p) { return 1.0; }'}
        float shell(vec3 p, float r, float R, float l) {
            float outer = smax((r - R) * 0.80, p.z - 0.975, 0.11);
            if (l < 0.06 && abs(outer) < 0.08) outer = raise(outer, l, R - r, 0.013);
            float inner = smax((r - R + 0.030 + 0.055 * exp(-p.z * 7.0)) * 0.80, p.z - 0.90, 0.12);
            return smax(max(outer, -inner), -p.z, 0.022);
        }
        float crown(vec3 p, float d) {
            d = smin(d, sdCylinder(p - vec3(0.0, 0.0, 1.01), 0.085, 0.05), 0.03);
            vec3 q = p - vec3(0.0, 0.0, 1.115);
            d = smin(d, sdTorus(q.xzy, 0.072, 0.024), 0.025);
            q = abs(p - vec3(0.0, 0.0, 1.06));
            q.x -= 0.10;
            return smin(d, sdTorus(q.xzy, 0.05, 0.018), 0.02);
        }
        float clapper(vec3 p) {
            p.z -= 0.93;
            p.xz = turn(p.xz, hang);
            return smin(sdCapsule(p, vec3(0.0), vec3(0.0, 0.0, -0.80), 0.019), sdEllipsoid(p - vec3(0.0, 0.0, -0.86), vec3(0.066, 0.066, 0.078)), 0.05);
        }
        vec2 map(vec3 p) {
            float r = length(p.xy), l = letter(p), d = crown(p, shell(p, r, profile(p.z) + molding(p.z), l));
            ${options.clapper === false ? 'return vec2(d, 0.0);' : 'float c = clapper(p);\n            return c < d ? vec2(c, 1.0) : vec2(d, 0.0);'}
        }
        float shadowMap(vec3 p) {
            // With no hollow, so that no light leaks through a wall that is thin.
            float d = max(max((length(p.xy) - profile(p.z)) * 0.80, p.z - 0.975), -p.z);
            return min(d, sdCapsule(p, vec3(0.0, 0.0, 0.96), vec3(0.0, 0.0, 1.12), 0.07));
        }
        // Metal that is cold has no light of its own. White heat is 1.
        vec3 glowing(float h) { return h < 0.02 ? vec3(0.0) : heat(850.0 + 1250.0 * h) * (0.02 + 5.0 * h * h * h) * smoothstep(0.02, 0.2, h); }
        Surface skin(vec3 p, float id, inout vec3 n) {
            float w = footprint(away), l = letter(p), th = atan(p.x, -p.y), seed = float(nth) * 7.3, on = smoothstep(0.003, -0.003, l);
            vec3 q = p + seed;
            if (id > 0.5) {
                float worn = tile(q * 5.0, w * 5.0).x;
                return surface(vec3(0.16, 0.145, 0.13) * (1.0 + worn), 0.42 + 0.3 * worn, 0.9);
            }
            ${worn ? `// The pattern of a skin is in meters, and a bell is in heights.
            away *= ${glsl(height)};
            return worn(p * ${glsl(height)}, n);` : ''}
            vec4 large = tile(q * 2.6, w * 2.6), small = tile(q * 13.0, w * 13.0);
            float streak = tile(vec3(th * 7.0 + seed, p.z * 1.1, seed), w * 8.0).x, grain = tileFbm(q * 34.0, 5, w * 34.0), wet = smoothstep(0.1, 0.5, streak + 0.2);
            // Green grows where rain runs and stays: in streaks, over the lip, under the moldings, and around the letters.
            float age = green * smoothstep(-0.25, 0.22, large.x * 1.1 + streak * 0.8 + grain * 0.4 + 0.5 * (green - 0.5) + 0.25 * band(p.z, 0.19, 0.06) + 0.25 * smoothstep(0.8, 0.95, p.z));
            age = max(age, green * smoothstep(0.075, 0.015, l) * (0.80 + 0.5 * grain)) * (1.0 - 0.92 * on);
            vec3 metal = bronzeColor * mix(0.58, 1.02, smoothstep(-0.45, 0.45, large.x + grain * 0.7));
            // A name is polished by hands.
            metal = mix(metal, bronzeColor * vec3(1.45, 1.35, 1.2), 0.88 * on);
            vec3 patina = mix(vec3(0.055, 0.205, 0.160), vec3(0.275, 0.505, 0.405), smoothstep(-0.3, 0.45, large.x + grain)) * (0.75 + 0.5 * wet);
            n = normalize(n + (0.06 * vec3(small.y, small.w, large.y) + 0.08 * vec3(grain, small.x, small.y) * age) * (1.0 - 0.7 * on) * fine(away, 0.03));
            Surface s = surface(mix(metal, patina, age), clamp(mix(0.33 + 0.25 * grain + 0.12 * large.x - 0.1 * on, 0.82, age), 0.16, 0.95), 1.0 - age);
            // A hot bell is darker where scale lies on it, and it is hotter inside.
            float scale = smoothstep(0.0, 0.28, small.x + 0.8 * grain + 0.5 * large.x), h = hot * (0.80 + 0.30 * large.x + 0.12 * on - 0.22 * smoothstep(0.35, 1.0, p.z) - 0.16 * smoothstep(0.08, 0.0, p.z) - 0.25 * scale * (1.2 - hot));
            s.glow = glowing(clamp(h, 0.0, 1.0));
            s.color = mix(s.color, vec3(0.035, 0.030, 0.028), smoothstep(0.05, 0.4, hot));
            s.metal *= 1.0 - 0.7 * smoothstep(0.05, 0.4, hot);
            s.rough = mix(s.rough, 0.6, smoothstep(0.05, 0.4, hot));
            return s;
        }`,
    })
}
