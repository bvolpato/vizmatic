import { describe, expect, it } from 'vitest'
import { cellsOf } from '../src/parts/splinters'
import { glass, splinters, sums, type GlassOptions, type SumBox } from '../src/parts'
import { compileFilm, film, linearColor, shader, type ImageOp, type ShaderNumbers, type ShaderPart } from '../src/stage'
import type { ShaderData } from '../src/stage/gpu-shader'

const read = <T>(value: unknown, time: number): T => (typeof value === 'function' ? value(time) : value) as T
const WORLD: ShaderPart = { name: 'room', kind: 'world', glsl: 'vec3 env(vec3 p, vec3 d, float rough) { return vec3(0.1); }\nvec3 toSun(vec3 p) { return vec3(0.0, 0.0, 1.0); }\nvec3 sun(vec3 p) { return vec3(1.0); }\nvec3 fill(vec3 p, vec3 n) { return vec3(0.2); }\nfloat meet(Ray r) { return -1.0; }\nSurface skin(vec3 p, float t, inout vec3 n) { return surface(vec3(0.5), 0.9); }' }
const AIR = 'vec4 through(Ray r, float t) { return vec4(0.0, 0.0, 0.0, 0.5); }'
const picture = async (parts: () => readonly ShaderPart[], times = [1], glsl?: string) => {
    const compiled = await compileFilm(film({ width: 320, height: 180, fps: 30 }, (s) => { s.add(shader({ camera: { eye: [0, -8, 1], target: [0, 0, 1] }, parts: parts(), ...(glsl ? { glsl } : {}) })); s.wait(9) }))
    return times.map((t) => compiled.frame(t).ops.find((one): one is ImageOp => one.kind === 'image' && !!one.image.gpu)!.image.gpu!)
}
const glslOf = async (...parts: ShaderPart[]) => ((await picture(() => [WORLD, ...parts]))[0]!.data as ShaderData).glsl

