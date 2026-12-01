import { beforeAll, describe, expect, it } from 'vitest'
import { dustPuffs, flyingDrops, lensBurst, lightShafts, overlay, smokeWisps, stream, studio, swarm, type DustPuffsOptions, type FlyingDropsOptions, type StreamOptions } from '../src/parts'
import { film, compileFilm, rect, shader, type ShaderPart, type ShaderPointsOptions } from '../src/stage'
import type { GpuPicture } from '../src/stage/gpu-picture'
import type { ShaderData } from '../src/stage/gpu-shader'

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
            [{ path: [[0, 0, 0], [1, 0, 0]], from: [0, 0, 0] }, /there is a path, and from or to/], [{ path: [[0, 0, 0]] }, /path is .* Give at least two points/], [{ path: [-400, 0] }, /path is \[-400,0\]\. Give at least two points/], [{ path: [0, 0, 1] }, /Give at least two points/], [{ at: [0, 0, 1] }, /at is \[0,0,1\]\. Give a time/], [{ amount: 96 }, /amount is 96\. Give a number from 0 to 20/], [{ from: Array.from({ length: 900 }, (_, i) => [0, 0, i]), to: [9, 0, 0], values: [1, 2, 3, 4, 5, 6, 7, 8] }, /900 ways with 8 values are 7200 threads, and 6000 are the most/], [{ from: [[0, 0, 0], [1, 0, 0]], to: [[0, 0, 1], [0, 0, 2], [0, 0, 3]] }, /2 points in from and 3 in to/],
            [{ from: [1, 0, 0], to: [1, 0, 0] }, /starts and ends at one point/], [{ at: 2, arrive: 1 }, /arrive is 1, which is before 2/], [{ amount: [1, 2] }, /amount has 2 numbers, and there is 1 way/], [{ values: [] }, /values is \[\]/], [{ values: [1], colors: ['#ff0000'] }, /colors has 1. Give two/], [{ colors: ['nope'] }, /colors has "nope", which is no color/], [{ to: 'x' }, /to is "x"/], [{ widht: 1 }, /there is no option widht/],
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
        for (const [options, said] of [[{ kind: 'rain' }, /kind is "rain"/], [{ count: 1.5 }, /count is 1.5. Give a whole number/], [{ from: [1] }, /from is/], [{ way: [0, 0, 0] }, /way is 0, 0, 0/], [{ at: [] }, /at is an empty list/], [{ kind: 'sparks', at: [0.2, 0, 0.1] }, /at is \[0\.2,0,0\.1\]\. Give times of the film that rise.* A place is from: \[0\.2,0,0\.1\]/], [{ kind: 'sparks', at: [-1, 0, 1] }, /A place is from/], [{ kind: 'crumbs', at: [1, 5] }, /crumbs have one start/], [{ kind: 'sparks', at: [0, 4], until: 5 }, /sparks with until have one start/], [{ kind: 'sparks', until: -1 }, /until is -1, which is before 0/], [{ kind: 'sparks', until: Infinity }, /sparks are a number of things/], [{ colour: '#fff' }, /there is no option colour/], [{ reach: -1 }, /reach is -1/]] as [never, RegExp][]) expect(() => flyingDrops(options)).toThrow(said)
        expect(() => there(flyingDrops({ clock: () => NaN }), 'drops', 1)).toThrow(/clock gives NaN at 1.00 s/)
        expect(() => there(flyingDrops({ from: ((i: number) => (i === 0 ? [0, 0, 0] : undefined)) as never }), 'drops', 1)).toThrow(/what from gives at .* s is undefined\. Give a point/)
        for (const kind of ['embers', 'snow'] as const) expect(() => flyingDrops({ kind, until: Infinity })).not.toThrow()
    })
})

