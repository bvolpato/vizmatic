import { describe, expect, it } from 'vitest'
import { signs, type Sign, type SignsOptions } from '../src/parts'
import { turnOf } from '../src/parts/glass'
import { treeOf } from '../src/parts/signs'
import { compileFilm, film, shader, type ImageOp, type ShaderNumbers, type ShaderPart } from '../src/stage'
import type { ShaderData } from '../src/stage/gpu-shader'

const read = <T>(value: unknown, time: number): T => (typeof value === 'function' ? value(time) : value) as T
/** The font of the words is that of a film. */
async function made(options: SignsOptions): Promise<ShaderPart> { let part: ShaderPart; await compileFilm(film({ width: 64, height: 36 }, (s) => { part = signs(options); s.wait(1) })); return part! }
const rowOf = (part: ShaderPart, time = 0) => (i: number, k: number) => [...read<ShaderNumbers>(part.textures!.table, time).array.subarray((i * 11 + k) * 4, (i * 11 + k) * 4 + 4)] as [number, number, number, number]
const treeAt = (part: ShaderPart, time = 0) => { const { array } = read<ShaderNumbers>(part.textures!.tree, time), many = rowOf(part, time)(256, 0)[1]; return Array.from({ length: many }, (_, i) => ({ low: [...array.subarray(i * 8, i * 8 + 3)], skip: array[i * 8 + 3]!, high: [...array.subarray(i * 8 + 4, i * 8 + 7)], leaf: array[i * 8 + 7]! })) }
const random = (n: number) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x) }

