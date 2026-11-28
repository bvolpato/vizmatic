import { cellTiles, clamp, cloudTile, grainTile, hash, lumpTile, mix, pick, rise, sample, smooth } from './noise'
import type { Layer, Maps, Surface } from './surface'

export type BrickBond = 'running' | 'third' | 'stack' | 'english' | 'flemish'
type Rgb = readonly [number, number, number]

export interface BrickPlan {
    readonly width: number
    readonly height: number
    readonly seed: number
    readonly color: Rgb
    readonly mortar: Rgb
    readonly bond: BrickBond
    /** The face of a long brick. */
    readonly brick: readonly [number, number]
    readonly joint: number
    readonly relief: number
    readonly age: number
    readonly grain: number
}

/** One brick of a wall: where its face is, before a mason laid it a little askew. */
export interface BrickPlace {
    readonly row: number
    readonly column: number
    readonly x: number
    readonly y: number
    readonly width: number
    readonly height: number
}

/** What is special about one brick. */
interface Clay {
    x: number; y: number; hw: number; hh: number
    turn: number; tiltX: number; tiltY: number; out: number
    u: number; v: number
    r: number; g: number; b: number
    vivid: number; flash: number; flashSide: number; burnt: number; bloom: number; rough: number; drag: number; dirt: number
    chips: { x: number; y: number; r: number }[]
    crack: number; crackX: number; lean: number; stops: number
}

interface Course { readonly offset: number; readonly widths: readonly number[]; readonly period: number }

function courseOf(plan: BrickPlan, row: number): Course {
    const [long, tall] = plan.brick, j = plan.joint, odd = ((row % 2) + 2) % 2
    const head = Math.max(tall, (long - j) / 2)
    const course = (offset: number, widths: readonly number[]): Course => ({ offset, widths, period: widths.reduce((sum, w) => sum + w + j, 0) })
    if (plan.bond === 'stack') return course(0, [long])
    if (plan.bond === 'third') return course(((row % 3) + 3) % 3 * (long + j) / 3, [long])
    if (plan.bond === 'english') return odd ? course((head + j) / 2, [head]) : course(0, [long])
    if (plan.bond === 'flemish') return course(odd * (long + head + 2 * j) / 2, [long, head])
    return course(odd * (long + j) / 2, [long])
}

/** Each brick that shows on a wall, in rows from the top. */
export function brickPlaces(plan: BrickPlan): BrickPlace[] {
    const out: BrickPlace[] = [], step = plan.brick[1] + plan.joint
    const rows = Math.ceil(plan.height / 2 / step + 0.5)
    for (let row = -rows; row <= rows; row++) {
        const y = row * step
        if (Math.abs(y) - plan.brick[1] / 2 >= plan.height / 2) continue
        const { offset, widths, period } = courseOf(plan, row)
        const count = Math.ceil(plan.width / 2 / period) + 2
        for (let turn = -count; turn <= count; turn++) {
            let left = turn * period + offset - widths[0]! / 2
            widths.forEach((w, index) => {
                const x = left + w / 2
                if (Math.abs(x) - w / 2 < plan.width / 2) out.push({ row, column: turn * widths.length + index, x, y, width: w, height: plan.brick[1] })
                left += w + plan.joint
            })
        }
    }
    return out
}

