import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { decode } from 'fast-png'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { block, burnEdge, cards, castBell, cellPanel, coatFigure, dustPuffs, farWorld, flyingDrops, glass, hotMetal, lensBurst, lightShafts, metalSkin, overlay, paperSkin, signs, smokeWisps, splinters, stillWater, stoneSkin, studio, thingGrid, woodSkin, type CardsOptions, type GlassOptions, type Sign, type SignsOptions } from '../src/parts'
import { cellColor, compileFilm, film, group, hours, letters, linearColor, rect, shader, type ShaderOptions, type ShaderPart } from '../src/stage'
import { renderFilmFrame } from '../src/stage/export'
import { renderPlates } from '../src/stage/plates'
import { startPreview } from '../src/stage/preview/server'
import { tabletop } from '../src/tabletop'

const SKIN = 'Surface skin(vec3 p, float id, inout vec3 n) { return surface(tint, 1.0); }'
/** A world with no light but the one of `fill`, so that a thing has its own color. Its floor is at z = -1. */
const dark = (more: Partial<ShaderPart> = {}, glsl = ''): ShaderPart => ({
    name: 'dark', kind: 'world', reach: 0.001, ...more,
    glsl: `vec3 env(vec3 p, vec3 d, float rough) { return vec3(0.0); }\nvec3 toSun(vec3 p) { return vec3(0.0, 0.0, 1.0); }\nvec3 sun(vec3 p) { return vec3(0.0); }\nvec3 fill(vec3 p, vec3 n) { return vec3(1.0); }\n${glsl}`,
})
const ball = (name: string, tint: string, more: Partial<ShaderPart> = {}): ShaderPart => ({ name, kind: 'thing', bound: 0.6, uniforms: { tint }, glsl: `const float SIZE = 0.5;\nfloat shape(vec3 p) { return length(p) - SIZE; }\nfloat map(vec3 p) { return shape(p); }\n${SKIN}`, ...more })