describe('signs', () => {
    it('have their place, turn, form, size, material, word and light', async () => {
        const part = await made({ words: ['MAY', 'JUNE', '31 days'], at: [[1, 2, 3], { at: [0, 0, 1], size: [0.6, 0.04, 0.3], scale: 2, form: 'sheet', bend: 0.1, word: 'JUNE', line: '31 days', material: 'slate', lit: 0.5, show: 0.25, turn: 0.4, mark: 'cross', marked: 0.5 }, { at: [5, 0, 0], form: 'ball', word: ' ' }] }), row = rowOf(part)
        expect(row(0, 1)).toEqual([1, 2, 3, 0])
        expect(row(0, 6)).toEqual([0.25, expect.closeTo(0.01, 6), expect.closeTo(0.1, 6), 0])
        expect(row(0, 2)[3]).toBe(-1)
        expect([row(1, 1)[3], row(2, 1)[3]]).toEqual([1, 2])
        expect(row(1, 6)).toEqual([0.6, 0.04, 0.3, 0.2].map((v) => expect.closeTo(v, 6)))
        expect([row(1, 0)[3], row(1, 2)[3], row(1, 7)[3], row(1, 8)[3], row(1, 9)[2]]).toEqual([0.25, 1, 3, 0.5, 2])
        expect(row(1, 10).slice(1, 3)).toEqual([2, 0.5])
        row(1, 4).forEach((v, k) => expect(v).toBeCloseTo(turnOf({ turn: 0.4 })[k]!, 6))
        expect(row(2, 2)[3]).toBe(-1)
        // Dark words on light paper, and light ones on slate.
        expect(row(0, 7)[0]).toBeGreaterThan(0.7)
        expect(row(0, 8)[0]).toBeLessThan(0.02)
        expect(row(1, 7)[0]).toBeLessThan(0.1)
        expect(row(1, 8)[0]).toBeGreaterThan(0.6)
        expect(typeof part.textures!.table).toBe('object')
        expect(part.uniforms?.moment).toBeUndefined()
        expect(Object.keys((await made({})).textures!).sort()).toEqual(['table', 'tree'])
    })

    it('have letters of one size in one form, that of the longest word, or each as large as fits', async () => {
        const list: Sign[] = [{ at: [0, 0, 0], word: 'MAY' }, { at: [1, 0, 0], word: 'SEPTEMBER' }, { at: [2, 0, 0], word: 'MAY', size: [1, 0.02, 0.4] }, { at: [3, 0, 0], word: 'MAY', cap: 0.03 }, { at: [4, 0, 0], word: 'MAY', mark: 'check' }, { at: [5, 0, 0], word: 'SEPTEMBER', mark: 'check' }, { at: [6, 0, 0], word: 'MAY', scale: 2 }], words = ['MAY', 'SEPTEMBER']
        const cap = async (more: Partial<SignsOptions> = {}, places = list) => { const row = rowOf(await made({ words, at: places, ...more })); return places.map((_, i) => row(i, 9)[0]) }
        const [may, september, large, own, marked, longMarked, twice] = await cap(), each = await cap({ same: false })
        expect(may).toBeCloseTo(september!, 9)
        expect(large).toBeGreaterThan(1.5 * may!)
        expect(own).toBeCloseTo(0.03, 6)
        // A mark takes room: a word that has no room beside it is smaller, and it is to the left.
        expect(marked).toBeCloseTo(may!, 9)
        expect(longMarked).toBeLessThan(0.9 * may!)
        expect(rowOf(await made({ words, at: list }))(4, 10)[3]).toBeLessThan(-0.02)
        expect(twice).toBeCloseTo(2 * may!, 6)
        expect(each[0]).toBeGreaterThan(1.3 * each[1]!)
        expect(each[1]).toBeCloseTo(september!, 9)
        // One that is hidden counts, so that letters do not jump when a long word comes.
        expect((await cap({}, [{ at: [0, 0, 0], word: 'MAY' }, { at: [0, 0, 0], word: 'SEPTEMBER', show: 0 }]))[0]).toBeCloseTo(may!, 9)
        expect((await cap({}, [{ at: [0, 0, 0], word: 'MAY' }]))[0]).toBeGreaterThan(1.3 * may!)
        // With a line under it, a word is smaller and higher.
        const both = rowOf(await made({ words: ['MAY', '31 days'], at: { at: [0, 0, 0], word: 'MAY', line: '31 days' } })), alone = rowOf(await made({ words: ['MAY'], at: { at: [0, 0, 0], word: 'MAY' } }))
        expect(both(0, 9)[0]).toBeLessThan(alone(0, 9)[0])
        expect(both(0, 9)[1]).toBeGreaterThan(0.01)
        expect(both(0, 10)[0]).toBeLessThan(-0.02)
        expect(both(0, 9)[3]).toBeLessThan(both(0, 9)[0])
    })

    it('have the places of a moment before and after, the short way around, and no others', async () => {
        const part = await made({ at: (t) => [{ at: [t, 0, 0], roll: 40 * t }, { at: [0, 0, 5] }] }), row = rowOf(part, 2)
        expect([0, 1, 2].map((k) => row(0, k)[0])).toEqual([2 - 1 / 60, 2, 2 + 1 / 60].map((v) => expect.closeTo(v, 5)))
        for (const [k, t] of [[3, 2 - 1 / 60], [4, 2], [5, 2 + 1 / 60]] as const) { const q = turnOf({ roll: 40 * t }), dot = q.reduce((sum, v, n) => sum + v * row(0, k)[n]!, 0); expect(Math.abs(dot), String(k)).toBeCloseTo(1, 5) }
        for (const k of [3, 5]) expect(row(0, k).reduce((sum, v, n) => sum + v * row(0, 4)[n]!, 0)).toBeGreaterThan(0)
        expect(row(256, 0)[0]).toBe(2)
        expect(read(part.uniforms!.moment, 2.01)).toBe(2.01)
        expect(rowOf(part, 0)(0, 0)[0]).toBe(0)
        // The same table for the same time, and another one for another time.
        expect(read(part.textures!.table, 1)).toBe(read(part.textures!.table, 1))
        expect(read(part.textures!.table, 1)).not.toBe(read(part.textures!.table, 1.5))
    })

    it('are in boxes that hold all of them while the shutter is open, and that a ray goes through as if it asked each one', async () => {
        const at = (t: number): Sign[] => Array.from({ length: 60 }, (_, i) => ({ at: [6 * random(i) - 3 + t, 6 * random(i + 100) - 3, 4 * random(i + 200)], size: [0.2 + random(i + 300), 0.05, 0.2 + 0.4 * random(i + 400)], roll: 5 * t + i, turn: 3 * t * random(i), form: (['box', 'sheet', 'ball', 'post'] as const)[i % 4], ...(i % 4 === 1 ? { bend: 0.1 } : {}), ...(i === 7 ? { show: 0 } : i === 8 ? { scale: 0 } : {}) })), part = await made({ at }), tree = treeAt(part, 1), leaves = tree.filter(({ leaf }) => leaf >= 0)
        expect(leaves.map(({ leaf }) => leaf).sort((a, b) => a - b)).toEqual(Array.from({ length: 60 }, (_, i) => i).filter((i) => i !== 7 && i !== 8))
        for (const { low, high, leaf } of leaves) for (const u of [-1, -0.5, 0, 0.5, 1]) {
            const one = at(1 + u / 60)[leaf]!, [x, y, z, w] = turnOf(one), half = one.size!.map((v) => v / 2) as [number, number, number], r = one.form === 'ball' ? [half[0] / 1.7321, half[0] / 1.7321, half[0] / 1.7321] : one.form === 'post' ? [half[0] / 1.4142, half[0] / 1.4142, half[2]] : half
            for (let c = 0; c < 8; c++) {
                const p = r.map((v, k) => (c >> k & 1 ? v : -v)) as [number, number, number], t = [y * p[2] - z * p[1] + w * p[0], z * p[0] - x * p[2] + w * p[1], x * p[1] - y * p[0] + w * p[2]] as const, q = [p[0] + 2 * (y * t[2] - z * t[1]), p[1] + 2 * (z * t[0] - x * t[2]), p[2] + 2 * (x * t[1] - y * t[0])]
                q.forEach((v, k) => { expect(v + one.at[k]!, `${leaf} ${u} ${k}`).toBeGreaterThan(low[k]! - 1e-4); expect(v + one.at[k]!, `${leaf} ${u} ${k}`).toBeLessThan(high[k]! + 1e-4) })
            }
        }
        const hits = (o: number[], d: number[], { low, high }: { low: number[]; high: number[] }) => { let a = 0, b = 1e9; for (let k = 0; k < 3; k++) { const s = (low[k]! - o[k]!) / d[k]!, e = (high[k]! - o[k]!) / d[k]!; a = Math.max(a, Math.min(s, e)); b = Math.min(b, Math.max(s, e)) } return a <= b }
        let visits = 0
        for (let n = 0; n < 300; n++) {
            const o = [8 * random(n) - 4, -9, 4 * random(n + 7)], d = [random(n + 1) - 0.5, 1, 0.4 * (random(n + 2) - 0.5)], found: number[] = []
            for (let i = 0; i < tree.length;) { visits++; const one = tree[i]!; if (!hits(o, d, one)) { expect(one.skip).toBeGreaterThan(i); i = one.skip; continue } if (one.leaf >= 0) found.push(one.leaf); i++ }
            expect(found.sort((a, b) => a - b)).toEqual(leaves.filter((one) => hits(o, d, one)).map(({ leaf }) => leaf).sort((a, b) => a - b))
        }
        // That is less than half of what asking each one is.
        expect(visits / 300).toBeLessThan(29)
        const [[low, high]] = read<[[number[], number[]]]>(part.bounds, 1) as unknown as [[number[], number[]]]
        for (const one of leaves) [0, 1, 2].forEach((k) => { expect(one.low[k]).toBeGreaterThanOrEqual(low[k]! - 1e-5); expect(one.high[k]).toBeLessThanOrEqual(high[k]! + 1e-5) })
        expect(treeOf([]).length).toBe(0)
        expect(treeAt(await made({ at: { at: [0, 0, 0], show: 0 } })).length).toBe(0)
    })

    it('leaves a gap between descenders and accents on adjacent lines', async () => {
        const part = await made({ words: ['g', 'É'], size: [3, 0.1, 1], at: { at: [0, 0, 0], word: 'g', line: 'É' } })
        const sheet = part.textures!.say as import('../src/stage').ShaderWords
        const y = (i: number) => {
            const first = sheet.parts[7 * i]! * 4, count = sheet.parts[7 * i + 1]! * 4
            return sheet.segments.slice(first, first + count).filter((_, j) => j % 2 === 1)
        }
        const row = rowOf(part), [cap, center, , small] = row(0, 9)
        expect(center + cap * Math.min(...y(0)) - row(0, 10)[0] - small * Math.max(...y(1))).toBeGreaterThan(0.02)
    })

    it('keeps rotating corners inside the bounds between shutter samples', async () => {
        const part = await made({ at: (t) => ({ at: [0, 0, 0], size: [2, 0.1, 2], roll: 30 * Math.PI * (t - 1) }) })
        const [[low, high]] = read<[[number[], number[]]]>(part.bounds, 1)
        for (const axis of [0, 2]) {
            expect(low[axis]).toBeLessThanOrEqual(-Math.SQRT2)
            expect(high[axis]).toBeGreaterThanOrEqual(Math.SQRT2)
        }
    })

    it('say what to give', async () => {
        for (const [options, says] of [
            [{ wrong: 1 }, 'signs: there is no option wrong. The options are words, at'], [{ words: 'MAY' }, /signs: words is "MAY". Give all words/], [{ words: ['MAY'], at: { at: [0, 0, 0], word: 'JUNE' } }, /signs: word of sign 0 is "JUNE", and words has "MAY". Give all words of the part: words: \["JUNE"\]/], [{ at: { at: [0, 0, 0], line: 'a' } }, /line of sign 0 is "a", and words has none/],
            [{ size: [1, 2] }, /signs: size is \[1,2\]. Give how wide, deep and high/], [{ at: { at: [0, 0, 0], size: [0, 1, 1] } }, /size of sign 0 is \[0,1,1\]/], [{ form: 'cube' }, /form is "cube". Give 'box'/], [{ material: 'gold' }, /material is "gold"/], [{ at: { at: [0, 0, 0], material: 'gold' } }, /material of sign 0 is "gold"/], [{ same: 1 }, /signs: same is 1. Give true or false/],
            [{ at: { at: [0, 0, 0], mark: 'dot' } }, /mark of sign 0 is "dot". Give 'check' or 'cross'/], [{ at: { at: [0, 0, 0], show: 2 } }, /show of sign 0 is 2/], [{ at: { at: [0, 0, 0], colour: 1 } }, /at has no colour/], [{ at: Array.from({ length: 257 }, () => [0, 0, 0]) }, /signs: there are 257 of them, and one part has room for 256/], [{ color: 3 }, /color is 3/], [{ at: { at: [0, 0, 0], ink: 3 } }, /ink of sign 0 is 3/],
        ] as const) await expect(made(options as never), JSON.stringify(options).slice(0, 80)).rejects.toThrow(says)
        await expect(made({ at: (t) => Array.from({ length: t > 1 ? 300 : 1 }, () => [0, 0, 0] as const) }).then((part) => read(part.textures!.table, 2))).rejects.toThrow('there are 300 of them at 2.00 s')
    })

    it('can say how much of a light a thing with a formula hides, and how dark it is near it, and older things are as ever', async () => {
        const world: ShaderPart = { name: 'room', kind: 'world', glsl: 'vec3 env(vec3 p, vec3 d, float rough) { return vec3(0.1); }\nvec3 toSun(vec3 p) { return vec3(0.0, 0.0, 1.0); }\nvec3 sun(vec3 p) { return vec3(1.0); }\nvec3 fill(vec3 p, vec3 n) { return vec3(0.2); }' }, thing = (more: string): ShaderPart => ({ name: 'ball', kind: 'thing', bound: 1, glsl: `bool meet(Ray r, inout Hit h) { return false; }\nSurface skin(vec3 p, float id, inout vec3 n) { return surface(vec3(0.5), 0.9); }\n${more}` })
        const glslOf = async (...parts: ShaderPart[]) => { const compiled = await compileFilm(film({ width: 320, height: 180, fps: 30 }, (s) => { s.add(shader({ camera: { eye: [0, -8, 1], target: [0, 0, 1] }, parts: [world, ...parts] })); s.wait(1) })); return (compiled.frame(0).ops.find((one): one is ImageOp => one.kind === 'image' && !!one.image.gpu)!.image.gpu!.data as ShaderData).glsl }
        const plain = await glslOf(thing('')), hooks = await glslOf(thing('float shadowRay(Ray r, float far, float soft) { return 0.5; }\nfloat darkNear(vec3 p, vec3 n, float reach) { return 0.1; }')), others = await glslOf(thing('float shadowRay(vec3 p) { return 0.5; }\nfloat darkNear(float x) { return x; }'))
        expect(hooks).toContain('return 1.0 - clamp(ball_shadowRay(r, e, soft), 0.0, 1.0);')
        expect(hooks).toContain('dark = max(dark, ball_vzDark(p, n, reach));')
        for (const one of [plain, others]) { expect(one).not.toContain('clamp(ball_shadowRay'); expect(one).not.toContain('ball_vzDark(') }
        expect(await glslOf(await made({}))).toContain('dark = max(dark, signs_vzDark(p, n, reach));')
    })
})
