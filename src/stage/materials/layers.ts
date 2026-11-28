import type { Path } from '../geometry'
import { coverage, edgeDistance } from './mask'
import { clamp, cloudTile, fiberTile, grainTile, hash, lumpTile, mix, rise, sample } from './noise'
import { blur, type Layer } from './surface'
import type { Rgb } from './surfaces'

const start = (seed: number): [number, number] => [Math.floor(hash(seed, 3, 5) * 2048), Math.floor(hash(seed, 4, 5) * 2048)]

/** True when a texel is in the box of a path, with some room. A layer does no work outside it. */
function boxOf(path: Path, room: number): (x: number, y: number) => boolean {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const ring of path) for (let i = 0; i + 1 < ring.p.length; i += 2) {
        x0 = Math.min(x0, ring.p[i]!)
        x1 = Math.max(x1, ring.p[i]!)
        y0 = Math.min(y0, ring.p[i + 1]!)
        y1 = Math.max(y1, ring.p[i + 1]!)
    }
    return (x, y) => x >= x0 - room && x <= x1 + room && y >= y0 - room && y <= y1 + room
}

/** An edge around a shape that is round, so that one side of it catches the light and the other side is in the shade. */
export function edgeLayer(path: Path, edge: number): Layer {
    return {
        cuts: false, reach: edge, relief: edge,
        apply(maps, grid) {
            const distance = edgeDistance(coverage(path, grid), grid.width, grid.height)
            for (let i = 0; i < distance.length; i++) {
                const d = distance[i]! * grid.step
                if (d < -edge) continue
                const t = clamp(-d / edge)
                maps.depth[i] = maps.depth[i]! - (1 - t * (2 - t)) * edge * 0.75 - clamp(d, 0, 3) * Math.min(0.9, edge * 0.5)
            }
        },
    }
}

export interface LetterPlan {
    readonly path: Path
    /** All letters of the text. A cut of one letter reaches the next one, and the two must agree where they meet. */
    readonly all: Path
    /** The size of the letters: their height, in stage pixels. Small letters hold together where large ones break. */
    readonly size: number
    readonly color: Rgb
    /** How much of the mark the years took, from 0 to 1. */
    readonly wear: number
    /** How deep a cut or a press goes, and how high a raised letter stands, in stage pixels. */
    readonly depth: number
    readonly seed: number
    /** A color fills the bottom of a cut or a press. */
    readonly filled: boolean
    readonly soft: boolean
}

