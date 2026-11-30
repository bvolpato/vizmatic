/** Blocks with words: a raised or carved word on the face, and a second line on the front edge. */
import { definePart, type LettersOptions, type PartPlace, type ShaderPart } from '../stage'
import { colorOf, glsl, known, oneOf, placesOf, within, type Moving, type Vec3 } from './options'
import { sheetOf } from './words'

export interface BlockPlace extends PartPlace {
    /** The word on its face: its number in `words`, or the word. Defaults to the number of the place. '' is a plain face. */
    word?: number | string
    /** The line on its front edge: its number in `edges`, or the line. Defaults to the number of the place. */
    edge?: number | string
    /** How wide it is. Defaults to the width of its word with its room. */
    width?: number
    /** How far its word stands up, or how deep it is cut, from 0, where it is print, to 1. */
    relief?: number
    /** How much of the paint of its front edge is there, from 0 to 1. The line on it comes with the paint. */
    paint?: number
    /** How much it glows, from 0 to 1. */
    glow?: number
    color?: string
    ink?: string
    edgeColor?: string
    edgeInk?: string
}

/** A point, a place, or a list of them. */
export type BlockPlaces = Vec3 | BlockPlace | readonly (Vec3 | BlockPlace)[]

export interface BlockOptions {
    /** The words of the faces. A list of lists is rows, the first one at the back. */
    words: string | readonly string[] | readonly (readonly string[])[]
    /** The lines on the front edges, in the order of the words. */
    edges?: readonly string[]
    /** What it is made of. Defaults to 'porcelain'. */
    material?: 'porcelain' | 'wood' | 'metal'
    /** Another skin, in place of the material: a part of the kind skin, such as woodSkin({ kind: 'oak' }). */
    skin?: ShaderPart
    /** How the word is made. Defaults to 'raised'. */
    relief?: 'raised' | 'carved' | 'flat'
    /** Where the blocks are: a point, a place, or a list of them. Without it, they stand in a row, or in rows. A function gets the time and those places. */
    at?: BlockPlaces | ((time: number, row: readonly BlockPlace[]) => BlockPlaces)
    /** How high a capital of the face is, in meters. All else follows. Defaults to 0.07. */
    size?: number
    /** How steep the face is, in radians: 0 lies, 0.5 is a desk plate, and 1.36 stands and leans back. Defaults to 0.5. */
    slope?: number
    /** How long the face is, from its front to its back. Defaults to 2.1 times the size. */
    face?: number
    /** How high the front edge is. Defaults to 0.95 times the size. */
    edge?: number
    /** The width of each block. Defaults to that of its word. */
    width?: number
    /** The room at each side of a word. Defaults to 0.55 times the size. */
    room?: number
    /** The gap between two blocks of a row. Defaults to 0.16 times the size. */
    gap?: number
    /** The gap between two rows. Defaults to 0.8 times the size. */
    rowGap?: number
    /** How round its edges are. Defaults to 0.1 times the size. */
    round?: number
    /** The color of the block. Defaults to that of its material. */
    color?: string
    /** The color of the words. Defaults to a dark one. */
    ink?: string
    /** The color of the paint on the front edge. Defaults to that of the block, as if there is none. */
    edgeColor?: string
    /** The color of the line on the front edge. Defaults to that of the block on paint, and to that of the words with none. */
    edgeInk?: string
    /** The font of the words. Defaults to that of the film. */
    font?: LettersOptions['font']
    /** How bold the words are. Defaults to 700. */
    weight?: LettersOptions['weight']
    /** Another name for its functions and for messages, such as 'keys', where a picture has more than one. */
    name?: string
}

/** Blocks, with where they stand by default and how wide they are. */
export interface BlockPart extends ShaderPart {
    readonly row: readonly BlockPlace[]
    readonly widths: readonly number[]
}

