/** A list of numbers as cells: lights behind dark glass, tiles of enamel, or print. */
import { cellColor, definePart, linearColor, type CellColors, type PartPlace, type ShaderPart } from '../stage'
import { colorOf, glsl, known, oneOf, placesOf, within, type Moving, type Vec3 } from './options'
import { Pools } from './pools'

/** One list of numbers, or one for each panel. */
export type CellValues = Float32Array | readonly number[] | readonly (Float32Array | readonly number[])[]
export interface CellPanelPlace extends PartPlace {
    /** Which list of numbers it shows. Defaults to the number of the place. */
    list?: number
    /** How bright it is, as a factor. */
    lit?: number
    /** How much of it is there, from 0 to 1, cell by cell as one reads. A cell that is not there yet is an empty frame, which is not a zero: a zero is a dark cell. */
    filled?: number
}
/** A point, a place, or a list of them. */
export type CellPanelPlaces = Vec3 | CellPanelPlace | readonly (Vec3 | CellPanelPlace)[]
export interface CellPanelOptions {
    /** The numbers, as one reads: to the right, and then the next row. A list of lists is many panels. A function gets the time. */
    values: Moving<CellValues>
    /** How many cells are in a row. Defaults to what makes the panel a little wider than it is high. */
    cols?: number
    /** The value with the full color. Defaults to the largest number. With a function, give it. */
    max?: number
    /** Defaults to 'lights', which is for a dim room. 'tiles' stand up from a board, and 'print' is on a card. */
    kind?: 'lights' | 'tiles' | 'print'
    /** How wide the panel is, in meters. Its cells are square. Defaults to 0.6. */
    width?: number
    /** Where the panels are: the middle of the lower edge. They look to -y. Defaults to the middle, and to a row for many lists. */
    at?: CellPanelPlaces | ((time: number) => CellPanelPlaces)
    /** How much of a cell is the gap to the next one, from 0 to 0.8. Defaults to 0.22, and to 0.1 for print. */
    gap?: number
    /** How much the cells light what is near, as a factor. Defaults to 1, and to 0 for tiles and print. */
    glow?: number
    /** How bright the cells are, as a factor. Defaults to 1. */
    lit?: number
    /** Which colors: see cellColor. Defaults to 'signal'. */
    colors?: 'signal' | 'warm' | CellColors
    /** The color of the board. Defaults to dark glass, to a dark board, and to pale paper. */
    color?: string
    /** What messages and films call it. Two in one picture need two names. Defaults to 'cellPanel'. */
    name?: string
}

const KEYS: readonly (keyof CellPanelOptions)[] = ['values', 'cols', 'max', 'kind', 'width', 'at', 'gap', 'glow', 'lit', 'colors', 'color', 'name']
const PLACE_KEYS: readonly (keyof CellPanelPlace)[] = ['at', 'turn', 'lean', 'roll', 'scale', 'list', 'lit', 'filled']
const BOARDS = { lights: '#101318', tiles: '#23262d', print: '#efebe2' } as const
/** The room around the cells, in cells. */
const ROOM = 0.62
const said = (value: unknown): string => (typeof value === 'function' ? 'a function' : ArrayBuffer.isView(value) ? `${(value as Float32Array).length} numbers` : JSON.stringify(value)?.slice(0, 70) ?? String(value))

/** The numbers as lists, checked. */
function listsOf(value: unknown, where: string): readonly (Float32Array | readonly number[])[] {
    const lists = (Array.isArray(value) && value.length > 0 && typeof value[0] !== 'number' ? value : [value]) as readonly (Float32Array | readonly number[])[]
    if (lists.some((one) => !(one instanceof Float32Array) && !Array.isArray(one)) || lists.some((one) => one.length === 0)) throw new Error(`cellPanel: values is ${said(value)}${where}. Give a list of numbers, or a list of lists for many panels`)
    lists.forEach((one, k) => {
        const wrong = one.findIndex((v) => typeof v !== 'number' || !Number.isFinite(v))
        if (wrong >= 0) throw new Error(`cellPanel: number ${wrong}${lists.length > 1 ? ` of list ${k}` : ''} is ${String(one[wrong])}${where}. Give numbers`)
        if (one.length !== lists[0]!.length) throw new Error(`cellPanel: list ${k} has ${one.length} numbers, and list 0 has ${lists[0]!.length}${where}. Give lists of one length, or a panel for each length`)
    })
    return lists
}
/** A row that makes a panel of so many cells a little wider than it is high, and full. */
function colsOf(count: number): number {
    const least = Math.sqrt(count * 4 / 3) - 1e-9
    for (let n = Math.ceil(least); n <= Math.min(count, 2.5 * least); n++) if (count % n === 0) return n
    return Math.min(count, Math.ceil(least))
}

