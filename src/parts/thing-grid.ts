/** Very many of one thing in rows and columns, each in its own state: a ray walks through the cells, so a million costs about as much as a hundred. */
import { definePart, linearColor, type PartPlace, type ShaderNumbers, type ShaderPart } from '../stage'
import { colorOf, glsl, isVec, known, oneOf, placesOf, within, type Vec3 } from './options'
import { Pools } from './pools'

/** A value for all of them, a list with one for each, or a function of the time, the column, the row and the number that gives a value for one, or a list for all. */
export type GridValue = number | ArrayLike<number> | ((time: number, column: number, row: number, n: number) => number | ArrayLike<number>)
export interface ThingGridOptions {
    /** How many columns and rows, such as [16, 6], or how many things, such as 50257: then the last row is not full. Row 0 is the nearest one. Defaults to [12, 8]. */
    count?: number | readonly [columns: number, rows: number]
    /** How far it is from one to the next one, in meters: a number, or one for each way. Defaults to 0.2. */
    pitch?: number | readonly [number, number]
    /** 'box', 'post', 'dome', or GLSL of your own with `float shape(vec3 p)`, the distance to the thing that stands at 0, 0, 0, and `Surface made(vec3 p, inout vec3 n)` if you want. Defaults to 'box'. */
    shape?: string
    /** How much of its cell a thing is wide, from 0 to 1. Defaults to 0.7. */
    wide?: number
    /** How high each is, in meters. Defaults to half of the pitch. */
    high?: GridValue
    /** How much light each gives, as a factor of its color. Defaults to 0. */
    lit?: GridValue
    /** Where each is in the list of the colors, from 0, the first one, to 1, the last one. Defaults to 0. */
    tone?: GridValue
    /** How much of each is there, from 0 to 1: it grows out of its place. Defaults to 1. */
    there?: GridValue
    /** The colors, from that of tone 0 to that of tone 1. Defaults to '#d9d4ca'. */
    colors?: string | readonly string[]
    /** How far each is out of its line, from 0 to 1, as far as its cell has room. Defaults to 0. */
    jitter?: number
    /** How much its lights light what is near, as a factor. Defaults to 1. */
    glow?: number
    /** What they are made of, in place of the colors: a part of the kind skin, such as stoneSkin(). */
    skin?: ShaderPart
    /** Where the middle of the grid is, or a place with a turn. Defaults to 0, 0, 0. */
    at?: Vec3 | PartPlace
    /** Another scatter. */
    seed?: number
    /** What messages and films call it. Two in one picture need two names. Defaults to 'thingGrid'. */
    name?: string
}

const KEYS: readonly (keyof ThingGridOptions)[] = ['count', 'pitch', 'shape', 'wide', 'high', 'lit', 'tone', 'there', 'colors', 'jitter', 'glow', 'skin', 'at', 'seed', 'name']
const MOST = 2048
const said = (value: unknown): string => (typeof value === 'function' ? 'a function' : JSON.stringify(value)?.slice(0, 70) ?? String(value))
const isList = (value: unknown): value is ArrayLike<number> => Array.isArray(value) || ArrayBuffer.isView(value)

/**
 * Very many of one thing in rows and columns: `thingGrid({ count: 50257, pitch: 0.1, high: (t, i, j) => 0.2 * snap(t, 0.01 * j), lit: shares })`. Each
 * has its own height, light, tone and presence. Far away, one stands for its neighbors, so that a field to the horizon is at rest.
 */
