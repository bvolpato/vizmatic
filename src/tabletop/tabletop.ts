/** A table with the things of a film on it. One state, and two views of it: flat marks, and solid things in the light of a room. */
import { clamp, dynamic, group, letters, lerp, numbers, pathBounds, shader, text, type CameraView, type FontFamily, type Node, type PartPlace, type ShaderPart, type Stage } from '../stage'
import type { Maker } from './atoms'
import { middleOf, steepness } from './camera'
import { flatPicture, overMarks, Prints, stripMarks, type TableStrip } from './flat'
import { darkTexts, findingsOf, looksAt, type Guarded } from './guards'
import { lightAt, MATERIALS_BY_NAME, themed, THEMES_BY_NAME, type TableLightPlan, type TableMaterials, type TableTheme } from './looks'
import { TRACK, Type, weightOf, type Weight } from './measure'
import { GRID_H, GRID_W, MOST, MOST_BEAMS, MOST_GLASS, pack, TEXELS, TONE_SIDE, type Packed } from './pack'
import { PLACES_BY_NAME, type TablePlace } from './places'
import { C, onTable, PX } from './project'
import { boxOn } from './shapes'
import { Sheets } from './sheets'
import { Pictures, PLACE, type TablePicture, type TableSpotlight, type TableThings } from './state'
import { said } from './things'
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
    /** What the things are made of, and the font: 'porcelain', 'letterpress', or materials of your own: { ...porcelain, font: poster }. Defaults to 'porcelain'. */
    materials?: 'porcelain' | 'letterpress' | TableMaterials
    /** What each color means, the same in all materials: 'signal' (text is red, a number of the machine is cobalt, a share is amber), 'warm', or a theme of your own: { ...signal, lit: '#7bd88f' }. Defaults to 'signal'. */
    theme?: 'signal' | 'warm' | TableTheme
    /** Where the things are: 'daylight', 'workbench', 'nightHall', or a place of your own, with GLSL. Defaults to the place of the materials. */
    place?: 'daylight' | 'workbench' | 'nightHall' | TablePlace
    /** The light by its name, names with their times: [[0, 'noon'], [14, 'gold']], or hours(). Defaults to the first light of the place. */
    light?: TableLightPlan
    /** The font. Defaults to that of the film, and to that of the materials. */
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
    /** When the table is there, in seconds of the film. Before and after that time it is not drawn. Defaults to the time of the stage, and to the end of the film. */
    on?: number
    off?: number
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

const KEYS: readonly (keyof TabletopOptions)[] = ['materials', 'theme', 'place', 'light', 'font', 'view', 'things', 'camera', 'pictures', 'strip', 'spotlight',
    'solids', 'on', 'off', 'sway', 'depth', 'samples', 'safe', 'name']

export interface Tabletop {
    /** The node on the stage, for a fade. */
    readonly node: Node
    readonly view: 'solid' | 'flat'
    /** Where a thing, or a part of it such as 'table.2', is on the picture of the view at a time, in stage pixels: the middle of its box and its size. Null when it is not there. */
    box(id: string, t: number): { x: number; y: number; w: number; h: number } | null
}