/**
 * A list of numbers as cells: warm is plus, cool is minus, and brighter is larger, as in `cellColor`. `cellPanel({ values: vector })` is a panel
 * of lights that stands and looks to -y. Far away, a cell stands for its neighbors, so that the panel is at rest. Its light falls on what is near.
 */
export function cellPanel(options: CellPanelOptions): ShaderPart {
    known('cellPanel', options, KEYS)
    const { values, color, at } = options, kind = oneOf('cellPanel', 'kind', options.kind ?? 'lights', ['lights', 'tiles', 'print']), lights = kind === 'lights', first = listsOf(typeof values === 'function' ? values(0) : values, typeof values === 'function' ? ' at 0.00 s' : '')
    const count = first[0]!.length, cols = within('cellPanel', 'cols', options.cols ?? colsOf(count), 1, 2048), rows = Math.ceil(count / cols)
    if (!Number.isInteger(cols)) throw new Error(`cellPanel: cols is ${cols}. Give a whole number`)
    if (rows > 2048) throw new Error(`cellPanel: there are ${count} numbers in rows of ${cols}, which is ${rows} rows. Give more cols: it has room for 2048 rows`)
    if (typeof values === 'function' && options.max === undefined) throw new Error('cellPanel: values is a function, so the largest number is not known. Give max, the value with the full color, such as 1')
    const most = options.max ?? first.reduce((m, one) => Array.from(one).reduce((a, v) => Math.max(a, Math.abs(v)), m), 0), max = within('cellPanel', 'max', most === 0 && options.max === undefined ? 1 : most, 1e-12, 1e12)
    const width = within('cellPanel', 'width', options.width ?? 0.6, 1e-4, 1e4), gap = within('cellPanel', 'gap', options.gap ?? (kind === 'print' ? 0.1 : 0.22), 0, 0.8), lit = within('cellPanel', 'lit', options.lit ?? 1, 0, 20), glow = within('cellPanel', 'glow', options.glow ?? (lights ? 1 : 0), 0, 50)
    if (color !== undefined) colorOf('cellPanel', 'color', color)
    const cellGlsl = cellColor.glsl(options.colors), cell = width / (cols + 2 * ROOM), high = cell * (rows + 2 * ROOM), thick = Math.min(Math.max(0.7 * cell, 0.014 * width), 0.05 * width), rise = kind === 'tiles' ? Math.min(0.2 * cell, 0.04 * width) : 0
    // ── The numbers ──
    const pools = new Pools(cols, rows, 1, first.length, (from, n, into, k) => { let s = 0; for (let i = 0; i < n; i++) s += from[i]! * Math.abs(from[i]!); into[k] = Math.sign(s) * Math.sqrt(Math.abs(s) / n) })
    if (pools.height > 4096) throw new Error(`cellPanel: ${first.length} panels of ${cols} by ${rows} cells have no room in one texture. Give them to two parts`)
    const full = [-1, 1].map((v) => linearColor(cellColor(v, { colors: options.colors ?? 'signal' })))
    const flat = new Float32Array(cols * rows * first.length), filledAt = (n: number) => Math.min(1, Math.max(0, n))
    let seen: { time: number; lists: ReturnType<typeof listsOf> } | null = null
    const listsAt = (time: number) => {
        if (typeof values !== 'function') return first
        if (seen?.time === time) return seen.lists
        const lists = listsOf(values(time), ` at ${time.toFixed(2)} s`)
        if (lists.length !== first.length || lists[0]!.length !== count) throw new Error(`cellPanel: values has ${lists.length === 1 ? '' : `${lists.length} lists of `}${lists[0]!.length} numbers at ${time.toFixed(2)} s, and ${first.length === 1 ? '' : `${first.length} lists of `}${count} at the start. Give as many at each time`)
        seen = { time, lists }
        return lists
    }
    const sheet = (time: number) => { listsAt(time).forEach((one, k) => { for (let i = 0; i < count; i++) flat[k * cols * rows + i] = Math.max(-1, Math.min(1, one[i]! / max)) }); return pools.texture(flat) }
    /** The mean light of a list, up to a cell. */
    const mean = (list: Float32Array | readonly number[], filled: number): Vec3 => {
        const n = Math.round(filled * count), sum = [0, 0, 0]
        for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, list[i]! / max)), c = full[v > 0 ? 1 : 0]!, p = 0.01 + 2.1 * Math.abs(v) ** 1.5; for (let k = 0; k < 3; k++) sum[k]! += c[k]! * p }
        return sum.map((v) => v * (1 - gap) ** 2 / (cols * rows)) as unknown as Vec3
    }
    // ── The places ──
    const row: CellPanelPlace[] = first.map((_, i) => ({ at: [(i - (first.length - 1) / 2) * 1.2 * width, 0, 0] }))
    const places = (time: number): CellPanelPlace[] => (at === undefined ? row : placesOf<CellPanelPlace>('cellPanel', typeof at === 'function' ? at(time) : at, PLACE_KEYS, time))
    const each = <T>(get: (one: CellPanelPlace, i: number, time: number) => T, always = false): Moving<readonly T[]> => (typeof at === 'function' || always ? (time) => places(time).map((one, i) => get(one, i, time)) : places(0).map((one, i) => get(one, i, 0)))
    const listIn = (one: CellPanelPlace, i: number): number => {
        const n = one.list ?? Math.min(i, first.length - 1)
        if (!Number.isInteger(n) || n < 0 || n >= first.length) throw new Error(`cellPanel: list of place ${i} is ${said(n)}, and there ${first.length === 1 ? 'is 1 list' : `are ${first.length} lists`}. Give a number from 0 to ${first.length - 1}`)
        return n
    }
    const share = (one: CellPanelPlace, i: number) => filledAt(within('cellPanel', `filled of place ${i}`, one.filled ?? 1, -0.5, 1.5)), strength = (one: CellPanelPlace, i: number) => lit * within('cellPanel', `lit of place ${i}`, one.lit ?? 1, 0, 100)
    return definePart({
        name: options.name ?? 'cellPanel', kind: 'thing', bound: [[-0.5 * width, -0.5 * thick - rise, 0], [0.5 * width, 0.5 * thick, high]],
        at: each((one): PartPlace => ({ at: one.at, ...(one.turn !== undefined ? { turn: one.turn } : {}), ...(one.lean !== undefined ? { lean: one.lean } : {}), ...(one.roll !== undefined ? { roll: one.roll } : {}), ...(one.scale !== undefined ? { scale: one.scale } : {}) })),
        each: { list: each(listIn), filled: each(share), lit: each(strength), ...(glow > 0 ? { mean: each((one, i, time) => mean(listsAt(time)[listIn(one, i)]!, share(one, i)).map((v) => v * strength(one, i) * glow), typeof values === 'function') } : {}) },
        uniforms: { board: color ?? BOARDS[kind] },
        textures: { cells: typeof values === 'function' ? sheet : sheet(0) },
        glsl: `
        const vec3 HALF = vec3(${glsl(0.5 * width)}, ${glsl(0.5 * thick)}, ${glsl(0.5 * high)});
        const float CELL = ${glsl(cell)}, RISE = ${glsl(rise)}, GAP = ${glsl(gap)};
        const vec2 COUNT = vec2(${glsl(cols)}, ${glsl(rows)});
        const float NUMBERS = ${glsl(count)};
        // The line of an empty frame.
        const vec3 FRAME = vec3(${kind === 'print' ? '0.36, 0.35, 0.32' : lights ? '0.052, 0.057, 0.068' : '0.10, 0.105, 0.12'});
        ${cellGlsl}
        ${pools.glsl('poolAt', 'cells')}
        // A place of the front in cells: to the right, and down.
        vec2 inCells(vec3 p) { return vec2(p.x + HALF.x, 2.0 * HALF.z - p.z) / CELL - ${glsl(ROOM)}; }
        // A number, and what is there: 1 is a cell, 0 is an empty frame that waits for its number, and -1 is the bare board past the last number.
        vec2 valueAt(vec2 c, int l) {
            vec2 at = c * exp2(float(l));
            float n = floor(at.y) * COUNT.x + at.x + 0.5;
            if (n > NUMBERS) return vec2(0.0, -1.0);
            if (filled < 0.9999 && n > filled * NUMBERS) return vec2(0.0, 0.0);
            return vec2(poolAt(ivec2(c), l, int(list + 0.5)).r, 1.0);
        }
        float sq_(float x) { return x * x; }
        // What is seen at a place: a color, and how much of it is a cell. Where a cell is smaller than a pixel, one stands for its neighbors, and one size goes over into the next one.
        vec4 cellsAt(vec2 u, float wide, bool light_) {
            float level = clamp(log2(max(wide * 2.4, 1e-6)), 0.0, SIZES_);
            vec4 sum = vec4(0.0);
            if (u.x < 0.0 || u.y < 0.0 || u.x >= COUNT.x || u.y >= COUNT.y) ${lights ? '' : 'return sum'};
            for (int k = 0; k < 2; k++) {
                int l = min(int(level) + k, MOST_);
                float s = exp2(float(l)), part = k == 0 ? 1.0 - fract(level) : fract(level);
                if (part <= 0.0) continue;
                vec2 c = clamp(floor(u / s), vec2(0.0), ceil(COUNT / s) - 1.0), f = u / s - c - 0.5;
                vec2 w = valueAt(c, l);
                if (w.y < -0.5) continue;
                float v = w.x, d = sdRoundBox(f, vec2(0.5 - 0.5 * GAP), 0.12), soft = max(wide / s, 0.012), in_ = smoothstep(soft, -soft, d);
                if (w.y < 0.5) {
                    float ring = in_ * smoothstep(-0.055 - soft, -0.055 + soft, d);
                    sum += part * (light_ ? vec4(vec3(0.030, 0.034, 0.042) * ring, in_) : vec4(FRAME * ring, ring));
                    continue;
                }
                // A light is a lens with a lamp behind its middle, and its glow is around it.
                float x = dot(f, f);
                if (light_) sum += part * vec4(cellLight(v) * (in_ * (0.42 + 0.95 * exp(-9.0 * x)) + 0.10 * (1.0 - in_) * exp(-7.0 * max(d, 0.0)) * sq_(max(1.0 - max(d, 0.0) / max(0.5 * GAP, 0.01), 0.0))) + vec3(0.011, 0.012, 0.015) * in_ * (0.55 + 0.45 * smoothstep(-0.16, -0.01, d)), in_);
                else sum += part * vec4(cellColor(v) * in_, in_);
            }
            return sum;
        }
        bool meet(Ray r, inout Hit h) {
            Hit b = hitBox(r, vec3(-HALF.x, -HALF.y, 0.0), vec3(HALF.x, HALF.y, 2.0 * HALF.z));
            bool found = b.found && b.t < h.t;
            if (found) { h = b; h.id = 0.0; }
${kind === 'tiles' ? `            // The tiles: a walk through the cells on the way through the layer that they are in.
            float a, e;
            if (inBox(r, vec3(-HALF.x, -HALF.y - RISE, 0.0), vec3(HALF.x, -HALF.y, 2.0 * HALF.z), a, e)) {
                vec3 o = r.origin + r.direction * a;
                vec2 u = inCells(o), d = vec2(r.direction.x, -r.direction.z) / CELL;
                float t = 0.0, far = min(e, h.t) - a;
                for (int i = 0; i < 24 && t <= far; i++) {
                    vec2 q = u + d * (t + 1e-5), c = floor(q);
                    if (all(greaterThanEqual(c, vec2(0.0))) && all(lessThan(c, COUNT)) && valueAt(c, 0).y > 0.5) {
                        vec2 low = (c + 0.5 * GAP + ${glsl(ROOM)}) * CELL, high = (c + 1.0 - 0.5 * GAP + ${glsl(ROOM)}) * CELL;
                        Hit one = hitBox(r, vec3(low.x - HALF.x, -HALF.y - RISE, 2.0 * HALF.z - high.y), vec3(high.x - HALF.x, -HALF.y, 2.0 * HALF.z - low.y));
                        if (one.found && one.t < h.t) { h = one; h.id = 1.0; return true; }
                    }
                    vec2 next = (c + step(0.0, d) - u) / mix(d, vec2(1e-9), lessThan(abs(d), vec2(1e-9)));
                    t = max(min(next.x, next.y), t + 1e-4 * CELL);
                }
            }
` : ''}            return found;
        }
        float shadowMap(vec3 p) {
            float board_ = sdBox(p - vec3(0.0, 0.0, HALF.z), HALF);
${kind === 'tiles' ? `            // The tiles that are nearest.
            vec2 u = inCells(p), side = sign(fract(u) - 0.5);
            for (int k = 0; k < 4; k++) {
                vec2 c = floor(u) + side * vec2(k & 1, k >> 1), q = (u - c - 0.5) * CELL;
                if (all(greaterThanEqual(c, vec2(0.0))) && all(lessThan(c, COUNT)) && valueAt(c, 0).y > 0.5) board_ = min(board_, sdBox(vec3(q.x, p.y + HALF.y + 0.5 * RISE, q.y), vec3((0.5 - 0.5 * GAP) * CELL, 0.5 * RISE, (0.5 - 0.5 * GAP) * CELL)));
            }
` : ''}            return board_;
        }
        Surface skin(vec3 p, float id, inout vec3 n) {
            float wide = footprint(away);
            vec3 face = n;
            // Round edges catch the light.
            vec3 q = abs(p - vec3(0.0, 0.0, HALF.z)), in_ = HALF - q, edge = smoothstep(vec3(0.16 * CELL + wide), vec3(0.0), in_) * step(id, 0.5);
            n = normalize(n + 0.55 * sign(p - vec3(0.0, 0.0, HALF.z)) * edge * (1.0 - abs(n)));
            float grain = tile(p * 60.0 / HALF.x * 0.3, wide * 18.0 / HALF.x).x;
            if (face.y > -0.5 && id < 0.5) return surface(board * (1.0 + 0.12 * grain), ${kind === 'print' ? '0.85' : '0.45'});
            float w = wide / CELL / max(abs(dot(face, toEye)), 0.2);
${lights ? `            // The lights are behind glass, so they move against its front.
            vec3 d = refract(-toEye, vec3(0.0, -1.0, 0.0), 0.66);
            vec4 c = cellsAt(inCells(p + d * (0.42 * CELL / max(d.y, 0.3))), w, true);
            return Surface(board * 0.35, 0.14, 0.0, c.rgb * lit);` : kind === 'tiles' ? `            if (id > 0.5) {
                vec2 u = inCells(p), f = fract(u) - 0.5, b = 0.5 - 0.5 * GAP - abs(f);
                float v = valueAt(floor(u), 0).x;
                if (face.y < -0.5) { vec2 e = smoothstep(vec2(0.07 + w), vec2(0.0), b) * sign(f); n = normalize(n + 0.6 * vec3(e.x, 0.0, -e.y)); }
                vec4 far_ = cellsAt(u, w, false);
                vec3 tone = mix(cellColor(v), far_.rgb / max(far_.a, 1e-3), smoothstep(0.3, 0.7, w));
                return Surface(tone * (0.96 + 0.06 * grain), 0.2, 0.0, tone * lit * (0.03 + 0.16 * v * v));
            }
            // An empty socket waits for its tile.
            vec2 u = inCells(p), c = floor(u);
            vec3 ground = board * (0.8 + 0.1 * grain);
            if (all(greaterThanEqual(c, vec2(0.0))) && all(lessThan(c, COUNT)) && abs(valueAt(c, 0).y) < 0.5) {
                float d = sdRoundBox(u - c - 0.5, vec2(0.5 - 0.5 * GAP), 0.12), soft = max(w, 0.012), in_ = smoothstep(soft, -soft, d);
                ground = mix(ground, mix(board * 0.35, FRAME, smoothstep(-0.055 - soft, -0.055 + soft, d)), in_);
            }
            return surface(ground, 0.6);` : `            vec4 c = cellsAt(inCells(p), w, false);
            return Surface((board * (1.0 - c.a) + c.rgb) * (1.0 + 0.05 * grain), 0.82, 0.0, c.rgb * max(lit - 1.0, 0.0));`}
        }
${glow > 0 ? `        // The light of the panel on what is before it, from a place between its middle and the nearest one.
        vec3 glowOn(vec3 p, vec3 n) {
            vec3 at = vec3(clamp(p.x, -HALF.x, HALF.x), -HALF.y, clamp(p.z, 0.0, 2.0 * HALF.z)), to = mix(at, vec3(0.0, -HALF.y, HALF.z), 0.45) - p;
            float d2 = dot(to, to) + 1e-8, area = 4.0 * HALF.x * HALF.z;
            to /= sqrt(d2);
            return mean * 3.0 * area * max(to.y, 0.0) * max(0.15 + 0.85 * dot(n, to), 0.0) / (3.1416 * d2 + area);
        }` : ''}`,
    })
}
