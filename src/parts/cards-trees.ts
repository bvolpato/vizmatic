/** A ready sheet for cards: trees as layers of numbers, which the part lights, so that one sheet is for each hour and each season. */
import { numbers, type FilmDefinition, type ShaderOptions } from '../stage'
import { rnd } from './grains'
import { FIR } from './landscape-glsl'
import type { Vec3 } from './options'

export type TreeKind = 'apple' | 'oak' | 'birch' | 'poplar' | 'fir'
export const TREE_KINDS: readonly TreeKind[] = ['apple', 'oak', 'birch', 'poplar', 'fir']
/** The sheet of one kind: seven layers beside each other, and three trees above each other. A cell is as high as a tree, and 0.8 of that wide. */
export const LAYERS = 7, TREES = 3, CELL = [512, 640] as const
/** How each kind grows: its trunk, how often it forks at each level, how wide and how steep, how its boughs hang, and its leaves. `along` is a trunk with boughs all along it, and `crown` how wide it is, where its middle is and how high it is: boughs stay short outside of it. */
const GROW: Readonly<Record<TreeKind, { trunk: number; thick: number; forks: readonly number[]; spread: number; up: number; long: number; shrink: number; leaf: number; clump: number; hang: number; along?: boolean; crown?: Vec3 }>> = {
    apple: { trunk: 0.12, thick: 0.0145, forks: [3, 3, 3, 2], spread: 1.12, up: 0.12, long: 0.24, shrink: 0.76, leaf: 0.0060, clump: 0.064, hang: 0.05, crown: [0.37, 0.42, 0.33] },
    oak: { trunk: 0.15, thick: 0.0200, forks: [4, 3, 3, 2], spread: 1.02, up: 0.16, long: 0.25, shrink: 0.76, leaf: 0.0056, clump: 0.064, hang: 0.01, crown: [0.42, 0.46, 0.36] },
    birch: { trunk: 0.70, thick: 0.0115, forks: [2, 2, 2], spread: 0.62, up: 0.26, long: 0.20, shrink: 0.66, leaf: 0.0048, clump: 0.052, hang: 0.16, along: true },
    poplar: { trunk: 0.94, thick: 0.0140, forks: [2, 2, 2], spread: 0.30, up: 0.80, long: 0.15, shrink: 0.66, leaf: 0.0048, clump: 0.048, hang: -0.1, along: true },
    fir: { trunk: 0.90, thick: 0.0105, forks: [], spread: 0, up: 0, long: 0, shrink: 1, leaf: 0, clump: 0, hang: 0 },
}
interface Tree { boughs: number[][]; tips: number[][] }
const unit = (v: Vec3): Vec3 => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l] }

