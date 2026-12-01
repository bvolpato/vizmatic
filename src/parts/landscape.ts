/** A ready landscape for farWorld: a lake between woods and hills, with a town on the far shore if you want, in the light of each hour of a film. */
import type { FilmDefinition, Hours, ShaderOptions } from '../stage'
import type { FarWorldOptions } from './far-world'
import { hoursOf, known, oneOf, within } from './options'
import { HILLS, SKY, WOOD } from './landscape-glsl'
import { stillWater } from './still-water'

export interface LandscapeOptions {
    /** The hours of the film. Each has its own pictures. An hour can have `mist`, from 0 to 1, and `clouds`, from 0 to 1. */
    hours: Hours
    /** Other hills and other trees. Defaults to 1. */
    seed?: number
    /** Where the wood of the near shore is open, so that the far shore is seen: from and to, in meters from the middle. null is a wood with no gap. Defaults to [9, 43]. */
    gap?: readonly [from: number, to: number] | null
    /** A town on the far shore: true is behind the gap, and a number is how far to the right of the middle, in meters. Defaults to false. */
    town?: boolean | number
    /** The colors of the leaves. 'late' is green with first yellow ones, and 'autumn' has red and gold. Defaults to 'late'. */
    season?: 'late' | 'autumn'
}
/** What farWorld needs of a landscape, and the films of its pictures for renderPlates, by the names of their files. */
export interface Landscape {
    readonly plates: Readonly<Record<string, FilmDefinition>>
    /** The options of farWorld for pictures in a folder: `farWorld(lake.from(new URL('./plates/', import.meta.url)))`. What you give is in place of them. */
    from(folder: string | URL, more?: Partial<FarWorldOptions>): FarWorldOptions
}

const KEYS: readonly (keyof LandscapeOptions)[] = ['hours', 'seed', 'gap', 'town', 'season']
/** The camera of the pictures. They have little under the horizon, and they are wide, so that a film can look to the sides. */
const CAMERA = { eye: [0, -8, 1.6], lens: 1680, horizon: 390, size: [2560, 1080] } as const
/** The distances: the sky, the far shore and the near shore. */
const LAYERS = [['sky', 4000, SKY], ['hills', 452, HILLS], ['wood', 112, WOOD]] as const
/** How far the two shores are from the camera, and how far to the side a picture shows the near one. */
const NEAR = 120, FAR = 460, SIDE = 91
/** How much mist lies on the water at the hours of the library. */
const MIST: Readonly<Record<string, number>> = { night: 0.35, dawn: 0.9, day: 0.1, overcast: 0.4, gold: 0.22, dusk: 0.35 }
type Light = Readonly<Record<string, unknown>>

export function landscape(options: LandscapeOptions, plate: (options: ShaderOptions, more: Pick<FarWorldOptions, 'size'>) => FilmDefinition): Landscape {
    const who = 'farWorld.landscape'
    known(who, options, KEYS)
    const hours = hoursOf(who, options.hours), { gap = [9, 43], town = false } = options
    if (!hours) throw new Error(`${who}: hours is ${typeof options.hours === 'string' ? `'${String(options.hours)}'` : String(options.hours)}. Give the hours of the film, such as hours([[0, 'dawn'], [8, 'gold']])`)
    const seed = within(who, 'seed', options.seed ?? 1, -1000, 1000), season = oneOf(who, 'season', options.season ?? 'late', ['late', 'autumn'])
    if (gap !== null && (!Array.isArray(gap) || gap.length !== 2 || !gap.every((v) => typeof v === 'number' && Number.isFinite(v)) || gap[1] - gap[0] < 4 || gap[0] < -SIDE || gap[1] > SIDE)) throw new Error(`${who}: gap is ${JSON.stringify(gap)}. Give where the wood is open, from and to in meters from -${SIDE} to ${SIDE}, such as [9, 43], or null for none`)
    if (typeof town !== 'boolean') within(who, 'town', town, -400, 400)
    const seen = gap ? gap.map((v) => Math.round(v * FAR / NEAR)) as [number, number] : null
    if (typeof town === 'number' && (!seen || town < seen[0] || town > seen[1])) throw new Error(`${who}: town is ${town}, and ${seen ? `through the gap one sees ${seen[0]} to ${seen[1]} m of the far shore` : 'with no gap the wood hides it'}. Give ${seen ? 'a place there, or true' : 'a gap, such as [9, 43]'}`)
    if (town === true && gap === null) throw new Error(`${who}: there is a town and no gap, so the wood hides it. Give a gap, such as [9, 43]`)
    // The hours by their names, each with its own light.
    const lights = new Map<string, Light>()
    hours.names.forEach((name, k) => {
        const light = hours.states[k] as unknown as Light, before = lights.get(name)
        if (!/^[A-Za-z0-9_-]+$/.test(name)) throw new Error(`${who}: the hour ${JSON.stringify(name)} has no name for a file. Give it one with letters and digits, such as { hour: 'day', name: 'noon' }`)
        if (before && JSON.stringify(before) !== JSON.stringify(light)) throw new Error(`${who}: two hours are ${name}, and their light is not the same. Give one of them another name, such as { hour: 'day', name: 'noon' }`)
        for (const key of ['mist', 'clouds']) if (light[key] !== undefined) within(who, `${key} of ${name}`, light[key], 0, 1)
        lights.set(name, light)
    })
    const mistOf = (light: Light, name: string): number => (light.mist as number | undefined) ?? MIST[name] ?? 0.3 * (light.fog as number)
    const plates: Record<string, FilmDefinition> = {}, at = town === true ? (gap![0] + gap![1]) / 2 * FAR / NEAR : town === false ? 0 : town
    for (const [name, light] of lights) for (const [layer, , glsl] of LAYERS) {
        const mist = mistOf(light, name)
        plates[`${layer}-${name}`] = plate({
            glsl, camera: { eye: CAMERA.eye, target: [0, 0, CAMERA.eye[2]], lens: CAMERA.lens, center: [0, CAMERA.horizon] },
            uniforms: {
                toSun: light.toSun as [number, number, number], sun: light.sun as [number, number, number], sky: light.sky as [number, number, number], low: light.low as [number, number, number], fog: light.fog as number, lamps: light.lamps as number,
                mist, thick: 0.0003 + 0.0009 * mist, cloudy: (light.clouds as number | undefined) ?? 0.8, seed, openFrom: gap ? gap[0] : 1e5, openTo: gap ? gap[1] : 1e5 + 50, townOn: town === false ? 0 : 1, townAt: at, autumn: season === 'autumn' ? 1 : 0,
            },
        }, { size: CAMERA.size })
    }
    return {
        plates,
        from(folder, more = {}) {
            const file = (name: string): string | URL => (typeof folder === 'string' ? `${folder.replace(/\/$/, '')}/${name}.png` : new URL(`${name}.png`, folder.href.replace(/\/?$/, '/')))
            // The mist lies on the water between the jetty and the shore too.
            const fog = (time: number): number => { const { from, to, u } = hours.mix(time), m = (k: number) => mistOf(hours.states[k] as unknown as Light, hours.names[k]!); return 0.3 * (m(from) + (m(to) - m(from)) * u) ** 2 }
            return { light: hours, ...CAMERA, texels: 3600, world: stillWater({ light: hours, swell: 0.1, fog }), layers: LAYERS.map(([layer, far]) => ({ at: far, pictures: Object.fromEntries([...lights.keys()].map((name) => [name, file(`${layer}-${name}`)])) })), ...more }
        },
    }
}