/** Paint from a brush: it lies over the relief, it does not get into each joint, and it comes off first where hands and rain get to it. */
export function paintLayer({ path, color: [pr, pg, pb], wear, seed }: LetterPlan): Layer {
    const grain = grainTile(), cloud = cloudTile(), lump = lumpTile(), [ox, oy] = start(seed)
    return {
        cuts: true, reach: 5, relief: 1,
        apply({ depth, color, shine }, grid, alpha) {
            const { width, height, step } = grid, n = width * height
            const cover = coverage(path, grid), near = boxOf(path, 6)
            const soft = new Float32Array(n), work = new Float32Array(n), low = new Float32Array(n)
            blur(cover, soft, width, height, 1.4 / step, work)
            blur(depth, low, width, height, 5 / step, work)
            const fill = depth.slice()
            blur(fill, fill, width, height, 1.2 / step, work)
            const limit = mix(1.6, -0.15, wear)
            for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
                const at = j * width + i, x = grid.x + i * step, y = grid.y + j * step
                alpha![at] = 0
                if (!near(x, y) || soft[at]! <= 0.02) continue
                const u = x + ox, v = y + oy
                const lumps = sample(lump, u * 0.62, v * 0.62), clouds = sample(cloud, u * 0.42, v * 0.42), broad = sample(cloud, u * 0.13 + 90, v * 0.13), g1 = sample(grain, u * 1.1, v * 1.1), g2 = sample(grain, u * 0.5 + 60, v * 0.5)
                // The edge of a brush is not the edge of a knife.
                let amount = rise(0.36, 0.64, soft[at]! + lumps * 0.07 + g1 * 0.05)
                if (amount <= 0) continue
                const rel = depth[at]! - low[at]!
                const high = rise(0.25, 1.1, rel), deep = rise(-0.5, -1.7, rel)
                const worn = rise(limit, limit + 0.5, clouds * 0.75 + broad * 0.55 + lumps * 0.38 + g2 * 0.26 + g1 * 0.2 + high * 0.45 * (0.4 + wear))
                amount *= 1 - worn
                amount *= 1 - deep * (0.25 + 0.6 * wear) * clamp(0.75 + g2 * 0.6 + lumps * 0.4)
                const brush = sample(grain, u * 0.02, v * 0.55) * 0.6 + sample(cloud, u * 0.05, v * 0.5) * 0.5
                const tone = 1 + clouds * 0.035 + broad * 0.04 + brush * 0.04 + g1 * 0.03 - rise(0.5, 0, soft[at]!) * 0.06
                // A thin coat lets the color under it through.
                const coat = clamp(0.93 + brush * 0.05 - wear * 0.1 * (0.5 + clouds * 0.5))
                depth[at] = mix(depth[at]!, fill[at]! + 0.28 * amount + brush * 0.08, amount * 0.6)
                const c = at * 3
                color[c] = mix(color[c]!, pr * tone, coat)
                color[c + 1] = mix(color[c + 1]!, pg * tone, coat)
                color[c + 2] = mix(color[c + 2]!, pb * tone, coat)
                if (shine) shine[at] = mix(shine[at]!, 0.06, amount)
                alpha![at] = amount
            }
        },
    }
}

/** Ink of a press: a little darker at its rim, with the fiber of the paper in it, and pressed into the sheet. */
export function inkLayer({ path, color: [pr, pg, pb], wear, depth: deep, seed }: LetterPlan): Layer {
    const grain = grainTile(), cloud = cloudTile(), fiber = fiberTile(), [ox, oy] = start(seed)
    return {
        cuts: true, reach: 3, relief: 1,
        apply({ depth, color }, grid, alpha) {
            const { width, height, step } = grid, n = width * height
            const cover = coverage(path, grid), near = boxOf(path, 4)
            const soft = new Float32Array(n), wide = new Float32Array(n), work = new Float32Array(n)
            blur(cover, soft, width, height, 0.55 / step, work)
            blur(cover, wide, width, height, 1.6 / step, work)
            for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
                const at = j * width + i, x = grid.x + i * step, y = grid.y + j * step
                alpha![at] = 0
                if (!near(x, y) || wide[at]! <= 0.001) continue
                const u = x + ox, v = y + oy
                const g1 = sample(grain, u * 1.6, v * 1.6), g2 = sample(grain, u * 0.75 + 40, v * 0.75), threads = sample(fiber, u * 1.35, v * 1.35), clouds = sample(cloud, u * 0.5, v * 0.5)
                const edge = rise(0.26, 0.74, soft[at]! + threads * 0.07 + g1 * 0.05)
                const rim = 1 - clamp((wide[at]! - 0.5) * 2)
                // The type did not touch the low places of the paper.
                const gap = rise(mix(1.5, 0.55, wear), mix(2.1, 1.3, wear), g2 * 0.7 + threads * 0.45 + clouds * 0.5 + g1 * 0.3)
                const density = clamp(0.9 + rim * 0.1 + clouds * 0.045 + g1 * 0.05 - wear * 0.12 - gap * (0.45 + 0.5 * wear))
                const amount = edge * density
                depth[at] = depth[at]! - rise(0.15, 0.85, wide[at]!) * deep
                const tone = 1 + (1 - rim) * 0.1 + clouds * 0.06 + g1 * 0.05, c = at * 3
                color[c] = pr * tone
                color[c + 1] = pg * tone
                color[c + 2] = pb * tone
                alpha![at] = amount
            }
        },
    }
}

