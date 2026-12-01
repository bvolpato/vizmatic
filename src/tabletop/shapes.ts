/** What is on a table as shapes in space, for the guards: the texts, the bodies that can hide them, and the strokes that can cross them. */
import { luminance, parseColor, type CameraView } from '../stage'
import type { Print, TableAtom } from './atoms'
import type { TableLook } from './looks'
import { beamOf, KIND, placeIn, primsOf, wallOf, type Prim, type Wide } from './pack'
import { C, PX, S, seenBy } from './project'
import { ANY_WORDS } from './sheets'
import type { State } from './state'

export type Vec3 = readonly [number, number, number]
const U = 1 / PX

/** A text with its four corners: the left and the right of its base line, and then of its upper side. */
export interface TextShape { of: string; atom: TableAtom; text: string; /** How much of it is there. */ a: number; corners: readonly [Vec3, Vec3, Vec3,
    Vec3]; /** The size that the film gives it, in stage pixels. */ size: number
    /** How bright its ink is, from 0 to 1. */ bright: number; order: number }
/** A body: can it be between the eye and a place? Is a place on its upper side, so that the one of them that comes later is drawn? */
export interface BodyShape { of: string; atom: TableAtom; a: number; order: number; corners: readonly Vec3[]; hides(eye: Vec3, place: Vec3): boolean; holds(place: Vec3): boolean }
/** A line, a ring or a beam, as places one after the other. */
export interface StrokeShape { of: string; atom: TableAtom; a: number; places: readonly Vec3[] }
export interface Shapes { texts: TextShape[]; bodies: BodyShape[]; strokes: StrokeShape[] }

/** Where the way from a place to another one goes into a box, or null. The box is |x| <= hw, 0 <= y <= D, 0 <= z <= HF + slope y. */
function goesInto(a: Vec3, b: Vec3, { hw, D, HF, slope }: Prim): number | null {
    let first = 0, last = 1
    for (const [nx, ny, nz, d] of [[1, 0, 0, hw], [-1, 0, 0, hw], [0, 1, 0, D], [0, -1, 0, 0], [0, -slope, 1, HF], [0, 0, -1, 0]] as const) {
        const from = nx * a[0] + ny * a[1] + nz * a[2] - d, to = nx * b[0] + ny * b[1] + nz * b[2] - d
        if (from > 0 && to > 0) return null
        if (from > 0) first = Math.max(first, from / (from - to))
        else if (to > 0) last = Math.min(last, from / (from - to))
    }
    return first < last ? first : null
}

/** How near a text can be to the face that it is on, in units. */
const ON_IT = 0.05
const onFace = (z: number, face: number): boolean => z > face - ON_IT && z < face + 0.005

function bodyOf(p: Prim, order: number): BodyShape | null {
    const c = Math.cos(p.pose), s = Math.sin(p.pose), made = { of: p.of, atom: p.atom, a: p.a, order }
    if (p.kind === KIND.tiles || p.kind === KIND.cells) {
        const cols = p.nx, rows = p.ny, atom = p.atom, w = cols * p.hw, h = rows * p.D
        const local = (v: Vec3): Vec3 => { const y = v[1] - p.y, z = v[2] - p.z; return [v[0] - p.x, y * c + z * s, z * c - y * s] }
        const world = (x: number, y: number, z: number): Vec3 => [p.x + x, p.y + y * c - z * s, p.z + y * s + z * c]
        const here = (x: number, y: number): boolean => {
            const i = Math.floor(-y / p.D) * cols + Math.floor(x / p.hw)
            return x >= 0 && x <= w && y <= 0 && y >= -h && i < p.ns && (atom.atom === 'tiles' ? atom.tones[i] !== 0 : true)
        }
        return {
            ...made, corners: [0, w].flatMap((x) => [0, -h].flatMap((y) => [0, p.HF + p.slope].map((z) => world(x, y, z)))),
            hides: (eye, place) => {
                // The upper side of the sheet is one plane. A cell of it is there, or not.
                const a = local(eye), b = local(place), z = p.HF
                if (!(a[2] > z && b[2] < z - ON_IT)) return false
                const u = (a[2] - z) / (a[2] - b[2])
                return here(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u)
            },
            holds: (place) => { const b = local(place); return onFace(b[2], p.HF) && here(b[0], b[1]) },
        }
    }
    if (p.kind >= 10 || p.kind === KIND.slot) return null
    const local = (v: Vec3): Vec3 => { const y = v[1] - p.y, z = v[2] - p.z; return [v[0] - p.x, y * c + z * s, z * c - y * s] },
        world = (x: number, y: number, z: number): Vec3 => [p.x + x, p.y + y * c - z * s, p.z + y * s + z * c]
    const tray = (v: Vec3, deep: number): boolean => p.kind === KIND.model && p.pit > 0.003 && Math.abs(v[0]) < p.hw - p.inset && v[1] > p.inset && v[1] < p.D - p.inset && v[2] > p.HF - deep
    return {
        ...made, corners: [-p.hw, p.hw].flatMap((x) => [0, p.D].flatMap((y) => [0, p.HF + p.slope * y].map((z) => world(x, y, z)))),
        hides: (eye, place) => {
            const a = local(eye), b = local(place), u = goesInto(a, b, p)
            if (u === null || (1 - u) * Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) < ON_IT) return false
            // Through the open side of a tray one sees what is in it.
            const into: Vec3 = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]
            return !(tray(into, 0.03) && tray(b, p.pit + 0.05))
        },
        holds: (place) => { const b = local(place); return Math.abs(b[0]) < p.hw && b[1] > 0 && b[1] < p.D && onFace(b[2], p.HF + p.slope * b[1]) && !tray(b, ON_IT) },
    }
}

