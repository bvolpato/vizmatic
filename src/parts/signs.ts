/** Place labeled tags, plates, tickets, balls and posts in a shader. */
import { definePart, linearColor, numbers, type LettersOptions, type PartPlace, type ShaderPart } from '../stage'
import { turnOf, type Quat } from './glass'
import { colorOf, glsl, known, oneOf, placesOf, within, type Moving, type Vec3 } from './options'
import { sheetOf } from './words'

export type SignForm = 'box' | 'sheet' | 'ball' | 'post'
export type SignMaterial = 'paper' | 'enamel' | 'wood' | 'slate' | 'metal' | 'plain'
export interface Sign extends PartPlace {
    /** Width, depth and height. For a ball or post, the width sets the diameter. */
    size?: Vec3
    /** Overrides the form of the part. */
    form?: SignForm
    /** Distance from the center of a sheet to its edges along the y axis. */
    bend?: number
    /** The front faces the negative y axis. List the label in words. */
    word?: string
    /** List this smaller second line in words too. */
    line?: string
    /** Capital height of the main label. By default, the label fits the available space. */
    cap?: number
    material?: SignMaterial
    color?: string
    /** Text color. */
    ink?: string
    /** Emitted light intensity. Defaults to 0. */
    lit?: number
    /** Visibility from 0 to 1. Defaults to 1. */
    show?: number
    /** Select a symbol and set marked from 0 to 1 to draw it. */
    mark?: 'check' | 'cross'
    marked?: number
}
export type SignPlaces = Vec3 | Sign | readonly (Vec3 | Sign)[]
export interface SignsOptions {
    /** Every label and second line used by this part. */
    words?: readonly string[]
    /** Centers of up to 256 signs. Keep indices stable for motion blur. */
    at?: SignPlaces | ((time: number) => SignPlaces)
    size?: Vec3
    /** Defaults to a box. Sheets have no thickness. */
    form?: SignForm
    /** Defaults to paper. */
    material?: SignMaterial
    color?: string
    ink?: string
    /** Match letter heights across signs of the same size, form and line count, including hidden signs. A mark can reduce the available width. Defaults to true. */
    same?: boolean
    /** Defaults to the film font. */
    font?: LettersOptions['font']
    /** Font weight. Defaults to 700. */
    weight?: LettersOptions['weight']
    /** Use distinct names for multiple signs parts in one shader. Defaults to signs. */
    name?: string
}

const KEYS: readonly (keyof SignsOptions)[] = ['words', 'at', 'size', 'form', 'material', 'color', 'ink', 'same', 'font', 'weight', 'name'], SIGN_KEYS: readonly (keyof Sign)[] = ['at', 'turn', 'lean', 'roll', 'scale', 'size', 'form', 'bend', 'word', 'line', 'cap', 'material', 'color', 'ink', 'lit', 'show', 'mark', 'marked']
const FORMS: readonly SignForm[] = ['box', 'sheet', 'ball', 'post'], MATERIALS: readonly SignMaterial[] = ['paper', 'enamel', 'wood', 'slate', 'metal', 'plain'], COLORS = { paper: '#f1ece0', enamel: '#f4f1e8', wood: '#deb67c', slate: '#21262b', metal: '#dfc681', plain: '#e8e4dc' } as const, INKS = { paper: '#101217', enamel: '#0f1d45', wood: '#1c1008', slate: '#ece8de', metal: '#120e08', plain: '#101217' } as const
/** The most signs, the texels of one, and how far before and after a picture a shutter can be open. */
const MOST = 256, ROWS = 11, OPEN = 1 / 60
const said = (value: unknown): string => (typeof value === 'function' ? 'a function' : JSON.stringify(value)?.slice(0, 70) ?? String(value))

