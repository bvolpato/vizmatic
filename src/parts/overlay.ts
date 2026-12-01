/** Air over the stage, with no scene. */
import { shader, type ShaderNode, type ShaderPart } from '../stage'
import { onStage } from './grains'
import { known, oneOf } from './options'

export interface OverlayOptions {
    /** What is under it. Over 'dark', all of it is light, with a glow. Over 'light', it is paint with the color of the light, so that it is seen on a bright page. Defaults to 'dark'. */
    over?: 'dark' | 'light'
    /** How much of the light the lens spreads around bright things, from 0 to 1. Defaults to 0.08, and to 0 over 'light'. */
    glare?: number
    /** How much light there is, as a factor. Defaults to 1. */
    exposure?: number | ((time: number) => number)
    /** The size of the picture on the stage. Defaults to the frame. */
    width?: number
    height?: number
}

/** The points of a part as paint: each has its color in full, and one with little light is small. */
function painted(part: ShaderPart): ShaderPart {
    const points = Object.entries(part.points ?? {}).map(([name, p]) => {
        const of = <T>(value: unknown, time: number): T => (typeof value === 'function' ? (value as (time: number) => T)(time) : value) as T, light = (list: Float32Array, i: number) => Math.max(list[i * 3]!, list[i * 3 + 1]!, list[i * 3 + 2]!)
        // Points of a part that a film wrote can have one color.
        if (!(of(p.color, 0) instanceof Float32Array && of(p.size, 0) instanceof Float32Array)) return [name, { ...p, cover: 1 }] as const
        // The same lists give the same list, so a still picture is drawn one time. A size comes from the list of the sizes and that of the light.
        const colors = new WeakMap<Float32Array, Float32Array>(), sizesOf = new WeakMap<Float32Array, WeakMap<Float32Array, Float32Array>>(), once = <T>(kept: WeakMap<Float32Array, T>, list: Float32Array, make: () => T): T => kept.get(list) ?? (kept.set(list, make()), kept.get(list)!)
        return [name, {
            ...p, strength: 1, cover: (p.cover ?? 0) > 0 ? 1 : Math.min(1, of<number>(p.strength ?? 1, 0)),
            color: (time: number) => { const list = of<Float32Array>(p.color, time); return once(colors, list, () => list.map((v, k) => v / Math.max(light(list, Math.floor(k / 3)), 1e-6))) },
            size: (time: number) => { const list = of<Float32Array>(p.color, time), sizes = of<Float32Array>(p.size, time); return once(once(sizesOf, list, () => new WeakMap()), sizes, () => sizes.map((v, i) => v * Math.sqrt(Math.min(1, light(list, i))))) },
        }] as const
    })
    return { ...part, points: Object.fromEntries(points) }
}

/** Air over a bright page: what covers has its color, and light is paint of its color. */
const PAPER = `vec4 light(Ray ray) {
    vec4 a = through(ray, 1e5);
    float most = max(a.r, max(a.g, a.b)), cover = 1.0 - a.a, more = 1.0 - exp(-1.4 * max(most - cover, 0.0));
    vec3 c = a.rgb * min(cover / max(most, 1e-5), 1.0) + a.a * more * 0.92 * a.rgb / max(most, 1e-5);
    cover += a.a * more;
    return vec4(c / max(cover, 1e-4), cover);
}`

/** How far the eye is, in pixels of the stage. What comes 600 nearer is half as large again. */
const FAR = 1800

/**
 * Sparks, streams and swarms over what is on the stage: `s.add(overlay(stream({ from: [-400, 0], to: [400, 80] })))`. A point [x, y] of a part is
 * a place of the stage. A point [x, y, z] is too, with how far away it is in y, and up in z. All sizes are pixels of the stage.
 */
export function overlay(parts: ShaderPart | readonly ShaderPart[], options: OverlayOptions = {}): ShaderNode {
    const list = Array.isArray(parts) ? parts as readonly ShaderPart[] : [parts as ShaderPart]
    known('overlay', options, ['over', 'glare', 'exposure', 'width', 'height'])
    const { over = 'dark', ...rest } = options, dark = oneOf('overlay', 'over', over, ['dark', 'light']) === 'dark'
    list.forEach((part, i) => { if (part?.kind !== 'air' && part?.kind !== 'tool') throw new Error(`overlay: part ${i} is ${part?.kind ? `${part.name}, a ${part.kind}` : String(part)}. Give air, such as stream() or flyingDrops(). A world and things are for shader({ parts })`) })
    // A part with no places has those of this stage.
    const { size } = shader({ name: 'overlay', glsl: 'vec4 paint(vec2 at) { return vec4(0.0); }', ...(options.width !== undefined ? { width: options.width } : {}), ...(options.height !== undefined ? { height: options.height } : {}) }), there = list.map((part) => onStage(part, size))
    const node = shader({
        name: 'overlay', camera: { eye: [0, -FAR, 0], target: [0, 0, 0], lens: FAR }, samples: { film: list.some(({ glsl }) => glsl !== '') ? 12 : 4, draft: 2 }, parts: dark ? there : there.map(painted), glare: dark ? 0.08 : 0, vignette: 0, grain: 0, tone: dark ? 'film' : 'plain',
        glsl: dark ? 'vec3 light(Ray ray) { return through(ray, 1e5).rgb; }' : PAPER, ...rest,
    })
    return dark ? node.set('blend', 'screen') : node
}