const KEYS: readonly (keyof BlockOptions)[] = ['words', 'edges', 'material', 'skin', 'relief', 'at', 'size', 'slope', 'face', 'edge', 'width', 'room', 'gap', 'rowGap', 'round', 'color', 'ink', 'edgeColor', 'edgeInk', 'font', 'weight', 'name']
const PLACE_KEYS: readonly (keyof BlockPlace)[] = ['at', 'turn', 'lean', 'roll', 'scale', 'word', 'edge', 'width', 'relief', 'paint', 'glow', 'color', 'ink', 'edgeColor', 'edgeInk']
const COLORS = { porcelain: '#f3efe8', wood: '#c9995f', metal: '#c9ccd1' } as const, INKS = { porcelain: '#1e2634', wood: '#2a1a10', metal: '#15181d' } as const

/** The corners of a profile, each edge moved in by r. They go up at the front, over the top, and down at the back. */
function inset(points: readonly (readonly [number, number])[], r: number): [number, number][] {
    const n = points.length
    return points.map((p, i) => {
        const a = points[(i + n - 1) % n]!, b = points[(i + 1) % n]!, way = (u: readonly [number, number], v: readonly [number, number]) => { const l = Math.hypot(v[0] - u[0], v[1] - u[1]); return [(v[0] - u[0]) / l, (v[1] - u[1]) / l] as const }
        const e = way(a, p), f = way(p, b), k = r / (1 + e[0] * f[0] + e[1] * f[1])
        return [p[0] + k * (e[1] + f[1]), p[1] - k * (e[0] + f[0])]
    })
}

/**
 * Blocks of porcelain, wood or metal with a word on the face and a line on the front edge, for tokens, cards, keys and labels:
 * `block({ words: ['The', 'quick', 'fox'] })` stands in a row. Call it in the film, because it measures the words.
 */
