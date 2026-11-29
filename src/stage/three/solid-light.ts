/** The light of solids: what a material makes of the sun, of the sky, and of the lamps near it. */
import { linear, type Rgb } from './solid-color'
import { unit, type Geometry, type View } from './solid-geometry'
import { lampAt, sunAt, sunBy, type LampShade, type MovingShadow, type Shade } from './solid-shadow'
import type { Light3D, Solid3DOptions } from './solid'
import { fades, type Material3D, type Moving } from './solid-part'
import type { Mirror } from './solid-mirror'
import type { ColorInput } from '../color'
import type { Vec3 } from './index'

export const read = <T>(value: Moving<T>, time: number): T => (typeof value === 'function' ? (value as (time: number) => T)(time) : value)
export const shown = (value: unknown): string => { if (typeof value === 'number') return String(value); try { return JSON.stringify(value)?.slice(0, 60) ?? String(value) } catch { return String(value) } }

/** How many letters two names are apart. */
function apart(a: string, b: string): number {
    let row = Array.from({ length: b.length + 1 }, (_, k) => k)
    for (let i = 1; i <= a.length; i++) {
        const next = [i]
        for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1]!.toLowerCase() === b[j - 1]!.toLowerCase() ? 0 : 1)))
        row = next
    }
    return row[b.length]!
}
/** Stop at an option with no such name, and say the nearest one. */
export function checkKeys(what: string, value: object, names: readonly string[]): void {
    for (const key of Object.keys(value)) {
        if (names.includes(key)) continue
        const near = [...names].sort((a, b) => apart(key, a) - apart(key, b))[0]!
        throw new Error(`${what}: there is no option '${key}'. ${apart(key, near) <= Math.max(2, near.length / 3) ? `Did you mean '${near}'?` : `Give one of ${names.join(', ')}`}`)
    }
}

// ── Materials ───────────────────────────────────────────────────────────────

/** A material at a time, in the numbers that the light needs. */
export interface Surface {
    key: string; closed: boolean; r: number; g: number; b: number; rough: number; shine: number; metal: number; through: number; glow: number
    texture: Material3D['texture']; clear: Material3D['clear']; catcher: number | null
    /** The points have a color and a glow of their own. */
    painted: boolean
    /** The square of its roughness, as the mirror of a lamp has it. */
    wide: number
    /** Where the mirror of the sun ends: the power of less than this is nothing that shows. */
    cut: number
    glass: boolean
    /** How much of a mirror it is, and the part of it, from its side on, that fades out. */
    mirror: number
    fade: number
}

const GLASS = () => 0.02
const surfaces = new WeakMap<Material3D, Surface[]>()
/** `painted` says that the points of the mesh have a color: 'each' is one that the color of the material is multiplied by, and 'own' takes its place. */
export function materialOf(m: Material3D, time: number, closed: boolean, painted: false | 'each' | 'own' = false): Surface {
    const rough = read(m.rough ?? (m.glass ? 0.06 : 0.7), time), color: Rgb = painted === 'own' ? [1, 1, 1] : linear(read(m.color, time)), catcher = m.catcher === true ? 0.6 : m.catcher === false ? null : m.catcher ?? null
    const metal = read(m.metal ?? 0, time), through = read(m.through ?? 0, time), glow = read(m.glow ?? 0, time), mirror = read(m.mirror ?? 0, time)
    for (const [name, value] of [['rough', rough], ['metal', metal], ['through', through], ['glow', glow], ['mirror', mirror]] as const) if (!Number.isFinite(value)) throw new Error(`part3d: ${name} is ${shown(value)} at ${time} seconds. Give a number, or a function of the time that gives one`)
    // A color of the look is another color in another film, and a color can be another one at each time.
    const key = [...color, rough, metal, through, glow, catcher, mirror].join(' '), slot = (closed ? 1 : 0) + (painted === 'each' ? 2 : painted === 'own' ? 4 : 0)
    let list = surfaces.get(m)
    if (!list) surfaces.set(m, list = [])
    if (list[slot]?.key !== key) {
        const shine = 2 / Math.max(0.0016, Math.pow(rough, 4)) - 2
        list[slot] = {
            key, closed, r: color[0], g: color[1], b: color[2], rough, shine, metal, through, glow,
            texture: m.texture, clear: m.clear ?? (m.glass ? GLASS : undefined), glass: m.glass === true, catcher, painted: painted !== false, wide: Math.max(0.02, rough * rough), cut: shine > 0 ? Math.exp(-16 / shine) : 0, mirror, fade: fades.get(m) ?? 0,
        }
    }
    return list[slot]!
}

// ── The light of a frame ────────────────────────────────────────────────────