function clayOf(plan: BrickPlan, place: { row: number; column: number; x: number; y: number; width: number; height: number }): Clay {
    const { row, column } = place, s = plan.seed
    const h = (k: number) => hash(column * 31 + k, row * 17 + k * 5, s + 100 + k)
    const size = place.height / 70
    const slop = plan.joint * 0.16
    let [r, g, b] = plan.color
    // Bricks of one kiln differ in tone first, and in hue second: to orange, to brown, to purple.
    const tone = 0.8 + 0.26 * h(1) + (h(2) > 0.88 ? 0.14 : 0)
    // A pale clay changes less in hue than a strong one.
    const strong = Math.max(r, g, b), vivid = clamp((strong - Math.min(r, g, b)) / (strong + 1) * 2, 0.22, 1)
    const warm = (h(3) - 0.45) * 0.22 * vivid, brown = h(4) > 0.6 ? h(5) * 0.2 * vivid : 0
    r *= tone * (1 - brown * 0.75 + warm * 0.1)
    g *= tone * (1 - brown * 0.5 + warm * 0.22)
    b *= tone * (1 - brown * 0.25 - warm * 0.1)
    const burnt = h(6) > 0.93 ? 0.4 + 0.45 * h(7) : 0
    const chips: Clay['chips'] = []
    const wear = 0.5 + plan.age
    const hw = place.width / 2 - h(8) * slop, hh = place.height / 2 - h(9) * slop * 0.6
    for (let k = 0; k < 6; k++) {
        if (h(20 + k) > 0.12 + 0.52 * plan.age) continue
        const corner = h(30 + k) < 0.45
        const sx = h(40 + k) < 0.5 ? -1 : 1, sy = h(50 + k) < 0.5 ? -1 : 1
        const along = h(60 + k) * 2 - 1
        const big = h(70 + k) * h(80 + k)
        const radius = (2.6 + 10 * big * wear) * size
        if (corner) chips.push({ x: sx * hw, y: sy * hh, r: radius * 1.15 })
        else if (h(90 + k) < 0.8) chips.push({ x: along * hw, y: sy * (hh + radius * 0.25), r: radius })
        else chips.push({ x: sx * (hw + radius * 0.2), y: along * hh, r: radius })
    }
    return {
        x: place.x + (h(10) - 0.5) * slop, y: place.y + (h(11) - 0.5) * slop * 0.8, hw, hh,
        turn: (h(12) - 0.5) * 0.008, tiltX: (h(13) - 0.5) * 0.014, tiltY: (h(14) - 0.5) * 0.034, out: (h(15) - 0.5) * 0.36,
        u: h(16) * 512, v: h(17) * 512, r, g, b, vivid,
        flash: h(18) > 0.42 ? h(19) * 0.7 * (0.35 + 0.65 * vivid) : 0, flashSide: h(100) > 0.5 ? 1 : -1, burnt,
        bloom: h(101) > 0.86 - 0.4 * plan.age ? h(102) * (0.8 + 0.6 * plan.age) : 0, rough: h(103), drag: h(104) > 0.45 ? h(105) : 0, dirt: h(106),
        chips, crack: h(107) > 0.985 - 0.07 * plan.age ? 1 : 0, crackX: (h(108) - 0.5) * 1.3, lean: (h(109) - 0.5) * 1.9, stops: h(110) * 2.4 - 1.2,
    }
}

/** The distance of a place to the outline of a brick: less than 0 on the brick. The second number is the wave of its edge. */
function outlineOf(plan: BrickPlan): (c: Clay, x: number, y: number) => number {
    const grain = grainTile(), lump = lumpTile(), size = plan.brick[1] / 70, fine = 1 / plan.grain, rough = 0.62 + 0.88 * plan.age
    return (c, x, y) => {
        const dx = x - c.x, dy = y - c.y, lx = dx + dy * c.turn, ly = dy - dx * c.turn
        // A straight edge that the kiln and the mason made a little uneven.
        const ax = Math.abs(lx) - c.hw + 3.2 * size, ay = Math.abs(ly) - c.hh + 3.2 * size
        const ox = ax > 0 ? ax : 0, oy = ay > 0 ? ay : 0
        const d = Math.sqrt(ox * ox + oy * oy) + (ax > ay ? (ax < 0 ? ax : 0) : (ay < 0 ? ay : 0)) - 3.2 * size
        if (d <= -12 * size) return d
        const tx = lx + c.u, ty = ly + c.v
        return d + (smooth(tx * 0.021, ty * 0.021, 7) * 1.5 + sample(lump, tx * 0.55, ty * 0.55) * 0.75 + sample(grain, tx * 0.8 * fine, ty * 0.8 * fine) * 0.36) * size * rough
    }
}

/** The part of a picture that is one brick, or that is a little more than one brick: the bed that it lies in. */
export function brickCut(plan: BrickPlan, place: BrickPlace, spread: number): Layer {
    const clay = clayOf(plan, place), outline = outlineOf(plan), size = plan.brick[1] / 70
    return {
        cuts: true, reach: 2, relief: 0,
        apply(_maps, grid, alpha) {
            for (let j = 0; j < grid.height; j++) for (let i = 0; i < grid.width; i++) {
                const x = grid.x + i * grid.step, y = grid.y + j * grid.step
                alpha![j * grid.width + i] = clamp((spread - outline(clay, x, y)) / (1.2 * size) + 0.5)
            }
        },
    }
}

