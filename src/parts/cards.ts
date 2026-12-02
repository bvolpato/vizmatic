/** Very many pictures that stand in the world and turn to the eye: an orchard, a wood, a street of trees. */
import { definePart, image, linearColor, Node, numbers, picture, type FilmDefinition, type PartLamp, type ShaderPart } from '../stage'
import { CELL, LAYERS, TREE_KINDS, TREES, treeSheet, type TreeKind } from './cards-trees'
import { farWorld, pathOf } from './far-world'
import { rnd } from './grains'
import { glsl, isVec, known, oneOf, within, type Moving, type Vec3 } from './options'

/** What a tree has on it. Each one is from 0 to 1. `hue` is the color of its leaves: 0 is the first green, 0.4 the deep one, and 1 red and gold. */
export interface TreeDress { snow: number; leaf: number; bloom: number; fruit: number; hue: number }
export interface Card {
    /** Its foot. */
    at: Vec3
    /** How high it is. Defaults to that of the part, a little more or less. */
    high?: number
    /** Which sheet it is of. Defaults to all of them in turn. */
    kind?: string
    /** The time of the year, from 0 to 1, or what it has on it. Defaults to that of the part. */
    season?: number | Partial<TreeDress>
    /** How much of it is there. Defaults to 1. */
    show?: number
    /** How much warm light is on it besides. Defaults to 0. */
    lit?: number
}
export type CardPlaces = readonly (Vec3 | Card)[]
export interface CardsOptions {
    /** The sheets by their kinds, up to 5: `cards.trees(...).from(folder)` gives them. */
    sheets: Readonly<Record<string, string | URL | Node>>
    /** Where they stand, up to 1,024: a list, or a function of the time. cards.ring, cards.row and cards.grove make one. */
    at: CardPlaces | ((time: number) => CardPlaces)
    /** How high one is that does not say it. Defaults to 4. */
    high?: number
    /** The time of the year of all of them: 0 is the middle of winter, 0.25 blossom, 0.5 summer, 0.7 fruit, and 0.85 red leaves. Defaults to 0.5. */
    season?: Moving<number>
    /** How much each one differs from the sheet: its lean, its trunk and how wide it is. Defaults to 1. */
    vary?: number
    /** How dark their shadows are, as a factor. Defaults to 1. */
    shade?: number
    /** Up to 8 lamps among them, as the `lights` of a part. They light the cards and what is near. Defaults to none. */
    lamps?: Moving<readonly PartLamp[]>
    /** How much wind moves them, as a factor. Defaults to 0. */
    wind?: number
    /** How sharp the sheets are, in texels of their longer side. Defaults to 2880, as renderPlates draws them. */
    texels?: number
    /** What messages and films call it. Two in one picture need two names. Defaults to 'cards'. */
    name?: string
}

const KEYS: readonly (keyof CardsOptions)[] = ['sheets', 'at', 'high', 'season', 'vary', 'shade', 'lamps', 'wind', 'texels', 'name'], CARD_KEYS: readonly (keyof Card)[] = ['at', 'high', 'kind', 'season', 'show', 'lit'], DRESS: readonly (keyof TreeDress)[] = ['snow', 'leaf', 'bloom', 'fruit', 'hue']
/** The most cards, the numbers of each one, how many can be near one place, and the lamps. */
const MOST = 1024, ROWS = 4, CROWD = 60, LAMPS = 8
const said = (value: unknown): string => (typeof value === 'function' ? 'a function' : JSON.stringify(value)?.slice(0, 70) ?? String(value))
/** A value over the year, from keys, each with its time. */
const ramp = (u: number, ...keys: readonly (readonly [number, number])[]): number => { const x = ((u % 1) + 1) % 1, k = Math.max(1, keys.findIndex(([t]) => x <= t)), [a, va] = keys[k - 1]!, [b, vb] = keys[k]!, t = (x - a) / (b - a); return va + (vb - va) * t * t * (3 - 2 * t) }
/** What a tree has on it at a time of the year. A fir is green all year. */
export function dressAt(season: number, kind: string): TreeDress {
    const snow = ramp(season, [0, 1], [0.10, 0.8], [0.16, 0], [0.92, 0], [0.97, 0.7], [1, 1])
    if (kind === 'fir') return { snow, leaf: 1, bloom: 0, fruit: 0, hue: 0.45 }
    const apple = kind === 'apple'
    return {
        snow, leaf: ramp(season, [0, 0], [0.20, 0], [0.34, 1], [0.80, 1], [0.91, 0], [1, 0]), bloom: apple ? ramp(season, [0, 0], [0.19, 0], [0.25, 1], [0.29, 1], [0.35, 0], [1, 0]) : 0,
        fruit: apple ? ramp(season, [0, 0], [0.45, 0], [0.66, 1], [0.76, 1], [0.84, 0], [1, 0]) : 0, hue: ramp(season, [0, 0], [0.24, 0], [0.48, 0.42], [0.66, 0.5], [0.86, 1], [1, 1]),
    }
}

