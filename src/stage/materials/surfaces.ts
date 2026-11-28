import { cellAt, cellTiles, clamp, cloudTile, fiberTile, grainTile, hash, lumpTile, mix, pick, rise, sample, smooth } from './noise'
import { cracksOver, strokesOver } from './marks'
import type { Maps, Surface } from './surface'

export type Rgb = readonly [number, number, number]

/** What each surface is made from. */
export interface SurfacePlan {
    readonly width: number
    readonly height: number
    readonly seed: number
    readonly color: Rgb
    readonly relief: number
    readonly age: number
    readonly grain: number
}

type Texel = (x: number, y: number, at: number, maps: Maps) => void

/** A surface from a function of one texel, and from what changes slowly along a row. */
function surface(plan: SurfacePlan, traits: { relief: number; crease: number; shiny?: boolean; polish?: number; brushed?: boolean; soft?: number }, texel: (slow: (f: (x: number, y: number) => number) => () => number) => { texel: Texel }): Surface {
    const slows: { f: (x: number, y: number) => number; value: number; change: number }[] = []
    const made = texel((f) => {
        const slow = { f, value: 0, change: 0 }
        slows.push(slow)
        return () => slow.value
    })
    return {
        width: plan.width, height: plan.height, relief: traits.relief, crease: traits.crease, shiny: traits.shiny ?? false, polish: traits.polish ?? 0, brushed: traits.brushed ?? false, soft: traits.soft ?? 0,
        paint(maps, x0, y0, step) {
            // The steps start at the same places in each piece of the surface, so two pieces meet with no seam.
            const first = Math.round((x0 + plan.width / 2) / step - 0.5)
            for (let j = 0; j < maps.height; j++) {
                const y = y0 + j * step
                for (let i = 0, at = j * maps.width; i < maps.width; i++, at++) {
                    const x = x0 + i * step
                    // Eight texels share one step of what changes slowly.
                    const part = (first + i) & 7
                    for (const slow of slows) {
                        if (i === 0 || part === 0) {
                            const here = slow.f(x - part * step, y)
                            slow.change = (slow.f(x + (8 - part) * step, y) - here) / 8
                            slow.value = here + slow.change * part
                        } else slow.value += slow.change
                    }
                    made.texel(x, y, at, maps)
                }
            }
        },
    }
}

const put = (maps: Maps, at: number, z: number, r: number, g: number, b: number): void => {
    maps.depth[at] = z
    const c = at * 3
    maps.color[c] = r
    maps.color[c + 1] = g
    maps.color[c + 2] = b
}

/** Where the noise of a seed starts, so that two seeds are two places of one endless material. */
const start = (seed: number): [number, number] => [Math.floor(hash(seed, 1, 5) * 4096), Math.floor(hash(seed, 2, 5) * 4096)]

/** Noise from octaves that each turn by the angle of a 3-4-5 triangle, so that no grid shows in its large features. */
function turned(x: number, y: number, seed: number, octaves: number): number {
    let sum = 0, gain = 0.6, u = x, v = y
    for (let k = 0; k < octaves; k++) {
        sum += smooth(u + k * 17.3, v - k * 9.1, seed + k * 5) * gain
        const next = (u * 0.8 - v * 0.6) * 2.03
        v = (u * 0.6 + v * 0.8) * 2.03
        u = next
        gain *= 0.56
    }
    return sum
}

/** The panels of the form that concrete was cast in, and the two ties at each side that held them. */
const PANEL = { width: 852, height: 426, tieX: 290, tieY: 119, tie: 10.5 } as const