/** A box around some of them, and what is in it: the next two boxes, or one sign. `skip` is where a ray goes on that does not meet it. */
export function treeOf(boxes: readonly { low: readonly number[]; high: readonly number[] }[]): Float32Array {
    const out: number[] = []
    const add = (list: readonly number[]): void => {
        const at = out.length, low = [0, 1, 2].map((k) => Math.min(...list.map((i) => boxes[i]!.low[k]!))), high = [0, 1, 2].map((k) => Math.max(...list.map((i) => boxes[i]!.high[k]!)))
        out.push(...low, 0, ...high, list.length === 1 ? list[0]! : -1)
        if (list.length > 1) {
            const mid = (i: number, k: number) => boxes[i]!.low[k]! + boxes[i]!.high[k]!, wide = [0, 1, 2].map((k) => Math.max(...list.map((i) => mid(i, k))) - Math.min(...list.map((i) => mid(i, k)))), k = wide.indexOf(Math.max(...wide)), order = [...list].sort((a, b) => mid(a, k) - mid(b, k)), half = order.length >> 1
            add(order.slice(0, half))
            add(order.slice(half))
        }
        out[at + 3] = out.length / 8
    }
    if (boxes.length > 0) add(boxes.map((_, i) => i))
    return Float32Array.from(out)
}

/**
 * Many things with words that move: `signs({ words: ['MAY', 'JUNE'], at: (t) => [{ at: [0, 0, 1], size: [0.5, 0.02, 0.2], word: 'MAY', roll: t }] })`. Each one has a place, a turn, a size, a
 * word and a material of its own. They are formulas, so many of them cost little, and what turns fast has the blur of the shutter.
 */
