/** From the picture to the table and back. Units: 100 stage pixels. x to the right, y away from us, z up. */
import type { CameraView } from '../stage'

/** How steep the camera of the layout looks down, and how far it is from the table. */
const E = 0.90
export const S = Math.sin(E), C = Math.cos(E), FAR = 100
/** One unit of the table is this many stage pixels. */
export const PX = 100

/** Where a place of the picture, in units with y up, is on a plane of the table that is `high` up. `k` is how much larger a thing is there for the same size on the picture. */
export function onTable(u: number, v: number, high: number): { x: number; y: number; k: number } {
    const y = (v * (FAR - high * S) - FAR * high * C) / (FAR * S - v * C), k = (FAR + y * C - high * S) / FAR
    return { x: u * k, y, k }
}
/** How high a point over the place y of the table is, that is at v on the picture. */
export const highAt = (v: number, y: number): number => (v * (FAR + y * C) - FAR * y * S) / (FAR * C + v * S)

/** Where a point of the table is for a camera, in stage pixels, how many pixels one unit is there, and how many pixels it is out of focus. */
export interface Seen { x: number; y: number; scale: number; blur: number }
export function seenBy(camera: CameraView): (p: readonly [number, number, number]) => Seen | null {
    const { eye, target, lens, aperture, focus, center } = camera,
        sub = (a: readonly number[], b: readonly number[]) => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!] as const,
        dot = (a: readonly number[], b: readonly number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!
    const way = sub(target, eye), far = Math.hypot(...way), f = way.map((v) => v / far), l = Math.hypot(f[0]!, f[1]!) || 1, right = [f[1]! / l, -f[0]! / l, 0],
        up = [right[1]! * f[2]! - 0, -(right[0]! * f[2]!), right[0]! * f[1]! - right[1]! * f[0]!]
    const sharp = typeof focus === 'number' ? focus : dot(sub(focus, eye), f)
    return (p) => {
        const q = sub(p, eye), d = dot(q, f)
        return d <= 1e-6 ? null : { x: center[0] + lens * dot(q, right) / d, y: center[1] - lens * dot(q, up) / d, scale: lens / d, blur: aperture * lens * Math.abs(d - sharp) / (d * sharp) }
    }
}
