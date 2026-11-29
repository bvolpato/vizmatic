/** Bodies that are distances and not triangles, in the same world as the meshes: round things that melt, rock, clay, foam. */
import { clock } from '../../track'
import { linear } from '../solid-color'
import { isPose, STILL, type Pose3D } from '../mesh'
import { checkKeys, materialOf, read, shown } from '../solid-light'
import { Part3D, type Material3D, type Moving } from '../solid-part'
import type { Vec3 } from '../index'

/** A number for the GLSL of a field: one, or two to four of them, or a color. It can be a function of the time. */
export type FieldValue = number | readonly number[] | string

export interface Field3DOptions {
    /**
     * The distance to the surface in GLSL, in units of the scene, for a place `vec3 p` of the body. An expression, such as
     * 'sdTorus(p, 1.0, 0.3)', or functions with one that is `float map(vec3 p)`. The library of `shader` is there.
     */
    distance: string
    material: Material3D
    /** What the body is in: how far it goes from its middle, or two corners of a box. A tight one is faster. */
    bound: number | readonly [Vec3, Vec3]
    /** The color at a place in GLSL, which the color of the material is multiplied by. An expression, such as 'vec3(0.6 + 0.4 * noise(p * 6.0))', or functions with one that is `vec3 paint(vec3 p)`. */
    paint?: string
    /** Numbers of the GLSL by name. They can be functions of the time. */
    uniforms?: Readonly<Record<string, Moving<FieldValue>>>
    /** The most steps of a ray. Defaults to 96. */
    steps?: number
    /** The part of the distance that a ray goes in a step. Less than 1 is for a distance that is too long, as after a twist. Defaults to 1. */
    step?: number
}

/** A field of a frame: plain data. */
export interface FieldBody {
    key: string
    glsl: string; paint: string
    low: Vec3; high: Vec3
    places: Float32Array
    material: number[]
    casts: boolean
    steps: number; step: number
    /** The names and the sizes of the numbers, and the numbers of each moment, one moment after the other. */
    names: { name: string; size: number }[]
    values: Float32Array
    /** The time of each moment, for GLSL that reads it. With one, it is the time of all of them. */
    times: readonly number[]
}

const NAME = /^[A-Za-z]\w*$/
const KEYS = ['distance', 'material', 'bound', 'paint', 'uniforms', 'steps', 'step'] as const

/** A body of a scene of solids that is a distance. */
export class Field3D extends Part3D {
    readonly low: Vec3
    readonly high: Vec3
    /** Its GLSL reads the time. */
    readonly timed: boolean
    constructor(readonly field: Field3DOptions, pose: Moving<Pose3D> = STILL) {
        super(null, field.material, pose)
        const { bound } = field
        this.timed = /\b(time|iTime)\b/.test(`${field.distance} ${field.paint ?? ''}`)
        this.low = typeof bound === 'number' ? [-bound, -bound, -bound] : ([0, 1, 2].map((k) => Math.min(bound[0][k]!, bound[1][k]!)) as unknown as Vec3)
        this.high = typeof bound === 'number' ? [bound, bound, bound] : ([0, 1, 2].map((k) => Math.max(bound[0][k]!, bound[1][k]!)) as unknown as Vec3)
    }
    override clone(): Field3D {
        return this.copyTo(new Field3D(this.field, this.pose))
    }
}

/** A body from a distance in GLSL. The GPU draws it with the depth, the lamps and the shadows of the meshes. */
export function field3d(options: Field3DOptions, pose: Moving<Pose3D> = STILL): Field3D {
    if (!options || typeof options !== 'object') throw new Error(`field3d: the options are ${shown(options)}. Give { distance: 'sdSphere(p, 1.0)', material: { color: '#c79a5e' }, bound: 1 }`)
    checkKeys('field3d', options, KEYS)
    const { distance, material, bound, paint, uniforms = {}, steps = 96, step = 1 } = options, isVec = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
    if (typeof distance !== 'string' || !distance.trim()) throw new Error(`field3d: distance is ${shown(distance)}. Give GLSL for the distance from p to the surface, such as 'sdRoundBox(p, vec3(1.0), 0.1)'`)
    if (paint !== undefined && typeof paint !== 'string') throw new Error(`field3d: paint is ${shown(paint)}. Give GLSL for a color at p, such as 'vec3(0.6 + 0.4 * noise(p * 6.0))'`)
    if (!material || typeof material !== 'object' || material.color === undefined) throw new Error(`field3d: the material is ${shown(material)}. Give one with a color, such as { color: '#c79a5e', rough: 0.5 }`)
    for (const name of ['texture', 'clear', 'glass', 'catcher', 'mirror'] as const) if (material[name]) throw new Error(`field3d: the material has ${name}, and a field has none. ${name === 'texture' ? 'Give paint: GLSL for the color at p' : 'Use a mesh for it'}`)
    if (!(typeof bound === 'number' && bound > 0 && Number.isFinite(bound)) && !(Array.isArray(bound) && bound.length === 2 && bound.every(isVec))) throw new Error(`field3d: bound is ${shown(bound)}. Give how far the body goes from its middle, such as 1.5, or two corners of a box that it is in, such as [[-1, -1, 0], [1, 1, 2]]`)
    for (const name of Object.keys(uniforms)) if (!NAME.test(name) || ['p', 'map', 'paint'].includes(name)) throw new Error(`field3d: a uniform is called ${JSON.stringify(name)}. Give it a name of letters and digits that is not p, map or paint`)
    if (!(Number.isInteger(steps) && steps >= 8 && steps <= 512)) throw new Error(`field3d: steps is ${shown(steps)}. Give a whole number from 8 to 512`)
    if (!(Number.isFinite(step) && step > 0 && step <= 1)) throw new Error(`field3d: step is ${shown(step)}. Give a number over 0 and not over 1`)
    if (typeof pose !== 'function' && !isPose(pose)) throw new Error(`field3d: the place is ${shown(pose)}. Give pose3d({ at: [x, y, z] }), or a function of the time that gives one`)
    return new Field3D(options, pose)
}

function numbersOf(name: string, value: FieldValue): number[] {
    if (typeof value === 'number' && Number.isFinite(value)) return [value]
    if (Array.isArray(value) && value.length >= 2 && value.length <= 4 && value.every(Number.isFinite)) return [...value]
    if (typeof value === 'string') {
        try { return linear(value) } catch { /* It is not a color. */ }
    }
    throw new Error(`field3d: the uniform ${name} is ${shown(value)}. Give a number, two to four numbers, or a color`)
}

/** A field at a time. `times` are those of the moments of the shutter. */
export function fieldOf(field: Field3D, key: string, places: Float32Array, time: number, times: readonly number[]): FieldBody {
    const { material, distance, paint = '', uniforms = {}, steps = 96, step = 1 } = field.field, s = materialOf(material, time, true), names: FieldBody['names'] = [], rows: number[][] = [], { now } = clock
    try {
        times.forEach((at, row) => {
            clock.now = at
            rows.push(Object.entries(uniforms).flatMap(([name, value]) => {
                const list = numbersOf(name, read(value, at))
                if (row === 0) names.push({ name, size: list.length })
                return list
            }))
        })
    } finally { clock.now = now }
    return {
        key, glsl: distance, paint, low: field.low, high: field.high, places, casts: material.shadow !== false, steps, step, names, values: Float32Array.from(rows.flat()), times: field.timed ? [...times] : [0],
        material: [s.r, s.g, s.b, s.glow, s.rough, s.metal, s.through, 0, 1, -1, 0, 0, s.shine, s.cut, s.wide, 0],
    }
}
