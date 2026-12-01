/** How a tabletop looks, as data: the things with their materials, inks and font, and the place with its ground and its light. */
import { css, lerp, mixColor, parseColor, type FontFamily, type HourLight, type Hours } from '../stage'
import type { TablePlace } from './places'

export type TableVec = readonly [number, number, number]
/** A color of the stage, such as '#c0392b' or 'teal'. */
type Hex = string

/** The light on the table. Colors of light are numbers that can be over 1. */
export interface TableLight {
    /** The way to the sun. */
    sun: TableVec
    /** The light of the sun, through a window with a branch before it. 0 is no sun. */
    light: TableVec
    /** The light of the sky on what looks to the window. */
    sky: TableVec
    /** The light of the room, which comes from all sides and is in all mirrors. */
    room: TableVec
    /** The light of a lamp over the table, and where the lamp is over the picture. 0 is no lamp. */
    lamp?: TableVec
    lampAt?: TableVec
    /** How far the lamp lights, in hundreds of stage pixels. Defaults to 9. */
    pool?: number
    /** The window as a pale field on the table, for the evening. */
    pane?: TableVec
    /** How much of the window is open, from 0, with its bars and its branch, to 1, with no shadow. */
    open?: number
    /** How dark the table is, from 0 to 1. Print on it is then light. */
    dark?: number
    /** How much light the line of a model gives. Defaults to 1. */
    glow?: number
}

export type TableGrain = 'glaze' | 'paper' | 'lacquer' | 'wood' | 'brass' | 'plaster' | 'stone'
export interface TableSkin {
    color: Hex
    grain: TableGrain
    /** How rough it is, from 0 to 1. */
    rough: number
    /** How much of the room it mirrors, from 0. */
    gloss: number
    /** How much light goes through it, as through porcelain, from 0 to 1. */
    soft?: number
}
/** The color of each role. */
export interface TableInks extends TableMeanings { plain: Hex; quiet: Hex }

/** What a color means, in each material: text for people, numbers for the machine, shares, and what is right. */
export interface TableTheme {
    name: string
    /** The color of each meaning on a pale ground, on a dark ground, and on a body. */
    ink: { pale: TableMeanings; dark: TableMeanings; body: TableMeanings }
    /** Plates, the painted edge of a block, and the key of a row, with the color of what is on them. The materials say what they are made of. */
    paint: Partial<TableSkin> & { color: Hex; ink: Hex }
    /** Bars of a share or a probability, and beams of light. */
    share: Partial<TableSkin> & { color: Hex }
    /** The cells of a vector: plus, minus, and nothing. */
    vector: { plus: Hex; minus: Hex; zero: Hex }
    /** What a thing has that we look at now. */
    lit: Hex
}
export interface TableMeanings { word: Hex; number: Hex; share: Hex; accent: Hex }
/** The things: what they are made of, and the font. */
export interface TableMaterials {
    name: string
    font: FontFamily
    /** Blocks, rows, cards and tiles. */
    body: TableSkin
    /** How the word of a block is made. */
    letters: 'raised' | 'pressed'
    /** Makes all strokes wider, as a part of the height of a capital: dark letters in bright light look thin. Defaults to 0. */
    fat?: number
    /** Plates and keys, and bars. Their colors are those of the theme. */
    paint: Omit<TableSkin, 'color'>
    share: Omit<TableSkin, 'color'>
    /** The machine, dark cards and sockets. `line` is the light along its rim. */
    model: TableSkin & { ink: Hex; line: Hex }
    /** Print with no meaning of its own, on a pale ground, on a dark ground, and on a body. */
    print: { pale: { plain: Hex; quiet: Hex }; dark: { plain: Hex; quiet: Hex }; body: { plain: Hex; quiet: Hex } }
    /** The place that it is in, where a film names none. */
    place: string
}

/** Materials with the colors of a theme. */
export interface TableLook extends Omit<TableMaterials, 'paint' | 'share'> {
    paint: TableSkin & { ink: Hex }
    share: TableSkin
    vector: TableTheme['vector']
    lit: Hex
    ink: { pale: TableInks; dark: TableInks; body: TableInks }
}
export const themed = (look: TableMaterials, theme: TableTheme): TableLook => ({
    ...look, paint: { ...look.paint, ...theme.paint }, share: { ...look.share, ...theme.share }, vector: theme.vector, lit: theme.lit,
    ink: { pale: { ...look.print.pale, ...theme.ink.pale }, dark: { ...look.print.dark, ...theme.ink.dark }, body: { ...look.print.body, ...theme.ink.body } },
})

