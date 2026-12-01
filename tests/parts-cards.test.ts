import { describe, expect, it } from 'vitest'
import { cards, farWorld, splinters, type CardsOptions } from '../src/parts'
import { dressAt, groundOf } from '../src/parts/cards'
import { binsOf, grow, TREE_KINDS } from '../src/parts/cards-trees'
import { compileFilm, film, rect, shader, type ImageOp, type ShaderNumbers, type ShaderPart } from '../src/stage'
import type { ShaderData } from '../src/stage/gpu-shader'
import { drawExamplePlates } from '../src/stage/plates'

const read = <T>(value: unknown, time: number): T => (typeof value === 'function' ? value(time) : value) as T
/** A part is made in a film, where a sheet can be a drawing. */
async function inFilm<T>(make: () => T): Promise<T> { let made: T; await compileFilm(film({ width: 64, height: 36 }, (s) => { made = make(); s.wait(1) })); return made! }
const made = (options: Partial<CardsOptions> & Pick<CardsOptions, 'at'>) => inFilm(() => cards({ sheets: { apple: rect(1, 1), fir: rect(1, 1) }, ...options }))
const rowsOf = (part: ShaderPart, time = 0) => { const { array } = read<ShaderNumbers>(part.textures!.place, time); return (i: number) => [0, 1, 2, 3].map((k) => [...array.subarray((i * 4 + k) * 4, (i * 4 + k) * 4 + 4)]) as [number[], number[], number[], number[]] }

