/** Where things of a scene of solids are, when they are in rigs. */
import { mulPose, type Pose3D } from './mesh'
import { isUpright, type Part3D } from './solid'
import type { Vec3 } from './index'

/** A part that can say where it is with no work on its meshes. */
export interface Placed { placeIn(time: number): Pose3D }
const placed = (part: Part3D): part is Part3D & Placed => 'placeIn' in part

/** A place in a part, as a place in the scene: the rigs that the part is in count too, but for those that mirror or lay flat. */
export function inScene(part: Part3D, own: Pose3D, time: number): Pose3D {
    let m = own
    for (let rig = part.rig, k = 0; rig; rig = rig.rig, k++) {
        if (k > 1000) throw new Error('rig3d: a rig is in itself, so its parts have no place. Give each rig its own parts')
        const at = placed(rig) ? rig.placeIn(time) : typeof rig.pose === 'function' ? rig.pose(time) : rig.pose
        if (isUpright(at)) m = mulPose(at, m)
    }
    return m
}
/** Check a time that a place is asked for. */
export function atTime(what: string, name: string, time: unknown): number {
    if (typeof time !== 'number' || !Number.isFinite(time)) throw new Error(`${what}: the time of spot(${JSON.stringify(name)}) is ${time === undefined ? 'missing' : String(time)}. Give a time of the film, such as (t) => it.spot(${JSON.stringify(name)}, t)`)
    return time
}
export const isPose3D = (value: unknown): value is Pose3D => Array.isArray(value) && value.length === 12 && value.every((v) => Number.isFinite(v))
export const put = (m: Pose3D, p: Vec3): Vec3 => [m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3], m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7], m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11]]