export function block(options: BlockOptions): BlockPart {
    known('block', options, KEYS)
    const worn = options.skin
    if (worn !== undefined) {
        if (!worn || typeof worn !== 'object' || worn.kind !== 'skin') throw new Error(`block: skin is ${typeof worn === 'function' ? 'a function' : JSON.stringify(worn)?.slice(0, 60)}. Give a part of the kind skin, such as woodSkin()`)
        for (const key of ['material', 'color'] as const) if (options[key] !== undefined) throw new Error(`block: there is a skin and a ${key}. Give the ${key === 'color' ? 'color to the skin' : 'skin alone'}`)
    }
    const material = oneOf('block', 'material', options.material ?? 'porcelain', ['porcelain', 'wood', 'metal']), relief = oneOf('block', 'relief', options.relief ?? (material === 'porcelain' && !worn ? 'raised' : 'carved'), ['raised', 'carved', 'flat'])
    const size = within('block', 'size', options.size ?? 0.07, 1e-4, 100), slope = within('block', 'slope', options.slope ?? 0.5, 0, 1.5), L = within('block', 'face', options.face ?? 2.1 * size, size * 0.2, size * 100), E = within('block', 'edge', options.edge ?? 0.95 * size, size * 0.05, size * 50)
    const room = within('block', 'room', options.room ?? 0.55 * size, 0, size * 50), gap = within('block', 'gap', options.gap ?? 0.16 * size, 0, size * 100), rowGap = within('block', 'rowGap', options.rowGap ?? 0.8 * size, 0, size * 100)
    const given = typeof options.words === 'string' ? [options.words] : options.words
    if (!Array.isArray(given) || given.length === 0) throw new Error(`block: words is ${JSON.stringify(given) ?? String(given)}. Give the words of the faces, such as ['The', 'quick', 'fox']`)
    const rows: readonly (readonly string[])[] = Array.isArray(given[0]) ? given as readonly (readonly string[])[] : [given as readonly string[]], words = rows.flat(), edges = options.edges ?? []
    words.forEach((word, i) => { if (typeof word !== 'string') throw new Error(`block: word ${i} is ${JSON.stringify(word) ?? String(word)}. Give a word, or '' for a plain face. Give a list of lists for rows, and then only lists`) })
    if (options.width !== undefined) within('block', 'width', options.width, size * 0.05, size * 1000)
    if (!Array.isArray(edges) || edges.some((one) => typeof one !== 'string')) throw new Error(`block: edges is ${JSON.stringify(edges)?.slice(0, 60)}. Give a line for each block, such as ['785', '98286'], and '' for none`)
    const font = { ...(options.font !== undefined ? { font: options.font } : {}), weight: options.weight ?? 700 }
    const face = sheetOf('block', words, { ...font, size }), front = sheetOf('block', edges, { ...font, size: E * 0.46 })
    const c = Math.cos(slope), s = Math.sin(slope), top = 0.8 * size * s * s, depth = Math.max(L * c + top, E * 0.4), high = E + L * s, r = within('block', 'round', options.round ?? 0.1 * size, size * 0.005, Math.min(E, L) * 0.45), h = 0.15 * size
    const corners = inset([[0, -r], [0, E], [L * c, E + L * s], ...(depth - L * c > 0.01 * size ? [[depth, high] as [number, number]] : []), [depth, -r]], r)
    const widthOf = (word: string): number => { const i = face.numbers.get(word); return options.width ?? Math.max(i === undefined ? 0 : face.sheet!.places[i * 4 + 2]! + 2 * room, Math.min(L * 0.62, 1.3 * size)) }
    const widths = words.map(widthOf)
    /** The places of a row: one after the other, with the middle of each row at x = 0. */
    const row: BlockPlace[] = []
    rows.forEach((list, j) => {
        let x = -(list.reduce((sum, word) => sum + widthOf(word), 0) + gap * (list.length - 1)) / 2
        for (const word of list) { const wide = widthOf(word); row.push({ at: [x + wide / 2, ((rows.length - 1) / 2 - j) * (depth + rowGap), 0] }); x += wide + gap }
    })
    const numberIn = (value: number | string | undefined, i: number, list: readonly string[], known_: ReadonlyMap<string, number>, what: string): number => {
        const word = value === undefined ? list[i] ?? '' : typeof value === 'number' ? list[value] : value
        if (word === undefined) throw new Error(`block: ${what} of place ${i} is ${value}, and there are ${list.length} ${what}s. Give a number from 0 to ${list.length - 1}`)
        if (word.trim() === '') return -1
        const n = known_.get(word)
        if (n === undefined) throw new Error(`block: ${what} of place ${i} is ${JSON.stringify(word)}, which is not in ${what === 'word' ? 'words' : 'edges'}. Add it there`)
        return n
    }
    for (const key of ['color', 'ink', 'edgeColor', 'edgeInk'] as const) if (options[key] !== undefined) colorOf('block', key, options[key])
    const base = { color: options.color ?? COLORS[material], ink: options.ink ?? (worn ? '#17130f' : INKS[material]) }, edgeColor = options.edgeColor, edgeInk = options.edgeInk
    const { at } = options
    let latest: { time: number; list: readonly BlockPlace[] } = { time: NaN, list: [] }
    /** The places at a time. The picture asks for `at` first, and then for what else a place has. */
    const placesAt = (time: number, anew = false): readonly BlockPlace[] => (!anew && latest.time === time ? latest : latest = { time, list: at === undefined ? row : placesOf<BlockPlace>('block', typeof at === 'function' ? at(time, row) : at, PLACE_KEYS, time) }).list
    /** A value for each place, which moves where the places do. */
    const each = <T>(get: (one: BlockPlace, i: number) => T, anew = false): Moving<readonly T[]> => (typeof at === 'function' ? (time) => placesAt(time, anew).map(get) : placesAt(0).map(get))
    const wideAt = (one: BlockPlace, i: number) => (one.width !== undefined ? within('block', `width of place ${i}`, one.width, size * 0.05, size * 1000) : one.word === undefined ? widths[i] ?? options.width ?? L : widthOf(typeof one.word === 'number' ? words[one.word] ?? '' : one.word))
    const color = (key: 'color' | 'ink' | 'edgeColor' | 'edgeInk', one: BlockPlace, i: number, fallback: string) => {
        if (worn && key === 'color' && one.color !== undefined) throw new Error(`block: there is a skin, and place ${i} has a color. Give the color to the skin`)
        return one[key] === undefined ? fallback : colorOf('block', `${key} of place ${i}`, one[key])
    }
    // A spring goes a little past its place.
    const share = (key: 'relief' | 'paint' | 'glow', fallback: number) => each((one, i) => Math.max(0, Math.min(1, within('block', `${key} of place ${i}`, one[key] ?? fallback, -0.5, 1.5))))
    const part = definePart({
        name: options.name ?? 'block', kind: 'thing', steps: 72, step: 1,
        at: each((one): PartPlace => ({ at: one.at, ...(one.turn !== undefined ? { turn: one.turn } : {}), ...(one.lean !== undefined ? { lean: one.lean } : {}), ...(one.roll !== undefined ? { roll: one.roll } : {}), ...(one.scale !== undefined ? { scale: one.scale } : {}) }), true),
        bounds: each((one, i) => { const w = wideAt(one, i) / 2 + 0.002 * size; return [[-w, -depth / 2 - h * 1.1, -0.001 * size], [w, depth / 2 + 0.01 * size, high + h * 1.1]] as const }),
        each: {
            // With a skin, a block has no color of its own, and a place says if its front edge is painted.
            ...(worn ? { coat: each((one, i) => (color('color', one, i, '') === '' && (one.edgeColor ?? edgeColor) !== undefined ? 1 : 0)) } : { tint: each((one, i) => color('color', one, i, base.color)) }), word: each((one, i) => numberIn(one.word, i, words, face.numbers, 'word')),
            ink: each((one, i) => color('ink', one, i, base.ink)), line: each((one, i) => numberIn(one.edge, i, edges, front.numbers, 'edge')),
            paint: each((one, i) => color('edgeColor', one, i, edgeColor ?? one.color ?? base.color)), wide: each(wideAt),
            lineInk: each((one, i) => (worn && (one.edgeInk ?? edgeInk) === undefined && (one.edgeColor ?? edgeColor) !== undefined ? ON_PAINT : color('edgeInk', one, i, edgeInk ?? (one.edgeColor ?? edgeColor ? one.color ?? base.color : one.ink ?? base.ink)))), relief: share('relief', 1),
            painted: share('paint', 1), lit: share('glow', 0),
        },
        textures: { ...(face.sheet ? { face: face.sheet } : {}), ...(front.sheet ? { front: front.sheet } : {}) },
        ...(worn ? { skins: { worn } } : {}),
        glsl: `
        const float UNIT = ${glsl(size)}, L = ${glsl(L)}, EDGE = ${glsl(E)}, DEEP = ${glsl(depth)}, ROUND = ${glsl(r)}, RISE = ${glsl(h)};
        const vec2 WAY = vec2(${glsl(c)}, ${glsl(s)});
        // A place in the profile: how far it is behind the front, and how high. The face goes up from the front edge.
        vec2 profile(vec3 p) { return vec2(p.y + 0.5 * DEEP, p.z); }
        // The place on the face: across, up from its middle, and how far it is over the face.
        vec3 onFace(vec3 p) { vec2 q = profile(p) - vec2(0.0, EDGE); return vec3(p.x, dot(q, WAY) - 0.5 * L, dot(q, vec2(-WAY.y, WAY.x))); }
        float outline(vec2 q) {
            const vec2 v[${corners.length}] = vec2[${corners.length}](${corners.map(([y, z]) => `vec2(${glsl(y!)}, ${glsl(z!)})`).join(', ')});
            float d = 1e9, in_ = -1e9;
            for (int i = 0; i < ${corners.length}; i++) {
                vec2 a = v[i], e = v[i == ${corners.length - 1} ? 0 : i + 1] - a, w = q - a, b = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-12), 0.0, 1.0);
                d = min(d, dot(b, b));
                in_ = max(in_, dot(w, vec2(-e.y, e.x)) / max(length(e), 1e-6));
            }
            return in_ < 0.0 ? in_ : sqrt(d);
        }
        float body(vec3 p) {
            vec2 w = vec2(outline(profile(p)), abs(p.x) - 0.5 * wide + ROUND);
            return smax(min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - ROUND, -p.z, 0.2 * ROUND);
        }
        ${face.sheet ? 'float faceAt(vec3 f) { return word < -0.5 ? 1.0 : face(int(word + 0.5), f.xy); }' : 'float faceAt(vec3 f) { return 1.0; }'}
        float map(vec3 p) {
            float d = body(p);
            vec3 f = onFace(p);
            ${relief === 'flat' ? 'return d;' : `if (word < -0.5 || relief < 0.004) return d;
            float tall = RISE * relief;
            if (f.z > 3.0 * RISE) return d - RISE;
            if (f.z < -3.0 * RISE) return d;
            float l = faceAt(f);
            ${relief === 'raised' ? 'return smin(d, smax(max(l, -f.z - RISE), f.z - tall, 0.5 * tall), 0.07 * tall);' : 'return max(d, -smax(max(l, (l - f.z - tall) * 0.7071), -f.z - tall * 0.8, 0.2 * tall));'}`}
        }
        float shadowMap(vec3 p) { float d = body(p); ${relief === 'raised' ? 'vec3 f = onFace(p); if (word < -0.5 || f.z < -RISE || f.z > 2.0 * RISE || relief < 0.004) return d; return min(d, max(faceAt(f), f.z - RISE * relief));' : 'return d;'} }
        ${worn ? WORN : SKINS[material]}
        Surface skin(vec3 p, float id, inout vec3 n) {
            float w = footprint(away) * 0.7 + 1e-6;
            vec3 f = onFace(p), m = n;
            vec2 q = profile(p);
            Surface s = body_(p, n, w);
            float l = faceAt(f), on = smoothstep(w, -w, l${relief === 'raised' ? ' - 0.08 * RISE * relief' : ''}) * step(-RISE, f.z) * step(0.0, dot(m.yz, vec2(-WAY.y, WAY.x)) + ${relief === 'raised' ? '0.9' : '1.1'});
            ${relief === 'raised' ? '// The ground is darker where a letter stands on it.\n            s.color *= mix(1.0, smoothstep(-0.25, 1.0, l / (0.8 * RISE * relief + 1e-5)) * 0.4 + 0.6, step(abs(f.z), 0.4 * RISE));' : ''}
            s = inked_(s, p, n, m, on);
            // The front edge is painted around its corners, and has its line.
            float at_ = smoothstep(w, -w, q.x - 0.55 * ROUND) * step(q.y, EDGE) * smoothstep(-w, w, EDGE - 0.35 * ROUND - q.y) * painted;
            ${front.sheet ? 'float k = line < -0.5 ? 1.0 : front(int(line + 0.5), vec2(p.x, q.y - 0.5 * EDGE)), num = smoothstep(w, -w, k) * step(q.x, 0.5 * ROUND) * painted;' : 'float num = 0.0;'}
            ${worn ? 'vec3 lineInk_ = lineInk.x < 0.0 ? mix(vec3(0.87, 0.83, 0.76), vec3(0.012, 0.010, 0.008), step(0.28, luma(paint))) : lineInk;\n            at_ *= coat;' : ''}
            s.color = mix(mix(s.color, ${worn ? 'paint * clamp(luma(s.color) * 4.0, 0.75, 1.1)' : 's.color / max(tint, vec3(0.02)) * paint'}, at_), ${worn ? 'lineInk_' : 'lineInk'}, num);
            s.metal *= 1.0 - max(num, ${worn ? 'at_' : 'at_ * step(0.02, distance(paint, tint))'});
${worn ? '            s.glow *= 1.0 - max(num, at_);\n' : ''}            s.rough = mix(s.rough, 0.34, num);
            s.glow ${worn ? '+=' : '='} s.color * lit;
            return s;
        }`,
    })
    // What the film asks for is beside the data of the part.
    return Object.defineProperties({ ...part }, { row: { value: row }, widths: { value: widths } }) as BlockPart
}

