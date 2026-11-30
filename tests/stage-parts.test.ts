import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import * as parts from '../src/parts'
import { block, castBell, coatFigure, definePart, PARTS, stillWater, studio, type ShaderPart } from '../src/parts'
import { compileFilm, film, letters, shader, type ImageOp, type ShaderOptions, type Stage, type Value } from '../src/stage'
import { authorError, functionsOf } from '../src/stage/gpu-glsl'
import type { GpuPicture } from '../src/stage/gpu-picture'
import type { ShaderData } from '../src/stage/gpu-shader'

const CAMERA = { eye: [0, -10, 1], target: [0, 0, 0] } as const
const SKIN = 'Surface skin(vec3 p, float id, inout vec3 n) { return surface(vec3(0.5), 0.5); }'
const WORLD = 'vec3 env(vec3 p, vec3 d, float rough) { return vec3(0.1); }\nvec3 toSun(vec3 p) { return vec3(0.0, 0.0, 1.0); }\nvec3 sun(vec3 p) { return vec3(1.0); }\nvec3 fill(vec3 p, vec3 n) { return vec3(0.2); }'
const world = (more: Partial<ShaderPart> = {}): ShaderPart => ({ name: 'room', kind: 'world', glsl: WORLD, ...more })
const thing = (more: Partial<ShaderPart> = {}): ShaderPart => ({ name: 'post', kind: 'thing', bound: 1, glsl: `float map(vec3 p) { return length(p) - 0.5; }\n${SKIN}`, ...more })
const of = (list: readonly ShaderPart[], more: Partial<ShaderOptions> = {}) => shader({ camera: CAMERA, parts: list, ...more })
/** The data of a picture of parts at a time. `after` runs when the picture is on the stage. */
async function dataOf(list: readonly ShaderPart[] | ((s: Stage) => readonly ShaderPart[]), time = 0.5, more: Partial<ShaderOptions> = {}, after: (s: Stage) => void = () => {}): Promise<ShaderData> {
    const compiled = await compileFilm(film({ width: 400, height: 300, fps: 10 }, (s) => { s.add(of(typeof list === 'function' ? list(s) : list, { shutter: 0, ...more })); after(s); s.wait(4) }))
    const op = compiled.frame(time).ops.find((one): one is ImageOp => one.kind === 'image' && !!one.image.gpu)!
    return (op.image.gpu as GpuPicture<ShaderData>).data
}
/** What a function gives in a film, where the fonts are. */
async function inFilm<T>(make: () => T): Promise<T> {
    let made!: T
    await compileFilm(film((s) => { made = make(); s.wait(1) }))
    return made
}
const uniform = (data: ShaderData, name: string) => data.uniforms.find((one) => one.name === name)!
const rows = (data: ShaderData, name: string, size = 4) => { const { values, list } = uniform(data, name); return Array.from({ length: list }, (_, i) => [...values.subarray(i * size, (i + 1) * size)].map((v) => Math.round(v * 1e4) / 1e4)) }