/** Concrete as a smooth form left it: sand, small holes of air, the joints of the panels, and the holes of the ties. */
export function concreteSurface(plan: SurfacePlan): Surface {
    const grain = grainTile(), cloud = cloudTile(), lump = lumpTile(), cells = cellTiles()
    const [ox, oy] = start(plan.seed), [r0, g0, b0] = plan.color, f = 1 / plan.grain, { relief, age, seed } = plan
    // A small piece is a cast of its own, with no form to see.
    const formed = plan.width >= 700 && plan.height >= 420
    const px = formed ? (hash(seed, 1, 31) - 0.5) * PANEL.width : 0, py = formed ? (hash(seed, 2, 31) - 0.5) * PANEL.height * 0.6 : 0
    return surface(plan, { relief: (formed ? 12 : 5) * relief, crease: 6 }, (slow) => {
        const broad = slow((x, y) => turned(x * 0.0023 + ox, y * 0.0023 + oy, 1, 4))
        const patch = slow((x, y) => turned(x * 0.0062 + oy, y * 0.0062 + ox, 40, 4))
        const swarmAt = slow((x, y) => turned(x * 0.0072 + oy, y * 0.0072 + ox, 80, 2))
        // Water runs down the face from the joints and the ties, in streaks that are narrow and long.
        const run = slow((x, y) => smooth(x * 0.031 + ox + smooth(y * 0.004, x * 0.002, 7) * 0.5, y * 0.0013 + oy, 3) + smooth(x * 0.083 + ox, y * 0.0022, 7) * 0.5)
        return { texel(x, y, at, maps) {
            const u = x + ox, v = y + oy
            const ru = u * 0.8 - v * 0.6, rv = u * 0.6 + v * 0.8
            const clouds = sample(cloud, ru * 0.9, rv * 0.9), fine = sample(cloud, rv * 2.3 + 90, ru * 2.3), lumps = sample(lump, u * 0.3, v * 0.3)
            const g0n = sample(grain, u * 1.9 * f + 13, v * 1.9 * f), g1 = sample(grain, u * 1.35 * f, v * 1.35 * f + 71), g2 = sample(grain, u * 0.72 * f + 50, v * 0.72 * f + 90)
            const swarm = clamp(swarmAt() * 0.8 + 0.34)
            // Bubbles come in swarms. Each hole has its own edge.
            const wx = u * 0.62 + lumps * 1.3 + g2 * 0.35, wy = v * 0.62 + clouds * 1.4
            const which = cellAt(cells, wx, wy, 1)
            const size = which < 0.02 + 0.11 * swarm * swarm + 0.03 * age ? 0.04 + 0.24 * which * which * 40 * swarm : 0
            const near = size > 0 ? sample(cells.near, wx, wy) : 1
            const hole = size > 0 ? rise(size + 0.035, size * 0.35, near + g2 * 0.03) * rise(0, 0.07, sample(cells.next, wx, wy) - near) : 0
            const wx2 = u * 1.9 + 70 + lumps, wy2 = v * 1.9 + 20
            const pin = cellAt(cells, wx2, wy2, 2) < 0.04 + 0.16 * swarm ? rise(0.2, 0.05, sample(cells.near, wx2, wy2) + g1 * 0.05) : 0
            let z = clouds * 0.16 + lumps * 0.07 + g2 * 0.12 + g1 * 0.14 + g0n * 0.1 - pin * 0.8 - hole * (1.6 + size * 10)
            // Sand and cement: a dry grain of light and dark, and almost no color.
            let tone = 1 + broad() * 0.028 + patch() * 0.034 + clouds * 0.014 + fine * 0.024 + g2 * 0.026 + g1 * 0.04 + g0n * 0.045 - hole * 0.22 - pin * 0.15
            const dark = rise(0.82, 1.2, g1 * 0.7 + g0n * 0.6)
            tone -= dark * 0.09
            let wet = 0
            if (formed) {
                const cu = (x - px) / PANEL.width, cv = (y - py) / PANEL.height, iu = Math.floor(cu), iv = Math.floor(cv)
                const lx = (cu - iu) * PANEL.width, ly = (cv - iv) * PANEL.height
                tone += (hash(iu, iv, seed + 5) - 0.5) * 0.045 + (ly / PANEL.height - 0.5) * 0.02
                // A joint: a little cement ran into it, and the two panels are not quite in one plane.
                const jx = lx < PANEL.width / 2 ? lx : lx - PANEL.width, jy = ly < PANEL.height / 2 ? ly : ly - PANEL.height
                const ragged = fine * 0.5 + g2 * 0.3 + lumps * 0.2, dx = Math.abs(jx + ragged), dy = Math.abs(jy + ragged)
                // Paste filled the joint in some places, and in others it broke out.
                const open = clamp(0.5 + patch() * 1.3 + clouds * 0.6 + lumps * 0.25, 0.12, 1)
                const gap = Math.max(rise(0.5 + open * 0.75, 0.25, dx), rise(0.5 + open * 0.75, 0.25, dy)) * open
                const fin = Math.max(rise(2.6, 1.5, dx) * rise(0.8, 1.5, dx), rise(2.6, 1.5, dy) * rise(0.8, 1.5, dy)) * rise(-0.1, 0.7, clouds + fine * 0.6)
                const leak = Math.max(rise(13, 0, dx), rise(13, 0, dy)) * rise(-0.3, 0.9, clouds * 0.7 + patch())
                z += (hash(iu, iv, seed + 6) - 0.5) * 0.9 - gap * 1.5 + fin * 0.55
                tone += fin * 0.03 - gap * 0.2 - leak * 0.05
                // The ties: a cone that held the form left a round hole.
                const tx = Math.abs(lx - PANEL.width / 2) - PANEL.tieX, ty = Math.abs(ly - PANEL.height / 2) - PANEL.tieY
                const d = Math.sqrt(tx * tx + ty * ty) + fine * 0.3 + g2 * 0.15
                if (d < PANEL.tie + 8) {
                    const cup = rise(PANEL.tie + 0.6, PANEL.tie - 2.2, d)
                    z -= cup * (8 + fine * 0.5)
                    tone -= cup * 0.12 + rise(PANEL.tie + 8, PANEL.tie, d) * (1 - cup) * 0.035 * (0.5 + age)
                }
                wet = rise(PANEL.height * 0.9, 0, ly) * 0.75 + (Math.abs(tx) < 9 && ty > 0 ? rise(150, 0, ty) * rise(9, 2, Math.abs(tx) + fine * 3) * 0.7 : 0)
            }
            const stain = age * (rise(0.1, 0.9, run() + fine * 0.12 + patch() * 0.5) * (0.2 + wet) * 0.15 + rise(0.15, 0.9, broad() * 1.2 + patch() * 0.6) * 0.07)
            tone -= stain
            put(maps, at, z * relief, r0 * tone, g0 * tone * (1 - stain * 0.04), b0 * tone * (1 - stain * 0.14))
        } }
    })
}