export function signs(options: SignsOptions = {}): ShaderPart {
    known('signs', options, KEYS)
    const { words = [], same = true } = options, given = options.at ?? ([0, 0, 0.5] as Vec3), moved = typeof given === 'function'
    if (!Array.isArray(words) || words.some((word) => typeof word !== 'string')) throw new Error(`signs: words is ${said(words)}. Give all words of the part, such as ['MAY', 'JUNE']`)
    if (typeof same !== 'boolean') throw new Error(`signs: same is ${said(same)}. Give true or false`)
    const form = oneOf('signs', 'form', options.form ?? 'box', FORMS), material = oneOf('signs', 'material', options.material ?? 'paper', MATERIALS), sizeAt = (who: string, value: unknown): Vec3 => { if (!Array.isArray(value) || value.length !== 3 || value.some((v) => typeof v !== 'number' || !(v >= 0) || !Number.isFinite(v)) || !(value[0] > 0) || !(value[2] > 0)) throw new Error(`signs: ${who} is ${said(value)}. Give how wide, deep and high it is, such as [0.5, 0.02, 0.2]`); return value as unknown as Vec3 }, size = sizeAt('size', options.size ?? [0.5, 0.02, 0.2])
    for (const key of ['color', 'ink'] as const) if (options[key] !== undefined) colorOf('signs', key, options[key])
    const { numbers: named, sheet } = sheetOf('signs', words, { ...(options.font !== undefined ? { font: options.font } : {}), weight: options.weight ?? 700, size: 1, detail: 4096 })
    const number = (word: string | undefined, what: string, i: number): number => { if (word === undefined || word.trim() === '') return -1; const n = named.get(word); if (n === undefined) throw new Error(`signs: ${what} of sign ${i} is ${said(word)}, and words has ${[...named.keys()].slice(0, 8).map(said).join(', ') || 'none'}. Give all words of the part: words: [${said(word)}]`); return n }, wideOf = (n: number): number => (n < 0 ? 0 : sheet!.places[n * 4 + 2]!)
    // The sheet aligns capitals. Accents and descenders can extend past the capital box.
    const extents = sheet ? Array.from({ length: named.size }, (_, i) => {
        const start = sheet.parts[7 * i]! * 4, end = start + sheet.parts[7 * i + 1]! * 4
        let above = 0.5, below = 0.5
        for (let j = start + 1; j < end; j += 2) {
            above = Math.max(above, sheet.segments[j]!)
            below = Math.max(below, -sheet.segments[j]!)
        }
        return { above, below }
    }) : []
    const listAt = (time: number): Sign[] => {
        const list = placesOf<Sign>('signs', moved ? given(time) : given, SIGN_KEYS, time)
        if (list.length > MOST) throw new Error(`signs: there are ${list.length} of them${moved ? ` at ${time.toFixed(2)} s` : ''}, and one part has room for ${MOST}. Give a second part for the other ones`)
        return list
    }
    let last: { time: number; rows: ReturnType<typeof numbers>; tree: ReturnType<typeof numbers>; box: readonly [Vec3, Vec3] } | null = null
    const now = (time: number) => {
        if (last && (!moved || last.time === time)) return last
        const list = listAt(time), others = moved ? [listAt(Math.max(0, time - OPEN)), listAt(time + OPEN)] : [list, list], table = new Float32Array((MOST + 1) * ROWS * 4), low = [1e6, 1e6, 1e6], high = [-1e6, -1e6, -1e6]
        // The words of one form and size have letters of one size, that of the longest.
        const caps = new Map<string, [number, number]>(), fits = list.map((one, i) => {
            const k = one.scale ?? 1, s = one.size === undefined ? size : sizeAt(`size of sign ${i}`, one.size), [x, y, z] = s, half: Vec3 = [k * x / 2, k * y / 2, k * ((one.form ?? form) === 'ball' ? x : z) / 2], kind = one.form === undefined ? form : oneOf('signs', `form of sign ${i}`, one.form, FORMS), word = number(one.word, 'word', i), line = number(one.line, 'line', i), round = kind === 'ball' || kind === 'post'
            // For a part of 1: the width that there is for a word, and how high it is.
            const corner = one.mark === undefined ? 0 : (kind === 'ball' ? x : Math.min(x, z)) / 2, room = (round ? 0.65 : 1) * x - (round ? 0 : 0.28 * Math.min(x, z)), tall = kind === 'ball' ? 0.6 * x : z
            const fit = (wide: number): [number, number] => {
                const primary = extents[word], secondary = extents[line]
                const top = line < 0 ? 0.46 : 0.31, bottom = line < 0 ? 0.46 : 0.61
                const a = Math.min((line < 0 ? 0.46 : 0.36) * tall, wide / Math.max(wideOf(word), 1e-6), top * tall / (primary?.above ?? 0.5), bottom * tall / (primary?.below ?? 0.5))
                const b = Math.min(0.19 * tall, wide / Math.max(wideOf(line), 1e-6), 0.19 * tall / (secondary?.below ?? 0.5))
                const shrink = primary && secondary ? Math.min(1, 0.39 * tall / (a * primary.below + b * secondary.above)) : 1
                return [a * shrink, b * shrink]
            }
            const free = fit(room), key = `${kind} ${s.join(' ')} ${line < 0}`, before = caps.get(key)
            if (one.cap === undefined && word >= 0 || line >= 0) caps.set(key, [Math.min(before?.[0] ?? Infinity, one.cap === undefined && word >= 0 ? free[0] : Infinity), Math.min(before?.[1] ?? Infinity, line >= 0 ? free[1] : Infinity)])
            return { k, half, kind, word, line, corner, tall, key, own: fit(room - corner) }
        })
        const boxes = list.map((one, i) => {
            const of = `of sign ${i}`, num = (key: 'bend' | 'cap' | 'lit' | 'show' | 'marked', or: number, least: number, most: number) => within('signs', `${key} ${of}`, one[key] ?? or, least, most), { k, half, kind, word, line, corner, tall, key, own } = fits[i]!, made = one.material === undefined ? material : oneOf('signs', `material ${of}`, one.material, MATERIALS), [first, second] = same ? [0, 1].map((n) => Math.min(own[n]!, caps.get(key)?.[n] ?? Infinity)) as [number, number] : own
            const cap = k * (one.cap !== undefined ? num('cap', 0, 1e-6, 1e4) : first), small = k * Math.min(second, one.cap !== undefined ? 0.6 * one.cap : 0.6 * first), bend = kind === 'sheet' ? k * num('bend', 0, -(one.size ?? size)[0] / 2, (one.size ?? size)[0] / 2) : 0
            if (one.mark !== undefined) oneOf('signs', `mark ${of}`, one.mark, ['check', 'cross'])
            const color = linearColor(one.color === undefined ? options.color ?? COLORS[made] : colorOf('signs', `color ${of}`, one.color)), ink = linearColor(one.ink === undefined ? options.ink ?? INKS[made] : colorOf('signs', `ink ${of}`, one.ink)), poses = [others[0]![i] ?? one, one, others[1]![i] ?? one], quats = poses.map(turnOf), show = k > 0 ? num('show', 1, 0, 1) : 0
            // The shorter way from one turn to the next.
            for (const j of [0, 2]) if (quats[j]!.reduce((sum, v, n) => sum + v * quats[1]![n]!, 0) < 0) quats[j] = quats[j]!.map((v) => -v) as unknown as Quat
            table.set([...poses[0]!.at, show, ...one.at, FORMS.indexOf(kind), ...poses[2]!.at, word, ...quats.flat(), ...half, bend, ...color.slice(0, 3), MATERIALS.indexOf(made), ...ink.slice(0, 3), num('lit', 0, 0, 100), cap, line < 0 ? 0 : 0.15 * k * tall, line, small, -0.27 * k * tall, one.mark === undefined ? 0 : one.mark === 'check' ? 1 : 2, num('marked', 1, 0, 1), -0.5 * k * corner], i * ROWS * 4)
            // The box around it, from the place before to the one after.
            const reach = kind === 'ball' ? [half[0]!, half[0]!, half[0]!] : kind === 'post' ? [half[0]!, half[0]!, half[2]!] : [half[0]!, half[1]! + Math.abs(bend), half[2]!], lo = [1e6, 1e6, 1e6], hi = [-1e6, -1e6, -1e6]
            // Between sampled rotations a corner can travel outside either endpoint box.
            const rotating = moved && quats.some((q) => q.some((v, n) => v !== quats[1]![n]))
            const radius = kind === 'ball' ? half[0] : rotating ? Math.hypot(...reach) : 0
            poses.forEach(({ at }, j) => { const [a, b, c, d] = quats[j]!, m = [[1 - 2 * (b * b + c * c), 2 * (a * b - c * d), 2 * (a * c + b * d)], [2 * (a * b + c * d), 1 - 2 * (a * a + c * c), 2 * (b * c - a * d)], [2 * (a * c - b * d), 2 * (b * c + a * d), 1 - 2 * (a * a + b * b)]]; for (let n = 0; n < 3; n++) { const r = 1e-4 + (radius || m[n]!.reduce((sum, v, e) => sum + Math.abs(v) * reach[e]!, 0)); lo[n] = Math.min(lo[n]!, at[n]! - r); hi[n] = Math.max(hi[n]!, at[n]! + r) } })
            return { low: lo, high: hi, show }
        }), there = boxes.map((_, i) => i).filter((i) => boxes[i]!.show > 0), tree = treeOf(there.map((i) => boxes[i]!))
        for (let n = 7; n < tree.length; n += 8) if (tree[n]! >= 0) tree[n] = there[tree[n]!]!
        for (const i of there) for (let n = 0; n < 3; n++) { low[n] = Math.min(low[n]!, boxes[i]!.low[n]!); high[n] = Math.max(high[n]!, boxes[i]!.high[n]!) }
        table.set([time, tree.length / 8, 0, 0], MOST * ROWS * 4)
        const nodes = new Float32Array(2 * MOST * 8)
        nodes.set(tree)
        return last = { time, rows: numbers(table, { size: [ROWS, MOST + 1], channels: 4, smooth: false }), tree: numbers(nodes, { size: [2, 2 * MOST], channels: 4, smooth: false }), box: there.length > 0 ? [low as unknown as Vec3, high as unknown as Vec3] : [[0, 0, 0], [1e-3, 1e-3, 1e-3]] }
    }
    const table = <T>(make: (time: number) => T): Moving<T> => (moved ? make : make(0))
    return definePart({
        name: options.name ?? 'signs', kind: 'thing', at: [{ at: [0, 0, 0] }], bounds: table((time) => [now(time).box]), textures: { table: table((t) => now(t).rows), tree: table((t) => now(t).tree), ...(sheet ? { say: sheet } : {}) },
        ...(moved ? { uniforms: { moment: (time: number) => time } } : {}),
        glsl: body(moved, sheet !== null),
    })
}

