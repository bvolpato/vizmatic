import { beforeAll, describe, expect, it } from 'vitest'
import { flyingDrops, overlay, stream, studio, swarm, type FlyingDropsOptions, type StreamOptions } from '../src/parts'
import { film, compileFilm, rect, shader, type ShaderPart, type ShaderPointsOptions } from '../src/stage'

type Vec3 = [number, number, number]
const read = <T>(value: unknown, time: number): T => (typeof value === 'function' ? value(time) : value) as T
/** The many of a part that are there at a time. */
function there(part: ShaderPart, group: string, time: number): { i: number; at: Vec3; tail: Vec3; light: Vec3; size: number }[] {
    const p = part.points![group] as ShaderPointsOptions, at = read<Float32Array>(p.at, time), tail = read<Float32Array>(p.tail ?? p.at, time), light = read<Float32Array>(p.color, time), size = read<Float32Array>(p.size, time), three = (list: Float32Array, i: number): Vec3 => [list[i * 3]!, list[i * 3 + 1]!, list[i * 3 + 2]!]
    for (const list of [at, tail, light, size]) expect(list.every(Number.isFinite)).toBe(true)
    return [...size].flatMap((s, i) => (s > 0 ? [{ i, at: three(at, i), tail: three(tail, i), light: three(light, i), size: s }] : []))
}
const far = (a: readonly number[], b: readonly number[]) => Math.hypot(...a.map((v, i) => v - b[i]!)), most = (list: readonly number[]) => list.reduce((a, b) => Math.max(a, b), -Infinity)
const all = (): Record<string, () => ShaderPart> => ({ stream: () => stream({ until: 2 }), swarm: () => swarm({ count: 400 }), ...Object.fromEntries((['embers', 'sparks', 'spray', 'crumbs', 'snow', 'motes'] as const).map((kind) => [kind, () => flyingDrops({ kind, count: 80, floor: -0.2 })])) })

/** A film loads the fonts. */
beforeAll(async () => { await compileFilm(film((s) => { s.add(shader({ camera: { eye: [0, -3, 1], target: [0, 0, 0] }, parts: [studio(), swarm()] })); s.wait(1) })) })

describe('the parts of many small things', () => {
    it('are the same at each time, in any order, and have as many at each time', () => {
        for (const [name, make] of Object.entries(all())) {
            const times = [0, 0.4, 1.3, 1.31, 2.5, 60], one = make(), two = make(), of = (part: ShaderPart, t: number) => Object.values(part.points!).map((p) => [p.at, p.tail ?? p.at, p.color, p.size].map((v) => [...read<Float32Array>(v, t)]))
            const first = times.map((t) => of(one, t)), back = [...times].reverse().map((t) => of(two, t)).reverse()
            expect(first, name).toEqual(back)
            for (const each of first) expect(each.map((group) => group.map((list) => list.length)), name).toEqual(first[0]!.map((group) => group.map((list) => list.length)))
        }
    })

    it('never jump from one frame to the next, so no tail goes over the picture', () => {
        for (const [name, make] of Object.entries(all())) for (const group of Object.keys(make().points!)) {
            if (group === 'lamps') continue
            const part = make()
            for (let t = 0; t < 4; t += 1 / 30) for (const { at, tail } of there(part, group, t)) expect(far(at, tail), `${name} ${group} at ${t}`).toBeLessThan(name === 'stream' ? 0.35 : 0.3)
        }
    })

    it('draw with no options, in a picture and over the stage', async () => {
        const compiled = await compileFilm(film({ width: 320, height: 180, fps: 10 }, (s) => {
            for (const make of [stream, swarm, flyingDrops]) { s.add(shader({ camera: { eye: [0, -3, 1], target: [0, 0, 0.2] }, parts: [studio(), make()] })); s.add(overlay(make())); s.add(overlay([make()], { over: 'light' })) }
            s.wait(1)
        }))
        expect(compiled.frame(0.5).ops.map((op) => (op.kind === 'image' ? op.blend : ''))).toEqual(['normal', 'screen', 'normal', 'normal', 'screen', 'normal', 'normal', 'screen', 'normal'])
    })
})