/** Plaster as a trowel left it: strokes that lie over each other, a fine grit, and hair cracks with the years. */
export function plasterSurface(plan: SurfacePlan): Surface {
    const grain = grainTile(), cloud = cloudTile(), lump = lumpTile()
    const [ox, oy] = start(plan.seed), [r0, g0, b0] = plan.color, f = 1 / plan.grain, { relief, age } = plan
    const area = plan.width * plan.height / (1920 * 1080)
    const strokes = strokesOver(plan.width, plan.height, plan.seed, { count: Math.ceil(105 * area) + 8, long: [240, 620], wide: [80, 200], lean: 1, bend: 110 })
    const cracks = cracksOver(plan.width, plan.height, plan.seed, Math.round(area * rise(0.2, 1, age) * 9), 1.4)
    return surface(plan, { relief: 4 * relief, crease: 9 }, (slow) => {
        const broad = slow((x, y) => smooth(x * 0.0016 + ox, y * 0.0019 + oy, 5))
        const damp = slow((x, y) => smooth(x * 0.0052 + oy, y * 0.0047 + ox, 6))
        return { texel(x, y, at, maps) {
            const u = x + ox, v = y + oy
            const clouds = sample(cloud, u * 0.4, v * 0.4), soft = sample(cloud, u * 1.3 + 40, v * 1.3), lumps = sample(lump, u * 0.24, v * 0.24)
            const g1 = sample(grain, u * 1.5 * f, v * 1.5 * f), g2 = sample(grain, u * 0.66 * f, v * 0.66 * f + 60)
            let lay = 0, tint = 0, streaks = 0, ridge = 0
            const near = strokes(x, y)
            for (let k = near.length - 1; k >= 0; k--) {
                const s = near[k]!
                const px = x - s.x, py = y - s.y, a = px * s.dx + py * s.dy
                const ends = s.long - Math.abs(a)
                if (ends < 0) continue
                const b = py * s.dx - px * s.dy - s.bend * a * a
                const inside = Math.min(s.wide - Math.abs(b), ends * 0.3) + soft * 4 + lumps * 2 + clouds * 9
                if (inside < 0) continue
                // The stroke on top hides the ones under it. Its edge is a small ridge of plaster that the blade pushed aside.
                const h = hash(s.id, 1, plan.seed + 3), g = hash(s.id, 2, plan.seed + 3)
                streaks = sample(grain, a * 0.03 + s.id * 31, b * 0.5) * 0.5 + sample(cloud, a * 0.1 + s.id * 57, b * 0.6 + s.id * 13) * 0.6
                lay = ((h - 0.5) * 0.8 + b / s.wide * (g - 0.5) * 1.8) * rise(0, 34, inside) + streaks * 0.34
                tint = (h - 0.5) * 0.02 + streaks * 0.011
                ridge = rise(9, 1, inside) * rise(0, 2, inside) * rise(-0.1, 0.6, soft * 0.7 + clouds * 0.6 + (b > 0 ? 0.3 : -0.35)) * (0.3 + g)
                break
            }
            let z = lay + ridge * 0.8 + clouds * 0.42 + lumps * 0.12 + soft * 0.1 + g2 * 0.1 + g1 * 0.11
            let tone = 1 + broad() * 0.04 + tint + ridge * 0.012 + clouds * 0.018 + g2 * 0.012 + g1 * 0.018
            const pit = rise(0.95, 1.35, -soft * 0.6 - g2 * 0.5 - lumps * 0.3)
            z -= pit * 0.9
            tone -= pit * 0.05
            if (age > 0.1) {
                const gap = rise(0, 0.6, cracks(x + lumps * 0.7, y + clouds))
                z -= gap * 1.3
                tone -= gap * 0.28 + rise(0.1, 0.9, clouds * 0.4 + damp() + broad() * 0.6) * 0.08 * age
            }
            put(maps, at, z * relief, r0 * tone, g0 * tone * (1 + (tone - 1) * 0.12), b0 * tone * (1 + (tone - 1) * 0.3))
        } }
    })
}

export type PaperStock = 'paper' | 'newsprint' | 'old-paper'

