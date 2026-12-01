/** Many small things that go from one shape to another one: letters, drawings, lists of points. */
import { definePart, letters, Node, type LettersOptions, type Path, type ShaderPart, type ShaderShape } from '../stage'
import { airOf, clamp, grainsOf, inSpace, isFlat, isPlace, lightsOf, mix, placeOf, put, rnd, said, seconds, smooth, type Place, type Size } from './grains'
import { known, within, type Vec3 } from './options'

export interface SwarmStop {
    /** A word, letters(...), a drawing or a path, which are filled, or points, or a function of one of the many. */
    shape: string | ShaderShape | Node | Path | Float32Array | readonly Place[] | ((index: number, count: number) => Place)
    /** When it is there, in seconds of the film. The first one is there from its start, and has none. */
    arrive?: number
    /** When it starts to leave for the next one, not before it is there. Defaults to 1.4 s before the next one is there. */
    leave?: number
    /** Where the middle of it is: [x, y, z], where letters look to -y, or [x, y] of the stage for overlay. Defaults to 0, 0, 0.2, and to the middle of the stage. */
    to?: Place
    /** How high letters and drawings are, in units of the scene: a capital of a word. Defaults to 0.3, and to 150 on the stage. */
    size?: number
    /** Turned around z, in radians. */
    turn?: number
    /** The color, or the colors from the left to the right. */
    colors?: string | readonly string[]
    /** How bright it is, as a factor. Defaults to 1. */
    strength?: number
}
export interface SwarmOptions {
    /** The shapes, one after the other, in the order of time. */
    stops?: readonly SwarmStop[]
    /** How many there are. Defaults to 7000. */
    count?: number
    /** How large each is, as a factor. 1 fills a shape. */
    size?: number
    /** How far they swing out on their way, as a factor. 0 is a straight way. Defaults to 1. */
    swirl?: number
    /** How much they hide of what is behind them, from 0, which is light, to 1, which is paint. Defaults to 0.9, so that they are seen in a bright room too. */
    cover?: number
    /** The font of the words, its weight, and the rest of the options of letters. */
    letters?: Omit<LettersOptions, 'size' | 'fat' | 'detail'>
    /** Another scatter. */
    seed?: number
}

const NAMES: readonly (keyof SwarmOptions)[] = ['stops', 'count', 'size', 'swirl', 'cover', 'letters', 'seed']
const OF_STOP: readonly (keyof SwarmStop)[] = ['shape', 'arrive', 'leave', 'to', 'size', 'turn', 'colors', 'strength']

/** Places all over the inside of a shape, in rows, and how wide each is. */
function fillOf(shape: ShaderShape, count: number, seed: number): { at: [number, number][]; step: number } {
    const rings = shape.segments.subarray(shape.edges * 4), [x0, y0, w, h] = shape.box
    const spans = (y: number): [number, number][] => {
        const hits: [x: number, turn: number][] = []
        for (let i = 0; i < rings.length; i += 4) { const ay = rings[i + 1]!, by = rings[i + 3]!; if (ay <= y !== by <= y) hits.push([rings[i]! + (rings[i + 2]! - rings[i]!) * (y - ay) / (by - ay), by > ay ? 1 : -1]) }
        hits.sort((a, b) => a[0] - b[0])
        const out: [number, number][] = []
        for (let i = 0, turns = 0; i < hits.length; i++) { const before = turns; turns += hits[i]![1]; if (before === 0) out.push([hits[i]![0], hits[i]![0]]); else if (turns === 0) out[out.length - 1]![1] = hits[i]![0] }
        return out
    }
    let area = 0
    for (let k = 0; k < 400; k++) area += spans(y0 + h * (k + 0.5) / 400).reduce((sum, [a, b]) => sum + b - a, 0) * h / 400
    const rows = (step: number): [number, number][] => {
        const out: [number, number][] = []
        for (let y = y0 + 0.5 * step, r = 0; y < y0 + h; y += step * 0.866, r++) for (const [a, b] of spans(y)) for (let x = a + step * (r % 2 ? 0.25 : 0.75) - step * 0.5 * Math.floor((a - x0) / step % 1); x < b; x += step) if (x > a) out.push([x, y])
        return out
    }
    let step = Math.sqrt(Math.max(area, 1e-12) / count / 0.866), at = rows(step)
    for (let k = 0; k < 6 && Math.abs(at.length - count) > 0.004 * count; k++) { step *= Math.sqrt(at.length / count); at = rows(step) }
    if (at.length === 0) at = [[x0 + w / 2, y0 + h / 2]]
    // A few more or less: some stand on others, or some are left out, all over the shape.
    return { at: Array.from({ length: count }, (_, i) => { const p = at[at.length >= count ? Math.floor(i * at.length / count) : i < at.length ? i : Math.floor(rnd(seed, i, 1) * at.length)]!; return [p[0] + 0.22 * step * (rnd(seed, i, 2) - 0.5), p[1] + 0.22 * step * (rnd(seed, i, 3) - 0.5)] }), step }
}