/** A lamp at a time. Its light at a distance is `k` over the square of it. One that is far away has its direction as its place, and a reach with no end. */
export interface Lamp {
    x: number; y: number; z: number; r: number; g: number; b: number
    k: number; reach: number; far: number; size: number; soft: number
    /** The box that it stays in, and the width of its edge. */
    box: readonly number[] | null; edge: number
    /** Where it looks to, and the cosines of the cone. */
    ax: number; ay: number; az: number; inner: number; outer: number
    /** How much of its light comes back from the things around. */
    bounce: number
    shadow: boolean
}

/** The light of a frame: the sun and where it is, the sky, the lamps, and the air. */
export interface FrameLight { to: Vec3; sun: Rgb; top: Rgb; horizon: Rgb; ground: Rgb; fog: { color: Rgb; from: number; to: number } | null; lamps: Lamp[] }

const scaled = (c: ColorInput, k: number): Rgb => { const l = linear(c); return [l[0] * k, l[1] * k, l[2] * k] }

export function lightOf(options: Solid3DOptions, view: View, time: number): FrameLight {
    const sun = options.sun === undefined ? { from: [-0.5, -0.6, 0.8] as Vec3 } : read(options.sun, time)
    const { from, color, strength = 0.8 } = sun ?? { from: [0, 0, 1] as Vec3, strength: 0 }
    if (!Array.isArray(from) || from.length !== 3 || !from.every(Number.isFinite) || Math.hypot(...from) < 1e-9) throw new Error(`solid3d: sun.from is ${shown(from)}. Give the direction that the sun is in, such as [1, -1, 2]`)
    const sky = read(options.sky ?? {}, time), k = sky.strength ?? 0.4, fog = read(options.fog ?? null, time)
    return {
        to: unit(from), sun: scaled(color ?? '#fff1d8', strength), top: scaled(sky.top ?? '#b4ccf2', k), horizon: scaled(sky.horizon ?? '#e8eefc', k), ground: scaled(sky.ground ?? '#8a7a62', k),
        fog: fog ? { color: linear(fog.color), from: fog.from, to: fog.to } : null, lamps: [...lampsOf(options, time), ...rimOf(options, view, time)],
    }
}

/** A light behind the things, for a bright edge on them. With no direction, it is behind them for each camera. */
function rimOf(options: Solid3DOptions, { forward }: View, time: number): Lamp[] {
    const rim = read(options.rim ?? null, time)
    if (!rim) return []
    const { color = '#dfe9ff', strength = 1 } = rim === true ? {} : rim, flat = Math.hypot(forward[0], forward[1]) || 1
    const from = rim === true || rim.from === undefined ? ([forward[0] / flat, forward[1] / flat, 0.62] as Vec3) : rim.from
    if (!isPlace(from) || Math.hypot(...from) < 1e-9) throw new Error(`solid3d: rim.from is ${shown(from)}. Give the direction that its light comes from, such as [0, 1, 0.6], or leave it out for a light behind the things`)
    if (!(Number.isFinite(strength) && strength >= 0)) throw new Error(`solid3d: rim.strength is ${shown(strength)}. Give a number of 0 or more`)
    const [x, y, z] = unit(from), [r, g, b] = scaled(color, strength * 0.07)
    return [{ x, y, z, r, g, b, k: 1, reach: Infinity, far: Infinity, size: 0.32, soft: 0, box: null, edge: 1, ax: 0, ay: 0, az: 0, outer: -2, inner: -2, bounce: 0, shadow: false }]
}