/** Chalk: it stays on the high grains, the hand pressed more here and less there, and dust fell around it. */
export function chalkLayer({ path, size, color: [pr, pg, pb], wear, seed }: LetterPlan): Layer {
    const grain = grainTile(), cloud = cloudTile(), lump = lumpTile(), [ox, oy] = start(seed)
    // A hand that writes small presses hard, and its line is one stick wide.
    const small = clamp(1 - size / 110)
    return {
        cuts: true, reach: 12, relief: 1,
        apply({ depth, color, shine }, grid, alpha) {
            const { width, height, step } = grid, n = width * height
            const cover = coverage(path, grid), near = boxOf(path, 13)
            const soft = new Float32Array(n), dust = new Float32Array(n), work = new Float32Array(n)
            blur(cover, soft, width, height, (1.3 - small * 0.6) / step, work)
            blur(cover, dust, width, height, 5 / step, work)
            blur(dust, dust, width, height, 4 / step, work)
            for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
                const at = j * width + i, x = grid.x + i * step, y = grid.y + j * step
                alpha![at] = 0
                if (!near(x, y) || dust[at]! <= 0.004) continue
                const u = x + ox, v = y + oy
                const g1 = sample(grain, u * 1.35, v * 1.35), g2 = sample(grain, u * 0.6 + 70, v * 0.6), clouds = sample(cloud, u * 0.36, v * 0.36), lumps = sample(lump, u * 0.5, v * 0.5)
                // The stroke of the hand runs at a slant, and it leaves lines where the stick was hard.
                const line = sample(grain, (u * 0.6 + v * 0.8) * 0.03, (u * 0.8 - v * 0.6) * 0.5)
                const tooth = g1 * 0.5 + g2 * 0.42
                const press = (clouds * 0.3 + lumps * 0.12 + line * 0.28) * (1 - small * 0.7) - wear * 0.75 * (1 - small * 0.5) + small * 0.42
                const inside = rise(0.3 - small * 0.12, 0.72 - small * 0.2, soft[at]! + (lumps * 0.09 + g2 * 0.1) * (1 - small * 0.5))
                const rim = clamp((soft[at]! - 0.35) * 2)
                const held = inside * rise(-0.62, 0.42, tooth + press + 0.2 - (1 - rim) * 0.35)
                const fell = dust[at]! * (0.1 + 0.07 * wear) * clamp(0.6 + tooth * 0.7 + clouds * 0.4)
                const amount = clamp(held * 0.94 + fell * (1 - held))
                depth[at] = depth[at]! + held * (0.16 + tooth * 0.12)
                const tone = 1 + tooth * 0.06 + clouds * 0.03, c = at * 3
                color[c] = pr * tone
                color[c + 1] = pg * tone
                color[c + 2] = pb * tone
                if (shine) shine[at] = shine[at]! * (1 - held)
                alpha![at] = amount
            }
        },
    }
}

