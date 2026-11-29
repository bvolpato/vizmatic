/** The colors of solids: plain light, and what becomes of it on its way to the screen. */
import { parseColor, toPaint, type ColorInput, type Rgba } from '../color'

export type Rgb = [number, number, number]

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => Math.pow(i / 255, 2.2))

/** The plain light of a color, in three numbers of a list from a place on. */
export function linearInto(input: ColorInput, into: Float32Array | number[], at: number): void {
    const paint = toPaint(typeof input === 'string' ? parseColor(input) : input) as Rgba
    for (let k = 0; k < 3; k++) into[at + k] = LINEAR[Math.max(0, Math.min(255, Math.round(paint[k]!)))]!
}

export function linear(input: ColorInput): Rgb {
    const out: Rgb = [0, 0, 0]
    linearInto(input, out, 0)
    return out
}

/** What becomes of plain light on its way to a byte: a list of the level, in 64 parts of one, for light from 0 to `most`. */
export interface Screen { table: Uint16Array; steps: number; most: number }
const made = new Map<string, Screen>()
/**
 * `film` is the curve of a film, the fit of Narkowicz to ACES. A dark scene needs fine steps: a step of the plain list is
 * more than five levels of a byte near black.
 */
export function screenOf(film: boolean, fine: boolean): Screen {
    const key = `${film} ${fine}`, known = made.get(key)
    if (known) return known
    const steps = fine ? 65536 : 4096, most = film ? 4 : 1
    const table = Uint16Array.from({ length: steps + 1 }, (_, i) => {
        const x = i / steps * most, y = film ? (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14) : x
        return Math.round(Math.pow(Math.min(1, y), 1 / 2.2) * 255 * 64)
    })
    const screen = { table, steps, most }
    made.set(key, screen)
    return screen
}

/**
 * Light for a screen. A color that is not brighter than the screen stays as it is, and a brighter one goes to white
 * with a shoulder, so that a cloth in the sun keeps its form (the PBR neutral curve of Khronos).
 */
export function shoulder(c: Float32Array): void {
    const low = Math.min(c[0]!, c[1]!, c[2]!), offset = low < 0.08 ? low - 6.25 * low * low : 0.04
    c[0]! -= offset; c[1]! -= offset; c[2]! -= offset
    const peak = Math.max(c[0]!, c[1]!, c[2]!), start = 0.76
    if (peak < start) return
    const d = 1 - start, next = 1 - d * d / (peak + d - start), k = next / peak, g = 1 - 1 / (0.15 * (peak - next) + 1)
    for (let j = 0; j < 3; j++) c[j] = c[j]! * k * (1 - g) + next * g
}
