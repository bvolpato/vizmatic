/**
 * A picture whose pixels come from GLSL of the film. The library gives the camera, the samples for edges, focus and
 * motion blur, the tone, and the functions that a picture needs. `gpu-shader.ts` draws it on a GPU.
 */
import { linear } from './color'
import { drawingOps, marksBounds, type DrawOp, type Surroundings } from './display'
import { apply, IDENTITY, matScale, pathBounds, rectPath, type Bounds, type Path } from './geometry'
import { argumentsOf, functionsOf, GLSL_FUNCTIONS, inputsOf, readsTime, uniformsOf, type GlslSource } from './gpu-glsl'
import { GLSL_LIBRARY } from './gpu-glsl-library'
import { sameOps } from './gpu-same'
import type { ShaderPoints } from './gpu-points'
import { CAMERA_NUMBERS, type ShaderData, type ShaderTexture, type ShaderType, type ShaderUniform } from './gpu-shader'
import type { Develop, GpuLayer, GpuPicture } from './gpu-picture'
import { isImageAsset, type ImageAsset } from './image'
import { Node, objectName, type StageImage } from './node'
import { joined, outlineOf } from './materials/outline'
import { checkShares, checkShutter, samplesOf } from './shader-defaults'
import { composeParts, type ShaderPart } from './shader-parts'
import { outlineSegments } from './outline-segments'
import { penShape } from './three/sight'
import { image } from './shapes'
import type { Value } from './anim'
import { text, type TextOptions } from './text'
import { clock, spending, standsIn } from './track'

type Vec3 = readonly [number, number, number]
/** A value, or a function of the time of the film in seconds. */
export type Moving<T> = T | ((time: number) => T)

/** A number of the timeline, as `s.value()` gives it. */
const isValue = (value: unknown): value is Value => typeof value === 'object' && value !== null && 'track' in value && typeof (value as Value).value === 'number'
const moves = (value: unknown): boolean => typeof value === 'function' || isValue(value)

export interface ShaderCamera {
    /** Where the camera is, in units of the scene. z is up, as in `solid3d`. */
    eye: Moving<Vec3>
    /** Where it looks. */
    target: Moving<Vec3>
    /** Turn the camera around its own line of sight, in radians. */
    roll?: Moving<number>
    /** How long the lens is, in stage pixels. 1680 is a normal view. */
    lens?: Moving<number>
    /** Where on the picture the target is, in stage pixels from its middle. */
    center?: Moving<readonly [number, number]>
    /** What is sharp: a distance from the eye, or a point of the scene. Defaults to the target. */
    focus?: Moving<number | Vec3>
    /** How wide the lens is open, as a radius in units of the scene. Defaults to 0, where all is sharp. */
    aperture?: Moving<number>
}

/** A number, a true or false, a color, a vector of 2 to 4 numbers, a matrix of 9 or 16, or a list of numbers, vectors or colors. */
export type UniformValue = number | boolean | string | Float32Array | readonly number[] | readonly string[] | readonly (readonly number[])[]

export type TextureValue = string | ShaderShape | ShaderWords | ShaderNumbers | ShaderPicture | Node | ImageAsset | Float32Array | readonly string[] | readonly number[] | readonly (readonly number[])[]

/** Many small lights in a scene. `at` can be a function of the time. */
export interface ShaderPointsOptions {
    /** Where they are: points, or a `Float32Array` with three numbers for each. */
    at: Moving<Float32Array | readonly Vec3[]>
    /** The color of all, a color for each, or light with three numbers for each, which can be over 1. Defaults to a warm white. */
    color?: Moving<string | readonly string[] | Float32Array>
    /** How much light they give, as a factor of the color. Defaults to 1. */
    strength?: Moving<number>
    /** The radius of all, or one for each, in units of the scene. Defaults to 0.02. */
    size?: Moving<number | readonly number[] | Float32Array>
    /** How far each lights what `seen` says, in units of the scene. Defaults to 0. */
    reach?: number
    /** How much of their light the air takes on each unit of the way to the eye, such as 0.01. Defaults to 0. */
    fade?: number
    /** Set to false for lights that only the GLSL shows, with `name(at)`. */
    shown?: boolean
    /** Where the tail of each ends: each is a streak from `at` to there, and has no other blur of its own motion. Two streaks that meet are one line. */
    tail?: Moving<Float32Array | readonly Vec3[]>
    /** How much thinner and darker a streak is at its tail, from 0 to 1. Defaults to 0. */
    taper?: Moving<number>
    /** How much each hides of what is behind it, from 0, which is light, to 1, which is paint. A later one is in front. Defaults to 0. */
    cover?: number
    /** Set to true for sizes in pixels of the stage. A point at the distance that is sharp has its size, and a nearer one is larger. */
    pixels?: boolean
}

export interface ShaderOptions {
    /** `vec3 light(Ray ray)` for a scene in space, or `vec4 paint(vec2 at)` for a drawing on the stage. With `parts`, it can be left out. */
    glsl?: string
    /** Parts of the picture: one world, and things, persons and air in it, such as `[studio(), block({ words: ['HELLO'] })]` from `vizmatic/parts`. */
    parts?: readonly ShaderPart[]
    /** Skins that the GLSL calls, by their names there: `skins: { oak: woodSkin() }` of `vizmatic/parts` is `Surface oak(inout Hit hit, Ray ray)`. */
    skins?: Readonly<Record<string, ShaderPart>>
    /** The camera of a scene in space. */
    camera?: Moving<ShaderCamera>
    /** Values by their names in the GLSL. Each can be a function of the time, or a value of the timeline. */
    uniforms?: Readonly<Record<string, Moving<UniformValue> | Value>>
    /** Letters, drawings, images and lists of numbers, by their names in the GLSL. A string is letters, and a list of strings is many words. */
    textures?: Readonly<Record<string, Moving<TextureValue>>>
    /** Many small lights, by their names. They are in the picture. In the GLSL, `seen(hit, surface)` says what hides them and what they light, and `vec3 name(vec2 at)` is their picture, for a reflection. */
    points?: Readonly<Record<string, ShaderPointsOptions>>
    /** The size of the picture on the stage. Defaults to the frame. */
    width?: number
    height?: number
    /** The axis that goes up in space. Defaults to 'z', as in `solid3d`. */
    up?: 'y' | 'z'
    /** How long the shutter is open, in seconds, so that what moves has a blur. Defaults to that of the film, and to 1 / 96. 0 is off. */
    shutter?: number
    /**
     * The samples of each pixel, for edges, focus and motion. Defaults to those of the film, and to 16, and 4 in a draft, and with `parts` to { film: 16, most: 32 }. A part of the picture with
     * little noise gets as few as `least`, which defaults to 4. With `most`, a part with much noise gets more than `film`.
     */
    samples?: number | { film: number; draft?: number; least?: number; most?: number }
    /** What becomes of the light. 'film' has the contrast of a film and keeps the hue of a bright light. 'neutral' keeps the colors of what is not brighter than the screen. 'plain' shows the colors as they are. Defaults to 'film' for light, and to 'plain' for paint. */
    tone?: Develop['tone']
    /** How much light there is, as a factor. Defaults to 1. */
    exposure?: Moving<number>
    /** The most light that one sample can give, as a factor of white, such as 8. A tiny mirror of a lamp is then no white speck that boils. Off by default, and 12 with `parts`. */
    mostLight?: number
    /** How much of the light the lens spreads around bright things, from 0 to 1. Defaults to that of the film, and to 0.04, for light, and to 0 for paint. */
    glare?: number
    /** How dark the corners are, from 0 to 1. Defaults to that of the film for light, and to 0. */
    vignette?: number
    /** How much grain there is, from 0 to 1. Defaults to that of the film for light, and to 0. */
    grain?: number
    /** What a message calls it. */
    name?: string
}