/** The view that the environment asks for. A bundle for a page has its value in place of the variable. */
function viewAsked(): string | undefined {
    try { return process.env.VIZMATIC_TABLETOP || undefined } catch { return undefined }
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
/** An option that is a list of fields, with the fields that it can have. */
function only(what: string, value: object, keys: readonly string[]): void {
    for (const key of Object.keys(value)) if (!keys.includes(key)) throw new Error(`tabletop: ${what} has no ${key}. It has ${keys.join(', ')}`)
}

/** The names and the data of one of the three options of the picture. */
function named<T extends object>(key: 'materials' | 'theme' | 'place', given: string | T, list: Readonly<Record<string, T>>, own: string, must: readonly (keyof T & string)[]): T {
    const found = typeof given === 'object' ? given : list[given]
    if (!found || typeof found !== 'object') throw new Error(`tabletop: ${key} is ${said(given)}. Give ${Object.keys(list).map((one) => `'${one}'`).join(', ')}, or one of your own: ${own}`)
    const without = must.filter((field) => found[field] === undefined)
    if (without.length > 0) throw new Error(`tabletop: ${key} has no ${without.join(', no ')}. Start from one that is there: ${own}`)
    return found
}

function checkStrip(strip: TableStrip): void {
    only('the strip', strip, ['parts', 'at', 'now', 'on', 'off'])
    if (!Array.isArray(strip.parts) || strip.parts.length < 2 || strip.parts.length > 6) throw new Error(`tabletop: the parts of the strip are ${said(strip.parts)}. Give 3 to 5 names, such as ['cut', 'number', 'choose']`)
    for (const part of strip.parts as readonly unknown[]) {
        if (typeof part === 'object' && part !== null) only('a part of the strip', part, ['name', 'ink'])
        const name = typeof part === 'object' && part !== null ? (part as { name?: unknown }).name : part
        if (typeof name !== 'string' || name.trim() === '') throw new Error(`tabletop: a part of the strip is ${said(part)}. Give its name, such as 'cut', or { name: 'cut', ink: 'word' }`)
    }
    if (strip.at && (strip.at.length > strip.parts.length || strip.at.some((v,
        i) => !finite(v) || i > 0 && v <= strip.at![i - 1]!))) throw new Error(`tabletop: at of the strip is ${said(strip.at)}. Give a time for each part, in their order`)
}

/**
 * A table with plain things on it, in stage pixels: `tabletop(s, { things: (t, kit) => [{ kind: 'label', text: 'token' }] })`. It puts
 * itself on the stage. The solid view is a picture of a GPU, and the flat view is for a first test. Both have one layout: in the
 * `wide` shot it is the same on the picture, and in other shots the camera of the solid view sees it from another side.
 */
export function tabletop(s: Stage, options: TabletopOptions): Tabletop {
    if (!s || typeof s.add !== 'function') throw new Error('tabletop: the first argument is not the stage of the film. Write tabletop(s, { things: ... }) in film((s) => { ... })')
    if (!options || typeof options !== 'object') throw new Error('tabletop: there are no options. Give what is on the table: tabletop(s, { things: [{ kind: \'label\', text: \'token\' }] })')
    for (const key of Object.keys(options)) if (!KEYS.includes(key as keyof TabletopOptions)) throw new Error(`tabletop: there is no option ${key}. The options are ${KEYS.join(', ')}`)
    const { strip, spotlight = [], safe: safe_ = {} } = options, view = options.view ?? viewAsked() ?? 'solid', name = options.name ?? 'tabletop'
    const base = named<TableMaterials>('materials', options.materials ?? 'porcelain', MATERIALS_BY_NAME, '{ ...porcelain, font: poster }',
        ['name', 'font', 'body', 'letters', 'paint', 'share', 'model', 'print', 'place'])
    const theme = named<TableTheme>('theme', options.theme ?? 'signal', THEMES_BY_NAME, "{ ...signal, lit: '#7bd88f' }", ['name', 'ink', 'paint', 'share', 'vector', 'lit'])
    const look = themed({ ...base, font: options.font ?? s.font ?? base.font }, theme),
        place = named<TablePlace>('place', options.place ?? look.place, PLACES_BY_NAME, '{ ...workbench, pale: false }', ['name', 'pale', 'ground', 'lights', 'film'])
    if (Object.keys(place.lights).length === 0) throw new Error("tabletop: the place has no lights. Give one or more by name: lights: { noon: { sun: [0.5, 0.4, 0.7], light: [3, 2.8, 2.5], sky: [0.4, 0.5, 0.7], room: [0.6, 0.6, 0.6] } }")
    if (view !== 'solid' && view !== 'flat') throw new Error(`tabletop: ${options.view === undefined ? 'VIZMATIC_TABLETOP' : 'view'} is ${said(view)}. Give 'solid' or 'flat'`)
    if ((options.things === undefined) === (options.pictures === undefined)) throw new Error(`tabletop: ${options.things === undefined ? 'there are no things. Give things: (t, kit) => [...], or pictures: [{ things }, ...]' : 'there are things and pictures. Give one of them'}`)
    if (options.pictures && (!Array.isArray(options.pictures) || options.pictures.length === 0)) throw new Error(`tabletop: pictures is ${said(options.pictures)}. Give a list with a picture or more: [{ things: [...] }]`)
    if (options.pictures && options.camera !== undefined) throw new Error('tabletop: there is a camera beside pictures. Give each picture its own: pictures: [{ things, camera }]')
    for (const key of ['on', 'off'] as const) if (options[key] !== undefined && !finite(options[key])) throw new Error(`tabletop: ${key} is ${said(options[key])}. Give a time in seconds of the film`)
    const sway = options.sway ?? 0.5, on = options.on ?? s.time, depthAt = (t: number) => (typeof options.depth === 'function' ? options.depth(t) : options.depth ?? 1), { samples } = options
    if (!(finite(sway) && sway >= 0 && sway <= 1)) throw new Error(`tabletop: sway is ${said(sway)}. Give a number from 0 to 1`)
    if (options.depth !== undefined && typeof options.depth !== 'function' && !(finite(options.depth) && options.depth >= 0)) throw new Error(`tabletop: depth is ${said(options.depth)}. Give a number that is not under 0, or a function of the time that gives one`)
    if (typeof samples === 'number' ? !(Number.isInteger(samples) && samples > 0) : samples !== undefined && !(typeof samples === 'object' && samples !== null && Number.isInteger(samples.film) && samples.film > 0)) throw new Error(`tabletop: samples is ${said(samples)}. Give a whole number over 0, or { film: 16, most: 32 }`)
    if (typeof safe_ !== 'object' || safe_ === null || Object.values(safe_).some((v) => !finite(v))) throw new Error(`tabletop: safe is ${said(options.safe)}. Give the sides in stage pixels from the middle: { side: 912, top: 500, bottom: 448 }`)
    only('safe', safe_, ['side', 'top', 'bottom'])
    if (typeof name !== 'string') throw new Error(`tabletop: name is ${said(name)}. Give a text`)
    if (options.off !== undefined && !(options.off > on)) throw new Error(`tabletop: off is ${said(options.off)}, and the table comes at ${on} s. Give a later time`)
    if (strip) checkStrip(strip)
    if (!Array.isArray(spotlight) || spotlight.some((one,
        i) => !Array.isArray(one) || !finite(one[0]) || i > 0 && one[0] <= spotlight[i - 1]![0] || !(one[1] === null || typeof one[1] === 'string' || Array.isArray(one[1]) && one[1].length > 0 && one[1].every((id: unknown) => typeof id === 'string')))) throw new Error(`tabletop: spotlight is ${said(spotlight)}. Give times that rise, each with the ids of things, or null for all: [[5.2, 'cat'], [9, null]]`)
    const type = new Type(look.font), solids = Object.entries(options.solids ?? {}).map(([key, one]) => {
        if (!one || !Array.isArray(one.size) || one.size.length !== 2 || !one.size.every((v) => finite(v) && v > 0) || typeof one.part !== 'function') throw new Error(`tabletop: the solid ${said(key)} is ${said(one)}. Give { size: [240, 300], part: (at) => castBell({ at }) }`)
        only(`the solid ${said(key)}`, one, ['size', 'part', 'unit', 'most'])
        return [key, { ...one, unit: one.unit ?? 100, most: one.most ?? 1 }] as const
    })
    const light = lightAt(place, options.light), maker: Maker = { look, place, type, light, solids: Object.fromEntries(solids.map(([key, { size, unit }]) => [key, { size, unit }])) }
    const pictures = new Pictures(options.pictures ?? [{ things: options.things!, ...(options.camera ? { camera: options.camera } : {}) }], on, maker, spotlight), prints = new Prints(look.font)
    let end = pictures.end = options.off ?? Infinity
    s.checks.push(() => { pictures.end = end = Math.min(options.off ?? Infinity, s.duration) })
    /** A time at which the table is there. */
    const within = (t: number): number => Math.max(on, Math.min(t, end - 1e-4))
    // The film loads the fonts now, so that a frame does not wait for them.
    for (const weight of [600, 700] as const) text('Aa', { font: look.font, weight: weightOf(look.font, weight) })
    // What the light goes to is there. A frame can wait for a font, and the end of a film cannot.
    let lights = false
    const checkLights = () => { if (!lights) pictures.checkSpots(); lights = true }
    const over = dynamic((t) => (checkLights(), [...overMarks(pictures.at(within(t)), maker, prints), ...(strip ? stripMarks(strip, within(t), maker, prints) : [])]))
    const capital = pathBounds(text('H', { font: look.font, weight: weightOf(look.font, 700), size: 1000 }).chars[0]!.get('path')!)!.height / 1000
    const wide = (value: string, size: number, weight: Weight) => type.wide(value, size, weight)
    let picture: Node, eyeOf: ((t: number) => CameraView) | null = null
    if (view === 'flat') picture = dynamic((t) => flatPicture(pictures.at(within(t)), maker, prints, s.width, s.height, pictures.litAt(within(t))))
    else {
        const SHUTTER = 1 / 80
        let sheets: Sheets | null = null
        const words = (): Sheets => {
            if (sheets) return sheets
            // All words of the time of the table, at the frames of the film.
            const made = new Sheets(), fps = Math.max(30, s.fps), last = Math.min(end, on + 3600)
            for (let n = Math.floor(on * fps); n <= Math.ceil(last * fps); n++) made.look(pictures.at(within(n / fps)), 1 / fps)
            made.close()
            return sheets = made
        }
        const sheetOf = new Map<Weight, ReturnType<typeof letters>>(), sheet = (weight: Weight) => {
            let one = sheetOf.get(weight)
            if (!one) { const list = words().list(weight); sheetOf.set(weight,
                one = letters(list.length > 0 ? list : ['-'],
                    { font: look.font, weight: weightOf(look.font, weight), size: 1, detail: 4096, ...(look.fat ? { fat: look.fat } : {}), ...(weight === 800 ? { tracking: TRACK } : {}) })) }
            return one
        }
        let done: { t: number; packed: Packed } | null = null
        const at = (time: number): Packed => {
            const t = within(time)
            if (done && done.t === t) return done.packed
            const d = 1 / 240, t0 = within(t - d), t1 = within(t + d)
            done = { t, packed: pack(pictures.at(t), { look, light: light(t), sheets: words(), cap: capital, wide, near: [pictures.at(t0), pictures.at(t1), t1 - t0], shutter: SHUTTER }) }
            return done.packed
        }
        /** The camera of the film, with the little life of the one who holds it. It goes around what it looks at, so that the things show their sides. */
        const eye = (time: number): CameraView => {
            const t = within(time), { pose, place: at_, pan } = pictures.frame(t), [x, y, z] = pose.target, dx = pose.eye[0] - x, dy = pose.eye[1] - y,
                far = Math.hypot(dx, dy), dist = Math.hypot(far, pose.eye[2] - z), near = clamp(1.2 - dist / 90)
            const el = Math.atan2(pose.eye[2] - z, far) + sway * (0.009 + 0.006 * near) * Math.sin(t * 0.36 + 2.2),
                yaw = Math.atan2(dx, -dy) + sway * (0.011 + 0.02 * near) * Math.sin(t * 0.43 + 0.6), gone = at_ * PLACE / PX
            const { box: b, amount } = pictures.at(t).spot, k = amount * (1 - clamp((dist - 90) / 10) * 0.5), q = middleOf(b, 0, 0.5), focus = pose.focus as readonly number[]
            return {
                ...pose, target: [x + gone, y, z], eye: [x + gone + dist * Math.sin(yaw) * Math.cos(el), y - dist * Math.cos(yaw) * Math.cos(el), z + dist * Math.sin(el)],
                    lens: pose.lens * (1 + sway * 0.004 * Math.sin(t * 0.31 + 1)),
                focus: [lerp(focus[0]!, q[0] + pan / PX, k) + gone, lerp(focus[1]!, q[1], k), 0.3], aperture: pose.aperture * depthAt(t) * (1 + 0.3 * amount),
            }
        }
        eyeOf = eye
        const { film } = place, dark = (t: number) => light(t).dark, spot = (kind: string) => (time: number): PartPlace[] => {
            const t = within(time), state = pictures.at(t), list = state.atoms.flatMap((one): PartPlace[] => {
                if (one.atom !== 'solid' || one.name !== kind) return []
                const p = onTable((one.x - state.pan) / PX, -(one.y + one.h * 0.36) / PX, 0)
                return [{ at: [p.x, p.y, one.lift / PX / C], scale: one.unit / PX * p.k * clamp(one.a * 1.02), turn: one.turn }]
            }), most = solids.find(([key]) => key === kind)![1].most
            if (list.length > most) throw new Error(`tabletop: ${list.length} solids ${said(kind)} are on the table at ${t.toFixed(2)} s, and it has room for ${most}. Give most: ${list.length} in solids`)
            return [...list, ...Array.from({ length: most - list.length }, (): PartPlace => ({ at: [0, 0, 0], scale: 0 }))]
        }
        const parts = solids.map(([key, one]) => one.part(spot(key)))
        picture = shader({
            name, samples: samples ?? { film: 16, most: 32 }, mostLight: place.pale ? 2.6 : 5, shutter: SHUTTER, ...film, ...(parts.length > 0 ? { parts } : {}),
            camera: (t) => { const { eye: at_, target, lens, focus, aperture, center, roll } = eye(t); return { eye: at_, target, lens, focus, aperture, center, roll } },
            uniforms: {
                toSun: (t) => { const v = light(t).sun, l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l] }, SUN: (t) => light(t).light, SKY: (t) => light(t).sky,
                    ROOM: (t) => light(t).room, LAMP: (t) => light(t).lamp, lampAt: (t) => light(t).lampAt, pool: (t) => light(t).pool, PANE: (t) => light(t).pane,
                    OPEN: (t) => light(t).open, GLOW: (t) => light(t).glow,
                ...(place.uniforms ?? {}),
                LEAN: (t) => { const one = eye(t), el = steepness(one), f = one.focus as readonly number[]; return Math.cos(el) / Math.hypot(...one.eye.map((v, i) => v - f[i]!)) },
                    DARK: (t) => dark(t), LIFT: (t) => dark(t) * (place.shade ? 0.10 : 0.20), INKED: (t) => lerp(0.34, 1.0, dark(t)),
                    INK_GLOW: (t) => dark(t) * (place.pale ? 0.55 : place.shade ? 0.24 : 0.45),
            },
            textures: {
                w7: () => sheet(700), w6: () => sheet(600), w8: () => sheet(800), ...(place.textures ?? {}),
                prim: (t) => numbers(at(t).prims, { size: [TEXELS, MOST], channels: 4, smooth: false }),
                    tone: (t) => numbers(at(t).tones, { size: [TONE_SIDE, TONE_SIDE], channels: 1, smooth: false }),
                    grid: (t) => numbers(at(t).grid, { size: [GRID_W * 4, GRID_H], channels: 4, smooth: false }), info: (t) => numbers(at(t).info),
                    fld: (t) => numbers(at(t).field), cells: (t) => numbers(at(t).cells, { size: [256, 2], channels: 4, smooth: false }),
                    beams: (t) => numbers(at(t).beams, { size: [4, MOST_BEAMS], channels: 4, smooth: false }),
                    glass: (t) => numbers(at(t).glass, { size: [2, MOST_GLASS], channels: 4, smooth: false }),
            },
            glsl: worldGlsl({ look, place, parts: parts.length > 0 }),
        })
    }
    // Before and after its time the table is not there, and costs nothing.
    const shown = group(picture, over), node = group(shown)
    if (on > s.time) { shown.set('visible', false); shown.track('visible').step(on, true) }
    if (options.off !== undefined) shown.track('visible').step(options.off, false)
    s.add(node)
    const safe = { side: 912, top: strip ? 424 : 500, bottom: 448, ...safe_ }
    const guarded = (seconds: number): Guarded => ({ pictures, look, type, cap: capital, view, from: on, to: Math.min(end, seconds), safe,
        open: [on > 0.1, options.off !== undefined && options.off < seconds - 0.1] })
    // For the guards and for tests.
    node.data['stateAt'] = (t: number) => pictures.at(within(t))
    node.data['findings'] = (seconds: number) => { checkLights(); return findingsOf(guarded(seconds)) }
    if (view === 'solid') picture.data['looks'] = { times: (seconds: number) => looksAt(guarded(seconds)),
        at: (time: number, pixels: { width: number; height: number; data: ArrayLike<number> }) => darkTexts(guarded(Infinity), time, pixels) }
    return {
        node, view,
        box: (id, t) => {
            if (t < on || t >= end) return null
            const state = pictures.at(t)
            if (!eyeOf) { const { boxes, view: { x, y, zoom }, pan } = state, b = boxes.get(id); return b ? { x: (b.x - x - pan) * zoom, y: (b.y - y) * zoom, w: b.w * zoom, h: b.h * zoom } : null }
            const eye = eyeOf(t), gone = (state.place * PLACE + state.pan) / PX, back = ([x, y, z]: readonly number[]): [number, number, number] => [x! - gone, y!, z!]
            return boxOn(state, look, capital, wide, { ...eye, eye: back(eye.eye), target: back(eye.target), focus: back(eye.focus as readonly number[]) }, id)
        },
    }
}
