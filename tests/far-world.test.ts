import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cellPanel, farWorld, stillWater, thingGrid, type FarWorldOptions, type Landscape } from '../src/parts'
import { HOURS, hours, rect, type ShaderNumbers, type ShaderPart } from '../src/stage'
import { renderPlates } from '../src/stage/plates'

const read = <T>(value: unknown, time: number): T => (typeof value === 'function' ? value(time) : value) as T
const inside = (part: ShaderPart, key: string, time: number) => (read<{ node: { children: unknown[] } }>(part.textures![key], time)).node.children[0]

describe('farWorld', () => {
    it('has the picture of the hour that goes and that of the hour that comes, and both are of one time', () => {
        const light = hours([[0, 'night'], [10, 'day'], [20, 'night']], { seconds: 2 }), night = rect(9, 9), day = rect(9, 9), part = farWorld({ light, layers: [{ at: 9, pictures: { night, day } }] })
        const at = (t: number) => ({ from: inside(part, 'pic0', t), to: inside(part, 'pic0To', t), u: read<ShaderNumbers>(part.textures!.turn, t).array[0]! })
        expect(at(0)).toEqual({ from: night, to: night, u: 0 })
        expect(at(10).from).toBe(night)
        expect(at(10).to).toBe(day)
        expect(at(10).u).toBeCloseTo(0.5, 6)
        expect(at(15)).toEqual({ from: day, to: day, u: 0 })
        // No frame jumps: what is seen of the day goes up to 1 and stays there, until it goes.
        let before = 0
        for (let t = 8; t < 13; t += 1 / 30) { const { from, to, u } = at(t), now = (from === day ? 1 - u : 0) + (to === day ? u : 0); expect(Math.abs(now - before), String(t)).toBeLessThan(0.08); before = now }
        expect(before).toBe(1)
        // While nothing changes, it is one texture, so a still picture is drawn one time.
        expect(read(part.textures!.turn, 14)).toBe(read(part.textures!.turn, 16))
    })

    it('stops with what to give', () => {
        const light = hours([[0, 'night'], [10, 'day']]), pictures = { night: rect(9, 9), day: rect(9, 9) }, of = (layers: unknown, more: Partial<FarWorldOptions> = {}) => () => farWorld({ light, layers: layers as never, ...more })
        expect(of([{ at: 9, pictures: { night: rect(9, 9) } }])).toThrow(/layer 0 has no picture for "day". The hours of the film are night, day: give a picture for each/)
        expect(of([{ at: 9, pictures: { ...pictures, dusk: rect(9, 9) } }])).toThrow(/layer 0 has a picture for "dusk", which is no hour of the film/)
        expect(of([{ at: -9, pictures }])).toThrow(/at is -9. Give how far back it stands, more than -8/)
        expect(of([{ at: 9, pictures }], { world: cellPanel({ values: [1] }) })).toThrow(/world is cellPanel, a thing. Give a world/)
        expect(of([{ at: 9, pictures }], { world: farWorld({ layers: [{ at: 9, pictures: rect(9, 9) }] }) })).toThrow(/already has pictures behind it/)
        expect(of(Array.from({ length: 6 }, (_, k) => ({ at: 9 + k, pictures })))).toThrow(/there are 6 layers, and it has room for 5/)
        expect(of([{ at: 9, pictures }], { horizont: 3 } as never)).toThrow(/there is no option horizont/)
    })

    it('keeps the name and the functions of the world that the pictures are behind', () => {
        const part = farWorld({ world: stillWater({ light: 'gold' }), layers: [{ at: 9, pictures: rect(9, 9) }] })
        expect([part.name, part.gives]).toEqual(['stillWater', ['mist', 'lost', 'slope', 'over']])
    })
})