const isPlace = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
const LAMP_KEYS: readonly (keyof Light3D)[] = ['at', 'reach', 'color', 'strength', 'size', 'within', 'aim', 'cone', 'bounce', 'shadow']
function lampsOf(options: Solid3DOptions, time: number): Lamp[] {
    const list = read(options.lights ?? [], time)
    if (!Array.isArray(list)) throw new Error(`solid3d: lights is ${shown(list)}. Give a list of lamps, such as [{ at: [0, 0, 3], reach: 6 }]`)
    const lamps: Lamp[] = []
    list.forEach((item: Moving<Light3D>, i) => {
        const what = `solid3d: lights[${i}]`, lamp = read(item, time)
        if (!lamp || typeof lamp !== 'object') throw new Error(`${what} is ${shown(lamp)}. Give a lamp, such as { at: [0, 0, 3], reach: 6 }`)
        checkKeys(what, lamp, LAMP_KEYS)
        const { at, reach, color = '#ffe2b8', strength = 1, within, aim, cone = 0.9, bounce = 0.1, shadow = false } = lamp, size = lamp.size ?? reach / 30
        if (!isPlace(at)) throw new Error(`${what}.at is ${shown(at)}. Give the place of the lamp, such as [0, 0, 3]`)
        if (!(Number.isFinite(reach) && reach > 0)) throw new Error(`${what}.reach is ${shown(reach)}. Give how far its light goes, in units of the scene, such as 6`)
        if (!(Number.isFinite(strength) && strength >= 0)) throw new Error(`${what}.strength is ${shown(strength)}. Give a number of 0 or more`)
        if (!(Number.isFinite(size) && size > 0)) throw new Error(`${what}.size is ${shown(size)}. Give how large the lamp is, in units of the scene, such as ${Math.round(reach / 30 * 100) / 100 || 0.1}`)
        if (within !== undefined && !(Array.isArray(within) && within.length === 2 && within.every(isPlace))) throw new Error(`${what}.within is ${shown(within)}. Give two corners of a box, such as [[-2, 0, 0], [2, 4, 2.6]]`)
        if (aim !== undefined && !isPlace(aim)) throw new Error(`${what}.aim is ${shown(aim)}. Give the point that the lamp looks at, such as [0, 0, 0]`)
        if (!(Number.isFinite(cone) && cone > 0 && cone <= Math.PI)) throw new Error(`${what}.cone is ${shown(cone)}. Give an angle from 0 to ${Math.PI.toFixed(2)} in radians`)
        if (lamp.cone !== undefined && aim === undefined) throw new Error(`${what}.cone is ${shown(cone)}, but the lamp has no aim. Give aim: the point that it looks at, such as [0, 0, 0]`)
        if (!(Number.isFinite(bounce) && bounce >= 0 && bounce <= 1)) throw new Error(`${what}.bounce is ${shown(bounce)}. Give how much of its light comes back from the things around, from 0 to 1`)
        if (shadow && lamps.some((other) => other.shadow)) throw new Error(`${what} is the second lamp with a shadow. One lamp of a scene can throw one, so set shadow: false for the others, or use the sun`)
        if (strength === 0) return
        const c = scaled(color, strength), k = reach * reach / 9 + size * size, to = aim ? unit([aim[0] - at[0], aim[1] - at[1], aim[2] - at[2]]) : ([0, 0, 0] as Vec3), outer = Math.cos(cone / 2)
        lamps.push({
            x: at[0], y: at[1], z: at[2], r: c[0] * k, g: c[1] * k, b: c[2] * k, k, reach, far: reach * reach, size, soft: size * size,
            box: within ? [0, 1, 2].map((j) => Math.min(within[0][j]!, within[1][j]!)).concat([0, 1, 2].map((j) => Math.max(within[0][j]!, within[1][j]!))) : null, edge: reach / 100,
            ax: to[0], ay: to[1], az: to[2], outer: aim ? outer : -2, inner: aim ? outer + (1 - outer) * 0.4 : -2, bounce, shadow,
        })
    })
    return lamps
}

/** How far the light of a lamp is in its box at a place, from 0 to 1. */
function inBox(b: readonly number[], edge: number, x: number, y: number, z: number): number {
    const out = Math.max(b[0]! - x, x - b[3]!, b[1]! - y, y - b[4]!, b[2]! - z, z - b[5]!)
    return out <= 0 ? 1 : Math.max(0, 1 - out / edge)
}

// ── The light of a place ────────────────────────────────────────────────────

/** How far the looks around a place go on a map. More than about five texels, and they would be so far from each other that they show as lines. */
const reachOf = (shade: Shade | null, soft: number) => (shade ? Math.max(1.7, Math.min(5.5, soft * shade.scale)) : 0)

/** All that gives light to a frame, with its shadows. */
export class Light {
    private readonly reach: number
    private readonly movingReach: number
    /** How wide the edge of the shadow of the sun is, from its middle, in units of the scene. */
    readonly edge: number
    /** The lamp with a shadow. */
    readonly shadowLamp: Lamp | null
    constructor(readonly of: FrameLight, readonly shade: Shade | null, readonly moving: MovingShadow | null, readonly lampShade: LampShade | null, soft: number, readonly time: number) {
        this.reach = reachOf(shade, soft)
        this.movingReach = moving ? reachOf(moving.maps[0]!, soft) : 0
        this.edge = Math.min(shade ? this.reach * shade.texel : Infinity, moving ? this.movingReach * moving.maps[0]!.texel : Infinity)
        this.shadowLamp = of.lamps.find(({ shadow }) => shadow) ?? null
    }
    /** How much of the sun reaches a place that looks to a side, from 0 to 1, at one of the moments, or over all of them for -1. */
    sun(moment: number, at: Float64Array): number {
        const lit = this.shade ? sunAt(this.shade, this.reach, 3, at) : 1
        return lit > 0 && this.moving ? lit * sunBy(this.moving, moment, this.movingReach, at) : lit
    }
}