const body = (moved: boolean, words: boolean): string => `
        vec4 of_(int i, int k) { return texelFetch(table, ivec2(k, i), 0); }
        vec3 into(vec3 v, vec4 q) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) - q.w * v); }
        vec3 outto(vec3 v, vec4 q) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
        // Where a sign is, and how it is turned, at the moment of this sample.
        void pose(int i, out vec3 p, out vec4 q) {
${moved ? `            float u = clamp((moment - of_(${MOST}, 0).x) * ${glsl(1 / OPEN)}, -1.0, 1.0);
            int k = u < 0.0 ? 0 : 2;
            u = abs(u);
            p = mix(of_(i, 1).xyz, of_(i, k).xyz, u);
            q = normalize(mix(of_(i, 4), of_(i, 3 + k), u));` : `            p = of_(i, 1).xyz;
            q = of_(i, 4);`}
        }
        // Which sign a ray has met, where in its own space, and on which side: 1 is the front, 2 the back, 3 another one.
        int who = 0;
        vec3 in_ = vec3(0.0);
        float side_ = 1.0;
        vec4 turn_ = vec4(0.0, 0.0, 0.0, 1.0);
        bool one(Ray r, int i, float far, out float t, out vec3 n, out vec3 q, out float side, out vec4 w) {
            vec3 p, H = of_(i, 6).xyz;
            float bend = of_(i, 6).w, form = of_(i, 1).w, show = of_(i, 0).w;
            if (show < 0.999 && random(57, i & 63) > show) return false;
            pose(i, p, w);
            vec3 o = into(r.origin - p, w), d = into(r.direction, w), m;
            side = 3.0;
            if (form < 0.5) {
                vec3 inv = 1.0 / mix(d, vec3(1e-9), lessThan(abs(d), vec3(1e-9))), a = (-H - o) * inv, b = (H - o) * inv, lo = min(a, b), hi = max(a, b);
                t = max(max(lo.x, lo.y), lo.z);
                if (t > min(min(hi.x, hi.y), hi.z) || t < 1e-5 || t > far) return false;
                m = t == lo.x ? vec3(-sign(d.x), 0.0, 0.0) : t == lo.y ? vec3(0.0, -sign(d.y), 0.0) : vec3(0.0, 0.0, -sign(d.z));
                q = o + d * t;
                side = m.y < -0.5 ? 1.0 : m.y > 0.5 ? 2.0 : 3.0;
            } else if (form < 1.5) {
                t = -1.0;
                if (abs(bend) < 1e-3 * H.x) { t = -o.y / (abs(d.y) < 1e-9 ? 1e-9 : d.y); q = o + d * t; m = vec3(0.0, -1.0, 0.0); if (abs(q.x) > H.x || abs(q.z) > H.z) return false; }
                else {
                    // A part of a pipe, whose middle line is at the middle of the sheet.
                    float R = (H.x * H.x + bend * bend) / (2.0 * bend), a = max(dot(d.xy, d.xy), 1e-12), b = dot(vec2(o.x, o.y - R), d.xy), c = dot(vec2(o.x, o.y - R), vec2(o.x, o.y - R)) - R * R, k = b * b - a * c;
                    if (k < 0.0) return false;
                    k = sqrt(k);
                    bool on = false;
                    for (int s = 0; s < 2 && !on; s++) { t = (s == 0 ? -b - k : -b + k) / a; q = o + d * t; on = t > 1e-5 && abs(q.x) <= H.x && abs(q.z) <= H.z && abs(q.y) <= abs(bend) * 1.01 + 1e-6; }
                    if (!on) return false;
                    m = vec3(q.x, q.y - R, 0.0) / R;
                }
                if (t < 1e-5 || t > far) return false;
                side = dot(m, d) < 0.0 ? 1.0 : 2.0;
                if (side > 1.5) m = -m;
            } else {
                vec3 k = form < 2.5 ? vec3(1.0) : vec3(1.0, 1.0, 0.0);
                float a = dot(d * k, d), b = dot(o * k, d), h = b * b - a * (dot(o * k, o) - H.x * H.x);
                if (h < 0.0) return false;
                t = (-b - sqrt(h)) / max(a, 1e-12);
                q = o + d * t;
                m = q * k / H.x;
                if (form > 2.5 && (abs(q.z) > H.z || t < 1e-5)) { t = (-sign(d.z) * H.z - o.z) / d.z; q = o + d * t; m = vec3(0.0, 0.0, -sign(d.z)); if (dot(q.xy, q.xy) > H.x * H.x) return false; }
                if (t < 1e-5 || t > far) return false;
                side = m.y < -0.1 ? 1.0 : 3.0;
            }
            n = outto(m, w);
            return true;
        }
        // The nearest one on a ray. A ray that does not meet a box goes on behind all that is in it.
        bool look(Ray r, inout float far, bool any, out vec3 n) {
            int many = int(of_(${MOST}, 0).y + 0.5);
            bool found_ = false;
            for (int i = 0, k = 0; i < many && k < 1024; k++) {
                vec4 a = texelFetch(tree, ivec2(0, i), 0), b = texelFetch(tree, ivec2(1, i), 0);
                float s0, s1, t, side;
                vec3 m, q;
                vec4 w;
                if (!inBox(r, a.xyz, b.xyz, s0, s1) || s0 > far) { i = int(a.w + 0.5); continue; }
                i++;
                if (b.w < -0.5 || !one(r, int(b.w + 0.5), far, t, m, q, side, w)) continue;
                far = t;
                n = m;
                found_ = true;
                if (any) return true;
                who = int(b.w + 0.5);
                in_ = q;
                side_ = side;
                turn_ = w;
            }
            return found_;
        }
        bool meet(Ray r, inout Hit h) {
            float t = h.t;
            vec3 n;
            if (!look(r, t, false, n)) return false;
            h = Hit(true, t, r.origin + r.direction * t, n, side_);
            return true;
        }
        // A light is as wide as it is, so each sample looks at another place of it.
        float shadowRay(Ray r, float far, float soft) {
            vec3 n, x = normalize(cross(r.direction, abs(r.direction.z) < 0.9 ? UP : vec3(1.0, 0.0, 0.0)));
            float a = 6.2831853 * random(58), k = soft * sqrt(random(59));
            return look(Ray(r.origin, normalize(r.direction + k * (cos(a) * x + sin(a) * cross(r.direction, x)))), far, true, n) ? 1.0 : 0.0;
        }
        // The dark where they stand: how near they are to three places before a surface. A box that is far from all three has nothing for them.
        float darkNear(vec3 p, vec3 n, float reach) {
            int many = int(of_(${MOST}, 0).y + 0.5);
            vec3 h = reach * (vec3(0.10, 0.38, 0.72) + 0.2 * random(60)), least = h;
            for (int i = 0, k = 0; i < many && k < 1024; k++) {
                vec4 a = texelFetch(tree, ivec2(0, i), 0), b = texelFetch(tree, ivec2(1, i), 0), q;
                vec3 c;
                bool near_ = false;
                for (int j = 0; j < 3; j++) { vec3 g = p + n * h[j], e = max(max(a.xyz - g, g - b.xyz), 0.0); near_ = near_ || dot(e, e) < least[j] * least[j]; }
                if (!near_) { i = int(a.w + 0.5); continue; }
                i++;
                if (b.w < -0.5) continue;
                int s = int(b.w + 0.5);
                pose(s, c, q);
                vec3 H = of_(s, 6).xyz;
                float form = of_(s, 1).w;
                float bend = of_(s, 6).w, show = of_(s, 0).w;
                for (int j = 0; j < 3; j++) {
                    vec3 o = into(p + n * h[j] - c, q);
                    float dist;
                    if (form < 0.5) dist = sdBox(o, H);
                    else if (form < 1.5) {
                        vec2 edge = vec2(clamp(o.x, -H.x, H.x), 0.0);
                        if (abs(bend) >= 1e-3 * H.x) {
                            float R = (H.x * H.x + bend * bend) / (2.0 * bend);
                            vec2 center = vec2(0.0, R), delta = o.xy - center;
                            edge = center + abs(R) * delta / max(length(delta), 1e-8);
                            if (abs(edge.x) > H.x || abs(edge.y) > abs(bend)) edge = vec2(o.x < 0.0 ? -H.x : H.x, bend);
                        }
                        dist = length(vec3(edge - o.xy, max(abs(o.z) - H.z, 0.0)));
                    } else dist = form < 2.5 ? length(o) - H.x : max(length(o.xy) - H.x, abs(o.z) - H.z);
                    least[j] = min(least[j], mix(h[j], max(dist, 0.0), show));
                }
            }
            return dot(max(h - max(least, 0.0), 0.0), vec3(1.4, 1.0, 0.49)) / reach;
        }
        Surface skin(vec3 p, float id, inout vec3 n) {
            vec4 C = of_(who, 7), I = of_(who, 8), W = of_(who, 9), M = of_(who, 10);
            vec3 q = in_, H = of_(who, 6).xyz, c = C.rgb;
            float w = footprint(away) * 0.6 + 1e-6, kind = C.w, form = of_(who, 1).w, bend = of_(who, 6).w, least = min(H.x, H.z), rough = 0.9, metal = 0.0, seed = fract(float(who) * 0.618 + 0.1);
            // Around a bend, a word is as long as it is on the flat.
            if (form > 0.5 && form < 1.5 && abs(bend) > 1e-3 * H.x) { float R = (H.x * H.x + bend * bend) / (2.0 * bend); q.x = R * asin(clamp(q.x / R, -1.0, 1.0)); }
            if (form < 0.5) {
                // Round edges catch the light.
                vec3 e = vec3(clamp(0.25 * min(least, max(H.y, 0.12 * least)), 0.0, 0.2 * least) + w), m = into(n, turn_), by = sign(q) * smoothstep(e, vec3(0.0), H - abs(q)) * (1.0 - abs(m));
                n = normalize(n + outto(by, turn_) * 0.9);
            }
            vec2 f = vec2(side_ > 1.5 && side_ < 2.5 ? -q.x : q.x, q.z);
            vec4 grain = tile(vec3(q.xz * (kind < 2.5 && kind > 1.5 ? vec2(0.6, 7.0) : vec2(1.6)) / least * 0.6 + seed * 17.0, seed * 5.0 + side_), w / least);
            if (kind < 0.5) c *= 1.0 + 0.05 * grain.x + 0.04 * tile(vec3(q.xz * 22.0 / least, seed), w * 22.0 / least).x;
            else if (kind < 1.5) rough = 0.55;
            else if (kind < 2.5) { c *= 0.86 + 0.42 * grain.x; rough = 0.62; }
            else if (kind < 3.5) { c *= 0.92 + 0.22 * grain.x; rough = 0.92; metal = 0.5; }
            else if (kind < 4.5) { metal = 0.58; rough = 0.34 + 0.10 * grain.x; }
            else rough = 0.6;
            // The edge of a board is darker than its face.
            if (side_ > 2.5 && form < 0.5 && kind < 0.5) c *= 0.86;
            float ink = 0.0;
            if (side_ < 1.5) {
${words ? `                int a = int(of_(who, 2).w + 0.5), b = int(W.z + 0.5);
                if (of_(who, 2).w > -0.5) ink = smoothstep(w, -w, say(a, vec2(f.x - M.w, f.y - W.y) / W.x) * W.x);
                if (W.z > -0.5) ink = max(ink, smoothstep(w, -w, say(b, vec2(f.x - M.w, f.y - M.x) / W.w) * W.w));
