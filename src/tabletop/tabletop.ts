/** A table with the things of a film on it. One state, and two views of it: flat marks, and solid things in the light of a room. */
import { dynamic, group, letters, numbers, pathBounds, shader, text, type FontFamily, type Node, type PartPlace, type ShaderPart, type Stage } from '../stage'
import type { CameraView } from '../stage'
import { middleOf, steepness } from './camera'
import { flatPicture, overMarks, Prints, stripMarks, type TableStrip } from './flat'
import { darkTexts, findingsOf, looksAt } from './guards'
import { lightAt, LOOKS_BY_NAME, themed, THEMES_BY_NAME, type TableLightPlan, type TableMaterials, type TableTheme } from './looks'
import { clamp01, lerp, TRACK, Type, weightOf, type Weight } from './measure'
import { GRID_H, GRID_W, MOST, MOST_BEAMS, MOST_GLASS, pack, Sheets, TEXELS, TONE_SIDE, type Packed } from './pack'
import { PLACES_BY_NAME, type TablePlace } from './places'
import { C, onTable, PX } from './project'
import { Pictures, PLACE, type Box, type Maker, type State, type TablePicture, type TableSpotlight, type TableThings } from './state'
import { worldGlsl } from './world'

/** A thing of the film for the solid view. */
export interface TableSolidOptions {
    /** How wide and high it is on the picture, in stage pixels. The flat view draws this box. */
    size: readonly [number, number]
    /** The part, with its places: `(at) => castBell({ at, height: 1 })`, or `(at) => definePart({ name: 'crane', kind: 'thing', at, bound: 1, glsl })`. */
    part: (at: (time: number) => PartPlace[]) => ShaderPart
    /** How many stage pixels one unit of the part is. Defaults to 100. */
    unit?: number
    /** How many of them can be on the table at one time. Defaults to 1. */
    most?: number
}

export interface TabletopOptions {
    /** What the things are made of, and the font: 'porcelain', 'letterpress', or a look of your own: { ...porcelain, font: poster }. Defaults to 'porcelain'. */
    look?: 'porcelain' | 'letterpress' | TableMaterials
    /** What each color means, the same in each look: 'signal' (text is red, a number of the machine is cobalt, a share is amber), 'warm', or a theme of your own: { ...signal, lit: '#7bd88f' }. Defaults to 'signal'. */
    theme?: 'signal' | 'warm' | TableTheme
    /** Where the things are: 'daylight', 'workbench', 'nightHall', or a place of your own, with GLSL. Defaults to the place of the look. */
    place?: 'daylight' | 'workbench' | 'nightHall' | TablePlace
    /** The light by its name, or names with their times: [[0, 'noon'], [14, 'gold']]. Defaults to the first light of the place. */
    light?: TableLightPlan
    /** The font. Defaults to that of the look. */
    font?: FontFamily
    /** 'flat' draws marks on the CPU, to test what the film teaches. 'solid' draws things in space on a GPU. Defaults to VIZMATIC_TABLETOP of the environment, and to 'solid'. */
    view?: 'solid' | 'flat'
    /** What is on the table: a list, or a function of the time and of a kit with places and moves. For a film of one picture. */
    things?: TableThings
    /** The shots of the one picture. */
    camera?: TablePicture['camera']
    /** Pictures one after the other, with the way of the camera between them. */
    pictures?: readonly TablePicture[]
    /** The path of the film, over the picture. */
    strip?: TableStrip
    /** The thing that is named is the brightest and the sharpest: when the light and the focus go to which thing. [[5.2, 'cat'], [7.1, ['a', 'b']], [9, null]]. null is all. */
    spotlight?: readonly TableSpotlight[]
    /** Things of the film for the solid view, by their names. */
    solids?: Readonly<Record<string, TableSolidOptions>>
    /** The time that the table shows, in seconds of the film. Defaults to the time of the stage, and to the end of the film. */
    from?: number
    to?: number
    /** How much the camera moves by itself, from 0, where it stands, to 1. Defaults to 0.5. */
    sway?: number
    /** How much is out of focus before and behind the middle, from 0. Defaults to 1. */
    depth?: number | ((t: number) => number)
    /** The samples of the solid view, as in `shader`. Defaults to { film: 16, most: 32 }. */
    samples?: number | { film: number; draft?: number; least?: number; most?: number }
    /** What can be read stays in this part of the frame, in stage pixels from the middle. Defaults to 912, and to 448 at the bottom, where a player has its captions. */
    safe?: { readonly side?: number; readonly top?: number; readonly bottom?: number }
    /** What a message and `vizmatic film --cost` call it. Defaults to 'tabletop'. */
    name?: string
}

const KEYS: readonly (keyof TabletopOptions)[] = ['look', 'theme', 'place', 'light', 'font', 'view', 'things', 'camera', 'pictures', 'strip', 'spotlight', 'solids', 'from', 'to', 'sway', 'depth', 'samples', 'safe', 'name']