const POINT_KEYS: readonly (keyof ShaderPointsOptions)[] = ['at', 'color', 'strength', 'size', 'reach', 'fade', 'shown', 'tail', 'taper', 'cover', 'pixels']
const KEYS: readonly (keyof ShaderOptions)[] = ['glsl', 'parts', 'skins', 'camera', 'uniforms', 'textures', 'points', 'width', 'height', 'up', 'shutter', 'samples', 'tone', 'exposure', 'mostLight', 'glare', 'vignette', 'grain', 'name']
const CAMERA_KEYS: readonly (keyof ShaderCamera)[] = ['eye', 'target', 'roll', 'lens', 'center', 'focus', 'aperture']

// ── Textures ────────────────────────────────────────────────────────────────

/** The outline of letters or shapes, as a texture of distances. */
export interface ShaderShape { readonly kind: 'shape'; readonly segments: Float32Array; readonly edges: number; readonly box: readonly [number, number, number, number]; readonly texels: readonly [number, number]; readonly fat: number }
/** Many words on one sheet of distances. `places` has four numbers for each word: where its middle is on the sheet, in texels, and how wide and high its ink is. */
export interface ShaderWords { readonly kind: 'words'; readonly segments: Float32Array; readonly parts: Float32Array; readonly places: Float32Array; readonly texels: readonly [number, number]; readonly unit: number; readonly reach: readonly [room: number, low: number, high: number]; readonly fat: number }
/** Numbers as a texture. */
export interface ShaderNumbers { readonly kind: 'numbers'; readonly array: Float32Array; readonly size: readonly number[]; readonly channels: number; readonly smooth: boolean; readonly repeat: boolean }
/** A drawing of the stage as a texture. */
export interface ShaderPicture { readonly kind: 'picture'; readonly node: Node; readonly width: number | undefined; readonly texels: number | undefined }

export interface LettersOptions extends Pick<TextOptions, 'font' | 'weight' | 'italic' | 'tracking' | 'uppercase' | 'leading' | 'align'> {
    /** How high the letters are, from the base line to the top of a capital, in the units of the GLSL. Defaults to 1 for text. For a path or a node, it is how high all of it is. */
    size?: number
    /** Makes all strokes wider by this much, in the units of the GLSL. */
    fat?: number
    /** Texels on the longer side, and on a side of the sheet for many words. Defaults to 2048. */
    detail?: number
}

/** The letters of many words are not less than this high on their sheet, in texels, and not more. */
const LEAST_TEXELS = 24, MOST_TEXELS = 128
/** The words of one sheet. Their places are in the program, which stays short. */
const MOST_WORDS = 256
/** A texture of a GPU has no longer side than this. */
const MOST_DETAIL = 16384
const EM = 1000

/**
 * Letters, or the shape of a node or a path, as a signed distance: `textures: { word: letters('attention', { font: 'serif' }) }`
 * gives `float word(vec2 at)` in the GLSL, which is less than 0 inside of the letters. The middle of the letters is at 0, 0.
 * Many words are one texture: `textures: { names: letters(['ANNA', 'MARIA']) }` gives `float names(int i, vec2 at)`, and
 * `vec2 namesSize(int i)` says how wide and how high word i is. They stand on one line: at y = 0 is the middle of a capital.
 */
export function letters(content: readonly string[], options?: LettersOptions): ShaderWords
export function letters(content: string | Node | Path, options?: LettersOptions): ShaderShape
export function letters(content: string | readonly string[], options?: LettersOptions): ShaderShape | ShaderWords
export function letters(content: string | Node | Path | readonly string[], options: LettersOptions = {}): ShaderShape | ShaderWords {
    const { size = 1, fat = 0, detail = 2048 } = options
    for (const [key, value] of [['fat', fat], ['detail', detail]] as const) if (typeof value !== 'number' || !Number.isFinite(value) || key === 'detail' && value <= 0) throw new Error(`letters: ${key} is ${String(value)}. Give ${key === 'fat' ? 'how much wider the strokes are, such as 0.02' : 'the texels of the longer side, such as 2048'}`)
    if (!(size > 0) || !Number.isFinite(size)) throw new Error(`letters: the size is ${String(size)}. Give how high the letters are, in the units of the GLSL, such as 1`)
    if (Array.isArray(content) && content.length === 0) throw new Error('letters: the list is empty. Give words, such as letters([\'ANNA\', \'MARIA\']), a text, a node with a path, or a path')
    if (Array.isArray(content) && content.some((one: unknown) => typeof one === 'string')) return wordsOf(content as readonly string[], options, size, fat, detail)
    let path: Path, unit: number
    if (typeof content === 'string') {
        if (content.trim() === '') throw new Error('letters: the text is empty. Give the letters, such as letters(\'attention\')')
        const node = text(content, { ...pickText(options), size: EM }), capital = pathBounds(coverOf(text('H', { ...pickText(options), size: EM })))!
        path = coverOf(node)
        unit = size / capital.height
    } else {
        path = content instanceof Node ? coverOf(content) : content as Path
        const box = pathBounds(path)
        if (!box || !(box.height > 0)) throw new Error('letters: there is no shape. Give a text, a node with a path, or a path')
        unit = size / box.height
    }
    const box = pathBounds(path)
    if (!box) throw new Error(`letters: ${JSON.stringify(content)} has no outline. Give letters that the font has`)
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2
    const { segments, edges } = outlineSegments(path, (x, y) => [(x - cx) * unit, (cy - y) * unit])
    const w = box.width * unit, h = box.height * unit, room = Math.max(w, h) * 0.06 + Math.min(w, h) * 0.25
    const wide = w + room * 2, tall = h + room * 2, longest = Math.max(wide, tall), texel = (v: number) => Math.max(16, Math.ceil(v / longest * detail / 8) * 8)
    return { kind: 'shape', segments, edges, box: [-wide / 2, -tall / 2, wide, tall], texels: [texel(wide), texel(tall)], fat }
}