describe('cards', () => {
    it('have their place, height, kind, season, presence and light, each one a little different', async () => {
        const part = await made({ high: 3, season: 0.5, at: [[1, 2, 0.5], { at: [4, 0, 0], high: 7, kind: 'fir', season: 0.02, show: 0.25, lit: 2 }, { at: [6, 0, 0], kind: 'apple', season: { snow: 0.3, bloom: 0.6 } }, [9, 0, 0]] }), row = rowsOf(part)
        expect(row(0)[0].slice(0, 3)).toEqual([1, 2, 0.5])
        expect(Math.abs(row(0)[0][3]! / 3 - 1)).toBeLessThan(0.14)
        expect(row(0)[0][3]).not.toBe(row(3)[0][3])
        // In turn, the first one is of the first sheet, and so is the third one.
        expect([0, 1, 2, 3].map((i) => Math.floor(row(i)[1][0]!))).toEqual([0, 1, 0, 1])
        expect(row(1)[0][3]).toBe(7)
        expect(row(1)[1].slice(2)).toEqual([0.25, 2])
        expect(row(1)[2]).toEqual([expect.closeTo(1, 1), 1, 0, 0])
        // What a season by hand leaves out is that of the part.
        expect(row(2)[2].map((v) => Number(v.toFixed(3)))).toEqual([0.3, 1, 0.6, dressAt(0.5, 'apple').fruit].map((v) => Number(v.toFixed(3))))
        for (const i of [0, 1, 2, 3]) expect(row(i)[1][1]! % 2).toBeCloseTo(dressAt(i === 1 ? 0.02 : 0.5, i === 1 || i === 3 ? 'fir' : 'apple').hue, 5)
        const many = await made({ at: cards.grove({ n: 300, radius: 60 }) }), all = Array.from({ length: 300 }, (_, i) => rowsOf(many)(i))
        // All trees of a sheet, both ways round, and of other shapes.
        expect(new Set(all.map(([, a]) => `${Math.floor((a[0]! % 1) * 3)} ${a[1]! > 1.5}`)).size).toBe(6)
        const spread = (k: number) => Math.max(...all.map((one) => one[3][k]!)) - Math.min(...all.map((one) => one[3][k]!))
        expect([0, 1, 2, 3].map(spread).every((v) => v > 0.1)).toBe(true)
        expect(rowsOf(await made({ vary: 0, at: [[0, 0, 0]], high: 3 }))(0)[3]).toEqual([0, 1, 1, 1])
        expect(rowsOf(await made({ vary: 0, at: [[0, 0, 0]], high: 3 }))(0)[0][3]).toBe(3)
    })

    it('move, and have a season, as functions of the time, and stand still without', async () => {
        const part = await made({ at: (t) => [[t, 0, 0], ...(t > 1 ? [[0, 5, 0] as const] : [])], season: (t) => 0.5 * t }), still = await made({ at: [[0, 0, 0]] })
        expect(rowsOf(part, 2)(0)[0][0]).toBe(2)
        expect(rowsOf(part, 0)(0)[2][1]).toBe(0)
        expect(rowsOf(part, 1)(0)[2][1]).toBe(1)
        const cells = (t: number) => { const { array } = read<ShaderNumbers>(part.textures!.grid, t); return [...array].filter((v, k) => k % 2 === 0 && v === 1).length }
        expect(cells(2)).toBeGreaterThan(0)
        expect(typeof still.textures!.place).toBe('object')
        expect(still.glsl).not.toMatch(/\btime\b/)
        expect((await made({ at: [[0, 0, 0]], wind: 1 })).glsl).toMatch(/\btime\b/)
        expect((await made({ at: [[0, 0, 0]], lamps: [{ at: [0, 0, 1], color: '#ffffff', reach: 3 }] })).lights).toEqual([{ at: [0, 0, 1], color: '#ffffff', reach: 3 }])
    })

    it('are in all cells of the ground that they can come over, however they turn, and in no far one', () => {
        const list = cards.grove({ n: 200, radius: 30 }).map(([x, y, z], i) => ({ x, y, z, h: 1 + (i % 7) })), { cells, frame: [x0, y0, , side, cols, rows] } = groundOf(list, 0.5, 1) as { cells: number[][]; frame: [number, number, number, number, number, number, number, number] }
        for (let n = 0; n < 4000; n++) {
            const i = n % 200, c = list[i]!, a = n * 2.399, r = 0.4999 * c.h * ((n * 0.618) % 1), x = Math.floor((c.x + r * Math.cos(a) - x0) / side), y = Math.floor((c.y + r * Math.sin(a) - y0) / side)
            expect(x >= 0 && y >= 0 && x < cols && y < rows, String(i)).toBe(true)
            expect(cells[y * cols + x], String(i)).toContain(i)
        }
        cells.forEach((cell, k) => cell.forEach((i) => expect(Math.hypot((k % cols + 0.5) * side + x0 - list[i]!.x, (Math.floor(k / cols) + 0.5) * side + y0 - list[i]!.y)).toBeLessThan(0.5 * list[i]!.h + 0.71 * side)))
    })

    it('have a year: snow, blossom, leaves, fruit and red leaves, with no jump at its end', () => {
        expect(dressAt(0, 'apple')).toEqual({ snow: 1, leaf: 0, bloom: 0, fruit: 0, hue: 0 })
        expect(dressAt(0.25, 'apple').bloom).toBe(1)
        expect(dressAt(0.5, 'apple')).toMatchObject({ snow: 0, leaf: 1, bloom: 0 })
        expect(dressAt(0.7, 'apple').fruit).toBe(1)
        expect(dressAt(0.86, 'oak')).toMatchObject({ hue: 1, bloom: 0, fruit: 0 })
        expect([0, 0.3, 0.6, 0.9].map((u) => dressAt(u, 'fir').leaf)).toEqual([1, 1, 1, 1])
        expect(dressAt(0.25, 'oak').bloom).toBe(0)
        for (const key of ['snow', 'leaf', 'bloom', 'fruit'] as const) for (let u = -0.5; u < 1.5; u += 0.002) expect(Math.abs(dressAt(u, 'apple')[key] - dressAt(u + 0.002, 'apple')[key]), `${key} ${u}`).toBeLessThan(0.05)
        expect(dressAt(1.3, 'apple')).toEqual(dressAt(0.3, 'apple'))
        expect(dressAt(-0.7, 'apple').leaf).toBeCloseTo(dressAt(0.3, 'apple').leaf, 9)
    })

    it('stand in a ring, in rows, or all over a round with room between them', () => {
        const ring = cards.ring({ n: 40, radius: 6, middle: [1, 2, 3] }), open = cards.ring({ n: 40, radius: 6, open: 1 })
        for (const [x, y, z] of ring) { expect(Math.hypot(x - 1, y - 2)).toBeCloseTo(6, 9); expect(z).toBe(3) }
        // It begins in front and goes to the right.
        expect(ring[0]![0]).toBeGreaterThan(1)
        expect(ring[0]![1]).toBeLessThan(-3)
        expect(Math.min(...open.map(([x, y]) => Math.abs(Math.atan2(x, -y))))).toBeGreaterThan(0.5)
        const rows = cards.row({ n: [5, 3], gap: [2, 4], at: [1, 1, 0], jitter: 0 })
        expect(rows.length).toBe(15)
        expect([rows[0], rows[4], rows[14]]).toEqual([[-3, 1, 0], [5, 1, 0], [5, 9, 0]])
        expect(cards.row({ n: 3, gap: 2, jitter: 0 }).map(([x]) => x)).toEqual([-2, 0, 2])
        const grove = cards.grove({ n: 120, radius: 20, clear: 6 })
        for (const [x, y] of grove) { expect(Math.hypot(x, y)).toBeLessThan(20); expect(Math.hypot(x, y)).toBeGreaterThan(6) }
        // One of them alone would be much nearer to another one.
        expect(grove.reduce((m, [x, y], i) => Math.min(m, ...grove.slice(i + 1).map(([a, b]) => Math.hypot(a - x, b - y))), 99)).toBeGreaterThan(1.1)
    })

    it('say what to give', async () => {
        const ok = { at: [[0, 0, 0]] as const }
        for (const [options, says] of [
            [{ ...ok, wrong: 1 }, 'cards: there is no option wrong. The options are sheets'], [{ ...ok, sheets: {} }, /cards: sheets is \{\}. Give one to five sheets/], [{ at: 'here' }, /cards: at is "here". Give a list of places/], [{ at: [] }, /cards: at has 0 places. Give one to 1024/],
            [{ at: Array.from({ length: 1025 }, (_, i) => [i, 0, 0]) }, /at has 1025 places/], [{ at: [[0, 0]] }, /cards: card 0 is \[0,0\]. Give a place/], [{ at: [{ at: [0, 0, 0], colour: 1 }] }, /cards: card 0 has no colour. A card has at, high/], [{ at: [{ at: [0, 0, 0], kind: 'palm' }] }, /cards: kind of card 0 is "palm". The sheets are apple, fir/],
            [{ at: [{ at: [0, 0, 0], season: { leaves: 1 } }] }, /season of card 0 has no leaves. It has snow, leaf/], [{ at: [{ at: [0, 0, 0], season: { leaf: 2 } }] }, /leaf of card 0 is 2/], [{ ...ok, season: NaN }, /season is NaN/], [{ ...ok, high: 0 }, /high is 0/], [{ ...ok, lamps: [{ at: [0, 0, 0] }] }, /cards: lamp 0 is .*Give \{ at: \[0, 0, 3\]/],
            [{ ...ok, lamps: Array(9).fill({ at: [0, 0, 1], color: '#fff', reach: 1 }) }, /lamps is 9 lamps. Give up to 8/], [{ at: Array.from({ length: 61 }, (_, i) => [0.001 * i, 0, 0]) }, /cards: 61 of them are near \[.*\], and 60 have room/],
        ] as const) await expect(made(options as never), JSON.stringify(options).slice(0, 90)).rejects.toThrow(says)
        await expect(inFilm(() => read(cards({ sheets: { apple: rect(1, 1) }, at: (t) => (t > 1 ? [] : [[0, 0, 0]]) }).textures!.place, 2))).rejects.toThrow('at has 0 places at 2.00 s')
        expect(() => cards.trees({ kinds: ['palm'] as never })).toThrow(/cards.trees: kinds is "palm". Give 'apple'/)
        expect(() => cards.trees({ kinds: [] })).toThrow(/kinds is \[\]. Give one or more of apple/)
        expect(() => cards.trees({ kind: ['oak'] } as never)).toThrow('cards.trees: there is no option kind. The options are kinds, seed')
        for (const [name, make] of [['ring', () => cards.ring({ n: 3, radius: 2, centre: [1, 1, 0] } as never)], ['row', () => cards.row({ n: 3, gaps: 2 } as never)], ['grove', () => cards.grove({ n: 3, radius: 2, center: 1 } as never)]] as const) expect(make, name).toThrow(`cards.${name}: there is no option`)
        const { plates, from } = cards.trees({ kinds: ['oak', 'fir'] })
        expect(Object.keys(plates)).toEqual(['trees-oak', 'trees-fir'])
        expect(from('a/b/').sheets).toEqual({ oak: 'a/b/trees-oak.png', fir: 'a/b/trees-fir.png' })
        expect(String(from(new URL('file:///x/plates')).sheets.oak)).toBe('file:///x/plates/trees-oak.png')
        expect((await plates['trees-oak']!.compile()).width).toBe(3584)
        // The examples have the pictures that they are drawn with.
        for (const name of ['cards', 'farWorld']) expect(await drawExamplePlates(`catalog/examples/${name}.ts`, await import(`../catalog/examples/${name}.ts`), 'plates', { draw: false }), name).toEqual([])
    })

    it('ask for the haze of the world, where it has some, and take few textures', async () => {
        const world = (air: string): ShaderPart => ({ name: 'room', kind: 'world', glsl: `vec3 env(vec3 p, vec3 d, float rough) { return vec3(0.1); }\nvec3 toSun(vec3 p) { return vec3(0.0, 0.0, 1.0); }\nvec3 sun(vec3 p) { return vec3(1.0); }\nvec3 fill(vec3 p, vec3 n) { return vec3(0.2); }\n${air}` })
        const dataOf = async (make: () => ShaderPart[]) => { const compiled = await compileFilm(film({ width: 320, height: 180, fps: 30 }, (s) => { s.add(shader({ camera: { eye: [0, -8, 1], target: [0, 0, 1] }, parts: make() })); s.wait(1) })); return compiled.frame(0).ops.find((one): one is ImageOp => one.kind === 'image' && !!one.image.gpu)!.image.gpu!.data as ShaderData }
        const tree = () => cards({ sheets: { apple: rect(1, 1) }, at: [[0, 0, 0]], lamps: [{ at: [0, 0, 1], color: '#ffffff', reach: 3 }] }), hazy = await dataOf(() => [world('vec4 air(Ray r, float t) { return vec4(0.1); }'), tree()]), clear = await dataOf(() => [world(''), tree()]), none = await dataOf(() => [world(''), { name: 'mist', kind: 'air', glsl: 'vec4 through(Ray r, float t) { return vec4(worldFill(r.origin, UP), 0.5); }' }])
        expect(hazy.glsl).toContain('vec4 worldAir(Ray r, float t) { return room_air(r, t); }')
        expect(clear.glsl).toContain('vec4 worldAir(Ray r, float t) { return vec4(0.0, 0.0, 0.0, 1.0); }')
        expect(clear.glsl).not.toContain('worldEnv')
        expect(none.glsl).not.toContain('worldAir')
        // Two airs that can take light away share what there is of it. One has the same GLSL as ever.
        const two = await dataOf(() => [world(''), tree(), cards({ sheets: { apple: rect(1, 1) }, at: [[0, 0, 0]], name: 'more' })])
        expect(two.glsl).toContain('sunLeft_ *= ')
        expect(two.glsl).not.toContain('c += base * more_glowOn(h.p, n);')
        expect(clear.glsl).toContain('c += base * cards_glowOn(h.p, n);')
        expect(clear.glsl).not.toContain('sunLeft_')
        expect(clear.textures.map(({ name }) => name).sort()).toEqual(['cards_grid', 'cards_place', 'cards_sheet0'])
    })
})

describe('trees', () => {
    it('grow to one height in their cell, each one another one, the same each time', () => {
        for (const kind of TREE_KINDS) for (const seed of [1, 7, 30]) {
            const { boughs, tips } = grow(kind, seed), high = Math.max(...boughs.map((b) => b[6]!), ...tips.map((t) => t[2]!))
            expect(high, kind).toBeGreaterThan(0.8)
            expect(high, kind).toBeLessThan(0.96)
            for (const t of tips) { expect(Math.abs(t[0]!) + t[3]!, kind).toBeLessThan(0.392); expect(t[4], kind).toBeGreaterThan(0.1); expect(t[4], kind).toBeLessThanOrEqual(1) }
            // The near ones first, and each leaf at a bough.
            expect(boughs.map((b) => b[1]! + b[5]!).every((v, i, all) => i === 0 || v >= all[i - 1]! - 1e-9), kind).toBe(true)
            for (const t of tips.slice(0, 40)) expect(boughs.some((b) => Math.hypot(b[4]! - t[0]!, b[5]! - t[1]!, b[6]! - t[2]!) < 1e-6), kind).toBe(true)
            expect(grow(kind, seed)).toEqual({ boughs, tips })
            expect(tips.length > 150 || kind === 'fir', kind).toBe(true)
        }
        expect(grow('apple', 1).tips).not.toEqual(grow('apple', 2).tips)
        // The top sees the sky, and the inside does not.
        const { tips } = grow('oak', 3), top = [...tips].sort((a, b) => b[2]! - a[2]!), mean = (list: number[][]) => list.reduce((sum, t) => sum + t[4]!, 0) / list.length
        expect(mean(top.slice(0, 60))).toBeGreaterThan(mean(top.slice(-60)) + 0.4)
    })

    it('have lists of what is near each place of a cell', () => {
        const trees = [grow('apple', 1), grow('birch', 2)], bins = binsOf(trees), list = (tree: number, group: number, x: number, z: number) => { const k = (tree * 5 + group) * 500 + Math.floor((z + 0.03) * 25) * 20 + Math.floor((x + 0.4) / 0.8 * 20), [from, many] = [bins[2 * k]!, bins[2 * k + 1]!]; return Array.from({ length: many }, (_, j) => bins[2 * (from + j)]!) }
        let t0 = 0, b0 = 0
        trees.forEach(({ tips, boughs }, tree) => {
            tips.forEach((t, i) => { for (let a = 0; a < 6; a++) { const x = t[0]! + t[3]! * Math.cos(a), z = t[2]! + t[3]! * Math.sin(a), group = t[1]! > 0.045 ? 0 : t[1]! < -0.045 ? 2 : 1; for (const g of [0, 1, 2, 3]) { if (g === group || g === 3) expect(list(tree, g, x, z)).toContain(t0 + i); else expect(list(tree, g, x, z)).not.toContain(t0 + i) } } })
            boughs.slice(0, 300).forEach((b, i) => expect(list(tree, 4, (b[0]! + b[4]!) / 2, (b[2]! + b[6]!) / 2)).toContain(b0 + i))
            t0 += tips.length
            b0 += boughs.length
        })
    })
})

describe('what a pull request before left', () => {
    it('splinters: a piece of no size does not break, and the pieces of a fast fall do not stay in the air', () => {
        expect(() => splinters({ at: 1, of: (t) => ({ at: [0, 0, 1], scale: t > 0.5 ? 0 : 1 }) })).toThrow('splinters: scale of the piece is 0 at the blow, at 1.00 s')
        const part = (of: (t: number) => readonly [number, number, number]) => splinters({ of: (t) => ({ at: of(t), size: [1, 0.5, 0.1] }), at: 1, floor: 0, power: 0.2 }), high = (one: ShaderPart, t: number) => { const { array } = read<ShaderNumbers>(one.textures!.piece, t); return Math.max(...Array.from({ length: array[28]! }, (_, i) => array[(i * 8 + 6) * 4 + 2]!)) }
        const fall = part((t) => [0, 0, Math.max(0.05, 2 - 1.95 * t * t)]), drop = part((t) => [0, 0, Math.max(0.05, 4.05 - 4 * t)])
        for (const one of [fall, drop]) { expect(high(one, 1.15)).toBeGreaterThan(0.15); expect(high(one, 1.9)).toBeLessThan(0.15) }
        // In the air they go on with what pulls the piece.
        expect(high(part((t) => [0, 0, 9 - 4.9 * t * t]), 1.3)).toBeLessThan(0.95)
    })

    it('farWorld: the ground can be another one over the time', () => {
        const part = farWorld({ ground: (t) => (t < 1 ? '#000000' : '#ffffff') })
        expect(read(part.uniforms!.dust, 0.5)).toBe('#000000')
        expect(read(part.uniforms!.dust, 2)).toBe('#ffffff')
        expect(() => read(farWorld({ ground: (() => 7) as never }).uniforms!.dust, 2)).toThrow('farWorld: ground at 2.00 s is 7')
    })
})