describe('farWorld.landscape', () => {
    const day = hours([[0, 'dawn'], [10, 'gold'], [20, 'night']])
    it('has three pictures for each hour, and farWorld gets them with the camera that they were made with', () => {
        const lake = farWorld.landscape({ hours: day }), all = lake.from(new URL('file:///film/plates')), more = lake.from('plates/', { texels: 1000, ripple: 0 })
        expect(Object.keys(lake.plates).sort()).toEqual(['hills-dawn', 'hills-gold', 'hills-night', 'sky-dawn', 'sky-gold', 'sky-night', 'wood-dawn', 'wood-gold', 'wood-night'])
        expect(all.layers!.map(({ at, pictures }) => [at, String((pictures as Record<string, unknown>).gold)])).toEqual([[4000, 'file:///film/plates/sky-gold.png'], [452, 'file:///film/plates/hills-gold.png'], [112, 'file:///film/plates/wood-gold.png']])
        expect([more.texels, more.ripple, (more.layers![2]!.pictures as Record<string, unknown>).dawn]).toEqual([1000, 0, 'plates/wood-dawn.png'])
        expect(lake.plates['sky-dawn']!.options).toMatchObject({ width: all.size![0], height: all.size![1], background: null })
        // The mist on the water goes over as the hours do.
        const fog = (t: number) => read<number>(all.world!.uniforms!.thick, t)
        expect(fog(0)).toBeGreaterThan(4 * fog(15))
        for (let t = 8; t < 12; t += 1 / 30) expect(Math.abs(fog(t + 1 / 30) - fog(t))).toBeLessThan(0.03)
    })

    it('takes an hour of the film with its own name and mist, and stops with what to give', () => {
        const of = (more: object) => (): Landscape => farWorld.landscape({ hours: day, ...more } as never)
        expect(Object.keys(farWorld.landscape({ hours: hours([[0, { hour: 'day', name: 'noon', mist: 0.5 }]]) }).plates)).toEqual(['sky-noon', 'hills-noon', 'wood-noon'])
        const thick = (mist: number) => read<number>(farWorld.landscape({ hours: hours([[0, { hour: 'day', name: 'noon', mist }]]) }).from('plates').world!.uniforms!.thick, 1)
        expect([thick(0), thick(0.5), thick(1)].map((v) => Math.round(v * 1000) / 1000)).toEqual([0, 0.075, 0.3])
        expect(of({ hours: 'day' })).toThrow(/hours is 'day'. Give the hours of the film/)
        expect(of({ gap: [20, 22] })).toThrow(/gap is \[20,22\]. Give where the wood is open, from and to in meters, such as \[9, 43\], or null/)
        expect(of({ gap: null, town: true })).toThrow(/there is a town and no gap, so the wood hides it/)
        expect(of({ town: 900 })).toThrow(/town is 900. Give a number from -400 to 400/)
        expect(of({ season: 'winter' })).toThrow(/season is "winter". Give 'late' or 'autumn'/)
        expect(of({ hours: hours([[0, { hour: 'day', mist: 3 }]]) })).toThrow(/mist of day is 3. Give a number from 0 to 1/)
        expect(of({ hours: hours([[0, 'day'], [9, 'night'], [20, { hour: 'day', fog: 2 }]]) })).toThrow(/two hours are day, and their light is not the same/)
        expect(hours([[0, 'day']]).states[0]).toMatchObject({ exposure: HOURS.day.exposure })
    })
})

describe('renderPlates', () => {
    it('refuses what it cannot keep', async () => {
        const folder = await mkdtemp(join(tmpdir(), 'vizmatic-plates-'))
        try {
            const plate = farWorld.plate({ glsl: 'vec4 light(Ray ray) { return vec4(1.0); }', camera: { eye: [0, -1, 0], target: [0, 0, 0] } })
            await expect(renderPlates(folder, {})).rejects.toThrow(/there are no pictures/)
            await expect(renderPlates(folder, { 'a/b': plate })).rejects.toThrow(/"a\/b" is no name of a file/)
            await expect(renderPlates(folder, { a: { glsl: '' } as never })).rejects.toThrow(/a is \{"glsl":""\}. Give farWorld\.plate/)
            await expect(renderPlates(folder, { a: plate }, { again: ['b'] })).rejects.toThrow(/again has "b", which is no picture/)
            expect(() => farWorld.plate({ glsl: '', exposure: 2 })).toThrow(/there is exposure. Leave it out/)
            await expect(readFile(join(folder, 'a.png'))).rejects.toThrow()
        } finally { await rm(folder, { recursive: true, force: true }) }
    })
})

describe('thingGrid', () => {
    it('asks for the height of a few that grow at most three times for a frame, and not at each time of its shutter', () => {
        let calls = 0
        const part = thingGrid({ count: 1000, high: (t) => { calls++; return 0.1 + 0.1 * t } })
        calls = 0
        for (let k = -8; k <= 8; k++) expect(read<number[][][]>(part.bounds, 2 + k / 1600)[0]![1]![2]).toBeGreaterThan(0.1 + 0.1 * (2 + k / 1600))
        expect(read<ShaderNumbers>(part.textures!.states, 2).array[0]).toBeCloseTo(0.3, 6)
        expect(calls).toBeLessThanOrEqual(3000)
    })
})