describe('parts of a picture', () => {
    it('give each part names of its own, and leave fields, the library and the film alone', async () => {
        const same = (name: string, color: string): ShaderPart => thing({
            name, uniforms: { tint: color }, textures: { word: letters('A', { detail: 64 }) },
            glsl: `const float SIZE = 0.5, WIDE = 2.0;\n#define TWICE(x) (x * 2.0)\nstruct Form { float d; vec3 at; };\nvec3 color(vec3 c) { return c * TWICE(SIZE); }\nfloat map(vec3 p) { Form f = Form(length(p) - SIZE, p); return f.d + word(p.xz) * wordBox.x * 0.0; }\nSurface skin(vec3 p, float id, inout vec3 n) { Surface s = surface(tint, 0.5); s.color = color(s.color) * (1.0 + noise(p)); return s; }`,
        })
        const node = await inFilm(() => of([world(), same('left', '#ff0000'), same('right', '#00ff00'), same('left', '#0000ff')], { uniforms: { tint: 1 }, glsl: 'float map(vec3 p) { return tint; }' })), { glsl, uniforms, textures } = node.options
        expect(Object.keys(uniforms!)).toEqual(expect.arrayContaining(['left_tint', 'right_tint', 'left2_tint', 'tint']))
        expect(Object.keys(textures!)).toEqual(['left_word', 'right_word', 'left2_word'])
        for (const id of ['left', 'right', 'left2']) {
            for (const name of ['SIZE', 'WIDE', 'color', 'map', 'skin']) expect(glsl, `${id} ${name}`).toMatch(new RegExp(`\\b${id}_${name}\\b`))
            expect(glsl).toContain(`s.color = ${id}_color(s.color) * (1.0 + noise(p))`)
            expect(glsl).toContain(`${id}_word(p.xz) * ${id}_wordBox.x`)
            expect(glsl).toContain(`#define ${id}_TWICE(x)`)
        }
        // Nothing of a part is left under its own name, and the map of the film is the film's.
        expect([...functionsOf(glsl).keys()].filter((name) => ['color', 'skin', 'env', 'sun'].includes(name))).toEqual([])
        expect(functionsOf(glsl).get('map')).toBe('float')
    })

    it('draw other random numbers in each part', () => {
        const one = (name: string) => thing({ name, glsl: `float map(vec3 p) { return length(p) - random(5) - random(5, 2); }\n${SKIN}` })
        const { glsl } = of([world(), one('a'), one('b')]).options, of_ = (id: string) => /random\(k, ([^)]+)\)/g[Symbol.matchAll](new RegExp(`float ${id}_random[^\\n]*\\n[^\\n]*`).exec(glsl)![0])
        const streams = ['a', 'b'].flatMap((id) => [...of_(id)].map(([, found]) => found))
        expect(new Set(streams).size).toBe(4)
        expect(glsl).toContain('length(p) - a_random(5) - a_random(5, 2)')
    })

    it('stop at a part that cannot work, with its name and what to give', () => {
        const wrong = (part: unknown, say: RegExp) => expect(() => definePart(part as ShaderPart)).toThrow(say)
        wrong(null, /the part is null\. Give \{ name/)
        wrong(thing({ name: 'a_b' }), /the name of a part is "a_b"\. Give letters and digits/)
        wrong({ ...thing(), kind: 'prop' }, /part post: the kind is "prop"\. Give 'world'/)
        wrong({ ...thing(), colour: 1 }, /part post: there is no colour\. A part has/)
        wrong(world({ at: [0, 0, 0] }), /part room: at is for a thing, and this is a world/)
        wrong(thing({ soft: 1 }), /soft is for a world/)
        wrong(thing({ glsl: '' }), /there is no GLSL/)
        wrong(world({ glsl: 'vec3 env(vec3 p, vec3 d, float rough) { return d; }' }), /a world needs vec3 toSun\(vec3 p\)/)
        wrong(world({ glsl: `${WORLD}\nfloat meet(Ray r) { return 1.0; }` }), /it has meet, and no skin for what a ray meets/)
        wrong(world({ glsl: `${WORLD}\nSurface skin(vec3 p, float t, inout vec3 n) { return surface(p, t); }` }), /it has skin, and no float meet\(Ray r\)/)
        wrong(thing({ glsl: SKIN }), /a thing needs float map\(vec3 p\)/)
        wrong(thing({ glsl: 'float map(vec3 p) { return 1.0; }' }), /a thing needs Surface skin/)
        wrong(thing({ glsl: `float map(vec2 p) { return 1.0; }\n${SKIN}` }), /it has float map\(vec2 p\)\. Write float map\(vec3 p\)/)
        wrong(thing({ glsl: 'float map(vec3 p) { return 1.0; }\nSurface skin(vec3 p, float id) { return surface(p, id); }' }), /Write Surface skin\(vec3 p, float id, inout vec3 n\)/)
        wrong(thing({ bound: 0 }), /bound is 0\. Give how far it goes from its middle/)
        wrong(thing({ bound: [[1, 0, 0], [0, 1, 1]] }), /Give the low corner first/)
        wrong(thing({ step: 2 }), /step is 2/)
        wrong(thing({ each: { wide: [1] } }), /each needs at/)
        wrong(thing({ glsl: `float map(vec3 p) { return 1.0; }\n${SKIN}\nvec3 light(Ray r) { return vec3(0.0); }` }), /it has a function light/)
        // Names that cannot be private.
        wrong(thing({ glsl: `float map(vec3 p) { return 1.0; }\n${SKIN}\nfloat mix(float a) { return a; }` }), /mix cannot be a name of its own/)
        wrong(thing({ uniforms: { time: 1 } }), /time cannot be a name of its own/)
        wrong(thing({ glsl: `struct Hit { float t; };\nfloat map(vec3 p) { return 1.0; }\n${SKIN}` }), /Hit cannot be a name of its own/)
        wrong(thing({ glsl: `float map(vec3 p) { return vz_x(p); }\nfloat vz_x(vec3 p) { return 1.0; }\n${SKIN}` }), /names with vz_, gl_ or __ are for the library/)
        wrong(thing({ uniforms: { tint: 1 }, glsl: `struct Form { vec3 tint; };\nfloat map(vec3 p) { return 1.0; }\n${SKIN}` }), /the field tint of the struct Form/)
        wrong(thing({ uniforms: { map: 1 } }), /its GLSL and its values both have the name map/)
        wrong(thing({ uniforms: { a: 1 }, textures: { a: [1, 2] } }), /two of its values have the name a/)
        wrong(thing({ glsl: `uniform float wide;\nfloat map(vec3 p) { return wide; }\n${SKIN}` }), /declares the uniform wide, and it has no value/)
        wrong(thing({ glsl: `float map(vec3 p) { return shadow(p, p); }\n${SKIN}` }), /it calls shadow, which looks at the one map of a film.*Call open/)
        wrong(thing({ glsl: `float map(vec3 p) { return march(Ray(p, p)).t; }\n${SKIN}` }), /it calls march/)
        wrong(thing({ gives: ['height'] }), /it gives height, and its GLSL has no such function/)
        wrong(thing({ needs: [thing()] }), /it needs post, which is a thing/)
        // A part with a shadow function of its own is right.
        expect(definePart(thing({ glsl: `float shadow(vec3 p, vec3 l) { return 1.0; }\nfloat map(vec3 p) { return shadow(p, p); }\n${SKIN}` })).name).toBe('post')
    })

    it('stop at a list of parts that cannot work', () => {
        expect(() => of([])).toThrow(/parts is \[\]\. Give a list of parts/)
        expect(() => of([studio as never])).toThrow(/part 0 is a function\. Give a part, such as studio\(\)/)
        expect(() => of([thing()])).toThrow(/there is no world among the parts/)
        expect(() => of([world(), world({ name: 'hall' })])).toThrow(/there are 2 worlds, room and hall/)
        expect(() => of([world()], { up: 'y' })).toThrow(/parts have z up/)
        expect(() => of([world()], { glsl: 'vec4 paint(vec2 at) { return vec4(1.0); }' })).toThrow(/parts are in space, and the GLSL has paint/)
        expect(() => of([world(), thing({ uniforms: { tint: 1 } })], { uniforms: { post_tint: 2 } })).toThrow(/post_tint has the name of a value of a part/)
        const tool = (text: string): ShaderPart => ({ name: 'wave', kind: 'tool', glsl: `float rise(float x) { return ${text}; }` })
        expect(() => of([world(), thing({ needs: [tool('x')] }), thing({ name: 'other', needs: [tool('x * 2.0')] })])).toThrow(/there are two tools wave/)
        expect(() => of([world(), thing({ needs: [tool('x')] }), thing({ name: 'other', needs: [tool('x')] })])).not.toThrow()
        // A film that writes the light needs no world.
        expect(() => of([thing()], { glsl: 'vec3 light(Ray ray) { return lit(meetAll(ray, 100.0), ray); }' })).not.toThrow()
        const many = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`t${i}`, [1, 2]]))
        expect(() => of([world({ textures: many }), thing({ textures: many })])).toThrow(/reads 19 textures with those of the library, and a GPU has 16 for one picture: room 9, post 9/)
    })

    it('say the part and its own line for GLSL that does not compile', async () => {
        const data = await dataOf([world(), thing({ uniforms: { tall: 1 }, glsl: `float shape(vec3 p) { return length(p); }\nfloat map(vec3 p) {\n    return shap(p) - tal;\n}\n${SKIN}` })], 0.5, { glsl: '\nfloat extra() { return x; }' })
        const file = data.sources!.find(({ name }) => name === 'post')!.file
        const { message } = authorError("shader 'x'", `ERROR: ${file}:3: 'shap' : no matching overloaded function found\nERROR: ${file}:3: 'post_tal' : undeclared identifier\nERROR: 1:2: 'x' : undeclared identifier\n`, data.glsl, data)
        expect(message).toMatch(/post, line 3: shap: no matching overloaded function found\. Is it shape\?/)
        expect(message).toMatch(/>\s+3 \|\s+return shap\(p\) - tal;/)
        expect(message).toMatch(/\n {2}line 2: x: undeclared identifier/)
        expect(message).not.toContain('post_')
    })
})