describe('stream', () => {
    const of = (options: StreamOptions = {}) => stream({ from: [0, 0, 0], to: [10, 0, 0], bow: 0, width: 1, at: 1, arrive: 3, ...options }), head = (part: ShaderPart, t: number) => most(there(part, 'threads', t).map(({ at }) => at[0]))

    it('leaves, arrives and ends when it says', () => {
        const part = of({ until: 5 })
        for (const t of [0, 0.99]) expect(Object.keys(part.points!).flatMap((group) => there(part, group, t))).toEqual([])
        expect(head(part, 1.2)).toBeLessThan(2)
        expect(head(part, 2)).toBeGreaterThan(4)
        expect(head(part, 2.7)).toBeLessThan(9.99)
        expect(head(part, 3)).toBeGreaterThan(9.8)
        // The light at its head is there at the time.
        expect(most(there(part, 'drops', 3).map(({ at }) => at[0]))).toBeGreaterThan(9.99)
        // The tail leaves, and then nothing is there.
        expect(Math.min(...there(part, 'threads', 4.9).map(({ tail }) => tail[0]))).toBeLessThan(0.01)
        expect(Math.min(...there(part, 'threads', 6).map(({ tail }) => tail[0]))).toBeGreaterThan(3)
        expect(Object.keys(part.points!).flatMap((group) => there(part, group, 8))).toEqual([])
    })

    it('is as wide as its amount, also one that changes', () => {
        const wide = (part: ShaderPart, t: number) => most(there(part, 'threads', t).filter(({ at }) => Math.abs(at[0] - 5) < 1).map(({ at }) => Math.hypot(at[1], at[2])))
        const one = wide(of(), 4), half = wide(of({ amount: 0.5 }), 4), grows = of({ amount: (t) => t / 4 })
        expect(one).toBeGreaterThan(0.4)
        expect(one).toBeLessThan(0.75)
        expect(half / one).toBeGreaterThan(0.38)
        expect(half / one).toBeLessThan(0.62)
        expect(wide(grows, 3.2)).toBeLessThan(0.95 * wide(grows, 4))
        expect(there(of({ amount: 0 }), 'threads', 4)).toEqual([])
    })

    it('has a band for each value: its color says the sign, and its light the size', () => {
        const lanes = there(of({ values: [-1, 0.25], colors: ['#0000ff', '#ff0000'], weave: 0 }), 'threads', 4), blue = lanes.filter(({ light }) => light[2] > 0), red = lanes.filter(({ light }) => light[0] > 0), mean = (list: typeof lanes, k: number) => list.reduce((sum, { light, size }) => sum + light[k]! * size, 0) / list.length
        expect(blue.length).toBe(red.length)
        expect(blue.length + red.length).toBe(lanes.length)
        expect(mean(red, 0)).toBeLessThan(0.6 * mean(blue, 2))
        // They lie side by side.
        expect(Math.abs(blue.reduce((sum, { at }) => sum + at[2], 0) / blue.length - red.reduce((sum, { at }) => sum + at[2], 0) / red.length)).toBeGreaterThan(0.2)
    })

    it('goes from many to one, from one to many by shares, and through a path', () => {
        const from = Array.from({ length: 40 }, (_, i): Vec3 => [0, 0, i]), many = there(of({ from, to: [10, 0, 20] }), 'threads', 3.2)
        for (let i = 0; i < 40; i++) expect(Math.min(...many.map(({ tail }) => far(tail, from[i]!))), `${i}`).toBeLessThan(0.5)
        expect(Math.min(...many.map(({ at }) => far(at, [10, 0, 20])))).toBeLessThan(0.1)
        const shares = there(of({ from: [0, 0, 0], to: [[10, 0, 0], [10, 0, 5], [10, 0, -5]], amount: [0.9, 0.1, 0] }), 'threads', 4), at = (z: number) => new Set(shares.filter(({ at: p }) => far(p, [10, 0, z]) < 0.4).map(({ i }) => i)).size
        expect(at(0)).toBeGreaterThan(2 * at(5))
        expect(at(5)).toBeGreaterThan(0)
        expect(at(-5)).toBe(0)
        const curve = there(stream({ path: [[0, 0, 0], [5, 0, 5], [10, 0, 0]], width: 0.1, at: 0, arrive: 1 }), 'threads', 2)
        expect(Math.min(...curve.map(({ at: p }) => far(p, [5, 0, 5])))).toBeLessThan(0.3)
        // Over the stage, y goes down.
        expect(Math.min(...there(stream({ from: [0, 0], to: [100, 80], bow: 0 }), 'threads', 2).map(({ at: p }) => far(p, [100, 0, -80])))).toBeLessThan(8)
    })

    it('stops at what cannot be', () => {
        for (const [options, said] of [
            [{ path: [[0, 0, 0], [1, 0, 0]], from: [0, 0, 0] }, /there is a path, and from or to/], [{ path: [[0, 0, 0]] }, /path is .* Give at least two points/], [{ from: [[0, 0, 0], [1, 0, 0]], to: [[0, 0, 1], [0, 0, 2], [0, 0, 3]] }, /2 points in from and 3 in to/],
            [{ from: [1, 0, 0], to: [1, 0, 0] }, /starts and ends at one point/], [{ at: 2, arrive: 1 }, /arrive is 1/], [{ amount: [1, 2] }, /amount has 2 numbers, and there is 1 way/], [{ values: [] }, /values is \[\]/], [{ values: [1], colors: ['#ff0000'] }, /colors has 1. Give two/], [{ colors: ['nope'] }, /colors has "nope", which is no color/], [{ to: 'x' }, /to is "x"/], [{ widht: 1 }, /there is no option widht/],
        ] as [never, RegExp][]) expect(() => stream(options)).toThrow(said)
    })
})

