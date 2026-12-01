/** The color of a number in a cell, one formula for all: warm is plus, cool is minus, and brighter is larger. */
import { css, linear, mixColor, parseColor, toOklab } from './color'

/** The colors of plus, of minus, and of nothing. */
export interface CellColors { readonly plus: string; readonly minus: string; readonly zero: string }
export interface CellColorOptions {
    /** The value with the full color. Defaults to 1. */
    max?: number
    /** Which colors. 'signal' is for what stands in a room, 'warm' for brass and wood, and all others are yours: { plus, minus, zero }. Defaults to 'signal'. */
    colors?: 'signal' | 'warm' | CellColors
}
/** The colors of the themes of a tabletop. */
const COLORS = { signal: { plus: '#ff7a1c', minus: '#1d5bd2', zero: '#34373d' }, warm: { plus: '#ff8a2a', minus: '#4f9dff', zero: '#2c2723' } } as const
/** How a number from 0 to 1 goes from nothing to the full color. */
const POWER = 0.8

const said = (value: unknown): string => (typeof value === 'number' ? String(value) : JSON.stringify(value)?.slice(0, 70) ?? String(value))
function colorsOf(who: string, colors: unknown): CellColors {
    if (typeof colors === 'string' && Object.hasOwn(COLORS, colors)) return COLORS[colors as 'signal']
    const own = colors as CellColors
    if (!own || typeof own !== 'object' || !(['plus', 'minus', 'zero'] as const).every((key) => typeof own[key] === 'string')) throw new Error(`${who}: colors is ${said(colors)}. Give 'signal', 'warm', or colors of your own: { plus: '#ff7a1c', minus: '#1d5bd2', zero: '#34373d' }`)
    return own
}
/** The color of a value, with colors that are checked. */
function colorIn({ plus, minus, zero }: CellColors, v: number): string {
    const u = Math.min(1, Math.abs(v)) ** POWER, full = v > 0 ? plus : minus
    return u <= 0 ? zero : u >= 1 ? full : css(mixColor(parseColor(zero), parseColor(full), u))
}

/**
 * The color of a number in a cell: `cellColor(-0.4)`. `cellColor.ramp()` is the colors from -1 to 1 for `heatmap(rows, { colors: cellColor.ramp(), domain: [-1, 1] })`,
 * and `cellColor.glsl()` is `vec3 cellColor(float v)` for the GLSL of a film.
 */
export function cellColor(value: number, options: CellColorOptions = {}): string {
    for (const key of Object.keys(options)) if (key !== 'max' && key !== 'colors') throw new Error(`cellColor: there is no option ${key}. The options are max and colors`)
    const { max = 1, colors = 'signal' } = options
    if (!(max > 0) || !Number.isFinite(max)) throw new Error(`cellColor: max is ${said(max)}. Give the value with the full color, such as 1`)
    if (typeof value !== 'number' || Number.isNaN(value)) throw new Error(`cellColor: the value is ${said(value)}. Give a number`)
    return colorIn(colorsOf('cellColor', colors), value / max)
}
/** The colors from -1 to 1, as many as are asked for. */
cellColor.ramp = (count = 65, colors: CellColorOptions['colors'] = 'signal'): string[] => {
    if (!Number.isInteger(count) || count < 3) throw new Error(`cellColor.ramp: the count is ${said(count)}. Give a whole number that is not under 3`)
    const own = colorsOf('cellColor.ramp', colors)
    return Array.from({ length: count }, (_, i) => colorIn(own, 2 * i / (count - 1) - 1))
}
/** The same formula for GLSL: `vec3 cellColor(float v)` is the color of a value from -1 to 1 on a surface, and `vec3 cellLight(float v)` its light, where nothing is dark. */
cellColor.glsl = (colors: CellColorOptions['colors'] = 'signal'): string => {
    const own = colorsOf('cellColor.glsl', colors), lab = (color: string): string => `vec3(${toOklab(parseColor(color)).map((v) => v.toFixed(7)).join(', ')})`, light = (color: string): string => `vec3(${linear(color).map((v) => v.toFixed(5)).join(', ')})`
    return `vec3 cellColor(float v) {
    vec3 c = mix(${lab(own.zero)}, v > 0.0 ? ${lab(own.plus)} : ${lab(own.minus)}, pow(min(abs(v), 1.0), ${POWER}));
    vec3 k = c.x + vec3(0.3963377774 * c.y + 0.2158037573 * c.z, -0.1055613458 * c.y - 0.0638541728 * c.z, -0.0894841775 * c.y - 1.2914855480 * c.z);
    k *= k * k;
    return max(vec3(4.0767416621 * k.x - 3.3077115913 * k.y + 0.2309699292 * k.z, -1.2684380046 * k.x + 2.6097574011 * k.y - 0.3413193965 * k.z, -0.0041960863 * k.x - 0.7034186147 * k.y + 1.7076147010 * k.z), 0.0);
}
vec3 cellLight(float v) { float a = min(abs(v), 1.0); return mix(v > 0.0 ? ${light(own.plus)} : ${light(own.minus)}, vec3(1.0), 0.05 * smoothstep(0.6, 1.0, a)) * (0.010 + 2.1 * pow(a, 1.5)); }`
}