/** The boughs of a tree that is 1 high, from its foot: x to the right, y away, z up, and how thick. The tips are where its leaves are: how far their leaves go, how much sky they see, and the side that they are on. */
export function grow(kind: TreeKind, seed: number): Tree {
    const boughs: number[][] = [], tips: number[][] = [], { trunk, thick, forks, spread, up, long, shrink, clump, hang, along = false, crown } = GROW[kind], levels = forks.length
    let n = 0
    const branch = (at: Vec3, way: Vec3, length: number, wide: number, level: number): void => {
        n++
        let p = at, d = way
        const me = n, parts = level === 0 ? 7 : 3
        for (let k = 0; k < parts; k++) {
            const bend = kind === 'fir' ? 0 : level === 0 ? 0.12 : 0.36, e = unit([d[0] + bend * (rnd(seed, me, 10 + k) - 0.5), d[1] + bend * (rnd(seed, me, 20 + k) - 0.5), d[2] + bend * (rnd(seed, me, 30 + k) - 0.5) + (level === 0 ? 0.04 : up * 0.25 - hang * level * 0.35)]), l = length / parts, q: Vec3 = [p[0] + e[0] * l, p[1] + e[1] * l, p[2] + e[2] * l], w0 = wide * (1 - 0.42 * k / parts), w1 = wide * (1 - 0.42 * (k + 1) / parts)
            boughs.push([...p, w0, ...q, w1])
            p = q
            d = e
            // A trunk has boughs along it, from where it is free.
            if (level === 0 ? (along ? k >= (kind === 'poplar' ? 0 : 1) : k >= parts - 2) && k < parts - 1 : k === 1 && level < levels - 1) fork(p, d, length, w1, level, level === 0 && along ? 3 : 1, k)
            if (levels > 0 && (level === levels || level === levels - 1 && k > 0)) tips.push([...p, clump * (0.75 + 0.45 * rnd(seed, me, 40 + k))])
            // Twigs, which one sees on a bare tree.
            if (levels > 0 && level >= levels - 1) for (let t = 0; t < 2; t++) { const way: Vec3 = unit([e[0] + 1.6 * (rnd(seed, me, 100 + 3 * t + 9 * k) - 0.5), e[1] + 1.6 * (rnd(seed, me, 101 + 3 * t + 9 * k) - 0.5), e[2] + 1.2 * (rnd(seed, me, 102 + 3 * t + 9 * k) - 0.35) - 1.5 * hang]), far = clump * (0.25 + 0.35 * rnd(seed, me, 130 + t + 9 * k)); boughs.push([...p, 0.0010, p[0] + way[0] * far, p[1] + way[1] * far, p[2] + way[2] * far, 0.0004]) }
        }
        if (level < levels) fork(p, d, length, wide * 0.58, level, forks[level]!, 9)
    }
    const fork = (p: Vec3, d: Vec3, length: number, wide: number, level: number, many: number, key: number): void => {
        const me = n, turn0 = 2 * Math.PI * rnd(seed, me, 50 + key)
        for (let k = 0; k < many; k++) {
            const r = (j: number) => rnd(seed, me * 7 + k, 60 + key + 20 * j), a = turn0 + 2 * Math.PI * (k + 0.5 * (r(0) - 0.5)) / many, side = unit([Math.cos(a), Math.sin(a), 0.1]), s = spread * (0.55 + 0.75 * r(1)), e = unit([d[0] * (1 - 0.4 * s) + side[0] * s, d[1] * (1 - 0.4 * s) + side[1] * s, d[2] * (1 - 0.4 * s) + side[2] * s + up * 0.4])
            const far = (level === 0 ? long : length * shrink) * (0.8 + 0.36 * r(2)) * (key === 9 ? 1 : along ? 1.3 - 0.12 * key : 0.9), [x, y, z] = [0, 1, 2].map((j) => p[j]! + e[j]! * far) as [number, number, number], out = crown ? (x * x + y * y) / crown[0] ** 2 + ((z - crown[1]) / crown[2]) ** 2 : 0
            branch(p, e, far * (out > 1 ? 0.5 : 1), wide * (key === 9 ? 0.74 : 0.5), level + 1)
        }
    }
    const own = (k: number) => rnd(seed, 1, k)
    branch([0, 0, 0], kind === 'fir' ? [0, 0, 1] : unit([0.16 * (own(5) - 0.5), 0.1 * (own(6) - 0.5), 1]), trunk * (along || kind === 'fir' ? 1 : 0.8 + 0.5 * own(7)), thick * (0.85 + 0.35 * own(8)), 0)
    // The foot widens to roots.
    for (let k = 0; k < (kind === 'fir' ? 0 : 6); k++) { const a = 2 * Math.PI * (k + 0.6 * own(20 + k)) / 6, x = Math.cos(a), y = Math.sin(a), far = thick * (1.6 + 1.4 * own(30 + k)); boughs.push([0, 0, 2.6 * thick, 0.80 * thick, 0.45 * far * x, 0.45 * far * y, 0.8 * thick, 0.62 * thick], [0.45 * far * x, 0.45 * far * y, 0.8 * thick, 0.62 * thick, far * x, far * y, -0.3 * thick, 0.25 * thick]) }
    boughs.sort((a, b) => a[1]! + a[5]! - b[1]! - b[5]!)
    if (tips.length === 0) return { boughs, tips }
    // As high as 1, and in the cell.
    const top = Math.max(...tips.map((t) => t[2]! + 0.95 * t[3]!)), k = 0.93 / top, kx = tips.reduce((m, t) => Math.min(m, (0.36 - 1.15 * t[3]!) / Math.max(Math.abs(t[0]!) * k, 1e-6)), 1)
    const fit = (x: number, y: number, z: number): number[] => [x * k * kx, y * k * kx, z * k], there = tips.map((t) => [...fit(t[0]!, t[1]!, t[2]!), t[3]!])
    // How much is above each tip, in a cone to the sky. The order of them is how much sky it sees.
    const above = there.map(([x, y, z]) => there.reduce((sum, [a, b, c]) => sum + (c! > z! + 0.01 ? Math.exp(-((a! - x!) ** 2 + (b! - y!) ** 2) / (0.05 + 0.45 * (c! - z!)) ** 2) : 0), 0)), order = [...above].sort((a, b) => a - b), wide = Math.max(...there.map(([x]) => Math.abs(x!)))
    return { boughs: boughs.map((b) => [...fit(b[0]!, b[1]!, b[2]!), b[3]! * k, ...fit(b[4]!, b[5]!, b[6]!), b[7]! * k]), tips: there.map((t, i) => [...t, 1 - 0.86 * order.indexOf(above[i]!) / order.length, Math.max(-1, Math.min(1, 1.2 * t[0]! / wide)), 0, 0]) }
}

