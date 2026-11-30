import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { decode } from 'fast-png'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { block, castBell, coatFigure, stillWater, studio, type ShaderPart } from '../src/parts'
import { compileFilm, film, shader, type ShaderOptions } from '../src/stage'
import { renderFilmFrame } from '../src/stage/export'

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
            s.add(shader({ camera: { eye: [0, -10, 0], target: [0, 0, 0], lens: 100 }, samples: 1, shutter: 0, tone: 'plain', glare: 0, ...more, parts: parts() }))
            s.wait(2)
        }))
        const { outputPath } = await renderFilmFrame(compiled, time, join(folder, `${Math.round(performance.now() * 1000)}.png`), { width: 160, dither: false })
        const { data, channels } = decode(await readFile(outputPath))
        return { at: (x: number, y: number) => [0, 1, 2].map((c) => data[(y * 160 + x) * channels + c]!), mean: Uint8Array.from(data).reduce((sum, v) => sum + v, 0) / data.length }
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
        const blue = dark({}, `${floor}\nvec3 ground(Ray r, float t, float open, out vec3 m, out float shine) { m = reflect(r.direction, UP); shine = 1.0; return vec3(0.0, 0.2, 0.0) + env(r.origin, m, 0.0); }`)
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

    it('draws the parts of the library in both worlds', async () => {
        const things = () => [block({ words: ['ONE', 'TWO'], edges: ['1', '2'], at: (_, row) => row.map((place) => ({ ...place, at: [place.at[0], place.at[1] - 0.5, 0.5] })) }), castBell({ words: ['ANNA'], height: 0.8, at: [-0.7, 0, 0.1] }), coatFigure({ at: [{ at: [0.6, 0, 0] }] })]
        for (const world of [() => studio({ size: 3 }), () => stillWater(), () => studio({ light: 'evening', size: 3 }), () => stillWater({ light: 'night' })]) {
            const camera = { eye: [0.2, -4.5, 1.5], target: [0, 0, 0.8], lens: 170 } as const, empty = await stillOf(() => [world()], { camera, tone: 'film' }), full = await stillOf(() => [world(), ...things()], { camera, tone: 'film' })
            // The coat is where it stands, and the world is at its side.
            expect(Math.abs(full.at(103, 40)[1]! - empty.at(103, 40)[1]!), `${world}`).toBeGreaterThan(2)
            near(full.at(5, 5), empty.at(5, 5), 2)
            expect(full.mean).not.toBeCloseTo(empty.mean, 2)
        }
    }, 240_000)
})