describe('what an author sees', () => {
    const mean = (list: readonly number[]) => list.reduce((a, b) => a + b, 0) / list.length, sum3 = (v: Vec3) => v[0] + v[1] + v[2]

    it('stream: the bow, the width, the colors, the strength and the seed', () => {
        const of = (options: StreamOptions) => there(stream({ from: [0, 0, 0], to: [10, 0, 0], width: 0.5, at: 0, arrive: 1, weave: 0, ...options }), 'threads', 3), middle = (options: StreamOptions) => mean(of(options).filter(({ at }) => Math.abs(at[0] - 5) < 0.5).map(({ at }) => at[2]))
        for (const bow of [-0.3, 0, 0.4]) expect(middle({ bow })).toBeCloseTo(10 * bow, 0)
        expect(mean(of({ bow: [0, 3, 0] }).filter(({ at }) => Math.abs(at[0] - 5) < 0.5).map(({ at }) => at[1]))).toBeCloseTo(3, 0)
        const wide = (options: StreamOptions) => most(of({ bow: 0, ...options }).map(({ at }) => Math.abs(at[2])))
        expect(wide({ width: 2 }) / wide({ width: 0.5 })).toBeCloseTo(4, 1)
        // From one side to the other one, each color.
        const sides = of({ bow: 0, width: 4, colors: ['#ff0000', '#00ff00', '#0000ff'] }).filter(({ at }) => Math.abs(at[0] - 5) < 1).sort((a, b) => a.at[2] - b.at[2]), third = Math.floor(sides.length / 5), first = [0, 1, 2].map((c) => mean(sides.slice(0, third).map(({ light }) => light[c]!))), last = [0, 1, 2].map((c) => mean(sides.slice(-third).map(({ light }) => light[c]!)))
        expect([first.indexOf(most(first)), last.indexOf(most(last))].sort()).toEqual([0, 2])
        expect(mean(of({ strength: 2 }).map(({ light }) => sum3(light))) / mean(of({}).map(({ light }) => sum3(light)))).toBeCloseTo(2, 5)
        expect(of({ seed: 2 })[40]!.at).not.toEqual(of({})[40]!.at)
        // It lights what it goes by.
        expect(stream().points!.lamps).toMatchObject({ shown: false })
        expect(stream().points!.lamps!.reach).toBeGreaterThan(0.2)
        expect(stream({ light: 0 }).points!.lamps).toBeUndefined()
    })

    it('stream: each value has a thread, also of many, of little and of many ways', () => {
        const blue = (options: StreamOptions, n: number) => there(stream({ colors: ['#0000ff', '#ff0000'], weave: 0, at: 0, arrive: 1, ...options, values: Array.from({ length: n }, (_, i) => (i === n - 2 ? -1 : 0.1)) }), 'threads', 3).filter(({ light }) => light[2] > 0 && light[0] === 0)
        for (const n of [3, 8, 26, 40, 64]) { expect(blue({}, n).length, `${n}`).toBeGreaterThan(0); expect(blue({ amount: 0.04 }, n).length, `${n}`).toBeGreaterThan(0) }
        const ways = blue({ from: Array.from({ length: 128 }, (_, i): Vec3 => [0, 0, 5 * i]), to: [100, 0, 0], bow: 0, width: 0.2 }, 4)
        expect(new Set(ways.filter(({ tail }) => tail[0] < 0.1).map(({ tail }) => Math.round(tail[2] / 5))).size).toBe(128)
    })

    it('drops: the wind, the place, the life, the colors, the size and the strength', () => {
        const of = (options: FlyingDropsOptions, t: number) => there(flyingDrops(options), 'drops', t), x = (options: FlyingDropsOptions, t = 0.4) => mean(of({ kind: 'sparks', ...options }, t).map(({ at }) => at[0]))
        expect(x({ wind: [3, 0, 0] }) - x({})).toBeCloseTo(3 * 0.385, 1)
        const spread = (wide: number) => most(of({ kind: 'embers', wide, reach: 0.001 }, 3).map(({ at }) => Math.abs(at[0])))
        expect(spread(2)).toBeGreaterThan(1.7)
        expect(spread(2)).toBeLessThan(2.1)
        expect(of({ kind: 'sparks', life: 4 }, 2).length).toBeGreaterThan(20)
        expect(of({ kind: 'sparks' }, 2)).toEqual([])
        const red = of({ kind: 'sparks', colors: ['#ff0000', '#00ff00'] }, 0.2).map(({ light }) => [light[0] > 0, light[1] > 0, light[2] > 0].join())
        expect(new Set(red)).toEqual(new Set(['true,false,false', 'false,true,false']))
        const one = of({ kind: 'sparks' }, 0.2), two = of({ kind: 'sparks', size: 3, strength: 2 }, 0.2)
        expect(two[5]!.size / one[5]!.size).toBeCloseTo(3, 4)
        expect(sum3(two[5]!.light) / sum3(one[5]!.light)).toBeCloseTo(2, 4)
        // Snow ends, and its place can move.
        expect(of({ kind: 'snow', until: 5 }, 4.9).length).toBeGreaterThan(500)
        expect(of({ kind: 'snow', until: 5 }, 7)).toEqual([])
        for (const t of [0, 5]) { const list = of({ kind: 'snow', from: (_, time) => [10 * time, 0, 0], wide: [1, 1, 1] }, t).map(({ at }) => at[0]); expect(Math.abs(mean(list) - 10 * t)).toBeLessThan(0.15); expect(most(list.map((v) => Math.abs(v - 10 * t)))).toBeLessThan(1.1) }
    })

    it('swarm: turned, swung out, its colors, its light and how it hides', () => {
        const bar = (options: object = {}, swirl = 1) => swarm({ count: 300, swirl, stops: [{ shape: (i, n) => [i / n - 0.5, 0, 0], to: [0, 0, 0], leave: 0, ...options }, { shape: (i, n) => [i / n - 0.5, 0, 0], to: [4, 0, 0], arrive: 2 }] }), at = (part: ShaderPart, t: number) => there(part, 'grains', t)
        expect(most(at(bar({ turn: Math.PI / 2 }), -1).map(({ at: p }) => Math.abs(p[1])))).toBeCloseTo(0.5, 1)
        const out = (swirl: number) => most(at(bar({}, swirl), 1).map(({ at: p }) => Math.hypot(p[1], p[2])))
        expect(out(0)).toBeLessThan(1e-6)
        expect(out(2) / out(1)).toBeCloseTo(2, 5)
        const list = at(bar({ colors: ['#ff0000', '#0000ff'] }), -1).sort((a, b) => a.at[0] - b.at[0])
        expect([list[0]!.light[2] / list[0]!.light[0] < 0.1, list.at(-1)!.light[0] / list.at(-1)!.light[2] < 0.1]).toEqual([true, true])
        expect(sum3(at(bar({ strength: 3 }), -1)[7]!.light) / sum3(at(bar(), -1)[7]!.light)).toBeCloseTo(3, 5)
        expect([swarm().points!.grains!.cover, swarm({ cover: 0.2 }).points!.grains!.cover]).toEqual([0.9, 0.2])
        // Also one point is seen, and one stop on the stage is a swarm on the stage.
        expect(at(swarm({ count: 9, stops: [{ shape: [[0, 0, 0]] }] }), 0)[0]!.size).toBeGreaterThan(0.002)
        const flat = at(swarm({ count: 300, stops: [{ shape: 'key', to: [-300, 0] }, { shape: 'value', arrive: 2 }] }), 3).map(({ at: p }) => p[2])
        expect(most(flat) - Math.min(...flat)).toBeGreaterThan(120)
    })

    it('overlay: good places with none given, and none of the grain of the film', async () => {
        const pictures = async (make: () => ShaderPart, options: object = {}, aspect: '16:9' | '9:16' = '16:9') => { const compiled = await compileFilm(film({ aspect, fps: 10, shader: { grain: 0.1, vignette: 0.6 } }, (s) => { s.add(overlay(make(), options)); s.wait(20) })); return (t: number) => compiled.frame(t).ops.find((op) => op.kind === 'image')!.image.gpu as GpuPicture<ShaderData> }
        const box = (picture: GpuPicture<ShaderData>) => { const list = picture.data.points.flatMap(({ at, size }) => Array.from({ length: at.length / 3 }, (_, i) => [at[i * 3]!, at[i * 3 + 2]!, size.length === 1 ? size[0]! : size[i]!] as const)).filter(([, , size]) => size > 0); return [0, 1].map((c) => [Math.min(...list.map((p) => p[c]!)), Math.max(...list.map((p) => p[c]!))]) as [[number, number], [number, number]] }
        for (const aspect of ['16:9', '9:16'] as const) {
            const [x, z] = box((await pictures(() => flyingDrops({ kind: 'snow' }), {}, aspect))(3)), w = aspect === '16:9' ? 960 : 540, h = 1500 - w
            expect([x[0] < -w * 0.95, x[1] > w * 0.95, z[0] < -h * 0.95, z[1] > h * 0.95, x[1] < 1.4 * w], aspect).toEqual([true, true, true, true, true])
        }
        const line = box((await pictures(() => stream()))(3)), word = box((await pictures(() => swarm({ count: 400 })))(0.1))
        expect(line[0][1] - line[0][0]).toBeGreaterThan(800)
        expect(word[1][1] - word[1][0]).toBeGreaterThan(120)
        expect((await pictures(() => stream()))(3).develop).toMatchObject({ grain: 0, vignette: 0 })
        expect(() => overlay(stream({ from: [-0.5, 0, 0], to: [0.5, 0, 0] }))).toThrow(/over the stage, it is 1\.1 pixels long/)
        expect(() => overlay(studio())).toThrow(/part 0 is studio, a world. Give air/)
        // On the stage, y goes down, also for a floor.
        const low = there(flyingDrops({ kind: 'crumbs', from: [0, 0], floor: 200 }), 'drops', 2).map(({ at }) => at[2])
        expect([Math.min(...low), low.filter((v) => v < -190).length > 20]).toEqual([-200, true])
    })

    it('overlay: the points of a film stay its own', async () => {
        const of = async (part: ShaderPart) => { const compiled = await compileFilm(film({ width: 320, height: 180, fps: 30 }, (s) => { s.add(overlay(part, { over: 'light' })); s.wait(4) })); return (t: number) => (compiled.frame(t).ops.find((op) => op.kind === 'image')!.image.gpu as GpuPicture<ShaderData>).data.points }
        // Its light fades and its list of sizes is one list: it gets small, in any order of the frames.
        const size = new Float32Array(4).fill(8), fades = await of({ name: 'mine', kind: 'air', glsl: '', points: { p: { at: new Float32Array(12), size, pixels: true, cover: 0.5, color: (t) => new Float32Array(12).fill(1 - t / 4) } } })
        for (const [t, right] of [[3, 4], [0, 8], [3, 4]] as const) expect(fades(t)[0]!.size[0]).toBeCloseTo(right, 5)
        const { points } = stream({ from: [-100, 0], to: [100, 0] }), one = await of({ ...stream(), points: { threads: points!.threads! } })
        expect(one(2).map(({ name }) => name)).toEqual(['stream_threads'])
        expect(most([...one(2)[0]!.at].map(Math.abs))).toBeLessThan(110)
    })

    it('swarm: each has the room that it has, in a dense shape, a line and one point', () => {
        const step = (count: number, shape: (i: number, n: number) => Vec3) => there(swarm({ count, stops: [{ shape }] }), 'grains', 0)[0]!.size / 0.6
        for (const count of [7000, 60_000]) expect(step(count, (i) => [(i * 0.618034) % 1, 0, 0.5 * ((i * 0.7548777) % 1)]) / Math.sqrt(0.5 / count), `${count}`).toBeCloseTo(1, 1)
        expect(step(500, (i, n) => [i / n, 0, 0])).toBeCloseTo(0.004, 3)
        expect(step(500, () => [1, 2, 3])).toBeCloseTo(0.009, 3)
    })

    it('a picture where all is over is one picture', async () => {
        const camera = { eye: [0, -3, 1], target: [0, 0, 0] } as const, ways = { sparks: () => shader({ camera, parts: [studio(), flyingDrops({ kind: 'sparks' })] }), stream: () => shader({ camera, parts: [studio(), stream({ until: 2 })] }), dark: () => overlay(flyingDrops({ kind: 'sparks' })), light: () => overlay(stream({ until: 2 }), { over: 'light' }) }
        for (const [name, make] of Object.entries(ways)) {
            const compiled = await compileFilm(film({ width: 320, height: 180, fps: 30 }, (s) => { s.add(make()); s.wait(20) })), key = (t: number) => (compiled.frame(t).ops.find((op) => op.kind === 'image')!.image.gpu as GpuPicture).key
            expect(key(10), name).toBe(key(10.1))
            expect(key(0.3), name).not.toBe(key(0.4))
        }
    })
})