function textsOf(p: Prim, order: number, cap: number, wide: Wide): TextShape[] {
    const c = Math.cos(p.pose), s = Math.sin(p.pose),
        quad = (x0: number, x1: number, at: (u: number) => [number, number], low: number, high: number): TextShape['corners'] => { const [a, b] = at(low),
            [d, e] = at(high); return [[x0, a, b], [x1, a, b], [x0, d, e], [x1, d, e]] }
    const one = { of: p.of, atom: p.atom, order }, bright = p.color[0] * 0.2126 + p.color[1] * 0.7152 + p.color[2] * 0.0722, left = p.x - p.hw + 0.06, right = p.x + p.hw - 0.06
    if (p.kind === KIND.letters) { const ct = Math.cos(p.tilt),
        st = Math.sin(p.tilt); return [{ ...one, text: p.text, a: p.a, size: p.size, bright, corners: quad(left, right, (u) => [p.y + u * ct, p.z + u * st], p.wy, p.wy + p.wx) }] }
    if (p.kind === KIND.words || p.kind === KIND.raised) { const h = p.ws * p.k / S / 2; return [{ ...one, text: p.text, a: p.a, size: p.size, bright,
        corners: quad(left, right, (u) => [p.y + u, p.z + p.HF], -h, h) }] }
    if (p.kind >= 10 || p.kind === KIND.slot || p.atom.atom !== 'slab') return []
    // What is printed on a slab: y goes up the face, and z out of it.
    const at = (y: number, z: number): [number, number] => [p.y + y * c - z * s, p.z + y * s + z * c]
    const face = (print: Print, second: boolean): TextShape => {
        const w = wide(print.text, print.size, print.weight) * U / 2 * p.k, h = print.size * cap * U / 2 * p.k, x = p.x + print.dx * U * p.k,
            edge = second && print.on === 'edge', vs = p.vs + p.slope * C, y = p.D / 2 - print.dy * U * p.k / vs
        return { ...one, text: print.text, a: p.atom.a * print.a, size: print.size, bright: luminance(parseColor(print.ink)),
            corners: edge ? quad(x - w, x + w, (u) => at(0, p.HF / 2 + u), -h / C, h / C) : quad(x - w, x + w, (u) => at(y + u, p.HF + p.slope * (y + u)), -h / vs, h / vs) }
    }
    const faces = p.atom.prints.filter((print) => print.on === 'face'), edges = p.atom.prints.filter((print) => print.on === 'edge'), out: TextShape[] = [], second = edges[0] ?? faces[1]
    if (p.word >= 0 && faces[0]) out.push(face(faces[0], false))
    if (p.num >= 0 && second) out.push(face(second, true))
    return out
}

const along = (a: Vec3, b: Vec3, n: number): Vec3[] => Array.from({ length: n + 1 }, (_, i): Vec3 => [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n, a[2] + (b[2] - a[2]) * i / n])
const loop = (corners: readonly Vec3[]): Vec3[] => corners.flatMap((one, i) => along(one, corners[(i + 1) % corners.length]!, 16))