describe('flyingDrops', () => {
    const of = (options: FlyingDropsOptions, t: number) => there(flyingDrops(options), 'drops', t)

    it('fly off when it says, as far as it says, and each way', () => {
        for (const kind of ['sparks', 'spray'] as const) {
            expect(of({ kind, at: 2 }, 1.99)).toEqual([])
            expect(of({ kind, at: 2 }, 2.1).length).toBeGreaterThan(50)
            expect(of({ kind, at: 2 }, 4)).toEqual([])
            expect(of({ kind, at: [2, 5] }, 5.1).length).toBeGreaterThan(50)
        }
        const reach = (value: number) => most(of({ kind: 'sparks', reach: value }, 0.5).map(({ at }) => Math.hypot(...at)))
        expect(reach(2) / reach(1)).toBeCloseTo(2, 1)
        const way = of({ kind: 'sparks', way: [1, 0, 0] }, 0.1)
        expect(way.filter(({ at }) => at[0] > 0).length / way.length).toBeGreaterThan(0.9)
        // A fast one has a long tail.
        const list = of({ kind: 'sparks' }, 0.1).map(({ at, tail }) => [Math.hypot(...at), far(at, tail)] as const).sort((a, b) => a[0] - b[0])
        expect(list.at(-1)![1]).toBeGreaterThan(3 * list[5]![1])
    })

    it('jump on a floor, and never go under it', () => {
        let lies = 0
        for (let t = 0; t < 3; t += 0.1) for (const { at } of of({ kind: 'crumbs', from: [0, 0, 0.5], floor: 0.1 }, t)) { expect(at[2]).toBeGreaterThan(0.1 - 1e-6); if (at[2] < 0.1 + 1e-6) lies++ }
        expect(lies).toBeGreaterThan(20)
    })

    it('embers rise for ever, and end at a time', () => {
        for (const t of [2, 50, 500]) expect(of({ until: 600 }, t).length, `${t}`).toBeGreaterThan(40)
        expect(of({ until: 600 }, 605)).toEqual([])
        const mean = (list: ReturnType<typeof of>) => list.reduce((sum, { at }) => sum + at[2], 0) / list.length
        expect(mean(of({}, 5))).toBeGreaterThan(0.1)
        // They come from where the place is at that time.
        expect(mean(of({ from: (_, t) => [0, 0, 100 * Math.floor(t / 100)] }, 305))).toBeGreaterThan(300)
    })

    it('snow falls in its place, and stands still when its clock does', () => {
        const snow = flyingDrops({ kind: 'snow', from: [0, 0, 5], wide: [1, 2, 3], clock: (t) => Math.min(t, 4) }), a = there(snow, 'drops', 3.9), b = there(snow, 'drops', 4), c = there(snow, 'drops', 9)
        for (const { at } of b) expect(Math.abs(at[0]) < 1.2 && Math.abs(at[1]) < 2.2 && Math.abs(at[2] - 5) < 3.2).toBe(true)
        expect(b).toEqual(c)
        const falls = b.flatMap(({ i, at }) => { const before = a.find((one) => one.i === i); return before ? [before.at[2] - at[2]] : [] })
        expect(falls.filter((v) => v > 0).length / falls.length).toBeGreaterThan(0.9)
    })

    it('stops at what cannot be', () => {
        for (const [options, said] of [[{ kind: 'rain' }, /kind is "rain"/], [{ count: 1.5 }, /count is 1.5. Give a whole number/], [{ from: [1] }, /from is/], [{ way: [0, 0, 0] }, /way is 0, 0, 0/], [{ at: [] }, /at is an empty list/], [{ colour: '#fff' }, /there is no option colour/], [{ reach: -1 }, /reach is -1/]] as [never, RegExp][]) expect(() => flyingDrops(options)).toThrow(said)
        expect(() => there(flyingDrops({ clock: () => NaN }), 'drops', 1)).toThrow(/clock gives NaN at 1.00 s/)
        expect(() => overlay(studio())).toThrow(/part 0 is studio, a world. Give air/)
    })
})