/** Many words on one sheet, in rows. The sheet has room for all of them at the largest size. */
function wordsOf(words: readonly string[], options: LettersOptions, size: number, fat: number, detail: number): ShaderWords {
    if (!Number.isInteger(detail) || detail > MOST_DETAIL) throw new Error(`letters: detail is ${detail}. Give the texels of a side of the sheet as a whole number that is not over ${MOST_DETAIL}, such as 4096`)
    if (words.length > MOST_WORDS) throw new Error(`letters: there are ${words.length} words, and one sheet has room for ${MOST_WORDS}. Give two sheets`)
    const capital = pathBounds(coverOf(text('H', { ...pickText(options), size: EM })))!, unit = size / capital.height, line = capital.y + capital.height / 2, room = 0.25 * size
    const made = words.map((word, i) => {
        if (typeof word !== 'string' || word.trim() === '') throw new Error(`letters: word ${i} is ${JSON.stringify(word) ?? String(word)}. Give words with letters, such as letters(['ANNA', 'MARIA'])`)
        const path = coverOf(text(word, { ...pickText(options), size: EM })), box = pathBounds(path)
        if (!box) throw new Error(`letters: word ${i}, ${JSON.stringify(word)}, has no outline. Give letters that the font has`)
        const middle = box.x + box.width / 2
        return { word, width: box.width * unit, height: box.height * unit, low: (line - box.y - box.height) * unit, high: (line - box.y) * unit, ...outlineSegments(path, (x, y) => [(x - middle) * unit, (line - y) * unit]) }
    })
    const low = Math.min(...made.map((one) => one.low)) - room, high = Math.max(...made.map((one) => one.high)) + room
    /** The corner of each word on a sheet with this many texels in a unit, and the rows in use. */
    const rows = (texels: number): { at: [number, number][]; tall: number } => {
        const deep = Math.ceil((high - low) * texels) + 2, at: [number, number][] = []
        let x = 0, y = 0
        for (const { width } of made) {
            const wide = wideOf(width, texels)
            if (x > 0 && x + wide > detail) { x = 0; y += deep }
            at.push([x, y])
            x += wide
        }
        return { at, tall: y + deep }
    }
    const wideOf = (width: number, texels: number) => Math.ceil((width + 2 * room) * texels) + 2
    const fits = (high_: number) => made.every(({ width }) => wideOf(width, high_ / size) <= detail) && rows(high_ / size).tall <= detail
    let most = MOST_TEXELS
    if (!fits(most)) for (let least = 0, k = 0; k < 24; k++) { const half = (least + most) / 2; if (fits(half)) least = half; else most = half; if (k === 23) most = least }
    if (most < LEAST_TEXELS) {
        const more = detail * 2 <= MOST_DETAIL ? `more texels: detail: ${detail * 2}` : 'a sheet for each part of them', longest = made.reduce((a, b) => (b.width > a.width ? b : a)), alone = Math.floor((detail - 2) / (longest.width + 2 * room) * size)
        throw new Error(alone < LEAST_TEXELS
            ? `letters: ${JSON.stringify(longest.word)} is too long for a sheet of ${detail} texels. Its capitals would be ${alone} texels high, and ${LEAST_TEXELS} are the least. Give a shorter text, or ${more}`
            : `letters: ${words.length} words do not fit on a sheet of ${detail} by ${detail} texels. Their capitals would be ${Math.floor(most)} texels high, and ${LEAST_TEXELS} are the least. Give fewer words, or ${more}`)
    }
    const texels = most / size, { at, tall } = rows(texels), places = new Float32Array(words.length * 4), parts = new Float32Array(words.length * 7), segments = new Float32Array(made.reduce((sum, one) => sum + one.segments.length, 0))
    let from = 0
    made.forEach((one, i) => {
        const [x, y] = at[i]!, wide = wideOf(one.width, texels), deep = Math.ceil((high - low) * texels) + 2
        places.set([x + wide / 2, y + 1 + high * texels, one.width, one.height], i * 4)
        parts.set([from / 4, one.segments.length / 4, one.edges, x, y, wide, deep], i * 7)
        segments.set(one.segments, from)
        from += one.segments.length
    })
    return { kind: 'words', segments, parts, places, texels: [detail, Math.ceil(tall / 8) * 8], unit: 1 / texels, reach: [room, low, high], fat }
}

const pickText = ({ font, weight, italic, tracking, uppercase, leading, align }: LettersOptions): TextOptions => ({ ...(font !== undefined ? { font } : {}), ...(weight !== undefined ? { weight } : {}), ...(italic !== undefined ? { italic } : {}), ...(tracking !== undefined ? { tracking } : {}), ...(uppercase !== undefined ? { uppercase } : {}), ...(leading !== undefined ? { leading } : {}), ...(align !== undefined ? { align } : {}) })

/** What a node and its children cover, in its own coordinates. A line is a shape with its width. */
function coverOf(node: Node): Path {
    const { fills, strokes } = joined(outlineOf(node, IDENTITY))
    return [...fills, ...strokes.map(({ path, width, butt }) => penShape(path, { width, cap: butt ? 'butt' : 'round', join: 'round' }, 2))].flat()
}

export interface NumbersOptions { size?: readonly [number, number] | readonly [number, number, number]; channels?: number; smooth?: boolean; repeat?: boolean }

/**
 * Numbers for the GLSL: a list, `numbers([[x, y, z], ...])` gives `vec3 name(int i)`, and with a `size` a grid,
 * `numbers(heights, { size: [256, 256] })` gives `float name(vec2 uv)`, or a volume.
 */
export function numbers(values: Float32Array | readonly number[] | readonly (readonly number[])[], options: NumbersOptions = {}): ShaderNumbers {
    const nested = Array.isArray(values[0])
    if (nested) for (const [i, item] of (values as readonly (readonly number[])[]).entries()) if (!Array.isArray(item) || item.length !== (values[0] as readonly number[]).length) throw new Error(`numbers: item ${i} has ${Array.isArray(item) ? `${item.length} numbers` : String(item)}, and item 0 has ${(values[0] as readonly number[]).length} numbers. Give items of one length`)
    const array = nested ? Float32Array.from((values as readonly (readonly number[])[]).flat()) : values instanceof Float32Array ? values : Float32Array.from(values as readonly number[])
    const cells = options.size?.reduce((a, b) => a * b, 1)
    const channels = options.channels ?? (nested ? (values[0] as readonly number[]).length : cells ? array.length / cells : 1), size = options.size ?? [array.length / channels]
    if (array.length === 0) throw new Error('numbers: the list is empty. Give at least one number')
    if (![1, 2, 3, 4].includes(channels)) throw new Error(`numbers: each item has ${channels} numbers. Give items of 1 to 4 numbers`)
    if (!size.every((n) => Number.isInteger(n) && n > 0)) throw new Error(`numbers: the size is [${size.join(', ')}]. Give whole numbers, such as [256, 256]`)
    if (size.reduce((a, b) => a * b, 1) * channels !== array.length) throw new Error(`numbers: there are ${array.length} numbers, and the size [${size.join(', ')}] with ${channels} numbers for each place needs ${size.reduce((a, b) => a * b, 1) * channels}`)
    return { kind: 'numbers', array, size, channels, smooth: options.smooth ?? true, repeat: options.repeat ?? false }
}

export type PackedType = 'u8' | 'i8' | 'u16' | 'i16' | 'f32'
/** A list of each type of packed numbers, with the least and the most of them. */
const PACKED: Record<PackedType, readonly [make: (from: ArrayBuffer | number) => Uint8Array | Int8Array | Uint16Array | Int16Array | Float32Array, bytes: number, least: number, most: number]> = {
    u8: [(from) => new Uint8Array(from as ArrayBuffer), 1, 0, 255], i8: [(from) => new Int8Array(from as ArrayBuffer), 1, -128, 127], u16: [(from) => new Uint16Array(from as ArrayBuffer), 2, 0, 65535],
    i16: [(from) => new Int16Array(from as ArrayBuffer), 2, -32768, 32767], f32: [(from) => new Float32Array(from as ArrayBuffer), 4, -Infinity, Infinity],
}
/** Numbers as a text. Each number is the one in the text times the scale. */
export interface PackedNumbers { readonly data: string; readonly type: PackedType; readonly scale: number; readonly channels?: number }

function packedAs(type: string, who: string): (typeof PACKED)[PackedType] {
    if (!Object.hasOwn(PACKED, type)) throw new Error(`${who}: the type is ${JSON.stringify(type) ?? String(type)}. Give one of ${Object.keys(PACKED).map((one) => `'${one}'`).join(', ')}`)
    return PACKED[type as PackedType]
}

/**
 * Numbers for the GLSL from a text in base64, as `numbers.pack` writes it: `numbers.packed(file.data, { ...file, size: [256, 256] })`.
 * The `array` of what it gives has the numbers for the film.
 */
