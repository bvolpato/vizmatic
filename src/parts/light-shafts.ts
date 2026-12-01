/** Light that is seen in the air: through a window, through leaves, through a door that opens. */
import { definePart, type ShaderPart, type ShaderPointsOptions, type Value } from '../stage'
import { airOf, inSpace, lightIn, now_, placeOf, said, type Place, type Size } from './grains'
import { glsl, known, moving, oneOf, within, type Moving, type Vec3 } from './options'

export interface LightShaftsOptions {
    /** What lets the light in. 'room' is the sun as the world has it, such as through the window of studio. 'window' has panes, 'leaves' are gaps that move, and 'door' opens. Defaults to 'room'. */
    kind?: 'room' | 'window' | 'leaves' | 'door'
    /** Where the middle of the light goes. Defaults to 0, 0, 0.1. */
    to?: Place
    /** The middle of the window, of the leaves or of the door. Defaults to a place on the way to the sun of the world. */
    from?: Place
    /** How wide and how high the opening is, as a half: a number, or [half of the width, half of the height]. Defaults to the kind. */
    wide?: number | readonly [number, number]
    /** How many panes a window has across and up. Defaults to [2, 3]. */
    panes?: readonly [number, number]
    /** How far a door is open, from 0 to 1. Defaults to 1. */
    opened?: Moving<number> | Value
    /** How bright it is, as a factor. Defaults to 1. */
    strength?: Moving<number> | Value
    /** How much there is in the air that the light shows, as a factor. Defaults to 1. */
    haze?: number
    /** The color of the light. Defaults to that of the sun of the world, and to amber over the stage. */
    colors?: string
    /** How far the light is seen in the air, in units of the scene. Defaults to 12 sizes of a room, and to the length of the beam. */
    reach?: number
    /** How large the room is, as in studio, for kind: 'room'. Defaults to 1. */
    size?: number
    /** Set to true for the shadows of the things in the light. They cost: with a person in it, up to 0.2 s for a frame. Defaults to false. */
    shadows?: boolean
    /** Another scatter of the leaves and of the haze. */
    seed?: number
}

const NAMES: readonly (keyof LightShaftsOptions)[] = ['kind', 'to', 'from', 'wide', 'panes', 'opened', 'strength', 'haze', 'colors', 'reach', 'size', 'shadows', 'seed']

/**
 * Light that is seen in the air: `lightShafts()` is the sun of the room, `lightShafts({ kind: 'door', from: [-1.5, 0, 0.6], opened: (t) => t - 2 })` a door that opens. With
 * shadows: true, things throw their shadows in it. It shows best in a dim room, and from the side that the light comes from.
 */
export function lightShafts(options: LightShaftsOptions = {}): ShaderPart {
    return make(options, null)
}