` : ''}                // Enamel has a line around its face.
                if (kind > 0.5 && kind < 1.5 && form < 1.5) ink = max(ink, smoothstep(w, -w, abs(sdRoundBox(f, H.xz - 0.13 * least, 0.16 * least)) - 0.028 * least));
                // Chalk is broken.
                if (kind > 2.5 && kind < 3.5) ink *= 0.55 + 0.45 * smoothstep(-0.25, 0.15, tile(vec3(q.xz * 30.0 / least, 2.0), w * 30.0 / least).x);
            }
            c = mix(c, I.rgb, ink);
            // Dark ink gives back nearly nothing of a lamp or of the sun, so that a word is read in their light.
            metal = mix(metal, 0.9 * smoothstep(0.25, 0.10, luma(I.rgb)), ink);
            rough = mix(rough, 0.92, ink);
            if (side_ < 1.5 && M.y > 0.5 && M.z > 0.002) {
                // A mark is drawn with a brush over the right corner.
                bool ball = form > 1.5 && form < 2.5;
                float k = (ball ? 0.34 : 0.62) * least, d = 1e3, u = M.z;
                vec2 center = ball ? H.x * vec2(0.54, 0.20) : H.xz - 0.85 * k;
                vec2 m = (f - center) / k;
                if (M.y < 1.5) { vec2 s = vec2(-0.55, 0.05), b = vec2(-0.12, -0.45), e = vec2(0.75, 0.75); d = sdSegment(m, s, mix(s, b, min(u * 3.0, 1.0))); if (u > 0.333) d = min(d, sdSegment(m, b, mix(b, e, u * 1.5 - 0.5))); }
                else { vec2 s = vec2(-0.55, 0.6), e = vec2(0.6, -0.55); d = sdSegment(m, s, mix(s, e, min(u * 2.0, 1.0))); if (u > 0.5) d = min(d, sdSegment(m, vec2(0.6, 0.6), mix(vec2(0.6, 0.6), vec2(-0.6, -0.6), u * 2.0 - 1.0))); }
                c = mix(c, M.y < 1.5 ? vec3(0.03, 0.22, 0.07) : vec3(0.45, 0.02, 0.018), smoothstep(w / k, -w / k, d - 0.11));
            }
            return Surface(c, rough, metal, c * I.w);
        }`