export function shapesOf(state: State, look: TableLook, cap: number, wide: Wide): Shapes {
    const texts: TextShape[] = [], bodies: BodyShape[] = [], strokes: StrokeShape[] = [], orders = new Map(state.atoms.map((atom, i) => [atom, i]))
    for (const p of primsOf(state, ANY_WORDS, look, cap, wide, [])) {
        const order = orders.get(p.atom) ?? 0, body = bodyOf(p, order), one = { of: p.of, atom: p.atom, a: p.a }
        if (body) bodies.push(body)
        texts.push(...textsOf(p, order, cap, wide))
        if (p.kind === KIND.line) strokes.push({ ...one, places: along([p.x, p.y, p.z], [p.hw, p.D, p.z], 40) })
        else if (p.kind === KIND.tube) strokes.push({ ...one, places: along([p.x, p.y, p.z], [p.hw, p.D, p.HF], 40) })
        else if (p.kind === KIND.ring) { const w = p.hw * p.k,
            h = p.D * p.k / S; strokes.push({ ...one, places: loop([[p.x - w, p.y - h, p.z], [p.x + w, p.y - h, p.z], [p.x + w, p.y + h, p.z], [p.x - w, p.y + h, p.z]]) }) }
        else if (p.kind === KIND.hoop) strokes.push({ ...one, places: loop([[p.x - p.hw, p.y, p.z - p.D], [p.x + p.hw, p.y, p.z - p.D], [p.x + p.hw, p.y, p.z + p.D], [p.x - p.hw, p.y, p.z + p.D]]) })
    }
    for (const atom of state.atoms) if (atom.atom === 'beam') {
        const { a, b, c } = beamOf(state, atom)
        strokes.push({ of: atom.of, atom, a: atom.a,
            places: Array.from({ length: 41 },
                (_, i): Vec3 => { const u = i / 40,
                    v = 1 - u; return [v * v * a.x + 2 * v * u * b.x + u * u * c.x, v * v * a.y + 2 * v * u * b.y + u * u * c.y, v * v * a.z + 2 * v * u * b.z + u * u * c.z] }) })
    }
    const wall = wallOf(state)
    if (wall) {
        const { many, x, y, step, side, hw, D, high } = wall, edge = (row: number) => y + D / 2 + (Math.max(many.first, Math.min(many.last, row)) - many.at) * step,
            left = x - hw, right = x + (many.cols - 1) * side + hw, [far, near] = [edge(many.at + 40), edge(many.at - 40)].sort((a, b) => b - a) as [number, number]
        bodies.push({
            of: many.of, atom: many, a: many.a, order: orders.get(many) ?? 0, corners: [left, right].flatMap((px) => [near - D / 2, far + D / 2].map((py): Vec3 => [px, py, high])),
            hides: (eye, place) => {
                if (!(eye[2] > high && place[2] < high - ON_IT)) return false
                const u = (eye[2] - high) / (eye[2] - place[2]), px = eye[0] + (place[0] - eye[0]) * u, py = eye[1] + (place[1] - eye[1]) * u, row = (py - y - D / 2) / step + many.at
                return px > left && px < right && row > many.first - 0.5 && row < many.last + 0.5
            },
            holds: () => false,
        })
    }
    return { texts, bodies, strokes }
}

/** Where a thing, or a part of it, is on the picture of a camera: the middle of its box, and its size. */
export function boxOn(state: State, look: TableLook, cap: number, wide: Wide, camera: CameraView, id: string): { x: number; y: number; w: number; h: number } | null {
    const { texts, bodies, strokes } = shapesOf(state, look, cap, wide), seen = seenBy(camera), own = (one: { of: string; atom: TableAtom }) => one.of === id || one.atom.id === id
    let places = [...bodies.filter(own).flatMap(({ corners }) => corners), ...texts.filter(own).flatMap(({ corners }) => corners), ...strokes.filter(own).flatMap((one) => one.places)]
    // What has no shape of its own, such as a cell of a vector, is where its box is.
    const box = state.boxes.get(id)
    if (places.length === 0 && box) places = [-1, 1].flatMap((i) => [-1, 1].map((j): Vec3 => placeIn(state, box.x + i * box.w / 2, box.y + j * box.h / 2, box.foot)))
    const points = places.flatMap((place) => { const p = seen(place); return p ? [p] : [] })
    if (points.length === 0) return null
    const x0 = Math.min(...points.map(({ x }) => x)), x1 = Math.max(...points.map(({ x }) => x)), y0 = Math.min(...points.map(({ y }) => y)), y1 = Math.max(...points.map(({ y }) => y))
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 }
}