describe('swarm', () => {
    it('fills a shape evenly, and goes to the next one with no jump', () => {
        const part = swarm({ count: 1000, stops: [{ shape: rect(2, 1, { stroke: null, fill: '#ffffff' }), size: 1, to: [0, 0, 5], leave: 2 }, { shape: rect(1, 3, { stroke: null, fill: '#ffffff' }), size: 3, to: [10, 0, 5], arrive: 4 }], swirl: 0.5 }), at = (t: number) => there(part, 'grains', t).map((one) => one.at)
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
        const part = swarm({ count: 300, stops: [{ shape: 'I', colors: '#ff0000' }, { shape: [[1, 2, 3], [4, 5, 6]], arrive: 1, to: [0, 0, 0], colors: '#0000ff' }, { shape: (i, n) => [i / n, 0, 0], arrive: 3, to: [0, 0, 1] }] }), list = (t: number) => there(part, 'grains', t)
        expect(list(-1).every(({ light }) => light[0] > 0 && light[2] === 0)).toBe(true)
        for (const { at, light } of list(1.2)) { expect(Math.min(far(at, [1, 2, 3]), far(at, [4, 5, 6]))).toBeLessThan(1e-5); expect(light[2] > 0 && light[0] < 1e-6).toBe(true) }
        expect(list(5).every(({ at }) => Math.abs(at[2] - 1) < 1e-5)).toBe(true)
    })

    it('stops at what cannot be', () => {
        for (const [options, said] of [[{ stops: [] }, /stops is \[\]/], [{ stops: [{ shape: 'a' }, { shape: 'b' }] }, /arrive of stop 1 is undefined. Give a time/], [{ stops: [{ shape: 'a' }, { shape: 'b', arrive: 2 }, { shape: 'c', arrive: 1 }] }, /Give times that rise/], [{ stops: [{ shape: 'a', when: 2 }] }, /stop 0 has no when/], [{ stops: [{ shape: 'a', arrive: 1 }] }, /stop 0 has arrive/], [{ stops: [{ shape: 'a' }, { shape: 'b', arrive: 2, leave: 3 }] }, /stop 1 is the last one, and has leave/], [{ stops: [{ shape: 'a', leave: 3 }, { shape: 'b', arrive: 2 }] }, /stop 0 leaves at 3 s/], [{ stops: [{ shape: 'a' }, { shape: 'b', arrive: 3, leave: 2 }, { shape: 'c', arrive: 5 }] }, /leave of stop 1 is 2, which is before 3/],
            ...[undefined, [], [1, 2, 3], ['a', 'b'], 7, {}].map((shape) => [{ stops: [{ shape }] }, /the shape of stop 0 is .*Give a word/]), [{ count: 0 }, /count is 0/]] as [never, RegExp][]) expect(() => swarm(options)).toThrow(said)
    })
})

