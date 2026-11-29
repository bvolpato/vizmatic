/** The picture of a frame of solids, from its parts to its pixels. */
import type { PixelImage } from '../pixels'
import type { Vec } from '../geometry'
import { mulPose, STILL, type Pose3D } from './mesh'
import { motionOf, SLOW, undo, type Motion } from './solid-blur'
import { linear, screenOf, shoulder } from './solid-color'
import { cross, give, NEAR, pointAt, Pool, rasterize, sub, take, unit, type Geometry, type Placed, type Side, type View } from './solid-geometry'
import { Light, lightOf, materialOf, read, Shader, shown, type FrameLight } from './solid-light'
import { drawMany, Hidden, manyOf, spread } from './solid-many'
import { behind, mirrorOf, roughMirror, type Mirror } from './solid-mirror'
import { drawMoving } from './solid-moving'
import { checkShutter, Instances3D, type Part3D } from './solid-part'
import { Blocks, corners, drawClear, kindCount, kindOf, kindsAt, lampPicture, meanOf, openAt, over, type Front } from './solid-screen'
import { lampMap, movingShadow, shadowMaps, type Caster, type MovingShadow } from './solid-shadow'
import type { Solid3DOptions } from './solid'

export interface Picture3D { pixels: PixelImage; x: number; y: number; width: number; height: number }

const main = new Pool(), mirrored = new Pool()

export function viewOf(options: Solid3DOptions, time: number): View {
    const eye = read(options.eye, time), target = read(options.target, time), roll = read(options.roll ?? 0, time)
    if (![eye, target].every((q) => Array.isArray(q) && q.length === 3 && q.every(Number.isFinite))) throw new Error(`solid3d: the eye is ${shown(eye)} and the target is ${shown(target)}. Give points [x, y, z]`)
    if (Math.hypot(...sub(target, eye)) < 1e-9) throw new Error(`solid3d: the eye and the target are at one place, [${eye.join(', ')}], so the camera looks nowhere. Move one of them`)
    const forward = unit(sub(target, eye))
    let right = cross(forward, [0, 0, 1])
    if (Math.hypot(...right) < 1e-6) right = [1, 0, 0]
    right = unit(right)
    let up = cross(right, forward)
    if (roll) {
        const c = Math.cos(roll), s = Math.sin(roll), r = right, u = up
        right = [r[0] * c + u[0] * s, r[1] * c + u[1] * s, r[2] * c + u[2] * s]
        up = [u[0] * c - r[0] * s, u[1] * c - r[1] * s, u[2] * c - r[2] * s]
    }
    const [cx, cy] = read(options.center ?? ([0, 0] as Vec), time), lens = read(options.lens ?? 1680, time)
    if (!(lens > 0) || !Number.isFinite(lens)) throw new Error(`solid3d: the lens is ${shown(lens)}. Give its length in stage pixels, such as 1680`)
    return { eye, right, up, forward, lens, cx, cy, near: Math.min(NEAR, Math.hypot(...sub(target, eye)) * 0.1) }
}

/** The parts of a tree with their place in the scene. `there` keeps, for each part of the tree, that it is there. */
function collect(parts: readonly Part3D[], m: Pose3D, shutter: number, time: number, out: Placed[], there: boolean[]): void {
    for (const part of parts) {
        const here = read(part.visible, time)
        there.push(here)
        if (!here) continue
        const own = read(part.pose, time), at = own === STILL ? m : mulPose(m, own), open = part.shutter ?? shutter
        if (part.mesh && part.material) {
            const many = part instanceof Instances3D, { mesh, material } = part, surface = materialOf(material, time, mesh.closed, many ? 'own' : mesh.c ? 'each' : false)
            out.push({ mesh, surface, casts: material.shadow !== false && surface.catcher === null && !surface.clear, m: at, many: many ? manyOf(part, at, surface, linear(read(material.color, time)), time) : null, shutter: open })
        }
        collect(part.parts, at, open, time, out, there)
    }
}

/** All that the picture of a frame needs. The film can be at another time, or have another look, when someone reads the pixels. */
export interface Shot {
    g: Geometry
    /** The list as it was filled at the time of the frame, with the points of all parts, and the parts that are drawn. */
    source: Geometry; has: (index: number) => boolean
    view: View; parts: Placed[]; x0: number; y0: number; w: number; h: number; detail: number; smooth: number; time: number; light: FrameLight; soft: number; corners: { strength: number; reach: number }; exposure: number; film: boolean; motion: Motion | null; mirror: Side | null
}