function make(given: LightShaftsOptions, stage: Size | null): ShaderPart {
    known('lightShafts', given, NAMES)
    // Over the stage there is no sun, and white light would not be seen on a page.
    const options: LightShaftsOptions = stage && given.colors === undefined ? { ...given, colors: '#ffca80' } : given
    const kind = oneOf('lightShafts', 'kind', options.kind ?? (stage ? 'window' : 'room'), ['room', 'window', 'leaves', 'door']), room = kind === 'room', { seed = 1, shadows = false } = options
    if (typeof shadows !== 'boolean') throw new Error(`lightShafts: shadows is ${said(shadows)}. Give true or false`)
    if (stage && room) throw new Error("lightShafts: kind is 'room', and over the stage there is none. Give 'window', 'leaves' or 'door'")
    if (options.size !== undefined && !room) throw new Error(`lightShafts: size is for kind: 'room', and this is '${kind}'. Give wide`)
    const large = within('lightShafts', 'size', options.size ?? 1, 0.01, 1000)
    for (const key of ['from', 'wide', 'panes', 'opened'] as const) if (options[key] !== undefined && (room || key === 'panes' && kind !== 'window' || key === 'opened' && kind !== 'door')) throw new Error(`lightShafts: ${key} is for ${key === 'panes' ? "kind: 'window'" : key === 'opened' ? "kind: 'door'" : "kind: 'window', 'leaves' or 'door'"}, and this is '${kind}'`)
    const unit = stage ? 520 : 1, to = placeOf('lightShafts', 'to', options.to ?? (stage ? [0.1 * stage[0], 0.2 * stage[1]] : [0, 0, 0.1])), from = options.from !== undefined ? placeOf('lightShafts', 'from', options.from) : stage ? inSpace([-0.3 * stage[0], -0.55 * stage[1]]) : null, long = from ? Math.hypot(...[0, 1, 2].map((k) => from[k]! - to[k]!)) : 3 * unit
    if (!(long > 0)) throw new Error('lightShafts: from and to are one point. Give two points')
    const size = options.wide ?? ({ window: [0.4, 0.55], leaves: [1.3, 1.0], door: [0.35, 0.8], room: [1, 1] } as const)[kind].map((v) => v * unit) as unknown as readonly [number, number], half: readonly [number, number] = typeof size === 'number' ? [size, size] : size
    if (!Array.isArray(half) || half.length !== 2 || !half.every((v) => typeof v === 'number' && v > 0 && Number.isFinite(v))) throw new Error(`lightShafts: wide is ${said(options.wide)}. Give half of the width, or half of the width and half of the height, such as [0.4, 0.55]`)
    const panes = options.panes ?? [2, 3]
    if (!Array.isArray(panes) || panes.length !== 2 || !panes.every((n) => Number.isInteger(n) && n >= 1 && n <= 12)) throw new Error(`lightShafts: panes is ${said(panes)}. Give how many there are across and up, such as [2, 3]`)
    const strength = moving('lightShafts', 'strength', options.strength ?? 1, 0, 50), opened = moving('lightShafts', 'opened', options.opened ?? 1, -1e6, 1e6), haze = within('lightShafts', 'haze', options.haze ?? 1, 0, 20), reach = within('lightShafts', 'reach', options.reach ?? (room ? 12 * large : long), 1e-6, 1e6)
    const color: Vec3 = options.colors === undefined ? [0, 0, 0] : lightIn('lightShafts', 'colors', options.colors), way: Vec3 = from ? [0, 1, 2].map((k) => (from[k]! - to[k]!) / long) as unknown as Vec3 : [0, 0, 0], open = (t: number) => Math.min(1, Math.max(0, now_(opened, t)))
    // Where it meets the floor, it lights what is there.
    const points: Record<string, ShaderPointsOptions> = room || stage ? {} : { lamps: { at: from ? [[0, 1, 2].map((k) => to[k]! + way[k]! * Math.min(0.7 * Math.max(...half), 0.4 * long)) as unknown as Vec3] : [[to[0], to[1], to[2] + 0.5 * Math.max(...half)]], color: options.colors ?? '#ffe0b4', strength: (t) => 0.22 * now_(strength, t) * open(t), reach: 2 * Math.max(...half), shown: false } }
    return definePart(airOf({
        name: 'lightShafts', kind: 'air', points,
        uniforms: { target: to, wayOf: way, half_: [half[0], half[1]], long_: long, reach, much: strength as Moving<number>, opened: open, tint: color as readonly number[], panes: [panes[0]!, panes[1]!] },
        glsl: `
        // How much of the light comes through at a place across the beam, from -1 to 1, and how soft it is.
        float through_(vec2 u, float soft) {
            ${kind === 'window' ? `vec2 c = abs(fract((u * 0.5 + 0.5) * panes) - 0.5);
            float bar = 0.07 + 0.0 * soft, k = soft + 0.02;
            return smoothstep(0.5 - 0.5 * bar + 0.5 * k, 0.5 - 0.5 * bar - 0.5 * k, c.x) * smoothstep(0.5 - 0.5 * bar + 0.5 * k, 0.5 - 0.5 * bar - 0.5 * k, c.y);` : kind === 'leaves' ? `float gap = tile(vec3(u * vec2(1.1, 0.9), ${glsl(seed * 1.7)} + 0.02 * time)).x + 0.5 * tile(vec3(u * 2.9 + 7.0, ${glsl(seed * 0.9)} + 0.05 * time)).x;
            return 1.5 * smoothstep(0.04 - soft * 0.2, 0.20 + soft * 0.2, gap) * smoothstep(1.0, 0.6, abs(u.x)) * smoothstep(1.0, 0.6, abs(u.y));` : 'return 1.0;'}
        }
        vec4 through(Ray r, float t) {
            if (much <= 0.0${kind === 'door' ? ' || opened <= 0.0' : ''}) return vec4(0.0, 0.0, 0.0, 1.0);
            vec3 way = ${from ? 'wayOf' : 'worldSunWay(target)'}, sum = vec3(0.0);
            float s0 = 0.0, s1 = min(t, ${room ? 'reach' : '1e4'});
${room ? '' : `            // The beam is a prism along the light.
            vec3 x = normalize(abs(way.z) < 0.99 ? cross(UP, way) : vec3(1.0, 0.0, 0.0)), y = cross(way, x), o = r.origin - target;
            vec3 a = vec3(dot(o, x), dot(o, y), dot(o, way)), d = vec3(dot(r.direction, x), dot(r.direction, y), dot(r.direction, way)), low = vec3(-half_, -reach), high = vec3(half_, long_);
            ${kind === 'door' ? 'high.x = half_.x * (2.0 * opened - 1.0);' : ''}
            if (!inBox(Ray(a, d), low, high, s0, s1)) return vec4(0.0, 0.0, 0.0, 1.0);
            s0 = max(s0, 0.0);
            s1 = min(s1, t);`}
            float wide = s1 - s0;
            if (wide <= 0.0) return vec4(0.0, 0.0, 0.0, 1.0);
            const int N = ${kind === 'leaves' ? 6 : 8};
            // One of the places asks for the shadows of the things, another one in each sample, because that costs the most.
            int asked = int(random(44) * float(N));
            vec3 at = r.origin + r.direction * (s0 + 0.5 * wide);
            float c = dot(r.direction, way), phase = 0.30 + 0.9 * pow(0.5 + 0.5 * c, 5.0);
            for (int i = 0; i < N; i++) {
                float s = s0 + wide * (float(i) + random(40, i)) / float(N);
                vec3 p = r.origin + r.direction * s;
                if (i == asked) at = p;
                float lit = 1.0;
${room ? `                vec3 day = worldSun(p)${options.colors === undefined ? '' : ' / max(luma(worldSunColor(p)), 1e-3) * tint * 2.2'};` : `                vec3 q = a + d * s, day = ${options.colors === undefined ? 'worldSunColor(target)' : 'tint * 2.2'};
                ${options.colors === undefined ? '// Where the world has no sun, it has one of its own.\n                day = mix(vec3(2.0, 1.75, 1.4), day, smoothstep(0.0, 0.2, max(day.r, max(day.g, day.b))));' : ''}
                float gone = clamp((long_ - q.z) / long_, 0.0, 2.0);
                lit = through_(${kind === 'door' ? 'vec2(0.0)' : 'q.xy / half_'}, 0.12 * gone) * smoothstep(-reach, 0.0, q.z) * mix(1.25, 0.65, min(gone, 1.0));
                ${kind === 'door' ? 'float edge = 0.03 + 0.22 * gone; lit *= smoothstep(0.0, edge, (high.x - q.x) / half_.x) * smoothstep(0.0, edge, (q.x + half_.x) / half_.x) * smoothstep(0.0, edge, 1.0 - abs(q.y) / half_.y) * 0.75;' : ''}`}
                if (lit * max(day.r, max(day.g, day.b)) < 0.004) continue;
                float dusty = 0.62 + 0.75 * max(tile(p * ${glsl(room ? 0.9 : 0.7 / Math.max(...half))} + ${glsl(seed)}).x + 0.15, 0.0);
                sum += day * lit * dusty;
            }
${shadows && !stage ? '            if (max(sum.r, max(sum.g, sum.b)) > 0.004) sum *= open(at, way, 1e3, 0.04);\n' : ''}            float air_ = ${glsl(haze * (room ? 0.16 : 0.11))} * wide / ${room ? glsl(2.4 * large) : 'min(half_.x, half_.y)'};
            return vec4(sum / float(N) * (much * phase * ${room ? 'air_' : '(1.0 - exp(-air_))'}), exp(-0.1 * air_));
        }`,
    }, (all) => make(given, all)))
}