/** Paper: pulp that is not even, fibers, tooth, and what the years and a pocket did to it. */
export function paperSurface(plan: SurfacePlan, stock: PaperStock): Surface {
    const grain = grainTile(), cloud = cloudTile(), fiber = fiberTile(), cells = cellTiles()
    const [ox, oy] = start(plan.seed), [r0, g0, b0] = plan.color, f = 1 / plan.grain, { relief, age } = plan
    const news = stock === 'newsprint', old = stock === 'old-paper'
    const hw = plan.width / 2, hh = plan.height / 2
    // The folds of a sheet that was in an envelope or under an arm.
    const folds = old ? [{ down: false, at: -hh / 3 }, { down: false, at: hh / 2.6 }] : news ? [{ down: false, at: hh * 0.02 }, { down: true, at: -hw * 0.015 }] : []
    const spots = old ? Array.from({ length: 26 }, (_, i) => ({ x: (hash(i, 1, plan.seed + 61) - 0.5) * plan.width, y: (hash(i, 2, plan.seed + 61) - 0.5) * plan.height, r: 3 + 22 * hash(i, 3, plan.seed + 61) * hash(i, 4, plan.seed + 61), a: 0.15 + 0.5 * hash(i, 5, plan.seed + 61) })) : []
    return surface(plan, { relief: 2.4 * relief, crease: 4 }, (slow) => {
        const wave = slow((x, y) => smooth(x * 0.0031 + ox, y * 0.0026 + oy, 1) * 0.8 + smooth(x * 0.0083 + oy, y * 0.0075 + ox, 3) * 0.3)
        const tan = slow((x, y) => smooth(x * 0.0046 + ox, y * 0.0051 + oy, 2))
        return { texel(x, y, at, maps) {
            const u = x + ox, v = y + oy
            const form = sample(cloud, u * 0.9 * f, v * 0.9 * f), soft = sample(cloud, u * 0.26 + 200, v * 0.26 + 110)
            const fine = sample(fiber, u * 1.35 * f, v * 1.35 * f), long = sample(fiber, u * 0.62 * f + 260, v * 0.62 * f + 70)
            const g1 = sample(grain, u * 1.5 * f, v * 1.5 * f), g2 = sample(grain, u * 0.62 * f + 12, v * 0.62 * f + 300)
            let z = (form * 0.12 + fine * 0.11 + long * 0.1 + g1 * 0.12 + g2 * 0.12) * (news ? 0.36 : old ? 0.7 : 0.62) + wave() * (old ? 6 : news ? 3.4 : 1.6)
            const coarse = news ? 1.7 : old ? 1.35 : 1
            let tone = 1 + (form * 0.011 + fine * 0.008 + long * 0.007 + g1 * 0.013 + g2 * 0.007) * coarse
            let stain = 0
            if (news) {
                // Bits of wood and old ink, and the print of the other side.
                const bit = rise(0.86, 1.3, -long * 0.8 - fine * 0.35), speck = pick(cells.which, u * 2.4, v * 2.4) > 0.95 ? rise(0.2, 0.06, sample(cells.near, u * 2.4, v * 2.4) + g1 * 0.06) : 0
                tone -= bit * 0.075 + speck * 0.12
                stain += 0.1 * rise(-0.2, 0.9, soft) * age
            }
            let edge = 0
            if (old || news) {
                const ex = hw - Math.abs(x), ey = hh - Math.abs(y), corner = 1 / (1 + (ex * ex + ey * ey) / 12000)
                const toEdge = Math.min(ex, ey) + soft * 24 + form * 9 + tan() * 30 - corner * 22
                // Air gets in from the edge: fast at first, and then slowly.
                const far = 1 / (1 + (toEdge > 0 ? toEdge : 0) / (news ? 13 : 30))
                edge = far * far
                stain += edge * (news ? 0.2 : 0.5) * (0.35 + age) * clamp(0.8 + soft * 0.5 + form * 0.3)
            }
            if (old) {
                stain += (rise(-0.5, 1, tan() + soft * 0.35) * 0.17 + rise(-0.3, 1.1, form + soft * 0.6) * 0.09 + rise(0.5, 1.2, soft * 0.5 + form * 0.6 - fine * 0.2) * 0.12) * age
                for (const spot of spots) {
                    const dx = x - spot.x, dy = y - spot.y
                    if (dx > 50 || dx < -50 || dy > 50 || dy < -50) continue
                    const d = Math.sqrt(dx * dx + dy * dy) + form * 3 + g2 * 1.6
                    stain += rise(spot.r, spot.r * 0.2, d) * spot.a * age * 0.5
                }
            }
            for (const fold of folds) {
                const d = (fold.down ? x : y) - fold.at + smooth((fold.down ? y : x) * 0.01, fold.at, 6) * 2.4 + form * 0.5
                const off = Math.abs(d)
                if (off < 60) {
                    const hard = rise(1.7, 0.2, off) * rise(-0.5, 0.6, soft + form * 0.5)
                    z += (fold.down ? -1 : 1) * (1 - off / 60) * (1 - off / 60) * 2.3
                    // The fold broke the surface, so it is pale and worn.
                    tone += hard * 0.05 * (1 + g2 * 0.6) - rise(14, 2, off) * 0.012
                    stain += rise(9, 1, off) * 0.06 * age
                }
            }
            stain = clamp(stain)
            z += edge * g2 * 0.1
            put(maps, at, z * relief, r0 * tone * (1 - stain * 0.38), g0 * tone * (1 - stain * 0.58), b0 * tone * (1 - stain * 0.86))
        } }
    })
}