/** What a frame of solids shows, and where. */
function prepare(list: readonly Part3D[], options: Solid3DOptions, width: number, height: number, time: number): Shot | null {
    const view = viewOf(options, time), parts: Placed[] = [], there: boolean[] = [], shutter = checkShutter('solid3d', options.shutter ?? 0), detail = options.detail ?? 2
    collect(list, STILL, shutter, time, parts, there)
    const light = lightOf(options, view, time), film = toneOf(options) === 'film', exposure = read(options.exposure ?? 1, time)
    if (parts.length === 0) return null
    const g = take()
    g.blurs = false
    g.fill(parts, view)
    // The list has its points. A mesh that changes has others at another time, so this comes after it.
    const motion = motionOf({ list, shutter, time, view, viewAt: (at) => viewOf(options, at), parts, shown: there, base: (part) => linear(read(part.material!.color, time)) }, width, height, detail)
    // Only the part of the picture that has something on it.
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
    for (let t = 0; t < g.triangles * 3; t++) {
        const o = g.tri[t]! * 4, x = g.s[o]!, y = g.s[o + 1]!
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
    }
    for (const part of parts) {
        if (!part.many) continue
        const [left, top, right, bottom] = spread(part, view)
        x0 = Math.min(x0, left); x1 = Math.max(x1, right); y0 = Math.min(y0, top); y1 = Math.max(y1, bottom)
    }
    // A thing can be off the picture now and on it while the shutter is open.
    const far = motion ? Math.max(...motion.far) / detail : 0
    x0 = Math.max(Math.floor(x0 - far) - 1, -Math.ceil(width / 2)); x1 = Math.min(Math.ceil(x1 + far) + 1, Math.ceil(width / 2))
    y0 = Math.max(Math.floor(y0 - far) - 1, -Math.ceil(height / 2)); y1 = Math.min(Math.ceil(y1 + far) + 1, Math.ceil(height / 2))
    if (!(x1 > x0) || !(y1 > y0)) {
        give(g)
        return null
    }
    return {
        g, source: g, has: () => true, view, parts, x0, y0, w: Math.max(1, Math.round((x1 - x0) * detail)), h: Math.max(1, Math.round((y1 - y0) * detail)), detail, smooth: Math.max(1, Math.round(options.smooth ?? 2)),
        time, light, soft: Math.max(0, options.soft ?? 0.03), corners: cornersOf(options.corners), exposure, film, motion, mirror: mirrorOf(parts, view),
    }
}

/**
 * Draw parts at a time. The place of the picture is in stage pixels from the node. The pixels are made when someone
 * reads them, so a film that compiles or a check that looks at places does not wait for them.
 */
export function drawSolids(list: readonly Part3D[], options: Solid3DOptions, width: number, height: number, time: number): Picture3D | null {
    let shot = prepare(list, options, width, height, time)
    if (!shot) return null
    const { x0, y0, w, h, detail } = shot
    let data: Uint8ClampedArray | null = null
    const pixels: PixelImage = {
        width: w, height: h,
        get data() {
            if (!data) {
                data = paintSolids(shot!)
                give(shot!.g)
                shot = null
            }
            return data
        },
    }
    return { pixels, x: x0, y: y0, width: w / detail, height: h / detail }
}

function paintSolids(shot: Shot): Uint8ClampedArray {
    const { w, h, exposure, film } = shot, { flat } = drawLight(shot, main), data = new Uint8ClampedArray(w * h * 4), out = new Float32Array(4)
    const { table, steps, most } = screenOf(film, isLit(shot)), full = steps / most
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4, a = flat[o + 3]!
        if (a <= 0.001) continue
        for (let c = 0; c < 3; c++) out[c] = flat[o + c]! / a * exposure
        if (!film) shoulder(out)
        // A pattern of thresholds in place of rounding, so that a smooth side of a thing has no lines.
        const t = ((x * 7 + y * 11) % 16 * 4 + ((x * 5 + y * 3) % 4)) & 63
        for (let c = 0; c < 3; c++) data[o + c] = (table[Math.min(steps, Math.max(0, out[c]! * full)) | 0]! + t) >> 6
        data[o + 3] = Math.min(255, Math.round(a * 255))
    }
    main.next()
    mirrored.next()
    return data
}

