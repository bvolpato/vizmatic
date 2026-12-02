import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { encode } from 'fast-png'
import { cellPanel, farWorld, stillWater, studio, thingGrid, type FarWorldOptions, type Landscape } from '../src/parts'
import { pathOf } from '../src/parts/far-world'
import { circle, compileFilm, definePart, film, HOURS, hours, image, Node, picture, rect, shader, snap, type ShaderNumbers, type ShaderPart } from '../src/stage'
import { EXAMPLE_PLATES, numberOf, renderPlates, signed, textOf } from '../src/stage/plates'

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
        expect(of([{ at: Infinity, pictures }])).toThrow(/at is Infinity/)
        expect(of([{ at: -9, pictures }])).toThrow(/at is -9. Give how far back it stands, more than -8/)
        expect(of([{ at: 9, pictures }], { world: cellPanel({ values: [1] }) })).toThrow(/world is cellPanel, a thing. Give a world/)
        expect(of([{ at: 9, pictures }], { world: farWorld({ layers: [{ at: 9, pictures: rect(9, 9) }] }) })).toThrow(/already has pictures behind it/)
        expect(of(Array.from({ length: 6 }, (_, k) => ({ at: 9 + k, pictures })))).toThrow(/there are 6 layers, and it has room for 5/)
        expect(of([{ at: 9, pictures }], { horizont: 3 } as never)).toThrow(/there is no option horizont/)
    })

    it('rests where nothing moves: a still over a room is drawn one time, and one over water that moves is not', async () => {
        const keys = async (part: ShaderPart) => { const compiled = await compileFilm(film({ width: 320, height: 180, fps: 30 }, (s) => { s.add(shader({ camera: { eye: [0, -8, 1], target: [0, 0, 1] }, parts: [part] })); s.wait(3) })); return [1, 2].map((t) => compiled.frame(t).ops.flatMap((op) => (op.kind === 'image' && op.image.gpu ? [op.image.gpu.key] : []))[0]) }
        const pictures = rect(9, 9), hour = hours([[0, 'day']]), still = (world?: ShaderPart) => farWorld({ light: hour, layers: [{ at: 9, pictures }], ...(world ? { world } : {}) })
        for (const part of [still(), still(studio()), still(studio({ light: hour }))]) { const [a, b] = await keys(part); expect(a, part.name).toBe(b) }
        const [a, b] = await keys(still(stillWater()))
        expect(a).not.toBe(b)
        // Only water that breaks the pictures asks for the time, so a ripple of 0 rests where its water does.
        const calm = definePart({ ...stillWater(), glsl: stillWater().glsl.replace(/\btime\b/g, '0.0') }), over = (ripple: number) => farWorld({ light: hour, layers: [{ at: 9, pictures }], world: calm, ripple })
        const [c, d] = await keys(over(0)), [e, f] = await keys(over(1))
        expect(c).toBe(d)
        expect(e).not.toBe(f)
    })

    it('finds a file from its URL on each system', () => {
        const of = (text: string) => pathOf(new URL(text))
        expect(['file:///film/a%20b.png', 'file:///C:/film/a.png', 'file://server/share/a.png', 'https://example.org/a.png'].map(of)).toEqual(['/film/a b.png', 'C:/film/a.png', '//server/share/a.png', 'https://example.org/a.png'])
        expect(() => of('ftp://example.org/a.png')).toThrow(/Give a path, or a URL that begins with file:, https:, http: or data:/)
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
        for (const gap of [[20, 22], [900, 950], [-120, 0]]) expect(of({ gap })).toThrow(/gap is .*Give where the wood is open, from and to in meters from -91 to 91, such as \[9, 43\], or null/)
        expect(of({ town: 300 })).toThrow(/town is 300, and through the gap one sees 35 to 165 m of the far shore. Give a place there, or true/)
        expect(of({ gap: null, town: 60 })).toThrow(/with no gap the wood hides it/)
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
            await expect(renderPlates(folder, { a: plate }, { width: 2.5 })).rejects.toThrow(/width is 2\.5/)
            await expect(readFile(join(folder, 'a.png'))).rejects.toThrow()
        } finally { await rm(folder, { recursive: true, force: true }) }
    })
})