/** Boards of sawn wood: rings that the saw cut at a slant, pores, knots, and a joint between two boards. */
export function woodSurface(plan: SurfacePlan): Surface {
    const grain = grainTile(), cloud = cloudTile(), cells = cellTiles()
    const [r0, g0, b0] = plan.color, f = 1 / plan.grain, { relief, age, seed } = plan
    const count = Math.max(1, Math.round(plan.height / 190)), tall = plan.height / count
    interface Board { top: number; u: number; v: number; pith: number; slant: number; off: number; ring: number; tone: number; warm: number; knots: { x: number; y: number; r: number }[] }
    const boards: Board[] = Array.from({ length: count }, (_, n) => {
        const h = (k: number) => hash(n, k, seed + 700)
        const knots = h(9) > 0.62 ? [{ x: (h(10) - 0.5) * plan.width * 0.85, y: (h(11) - 0.5) * tall * 0.45, r: 6 + 9 * h(12) }] : []
        return { top: -plan.height / 2 + n * tall, u: h(1) * 4096, v: h(2) * 4096, pith: (h(3) - 0.5) * tall * 1.7, slant: (h(4) - 0.5) * 0.15, off: 26 + 120 * h(5), ring: 6.5 + 6 * h(6), tone: 0.9 + 0.17 * h(7), warm: (h(8) - 0.5) * 0.05, knots }
    })
    const boardAt = (y: number): Board => boards[clamp(Math.floor((y + plan.height / 2) / tall), 0, count - 1)]!
    return surface(plan, { relief: 3 * relief, crease: 4, shiny: true, polish: 4 }, (slow) => {
        const bow = slow((x, y) => { const b = boardAt(y); return smooth(x * 0.0016 + b.u, b.v + y * 0.004, 1) * 30 + smooth(x * 0.0047 + b.u, y * 0.011 + b.v, 2) * 10 + smooth(x * 0.016 + b.u, y * 0.03 + b.v, 3) * 1.6 })
        const wave = slow((x, y) => smooth(x * 0.0042, y * 0.016, 5))
        const curl = slow((x, y) => { const b = boardAt(y); return smooth(x * 0.021 + b.u, y * 0.004 + b.v, 8) })
        return { texel(x, y, at, maps) {
            const n = clamp(Math.floor((y + plan.height / 2) / tall), 0, count - 1), b = boards[n]!
            const ly = y - b.top - tall / 2
            const u = x + b.u, v = y + b.v
            let across = ly - b.pith + bow(), core = 0, ringed = 0, shade = 0, dip = 0
            for (const k of b.knots) {
                const dx = (x - k.x) * 0.5, dy = ly - k.y, d2 = dx * dx + dy * dy, reach = k.r * k.r
                const d = Math.sqrt(d2)
                // The rings go around a knot: near to it, they follow its edge.
                const pull = reach * 5 / (reach * 5 + d2)
                dip += pull * pull * k.r * 3.2
                shade = Math.max(shade, rise(k.r * 4.5, k.r, d + sample(cloud, u * 0.3, v * 0.6) * k.r * 0.4))
                const edge = d + sample(cloud, u * 0.8, v * 0.8) * 1.6
                const inKnot = rise(k.r * 1.1, k.r * 0.85, edge)
                if (inKnot > core) { core = inKnot; ringed = edge }
            }
            const thread = sample(grain, u * 0.03 * f, v * 1.0 * f), thread2 = sample(grain, u * 0.011 * f + 90, v * 0.42 * f + 30), fine = sample(grain, u * 0.07 * f + 40, v * 1.85 * f + 200), hair = sample(grain, u * 0.016 * f + 7, v * 1.6 * f + 77)
            const lift = b.off + x * b.slant + dip
            const radius = Math.sqrt(across * across + lift * lift) + thread2 * 1.15 + thread * 0.75 + fine * 0.3
            const phase = radius / b.ring, ring = Math.floor(phase), t = phase - ring
            const strong = 0.45 + 0.75 * hash(ring, n, seed + 41)
            // Early wood is pale, late wood is dark, and then the next year starts at once.
            const late = rise(0.1, 0.9, t) * rise(1.02, 0.86, t) * strong
            const clouds = sample(cloud, u * 0.1, v * 0.36), patch = sample(cloud, u * 0.035 + 60, v * 0.12)
            // Pores: short dark lines along the grain, with more of them in the early wood.
            const px = u * 0.62 * f + thread2 * 2, py = v * 7.5 * f, vessel = cellAt(cells, px, py, 4) > 0.45 + late * 0.4 ? rise(0.42, 0.2, sample(cells.near, px, py)) : 0
            const pores = clamp(rise(0.5, 1.05, hair * 0.62 + fine * 0.55 - late * 0.3 + curl() * 0.12) * 0.8 + vessel * 0.5)
            let tone = b.tone * (1.05 - late * 0.21 + thread * 0.062 + thread2 * 0.05 + fine * 0.065 + hair * 0.06 + clouds * 0.04 + patch * 0.05 + curl() * 0.02 - pores * 0.22 - shade * 0.12 + wave() * 0.02)
            let red = 1 + b.warm + late * 0.05 + pores * 0.03 + shade * 0.04
            if (core > 0) {
                // The rings of a branch are some texels wide, and they are soft, so that they do not beat with the pixels.
                const turn = (ringed + sample(cloud, u * 0.5, v * 0.5) * 1.5) * 0.17, wave2 = Math.abs(turn - Math.floor(turn) - 0.5) * 2
                tone = mix(tone, b.tone * (0.55 + 0.1 * wave2 * wave2 * (3 - 2 * wave2) + thread * 0.04 + sample(cloud, u * 0.9, v * 0.9) * 0.08 - rise(3.5, 0, ringed) * 0.12), core)
                red += core * 0.1
            }
            // The sun takes the color out of wood, and the rain takes the soft wood away: it turns gray, and the grain stands out.
            const weather = age * age, gray = weather * clamp(0.84 + (hash(n, 13, seed) - 0.5) * 0.2 + patch * 0.1 + clouds * 0.1 - late * 0.06)
            const split = rise(1.06 - 0.28 * age, 1.22, thread2 * 0.95 + hair * 0.2 + curl() * 0.25) * rise(0.3, 0.9, age)
            let z = ((late - 0.5 * thread) * 0.9 * weather - split * 2.2) * relief + (thread * 0.1 + fine * 0.1 + hair * 0.08 + thread2 * 0.12 - pores * 0.32) * relief
            // The joint: an edge that a plane took off, and a gap with shade in it.
            const toJoint = Math.min(ly + tall / 2, tall / 2 - ly)
            const outer = (n === 0 && ly < 0) || (n === count - 1 && ly > 0)
            let gap = 0
            if (!outer && toJoint < 6) {
                const d = toJoint + thread2 * 0.3 + clouds * 0.15
                gap = rise(1.5, 0.5, d)
                z -= (1 - clamp((d - 1) / 3)) * (1 - clamp((d - 1) / 3)) * 1.2 * relief + gap * 2.4 * relief
                tone *= 1 - gap * 0.62
            }
            tone *= 1 - split * 0.5 + weather * (late * 0.1 - pores * 0.12)
            const wr = r0 * tone * red, wg = g0 * tone, wb = b0 * tone * (2 - red) * (1 - late * 0.06), level = (wr * 0.3 + wg * 0.59 + wb * 0.11) * 1.06
            put(maps, at, z, mix(wr, level * 1.01, gray), mix(wg, level * 0.975, gray), mix(wb, level * 0.91, gray))
            maps.shine![at] = clamp(0.14 + thread * 0.02 + curl() * 0.05 - pores * 0.1) * (1 - gap) * (1 - age * 0.6)
        } }
    })
}

