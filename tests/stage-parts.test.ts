import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { runObjectsCommand } from '../src/film-cli'
import * as parts from '../src/parts'
import { block, burnEdge, castBell, coatFigure, hotMetal, metalSkin, paperSkin, stillWater, stoneSkin, studio, woodSkin } from '../src/parts'
import { PART_RECORDS } from '../src/parts/records'
import * as stage from '../src/stage'
import { compileFilm, definePart, film, letters, shader, type ImageOp, type ShaderOptions, type ShaderPart, type Stage, type Value } from '../src/stage'
import { authorError, functionsOf } from '../src/stage/gpu-glsl'
import { bundleGpuFilm, type GpuFilmSource } from '../src/stage/gpu-source'
import { startPreview } from '../src/stage/preview/server'
import type { GpuPicture } from '../src/stage/gpu-picture'
import type { ShaderData } from '../src/stage/gpu-shader'

const CAMERA = { eye: [0, -10, 1], target: [0, 0, 0] } as const
const SKIN = 'Surface skin(vec3 p, float id, inout vec3 n) { return surface(vec3(0.5), 0.5); }'
const WORLD = 'vec3 env(vec3 p, vec3 d, float rough) { return vec3(0.1); }\nvec3 toSun(vec3 p) { return vec3(0.0, 0.0, 1.0); }\nvec3 sun(vec3 p) { return vec3(1.0); }\nvec3 fill(vec3 p, vec3 n) { return vec3(0.2); }'
const world = (more: Partial<ShaderPart> = {}): ShaderPart => ({ name: 'room', kind: 'world', glsl: WORLD, ...more })
const thing = (more: Partial<ShaderPart> = {}): ShaderPart => ({ name: 'post', kind: 'thing', bound: 1, glsl: `float map(vec3 p) { return length(p) - 0.5; }\n${SKIN}`, ...more })
const of = (list: readonly ShaderPart[], more: Partial<ShaderOptions> = {}) => shader({ camera: CAMERA, parts: list, ...more })
/** A picture of parts at a time. `after` runs when the picture is on the stage. */
async function pictureOf(list: readonly ShaderPart[] | ((s: Stage) => readonly ShaderPart[]), time = 0.5, more: Partial<ShaderOptions> = {}, after: (s: Stage) => void = () => {}): Promise<GpuPicture<ShaderData>> {
    const compiled = await compileFilm(film({ width: 400, height: 300, fps: 10 }, (s) => { s.add(of(typeof list === 'function' ? list(s) : list, { shutter: 0, ...more })); after(s); s.wait(4) }))
    const op = compiled.frame(time).ops.find((one): one is ImageOp => one.kind === 'image' && !!one.image.gpu)!
    return op.image.gpu as GpuPicture<ShaderData>
}
const dataOf = async (...args: Parameters<typeof pictureOf>): Promise<ShaderData> => (await pictureOf(...args)).data
/** What a function gives in a film, where the fonts are. */
async function inFilm<T>(make: () => T): Promise<T> {
    let made!: T
    await compileFilm(film((s) => { made = make(); s.wait(1) }))
    return made
}
const uniform = (data: ShaderData, name: string) => data.uniforms.find((one) => one.name === name)!
const rows = (data: ShaderData, name: string, size = 4) => { const { values, list, counts } = uniform(data, name); return Array.from({ length: counts?.[0] ?? list }, (_, i) => [...values.subarray(i * size, (i + 1) * size)].map((v) => Math.round(v * 1e4) / 1e4)) }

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

    it('keep a field that has a space before it, and the number of a part that has the name of another one', () => {
        const paint = thing({ glsl: `vec3 color(vec3 p) { return p; }\nfloat map(vec3 p) { return length(p); }\nSurface skin(vec3 p, float id, inout vec3 n) { Surface s = surface(p, 0.5); s . color = color(p); return s; }` })
        expect(of([world(), paint]).options.glsl).toContain('s . color = post_color(p)')
        // The second of a name has the next number that no other part has as its name.
        const { uniforms } = of([world(), thing({ uniforms: { a: 1 } }), thing({ uniforms: { a: 2 } }), thing({ name: 'post2', uniforms: { a: 3 } }), thing({ uniforms: { a: 4 } })]).options
        expect(Object.fromEntries(Object.entries(uniforms!).filter(([name]) => name.endsWith('_a')))).toEqual({ post_a: 1, post3_a: 2, post2_a: 3, post4_a: 4 })
    })

    it('have their library where a film has a function or a value of that name', () => {
        const names = (glsl: string, values: Partial<ShaderOptions> = {}) => of([world(), thing({ uniforms: { tint: 1 }, glsl: `float shape(vec3 p) { return smin(length(p), heat(1.0).x, 0.1); }\nfloat map(vec3 p) { return shape(p); }\n${SKIN}` })], { glsl: `${glsl}\nvec3 light(Ray ray) { return see(ray); }`, ...values }).options
        expect(names('float smin(float a, float b, float k) { return a; }').glsl).toContain('float film_smin(float a, float b, float k) { return a; }')
        expect(names('#define heat(x) (x)\nfloat own(float x) { return heat(x); }').glsl).toContain('return film_heat(x); }')
        // A value of the film has its name inside too, and so has its count.
        const { glsl, uniforms } = names('float last() { return away[awayCount - 1] * noise; }', { uniforms: { away: [1, 2, 3, 4, 5], noise: 2, tint: 3 } })
        expect(glsl).toContain('return film_away[film_awayCount - 1] * film_noise; }')
        expect(Object.keys(uniforms!)).toEqual(expect.arrayContaining(['film_away', 'film_noise', 'tint', 'post_tint']))
        // What a picture calls by its name, and what has other arguments than the function of the composer, stay.
        const kept = names('float map(vec3 p) { return 1.0; }\nvec3 lit(vec3 c) { return c; }\nfloat near(vec3 p) { return 1.0; }\nfloat post_shape(vec3 p) { return 1.0; }').glsl
        expect(kept).toContain('float map(vec3 p) { return 1.0; }')
        expect(kept).toContain('vec3 lit(vec3 c)')
        expect(kept).toContain('float film_near(vec3 p)')
        expect(kept).toContain('float film_post_shape(vec3 p)')
        expect(() => names('float own() { return heat(2.0).x; }', { uniforms: { heat: 1 } })).toThrow(/heat is a function of the library, and a uniform has the same name/)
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
        for (const name of ['gl', 'vz', 'film']) wrong(thing({ name }), new RegExp(`the name of a part is "${name}".*is the name of another thing`))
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
        wrong(thing({ glsl: `float map(vec3 p) { return vz_x(p); }\nfloat vz_x(vec3 p) { return 1.0; }\n${SKIN}` }), /names that start with _, vz_ or gl_, or have __, are for the library/)
        wrong(thing({ glsl: `float _form(vec3 p) { return 1.0; }\nfloat map(vec3 p) { return _form(p); }\n${SKIN}` }), /_form cannot be a name of its own/)
        // A map that asks about all maps asks itself, also through a function of its own.
        wrong(thing({ glsl: `float around(vec3 p) { return near(p); }\nfloat map(vec3 p) { return around(p); }\n${SKIN}` }), /its map calls near, which looks at the maps of all things/)
        wrong(thing({ glsl: `float shadowMap(vec3 p) { return open(p, p); }\nfloat map(vec3 p) { return 1.0; }\n${SKIN}` }), /its shadowMap calls open/)
        expect(definePart(thing({ glsl: `float map(in highp vec3 p) { return 1.0; }\nSurface skin(const vec3 p, float i, inout vec3 nn) { return surface(p, contact(p, nn)); }` })).name).toBe('post')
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
        expect(() => of([world(), [thing()] as never])).toThrow(/part 1 is \[.*Give a part, such as studio\(\), and not the function or a list/)
        expect(() => of([thing()])).toThrow(/there is no world among the parts/)
        expect(() => of([world(), world({ name: 'hall' })])).toThrow(/there are 2 worlds, room and hall/)
        expect(() => of([world()], { up: 'y' })).toThrow(/parts have z up/)
        expect(() => of([world()], { glsl: 'vec4 paint(vec2 at) { return vec4(1.0); }' })).toThrow(/parts are in space, and the GLSL has paint/)
        const tool = (text: string, uniforms: ShaderPart['uniforms'] = { ink: ['#ff0000', '#00ff00'] }): ShaderPart => ({ name: 'wave', kind: 'tool', uniforms, glsl: `float rise(float x) { return ${text}; }` })
        const two = (a: ShaderPart, b: ShaderPart) => of([world(), thing({ needs: [a] }), thing({ name: 'other', needs: [b] })])
        expect(() => two(tool('x'), tool('x * 2.0'))).toThrow(/there are two tools wave, and their GLSL or their values are not the same/)
        expect(() => two(tool('x'), tool('x', { ink: ['#ff0000', '#0000ff'] }))).toThrow(/there are two tools wave/)
        expect(() => two(tool('x', { ink: () => 1 }), tool('x', { ink: () => 1 }))).toThrow(/there are two tools wave/)
        // The same tool two times is there one time.
        expect(Object.keys(two(tool('x'), tool('x')).options.uniforms!).filter((name) => name.startsWith('wave'))).toEqual(['wave_ink'])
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

describe('the skins of a part and of a film', () => {
    const paint = (color: string, more: Partial<ShaderPart> = {}): ShaderPart => ({ name: 'paint', kind: 'skin', uniforms: { tint: color }, gives: ['deep'], glsl: 'float deep(vec3 p) { return p.x; }\nSurface skin(vec3 p, float id, inout vec3 n) { return surface(tint, 0.5); }', ...more })
    const wears = (skins: Record<string, ShaderPart>, more: Partial<ShaderPart> = {}) => thing({ skins, glsl: 'float map(vec3 p) { return length(p) - red_deep(p); }\nSurface skin(vec3 p, float id, inout vec3 n) { if (id > 0.5) return blue(p, n); Surface s = red(p, n); s.color = s.color; return s; }', ...more })
    const LIGHT = 'vec3 light(Ray ray) { Hit h = march(ray); return oak(h, ray).color; }\nfloat map(vec3 p) { return length(p) - oak_deep(p); }'

    it('are functions of the names that the part gives them, and each skin is in the program one time', () => {
        const red = paint('#ff0000'), { glsl, uniforms } = of([world(), wears({ red, blue: paint('#0000ff') }), wears({ red, blue: paint('#00ff00') }, { name: 'bar' }), thing({ name: 'ball', skin: paint('#ff0000') })]).options
        // Three skins: the red one is one, also where it is made two times.
        expect(Object.fromEntries(Object.entries(uniforms!).filter(([name]) => name.endsWith('_tint')))).toEqual({ paint_tint: '#ff0000', paint2_tint: '#0000ff', paint3_tint: '#00ff00' })
        expect(glsl).toContain('Surface post_red(vec3 p, inout vec3 n) { return paint_skin(p, 0.0, n); }')
        expect(glsl).toContain('Surface post_blue(vec3 p, inout vec3 n) { return paint2_skin(p, 0.0, n); }')
        expect(glsl).toContain('Surface bar_blue(vec3 p, inout vec3 n) { return paint3_skin(p, 0.0, n); }')
        expect(glsl).toContain('#define post_red_deep paint_deep')
        expect(glsl).toContain('if (id > 0.5) return post_blue(p, n)')
        expect(glsl).toContain('return length(p) - post_red_deep(p)')
        expect(glsl.match(/Surface paint_skin\(/g)).toHaveLength(1)
        // A world has no number of a place.
        expect(of([world({ skins: { boards: red } })]).options.glsl).toContain('Surface room_boards(vec3 p, inout vec3 n) { nth = 0; return paint_skin(p, 0.0, n); }')
    })

    it('can wear skins, and what is worn comes first', () => {
        const inner = paint('#ff0000'), outer: ShaderPart = { name: 'rust', kind: 'skin', skins: { under: inner }, glsl: 'Surface skin(vec3 p, float id, inout vec3 n) { return under(p, n); }' }, { glsl } = of([world(), thing({ skin: outer })]).options
        expect(glsl.indexOf('Surface paint_skin(')).toBeLessThan(glsl.indexOf('Surface rust_under('))
        expect(glsl.indexOf('Surface rust_under(')).toBeLessThan(glsl.indexOf('Surface rust_skin('))
    })

    it('are in a film with no parts, which keeps its own samples, light and names', async () => {
        const compiled = await compileFilm(film({ width: 400, height: 300 }, (s) => { s.add(shader({ camera: CAMERA, skins: { oak: paint('#ff0000') }, glsl: LIGHT })); s.wait(1) }))
        const picture = compiled.frame(0.5).ops.find((one): one is ImageOp => one.kind === 'image' && !!one.image.gpu)!.image.gpu as GpuPicture<ShaderData>, { glsl } = picture.data
        expect(picture).toMatchObject({ samples: { film: 16 } })
        expect((picture as { adapts?: { most: number } }).adapts?.most).toBe(16)
        expect(picture.data.mostLight).toBeUndefined()
        expect(glsl).toContain('Surface oak(inout Hit h, Ray r) { nth = 0; away = vzAway = h.t; toEye = -r.direction; here = r.origin + r.direction * h.t; return paint_skin(h.p, h.id, h.n); }')
        expect(glsl).toContain('#define oak_deep paint_deep')
        // Nothing of what holds parts together.
        for (const name of ['meetAll', 'vzPath', 'open(', 'contact(']) expect(glsl).not.toContain(name)
        expect([...functionsOf(glsl).keys()]).toEqual(['paint_deep', 'paint_skin', 'oak', 'light', 'map'])
        // A film with parts has them too, under a name of its own where a part has that name.
        expect(of([world(), thing()], { skins: { near: paint('#ff0000') }, glsl: 'vec3 light(Ray ray) { Hit h = meetAll(ray, 9.0); return near(h, ray).color; }' }).options.glsl).toContain('return film_near(h, ray).color')
    })

    it('have names of the composer for the air, and a film has its own', () => {
        const haze: ShaderPart = { name: 'haze', kind: 'air', glsl: 'vec4 through(Ray r, float t) { return vec4(worldSun(r.origin), 1.0); }' }
        expect(of([world(), thing(), haze], { glsl: 'vec3 worldSun(vec3 p) { return vec3(0.1); } vec3 light(Ray ray) { return see(ray) + worldSun(ray.origin); }' }).options.glsl).toContain('return see(ray) + film_worldSun(ray.origin)')
        // The sun with nothing in its way is a function with no argument. Another one with that name is the world's own.
        const sun = (more: string) => of([{ ...world(), glsl: `${world().glsl}\n${more}` }, thing(), { ...haze, glsl: haze.glsl.replace('worldSun(', 'worldSunColor(') }]).options.glsl
        expect(sun('vec3 sunColor() { return vec3(1.0); }')).toMatch(/vec3 worldSunColor\(vec3 p\) \{ return \w+_sunColor\(\); \}/)
        for (const own of ['vec3 sunColor(vec3 d) { return d; }', 'float sunColor() { return 1.0; }']) expect(sun(own)).toMatch(/vec3 worldSunColor\(vec3 p\) \{ return \w+_sun\(p\); \}/)
        // Without air that asks, nothing of it is in the picture.
        expect(of([world(), thing()]).options.glsl).not.toContain('worldSun')
    })

    it('stop at a skin that cannot be', () => {
        const wrong = (part: ShaderPart, say: RegExp) => expect(() => definePart(part)).toThrow(say)
        for (const [skins, said] of [[null, 'null'], [[paint('#ff0000')], 'a list'], [paint('#ff0000'), 'a skin']] as const) {
            wrong(thing({ skins: skins as never }), new RegExp(`part post: skins is ${said}\\. Give skins by their names in the GLSL, such as skins: \\{ oak: woodSkin\\(\\) \\}`))
            expect(() => shader({ camera: CAMERA, skins: skins as never, glsl: LIGHT })).toThrow(new RegExp(`shader: skins is ${said}\\. Give skins by their names`))
        }
        wrong(wears({ red: paint('#ff0000'), blue: paint('#0000ff') }, { glsl: `float map(vec3 p) { return red_depp(p); }\n${SKIN}` }), /it calls red_depp, and the skin red has no such function\. It gives red_deep/)
        wrong(wears({ wall: paint('#ff0000'), wall_b: paint('#0000ff') }, { glsl: `float map(vec3 p) { return wall_b_depp(p); }\n${SKIN}` }), /it calls wall_b_depp, and the skin wall_b has no such function\. It gives wall_b_deep/)
        // In a macro and in a value too.
        wrong(wears({ red: paint('#ff0000') }, { glsl: `#define D(p) red_depp(p)\nfloat map(vec3 p) { return D(p); }\n${SKIN}` }), /it calls red_depp/)
        wrong(wears({ red: paint('#ff0000') }, { glsl: `float most = red_depp(vec3(0.0));\nfloat map(vec3 p) { return most; }\n${SKIN}` }), /it calls red_depp/)
        // Two skins that give one name, in a part and in a film.
        const two = { wall: paint('#ff0000', { gives: ['b_deep'], glsl: 'float b_deep(vec3 p) { return p.x; }\nSurface skin(vec3 p, float id, inout vec3 n) { return surface(tint, 0.5); }' }), wall_b: paint('#0000ff') }
        wrong(wears(two), /part post: the skins wall and wall_b both have a function wall_b_deep\. Give one of them another name/)
        expect(() => shader({ camera: CAMERA, skins: two, glsl: LIGHT })).toThrow(/the skins wall and wall_b both have the name wall_b_deep\. Give one of them another name/)
        expect(definePart(wears({ wall: two.wall, wall_b: paint('#0000ff', { gives: [] }) }, { glsl: `float map(vec3 p) { return wall_b_deep(p); }\n${SKIN}` })).name).toBe('post')
        // Another skin can have a longer name that starts with it, and a comment can say what it likes.
        expect(definePart(thing({ skins: { wall: paint('#ff0000'), wall_b: paint('#0000ff') }, glsl: `// wall_depp(p)\nfloat map(vec3 p) { return wall_b_deep(p) + wall_deep(p); /* wall_x(p) */ }\nSurface skin(vec3 p, float id, inout vec3 n) { return wall(p, n); }` })).name).toBe('post')
        expect(() => of([world(), paint('#ff0000')])).toThrow(/part 1 is the skin paint, and nothing wears it\. Give it to a thing: skin: paint\(\)/)
        wrong(wears({ red: thing() }), /part post: skins\.red is a thing\. Give a part of the kind skin, such as woodSkin\(\)/)
        wrong(wears({ red: woodSkin as never }), /skins\.red is a function/)
        wrong(thing({ skin: woodSkin as never }), /skin is a function\. Give a part of the kind skin/)
        wrong(thing({ skins: { map: paint('#ff0000') } }), /its GLSL and its values both have the name map/)
        wrong(thing({ skins: { mix: paint('#ff0000') } }), /mix cannot be a name of its own/)
        wrong(thing({ skins: { red: paint('#ff0000') }, uniforms: { red_deep: 1 } }), /red_deep is a function of the skin red/)
        wrong({ name: 'wave', kind: 'tool', skins: { red: paint('#ff0000') }, glsl: 'float rise(float x) { return x; }' }, /skins is for a thing, a world, air or a skin, and this is a tool/)
        const alone = (more: Partial<ShaderOptions>, say: RegExp) => expect(() => shader({ camera: CAMERA, skins: { oak: paint('#ff0000') }, glsl: LIGHT, ...more })).toThrow(say)
        alone({ skins: {} }, /skins is \{\}\. Give a skin by its name in the GLSL/)
        alone({ skins: { oak: woodSkin as never } }, /skins\.oak is a function/)
        alone({ skins: { 'my oak': paint('#ff0000') } }, /"my oak" cannot be the name of a skin/)
        alone({ glsl: `${LIGHT}\nfloat oak_deep(vec3 p) { return 1.0; }` }, /the GLSL has oak_deep, and the skin oak has that name too/)
        alone({ uniforms: { oak: 1 } }, /a value and a skin have the name oak/)
        alone({ up: 'y' }, /skins have z up/)
        alone({ glsl: 'float rise(float x) { return x; }' }, /the GLSL has no function that the picture starts with/)
        alone({ glsl: 'vec4 paint(vec2 at) { return vec4(1.0); }', camera: undefined as never }, /skins are in space, and the GLSL has paint/)
        alone({ skins: { oak: paint('#ff0000', { glsl: 'float deep(vec3 p) { return 1.0; }\nSurface skin(vec3 p, float id, inout vec3 n) { return surface(tint * contact(p, n), 0.5); }' }) } }, /the skin paint asks about all things with open, contact or near, and there are no parts/)
    })
})

describe('a picture of parts', () => {
    it('has samples and a limit of light of its own, and those of the film where it says', async () => {
        const own = await pictureOf([world()]), said = await pictureOf([world()], 0.5, { samples: 8, mostLight: 3 })
        expect(own).toMatchObject({ samples: { film: 16 }, adapts: { most: 32 } })
        expect(own.data.mostLight).toBe(12)
        expect(said).toMatchObject({ samples: { film: 8 } })
        expect(said.data.mostLight).toBe(3)
    })

    it('has the points of a part, and no values of a picture without parts', async () => {
        const data = await dataOf([world(), thing({ points: { flies: { at: [[0, 0, 1]] } } })])
        expect(data.points.map(({ name }) => name)).toEqual(['post_flies'])
        expect((await pictureOf([world()])).data.sources).toBeDefined()
    })

    it('has the places of the largest things in textures where all of them are too many values', async () => {
        const many = (name: string, n: number) => thing({ name, at: (t) => Array.from({ length: n }, (_, i) => [i, t, 0] as const), each: { a: () => Array.from({ length: n }, () => [1, 2, 3, 4]), b: () => Array.from({ length: n }, () => [1, 2, 3, 4]) } })
        const parts = [world(), many('small', 6), many('large', 32), ...['next', 'third', 'fourth', 'fifth', 'sixth', 'seventh'].map((name) => many(name, 30))]
        const data = await dataOf(parts)
        expect(data.textures.map(({ name }) => name)).toEqual(['large_vzRows', 'next_vzRows'])
        expect(data.uniforms.some(({ name }) => name === 'third_vzRow0')).toBe(true)
        expect(data.uniforms.reduce((sum, { list }) => sum + Math.max(1, list), 0)).toBeLessThan(960)
        // Other long lists count too, and a texture is taken where one is free only.
        const long = await dataOf([world({ uniforms: { list: Array.from({ length: 200 }, () => [1, 2, 3]) } }), ...parts.slice(1)]), full = await dataOf([world({ textures: Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`at${i}`, [[0, 0, i]]])) }), ...parts.slice(1)])
        expect(long.textures.map(({ name }) => name)).toEqual(['large_vzRows', 'next_vzRows', 'third_vzRows'])
        expect(full.textures.filter(({ name }) => name.endsWith('vzRows'))).toHaveLength(1)
    })
})

describe('the places of a thing', () => {
    it('turn, scale and move it, and have a ball around what is in its bound', async () => {
        const data = await dataOf([world(), thing({ bound: [[0, -0.1, 0], [2, 0.1, 1]], at: [[1, 2, 3], { at: [0, 0, 1], turn: Math.PI / 2, scale: 2 }, { at: [5, 5, 5], scale: 0 }], each: { tint: ['#ffffff', '#000000', '#ff0000'], word: [4, 5, 6], size2: [[1, 2], [3, 4], [5, 6]] } })])
        expect(rows(data, 'post_vzRow0')).toEqual([[1, 2, 3, 1], [0, 0, 1, 2], [5, 5, -99995, 0.001]])
        // Three numbers of its turn, and its own number.
        expect(rows(data, 'post_vzRow1')[1]).toEqual([0, 0, 0.7071, 1])
        // It leans to its back, which is +y, and rolls to its right.
        const leans = rows(await dataOf([world(), thing({ at: [{ at: [0, 0, 0], lean: 0.4 }, { at: [0, 0, 0], roll: 0.4 }] })]), 'post_vzRow1').map((row) => row.slice(0, 3))
        expect(leans).toEqual([[-0.1987, 0, 0], [0, 0.1987, 0]])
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
    it('have a record and a film each, and nothing of the stage', async () => {
        const made = parts as unknown as Record<string, (options: object) => ShaderPart>
        expect(PART_RECORDS.map(({ name }) => name).sort()).toEqual(Object.keys(parts).sort())
        expect(Object.keys(parts).filter((name) => Object.hasOwn(stage, name))).toEqual([])
        for (const { name, kind, call, tags, related, module, summary } of PART_RECORDS) {
            if (name === 'sums') expect(parts.sums().pieces(0)).toEqual([expect.objectContaining({ scale: 0 })])
            else if (kind === 'object') expect(await inFilm(() => parts.overlay(parts.stream())), name).toBeInstanceOf(stage.ShaderNode)
            else {
                const part = await inFilm(() => made[name]!(name === 'block' ? { words: ['A'] } : name === 'cellPanel' ? { values: [1, -1] } : name === 'splinters' ? { at: 1 } : name === 'cards' ? { sheets: { apple: stage.rect(1, 1) }, at: [[0, 0, 0]] } : {}))
                expect(part.kind, name).toBe(kind === 'person' ? 'thing' : kind)
                expect(part.name, name).toBe(name)
            }
            expect(call, name).toContain(`${name}(`)
            expect(module).toBe('vizmatic/parts')
            expect(tags.split(', ').length, name).toBeGreaterThan(5)
            expect(summary, name).toMatch(/: take (it|them) for .*\.$/)
            expect(readFileSync(`catalog/examples/${name}.ts`, 'utf8'), name).toContain(`${name}(`)
            for (const other of related) expect(other.includes('/') || PART_RECORDS.some((one) => one.name === other) || Object.hasOwn(stage, other), `${name} ${other}`).toBe(true)
            expect(() => (name === 'overlay' ? parts.overlay(parts.stream(), { wrong: 1 } as never) : made[name]!({ wrong: 1 }))).toThrow(/there is no option wrong\. The options are /)
        }
    })

    it('are in the list of the objects', () => {
        let text = ''
        const write = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => { text += String(chunk); return true })
        try { runObjectsCommand(['--json']) } finally { write.mockRestore() }
        expect(JSON.parse(text).parts.map(({ name }: { name: string }) => name)).toEqual(PART_RECORDS.map(({ name }) => name))
    })

    it('are in a film that a browser draws, with the one engine of its page', async () => {
        const file = resolve('catalog/examples/block.ts'), gpu = new TextDecoder().decode(await bundleGpuFilm({ file } as GpuFilmSource))
        expect(gpu).toMatch(/from"\.\/engine\/stage\.js"/)
        const preview = await startPreview({ file, port: 0 })
        let page: string
        try { page = await (await fetch(new URL('/film.js', preview.url))).text() } finally { await preview.close() }
        expect(page).toMatch(/from "\/stage\/stage\.js"/)
        // The part is in the bundle, and the engine is not.
        for (const text of [gpu, page]) { expect(text).toContain('float outline(vec2 q)'); expect(text.length).toBeLessThan(200_000); expect(text).not.toContain('definePart: the part is') }
    }, 60_000)

    it('are drawn one time where nothing moves', async () => {
        const rests = async (make: () => readonly ShaderPart[]) => (await dataOf(() => make(), 0.5, { shutter: 1 / 60 })).times.every((time) => time === 0)
        expect(await rests(() => [studio(), block({ words: ['A', 'B'], edges: ['1', '2'] }), castBell({ words: ['C'] }), coatFigure({ alive: 0, wind: 0 })])).toBe(true)
        expect(await rests(() => [stillWater(), castBell()])).toBe(false)
        const skins = [woodSkin(), woodSkin({ kind: 'birch' }), woodSkin({ kind: 'painted' }), metalSkin({ green: 0.5 }), metalSkin({ kind: 'steel' }), metalSkin({ kind: 'lead' }), metalSkin({ kind: 'iron' }), hotMetal(), stoneSkin(), stoneSkin({ kind: 'brick', lime: 0.5 }), stoneSkin({ kind: 'concrete' }), stoneSkin({ kind: 'tile' }), paperSkin(), burnEdge()]
        for (const skin of skins) expect(await rests(() => [studio(), thing({ skin })]), skin.name).toBe(true)
        // A heat that moves is read at each time, and a spring that goes past its end is at its end.
        const heat = async (make: (t: number) => number) => uniform(await dataOf(() => [studio(), thing({ skin: hotMetal({ heat: make }) })], 2), 'hotMetal_heat_').values[0]
        expect(await heat((t) => 0.1 * t)).toBeCloseTo(0.2, 6)
        expect(await heat((t) => 1 + 0.1 * t)).toBe(1)
        expect(await heat((t) => 1 - 900 * t)).toBe(0)
    })

    it('stop at options that cannot be', async () => {
        await inFilm(() => letters(['A'], { weight: 700 }))
        await inFilm(() => letters(['A'], { font: 'serif', weight: 700 }))
        const wrong: [() => unknown, RegExp][] = [
            [() => studio({ light: 'noon' as never }), /studio: light is "noon"\. Give 'day' or 'evening'/], [() => studio({ panes: [0, 2] }), /studio: panes is \[0,2\]/], [() => studio({ sun: 2 }), /studio: sun is 2\. Give a number from 0 to 1/], [() => studio({ wall: 5 as never }), /studio: wall is 5\. Give a color/],
            [() => stillWater({ sun: [0, 1, -1] }), /stillWater: the height of the sun is/], [() => stillWater({ water: 5 as never }), /stillWater: water is 5/], [() => stillWater({ fog: 9 }), /stillWater: fog is 9/],
            [() => block({ words: [] }), /block: words is \[\]/], [() => block({ words: ['A', ['B']] as never }), /block: word 1 is \["B"\].*a list of lists for rows/], [() => block({ words: ['A'], width: -1 }), /block: width is -1/], [() => block({ words: ['A'], at: null as never }), /block: at is null\. Give a point/], [() => block({ words: ['A'], at: [] }), /block: at is an empty list/],
            [() => block({ words: ['A'], at: [{ at: [0, 0, 0], width: -1 }] }), /block: width of place 0 is -1/], [() => block({ words: ['A'], at: [{ at: [0, 0, 0], word: 'B' }] }), /block: word of place 0 is "B", which is not in words/], [() => block({ words: ['A'], at: [{ at: [0, 0, 0], text: 'B' } as never] }), /block: place 0 has no text/], [() => block({ words: ['A'], at: { at: [0, 0, 0], turn: 'left' as never } }), /block: turn of at is "left"/], [() => block({ words: ['A'], ink: [1, 0, 0] as never }), /block: ink is \[1,0,0\]\. Give a color/],
            [() => castBell({ words: ['A'], at: [{ at: [0, 0, 0], word: 3 }] }), /castBell: word of place 0 is 3, and there are 1 words/], [() => castBell({ at: [{ at: [0, 0, 0], green: 3 }] }), /castBell: green of place 0 is 3/], [() => castBell({ at: [{ turn: 1 } as never] }), /castBell: place 0 is \{"turn":1\}/], [() => castBell({ at: [{ at: [0, 0, 0], clapper: 'x' as never }] }), /castBell: clapper of place 0 is "x"/],
            [() => coatFigure({ at: [{ at: [0, 0, 0], head: 'crown' as never }] }), /coatFigure: head of place 0 is "crown"/], [() => coatFigure({ at: [{ at: [0, 0, 0], weight: 9 }] }), /coatFigure: weight of place 0 is 9/], [() => coatFigure({ at: [{ at: [0, 0, 0], look: [1] as never }] }), /coatFigure: look of place 0 is \[1\]/], [() => coatFigure({ at: [{ at: [0, 0, 0], reach: [0, 0] as never }] }), /coatFigure: reach of place 0 is \[0,0\]/], [() => coatFigure({ at: [{ at: [0, 0, 0], step: 'a' as never }] }), /coatFigure: step of place 0 is "a"/],
        ]
        wrong.push(
            [() => woodSkin({ kind: 'pine' as never }), /woodSkin: kind is "pine"\. Give 'oak', 'birch', 'weathered' or 'painted'/], [() => woodSkin({ along: 'turned' as never }), /woodSkin: along is "turned"\. Give 'x', 'y' or 'z'/], [() => woodSkin({ plank: -1 }), /woodSkin: plank is -1\. Give a number from 0 to 100/], [() => woodSkin({ color: 5 as never }), /woodSkin: color is 5\. Give a color/], [() => woodSkin({ size: 0 }), /woodSkin: size is 0/], [() => woodSkin({ bump: 3 }), /woodSkin: bump is 3\. Give a number from 0 to 2/],
            [() => metalSkin({ kind: 'steel', green: 0.5 }), /metalSkin: green is for bronze and brass, and this is steel\. Give age, which is its rust/], [() => metalSkin({ kind: 'gold' as never }), /metalSkin: kind is "gold"/], [() => metalSkin({ brush: 2 }), /metalSkin: brush is 2/],
            [() => hotMetal({ heat: 2 }), /hotMetal: heat is 2\. Give a number from 0 to 1/], [() => hotMetal({ skin: metalSkin as never }), /hotMetal: skin is a function\. Give a part of the kind skin, such as metalSkin/],
            [() => stoneSkin({ block: 0.5 as never }), /stoneSkin: block is 0\.5\. Give how long and how high a block is, such as \[0\.6, 0\.3\], or 'one' for one piece/], [() => stoneSkin({ block: [0.5, 0] }), /stoneSkin: the height of block is 0/], [() => stoneSkin({ kind: 'concrete', joint: 0.01 }), /stoneSkin: there is a joint, and concrete has no joints\. Leave joint out/], [() => stoneSkin({ block: 'one', mortar: '#ffffff' }), /stoneSkin: there is a mortar, and one piece has no joints/], [() => hotMetal({ scale: 0.5 } as never), /hotMetal: there is no option scale/], [() => burnEdge({ at: 0.5 } as never), /burnEdge: there is no option at/], [() => stoneSkin({ lime: 0.5 }), /stoneSkin: lime is for brick, and this is ashlar/], [() => stoneSkin({ kind: 'brick', joint: 0.05 }), /stoneSkin: joint is 0\.05\. Give a number from 0 to 0\.0375/],
            [() => paperSkin({ fibers: 2 }), /paperSkin: fibers is 2/], [() => burnEdge({ way: [0, 0, 0] }), /burnEdge: way is \[0,0,0\]/], [() => burnEdge({ from: [0, 0, 0], way: [1, 0, 0] }), /burnEdge: there is more than one of way, from and mark/], [() => burnEdge({ mark: 'HOT' as never }), /burnEdge: mark is "HOT"\. Give letters, such as letters\('HOT'/], [() => burnEdge({ plane: 'xz' }), /burnEdge: plane is that of mark/],
            [() => block({ words: ['A'], skin: woodSkin as never }), /block: skin is a function\. Give a part of the kind skin, such as woodSkin\(\)/], [() => block({ words: ['A'], skin: woodSkin(), material: 'wood' }), /block: there is a skin and a material\. Give the skin alone/], [() => block({ words: ['A'], skin: woodSkin(), at: [{ at: [0, 0, 0], color: '#ff0000' }] }), /block: there is a skin, and place 0 has a color/],
            [() => castBell({ skin: studio() as never }), /castBell: skin is \{"name":"studio"/], [() => castBell({ skin: metalSkin(), green: 0.5 }), /castBell: there is a skin and green, which is of its bronze/], [() => castBell({ skin: metalSkin(), at: [{ at: [0, 0, 0], heat: 0.5 }] }), /castBell: there is a skin, and place 0 has heat/],
        )
        for (const [make, say] of wrong) expect(make, String(make)).toThrow(say)
        // A letter that no font has stops the film, and is no box.
        await inFilm(() => letters(['A'], { font: 'noto', weight: 700 }))
        await expect(inFilm(() => block({ words: ['A', '日本'] }))).rejects.toThrow(/block: the font sans has no letter "日" of "日本"/)
        await expect(inFilm(() => castBell({ words: ['Жизнь'] }))).resolves.toBeDefined()
        await expect(film({ bloom: 0, font: 'mono' }, (s) => { block({ words: ['日'] }); s.wait(1) }).compile()).rejects.toThrow(/the font mono has no letter/)
    })

    it('take a point, a place, or a list of them, also from a function', async () => {
        const row0 = async (part: () => ShaderPart) => rows(await dataOf(() => [studio(), part()], 1), `${(await inFilm(part)).name}_vzRow0`).map((row) => row.slice(0, 3))
        for (const make of [(at: never) => block({ words: ['A', 'B'], at }), (at: never) => castBell({ at }), (at: never) => coatFigure({ at })]) {
            expect(await row0(() => make([1, 2, 3] as never))).toEqual([[1, 2, 3]])
            expect(await row0(() => make({ at: [1, 2, 3] } as never))).toEqual([[1, 2, 3]])
            expect(await row0(() => make([[1, 2, 3], { at: [4, 5, 6] }] as never))).toEqual([[1, 2, 3], [4, 5, 6]])
            expect((await row0(() => make(((t: number) => [t, 2, 3]) as never)))[0]).toEqual([1, 2, 3])
            expect((await row0(() => make(((t: number) => [[t, 2, 3], [4, 5, 6]]) as never))).slice(0, 2)).toEqual([[1, 2, 3], [4, 5, 6]])
        }
    })

    it('have at the first frame what the film says after it made them', async () => {
        let lift!: Value
        const list = (s: Stage) => { lift = s.value(0); return [studio(), block({ words: ['A'], at: (_, row) => row.map((place) => ({ ...place, at: [0, 0, lift.value], paint: lift.value })), edges: ['1'] }), castBell({ at: () => [0, 0, lift.value], green: lift }), coatFigure({ alive: 0, at: () => [0, 0, lift.value] })] }
        const data = await dataOf(list, 0, {}, () => { lift.set(0.5) })
        for (const name of ['block', 'castBell', 'coatFigure']) expect(rows(data, `${name}_vzRow0`)[0]![2], name).toBe(0.5)
        expect(rows(data, 'castBell_vzRow3')[0]).toContain(0.5)
    })

    it('give each place what it says', async () => {
        const each = (part: ShaderPart, key: string) => part.each![key] as readonly (readonly number[])[]
        expect(each(await inFilm(() => block({ words: ['A'], at: [{ at: [0, 0, 0], glow: 0.4, relief: 0.3, paint: 1.2 }] })), 'lit')).toEqual([0.4])
        expect(each(coatFigure({ alive: 0, at: [{ at: [0, 0, 0], reach: [-0.3, 0.4, 1.2] }, [1, 0, 0]] }), 'hand')).toEqual([[-0.3, 0.4, 1.2, 1], [0, 0, 0, 0]])
        // A step and an arm need more room.
        const [stands, walks, reaches] = coatFigure({ alive: 0, at: [[0, 0, 0], { at: [0, 0, 0], walk: 1 }, { at: [0, 0, 0], reach: [-0.3, 0.4, 1.2] }] }).bounds as readonly (readonly (readonly number[])[])[]
        expect(walks![1]![1]!).toBeGreaterThan(0.54)
        expect(stands![1]![1]!).toBeLessThan(0.5)
        expect(reaches![1]![2]!).toBeGreaterThan(2)
        const sun = (value: number) => studio({ sun: value }).uniforms!.sunLight as readonly number[]
        expect(sun(0.5).map((v) => v * 2)).toEqual(sun(1))
        expect(sun(0)).toEqual([0, 0, 0])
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