describe('dust, smoke, shafts and flashes', () => {
    const uniform = <T = number[][]>(part: ShaderPart, name: string, time = 0): T => read<T>(part.uniforms![name], time)
    const wide2 = (list: readonly { at: Vec3 }[]) => [0, 1, 2].map((k) => Math.round(1000 * most(list.map(({ at }) => Math.abs(at[k]!)))))
    /** The balls of dust that are there: a place and a radius, and how thick it is. */
    const balls = (options: DustPuffsOptions, t: number) => { const part = dustPuffs(options), more = uniform(part, 'more', t); return uniform(part, 'ball', t).map((b, i) => ({ at: b.slice(0, 3) as Vec3, r: b[3]!, thick: more[i]![0]! })).filter(({ thick }) => thick > 0) }
    const total = (options: DustPuffsOptions, t: number) => balls(options, t).reduce((sum, { thick }) => sum + thick, 0), wide = (options: DustPuffsOptions, t: number, k = 0) => most(balls(options, t).map(({ at }) => Math.abs(at[k]!)))

    it('dust runs out when it says, as far as it says, and is thin soon', () => {
        for (const kind of ['landing', 'break', 'step'] as const) {
            expect(balls({ kind, at: 2 }, 1.99), kind).toEqual([])
            expect(balls({ kind, at: 2 }, 5), kind).toEqual([])
            expect(wide({ kind, at: 2 }, 2.9), kind).toBeGreaterThan(1.5 * wide({ kind, at: 2 }, 2.06))
        }
        // It is thick at once, and half of it is gone after a third of its life, so that what landed is seen.
        expect(total({}, 0.6) / total({}, 0.06)).toBeLessThan(0.55)
        expect(wide({ reach: 2, wide: 0 }, 0.8) / wide({ reach: 1, wide: 0 }, 0.8)).toBeCloseTo(2, 1)
        expect(wide({ wide: [1, 0.1, 0] }, 0.05)).toBeGreaterThan(0.9)
        expect(total({ strength: 3 }, 0.3) / total({}, 0.3)).toBeCloseTo(3, 5)
        expect(balls({ life: 8 }, 5).length).toBeGreaterThan(5)
        const x = (options: DustPuffsOptions) => { const list = balls(options, 1); return list.reduce((sum, { at }) => sum + at[0], 0) / list.length }
        expect(x({ wind: [2, 0, 0] }) - x({})).toBeCloseTo(2, 1)
        expect(uniform<Vec3>(dustPuffs({ colors: '#ff0000' }), 'tint')).toEqual([1, 0, 0])
        expect(balls({ seed: 2 }, 0.5)[0]!.at).not.toEqual(balls({}, 0.5)[0]!.at)
    })

    it('dust has a time for each place, or many blows at one, and never more balls than there is room', () => {
        const two = { from: [[0, 0, 0], [5, 0, 0]], at: [1, 3] } as const
        expect(balls(two, 1.2).every(({ at }) => at[0] < 2)).toBe(true)
        expect(balls(two, 3.2).filter(({ at }) => at[0] > 3).length).toBeGreaterThan(5)
        expect(balls({ at: [1, 3] }, 3.1).length).toBeGreaterThan(5)
        const nine = { from: Array.from({ length: 9 }, (_, i): Vec3 => [5 * i, 0, 0]), at: 0 }
        for (const t of [0, 1, 2]) expect(uniform(dustPuffs(nine), 'ball', t).length).toBe(90)
        for (let i = 0; i < 9; i++) expect(balls(nine, 0.3).filter(({ at }) => Math.abs(at[0] - 5 * i) < 2).length).toBe(10)
        expect(() => dustPuffs({ kind: 'step', from: Array.from({ length: 120 }, (_, i): Vec3 => [i, 0, 0]) })).toThrow(/120 blows are 120 balls of dust at a time, and 96 are the most/)
    })

    it('dust never loses a ball from one frame to the next, and two sides are x and y', () => {
        const ways: DustPuffsOptions[] = [{ from: [[-0.5, 0, 0], [0, 0, 0], [0.5, 0, 0]], at: [1, 1.5, 2] }, { from: Array.from({ length: 5 }, (_, i): Vec3 => [i, 0, 0]), at: 1 }, { at: [1, 1.3, 1.6, 1.9] }, { at: Array.from({ length: 14 }, (_, i) => 1 + 0.12 * i) }]
        for (const [n, options] of ways.entries()) {
            const part = dustPuffs(options)
            let before = new Map<number, number>()
            for (let t = 0.95; t < 4.5; t += 1 / 60) {
                const now = new Map(uniform(part, 'more', t).filter(([thick]) => thick! > 0).map(([thick, lumps]) => [lumps!, thick!]))
                for (const [ball, thick] of before) if (!now.has(ball)) expect(1 - Math.exp(-thick), `${n} at ${t}`).toBeLessThan(0.06)
                before = now
            }
        }
        for (const part of [(wide: never) => wide2(balls({ wide }, 0.04)), (wide: never) => wide2(there(flyingDrops({ kind: 'embers', wide, reach: 0.001 }), 'drops', 3))]) expect(part([2, 1] as never)).toEqual(part([2, 1, 0] as never))
        // Over the stage they are its two sides.
        expect(there(flyingDrops({ kind: 'embers', from: [0, 0], wide: [1, 200], reach: 0.001 }), 'drops', 3).some(({ at }) => Math.abs(at[2]) > 100)).toBe(true)
        const part = dustPuffs({ colors: ['#ffffff', '#ff0000'], splinters: 3 })
        expect(there(part, 'splinters', 0.1).every(({ light }) => light[0] > 0 && light[1] === 0)).toBe(true)
    })

    it('splinters fly off, lie on the floor, and are gone', () => {
        const part = dustPuffs({ kind: 'break', from: [0, 0, 0.3], at: 1 }), list = (t: number) => there(part, 'splinters', t)
        expect(list(0.9)).toEqual([])
        expect(list(1.2).length).toBe(50)
        expect(most(list(1.2).map(({ at }) => at[2]))).toBeGreaterThan(0.4)
        for (let t = 1; t < 5; t += 0.2) for (const { at } of list(t)) expect(at[2]).toBeGreaterThan(0.15)
        expect(list(2.5)[3]!.at).toEqual(list(3)[3]!.at)
        expect(list(6.3)).toEqual([])
        expect(dustPuffs().points).toEqual({})
        expect(there(dustPuffs({ splinters: 7 }), 'splinters', 0.2).length).toBe(7)
    })

    it('smoke rises from its start, and the last of it goes up', () => {
        const flow = (options: object, t: number) => uniform<Vec3>(smokeWisps(options), 'flow', t)
        expect(flow({ at: 2 }, 1.9)).toEqual([0, 9, 0])
        expect(flow({ at: 2, life: 4 }, 4)[0]).toBeCloseTo(0.5, 6)
        expect(flow({ at: 2, until: 5, life: 4 }, 7)[1]).toBeCloseTo(0.5, 6)
        expect(flow({}, 3)[0]).toBe(9)
        expect(uniform<number>(smokeWisps({ height: 2, wide: 0.5 }), 'wide')).toBeCloseTo(0.25, 6)
        expect(uniform<Vec3>(smokeWisps({ height: 2, life: 3, wind: [1, 0, 0] }), 'wind')).toEqual([1.5, 0, 0])
        expect(uniform<number>(smokeWisps({ strength: 2 }), 'much')).toBe(2)
    })

    it('a shaft goes from its window to its place, and a door opens', () => {
        const part = lightShafts({ kind: 'door', from: [-3, 0, 4], to: [0, 0, 0], opened: (t) => t - 1, strength: (t) => t, wide: [0.5, 1] })
        expect(uniform<Vec3>(part, 'wayOf')).toEqual([-0.6, 0, 0.8])
        expect([0.5, 1.25, 9].map((t) => uniform<number>(part, 'opened', t))).toEqual([0, 0.25, 1])
        expect(uniform<number>(part, 'much', 3)).toBe(3)
        expect(uniform<number[]>(part, 'half_')).toEqual([0.5, 1])
        // It lights the floor as far as it is open.
        const lamp = part.points!.lamps!
        expect(read<number>(lamp.strength, 0.5)).toBe(0)
        expect(read<number>(lamp.strength, 4) / read<number>(lamp.strength, 2)).toBeCloseTo(2, 5)
        expect(lightShafts().points).toEqual({})
    })

    it('a flash is there at once, and is out at its end', () => {
        const light = (options: object, t: number) => uniform(lensBurst(options), 'flash', t).map((f) => f[3]!)
        expect(light({ at: 2 }, 1.99)).toEqual([0])
        expect(light({ at: 2 }, 2.03)[0]!).toBeGreaterThan(0.8)
        expect(light({ at: 2 }, 2.8)).toEqual([0])
        expect(light({ at: 2, life: 4 }, 4)[0]!).toBeGreaterThan(0.05)
        expect(light({ at: [1, 2], strength: 2 }, 2.03)[1]! / light({ at: 2 }, 2.03)[0]!).toBeCloseTo(2, 5)
        expect(uniform(lensBurst({ from: [[0, 0, 0], [1, 0, 0]], colors: ['#ff0000', '#0000ff'] }), 'hue').map((h) => h.slice(0, 3))).toEqual([[1, 0, 0], [0, 0, 1]])
    })

    it('draw with no options, in a picture and over the stage, and a picture where all is over is one picture', async () => {
        const camera = { eye: [0, -3, 1], target: [0, 0, 0.2] } as const, makers = { dustPuffs, smokeWisps: () => smokeWisps({ until: 1, at: 0 }), lightShafts, lensBurst }
        for (const [name, make] of Object.entries(makers)) for (const how of ['scene', 'dark', 'light'] as const) {
            const compiled = await compileFilm(film({ width: 640, height: 360, fps: 10 }, (s) => { s.add(how === 'scene' ? shader({ camera, parts: [studio(), make()] }) : overlay(make(), { over: how })); s.wait(20) })), key = (t: number) => (compiled.frame(t).ops.find((op) => op.kind === 'image')!.image.gpu as GpuPicture).key
            expect(key(15), `${name} ${how}`).toBe(key(15.1))
            if (name !== 'lightShafts') expect(key(0.3), `${name} ${how}`).not.toBe(key(0.4))
        }
        // On the stage, sizes are pixels.
        const compiled = await compileFilm(film({ width: 1920, height: 1080, fps: 10 }, (s) => { s.add(overlay(dustPuffs({ from: [-500, 250] }))); s.wait(2) })), data = (compiled.frame(0.5).ops.find((op) => op.kind === 'image')!.image.gpu as GpuPicture<ShaderData>).data.uniforms.find((u) => u.name === 'dustPuffs_ball')!, first = [...data.values.subarray(0, 4)]
        expect(first[2]).toBeLessThan(-150)
        expect(first[3]).toBeGreaterThan(15)
    })

    it('stop at what cannot be', () => {
        for (const [make, options, said] of [
            [dustPuffs, { kind: 'crash' }, /kind is "crash"/], [dustPuffs, { at: [0.1, 0, 0.2] }, /Give times of the film that rise.* A place is from: \[0\.1,0,0\.2\]/], [dustPuffs, { at: [-0.5, 0, 0.3] }, /at is \[-0\.5,0,0\.3\].* A place is from/], [lensBurst, { at: [-0.5, 0, 0.3] }, /A place is from/], [dustPuffs, { wide: 'x' }, /wide is "x"/], [smokeWisps, { colors: ['#ff0000', '#00ff00'] }, /colors has 2 colors, and it has one/], [lightShafts, { colors: ['#ff0000', '#00ff00'] }, /colors has 2 colors/], [lightShafts, { kind: 'door', size: 2 }, /size is for kind: 'room'/], [lightShafts, { shadows: 1 }, /shadows is 1/], [dustPuffs, { from: [[0, 0, 0], [1, 0, 0]], at: [1, 2, 3] }, /from has 2 points, and at has 3 times/], [dustPuffs, { splinters: 1.5 }, /splinters is 1\.5/], [dustPuffs, { from: 'x' }, /from is "x"/], [dustPuffs, { color: '#fff' }, /there is no option color/], [dustPuffs, { at: [] }, /at is an empty list/],
            [smokeWisps, { from: Array.from({ length: 9 }, () => [0, 0, 0]) }, /from has 9 points, and 8 are the most/], [smokeWisps, { at: 3, until: 2 }, /until is 2, which is before 3/], [smokeWisps, { colors: 'grey-ish' }, /no color/], [smokeWisps, { height: 0 }, /height is 0/],
            [lightShafts, { panes: [2, 2] }, /panes is for kind: 'window', and this is 'room'/], [lightShafts, { kind: 'window', opened: 1 }, /opened is for kind: 'door'/], [lightShafts, { from: [0, 0, 1] }, /from is for kind: 'window', 'leaves' or 'door'/], [lightShafts, { kind: 'door', wide: [1, 2, 3] }, /wide is \[1,2,3\]/], [lightShafts, { kind: 'window', panes: [0, 1] }, /panes is \[0,1\]/], [lightShafts, { kind: 'door', from: [0, 0, 0.1], to: [0, 0, 0.1] }, /from and to are one point/],
            [lensBurst, { from: Array.from({ length: 13 }, (_, i) => [i, 0, 0]) }, /there are 13 flashes, and 12 are the most/], [lensBurst, { at: 'x' }, /at is "x"\. Give a time/], [lensBurst, { size: 0 }, /size is 0/],
        ] as unknown as [(options: never) => ShaderPart, never, RegExp][]) expect(() => make(options)).toThrow(said)
        expect(() => overlay(lightShafts({ kind: 'room' }))).toThrow(/kind is 'room', and over the stage there is none/)
    })
})