describe('the places of a thing', () => {
    it('turn, scale and move it, and have a ball around what is in its bound', async () => {
        const data = await dataOf([world(), thing({ bound: [[0, -0.1, 0], [2, 0.1, 1]], at: [[1, 2, 3], { at: [0, 0, 1], turn: Math.PI / 2, scale: 2 }, { at: [5, 5, 5], scale: 0 }], each: { tint: ['#ffffff', '#000000', '#ff0000'], word: [4, 5, 6], size2: [[1, 2], [3, 4], [5, 6]] } })])
        expect(rows(data, 'post_vzRow0')).toEqual([[1, 2, 3, 1], [0, 0, 1, 2], [5, 5, -99995, 0.001]])
        // Three numbers of its turn, and its own number.
        expect(rows(data, 'post_vzRow1')[1]).toEqual([0, 0, 0.7071, 1])
        // The middle of the box is at x = 1 of the thing, which is y = 2 of the world after a turn to the left.
        expect(rows(data, 'post_vzRow2')[1]).toEqual([0, 2, 2, 2.245])
        // A color and a number share a row.
        expect(rows(data, 'post_vzRow3')).toEqual([[1, 1, 1, 4], [0, 0, 0, 5], [1, 0, 0, 6]])
        expect(rows(data, 'post_vzRow4').map((row) => row.slice(0, 2))).toEqual([[1, 2], [3, 4], [5, 6]])
    })

    it('are read at each time, also from a value of the timeline', async () => {
        let up!: Value
        const list = (s: Stage) => { up = s.value(0); return [world(), thing({ at: (t) => [{ at: [t, 0, up.value] }] })] }, rise = (s: Stage) => s.play(up.to(1, { duration: 1, ease: (x) => x }))
        expect(rows(await dataOf(list, 0.5, {}, rise), 'post_vzRow0')[0]!.slice(0, 3)).toEqual([0.5, 0, 0.5])
        expect(rows(await dataOf(list, 2, {}, rise), 'post_vzRow0')[0]!.slice(0, 3)).toEqual([2, 0, 1])
    })

    it('are in a texture when they are many, in groups of neighbors', async () => {
        // Two heaps, mixed in the list, and one that is not there.
        const at = Array.from({ length: 48 }, (_, i) => ({ at: [(i % 2) * 100 + i * 0.1, 0, 0] as const, scale: i === 5 ? 0 : 1 })), data = await dataOf([world(), thing({ at, each: { wide: at.map((_, i) => i) } })])
        const sheet = data.textures.find(({ name }) => name === 'post_vzRows')!
        if (sheet.kind !== 'numbers') throw new Error('not numbers')
        const numbers = [...sheet.array].map((v) => Math.round(v * 1e3) / 1e3), texel = (k: number) => numbers.slice(k * 4, k * 4 + 4), slots = Array.from({ length: 48 }, (_, k) => ({ x: texel(k * 4)[0]!, own: texel(k * 4 + 1)[3]!, wide: texel(k * 4 + 3)[0]! }))
        // Each place is there one time, with its own number and its own values, and the last is the one that is not there.
        expect(slots.map(({ own }) => own).sort((a, b) => a - b)).toEqual(at.map((_, i) => i))
        for (const { own, x, wide } of slots) { expect(wide).toBe(own); expect(x).toBeCloseTo(at[own]!.at[0], 3) }
        expect(slots.at(-1)!.own).toBe(5)
        // Four rows for each place, with room for 64 of them. Then the box of all, and those of the groups.
        expect([texel(256), texel(257)]).toEqual([[-1, -1, -1, 0], [105.7, 1, 1, 0]])
        for (let g = 0; g < 6; g++) expect(texel(258 + g * 2 + 1)[0]! - texel(258 + g * 2)[0]!, `group ${g}`).toBeLessThan(6.1)
        expect(texel(numbers.length / 4 - 1)[0]).toBe(48)
        // Few are uniforms.
        expect((await dataOf([world(), thing({ at: at.slice(0, 3) })])).textures).toEqual([])
    })

    it('stop at a place that cannot be', async () => {
        const at = (value: unknown, say: RegExp, more: Partial<ShaderPart> = {}) => expect(() => of([world(), thing({ at: value as never, ...more })])).toThrow(say)
        at([], /at has 0 places at 0\.00 s\. Give at least one, with scale: 0/)
        at([[0, 0]], /place 0 is \[0,0\]/)
        at([{ at: [0, 0, 0], turn: 'left' }], /turn of place 0 is "left"/)
        at([{ at: [0, 0, 0], scale: -1 }], /scale of place 0 is -1/)
        at([[0, 0, 0], [1, 0, 0]], /wide of place 1 is \[1,2\].*and that of place 0 is a number/, { each: { wide: [1, [1, 2]] } })
        at([[0, 0, 0], [1, 0, 0]], /wide has 1 values at 0\.00 s, and there are 2 places/, { each: { wide: [1] } })
        at([[0, 0, 0]], /bounds has 2 boxes/, { bounds: [[[0, 0, 0], [1, 1, 1]], [[0, 0, 0], [1, 1, 1]]] })
        await expect(dataOf([world(), thing({ at: (t) => Array.from({ length: t > 1 ? 80 : 2 }, (_, i) => [i, 0, 0] as const) })], 2)).rejects.toThrow(/at has 80 places at 2\.00 s, and not over 32 when the picture was made/)
    })

    it('carry the lamps of a part', async () => {
        const data = await dataOf([world(), thing({ at: [{ at: [1, 0, 0], turn: Math.PI / 2, scale: 2 }, { at: [0, 0, 0], scale: 0 }], lights: [{ at: [1, 0, 0.5], color: [3, 2, 1], reach: 4 }] })])
        expect(rows(data, 'vzLampAt')).toEqual([[1, 2, 1, 0.4]])
        expect(rows(data, 'vzLampLight')).toEqual([[3, 2, 1, 8]])
        await expect(dataOf([world(), { name: 'lamp', kind: 'tool', glsl: '', lights: [{ at: [0, 0, 0], color: '#ffffff' } as never] }])).rejects.toThrow(/part lamp: lamp 0 is/)
    })
})