numbers.packed = (data: string, options: NumbersOptions & { type: string; scale?: number }): ShaderNumbers => {
    const [make, size] = packedAs(options?.type, 'numbers.packed'), { scale = 1 } = options
    if (typeof data !== 'string') throw new Error(`numbers.packed: the data is ${JSON.stringify(data) ?? String(data)}. Give the text of numbers.pack`)
    if (!(scale > 0) || !Number.isFinite(scale)) throw new Error(`numbers.packed: the scale is ${String(scale)}. Give what one step of the numbers is worth, such as 0.01`)
    let bytes: Uint8Array<ArrayBuffer>
    try { bytes = Uint8Array.from(atob(data), (one) => one.charCodeAt(0)) } catch { throw new Error('numbers.packed: the data is no base64. Give the text of numbers.pack, or the base64 of the bytes of a list of numbers') }
    if (bytes.length === 0 || bytes.length % size !== 0) throw new Error(`numbers.packed: the data has ${bytes.length} bytes, and a number of the type ${options.type} has ${size}. Is it another type?`)
    return numbers(Float32Array.from(make(bytes.buffer), (one) => one * scale), options)
}

/**
 * Numbers as a text for a JSON file, for a script that makes the data of a film: `numbers.pack(values, { type: 'i16' })`. The
 * scale is as fine as the largest number allows, or the one that you give.
 */
numbers.pack = (values: ArrayLike<number> | readonly (readonly number[])[], { type = 'i16', scale }: { type?: PackedType; scale?: number } = {}): PackedNumbers => {
    const [make, , least, most] = packedAs(type, 'numbers.pack'), nested = Array.isArray(values[0]), flat = nested ? numbers(values as readonly (readonly number[])[]) : null, list = flat?.array ?? values as ArrayLike<number>
    if (scale !== undefined && !(scale > 0 && Number.isFinite(scale))) throw new Error(`numbers.pack: the scale is ${String(scale)}. Give what one step of the numbers is worth, such as 0.01`)
    if (list.length === 0) throw new Error('numbers.pack: the list is empty. Give at least one number')
    let finest = 0
    for (let i = 0; i < list.length; i++) {
        const value = list[i]!
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 && least === 0) throw new Error(`numbers.pack: number ${i} is ${String(value)}. ${value < 0 && least === 0 ? `The type ${type} has no number under 0. Give type: 'i16'` : 'Give finite numbers'}`)
        finest = Math.max(finest, value < 0 ? value / least : value / most)
    }
    const step = scale ?? (type === 'f32' || finest === 0 ? 1 : finest), out = make(list.length)
    for (let i = 0; i < out.length; i++) {
        const value = list[i]! / step, whole = type === 'f32' ? Math.fround(value) : Math.round(value)
        // The largest number is the last step, but for the error of a division.
        if (!Number.isFinite(whole) || scale !== undefined && (whole < least || whole > most)) throw new Error(`numbers.pack: number ${i} is ${list[i]}, and ${type} with the scale ${step} goes from ${least * step} to ${most * step}. Give a larger scale${type === 'f32' ? '' : ', or leave it out'}`)
        out[i] = Math.max(least, Math.min(most, whole))
    }
    const bytes = new Uint8Array(out.buffer)
    let text = ''
    for (let i = 0; i < bytes.length; i += 4096) text += String.fromCharCode(...bytes.subarray(i, i + 4096))
    return { data: btoa(text), type, scale: step, ...(flat ? { channels: flat.channels } : {}) }
}

/**
 * A drawing of the stage for the GLSL: `textures: { page: picture(sheet, { width: 2 }) }` gives `vec4 page(vec2 at)`, which
 * is clear outside of the drawing. Its color is light, and its alpha is multiplied in.
 */
export function picture(node: Node | ImageAsset, options: { width?: number; texels?: number } = {}): ShaderPicture {
    const drawn = node instanceof Node ? node : image(node)
    if (drawn.mounted) throw new Error('picture: the node is on the stage. Give a drawing that is not on it, such as a clone')
    for (const key of ['width', 'texels'] as const) if (options[key] !== undefined && !(options[key] > 0 && Number.isFinite(options[key]))) throw new Error(`picture: the ${key} is ${String(options[key])}. Give a number over 0`)
    return { kind: 'picture', node: drawn, width: options.width, texels: options.texels }
}

// ── The node ────────────────────────────────────────────────────────────────

const read = <T>(value: Moving<T> | Value, time: number): T => (typeof value === 'function' ? (value as (time: number) => T)(time) : isValue(value) ? value.value as T : value)
const texts = new Map<string, number>(), arrays = new WeakMap<object, number>()
let arrayCount = 0
const numberOf = (text: string): number => texts.get(text) ?? (texts.set(text, texts.size + 1), texts.size)
const idOf = (array: object): number => arrays.get(array) ?? (arrays.set(array, ++arrayCount), arrayCount)
const NAME = /^[A-Za-z][A-Za-z0-9_]*$/
const WORDS = new Set('attribute const uniform varying break continue do for while if else in out inout float int uint void bool true false discard return mat2 mat3 mat4 vec2 vec3 vec4 ivec2 ivec3 ivec4 bvec2 bvec3 bvec4 sampler2D sampler3D struct union filter sample input output texture common active smooth flat'.split(' '))
/** The error of a part of a picture with few samples, on a screen from 0 to 1. Two levels are less than the noise of 16 samples in most pictures. */
const ERROR = 0.008
/** What a picture of parts has where nobody says: more samples where a light is wide, and a limit for a tiny mirror of a lamp. */
const PART_SAMPLES = { film: 16, most: 32 }, PART_LIGHT = 12
/** More numbers than this of one uniform are read one time for a frame, and not for each sample. */
const MANY = 256

/** Run a function at another time of the film, so that a value of the timeline gives what it is then. */
function at<T>(time: number, run: () => T): T {
    const before = clock.now
    clock.now = time
    try { return run() } finally { clock.now = before }
}

/** A table of things that the GLSL reads: the numbers of its rows, one after the other. */
export interface ShaderTable { readonly name: string; readonly values: ArrayLike<number>; readonly channels: number }
/** A table with more numbers than this is a picture, or a simulation. */
const TABLE_MOST = 16384
const isRows = ({ array, channels }: { readonly array: Float32Array; readonly channels: number }): boolean => channels >= 3 && array.length <= TABLE_MOST
const isTable = ({ type, list, values }: ShaderUniform): boolean => list > 0 && (type === 'vec3' || type === 'vec4') && values.length <= TABLE_MOST
const uniformTable = ({ name, type, values, moments }: ShaderUniform): ShaderTable => ({ name, values: moments > 1 ? values.subarray(0, values.length / moments) : values, channels: type === 'vec3' ? 3 : 4 })

/** The tables that the GLSL of a picture reads: its lists of vectors, and its textures of numbers with rows of three or four. */
export function tablesOf({ uniforms, textures }: ShaderData): ShaderTable[] {
    return [...uniforms.filter(isTable).map(uniformTable), ...textures.flatMap((one) => (one.kind === 'numbers' && isRows(one) ? [{ name: one.name, values: one.array, channels: one.channels }] : []))]
}

interface Kind { type: ShaderType; list: number; numbers: number[] }
const say = ({ type, list, numbers }: Kind): string => (list > 0 ? `a list of ${list} ${type}` : type === 'float' && numbers.length > 1 ? `${numbers.length} numbers` : `a ${type}`)

export class ShaderNode extends Node {
    readonly size: readonly [number, number]
    private readonly entry: ShaderData['entry']
    private readonly returns: ShaderData['returns']
    private readonly who: string
    /** What a uniform that is a function is at the start of the film, which is what it is in the GLSL. */
    private readonly kinds = new Map<string, Kind | null>()
    private readonly lists = new Map<unknown, ShaderNumbers | ShaderWords>()
    private readonly layersBefore: GpuLayer[] = []
    private last: { time: number; part: unknown; picture: GpuPicture } | null = null
    private drawn: { time: number; part: unknown; image: StageImage } | null = null

    /** The options with the GLSL of all parts. */
    readonly options: ShaderOptions & { readonly glsl: string }
    private readonly sources: readonly GlslSource[] | undefined
    /** It is a picture of parts, which has samples and a limit of light of its own. */
    private readonly ofParts: boolean