/** A line on the paint of a block that has a skin, with no ink of its own: it is light on dark paint, and dark on light paint. */
const ON_PAINT = [-1, -1, -1] as const
/** A skin of another part, and what the ink of a letter does to it. */
const WORN = `
        Surface body_(vec3 p, inout vec3 n, float w) { return worn(p, n); }
        Surface inked_(Surface s, vec3 p, vec3 n, vec3 m, float on) { s.color = mix(s.color, ink * (0.8 + 0.6 * luma(s.color)), on); s.rough = mix(s.rough, 0.5, on); s.metal *= 1.0 - on; s.glow *= 1.0 - on; return s; }`
/** The skin of each material, and what the ink of a letter does to it. The grain of each block is its own. */
const SKINS: Record<'porcelain' | 'wood' | 'metal', string> = {
    porcelain: `
        Surface body_(vec3 p, inout vec3 n, float w) {
            // A glaze is never flat: long soft waves, and here and there a pit.
            vec3 u = p / UNIT + float(nth) * 3.7;
            vec4 a = tile(u * 0.55, w / UNIT * 0.55), b = tile(u * 3.1, w / UNIT * 3.1);
            n = normalize(n + 0.012 * vec3(a.y, a.w, a.x) + 0.006 * vec3(b.w, b.y, b.x));
            float pit = smoothstep(0.42, 0.50, b.z) * smoothstep(0.1, 0.4, a.y) * fine(away, 0.05 * UNIT);
            return surface(tint * (1.0 + 0.025 * a.x + 0.02 * b.x) * (1.0 - 0.25 * pit), 0.17 + 0.05 * b.x + 0.3 * pit);
        }
        Surface inked_(Surface s, vec3 p, vec3 n, vec3 m, float on) { s.color = mix(s.color, ink * (1.0 + 0.06 * tile(p / UNIT * 2.0).x), on); s.rough = mix(s.rough, 0.22, on); return s; }`,
    wood: `
        Surface body_(vec3 p, inout vec3 n, float w) {
            // The grain goes along the block. Each block is from another place of the tree.
            vec3 u = p / UNIT + vec3(0.0, 1.7, 2.3) * float(nth);
            float k = w / UNIT, bend = tile(vec3(u.x * 0.10, u.yz * 0.30), k * 0.3).y;
            float ring = length(u.yz - vec2(0.7, -3.6)) * 2.3 + 1.3 * bend, f = fract(ring), late = smoothstep(0.15, 0.9, f) * smoothstep(1.0, 0.94, f);
            vec4 pores = tile(vec3(u.x * 0.55, u.yz * 9.0), k * 9.0), fleck = tile(vec3(u.x * 1.6, u.yz * 26.0), k * 26.0);
            float dark = smoothstep(0.16, 0.42, pores.x) * (0.4 + 0.6 * late);
            n = normalize(n + (0.035 * vec3(0.0, pores.y, pores.w) + 0.02 * vec3(0.0, fleck.w, fleck.y)) * fine(away, 0.03 * UNIT));
            vec3 c = tint * mix(1.10, 0.74, late * fine(away, 0.2 * UNIT)) * (1.0 + 0.10 * tile(u * 0.22).x + 0.10 * fleck.x) * (1.0 - 0.45 * dark);
            return surface(c, 0.46 + 0.16 * late + 0.2 * dark);
        }
        Surface inked_(Surface s, vec3 p, vec3 n, vec3 m, float on) { s.color = mix(s.color, ink * (0.75 + s.color * 0.6), on); s.rough = mix(s.rough, 0.6, on); return s; }`,
    metal: `
        Surface body_(vec3 p, inout vec3 n, float w) {
            // Brushed along the block, with a few scratches.
            vec3 u = p / UNIT + float(nth) * 5.1;
            float k = w / UNIT;
            vec4 a = tile(vec3(u.x * 0.22, u.yz * 12.0), k * 12.0), b = tile(u * 0.5, k * 0.5);
            n = normalize(n + (0.05 * vec3(0.0, a.y, a.w)) * fine(away, 0.02 * UNIT));
            return surface(tint * (0.94 + 0.12 * a.x + 0.06 * b.x), 0.26 + 0.07 * a.x + 0.08 * b.x, 1.0);
        }
        Surface inked_(Surface s, vec3 p, vec3 n, vec3 m, float on) { s.color = mix(s.color, ink, on); s.rough = mix(s.rough, 0.3, on); s.metal *= 1.0 - on; return s; }`,
}