describe('what a picture was drawn from', () => {
    it('is in the picture: another seed, season, gap, town, hour or width is another picture, and a half of a file is none', async () => {
        const folder = await mkdtemp(join(tmpdir(), 'vizmatic-plates-'))
        try {
            const day = hours([[0, 'day']]), set = (more: object = {}, light = day) => farWorld.landscape({ hours: light, ...more }).plates['wood-day']!, base = await numberOf(set(), 320)
            expect(await numberOf(set(), 320)).toBe(base)
            const others = await Promise.all([numberOf(set({ seed: 2 }), 320), numberOf(set({ season: 'autumn' }), 320), numberOf(set({ gap: [0, 20] }), 320), numberOf(set({ gap: null }), 320), numberOf(set({ town: true }), 320), numberOf(set({}, hours([[0, { hour: 'day', toSun: [0, 1, 0.3] }]])), 320), numberOf(set({}, hours([[0, { hour: 'day', fog: 1 }]])), 320), numberOf(set(), 321), numberOf(farWorld.landscape({ hours: day }).plates['sky-day']!, 320)])
            expect(new Set([base, ...others]).size).toBe(others.length + 1)
            const png = Buffer.from(encode({ width: 2, height: 2, channels: 4, depth: 8, data: new Uint8Array(16).fill(9) })), put = (bytes: Uint8Array) => writeFile(join(folder, 'w.png'), bytes), would = (more: object = {}) => renderPlates(folder, { w: set() }, { width: 320, draw: false, ...more }), version = JSON.parse(await readFile('package.json', 'utf8')).version as string
            expect(await would()).toEqual(['w'])
            await put(signed(png, `${base} ${version}`))
            expect(await textOf(join(folder, 'w.png'))).toBe(`${base} ${version}`)
            expect([await would(), await would({ width: 640 }), await would({ again: ['w'] })]).toEqual([[], ['w'], ['w']])
            // Another version of the library can draw another picture.
            await put(signed(png, `${base} 0.0.1`))
            expect([await would(), await would({ version: false })]).toEqual([['w'], []])
            await put(signed(png, `${others[0]!} ${version}`))
            expect(await would({ version: false })).toEqual(['w'])
            // A picture of an author stays. A half of one, and an empty file, do not.
            await put(png)
            expect(await would()).toEqual([])
            for (const bytes of [png.subarray(0, 40), signed(png, `${base} ${version}`).subarray(0, -12), Buffer.alloc(0)]) { await put(bytes); expect(await would()).toEqual(['w']) }
            expect(await readdir(folder)).toEqual(['w.png'])
        } finally { await rm(folder, { recursive: true, force: true }) }
    })

    it('is also in the drawings and in the files that a picture shows', async () => {
        const folder = await mkdtemp(join(tmpdir(), 'vizmatic-plates-')), file = join(folder, 'a.png')
        try {
            const number = (art: Node) => numberOf(farWorld.plate({ glsl: 'vec4 light(Ray ray) { return texture(art, ray.direction.xz); }', camera: { eye: [0, -8, 1], target: [0, 0, 1] }, textures: { art: picture(art, { texels: 64 }) } }), 320)
            const put = (light: number) => writeFile(file, encode({ width: 2, height: 2, channels: 4, depth: 8, data: new Uint8Array(16).fill(light) }))
            const red = await number(rect(9, 9, { fill: '#ff0000' })), numbers = [red, await number(rect(9, 9, { fill: '#00ff00' })), await number(rect(9, 8, { fill: '#ff0000' })), await number(circle(5, { fill: '#ff0000' }))]
            for (const light of [40, 200]) { await put(light); numbers.push(await number(image(file, { width: 9, height: 9 }))) }
            expect(new Set(numbers).size).toBe(numbers.length)
            expect(await number(rect(9, 9, { fill: '#ff0000' }))).toBe(red)
            // Half of a file stops the film that shows it, with its name.
            await writeFile(file, (await readFile(file)).subarray(0, 50))
            await expect(number(image(file, { width: 9, height: 9 }))).rejects.toThrow(`${file}: `)
        } finally { await rm(folder, { recursive: true, force: true }) }
    })

    it('is another one than before half clear colors were right, so that it is drawn again', async () => {
        const { plates } = await import('../catalog/examples/farWorld')
        expect(await numberOf(plates['wood-dawn']!, 1280)).not.toBe('a0bdd756b032ceda')
    })

    it('is as the library draws it for the example of the catalog: after a change, run pnpm catalog:update farWorld', async () => {
        const { plates } = await import('../catalog/examples/farWorld')
        expect(await renderPlates(new URL('../catalog/examples/plates/', import.meta.url), plates, { ...EXAMPLE_PLATES, draw: false })).toEqual([])
    }, 60_000)
})

describe('thingGrid', () => {
    it('has a box that no thing is higher than, at each rate of frames, also where they jump up and fall', () => {
        for (const fps of [24, 25, 30, 50, 60]) {
            const part = thingGrid({ count: [3, 1], high: (t, i) => 0.2 + snap(t, 0.31 + 0.137 * i, { life: 0.1 + 0.2 * i }) - snap(t, 1.43, { life: 0.1 }) })
            for (let f = 0; f < 2 * fps; f++) {
                const time = f / fps, top = Math.max(...Array.from(read<ShaderNumbers>(part.textures!.states, time).array).filter((_, k) => k % 4 === 0).slice(0, 3))
                // A shutter asks for the box before and after the time of the frame.
                for (const k of [-8, -4, -1, 0, 3, 8]) expect(read<number[][][]>(part.bounds, Math.max(0, time + k / 400))[0]![1]![2]!, `${fps} fps, frame ${f}, ${k} of 8`).toBeGreaterThanOrEqual(top)
            }
        }
    })

    it('asks for the height of a few that grow some times for a frame, and not at each time of its shutter', () => {
        let calls = 0
        const part = thingGrid({ count: 1000, high: (t) => { calls++; return 0.1 + 0.1 * t } })
        calls = 0
        for (let k = -8; k <= 8; k++) expect(read<number[][][]>(part.bounds, 2 + k / 1600)[0]![1]![2]).toBeGreaterThan(0.1 + 0.1 * (2 + k / 1600))
        expect(read<ShaderNumbers>(part.textures!.states, 2).array[0]).toBeCloseTo(0.3, 6)
        expect(calls).toBeLessThanOrEqual(10_000)
        // In a film, a frame finds what the one before it asked for.
        calls = 0
        for (let f = 1; f <= 30; f++) for (let k = -8; k <= 8; k++) read(part.bounds, 2 + f / 30 + k / 1600)
        expect(calls).toBeLessThanOrEqual(30 * 4000)
    })
})
