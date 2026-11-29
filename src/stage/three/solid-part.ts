/** The parts of a scene of solids: meshes with a material and a place. */
import type { ColorInput } from '../color'
import { isPose, lathe, pose3d, STILL, type Mesh3D, type Pose3D, type Pose3DOptions } from './mesh'
import { shown } from './solid-light'
import type { Vec3 } from './index'

/** A value, or a function of the time of the film that gives one. */
export type Moving<T> = T | ((time: number) => T)

/** The color and the numbers of a material can be functions of the time of the film. */
export interface Material3D {
    color: Moving<ColorInput>
    /** How rough it is, from 0, a mirror, to 1, chalk. Defaults to 0.7. */
    rough?: Moving<number>
    /** How much it is a metal, from 0 to 1. */
    metal?: Moving<number>
    /** How much light goes through it, such as a cloth with the sun behind it. From 0 to 1. */
    through?: Moving<number>
    /** How much of its color it gives without any light. A part that glows throws no shadow of a lamp. */
    glow?: Moving<number>
    /** Multiply the color at a place of the surface, such as a weave, ribs or grain. Give a number, or three for red, green and blue. */
    texture?: (u: number, v: number, time: number) => number | readonly [number, number, number]
    /** A clear material: a propeller in motion, glass, smoke. From 0 to 1 at a place of the surface. It throws no shadow. */
    clear?: (u: number, v: number, time: number) => number
    /** It is glass: what is behind it shows, and it mirrors lights and the sky as bright as a thing that is not clear. `clear` says how much of its color is in it, and is 0.02 without it. It throws no shadow. */
    glass?: boolean
    /** It shows only the shadow that falls on it, in its color: the ground of a picture. How dark the shadow is, from 0 to 1, or true for 0.6. With 0 it shows nothing. */
    catcher?: boolean | number
    /** How much of the scene it shows as a mirror when the eye looks straight at it, from 0 to 1. At a flat angle it shows more. `rough` makes the mirror soft. The mesh must be flat, and the mirrors of a scene are in one plane. */
    mirror?: Moving<number>
    /** Set to false for a part that throws no shadow. */
    shadow?: boolean
}

/** A mesh with its material, or parts that move together. */
export class Part3D {
    readonly parts: Part3D[] = []
    /** The rig that it was put in last, or null in the scene itself. A rig that mirrors it or lays it flat is a picture of it, and does not count. */
    rig: Part3D | null = null
    /** How long the shutter is open for this part and the parts in it, in seconds. Undefined takes that of what it is in. */
    shutter: number | undefined
    constructor(readonly mesh: Mesh3D | null, readonly material: Material3D | null, public pose: Moving<Pose3D> = STILL, public visible: Moving<boolean> = true) {
        if (typeof pose !== 'function' && !isPose(pose)) throw new Error(`part3d: the place is ${shown(pose)}. Give pose3d({ at: [x, y, z], turn: [a, b, c] }), or a function of the time that gives one`)
    }
    add(...parts: Part3D[]): this {
        for (const part of parts) {
            this.parts.push(isPart('rig3d', part))
            if (typeof this.pose === 'function' || isUpright(this.pose)) part.rig = this
        }
        return this
    }
    protected copyTo<T extends Part3D>(copy: T): T {
        copy.shutter = this.shutter
        copy.add(...this.parts.map((part) => part.clone()))
        return copy
    }
    /** A copy with parts of its own. Meshes and materials are shared. */
    clone(): Part3D {
        return this.copyTo(new Part3D(this.mesh, this.material, this.pose, this.visible))
    }
}

/** Does a place keep the shape of what is in it, and not mirror it or lay it flat? */
export function isUpright(m: Pose3D): boolean {
    const size = Math.max(Math.hypot(m[0], m[4], m[8]), Math.hypot(m[1], m[5], m[9]), Math.hypot(m[2], m[6], m[10]))
    return m[0] * (m[5] * m[10] - m[6] * m[9]) - m[1] * (m[4] * m[10] - m[6] * m[8]) + m[2] * (m[4] * m[9] - m[5] * m[8]) > 0.02 * size ** 3
}

export function isPart(what: string, value: unknown): Part3D {
    if (value instanceof Part3D) return value
    throw new Error(`${what}: a part is ${Array.isArray(value) ? 'a list' : value && typeof value === 'object' && 'p' in value ? 'a mesh with no material' : shown(value)}. Give part3d(mesh, material, pose), or rig3d([...], pose) for parts that move together`)
}

/** A mesh with a material and a place. The place is a `pose3d`, or a function of the time of the film that gives one. */
export function part3d(mesh: Mesh3D, material: Material3D, pose: Moving<Pose3D> = STILL): Part3D {
    if (!mesh || !(mesh.p instanceof Float32Array) || !(mesh.i instanceof Uint32Array)) throw new Error(`part3d: the mesh is ${shown(mesh)}. Give a mesh, such as mesh3d.box(1, 1, 1) or mesh3d.tube(points, 0.1)`)
    if (!material || typeof material !== 'object' || material.color === undefined) throw new Error(`part3d: the material is ${shown(material)}. Give one with a color, such as { color: '#c79a5e', rough: 0.5 }`)
    for (const name of ['texture', 'clear'] as const) if (material[name] !== undefined && typeof material[name] !== 'function') throw new Error(`part3d: ${name} is ${shown(material[name])}. Give a function of the place on the surface, such as (u, v) => ${name === 'clear' ? '0.4' : '0.9 + 0.1 * Math.sin(v * 40)'}`)
    return new Part3D(mesh, material, pose)
}

