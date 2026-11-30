/**
 * Calls as the films write them, with no cast. The type check of the repository compiles this file, so a type that gets
 * narrower than what films give stops it. Each helper takes loose options of a film and gives them on.
 */
import { describe, expect, it } from 'vitest'
import {
    cameraPath, compileFilm, figure3d, film, instances3d, letters, mesh3d, narrated, numbers, part3d, picture, pose3d, prop3d, rect, rig3d, shader, solid3d,
    type CameraPose, type Figure3DOptions, type ImageOp, type Light3D, type Moving, type SceneFunction, type ShaderCamera, type ShaderOptions, type Solid3DOptions, type Vec3,
} from '../src/stage'

type N = number | ((t: number) => number)
const LIGHT = 'vec3 light(Ray ray) { return vec3(warm * rise); }'
const mix = (a: number, b: number, u: number) => a + (b - a) * u
/** A helper that gives a list, and not a point. */
const lit = (t: number) => [t, 0.4, 1 - t]

/** A thing of a film: the defaults of a picture, what the shot changes, and loose maps that another file gives. */
interface Thing {
    camera: ShaderOptions['camera']
    rise?: N
    rain?: Vec3 | ((t: number) => Vec3)
    set?: Record<string, unknown>
    word?: string
    kind?: 'cut' | 'page'
    textures?: Record<string, unknown>
    points?: ShaderOptions['points']
    parts?: readonly { uniforms?: ShaderOptions['uniforms']; textures?: ShaderOptions['textures'] }[]
}
function thing(o: Thing) {
    const base = { swing: 0, ring: (t: number) => t, ...o.set }
    return shader({
        camera: o.camera, points: o.points,
        uniforms: {
            ...base, warm: o.rain ?? [0.62, 0.70, 0.72], rise: o.rise ?? 1, behind: [0.55, 0.17], sun: lit, FIRE: [1, 0.36, 0.09] as const, hot: (t) => (t < 1 ? 0 : 1 - t), on: (t) => t > 1,
            list: (t) => Float32Array.of(t, 1), spots: (t) => [[t, 0], [1, 1]], ...Object.assign({}, ...(o.parts ?? []).map((part) => part.uniforms ?? {})),
        },
        textures: { ...(o.kind === 'page' ? { page: picture(rect(20, 10, { fill: '#fff', stroke: null }), { width: 2 }) } : { cut: letters(o.word ?? 'I', { font: 'serif', size: 0.4 }) }), rows: numbers(new Float32Array(8), { size: [4, 2] }), ...o.textures },
        glsl: LIGHT,
    })
}

const wide = { eye: [0, -8, 2], target: [0, 0, 1], lens: 1500, aperture: 0.02 } as const
const near: CameraPose = { ...wide, eye: [0.5, -3, 1.2], focus: [0, 0.1, 1] }
/** Each way in which a film gives a camera. */
const cameras: NonNullable<ShaderOptions['camera']>[] = [
    wide, near, cameraPath([[0, wide], [2, near]]), (t) => ({ ...near, eye: [mix(0, 1, t), -3, 1.2], focus: t < 1 ? 2 : [0, 0, 1], roll: 0.01 * Math.sin(t) }),
    (t) => (t < 1 ? wide : { ...near, focus: undefined }), { eye: (t) => [t, -5, 1], target: wide.target, lens: (t) => 1500 + t },
]

function body(o: { more?: Partial<Figure3DOptions>; lamps?: readonly Light3D[]; focus?: Vec3 | ((t: number) => Vec3); camera?: Moving<ShaderCamera> }) {
    const light: Pick<Solid3DOptions, 'sun' | 'sky' | 'fog'> = { sun: (t) => ({ from: [-0.5, 0.3, 0.8], color: '#fff3e2', strength: 1 + t }), sky: { top: '#3c332b', strength: 0.3 }, fog: (t) => ({ color: '#c9cccb', from: 22, to: 200 + t }) }
    const scene = o.camera ? solid3d({ camera: o.camera, ...light }) : solid3d({ eye: (t) => [t, -6, 2], target: [0, 0, 1], lens: 1700, ...light, ...(o.lamps ? { lights: o.lamps } : {}), ...(o.focus ? { aperture: 0.02, focus: o.focus } : {}) })
    const grip = (t: number) => ({ at: [0.4 - t, 0, 1] as Vec3, shape: 'grip' as const })
    return scene.add(
        figure3d({ wear: 'coat', hair: 'short', hands: { left: { at: [-0.4, 0, 0.8], shape: 'rest' }, right: (t) => (t < 1 ? grip(t) : null) }, look: (t) => [t, 2, 1.5], ...o.more }),
        rig3d([part3d(mesh3d.ball(1, { sides: 10 }), { color: (t) => (t > 1 ? '#fff' : '#333'), rough: 0.5, shadow: false })], (t) => pose3d({ at: [t, 0, 0] })),
        instances3d(mesh3d.box(0.1, 0.1, 0.1), { color: '#cfdad8', rough: 0.04, glass: true, shadow: false }, 4, (i, t) => (i > 2 && t > 1 ? null : { at: [i, 0, 0], scale: [1, 1, Math.max(0.01, t)] })),
        prop3d.phone({ place: pose3d({ at: [0, -0.07, 0], turn: [-Math.PI / 2, 0, 0] }) }),
    )
}

describe('the types of a film', () => {
    it('take what films give, and all of it draws', async () => {
        const compiled = await compileFilm(film({ width: 200, height: 100, fps: 10 }, (s) => {
            for (const camera of cameras) s.add(thing({ camera, set: { swing: (t: number) => t, warp: 2 }, word: 'A', parts: [{ uniforms: { red: 0.5 } }] }))
            s.add(thing({ camera: wide, kind: 'page', rise: (t) => t, rain: [1, 1, 1], textures: { map: numbers([1, 2, 3]) }, points: { drops: { at: (t) => [[t, 0, 1]], color: '#fff', strength: (t) => t, size: 0.01 } } }))
            s.add(body({ lamps: [{ at: [0, 0, 3], reach: 5 }], focus: () => [0, 0, 1] }), body({ camera: cameras[2], more: { hat: 'hard hat' } }))
            s.wait(2)
        }))
        const pictures = compiled.frame(1.5).ops.map((op) => (op as ImageOp).image.gpu!)
        expect(pictures.filter(({ painter }) => painter === 'shader')).toHaveLength(cameras.length + 1)
        expect(pictures.filter(({ painter }) => painter === 'solids')).toHaveLength(2)
    })

    it('take the content of a timing.json and a map of scenes', () => {
        const json = { intro: 0, lead: 1, gap: 0.5, tail: 1, voice: 'one', scenes: [{ id: 'hook', title: 'Hook', beats: [{ say: 'Hello', duration: 1, hold: 0, take: 'a', words: [{ text: 'Hello', start: 0, end: 0.5 }] }] }] }
        const scenes: Record<string, SceneFunction> = { hook: (_s, c) => { c.shots([[0, () => rect(10, 10)], [c.start + 0.3, () => [rect(10, 10), rect(5, 5)]]]) } }
        expect(narrated({ timing: json, scenes, shader: { shutter: 1 / 60, samples: { film: 16, draft: 4 } } }).kind).toBe('vizmatic.film')
    })
})