/**
 * Thousands of small things that go from one shape to the next one in one unbroken motion: `swarm({ stops: [{ shape: 'key' }, { shape: 'value', arrive: 3 }] })`.
 * Each has a place of its own in each shape, and those that are side by side fly together.
 */
export function swarm(options: SwarmOptions = {}): ShaderPart {
    return make(options, null)
}

function make(options: SwarmOptions, stage: Size | null): ShaderPart {
    known('swarm', options, NAMES)
    const { stops = [{ shape: 'from' }, { shape: 'to', arrive: 2 }], seed = 1 } = options, count = within('swarm', 'count', options.count ?? 7000, 1, 200_000), size = within('swarm', 'size', options.size ?? 1, 0.02, 50), swirl = within('swarm', 'swirl', options.swirl ?? 1, 0, 20), cover = within('swarm', 'cover', options.cover ?? 0.9, 0, 1)
    if (!Number.isInteger(count)) throw new Error(`swarm: count is ${count}. Give a whole number, such as 7000`)
    if (!Array.isArray(stops) || stops.length === 0) throw new Error(`swarm: stops is ${said(stops)}. Give at least one, such as [{ shape: 'key' }, { shape: 'value', arrive: 3 }]`)
    // One stop on the stage is a swarm on the stage.
    const flat = stage !== null || stops.some((stop) => isFlat(stop?.to))
    const made = stops.map((stop, n) => {
        const who = `stop ${n}`
        if (!stop || typeof stop !== 'object') throw new Error(`swarm: ${who} is ${said(stop)}. Give { shape: 'word', arrive: 3 }`)
        for (const key of Object.keys(stop)) if (!OF_STOP.includes(key as keyof SwarmStop)) throw new Error(`swarm: ${who} has no ${key}. A stop has ${OF_STOP.join(', ')}`)
        const { shape } = stop, middle = placeOf('swarm', `to of ${who}`, stop.to ?? (flat ? [0, 0] : [0, 0, 0.2])), tall = within('swarm', `size of ${who}`, stop.size ?? (flat ? 150 : 0.3), 1e-9, 1e6), turn = within('swarm', `turn of ${who}`, stop.turn ?? 0, -100, 100), c = Math.cos(turn), s = Math.sin(turn)
        const points = shape instanceof Float32Array || Array.isArray(shape) && shape.length > 0 && shape.every(isPlace), drawn = typeof shape === 'string' || shape instanceof Node || !!shape && typeof shape === 'object' && ('kind' in shape ? shape.kind === 'shape' : Array.isArray(shape) && shape.length > 0 && shape.every((ring) => !!ring && typeof ring === 'object' && 'p' in ring))
        if (typeof shape !== 'function' && !points && !drawn) throw new Error(`swarm: the shape of ${who} is ${said(shape)}. Give a word, letters('key'), a drawing, a list of points, or a function (i, n) => [x, y, z]`)
        if (n === 0 && stop.arrive !== undefined) throw new Error(`swarm: stop 0 has arrive, and the first one is there from its start. Leave it out, or give leave`)
        if (n === stops.length - 1 && stop.leave !== undefined) throw new Error(`swarm: ${who} is the last one, and has leave. Give the next stop, or leave it out`)
        const arrive = n === 0 ? -Infinity : seconds('swarm', `arrive of ${who}`, stop.arrive)
        let local: Vec3[], step: number
        if (typeof shape === 'function') { local = Array.from({ length: count }, (_, i) => placeOf('swarm', `shape of ${who}`, shape(i, count))); step = 0 } else if (points) {
            const list: Vec3[] = shape instanceof Float32Array ? Array.from({ length: Math.floor(shape.length / 3) }, (_, i): Vec3 => [shape[i * 3]!, shape[i * 3 + 1]!, shape[i * 3 + 2]!]) : (shape as readonly Place[]).map(inSpace)
            if (list.length === 0) throw new Error(`swarm: the shape of ${who} has no points. Give at least one`)
            local = Array.from({ length: count }, (_, i) => list[Math.floor(i * list.length / count)]!)
            step = 0
        } else {
            const { at: places, step: wide } = fillOf(typeof shape === 'object' && 'kind' in shape && shape.kind === 'shape' ? shape as ShaderShape : letters(shape as string, { ...options.letters, size: tall }), count, seed + n)
            local = places.map(([x, z]): Vec3 => [x, 0, z])
            step = wide
        }
        const box = [0, 1, 2].map((k) => [local.reduce((v, p) => Math.min(v, p[k]!), Infinity), local.reduce((v, p) => Math.max(v, p[k]!), -Infinity)]), room = Math.max(...box.map(([a, b]) => b! - a!), 1e-6)
        // Points have no size of their own: they are as large as the room for each. A line has no room, and one point has no line.
        if (step === 0) { const [a, b] = box.map(([low, high]) => high! - low!).sort((p, q) => q - p); step = room < 0.01 * tall ? 0.03 * tall : b! > 0.002 * a! ? Math.sqrt(a! * b! / count) : 0.004 * room }
        const colors = lightsOf('swarm', `colors of ${who}`, stop.colors ?? ['#ffd08a', '#ff8a24']), tint = (x: number): Vec3 => { const v = clamp((x - box[0]![0]!) / Math.max(1e-9, box[0]![1]! - box[0]![0]!)) * (colors.length - 1), k = Math.min(Math.max(0, colors.length - 2), Math.floor(v)); return [0, 1, 2].map((q) => mix(colors[k]![q]!, colors[Math.min(colors.length - 1, k + 1)]![q]!, v - k)) as unknown as Vec3 }
        // Those that are side by side in one shape are side by side in the next one, with some that mix.
        const order = local.map((p, i) => [p[0] + 0.35 * p[2] + 0.3 * p[1] + 0.16 * room * (rnd(seed, i, 30 + n) - 0.5), i] as const).sort((a, b) => a[0] - b[0]).map(([, i]) => i)
        return { arrive, leave: stop.leave, step, room, colors: order.map((i) => tint(local[i]![0])), strength: within('swarm', `strength of ${who}`, stop.strength ?? 1, 0, 100), places: order.map((i): Vec3 => { const [x, y, z] = local[i]!; return [middle[0] + x * c - y * s, middle[1] + x * s + y * c, middle[2] + z] }) }
    })
    for (let n = 1; n < made.length; n++) if (!(made[n]!.arrive > made[n - 1]!.arrive)) throw new Error(`swarm: stop ${n} is there at ${made[n]!.arrive} s, and the one before it at ${made[n - 1]!.arrive} s. Give times that rise`)
    const legs = made.slice(1).map((to, n) => {
        const from = made[n]!, leave = from.leave === undefined ? Math.max(from.arrive, to.arrive - 1.4) : seconds('swarm', `leave of stop ${n}`, from.leave, from.arrive)
        if (!(leave < to.arrive)) throw new Error(`swarm: stop ${n} leaves at ${leave} s, and the next one is there at ${to.arrive} s. Give a leave before that`)
        const wide = Math.max(1.2 * to.places.reduce((v, p, i) => v + Math.hypot(...[0, 1, 2].map((k) => p[k]! - from.places[i]![k]!)), 0) / count, 0.45 * Math.max(to.room, from.room))
        return { from, to, leave, takes: to.arrive - leave, wide }
    })
    const backward = [...legs].reverse()
    const where = (i: number, time: number): { p: Vec3; u: number; leg: typeof legs[number] | null; stop: typeof made[number] } => {
        const leg = backward.find((one) => time > one.leave) ?? null
        if (!leg) return { p: made[0]!.places[i]!, u: 0, leg: null, stop: made[0]! }
        const a = leg.from.places[i]!, b = leg.to.places[i]!, late = 0.34 * (0.7 * i / count + 0.3 * rnd(seed, i, 4)), x = clamp(((time - leg.leave) / leg.takes - late) / (0.66 * (0.82 + 0.18 * rnd(seed, i, 5)))), u = x * x * x * (x * (x * 6 - 15) + 10), h = Math.sin(Math.PI * u), k = 2.6 / leg.wide
        // Neighbors swing the same way, so it is a flock and no cloud.
        const n1 = Math.sin(a[0] * k + 1.7 * a[2] * k + seed) + 0.5 * Math.sin(2.3 * a[2] * k - b[0] * k), n2 = Math.sin(1.4 * a[2] * k - 0.8 * a[0] * k + 2 * seed) + 0.5 * Math.cos(1.9 * b[0] * k + a[1] * k), own = 0.35 * (rnd(seed, i, 6) - 0.5), amp = 0.2 * swirl * leg.wide * h
        return { p: [mix(a[0], b[0], u) + amp * (0.5 * n2 + own), mix(a[1], b[1], u) + amp * (0.9 * n1 + own), mix(a[2], b[2], u) + amp * (0.7 + 0.5 * n1 + own)], u, leg, stop: u < 1 ? leg.from : leg.to }
    }
    const points = grainsOf(count, (time, g) => {
        for (let i = 0; i < count; i++) {
            const { p, u, leg, stop } = where(i, time), far = leg && u > 0 && u < 1 ? where(i, time - 1 / 40).p : p, h = leg ? Math.sin(Math.PI * u) : 0, step = leg ? mix(leg.from.step, leg.to.step, u) : stop.step
            const a = leg ? leg.from : stop, b = leg ? leg.to : stop, color = [0, 1, 2].map((k) => mix(a.colors[i]![k]!, b.colors[i]![k]!, u)) as unknown as Vec3, glint = 0.85 + 0.3 * rnd(seed, i, 8) + 0.2 * Math.sin(time * (1.5 + 2 * rnd(seed, i, 9)) + 6.28 * rnd(seed, i, 10))
            put(g, i, p, far, color, mix(a.strength, b.strength, u) * glint * (0.95 + 0.9 * h), size * step * mix(0.6, 0.36, smooth(0, 0.5, h)))
        }
    }, { cover, taper: 0.4 })
    return definePart(airOf({ name: 'swarm', kind: 'air', glsl: '', points: { grains: points } }, (all) => make(options, all)))
}