/** Which cards can come over each cell of the ground, however they turn. `head` has where the list of each cell begins and how long it is, and `frame` the box. */
export function groundOf(list: readonly { x: number; y: number; z: number; h: number }[], wide: number, high: number) {
    const least = (pick: (c: (typeof list)[number]) => number) => list.reduce((m, c) => Math.min(m, pick(c)), Infinity), most = (pick: (c: (typeof list)[number]) => number) => -least((c) => -pick(c))
    const x0 = least((c) => c.x - wide * c.h), y0 = least((c) => c.y - wide * c.h), x1 = most((c) => c.x + wide * c.h), y1 = most((c) => c.y + wide * c.h), side = Math.max(wide * list.reduce((sum, c) => sum + c.h, 0) / list.length, (x1 - x0) / 96, (y1 - y0) / 96), cols = Math.max(1, Math.ceil((x1 - x0) / side)), rows = Math.max(1, Math.ceil((y1 - y0) / side)), cells: number[][] = Array.from({ length: cols * rows }, () => [])
    list.forEach((c, i) => {
        const r = wide * c.h, from = (v: number) => Math.max(0, Math.floor(v / side)), off = (v: number, k: number) => Math.max(Math.abs(v - (k + 0.5) * side) - side / 2, 0)
        for (let y = from(c.y - r - y0); y < rows && y * side <= c.y + r - y0; y++) for (let x = from(c.x - r - x0); x < cols && x * side <= c.x + r - x0; x++) if (off(c.x - x0, x) ** 2 + off(c.y - y0, y) ** 2 <= r * r) cells[y * cols + x]!.push(i)
    })
    return { cells, frame: [x0, y0, least((c) => c.z), side, cols, rows, most((c) => c.z + high * c.h), 0] }
}

/**
 * Very many pictures that stand in the world: `cards({ ...cards.trees({ kinds: ['apple'] }).from(new URL('./plates/', import.meta.url)), at: cards.ring({ n: 366, radius: 24 }), season: (t) => t / 10 })`.
 * Each one turns to the eye, in the light of the world. Their sheets have numbers and no light, so one sheet is for each hour and each season.
 */