/** Metal that was brushed from side to side. Its shine is a band across the lines. */
export function brushedSurface(plan: SurfacePlan): Surface {
    const grain = grainTile(), cloud = cloudTile()
    const [ox, oy] = start(plan.seed), [r0, g0, b0] = plan.color, f = 1 / plan.grain, { relief, age } = plan
    return surface(plan, { relief: 1.2 * relief, crease: 4, shiny: true, polish: 4, brushed: true }, (slow) => {
        const haze = slow((x, y) => smooth(x * 0.0017 + ox, y * 0.0011 + oy, 1))
        const smudge = slow((x, y) => smooth(x * 0.0051 + oy, y * 0.0056 + ox, 2))
        return { texel(x, y, at, maps) {
            const u = x + ox, v = y + oy
            const l1 = sample(grain, u * 0.0062 * f, v * 1.45 * f), l2 = sample(grain, u * 0.0023 * f + 70, v * 0.7 * f + 130), l3 = sample(grain, u * 0.0145 * f + 200, v * 1.9 * f + 10), l4 = sample(grain, u * 0.0011 * f + 310, v * 0.28 * f)
            const lines = l1 * 0.5 + l2 * 0.45 + l3 * 0.4 + l4 * 0.2
            const scratch = rise(0.78, 1.1, sample(grain, (u + v * 0.07) * 0.012 + 33, (v - u * 0.012) * 0.6 + 280)) * 0.8
            const clouds = sample(cloud, u * 0.16, v * 0.16)
            const rub = rise(0.1, 0.9, smudge() + clouds * 0.3) * age
            const tone = 1 + lines * 0.095 + haze() * 0.05 - scratch * 0.04 - rub * 0.06
            put(maps, at, (lines * 0.12 - scratch * 0.12) * relief, r0 * tone, g0 * tone, b0 * tone)
            maps.shine![at] = clamp(0.6 + lines * 0.26 + scratch * 0.1 - rub * 0.2, 0, 1.4)
        } }
    })
}

/** A chalk board: slate with the dust of the last lesson, as a felt left it. */
export function slateSurface(plan: SurfacePlan): Surface {
    const grain = grainTile(), cloud = cloudTile(), lump = lumpTile()
    const [ox, oy] = start(plan.seed), [r0, g0, b0] = plan.color, f = 1 / plan.grain, { relief, age } = plan
    const area = plan.width * plan.height / (1920 * 1080)
    const felt = strokesOver(plan.width, plan.height, plan.seed, { count: Math.ceil(70 * area) + 4, long: [360, 980], wide: [80, 124], lean: 0.6, bend: 260 })
    return surface(plan, { relief: 1.5 * relief, crease: 4, shiny: true, polish: 2 }, (slow) => {
        const dustAt = slow((x, y) => smooth(x * 0.0021 + oy, y * 0.0027 + ox, 2) * 0.7 + smooth(x * 0.0064 + ox, y * 0.0052, 3) * 0.35)
        return { texel(x, y, at, maps) {
            const u = x + ox, v = y + oy
            const g1 = sample(grain, u * 1.55 * f, v * 1.55 * f), g2 = sample(grain, u * 0.7 * f, v * 0.7 * f), clouds = sample(cloud, u * 0.5, v * 0.5), lumps = sample(lump, u * 0.35, v * 0.35)
            let dust = 0.36 + dustAt() * 0.3 + clouds * 0.07
            // Each pass of the felt takes some of the dust and lays some of it down in streaks.
            for (const s of felt(x, y)) {
                const px = x - s.x, py = y - s.y, a = px * s.dx + py * s.dy
                const ends = s.long - Math.abs(a)
                if (ends < 0) continue
                const b = py * s.dx - px * s.dy - s.bend * a * a
                const inside = s.wide - Math.abs(b) + clouds * 4
                if (inside < 0) continue
                const h = hash(s.id, 1, plan.seed + 3)
                const streak = sample(grain, a * 0.008 + s.id * 37, b * 0.34 + s.id * 19) * 0.55 + sample(cloud, a * 0.016 + s.id * 11, b * 0.5) * 0.5
                const hold = rise(0, 9, inside) * rise(0, 130, ends) * (0.5 + 0.3 * h)
                dust += ((0.06 + 0.62 * h * h) + streak * 0.34 * (0.4 + h) - dust) * hold
                // Dust piles up where the felt ends and turns.
                dust += rise(24, 4, ends) * rise(0, 16, inside) * 0.14 + rise(9, 1, inside) * rise(0, 130, ends) * 0.08 * h
            }
            dust = clamp(dust)
            // Chalk stays on the high grains of the stone.
            const held = dust * clamp(0.62 + g1 * 0.36 + g2 * 0.3 + clouds * 0.1, 0.1, 1.4)
            const amount = held * (0.2 + 0.5 * age)
            const tone = 1 + clouds * 0.06 + g1 * 0.06 + g2 * 0.05 + lumps * 0.02
            put(maps, at, (g1 * 0.11 + g2 * 0.1 + clouds * 0.08) * relief, mix(r0 * tone, 208, amount), mix(g0 * tone, 211, amount), mix(b0 * tone, 208, amount))
            maps.shine![at] = 0.06 * (1 - held)
        } }
    })
}