/**
 * The light that comes from a place of a triangle to the eye, in plain light. It keeps what is the same for a whole
 * triangle. Numbers go from one function to the next in lists, because a call with many of them makes an object of each.
 */
export class Shader {
    private t = -1
    private planeOf = -1
    private flat = false
    /** What is the same for a triangle. First its sides, then one over the distance of its points. */
    private readonly q = new Float64Array(12)
    /** One over the distance, and the normal over the distance, as planes on the picture. */
    private readonly planes = new Float64Array(12)
    /** A place of the scene, the side that its triangle looks to, and how wide the edge of a shadow is there. */
    readonly p = new Float64Array(7)
    /** The normal there, the way to the eye, how much the two are one way, and how open it is. */
    private readonly n = new Float64Array(8)
    /** The light of the lamps at a place: what falls on it, what it mirrors straight and at a flat angle, and what comes back from around. */
    private readonly e = new Float64Array(12)
    /** The way of the eye through a place of the picture: at the corner, and for each pixel to the right and down. */
    private readonly ray = new Float64Array(9)
    private readonly to: Float64Array
    /** How open the next place is to the sky. */
    readonly open = new Float64Array([1])
    /** How much of the lamp with a shadow reaches the next place, or -1 to look for it, with one of the turns of the looks. */
    lit = -1
    turn = 0
    /** How much of the sun reaches the next place, or -1 to look for it. */
    known = -1
    /** The moment of what moves that is drawn, or -1 for what is still. */
    moment = -1
    mirror: Mirror | null = null

    /** The middle of pixel 0 of the picture is half a step from [x0, y0]. */
    constructor(readonly g: Geometry, readonly view: View, readonly mats: readonly Surface[], readonly light: Light, private readonly x0: number, private readonly y0: number, private readonly step: number) {
        const { right, up, forward, lens, cx, cy } = view, x = (x0 + step / 2 - cx) / lens, y = (y0 + step / 2 - cy) / lens, d = step / lens
        for (let j = 0; j < 3; j++) { this.ray[j] = forward[j]! + right[j]! * x - up[j]! * y; this.ray[j + 3] = right[j]! * d; this.ray[j + 6] = -up[j]! * d }
        const { to, sun, top, horizon, ground } = light.of
        this.to = Float64Array.from([...to, ...sun, ...top, ...horizon, ...ground])
    }