/** The scene has lamps, a mirror or many small things: very bright things in the dark. Its edges and its dark need more care than a thing in the sun. */
const isLit = ({ light, mirror, parts }: Shot) => light.lamps.length > 0 || mirror !== null || parts.some((part) => part.many !== null)

/** The light of each pixel of a frame, four numbers each, in plain light times how much of the pixel is covered. */
function drawLight(shot: Shot, pool: Pool, known: Light | null = null): { flat: Float32Array; z: Float32Array; W: number; front: Front | null } {
    const { g, view, parts, x0, y0, w, h, detail, smooth, time, corners: { strength, reach }, exposure, motion, has } = shot
    const W = w * smooth, H = h * smooth, k = detail * smooth, mats = parts.map((part) => part.surface)
    // What moves in the scene comes later. A camera that moves sees the picture of the rest from other places.
    const apart = (index: number) => motion !== null && motion.moves[index]! && (motion.inScene[index]! || mats[index]!.clear !== undefined)
    const z = pool.float('depth', W * H).fill(0, 0, W * H), id = pool.int('id', W * H).fill(-1, 0, W * H)
    const clearOnes: number[] = [], movers: number[] = []
    for (let t = 0; t < g.triangles; t++) {
        const index = g.part[t]!
        if (apart(index)) { movers.push(t); continue }
        if (mats[index]!.clear) { clearOnes.push(t); continue }
        rasterize(g, t, x0, y0, k, W, H, z, id)
    }
    if (parts.some((part, index) => part.many && has(index) && !apart(index))) {
        const to = { x0, y0, k, W, H, z, id, hidden: new Hidden(z, W, H) }
        parts.forEach((part, index) => { if (part.many && has(index) && !apart(index)) drawMany(g, part, index, view, to, clearOnes) })
    }
    const light = known ?? lightIn(shot, pool, id, W, H, clearOnes, movers), shader = new Shader(g, view, mats, light, x0, y0, 1 / detail)
    if (shot.mirror && !known) shader.mirror = mirrorIn(shot, shot.mirror, light, id, W)
    // The dark of a corner is soft, so half of the pixels are enough for it in a sharp picture, or where it reaches far.
    const coarse = detail >= 2 || reach * view.lens * detail * meanOf(z, W, H) > 10 ? 2 : 1, cw = Math.ceil(w / coarse), ch = Math.ceil(h / coarse)
    const corner = strength > 0 ? corners(pool, z, W, cw, ch, smooth * coarse, view.lens * detail / coarse, strength, reach, W * H, (d) => {
        // What moves slowly darkens corners where it is at the time of the frame. What is fast is nowhere long enough.
        const own = detail / coarse, none = movers.length > 0 ? pool.int('corner id', cw * ch) : null
        for (const t of movers) if (!mats[g.part[t]!]!.clear && motion!.far[g.part[t]!]! < SLOW) rasterize(g, t, x0 + 0.5 / k - 0.5 / own, y0 + 0.5 / k - 0.5 / own, own, cw, ch, d, none!)
    }) : null
    const depths = corner && coarse === 2 && detail < 2 ? pool.float('near', cw * ch) : null
    const sunny = new Blocks(pool, 'sun', w, h), sunIs = light.shade || light.moving ? sunny.fill(g, z, id, W, smooth, shader.p, (t, x, y) => shader.sunLit(t, x, y)) : null
    const bright = isLit(shot)
    const lampLit = light.lampShade ? lampPicture(pool, shader, g, z, id, W, w, h, smooth) : null
    const out = new Float32Array(8), samples = smooth * smooth
    const flat = pool.float('flat', w * h * 4).fill(0, 0, w * h * 4)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const kinds = kindsAt(id, W, x, y, smooth)
        if (kinds === 0) continue
        const o = (y * w + x) * 4
        shader.open[0] = corner ? coarse === 2 && detail < 2 ? openAt(corner, depths!, cw, ch, x, y, z[y * smooth * W + x * smooth]!) : corner[((y / coarse) | 0) * cw + ((x / coarse) | 0)]! : 1
        let share = 0, covered = 0
        for (let m = 0; m < kinds; m++) {
            const t = kindOf[m]!, weight = kindCount[m]! / samples
            if (sunIs) shader.known = sunIs.at(x, y, g.part[t]!, z, W, smooth)
            if (lampLit) { shader.lit = m === 0 ? lampLit[y * w + x]! : -1; shader.turn = (x & 3) * 4 + (y & 3) }
            shader.at(t, x, y, kinds === 1 && weight === 1, out)
            // A very bright thing counts less at its edge. With its full light, the edge would be as bright as the thing, and have steps.
            const a = out[3]! * weight, k = bright && kinds > 1 ? a / (1 + Math.max(out[0]!, out[1]!, out[2]!) * exposure) : a
            flat[o]! += out[0]! * k; flat[o + 1]! += out[1]! * k; flat[o + 2]! += out[2]! * k; flat[o + 3]! += a
            share += k; covered += a
        }
        if (share !== covered && share > 0) { const k = covered / share; flat[o]! *= k; flat[o + 1]! *= k; flat[o + 2]! *= k }
    }
    shader.lit = shader.known = -1
    const front = motion ? drawMoving(shot, pool, known ? shot.mirror : null, light, mats, { flat, z, id, W, g, shader, corner, coarse, cw }, known !== null || clearOnes.length > 0) : null
    // Clear parts lie over the finished picture, from far to near.
    if (clearOnes.length > 0) drawClear(g, clearOnes, x0, y0, detail, smooth, w, h, W, z, mats, shader, time, flat, out, front)
    if (front?.clear) over(front.clear, flat, w * h)
    return { flat, z, W, front }
}