export function cards(options: CardsOptions): ShaderPart {
    known('cards', options, KEYS)
    const { sheets, at, season = 0.5, lamps } = options, kinds = sheets && typeof sheets === 'object' ? Object.keys(sheets) : []
    if (kinds.length === 0 || kinds.length > 5) throw new Error(`cards: sheets is ${said(sheets)}. Give one to five sheets by their kinds, such as cards.trees({ kinds: ['apple'] }).from(folder)`)
    const num = (key: 'high' | 'vary' | 'shade' | 'wind' | 'texels', or: number, low: number, most: number): number => within('cards', key, options[key] ?? or, low, most)
    const high = num('high', 4, 1e-4, 1e5), vary = num('vary', 1, 0, 2), shade = num('shade', 1, 0, 4), wind = num('wind', 0, 0, 10), texels = num('texels', 2880, 64, 8192), wide = 0.4 + 0.11 * vary
    if (typeof at !== 'function' && !Array.isArray(at)) throw new Error(`cards: at is ${said(at)}. Give a list of places, or cards.ring({ n: 366, radius: 24 })`)
    const size = [LAYERS * CELL[0], TREES * CELL[1]] as const
    const sheetOf = (src: string | URL | Node) => { const path = src instanceof URL ? pathOf(src) : src, frame = new Node(); frame.add(typeof path === 'string' ? image(path, { width: size[0], height: size[1] }) : path); frame.layoutBox = [-size[0] / 2, -size[1] / 2, size[0] / 2, size[1] / 2]; return picture(frame, { texels }) }
    const lampsAt = (time: number): readonly PartLamp[] => {
        const list = typeof lamps === 'function' ? lamps(time) : lamps ?? []
        if (!Array.isArray(list) || list.length > LAMPS) throw new Error(`cards: lamps is ${Array.isArray(list) ? `${list.length} lamps` : said(list)}. Give up to ${LAMPS}: [{ at: [0, 0, 3], color: '#ffb060', reach: 8 }]`)
        list.forEach((lamp, i) => { if (!lamp || !isVec(lamp.at) || !(lamp.reach > 0) || !(typeof lamp.color === 'string' || isVec(lamp.color))) throw new Error(`cards: lamp ${i} is ${said(lamp)}. Give { at: [0, 0, 3], color: '#ffb060', reach: 8 }`) })
        return list
    }
    const moved = [at, season, lamps].some((one) => typeof one === 'function')
    let last: { time: number; place: ReturnType<typeof numbers>; grid: ReturnType<typeof numbers> } | null = null
    const now = (time: number) => {
        if (last && (!moved || last.time === time)) return last
        const given = typeof at === 'function' ? at(time) : at, when = moved ? ` at ${time.toFixed(2)} s` : '', year = within('cards', `season${typeof season === 'function' ? when : ''}`, typeof season === 'function' ? season(time) : season, -1e6, 1e6)
        if (!Array.isArray(given) || given.length === 0 || given.length > MOST) throw new Error(`cards: at has ${Array.isArray(given) ? given.length : said(given)} places${when}. Give one to ${MOST}`)
        // After the cards, the table has the box of the cells and the lamps.
        const table = new Float32Array((MOST + 1 + LAMPS) * ROWS * 4)
        const list = given.map((one: Vec3 | Card, i) => {
            const card: Card = isVec(one) ? { at: one } : one, who = `of card ${i}`, own = (k: number, by: number) => vary * by * (rnd(3, i, k) - 0.5)
            if (!card || typeof card !== 'object' || !isVec(card.at)) throw new Error(`cards: card ${i} is ${said(one)}${when}. Give a place [x, y, z], or { at: [x, y, z], season: 0.3 }`)
            for (const key of Object.keys(card)) if (!CARD_KEYS.includes(key as keyof Card)) throw new Error(`cards: card ${i} has no ${key}. A card has ${CARD_KEYS.join(', ')}`)
            const kind = card.kind ?? kinds[i % kinds.length]!, k = kinds.indexOf(kind), of = (key: 'high' | 'show' | 'lit', or: number, low: number, most: number) => within('cards', `${key} ${who}`, card[key] ?? or, low, most)
            if (k < 0) throw new Error(`cards: kind ${who} is ${said(card.kind)}. The sheets are ${kinds.join(', ')}`)
            const s = card.season ?? year
            if (typeof s === 'object') for (const key of Object.keys(s ?? {})) if (!DRESS.includes(key as keyof TreeDress)) throw new Error(`cards: season ${who} has no ${key}. It has ${DRESS.join(', ')}`)
            const dress = typeof s === 'object' ? { ...dressAt(year, kind), ...s } : dressAt(within('cards', `season ${who}`, s, -1e6, 1e6), kind), [snow, leaf, bloom, fruit, hue] = DRESS.map((key) => within('cards', `${key} ${who}`, dress[key], 0, 1)) as [number, number, number, number, number], h = of('high', high * (1 + own(1, 0.26)), 1e-4, 1e5)
            // With which tree of the sheet it is, and which way round: 2 more than the hue is the other way. How it differs: its lean, the height of its first bough, how wide it is, and how thick its trunk is.
            table.set([...card.at, h, k + (Math.floor(rnd(3, i, 2) * TREES) + 0.5) / TREES, hue + (rnd(3, i, 3) < 0.5 ? 0 : 2), of('show', 1, 0, 1), of('lit', 0, 0, 20), snow, leaf, bloom, fruit, own(4, 0.13), 1 + own(5, 0.6), 1 + own(6, 0.22), 1 + own(7, 0.5)], i * ROWS * 4)
            return { x: card.at[0], y: card.at[1], z: card.at[2], h }
        })
        const { cells, frame } = groundOf(list, wide, 1 + 0.07 * vary), crowd = cells.findIndex((cell) => cell.length > CROWD), side = frame[3]!, cols = frame[4]!
        if (crowd >= 0) throw new Error(`cards: ${cells[crowd]!.length} of them are near [${[frame[0]! + (crowd % cols + 0.5) * side, frame[1]! + (Math.floor(crowd / cols) + 0.5) * side].map((v) => v.toFixed(1)).join(', ')}]${when}, and ${CROWD} have room. Give places that are farther from each other, or a smaller high`)
        table.set(frame, MOST * ROWS * 4)
        lampsAt(time).forEach((lamp, i) => table.set([...lamp.at, lamp.reach, ...(typeof lamp.color === 'string' ? linearColor(lamp.color).slice(0, 3) : lamp.color), 1], (MOST + 1 + i) * ROWS * 4))
        // First where the list of each cell begins and how long it is, and then all lists.
        const total = cells.reduce((sum, cell) => sum + cell.length, cells.length), texture = new Float32Array(1024 * Math.ceil(total / 1024) * 2)
        let from = cells.length
        cells.forEach((cell, k) => { texture.set([from, cell.length], k * 2); cell.forEach((i, j) => { texture[(from + j) * 2] = i }); from += cell.length })
        return last = { time, place: numbers(table, { size: [ROWS, MOST + 1 + LAMPS], channels: 4, smooth: false }), grid: numbers(texture, { size: [1024, Math.ceil(total / 1024)], channels: 2, smooth: false }) }
    }
    return definePart({
        name: options.name ?? 'cards', kind: 'air', uniforms: { shade, ...(wind > 0 ? { wind } : {}) },
        ...(lamps === undefined ? {} : { lights: typeof lamps === 'function' ? lampsAt : lampsAt(0) }),
        textures: { place: moved ? (time: number) => now(time).place : now(0).place, grid: moved ? (time: number) => now(time).grid : now(0).grid, ...Object.fromEntries(kinds.map((kind, k) => [`sheet${k}`, sheetOf(sheets[kind]!)])) },
        glsl: body(kinds, wind > 0, lamps !== undefined, wide),
    })
}

