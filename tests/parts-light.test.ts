import { describe, expect, it } from 'vitest'
import { cellPanel, stillWater, studio, thingGrid, type CellPanelOptions, type ThingGridOptions } from '../src/parts'
import { Pools } from '../src/parts/pools'
import { cellColor, HOURS, hours, linearColor, smoother, type Hours, type ShaderNumbers, type ShaderPart } from '../src/stage'
import { cellColor as onTable } from '../src/tabletop/atoms'
import { lightAt, porcelain, signal, themed } from '../src/tabletop/looks'
import { PLACES_BY_NAME } from '../src/tabletop/places'

const read = <T>(value: unknown, time: number): T => (typeof value === 'function' ? value(time) : value) as T
/** The numbers of the first size of a texture of a part. */
const stateOf = (part: ShaderPart, texture: string, time: number) => read<ShaderNumbers>(part.textures![texture], time)

describe('hours', () => {
    it('are the light of the library before and after, and between two in the middle of the turn', () => {
        const light = hours([[0, 'night'], [10, 'gold']], { seconds: 4 })
        expect(light(7.9).sun).toEqual(HOURS.night.sun)
        expect(light(12.1).sun).toEqual(HOURS.gold.sun)
        light(10).sun.forEach((v, i) => expect(v).toBeCloseTo((HOURS.night.sun[i]! + HOURS.gold.sun[i]!) / 2, 6))
        expect(light(9).lamps).toBeCloseTo(1 + (HOURS.gold.lamps - 1) * smoother(0.25), 6)
        expect(light.mix(9)).toEqual({ from: 0, to: 1, u: smoother(0.25) })
        expect(light.uniforms.exposure(50)).toBe(1)
    })

    it('keep what an hour leaves out, mix colors, and turn the way to the sun without making it shorter', () => {
        const light = hours([[0, { hour: 'day', roof: '#000000', snow: 0 }], [5, { name: 'snowy', snow: 1 }], [10, { hour: 'gold', roof: '#ffffff' }]], { seconds: 2 })
        expect(light.names).toEqual(['day', 'snowy', 'gold'])
        expect([light(7).snow, light(7).fog, light(20).snow]).toEqual([1, HOURS.day.fog, 1])
        expect(light(10).roof).toMatch(/^(#|rgb)/)
        expect(light(10).roof).not.toBe(light(20).roof)
        for (let t = 8.5; t < 12; t += 0.25) expect(Math.hypot(...light(t).toSun)).toBeCloseTo(1, 9)
    })

    it('are one value at one time, and the same one while nothing changes, so a still picture is drawn one time', () => {
        const light = hours([[0, 'night'], [10, 'gold']])
        expect(light(30)).toBe(light(40))
        expect(light(10)).toBe(light(10))
    })

    it('cut with no seconds, and go over as long as there is room', () => {
        const cut = hours([[0, 'night'], [10, 'day', { seconds: 0 }]])
        expect([cut(9.999).lamps, cut(10).lamps]).toEqual([1, 0])
        // Two hours a second from each other do not meet: each turn is a second long.
        const quick = hours([[0, 'night'], [4, 'dawn'], [5, 'day'], [6, 'gold']])
        expect([quick(4.5).lamps, quick(5.5).lamps]).toEqual([HOURS.dawn.lamps, 0])
        for (let t = 3; t < 7; t += 1 / 60) expect(Math.abs(quick(t + 1 / 60).exposure - quick(t).exposure)).toBeLessThan(0.02)
    })

    it('stop with what to give', () => {
        const of = (...plan: unknown[]) => () => hours(plan as never)
        expect(of([0, 'nigth'])).toThrow(/hour 0: there is no hour "nigth". The hours are 'night', 'dawn', 'day', 'overcast', 'gold', 'dusk'/)
        expect(of([0, 'day'], [0, 'gold'])).toThrow(/hour 1 is at 0\.00 s, and hour 0 is at 0\.00 s. Give times that rise/)
        expect(of([0, 'day'], [4, { hour: 'gold', roof: 1 }])).toThrow(/hour 1 has roof, and hour 0 does not/)
        expect(of([0, { hour: 'day', roof: '#ffffff' }], [4, { roof: 2 }])).toThrow(/roof is a number, and in the hour before it is a color/)
        expect(of([0, { hour: 'day', roof: 'brck' }])).toThrow(/roof is "brck", which is no color/)
        expect(of([0, 'day', { seconds: 2 }], [1, 'gold', { seconds: 1 }], [1.6, 'night', { seconds: 1 }])).toThrow(/hour 2 begins to come at 1\.10 s, and hour 1 is there at 1\.50 s. Give one of them less seconds/)
        expect(of([0, { hour: 'day', toSun: [1, 0, 0.05] }], [4, { toSun: [-1, 0, 0.05] }])).toThrow(/the sun goes from one side of the sky to the other one/)
        expect(() => hours([[0, 'day']], { second: 2 } as never)).toThrow(/there is no option second. The options are seconds and ease/)
    })

    it('begin at their first hour, however long they go over, and stop at a turn that does not fit', () => {
        const light = hours([[0, 'night'], [2, 'day']], { seconds: 8 })
        expect([light(0).lamps, light(4).lamps]).toEqual([1, 0])
        expect(light(0).sun).toEqual(HOURS.night.sun)
        // A long turn of one hour leaves less to the one after it.
        const long = hours([[0, 'night'], [5, 'dawn', { seconds: 8 }], [10, 'day'], [20, 'gold']])
        expect([long(0.5).lamps, long.mix(8.9).to, long.mix(9.1).to]).toEqual([1, 1, 2])
        expect(long(9).lamps).toBeCloseTo(HOURS.dawn.lamps, 9)
        expect(() => hours([[0, 'night'], [2, 'day', { seconds: 8 }]])).toThrow(/hour 1 begins to come at -2\.00 s, and hour 0 is there at 0\.00 s. Give one of them less seconds/)
        expect(() => hours([[0, 'night'], [10, { hour: 'gold', seconds: 4 } as never]])).toThrow(/hour 1 has seconds in its record. Give it beside the hour: \[10, \{ hour: 'gold' \}, \{ seconds: 4 \}\]/)
    })

    it('are checked in each value, also in the first hour', () => {
        const of = (record: object) => () => hours([[0, { hour: 'day', ...record } as never]])
        for (const sun of [2, '#ffffff', [1, 1], [1, 1, -0.1]]) expect(of({ sun }), String(sun)).toThrow(/hour 0: sun is .*\. Give the light of the sun as three numbers from 0, such as \[2\.1, 2, 1\.8\]/)
        expect(of({ exposure: -1 })).toThrow(/exposure is -1. Give a factor from 0\.01 to 100, such as 1\.2/)
        expect(of({ exposure: [1] })).toThrow(/exposure is \[1\]/)
        expect(of({ fog: 5 })).toThrow(/fog is 5. Give a number from 0 to 3, such as 0\.35/)
        expect(of({ lamps: 2 })).toThrow(/lamps is 2. Give a number from 0 to 1/)
        expect(of({ toSun: [0, 0, 0] })).toThrow(/toSun is \[0,0,0\]. Give the way to the sun, such as/)
    })

    it('are their own: a film cannot write into the hours of the library, and an ease that goes too far gives no light under none', () => {
        expect(() => { (hours([[0, 'day']])(0).sun as unknown as number[])[0] = 99 }).toThrow()
        expect(() => { (HOURS.day.sun as unknown as number[])[0] = 99 }).toThrow()
        expect(hours([[0, 'day']])(0).sun).toEqual([2.15, 2.02, 1.8])
        const back = hours([[0, { hour: 'night', fog: 0 }], [4, { hour: 'day', fog: 3, lamps: 1 }]], { seconds: 2, ease: (u) => (u < 0.5 ? -0.4 : 1.4) })
        for (const t of [3.2, 4.6]) { const { fog, sun, lamps, exposure } = back(t); expect(Math.min(fog, ...sun, lamps, exposure), String(t)).toBeGreaterThanOrEqual(0); expect(fog).toBeLessThanOrEqual(3); expect(lamps).toBeLessThanOrEqual(1) }
    })

    it('light the middle of a studio through the window of its side, at each hour', () => {
        const at = <T>(value: unknown) => read<T>(value, 0)
        for (const side of ['left', 'right'] as const) for (const name of Object.keys(HOURS) as (keyof typeof HOURS)[]) {
            const u = studio({ side, light: hours([[0, name]]) }).uniforms!, way = at<number[]>(u.sunWay), win = at<number[]>(u.win), half = at<number[]>(u.half_)
            expect(Math.hypot(...way)).toBeCloseTo(1, 9)
            for (let x = -0.5; x <= 0.5; x += 0.25) for (let y = -0.5; y <= 0.5; y += 0.25) for (const z of [0, 0.15]) {
                const t = (win[0]! - x) / way[0]!, off = [y + way[1]! * t - win[1]!, z + way[2]! * t - win[2]!]
                expect(t > 0 && Math.abs(off[0]!) < half[0]! && Math.abs(off[1]!) < half[1]!, `${side} ${name} ${x} ${y} ${z}`).toBe(true)
            }
        }
        // A higher sun is higher in the room too.
        const high = (hour: 'dawn' | 'gold' | 'day') => at<number[]>(studio({ light: hours([[0, hour]]) }).uniforms!.sunWay)[2]!
        expect(high('day')).toBeGreaterThan(high('gold'))
    })

    it('are the light of the worlds and of a table, and a name is as before', () => {
        const light = hours([[0, 'night'], [10, 'day']], { seconds: 2 }), sunOf = (part: ShaderPart, t: number) => read<number[]>(part.uniforms!.sunLight, t)
        for (const part of [studio({ light }), stillWater({ light })]) expect(sunOf(part, 20)[0]!, part.name).toBeGreaterThan(8 * sunOf(part, 0)[0]!)
        expect(Object.values(studio({ light: 'day' }).uniforms!).some((value) => typeof value === 'function')).toBe(false)
        const place = PLACES_BY_NAME.daylight!, table = lightAt(place, light)
        // At night, the print on a table is light. In the day it is dark.
        expect([table(0).dark, table(20).dark]).toEqual([1, 0])
        expect(lightAt(place, hours([[0, { hour: 'night', dark: 0.5 }]]))(0).dark).toBe(0.5)
        expect(() => lightAt(place, (() => 1) as never)).toThrow(/light is a function. Give hours\(/)
        expect(() => studio({ light: hours([[0, { sun: [1, 1, 1] }]]) as Hours })).toThrow(/studio: light is hours with no toSun/)
    })
})

describe('the color of a number', () => {
    it('is that of a table, warm for plus and cool for minus, and brighter when it is larger', () => {
        const look = { ...themed(porcelain, signal) }
        for (const v of [-1, -0.6, -0.1, 0, 0.3, 0.9, 1]) expect(linearColor(cellColor(v)), String(v)).toEqual(linearColor(onTable(look, v)))
        // The colors of a half, from another program.
        expect([cellColor(0.5), cellColor(-0.5)]).toEqual(['rgb(165,96,60)', 'rgb(43,78,144)'])
        const [minus, plus] = [linearColor(cellColor(-0.7)), linearColor(cellColor(0.7))]
        expect(plus[0]).toBeGreaterThan(plus[2])
        expect(minus[2]).toBeGreaterThan(minus[0])
        const bright = [0, 0.1, 0.3, 0.6, 1].map((v) => { const c = linearColor(cellColor(v)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] })
        expect([...bright].sort((a, b) => a - b)).toEqual(bright)
        expect(cellColor(5, { max: 10 })).toBe(cellColor(0.5))
        expect([cellColor.ramp(5)[0], cellColor.ramp(5)[2], cellColor.ramp(5)[4]]).toEqual([cellColor(-1), cellColor(0), cellColor(1)])
        expect(() => cellColor(1, { colors: 'hot' as never })).toThrow(/colors is "hot". Give 'signal', 'warm', or colors of your own/)
    })
})

describe('a grid in all its sizes', () => {
    it('is at rest far away: each place stands for the four before it, and the last one for all', () => {
        const pools = new Pools(5, 3, 1, 2, (from, n, into, k) => { let s = 0; for (let i = 0; i < n; i++) s += from[i]!; into[k] = s / n }), values = Float32Array.from({ length: 30 }, (_, i) => i), made = pools.texture(values)
        const at = (l: number, sheet: number, i: number, j: number) => made.array[(Math.floor(sheet / pools.across) * pools.tall + pools.levels[l]!.y + j) * pools.width + sheet % pools.across * pools.wide + pools.levels[l]!.x + i]!
        expect([at(0, 0, 4, 2), at(0, 1, 0, 0), at(0, 1, 4, 2)]).toEqual([14, 15, 29])
        expect([at(1, 0, 0, 0), at(1, 0, 2, 0), at(1, 1, 2, 1)]).toEqual([(0 + 1 + 5 + 6) / 4, (4 + 9) / 2, 29])
        expect(pools.levels[pools.levels.length - 1]).toMatchObject({ w: 1, h: 1 })
        expect(pools.texture(Float32Array.from(values))).toBe(made)
        expect(pools.texture(values.map((v) => v + 1))).not.toBe(made)
    })
})

describe('cellPanel and thingGrid', () => {
    it('have a full panel for each length, and the largest number has the full color', () => {
        for (const [n, cols] of [[768, 32], [24, 6], [8, 4], [1, 1], [7, 7]] as const) expect(read<ShaderNumbers>(cellPanel({ values: Array.from({ length: n }, (_, i) => i / n + 0.1) }).textures!.cells, 0).size[0], String(n)).toBe(cols + (cols > 1 || n > 1 ? Math.ceil(cols / 2) : 0))
        const part = cellPanel({ values: [2, -4, 1, 0], cols: 2 }), texture = stateOf(part, 'cells', 0)
        expect([texture.array[0], texture.array[1]]).toEqual([0.5, -1])
        // A list that changes: the same numbers are the same texture.
        const moving = cellPanel({ values: (t) => [Math.min(t, 1), 0, 0, 0], max: 1, cols: 2 })
        expect(stateOf(moving, 'cells', 0.5).array[0]).toBe(0.5)
        expect(stateOf(moving, 'cells', 2)).toBe(stateOf(moving, 'cells', 3))
    })

    it('stop with what to give', () => {
        const panel = (options: Partial<CellPanelOptions>) => () => cellPanel({ values: [1, 2], ...options }), grid = (options: Partial<ThingGridOptions>) => () => thingGrid({ count: [4, 2], ...options })
        expect(panel({ values: () => [1] })).toThrow(/values is a function, so the largest number is not known. Give max/)
        expect(panel({ values: [[1, 2], [3]] })).toThrow(/list 1 has 1 numbers, and list 0 has 2/)
        expect(panel({ values: [1, NaN] })).toThrow(/number 1 is NaN/)
        expect(panel({ at: [{ at: [0, 0, 0], list: 3 }] })).toThrow(/list of place 0 is 3, and there is 1 list/)
        expect(panel({ kind: 'light' as never })).toThrow(/kind is "light". Give 'lights', 'tiles' or 'print'/)
        const short = cellPanel({ values: (t) => (t < 1 ? [1, 2] : [1]), max: 1 })
        expect(() => read(short.textures!.cells, 2)).toThrow(/values has 1 numbers at 2\.00 s, and 2 at the start/)
        expect(grid({ count: 2.5 })).toThrow(/count is 2\.5. Give a whole number/)
        expect(grid({ high: [1, 2, 3] })).toThrow(/high has 3 numbers, and there are 8 things/)
        expect(grid({ lit: (_, i) => (i === 3 ? NaN : 0) })).toThrow(/lit of thing 3 is NaN at 0\.00 s/)
        expect(grid({ seed: 'x' as never })).toThrow(/seed is "x". Give a number from/)
        expect(grid({ shape: 'tree' })).toThrow(/shape is "tree". Give 'box', 'post' or 'dome'/)
        expect(grid({ shape: 'float shape(float p) { return p; }' })).toThrow(/shape has no float shape\(vec3 p\)/)
        expect(grid({ skin: studio() })).toThrow(/skin is .*Give a part of the kind skin/)
    })

    it('have the same shadows when they grow to a height as when they have it, and the states of the time that is asked for', () => {
        const part = thingGrid({ high: (t) => 1.4 * Math.min(1, t) })
        expect(part.glsl).toBe(thingGrid({ high: 1.4 }).glsl)
        expect(thingGrid({ high: 2, there: (t) => Math.min(1, t) }).glsl).toBe(thingGrid({ high: 2 }).glsl)
        // 50 frames in a second.
        const asked = new Set<number>(), seen = thingGrid({ high: (t) => { asked.add(t); return 1 + t } })
        for (let f = 1; f < 7; f++) expect(stateOf(seen, 'states', f / 50).array[0]).toBeCloseTo(1 + f / 50, 6)
        expect([...asked].filter((t) => t > 0)).toEqual([1, 2, 3, 4, 5, 6].map((f) => f / 50))
        // For very many, the box does not ask at all.
        expect(typeof thingGrid({ count: 5000, high: (t) => t }).bounds).not.toBe('function')
    })

    it('give each thing its own state, in rows from the near one, and leave out what is over the count', () => {
        const part = thingGrid({ count: 7, pitch: 1, high: (t, _, __, n) => n + t, there: (t, _, j) => (j === 1 && t > 1 ? 0 : 1), lit: [0, 0, 0, 0, 0, 0, 5] }), at = (t: number, n: number, c: number) => { const { array, size } = stateOf(part, 'states', t); return array[(Math.floor(n / 3) * size[0]! + n % 3) * 4 + c]! }
        expect([0, 4, 6].map((n) => at(0.5, n, 0))).toEqual([0.5, 4.5, 6.5])
        expect([6, 7, 8].map((n) => at(0.5, n, 3))).toEqual([1, 0, 0])
        expect([at(2, 4, 3), at(2, 6, 3), at(2, 6, 1)]).toEqual([0, 1, 5])
        const [[, high]] = read<readonly (readonly (readonly number[])[])[]>(part.bounds, 0.5) as unknown as [[number[], number[]]]
        // The box is a little higher than the highest one, because a shutter asks for it at more than one time.
        expect(high[2]! / 6.5).toBeGreaterThan(1)
        expect(high[2]! / 6.5).toBeLessThan(1.2)
        expect(read<readonly (readonly number[][])[]>(part.bounds, 3)[0]![1]![2]! / 9).toBeLessThan(1.2)
        // What is not there makes the box no higher.
        const leaves = thingGrid({ count: 2, high: [1, 9], there: (t, i) => (i === 1 && t > 1 ? 0 : 1) }), topAt = (t: number) => read<readonly (readonly number[][])[]>(leaves.bounds, t)[0]![1]![2]!
        expect(topAt(0.5)).toBeGreaterThan(9)
        expect(topAt(3)).toBeLessThan(1.2)
        expect((thingGrid({ count: 2, high: [1, 9], there: [1, 0] }).bounds as unknown as readonly (readonly number[][])[])[0]![1]![2]).toBeCloseTo(1, 1)
    })
})