describe.runIf(process.env.VIZMATIC_BROWSER_TESTS === '1')('parts in a browser', () => {
    let folder = ''
    beforeAll(async () => {
        vi.stubEnv('VIZMATIC_BROWSER_EXECUTABLE_PATH', process.env.VIZMATIC_BROWSER_EXECUTABLE_PATH ?? chromium.executablePath())
        folder = await mkdtemp(join(tmpdir(), 'vizmatic-parts-'))
    })
    afterAll(async () => {
        await rm(folder, { recursive: true, force: true })
        vi.unstubAllEnvs()
    })

    /** A still of 160 by 90. The camera looks along y, and a unit at y = 0 is 10 pixels. */
    async function stillOf(parts: () => readonly ShaderPart[], more: Partial<ShaderOptions> = {}, time = 1) {
        const compiled = await compileFilm(film({ width: 160, height: 90, fps: 30, bloom: 0, background: '#000000' }, (s) => {
            s.add(shader({ camera: { eye: [0, -10, 0], target: [0, 0, 0], lens: 100 }, samples: 1, shutter: 0, tone: 'plain', glare: 0, parts: parts(), ...more }))
            s.wait(2)
        }))
        const { outputPath } = await renderFilmFrame(compiled, time, join(folder, `${Math.round(performance.now() * 1000)}.png`), { width: 160, dither: false })
        const { data, channels } = decode(await readFile(outputPath))
        return { at: (x: number, y: number) => [0, 1, 2].map((c) => data[(y * 160 + x) * channels + c]!), mean: Uint8Array.from(data).reduce((sum, v) => sum + v, 0) / data.length, pixels: Array.from({ length: 160 * 90 }, (_, i) => [0, 1, 2].map((c) => data[i * channels + c]!)) }
    }
    // A surface gives back a little less than its color, because it also mirrors.
    const near = (a: readonly number[], b: readonly number[], by = 6) => a.forEach((v, i) => expect(Math.abs(v - b[i]!), `${a} and ${b}`).toBeLessThanOrEqual(by))
    const BLACK = [0, 0, 0]

    it('draws things with the same names, each with its own color, at its places', async () => {
        const still = await stillOf(() => [
            dark(),
            ball('red', '#ff0000', { at: [-4, 0, 0] }),
            ball('green', '#00ff00', { at: [{ at: [0, 0, 0], scale: 2 }, { at: [0, 0, 3], scale: 0 }] }),
            // A bar that is turned a quarter to the left, so that its end is away from the camera, and one that is not.
            ball('blue', '#0000ff', { bound: [[-0.2, -0.2, -0.2], [2, 0.2, 0.2]], at: [{ at: [4, 0, 2] }, { at: [4, 0, -2], turn: Math.PI / 2 }], each: { more: ['#000000', '#ff0000'] }, glsl: `float map(vec3 p) { return sdBox(p - vec3(1.0, 0.0, 0.0), vec3(1.0, 0.2, 0.2)); }\nSurface skin(vec3 p, float id, inout vec3 n) { return surface(tint + more + (nth == 1 ? vec3(0.0, 1.0, 0.0) : vec3(0.0)), 1.0); }` }),
        ])
        near(still.at(40, 45), [255, 0, 0])
        near(still.at(80, 45), [0, 255, 0])
        near(still.at(88, 45), [0, 255, 0])
        near(still.at(80, 15), BLACK)
        near(still.at(135, 25), [0, 0, 255])
        near(still.at(135, 65), BLACK)
        near(still.at(120, 65), [255, 255, 255])
    }, 60_000)

    it('draws many places from a texture, in groups', async () => {
        const at = Array.from({ length: 60 }, (_, i) => [(i % 12) - 5.5, 0, Math.floor(i / 12) - 2] as const)
        const still = await stillOf(() => [dark(), ball('dot', '#ffffff', { at, each: { shade: at.map((_, i) => (i % 2 === 0 ? 1 : 0.2)) }, bound: 0.4, glsl: 'float map(vec3 p) { return length(p) - 0.35; }\nSurface skin(vec3 p, float id, inout vec3 n) { return surface(vec3(shade, nth % 2 == 0 ? 1.0 : 0.2, shade) * tint, 1.0); }' })])
        for (const [i, [x, , z]] of at.entries()) near(still.at(Math.floor(80 + x * 10), Math.floor(45 - z * 10)), i % 2 === 0 ? [255, 255, 255] : [124, 124, 124])
        near(still.at(80, 40), BLACK)
    }, 60_000)

    it('has a world that mirrors things, shadows, lamps and air', async () => {
        const floor = 'float meet(Ray r) { return r.direction.z < 0.0 ? (-1.0 - r.origin.z) / r.direction.z : -1.0; }'
        // A mirror: what is over the floor is in it, in place of the blue world.
        const blue = dark({}, `${floor}\nvec3 ground(Ray r, float t, float open, out vec3 m, out float shine) { m = reflect(r.direction, UP); shine = 1.0; return vec3(0.0, 0.2, 0.0); }`)
        const mirror = await stillOf(() => [{ ...blue, glsl: blue.glsl.replace('return vec3(0.0); }', 'return vec3(0.0, 0.0, rough < 0.5 ? 0.5 : 0.0); }') }, ball('red', '#ff0000', { at: [0, 0, 0.5] })])
        near(mirror.at(80, 40), [255, 0, 0])
        near(mirror.at(80, 70), [255, 124, 0])
        near(mirror.at(40, 70), [0, 124, 188])
        // A floor that is lit as a thing: the sun from above, and the shadow of the ball.
        const lit = (parts: readonly ShaderPart[], glsl = '') => stillOf(() => [dark({}, `${floor}\nSurface skin(vec3 p, float t, inout vec3 n) { return surface(vec3(0.5), 1.0); }\n${glsl}`), ...parts], { camera: { eye: [0, -10, 4], target: [0, 0, -1], lens: 100 } })
        const sunny = { name: 'sunny', kind: 'world', glsl: `vec3 env(vec3 p, vec3 d, float rough) { return vec3(0.0); }\nvec3 toSun(vec3 p) { return vec3(0.0, 0.0, 1.0); }\nvec3 sun(vec3 p) { return vec3(1.0); }\nvec3 fill(vec3 p, vec3 n) { return vec3(0.0); }\n${floor}\nSurface skin(vec3 p, float t, inout vec3 n) { return surface(vec3(0.5), 1.0); }` } as const
        const shade = await stillOf(() => [sunny, ball('red', '#ff0000', { at: [0, 0, 0.5] })], { camera: { eye: [0, -10, 4], target: [0, 0, -1], lens: 100 } })
        near(shade.at(80, 45), BLACK, 8)
        expect(shade.at(40, 45)[0]!).toBeGreaterThan(150)
        // A lamp of a part, and air in front.
        const none = await lit([]), lamp = await lit([{ name: 'lamp', kind: 'tool', glsl: '', lights: [{ at: [-2, 0, 0], color: [0, 0, 4], reach: 3 }] }])
        expect(lamp.at(60, 45)[2]! - none.at(60, 45)[2]!).toBeGreaterThan(20)
        near(lamp.at(140, 45), none.at(140, 45))
        const air = await lit([{ name: 'haze', kind: 'air', glsl: 'vec4 through(Ray r, float t) { return vec4(0.0, 0.2, 0.0, 0.0); }' }])
        near(air.at(80, 45), [0, 124, 0])
    }, 60_000)

    describe('the dark foot of a thing', () => {
        /** A bright world. Its floor is at z = -1, or far away, and there can be a wall. */
        const bright = (floor = -1, wall = 90) => { const of = dark({ reach: 0.6 }, `float meet(Ray r) { float f = r.direction.z < 0.0 ? (${floor.toFixed(1)} - r.origin.z) / r.direction.z : -1.0, w = r.direction.y > 0.0 ? (${wall.toFixed(3)} - r.origin.y) / r.direction.y : -1.0; return f > 0.0 && (w <= 0.0 || f < w) ? f : w; }\nSurface skin(vec3 p, float t, inout vec3 n) { return surface(vec3(0.5), 1.0); }`); return { ...of, glsl: of.glsl.replace('return vec3(0.0); }', 'return vec3(d.z < 0.0 ? 0.8 : 0.6); }') } }
        const round = (at: readonly (readonly [number, number, number])[], skin = 'surface(tint, 0.7, 1.0)') => ball('round', '#ffffff', { at: [...at], glsl: `float map(vec3 p) { return length(p) - 0.5; }\nSurface skin(vec3 p, float id, inout vec3 n) { return ${skin}; }` })
        /** How bright a picture is, with the ball in the middle that has its middle at a height. Its radius is 29 pixels. */
        const red = async (z: number, parts: () => readonly ShaderPart[]) => { const still = await stillOf(parts, { camera: { eye: [0, -20, z + 3.5], target: [0, 0, z], lens: 1200 } }); return (x: number, y: number) => still.at(x, y)[0]! }
        /** The pixels of the ball in the middle, without its edge. */
        const inside = Array.from({ length: 53 * 53 }, (_, i) => [54 + i % 53, 19 + Math.floor(i / 53)] as const).filter(([x, y]) => Math.hypot(x - 80, y - 45) < 26)

        it('is in its mirror', async () => {
            // A bright floor, and a post of rough metal that stands on it. With the floor in its mirror as if nothing stood there, the post is as bright at its foot as over it.
            const post = (rough: string, metal: string) => ball('post', '#ffffff', { bound: [[-1.5, -0.5, -1], [1.5, 0.5, 2]], glsl: `float map(vec3 p) { return sdBox(p - vec3(0.0, 0.0, 0.5), vec3(1.5, 0.5, 1.5)); }\nSurface skin(vec3 p, float id, inout vec3 n) { return surface(tint, ${rough}, ${metal}); }` }), camera = { eye: [0, -7, 5], target: [0, 0, -0.2], lens: 300 } as const
            const still = await stillOf(() => [bright(), post('0.7', '1.0')], { camera })
            // The row 75 is 0.1 over the floor, and the row 60 is 0.6 over it, where no mirror sees the foot.
            expect(still.at(80, 75)[0]!).toBeLessThan(still.at(80, 60)[0]! - 30)
            // What mirrors nothing has none.
            const [a, b] = [await stillOf(() => [bright(), post('1.0', '0.0')], { camera }), await stillOf(() => [bright(-90), post('1.0', '0.0')], { camera })]
            for (let y = 50; y < 76; y++) expect(a.at(80, y), `${y}`).toEqual(b.at(80, y))
        }, 60_000)

        it('is not in the rough mirror of another thing', async () => {
            // Balls in a row, and the same with no floor: what the floor changes in the middle one is what it changes in one ball alone.
            const row = [[-1.02, 0, -0.5], [0, 0, -0.5], [1.02, 0, -0.5]] as const, one = [[0, 0, -0.5]] as const
            for (const skin of ['surface(tint, 0.7, 1.0)', 'surface(vec3(0.0), 0.3)']) {
                const [a, b, c, d] = [await red(-0.5, () => [bright(), round(row, skin)]), await red(-0.5, () => [bright(-90), round(row, skin)]), await red(-0.5, () => [bright(), round(one, skin)]), await red(-0.5, () => [bright(-90), round(one, skin)])]
                for (const [x, y] of inside) expect(Math.abs(b(x, y) - a(x, y) - (d(x, y) - c(x, y))), `${skin} ${x} ${y}`).toBeLessThan(12)
            }
            // It has one of its own.
            const [c, d] = [await red(-0.5, () => [bright(), round(one)]), await red(-0.5, () => [bright(-90), round(one)])]
            expect(c(80, 72)).toBeLessThan(d(80, 72) - 40)
        }, 60_000)

        it('is not in what stands on another thing', async () => {
            // On a plinth, the floor of the world is far. Nothing has an edge.
            const on = [[0, 0, -0.125]] as const, plinth = ball('plinth', '#ffffff', { bound: [[-1.5, -1, -1], [1.5, 1, -0.625]], glsl: 'float map(vec3 p) { return sdBox(p - vec3(0.0, 0.0, -0.8125), vec3(1.4, 0.9, 0.1875)); }\nSurface skin(vec3 p, float id, inout vec3 n) { return surface(tint, 1.0); }' })
            const a = await red(-0.125, () => [bright(), round(on), plinth]), b = await red(-0.125, () => [bright(-90), round(on), plinth])
            let most = 0
            for (const [x, y] of inside) most = Math.max(most, Math.abs(b(x, y) - a(x, y) - b(x, y - 1) + a(x, y - 1)))
            expect(most).toBeLessThan(6)
        }, 60_000)

        it('is not that of a wall', async () => {
            // Balls in the air, a hundredth before a wall.
            const air = [[-1.02, 0, -0.1], [0, 0, -0.1], [1.02, 0, -0.1]] as const, c = await red(-0.1, () => [bright(-9, 0.51), round(air)]), d = await red(-0.1, () => [bright(-9), round(air)])
            for (const [x, y] of inside) expect(Math.abs(c(x, y) - d(x, y)), `${x} ${y}`).toBeLessThan(2)
        }, 60_000)
    })

    it('gives a film the parts, for a light of its own', async () => {
        const still = await stillOf(() => [dark(), ball('red', '#ff0000', { at: [[-3, 0, 0], [0, 0, 0]] })], { glsl: 'vec3 light(Ray ray) { Hit h = meetAll(ray, 100.0); if (!h.found) return vec3(red_shape(vec3(0.5 + 0.1, 0.0, 0.0))); return placeOf(h) == 1 && red_is(h) ? vec3(0.0, 0.0, 1.0) : lit(h, ray); }' })
        near(still.at(50, 45), [255, 0, 0])
        near(still.at(80, 45), [0, 0, 255])
        near(still.at(120, 45), [89, 89, 89])
    }, 60_000)

    it('stops at the line of a part that does not compile', async () => {
        await expect(stillOf(() => [dark(), ball('red', '#ff0000', { glsl: `float map(vec3 p) {\n    return length(p) - siz;\n}\n${SKIN}` })])).rejects.toThrow(/red, line 2: siz: undeclared identifier/)
        await expect(stillOf(() => [dark(), ball('red', '#ff0000')], { glsl: 'float extra() { return 1.0; }\nvec3 light(Ray ray) { return see(ray) * oops; }' })).rejects.toThrow(/\n {2}line 2: oops: undeclared identifier/)
    }, 60_000)

    it('has its own place in space: the nearer of two, its normal, its eye and its questions', async () => {
        // A large ball behind a small plate: the way in its own space is half as long.
        const order = await stillOf(() => [dark(), ball('back', '#0000ff', { at: [{ at: [0, 4, 0], scale: 2 }] }), ball('plate', '#00ff00', { glsl: `float map(vec3 p) { return sdBox(p, vec3(0.5, 0.05, 0.5)); }\n${SKIN}` })])
        near(order.at(80, 45), [0, 255, 0])
        // A side that a formula gives is turned with its thing, and so is the way to the eye. Its light is from the left.
        const left: ShaderPart = { name: 'left', kind: 'world', glsl: 'vec3 env(vec3 p, vec3 d, float rough) { return vec3(0.0); }\nvec3 toSun(vec3 p) { return vec3(-1.0, 0.0, 0.0); }\nvec3 sun(vec3 p) { return vec3(1.0); }\nvec3 fill(vec3 p, vec3 n) { return vec3(0.0); }' }
        const flat = (more: Partial<ShaderPart>) => ({ name: 'flat', kind: 'thing', bound: 1.5, glsl: `bool meet(Ray r, inout Hit h) { Hit b = hitBall(r, vec3(0.0), 1.0); if (!b.found) return false; h = b; h.n = vec3(0.0, -1.0, 0.0); return true; }\nSurface skin(vec3 p, float id, inout vec3 n) { return surface(vec3(0.5), 1.0); }`, ...more }) as ShaderPart
        const turned = async (turn: number) => (await stillOf(() => [left, flat({ at: [{ at: [0, 0, 0], turn }] })])).at(80, 45)[0]!
        expect(await turned(-Math.PI / 2)).toBeGreaterThan(120)
        expect(await turned(0)).toBeLessThan(60)
        const eye = await stillOf(() => [dark(), ball('eye', '#ffffff', { at: [{ at: [-3, 0, 0], turn: Math.PI / 2 }, { at: [3, 0, 0] }], glsl: 'float map(vec3 p) { return length(p) - 0.5; }\nSurface skin(vec3 p, float id, inout vec3 n) { return surface(step(vec3(0.7), abs(toEye)) * tint, 1.0); }' })])
        near(eye.at(50, 45), [255, 0, 0])
        near(eye.at(110, 45), [0, 255, 0])
        // A skin that asks about all things asks in its own space, and keeps its own values. A roof is over the first one only.
        const asks = (more = '') => stillOf(() => [
            dark(), ball('roof', '#ffffff', { at: [-3, 0, 3], bound: 1, glsl: `float map(vec3 p) { return sdBox(p, vec3(0.9, 0.9, 0.1)); }\n${SKIN}` }),
            ball('asks', '#ffffff', { at: [{ at: [-3, 0, 0], scale: 2 }, { at: [1, 0, 0], turn: 2 }, { at: [4, 0, 0] }], each: { own: ['#ff0000', '#00ff00', '#0000ff'] }, glsl: `float map(vec3 p) { return length(p) - 0.5; }\nSurface skin(vec3 p, float id, inout vec3 n) { float o = open(vec3(0.0, 0.0, 0.6), vec3(0.0, 0.0, 1.0), 10.0, 0.01)${more}; return surface(own * (0.2 + 0.8 * o), 1.0); }` }),
        ])
        const still = await asks()
        near(still.at(50, 45), [121, 0, 0], 12)
        near(still.at(90, 45), [0, 250, 0])
        near(still.at(120, 45), [0, 0, 250])
        const other = await asks(' * (contact(vec3(0.0, 0.0, 9.0), vec3(0.0, 0.0, 1.0)) > 0.5 ? 1.0 : 0.0) * (near(vec3(0.0, 0.0, 9.0)) > 0.4 ? 1.0 : 0.0)')
        near(other.at(90, 45), [0, 250, 0])
        // A question that goes past the other places of the thing itself.
        near((await asks(' * (open(vec3(0.0), vec3(1.0, 0.0, 0.0), 20.0, 0.01) < 2.0 ? 1.0 : 0.0)')).at(50, 45), [121, 0, 0], 12)
        for (const ask of ['contact(vec3(2.0, 0.0, 0.0), vec3(0.0, 0.0, 1.0)) < 2.0', 'near(vec3(2.0, 0.0, 0.0)) < 2.0']) near((await asks(` * (${ask} ? 1.0 : 0.0)`)).at(50, 45), [121, 0, 0], 12)
        // Its place in the world.
        const here = await stillOf(() => [dark(), ball('here', '#ffffff', { at: [{ at: [4, 0, 0], turn: 1 }], glsl: 'float map(vec3 p) { return length(p) - 0.5; }\nSurface skin(vec3 p, float id, inout vec3 n) { return surface(vec3(here.x / 8.0), 1.0); }' })])
        near(here.at(120, 45), [185, 185, 185])
    }, 120_000)

    it('has what a world and a thing may have', async () => {
        const floor = 'float meet(Ray r) { return r.direction.z < 0.0 ? (-1.0 - r.origin.z) / r.direction.z : -1.0; }', over = { camera: { eye: [0, -10, 4], target: [0, 0, -1], lens: 100 } } as const
        const matte = (more = '', part: Partial<ShaderPart> = {}) => ({ ...dark(part, `${floor}\nSurface skin(vec3 p, float t, inout vec3 n) { return surface(vec3(0.5), 1.0); }\n${more}`) })
        const black = (world: ShaderPart) => ({ ...world, glsl: world.glsl.replace('vec3 fill(vec3 p, vec3 n) { return vec3(1.0); }', 'vec3 fill(vec3 p, vec3 n) { return vec3(0.0); }') })
        const sunny = (soft: number) => ({ ...black(matte('', { soft })), glsl: black(matte()).glsl.replace('vec3 sun(vec3 p) { return vec3(0.0); }', 'vec3 sun(vec3 p) { return vec3(1.0); }') })
        // The light of a window, with its shadow.
        const area = 'vec3 area(vec3 p, vec3 n, out vec3 to, out float far, out float soft) { to = vec3(0.0, 0.0, 1.0); far = 20.0; soft = 0.02; return vec3(1.0); }'
        const window = await stillOf(() => [black(matte(area)), ball('red', '#ff0000', { at: [0, 0, 0.5] })], over)
        near(window.at(80, 45), BLACK, 12)
        expect(window.at(40, 45)[0]!).toBeGreaterThan(150)
        // A wide sun has a soft shadow, and a form for shadows can be another one than that of the eye.
        const edge = async (soft: number) => { const still = await stillOf(() => [sunny(soft), ball('red', '#ff0000', { at: [0, 0, 1.5] })], over); return Array.from({ length: 20 }, (_, i) => still.at(80 + i, 45)[0]!) }, [softly, hard] = [await edge(0.4), await edge(0.01)]
        expect(softly.reduce((sum, v, i) => sum + Math.abs(v - hard[i]!), 0)).toBeGreaterThan(100)
        const wide = (glsl: string) => stillOf(() => [sunny(0.01), ball('red', '#ff0000', { at: [0, 0, 0.5], bound: 2, glsl: `float map(vec3 p) { return length(p) - 0.5; }\n${glsl}\n${SKIN}` })], over)
        near((await wide('float shadowMap(vec3 p) { return length(p) - 1.8; }')).at(95, 45), BLACK, 12)
        expect((await wide('')).at(95, 45)[0]!).toBeGreaterThan(150)
        // What stands near takes the light from all around, as far as the world says.
        const round = async (reach: number) => (await stillOf(() => [matte('', { reach }), ball('red', '#ff0000', { at: [0, 0, -0.4] })], over)).at(88, 46)[0]!
        expect(await round(2)).toBeLessThan(await round(0.01) - 25)
        // A thing that glows on others, and how near the next thing is.
        const glow = await stillOf(() => [black(matte()), ball('lamp', '#ffffff', { at: [2, 0, 0], glsl: `float map(vec3 p) { return length(p) - 0.5; }\nvec3 glowOn(vec3 p, vec3 n) { return vec3(0.0, 0.0, step(length(p), 1.6)); }\n${SKIN}` })], over)
        expect(glow.at(100, 48)[2]!).toBeGreaterThan(100)
        near(glow.at(60, 48), BLACK)
        const ring = await stillOf(() => [matte('').glsl ? { ...matte(''), glsl: matte('').glsl.replace('return surface(vec3(0.5), 1.0); }', 'return surface(vec3(near(p) < 0.6 ? 1.0 : 0.0), 1.0); }') } : matte(''), ball('red', '#ff0000', { at: [0, 0, 0] })], over)
        expect(ring.at(40, 45)[1]!).toBeLessThan(20)
        expect(ring.at(80, 45)[1]!).toBeGreaterThan(200)
        // Another skin for a thing.
        const skin: ShaderPart = { name: 'green', kind: 'skin', glsl: 'Surface skin(vec3 p, float id, inout vec3 n) { return surface(vec3(0.0, 1.0, 0.0), 1.0); }' }
        near((await stillOf(() => [dark(), ball('red', '#ff0000', { skin })])).at(80, 45), [0, 255, 0])
        // Two airs, and that of a world: the light behind goes through all of them.
        const haze = (name: string, light: string): ShaderPart => ({ name, kind: 'air', glsl: `vec4 through(Ray r, float t) { return vec4(${light}, 0.5); }` })
        near((await stillOf(() => [dark(), ball('red', '#ff0000'), haze('one', '0.2, 0.0, 0.0'), haze('two', '0.0, 0.4, 0.0')])).at(80, 45), [172, 124, 0], 8)
        near((await stillOf(() => [dark({}, 'vec4 air(Ray r, float t) { return vec4(0.0, 0.0, 0.2, 0.25); }'), ball('red', '#ff0000')])).at(80, 45), [134, 0, 124], 8)
        // In a mirror, the way of the eye is the whole way, and a thing is not brighter than a limit.
        const water = { ...dark({}, `${floor}\nvec3 ground(Ray r, float t, float open, out vec3 m, out float shine) { m = reflect(r.direction, UP); shine = 0.1; return vec3(0.0); }`) }
        const far = async (glow: string) => (await stillOf(() => [water, ball('red', '#ff0000', { at: [0, 0, 0.5], glsl: `float map(vec3 p) { return length(p) - 0.5; }\nSurface skin(vec3 p, float id, inout vec3 n) { return Surface(vec3(0.0), 1.0, 0.0, ${glow}); }` })], over)).at(80, 58)[0]!
        expect(await far('vec3(away > 10.0 ? 1.5 : 0.0)')).toBeGreaterThan(80)
        expect(await far('vec3(away > 20.0 ? 1.5 : 0.0)')).toBeLessThan(20)
        expect(await far('vec3(900.0)')).toBeLessThan(125)
    }, 120_000)

    it('keeps the functions of a film and those of the parts apart', async () => {
        const own = (glsl: string, uniforms: ShaderOptions['uniforms'] = {}) => stillOf(() => [dark(), ball('red', '#ff0000', { glsl: `float map(vec3 p) { return smin(length(p) - 0.5, length(p) - 0.4, 0.01); }\n${SKIN}` })], { uniforms, glsl: `${glsl}\nvec3 light(Ray ray) { return see(ray) * own(); }` })
        for (const glsl of ['float smin(float a, float b, float k) { return 1.0; }\nfloat own() { return smin(0.0, 0.0, 0.0); }', 'float near(vec3 p) { return 1.0; }\nvec3 lit(vec3 c) { return c; }\nfloat own() { return near(lit(vec3(0.0))); }', 'float shade(vec3 n) { return 1.0; }\nfloat red_map(vec3 p) { return 1.0; }\nfloat own() { return shade(vec3(0.0)) * red_map(vec3(0.0)); }']) near((await own(glsl)).at(80, 45), [255, 0, 0])
        near((await own('float own() { return away * heat[heatCount - 1]; }', { away: 0.5, heat: [0, 0, 0, 0, 2] })).at(80, 45), [255, 0, 0])
        // A field of a struct keeps its name, where a function has it too.
        near((await own('struct Look { float shade; vec3 heat; };\nfloat shade(vec3 n) { return 1.0; }\nfloat own() { Look l = Look(shade(vec3(0.0)), heat[0] * vec3(1.0)); return l.shade * l.heat.x; }', { heat: ['#ffffff'] })).at(80, 45), [255, 0, 0])
        near((await stillOf(() => [dark(), ball('red', '#ff0000', { glsl: `struct Span { highp float near, open[2]; float contact; };\nfloat map(vec3 p) { Span s; s.near = 0.5; s.open[1] = 0.0; s.contact = 0.0; return length(p) - s.near - s.open[1] - s.contact; }\nSurface skin(vec3 p, float id, inout vec3 n) { Span s; s.near = near(vec3(0.0, 0.0, 9.0)); return surface(tint * (s.near > 0.5 ? 1.0 : 0.0), 1.0); }` })])).at(80, 45), [255, 0, 0])
        await expect(own('float smin(float a) { return a; }\nfloat own() { return smin(1.0) * oops; }')).rejects.toThrow(/\n {2}line 2: oops: undeclared identifier/)
    }, 60_000)

    it('says which part has too many values for the GPU', async () => {
        const list = (name: string, n: number) => ball(name, '#ff0000', { uniforms: { tint: '#ff0000', list: Array.from({ length: n }, (_, i) => [i, 0, 0, 1]) }, glsl: `float map(vec3 p) { return length(p) - 0.5 - list[int(p.x)].x * 0.0; }\n${SKIN}` })
        await expect(stillOf(() => [dark(), list('one', 5000), list('two', 3000)])).rejects.toThrow(/the values of the picture take 8\d{3} vectors, and this GPU has \d+ for one picture: one 5\d{3}, two 3\d{3}.*Give a long list as a texture/)
        // Many places are in textures before that.
        const many = (k: number) => ball(`set${k}`, '#ff0000', { at: Array.from({ length: 30 }, (_, i) => [i - 15, 0, k] as const), each: { a: Array.from({ length: 30 }, () => [1, 1, 1, 1]), b: Array.from({ length: 30 }, () => [1, 1, 1, 1]), c: Array.from({ length: 30 }, () => [1, 1, 1, 1]) }, glsl: `float map(vec3 p) { return length(p) - 0.4 * a.x * b.x * c.x; }\n${SKIN}` })
        near((await stillOf(() => [dark(), ...[0, 1, 2, 3, 4, 5, 6, 7].map(many)])).at(80, 45), [255, 0, 0])
        // Where the parts have no texture left, their places stay values.
        const reads = (k: number) => ball(`set${k}`, '#ff0000', { textures: { word: [[1, 2, 3]], edge: [[4, 5, 6]] }, at: Array.from({ length: 10 }, (_, i) => [i - 5, 0, k] as const), each: { a: Array.from({ length: 10 }, () => [1, 1, 1, 1]), b: Array.from({ length: 10 }, () => [1, 1, 1, 1]), c: Array.from({ length: 10 }, () => [1, 1, 1, 1]), d: Array.from({ length: 10 }, () => [1, 1, 1, 1]), e: Array.from({ length: 10 }, () => [1, 1, 1, 1]) }, glsl: `float map(vec3 p) { return length(p) - 0.4 * a.x * b.x * c.x * d.x * e.x + min(0.0, word(0).x + edge(0).x); }\n${SKIN}` })
        near((await stillOf(() => [dark(), ...[0, 1, 2, 3, 4, 5, 6].map(reads)])).at(80, 45), [255, 0, 0])
    }, 60_000)

    it('has water that hides the sun behind things, with no edge at its horizon', async () => {
        const camera = { eye: [0, -8, 1.2], target: [0, 0, 1.2], lens: 250 } as const, sun = [0, 1, 0.1] as const
        const wall = ball('wall', '#000000', { at: [0, -5, 1.2], bound: 1, glsl: `float map(vec3 p) { return sdBox(p, vec3(0.6, 0.1, 0.8)); }\n${SKIN}` })
        for (const light of ['gold', 'night'] as const) {
            const open = await stillOf(() => [stillWater({ light, sun, swell: 0 })], { camera, tone: 'film' }), hidden = await stillOf(() => [stillWater({ light, sun, swell: 0 }), wall], { camera, tone: 'film' }), lum = (c: readonly number[]) => c[0]! + c[1]! + c[2]!
            // The disc is at 25 pixels over the horizon. On the wall before it there is none.
            expect(lum(open.at(80, 20)), light).toBeGreaterThan(lum(open.at(40, 20)) + 60)
            expect(Math.abs(lum(hidden.at(80, 20)) - lum(hidden.at(72, 20))), light).toBeLessThan(18)
            // The way of light is not in the image of the wall.
            expect(Math.abs(lum(hidden.at(80, 66)) - lum(hidden.at(74, 66))), light).toBeLessThan(30)
            // The sky and the water meet in one color.
            for (const x of [10, 150]) { near(open.at(x, 44), open.at(x, 46), 7); near(open.at(x, 44), open.at(x, 38), 7) }
        }
        // Water that moves does not see what is under it.
        const deep = ball('deep', '#ff0000', { bound: [[-9, -9, -3], [9, 9, 0]], glsl: `float map(vec3 p) { return sdBox(p - vec3(0.0, 0.0, -1.03), vec3(8.0, 8.0, 1.0)); }\n${SKIN}` })
        const low = { camera: { eye: [0, -7, 0.05], target: [0, 0, 0.05], lens: 250 }, tone: 'film' } as const, without = await stillOf(() => [stillWater({ swell: 1 })], low), under = await stillOf(() => [stillWater({ swell: 1 }), deep], low)
        for (const y of [52, 56, 60]) for (let x = 2; x < 160; x += 3) near(under.at(x, y), without.at(x, y), 12)
    }, 120_000)

    it('has a studio where a thing before a far wall is not in fog, with no edge to its side', async () => {
        const black = ball('black', '#000000', { at: [0, 7.5, 0.3], bound: 1.2, glsl: 'float map(vec3 p) { return length(p) - 1.0; }\nSurface skin(vec3 p, float id, inout vec3 n) { return surface(vec3(0.0), 1.0); }' })
        const far = await stillOf(() => [studio({ back: 9 }), black], { camera: { eye: [0, -1, 1.2], target: [0, 7.5, 0], lens: 250 }, tone: 'film' })
        expect(far.at(80, 43)[1]!).toBeLessThan(40)
        expect(far.at(140, 35)[1]!).toBeLessThan(195)
        // A dark floor in a view to the side goes over into the bright room in many rows.
        const side = await stillOf(() => [studio({ sun: 0, floor: '#403830' })], { camera: { eye: [-3, -1, 0.4], target: [0, -1, 0.3], lens: 150 }, tone: 'film' })
        for (let y = 20; y < 70; y++) near(side.at(80, y), side.at(80, y + 1), 35)
    }, 60_000)

    describe('streaks', () => {
        const air = (points: NonNullable<ShaderPart['points']>[string]): ShaderPart => ({ name: 'air', kind: 'air', glsl: '', points: { p: points } }), sum = (still: { at(x: number, y: number): readonly number[] }, x: number) => Array.from({ length: 40 }, (_, i) => still.at(x, 25 + i)[0]!).reduce((a, b) => a + b, 0)
        const behind = (z: number) => ball('wall', '#808080', { bound: [[-9, 1, -9], [9, 2, 9]], glsl: `float map(vec3 p) { return sdBox(p - vec3(0.0, 1.5, ${z.toFixed(1)}), vec3(8.0, 0.4, 8.0)); }\n${SKIN}` })

        it('are lines with no beads, also from many pieces, and hidden by what is before them', async () => {
            const cut = Array.from({ length: 9 }, (_, i) => -6 + 12 * i / 8), many = await stillOf(() => [dark(), air({ at: cut.slice(1).map((x) => [x, 0, 0] as const), tail: cut.slice(0, -1).map((x) => [x, 0, 0] as const), color: '#808080', size: 0.15 })]), one = await stillOf(() => [dark(), air({ at: [[6, 0, 0]], tail: [[-6, 0, 0]], color: '#808080', size: 0.15 })])
            const rows = Array.from({ length: 100 }, (_, i) => sum(many, 30 + i)), mean = rows.reduce((a, b) => a + b, 0) / rows.length
            expect(mean).toBeGreaterThan(60)
            for (const [i, v] of rows.entries()) { expect(Math.abs(v / mean - 1), `${30 + i}`).toBeLessThan(0.06); expect(Math.abs(v / sum(one, 30 + i) - 1)).toBeLessThan(0.08) }
            for (const x of [5, 155]) expect(sum(one, x)).toBe(0)
            // A wall before one half of it.
            const hidden = await stillOf(() => [dark(), ball('wall', '#000000', { bound: [[0, -2, -2], [8, -1, 2]], glsl: `float map(vec3 p) { return sdBox(p - vec3(4.0, -1.5, 0.0), vec3(4.0, 0.4, 2.0)); }\n${SKIN}` }), air({ at: [[6, 0, 0]], tail: [[-6, 0, 0]], color: '#808080', size: 0.15 })])
            expect(sum(hidden, 40)).toBeGreaterThan(60)
            expect(sum(hidden, 110)).toBe(0)
        }, 60_000)

        it('of light add, and paint covers what is behind it and not what is before it', async () => {
            const of = (more: object, color: string, samples: ShaderOptions['samples'] = 1) => stillOf(() => [dark(), behind(0), air({ at: [[0, 0, 0]], tail: [[0, 0, 0]], color, size: 1, ...more })], { samples }), plain = await stillOf(() => [dark(), behind(0)])
            const grey = plain.at(80, 45)[0]!
            expect((await of({}, '#202020')).at(80, 45)[0]!).toBeGreaterThan(grey + 2)
            for (const samples of [1, 16, { film: 16, most: 32 }]) { const paint = await of({ cover: 1 }, '#202020', samples); near(paint.at(80, 45), [32, 32, 32], 3); near(paint.at(120, 45), plain.at(120, 45), 1) }
            // Half of it is half of both, as light.
            const half = (await of({ cover: 0.5 }, '#000000')).at(80, 45)[0]!
            expect(Math.abs((half / grey) ** 2.2 - 0.5)).toBeLessThan(0.06)
        }, 60_000)

        it('have a size in pixels where it is sharp, and are larger when they are nearer', async () => {
            const wide = async (y: number, lens: number) => { const still = await stillOf(() => [dark(), air({ at: [[0, y, 0]], color: '#ffffff', size: 12, pixels: true, cover: 1 })], { camera: { eye: [0, -10, 0], target: [0, 0, 0], lens } }); return Array.from({ length: 160 }, (_, x) => still.at(x, 45)[0]!).filter((v) => v > 128).length }
            for (const lens of [50, 400]) expect(Math.abs(await wide(0, lens) - 24), `${lens}`).toBeLessThanOrEqual(2)
            expect(Math.abs(await wide(-5, 100) - 48)).toBeLessThanOrEqual(3)
        }, 60_000)

        it('get thin and dark at their tail, are cut at the lens, and are out of focus and in the air as the things are', async () => {
            const line = { at: [[6, 0, 0]], tail: [[-6, 0, 0]], color: '#808080', size: 0.4 } as const, of = (more: object, options: Partial<ShaderOptions> = {}) => stillOf(() => [dark(), air({ ...line, ...more })], options), tall = (still: Awaited<ReturnType<typeof stillOf>>, x: number) => Array.from({ length: 60 }, (_, i) => still.at(x, 15 + i)[0]!).filter((v) => v > 20).length
            const plain = await of({}), taper = await of({ taper: 1 })
            expect(sum(taper, 30) / sum(plain, 30)).toBeLessThan(0.35)
            expect(sum(taper, 138) / sum(plain, 138)).toBeGreaterThan(0.8)
            // A line from far away to behind the eye goes to the lower edge of the picture, and not over it.
            const cut = await of({ at: [[0, 40, -1]], tail: [[0, -60, -1]], size: 0.1 })
            expect(cut.at(80, 60)[0]!).toBeGreaterThan(20)
            for (let y = 0; y < 40; y++) expect(cut.at(80, y)[0], `${y}`).toBe(0)
            const soft = await of({}, { samples: 4, camera: { eye: [0, -10, 0], target: [0, 0, 0], lens: 100, aperture: 1, focus: 5 } })
            expect(tall(soft, 80)).toBeGreaterThan(1.6 * tall(plain, 80))
            const misty = sum(await of({ fade: 0.1 }), 80) / sum(plain, 80)
            expect(misty).toBeGreaterThan(0.3)
            expect(misty).toBeLessThan(0.75)
        }, 60_000)

        it('are light over a dark stage, and paint over a bright one', async () => {
            const over = async (background: string, how: 'dark' | 'light') => { const compiled = await compileFilm(film({ width: 160, height: 90, fps: 30, bloom: 0, background }, (s) => { s.add(overlay(flyingDrops({ kind: 'embers', from: [0, 20], wide: [40, 1], count: 400, size: 3, reach: 40 }), { over: how })); s.wait(6) })), { outputPath } = await renderFilmFrame(compiled, 5, join(folder, `${how}-${background.slice(1)}.png`), { width: 160, dither: false }), { data, channels } = decode(await readFile(outputPath)); return Array.from({ length: 160 * 90 }, (_, i) => [data[i * channels]!, data[i * channels + 2]!] as const) }
            const lit = await over('#000000', 'dark'), page = await over('#ffffff', 'light')
            expect(lit.filter(([r, b]) => r > 150 && r > b + 40).length).toBeGreaterThan(80)
            expect(page.filter(([r, b]) => r > b + 60).length).toBeGreaterThan(80)
            // Where nothing is, the stage is as it was.
            expect(lit[0]).toEqual([0, 0])
            expect(page[0]).toEqual([255, 255])
        }, 60_000)
    })

    describe('air that a ray goes through', () => {
        /** A world whose sun comes from the left, with a floor far below. */
        const sunny = (sun = 'vec3(1.0)'): ShaderPart => ({ name: 'sunny', kind: 'world', glsl: `vec3 env(vec3 p, vec3 d, float rough) { return vec3(0.0, 0.0, 0.2); }\nvec3 toSun(vec3 p) { return vec3(-1.0, 0.0, 0.0); }\nvec3 sun(vec3 p) { return ${sun}; }\nvec3 fill(vec3 p, vec3 n) { return vec3(0.1); }` })
        const slab = (name: string, x: number, y: number, half: string): ShaderPart => ball(name, '#000000', { bound: [[x - 9, y - 9, -9], [x + 9, y + 9, 9]], glsl: `float map(vec3 p) { return sdBox(p - vec3(${x.toFixed(1)}, ${y.toFixed(1)}, 0.0), ${half}); }\n${SKIN}` }), red = (still: { at(x: number, y: number): readonly number[] }, x: number, y: number) => still.at(x, y)[0]!, mean = (still: { at(x: number, y: number): readonly number[] }, x0: number, x1: number, y0: number, y1: number) => { let sum = 0; for (let x = x0; x < x1; x++) for (let y = y0; y < y1; y++) sum += still.at(x, y)[0]!; return sum / (x1 - x0) / (y1 - y0) }

        it('can ask for the light of the world', async () => {
            const still = await stillOf(() => [sunny('vec3(0.5, 0.0, 0.0) * step(0.0, p.x)'), { name: 'glow', kind: 'air', glsl: 'vec4 through(Ray r, float t) { vec3 p = r.origin + r.direction * 10.0; return vec4(worldSun(p) + 0.5 * max(-worldSunWay(p).x, 0.0) * vec3(0.0, 1.0, 0.0) + worldFill(p, UP), 0.0); }' }])
            near(still.at(120, 45), [203, 203, 89], 3)
            near(still.at(40, 45), [89, 203, 89], 3)
        }, 60_000)

        it('dust is lit from the side of the sun, hides what is behind it, and is in the shadow of a thing', async () => {
            const dust = () => dustPuffs({ kind: 'break', from: [0, 0, -1], at: 0, reach: 4, wide: 0.5, strength: 3, colors: '#ffffff', splinters: 0 }), plain = await stillOf(() => [sunny()], {}, 0.5), still = await stillOf(() => [sunny(), dust()], { samples: 4 }, 0.5), dark = await stillOf(() => [sunny(), dust(), slab('wall', -8, 0, 'vec3(0.4, 8.0, 8.0)')], { samples: 4 }, 0.5), behind = await stillOf(() => [sunny(), dust(), slab('front', 0, -5, 'vec3(9.0, 0.4, 9.0)')], { samples: 4 }, 0.5)
            expect(mean(still, 60, 80, 30, 50)).toBeGreaterThan(mean(still, 80, 100, 30, 50) + 8)
            expect(still.at(80, 45)[2]!).not.toBe(plain.at(80, 45)[2]!)
            expect(mean(dark, 60, 100, 30, 50)).toBeLessThan(0.75 * mean(still, 60, 100, 30, 50))
            expect(mean(behind, 60, 100, 30, 50)).toBeLessThan(2)
            // Before and after, the picture is as with no dust.
            for (const t of [0, 1]) expect((await stillOf(() => [sunny(), dustPuffs({ at: t === 0 ? 1.5 : -5 })], {}, t)).pixels).toEqual((await stillOf(() => [sunny()], {}, t)).pixels)
        }, 120_000)

        it('smoke is over its place and not beside it, up to its height, and only before what is behind it', async () => {
            const smoke = (more: object = {}) => smokeWisps({ from: [0, 0, -3], height: 6, strength: 3, colors: '#ffffff', ...more }), plain = await stillOf(() => [sunny()]), still = await stillOf(() => [sunny(), smoke()], { samples: 8 }), less = (a: typeof still, x0: number, x1: number, y0: number, y1: number) => Math.abs(mean(a, x0, x1, y0, y1) - mean(plain, x0, x1, y0, y1))
            expect(less(still, 70, 90, 40, 70)).toBeGreaterThan(4)
            for (const [x0, x1, y0, y1] of [[0, 30, 0, 90], [130, 160, 0, 90], [60, 100, 78, 90], [60, 100, 0, 8]] as const) expect(less(still, x0, x1, y0, y1), `${x0} ${y0}`).toBeLessThan(0.5)
            const half = await stillOf(() => [sunny(), smoke({ at: 0, life: 4 })], { samples: 8 })
            expect(less(half, 70, 90, 62, 74)).toBeGreaterThan(3)
            expect(less(half, 60, 100, 15, 40)).toBeLessThan(0.5)
            const right = await stillOf(() => [sunny(), smoke({ wind: [1.2, 0, 0] })], { samples: 8 })
            expect(less(right, 88, 120, 20, 40)).toBeGreaterThan(less(right, 40, 72, 20, 40) + 1)
            const wall = await stillOf(() => [sunny(), smoke(), slab('front', 0, -5, 'vec3(9.0, 0.4, 9.0)')], { samples: 8 })
            expect(mean(wall, 70, 90, 40, 70)).toBeLessThan(1)
        }, 120_000)

        it('a shaft has the shadow of a thing in it, panes, and nothing where a door is shut', async () => {
            const shaft = (more: object = {}) => lightShafts({ kind: 'window', from: [-8, 0, 0], to: [8, 0, 0], wide: [2, 3], panes: [1, 2], haze: 3, strength: 2, colors: '#ff0000', shadows: true, ...more }), still = await stillOf(() => [sunny(), shaft()], { samples: 16 }), row = (a: typeof still, x: number, y: number) => mean(a, x - 4, x + 4, y - 1, y + 1)
            expect(row(still, 80, 30)).toBeGreaterThan(20)
            for (const y of [3, 87]) expect(row(still, 80, y), `${y}`).toBeLessThan(2)
            // The bar between two panes.
            expect(row(still, 20, 45)).toBeLessThan(0.75 * row(still, 20, 32))
            const post = await stillOf(() => [sunny(), shaft(), ball('post', '#000000', { at: [-3, 0, 1.5], bound: 0.9, glsl: `float map(vec3 p) { return length(p) - 0.8; }\n${SKIN}` })], { samples: 16 })
            expect(row(post, 100, 30)).toBeLessThan(0.85 * row(still, 100, 30))
            expect(Math.abs(row(post, 100, 60) - row(still, 100, 60))).toBeLessThan(4)
            const none = await stillOf(() => [sunny(), shaft({ shadows: false }), ball('post', '#000000', { at: [-3, 0, 1.5], bound: 0.9, glsl: `float map(vec3 p) { return length(p) - 0.8; }\n${SKIN}` })], { samples: 16 })
            expect(Math.abs(row(none, 100, 30) - row(still, 100, 30))).toBeLessThan(4)
            const door = async (opened: number) => (await stillOf(() => [sunny(), lightShafts({ kind: 'door', from: [-8, 0, 0], to: [8, 0, 0], wide: [2, 3], opened, haze: 3, strength: 2, colors: '#ff0000' })], { samples: 16 }))
            expect((await door(0)).pixels.map((c) => c[0])).toEqual((await stillOf(() => [sunny()])).pixels.map((c) => c[0]))
            expect(row(await door(1), 80, 45)).toBeGreaterThan(1.3 * row(await door(0.4), 80, 45))
            // It opens from its left side, as one sees it from the way that the light goes.
            const side = await door(0.4)
            expect(Math.abs(row(side, 80, 45) - row(await door(1), 80, 45))).toBeGreaterThan(8)
            // The sun of the room, as the world has it.
            const room = await stillOf(() => [sunny('vec3(2.0) * step(0.0, p.x)'), lightShafts({ haze: 4 })], { samples: 16 })
            expect(row(room, 120, 45)).toBeGreaterThan(row(room, 40, 45) + 10)
        }, 120_000)

        it('a shaft has its color, its haze, its gaps and its seed, and a world that has a sun with no shadow gives it that', async () => {
            const of = async (more: object, world = sunny()) => stillOf(() => [world, lightShafts({ kind: 'window', from: [-8, 0, 0], to: [8, 0, 0], wide: [2, 3], strength: 2, ...more } as never)], { samples: 16 }), at = (a: Awaited<ReturnType<typeof of>>, c: number, x = 80) => { let sum = 0; for (let i = -6; i < 6; i++) for (let j = -2; j < 2; j++) sum += a.at(x + i, 30 + j)[c]!; return sum / 48 }, spread = (a: Awaited<ReturnType<typeof of>>) => { const list = Array.from({ length: 50 }, (_, i) => { let sum = 0; for (let k = 0; k < 8; k++) sum += a.at(60 + k, 20 + i)[0]!; return sum / 8 }), mean = list.reduce((p, q) => p + q, 0) / 50; return Math.sqrt(list.reduce((p, q) => p + (q - mean) ** 2, 0) / 50) / mean }
            const red_ = await of({ colors: '#ff0000' }), green = await of({ colors: '#00ff00' })
            expect(at(red_, 0)).toBeGreaterThan(at(red_, 1) + 20)
            expect(at(green, 1)).toBeGreaterThan(at(green, 0) + 20)
            expect(at(await of({ colors: '#ff0000', haze: 0.3 }), 0)).toBeLessThan(0.75 * at(red_, 0))
            expect(at(await of({ colors: '#ff0000', to: [0, 0, 0], reach: 0.5 }), 0, 130)).toBeLessThan(0.5 * at(await of({ colors: '#ff0000', to: [0, 0, 0] }), 0, 130))
            // Leaves have gaps, others at another seed.
            const leaves = await of({ kind: 'leaves', colors: '#ff0000' }), other = await of({ kind: 'leaves', colors: '#ff0000', seed: 4 })
            expect(spread(leaves)).toBeGreaterThan(1.6 * spread(await of({ colors: '#ff0000', panes: [1, 1] })))
            expect(Math.abs(at(leaves, 0) - at(other, 0)) + Math.abs(at(leaves, 0, 120) - at(other, 0, 120)) + Math.abs(at(leaves, 0, 40) - at(other, 0, 40))).toBeGreaterThan(10)
            // Its place is in the shadow of the window of the world, and its light is that of the sun.
            const barred = sunny('vec3(1.0) * step(90.0, p.x)'), open: ShaderPart = { ...barred, glsl: `${barred.glsl}\nvec3 sunColor() { return vec3(0.0, 1.0, 0.0); }` }
            expect(at(await of({}, open), 1)).toBeGreaterThan(at(await of({}, open), 0) + 20)
        }, 120_000)

        it('flashes and shafts are paint over a bright page', async () => {
            const page = async (part: ShaderPart) => { const compiled = await compileFilm(film({ width: 160, height: 90, fps: 30, bloom: 0, background: '#ffffff' }, (s) => { s.add(overlay(part, { over: 'light' })); s.wait(2) })), { outputPath } = await renderFilmFrame(compiled, 1, join(folder, `page-${part.name}.png`), { width: 160, dither: false }), { data, channels } = decode(await readFile(outputPath)); return (x: number, y: number) => [0, 1, 2].map((c) => data[(y * 160 + x) * channels + c]!) }
            const flash = await page(lensBurst({ from: [0, 0], at: 0.98, size: 0.1, flare: 0, strength: 0.4, colors: '#ff0000' })), shaft = await page(lightShafts({ kind: 'window', from: [-80, 0], to: [80, 0], wide: [20, 20], panes: [1, 1], colors: '#ff0000', strength: 3 }))
            expect(flash(83, 45)[1]!).toBeLessThan(200)
            expect(flash(83, 45)[0]!).toBeGreaterThan(220)
            expect(shaft(80, 45)[1]!).toBeLessThan(235)
            expect(shaft(80, 45)[0]!).toBeGreaterThan(235)
            expect(shaft(80, 88)).toEqual([255, 255, 255])
            expect(flash(2, 2)[1]!).toBeGreaterThan(flash(83, 45)[1]! + 30)
        }, 60_000)

        it('a flash glows in pixels of the stage, has flares, and is hidden by a thing', async () => {
            const burst = (more: object = {}) => lensBurst({ from: [0, 0, 0], at: 0.98, colors: '#ff0000', strength: 0.05, ...more }), still = await stillOf(() => [sunny(), burst()]), glow = (a: typeof still) => Array.from({ length: 160 * 90 }, (_, i) => a.pixels[i]![0]!).filter((v) => v > 60).length
            expect(red(still, 80, 45)).toBeGreaterThan(200)
            // The long flare lies.
            expect(Math.max(...Array.from({ length: 9 }, (_, i) => red(still, 120, 41 + i)))).toBeGreaterThan(red(still, 80, 5) + 20)
            expect(glow(await stillOf(() => [sunny(), burst({ size: 0.4, flare: 0 })]))).toBeLessThan(0.5 * glow(await stillOf(() => [sunny(), burst({ flare: 0 })])))
            expect(red(await stillOf(() => [sunny(), burst({ flare: 0 })]), 150, 45)).toBeLessThan(red(still, 150, 45))
            // As wide at another distance.
            const far = await stillOf(() => [sunny(), burst({ from: [0, 30, 0], flare: 0 })])
            expect(Math.abs(glow(far) / glow(await stillOf(() => [sunny(), burst({ flare: 0 })])) - 1)).toBeLessThan(0.05)
            expect(red(await stillOf(() => [sunny(), burst(), slab('front', 0, -5, 'vec3(9.0, 0.4, 9.0)')]), 80, 45)).toBeLessThan(5)
            expect((await stillOf(() => [sunny(), burst({ at: -1 })])).pixels).toEqual((await stillOf(() => [sunny()])).pixels)
        }, 120_000)
    })

    describe('skins', () => {
        /** A wall that fills the picture, so far away that a pixel is this wide, in a light that is the same on all sides but for a mirror. */
        const lit = (): ShaderPart => ({ ...dark(), glsl: dark().glsl.replace('vec3 env(vec3 p, vec3 d, float rough) { return vec3(0.0); }', 'vec3 env(vec3 p, vec3 d, float rough) { return vec3(0.9); }') })
        const wall = (more: Partial<ShaderPart>): ShaderPart => ({ name: 'wall', kind: 'thing', bound: [[-900, 0, -900], [900, 1, 900]], glsl: `bool meet(Ray r, inout Hit h) { if (r.direction.y <= 0.0) return false; float t = -r.origin.y / r.direction.y; h = Hit(true, t, r.origin + r.direction * t, vec3(0.0, -1.0, 0.0), 0.0); return true; }\nSurface skin(vec3 p, float id, inout vec3 n) { return surface(vec3(0.3), 1.0); }`, ...more })
        const view = (pixel: number, x = 0): Partial<ShaderOptions> => ({ camera: { eye: [x, -pixel * 4000, 0], target: [x, 0, 0], lens: 4000 } })
        const wallOf = (skin: ShaderPart, pixel = 0.002, x = 0) => stillOf(() => [lit(), wall({ skin })], view(pixel, x))
        const lum = (c: readonly number[]) => 0.3 * c[0]! + 0.6 * c[1]! + 0.1 * c[2]!
        const spread = (list: readonly (readonly number[])[]) => { const all = list.map(lum), mean = all.reduce((sum, v) => sum + v, 0) / all.length; return { mean, by: Math.sqrt(all.reduce((sum, v) => sum + (v - mean) ** 2, 0) / all.length) } }
        const meanOf = (list: readonly (readonly number[])[], of: (c: readonly number[]) => number = lum) => list.reduce((sum, c) => sum + of(c), 0) / list.length
        /** How much a picture changes from one pixel to the next one, across and up. */
        const steps = ({ pixels }: { pixels: readonly (readonly number[])[] }) => [1, 160].map((by) => pixels.slice(0, -160).reduce((sum, c, i) => sum + Math.abs(lum(c) - lum(pixels[i + by]!)), 0) / (pixels.length - 160))
        const ALL: [name: string, make: () => ShaderPart, color: (c: readonly number[]) => boolean][] = [
            ['oak', () => woodSkin(), ([r, g, b]) => r! > g! && g! > b!], ['birch', () => woodSkin({ kind: 'birch' }), ([r, g, b]) => r! > g! && g! > b!], ['weathered', () => woodSkin({ kind: 'weathered' }), ([r, , b]) => Math.abs(r! - b!) < 60], ['painted', () => woodSkin({ kind: 'painted', age: 0.1 }), ([r, g]) => g! > r!],
            ['bronze', () => metalSkin(), ([r, , b]) => r! > b! + 30], ['brass', () => metalSkin({ kind: 'brass' }), ([r, g, b]) => r! > b! + 30 && g! > b! + 20], ['steel', () => metalSkin({ kind: 'steel' }), ([r, , b]) => Math.abs(r! - b!) < 20], ['lead', () => metalSkin({ kind: 'lead' }), ([r, , b]) => Math.abs(r! - b!) < 20], ['iron', () => metalSkin({ kind: 'iron' }), (c) => lum(c) < 150],
            ['hot metal', () => hotMetal(), ([r, , b]) => r! > b! + 40], ['ashlar', () => stoneSkin(), ([r, , b]) => Math.abs(r! - b!) < 50], ['brick', () => stoneSkin({ kind: 'brick' }), ([r, , b]) => r! > b! + 20], ['concrete', () => stoneSkin({ kind: 'concrete' }), ([r, , b]) => Math.abs(r! - b!) < 20], ['tile', () => stoneSkin({ kind: 'tile' }), ([r, g]) => g! > r! + 15],
            ['paper', () => paperSkin(), ([r, g, b]) => r! > 170 && g! > b!], ['burnt paper', () => burnEdge({ gone: 0.05, ember: 0 }), () => true],
        ]

        it('have detail near the eye, a color of their own, and none of their fine detail far away', async () => {
            for (const [name, make, color] of ALL) {
                // On the left, a pixel is 0.6 millimeters. On the right is a wall that is a thousand times as small, so a pixel is 60 centimeters of it, and two pixels that are next to each other are nearly the same.
                const still = await stillOf(() => [lit(), wall({ bound: [[-0.0482, 0, -1], [-0.0001, 1, 1]], at: [[0, 0, 0]], skin: make() }), wall({ name: 'far', bound: [[0.1, 0, -100], [60, 1, 100]], at: [{ at: [0, 0, 0], scale: 0.001 }], skin: make() })], view(0.0006))
                const half = (from: number) => still.pixels.filter((_, i) => i % 160 >= from && i % 160 < from + 74), near_ = half(2), far = half(84), mean = [0, 1, 2].map((c) => meanOf(near_, (one) => one[c]!))
                expect(spread(near_).by, `${name} near`).toBeGreaterThan(['paper', 'steel', 'brass', 'lead'].includes(name) ? 0.6 : 1.5)
                expect(color(mean), `${name} ${mean.map(Math.round)}`).toBe(true)
                for (const by of [1, 74]) expect(meanOf(far.slice(0, -74).map((c, i) => [Math.abs(lum(c) - lum(far[i + by]!)), 0, 0]), ([v]) => v!), `${name} far`).toBeLessThan(4)
            }
        }, 300_000)

        it('are the same at the same seed, and another piece at another seed and at another place of a thing', async () => {
            const same = (a: { pixels: readonly (readonly number[])[] }, b: typeof a) => a.pixels.reduce((sum, c, i) => sum + Math.abs(lum(c) - lum(b.pixels[i]!)), 0) / a.pixels.length
            for (const make of [woodSkin, metalSkin, stoneSkin, paperSkin, hotMetal]) {
                const first = await wallOf(make()), other = await wallOf(make({ seed: 2 }))
                expect(same(first, other), make.name).toBeGreaterThan(0.5)
                if (make === woodSkin) expect(same(first, await wallOf(make()))).toBe(0)
            }
            const two = await stillOf(() => [lit(), wall({ bound: [[-0.075, 0, -0.1], [0.075, 1, 0.1]], at: [[-0.08, 0, 0], [0.08, 0, 0]], skin: woodSkin() })], view(0.002)), differ = Array.from({ length: 60 }, (_, i) => Math.abs(lum(two.at(10 + i, 45)) - lum(two.at(90 + i, 45)))).reduce((sum, v) => sum + v, 0)
            expect(differ).toBeGreaterThan(60)
            // A thing that is a quarter as large, with a pattern that is four times as large, is as sharp as without both in front of a lens that is open.
            const lens = { camera: { eye: [0, -8, 0], target: [0, 0, 0], lens: 4000, aperture: 0.02, focus: [0, 0, 0] }, samples: { film: 8, least: 8 } } as const, sharp = async (more: Partial<ShaderPart>) => spread((await stillOf(() => [lit(), wall({ bound: [[-900, 0, -900], [900, 1, 900]], ...more })], lens)).pixels).by
            expect(await sharp({ at: [{ at: [0, 0, 0], scale: 0.25 }], skin: woodSkin({ size: 4 }) }) / await sharp({ at: [0, 0, 0], skin: woodSkin() })).toBeGreaterThan(0.9)
            // With one sample there is no lens, and only the skin knows what is out of focus.
            const blurred = async (focus: number, more: Partial<ShaderPart> = { skin: woodSkin() }) => spread((await stillOf(() => [lit(), wall(more)], { camera: { eye: [0, -8, 0], target: [0, 0, 0], lens: 4000, aperture: 0.2, focus } })).pixels).by
            const soft = await blurred(2)
            expect(soft).toBeLessThan(0.6 * await blurred(8))
            expect(Math.abs(await blurred(2, { at: [{ at: [0, 0, 0], scale: 0.25 }], skin: woodSkin({ size: 4 }) }) / soft - 1)).toBeLessThan(0.2)
            // Also the last one of many places is as smooth as the first one. A pixel is 0.05 millimeters, so a place that is a large number has steps: most pixels are the same as the next one.
            const flat = async (n: number) => { const { pixels } = await stillOf(() => [lit(), wall({ bound: [[-90, 0, -90], [90, 1, 90]], at: Array.from({ length: n }, (_, i) => (i === n - 1 ? [0, 0, 0] : [0, -900 - i, 0]) as [number, number, number]), skin: paperSkin() })], view(0.00005)); return pixels.filter((c, i) => i > 0 && Math.abs(lum(c) - lum(pixels[i - 1]!)) < 0.01).length }
            expect(await flat(900)).toBeLessThan(1.4 * await flat(1))
        }, 300_000)

        it('wood goes along the grain, and boards have joints where they should', async () => {
            const [across, up] = steps(await wallOf(woodSkin(), 0.001)), [acrossZ, upZ] = steps(await wallOf(woodSkin({ along: 'z' }), 0.001))
            expect(up!).toBeGreaterThan(2 * across!)
            expect(acrossZ!).toBeGreaterThan(2 * upZ!)
            // Along y, the wall is the end of the wood, which is darker, and has no way.
            const end = await wallOf(woodSkin({ along: 'y' }), 0.001), [acrossY, upY] = steps(end)
            expect(upY!).toBeLessThan(1.7 * acrossY!)
            expect(meanOf(end.pixels)).toBeLessThan(meanOf((await wallOf(woodSkin(), 0.001)).pixels) - 8)
            // A nail is at 0.3 along a board, and about 0.04 over its middle, with rust around it and under it. A pixel is 1.5 millimeters.
            const nails = await wallOf(woodSkin({ kind: 'weathered', age: 1 }), 0.0015, 0.3), rust = nails.pixels.flatMap(([r, , b], i) => (r! > 1.3 * b! ? [i % 160] : []))
            expect(rust.length).toBeGreaterThan(40)
            expect(rust.filter((x) => Math.abs(x - 79) > 10).length).toBeLessThan(5)
            // A joint is at 0.07 and at 0.07 under the middle, where boards are 0.14 wide. A pixel is 2 millimeters.
            const boards = await wallOf(woodSkin({ kind: 'birch', plank: 0.14, age: 0 })), rows = Array.from({ length: 90 }, (_, y) => Array.from({ length: 160 }, (_, x) => lum(boards.at(x, y))).reduce((sum, v) => sum + v, 0) / 160), least = (from: number, to: number) => Math.min(...rows.slice(from, to))
            for (const y of [10, 80]) expect(least(y - 2, y + 3)).toBeLessThan(rows[45]! - 25)
            expect(least(20, 70)).toBeGreaterThan(rows[45]! - 25)
            // Age takes paint off.
            const green = async (age: number) => (await wallOf(woodSkin({ kind: 'painted', age }), 0.004)).pixels.filter(([r, g]) => g! > r! + 4).length
            expect(await green(0.05)).toBeGreaterThan(160 * 90 * 0.8)
            expect(await green(0.9)).toBeLessThan(160 * 90 * 0.5)
        }, 300_000)

        it('metal gets green, rusts and glows as it is told', async () => {
            const share = async (skin: ShaderPart, is: (c: readonly number[]) => boolean) => (await wallOf(skin, 0.004)).pixels.filter(is).length / (160 * 90), green = ([r, g]: readonly number[]) => g! > r! + 8, rust = ([r, , b]: readonly number[]) => r! > b! + 25
            expect(await share(metalSkin({ green: 0 }), green)).toBe(0)
            expect(await share(metalSkin({ green: 0.95 }), green)).toBeGreaterThan(0.5)
            expect(await share(metalSkin({ kind: 'steel', age: 0 }), rust)).toBe(0)
            expect(await share(metalSkin({ kind: 'steel', age: 0.9 }), rust)).toBeGreaterThan(0.3)
            // The lines of a brush go along x, and steel with none has none.
            const bright = { ...dark(), glsl: dark().glsl.replace('vec3 env(vec3 p, vec3 d, float rough) { return vec3(0.0); }', 'vec3 env(vec3 p, vec3 d, float rough) { return vec3(0.5 + 0.5 * clamp(6.0 * d.z, -1.0, 1.0)); }') }, brushed = async (brush: number) => steps(await stillOf(() => [bright, wall({ skin: metalSkin({ kind: 'steel', age: 0, brush }) })], { ...view(0.0006), samples: { film: 64, least: 64 } }))
            const [none, lines] = [await brushed(0), await brushed(1)]
            expect(lines[1]!).toBeGreaterThan(2 * lines[0]!)
            expect(lines[1]!).toBeGreaterThan(2 * none[1]!)
            // A lathe leaves rings around z. The wall is the top of the thing, so at its right side they stand.
            const right = { ...dark(), glsl: dark().glsl.replace('vec3 env(vec3 p, vec3 d, float rough) { return vec3(0.0); }', 'vec3 env(vec3 p, vec3 d, float rough) { return vec3(0.5 + 0.5 * clamp(6.0 * d.x, -1.0, 1.0)); }') }, top = { bound: 90, at: [{ at: [0, 0, 0] as const, lean: -Math.PI / 2 }], glsl: 'bool meet(Ray r, inout Hit h) { if (r.direction.z >= 0.0) return false; float t = -r.origin.z / r.direction.z; h = Hit(true, t, r.origin + r.direction * t, vec3(0.0, 0.0, 1.0), 0.0); return true; }' }
            const lathe = async (along: 'x' | 'turned') => steps(await stillOf(() => [right, wall({ ...top, skin: metalSkin({ kind: 'steel', age: 0, brush: 1, along }) })], { ...view(0.0006, 0.2), samples: { film: 64, least: 64 } })), [over, down] = await lathe('turned')
            expect(over!).toBeGreaterThan(3 * down!)
            expect(over!).toBeGreaterThan(5 * (await lathe('x'))[0]!)
            // What is round gets dark at its sides, also in a world that is the same all around.
            const round = await stillOf(() => [lit(), ball('round', '#ffffff', { skin: metalSkin({ kind: 'steel', age: 0, brush: 0 }), bound: 4, glsl: 'float map(vec3 p) { return length(p) - 3.5; }' })])
            expect(lum(round.at(80, 45 + 31))).toBeLessThan(lum(round.at(80, 45)) - 8)
            // Bumps of a skin are as deep as it says.
            const bumps = async (bump: number) => spread((await stillOf(() => [{ ...dark(), glsl: dark().glsl.replace('vec3 fill(vec3 p, vec3 n) { return vec3(1.0); }', 'vec3 fill(vec3 p, vec3 n) { return vec3(0.5 + n.z); }') }, wall({ skin: stoneSkin({ kind: 'brick', bump, age: 0 }) })], view(0.0006))).pixels).by
            expect(await bumps(2)).toBeGreaterThan(await bumps(0) + 3)
            const heat = async (value: number) => spread((await wallOf(hotMetal({ heat: value }), 0.004)).pixels).mean
            const [cold, red, orange, white] = [await heat(0), await heat(0.35), await heat(0.65), await heat(1)]
            expect(red!).toBeLessThan(orange! - 15)
            expect(orange!).toBeLessThan(white! - 15)
            // Cold, it is the metal under it.
            expect(cold!).toBeCloseTo(spread((await wallOf(metalSkin({ kind: 'iron', age: 0.25 }), 0.004)).pixels).mean, 1)
        }, 300_000)

        it('walls have their courses, also in the relief for a map', async () => {
            // A pixel is 1 millimeter, and a course of bricks is 75 high. A joint is at z = 0, which is the row 45.
            const brick = await wallOf(stoneSkin({ kind: 'brick', age: 0, bump: 0 }), 0.001), redness = (y: number) => Array.from({ length: 160 }, (_, x) => brick.at(x, y)).reduce((sum, [r, , b]) => sum + r! - b!, 0) / 160
            expect(redness(20)).toBeGreaterThan(redness(45) + 12)
            expect(redness(68)).toBeGreaterThan(redness(45) + 12)
            const relief = (skin: ShaderPart) => stillOf(() => [dark(), wall({ skins: { stone: skin }, glsl: `${wall({}).glsl.split('\n')[0]}\nSurface skin(vec3 p, float id, inout vec3 n) { return surface(vec3(clamp(stone_relief(p, n) / 0.012, 0.0, 1.0)), 1.0); }` })], view(0.001))
            const deep = await relief(stoneSkin({ kind: 'brick', age: 0 }))
            expect(deep.at(130, 45)[0]!).toBeGreaterThan(deep.at(130, 20)[0]! + 40)
            // One piece has no joints.
            const one = await relief(stoneSkin({ kind: 'brick', age: 0, block: 'one' }))
            expect(one.at(130, 45)[0]!).toBeLessThan(deep.at(130, 45)[0]! - 40)
            // A pattern that is two times as large is two times as deep.
            const large = await stillOf(() => [dark(), wall({ skins: { stone: stoneSkin({ kind: 'brick', age: 0, size: 2 }) }, glsl: `${wall({}).glsl.split('\n')[0]}\nSurface skin(vec3 p, float id, inout vec3 n) { return surface(vec3(clamp(stone_relief(p, n) / 0.024, 0.0, 1.0)), 1.0); }` })], view(0.002))
            near(large.at(130, 45), deep.at(130, 45), 12)
            // A side that looks to x has courses too, with joints that stand.
            const side = await stillOf(() => [lit(), { ...wall({ skin: stoneSkin({ kind: 'brick', age: 0, bump: 0 }) }), bound: 900, at: [{ at: [0, 0, 0], turn: -Math.PI / 2 }], glsl: 'bool meet(Ray r, inout Hit h) { if (r.direction.x >= 0.0) return false; float t = -r.origin.x / r.direction.x; h = Hit(true, t, r.origin + r.direction * t, vec3(1.0, 0.0, 0.0), 0.0); return true; }' }], view(0.0018)), stands = Array.from({ length: 160 }, (_, x) => meanOf(Array.from({ length: 24 }, (_, k) => side.at(x, 48 + k + 4)), ([r, , b]) => r! - b!))
            expect(Math.min(...stands)).toBeLessThan(Math.max(...stands) - 20)
            // Water runs down a wall. On a floor it does not, also where its relief stands up.
            const floorOf = (wet: number) => stillOf(() => [lit(), { name: 'floor', kind: 'thing', bound: [[-9, -9, -0.1], [9, 9, 0.01]], skin: stoneSkin({ wet, bump: 2 }), glsl: 'bool meet(Ray r, inout Hit h) { if (r.direction.z >= 0.0) return false; float t = -r.origin.z / r.direction.z; h = Hit(true, t, r.origin + r.direction * t, vec3(0.0, 0.0, 1.0), 0.0); return true; }' }], { camera: { eye: [0, -2, 2], target: [0, 0, 0], lens: 300 } }), dry = await floorOf(0), rained = await floorOf(1)
            expect(rained.pixels).toEqual(dry.pixels)
            const wet = spread((await wallOf(stoneSkin({ wet: 1 }), 0.006)).pixels).mean
            expect(wet).toBeLessThan(spread((await wallOf(stoneSkin(), 0.006)).pixels).mean - 15)
            const lime = spread((await wallOf(stoneSkin({ kind: 'brick', lime: 1 }), 0.006)).pixels).mean
            expect(lime).toBeGreaterThan(spread((await wallOf(stoneSkin({ kind: 'brick' }), 0.006)).pixels).mean + 20)
        }, 300_000)

        it('paper burns where the front is, and around the letters of a brand', async () => {
            const at = async (gone: number) => wallOf(burnEdge({ way: [1, 0, 0], gone }), 0.002), column = (still: Awaited<ReturnType<typeof at>>, x: number) => Array.from({ length: 90 }, (_, y) => lum(still.at(x, y))).reduce((sum, v) => sum + v, 0) / 90
            // The front goes to the right: 0.02 of it is 10 pixels.
            const still = await at(0), later = await at(0.1)
            expect(column(still, 150)).toBeGreaterThan(150)
            expect(column(still, 60)).toBeLessThan(70)
            expect(column(later, 110)).toBeLessThan(column(still, 110) - 60)
            // With no way, it goes to the right too.
            expect((await wallOf(burnEdge())).pixels).toEqual(still.pixels)
            // The edge glows, and not where the fire is out.
            const glow = async (ember: number) => (await wallOf(burnEdge({ way: [1, 0, 0], ember }), 0.0008)).pixels.filter(([r, , b]) => r! > 200 && b! < 120).length
            expect(await glow(1)).toBeGreaterThan(100)
            expect(await glow(0)).toBe(0)
            const brand = await stillOf(() => [lit(), wall({ skin: burnEdge({ mark: letters('I', { size: 0.1, weight: 700 }), plane: 'xz', ember: 0 }) })], view(0.002))
            expect(lum(brand.at(80, 45))).toBeLessThan(70)
            expect(lum(brand.at(30, 45))).toBeGreaterThan(150)
            // Letters that look up are not on the front of the thing.
            const other = await stillOf(() => [lit(), wall({ skin: burnEdge({ mark: letters('I', { size: 0.1, weight: 700 }), ember: 0 }) })], view(0.002))
            expect(lum(other.at(80, 45))).toBeGreaterThan(150)
            // A hole grows from its middle. A pattern that is ten times as large has a brown that is ten times as wide.
            const hole = await wallOf(burnEdge({ from: [0, 0, 0], gone: 0.04, ember: 0 })), wide = await stillOf(() => [lit(), wall({ skin: burnEdge({ from: [0, 0, 0], gone: 0.4, size: 10, ember: 0 }) })], view(0.02))
            for (const still of [hole, wide]) { expect(lum(still.at(80, 45))).toBeLessThan(60); expect(lum(still.at(5, 45))).toBeGreaterThan(150); expect(lum(still.at(80 + 24, 45))).toBeLessThan(lum(still.at(5, 45)) - 15) }
            // A thing cuts what is gone.
            const cut = await stillOf(() => [dark(), ball('sheet', '#ffffff', { bound: [[-0.16, -0.02, -0.09], [0.16, 0.02, 0.09]], step: 0.6, skins: { burn: burnEdge({ way: [1, 0, 0], ember: 0 }) }, glsl: 'float map(vec3 p) { return max(sdBox(p, vec3(0.15, 0.01, 0.08)), -burn_front(p)); }\nSurface skin(vec3 p, float id, inout vec3 n) { return burn(p, n); }' })], view(0.002))
            near(cut.at(20, 45), BLACK)
            expect(lum(cut.at(150, 45))).toBeGreaterThan(150)
        }, 300_000)

        it('are in a thing by their names, in a world, and in the light of a film with no parts', async () => {
            const color = (tint: string): ShaderPart => ({ name: 'paint', kind: 'skin', uniforms: { tint }, gives: ['side'], glsl: 'float side(vec3 p) { return p.x; }\nSurface skin(vec3 p, float id, inout vec3 n) { n = normalize(n + vec3(0.0, 0.0, 1.0) * float(nth)); return surface(tint * (away > 5.0 ? 1.0 : 0.2), 1.0); }' })
            const two = await stillOf(() => [dark(), ball('two', '#ffffff', { at: [[-3, 0, 0], [3, 0, 0]], skins: { red: color('#ff0000'), blue: color('#0000ff') }, glsl: 'float map(vec3 p) { return length(p) - 0.5; }\nSurface skin(vec3 p, float id, inout vec3 n) { if (red_side(p) + float(nth) > 0.5) return blue(p, n); return red(p, n); }' })])
            near(two.at(50, 45), [255, 0, 0])
            near(two.at(110, 45), [0, 0, 255], 60)
            const floor = await stillOf(() => [{ ...dark({ skins: { boards: color('#00ff00') } }, 'float meet(Ray r) { return r.direction.z < 0.0 ? (-1.0 - r.origin.z) / r.direction.z : -1.0; }\nSurface skin(vec3 p, float t, inout vec3 n) { return boards(p, n); }') }, ball('red', '#ff0000', { at: [0, 0, 0.5] })], { camera: { eye: [0, -10, 4], target: [0, 0, -1], lens: 100 } })
            near(floor.at(40, 70), [0, 255, 0])
            // A floor with smooth and rough places side by side has the black wall behind it in the mirror of both, and not the bright world in that of one.
            const stripes = (smooth: string, rough: string): ShaderPart => ({ name: 'stripes', kind: 'skin', glsl: `Surface skin(vec3 p, float id, inout vec3 n) { return surface(vec3(0.02), fract(p.x) < 0.5 ? ${smooth} : ${rough}); }` }), plate = (more: Partial<ShaderPart>) => ball('plate', '#000000', { bound: [[-9, -9, -2], [9, 9, 9]], ...more })
            const row = async (smooth: string, rough: string) => { const mirror = await stillOf(() => [lit(), plate({ skin: stripes(smooth, rough), glsl: 'float map(vec3 p) { return p.z + 1.0; }' }), plate({ name: 'black', bound: [[-9, 3, -2], [9, 4, 9]], glsl: `float map(vec3 p) { return sdBox(p - vec3(0.0, 3.5, 3.0), vec3(8.0, 0.4, 5.0)); }\n${SKIN}` })], { camera: { eye: [0, -10, 0.5], target: [0, 0, -0.5], lens: 100 }, samples: { film: 64, least: 64 } }), list = Array.from({ length: 80 }, (_, i) => lum(mirror.at(40 + i, 56))); return Math.max(...list) - Math.min(...list) }
            expect(await row('0.49', '0.51')).toBeLessThan(14)
            // The limit of the mirror has no edge either.
            expect(await row('0.74', '0.76')).toBeLessThan(14)
            // A film has its own map, and the skin changes the side of its hit.
            const alone = await stillOf(() => [], { parts: undefined as never, skins: { green: color('#00ff00') }, glsl: 'float map(vec3 p) { return sdSphere(p - vec3(2.0 * green_side(vec3(1.0)), 0.0, 0.0), 1.0); }\nvec3 light(Ray ray) { Hit h = march(ray); return h.found ? green(h, ray).color : vec3(0.0, 0.0, 0.5); }' })
            near(alone.at(100, 45), [0, 255, 0])
            near(alone.at(60, 45), [0, 0, 188])
        }, 300_000)

        it('are on a block, with its ink and its paint, and on a bell in meters', async () => {
            const glowing: ShaderPart = { name: 'lime', kind: 'skin', glsl: 'Surface skin(vec3 p, float id, inout vec3 n) { return Surface(vec3(0.0, 1.0, 0.0), 1.0, 0.0, vec3(0.0, 0.5, 0.0)); }' }, view_ = { camera: { eye: [0, -2, 0.0655], target: [0, 0, 0.0655], lens: 900 } } as const
            // The front edge is under the middle of the picture, and the face over it. A pixel is 2 millimeters.
            const blockOf = (more: object) => stillOf(() => [dark(), block({ words: ['IIII'], edges: ['I'], slope: 1.36, skin: glowing, width: 0.3, ...more })], view_), plain = await blockOf({ words: [''], edges: [''] })
            near(plain.at(80, 70), [0, 255, 0], 12)
            near(plain.at(110, 30), [0, 255, 0], 12)
            const inked = await blockOf({ ink: '#0000ff', relief: 'flat' }), painted = await blockOf({ words: [''], edgeColor: '#f3efe8' }), red = await blockOf({ words: [''], edgeColor: '#ff0000' })
            // The ink hides what glows. The paint of the edge does too, in each color, also in that of porcelain.
            expect(inked.pixels.filter(([, g, b]) => b! > 60 && g! < 40).length).toBeGreaterThan(100)
            expect(painted.at(60, 68)[0]!).toBeGreaterThan(150)
            expect(painted.at(60, 68)[2]!).toBeGreaterThan(150)
            expect(red.at(60, 68)[0]!).toBeGreaterThan(150)
            expect(red.at(60, 68)[1]!).toBeLessThan(40)
            // The line has an ink that is seen on it.
            expect(Math.min(...Array.from({ length: 24 }, (_, i) => lum(painted.at(68 + i, 60))))).toBeLessThan(110)
            // A bell is in heights, and its skin in meters: 0.2 up is half of a bell of 0.4.
            const meters: ShaderPart = { name: 'meters', kind: 'skin', glsl: 'Surface skin(vec3 p, float id, inout vec3 n) { return surface(vec3(p.z > 0.3 ? 1.0 : 0.0, away > 6.0 ? 1.0 : 0.0, 1.0), 1.0); }' }
            const bell = await stillOf(() => [dark(), castBell({ height: 0.4, skin: meters })], { camera: { eye: [0, -4, 0.2], target: [0, 0, 0.2], lens: 900 } })
            near(bell.at(80, 45), [0, 0, 255], 12)
            near(bell.at(80, 45 - 34), [255, 0, 255], 40)
        }, 300_000)
    })

    it('draws a number in one color: on a surface as cellColor says, as a light with the same hue, and none where it is not filled', async () => {
        const values = [-1, -0.5, 0, 0.5, 1, 0.2, -0.2, 0.8], rgb = (v: number) => linearColor(cellColor(v)).map((c) => Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)))
        const formula = await stillOf(() => [dark(), cellPanel({ values: [1] })], { glsl: `${cellColor.glsl()}\nvec3 light(Ray ray) { return cellColor(floor((ray.direction.x / ray.direction.y * 10.0 + 8.0) * 0.5) * 0.25 - 1.0); }` })
        for (let k = 0; k < 8; k++) near(formula.at(10 + k * 20, 45), rgb(k * 0.25 - 1), 2)
        const cell = 8 / 5.24, place = (i: number, j: number) => [Math.round(80 + 10.2 * (-4 + (0.62 + i + 0.5) * cell)), Math.round(45 - 10.2 * (-0.02 + 2.5 - (0.62 + j + 0.5) * cell))] as const
        const panel = (kind: 'lights' | 'tiles' | 'print', filled = 1) => stillOf(() => [dark(), cellPanel({ values, kind, width: 8, cols: 4, gap: 0.1, at: [{ at: [0, 0, -2.5], filled }] })])
        const print = await panel('print'), half = await panel('print', 0.5), lights = await panel('lights'), tiles = await panel('tiles')
        values.forEach((v, n) => {
            const [x, y] = place(n % 4, Math.floor(n / 4))
            near(print.at(x, y), rgb(v), 20)
            // What is not there yet is the board in a frame, and no zero.
            near(half.at(x, y), n < 4 ? rgb(v) : [239, 235, 226], 20)
            for (const still of [lights, tiles]) { const [r, , b] = still.at(x, y) as [number, number, number]; if (Math.abs(v) > 0.4) expect(Math.sign(r - b), `${v}: ${r} ${b}`).toBe(Math.sign(v)) }
        })
        // A zero is a cell, an empty frame waits for its number, and past the last number there is the bare board.
        const rows = (kind: 'lights' | 'tiles' | 'print') => stillOf(() => [dark(), cellPanel({ values: [1, 0, 0, 0, 1, 1, 1], kind, width: 8, cols: 4, gap: 0.1, at: [{ at: [0, 0, -2.5], filled: 0.45 }] })])
        for (const kind of ['lights', 'tiles', 'print'] as const) {
            const still = await rows(kind), of = (n: number) => { const [x, y] = place(n % 4, Math.floor(n / 4)); let edge = 0; for (let k = 3; k <= 8; k++) edge = Math.max(edge, Math.abs(still.at(x + k, y)[1]! - still.at(x, y)[1]!)); return { middle: still.at(x, y)[1]!, edge } }, [zero, empty, none] = [of(1), of(5), of(7)]
            expect(Math.abs(zero.middle - empty.middle), kind).toBeGreaterThan(8)
            expect(empty.edge, kind).toBeGreaterThan(8)
            expect(none.edge, kind).toBeLessThan(4)
        }
        // The gap of lights is dark.
        const [x, y] = place(3, 0)
        expect(Math.max(...lights.at(x + 8, y))).toBeLessThan(0.5 * Math.max(...lights.at(x, y)))
        // Far away, plus is at the left and minus at the right, as bright as from near.
        const field = (cols: number) => stillOf(() => [dark(), cellPanel({ values: Array.from({ length: cols * cols }, (_, n) => (n % cols < cols / 2 ? 0.5 : -0.5)), kind: 'print', cols, gap: 0, width: 4, at: [0, 0, -2], color: '#000000' })]), few = await field(8), many = await field(256)
        near(many.at(70, 45), few.at(70, 45), 10)
        near(many.at(90, 45), few.at(90, 45), 10)
    }, 120_000)

    it('draws many things in rows, each as high as it says, where it is there, and with no holes far away', async () => {
        const grid = thingGrid({ count: [4, 1], pitch: 2, wide: 0.5, high: [1, 2, 3, 0.5], there: [1, 1, 0, 1], colors: ['#ff0000', '#0000ff'], tone: [0, 1, 0, 1], at: [0, 0, -2] }), still = await stillOf(() => [dark(), grid]), hit = (x: number, z: number) => still.at(Math.round(80 + 10.5 * x), Math.round(45 - 10.5 * (z - 2)))
        expect(hit(-3, 0.6)[0]!).toBeGreaterThan(150)
        near(hit(-3, 1.4), BLACK, 2)
        expect(hit(-1, 1.7)[2]!).toBeGreaterThan(150)
        near(hit(-1, 2.3), BLACK, 2)
        near(hit(1, 0.4), BLACK, 2)
        expect(hit(3, 0.25)[2]!).toBeGreaterThan(150)
        near(hit(0, 0.4), BLACK, 2)
        // A shape of the film, as large as it is there.
        const own = (there: number) => stillOf(() => [dark(), thingGrid({ count: [1, 1], pitch: 6, high: 4, there, shape: 'float shape(vec3 p) { return length(p - vec3(0.0, 0.0, 0.5 * high)) - 1.9; }', colors: '#00ff00', at: [0, 0, -2] })]), full = await own(1), little = await own(0.5)
        expect(full.at(80, 35)[1]!).toBeGreaterThan(120)
        near(little.at(80, 35), BLACK, 2)
        expect(little.at(80, 55)[1]!).toBeGreaterThan(120)
        const half_ = await stillOf(() => [dark(), thingGrid({ count: [1, 1], pitch: 6, high: 4, there: 0.5, colors: '#00ff00', at: [0, 0, -2] })])
        expect(half_.at(80, 55)[1]!).toBeGreaterThan(120)
        near(half_.at(80, 40), BLACK, 2)
        // Some, closer than a pixel: the shadows are those of what is seen, so that it is as bright as a thing that is near.
        const small = (n: number, pitch: number) => stillOf(() => [dark(), thingGrid({ count: [n, n], pitch, wide: 1, high: (_, i, j) => pitch * (0.5 + 0.5 * ((i + j) % 2)), colors: '#808080', at: [0, 0, -2] })], { camera: { eye: [0, -0.1, 8], target: [0, 0, -2], lens: 100 }, samples: 8 })
        expect((await small(44, 0.02)).at(80, 45)[1]!).toBeGreaterThan(100)
        // A hundred thousand, closer than a pixel: one gray, from above.
        const far = await stillOf(() => [dark(), thingGrid({ count: [320, 320], pitch: 0.02, wide: 1, high: (_, i, j) => 0.01 + 0.01 * ((i + j) % 2), colors: '#808080', at: [0, 0, -2] })], { camera: { eye: [0, -0.1, 8], target: [0, 0, -2], lens: 100 }, samples: 8 })
        const tones = Array.from({ length: 40 }, (_, i) => far.at(60 + i, 45)[1]!)
        expect(Math.max(...tones) - Math.min(...tones)).toBeLessThan(26)
        expect(tones.reduce((a, b) => a + b) / 40).toBeGreaterThan(100)
        // One high bar takes no plate away, however far: a ray goes over the low ones in large steps.
        const low = Array.from({ length: 50400 }, () => 0.02), plates = (one: number) => stillOf(() => [dark(), thingGrid({ count: [224, 225], pitch: 0.05, wide: 0.8, high: low.map((v, n) => (n === 224 * 20 + 112 ? one : v)), colors: '#c8ccd2' })], { camera: { eye: [1.5, -9.5, 2.2], target: [0, 4.6, 0], lens: 1500 }, samples: 4 }), without = await plates(0.02), bar = await plates(2.5)
        expect(without.mean).toBeGreaterThan(60)
        expect(Math.abs(bar.mean - without.mean)).toBeLessThan(0.5)
        // What grows to a height looks as what has it, and what is not there is not in the picture.
        const tall = (high: number | ((t: number) => number), there = 1) => stillOf(() => [studio({ size: 2 }), thingGrid({ count: [5, 3], pitch: 0.4, high, there })], { camera: { eye: [1, -4, 2], target: [0, 0, 0.4], lens: 130 }, samples: 16 }), still_ = await tall(1.4), grown = await tall((t) => 1.4 * Math.min(1, t)), room = await stillOf(() => [studio({ size: 2 })], { camera: { eye: [1, -4, 2], target: [0, 0, 0.4], lens: 130 }, samples: 16 }), gone = await tall(1.4, 0)
        // But for the grain of the shadows, which has another start.
        expect(Math.max(...grown.pixels.map((p, i) => Math.abs(p[1]! - still_.pixels[i]![1]!)))).toBeLessThan(16)
        expect(Math.abs(grown.mean - still_.mean)).toBeLessThan(0.05)
        expect(Math.abs(gone.mean - room.mean)).toBeLessThan(0.05)
        expect(Math.abs(still_.mean - room.mean)).toBeGreaterThan(2)
        // A light of one is on the things beside it.
        const lit = (glow: number) => stillOf(() => [dark({}, 'vec3 unused(vec3 p) { return p; }'), thingGrid({ count: [5, 1], pitch: 1, wide: 0.6, high: 1, lit: [0, 0, 8, 0, 0], glow, colors: '#ff8000' }), ball('wall', '#202020', { bound: 9, glsl: `float map(vec3 p) { return sdBox(p - vec3(0.0, 2.0, 0.0), vec3(8.0, 0.1, 4.0)); }\n${SKIN}` })])
        expect((await lit(1)).mean).toBeGreaterThan((await lit(0)).mean + 0.02)
    }, 180_000)

    it('has a far world that is pictures: at its distance, behind what is near, in a mirror, and from one hour to the next', async () => {
        const half = (left: string, right: string) => group(rect(80, 90, { fill: left, stroke: null }).at(-40, 0), rect(80, 45, { fill: right, stroke: null }).at(40, 22.5)), light = hours([[0, 'night'], [1, 'day']], { seconds: 1 })
        const far = (at: number, more: Partial<ShaderPart> = {}, glsl = '') => farWorld({ world: dark(more, glsl), light, eye: [0, -10, 0], lens: 100, size: [160, 90], bright: 1, texels: 320, layers: [{ at, pictures: { night: half('#ff0000', '#00ff00'), day: half('#0000ff', '#00ff00') } }] })
        for (const at of [0, 30]) {
            const night = await stillOf(() => [far(at), ball('near', '#ffffff', { at: [-4, -2, 0], uniforms: { tint: '#ffffff' } })], {}, 0)
            near(night.at(20, 45), [255, 0, 0], 2)
            near(night.at(120, 70), [0, 255, 0], 2)
            near(night.at(120, 20), BLACK, 2)
            near(night.at(30, 45), [255, 255, 255], 12)
        }
        const turn = await stillOf(() => [far(0)], {}, 1), day = await stillOf(() => [far(0)], {}, 1.9)
        near(turn.at(20, 45), [188, 0, 188], 4)
        near(day.at(20, 45), [0, 0, 255], 2)
        // The camera goes to the right: what is twice as far away moves half as much.
        const edge = async (at: number) => { const still = await stillOf(() => [far(at)], { camera: { eye: [2, -10, 0], target: [2, 0, 0], lens: 100 } }, 1.9); return Array.from({ length: 160 }, (_, x) => still.at(x, 70)[1]!).findIndex((g) => g > 128) }
        expect(Math.abs(await edge(0) - 60)).toBeLessThanOrEqual(1)
        expect(Math.abs(await edge(10) - 70)).toBeLessThanOrEqual(1)
        // To the side, the pictures go over into the haze of the world, with no seam.
        const white = farWorld({ world: dark(), light: 'day', eye: [0, -10, 0], lens: 100, size: [160, 90], bright: 1, layers: [{ at: 4000, pictures: rect(160, 90, { fill: '#ffffff', stroke: null }) }] }), side = async (yaw: number) => { const a = yaw * Math.PI / 180, still = await stillOf(() => [white], { camera: { eye: [0, -10, 0], target: [Math.sin(a), -10 + Math.cos(a), 0], lens: 400 } }, 1); return Array.from({ length: 160 }, (_, x) => still.at(x, 45)[1]!) }
        expect(Math.min(...await side(30))).toBeGreaterThan(220)
        expect(Math.max(...await side(95))).toBeLessThan(40)
        for (const yaw of [65, 80, 95]) { const row = await side(yaw); for (let x = 1; x < 160; x++) expect(Math.abs(row[x]! - row[x - 1]!), `${yaw} degrees, ${x}`).toBeLessThan(14) }
        // Any number of hours, and a horizon that is not in the middle of the picture.
        const colors = ['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#00ffff', '#ffffff'], many = hours(colors.map((_, k) => [k, { hour: 'day', name: `h${k}` }]) as never, { seconds: 0.2 })
        const of = (time: number, horizon = 0) => stillOf(() => [farWorld({ world: dark(), light: many, eye: [0, -10, 0], lens: 100, size: [160, 90], bright: 1, texels: 320, horizon, layers: [{ at: 0, pictures: Object.fromEntries(colors.map((color, k) => [`h${k}`, rect(160, 45, { fill: color, stroke: null }).at(0, 22.5)])) }] })], {}, time)
        near((await of(0.5)).at(80, 70), [255, 0, 0], 2)
        near((await of(1.5)).at(80, 70), [0, 255, 0], 2)
        near((await of(1.5, 30)).at(80, 20), [0, 255, 0], 2)
        near((await of(1.5)).at(80, 20), BLACK, 2)
        // Ground that is a mirror has the picture in it, and the ground before the picture hides its foot.
        const FLOOR = 'float meet(Ray r) { return r.direction.z < -1e-5 ? (-1.0 - r.origin.z) / r.direction.z : -1.0; }\nSurface skin(vec3 p, float t, inout vec3 n) { return Surface(vec3(1.0), 0.04, 1.0, vec3(0.0)); }'
        const mirror = await stillOf(() => [far(4, { name: 'floor' }, FLOOR)], {}, 1.9)
        expect(mirror.at(20, 75)[2]!).toBeGreaterThan(150)
        near(mirror.at(120, 80), BLACK, 40)
        near(mirror.at(20, 48), [0, 0, 255], 12)
    }, 180_000)

    it('has a sun over a picture of the sky, water that breaks the picture, and a rim on what stands before a dark world', async () => {
        const light = hours([[0, { hour: 'night', toSun: [0, 1, 0.12], sun: [1, 0.5, 0.2] }]]), sky = rect(160, 180, { fill: '#000000', stroke: null })
        const at = (far: number, more = {}, world = dark(), parts: ShaderPart[] = []) => stillOf(() => [farWorld({ world, light, eye: [0, -10, 0], lens: 100, size: [160, 180], bright: 1, layers: [{ at: far, pictures: sky }], ...more }), ...parts])
        // The sun is 12 pixels over the middle. A picture that is near hides it.
        const open = await at(4000), shut = await at(400)
        expect(open.at(80, 33)[0]!).toBeGreaterThan(150)
        near(shut.at(80, 33), BLACK, 2)
        const water = (ripple: number) => stillOf(() => [farWorld({ world: dark({ name: 'floor' }, 'float meet(Ray r) { return r.direction.z < -1e-5 ? (-1.0 - r.origin.z) / r.direction.z : -1.0; }\nvec3 ground(Ray r, float t, float open, out vec3 mirror, out float shine) { mirror = reflect(r.direction, vec3(0.0, 0.0, 1.0)); shine = 1.0; return vec3(0.0); }'), light: 'day', ripple, eye: [0, -10, 0], lens: 100, size: [160, 90], bright: 1, layers: [{ at: 4, pictures: group(...Array.from({ length: 9 }, (_, i) => rect(160, 5, { fill: i % 2 ? '#ffffff' : '#000000', stroke: null }).at(0, i * 5 - 42))) }] })]), still = await water(0), broken = await water(1)
        // To the sides, where the pictures go over into the haze, there is one sun and not a larger one behind it.
        const disc = async (side: number) => {
            const way = [Math.sin(side), Math.cos(side), 0.2] as const, hour = hours([[0, { hour: 'night', toSun: way, sun: [1.6, 1.2, 0.8], lamps: 0, fog: 0.1 }]])
            const still = await stillOf(() => [farWorld({ light: hour, eye: [0, -10, 0], lens: 100, size: [160, 180], bright: 1, layers: [{ at: 4000, pictures: sky }] })], { camera: { eye: [0, -10, 0], target: [10 * way[0], -10 + 10 * way[1], 2], lens: 900 } })
            return still.pixels.filter((p) => p[1] === 255).length
        }
        const ahead = await disc(0), aside = await disc(1.2)
        expect(ahead).toBeGreaterThan(100)
        expect(Math.abs(aside - ahead), `${ahead} and ${aside}`).toBeLessThan(0.4 * ahead)
        // A wind draws the bands out: no pixel of the water is as bright, and no other place changes.
        const most = (s: { pixels: number[][] }) => Math.max(...s.pixels.slice(60 * 160).map((p) => p[1]!))
        expect(most(still)).toBeGreaterThan(240)
        expect(most(broken)).toBeLessThan(most(still) - 8)
        near(broken.at(80, 20), still.at(80, 20), 2)
        const edge = async (rim: number) => (await at(400, { rim }, dark({}, '').glsl ? { ...dark(), glsl: dark().glsl.replace('vec3 fill(vec3 p, vec3 n) { return vec3(1.0); }', 'vec3 fill(vec3 p, vec3 n) { return vec3(0.0); }') } : dark(), [ball('coat', '#404040', { at: [0, 0, 0], glsl: 'float map(vec3 p) { return length(p) - 1.5; }\nSurface skin(vec3 p, float id, inout vec3 n) { return surface(tint, 1.0); }', bound: 1.6 })]))
        const none = await edge(0), thin = await edge(1)
        expect(Math.max(...none.pixels.map((p) => p[2]!))).toBeLessThan(6)
        expect(Math.max(...[-1, 0].map((k) => thin.at(94 + k, 45)[2]!))).toBeGreaterThan(thin.at(80, 45)[2]! + 10)
    }, 120_000)

    it('has a landscape as a ready set: woods with a gap, hills, and a town that is lit at night', async () => {
        const at = join(folder, 'lake'), sets = { a: farWorld.landscape({ hours: hours([[0, 'day'], [5, 'night']]), town: true }), b: farWorld.landscape({ hours: hours([[0, 'day'], [5, 'night']]), seed: 4 }), c: farWorld.landscape({ hours: hours([[0, 'day'], [5, 'night']]), season: 'autumn', gap: null }) }
        const read_ = async (set: keyof typeof sets, name: string) => {
            await renderPlates(join(at, set), { [name]: sets[set].plates[name]! }, { width: 320 })
            const { data, width, channels, height } = decode(await readFile(join(at, set, `${name}.png`)))
            return (x: number, y: number) => [...data.subarray((Math.round(y * height) * width + Math.round((x + 0.5) * width)) * channels, (Math.round(y * height) * width + Math.round((x + 0.5) * width)) * channels + 4)]
        }
        // The horizon is 390 under the middle of 1080: at 0.86 of the height. The wood is over it, the sky is open, and the gap at 120 m from 9 to 43 m is too.
        const wood = await read_('a', 'wood-day'), closed = await read_('c', 'wood-day'), far = (m: number) => m / 120 * 1680 / 2560
        for (const m of [-60, -30, 70]) expect(wood(far(m), 0.845)[3], `${m} m`).toBeGreaterThan(200)
        for (const m of [-60, 0, 26, 60]) expect(wood(far(m), 0.3)[3], `${m} m`).toBe(0)
        expect(wood(far(26), 0.845)[3]).toBeLessThan(20)
        expect(closed(far(26), 0.845)[3]).toBeGreaterThan(200)
        const hills = await read_('a', 'hills-day'), other = await read_('b', 'hills-day'), night = await read_('a', 'hills-night'), plain = await read_('b', 'hills-night'), xs = Array.from({ length: 60 }, (_, i) => -0.45 + i * 0.015)
        // Hills over their whole width, and other ones for another seed.
        expect(xs.every((x) => hills(x, 0.83)[3]! > 200)).toBe(true)
        expect(xs.filter((x) => Math.abs(hills(x, 0.6)[3]! - other(x, 0.6)[3]!) > 40).length + xs.filter((x) => Math.abs(hills(x, 0.7)[1]! - other(x, 0.7)[1]!) > 12).length).toBeGreaterThan(4)
        // A town has warm lights at night, and without one the shore is dark.
        const warm = (read: typeof hills) => Math.max(...Array.from({ length: 80 }, (_, i) => [0.845, 0.848, 0.851, 0.854].map((y) => { const [r, , b] = read(-0.05 + i * 0.004, y) as [number, number, number]; return r - b })).flat())
        expect(warm(night)).toBeGreaterThan(50)
        expect(warm(plain)).toBeLessThan(12)
        const red = (read: typeof hills, y: number) => xs.reduce((sum, x) => { const [r, g] = read(x, y) as [number, number]; return sum + r - g }, 0)
        expect(red(await read_('c', 'hills-day'), 0.82)).toBeGreaterThan(red(hills, 0.82) + 120)
    }, 240_000)

    it('keeps the pictures of a far world beside the film, with what is seen through them', async () => {
        const at = join(folder, 'plates'), plate = farWorld.plate({ glsl: 'vec4 light(Ray ray) { return ray.direction.x > 0.0 ? vec4(1.2, 2.4, 9.0, 1.0) : vec4(0.0); }', camera: { eye: [0, -8, 1], target: [0, 0, 1] } }, { size: [64, 36] })
        expect(await renderPlates(at, { one: plate, two: plate }, { width: 64 })).toEqual(['one', 'two'])
        const { data, channels, width } = decode(await readFile(join(at, 'one.png'))), of = (x: number) => [...data.subarray((18 * 64 + x) * channels, (18 * 64 + x) * channels + 4)]
        expect([width, channels, of(8)[3]]).toEqual([64, 4, 0])
        near(of(56), [188, 255, 255, 255], 2)
        // What is there stays, until its picture is another one. One that cannot be drawn leaves the old one.
        expect(await renderPlates(at, { one: plate, two: plate }, { width: 64 })).toEqual([])
        const broken = farWorld.plate({ glsl: 'vec4 light(Ray ray) { return vec4(0.2, nothing, 0.6, 1.0); }', camera: { eye: [0, -8, 1], target: [0, 0, 1] } }, { size: [64, 36] }), before = await readFile(join(at, 'two.png'))
        await expect(renderPlates(at, { two: broken }, { width: 64 })).rejects.toThrow(/renderPlates: .*two\.png: /)
        expect((await readFile(join(at, 'two.png'))).equals(before)).toBe(true)
        expect((await readdir(at)).sort()).toEqual(['one.png', 'two.png'])
        expect(await renderPlates(at, { one: plate, two: farWorld.plate({ glsl: 'vec4 light(Ray ray) { return vec4(0.2, 0.4, 0.6, 1.0); }', camera: { eye: [0, -8, 1], target: [0, 0, 1] } }, { size: [64, 36] }) }, { width: 64 })).toEqual(['two'])
        expect(await renderPlates(at, { one: plate, two: plate }, { width: 64, again: ['two'] })).toEqual(['two'])
    }, 120_000)

    it('has air that leaves some colors of what is behind it, and throws light on things', async () => {
        const pane = (name: string, keep: string, more = ''): ShaderPart => ({ name, kind: 'air', glsl: `vec4 through(Ray r, float t) { return vec4(0.0, 0.0, 0.0, 1.0); }\nvec3 clear(Ray r, float t) { return ${keep}; }\n${more}` }), white = ball('white', '#ffffff', { glsl: `float map(vec3 p) { return length(p) - 3.0; }\n${SKIN}`, bound: 3 }), mist: ShaderPart = { name: 'mist', kind: 'air', glsl: 'vec4 through(Ray r, float t) { return vec4(0.0, 0.0, 0.0, 0.5); }' }
        const middle = async (...air: ShaderPart[]) => (await stillOf(() => [dark(), white, ...air])).at(80, 45)
        near(await middle(pane('red', 'vec3(1.0, 0.0, 0.0)')), [255, 0, 0])
        near(await middle(pane('red', 'vec3(1.0, 0.0, 0.0)'), pane('green', 'vec3(0.0, 1.0, 0.0)')), BLACK)
        const [r, g] = await middle(pane('yellow', 'vec3(1.0, 1.0, 0.0)'), mist)
        near([r!, g!], (await middle(mist)).slice(0, 2), 2)
        // A shadow is light under zero.
        near(await middle(pane('shade', 'vec3(1.0)', 'vec3 glowOn(vec3 p, vec3 n) { return vec3(0.0, -2.0, 0.0); }')), [255, 0, 255])
    })

    it('has glass whose color deepens along the way, with a rim, a level, a light that runs, and a color on what is near', async () => {
        const room = (light = 1): ShaderPart => ({ name: 'room', kind: 'world', reach: 0.001, glsl: `vec3 env(vec3 p, vec3 d, float rough) { return vec3(${light.toFixed(2)}); }\nvec3 toSun(vec3 p) { return vec3(0.0, 0.0, 1.0); }\nvec3 sun(vec3 p) { return vec3(0.0); }\nvec3 fill(vec3 p, vec3 n) { return vec3(0.0); }` })
        const of = (options: GlassOptions, world = room(), more = {}) => stillOf(() => [world, glass({ dust: 0, ...options })], { samples: { film: 16, least: 16 }, ...more })
        // Across a block, and along one of the same thickness.
        const block = async (size: readonly [number, number, number]) => (await of({ color: '#ff5030', at: { at: [0, 0, 0], size } })).at(80, 45), thin = await block([8, 2, 5]), wide = await block([8, 7, 2])
        expect(thin[0]! - thin[2]!).toBeGreaterThan(40)
        expect(wide[2]!).toBeLessThan(0.6 * thin[2]!)
        expect(wide[0]!).toBeGreaterThan(3 * wide[2]!)
        // At an edge one looks along it: from the side, the far edge is a band that is deeper than the face.
        const side = await of({ color: '#ff5030', at: { at: [0, 0, 0], size: [8, 1.6, 5], turn: 0.5 } }), row = Array.from({ length: 160 }, (_, x) => side.at(x, 45)), face = row[80]!, least = Math.min(...row.map((p) => p[2]!))
        expect(least).toBeLessThan(0.6 * face[2]!)
        // By night: the light stands as high as it says, and what is over it is dark.
        const night = room(0), half = await of({ color: '#ff9a2e', at: { at: [0, 0, 0], size: [8, 1, 6], lit: 1, fill: 0.5 } }, night)
        expect(half.at(80, 60)[0]!).toBeGreaterThan(half.at(80, 30)[0]! + 60)
        // The rim is brighter than the middle.
        const lamp = await of({ color: '#4aa6ff', at: { at: [0, 0, 0], size: [8, 1, 6], lit: 0.8 } }, night)
        expect(Math.max(...Array.from({ length: 12 }, (_, k) => lamp.at(40 + k, 45)[1]!))).toBeGreaterThan(lamp.at(80, 45)[1]! + 25)
        // A light that runs has its tail behind it, and nothing before it.
        const run = await of({ color: '#5fe0d0', at: { at: [0, 0, 0], size: [14, 1, 1.4], run: 0.5 } }, night), light = (x: number) => run.at(x, 45)[1]!
        expect(light(80)).toBeGreaterThan(light(60))
        expect(light(60)).toBeGreaterThan(light(102) + 12)
        // A ring from inside: the wall is all around, and the middle is open.
        const ring = await of({ shape: 'ring', size: [6, 0.8, 4], color: '#30c0b0', at: { at: [0, -6, 0], lean: Math.PI / 2 } }, room(0.6), { camera: { eye: [0, -10, 0], target: [0, 0, 0], lens: 60 } })
        expect(ring.at(80, 45)[0]!).toBeGreaterThan(ring.at(80, 12)[0]! + 20)
        // On a floor: a lamp is a light of its color, and by day there is a shadow of its color.
        const floor = (sun: string): ShaderPart => ({ name: 'floor', kind: 'world', reach: 0.001, glsl: `vec3 env(vec3 p, vec3 d, float rough) { return vec3(0.0); }\nvec3 toSun(vec3 p) { return normalize(vec3(-1.0, 0.0, 1.0)); }\nvec3 sun(vec3 p) { return vec3(${sun}); }\nvec3 fill(vec3 p, vec3 n) { return vec3(0.0); }\nfloat meet(Ray r) { return r.direction.z < -1e-5 ? (-2.0 - r.origin.z) / r.direction.z : -1.0; }\nSurface skin(vec3 p, float t, inout vec3 n) { return surface(vec3(0.8), 1.0); }` }), down = { camera: { eye: [0, -8, 6], target: [0, 0, -2], lens: 100 } }
        const glow = await of({ color: '#ff3020', at: { at: [0, 0, 0], size: [3, 1, 2], lit: 1 } }, floor('0.0'), down), shade = await of({ color: '#ff3020', caustics: 0, at: { at: [0, 0, -0.5], size: [0.4, 4, 3] } }, floor('1.5'), down), bare = await of({ at: { at: [0, 0, 0], scale: 0 } }, floor('1.5'), down)
        const under = glow.at(80, 66)
        expect(under[0]!).toBeGreaterThan(under[2]! + 25)
        const changed = shade.pixels.map((p, i) => ({ p, b: bare.pixels[i]!, x: i % 160 })).filter(({ p, b, x }) => x > 92 && Math.abs(p[2]! - b[2]!) > 40)
        expect(changed.length).toBeGreaterThan(60)
        expect(changed.every(({ p }) => p[0]! >= p[2]!)).toBe(true)
    }, 180_000)

    it('has glass from near to far, however it is listed, and sees through all of it', async () => {
        const room = (light: string): ShaderPart => ({ name: 'room', kind: 'world', reach: 0.001, glsl: `vec3 env(vec3 p, vec3 d, float rough) { return vec3(${light}); }\nvec3 toSun(vec3 p) { return vec3(0.0, 0.0, 1.0); }\nvec3 sun(vec3 p) { return vec3(0.0); }\nvec3 fill(vec3 p, vec3 n) { return vec3(0.0); }` })
        const of = (at: GlassOptions['at'], light = '0.0', more: Partial<ShaderOptions> = {}) => stillOf(() => [room(light), glass({ dust: 0, at })], { samples: { film: 8, least: 8 }, ...more })
        const red = { at: [0, -2, 0], size: [6, 0.6, 5], color: '#ff3020', lit: 1 } as const, blue = { at: [0, 2, 0], size: [9, 0.6, 8], color: '#3060ff', lit: 1 } as const, a = (await of([red, blue])).at(80, 45), b = (await of([blue, red])).at(80, 45)
        near(a, b, 2)
        expect(a[0]!).toBeGreaterThan(a[2]! + 60)
        // Each plate takes its part of what is behind it.
        const plates = (n: number) => Array.from({ length: n }, (_, i) => ({ at: [0, 3 - 0.4 * i, 0] as const, size: [8, 0.1, 6] as const, color: '#405048' })), [two, six] = await Promise.all([2, 6].map(async (n) => (await of(plates(n), '1.0')).at(80, 45)[1]!))
        expect(six!).toBeLessThan(two! - 25)
        // With more than it has room for, the near ones are drawn: the nearest of 24 is a lamp.
        const deep = (nearLast: boolean) => { const all = Array.from({ length: 24 }, (_, i) => ({ at: [0, 4 - 0.3 * i, 0] as const, size: [8, 0.1, 6] as const, color: '#e8fbff', lit: 0 })).map((one, i) => (i === 23 ? { ...one, color: '#ff2010', lit: 1 } : one)); return nearLast ? all : all.reverse() }
        const last = (await of(deep(true), '0.2')).at(80, 45), first = (await of(deep(false), '0.2')).at(80, 45)
        near(last, first, 2)
        expect(last[0]!).toBeGreaterThan(last[2]! + 50)
        // A light of a film: through has one number, and beyond has each color.
        const own = async (glsl: string, at: GlassOptions['at'] = { at: [0, 0, 0], size: [8, 2, 5], color: '#ff5030' }) => (await of(at, '1.0', { glsl: `vec3 light(Ray r) { ${glsl} }` })).at(80, 45), all = await own('return beyond(r, 1e4, vec3(1.0));'), part = await own('return vec3(through(r, 1e4).a);'), seen = (await of({ at: [0, 0, 0], size: [8, 2, 5], color: '#ff5030' }, '1.0')).at(80, 45)
        near(all, seen, 3)
        expect(all[0]! - all[2]!).toBeGreaterThan(60)
        expect(part[0]!).toBeLessThan(220)
        near(part, [part[0]!, part[0]!, part[0]!], 1)
        near(await own('return vec3(through(r, 1e4).a);', { at: [0, 0, 0], scale: 0 }), [255, 255, 255], 1)
    }, 120_000)

    it('has the way of the sun through glass as its shadow: never under no light, with the hole of a ring, and arcs in it', async () => {
        const floor: ShaderPart = { name: 'floor', kind: 'world', reach: 0.001, glsl: 'vec3 env(vec3 p, vec3 d, float rough) { return vec3(0.0); }\nvec3 toSun(vec3 p) { return normalize(vec3(-1.0, 0.0, 1.0)); }\nvec3 sun(vec3 p) { return vec3(0.7); }\nvec3 fill(vec3 p, vec3 n) { return vec3(0.0); }\nfloat meet(Ray r) { return r.direction.z < -1e-5 ? (-2.0 - r.origin.z) / r.direction.z : -1.0; }\nSurface skin(vec3 p, float t, inout vec3 n) { return surface(vec3(0.8), 1.0); }' }, veil: ShaderPart = { name: 'veil', kind: 'air', glsl: 'vec4 through(Ray r, float t) { return vec4(vec3(0.15), 1.0); }' }
        const camera = { eye: [1, -7, 9], target: [1, 0, -2], lens: 130 } as const, of = (options: GlassOptions, ...more: ShaderPart[]) => stillOf(() => [floor, ...more, glass({ dust: 0, glow: 0, ...options })], { camera, samples: { film: 16, least: 16 } })
        // Ten plates behind each other in the sun: a veil before all of it stays at least as bright as it is.
        const row = await of({ color: '#ffb060', at: Array.from({ length: 10 }, (_, i) => ({ at: [-2 + 0.25 * i, 0, -1] as const, size: [0.06, 4, 1.6] as const })) }, veil), least = Math.min(...row.pixels.flat())
        expect(least).toBeGreaterThan(95)
        // What is in the shadow of a plate is in its color, and of two it is darker.
        const bare = await of({ at: { at: [0, 0, 0], scale: 0 } }), dark = (still: { pixels: number[][] }) => still.pixels.map((p, i) => (i % 160 > 70 ? bare.pixels[i]![2]! - p[2]! : 0)).filter((d) => d > 12)
        const one = await of({ caustics: 0, color: '#ff4020', at: { at: [0, 0, 0], size: [0.2, 3, 3] } }), both = await of({ caustics: 0, color: '#ff4020', at: [{ at: [0, 0, 0], size: [0.2, 3, 3] }, { at: [-0.5, 0, 0.5], size: [0.2, 3, 3] }] })
        expect(dark(one).length).toBeGreaterThan(200)
        expect(Math.max(...dark(both))).toBeGreaterThan(Math.max(...dark(one)) + 5)
        // The shadow of a ring that lies has its hole, and is not a strip. Its middle is at 85, 45, and it is 13 pixels to its right wall.
        const ring = await of({ shape: 'ring', caustics: 0, color: '#2050c0', at: { at: [-1, 0, 0.5], size: [3, 0.3, 0.3] } }), taken = (x: number, y: number) => bare.at(x, y)[0]! - ring.at(x, y)[0]!, most = (from: number, to: number, at: (k: number) => number) => Math.max(...Array.from({ length: to - from + 1 }, (_, k) => at(from + k)))
        expect(Math.abs(taken(85, 45))).toBeLessThan(6)
        expect(most(94, 102, (x) => taken(x, 45))).toBeGreaterThan(15)
        expect(most(30, 38, (y) => taken(85, y))).toBeGreaterThan(15)
        expect(Math.abs(taken(112, 45))).toBeLessThan(4)
        // Light that goes through both walls of a high ring loses what the two walls take, and not what is between them.
        const walls = await of({ shape: 'ring', caustics: 0, color: '#8090ff', at: { at: [-1, 0, 0.5], size: [2, 0.2, 4] } }), plates = await of({ caustics: 0, color: '#8090ff', at: [-1.9, -0.1].map((x) => ({ at: [x, 0, 0.5] as const, size: [0.2, 3, 4] as const })) })
        near(walls.at(88, 45), plates.at(88, 45), 14)
        // In a ring that stands, the inner wall gathers the light in arcs, also where nothing is between the sun and the floor.
        const cup = (caustics: number) => of({ shape: 'ring', caustics, color: '#e8fff8', at: { at: [1, 0, -1.75], size: [4, 0.15, 0.5] } }), [with_, without] = [await cup(1), await cup(0)]
        const gain = with_.pixels.map((p, i) => (Math.abs(without.pixels[i]![1]! - bare.pixels[i]![1]!) < 2 ? p[1]! - without.pixels[i]![1]! : 0))
        expect(gain.filter((g) => g > 8).length).toBeGreaterThan(25)
        // Out of a ring that hangs high, they fade, and there is no circle at which they stop. Its edge would be at 66.
        const hung = await of({ shape: 'ring', caustics: 6, color: '#e8fff8', at: { at: [1, 0, 0.2], size: [2, 0.1, 1.6] } }), jump = Math.max(...[64, 65, 66].map((x) => Math.abs(hung.at(x, 45)[1]! - hung.at(x - 1, 45)[1]!)))
        expect(Math.max(...[68, 70, 72].map((x) => hung.at(x, 45)[1]!))).toBeGreaterThan(hung.at(58, 45)[1]! + 15)
        expect(jump).toBeLessThan(16)
    }, 120_000)

    it('has glass that breaks: the piece before and after, its cracks, its pieces with a gap, and their shadow on a floor', async () => {
        const room: ShaderPart = { name: 'room', kind: 'world', reach: 0.001, glsl: 'vec3 env(vec3 p, vec3 d, float rough) { return vec3(0.3); }\nvec3 toSun(vec3 p) { return normalize(vec3(-1.0, -0.2, 1.0)); }\nvec3 sun(vec3 p) { return vec3(0.8); }\nvec3 fill(vec3 p, vec3 n) { return vec3(0.2); }\nfloat meet(Ray r) { return r.direction.z < -1e-5 ? (-3.0 - r.origin.z) / r.direction.z : -1.0; }\nSurface skin(vec3 p, float t, inout vec3 n) { return surface(vec3(0.8), 1.0); }' }, piece = { at: [0, 0, 0], size: [8, 0.8, 5], color: '#4fd6e0', lit: 0.3 } as const
        const more = { camera: { eye: [0, -10, 1], target: [0, 0, -0.6], lens: 100 }, samples: { film: 16, least: 16 } } as const, of = (time: number) => stillOf(() => [room, splinters({ dust: 0, of: piece, at: 0.5, crack: 0.3, back: 1.2, backSeconds: 0.4, many: 60, from: [0, -0.5, 0], floor: -3, gravity: 30, power: 3 })], more, time), whole = await stillOf(() => [room, glass({ dust: 0, at: () => piece })], more, 0.1)
        const off = (a: { pixels: number[][] }, b: { pixels: number[][] }) => { const all = a.pixels.map((p, i) => Math.max(...p.map((v, k) => Math.abs(v - b.pixels[i]![k]!)))); return { mean: all.reduce((x, y) => x + y, 0) / all.length, most: all.filter((d) => d > 12).length } }
        // It moves a little, as lit glass does.
        for (const time of [0.1, 0.199]) expect(off(await of(time), whole).most, String(time)).toBeLessThan(12)
        const cracked = await of(0.38), flying = await of(0.62), before = await of(1.598), after = await of(1.602)
        expect(off(cracked, whole).most).toBeGreaterThan(80)
        expect(off(cracked, whole).mean).toBeLessThan(12)
        expect(off(flying, whole).most).toBeGreaterThan(1200)
        // At first the pieces fill the place of the piece, and then one sees between them what is behind.
        const bare = await stillOf(() => [room], more, 0.1), open = (still: { pixels: number[][] }) => still.pixels.filter((p, i) => i % 160 > 45 && i % 160 < 115 && i > 160 * 22 && i < 160 * 62 && Math.max(...p.map((v, k) => Math.abs(v - bare.pixels[i]![k]!))) < 5).length, apart = await of(0.9)
        expect(open(flying)).toBeLessThan(150)
        expect(open(apart)).toBeGreaterThan(open(flying) + 300)
        // No jump where the whole is there again.
        expect(off(before, after).most).toBeLessThan(12)
        // The pieces that lie on the floor take the sun from it, and not only the light of the room.
        const low = await of(1.15)
        expect(low.pixels.filter((p, i) => i >= 160 * 63 && bare.pixels[i]![0]! - p[0]! > 12).length).toBeGreaterThan(930)
        // The floor under a heap of them is dark, and never darker than no light: what air adds in front of it is all there.
        const veil: ShaderPart = { name: 'veil', kind: 'air', glsl: 'vec4 through(Ray r, float t) { return vec4(vec3(0.2), 1.0); }' }, heap = (time: number) => stillOf(() => [room, veil, splinters({ dust: 0, of: { at: [0, 0, -2], size: [2, 1.7, 2], color: '#ff8a3c' }, at: 0.1, many: 160, floor: -3, gravity: 30, power: 0.4 })], more, time)
        for (const time of [0.3, 1.5]) { const { pixels } = await heap(time); for (const k of [0, 1, 2]) expect(Math.min(...pixels.map((p) => p[k]!)), `${time} ${k}`).toBeGreaterThan(121) }
    }, 180_000)

    it('has cards: many pictures in order that turn to the eye, with a season, a shadow, a lamp and the haze', async () => {
        const room = (more: { day?: string; way?: string; haze?: string } = {}): ShaderPart => ({ name: 'room', kind: 'world', reach: 0.001, glsl: `vec3 env(vec3 p, vec3 d, float rough) { return vec3(0.0); }\nvec3 toSun(vec3 p) { return normalize(vec3(${more.way ?? '-1.0, 0.0, 1.0'})); }\nvec3 sun(vec3 p) { return vec3(${more.day ?? '0.6'}); }\nvec3 fill(vec3 p, vec3 n) { return vec3(0.3); }\nfloat meet(Ray r) { return r.direction.z < -1e-5 ? (-3.0 - r.origin.z) / r.direction.z : -1.0; }\nSurface skin(vec3 p, float t, inout vec3 n) { return surface(vec3(0.8), 1.0); }\n${more.haze ?? ''}` })
        // A sheet with a bar of wood, a square of leaves in front, one of snow, one of blossom, one of fruit. A cell is 512 by 640, and the foot of a tree is at 0.97 of it.
        const sheet = () => group(...[[0, 100, 0.45, 576], [1, 300, 0.80, 60], [4, 300, 0.60, 160], [5, 300, 0.30, 60], [6, 300, 0.12, 50]].flatMap(([layer, wide, middle, tall]) => [0, 1, 2].map((tree) => rect(wide!, tall!, { fill: 'rgb(188, 188, 70)', stroke: null }).at((layer! - 3) * 512, (tree - 1) * 640 - 320 + 640 * (0.97 - middle!))))), still = (at: CardsOptions['at'], more: Partial<CardsOptions> = {}, view: Partial<ShaderOptions> = {}, world: ShaderPart = room(), time = 1) => stillOf(() => [world, cards({ sheets: { oak: sheet() }, vary: 0, high: 4, shade: 0, season: 0.5, at, ...more })], { camera: { eye: [0, -10, 0], target: [0, 0, 0], lens: 100 }, samples: { film: 8, least: 8 }, ...view }, time)
        const bare = await stillOf(() => [room()], { samples: { film: 8, least: 8 } }), off = (p: readonly number[], q: readonly number[]) => Math.max(...p.map((v, k) => Math.abs(v - q[k]!))), where = (one: { pixels: number[][] }, than = bare) => { const on = one.pixels.map((p, i) => (off(p, than.pixels[i]!) > 12 ? i : -1)).filter((i) => i >= 0), xs = on.map((i) => i % 160); return { many: on.length, from: Math.min(...xs), to: Math.max(...xs) } }
        // A tree stands at its place, and it is as wide from each side.
        const front = where(await still([[0, 0, -3]])), side = where(await still([[0, 0, -3]], {}, { camera: { eye: [10, 0, 0], target: [0, 0, 0], lens: 100 } }), await stillOf(() => [room()], { camera: { eye: [10, 0, 0], target: [0, 0, 0], lens: 100 }, samples: { film: 8, least: 8 } }))
        expect(Math.abs((front.from + front.to) / 2 - 79.5)).toBeLessThan(2)
        expect(front.many).toBeGreaterThan(150)
        expect(Math.abs(side.many - front.many)).toBeLessThan(0.08 * front.many)
        expect(Math.abs(side.to - side.from - front.to + front.from)).toBeLessThan(3)
        // Not to the left, and not when the camera is before its back.
        expect((await still([[0, -14, -3]])).pixels.every((p, i) => off(p, bare.pixels[i]!) < 3)).toBe(true)
        // In its season it has what it has.
        const have = async (season: CardsOptions['season'] | object) => (await still([{ at: [0, 0, -3], season: season as number }])).pixels.filter((p, i) => off(p, bare.pixels[i]!) > 12).length, [summer, winter, bareTree] = [await have(0.5), await have(0), await have({ snow: 0, leaf: 0, bloom: 0, fruit: 0 })]
        expect(summer).toBeGreaterThan(bareTree + 60)
        expect(winter).toBeGreaterThan(bareTree + 20)
        expect(await have({ snow: 0, leaf: 0, bloom: 1, fruit: 0 })).toBeGreaterThan(bareTree + 20)
        expect(await have({ snow: 0, leaf: 0, bloom: 0, fruit: 1 })).toBeGreaterThan(bareTree + 4)
        expect((await still([{ at: [0, 0, -3], show: 0 }])).pixels.every((p, i) => off(p, bare.pixels[i]!) < 3)).toBe(true)
        // Very many of them are the same picture as two parts of them, the near ones first in the list: no one is lost, and the order is that of their distance.
        const wood = cards.grove({ n: 90, radius: 14 }).map(([x, y], i) => ({ at: [x, y + 8, -3] as const, high: 1.5 + (i % 5) * 0.4, season: { hue: (i % 9) / 8 } })), eye = [0, -10, 0] as const, far = (c: (typeof wood)[number]) => Math.hypot(c.at[0] - eye[0], c.at[1] - eye[1]), near_ = wood.filter((c) => far(c) < 16), away = wood.filter((c) => far(c) >= 16)
        const one = await still(wood, { vary: 0 }), two = await stillOf(() => [room(), cards({ sheets: { oak: sheet() }, vary: 0, shade: 0, at: near_, name: 'front' }), cards({ sheets: { oak: sheet() }, vary: 0, shade: 0, at: away, name: 'back' })], { samples: { film: 8, least: 8 } })
        const wrong = one.pixels.filter((p, i) => off(p, two.pixels[i]!) > 24).length
        expect(where(one).many).toBeGreaterThan(1500)
        // Those of the two sets that are not on both sides of 16 m from the place of a ray are in the same order.
        expect(wrong).toBeLessThan(0.06 * where(one).many)
        // Two that are nearly at one place: the near one is in front, in each order of the list, and one sees the other one beside it.
        const leaves = (y: number, hue: number, leaf = 1) => ({ at: [0, y, -3] as const, high: 4, season: { snow: 0, leaf, bloom: 0, fruit: 0, hue } }), red = leaves(0, 1), green = leaves(0.2, 0.4), [ab, ba] = [await still([red, green]), await still([green, red])]
        near(ab.at(84, 51), ba.at(84, 51), 14)
        expect(ab.at(84, 51)[0]!).toBeGreaterThan(ab.at(84, 51)[1]! + 12)
        for (const list of [[leaves(0, 1, 0), green], [green, leaves(0, 1, 0)]]) { const p = (await still(list)).at(84, 51); expect(p[1]!).toBeGreaterThan(p[0]! + 10) }
        // A thing in front hides it, and one behind is hidden.
        const wall = (y: number): ShaderPart => ({ name: 'wall', kind: 'thing', bound: [[-9, -0.1, -9], [9, 0.1, 9]], at: [[0, y, 0]], glsl: 'float map(vec3 p) { return sdBox(p, vec3(8.0, 0.1, 8.0)); }\nSurface skin(vec3 p, float id, inout vec3 n) { return surface(vec3(0.0, 0.0, 1.0), 1.0); }' }), both = async (y: number) => (await stillOf(() => [room(), wall(y), cards({ sheets: { oak: sheet() }, vary: 0, shade: 0, at: [[0, 0, -3]] })], { samples: { film: 8, least: 8 } })).at(79, 60)
        near(await both(-3), await both(-3.001), 2)
        expect((await both(-3))[2]!).toBeGreaterThan((await both(3))[2]! + 40)
        // Its shadow is on the floor, away from the sun. With shade 0 there is none.
        const top = { camera: { eye: [0, -0.5, 14] as const, target: [0, 0, -3] as const, lens: 100 } }, floor = await stillOf(() => [room()], { ...top, samples: { film: 8, least: 8 } }), shadow = await still([[-2, 0, -3]], { shade: 1 }, top), none = await still([[-2, 0, -3]], {}, top), dark = (s: { pixels: number[][] }, x0: number, x1: number) => s.pixels.filter((p, i) => i % 160 >= x0 && i % 160 < x1 && floor.pixels[i]![0]! - p[0]! > 10).length
        expect(dark(shadow, 72, 100)).toBeGreaterThan(dark(none, 72, 100) + 20)
        expect(dark(shadow, 30, 62) - dark(none, 30, 62)).toBeLessThan(8)
        // Where the sun is hidden by a thing, or by the cards of another part, its shadow takes only what is left of it: no place is darker than with no sun.
        const high: ShaderPart = { name: 'fence', kind: 'thing', bound: [[-5, -7, -3], [5, 7, 5]], glsl: 'float map(vec3 p) { return sdBox(p - vec3(-4.0, 0.0, 1.0), vec3(0.1, 6.0, 4.0)); }\nSurface skin(vec3 p, float id, inout vec3 n) { return surface(vec3(0.5), 1.0); }' }, tree = (shade: number, name: string, y = 0) => cards({ sheets: { oak: sheet() }, vary: 0, high: 4, season: 0.5, shade, name, at: [[-2, y, -3]] }), shot = (...parts: (() => ShaderPart)[]) => stillOf(() => [room(), ...parts.map((make) => make())], { ...top, samples: { film: 8, least: 8 } })
        const [unlit, both_, one_, two_, lit_] = [await stillOf(() => [room({ day: '0.0' })], { ...top, samples: { film: 8, least: 8 } }), await shot(() => high, () => tree(1, 'cards')), await shot(() => tree(1, 'cards')), await shot(() => tree(1, 'cards'), () => tree(1, 'more', 0.02)), await shot(() => tree(0, 'cards'))]
        const inShadow = one_.pixels.flatMap((p, i) => (i % 160 >= 80 && i % 160 < 100 && lit_.pixels[i]![0]! - p[0]! > 30 ? [i] : []))
        expect(inShadow.length).toBeGreaterThan(20)
        for (const i of inShadow) { for (const still_ of [both_, two_]) expect(still_.pixels[i]![0]!, String(i)).toBeGreaterThan(unlit.pixels[i]![0]! - 6); expect(two_.pixels[i]![0]!, String(i)).toBeLessThan(one_.pixels[i]![0]! + 8) }
        // A lamp lights it, and the floor near it. In the haze it goes over into its color.
        const lit = await still([[0, 0, -3]], { lamps: [{ at: [1.5, -1, -1], color: [6, 0, 0], reach: 4 }] }), plain = await still([[0, 0, -3]])
        expect(lit.at(79, 60)[0]!).toBeGreaterThan(plain.at(79, 60)[0]! + 25)
        expect(lit.at(95, 76)[0]!).toBeGreaterThan(plain.at(95, 76)[0]! + 20)
        const fog = await still([[0, 0, -3]], {}, {}, room({ haze: 'vec4 air(Ray r, float t) { return vec4(0.0, 0.0, 0.9, 0.1); }' }))
        expect(fog.at(79, 60)[2]!).toBeGreaterThan(200)
        expect(fog.at(79, 60)[1]!).toBeLessThan(120)
    }, 240_000)

    it('has sheets of trees with all seven layers, and nothing at the edges of a cell', async () => {
        const at = join(folder, 'trees')
        await renderPlates(at, cards.trees({ kinds: ['apple', 'fir'] }).plates, { width: 896 })
        for (const kind of ['apple', 'fir']) {
            const { data, width, height, channels } = decode(await readFile(join(at, `trees-${kind}.png`)))
            expect([width, height]).toEqual([896, 480])
            const cover = (layer: number, tree: number, edge: boolean) => { let n = 0; for (let y = 0; y < 160; y++) for (let x = 0; x < 128; x++) if (data[((tree * 160 + y) * width + layer * 128 + x) * channels + 3]! > 20 && (!edge || x < 1 || x > 126)) n++; return n }
            for (let tree = 0; tree < 3; tree++) for (let layer = 0; layer < 7; layer++) {
                expect(cover(layer, tree, true), `${kind} ${layer}`).toBe(0)
                if (kind === 'apple' || [0, 1, 3, 4].includes(layer)) expect(cover(layer, tree, false), `${kind} ${layer} ${tree}`).toBeGreaterThan(kind === 'fir' && layer === 4 ? 4 : layer === 6 ? 25 : 80)
            }
            // The color of a texel that is half there is as bright as that of one that is all there.
            const means = [[30, 140], [240, 256]].map(([low, high]) => { let sum = 0, n = 0; for (let i = 0; i < width * height; i++) { const a = data[i * channels + 3]!, layer = Math.floor((i % width) / 128); if (a >= low! && a < high! && (kind === 'fir' ? layer === 3 : layer > 1 && layer < 5)) { sum += data[i * channels + 2]!; n++ } } return sum / Math.max(1, n) })
            expect(means[0]! / means[1]!, kind).toBeGreaterThan(0.85)
        }
    }, 120_000)

    it('has signs: many things in order, with a front, a mark, a light, a shadow, and the blur of the shutter', async () => {
        const room = (light = '0.3', day = '0.7'): ShaderPart => ({ name: 'room', kind: 'world', reach: 0.5, glsl: `vec3 env(vec3 p, vec3 d, float rough) { return vec3(0.0); }\nvec3 toSun(vec3 p) { return normalize(vec3(-1.0, -0.4, 1.0)); }\nvec3 sun(vec3 p) { return vec3(${day}); }\nvec3 fill(vec3 p, vec3 n) { return vec3(${light}); }\nfloat meet(Ray r) { return r.direction.z < -1e-5 ? (-3.0 - r.origin.z) / r.direction.z : -1.0; }\nSurface skin(vec3 p, float t, inout vec3 n) { return surface(vec3(0.8), 1.0); }` })
        const view = { samples: { film: 16, least: 16 } } as const, of = (at: SignsOptions['at'], more: Partial<SignsOptions> = {}, picture: Partial<ShaderOptions> = {}, world = room(), time = 1) => stillOf(() => [world, signs({ material: 'plain', color: '#c02020', at, ...more })], { ...view, ...picture }, time), bare = await stillOf(() => [room()], view), off = (p: readonly number[], q: readonly number[]) => Math.max(...p.map((v, k) => Math.abs(v - q[k]!)))
        const on = (s: { pixels: number[][] }, than = bare) => s.pixels.flatMap((p, i) => (off(p, than.pixels[i]!) > 14 ? [i] : [])), wide = (s: { pixels: number[][] }) => { const xs = on(s).filter((i) => Math.floor(i / 160) === 45).map((i) => i % 160); return xs.length ? Math.max(...xs) - Math.min(...xs) + 1 : 0 }
        // 10 pixels are 1 unit at the middle of the stage.
        expect(Math.abs(wide(await of({ at: [0, 0, 0], size: [6, 0.2, 2] })) - 60)).toBeLessThan(4)
        expect(Math.abs(wide(await of({ at: [0, 0, 0], size: [6, 0.2, 2], turn: Math.PI / 3 })) - 31)).toBeLessThan(6)
        expect(Math.abs(wide(await of({ at: [0, 0, 0], size: [4, 4, 4], form: 'ball' })) - 41)).toBeLessThan(4)
        expect(Math.abs(wide(await of({ at: [0, 0, 0], size: [2, 2, 6], form: 'post' })) - 20)).toBeLessThan(4)
        // A sheet with no thickness, and one that is bent, which is as wide, and is nearer to the eye at no place.
        const sheet = await of({ at: [0, 0, 0], size: [6, 0, 2], form: 'sheet' }), bent = await of({ at: [0, 0, 0], size: [6, 0, 2], form: 'sheet', bend: 1 })
        expect(Math.abs(wide(sheet) - 60)).toBeLessThan(4)
        expect(wide(bent)).toBeLessThan(wide(sheet))
        expect(off(bent.at(55, 45), bent.at(105, 45))).toBeGreaterThan(20)
        expect(off(sheet.at(55, 45), sheet.at(105, 45))).toBeLessThan(6)
        // The front has the word and the back does not.
        const dark = (s: { pixels: number[][] }) => s.pixels.filter((p, i) => i % 160 > 52 && i % 160 < 108 && i > 160 * 37 && i < 160 * 53 && Math.max(...p) < 70).length, tag = (more: object) => of({ at: [0, 0, 0], size: [6, 0.2, 2], word: 'HHH', ...more }, { words: ['HHH'], color: '#f0f0f0' })
        expect(dark(await tag({}))).toBeGreaterThan(60)
        expect(dark(await tag({ turn: Math.PI }))).toBeLessThan(4)
        // A mark is drawn from 0 to 1.
        const green = (s: { pixels: number[][] }) => s.pixels.filter(([r, g, b]) => g! > 1.5 * r! && g! > 1.4 * b! && g! > 40).length, marked = async (v: number) => green(await of({ at: [0, 0, 0], size: [6, 0.2, 3], mark: 'check', marked: v }, { color: '#f0f0f0' }))
        const [m0, m1, m2] = [await marked(0), await marked(0.4), await marked(1)]
        expect(m0).toBe(0)
        expect(m1).toBeGreaterThan(3)
        expect(m2).toBeGreaterThan(m1 + 5)
        // It gives light, and half of one is half there.
        expect((await of({ at: [0, 0, 0], size: [6, 0.2, 2], lit: 3 })).at(80, 45)[0]!).toBeGreaterThan((await of({ at: [0, 0, 0], size: [6, 0.2, 2] })).at(80, 45)[0]! + 40)
        const [full, half] = [await of({ at: [0, 0, 0], size: [6, 0.2, 6] }), await of({ at: [0, 0, 0], size: [6, 0.2, 6], show: 0.5 })], middle = (s: { pixels: number[][] }) => { let sum = 0; for (let y = 25; y < 65; y++) for (let x = 60; x < 100; x++) sum += s.pixels[y * 160 + x]![2]!; return sum / 1600 }
        expect(Math.abs(middle(half) - (middle(full) + middle(bare)) / 2)).toBeLessThan(22)
        expect(Math.abs(middle(full) - middle(bare))).toBeGreaterThan(60)
        // The near one is in front. Very many of them are as the same ones in four parts, with their shadows.
        const pair = (a: Sign, b: Sign) => of([a, b]), near_ = { at: [0, -1, 0], size: [3, 0.1, 3], color: '#2020c0' } as const, far_ = { at: [0, 1, 0], size: [6, 0.1, 6] } as const
        for (const s of [await pair(near_, far_), await pair(far_, near_)]) { expect(s.at(80, 45)[2]!).toBeGreaterThan(s.at(80, 45)[0]! + 40); expect(s.at(102, 45)[0]!).toBeGreaterThan(s.at(102, 45)[2]! + 40) }
        const rnd = (n: number) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x) }, many: Sign[] = Array.from({ length: 80 }, (_, i) => ({ at: [14 * rnd(i) - 7, 6 * rnd(i + 99) - 2, 7 * rnd(i + 199) - 3], size: [0.5 + rnd(i + 5), 0.1, 0.4 + rnd(i + 6)], turn: 6 * rnd(i + 7), roll: 6 * rnd(i + 8), color: i % 2 ? '#30a050' : '#c02020', form: (['box', 'sheet', 'ball', 'post'] as const)[i % 4], ...(i % 4 === 2 ? { size: [0.6, 0.6, 0.6] as const } : i % 4 === 3 ? { size: [0.2, 0.2, 1] as const } : {}) }))
        const one = await of(many), four = await stillOf(() => [room(), ...[0, 1, 2, 3].map((k) => signs({ material: 'plain', name: `part${k}`, at: many.filter((_, i) => i % 4 === k) }))], view)
        expect(on(one).length).toBeGreaterThan(2500)
        expect(one.pixels.filter((p, i) => off(p, four.pixels[i]!) > 30).length).toBeLessThan(0.02 * on(one).length)
        // Its shadow is on the floor away from the sun, with a soft edge, and it is dark where it stands.
        const top = { camera: { eye: [0, -0.5, 14] as const, target: [0, 0, -3] as const, lens: 100 } }, floor = await stillOf(() => [room()], { ...view, ...top }), hung = await of({ at: [-3, 0, 0], size: [2, 2, 0.1] }, {}, top), stood = await of({ at: [0, 0, -2.5], size: [1, 1, 1] }, {}, { ...top }, room('0.3', '0.0')), flat = await stillOf(() => [room('0.3', '0.0')], { ...view, ...top }), fall = hung.pixels.map((p, i) => floor.pixels[i]![0]! - p[0]!)
        expect(fall.filter((v, i) => v > 30 && i % 160 > 76 && i % 160 < 100).length).toBeGreaterThan(40)
        expect(fall.filter((v, i) => v > 6 && v < 28 && i % 160 > 70 && i % 160 < 106).length).toBeGreaterThan(8)
        const faded = await of({ at: [0, 0, -2.5], size: [1, 1, 1], show: 0.001 }, {}, top, room('0.3', '0.0'))
        expect(Math.abs(flat.at(84, 45)[0]! - faded.at(84, 45)[0]!)).toBeLessThan(3)
        expect(flat.at(84, 45)[0]! - stood.at(84, 45)[0]!).toBeGreaterThan(5)
        expect(Math.abs(flat.at(120, 45)[0]! - stood.at(120, 45)[0]!)).toBeLessThan(3)
        // What moves has the blur of the shutter, also where it only turns, and what does not move has none.
        const moving = (at: (t: number) => Sign, shutter: number) => of(at, {}, { shutter, samples: { film: 32, least: 32 } }), soft = (s: { pixels: number[][] }) => s.pixels.filter((p, i) => { const d = off(p, bare.pixels[i]!); return d > 12 && d < 90 }).length, fly = (t: number): Sign => ({ at: [30 * (t - 1), 0, 0], size: [2, 0.2, 2] }), spin = (t: number): Sign => ({ at: [0, 0, 0], size: [8, 0.2, 1], roll: 12 * (t - 1) }), still_ = (): Sign => ({ at: [0, 0, 0], size: [2, 0.2, 2] })
        expect(soft(await moving(fly, 1 / 30))).toBeGreaterThan(soft(await moving(fly, 0)) + 100)
        expect(soft(await moving(spin, 1 / 30))).toBeGreaterThan(soft(await moving(spin, 0)) + 60)
        expect(soft(await moving(still_, 1 / 30))).toBeLessThan(soft(await moving(still_, 0)) + 12)
    }, 300_000)

    it('has words on signs that are read in the sun, in the shade and in the light of a lamp', async () => {
        const seen = (p: number[]) => { const [r, g, b] = p.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! }
        const of = async (more: Partial<SignsOptions>, [day, fill, lamp]: readonly [string, string, number], word = 'HH') => {
            const world: ShaderPart = { name: 'room', kind: 'world', reach: 0.001, glsl: `vec3 env(vec3 p, vec3 d, float rough) { return vec3(${fill}); }\nvec3 toSun(vec3 p) { return normalize(vec3(-0.5, -1.0, 0.7)); }\nvec3 sun(vec3 p) { return vec3(${day}); }\nvec3 fill(vec3 p, vec3 n) { return vec3(${fill}); }` }, lights: ShaderPart[] = lamp > 0 ? [{ name: 'lamp', kind: 'tool', glsl: '', lights: [{ at: [1, -5, 3], color: [lamp, 0.62 * lamp, 0.26 * lamp], reach: 12 }] }] : []
            return (await stillOf(() => [world, ...lights, signs({ words: ['HH'], at: { at: [0, 0, 0], size: [14, 0.3, 8], word, cap: 6 }, ...more })], { samples: { film: 16, least: 16 }, tone: 'film' })).pixels.map(seen)
        }
        // Where the ink is, and what is right beside it, from a picture of a lit sign with it and one with none.
        const plain = ['0.0', '1.0', 0] as const, [inked, blank] = [await of({ ink: '#000000', material: 'plain' }, plain), await of({ material: 'plain' }, plain, '')], gone = inked.map((v, i) => 1 - v / Math.max(blank[i]!, 1e-3)), ink: number[] = [], beside: number[] = []
        gone.forEach((_, i) => { const x = i % 160, y = Math.floor(i / 160); if (y < 12 || y > 77 || x < 20 || x > 139) return; if ([0, 1, -1, 160, -160].every((d) => gone[i + d]! > 0.8)) ink.push(i); else if ([0, 1, -1, 160, -160].every((d) => Math.abs(gone[i + d]!) < 0.04) && [4, -4, 640, -640].some((d) => gone[i + d]! > 0.8)) beside.push(i) })
        expect([ink.length, beside.length].map((n) => n > 80)).toEqual([true, true])
        const mean = (all: number[], list: number[]) => list.reduce((sum, i) => sum + all[i]!, 0) / list.length, ratio = (all: number[]) => { const [a, b] = [mean(all, ink) + 0.05, mean(all, beside) + 0.05]; return Math.max(a / b, b / a) }
        const scenes = [
            ['sun', ['2.4', '0.45', 0]],
            ['shade', ['0.0', '0.30', 0]],
            ['lamp', ['0.05', '0.05', 2.2]],
            ['near lamp', ['0.02', '0.03', 6]],
        ] as const
        for (const [where, light] of scenes) {
            for (const material of ['paper', 'enamel', 'wood', 'slate', 'metal', 'plain'] as const) {
                const measured = ratio(await of({ material }, light))
                const minimum = material === 'paper' && where === 'sun' ? 7 : 4.5
                expect.soft(measured, material + ' in ' + where).toBeGreaterThan(minimum)
            }
        }
    }, 300_000)

    it('has numbers in glass that are read on each color, lit and not, by day and by night', async () => {
        const seen = (p: number[]) => { const [r, g, b] = p.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! }
        const of = async (color: string, lit: number, light: string, more: object = {}) => {
            const world: ShaderPart = { name: 'room', kind: 'world', reach: 0.001, glsl: `vec3 env(vec3 p, vec3 d, float rough) { return vec3(${light}); }\nvec3 toSun(vec3 p) { return vec3(0.0, 0.0, 1.0); }\nvec3 sun(vec3 p) { return vec3(0.0); }\nvec3 fill(vec3 p, vec3 n) { return vec3(${light}); }` }
            return (await stillOf(() => [world, glass({ dust: 0, words: ['24'], at: { at: [0, 0, 0], size: [12, 1, 8], color, lit, word: '24', ...more } })], { samples: { film: 8, least: 8 }, tone: 'film' })).pixels.map(seen)
        }
        // Where the ink is, and what is right beside it, from a picture where nothing else is bright.
        const clear = await of('#104040', 0, '0.001'), white = (x: number, y: number) => (clear[y * 160 + x] ?? 0) > 0.05, around = (x: number, y: number, r: number) => [[r, 0], [-r, 0], [0, r], [0, -r]].some(([a, b]) => white(x + a!, y + b!)), places = clear.map((_, i) => [i % 160, Math.floor(i / 160)] as const)
        const ink = places.flatMap((_, i) => (clear[i]! > 0.6 ? [i] : [])), beside = places.flatMap(([x, y], i) => (around(x, y, 2) && !around(x, y, 1) && !white(x, y) ? [i] : [])), mean = (all: number[], at: number[]) => at.reduce((sum, i) => sum + all[i]!, 0) / at.length
        expect([ink.length, beside.length].map((n) => n > 80)).toEqual([true, true])
        for (const light of ['0.02', '1.2']) for (const lit of [0, 0.5, 1]) for (const color of ['#ffb347', '#36d6d0', '#7b8cff', '#ff6a4a', '#ffffff', '#2f8f8a']) {
            const all = await of(color, lit, light)
            expect((mean(all, ink) + 0.05) / (mean(all, beside) + 0.05), `${color}, lit ${lit}, in a light of ${light}`).toBeGreaterThan(4.5)
        }
        // A bare word has no glass around it.
        const bare = await of('#104040', 1, '0.3', { bare: true }), none = await of('#104040', 1, '0.3', { scale: 0 })
        expect(mean(bare, ink)).toBeGreaterThan(0.6)
        expect(Math.abs(bare[12 * 160 + 30]! - none[12 * 160 + 30]!)).toBeLessThan(0.01)
    }, 240_000)

    it('has the example of a far world in a preview, with its pictures', async () => {
        const said: string[] = [], preview = await startPreview({ file: 'catalog/examples/farWorld.ts', port: 0, log: (line) => said.push(line) }), browser = await chromium.launch({ headless: true, executablePath: process.env.VIZMATIC_BROWSER_EXECUTABLE_PATH, args: ['--enable-gpu', '--enable-unsafe-swiftshader'] })
        try {
            const page = await browser.newPage({ viewport: { width: 900, height: 640 } }), files: string[] = []
            page.on('response', (response) => { if (response.url().endsWith('.png')) files.push(`${response.status()} ${response.url().split('/').pop()}`) })
            await page.goto(preview.url)
            await expect.poll(() => said.join('\n'), { timeout: 60_000 }).toMatch(/Compiled in the browser|Film error/)
            expect(said.join('\n')).not.toContain('Film error')
            await expect.poll(() => [...files].sort(), { timeout: 60_000 }).toEqual(['200 hills-dawn.png', '200 sky-dawn.png', '200 wood-dawn.png'])
            // The sky of the dawn is pale, and what is before its picture is drawn is not.
            await expect.poll(async () => { const { data, width, height, channels } = decode(await page.locator('canvas').first().screenshot()); return data[(Math.round(height * 0.2) * width + Math.round(width * 0.5)) * channels + 2]! }, { timeout: 60_000 }).toBeGreaterThan(150)
        } finally { await browser.close(); await preview.close() }
    }, 180_000)

    it('has the hours of a film on a table: by day the print is dark on a pale ground, and at night it is light on a dark one', async () => {
        const compiled = await compileFilm(film({ fps: 30, bloom: 0 }, (s) => {
            tabletop(s, { view: 'solid', sway: 0, light: hours([[0, 'day'], [1, 'night', { seconds: 0.4 }]]), things: [{ kind: 'heading', id: 'h', text: 'IIIIII', size: 190, x: 0, y: 120 }] })
            s.wait(2)
        }))
        const of = async (time: number) => { const { outputPath } = await renderFilmFrame(compiled, time, join(folder, `table-${time}.png`), { width: 320, dither: false }), { data, channels } = decode(await readFile(outputPath)), row = Array.from({ length: 200 }, (_, i) => data[(126 * 320 + 60 + i) * channels + 1]!); return { low: Math.min(...row), high: Math.max(...row), ground: [...row].sort((a, b) => a - b)[100]! } }
        const noon = await of(0.4), night = await of(1.8)
        expect(noon.ground - noon.low).toBeGreaterThan(80)
        expect(noon.ground).toBeGreaterThan(130)
        expect(night.ground).toBeLessThan(noon.ground - 60)
        expect(night.high - night.ground).toBeGreaterThan(60)
    }, 120_000)

    it('draws the parts of the library in both worlds', async () => {
        const things = () => [block({ words: ['ONE', 'TWO'], edges: ['1', '2'], at: (_, row) => row.map((place) => ({ ...place, at: [place.at[0], place.at[1] - 0.5, 0.5] })) }), castBell({ words: ['AUBE'], height: 0.8, at: [-0.7, 0, 0.1] }), coatFigure({ at: [{ at: [0.6, 0, 0] }] })]
        for (const world of [() => studio({ size: 3 }), () => stillWater(), () => studio({ light: 'evening', size: 3 }), () => stillWater({ light: 'night' })]) {
            const camera = { eye: [0.2, -4.5, 1.5], target: [0, 0, 0.8], lens: 170 } as const, empty = await stillOf(() => [world()], { camera, tone: 'film' }), full = await stillOf(() => [world(), ...things()], { camera, tone: 'film' })
            // The coat is where it stands, and the world is at its side.
            expect(Math.abs(full.at(103, 40)[1]! - empty.at(103, 40)[1]!), `${world}`).toBeGreaterThan(2)
            near(full.at(5, 5), empty.at(5, 5), 2)
            expect(full.mean).not.toBeCloseTo(empty.mean, 2)
        }
    }, 240_000)
})