/** The GLSL. A kind that is a fir, a birch or an apple has colors of its own. */
const body = (kinds: readonly string[], windy: boolean, lamps: boolean, wide: number): string => {
    const is = (kind: TreeKind, yes: string, no: string): string => (kinds.includes(kind) ? `(kind == ${kinds.indexOf(kind)} ? ${yes} : ${no})` : no)
    return `
        vec4 of_(int i, int k) { return texelFetch(place, ivec2(k, i), 0); }
        vec2 cell_(int n) { return texelFetch(grid, ivec2(n % 1024, n / 1024), 0).rg; }
        // A place of a layer of the sheet: its side, its light from the sky, its random number, and how much of it is there. q is from the foot, where the tree is 1 high.
        vec4 layer_(int kind, float tree_, float col, vec2 q, float w) {
            vec2 u = vec2((col + 0.5 + q.x / 0.8) / ${LAYERS}.0, (tree_ + 0.97 - q.y) / ${TREES}.0), d = min(w, 0.03) / vec2(${0.8 * LAYERS}, ${TREES}.0);
            vec4 c = vec4(0.0);
            ${kinds.map((_, k) => `${k > 0 ? 'else ' : ''}if (kind == ${k}) c = textureGrad(sheet${k}, u, vec2(d.x, 0.0), vec2(0.0, d.y));`).join('\n            ')}
            return c.a > 0.004 ? vec4(c.rgb / c.a, min(c.a, 1.0)) : vec4(0.0);
        }
        // Where a place of a card is on the sheet. Each card leans, and has its first bough at its own height.
        vec2 onSheet(int i, vec2 q) {
            vec4 V = of_(i, 3);
            q.x -= V.x * q.y;
${windy ? '            q.x -= 0.010 * wind * q.y * q.y * (sin(1.9 * time + float(i)) + 0.5 * sin(5.3 * time + 9.0 * q.y + float(i)));\n' : ''}            float bough = 0.22 * V.y;
            q.y = q.y < bough ? q.y / V.y : q.y - bough + 0.22;
            q.x /= V.z * mix(V.w, 1.0, smoothstep(0.12, 0.42, q.y));
            return vec2(of_(i, 1).y > 1.5 ? -q.x : q.x, q.y);
        }
        bool isOn(vec2 q) { return abs(q.x) < 0.392 && q.y > -0.025 && q.y < 0.962; }
        vec3 leafColor(float hue, float id) {
            vec3 c = mix(vec3(0.21, 0.33, 0.050), vec3(0.074, 0.158, 0.026), smoothstep(0.0, 0.40, hue));
            c = mix(c, vec3(0.135, 0.160, 0.032), smoothstep(0.50, 0.68, hue)) * (0.70 + 0.6 * id);
            // The ones that turn first are gold, and the last ones are red.
            return mix(c, mix(mix(vec3(0.62, 0.36, 0.04), vec3(0.54, 0.17, 0.025), smoothstep(0.20, 0.60, id)), vec3(0.36, 0.05, 0.02), smoothstep(0.65, 1.0, id)), clamp((hue - 0.62) / 0.38 * 1.7 - 0.7 * id, 0.0, 1.0));
        }
        void put(inout vec4 sum, vec3 c, float a) { sum.rgb += (1.0 - sum.a) * a * c; sum.a += (1.0 - sum.a) * a; }
        // How much of a thing is there: of all leaves, as many as the season says.
        float there(vec4 c, float much, float soft) { return c.a * clamp((much * (1.0 + soft) - c.b) / soft, 0.0, 1.0); }
        // Far away, a texel has many leaves, and how many of them are there is how much it covers.
        float softOf(float w) { return mix(0.06, 0.9, clamp(log2(w * ${CELL[1]}.0 + 1e-4) * 0.30, 0.0, 1.0)); }
        // A card in the light of the world. q is the place on the sheet, x the way of its side, back the way from it to the eye, and d that of the ray.
        vec4 dress(int i, vec2 q, float w, vec3 x, vec3 back, vec3 p, vec3 d) {
            vec4 A = of_(i, 1), S = of_(i, 2), sum = vec4(0.0), c, L2 = vec4(0.0), L3 = L2, L4 = L2;
            float hue = A.y > 1.5 ? A.y - 2.0 : A.y, tree_ = floor(fract(A.x) * ${TREES}.0), own = fract(float(i) * 0.6180 + 0.1), soft = softOf(w);
            int kind = int(A.x);
            if (A.y > 1.5) x = -x;
            vec3 way = worldSunWay(p), sun_ = worldSunColor(p), up_ = worldFill(p, UP), down_ = worldFill(p, -UP), own_ = vec3(1.0, 0.72, 0.40) * A.w, near_ = vec3(0.0), nearWay = vec3(0.0);
            float sx = dot(way, x), sf = dot(way, back), ahead = pow(max(dot(d, way), 0.0), 4.0);
            if (S.y > 0.003) { L2 = layer_(kind, tree_, 2.0, q, w); L3 = layer_(kind, tree_, 3.0, q, w); }
            L4 = layer_(kind, tree_, 4.0, q, w);
            float a2 = there(L2, S.y, soft), a3 = there(L3, S.y, soft), a4 = there(L4, S.y, soft), inside = min(1.0, 0.5 * (a2 + a3 + a4));
${lamps ? `            // All lamps as one, from where most of their light is.
            for (int k = 0; k < ${LAMPS}; k++) {
                vec4 L = of_(${MOST + 1} + k, 0), C = of_(${MOST + 1} + k, 1);
                if (C.a < 0.5) break;
                vec3 e = L.xyz - p;
                float far_ = length(e);
                if (far_ >= L.w) continue;
                vec3 l = C.rgb * reachOf(max(far_, 0.12 * L.w), L.w);
                near_ += l;
                nearWay += luma(l) * e / max(far_, 1e-3);
            }
            nearWay /= max(luma(near_), 1e-5);
` : ''}            float nx = dot(nearWay, x), nf = dot(nearWay, back);
            // How much of a light comes to a side of it: from the side, from the front, and from above.
            #define SIDES(a, b, z) max(0.0, (c.r * 2.0 - 1.0) * a + 0.75 * (1.0 - abs(c.r * 2.0 - 1.0)) * b + (c.g - 0.35) * 1.1 * z + 0.10)
            #define SUNNY SIDES(sx, sf, way.z)
            #define FROMLAMP(much) (own_ * (much) + near_ * (0.10 + 0.9 * SIDES(nx, nf, nearWay.z) + 0.45 * max(-nf, 0.0)))
            #define ROOM mix(down_, up_, 0.35 + 0.65 * c.g)
            bool fir_ = ${is('fir', 'true', 'false')};
            // Grass around the foot. Snow covers it.
            if (q.y < 0.06 && L4.a > 0.0) { c = L4; put(sum, mix(vec3(0.085, 0.130, 0.030), vec3(0.21, 0.165, 0.075), smoothstep(0.62, 0.95, hue) * 0.8 + 0.2 * c.b) * (0.7 + 0.6 * c.b) * (sun_ * (0.5 * SUNNY + 0.35 * max(-sf, 0.0) * c.g) + ROOM * c.g + FROMLAMP(c.g)), c.a * clamp(1.3 - 1.6 * S.x, 0.0, 1.0)); a4 = 0.0; }
            // Snow lies on the needles of a fir, and on the wood of the others.
            #define SNOW { c = layer_(kind, tree_, 1.0, q, w); if (c.a > 0.0) put(sum, vec3(0.80, 0.86, 0.95) * (sun_ * (0.75 * SUNNY + 0.06) + ROOM * (0.25 + 0.80 * c.g) + FROMLAMP(0.3 + c.g)), there(c, S.x, soft)); }
            if (S.x > 0.01 && fir_) SNOW
            if (S.z > 0.01) { c = layer_(kind, tree_, 5.0, q, w); if (c.a > 0.0) put(sum, (c.r > 0.94 ? vec3(0.80, 0.58, 0.10) : mix(vec3(0.90, 0.80, 0.80), vec3(0.84, 0.42, 0.50), smoothstep(0.3, 1.0, c.b) * 0.8)) * (sun_ * (0.04 + 0.50 * SUNNY * (0.3 + 0.7 * c.g) + (0.10 + 0.5 * ahead) * max(-sf, 0.0) * c.g) + ROOM * (0.08 + 0.85 * c.g) + FROMLAMP(0.3 + c.g)), there(c, S.z, soft)); }
            for (int k = 0; k < 3 && sum.a < 0.985; k++) {
                // Leaves in front, in the middle and behind. Before the sun, light comes through where there is little behind them.
                c = k == 0 ? L4 : k == 1 ? L3 : L2;
                float a = k == 0 ? a4 : k == 1 ? a3 : a2, rest = k == 0 ? a3 + a2 : k == 1 ? a2 : 0.0;
                if (k == 2 && sum.a < 0.985) {
                    if (S.x > 0.01 && !fir_) SNOW
                    vec4 b = layer_(kind, tree_, 0.0, q, w);
                    if (b.a > 0.0) { c = b; put(sum, ${is('birch', 'mix(vec3(0.060, 0.050, 0.042), vec3(0.60, 0.58, 0.53), smoothstep(0.25, 0.6, c.g))', 'vec3(0.118, 0.094, 0.076)')} * (0.60 + 0.75 * c.g) * (sun_ * 0.95 * SUNNY * mix(1.0, 0.45, inside) + ROOM * (0.25 + 0.75 * c.g) * mix(1.0, 0.40, inside) + FROMLAMP(1.0)), b.a); c = L2; }
                }
                if (a > 0.002) {
                    vec3 leaf = ${is('fir', 'mix(vec3(0.024, 0.046, 0.024), vec3(0.055, 0.086, 0.036), c.b) * (0.8 + 0.4 * own)', 'leafColor(hue, c.b) * (0.88 + 0.24 * own)')}, l = sun_ * (0.85 * SUNNY * (0.25 + 0.75 * c.g) * (k == 2 ? 0.5 : 1.0)) + ROOM * (0.06 + 0.96 * c.g) * (k == 2 ? 0.75 : 1.0) + FROMLAMP(0.2 + 1.4 * c.g);
                    put(sum, leaf * l + leaf * vec3(1.55, 1.12, 0.30) * sun_ * max(-sf, 0.0) * (0.22 + 1.5 * ahead) * exp(-2.4 * rest) * (0.12 + 0.88 * c.g) * ${is('fir', '0.35', '1.0')}, a);
                }
                // Some fruit is behind leaves.
                if (k < 2 && S.w > 0.01 && sum.a < 0.985) { c = layer_(kind, tree_, 6.0, q, w); if (c.a > 0.0 && (c.b < 0.45) == (k == 0)) put(sum, mix(mix(vec3(0.46, 0.026, 0.018), vec3(0.44, 0.15, 0.03), smoothstep(0.2, 0.9, c.b)), vec3(0.50, 0.33, 0.06), smoothstep(0.50, 1.0, c.r + 0.3 * c.b) * (0.5 + 0.5 * c.b)) * (sun_ * SUNNY + ROOM * (0.15 + 0.85 * c.g) + FROMLAMP(c.g)) + (sun_ * 0.30 + up_ * 0.10) * smoothstep(0.80, 0.95, c.g) * smoothstep(0.35, 0.10, abs(c.r - 0.5 - 0.25 * sx)), there(c, S.w, soft)); }
            }
            return sum * A.z;
        }
        // The way of a card to the eye, on the ground.
        vec2 facing(vec4 P, vec2 e) { vec2 to = e - P.xy; return dot(to, to) > 1e-6 ? normalize(to) : vec2(0.0, -1.0); }
        // All cards on a ray, from near to far. The ray walks over the cells of the ground, and in each one it looks at the cards that can be there.
        vec4 through(Ray r, float t) {
            vec4 F = of_(${MOST}, 0), G = of_(${MOST}, 1), sum = vec4(0.0);
            float s0 = 0.0, s1 = t;
            if (!inBox(r, F.xyz - vec3(0.0, 0.0, 0.03 * F.w / ${glsl(wide)}), vec3(F.xy + F.w * G.xy, G.z), s0, s1)) return vec4(0.0, 0.0, 0.0, 1.0);
            s0 = max(s0, 0.0);
            s1 = min(s1, t);
            vec2 o = (r.origin.xy - F.xy) / F.w, d = r.direction.xy / F.w, inv = 1.0 / mix(d, vec2(1e-7), step(abs(d), vec2(1e-7))), step_ = sign(inv), c = clamp(floor(o + d * (s0 + 1e-5)), vec2(0.0), G.xy - 1.0), next = (c + max(step_, 0.0) - o) * inv, more = abs(inv);
            float here_ = s0;
            for (int n = 0; n < 220 && here_ < s1 && sum.a < 0.985; n++) {
                float end = min(min(next.x, next.y), s1), from = here_ - 1e-4;
                vec2 list = cell_(int(c.y * G.x + c.x + 0.5));
                // The near ones first. Each one is drawn in the cell where the ray meets it.
                for (int k = 0; k < 12 && sum.a < 0.985; k++) {
                    float best = end;
                    vec2 q, on;
                    int who = -1;
                    for (int j = 0; j < int(list.y + 0.5); j++) {
                        int i = int(cell_(int(list.x + 0.5) + j).x + 0.5);
                        vec4 P = of_(i, 0);
                        vec2 to = facing(P, eye.xy);
                        float s = dot(P.xy - r.origin.xy, to) / dot(r.direction.xy, to);
                        if (!(s > from && s < best)) continue;
                        vec3 p = r.origin + r.direction * s;
                        q = vec2(dot(p.xy - P.xy, vec2(-to.y, to.x)), p.z - P.z) / P.w;
                        if (abs(q.x) > ${glsl(wide)}) continue;
                        q = onSheet(i, q);
                        if (!isOn(q)) continue;
                        best = s;
                        on = q;
                        who = i;
                    }
                    if (who < 0) break;
                    vec4 P = of_(who, 0);
                    vec2 to = facing(P, eye.xy);
                    vec3 p = r.origin + r.direction * best;
                    // One that comes to the lens is not seen.
                    vec4 one = dress(who, on, footprint(best) / P.w, vec3(-to.y, to.x, 0.0), vec3(to, 0.0), p, r.direction) * smoothstep(0.03, 0.12, best / P.w), air_ = worldAir(r, best);
                    sum += (1.0 - sum.a) * vec4(one.rgb * air_.a + air_.rgb * one.a, one.a);
                    from = best;
                }
                here_ = end;
                if (next.x < next.y) { c.x += step_.x; next.x += more.x; } else { c.y += step_.y; next.y += more.y; }
                if (c.x < 0.0 || c.y < 0.0 || c.x >= G.x || c.y >= G.y) break;
            }
            return vec4(sum.rgb, 1.0 - sum.a);
        }
        // Their shadows on what is near, from their pictures, and the dark at their feet.
        vec3 glowOn(vec3 p, vec3 n) {
            if (shade <= 0.0) return vec3(0.0);
            vec4 F = of_(${MOST}, 0), G = of_(${MOST}, 1);
            vec3 way = worldSunWay(p), day = worldSun(p) * max(dot(n, way), 0.0);
            bool sunny = luma(day) > 0.003;
            float flat_ = length(way.xy), left = 1.0, foot = 1.0, s = 0.0;
            vec2 go = flat_ > 0.03 ? way.xy / flat_ : vec2(1.0, 0.0), side = vec2(-go.y, go.x);
            float rise = way.z / max(flat_, 0.03), long_ = sunny ? min((G.z - p.z) / max(rise, 0.04), 50.0 * F.w) : 0.0;
            // On its way to the sun, light goes over the cells of the ground.
            for (int k = 0; k < 52 && s <= long_ + F.w && left > 0.05; k++, s += F.w) {
                vec2 c = floor((p.xy + go * s - F.xy) / F.w);
                if (c.x < 0.0 || c.y < 0.0 || c.x >= G.x || c.y >= G.y) continue;
                vec2 list = cell_(int(c.y * G.x + c.x + 0.5));
                for (int j = 0; j < int(list.y + 0.5); j++) {
                    int i = int(cell_(int(list.x + 0.5) + j).x + 0.5);
                    vec4 P = of_(i, 0), A = of_(i, 1), S = of_(i, 2);
                    vec2 e = P.xy - p.xy;
                    float near_ = dot(e, e) / (P.w * P.w), al = dot(e, go);
                    if (k == 0 && abs(p.z - P.z) < 0.3 * P.w) foot *= 1.0 - (0.30 * exp(-14.0 * near_) + 0.45 * exp(-500.0 * near_)) * A.z;
                    // It counts at one step, the nearest one to it.
                    if (!sunny || abs(al - s) > 0.5 * F.w || abs(dot(e, side)) > ${glsl(wide)} * P.w) continue;
                    vec2 q = onSheet(i, vec2(-dot(e, side), p.z + rise * al - P.z) / P.w);
                    if (!isOn(q)) continue;
                    // The sun is as wide as it is, so a shadow is softer where it is longer.
                    float w = 0.006 + 0.011 * abs(al) / P.w, soft = softOf(w), tree_ = floor(fract(A.x) * ${TREES}.0), lit_ = 1.0 - layer_(int(A.x), tree_, 0.0, q, w).a;
                    if (S.y > 0.003) for (float m = 2.0; m < 4.5; m += 1.0) lit_ *= 1.0 - there(layer_(int(A.x), tree_, m, q, w), q.y < 0.06 ? 0.0 : S.y, soft);
                    if (S.z > 0.01) lit_ *= 1.0 - there(layer_(int(A.x), tree_, 5.0, q, w), S.z, soft);
                    left *= mix(1.0, lit_, A.z);
                }
            }
            // Where a thing hides the sun, there is nothing left to take.
            if (left < 0.999) left = mix(1.0, left, open(p + n * 0.002, way));
            return -day * min(0.96 * shade * (1.0 - left), 1.0) - worldFill(p, n) * min(0.6 * shade * (1.0 - foot), 0.9);
        }`
}