    constructor(given: ShaderOptions) {
        const who = `shader${given?.name ? ` '${given.name}'` : ''}`
        if (!given || typeof given !== 'object') throw new Error('shader: give options with the GLSL: shader({ glsl: `vec4 paint(vec2 at) { return vec4(1.0); }` })')
        for (const key of Object.keys(given)) if (!KEYS.includes(key as keyof ShaderOptions)) throw new Error(`${who}: there is no option ${key}. The options are ${KEYS.join(', ')}`)
        if (given.parts === undefined ? typeof given.glsl !== 'string' || given.glsl.trim() === '' : given.glsl !== undefined && typeof given.glsl !== 'string') throw new Error(`${who}: there is no GLSL. Give it in glsl: shader({ glsl: \`vec3 light(Ray ray) { ... }\` })`)
        const made = given.parts === undefined && given.skins === undefined ? null : composeParts(who, given)
        const options = (made ? { ...given, glsl: made.glsl, uniforms: made.uniforms, textures: made.textures, points: made.points } : given) as ShaderOptions & { glsl: string }
        const found = functionsOf(options.glsl)
        if (found.has('main')) throw new Error(`${who}: there is no main() and no gl_FragColor. Write vec3 light(Ray ray) { ... } for a scene in space, or vec4 paint(vec2 at) { ... } for a drawing on the stage, and return the color`)
        const entry = found.has('light') ? 'light' : found.has('paint') ? 'paint' : found.has('mainImage') ? 'mainImage' : null
        if (!entry) throw new Error(`${who}: the GLSL has no function that the picture starts with. Write vec3 light(Ray ray) { ... } for a scene in space, or vec4 paint(vec2 at) { ... } for a drawing on the stage`)
        const returns = found.get(entry)!
        const takes = argumentsOf(options.glsl, entry), right = entry === 'light' ? 'Ray ray' : entry === 'paint' ? 'vec2 at' : 'out vec4 fragColor, in vec2 fragCoord'
        if (takes.length !== right.split(',').length || entry !== 'mainImage' && !new RegExp(`\\b${right.split(' ')[0]}\\s+\\w+$`).test(takes[0]!)) throw new Error(`${who}: ${entry} takes (${takes.join(', ')}). Write ${entry === 'mainImage' ? 'void' : returns} ${entry}(${right})${entry === 'light' ? '. A Ray has origin and direction' : ''}`)
        for (const name of inputsOf(options.glsl)) throw new Error(`${who}: the GLSL declares ${name} as an input, and a picture has no vertex shader. The place is in ${entry}(${right})${entry === 'paint' ? ', and at / size + 0.5 is from 0 to 1' : ''}`)
        if (entry !== 'mainImage' && returns !== 'vec3' && returns !== 'vec4') throw new Error(`${who}: ${entry} returns ${returns}. Return vec3, a color of light, or vec4, with an alpha`)
        for (const name of [...Object.keys(options.uniforms ?? {}), ...Object.keys(options.textures ?? {}), ...Object.keys(options.points ?? {})]) {
            if (!NAME.test(name) || WORDS.has(name) || /^(vz_|gl_)/.test(name) || name.includes('__')) throw new Error(`${who}: ${JSON.stringify(name)} cannot be a name in GLSL. Give another one, with letters and digits`)
            if (GLSL_FUNCTIONS.has(name)) throw new Error(`${who}: ${name} is a function of GLSL. Give the value or the texture another name`)
            if (found.has(name)) throw new Error(`${who}: the GLSL has a function ${name}, and a value or a texture has the same name. Give one of them another name`)
        }
        for (const name of Object.keys(options.uniforms ?? {})) {
            if (GLSL_LIBRARY.some((part) => part.name === name && !part.hidden) && new RegExp(`\\b${name}\\s*\\(`).test(options.glsl)) throw new Error(`${who}: ${name} is a function of the library, and a uniform has the same name. Give the uniform another name`)
        }
        for (const name of uniformsOf(options.glsl)) {
            if (![options.uniforms, options.textures, options.points].some((given) => given && Object.hasOwn(given, name))) throw new Error(`${who}: the GLSL declares the uniform ${name}, and it has no value. Give it one: uniforms: { ${name}: ... }. time and size are there without a declaration`)
        }
        if (entry !== 'light' && options.points) throw new Error(`${who}: points need a scene in space. Write vec3 light(Ray ray) and give a camera`)
        if (entry !== 'light' && options.camera !== undefined) throw new Error(`${who}: ${entry} has no camera. Write vec3 light(Ray ray) for a scene in space, or leave the camera out`)
        if (options.up !== undefined && options.up !== 'y' && options.up !== 'z') throw new Error(`${who}: up is ${JSON.stringify(options.up)}. Give 'z', as in solid3d, or 'y'`)
        checkShares(who, options)
        if (options.mostLight !== undefined && !(typeof options.mostLight === 'number' && options.mostLight > 0)) throw new Error(`${who}: mostLight is ${typeof options.mostLight === 'string' ? JSON.stringify(options.mostLight) : String(options.mostLight)}. Give the most light of one sample, as a factor of white, such as 8`)
        if (entry === 'light' && options.camera === undefined) throw new Error(`${who}: light(Ray ray) needs a camera. Give camera: { eye: [0, -6, 2], target: [0, 0, 1] }`)
        const width = options.width ?? clock.canvas?.width ?? 1920, height = options.height ?? clock.canvas?.height ?? 1080
        for (const [name, value] of [['width', width], ['height', height]] as const) if (!(value > 0) || !Number.isFinite(value)) throw new Error(`${who}: the ${name} is ${String(value)}. Give stage pixels, such as 1920`)
        super(rectPath(-width / 2, -height / 2, width, height))
        this.options = options
        this.sources = made?.sources
        this.ofParts = given.parts !== undefined
        this.size = [width, height]
        this.entry = entry
        this.returns = entry === 'mainImage' ? 'vec4' : returns as 'vec3' | 'vec4'
        this.who = who
        objectName(this, 'shader')
        this.rawOps = function (this: ShaderNode, matrix, alpha, ops, blend, around) {
            let { drawn } = this, tables: ShaderTable[] | null = null
            if (drawn && drawn.part === clock.part && standsIn(drawn.time)) tables = this.reads(clock.now)
            else this.drawn = drawn = { time: clock.now, part: clock.part, image: { src: '', width, height, gpu: this.pictureAt(clock.now, around) } }
            const { image } = drawn
            if (clock.tables?.has(this)) tables ??= tablesOf(image.gpu!.data as ShaderData)
            const [a, b, c, d, e, f] = matrix, x = -width / 2, y = -height / 2
            ops.push({
                kind: 'image', image, matrix: [a, b, c, d, e + a * x + c * y, f + b * x + d * y],
                alpha, blend: this.get('blend') !== 'normal' ? this.get('blend') : (blend ?? 'normal'), node: this, ...(tables ? { tables } : {}),
            })
        } as Node['rawOps']
    }

    /** The picture at a time of the film. */
    pictureAt(time: number, around?: Surroundings): GpuPicture {
        const { part } = clock
        if (this.last && this.last.time === time && this.last.part === part && !this.options.textures) return this.last.picture
        const picture = this.build(time, around)
        this.last = { time, part, picture }
        return picture
    }