export function thingGrid(options: ThingGridOptions = {}): ShaderPart {
    known('thingGrid', options, KEYS)
    const { count = [12, 8], shape = 'box', skin } = options, seed = within('thingGrid', 'seed', options.seed ?? 1, -1e6, 1e6), pair = Array.isArray(count), whole = (key: string, value: unknown, high: number) => { if (!Number.isInteger(within('thingGrid', key, value, 1, high))) throw new Error(`thingGrid: ${key} is ${String(value)}. Give a whole number`); return value as number }
    if (pair ? count.length !== 2 : typeof count !== 'number') throw new Error(`thingGrid: count is ${said(count)}. Give the columns and the rows, such as [16, 6], or how many there are, such as 50257`)
    const cols = pair ? whole('the columns', count[0], MOST) : Math.ceil(Math.sqrt(whole('count', count, MOST * MOST))), rows = pair ? whole('the rows', count[1], MOST) : Math.ceil((count as number) / cols), all = cols * rows, many = pair ? all : count as number
    const given = options.pitch ?? 0.2, pitch: readonly [number, number] = typeof given === 'number' ? [given, given] : given
    if (!Array.isArray(pitch) || pitch.length !== 2) throw new Error(`thingGrid: pitch is ${said(given)}. Give how far it is to the next one, such as 0.2, or one number for each way`)
    pitch.forEach((v) => within('thingGrid', 'pitch', v, 1e-5, 1e5))
    const least = Math.min(...pitch), wide = within('thingGrid', 'wide', options.wide ?? 0.7, 0.01, 1), jitter = within('thingGrid', 'jitter', options.jitter ?? 0, 0, 1), glow = within('thingGrid', 'glow', options.glow ?? 1, 0, 50)
    const own = typeof shape === 'string' && /\bshape\s*\(/.test(shape)
    if (!own) oneOf('thingGrid', 'shape', shape, ['box', 'post', 'dome'])
    if (own && !/float\s+shape\s*\(\s*(in\s+)?vec3\s+\w+\s*\)/.test(shape)) throw new Error('thingGrid: shape has no float shape(vec3 p). Give the distance to the thing that stands at 0, 0, 0')
    const made = own && /Surface\s+made\s*\(/.test(shape)
    if (skin !== undefined && (!skin || skin.kind !== 'skin')) throw new Error(`thingGrid: skin is ${said(skin)}. Give a part of the kind skin, such as stoneSkin()`)
    if (skin !== undefined && options.colors !== undefined) throw new Error('thingGrid: there is a skin and colors. Give the color to the skin')
    const colors = (typeof options.colors === 'string' ? [options.colors] : options.colors ?? ['#d9d4ca']) as readonly string[]
    if (!Array.isArray(colors) || colors.length === 0 || colors.length > 8) throw new Error(`thingGrid: colors is ${said(options.colors)}. Give a color, or a list of up to 8`)
    const light = colors.map((one) => { colorOf('thingGrid', 'colors', one); return linearColor(one) })
    const place = options.at ?? ([0, 0, 0] as Vec3)
    placesOf<PartPlace>('thingGrid', place, ['at', 'turn', 'lean', 'roll', 'scale'], 0)
    // ── The states ──
    const pools = new Pools(cols, rows, 4, 1, (from, n, into, k) => {
        let here = 0
        for (let i = 0; i < n; i++) here += from[i * 4 + 3]!
        for (let c = 0; c < 3; c++) { let s = 0; for (let i = 0; i < n; i++) s += from[i * 4 + c]! * (here > 0 ? from[i * 4 + 3]! : 1); into[k + c] = s / (here > 0 ? here : n) }
        into[k + 3] = here / n
    })
    const state = new Float32Array(all * 4), VALUES = { high: [0.5 * least, 0, 1e6], lit: [0, 0, 1e4], tone: [0, -0.5, 1.5], there: [1, -0.5, 1.5] } as const
    const fill = (key: keyof typeof VALUES, c: number, time: number): void => {
        const value = options[key] ?? VALUES[key][0], [, low, top] = VALUES[key], moved = typeof value === 'function', first = moved ? value(time, 0, 0, 0) : value, when = moved ? ` at ${time.toFixed(2)} s` : ''
        const list = isList(first) ? first : null
        if (list && list.length !== many) throw new Error(`thingGrid: ${key} has ${list.length} numbers${when}, and there are ${many} things. Give one for each`)
        for (let n = 0; n < all; n++) {
            const v = n >= many ? 0 : list ? list[n] : moved ? (n === 0 ? first : value(time, n % cols, Math.floor(n / cols), n)) : value
            if (typeof v !== 'number' || !(v >= low && v <= top)) throw new Error(`thingGrid: ${key} of thing ${n} is ${typeof v === 'number' ? String(v) : said(v)}${when}. Give a number from ${low} to ${top}`)
            state[n * 4 + c] = key === 'there' || key === 'tone' ? Math.min(1, Math.max(0, v)) : v
        }
    }
    // How high the highest one is in each block of cells, so that a ray goes over low ones in one step.
    const tops = new Float32Array(all), highest = new Pools(cols, rows, 1, 1, (from, n, into, k) => { into[k] = Math.max(...from.subarray(0, n)) })
    let last: { time: number; made: ShaderNumbers; tops: ShaderNumbers; top: number } | null = null
    const moves = (['high', 'lit', 'tone', 'there'] as const).some((key) => typeof options[key] === 'function')
    const topOf = (): number => {
        let top = 0
        for (let n = 0; n < all; n++) { const high = state[n * 4 + 3]! > 0 ? state[n * 4]! : 0; tops[n] = high; top = Math.max(top, high) }
        return top
    }
    const at = (time: number) => {
        if (last && (!moves || last.time === time)) return last
        // What does not move is read one time.
        ;(['high', 'lit', 'tone', 'there'] as const).forEach((key, c) => { if (!last || typeof options[key] === 'function') fill(key, c, time) })
        const top = topOf()
        last = { time, made: pools.texture(state), tops: highest.texture(tops), top }
        return last
    }
    // A shutter asks for the box at many times of one frame. For very many that grow, the box is as high as they ever get, and the texture says how high they are.
    const X = 0.5 * cols * pitch[0], Y = 0.5 * rows * pitch[1], few = many <= 2000, grows = typeof options.high === 'function' || typeof options.there === 'function', boxOf = (top: number) => [[[-X, -Y, 0], [X, Y, Math.max(top, 1e-4) * 1.001]]] as const
    const most = typeof options.high === 'function' ? 64 * Math.max(X, Y) : isList(options.high) ? Array.from(options.high).reduce((a, b) => Math.max(a, b), 0) : options.high ?? 0.5 * least
    // The box of a few that grow: a shutter asks for it at many times of one frame, and their heights are those of the frame. So it is as high as they get in a 48th of a second around the time, where a second has 120 ticks.
    const ticks = new Map<number, number>()
    const topAt = (tick: number): number => {
        if (!ticks.has(tick)) {
            if (ticks.size > 600) ticks.clear()
            ;(['high', 'there'] as const).forEach((key) => { if (typeof options[key] === 'function') fill(key, key === 'high' ? 0 : 3, tick / 120) })
            ticks.set(tick, topOf())
        }
        return ticks.get(tick)!
    }
    const topNear = (time: number): number => {
        let top = 0
        for (let tick = Math.max(0, Math.floor(time * 120 - 2.5)); tick <= time * 120 + 3.5; tick++) top = Math.max(top, topAt(tick))
        return top
    }
    at(0)
    // Some things have soft shadows, and are dark where they stand. For very many, a shadow is a walk through the cells. What it is does not change with the time.
    const soft = !own && few
    const solid = (p: string, half: string, high: string) => (shape === 'post' ? `max(length(${p}.xy) - min(${half}.x, ${half}.y), abs(${p}.z - 0.5 * ${high}) - 0.5 * ${high})` : shape === 'dome' ? `(length(${p} / vec3(${half}, ${high})) - 1.0) * min(min(${half}.x, ${half}.y), ${high})` : `sdBox(${p} - vec3(0.0, 0.0, 0.5 * ${high}), vec3(${half}, 0.5 * ${high}))`)
    return definePart({
        name: options.name ?? 'thingGrid', kind: 'thing', at: [isVec(place) ? { at: place } : place as PartPlace], bounds: !grows ? boxOf(at(0).top) : few ? (time: number) => boxOf(topNear(time) * 1.1) : boxOf(most),
        textures: { states: moves ? (time: number) => at(time).made : at(0).made, highest: grows ? (time: number) => at(time).tops : at(0).tops },
        ...(skin ? { skins: { worn: skin } } : {}), gives: ['cellOf', 'stateOf'],
        glsl: `
        const vec2 PITCH = vec2(${glsl(pitch[0])}, ${glsl(pitch[1])}), COUNT = vec2(${glsl(cols)}, ${glsl(rows)}), CORNER = vec2(${glsl(-X)}, ${glsl(-Y)});
        const float LEAST = ${glsl(least)};
        const vec3 TONES[${light.length}] = vec3[${light.length}](${light.map((v) => `vec3(${v.map(glsl).join(', ')})`).join(', ')});
        ${pools.glsl('poolAt', 'states')}
        // The highest thing of a block of cells, and of all.
        float topAt(vec2 c, int l) { return ${highest.read('highest', 'ivec2(c)', 'l')}.r; }
        float tallest() { return max(topAt(vec2(0.0), MOST_), 1e-4); }
        // The thing of this hit: how high it is, its light, its tone, a random number of it, its number, and half of its width. And the place in it.
        float high = 1.0, lit = 0.0, tone = 0.0, seed = 0.5, number = 0.0;
        // Which size of the grid the hit has. Its shadows are those of that size.
        int size_ = 0;
        vec2 half_ = vec2(0.1);
        vec3 inThing = vec3(0.0);
        vec3 toned(float t) { float u = t * ${glsl(light.length - 1)}; int i = min(int(u), ${Math.max(0, light.length - 2)}); return mix(TONES[i], TONES[min(i + 1, ${light.length - 1})], clamp(u - float(i), 0.0, 1.0)); }
        // For films: the column and the row of a place, and its state: how high, how lit, its tone, and how much of it is there.
        ivec2 cellOf(vec3 p) { return ivec2(floor((p.xy - CORNER) / PITCH)); }
        vec4 stateOf(ivec2 c) { return poolAt(c, 0, 0); }
        // The thing of a cell of a size. False is none.
        bool take(vec2 c, int l, float s, float sure, out vec2 mid, out vec2 wide_, out float top, out vec4 st) {
            st = poolAt(ivec2(c), l, 0);
            seed = hash(c + ${glsl(seed * 7.3)} + 31.0 * float(l));
            float here_ = l == 0 ? st.a : step(sure, st.a);
            mid = CORNER + (c + 0.5) * s * PITCH;
            if (l == 0) mid += (hash2(c + ${glsl(seed * 3.1)}) - 0.5) * PITCH * ${glsl((1 - wide) * jitter)};
            wide_ = 0.5 * ${glsl(wide)} * s * PITCH * here_;
            top = st.r * here_;
            return here_ > 0.002 && top > 1e-5;
        }
${own ? `        ${shape}
        float shapeIn(vec3 p, float s, float here_) { return shape(vec3(p.xy / (s * here_), p.z / here_)) * here_; }
` : ''}        // One thing on a ray, up to far.
        bool one(Ray r, vec2 mid, vec2 w, float top, float s, float here_, float far, out float t, out vec3 n) {
            Ray q = Ray(r.origin - vec3(mid, 0.0), r.direction);
${own ? `            float a, e;
            if (!inBox(q, vec3(-0.5 * PITCH * s, 0.0), vec3(0.5 * PITCH * s, top), a, e)) return false;
            t = a;
            for (int i = 0; i < 56; i++) {
                float d = shapeIn(q.origin + q.direction * t, s, here_), near_ = max(0.0002 * LEAST, 0.4 * footprint(t));
                if (d < near_) {
                    vec3 p = q.origin + q.direction * t;
                    n = vec3(0.0);
                    for (int k = 0; k < 4; k++) { vec3 m = 0.5773 * (2.0 * vec3((((k + 3) >> 1) & 1), ((k >> 1) & 1), (k & 1)) - 1.0); n += m * shapeIn(p + m * near_ * 1.5, s, here_); }
                    n = normalize(n);
                    return t < far;
                }
                t += d * 0.9;
                if (t > min(e, far)) return false;
            }
            return false;` : shape === 'box' ? `            Hit b = hitBox(q, vec3(-w, 0.0), vec3(w, top));
            t = b.t;
            n = b.n;
            return b.found && b.t < far;` : `            vec3 k = ${shape === 'dome' ? '1.0 / vec3(w, top)' : 'vec3(1.0 / w, 0.0)'}, o = q.origin * k, d = q.direction * k;
            float a = dot(d, d), b = dot(o, d), m = b * b - a * (dot(o, o) - 1.0);
            if (m < 0.0 || a < 1e-12) return false;
            t = (-b - sqrt(m)) / a;
            vec3 p = q.origin + q.direction * t;
            n = normalize((o + d * t) * k);
${shape === 'post' ? `            if (t <= 0.0 || p.z > top) { t = (top - q.origin.z) / q.direction.z; p = q.origin + q.direction * t; n = vec3(0.0, 0.0, 1.0); if (length(p.xy / w) > 1.0) return false; }
` : ''}            return t > 0.0 && t < far && p.z >= 0.0;`}
        }
        bool meet(Ray r, inout Hit h) {
            float t, far;
            size_ = 0;
            if (!inBox(r, vec3(CORNER, 0.0), vec3(-CORNER, tallest() * 1.001), t, far)) return false;
            float s = 1.0, sure = random(33), far_ = min(far, h.t), before = max(away - t, 0.0);
            vec2 o = (r.origin.xy - CORNER) / PITCH, d = r.direction.xy / PITCH, safe = mix(d, vec2(1e-9), lessThan(abs(d), vec2(1e-9)));
            int l = 0;
            float finer = (0.8 + 0.5 * random(34)) / LEAST;
            for (int i = 0; i < 10 && l < MOST_ && s < footprint(t + before) * finer; i++) { l++; s *= 2.0; }
            // A ray goes over blocks of cells that are all lower than it, in steps as large as the block, and into those that are not.
            int block = MOST_;
            for (int i = 0; i < 640 && t < far_; i++) {
                // Where a ray has very many cells to look at, it looks at coarser ones, so that no part is missing.
                if (l < MOST_ && (s < footprint(t + before) * finer || i > 320 && (i & 31) == 0)) { l++; s *= 2.0; }
                if (block > l) {
                    float b = exp2(float(block));
                    vec2 c = floor((o + d * (t + 2e-5 * b * LEAST)) / b), next = ((c + step(0.0, d)) * b - o) / safe;
                    float te = max(min(next.x, next.y), t + 1e-4 * b * LEAST), z = r.origin.z + r.direction.z * t, z2 = r.origin.z + r.direction.z * te;
                    if (min(z, z2) <= topAt(c, block)) block--;
                    else { t = te; block = min(block + 1, MOST_); }
                    continue;
                }
                block = min(l + 1, MOST_);
                vec2 c = floor((o + d * (t + 2e-5 * s * LEAST)) / s), next = ((c + step(0.0, d)) * s - o) / safe;
                float te = max(min(next.x, next.y), t + 1e-4 * s * LEAST), z = r.origin.z + r.direction.z * t, z2 = r.origin.z + r.direction.z * te, t1;
                vec2 mid, w;
                vec4 st;
                float top;
                vec3 n;
                if (all(greaterThanEqual(c, vec2(0.0))) && all(lessThan(c * s, COUNT)) && take(c, l, s, sure, mid, w, top, st) && min(z, z2) < top) {
                    float here_ = l == 0 ? st.a : 1.0;
                    high = top;
                    lit = st.g;
                    tone = st.b;
                    half_ = w;
                    number = l == 0 ? c.y * COUNT.x + c.x : -1.0;
                    if (one(r, mid, w, top, s, here_, far_, t1, n)) {
                        size_ = l;
                        h = Hit(true, t1, r.origin + r.direction * t1, n, 0.0);
                        inThing = h.p - vec3(mid, 0.0);
                        ${own ? 'inThing = vec3(inThing.xy / (s * here_), inThing.z / here_);' : ''}
                        return true;
                    }
                }
                t = te;
            }
            return false;
        }
${soft ? `        // A thing, and those that are nearest to its place. No step is longer than to the ones after them.
        float shadowMap(vec3 p) {
            float s = exp2(float(size_));
            vec2 u = (p.xy - CORNER) / PITCH / s, c = floor(u), side = sign(u - c - 0.5);
            // Over all of them, and beside them, it is far to the next one.
            float m = 0.6 * LEAST * s, top, out_ = max(max(abs(p.x) + CORNER.x, abs(p.y) + CORNER.y), p.z - tallest());
            vec2 mid, w;
            vec4 st;
            for (int k = 0; k < 4; k++) {
                vec2 q = c + side * vec2(k & 1, k >> 1);
                if (any(lessThan(q, vec2(0.0))) || any(greaterThanEqual(q * s, COUNT)) || !take(q, size_, s, 0.5, mid, w, top, st)) continue;
                vec3 b = p - vec3(mid, 0.0);
                // A little less than the thing, so that it is in no shadow of its own.
                w *= 0.94;
                top *= 0.94;
                m = min(m, ${solid('b', 'w', 'top')});
            }
            return max(m, out_);
        }
` : ''}        Surface skin(vec3 p, float id, inout vec3 n) {
            vec3 q = inThing, face = n;
            float wide_ = footprint(away), keep = seed, least_ = min(half_.x, half_.y), lamp_ = 1.0;
${shape === 'box' ? `            // Round edges catch the light.
            vec3 b = vec3(half_, 0.5 * high), f = abs(vec3(q.xy, q.z - 0.5 * high)), in_ = b - f, r = vec3(0.07 * min(half_.x, half_.y) + wide_);
            if (number >= 0.0) n = normalize(n + 0.5 * sign(vec3(q.xy, q.z - 0.5 * high)) * smoothstep(r, vec3(0.0), in_) * (1.0 - abs(n)));
` : ''}            // Between higher ones it is darker.
            float round_ = poolAt(ivec2((p.xy - CORNER) / PITCH) / 2, 1, 0).r, low = clamp((round_ - p.z) / max(round_, 1e-4), 0.0, 1.0), dark = 1.0 - ${soft ? '0.30' : '0.62'} * low * low * (1.0 - max(n.z, 0.0));
            seed = keep;
            vec3 c = toned(tone) * (0.90 + 0.20 * keep);
            Surface s = ${skin ? 'worn(q, n)' : made ? 'made(q, n)' : `surface(c * (1.0 + 0.06 * tile((p + 3.0 * keep) * ${glsl(6 / least)}, wide_ * ${glsl(6 / least)}).x), 0.55)`};
            s.color *= dark;
${own ? '' : `            // The lamp is under the top: it is brightest in its middle, and the sides have what comes over the edge. The edge fades over a pixel, so that a bright one has no teeth.
            float rim = ${shape === 'box' ? 'min(half_.x - abs(q.x), half_.y - abs(q.y))' : 'least_ - length(q.xy)'}, body = mix(0.10, 0.42, smoothstep(1.5, 6.0, high / least_));
            lamp_ = ${shape === 'dome' ? '0.35 + 0.65 * max(face.z, 0.0)' : 'face.z > 0.5 ? 0.30 + 0.70 * smoothstep(0.0, 0.45 * least_ + 1.5 * wide_, rim) : 0.30 * (body + (1.0 - body) * exp(-(high - q.z) / (0.3 * least_)))'};
`}            s.glow += toned(tone) * lit * 1.6 * lamp_;
            return s;
        }
${glow > 0 && options.lit !== undefined ? `        // The light of the lit ones on what is near, from the means of four by four of them.
        vec3 glowOn(vec3 p, vec3 n) {
            vec2 g = (p.xy - CORNER) / PITCH, out_ = max(max(-g, g - COUNT), 0.0) * PITCH;
            g = g / 4.0 - 0.5;
            vec2 c = floor(g), f = g - c;
            vec3 sum = vec3(0.0);
            float up = 0.0;
            for (int k = 0; k < 4; k++) { vec2 o = vec2(k & 1, k >> 1); vec4 st = poolAt(ivec2(c + o), 2, 0); float w = (o.x > 0.5 ? f.x : 1.0 - f.x) * (o.y > 0.5 ? f.y : 1.0 - f.y); sum += w * toned(st.b) * st.g * st.a; up += w * st.r; }
            float over = max(p.z - up, 0.0);
            return sum * ${glsl(1.1 * glow * wide * wide)} * exp(-over / (2.5 * LEAST) - length(out_) / (2.0 * LEAST)) * (0.6 + 0.4 * abs(n.z));
        }` : ''}`,
    })
}