/** Lists of what can be near each place of a cell, so that a place looks at a few of them. */
const NX = 20, NY = 25, GROUPS = 5, reachOfTip = (t: readonly number[]) => 1.3 * t[3]! + 0.012
export function binsOf(trees: readonly Tree[]): Float32Array {
    const lists: number[][] = []
    let b0 = 0, t0 = 0
    for (const { boughs, tips } of trees) {
        const near = (items: readonly number[][], from: number, box: (one: readonly number[]) => readonly [number, number, number, number]): void => {
            const cells: number[][] = Array.from({ length: NX * NY }, () => [])
            items.forEach((one, i) => { if (one.length === 0) return; const [x0, z0, x1, z1] = box(one), at = (v: number, most: number) => Math.min(most - 1, Math.max(0, Math.floor(v))); for (let y = at((z0 + 0.03) * NY, NY); y <= at((z1 + 0.03) * NY, NY); y++) for (let x = at((x0 + 0.4) / 0.8 * NX, NX); x <= at((x1 + 0.4) / 0.8 * NX, NX); x++) cells[y * NX + x]!.push(from + i) })
            lists.push(...cells)
        }
        const round = (t: readonly number[]) => { const r = reachOfTip(t); return [t[0]! - r, t[2]! - r, t[0]! + r, t[2]! + r] as const }
        for (const layer of [-1, 0, 1, 2]) near(tips.map((t) => (layer === 2 || layerOf(t[1]!) === layer ? t : [])), t0, round)
        near(boughs, b0, (b) => { const r = Math.max(b[3]!, b[7]!) + 0.012; return [Math.min(b[0]!, b[4]!) - r, Math.min(b[2]!, b[6]!) - r, Math.max(b[0]!, b[4]!) + r, Math.max(b[2]!, b[6]!) + r] })
        b0 += boughs.length
        t0 += tips.length
    }
    const total = lists.length + lists.reduce((sum, list) => sum + list.length, 0), data = new Float32Array(1024 * Math.ceil(total / 1024) * 2)
    let from = lists.length
    lists.forEach((list, k) => { data.set([from, list.length], 2 * k); list.forEach((i, j) => { data[2 * (from + j)] = i }); from += list.length })
    return data
}
/** Behind, in the middle, or in front. */
const layerOf = (y: number): number => (y > 0.045 ? -1 : y < -0.045 ? 1 : 0)