export interface Tabletop {
    /** The node on the stage, for a fade. */
    readonly node: Node
    readonly view: 'solid' | 'flat'
    /** What is on the table at a time, as both views draw it. */
    state(t: number): State
    /** The box of a thing on the picture at a time, in stage pixels, with the camera. Null when it is not there. */
    box(id: string, t: number): Box | null
}

/** The view that the environment asks for. A bundle for a page has its value in place of the variable. */
function viewAsked(): string | undefined {
    try { return process.env.VIZMATIC_TABLETOP || undefined } catch { return undefined }
}

const said = (value: unknown): string => (typeof value === 'function' ? 'a function' : JSON.stringify(value)?.slice(0, 60) ?? String(value))

/**
 * A table with plain things on it, in stage pixels: `tabletop(s, { things: (t, kit) => [{ kind: 'label', text: 'token' }] })`. It puts
 * itself on the stage. The solid view is a picture of a GPU, and the flat view is for a first test: both have one layout.
 */
export function tabletop(s: Stage, options: TabletopOptions): Tabletop {
    if (!s || typeof s.add !== 'function') throw new Error('tabletop: the first argument is not the stage of the film. Write tabletop(s, { things: ... }) in film((s) => { ... })')
    if (!options || typeof options !== 'object') throw new Error('tabletop: there are no options. Give what is on the table: tabletop(s, { things: [{ kind: \'label\', text: \'token\' }] })')
    for (const key of Object.keys(options)) if (!KEYS.includes(key as keyof TabletopOptions)) throw new Error(`tabletop: there is no option ${key}. The options are ${KEYS.join(', ')}`)
    const named = <T extends object>(key: 'look' | 'theme' | 'place', given: string | T, list: Readonly<Record<string, T>>, own: string): T => {
        const found = typeof given === 'object' ? given : list[given]
        if (!found || typeof found !== 'object') throw new Error(`tabletop: ${key} is ${said(given)}. Give ${Object.keys(list).map((one) => `'${one}'`).join(', ')}, or one of your own: ${own}`)
        return found
    }
    const base = named<TableMaterials>('look', options.look ?? 'porcelain', LOOKS_BY_NAME, '{ ...porcelain, font: poster }'), look = themed(options.font === undefined ? base : { ...base, font: options.font }, named<TableTheme>('theme', options.theme ?? 'signal', THEMES_BY_NAME, "{ ...signal, lit: '#7bd88f' }")), place = named<TablePlace>('place', options.place ?? look.place, PLACES_BY_NAME, "{ ...workbench, pale: false }"), asked = options.view ?? viewAsked() ?? 'solid'
    if (asked !== 'solid' && asked !== 'flat') throw new Error(`tabletop: ${options.view === undefined ? 'VIZMATIC_TABLETOP' : 'view'} is ${said(asked)}. Give 'solid' or 'flat'`)
    if ((options.things === undefined) === (options.pictures === undefined)) throw new Error(`tabletop: ${options.things === undefined ? 'there are no things. Give things: (t, kit) => [...], or pictures: [{ things }, ...]' : 'there are things and pictures. Give one of them'}`)
    if (options.pictures && options.pictures.length === 0) throw new Error('tabletop: pictures is an empty list. Give a picture: { things: [...] }')
    const range = (key: 'sway', fallback: number) => { const value = options[key] ?? fallback; if (!(typeof value === 'number' && value >= 0 && value <= 1)) throw new Error(`tabletop: ${key} is ${said(value)}. Give a number from 0 to 1`); return value }
    const sway = range('sway', 0.5), from = options.from ?? s.time, name = options.name ?? 'tabletop', depthAt = (t: number) => (typeof options.depth === 'function' ? options.depth(t) : options.depth ?? 1)
    let end = options.to ?? Infinity
    if (options.to !== undefined && !(options.to > from)) throw new Error(`tabletop: to is ${said(options.to)}, and the table shows from ${from} s. Give a later time`)
    const { strip } = options
    if (strip) {
        if (!Array.isArray(strip.parts) || strip.parts.length < 2 || strip.parts.length > 6) throw new Error(`tabletop: the parts of the strip are ${said(strip.parts)}. Give 3 to 5 names, such as ['cut', 'number', 'choose']`)
        if (strip.at && (strip.at.length > strip.parts.length || strip.at.some((v, i) => typeof v !== 'number' || i > 0 && v <= strip.at![i - 1]!))) throw new Error(`tabletop: at of the strip is ${said(strip.at)}. Give a time for each part, in their order`)
    }
    const { spotlight = [] } = options
    if (!Array.isArray(spotlight) || spotlight.some((one, i) => !Array.isArray(one) || typeof one[0] !== 'number' || i > 0 && one[0] <= spotlight[i - 1]![0])) throw new Error(`tabletop: spotlight is ${said(spotlight)}. Give times that rise, each with the ids of things, or null for all: [[5.2, 'cat'], [9, null]]`)
    const type = new Type(look.font), solids = Object.entries(options.solids ?? {}).map(([key, one]) => {
        if (!one || !Array.isArray(one.size) || one.size.length !== 2 || typeof one.part !== 'function') throw new Error(`tabletop: the solid ${JSON.stringify(key)} is ${said(one)}. Give { size: [240, 300], part: (at) => castBell({ at }) }`)
        return [key, { ...one, unit: one.unit ?? 100, most: one.most ?? 1 }] as const
    })
    const light = lightAt(place, options.light), maker: Maker = { look, place, type, light, solids: Object.fromEntries(solids.map(([key, { size, unit }]) => [key, { size, unit }])) }
    const pictures = new Pictures(options.pictures ?? [{ things: options.things!, ...(options.camera ? { camera: options.camera } : {}) }], from, maker, spotlight), prints = new Prints(look.font)
    pictures.end = end
    if (options.to === undefined) s.checks.push(() => { pictures.end = end = s.time })
    // The film loads the fonts now, so that a frame does not wait for them.
    for (const weight of [600, 700] as const) text('Aa', { font: look.font, weight: weightOf(look.font, weight) })
    const over = dynamic((t) => [...overMarks(pictures.at(t), maker, prints), ...(strip ? stripMarks(strip, t, maker, prints) : [])])
    const capital = pathBounds(text('H', { font: look.font, weight: weightOf(look.font, 700), size: 1000 }).chars[0]!.get('path')!)!.height / 1000
    let picture: Node
    if (asked === 'flat') picture = dynamic((t) => flatPicture(pictures.at(t), maker, prints, s.width, s.height, pictures.litAt(t)))
    else {
        const wide = (value: string, size: number, weight: Weight) => type.wide(value, size, weight), SHUTTER = 1 / 80
        let sheets: Sheets | null = null
        const words = (): Sheets => {
            if (sheets) return sheets
            const made = new Sheets(), last = Math.min(end, from + 3600)
            for (let n = Math.floor(from * 30); n <= Math.ceil(last * 30); n++) made.look(pictures.at(Math.max(from, n / 30)))
            made.close()
            return sheets = made
        }
        const sheetOf = new Map<Weight, ReturnType<typeof letters>>(), sheet = (weight: Weight) => { let one = sheetOf.get(weight); if (!one) { const list = words().lists[weight]; sheetOf.set(weight, one = letters(list.length > 0 ? list : ['-'], { font: look.font, weight: weightOf(look.font, weight), size: 1, detail: 4096, ...(look.fat ? { fat: look.fat } : {}), ...(weight === 800 ? { tracking: TRACK } : {}) })) } return one }
        let done: { t: number; packed: Packed } | null = null
        const at = (t: number): Packed => {
            if (done && done.t === t) return done.packed
            const d = 1 / 240, near = [pictures.at(Math.max(0, t - d)), pictures.at(t + d), Math.min(t, d) + d] as const
            done = { t, packed: pack(pictures.at(t), { look, light: light(t), sheets: words(), cap: capital, wide, near, shutter: SHUTTER }) }
            return done.packed
        }
        /** The camera of the film, with the little life of the one who holds it. It goes around what it looks at, so that the things show their sides. */
        const eye = (t: number): CameraView & { el: number; dist: number } => {
            const { pose, place: at_, pan: pan_ } = pictures.frame(t), [x, y, z] = pose.target, dx = pose.eye[0] - x, dy = pose.eye[1] - y, far = Math.hypot(dx, dy), dist = Math.hypot(far, pose.eye[2] - z), near = clamp01(1.2 - dist / 90)
            const el = Math.atan2(pose.eye[2] - z, far) + sway * (0.009 + 0.006 * near) * Math.sin(t * 0.36 + 2.2), yaw = Math.atan2(dx, -dy) + sway * (0.011 + 0.02 * near) * Math.sin(t * 0.43 + 0.6), gone = at_ * PLACE / PX, { box: b, amount } = pictures.at(t).spot, k = amount * (1 - clamp01((dist - 90) / 10) * 0.5), q = middleOf(b, 0, 0.5), focus = pose.focus as readonly number[]
            return {
                ...pose, el, dist, center: pose.center, target: [x + gone, y, z], eye: [x + gone + dist * Math.sin(yaw) * Math.cos(el), y - dist * Math.cos(yaw) * Math.cos(el), z + dist * Math.sin(el)], lens: pose.lens * (1 + sway * 0.004 * Math.sin(t * 0.31 + 1)),
                focus: [lerp(focus[0]!, q[0] + pan_ / PX, k) + gone, lerp(focus[1]!, q[1], k), 0.3], aperture: pose.aperture * depthAt(t) * (1 + 0.3 * amount),
            }
        }
        const { film } = place, dark = (t: number) => light(t).dark, spot = (kind: string) => (t: number): PartPlace[] => {
            const state = pictures.at(t), list = state.atoms.flatMap((one): PartPlace[] => {
                if (one.atom !== 'solid' || one.name !== kind) return []
                const p = onTable((one.x - state.pan) / PX, -(one.y + one.h * 0.36) / PX, 0)
                return [{ at: [p.x, p.y, one.lift / PX / C], scale: one.size / PX * p.k * clamp01(one.a * 1.02), turn: one.turn }]
            }), most = solids.find(([key]) => key === kind)![1].most
            if (list.length > most) throw new Error(`tabletop: ${list.length} solids ${JSON.stringify(kind)} are on the table at ${t.toFixed(2)} s, and it has room for ${most}. Give most: ${list.length} in solids`)
            return [...list, ...Array.from({ length: most - list.length }, (): PartPlace => ({ at: [0, 0, 0], scale: 0 }))]
        }
        const parts = solids.map(([key, one]) => one.part(spot(key)))
        picture = shader({
            name, samples: options.samples ?? { film: 16, most: 32 }, mostLight: place.pale ? 2.6 : 5, shutter: SHUTTER, ...film, ...(parts.length > 0 ? { parts } : {}),
            camera: (t) => { const { eye: at_, target, lens, focus, aperture, center, roll } = eye(t); return { eye: at_, target, lens, focus, aperture, center, roll } },
            uniforms: {
                toSun: (t) => { const v = light(t).sun, l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l] }, SUN: (t) => light(t).light, SKY: (t) => light(t).sky, ROOM: (t) => light(t).room, LAMP: (t) => light(t).lamp, lampAt: (t) => light(t).lampAt, pool: (t) => light(t).pool, PANE: (t) => light(t).pane, OPEN: (t) => light(t).open, GLOW: (t) => light(t).glow,
                ...(place.uniforms ?? {}),
                LEAN: (t) => { const one = eye(t), el = steepness(one), f = one.focus as readonly number[]; return Math.cos(el) / Math.hypot(...one.eye.map((v, i) => v - f[i]!)) }, DARK: (t) => dark(t), LIFT: (t) => dark(t) * (place.shade ? 0.10 : 0.20), INKED: (t) => lerp(0.34, 1.0, dark(t)), INK_GLOW: (t) => dark(t) * (place.pale ? 0.55 : place.shade ? 0.24 : 0.45),
            },
            textures: {
                w7: () => sheet(700), w6: () => sheet(600), w8: () => sheet(800), ...(place.textures ?? {}),
                prim: (t) => numbers(at(t).prims, { size: [TEXELS, MOST], channels: 4, smooth: false }), tone: (t) => numbers(at(t).tones, { size: [TONE_SIDE, TONE_SIDE], channels: 1, smooth: false }), grid: (t) => numbers(at(t).grid, { size: [GRID_W * 4, GRID_H], channels: 4, smooth: false }), info: (t) => numbers(at(t).info), fld: (t) => numbers(at(t).field), cells: (t) => numbers(at(t).cells, { size: [256, 2], channels: 4, smooth: false }), beams: (t) => numbers(at(t).beams, { size: [4, MOST_BEAMS], channels: 4, smooth: false }), glass: (t) => numbers(at(t).glass, { size: [2, MOST_GLASS], channels: 4, smooth: false }),
            },
            glsl: worldGlsl({ look, place, parts: parts.length > 0 }),
        })
    }
    const node = group(picture, over)
    s.add(node)
    const safe = { side: options.safe?.side ?? 912, top: options.safe?.top ?? (strip ? 424 : 500), bottom: options.safe?.bottom ?? 448 }
    const guarded = (seconds: number) => ({ pictures, look, type, cap: capital, from, to: Math.min(options.to ?? end, seconds), safe, open: [from > 0.1, options.to !== undefined && options.to < seconds - 0.1] as const })
    node.data['findings'] = (seconds: number) => findingsOf(guarded(seconds))
    if (asked === 'solid') picture.data['looks'] = { times: (seconds: number) => looksAt(guarded(seconds)), at: (time: number, pixels: { width: number; height: number; data: ArrayLike<number> }) => darkTexts(guarded(Infinity), time, pixels) }
    return {
        node, view: asked, state: (t) => pictures.at(t),
        box: (id, t) => { const { boxes, view, pan } = pictures.at(t), b = boxes.get(id); return b ? { x: (b.x - view.x - pan) * view.zoom, y: (b.y - view.y) * view.zoom, w: b.w * view.zoom, h: b.h * view.zoom } : null },
    }
}