/** Letters that are cut into the surface. The walls of the cut catch the light on one side, and shade the floor on the other. */
export function engraveLayer({ path, all, color: [pr, pg, pb], wear, depth: deep, seed, filled, soft }: LetterPlan): Layer {
    const grain = grainTile(), cloud = cloudTile(), [ox, oy] = start(seed)
    // A press in leather or sand has walls that lean, and it pushes up a rim. A cut has steep walls.
    const wall = soft ? Math.max(5, deep * 0.9) : Math.max(1.6, deep * 0.42), rim = soft ? deep * 0.28 : deep * 0.05, reach = soft ? wall * 1.6 + 6 : 5
    return {
        cuts: true, reach, relief: deep,
        apply({ depth, color, shine }, grid, alpha) {
            const { width, height, step } = grid, n = width * height
            const near = boxOf(path, reach), distance = edgeDistance(coverage(all, grid), width, height)
            const smooth = new Float32Array(soft ? n : 0)
            if (soft) blur(depth, smooth, width, height, 3 / step, new Float32Array(n))
            for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
                const at = j * width + i, d = distance[at]! * step, x = grid.x + i * step, y = grid.y + j * step
                alpha![at] = near(x, y) ? rise(reach, reach - 2.5, d) : 0
                // The shape goes on under the margin, so that its shadow is whole.
                if (d > reach) continue
                const u = x + ox, v = y + oy
                const g1 = sample(grain, u * 1.3, v * 1.3), clouds = sample(cloud, u * 0.6, v * 0.6)
                const ragged = d + (soft ? g1 * 0.5 + clouds * 0.9 : g1 * 0.12)
                const cut = rise(wall * 0.35, -wall * 0.65, ragged)
                const bump = rim * rise(wall * 1.6, wall * 0.5, ragged) * rise(-wall * 0.3, wall * 0.4, ragged)
                if (soft) depth[at] = mix(depth[at]!, smooth[at]! + g1 * 0.15, cut * 0.55)
                depth[at] = depth[at]! - cut * deep + bump + cut * (g1 * 0.1 + clouds * 0.1)
                const c = at * 3
                if (filled) {
                    const keep = rise(-0.4, -1.4, d) * (1 - wear * rise(0.1, 0.9, clouds + g1 * 0.3))
                    color[c] = mix(color[c]!, pr * (1 + g1 * 0.03), keep)
                    color[c + 1] = mix(color[c + 1]!, pg * (1 + g1 * 0.03), keep)
                    color[c + 2] = mix(color[c + 2]!, pb * (1 + g1 * 0.03), keep)
                } else {
                    // Dirt stays in a cut.
                    const dirt = 1 - cut * (soft ? 0.26 : 0.2 + 0.25 * wear) * (1 + clouds * 0.2)
                    color[c] = color[c]! * dirt
                    color[c + 1] = color[c + 1]! * dirt
                    color[c + 2] = color[c + 2]! * dirt
                }
                if (shine) shine[at] = shine[at]! * (1 - cut * (soft ? 0.25 : 0.2))
            }
        },
    }
}

/** Letters that stand out of the surface, as on a cast plate. */
export function raiseLayer({ path, all, color: [pr, pg, pb], wear, depth: high, seed, filled }: LetterPlan): Layer {
    const grain = grainTile(), cloud = cloudTile(), [ox, oy] = start(seed)
    const wall = Math.max(2, high * 0.55), reach = high * 3 + 6
    return {
        cuts: true, reach, relief: high,
        apply({ depth, color, shine }, grid, alpha) {
            const { width, height, step } = grid
            const near = boxOf(path, reach), distance = edgeDistance(coverage(all, grid), width, height)
            for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
                const at = j * width + i, d = distance[at]! * step, x = grid.x + i * step, y = grid.y + j * step
                alpha![at] = near(x, y) ? rise(reach, reach - 4, d) : 0
                if (d > reach) continue
                const u = x + ox, v = y + oy
                const g1 = sample(grain, u * 1.2, v * 1.2), clouds = sample(cloud, u * 0.6, v * 0.6)
                const t = clamp((wall * 0.3 - d) / wall), up = t * (2 - t)
                depth[at] = depth[at]! + up * high
                const c = at * 3
                if (filled) {
                    const keep = rise(0.5, -0.8, d) * (1 - wear * rise(0.1, 0.9, clouds + g1 * 0.3 + (1 - up)))
                    color[c] = mix(color[c]!, pr * (1 + g1 * 0.03), keep)
                    color[c + 1] = mix(color[c + 1]!, pg * (1 + g1 * 0.03), keep)
                    color[c + 2] = mix(color[c + 2]!, pb * (1 + g1 * 0.03), keep)
                } else {
                    const rub = 1 + up * 0.07 * (0.5 + wear) - rise(wall * 1.6, wall * 0.3, d) * (1 - up) * 0.16
                    color[c] = color[c]! * rub
                    color[c + 1] = color[c + 1]! * rub
                    color[c + 2] = color[c + 2]! * rub
                }
                if (shine) shine[at] = shine[at]! * (1 + up * 0.15)
            }
        },
    }
}