/** The film of the sheet of one kind, for renderPlates. */
export function treeSheet(kind: TreeKind, seed: number, plate: (options: ShaderOptions, more?: { bright?: number; size?: readonly [number, number] }) => FilmDefinition): FilmDefinition {
    const trees = Array.from({ length: TREES }, (_, v) => grow(kind, seed * 17 + v * 5 + 1)), bins = binsOf(trees)
    const table = (rows: readonly (readonly number[])[]) => numbers(Float32Array.from((rows.length > 0 ? rows : [Array(8).fill(9) as number[]]).flatMap((row) => Array.from({ length: 8 }, (_, k) => row[k] ?? 0))), { size: [2, Math.max(1, rows.length)], channels: 4, smooth: false })
    return plate({
        name: `${kind}Sheet`, samples: { film: 10, most: 14 }, camera: { eye: [0, -1, 0], target: [0, 0, 0], lens: 1000 },
        textures: { boughs: table(trees.flatMap((t) => t.boughs)), tips: table(trees.flatMap((t) => t.tips)), bins: numbers(bins, { size: [1024, bins.length / 2048], channels: 2, smooth: false }) }, uniforms: { leaf: Math.max(GROW[kind].leaf, 1e-4), bark: kind === 'birch' ? 1 : 0, firs: kind === 'fir' ? 1 : 0, own: seed },
        glsl: SHEET,
    }, { bright: 1, size: [LAYERS * CELL[0], TREES * CELL[1]] })
}