    /** Where a point of the scene is on the stage, and how many pixels one unit is there. Null behind the camera. */
    spot(point: Vec3, time: number = clock.now): [x: number, y: number, scale: number] | null {
        if (this.entry !== 'light') throw new Error(`${this.who}: spot needs a scene in space, and this picture has no camera`)
        const c = at(time, () => this.cameraAt(time)), q = [0, 1, 2].map((i) => point[i]! - c[i]!), dot = (o: number) => q[0]! * c[o]! + q[1]! * c[o + 1]! + q[2]! * c[o + 2]!
        const depth = dot(9)
        if (depth <= 1e-6) return null
        const k = c[12]! / depth, m = this.worldMatrix(), [x, y] = apply(m, c[13]! + dot(3) * k, c[14]! - dot(6) * k)
        return [x, y, k * matScale(m)]
    }

    /** Read the values at a time, and stop at one that is wrong, with no picture. Gives the tables to a check that asks for those of this node. */
    private reads(time: number): ShaderTable[] | null {
        const { exposure = 1, uniforms = {}, textures = {} } = this.options, tables: ShaderTable[] | null = clock.tables?.has(this) ? [] : null
        this.least('exposure', read(exposure, time), time)
        for (const [name, value] of Object.entries(uniforms)) if (moves(value)) {
            const made = this.uniform(name, value, [time])
            if (tables && isTable(made)) tables.push(uniformTable(made))
        }
        if (this.entry === 'light') at(time, () => this.cameraAt(time))
        if (tables) for (const [name, value] of Object.entries(textures)) if (moves(value) && this.drawn?.image.gpu && (this.drawn.image.gpu.data as ShaderData).textures.some((one) => one.name === name && one.kind === 'numbers' && isRows(one))) {
            const given = at(time, () => read<TextureValue>(value, time)) as Partial<ShaderNumbers> | null
            if (given?.kind === 'numbers' && isRows(given as ShaderNumbers)) tables.push({ name, values: given.array!, channels: given.channels! })
        }
        return tables
    }

    private build(time: number, around?: Surroundings): GpuPicture {
        const { options, entry, who } = this, [width, height] = this.size
        // A drawing on the stage can be a small part of the frame, so the lens and the grain of the film are not for it.
        const film = clock.canvas?.shader ?? {}, lens = entry === 'light' ? film : {}
        const develop: Develop = {
            tone: this.tone(), exposure: this.least('exposure', read(options.exposure ?? 1, time), time), glare: options.glare ?? lens.glare ?? (entry === 'light' ? 0.04 : 0),
            vignette: options.vignette ?? lens.vignette ?? 0, grain: options.grain ?? lens.grain ?? 0,
        }
        const { least, most, ...samples } = samplesOf(who, options.samples ?? film.samples ?? (this.ofParts ? PART_SAMPLES : undefined)), shutter = clock.part?.open ?? options.shutter ?? film.shutter ?? 1 / 96
        checkShutter(who, shutter)
        const uses = readsTime(options.glsl), mostLight = options.mostLight ?? (this.ofParts ? PART_LIGHT : undefined)
        const all = Math.max(1, Math.ceil(samples.film / (clock.part?.of ?? 1)))
        const moving = uses || moves(options.camera) || Object.values(options.camera ?? {}).some(moves) || Object.values(options.uniforms ?? {}).some(moves) || Object.values(options.points ?? {}).some((p) => Object.values(p).some(moves))
        // The shutter is open around the time of the picture, so that what moves is where `spot` says. A film has no time before 0.
        const times = !moving ? [time] : shutter === 0 || all === 1 ? [time] : Array.from({ length: all }, (_, i) => Math.max(0, time + shutter * ((i + 0.5) / all - 0.5)))
        const uniforms = Object.entries(options.uniforms ?? {}).map(([name, value]) => spending(who, `uniform ${name}`, () => this.uniform(name, value, times)))
        let camera: Float32Array | null = null, still = true
        if (entry === 'light') {
            const moments = spending(who, 'camera', () => times.map((t) => at(t, () => this.cameraAt(t)))), one = moments.every((m) => m.every((v, i) => v === moments[0]![i]))
            still = one
            camera = new Float32Array(times.length * CAMERA_NUMBERS)
            moments.forEach((m, i) => camera!.set(one ? moments[0]! : m, i * CAMERA_NUMBERS))
        }
        const points = Object.entries(options.points ?? {}).map(([name, value]) => spending(who, `points ${name}`, () => this.points(name, value, time, shutter)))
        const layers: GpuLayer[] = []
        const textures = Object.entries(options.textures ?? {}).map(([name, value]) => spending(who, `texture ${name}`, () => this.texture(name, at(time, () => read(value, time)), layers, around)))
        const data: ShaderData = { glsl: options.glsl, entry, returns: this.returns, up: options.up ?? 'z', uniforms, textures, points, camera, times: uses ? times : times.map(() => 0), ...(this.sources ? { sources: this.sources } : {}), ...(mostLight !== undefined && develop.exposure! > 0 ? { mostLight: mostLight / develop.exposure! } : {}) }
        // What is at rest keeps its noise, so that it is drawn one time. With a shutter that is shut, nobody knows if it is at rest.
        const rests = !moving || times.length > 1 && !uses && still && uniforms.every((u) => u.moments === 1) && points.every((p) => p.at === p.to)
        const seed = rests ? 0 : Math.round((time - (clock.part ? clock.part.index * clock.part.open : 0)) * 60)
        const key = JSON.stringify([
            numberOf(`${options.glsl} ${entry} ${data.up}`), width, height, develop, data.mostLight ?? 0, samples.film, samples.draft, least, most, clock.part ? [clock.part.index, clock.part.of] : 0, seed, uses ? times : 0, camera ? [...camera] : 0,
            uniforms.map(({ values, ...u }) => [u, values.length > 4096 ? idOf(values) : [...values]]),
            textures.map((t) => (t.kind === 'numbers' ? { ...t, array: idOf(t.array) } : t.kind === 'shape' ? { ...t, segments: idOf(t.segments) } : t.kind === 'words' ? { ...t, segments: idOf(t.segments), parts: 0, places: 0 } : { ...t, index: idOf(layers[t.index]!.ops), of: layers[t.index]!.box })),
            points.map((p) => ({ ...p, at: idOf(p.at), to: idOf(p.to), color: p.color.length > 3 ? idOf(p.color) : [...p.color], size: p.size.length > 1 ? idOf(p.size) : [...p.size] })),
        ])
        // With few samples, all parts of a picture need all of them.
        const adapts = samples.film >= 8 && (least < samples.film || most > samples.film) ? { least, most, error: ERROR } : undefined
        return { painter: 'shader', key, name: who, width, height, data, develop, samples, ...(adapts ? { adapts } : {}), seed, ...(clock.part ? { part: clock.part } : {}), ...(layers.length > 0 ? { layers } : {}) }
    }

    private tone(): Develop['tone'] {
        const tone = this.options.tone ?? (this.entry === 'light' ? 'film' : 'plain')
        if (!['film', 'neutral', 'plain'].includes(tone)) throw new Error(`${this.who}: the tone is ${JSON.stringify(tone)}. Give 'film', 'neutral' or 'plain'`)
        return tone
    }