describe('air that colors what is behind it', () => {
    it('changes nothing in a picture whose air does not', async () => {
        const glsl = await glslOf({ name: 'mist', kind: 'air', glsl: AIR })
        expect(glsl).toContain('sum = vec4(sum.rgb + sum.a * a.rgb, sum.a * a.a)')
        expect(glsl).toContain('c = c * a.a + a.rgb;')
        expect(glsl).not.toMatch(/vzClear|worldEnv/)
        const asks = await glslOf({ name: 'mist', kind: 'air', glsl: 'vec4 through(Ray r, float t) { return vec4(worldFill(r.origin, UP), 0.5); }' })
        expect(asks).toContain('vec3 worldFill(vec3 p, vec3 n)')
        expect(asks).not.toContain('worldEnv')
    })

    it('can say what it leaves of each color, throw light on things, and ask what a mirror sees', async () => {
        const glsl = await glslOf({ name: 'mist', kind: 'air', glsl: AIR }, { name: 'pane', kind: 'air', glsl: `${AIR}\nvec3 clear(Ray r, float t) { return vec3(1.0, 0.0, 0.0); }\nvec3 glowOn(vec3 p, vec3 n) { return worldEnv(p, n, 0.1); }` })
        expect(glsl).toContain('vzClear *= a.a;')
        expect(glsl).toContain('vzClear *= pane_clear(r, t);')
        expect(glsl).toContain('c = c * vzClear + a.rgb;')
        expect(glsl).toContain('c += base * pane_glowOn(h.p, n);')
        expect(glsl).toContain('vec3 worldEnv(vec3 p, vec3 d, float rough) { return room_env(p, d, rough); }')
        // Air from before has functions of its own with these names.
        const old = await glslOf({ name: 'mist', kind: 'air', glsl: 'float clear(vec3 p) { return 1.0; }\nfloat glowOn(vec3 p) { return 0.5; }\nvec4 through(Ray r, float t) { return vec4(vec3(glowOn(r.origin)), clear(r.origin)); }' })
        expect(old).not.toMatch(/vzClear|mist_glowOn\(h\.p/)
        expect(old).toContain('c = c * a.a + a.rgb;')
        // A light of a film sees through all of it.
        const own = async (glsl: string) => ((await picture(() => [WORLD, { name: 'pane', kind: 'air', glsl: `${AIR}\nvec3 clear(Ray r, float t) { return vec3(1.0, 0.0, 0.0); }` }], [1], glsl))[0]!.data as ShaderData).glsl
        expect(await own('vec3 light(Ray r) { return beyond(r, 1e4, vec3(0.5)); }')).toContain('return c * vzClear + a.rgb;')
        expect(await own('vec3 light(Ray r) { return vec3(0.5); }')).not.toContain('beyond')
        // A film from before has things of its own with this name.
        for (const glsl of ['const float beyond = 0.5;\nvec3 light(Ray r) { return vec3(beyond); }', 'vec3 beyond(Ray r, float t, vec3 c) { return c; }\nvec3 light(Ray r) { return beyond(r, 1.0, vec3(0.5)); }', '#define beyond(x) (x)\nvec3 light(Ray r) { return vec3(beyond(0.5)); }', 'vec3 light(Ray r) { float beyond = 0.5; return vec3(beyond); }']) { const made = await own(glsl); expect(made).not.toContain('as it is seen through all air'); expect(made).toContain(glsl.split('\n')[0]) }
        // Words that say more about the same arguments.
        for (const [a, b] of [['const Ray r', 'const float t'], ['Ray r', 'highp float t'], ['in Ray r', 'const in highp float t']]) { const made = await glslOf({ name: 'pane', kind: 'air', glsl: `${AIR}\nvec3 clear(${a}, ${b}) { return vec3(1.0, 0.0, 0.0); }\nvec3 glowOn(const vec3 p, highp vec3 n) { return p; }` }); for (const part of ['vzClear *= pane_clear(r, t)', 'base * pane_glowOn(h.p, n)']) expect(made.includes(part), `${a}, ${b}: ${part}`).toBe(true) }
    })
})

describe('glass', () => {
    it('has each piece with its size, its color, its light and what is in it', () => {
        const part = glass({ size: [2, 1, 4], color: '#ff0000', at: (t) => [{ at: [1, 2, 3], scale: 0.5, lit: t, fill: 0.25, run: 0.5 }, { at: [0, 0, 0], size: [1, 1, 1], cells: ['#00ff00', -1], show: 0.5 }] })
        const { array, size } = read<ShaderNumbers>(part.textures!.piece, 3), row = (i: number, k: number) => [...array.subarray((i * size[0]! + k) * 4, (i * size[0]! + k) * 4 + 4)]
        expect(row(0, 0)).toEqual([1, 2, 3, 1])
        expect(row(0, 2)).toEqual([0.5, 0.25, 1, 0.5])
        expect(row(0, 3)).toEqual([3, 0.25, 0.5, -1])
        expect(row(1, 0)[3]).toBe(0.5)
        expect(row(1, 4)[3]).toBe(2)
        expect([...read<ShaderNumbers>(part.textures!.core_, 3).array.subarray(16 * 4, 16 * 4 + 3)]).toEqual([...linearColor('#00ff00').slice(0, 3)].map(Math.fround))
        // How many there are is beside the pieces, and not a value that a shutter asks for at another time.
        expect(row(0, 7)[0]).toBe(2)
        expect(part.uniforms).not.toHaveProperty('count')
        const fewer = glass({ at: (t) => Array.from({ length: t < 1 ? 3 : 1 }, (_, i) => [i, 0, 0] as const) }), many = [0.9, 1.1].map((t) => read<ShaderNumbers>(fewer.textures!.piece, t).array[28])
        expect(many).toEqual([3, 1])
        const ring = glass({ shape: 'ring', size: [2, 0.25, 0.5] }), half = [...read<ShaderNumbers>(ring.textures!.piece, 0).array.subarray(8, 12)]
        expect(half).toEqual([1, 0.75, 0.25, 0.25])
    })

    it('is drawn one time where nothing moves', async () => {
        const keys = async (at: GlassOptions['at']) => (await picture(() => [WORLD, glass({ at })], [1, 2])).map(({ key }) => key)
        const [a, b] = await keys({ at: [0, 0, 1], lit: 1, fill: 0.5 }), [c, d] = await keys((t) => ({ at: [0, 0, 1], lit: t, fill: 0.5 }))
        expect(a).toBe(b)
        expect(c).not.toBe(d)
    })

    it('takes a word only from its list, and says what to give', async () => {
        const of = (options: GlassOptions) => () => { const part = glass(options); read(part.textures!.piece, 0) }
        await compileFilm(film((s) => {
            // Its font is there after this.
            glass({ words: ['A'] })
            expect(of({ at: { at: [0, 0, 0], word: 'B' }, words: ['A'] })).toThrow('glass: word of piece 0 is "B", and words has "A". Give all words of the part: words: ["B"]')
            expect(of({ at: { at: [0, 0, 0], bare: true }, words: ['A'] })).toThrow('piece 0 is bare, and it has no word')
            // A bare word has no level, because it has no glass.
            expect(read<ShaderNumbers>(glass({ words: ['A'], at: { at: [0, 0, 0], bare: true, word: 'A' } }).textures!.piece, 0).array[13]).toBe(-1)
            s.wait(1)
        }))
        expect(of({ shape: 'ring', words: ['A'] })).toThrow('a ring has no words')
        expect(of({ at: { at: [0, 0, 0], size: [1, 0, 1] } })).toThrow('glass: size of piece 0 is [1,0,1]. Give three numbers over 0: how wide, deep and high it is')
        expect(of({ shape: 'ring', size: [1, 0.5, 1] })).toThrow('The wall of a ring is thinner than half of its width')
        expect(of({ at: { at: [0, 0, 0], fill: 1.2 } })).toThrow(/fill of piece 0 is 1\.2. Give a number from 0 to 1/)
        expect(of({ at: { at: [0, 0, 0], cells: [1, NaN] } })).toThrow('cell 1 of piece 0 is NaN')
        expect(of({ at: { at: [0, 0, 0], cells: Array(17).fill(1) } })).toThrow('Give up to 16 colors or numbers')
        expect(of({ at: Array.from({ length: 65 }, () => [0, 0, 0] as const) })).toThrow('glass: there are 65 pieces at 0.00 s, and one part has room for 64. Give a second part')
    })
})

describe('splinters', () => {
    const inside = (planes: readonly number[][], p: readonly number[]) => planes.every(([x, y, z, w]) => x! * p[0]! + y! * p[1]! + z! * p[2]! < w! + 1e-9)
    const random = (n: number) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x) }

    it('are the piece: each place of it is in one of them, with many small ones at the blow', () => {
        for (const [ring, half, blow] of [[false, [0.65, 0.045, 0.4], [-0.2, -0.1, 0.05]], [false, [0.3, 0.25, 0.3], [0.1, -0.3, 0.2]], [true, [0.5, 0.37, 0.16], [0.25, -0.5, 0]]] as const) {
            const cells = cellsOf(ring, half, blow, 120, 1), counts = [0, 0, 0]
            for (let n = 0; n < 4000; n++) {
                const a = 2 * Math.PI * random(3 * n), d = Math.sqrt(half[1] ** 2 + (half[0] ** 2 - half[1] ** 2) * random(3 * n + 1)), p = ring ? [d * Math.cos(a), d * Math.sin(a), half[2] * (2 * random(3 * n + 2) - 1)] : half.map((v, k) => v * (2 * random(3 * n + k) - 1))
                counts[Math.min(2, cells.filter(({ planes }) => inside(planes, p)).length)]!++
            }
            // A few places at the edge of two are in both.
            expect(counts[0], `${ring} ${half}`).toBe(0)
            expect(counts[2]! / 4000, `${ring} ${half}`).toBeLessThan(0.025)
            const bySize = [...cells].sort((x, y) => x.reach - y.reach), far = (list: typeof cells) => list.reduce((sum, { middle }) => sum + Math.hypot(...middle.map((v, k) => v - blow[k]!)), 0) / list.length
            expect(cells.length).toBeGreaterThan(80)
            expect(bySize.at(-1)!.reach / bySize[Math.floor(bySize.length / 10)]!.reach).toBeGreaterThan(3.5)
            expect(far(bySize.slice(0, 30))).toBeLessThan(0.85 * far(bySize.slice(-30)))
        }
    })

    it('are whole before and after, with cracks that run, widen and close', () => {
        const part = splinters({ of: { at: [1, 2, 3], size: [1, 0.1, 0.6] }, at: 2, crack: 0.5, back: 5, backSeconds: 1, many: 60 }), state = (t: number) => [...read<ShaderNumbers>(part.textures!.piece, t).array.subarray(28, 32)], [count] = state(3)
        expect(count).toBeGreaterThan(40)
        expect(state(1.4)).toEqual([0, 0, 1, 0])
        expect(state(1.7)[0]).toBe(0)
        expect(state(1.7)[1]).toBeGreaterThan(0.2)
        expect(state(1.7)[1]).toBeLessThan(0.9)
        // The last three frames: the cracks widen while the whole goes over into its pieces.
        const last = [1.91, 1.95, 1.99].map(state)
        last.forEach(([n, crack]) => expect([n, crack]).toEqual([count, 1]))
        expect(last.map(([, , , gaps]) => gaps!)).toEqual([...last.map(([, , , gaps]) => gaps!)].sort((a, b) => a - b))
        for (const [, , whole, gaps] of last) expect(whole! + gaps!).toBeCloseTo(1, 5)
        expect(state(2.1).slice(0, 3)).toEqual([count, 1, 0])
        expect(state(5.99)[2]).toBeGreaterThan(0.9)
        expect(state(6.01).slice(0, 3)).toEqual([0, expect.closeTo(1, 1), 1])
        expect(state(6.6)).toEqual([0, 0, 1, 0])
    })

    it('fly from the blow, the small ones faster, lie down on their wide side on the floor, and come home', () => {
        const part = splinters({ of: (t) => ({ at: [t > 4 ? 0.5 : 0, 0, 0.5], size: [1.3, 0.09, 0.8] }), at: 1, back: 5, backSeconds: 1, many: 100, floor: 0, from: [0, -0.2, 0.5], seed: 3 }), at = (t: number) => read<ShaderNumbers>(part.textures!.piece, t).array, row = (t: number, i: number, k: number) => [...at(t).subarray((i * 8 + k) * 4, (i * 8 + k) * 4 + 4)]
        const n = at(2)[28]!, all = Array.from({ length: n }, (_, i) => i), way = (i: number, t: number) => Math.hypot(...[0, 1, 2].map((k) => row(t, i, 6)[k]! - row(1, i, 6)[k]!)), sizes = all.map((i) => row(2, i, 6)[3]!), order = [...all].sort((a, b) => sizes[a]! - sizes[b]!), mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length
        expect(mean(order.slice(0, 20).map((i) => way(i, 1.1)))).toBeGreaterThan(2.4 * mean(order.slice(-20).map((i) => way(i, 1.1))))
        const turnedBy = (i: number, t: number) => 2 * Math.acos(Math.min(1, Math.abs(row(t, i, 1)[3]!)))
        expect(mean(order.slice(0, 20).map((i) => turnedBy(i, 1.08)))).toBeGreaterThan(1.5 * mean(order.slice(-20).map((i) => turnedBy(i, 1.08))))
        // The wide side of a plate looks along y, and on the floor it looks up or down.
        for (const i of all) { const [x, y, z, w] = row(4.4, i, 1) as [number, number, number, number], up = Math.abs(2 * (y * z + w * x)); expect(row(4.4, i, 6)[2], String(i)).toBeGreaterThan(0); expect(row(4.4, i, 6)[2], String(i)).toBeLessThan(0.2); expect(up, String(i)).toBeGreaterThan(0.98) }
        // At the end each one is where it was, in the piece as it is now.
        for (const i of all) { expect(row(5.999, i, 0)[0], String(i)).toBeCloseTo(0.5, 2); expect(row(5.999, i, 0)[2], String(i)).toBeCloseTo(0.5, 2); expect(turnedBy(i, 5.999), String(i)).toBeLessThan(0.02) }
    })

    const piecesOf = (part: ReturnType<typeof splinters>) => { const row = (t: number, i: number, k: number) => [...read<ShaderNumbers>(part.textures!.piece, t).array.subarray((i * 8 + k) * 4, (i * 8 + k) * 4 + 4)]; return { row, all: (t: number) => Array.from({ length: row(t, 0, 7)[0]! }, (_, i) => i) } }

    it('break where the piece is, with its turn and its speed, and come back to where it is then', () => {
        const { row, all } = piecesOf(splinters({ of: (t) => ({ at: [0.5 * t, 0, 2 - t], size: [1, 0.1, 0.6], turn: 0.4 * t }), at: 1, crack: 0.3, back: 4, backSeconds: 1, many: 60, power: 0, spin: 0, gravity: 0 })), WHOLE = 160
        // Before the blow and at the end they are where the whole is, which moves and turns.
        for (const [t, off] of [[0.93, 0.01], [0.99, 0.01], [4.9999, 0.001]] as const) for (const i of all(t)) {
            row(t, i, 0).slice(0, 3).forEach((v, k) => expect(Math.abs(v - row(t, WHOLE, 0)[k]!), `${t} ${i} ${k}`).toBeLessThan(off))
            row(t, i, 1).forEach((v, k) => expect(v, `${t} ${i} ${k}`).toBeCloseTo(row(t, WHOLE, 1)[k]!, 2))
        }
        // With no power, each one goes on as it was moved by the piece.
        for (const i of all(1.5)) {
            const a = row(1, i, 6), b = row(1.5, i, 6), r = [a[0]! - 0.5, a[1]!]
            ;[0.5 - 0.4 * r[1]!, 0.4 * r[0]!, -1].forEach((v, k) => expect((b[k]! - a[k]!) / 0.5, `${i} ${k}`).toBeCloseTo(v, 1))
            expect(2 * Math.atan2(row(1.5, i, 1)[2]!, row(1.5, i, 1)[3]!), String(i)).toBeCloseTo(0.6, 2)
        }
    })

    it('are stopped by the floor, also the ones that begin near it, and with no gravity', () => {
        for (const gravity of [1.2, 0]) {
            const { row, all } = piecesOf(splinters({ of: { at: [0, 0, 0.3], size: [0.6, 0.5, 0.6], turn: 0.5 }, at: 1, crack: 0.5, many: 110, floor: 0, from: [0.1, -0.3, 0.55], life: 20, gravity }))
            for (const t of [1.2, 1.6, 2.5, 5]) for (const i of all(t)) { expect(row(t, i, 6)[2], `${gravity} ${t} ${i}`).toBeGreaterThan(0); for (const k of [0, 1, 6]) expect(row(t, i, k).every(Number.isFinite), `${gravity} ${t} ${i} ${k}`).toBe(true) }
        }
        // What falls on the floor, and breaks there, is thrown back by it.
        const { row, all } = piecesOf(splinters({ of: (t) => ({ at: [0, 0, Math.max(0.05, 2 - 1.95 * t * t)], size: [1, 0.5, 0.1] }), at: 1, floor: 0 })), high = all(1.2).map((i) => row(1.2, i, 6)[2]!).sort((a, b) => a - b)
        expect(high[high.length >> 1]!).toBeGreaterThan(0.15)
        expect(high[high.length >> 1]!).toBeLessThan(0.45)
    })

    it('are as many as asked, each with a place in the piece', () => {
        for (const many of [4, 5, 10, 33, 70, 131, 160]) for (const [ring, half, blow] of [[false, [0.8, 0.05, 0.5], [0, 0, 0]], [false, [2, 0.05, 0.05], [1.9, 0, 0]], [false, [5, 0.01, 0.012], [0, 0, 0]], [false, [0.3, 0.25, 0.3], [0.1, -0.25, 0.2]], [true, [0.5, 0.37, 0.16], [0.37, 0, 0]], [true, [0.5, 0.49, 0.02], [0.49, 0, 0]]] as const) {
            const cells = cellsOf(ring, half, blow, many, 2)
            expect(cells.length, `${many} ${half}`).toBe(many)
            for (const { point: p, reach } of cells) { expect(reach, `${many} ${half}`).toBeGreaterThan(0); (ring ? [Math.hypot(p[0], p[1]) - half[0], Math.abs(p[2]) - half[2]] : p.map((v, k) => Math.abs(v) - half[k]!)).forEach((over) => expect(over, `${many} ${half} ${p}`).toBeLessThan(1e-6)) }
        }
        expect(piecesOf(splinters({ at: 1, many: 4 })).all(1.5).length).toBe(4)
    })

    it('fly as far from a blow before the piece, which cracks at its nearest place', () => {
        const far = (from: readonly [number, number, number]) => { const part = splinters({ of: { at: [0, 0, 1], size: [1, 0.1, 0.6] }, at: 1, from, gravity: 0 }), { row, all } = piecesOf(part), cuts = read<ShaderNumbers>(part.textures!.cuts, 0).array, list = all(1.4); return { way: list.reduce((sum, i) => sum + Math.hypot(...[0, 1, 2].map((k) => row(1.4, i, 6)[k]! - row(1, i, 6)[k]!)), 0) / list.length, blow: [...cuts.subarray((160 * 18 + 17) * 4, (160 * 18 + 17) * 4 + 3)] } }
        expect(far([0.1, -3, 1]).way).toBeGreaterThan(0.8 * far([0.1, -0.05, 1]).way)
        far([0.1, -3, 1]).blow.forEach((v, k) => expect(v).toBeCloseTo([0.1, -0.05, 0][k]!, 5))
        // The middle of a ring is in its wall.
        const ring = read<ShaderNumbers>(splinters({ shape: 'ring', of: [0, 0, 0], at: 1 }).textures!.cuts, 0).array.subarray((160 * 18 + 17) * 4, (160 * 18 + 17) * 4 + 3)
        expect(Math.hypot(ring[0]!, ring[1]!)).toBeCloseTo(0.38, 5)
    })

    it('go after their time without a way back, and say what to give', () => {
        const part = splinters({ at: 1, life: 2 }), show = (t: number) => read<ShaderNumbers>(part.textures!.piece, t).array[3]!
        expect([show(1.5), show(3.2)]).toEqual([1, 0])
        expect(() => splinters({} as never)).toThrow(/splinters: at is undefined/)
        expect(() => splinters({ at: 2, back: 1 })).toThrow(/splinters: back is 1/)
        expect(() => splinters({ at: 2, many: 500 })).toThrow(/many is 500. Give a number from 4 to 160/)
        expect(() => splinters({ at: 2, shape: 'ring', of: { at: [0, 0, 0], size: [1, 0.6, 1] } })).toThrow('splinters: size of the piece is [1,0.6,1]')
        for (const from of [[0, 0], 'here', [0, 0, NaN]]) expect(() => splinters({ at: 2, from: from as never })).toThrow(/splinters: from is .*Give a point \[x, y, z\]/)
        for (const of of [[0, 0], 'here', [[0, 0, 0], [1, 0, 0]], [{ at: [0, 0, 0] }, { at: [1, 0, 0] }], [], {}]) expect(() => splinters({ at: 2, of: of as never }), JSON.stringify(of)).toThrow(/splinters: of is .*Give one point \[x, y, z\], or one piece/)
        expect(() => splinters({ at: 2, of: { at: [0, 0, 0], wide: 1 } as never })).toThrow('splinters: the piece has no wide')
        expect(() => splinters({ at: 2, of: { at: [0, 0, 0], turn: 'left' } as never })).toThrow('splinters: turn of the piece is "left"')
        expect(() => read(splinters({ at: 2, of: (t) => (t < 3 ? [0, 0, 0] : [0, 0]) as never }).textures!.piece, 4)).toThrow('splinters: of at 4.00 s is [0,0]')
    })
})