/** Leather: a skin of small pebbles with creases between them. */
export function leatherSurface(plan: SurfacePlan): Surface {
    const grain = grainTile(), cloud = cloudTile(), lump = lumpTile(), cells = cellTiles()
    const [ox, oy] = start(plan.seed), [r0, g0, b0] = plan.color, f = 1 / plan.grain, { relief, age } = plan
    return surface(plan, { relief: 3 * relief, crease: 4, shiny: true, polish: 3, soft: 0.16 }, (slow) => {
        const broad = slow((x, y) => smooth(x * 0.0024 + ox, y * 0.0028 + oy, 1))
        const stretch = slow((x, y) => smooth(x * 0.006 + oy, y * 0.006 + ox, 2))
        // The pebbles move and stretch as the skin of an animal does, so that no piece of it comes again.
        const driftX = slow((x, y) => turned(x * 0.0031 + ox, y * 0.0031 + oy, 120, 2) * 34), driftY = slow((x, y) => turned(x * 0.0031 + oy, y * 0.0031 + ox, 140, 2) * 34)
        return { texel(x, y, at, maps) {
            const u = x + ox, v = y + oy
            const wx = u * f + driftX() + sample(cloud, u * 0.35, v * 0.35) * 5, wy = v * f + driftY() + sample(cloud, u * 0.35 + 250, v * 0.35 + 90) * 5
            const k = 1.75
            const near = sample(cells.near, wx * k, wy * k * 1.12), next = sample(cells.next, wx * k, wy * k * 1.12), which = pick(cells.which, wx * k, wy * k * 1.12)
            const near2 = sample(cells.near, wx * 4.3 + 80, wy * 4.3 + 30), next2 = sample(cells.next, wx * 4.3 + 80, wy * 4.3 + 30)
            const rim = next - near, rim2 = next2 - near2
            const dome = clamp(rim / 0.62), pebble = dome * (2 - dome), small = rise(0.0, 0.4, rim2)
            const g1 = sample(grain, u * 1.5, v * 1.5), clouds = sample(cloud, u * 0.45, v * 0.45), lumps = sample(lump, u * 0.2, v * 0.2)
            const fold = rise(0.16, 0, Math.abs(smooth(u * 0.011 + clouds * 0.25, v * 0.0052 + clouds * 0.2, 9))) * rise(-0.1, 0.5, stretch() + age * 0.5 - 0.1)
            const z = pebble * 1.75 + small * 0.2 + which * 0.22 + g1 * 0.07 + clouds * 0.35 + lumps * 0.4 - fold * 1.1
            const tone = 0.84 + rise(0, 0.5, dome) * 0.16 + small * 0.035 + (which - 0.5) * 0.06 + clouds * 0.07 + broad() * 0.1 + g1 * 0.02 - fold * 0.14
            // What hands touch gets pale and warm.
            const rub = age * rise(0.1, 0.9, pebble * 0.55 + broad() * 0.6 + clouds * 0.2) * 0.3
            put(maps, at, z * relief, mix(r0 * tone, r0 * 1.3 + 16, rub), mix(g0 * tone, g0 * 1.3 + 14, rub), mix(b0 * tone, b0 * 1.22 + 10, rub))
            maps.shine![at] = (0.09 + 0.15 * pebble + 0.05 * small) * (1 - rub)
        } }
    })
}