/** What a mirror shows, where the picture has it. */
function mirrorIn(shot: Shot, side: Side, light: Light, id: Int32Array, W: number): Mirror | null {
    const { parts, x0, y0, w, h, detail, smooth, g, motion } = shot, has = parts.map((part) => part.surface.mirror > 0)
    let left = w, right = 0, top = h, bottom = 0, rough = 0
    const reach = (x: number, y: number) => { if (x < left) left = x; if (x > right) right = x; if (y < top) top = y; if (y > bottom) bottom = y }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const t = id[y * smooth * W + x * smooth]!; if (t >= 0 && has[g.part[t]!]) reach(x, y) }
    // A mirror that moves in the scene is not in the list of what is still.
    if (motion) for (let t = 0; t < g.triangles; t++) if (has[g.part[t]!] && motion.moves[g.part[t]!] && motion.inScene[g.part[t]!]) for (let j = 0; j < 3; j++) { const o = g.tri[t * 3 + j]! * 4; reach(Math.max(0, Math.min(w - 1, Math.floor((g.s[o]! - x0) * detail))), Math.max(0, Math.min(h - 1, Math.floor((g.s[o + 1]! - y0) * detail)))) }
    if (right < left) return null
    parts.forEach((part) => { if (part.surface.mirror > 0) rough = Math.max(rough, part.surface.rough) })
    // A soft mirror needs half of the pixels.
    const own = rough < 0.1 ? detail : detail / 2, pad = 4, sx = x0 + (left - pad) / detail, sy = y0 + (top - pad) / detail, mw = Math.ceil((right - left + 1 + pad * 2) / detail * own), mh = Math.ceil((bottom - top + 1 + pad * 2) / detail * own)
    const view = behind(shot.view, side), things = take(), shown = (index: number) => !has[index] && parts[index]!.surface.catcher === null
    things.blurs = false
    things.fillFrom(shot.source, parts, view, side, () => null, () => null, shown)
    const turned = motion && { ...motion, at: motion.at.map((moment) => ({ ...moment, view: behind(moment.view, side) })) }
    const { flat, z, W: MW, front } = drawLight({ ...shot, g: things, has: shown, view, x0: sx, y0: sy, w: mw, h: mh, detail: own, smooth: 2, corners: { strength: 0, reach: 0 }, motion: turned, mirror: side }, mirrored, light)
    // The nearest thing of each pixel, or what is clear where there is nothing else.
    const near = mirrored.float('mirror near', mw * mh), clear = mirrored.float('mirror clear', mw * mh).fill(0, 0, mw * mh), none = mirrored.int('mirror none', mw * mh)
    for (let t = 0; t < things.triangles; t++) if (parts[things.part[t]!]!.surface.clear) rasterize(things, t, sx, sy, own, mw, mh, clear, none)
    for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) { const o = y * 2 * MW + x * 2; near[y * mw + x] = Math.max(z[o]!, z[o + 1]!, z[o + MW]!, z[o + MW + 1]!, front ? front.near[y * mw + x]! : 0) || clear[y * mw + x]! }
    give(things)
    // The side of a thing has a part of a pixel, and no distance in the middle of it.
    for (let q = 0; q < mw * mh; q++) if (near[q] === 0 && flat[q * 4 + 3]! > 0) near[q] = near[q - 1] || near[q + 1] || near[q - mw] || near[q + mw] || 0
    return roughMirror(mirrored, { data: flat, x0: sx, y0: sy, w: mw, h: mh, detail: own }, near, view, side, rough)
}