describe('sums', () => {
    const of = (list: readonly SumBox[], value: number) => list.filter((one) => !one.edge && Math.abs(one.value - value) < 1e-9)
    const all = (list: readonly SumBox[]) => list.filter(({ edge }) => !edge)

    it('draw a product as the area of its sides, which is written when it is full, with a number at each side', () => {
        const m = sums({ unit: 0.5 })
        m.product(1.3, 6.6, { time: 1, seconds: 2, is: 8.6 })
        expect(m.boxes(0.9)).toEqual([])
        const sides = m.boxes(1.89).filter(({ edge }) => edge).map(({ w, h }) => Math.max(w, h)).sort((a, b) => a - b)
        expect(sides[0]).toBeCloseTo(0.65, 2)
        expect(sides[1]).toBeCloseTo(3.3, 2)
        for (const t of [2, 2.4, 2.9]) { const [one] = of(m.boxes(t), 8.58); expect(one!.h).toBeCloseTo(0.65, 9); expect(one!.w).toBeLessThan(3.3); expect([one!.word, one!.flows]).toEqual([undefined, true]) }
        const [full] = of(m.boxes(3), 8.58)
        expect(full!.w * full!.h).toBeCloseTo(8.58 * 0.25, 9)
        expect([full!.word, full!.flows]).toEqual(['8.6', false])
        expect(m.labels(3).map(({ word }) => word)).toEqual(['1.3', '6.6'])
        const [left, under] = m.labels(3)
        expect(left!.x + left!.w / 2).toBeLessThan(full!.x)
        expect(under!.z + under!.h / 2).toBeLessThan(full!.z)
        expect(m.words).toEqual(['8.6', '1.3', '6.6'])
        // All of it as glass, with the words bare.
        expect(m.pieces(5).map(({ word, bare }) => [word, bare ?? false])).toEqual([['8.6', false], ['1.3', true], ['6.6', true]])
    })

    it('keep the area while it is poured and shared, and the length while it is joined', () => {
        const m = sums({ unit: 1 }), a = m.product(2, 6, { time: 0, seconds: 1 })
        m.pour(a, { time: 1, seconds: 1, wide: 3 })
        for (let t = 1; t <= 2; t += 0.1) { const [one] = all(m.boxes(t)); expect(one!.w * one!.h).toBeCloseTo(12, 9) }
        expect(all(m.boxes(2))[0]!.w).toBeCloseTo(3, 9)
        expect(m.labels(1.5)).toEqual([])
        m.share(a, [60, 30, 10], { time: 2, seconds: 1, of: 100, gap: 0.5 })
        for (let t = 2; t <= 3.2; t += 0.1) expect(all(m.boxes(t)).reduce((sum, { w, h }) => sum + w * h, 0), String(t)).toBeCloseTo(12, 9)
        expect(all(m.boxes(3.2)).map(({ word, value }) => [word, value])).toEqual([['60 %', 7.2], ['30 %', 3.6], ['10 %', 1.2]].map(([w, v]) => [w, expect.closeTo(v as number, 9)]))
        // The parts begin where the whole was.
        expect(all(m.boxes(2)).map(({ x }) => x)).toEqual([0, 1.8, 2.7].map((x) => expect.closeTo(x, 6)))
        const n = sums({ unit: 1 }), bars = [2, 3, 4].map((v, i) => n.bar(v, { time: 0, seconds: 0.5, at: [i, i] }))
        n.join(bars, { time: 1, seconds: 1.5, is: 9, at: [0, 0] })
        for (let t = 1; t < 2.6; t += 0.1) expect(all(n.boxes(t)).reduce((sum, { w }) => sum + w, 0), String(t)).toBeCloseTo(9, 9)
        // One lands after the other, and the sum is there when the last one has landed.
        expect(all(n.boxes(2)).map(({ x, z }) => [x, z])).toEqual([[0, 0], [2, 0], [2, 2]].map((p) => p.map((v) => expect.closeTo(v, 9))))
        expect(all(n.boxes(2.49)).map(({ word }) => word)).toEqual(['2', '3', '4'])
        expect(all(n.boxes(2.5)).map(({ word, w }) => [word, w])).toEqual([['9', 9]])
    })

    it('take an end away, lay one thing on another, and fill a glass', () => {
        const m = sums({ unit: 1 }), a = m.product(2, 5, { time: 0, seconds: 1 }), b = m.product(1, 4, { time: 0, seconds: 1, at: [9, 0] })
        expect(m.take(a, b, { time: 1, seconds: 1, is: 6 }).value).toBe(6)
        // What is taken away gets the form of the end, with its own area, and has its number.
        for (let t = 1; t < 1.55; t += 0.05) { const [one] = of(m.boxes(t), 4); expect(one!.w * one!.h).toBeCloseTo(4, 9); expect(one!.word).toBe('4') }
        expect(of(m.boxes(1.5), 10)[0]!.word).toBe('10')
        const [left] = of(m.boxes(2), 6)
        expect([left!.w, left!.h, left!.word]).toEqual([3, 2, '6'])
        expect(of(m.boxes(2), 4)).toEqual([])
        const n = sums({ unit: 1 }), long = n.bar(7, { time: 0 }), short = n.bar(5, { time: 0, at: [0, 2] }), rest = n.compare(long, short, { time: 1, seconds: 1, is: 2 })
        expect(rest.value).toBe(2)
        const [over] = of(n.boxes(3), 2)
        expect([over!.x, over!.w, over!.word]).toEqual([5, 2, '2'])
        const c = sums()
        c.percent(99.1, { time: 0, seconds: 1 })
        c.percent(3, { time: 0, seconds: 1, of: 4 })
        expect(c.boxes(1).map(({ fill, word }) => [fill, word])).toEqual([[0.991, '99.1 %'], [0.75, '3 / 4']])
        expect(c.boxes(0)).toEqual([])
        expect(c.boxes(0.1)[0]!.fill).toBeLessThan(0.1)
        const late = sums()
        late.percent(99.14, { time: 5, is: 99.1 })
        expect(late.boxes(4.9)).toEqual([])
        expect(late.boxes(6)[0]!.word).toBe('99.1 %')
    })

    it('stop at a number that is not true, with the true one', () => {
        const m = sums(), a = m.product(1.3, 6.6, { time: 0, seconds: 1, is: 8.6 }), b = m.product(1, 0.6, { time: 0, seconds: 1 }), p = { time: 2 }, bar = (v: number, more = {}) => m.bar(v, { time: 0, ...more })
        expect(() => m.product(1.3, 6.6, { time: 0, is: 8.7 })).toThrow('sums: 1.3 × 6.6 is 8.58, and not 8.7. What is drawn is 8.58')
        expect(() => m.product(1.3, 6.6, { time: 0, is: 9 })).not.toThrow()
        expect(() => m.join([bar(6), bar(7)], { ...p, is: 14 })).toThrow('sums: 6 + 7 is 13, and not 14')
        expect(() => m.take(b, a, p)).toThrow(/0\.6 − 8\.6 is -7\.98, and less than nothing cannot be drawn/)
        expect(() => m.percent(5, { ...p, of: 4 })).toThrow('sums: 5 of 4 is more than all of it')
        expect(() => m.percent(3, { ...p, of: 4, is: 75 })).toThrow('3 of 4 is 3, and not 75')
        expect(() => m.compare(bar(6), bar(4), { ...p, is: 3 })).toThrow('sums: 6 − 4 is 2, and not 3')
        expect(() => m.pour(bar(6), { ...p, wide: 2 })).toThrow('pour has 6, which is no area. Give an area')
        // Nothing is left to pour.
        const all = m.product(2, 3, { time: 0 }), off = m.product(2, 3, { time: 0 })
        m.take(all, off, { time: 2, seconds: 1 })
        expect(() => m.pour(all, { time: 4, wide: 2 })).toThrow('pour has 6 − 6 = 0, and there is nothing to pour')
        for (let t = 0; t < 8; t += 0.25) for (const { at, size } of m.pieces(t)) expect([...at, ...size ?? []].every(Number.isFinite)).toBe(true)
    })

    it('have all digits of a large number, and all places of a small one', () => {
        const m = sums({ unit: 1e-6 })
        m.product(4096, 4096, { time: 0 })
        m.join([m.bar(1234567, { time: 0 }), m.bar(1, { time: 0 })], { time: 1 })
        m.product(1234567, 7654321, { time: 0 })
        expect(m.words).toEqual(['16777216', '4096', '1234567', '1', '1234568', '9449772114007', '7654321'])
        expect(() => m.product(4096, 4096, { time: 0, is: 16777217 })).toThrow('sums: 4096 × 4096 is 16777216, and not 16777217. What is drawn is 16777216')
        expect(() => m.product(4096, 4096, { time: 0, is: 16777200 })).toThrow('is 16777216, and not 16777200')
        expect(() => m.product(0.5, 0.5, { time: 0, is: 1e-7 })).toThrow('sums: 0.5 × 0.5 is 0.25, and not 0.0000001')
        expect(() => m.product(0.5, 0.5, { time: 0, is: 0 })).toThrow('is 0.25, and not 0')
        // Nobody reads twelve digits, so a film says how many are written.
        expect(() => m.bar(1 / 3, { time: 0 })).toThrow('0.333333333333, which is too long to read. Give is, with the digits that are written')
        expect(() => m.bar(1 / 3, { time: 0, is: 0.333 })).not.toThrow()
        // Where there is no is, the message says what to do, and that works.
        expect(() => m.product(Math.SQRT2, 2, { time: 0, is: 2.83 })).toThrow('a side of 1.41421356237 × 2 is 1.41421356237, which is too long to read. Give it as it is written, such as 1.41')
        expect(() => m.product(1.41, 2, { time: 0, is: 2.82 })).not.toThrow()
        const soft = (parts: number[], more = {}) => () => { const s = sums(); s.share(s.bar(1, { time: 0 }), parts, { time: 1, ...more }) }
        expect(soft([2 / 3, 1 / 3])).toThrow('a part of share is 0.666666666667, which is too long to read. Give all parts as they are written, such as 0.667, with rounded: true')
        expect(soft([0.667, 0.333], { rounded: true })).not.toThrow()
        expect(() => m.percent(1, { time: 0, of: Math.PI })).toThrow('the whole of percent is 3.14159265359, which is too long to read. Give it as it is written')
        // What a machine makes of it is not what is written.
        const n = sums(), c = n.bar(0.3, { time: 0 })
        n.take(c, n.bar(0.1, { time: 0 }), { time: 1 })
        expect(n.take(c, n.bar(0.2, { time: 0 }), { time: 2 }).value).toBe(0)
        expect(n.words).toEqual(['0.3', '0.1', '0.2', '0'])
        n.join([n.bar(0.1, { time: 0 }), n.bar(0.2, { time: 0 })], { time: 1 })
        expect(n.words).toHaveLength(4)
    })

    it('share the whole, in the numbers and in what is written', () => {
        const of = (whole: number, parts: number[], more = {}) => () => { const m = sums(); return m.share(m.bar(whole, { time: 0 }), parts, { time: 1, ...more }) }
        expect(of(10, [5, 4])).toThrow('sums: 5 + 4 is 9, and the whole is 10. Give parts that are the whole, or of: 100 for percents')
        expect(of(2, [1, 2])).toThrow('1 + 2 is 3, and the whole is 2')
        expect(of(10, [61, 24, 16], { of: 100 })).toThrow('61 + 24 + 16 is 101, and the whole is 100')
        expect(of(0.4, [1e-7, 2e-7])).toThrow('0.0000001 + 0.0000002 is 0.0000003, and the whole is 0.4')
        // Numbers that are rounded: half of the last digit for each, and one in all.
        expect(of(10, [33.3, 33.3, 33.3], { of: 100 })).toThrow('is 99.9')
        for (const parts of [[33.3, 33.3, 33.3], [61, 24, 16]]) expect(of(10, parts, { of: 100, rounded: true })).not.toThrow()
        expect(of(10, [33.3, 33.3, 33.2], { of: 100, rounded: true })).toThrow('33.3 + 33.3 + 33.2 is 99.8 with the numbers that are written, and 100 is more than rounding away from it')
        expect(of(10, [10, 10, 10, 10, 10, 10, 10, 10, 10, 8], { of: 100, rounded: true })).toThrow('more than rounding')
        // Each part is drawn up to half of its last digit as large as it says, and all of them are the whole.
        for (const [whole, parts, more] of [[10, [33.3, 33.3, 33.3], { of: 100 }], [10, [61, 24, 16], { of: 100 }], [100, [33.3, 33, 33.2], {}]] as const) {
            const m = sums({ unit: 1 }), drawn = m.share(m.bar(whole, { time: 0 }), parts, { time: 1, gap: 0, rounded: true, ...more }).map(({ value }) => value * ('of' in more ? more.of / whole : 1))
            expect(drawn.reduce((a, b) => a + b, 0)).toBeCloseTo('of' in more ? 100 : whole, 9)
            drawn.forEach((v, i) => expect(Math.abs(v - parts[i]!), `${parts[i]}`).toBeLessThanOrEqual(0.5 * 10 ** -(String(parts[i]).split('.')[1]?.length ?? 0) + 1e-9))
            expect(m.boxes(2).reduce((sum, { w }) => sum + w, 0)).toBeCloseTo(whole, 9)
        }
        expect(of(0.4, [0.1, 1], { rounded: true })).toThrow('more than rounding')
        expect(of(10, [5, 5], { is: 10 })).toThrow('share has no is, because each part is its own number')
        // The whole as it is written counts too.
        const m = sums(), a = m.product(1.3, 6.6, { time: 0, is: 8.6 })
        expect(() => m.share(a, [5, 3.58], { time: 1 })).toThrow('5 + 3.58 is 8.58 with the numbers that are written, and 8.6 would stand beside them')
    })

    it('join, take and compare numbers of one kind, each one time', () => {
        const flood = () => { const m = sums({ unit: 1 }); return { m, parts: m.share(m.product(2, 6, { time: 0 }), [60, 30, 10], { time: 1, of: 100 }) } }
        // 60 % and 30 % are 90 %, and not 10.8 of 12.
        const { m, parts } = flood()
        m.join(parts.slice(0, 2), { time: 3, seconds: 1, is: 90 })
        expect(m.boxes(5).filter(({ edge }) => !edge).map(({ word, value }) => [word, value])).toEqual([['10 %', expect.closeTo(1.2, 9)], ['90 %', expect.closeTo(10.8, 9)]])
        const other = flood()
        other.m.compare(other.parts[0]!, other.parts[1]!, { time: 3, seconds: 1 })
        expect(other.m.words).toContain('30 %')
        expect(() => other.m.join([other.parts[2]!, other.m.product(2, 1, { time: 0 })], { time: 8 })).toThrow('10 + 2 has 10 % and 2, which are numbers of two things')
        const n = sums(), glasses = [n.percent(60, { time: 0 }), n.percent(60, { time: 0 })], a = n.bar(5, { time: 0 }), b = n.bar(3, { time: 0 })
        for (const step of ['join', 'take', 'compare'] as const) expect(() => (step === 'join' ? n.join(glasses, { time: 2 }) : n[step](glasses[0]!, glasses[1]!, { time: 2 })), step).toThrow('which is a glass that fills. Give lengths or areas')
        expect(() => n.join([a, a], { time: 2 })).toThrow('5 + 5 has the same one two times, and there is only one of it')
        expect(() => n.take(a, n.bar(3, { time: 0, high: 0.9 }), { time: 2 })).toThrow('5 and 3, which are not equally high')
        expect(() => n.join([a, n.product(3, 1, { time: 0 })], { time: 2 })).toThrow('5, which is a length, and 3 × 1, which is an area')
        // One that is in a step is not free before its end.
        n.compare(a, b, { time: 2, seconds: 2 })
        expect(() => n.join([a, n.bar(1, { time: 0 })], { time: 2.1 })).toThrow('5 is whole at 4.4 s')
        // A step that stops changes nothing.
        expect(n.boxes(1.9).map(({ word }) => word)).toContain('5')
        expect(() => n.bar(5, { time: 0, hight: 3 } as never)).toThrow('there is no option hight')
        expect(() => n.bar(5, { time: 0, at: ['a'] as never })).toThrow('at of 5 is ["a"]. Give two numbers')
        expect(() => sums({ at: [0, 0] as never })).toThrow('sums: at is [0,0]. Give three numbers')
        expect(() => n.percent(3, { time: 0, size: [0, 1] })).toThrow('the width of percent is 0')
    })

    it('have the value of what is drawn at each time', () => {
        const m = sums({ unit: 1 }), a = m.bar(10, { time: 0, seconds: 1 })
        m.take(a, m.bar(4, { time: 0, seconds: 1 }), { time: 5, seconds: 1 })
        for (const t of [2, 5.5]) { const one = m.boxes(t).find(({ word }) => word === '10')!; expect([one.w, one.value]).toEqual([10, 10]) }
        const left = m.boxes(7)[0]!
        expect([left.w, left.value, left.word]).toEqual([6, 6, '6'])
    })

    it('stop where the numbers that are written do not add up, and where a step is too early', () => {
        const written = (is: number, more = {}, write = true) => () => { const m = sums({ write }), a = m.product(2.6, 6.6, { time: 0, seconds: 1, is: 17.2 }), b = m.product(1, 2, { time: 0, seconds: 1 }); m.take(a, b, { time: 1, is, ...more }) }
        expect(written(15.2)).not.toThrow()
        expect(written(15.16)).toThrow('sums: 17.2 − 2 is 15.2 with the numbers that are written, and 15.16 would stand beside them. Give all of them with the same digits, or rounded: true')
        expect(written(15.16, {}, false)).not.toThrow()
        expect(written(15.16, { rounded: true })).not.toThrow()
        const m = sums(), a = m.bar(6, { time: 1 }), b = m.bar(7, { time: 1 })
        expect(() => m.join([a, b], { time: 1.5 })).toThrow('6 + 7 is at 1.5 s, and 6 is whole at 1.8 s. Give a later time')
        m.join([a, b], { time: 2 })
        expect(() => m.compare(a, b, { time: 4 })).toThrow('compare is at 4 s, and 6 is gone at 2.8 s')
        expect(() => m.compare(m.bar(1, { time: 0 }), sums().bar(6, { time: 0 }), { time: 4 })).toThrow('compare has something that is no number of these sums')
        expect(() => m.bar(0, { time: 1 })).toThrow('the number of bar is 0. Give a number over 0')
        expect(() => m.bar(1, {} as never)).toThrow(/the time of 1 is undefined/)
    })
})