/** Cloth of one thread over and one thread under. No two threads are alike, as in linen. */
export function fabricSurface(plan: SurfacePlan): Surface {
    const grain = grainTile(), cloud = cloudTile()
    const [ox, oy] = start(plan.seed), [r0, g0, b0] = plan.color, { relief, age } = plan
    const pitch = 4.6 * plan.grain
    return surface(plan, { relief: 2.4 * relief, crease: pitch * 0.7, soft: 0.2 }, (slow) => {
        const broad = slow((x, y) => smooth(x * 0.0021 + ox, y * 0.0024 + oy, 1))
        const driftX = slow((x, y) => smooth(x * 0.0035 + ox, y * 0.008 + oy, 2) * 5), driftY = slow((x, y) => smooth(x * 0.008 + oy, y * 0.0035 + ox, 3) * 5)
        return { texel(x, y, at, maps) {
            const u = (x + ox + driftX()) / pitch, v = (y + oy + driftY()) / pitch
            const iu = Math.floor(u), iv = Math.floor(v)
            const fu = u - iu - 0.5, fv = v - iv - 0.5
            const over = ((iu + iv) & 1) === 0
            // Where each thread is thick and where it is thin.
            const t1 = sample(grain, iu * 7.3, v * 0.16) + (hash(iu, 1, plan.seed + 8) - 0.5) * 0.9, t2 = sample(grain, u * 0.16 + 200, iv * 7.3) + (hash(iv, 2, plan.seed + 8) - 0.5) * 0.9
            const slub1 = rise(0.86, 1, hash(iu, 5, plan.seed)) * rise(0.1, 0.8, sample(cloud, iu * 11, v * 0.5)), slub2 = rise(0.8, 1, hash(iv, 6, plan.seed)) * rise(0.1, 0.8, sample(cloud, u * 0.5, iv * 11))
            const w1 = 0.46 + t1 * 0.035 + slub1 * 0.16, w2 = 0.46 + t2 * 0.035 + slub2 * 0.16
            const p1 = 1 - (fu * fu) / (w1 * w1), p2 = 1 - (fv * fv) / (w2 * w2)
            const lift1 = 1 - 4 * fv * fv, lift2 = 1 - 4 * fu * fu
            const h1 = p1 > 0 ? Math.sqrt(p1) * 0.75 + (over ? 0.85 : -0.5) * (0.25 + 0.75 * lift1) : -2
            const h2 = p2 > 0 ? Math.sqrt(p2) * 0.75 + (over ? -0.5 : 0.85) * (0.25 + 0.75 * lift2) : -2
            const warp = h1 > h2, top = warp ? h1 : h2
            // The twist of the thread: hairs that run at a slant along it.
            const twist = warp ? sample(grain, x * 0.85 + y * 0.4, y * 0.16 + iu * 13) : sample(grain, x * 0.16 + iv * 13, y * 0.85 + x * 0.4)
            const hair = sample(grain, x * 1.3, y * 1.3), clouds = sample(cloud, x * 0.3 + ox, y * 0.3 + oy)
            const thread = warp ? t1 : t2
            const deep = rise(0.1, -1, top)
            let tone = 1 + thread * 0.06 + (warp ? 0.015 : -0.02) + twist * 0.07 + hair * 0.04 + clouds * 0.04 + broad() * 0.05 - deep * 0.34
            tone -= age * rise(0, 1, clouds + broad()) * 0.12
            put(maps, at, (Math.max(top, -0.7) * 1.15 + twist * 0.16 + hair * 0.08) * relief * Math.sqrt(plan.grain), r0 * tone, g0 * tone, b0 * tone)
        } }
    })
}

/** Dry sand with the ripples of the wind: long on the side of the wind, and short on the other. */
export function sandSurface(plan: SurfacePlan): Surface {
    const grain = grainTile(), cloud = cloudTile(), lump = lumpTile()
    const [ox, oy] = start(plan.seed), [r0, g0, b0] = plan.color, f = 1 / plan.grain, { relief, age } = plan
    return surface(plan, { relief: 9 * relief, crease: 9, soft: 0.08 }, (slow) => {
        const bend = slow((x, y) => smooth(x * 0.0019 + ox, y * 0.0027 + oy, 1) * 1.25 + smooth(x * 0.0052 + oy, y * 0.0066 + ox, 2) * 0.34 + smooth(x * 0.017 + ox, y * 0.011, 6) * 0.06)
        const calm = slow((x, y) => smooth(x * 0.0021 + oy, y * 0.0023 + ox, 3))
        const dune = slow((x, y) => smooth(x * 0.0016 + ox, y * 0.0019 + oy, 4))
        return { texel(x, y, at, maps) {
            const u = x + ox, v = y + oy
            const s = (y * 0.95 + x * 0.2) / 54 + bend() * 1.15, year = Math.floor(s), t = s - year
            const crest = t < 0.64 ? rise(0, 1, t / 0.64) : rise(1, 0, (t - 0.64) / 0.36)
            const strength = clamp(0.62 + calm() * 0.7 - 0.15 * age, 0.08, 1)
            const g0n = sample(grain, u * 1.85 * f, v * 1.85 * f), g1 = sample(grain, u * 1.05 * f + 40, v * 1.05 * f + 70), g2 = sample(grain, u * 0.52 * f + 9, v * 0.52 * f + 200)
            const tint = sample(grain, u * 1.85 * f + 256, v * 1.85 * f + 128), tint2 = sample(grain, u * 1.2 * f + 128, v * 1.2 * f + 300)
            const clouds = sample(cloud, u * 0.5, v * 0.5), lumps = sample(lump, u * 0.3, v * 0.3)
            const z = crest * 5.4 * strength + dune() * 9 + clouds * 0.7 + lumps * 0.4 + g2 * 0.3 + g1 * 0.34 + g0n * 0.34
            let tone = 1 + crest * 0.03 * strength + clouds * 0.03 + calm() * 0.04 + g2 * 0.05 + g1 * 0.07 + g0n * 0.1
            const dark = rise(0.78, 1.2, tint), gem = rise(0.8, 1.2, tint2)
            tone *= (1 - dark * 0.4) * (1 + gem * 0.18)
            const warm = tint2 * 0.05 + clouds * 0.015
            put(maps, at, z * relief, r0 * tone * (1 + warm), g0 * tone, b0 * tone * (1 - warm * 1.4))
        } }
    })
}