describe('swarm', () => {
    it('fills a shape evenly, and goes to the next one with no jump', () => {
        const part = swarm({ count: 1000, stops: [{ shape: rect(2, 1, { stroke: null, fill: '#ffffff' }), size: 1, to: [0, 0, 5] }, { shape: rect(1, 3, { stroke: null, fill: '#ffffff' }), size: 3, to: [10, 0, 5], at: 4, leave: 2 }], swirl: 0.5 }), at = (t: number) => there(part, 'grains', t).map((one) => one.at)
        for (const [t, x, w, h] of [[0, 0, 2, 1], [2, 0, 2, 1], [4, 10, 1, 3], [9, 10, 1, 3]] as const) {
            const list = at(t)
            expect(list.length).toBe(1000)
            for (const p of list) expect(Math.abs(p[0] - x) <= w / 2 + 0.02 && Math.abs(p[2] - 5) <= h / 2 + 0.02, `${t} ${p}`).toBe(true)
            // Each quarter has its part.
            for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) expect(list.filter((p) => (p[0] - x) * a > 0 && (p[2] - 5) * b > 0).length, `${t}`).toBeGreaterThan(220)
        }
        // Those that are side by side fly together, and nobody jumps.
        for (let t = 1.9; t < 4.1; t += 1 / 60) { const a = at(t), b = at(t + 1 / 60); for (let i = 0; i < 1000; i += 7) expect(far(a[i]!, b[i]!), `${t}`).toBeLessThan(0.6) }
        const first = at(0).map((p) => p[0]), last = at(9).map((p) => p[0] - 10), spread = (list: number[]) => Math.sqrt(list.reduce((sum, v) => sum + v * v, 0))
        expect(first.reduce((sum, v, i) => sum + v * last[i]!, 0) / spread(first) / spread(last)).toBeGreaterThan(0.5)
        const half = at(3)
        expect(half.some((p) => p[0] > 2 && p[0] < 8)).toBe(true)
    })

    it('takes words, points and functions, and has the colors of each', () => {
        const part = swarm({ count: 300, stops: [{ shape: 'I', color: '#ff0000' }, { shape: [[1, 2, 3], [4, 5, 6]], at: 1, to: [0, 0, 0], color: '#0000ff' }, { shape: (i, n) => [i / n, 0, 0], at: 3, to: [0, 0, 1] }] }), list = (t: number) => there(part, 'grains', t)
        expect(list(-1).every(({ light }) => light[0] > 0 && light[2] === 0)).toBe(true)
        for (const { at, light } of list(1.2)) { expect(Math.min(far(at, [1, 2, 3]), far(at, [4, 5, 6]))).toBeLessThan(1e-5); expect(light[2] > 0 && light[0] < 1e-6).toBe(true) }
        expect(list(5).every(({ at }) => Math.abs(at[2] - 1) < 1e-5)).toBe(true)
    })

    it('stops at what cannot be', () => {
        for (const [options, said] of [[{ stops: [] }, /stops is \[\]/], [{ stops: [{ shape: 'a' }, { shape: 'b' }] }, /at of stop 1 is undefined/], [{ stops: [{ shape: 'a' }, { shape: 'b', at: 2 }, { shape: 'c', at: 1 }] }, /Give times that rise/], [{ stops: [{ shape: [] }] }, /./], [{ stops: [{ shape: 'a', when: 2 }] }, /stop 0 has no when/], [{ count: 0 }, /count is 0/]] as [never, RegExp][]) expect(() => swarm(options)).toThrow(said)
    })
})