    private setup(t: number): void {
        const { g, q, p } = this, s = g.s, X = g.x, N = g.n
        const a = g.tri[t * 3]!, b = g.tri[t * 3 + 1]!, c = g.tri[t * 3 + 2]!
        const ax = s[a * 4]!, ay = s[a * 4 + 1]!, bx = s[b * 4]!, by = s[b * 4 + 1]!, cx = s[c * 4]!, cy = s[c * 4 + 1]!
        q[0] = cx - bx; q[1] = by; q[2] = cy - by; q[3] = bx
        q[4] = ax - cx; q[5] = cy; q[6] = ay - cy; q[7] = cx
        q[8] = 1 / ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax))
        q[9] = s[a * 4 + 2]!; q[10] = s[b * 4 + 2]!; q[11] = s[c * 4 + 2]!
        // The map of the shadow has flat triangles, so the plane of the triangle counts there, and not the smooth normal.
        const px1 = X[b * 3]! - X[a * 3]!, py1 = X[b * 3 + 1]! - X[a * 3 + 1]!, pz1 = X[b * 3 + 2]! - X[a * 3 + 2]!, px2 = X[c * 3]! - X[a * 3]!, py2 = X[c * 3 + 1]! - X[a * 3 + 1]!, pz2 = X[c * 3 + 2]! - X[a * 3 + 2]!
        const fx = py1 * pz2 - pz1 * py2, fy = pz1 * px2 - px1 * pz2, fz = px1 * py2 - py1 * px2, fl = 1 / (Math.sqrt(fx * fx + fy * fy + fz * fz) || 1)
        p[3] = fx * fl; p[4] = fy * fl; p[5] = fz * fl
        this.flat = N[a * 3] === N[b * 3] && N[a * 3] === N[c * 3] && N[a * 3 + 1] === N[b * 3 + 1] && N[a * 3 + 1] === N[c * 3 + 1] && N[a * 3 + 2] === N[b * 3 + 2] && N[a * 3 + 2] === N[c * 3 + 2]
        this.t = t
    }

    /** One over the distance of a triangle, and its normal over the distance, are planes on the picture, so a pixel has them with no look at the points. */
    private setPlanes(t: number): void {
        const { g, q, planes } = this, N = g.n, a = g.tri[t * 3]! * 3, b = g.tri[t * 3 + 1]! * 3, c = g.tri[t * 3 + 2]! * 3, k = q[8]!, { step } = this, x0 = this.x0 + step / 2, y0 = this.y0 + step / 2
        const u0 = (q[0]! * (y0 - q[1]!) - q[2]! * (x0 - q[3]!)) * k, v0 = (q[4]! * (y0 - q[5]!) - q[6]! * (x0 - q[7]!)) * k, ux = -q[2]! * k * step, uy = q[0]! * k * step, vx = -q[6]! * k * step, vy = q[4]! * k * step
        const ia = q[9]!, ib = q[10]!, ic = q[11]!
        for (let j = 0, o = 0; j < (this.flat ? 1 : 4); j++, o += 3) {
            const A = j === 0 ? ia : N[a + j - 1]! * ia, B = j === 0 ? ib : N[b + j - 1]! * ib, C = j === 0 ? ic : N[c + j - 1]! * ic
            planes[o] = C + (A - C) * u0 + (B - C) * v0; planes[o + 1] = (A - C) * ux + (B - C) * vx; planes[o + 2] = (A - C) * uy + (B - C) * vy
        }
        this.planeOf = t
    }

    /** Put the place of a pixel in the list, on a triangle that can be beside it. */
    private goTo(t: number, x: number, y: number): void {
        if (t !== this.t) this.setup(t)
        const { g, q, p } = this, X = g.x, a = g.tri[t * 3]! * 3, b = g.tri[t * 3 + 1]! * 3, c = g.tri[t * 3 + 2]! * 3, px = this.x0 + (x + 0.5) * this.step, py = this.y0 + (y + 0.5) * this.step
        let u = (q[0]! * (py - q[1]!) - q[2]! * (px - q[3]!)) * q[8]!, v = (q[4]! * (py - q[5]!) - q[6]! * (px - q[7]!)) * q[8]!
        u = u < 0 ? 0 : u > 1 ? 1 : u; v = v < 0 ? 0 : v > 1 - u ? 1 - u : v
        const ua = u * q[9]!, vb = v * q[10]!, wc = (1 - u - v) * q[11]!, sum = 1 / (ua + vb + wc)
        for (let j = 0; j < 3; j++) p[j] = (X[a + j]! * ua + X[b + j]! * vb + X[c + j]! * wc) * sum
    }

    /** How much of the sun reaches a pixel. */
    sunLit(t: number, x: number, y: number): number {
        this.goTo(t, x, y)
        this.p[6] = this.light.edge
        return this.light.sun(this.moment, this.p)
    }

    /** How much of the lamp with a shadow reaches a pixel, or -1 where it does not go. */
    lampLit(t: number, x: number, y: number, turn: number): number {
        this.goTo(t, x, y)
        const l = this.light.shadowLamp!, p = this.p, dx = l.x - p[0]!, dy = l.y - p[1]!, dz = l.z - p[2]!, d2 = dx * dx + dy * dy + dz * dz
        if (d2 >= l.far || (l.outer > -1 && -(dx * l.ax + dy * l.ay + dz * l.az) <= l.outer * Math.sqrt(d2))) return -1
        return lampAt(this.light.lampShade!, turn, p)
    }

    /** The light at a pixel, and how much of it the triangle covers. `inside` says that the middle of the pixel is in the triangle. */
    at(t: number, px: number, py: number, inside: boolean, out: Float32Array): void {
        if (t !== this.t) this.setup(t)
        const { g, q, p, to, n: list } = this, light = this.light.of, m = this.mats[g.part[t]!]!
        const a = g.tri[t * 3]!, b = g.tri[t * 3 + 1]!, c = g.tri[t * 3 + 2]!, N = g.n, open = this.open[0]!
        let u = 0, v = 0, w = 0, x = 0, y = 0, z = 0, nx = N[a * 3]!, ny = N[a * 3 + 1]!, nz = N[a * 3 + 2]!
        let vx = 0, vy = 0, vz = 0, far = 0
        const eye = this.view.eye
        if (inside) {
            if (t !== this.planeOf) this.setPlanes(t)
            const { planes, ray } = this, rx = ray[0]! + ray[3]! * px + ray[6]! * py, ry = ray[1]! + ray[4]! * px + ray[7]! * py, rz = ray[2]! + ray[5]! * px + ray[8]! * py
            const d = 1 / (planes[0]! + planes[1]! * px + planes[2]! * py)
            x = eye[0] + rx * d; y = eye[1] + ry * d; z = eye[2] + rz * d
            if (!this.flat) { nx = planes[3]! + planes[4]! * px + planes[5]! * py; ny = planes[6]! + planes[7]! * px + planes[8]! * py; nz = planes[9]! + planes[10]! * px + planes[11]! * py }
            const long = Math.sqrt(rx * rx + ry * ry + rz * rz), short = -1 / long
            vx = rx * short; vy = ry * short; vz = rz * short
            far = long * d
        }
        if (!inside || m.painted || m.texture || m.fade > 0) {
            const sx = this.x0 + (px + 0.5) * this.step, sy = this.y0 + (py + 0.5) * this.step
            u = (q[0]! * (sy - q[1]!) - q[2]! * (sx - q[3]!)) * q[8]!; v = (q[4]! * (sy - q[5]!) - q[6]! * (sx - q[7]!)) * q[8]!
            // The middle of a pixel can be outside of a triangle that covers a part of the pixel.
            u = u < 0 ? 0 : u > 1 ? 1 : u; v = v < 0 ? 0 : v > 1 - u ? 1 - u : v
            const ua = u * q[9]!, vb = v * q[10]!, wc = (1 - u - v) * q[11]!, sum = 1 / (ua + vb + wc)
            u = ua * sum; v = vb * sum; w = wc * sum
        }
        if (!inside) {
            const X = g.x
            x = X[a * 3]! * u + X[b * 3]! * v + X[c * 3]! * w; y = X[a * 3 + 1]! * u + X[b * 3 + 1]! * v + X[c * 3 + 1]! * w; z = X[a * 3 + 2]! * u + X[b * 3 + 2]! * v + X[c * 3 + 2]! * w
            if (!this.flat) { nx = nx * u + N[b * 3]! * v + N[c * 3]! * w; ny = ny * u + N[b * 3 + 1]! * v + N[c * 3 + 1]! * w; nz = nz * u + N[b * 3 + 2]! * v + N[c * 3 + 2]! * w }
            vx = eye[0] - x; vy = eye[1] - y; vz = eye[2] - z
            far = Math.sqrt(vx * vx + vy * vy + vz * vz)
            const vl = 1 / (far || 1)
            vx *= vl; vy *= vl; vz *= vl
        }
        if (!this.flat) {
            const nl = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1)
            nx *= nl; ny *= nl; nz *= nl
        }
        let facing = nx * vx + ny * vy + nz * vz
        if (facing < 0) {
            if (m.closed) {
                // The outline of a round thing: its normal there looks to the side, and not to the back.
                nx -= vx * facing; ny -= vy * facing; nz -= vz * facing
                const l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1)
                nx *= l; ny *= l; nz *= l
                facing = 0
            } else { nx = -nx; ny = -ny; nz = -nz; facing = -facing }
        }
        p[0] = x; p[1] = y; p[2] = z
        const lx = to[0]!, ly = to[1]!, lz = to[2]!, lambert = nx * lx + ny * ly + nz * lz
        const reach = lambert > 0 || m.catcher !== null ? (this.known >= 0 ? this.known : this.light.sun(this.moment, p)) : 0
        if (m.catcher !== null) {
            out[0] = m.r; out[1] = m.g; out[2] = m.b
            out[3] = Math.min(1, ((1 - reach) + (1 - open) * 0.6) * m.catcher)
            return
        }
        let r = m.r, gr = m.g, bl = m.b, glow = m.glow
        if (m.painted) {
            const C = g.c
            r *= C[a * 4]! * u + C[b * 4]! * v + C[c * 4]! * w; gr *= C[a * 4 + 1]! * u + C[b * 4 + 1]! * v + C[c * 4 + 1]! * w; bl *= C[a * 4 + 2]! * u + C[b * 4 + 2]! * v + C[c * 4 + 2]! * w
            glow = C[a * 4 + 3]! * u + C[b * 4 + 3]! * v + C[c * 4 + 3]! * w
        }
        if (m.texture) {
            const tu = g.uv[a * 2]! * u + g.uv[b * 2]! * v + g.uv[c * 2]! * w, tv = g.uv[a * 2 + 1]! * u + g.uv[b * 2 + 1]! * v + g.uv[c * 2 + 1]! * w, k = m.texture(tu, tv, this.light.time)
            if (typeof k === 'number') { r *= k; gr *= k; bl *= k } else if (k) { r *= k[0]; gr *= k[1]; bl *= k[2] } else throw new Error(`part3d: the texture gives ${shown(k)} at (${tu.toFixed(2)}, ${tv.toFixed(2)}). Give a number, or three for red, green and blue`)
        }
        // The sky from above, or the ground from below.
        const hemi = nz >= 0 ? nz : -nz, far1 = nz >= 0 ? 6 : 12, rough = m.rough, metal = m.metal
        const front = lambert > 0 ? lambert * reach : 0, behind = m.through > 0 && lambert < 0 ? m.through * -lambert * this.light.sun(this.moment, p) : 0
        const dull = 1 - metal, day = front + behind, horR = to[9]!, horG = to[10]!, horB = to[11]!
        const dr = (to[3]! * day + (horR + (to[far1]! - horR) * hemi) * open) * dull
        const dg = (to[4]! * day + (horG + (to[far1 + 1]! - horG) * hemi) * open) * dull
        const db = (to[5]! * day + (horB + (to[far1 + 2]! - horB) * hemi) * open) * dull
        // The mirror of the sun, and of the sky: at a flat angle each thing is a mirror.
        let spec = 0
        if (lambert > 0 && reach > 0) {
            const hx = lx + vx, hy = ly + vy, hz = lz + vz, half = (nx * hx + ny * hy + nz * hz) / (Math.sqrt(hx * hx + hy * hy + hz * hz) || 1)
            // Far from the mirror, the power is nothing that shows.
            if (half > m.cut) spec = Math.pow(half, m.shine) * (m.shine + 2) / 8 * lambert * reach
        }
        const flatness = 1 - facing, square = flatness * flatness, base = 0.04
        // A rough thing is less of a mirror at a flat angle than a polished one.
        const fres = square * square * flatness * (1 - rough) * (1 - rough)
        const rz = 2 * facing * nz - vz, sky = rz >= 0 ? 6 : 12, up = Math.min(1, (rz < 0 ? -rz : rz) * (1.2 - rough * 0.5)), gloss = (1 - rough) * (0.35 + 0.65 * open)
        const er = horR + (to[sky]! - horR) * up, eg = horG + (to[sky + 1]! - horG) * up, eb = horB + (to[sky + 2]! - horB) * up
        const fr = base + (r - base) * metal, fg = base + (gr - base) * metal, fb = base + (bl - base) * metal
        const kr = fr + (1 - fr) * fres, kg = fg + (1 - fg) * fres, kb = fb + (1 - fb) * fres
        let mirror = metal * 0.75 + gloss
        let er1 = er, eg1 = eg, eb1 = eb, kr1 = kr, kg1 = kg, kb1 = kb, free = 1
        if (m.mirror > 0 && this.mirror) {
            // The picture of the mirror, over what the sky is there.
            const f = m.mirror + (1 - m.mirror) * square * square * flatness * (1 - rough), e = this.e
            this.mirror.at(this.x0 + (px + 0.5) * this.step, this.y0 + (py + 0.5) * this.step, e)
            er1 = er * (1 - e[3]!) + e[0]!; eg1 = eg * (1 - e[3]!) + e[1]!; eb1 = eb * (1 - e[3]!) + e[2]!
            kr1 = kg1 = kb1 = f; mirror = 1
            // What the mirror shows is in front of the lights that it would show.
            free = Math.max(0, 1 - e[3]!)
        }
        let R = r * (dr + glow) + kr * to[3]! * spec * free + kr1 * er1 * mirror, G = gr * (dg + glow) + kg * to[4]! * spec * free + kg1 * eg1 * mirror, B = bl * (db + glow) + kb * to[5]! * spec * free + kb1 * eb1 * mirror
        let lampR = 0, lampG = 0, lampB = 0
        if (light.lamps.length > 0) {
            list[0] = nx; list[1] = ny; list[2] = nz; list[3] = vx; list[4] = vy; list[5] = vz; list[6] = facing; list[7] = open
            this.lamps(light.lamps, m)
            const e = this.e
            lampR = e[0]!; lampG = e[1]!; lampB = e[2]!
            // A metal sees the light that comes back from around, where it sees no lamp.
            R += r * dull * e[0]! + (fr * e[3]! + (1 - fr) * e[6]!) * free + kr1 * mirror * e[9]!
            G += gr * dull * e[1]! + (fg * e[4]! + (1 - fg) * e[7]!) * free + kg1 * mirror * e[10]!
            B += bl * dull * e[2]! + (fb * e[5]! + (1 - fb) * e[8]!) * free + kb1 * mirror * e[11]!
        }
        if (m.glass) {
            // What it mirrors, with no light of its body.
            out[4] = R - r * (dr + glow + dull * lampR); out[5] = G - gr * (dg + glow + dull * lampG); out[6] = B - bl * (db + glow + dull * lampB)
            out[7] = kg
        }
        if (light.fog) {
            const f = Math.max(0, Math.min(1, (far - light.fog.from) / (light.fog.to - light.fog.from)))
            R += (light.fog.color[0] - R) * f; G += (light.fog.color[1] - G) * f; B += (light.fog.color[2] - B) * f
        }
        out[0] = R; out[1] = G; out[2] = B; out[3] = 1
        if (m.fade > 0) {
            const tv = g.uv[a * 2 + 1]! * u + g.uv[b * 2 + 1]! * v + g.uv[c * 2 + 1]! * w, k = Math.min(1, tv / m.fade)
            out[3] = k * k * (3 - 2 * k)
        }
    }

    private lamps(lamps: readonly Lamp[], m: Surface): void {
        const { e, p, n } = this, x = p[0]!, y = p[1]!, z = p[2]!, nx = n[0]!, ny = n[1]!, nz = n[2]!, vx = n[3]!, vy = n[4]!, vz = n[5]!, facing = n[6]!, open = n[7]!
        for (let k = 0; k < 12; k++) e[k] = 0
        for (let i = 0; i < lamps.length; i++) {
            const l = lamps[i]!
            const away = l.far === Infinity
            let lx = away ? l.x : l.x - x, ly = away ? l.y : l.y - y, lz = away ? l.z : l.z - z
            const d2 = lx * lx + ly * ly + lz * lz
            if (d2 >= l.far) continue
            const d = Math.sqrt(d2) || 1e-9, inv = 1 / d
            const nl = (nx * lx + ny * ly + nz * lz) * inv
            // It falls off with the square of the distance, and it is gone at its reach.
            const far = d2 / l.far, end = (1 - far) * (1 - far), box = l.box ? inBox(l.box, l.edge, x, y, z) : 1
            if (box <= 0) continue
            // What the things around send back comes from all sides, and more from the side of the lamp.
            const around = l.bounce * end * box * open * (0.65 + 0.35 * nl) / l.k
            e[0]! += l.r * around; e[1]! += l.g * around; e[2]! += l.b * around
            e[9]! += l.r * around; e[10]! += l.g * around; e[11]! += l.b * around
            // A large lamp goes around the side of a thing.
            const wrap = Math.min(0.5, l.size * inv), front = nl > -wrap ? (nl + wrap) / (1 + wrap) : 0, back = m.through > 0 && nl < 0 ? -nl * m.through : 0
            if (front <= 0 && back <= 0) continue
            let light = (1 - far * far) * (1 - far * far) * box / (d2 + l.soft)
            if (l.outer > -1) {
                const c = Math.max(0, Math.min(1, (-(lx * l.ax + ly * l.ay + lz * l.az) * inv - l.outer) / (l.inner - l.outer)))
                light *= c * c * (3 - 2 * c)
            }
            // A light behind the things is for their edges. A floor shows a part of it, so that it stays dark.
            if (away) light *= open * (m.mirror > 0 ? 0.4 : 1)
            if (light <= 0) continue
            const shade = l.shadow ? this.light.lampShade : null
            if (shade) light *= this.lit >= 0 ? this.lit : lampAt(shade, this.turn, p)
            const fall = light * (front + back) * (away ? 0.3 : 1)
            e[0]! += l.r * fall; e[1]! += l.g * fall; e[2]! += l.b * fall
            if (nl <= 0) continue
            // The mirror of a ball of light: the point of it that is nearest to the way that the eye looks from the surface.
            const rx = 2 * facing * nx - vx, ry = 2 * facing * ny - vy, rz = 2 * facing * nz - vz, along = lx * rx + ly * ry + lz * rz
            let cx = along * rx - lx, cy = along * ry - ly, cz = along * rz - lz
            const off = Math.sqrt(cx * cx + cy * cy + cz * cz) || 1e-9, pull = Math.min(1, l.size / off)
            lx += cx * pull; ly += cy * pull; lz += cz * pull
            const pl = 1 / (Math.sqrt(lx * lx + ly * ly + lz * lz) || 1)
            lx *= pl; ly *= pl; lz *= pl
            let hx = lx + vx, hy = ly + vy, hz = lz + vz
            const hl = 1 / (Math.sqrt(hx * hx + hy * hy + hz * hz) || 1)
            hx *= hl; hy *= hl; hz *= hl
            const a = m.wide, wide = Math.min(1, a + l.size * inv * 0.5), norm = a / wide, a2 = a * a, nh = Math.max(0, nx * hx + ny * hy + nz * hz), den = nh * nh * (a2 - 1) + 1
            const k = (m.rough + 1) * (m.rough + 1) / 8, lit = nl * (1 - k) + k, seen = facing * (1 - k) + k
            const spec = light * nl * norm * norm * a2 / (den * den) * 0.25 / (lit * seen)
            const vh = 1 - Math.max(0, vx * hx + vy * hy + vz * hz), v2 = vh * vh, flat = spec * v2 * v2 * vh
            e[3]! += l.r * spec; e[4]! += l.g * spec; e[5]! += l.b * spec
            e[6]! += l.r * flat; e[7]! += l.g * flat; e[8]! += l.b * flat
        }
    }
}