/** Text is red, a number of the machine is cobalt, a share is amber, plus is warm, and minus is cool. */
export const signal: TableTheme = {
    name: 'signal', lit: '#ffc53d', paint: { color: '#1a49c8', ink: '#f7f8fb' }, share: { color: '#e88e00' }, vector: { plus: '#ff7a1c', minus: '#1d5bd2', zero: '#34373d' },
    ink: {
        pale: { word: '#b21525', number: '#0f3cae', share: '#804700', accent: '#0d6b4f' },
            dark: { word: '#ffa0a4', number: '#b8d0ff', share: '#ffd27f', accent: '#a5ecca' },
            body: { word: '#b81626', number: '#1442b8', share: '#8f5000', accent: '#0d6b4f' },
    },
}
/** Oxblood, brass and copper: one warm family, for a film where no color has a meaning of its own. */
export const warm: TableTheme = {
    name: 'warm', lit: '#ffcb45', paint: { color: '#dfa84c', ink: '#120b04', grain: 'brass', rough: 0.3, gloss: 1 },
        share: { color: '#b5592b', grain: 'brass', rough: 0.32, gloss: 1 }, vector: { plus: '#ff8a2a', minus: '#4f9dff', zero: '#2c2723' },
    ink: {
        pale: { word: '#7c1a12', number: '#6d4a10', share: '#8f3f1a', accent: '#1d5b40' },
            dark: { word: '#ffbf9e', number: '#f0c274', share: '#f6b288', accent: '#9fd8b4' },
            body: { word: '#6a140d', number: '#5c3d0a', share: '#7c3312', accent: '#174a34' },
    },
}

/** White porcelain with raised letters, glossy paint, and a machine of graphite with a line of cold light. */
export const porcelain: TableMaterials = {
    name: 'porcelain', font: 'sans', place: 'daylight', letters: 'raised',
    body: { color: '#f9f8f6', grain: 'glaze', rough: 0.12, gloss: 1.1, soft: 1 },
    paint: { grain: 'glaze', rough: 0.16, gloss: 0.8 }, share: { grain: 'glaze', rough: 0.16, gloss: 0.8 },
    model: { color: '#262a31', grain: 'lacquer', rough: 0.22, gloss: 0.7, ink: '#f4f5f7', line: '#9cc4ff' },
    print: { pale: { plain: '#17191d', quiet: '#3f3f44' }, dark: { plain: '#f1f4ff', quiet: '#c2c9da' }, body: { plain: '#1b1e23', quiet: '#6f6d6a' } },
}
/** Thick paper with pressed letters, enamel, and a machine of walnut with a line of warm light. */
export const letterpress: TableMaterials = {
    name: 'letterpress', font: 'text-serif', place: 'workbench', letters: 'pressed', fat: 0.016,
    body: { color: '#efe4cf', grain: 'paper', rough: 0.95, gloss: 0.05 },
    paint: { grain: 'glaze', rough: 0.3, gloss: 0.5 }, share: { grain: 'glaze', rough: 0.3, gloss: 0.5 },
    model: { color: '#311b0e', grain: 'wood', rough: 0.36, gloss: 0.5, ink: '#f4e4c6', line: '#ffc27a' },
    print: { pale: { plain: '#1f1812', quiet: '#4a4036' }, dark: { plain: '#f7ecd6', quiet: '#d2c6b2' }, body: { plain: '#1c150f', quiet: '#7a6d5c' } },
}

export const MATERIALS_BY_NAME: Readonly<Record<string, TableMaterials>> = { porcelain, letterpress }
export const THEMES_BY_NAME: Readonly<Record<string, TableTheme>> = { signal, warm }

/** A color between two. */
export const blend = (a: string, b: string, u: number): string => (u <= 0 ? a : u >= 1 ? b : css(mixColor(parseColor(a), parseColor(b), u)))