/** A ring of places around the middle: `cards.ring({ n: 366, radius: 24 })`. It begins in front and goes to the right. `open` is how much of it is left out there, as an angle. */
cards.ring = (options: { n: number; radius: number; middle?: Vec3; open?: number; jitter?: number }): Vec3[] => { known('cards.ring', options, ['n', 'radius', 'middle', 'open', 'jitter']); const { n, radius, middle = [0, 0, 0], open = 0, jitter = 0 } = options; return Array.from({ length: n }, (_, i) => { const a = open / 2 + (2 * Math.PI - open) * (i + 0.5) / n, r = radius * (1 + jitter * (rnd(5, i, 1) - 0.5)); return [middle[0] + r * Math.sin(a), middle[1] - r * Math.cos(a), middle[2]] }) }
/** Places in rows: `cards.row({ n: [12, 4], gap: [3, 5] })` is 12 to the right in 4 rows, from at on away. */
cards.row = (options: { n: number | readonly [number, number]; gap?: number | readonly [number, number]; at?: Vec3; jitter?: number }): Vec3[] => { known('cards.row', options, ['n', 'gap', 'at', 'jitter']); const { n, gap = 3, at = [0, 0, 0], jitter = 0.1 } = options, [cols, rows] = typeof n === 'number' ? [n, 1] : n, [gx, gy] = typeof gap === 'number' ? [gap, gap] : gap; return Array.from({ length: cols * rows }, (_, i) => { const c = i % cols, r = Math.floor(i / cols); return [at[0] + (c - (cols - 1) / 2 + jitter * (rnd(7, i, 1) - 0.5)) * gx, at[1] + (r + jitter * (rnd(7, i, 2) - 0.5)) * gy, at[2]] }) }
/** Places all over a round, each as far from the others as there is room: `cards.grove({ n: 120, radius: 20 })`. `clear` is how much of its middle is left out. */
cards.grove = (options: { n: number; radius: number; middle?: Vec3; clear?: number; seed?: number }): Vec3[] => {
    known('cards.grove', options, ['n', 'radius', 'middle', 'clear', 'seed'])
    const { n, radius, middle = [0, 0, 0], clear = 0, seed = 1 } = options, list: [number, number][] = []
    for (let i = 0; i < n; i++) {
        // The one of a few that is the farthest from all others.
        const tries = Array.from({ length: 12 }, (_, k): [number, number] => { const a = 2 * Math.PI * rnd(seed, 12 * i + k, 1), r = Math.sqrt(clear * clear + (radius * radius - clear * clear) * rnd(seed, 12 * i + k, 2)); return [r * Math.cos(a), r * Math.sin(a)] }), room = tries.map(([x, y]) => list.reduce((m, [a, b]) => Math.min(m, (a - x) ** 2 + (b - y) ** 2), Infinity))
        list.push(tries[room.indexOf(Math.max(...room))]!)
    }
    return list.map(([x, y]) => [middle[0] + x, middle[1] + y, middle[2]])
}
/** Sheets of trees: `renderPlates` draws `plates` one time, and `cards({ ...trees.from(folder), at })` has them. */
cards.trees = (options: { kinds?: readonly TreeKind[]; seed?: number } = {}) => {
    known('cards.trees', options, ['kinds', 'seed'])
    const { kinds = ['apple'], seed = 1 } = options
    if (!Array.isArray(kinds) || kinds.length === 0) throw new Error(`cards.trees: kinds is ${said(kinds)}. Give one or more of ${TREE_KINDS.join(', ')}`)
    for (const kind of kinds) oneOf('cards.trees', 'kinds', kind, TREE_KINDS)
    within('cards.trees', 'seed', seed, -1000, 1000)
    return {
        plates: Object.fromEntries(kinds.map((kind) => [`trees-${kind}`, treeSheet(kind, seed, farWorld.plate)])) as Readonly<Record<string, FilmDefinition>>,
        from: (folder: string | URL): Pick<CardsOptions, 'sheets'> => ({ sheets: Object.fromEntries(kinds.map((kind) => [kind, typeof folder === 'string' ? `${folder.replace(/\/$/, '')}/trees-${kind}.png` : new URL(`trees-${kind}.png`, folder.href.replace(/\/?$/, '/'))])) }),
    }
}