/** A wall of bricks in mortar. With `mortarOnly`, the bricks are out and their beds show. */
export function brickSurface(plan: BrickPlan, mortarOnly = false): Surface {
    const grain = grainTile(), cloud = cloudTile(), lump = lumpTile(), cells = cellTiles(), outline = outlineOf(plan)
    const size = plan.brick[1] / 70
    // The rain takes the mortar before it takes the brick.
    const depth = plan.joint * (0.3 + 0.34 * plan.age) * plan.relief
    const pitch = plan.brick[1] + plan.joint
    const known = new Map<number, Clay>()
    const clayAt = (row: number, column: number, place: Parameters<typeof clayOf>[1]): Clay => {
        const key = (row + 2048) * 8192 + column + 4096
        let found = known.get(key)
        if (!found) known.set(key, found = clayOf(plan, place))
        return found
    }
    const fine = 1 / plan.grain
    const [mr, mg, mb] = plan.mortar
    const age = plan.age, relief = plan.relief
    // Soot lies in broad places, and the rain draws it down.
    const weather = (x: number, y: number): number => 1 + smooth(x * 0.0021 + 9, y * 0.0024, 21) * 0.1 + smooth(x * 0.0075, y * 0.0031, 22) * 0.05 * (0.5 + age)
        - age * age * (rise(-0.3, 0.8, smooth(x * 0.0039 + 3, y * 0.0021, 23) + smooth(x * 0.011, y * 0.0047, 24) * 0.5) * 0.2 + rise(0, 0.9, smooth(x * 0.019, y * 0.0026, 25)) * 0.06)
    return {
        width: plan.width, height: plan.height, relief: mortarOnly ? depth + 11 * size : depth * 1.6, crease: Math.max(3, plan.joint * 0.55), shiny: false, polish: 0, brushed: false, soft: 0,
        paint(maps: Maps, x0: number, y0: number, step: number): void {
            const { width, height, depth: zs, color } = maps
            for (let j = 0; j < height; j++) {
                const y = y0 + j * step
                const row = Math.floor(y / pitch + 0.5)
                const course = courseOf(plan, row)
                let clay: Clay | null = null, from = 1, to = 0, wall = 1, change = 0
                // Steps of the weather start at the same places in each piece of the wall, so two pieces meet with no seam.
                const first = Math.round((x0 + plan.width / 2) / step - 0.5)
                for (let i = 0; i < width; i++) {
                    const x = x0 + i * step, at = j * width + i
                    // What the weather did to the wall as a whole. It changes slowly, so 16 texels share one step of it.
                    const part = (first + i) & 15
                    if (i === 0 || part === 0) {
                        const here = weather(x - part * step, y)
                        change = (weather(x + (16 - part) * step, y) - here) / 16
                        wall = here + change * part
                    } else wall += change
                    if (!clay || x < from || x >= to) {
                        const base = x - course.offset + course.widths[0]! / 2 + plan.joint / 2
                        const turn = Math.floor(base / course.period)
                        let rest = base - turn * course.period, index = 0
                        while (index < course.widths.length - 1 && rest >= course.widths[index]! + plan.joint) { rest -= course.widths[index]! + plan.joint; index++ }
                        const w = course.widths[index]!
                        from = x - rest
                        to = from + w + plan.joint
                        clay = clayAt(row, turn * course.widths.length + index, { row, column: turn * course.widths.length + index, x: from + (w + plan.joint) / 2, y: row * pitch, width: w, height: plan.brick[1] })
                    }
                    const c: Clay = clay
                    const dx = x - c.x, dy = y - c.y
                    const lx = dx + dy * c.turn, ly = dy - dx * c.turn
                    const tx = lx + c.u, ty = ly + c.v
                    const d = outline(c, x, y), wave = d > -12 * size ? sample(lump, tx * 0.55, ty * 0.55) : 0
                    let z = 0, r = 0, g = 0, b = 0
                    // The mortar, for the joints and for the edge of the brick.
                    const inside = -d
                    if (inside < 1.2 * size) {
                        const sx = x * fine, sy = y * fine
                        const sand = sample(grain, sx * 1.7, sy * 1.7), coarse = sample(grain, sx * 0.72 + 91, sy * 0.72 + 17)
                        const lumps = sample(lump, x * 0.4 / size, y * 0.4 / size), clouds = sample(cloud, x * 0.5, y * 0.5)
                        const rim = d < 4.5 * size ? 1 - d / (4.5 * size) : 0
                        z = -depth * (1 + clouds * 0.1) + rim * rim * depth * (0.42 + lumps * 0.25) + (lumps * 0.55 + coarse * 0.55 + sand * 0.3) * relief * Math.sqrt(size)
                        const tone = 0.96 + clouds * 0.14 + lumps * 0.05 + coarse * 0.16 + sand * 0.2
                        const stone = pick(cells.which, sx * 5.1, sy * 5.1), seat = sample(cells.near, sx * 5.1, sy * 5.1)
                        // Grains of sand that show: most are dark or pale, and some are brown.
                        r = mr * tone
                        g = mg * tone
                        b = mb * tone
                        if (seat < 0.4 && stone > 0.8) {
                            const f = rise(0.34, 0.12, seat + sand * 0.12) * 0.6
                            const k = stone > 0.93 ? 1.3 : stone > 0.86 ? 0.46 : 0.7
                            const br = stone < 0.86 ? 1.12 : 1
                            r = mix(r, mr * k * br, f)
                            g = mix(g, mg * k, f)
                            b = mix(b, mb * k / br, f)
                            z += f * 0.3 * relief
                        }
                        const soot = rise(-0.2, 1.2, clouds + lumps * 0.4) * 0.3 * (0.4 + age)
                        r *= 1 - soot
                        g *= 1 - soot
                        b *= 1 - soot * 0.95
                    }
                    if (mortarOnly) {
                        if (inside > 0) {
                            // The bed that a brick leaves: deep, and almost no light gets to its back.
                            const f = rise(-0.5 * size, 1.5 * size, inside), lip = rise(9 * size, 0, inside)
                            const rags = sample(lump, tx * 0.35 + 31, ty * 0.35 + 7), dust = sample(cloud, tx * 0.8, ty * 0.8)
                            z = mix(z, -depth - 9 * size + rags * 1.6 * size + dust * 2 * size + sample(grain, x * fine, y * fine) * 0.6, f)
                            const t = (0.15 + lip * lip * 0.22) * (1 + dust * 0.3 + rags * 0.2)
                            r = mix(r, mr * t * 1.04, f)
                            g = mix(g, mg * t * 0.97, f)
                            b = mix(b, mb * t * 0.9, f)
                        }
                    } else if (inside > -0.6 * size) {
                        const cover = clamp(inside / (1.2 * size) + 0.5)
                        // The face, with an edge that the years rounded.
                        const edge = clamp(inside / (3.4 * size))
                        const round = edge * (2 - edge)
                        const clouds = sample(cloud, tx * 0.62, ty * 0.62), soft = sample(cloud, tx * 2.1 + 77, ty * 2.1 + 31)
                        const g0 = sample(grain, tx * 1.85 * fine + 33, ty * 1.85 * fine + 71)
                        const lumps = sample(lump, tx * 0.42, ty * 0.42 + 200), knots = sample(lump, tx * 1.35 + 60, ty * 1.35 + 140)
                        const g1 = sample(grain, tx * 1.02 * fine, ty * 1.02 * fine), g2 = sample(grain, tx * 0.47 * fine + 211, ty * 0.47 * fine + 89)
                        const drag = c.drag > 0 ? sample(grain, tx * 0.075 + ty * 0.05, ty * 0.6) * c.drag : 0
                        const sandy = 0.65 + 0.7 * c.rough
                        let face = clouds * 0.42 + soft * 0.4 + lumps * 0.2 + (g2 * 0.34 + g1 * 0.34 + g0 * 0.26) * sandy + drag * 0.5
                        // Places where the skin of the clay tore: they are deep, and no two are alike.
                        const torn = rise(0.62, 1.15, (age - 0.35) * 0.5 + knots * 0.62 + soft * 0.5 + g2 * 0.22 + (c.rough - 0.62) * 0.5 - clouds * 0.12)
                        const pore = rise(0.8, 1.25, g2 * 0.7 + knots * 0.4 + g1 * 0.3)
                        face -= torn * 1.25 + pore * 0.5
                        let tone = 1 + clouds * 0.12 + soft * 0.085 + g2 * 0.075 + (g1 * 0.07 + g0 * 0.075) * sandy + drag * 0.07 - torn * 0.2 - pore * 0.12
                        const pit = torn
                        let cr = c.r, cg = c.g, cb = c.b
                        // Flashing: where the flame of the kiln took the air, the iron went dark.
                        const way = (lx * c.flashSide / c.hw) * 0.8 + ly / c.hh * 0.22 * c.flashSide + clouds * 0.55
                        const fl = Math.max(c.flash * rise(0.1, 1.1, way), c.burnt * (0.65 + 0.35 * rise(-0.8, 0.6, way)))
                        if (fl > 0) {
                            // A red clay goes to purple and blue. A pale clay has little iron, and it goes to gray.
                            cr = mix(cr, cr * mix(0.56, 0.38, c.vivid) + 8, fl)
                            cg = mix(cg, cg * mix(0.57, 0.5, c.vivid) + 8, fl)
                            cb = mix(cb, cb * mix(0.6, 0.66, c.vivid) + 12 * c.vivid, fl)
                        }
                        // Iron spots and pale grog in the clay.
                        const spot = pick(cells.which, tx * 2.2 + 300, ty * 2.2 + 120), spotAt = sample(cells.near, tx * 2.2 + 300, ty * 2.2 + 120)
                        if (spot > 0.9) {
                            const f = rise(0.26, 0.04, spotAt + g1 * 0.16 + knots * 0.08) * 0.55
                            const k = spot > 0.96 ? 1.45 : 0.42
                            cr = mix(cr, cr * k, f)
                            cg = mix(cg, cg * k * (spot > 0.96 ? 1.12 : 1), f)
                            cb = mix(cb, cb * k * (spot > 0.96 ? 1.2 : 1), f)
                        }
                        // Chips: the clay inside is brighter, and it broke rough.
                        let chip = 0, hole = 0
                        for (let k = 0; k < c.chips.length; k++) {
                            const q = c.chips[k]!
                            const qx = lx - q.x, qy = ly - q.y, far = q.r * 1.8
                            if (qx > far || qx < -far || qy > far || qy < -far) continue
                            const dist = Math.sqrt(qx * qx * 0.75 + qy * qy) + (lumps * 1.2 + wave * 0.9 + g2 * 0.5) * size
                            const t = rise(q.r, q.r - 1.6 * size, dist)
                            if (t > chip) chip = t
                            const deep = (q.r - dist) * 0.55
                            if (deep > hole) hole = deep
                        }
                        let top = (round - 1) * depth * 0.42 + face * relief * 0.62 * Math.sqrt(size) + depth * (c.out + (lx * c.tiltX + ly * c.tiltY) * 0.5 / Math.sqrt(size))
                        if (chip > 0) {
                            top -= Math.min(hole, depth * 0.85) * chip
                            top += chip * (lumps * 0.35 + g2 * 0.3) * relief
                            const pale = chip * (0.75 - 0.5 * age * c.dirt)
                            cr = mix(cr, c.r * 1.16 + 8, pale)
                            cg = mix(cg, c.g * 1.14 + 9, pale)
                            cb = mix(cb, c.b * 1.08 + 8, pale)
                        }
                        if (c.crack > 0) {
                            const line = lx - c.crackX * c.hw - ly * c.lean - smooth(ty * 0.045, c.u, 11) * 10 * size - smooth(ty * 0.16, c.v, 12) * 3.4 * size - smooth(ty * 0.5, c.u, 13) * 1.1 * size
                            const end = (ly / c.hh - c.stops) * (c.lean > 0 ? 1 : -1), gap = rise((0.5 + 1.1 * rise(-0.2, 1.4, end)) * size, 0.2 * size, Math.abs(line)) * rise(-0.1, 0.35, end + clouds * 0.15)
                            top -= gap * 1.6
                            tone *= 1 - gap * 0.55
                        }
                        // Lime that came through the clay, and mortar that the trowel left on the edge.
                        const lime = c.bloom * rise(0.15, 1.1, soft * 0.6 + clouds * 0.9 + (1 - edge) * 0.4) * 0.4
                        const smear = rise(0.62, 1.15, (1 - clamp(inside / (9 * size))) * 0.75 + wave * 0.28 + soft * 0.35) * (0.28 + 0.4 * c.dirt)
                        const dirt = (1 - edge) * 0.14 + (pit + pore) * 0.12 + rise(0.2, 1.2, clouds + c.dirt * 0.4) * 0.12 * age
                        cr *= tone * (1 - dirt)
                        cg *= tone * (1 - dirt)
                        cb *= tone * (1 - dirt * 0.92)
                        const l = Math.max(lime, smear * 0.75)
                        if (l > 0.01) {
                            cr = mix(cr, mr * (0.95 + g2 * 0.1), l)
                            cg = mix(cg, mg * (0.95 + g2 * 0.1), l)
                            cb = mix(cb, mb * (0.95 + g2 * 0.1), l)
                        }
                        z = cover >= 1 ? top : mix(z, top, cover)
                        r = cover >= 1 ? cr : mix(r, cr, cover)
                        g = cover >= 1 ? cg : mix(g, cg, cover)
                        b = cover >= 1 ? cb : mix(b, cb, cover)
                    }
                    zs[at] = z
                    color[at * 3] = r * wall
                    color[at * 3 + 1] = g * wall
                    color[at * 3 + 2] = b * wall
                }
            }
        },
    }
}