const mix3 = (a: TableVec, b: TableVec, u: number): TableVec => [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)]
const ZERO: TableVec = [0, 0, 0]
export type FullLight = Required<TableLight>
export const fullLight = (light: TableLight): FullLight => ({ lamp: ZERO, lampAt: [-2.4, -2.2, 6.6], pool: 9, pane: ZERO, open: 0, dark: 0, glow: 1, ...light })
export const mixLight = (a: FullLight, b: FullLight, u: number): FullLight => {
    if (u <= 0) return a
    if (u >= 1) return b
    return {
        sun: mix3(a.sun, b.sun, u), light: mix3(a.light, b.light, u), sky: mix3(a.sky, b.sky, u), room: mix3(a.room, b.room, u), lamp: mix3(a.lamp, b.lamp, u), lampAt: mix3(a.lampAt, b.lampAt, u),
        pool: lerp(a.pool, b.pool, u), pane: mix3(a.pane, b.pane, u), open: lerp(a.open, b.open, u), dark: lerp(a.dark, b.dark, u), glow: lerp(a.glow, b.glow, u),
    }
}

/** The light at each time: one name, names with their times, or the hours of the film. Between two names, the light goes over in `OVER` seconds. */
export type TableLightPlan = string | TableLight | readonly (readonly [at: number, light: string | TableLight])[] | Hours
const OVER = 2.4
/** The keys of a table light that hours can have too, beside those of the library. */
const OF_TABLE = ['lamp', 'lampAt', 'pool', 'pane', 'open', 'dark', 'glow'] as const
/** The light of an hour on a table: where it is dark, print is light, and the lamp over the table is lit. */
function hourLight(h: HourLight): FullLight {
    const luma = (v: TableVec) => 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2], times = (v: TableVec, by: number, color = 1): TableVec => v.map((x) => (luma(v) + (x - luma(v)) * color) * by) as unknown as TableVec
    const room = times(mix3(h.sky, h.low, 0.5), 1.35, 0.6), u = Math.max(0, Math.min(1, (0.17 - luma(room)) / 0.09)), dark = u * u * (3 - 2 * u), own = h as HourLight & Partial<FullLight>
    return { ...fullLight({ sun: h.toSun, light: times(h.sun, 2.4), sky: times(h.sky, 0.46), room, lamp: times([1, 0.69, 0.4], 3.2 * h.lamps * (1 - 0.9 * dark) + 0.3 * dark), dark, glow: 1 + 1.6 * dark }), ...Object.fromEntries(OF_TABLE.flatMap((key) => (own[key] === undefined ? [] : [[key, own[key]]]))) }
}
export function lightAt(place: TablePlace, plan: TableLightPlan | undefined): (t: number) => FullLight {
    if (typeof plan === 'function') {
        const missing = typeof plan.mix !== 'function' ? 'uniforms' : (['toSun', 'sun', 'sky', 'low', 'lamps'] as const).find((key) => !(key in plan.uniforms))
        if (missing) throw new Error(typeof plan.mix !== 'function' ? "tabletop: light is a function. Give hours([[0, 'day'], [14, 'gold']]), or names with their times: [[0, 'noon'], [14, 'gold']]" : `tabletop: light is hours with no ${missing}. Begin them with one of the library, such as hours([[0, { hour: 'day' }]])`)
        let last: { hour: unknown; light: FullLight } | null = null
        return (t) => { const hour = plan(t); if (last?.hour !== hour) last = { hour, light: hourLight(hour as HourLight) }; return last!.light }
    }
    const named = (value: string | TableLight): FullLight => {
        if (typeof value !== 'string') return fullLight(value)
        const light = place.lights[value]
        if (!light) throw new Error(`tabletop: there is no light ${JSON.stringify(value)} in the place ${place.name}. The lights are ${Object.keys(place.lights).map((one) => `'${one}'`).join(', ')}. Or give a light of your own`)
        return fullLight(light)
    }
    const list = plan === undefined ? [[0, Object.keys(place.lights)[0]!] as const] : Array.isArray(plan) ? plan as readonly (readonly [number,
        string | TableLight])[] : [[0, plan as string | TableLight] as const]
    if (list.length === 0 || list.some((one) => !Array.isArray(one) || typeof one[0] !== 'number')) throw new Error(`tabletop: light is ${JSON.stringify(plan)?.slice(0, 60)}. Give a name, such as 'noon', or names with their times: [[0, 'noon'], [14, 'gold']]`)
    const keys = list.map(([at, value]) => ({ at, light: named(value) })).sort((a, b) => a.at - b.at)
    if (keys.length === 1) return () => keys[0]!.light
    return (t) => keys.slice(1).reduce((light, key) => { const x = Math.max(0, Math.min(1, (t - key.at + OVER / 2) / OVER)); return mixLight(light, key.light, x * x * (3 - 2 * x)) }, keys[0]!.light)
}