describe('the parts of the library', () => {
    it('have a record whose options are those that they take, and a film', async () => {
        const made = parts as unknown as Record<string, (options: object) => ShaderPart>
        expect(PARTS.map(({ id }) => id).sort()).toEqual(Object.keys(parts).filter((name) => typeof made[name] === 'function' && name !== 'definePart').sort())
        for (const { id, kind, params, example, still, cost, related } of PARTS) {
            let said = ''
            try { made[id]!({ wrong: 1 }) } catch (error) { said = (error as Error).message }
            expect(said, id).toMatch(/there is no option wrong\. The options are /)
            expect(said.split('The options are ')[1]!.split(', ').sort(), id).toEqual(params.map(({ name }) => name).sort())
            const part = await inFilm(() => made[id]!(id === 'block' ? { words: ['A'] } : {}))
            expect(part.kind, id).toBe(kind === 'person' ? 'thing' : kind)
            expect(part.name, id).toBe(id)
            expect(readFileSync(example, 'utf8'), id).toContain(`${id}(`)
            expect(still).toBeGreaterThan(0)
            expect(cost.seconds, id).toBeLessThan(1.2)
            for (const other of related) expect(PARTS.some((one) => one.id === other), `${id} ${other}`).toBe(true)
        }
    })

    it('are drawn one time where nothing moves', async () => {
        const rests = async (make: () => readonly ShaderPart[]) => (await dataOf(() => make(), 0.5, { shutter: 1 / 60 })).times.every((time) => time === 0)
        expect(await rests(() => [studio(), block({ words: ['A', 'B'], edges: ['1', '2'] }), castBell({ words: ['C'] }), coatFigure({ alive: 0, wind: 0 })])).toBe(true)
        expect(await rests(() => [stillWater(), castBell()])).toBe(false)
    })

    it('stop at options that cannot be', async () => {
        await inFilm(() => letters(['A'], { weight: 700 }))
        await inFilm(() => letters(['A'], { font: 'serif', weight: 700 }))
        expect(() => studio({ light: 'noon' as never })).toThrow(/studio: light is "noon"\. Give 'day' or 'evening'/)
        expect(() => studio({ panes: [0, 2] })).toThrow(/studio: panes is \[0,2\]/)
        expect(() => studio({ sun: 2 })).toThrow(/studio: sun is 2\. Give a number from 0 to 1/)
        expect(() => stillWater({ sun: [0, 1, -1] })).toThrow(/stillWater: the height of the sun is/)
        expect(() => block({ words: [] })).toThrow(/block: words is \[\]/)
        expect(() => block({ words: ['A'], at: [{ at: [0, 0, 0], word: 'B' }] })).toThrow(/block: word of place 0 is "B", which is not in words/)
        expect(() => block({ words: ['A'], at: [{ at: [0, 0, 0], text: 'B' } as never] })).toThrow(/block: place 0 has no text/)
        expect(() => castBell({ words: ['A'], at: [{ at: [0, 0, 0], word: 3 }] })).toThrow(/castBell: word of place 0 is 3, and there are 1 words/)
        expect(() => coatFigure({ at: [{ at: [0, 0, 0], head: 'crown' as never }] })).toThrow(/coatFigure: head of place 0 is "crown"/)
    })

    it('block stands its words in rows, as wide as they are', async () => {
        const part = await inFilm(() => block({ words: [['i', 'wide word'], ['i', '', 'x']], size: 0.1, gap: 0.02, edges: ['1', '2'] })), [i, wide, again, plain] = part.widths
        expect(part.row).toHaveLength(5)
        expect(wide!).toBeGreaterThan(i! * 2)
        expect(again).toBe(i)
        // A plain face is as wide as the shortest block.
        expect(plain).toBeCloseTo(0.13, 6)
        // The first row is at the back. Its blocks have the gap between them, and its middle is at 0.
        expect(part.row[0]!.at[1]).toBeGreaterThan(part.row[2]!.at[1])
        expect(part.row[1]!.at[0] - wide! / 2 - (part.row[0]!.at[0] + i! / 2)).toBeCloseTo(0.02, 6)
        expect(part.row[0]!.at[0] - i! / 2 + part.row[1]!.at[0] + wide! / 2).toBeCloseTo(0, 6)
        // A word that comes two times is one word of the sheet, and a plain face has none.
        const data = await dataOf([studio(), part]), find = (name: string) => part.each![name] as readonly number[]
        expect(find('word')).toEqual([0, 1, 0, -1, 2])
        expect(find('line')).toEqual([0, 1, -1, -1, -1])
        expect(data.textures.map(({ name, kind }) => `${name} ${kind}`)).toEqual(['block_face words', 'block_front words'])
    })

    it('block gives its row to a function of the time, and changes the word of a block', async () => {
        const part = await inFilm(() => block({ words: ['A', 'B'], at: (t, row) => row.map((place, i) => ({ ...place, at: [place.at[0], place.at[1], t], word: t > 1 ? 'B' : i })) }))
        const each = (name: string, t: number) => (part.each![name] as (t: number) => readonly number[])(t)
        expect(each('word', 0.5)).toEqual([0, 1])
        expect(each('word', 2)).toEqual([1, 1])
        expect(each('wide', 2)[0]).toBe(part.widths[1])
        expect(rows(await dataOf([studio(), part], 2), 'block_vzRow0').slice(0, 2).map((row) => row[2])).toEqual([2, 2])
    })

    it('castBell swings around its ring, which stays in its place', async () => {
        const data = await dataOf([studio(), castBell({ height: 2, at: [{ at: [1, 0, 3], swing: 0.5, turn: 0.7 }] })]), [x, y, z, scale] = rows(data, 'castBell_vzRow0')[0]!, [a, b, c] = rows(data, 'castBell_vzRow1')[0]!, d = Math.sqrt(1 - a! * a! - b! * b! - c! * c!)
        expect(scale).toBe(2)
        // The ring is 1.22 heights up, in the space of the bell.
        const v = [0, 0, 1.22 * 2], cross = (p: number[], q: number[]) => [p[1]! * q[2]! - p[2]! * q[1]!, p[2]! * q[0]! - p[0]! * q[2]!, p[0]! * q[1]! - p[1]! * q[0]!], u = cross([a!, b!, c!], v).map((w, k) => w + d * v[k]!), turned = cross([a!, b!, c!], u).map((w, k) => v[k]! + 2 * w)
        for (const [k, want] of [1, 0, 3 + 2.44].entries()) expect([x, y, z][k]! + turned[k]!).toBeCloseTo(want, 3)
    })

    it('coatFigure lives in its own rhythm, with no jump, and the same at each order of times', () => {
        const pose = (part: ShaderPart, t: number) => [...(part.each!.pose as (t: number) => readonly (readonly number[])[])(t).flat(), ...(part.each!.look as (t: number) => readonly (readonly number[])[])(t).flat()]
        const make = () => coatFigure({ at: [[0, 0, 0], [1, 0, 0]] }), part = make(), all = Array.from({ length: 1200 }, (_, i) => pose(part, i / 30))
        const other = make()
        expect(pose(other, 20)).toEqual(all[600])
        expect(pose(other, 5)).toEqual(all[150])
        let most = 0
        for (let i = 1; i < all.length; i++) most = Math.max(most, ...all[i]!.map((v, k) => Math.abs(v - all[i - 1]![k]!)))
        expect(most).toBeLessThan(0.12)
        // Its weight goes to both legs, and its head to both sides. The other one is in another pose.
        for (const k of [2, 8]) { const values = all.map((row) => row[k]!); expect(Math.max(...values)).toBeGreaterThan(0.2); expect(Math.min(...values)).toBeLessThan(-0.2) }
        expect(all[300]!.slice(0, 4)).not.toEqual(all[300]!.slice(4, 8))
        // A statue does not move.
        expect(typeof coatFigure({ alive: 0 }).at).not.toBe('function')
    })
})