/** One of many: its place, and a color and a glow of its own. Without them, it has those of the material. */
export interface Instance3D extends Pose3DOptions {
    /** Its place, for one that has a pose already. `at`, `turn` and `scale` are then done first. */
    pose?: Pose3D
    color?: ColorInput
    glow?: number
}

/** Many things of one mesh. `place` says where each of them is at a time, or null for one that is not there. */
export class Instances3D extends Part3D {
    constructor(mesh: Mesh3D, material: Material3D, readonly count: number, readonly place: (i: number, time: number) => Instance3D | Pose3D | null, pose: Moving<Pose3D> = STILL, visible: Moving<boolean> = true) {
        super(mesh, material, pose, visible)
    }
    override clone(): Instances3D {
        return this.copyTo(new Instances3D(this.mesh!, this.material!, this.count, this.place, this.pose, this.visible))
    }
}

/**
 * Many things of one mesh, such as the cells of a chip or the points of a cloud, each with a place, a color and a glow.
 * They are drawn much faster than as many parts: what is behind the camera, off the picture or behind a nearer thing is
 * left out, and a small ball or box has a simpler mesh. `mesh3d.box` with no bevel is the fastest one.
 */
export function instances3d(mesh: Mesh3D, material: Material3D, count: number, place: (i: number, time: number) => Instance3D | Pose3D | null, pose: Moving<Pose3D> = STILL): Instances3D {
    part3d(mesh, material, pose)
    if (!Number.isInteger(count) || count < 0) throw new Error(`instances3d: the count is ${shown(count)}. Give how many things there are, such as 4000`)
    if (typeof place !== 'function') throw new Error(`instances3d: the place is ${shown(place)}. Give a function of the index and the time, such as (i, t) => ({ at: [i % 64, Math.floor(i / 64), 0], color: '#4af' })`)
    return new Instances3D(mesh, material, count, place, pose)
}

/**
 * Parts that move together. The place can be a function of the time of the film. With a `shutter`, in seconds, they blur
 * as they move and turn: 1 / 50 is a normal camera.
 */
export function rig3d(parts: readonly Part3D[], pose: Moving<Pose3D> = STILL, options: { shutter?: number } = {}): Part3D {
    if (!Array.isArray(parts)) throw new Error(`rig3d: the parts are ${shown(parts)}. Give a list of them: rig3d([wheel, axle], pose3d({ at: [0, 0, 1] }))`)
    const rig = new Part3D(null, null, pose).add(...parts)
    if (options.shutter !== undefined) rig.shutter = checkShutter('rig3d', options.shutter)
    return rig
}

export interface Floor3DOptions {
    /** How far it goes from its middle, in units of the scene. Its outer part fades out. Defaults to 12. */
    radius?: number
    /** Its middle. Defaults to [0, 0, 0]. */
    at?: Vec3
    /** Defaults to a near black. */
    color?: Moving<ColorInput>
    /** How soft its mirror is, from 0 to 1. Defaults to 0.3. */
    rough?: Moving<number>
    /** How much of the scene it shows. Defaults to 0.3. */
    mirror?: Moving<number>
    /** The part of the radius that fades out, from 0 to 1. Defaults to 0.75. */
    fade?: number
}

/** A dark floor that shows the scene as a soft mirror and fades out, for a picture of a product. It shows the shadows that fall on it, and throws none. */
export function floor3d({ radius = 12, at = [0, 0, 0], color = '#0c0d11', rough = 0.3, mirror = 0.3, fade = 0.75 }: Floor3DOptions = {}): Part3D {
    if (!(Number.isFinite(radius) && radius > 0)) throw new Error(`floor3d: the radius is ${shown(radius)}. Give how far the floor goes, in units of the scene, such as 12`)
    if (!(Number.isFinite(fade) && fade >= 0 && fade <= 1)) throw new Error(`floor3d: fade is ${shown(fade)}. Give the part of the radius that fades out, from 0 to 1`)
    const material: Material3D = { color, rough, mirror, shadow: false }
    fades.set(material, fade)
    return part3d(lathe([[radius, 0], [0, 0]], { sides: 128 }), material, pose3d({ at }))
}
/** The part of a floor, from its side on, that fades out. */
export const fades = new WeakMap<Material3D, number>()

/** The time that a shutter is open, checked. */
export function checkShutter(what: string, shutter: unknown): number {
    if (typeof shutter === 'number' && shutter >= 0 && shutter <= 0.1) return shutter
    throw new Error(`${what}: the shutter is ${shown(shutter)}. Give the seconds that it is open, such as 1 / 48, and not more than 0.1. The --shutter of the CLI is a share of a frame`)
}