/** The light of a frame, with the shadows of what is seen. */
function lightIn({ g, source, parts, x0, y0, detail, smooth, time, light: frame, soft, motion }: Shot, pool: Pool, id: Int32Array, W: number, H: number, clearOnes: readonly number[], movers: readonly number[]): Light {
    // A part of the points that are seen says what the shadow map must cover.
    const step = 6 * smooth, k = detail * smooth, room = (Math.ceil(W / step) + 1) * (Math.ceil(H / step) + 1) * 3, seen = pool.float('seen', room + Math.min(movers.length, 20000) * 3)
    let count = 0
    for (let y = step >> 1; y < H; y += step) for (let x = step >> 1; x < W; x += step) {
        const t = id[y * W + x]!
        if (t >= 0) { pointAt(g, t, x0 + (x + 0.5) / k, y0 + (y + 0.5) / k, seen, count * 3); count++ }
    }
    const corner = (t: number, j: number) => { const q = g.tri[t * 3 + j]! * 3; seen[count * 3] = g.x[q]!; seen[count * 3 + 1] = g.x[q + 1]!; seen[count * 3 + 2] = g.x[q + 2]!; count++ }
    for (const t of clearOnes) for (let j = 0; j < 3 && (count + 1) * 3 <= room; j++) corner(t, j)
    for (let n = 0, every = Math.max(1, Math.ceil(movers.length / 20000)); n < movers.length && (count + 1) * 3 <= seen.length; n += every) corner(movers[n]!, 0)
    const moves = (index: number) => motion !== null && motion.inScene[index]! && motion.moves[index]!, caster = (part: Placed, index: number): Caster => ({ points: source.x, at: (source.start[index] ?? 0) * 3, turn: null, mesh: part.mesh, many: part.many, glow: part.surface.glow })
    const still = parts.map(caster).filter((_, index) => parts[index]!.casts && !moves(index)), lamp = frame.lamps.find(({ shadow }) => shadow)
    let moving: MovingShadow | null = null
    if (motion && parts.some((part, index) => part.casts && moves(index))) {
        /** What moves, at a share of the time that the shutter is open. Between two moments, a place is in a line. */
        const { at, most } = motion, setAt = (f: number) => parts.flatMap((part, index): Caster[] => {
            if (!part.casts || !moves(index)) return []
            const k = Math.min(at.length - 2, Math.floor(f * (at.length - 1))), part1 = f * (at.length - 1) - k, near = at[part1 < 0.5 ? k : k + 1]!, shape = near.live[index], m = new Float64Array(12)
            if (part.many) return [{ ...caster(part, index), many: near.many[index]! }]
            if (shape) return [{ ...caster(part, index), points: shape.p, at: 0, turn: near.m[index]! }]
            undo(part.m, 0, at[k]!.m[index]!.map((v, n) => v + (at[k + 1]!.m[index]![n]! - v) * part1), 0, m)
            return [{ ...caster(part, index), turn: m }]
        })
        const maps = shadowMaps(pool, Array.from({ length: most }, (_, k) => setAt((k + 0.5) / most)), frame.to, seen, count, soft, ' moving', 640), times = Math.min(64, Math.max(most, Math.ceil(Math.max(...motion.far) / 6)))
        if (maps) moving = movingShadow(pool, maps, parts.some((part, index) => part.many && part.casts && moves(index)) ? null : Array.from({ length: times }, (_, k) => setAt((k + 0.5) / times)))
    }
    const shade = shadowMaps(pool, [still], frame.to, seen, count, soft)
    return new Light(frame, shade && shade[0]!, moving, lamp ? lampMap(pool, parts.map(caster).filter((_, index) => parts[index]!.casts), lamp, seen, count) : null, soft, time)
}

function toneOf({ tone = 'plain' }: Solid3DOptions): 'plain' | 'film' {
    if (tone === 'plain' || tone === 'film') return tone
    throw new Error(`solid3d: the tone is ${shown(tone)}. Give 'plain' for the colors as you give them, or 'film' for the contrast of a film`)
}
const cornersOf = (value: Solid3DOptions['corners']) => (typeof value === 'object' ? { strength: value.strength ?? 0.6, reach: value.reach ?? 0.2 } : { strength: value ?? 0.6, reach: 0.2 })