    private number(name: string, value: number, time: number): number {
        if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${this.who}: ${name} is ${String(value)} at ${time.toFixed(2)} s. Give a number`)
        return value
    }

    private least(name: string, value: number, time: number): number {
        if (this.number(name, value, time) < 0) throw new Error(`${this.who}: ${name} is ${value} at ${time.toFixed(2)} s. Give 0 or more`)
        return value
    }

    /** The numbers of the camera at a time: see `CAMERA_NUMBERS`. */
    private cameraAt(time: number): number[] {
        const { who } = this, camera = read(this.options.camera!, time)
        for (const key of Object.keys(camera)) if (!CAMERA_KEYS.includes(key as keyof ShaderCamera)) throw new Error(`${who}: the camera has no ${key}. It has ${CAMERA_KEYS.join(', ')}`)
        const point = (name: 'eye' | 'target'): Vec3 => {
            const value = read(camera[name], time)
            if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite)) throw new Error(`${who}: the ${name} of the camera is ${JSON.stringify(value) ?? 'not there'} at ${time.toFixed(2)} s. Give a point [x, y, z]`)
            return value as unknown as Vec3
        }
        const eye = point('eye'), target = point('target'), roll = this.number('the roll of the camera', read(camera.roll ?? 0, time), time), lens = this.number('the lens of the camera', read(camera.lens ?? 1680, time), time)
        const aperture = this.least('the aperture of the camera', read(camera.aperture ?? 0, time), time), center = read(camera.center ?? ([0, 0] as const), time)
        if (!(lens > 0)) throw new Error(`${who}: the lens of the camera is ${lens}. Give its length in stage pixels, such as 1680`)
        const way = [0, 1, 2].map((i) => target[i]! - eye[i]!), far = Math.hypot(...way)
        if (far < 1e-9) throw new Error(`${who}: the eye and the target of the camera are at one place, [${eye.join(', ')}]. Move one of them`)
        const f = way.map((v) => v / far), up = this.options.up === 'y' ? [0, 1, 0] : [0, 0, 1]
        const cross = (a: readonly number[], b: readonly number[]) => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!]
        let r = cross(f, up)
        // Straight up or down, the right of the picture is the x of the scene.
        if (Math.hypot(...r) < 1e-6) r = [1, 0, 0]
        const n = Math.hypot(...r)
        r = r.map((v) => v / n)
        let u = cross(r, f)
        if (roll) {
            const c = Math.cos(roll), s = Math.sin(roll), r0 = r, u0 = u
            r = r0.map((v, i) => v * c + u0[i]! * s)
            u = u0.map((v, i) => v * c - r0[i]! * s)
        }
        const focus = read(camera.focus ?? target, time), depth = typeof focus === 'number' ? focus : [0, 1, 2].reduce((sum, i) => sum + (focus[i]! - eye[i]!) * f[i]!, 0)
        if (!(depth > 0) || !Number.isFinite(depth)) throw new Error(`${who}: the focus of the camera is ${JSON.stringify(focus)} at ${time.toFixed(2)} s, which is not in front of it. Give a distance, or a point that the camera sees`)
        return [...eye, ...r, ...u, ...f, lens, this.number('the center of the camera', center[0], time), this.number('the center of the camera', center[1], time), depth, aperture, 0]
    }

    /** The type and the numbers of a value of a uniform. */
    private kindOf(name: string, value: UniformValue, time: number, checks = true): Kind {
        const wrong = (): never => {
            throw new Error(`${this.who}: the uniform ${name} is ${typeof value === 'number' ? String(value) : JSON.stringify(value) ?? String(value)} at ${time.toFixed(2)} s. Give a number, a color, a vector of 2 to 4 numbers, a matrix of 9 or 16, or a list of numbers, vectors or colors. All numbers are finite`)
        }
        const finite = (numbers: number[]): number[] => (numbers.every((n) => typeof n === 'number' && (Number.isFinite(n) || !checks)) ? numbers : wrong())
        if (typeof value === 'number') return { type: 'float', list: 0, numbers: finite([value]) }
        if (typeof value === 'boolean') return { type: 'bool', list: 0, numbers: [value ? 1 : 0] }
        if (typeof value === 'string') return { type: 'vec3', list: 0, numbers: linear(value) }
        if (value instanceof Float32Array) return { type: 'float', list: value.length, numbers: finite([...value]) }
        if (!Array.isArray(value) || value.length === 0) return wrong()
        const list = value as readonly unknown[]
        if (list.every((one) => typeof one === 'string')) return { type: 'vec3', list: list.length, numbers: (list as readonly string[]).flatMap((one) => linear(one)) }
        if (list.every((one) => typeof one === 'number')) {
            const numbers = finite([...list as readonly number[]]), type = ({ 2: 'vec2', 3: 'vec3', 4: 'vec4', 9: 'mat3', 16: 'mat4' } as Record<number, ShaderType>)[numbers.length]
            return type ? { type, list: 0, numbers } : { type: 'float', list: numbers.length, numbers }
        }
        const size = Array.isArray(list[0]) ? list[0].length : 0, type = ({ 2: 'vec2', 3: 'vec3', 4: 'vec4', 9: 'mat3', 16: 'mat4' } as Record<number, ShaderType>)[size]
        if (!type || !list.every((one) => Array.isArray(one) && one.length === size)) return wrong()
        return { type, list: list.length, numbers: finite((list as readonly (readonly number[])[]).flat()) }
    }

    private uniform(name: string, value: Moving<UniformValue> | Value, times: readonly number[]): ShaderUniform {
        const get = (t: number): UniformValue => at(t, () => read<UniformValue>(value, t))
        if (!moves(value)) {
            const only = this.kindOf(name, get(times[0]!), times[0]!)
            return { name, type: only.type, list: only.list, values: Float32Array.from(only.numbers), moments: 1 }
        }
        // A frame can be drawn before the ones before it, so the kind is that of the start of the film. A value of a later scene can have none there.
        if (!this.kinds.has(name)) {
            try { this.kinds.set(name, this.kindOf(name, get(0), 0, false)) } catch { this.kinds.set(name, null) }
        }
        const kindAt = (t: number): Kind => {
            const found = get(t), now = this.kindOf(name, found, t), kind = this.kinds.get(name) ?? now
            // A list of floats that has the length of a vector for a while stays a list.
            if (kind.type === 'float' && kind.list > 0 && Array.isArray(found) && found.every((n) => typeof n === 'number')) return { type: 'float', list: found.length, numbers: now.numbers }
            if (now.type !== kind.type || (now.list === 0) !== (kind.list === 0)) throw new Error(`${this.who}: the uniform ${name} is ${say(kind)} at 0.00 s and ${say(now)} at ${t.toFixed(2)} s. Give one kind of value. A list of 2, 3, 4, 9 or 16 numbers is a vector or a matrix: give a Float32Array for a list of floats`)
            return now
        }
        const first = kindAt(times[0]!)
        let moments = [first]
        if (times.length > 1 && first.numbers.length <= MANY) {
            moments = times.map((t, i) => (i === 0 ? first : kindAt(t)))
            if (moments.every((m) => m.list === first.list && m.numbers.every((n, i) => n === first.numbers[i]))) moments = [first]
        }
        if (first.list === 0) return { name, type: first.type, list: 0, values: Float32Array.from(moments.flatMap((m) => m.numbers)), moments: moments.length }
        // A list that changes its length has room for more, in steps, so that a new length seldom makes a new program.
        const per = first.numbers.length / first.list, most = Math.max(...moments.map((m) => m.list)), step = 2 ** Math.max(2, Math.floor(Math.log2(most)) - 1), room = Math.ceil(most / step) * step
        const values = new Float32Array(moments.length * room * per)
        moments.forEach((m, i) => values.set(m.numbers, i * room * per))
        return { name, type: first.type, list: room, values, moments: moments.length, counts: moments.map((m) => m.list) }
    }

    private points(name: string, options: ShaderPointsOptions, time: number, shutter: number): ShaderPoints {
        const { who } = this, what = (key: string, value: unknown, say: string): never => { throw new Error(`${who}: ${key} of the points ${name} is ${JSON.stringify(value)?.slice(0, 60) ?? String(value)} at ${time.toFixed(2)} s. Give ${say}`) }
        for (const key of Object.keys(options)) if (!POINT_KEYS.includes(key as keyof ShaderPointsOptions)) throw new Error(`${who}: the points ${name} have no ${key}. They have ${POINT_KEYS.slice(0, -1).join(', ')} and ${POINT_KEYS.at(-1)}`)
        const placesAt = (t: number, key: 'at' | 'tail' = 'at'): Float32Array => {
            const value = at(t, () => read(options[key]!, t))
            if (value instanceof Float32Array) return value.length % 3 === 0 && value.length > 0 ? value : what(key, value.length, 'three numbers for each point')
            if (!Array.isArray(value) || value.length === 0 || !value.every((p) => Array.isArray(p) && p.length === 3)) return what(key, value, 'points [x, y, z], or a Float32Array with three numbers for each')
            return this.kept(value, () => Float32Array.from((value as readonly Vec3[]).flat()))
        }
        const open = typeof options.at === 'function' && shutter > 0 && options.tail === undefined, streak = options.tail !== undefined || options.pixels === true || (options.cover ?? 0) > 0
        const from = placesAt(open ? Math.max(0, time - shutter / 2) : time), to = options.tail !== undefined ? placesAt(time, 'tail') : open ? placesAt(time + shutter / 2) : from, count = from.length / 3
        if (options.tail !== undefined && to.length !== from.length) throw new Error(`${who}: the points ${name} are ${count}, and there are ${to.length / 3} tails. Give a tail for each`)
        if (to.length !== from.length) throw new Error(`${who}: the points ${name} are ${count} and then ${to.length / 3} while the shutter is open. Keep their number, and give a light of 0 to those that are not there`)
        const strength = this.number(`the strength of the points ${name}`, at(time, () => read(options.strength ?? 1, time)), time)
        const given = at(time, () => read(options.color ?? '#ffd9a8', time))
        let color = given instanceof Float32Array ? given : Array.isArray(given) ? this.kept(given, () => Float32Array.from((given as readonly string[]).flatMap((c) => linear(c)))) : Float32Array.from(linear(given as string))
        if (color.length !== 3 && color.length !== from.length) what('color', color.length / 3, `one color, or one for each of the ${count} points`)
        if (strength !== 1) color = color.length === 3 ? color.map((v) => v * strength) : color
        const sizes = at(time, () => read(options.size ?? 0.02, time)), size = typeof sizes === 'number' ? Float32Array.of(sizes) : sizes instanceof Float32Array ? sizes : this.kept(sizes, () => Float32Array.from(sizes))
        if (size.length !== 1 && size.length !== count) what('size', size.length, `one radius, or one for each of the ${count} points`)
        const finite = (list: Float32Array) => list.every(Number.isFinite)
        if (!this.known(from, finite) || !this.known(to, finite) || !this.known(color, finite) || !this.known(size, finite)) throw new Error(`${who}: the points ${name} have a number that is not finite at ${time.toFixed(2)} s`)
        for (const key of ['reach', 'fade'] as const) this.least(`${key} of the points ${name}`, options[key] ?? 0, time)
        if (strength < 0) this.least(`the strength of the points ${name}`, strength, time)
        const share = (key: 'taper' | 'cover'): number => { const value = at(time, () => read(options[key] ?? 0, time)); return value >= 0 && value <= 1 ? value : what(key, value, 'a number from 0 to 1') }
        if (options.pixels !== undefined && typeof options.pixels !== 'boolean') what('pixels', options.pixels, 'true or false')
        return { name, count, at: from, to, color, size, strength: color.length === 3 ? 1 : strength, reach: options.reach ?? 0, fade: options.fade ?? 0, shown: options.shown ?? true, read: new RegExp(`\\b${name}\\s*\\(`).test(this.options.glsl), streak, taper: share('taper'), cover: share('cover'), pixels: options.pixels ?? false }
    }

    /** The same list gives the same numbers, so its texture is made one time. */
    private kept(list: object, make: () => Float32Array): Float32Array {
        const known = this.madeLists.get(list)
        if (known) return known
        const made = make()
        this.madeLists.set(list, made)
        return made
    }

    private readonly madeLists = new WeakMap<object, Float32Array>()
    private readonly checked = new WeakSet<object>()

    /** A list that was right one time is right. */
    private known(list: Float32Array, test: (list: Float32Array) => boolean): boolean {
        if (this.checked.has(list)) return true
        if (!test(list)) return false
        this.checked.add(list)
        return true
    }

    private texture(name: string, value: TextureValue, layers: GpuLayer[], around?: Surroundings): ShaderTexture {
        if (typeof value === 'string') value = this.words.get(value) ?? (this.words.set(value, letters(value)), this.words.get(value)!)
        else if (value instanceof Node || isImageAsset(value)) value = this.pictures.get(value) ?? (this.pictures.set(value, picture(value)), this.pictures.get(value)!)
        else if (value instanceof Float32Array || Array.isArray(value)) value = this.lists.get(value) ?? (this.lists.size > 64 && this.lists.clear(), this.lists.set(value, typeof value[0] === 'string' ? letters(value as readonly string[]) : numbers(value as number[])), this.lists.get(value)!)
        const given = value as ShaderShape | ShaderWords | ShaderNumbers | ShaderPicture
        if (given?.kind === 'words') {
            for (const also of [`${name}Size`, `${name}Count`]) if ([this.options.uniforms, this.options.textures, this.options.points].some((all) => all && Object.hasOwn(all, also)) || functionsOf(this.options.glsl).has(also)) throw new Error(`${this.who}: the texture ${name} is a sheet of words, which gives ${also}, and another thing has that name. Give one of them another name`)
        }
        if (given?.kind === 'shape' || given?.kind === 'words') return { ...given, name }
        if (given?.kind === 'numbers') {
            if (!given.array.every(Number.isFinite)) throw new Error(`${this.who}: the texture ${name} has a number that is not finite`)
            return { ...given, name }
        }
        if (given?.kind !== 'picture') throw new Error(`${this.who}: the texture ${name} is ${JSON.stringify(value) ?? String(value)}. Give letters('word'), letters(['many', 'words']), a node, an image asset, a list of numbers, or numbers(list, { size: [256, 256] })`)
        const dark = true, ops = drawingOps(given.node, around ?? { backdrop: [0, 0, 0, 1], marks: null, dim: 1, mostBlur: Infinity }, () => {})
        const ink: Bounds | null = given.node.layoutBox ? { x: given.node.layoutBox[0], y: given.node.layoutBox[1], width: given.node.layoutBox[2] - given.node.layoutBox[0], height: given.node.layoutBox[3] - given.node.layoutBox[1] } : marksBounds(ops)
        const box = ink ?? { x: -1, y: -1, width: 2, height: 2 }
        const texels = given.texels ?? Math.min(4096, Math.max(box.width, box.height) * 2), k = texels / Math.max(box.width, box.height)
        let layer: GpuLayer = { ops, box, width: Math.max(1, Math.round(box.width * k)), height: Math.max(1, Math.round(box.height * k)), dark }
        // A drawing that did not change is the same list of marks, so its texture is not made again.
        const before = this.layersBefore[layers.length]
        if (before && before.width === layer.width && before.height === layer.height && sameOps(before.ops, ops as readonly DrawOp[])) layer = before
        else this.layersBefore[layers.length] = layer
        layers.push(layer)
        const unit = given.width === undefined ? 1 : given.width / box.width
        return { kind: 'layer', name, index: layers.length - 1, box: [box.x * unit, -(box.y + box.height) * unit, box.width * unit, box.height * unit] }
    }

    private readonly pictures = new Map<unknown, ShaderPicture>()
    private readonly words = new Map<string, ShaderShape>()
}

/** A picture from GLSL: `shader({ camera: { eye: [0, -6, 2], target: [0, 0, 1] }, glsl: 'vec3 light(Ray ray) { ... }' })`. */
export function shader(options: ShaderOptions): ShaderNode {
    return new ShaderNode(options)
}