const SHEET = `
#define PX (footprint(1000.0) / ${CELL[1]}.0)
int tree_ = 0;
float n1(vec3 p) { return tile(p).x; }
float rnd(vec2 c, float k) { return hash(vec3(c, k * 7.31 + own * 3.7 + float(tree_) * 1.9)); }
${FIR}
// What can be near a place: where the list begins, and how long it is.
vec2 bin(int n) { return texelFetch(bins, ivec2(n % 1024, n / 1024), 0).rg; }
vec2 listAt(vec2 q, int group) { vec2 c = floor(vec2((q.x + 0.4) / 0.8 * ${NX}.0, (q.y + 0.03) * ${NY}.0)); return c.x < 0.0 || c.y < 0.0 || c.x > ${NX - 1}.5 || c.y > ${NY - 1}.5 ? vec2(0.0) : bin((tree_ * ${GROUPS} + group) * ${NX * NY} + int(c.y * ${NX}.0 + c.x + 0.5)); }
// The boughs at a place, the near ones first: the side that one sees, the light from the sky, and how much of it is there.
vec4 wood(vec2 q, bool snow) {
    vec4 sum = vec4(0.0);
    vec2 list = listAt(q, 4);
    for (int j = 0; j < int(list.y + 0.5) && sum.a < 0.985; j++) {
        int i = int(bin(int(list.x + 0.5) + j).x + 0.5);
        vec4 a = texelFetch(boughs, ivec2(0, i), 0), b = texelFetch(boughs, ivec2(1, i), 0);
        vec2 p = a.xz, d = b.xz - p;
        float l2 = max(dot(d, d), 1e-8), u = clamp(dot(q - p, d) / l2, 0.0, 1.0), r = max(mix(a.w, b.w, u), 0.42 * PX);
        vec2 off = q - p - d * u;
        float far_ = length(off);
        if (far_ > r + 0.012) continue;
        float rough = 0.14 * r * noise(vec3(q * 130.0, float(i))), m;
        vec4 c;
        // The side that it looks to is across the bough, also at its ends.
        vec2 over = vec2(-d.y, d.x) / sqrt(l2);
        over *= over.y < 0.0 ? -1.0 : 1.0;
        float across = clamp(dot(off, over) / r, -1.0, 1.0), side_ = across * over.x;
        if (snow) {
            // Snow lies on the upper side, the more the flatter a bough is, and not on what hangs.
            float lump = noise(vec3(q * 55.0, 3.0)), h = min(0.5 * r + 0.0020, 0.0065) * (0.5 + 0.9 * lump), e = max(far_ - r - h, (0.10 + 0.45 * lump) * r - dot(off, over));
            m = smoothstep(0.8 * PX, -0.8 * PX, e) * smoothstep(0.22, 0.5, over.y) * smoothstep(0.0003, 0.0010, r) * step(0.10, q.y);
            c = vec4(0.5 + 0.5 * clamp(off.x / (r + h), -1.0, 1.0), clamp(0.55 + 0.45 * across, 0.1, 1.0), 0.15 + 0.8 * lump, 1.0);
            sum += (1.0 - sum.a) * vec4(c.rgb * m, m);
            // A bough in front hides the snow of the ones behind it.
            if (m < 0.1 && far_ < r - rough - PX) break;
            continue;
        }
        m = smoothstep(0.7 * PX, -0.7 * PX, far_ - r - rough) * min(1.0, mix(a.w, b.w, u) / (0.42 * PX));
        if (m <= 0.0) continue;
        float tone = 0.50 + 0.50 * noise(vec3(q.x * 320.0, q.y * 60.0, 1.0));
        // A birch is white, with dark marks across its trunk.
        if (bark > 0.5 && r > 0.003) tone = (1.0 - 0.85 * smoothstep(0.25, 0.5, noise(vec3(q.x * 70.0, q.y * 240.0, 5.0))) * smoothstep(0.003, 0.008, r)) * mix(0.35, 1.0, smoothstep(0.01, 0.09, q.y));
        c = vec4(0.5 + 0.5 * side_, clamp((0.45 + 0.55 * (1.0 - abs(across) * 0.6)) * tone, 0.02, 1.0), fract(float(i) * 0.618), 1.0);
        sum += (1.0 - sum.a) * m * c;
    }
    return vec4(sum.rgb / max(sum.a, 1e-4), sum.a);
}
// How thick the leaves are at a place. tip is how much sky the nearest tip sees and the side that it is on, and n where the place is in its leaves.
float thick(vec2 q, int group, out vec2 n, out vec2 tip) {
    float most = -1.0;
    int who = -1;
    vec2 list = listAt(q, group);
    n = vec2(0.0);
    tip = vec2(0.5, 0.0);
    for (int j = 0; j < int(list.y + 0.5); j++) {
        int i = int(bin(int(list.x + 0.5) + j).x + 0.5);
        vec4 c = texelFetch(tips, ivec2(0, i), 0);
        vec2 o = (q - c.xz) / (c.w * vec2(1.0, 0.8));
        float d = 1.0 - length(o);
        if (d > most) { most = d; n = o; who = i; }
    }
    if (who >= 0) tip = texelFetch(tips, ivec2(1, who), 0).xy;
    // There are gaps in all layers at the same places, where one sees the sky.
    float gap = 0.7 * noise(vec3(q * 9.0, 3.0 + float(tree_))) + 0.3 * noise(vec3(q * 30.0, 7.0 + float(tree_)));
    return most - 0.65 * smoothstep(0.46, 0.27, gap);
}
// Leaves from the front of a layer to its back.
vec4 leaves(vec2 q, int group) {
    vec4 sum = vec4(0.0);
    if (listAt(q, group).y < 0.5) return sum;
    for (int g = 0; g < 7 && sum.a < 0.98; g++) {
        float s = leaf * 1.5, k = float(g) * 11.0 + float(group) * 97.0;
        vec2 slip = vec2(3.7, 1.9) * float(g) + float(group) * 11.0, cell = floor(q / s + slip);
        vec4 one = vec4(0.0);
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            vec2 c = cell + vec2(i, j), at = (c + 0.5 + 0.8 * (vec2(rnd(c, 2.0 + k), rnd(c, 3.0 + k)) - 0.5) - slip) * s;
            float size = leaf * (0.65 + 0.6 * rnd(c, 4.0 + k));
            vec2 r = turn(q - at, 6.283 * rnd(c, 5.0 + k)) / size, m, tip;
            // Pointed at both ends.
            float e = abs(r.y) - 0.46 * (1.0 - r.x * r.x) * step(abs(r.x), 1.0) + max(abs(r.x) - 1.0, 0.0) * 3.0, cover = smoothstep(0.9 * PX / size, -0.9 * PX / size, e);
            if (cover <= one.a) continue;
            float d = thick(at, group, m, tip);
            if (d < 0.80 * rnd(c, 6.0 + k) - 0.06) continue;
            // Light comes from above and to the outer leaves of a clump. The inner ones are dark.
            float light_ = clamp(tip.x * (0.74 + 0.30 * m.y + 0.34 * (rnd(c, 7.0 + k) - 0.4)), 0.04, 1.0) * mix(1.0, 0.50, float(g) / 6.0);
            one = vec4(0.5 + 0.5 * clamp(0.65 * tip.y + 0.40 * m.x + 0.6 * (rnd(c, 8.0 + k) - 0.5), -1.0, 1.0), light_, 0.998 * rnd(c, 1.0 + k) + 0.001, cover);
        }
        sum += (1.0 - sum.a) * vec4(one.rgb * one.a, one.a);
    }
    return vec4(sum.rgb / max(sum.a, 1e-4), sum.a);
}
// Grass around the foot, which hides where it ends.
vec4 grass(vec2 q) {
    if (q.y > 0.05 || abs(q.x) > 0.09) return vec4(0.0);
    for (int g = 0; g < 5; g++) {
        float s = 0.0042, n = floor(q.x / s + float(g) * 0.37), base = (n + 0.5 - float(g) * 0.37) * s;
        for (int i = -2; i <= 2; i++) {
            float c = n + float(i), x = base + float(i) * s, r = rnd(vec2(c, 3.0), 300.0 + float(g)), far_ = abs(x) / 0.075, high = (0.010 + 0.032 * r * r) * (1.0 - far_) * step(0.10 + 0.8 * far_, rnd(vec2(c, 5.0), 301.0 + float(g))), u = q.y / max(high, 1e-4);
            if (high < 0.004 || u > 1.0 || u < -2.0) continue;
            float lean = (rnd(vec2(c, 7.0), 302.0 + float(g)) - 0.5) * 0.030, e = abs(q.x - x - lean * u * u) - 0.0016 * (1.0 - 0.9 * max(u, 0.0));
            if (e < 0.0) return vec4(0.5 + 0.5 * clamp(lean * 60.0, -1.0, 1.0), clamp(0.50 + 0.50 * u, 0.1, 1.0) * (0.65 + 0.35 * r), rnd(vec2(c, 9.0), 303.0), 1.0);
        }
    }
    return vec4(0.0);
}
vec4 blossom(vec2 q) {
    vec4 sum = vec4(0.0);
    vec2 m, tip;
    if (listAt(q, 3).y < 0.5) return sum;
    for (int g = 0; g < 5 && sum.a < 0.98; g++) {
        float s = 0.0105, k = 600.0 + float(g) * 13.0;
        vec2 slip = vec2(5.1, 2.3) * float(g), cell = floor(q / s + slip);
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            vec2 c = cell + vec2(i, j), at = (c + 0.5 + 0.8 * (vec2(rnd(c, 2.0 + k), rnd(c, 3.0 + k)) - 0.5) - slip) * s;
            float size = 0.0046 + 0.0026 * rnd(c, 1.0 + k), l = length(q - at) / size;
            if (l > 1.2) continue;
            float d = thick(at, 3, m, tip);
            if (d < 0.85 * rnd(c, 4.0 + k) - 0.16) continue;
            float w = atan(q.y - at.y, q.x - at.x) + 6.28 * rnd(c, 5.0 + k), petal = 0.80 + 0.20 * cos(5.0 * w), cover = smoothstep(petal + PX / size, petal - PX / size, l), light_ = clamp(tip.x * (0.70 + 0.30 * m.y + 0.14 * l) + 0.10, 0.05, 1.0) * mix(1.0, 0.55, float(g) / 4.0);
            vec4 one = vec4(l < 0.22 ? 1.0 : 0.46 + 0.44 * clamp(0.6 * tip.y + 0.4 * m.x + 0.4 * (rnd(c, 8.0 + k) - 0.5), -1.0, 1.0), light_, rnd(c, 7.0 + k), cover);
            sum += (1.0 - sum.a) * vec4(one.rgb * one.a, one.a);
        }
    }
    return vec4(sum.rgb / max(sum.a, 1e-4), sum.a);
}
vec4 fruit(vec2 q) {
    vec2 m, tip;
    float s = 0.040;
    vec4 sum = vec4(0.0);
    if (listAt(q, 3).y < 0.5) return sum;
    for (int g = 0; g < 2; g++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
        vec2 slip = vec2(1.7, 4.3) * float(g), c = floor(q / s + slip) + vec2(i, j);
        float k = 1200.0 + float(g) * 13.0, r = 0.0046 + 0.0036 * rnd(c, 3.0 + k);
        vec2 at = (c + 0.5 + 0.7 * (vec2(rnd(c, 1.0 + k), rnd(c, 2.0 + k)) - 0.5) - slip) * s, o = (q - at) / r;
        if (length(o) > 1.3 || rnd(c, 4.0 + k) > 0.5 || thick(at, 3, m, tip) < 0.05) continue;
        float cover = smoothstep(1.0 + PX / r, 1.0 - PX / r, length(o + vec2(0.0, 0.12 * smoothstep(0.5, 0.0, abs(o.x)) * step(0.0, o.y))));
        vec4 one = vec4(0.5 + 0.5 * clamp(o.x, -1.0, 1.0), clamp(0.55 + 0.45 * o.y, 0.1, 1.0) * mix(0.5, 1.0, tip.x), rnd(c, 5.0 + k), cover);
        sum += (1.0 - sum.a) * vec4(one.rgb * one.a, one.a);
    }
    return vec4(sum.rgb / max(sum.a, 1e-4), sum.a);
}
// The fir of the landscape, 15 m high.
const float HIGH = 15.0;
Leaf firAt(vec2 q) { Leaf L; L.hit = false; L.z = -1e3; L.n = vec3(0.0, -1.0, 0.0); L.ao = 1.0; L.thin = 0.0; L.tint = vec3(1.0); float k = float(tree_) + own * 0.37; fir(q * HIGH + vec2(0.0, 0.1), 0.95 * HIGH, HIGH * mix(0.155, 0.215, hash(k + 5.5)), k * 13.7 + 2.5, L); return L; }
vec4 firs_(vec2 q, int layer) {
    Leaf L = firAt(q);
    if (!L.hit || q.y < 0.0) return vec4(0.0);
    float own_ = hash(floor(vec2(q.x * 60.0, q.y * 110.0)));
    if (layer == 3) return vec4(0.5 + 0.5 * clamp(normalize(L.n).x, -1.0, 1.0), clamp(L.ao * (0.75 + 0.35 * normalize(L.n).z), 0.02, 1.0), clamp(0.25 + 0.5 * own_ + 0.25 * L.thin, 0.0, 1.0), 1.0);
    // Snow lies on the boughs: where the place above is the sky, or a bough that is farther away. Under it there is the dark.
    float lump = noise(vec3(q * 42.0, 9.0)), high = (0.16 + 0.34 * lump) / HIGH, on = 0.0;
    for (int k = 1; k <= 3; k++) { Leaf A = firAt(q + vec2(0.0, high * float(k) / 3.0)); if (!A.hit || A.z < L.z - 0.12) on = 1.0; }
    // The upper side of a bough is the one that looks up.
    on = max(on * step(0.30, noise(vec3(q * vec2(26.0, 60.0), 4.0)) + 0.40 * L.ao), step(0.50, normalize(L.n).z + 0.5 * (lump - 0.5) + 0.15 * (L.ao - 0.4)));
    return on * vec4(0.5 + 0.5 * clamp(normalize(L.n).x, -1.0, 1.0), clamp(0.45 + 0.65 * L.ao, 0.1, 1.0), 0.1 + 0.8 * lump, 1.0);
}
vec4 light(Ray ray) {
    vec2 at = ray.direction.xz / ray.direction.y * 1000.0, cells = vec2((at.x + ${(LAYERS * CELL[0]) / 2}.0) / ${CELL[0]}.0, (${(TREES * CELL[1]) / 2}.0 - at.y) / ${CELL[1]}.0), cell = floor(cells), f = fract(cells);
    if (cell.x < 0.0 || cell.x > ${LAYERS - 1}.5 || cell.y < 0.0 || cell.y > ${TREES - 1}.5) return vec4(0.0);
    // A margin, so that no size of the picture has two cells in one place.
    if (f.x < 0.012 || f.x > 0.988 || f.y < 0.006 || f.y > 0.997) return vec4(0.0);
    vec2 q = vec2((f.x - 0.5) * 0.8, 0.97 - f.y);
    int layer = int(cell.x);
    tree_ = int(cell.y);
    vec4 c = layer == 0 ? wood(q, false) : firs > 0.5 && (layer == 1 || layer == 3) ? firs_(q, layer) : layer == 1 ? wood(q, true) : firs > 0.5 ? vec4(0.0) : layer < 5 ? leaves(q, layer - 2) : layer == 5 ? blossom(q) : fruit(q);
    if (layer == 4) { vec4 g = grass(q); if (g.a > 0.0) c = g; }
    return c;
}
`
